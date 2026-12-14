import { randomUUID } from 'node:crypto';

import type { FastifyPluginAsync } from 'fastify';

import {
    RESERVATION_REQUEST_STATUSES,
    RESERVATION_STATUSES,
    type ReservationRequestStatus,
    type ReservationStatus
} from '../constants.js';
import { prisma, type DbClient } from '../database.js';
import { HttpError } from '../db-errors.js';
import { broadcastRealtime } from '../realtime.js';
import { formatDateOnly, formatTimeOnly, parsePositiveIntId } from '../utils.js';

type IdParams = {
    id: string;
};

type ListRequestsQuery = {
    status?: ReservationRequestStatus;
    requesterId?: string;
};

type RequestItemInput = {
    resource_id: number;
    quantity?: number;
    scheduled_period_ids: number[];
};

type CreateRequestBody = {
    requester_id: number;
    request_message?: string;
    items?: RequestItemInput[];
};

type AnswerRequestBody = {
    answered_by_id: number;
    status: 'Aproved' | 'Declined';
    answer_message?: string | null;
};

type ListReservationsQuery = {
    userId?: string;
    resourceId?: string;
    status?: ReservationStatus;
    requestId?: string;
};

type CreateReservationBody = {
    resource_id: number;
    user_id: number;
    reservation_request_id?: number | null;
    quantity?: number;
    scheduled_period_ids: number[];
};

type ReplacePeriodsBody = {
    scheduled_period_ids: number[];
};

type UpdateReservationStatusBody = {
    status: ReservationStatus;
};

const RESERVATION_INCLUDE = {
    resource: {
        select: { name: true, resource_type: true }
    },
    app_user: {
        select: { name: true, role: true }
    },
    reservation_scheduled_periods: {
        include: {
            scheduled_period: {
                include: { class_period: true }
            }
        }
    }
} as const;

type ReservationRowWithRelations = Awaited<
    ReturnType<typeof prisma.reservation.findMany<{ include: typeof RESERVATION_INCLUDE }>>
>[number];

function mapReservation(row: ReservationRowWithRelations)
{
    const scheduledPeriods = row.reservation_scheduled_periods
        .map((rsp) => ({
            id: rsp.scheduled_period.id,
            class_period_id: rsp.scheduled_period.class_period_id,
            period_date: formatDateOnly(rsp.scheduled_period.period_date),
            start_time: formatTimeOnly(rsp.scheduled_period.class_period.start_time),
            end_time: formatTimeOnly(rsp.scheduled_period.class_period.end_time)
        }))
        .sort((a, b) =>
            a.period_date !== b.period_date
                ? a.period_date.localeCompare(b.period_date)
                : a.start_time.localeCompare(b.start_time)
        );

    return {
        id: row.id,
        booking_id: row.booking_id,
        resource_id: row.resource_id,
        resource_name: row.resource.name,
        resource_type: row.resource.resource_type,
        user_id: row.user_id,
        user_name: row.app_user.name,
        user_role: row.app_user.role,
        reservation_request_id: row.reservation_request_id,
        quantity: row.quantity,
        status: row.status,
        created_at: row.created_at,
        scheduled_periods: scheduledPeriods
    };
}

async function fetchReservation(db: DbClient, id: bigint)
{
    const row = await db.reservation.findUnique({
        where: { id },
        include: RESERVATION_INCLUDE
    });

    if (!row)
    {
        throw new HttpError(404, `Reservation ${id} not found.`);
    }

    return mapReservation(row);
}

async function fetchRequestWithReservations(db: DbClient, id: bigint)
{
    const req = await db.reservation_request.findUnique({
        where: { id },
        include: {
            requester: { select: { name: true, role: true } },
            answered_by: { select: { name: true, role: true } },
            reservations: {
                include: RESERVATION_INCLUDE,
                orderBy: { id: 'asc' }
            }
        }
    });

    if (!req)
    {
        throw new HttpError(404, `Reservation request ${id} not found.`);
    }

    return {
        id: req.id,
        requester_id: req.requester_id,
        requester_name: req.requester.name,
        requester_role: req.requester.role,
        answered_by_id: req.answered_by_id,
        answered_by_name: req.answered_by?.name ?? null,
        answered_by_role: req.answered_by?.role ?? null,
        request_message: req.request_message,
        answer_message: req.answer_message,
        status: req.status,
        created_at: req.created_at,
        answered_at: req.answered_at,
        reservations: req.reservations.map(mapReservation)
    };
}

async function insertReservationWithPeriods(
    tx: DbClient,
    input: {
        resource_id: bigint;
        user_id: bigint;
        reservation_request_id: bigint | null;
        quantity: number;
        scheduled_period_ids: bigint[];
        booking_id?: string;
    }
): Promise<bigint>
{
    const uniquePeriodIds = [...new Set(input.scheduled_period_ids)];

    const created = await tx.reservation.create({
        data: {
            resource_id: input.resource_id,
            user_id: input.user_id,
            reservation_request_id: input.reservation_request_id,
            quantity: input.quantity,
            booking_id: input.booking_id
        }
    });

    for (const periodId of uniquePeriodIds)
    {
        await tx.reservation_scheduled_period.create({
            data: {
                reservation_id: created.id,
                scheduled_period_id: periodId
            }
        });
    }

    return created.id;
}

const reservationItemSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['resource_id', 'scheduled_period_ids'],
    properties: {
        resource_id: { type: 'integer', minimum: 1 },
        quantity: { type: 'integer', minimum: 1 },
        scheduled_period_ids: {
            type: 'array',
            minItems: 1,
            items: { type: 'integer', minimum: 1 }
        }
    }
};

const reservationsRoutes: FastifyPluginAsync = async (app) =>
{
    app.get<{ Querystring: ListRequestsQuery }>('/api/reservation-requests', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    status: { type: 'string', enum: [...RESERVATION_REQUEST_STATUSES] },
                    requesterId: { type: 'string', pattern: '^[1-9]\\d*$' }
                }
            }
        }
    }, async (request) =>
    {
        const rows = await prisma.reservation_request.findMany({
            where: {
                ...(request.query.status ? { status: request.query.status } : {}),
                ...(request.query.requesterId
                    ? {
                          requester_id: parsePositiveIntId(
                              request.query.requesterId,
                              'requesterId'
                          )
                      }
                    : {})
            },
            include: {
                requester: { select: { name: true, role: true } },
                answered_by: { select: { name: true } },
                _count: { select: { reservations: true } }
            },
            orderBy: [{ created_at: 'desc' }, { id: 'desc' }]
        });

        return rows.map((rq) => ({
            id: rq.id,
            requester_id: rq.requester_id,
            requester_name: rq.requester.name,
            requester_role: rq.requester.role,
            answered_by_id: rq.answered_by_id,
            answered_by_name: rq.answered_by?.name ?? null,
            request_message: rq.request_message,
            answer_message: rq.answer_message,
            status: rq.status,
            created_at: rq.created_at,
            answered_at: rq.answered_at,
            reservation_count: rq._count.reservations
        }));
    });

    app.get<{ Params: IdParams }>('/api/reservation-requests/:id', async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);
        return fetchRequestWithReservations(prisma, id);
    });

    app.post<{ Body: CreateRequestBody }>('/api/reservation-requests', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['requester_id'],
                properties: {
                    requester_id: { type: 'integer', minimum: 1 },
                    request_message: { type: 'string', maxLength: 2000 },
                    items: {
                        type: 'array',
                        items: reservationItemSchema
                    }
                }
            }
        }
    }, async (request, reply) =>
    {
        const requesterId = BigInt(request.body.requester_id);

        const created = await prisma.$transaction(async (tx) =>
        {
            const createdReq = await tx.reservation_request.create({
                data: {
                    requester_id: requesterId,
                    request_message: request.body.request_message ?? ''
                }
            });

            for (const item of request.body.items ?? [])
            {
                await insertReservationWithPeriods(tx, {
                    resource_id: BigInt(item.resource_id),
                    user_id: requesterId,
                    reservation_request_id: createdReq.id,
                    quantity: item.quantity ?? 1,
                    scheduled_period_ids: item.scheduled_period_ids.map((pid) => BigInt(pid))
                });
            }

            return fetchRequestWithReservations(tx, createdReq.id);
        });

        broadcastRealtime({
            type: 'requests:changed',
            action: 'created',
            requestId: created.id,
            requesterId,
            status: created.status
        });
        broadcastRealtime({
            type: 'reservations:changed',
            action: 'created',
            userId: requesterId
        });

        return reply.code(201).send(created);
    });

    app.patch<{ Params: IdParams; Body: AnswerRequestBody }>(
        '/api/reservation-requests/:id/answer',
        {
            schema: {
                body: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['answered_by_id', 'status'],
                    properties: {
                        answered_by_id: { type: 'integer', minimum: 1 },
                        status: { type: 'string', enum: ['Aproved', 'Declined'] },
                        answer_message: {
                            anyOf: [
                                { type: 'string', maxLength: 2000 },
                                { type: 'null' }
                            ]
                        }
                    }
                }
            }
        },
        async (request) =>
        {
            const id = parsePositiveIntId(request.params.id);

            const updated = await prisma.$transaction(async (tx) =>
            {
                await tx.reservation_request.update({
                    where: { id },
                    data: {
                        answered_by_id: BigInt(request.body.answered_by_id),
                        status: request.body.status,
                        answer_message: request.body.answer_message ?? null
                    }
                });

                return fetchRequestWithReservations(tx, id);
            });

            broadcastRealtime({
                type: 'requests:changed',
                action: 'answered',
                requestId: updated.id,
                requesterId: updated.requester_id,
                status: updated.status
            });
            broadcastRealtime({
                type: 'reservations:changed',
                action: 'updated',
                userId: updated.requester_id
            });

            return updated;
        }
    );

    app.delete<{ Params: IdParams }>('/api/reservation-requests/:id', async (request, reply) =>
    {
        const id = parsePositiveIntId(request.params.id);
        await prisma.reservation_request.delete({ where: { id } });
        broadcastRealtime({
            type: 'requests:changed',
            action: 'deleted',
            requestId: id
        });
        broadcastRealtime({
            type: 'reservations:changed',
            action: 'deleted'
        });
        return reply.code(204).send();
    });

    // All resources of one booking are created, moved and removed together
    const periodIdsSchema = { type: 'array', minItems: 1, items: { type: 'integer', minimum: 1 } };
    const bookingParams = {
        type: 'object',
        properties: { bookingId: { type: 'string', format: 'uuid' } }
    };
    const announce = (action: 'created' | 'deleted' | 'answered' = 'created') =>
    {
        broadcastRealtime({ type: 'reservations:changed', action: 'updated' });
        broadcastRealtime({ type: 'requests:changed', action });
    };

    app.post<{
        Body: {
            user_id: number;
            scheduled_period_ids: number[];
            request_message?: string;
            items: Array<{ resource_id: number; quantity: number }>;
        };
    }>('/api/bookings', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['user_id', 'scheduled_period_ids', 'items'],
                properties: {
                    user_id: { type: 'integer', minimum: 1 },
                    scheduled_period_ids: periodIdsSchema,
                    request_message: { type: 'string', maxLength: 2000 },
                    items: {
                        type: 'array',
                        minItems: 1,
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            required: ['resource_id', 'quantity'],
                            properties: {
                                resource_id: { type: 'integer', minimum: 1 },
                                quantity: { type: 'integer', minimum: 1 }
                            }
                        }
                    }
                }
            }
        }
    }, async (request, reply) =>
    {
        const userId = BigInt(request.body.user_id);
        const bookingId = randomUUID();

        const requestId = await prisma.$transaction(async (tx) =>
        {
            // If any resource needs approval, the whole booking goes into one request and
            // stays pending, so a booking never mixes approved and pending reservations.
            // Resources the user may reserve directly are pending too until the request is
            // answered. A resource with no access at all is rejected by the database.
            let needsRequest = false;
            for (const item of request.body.items)
            {
                const [row] = await tx.$queryRaw<Array<{ access: string | null }>>`
                    SELECT user_access(${userId}::bigint, ${BigInt(item.resource_id)}::bigint)::text AS access`;
                if (row?.access === 'REQUEST')
                {
                    needsRequest = true;
                    break;
                }
            }

            const createdRequest = needsRequest
                ? await tx.reservation_request.create({
                    data: {
                        requester_id: userId,
                        request_message: request.body.request_message ?? ''
                    }
                })
                : null;

            for (const item of request.body.items)
            {
                await insertReservationWithPeriods(tx, {
                    resource_id: BigInt(item.resource_id),
                    user_id: userId,
                    reservation_request_id: createdRequest?.id ?? null,
                    quantity: item.quantity,
                    scheduled_period_ids: request.body.scheduled_period_ids.map((id) => BigInt(id)),
                    booking_id: bookingId
                });
            }

            return createdRequest?.id ?? null;
        });

        announce();
        return reply.code(201).send({
            booking_id: bookingId,
            reservation_request_id: requestId,
            status: requestId === null ? 'Aproved' : 'AwaitingAproval'
        });
    });

    app.put<{ Params: { bookingId: string }; Body: ReplacePeriodsBody }>(
        '/api/bookings/:bookingId/periods',
        {
            schema: {
                params: bookingParams,
                body: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['scheduled_period_ids'],
                    properties: { scheduled_period_ids: periodIdsSchema }
                }
            }
        },
        async (request, reply) =>
        {
            const periodIds = [...new Set(request.body.scheduled_period_ids)];

            await prisma.$transaction(async (tx) =>
            {
                const rows = await tx.reservation.findMany({
                    where: { booking_id: request.params.bookingId },
                    select: { id: true }
                });
                if (rows.length === 0)
                {
                    throw new HttpError(404, 'Reservation not found.');
                }

                for (const { id } of rows)
                {
                    await tx.reservation_scheduled_period.deleteMany({ where: { reservation_id: id } });
                    for (const periodId of periodIds)
                    {
                        await tx.reservation_scheduled_period.create({
                            data: { reservation_id: id, scheduled_period_id: BigInt(periodId) }
                        });
                    }
                }
            });

            announce();
            return reply.code(204).send();
        }
    );

    app.delete<{ Params: { bookingId: string } }>(
        '/api/bookings/:bookingId',
        { schema: { params: bookingParams } },
        async (request, reply) =>
        {
            await prisma.$transaction(async (tx) =>
            {
                const where = { booking_id: request.params.bookingId };
                const rows = await tx.reservation.findMany({
                    where,
                    select: { reservation_request_id: true }
                });
                await tx.reservation.deleteMany({ where });

                // Do not leave an open request with nothing in it
                const requestIds = rows.flatMap((r) => r.reservation_request_id ?? []);
                await tx.reservation_request.deleteMany({
                    where: { id: { in: requestIds }, status: 'Open', reservations: { none: {} } }
                });
            });

            announce('deleted');
            return reply.code(204).send();
        }
    );

    app.get<{ Querystring: ListReservationsQuery }>('/api/reservations', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    userId: { type: 'string', pattern: '^[1-9]\\d*$' },
                    resourceId: { type: 'string', pattern: '^[1-9]\\d*$' },
                    status: { type: 'string', enum: [...RESERVATION_STATUSES] },
                    requestId: { type: 'string', pattern: '^[1-9]\\d*$' }
                }
            }
        }
    }, async (request) =>
    {
        const rows = await prisma.reservation.findMany({
            where: {
                ...(request.query.userId
                    ? { user_id: parsePositiveIntId(request.query.userId, 'userId') }
                    : {}),
                ...(request.query.resourceId
                    ? {
                          resource_id: parsePositiveIntId(
                              request.query.resourceId,
                              'resourceId'
                          )
                      }
                    : {}),
                ...(request.query.status ? { status: request.query.status } : {}),
                ...(request.query.requestId
                    ? {
                          reservation_request_id: parsePositiveIntId(
                              request.query.requestId,
                              'requestId'
                          )
                      }
                    : {})
            },
            include: RESERVATION_INCLUDE,
            orderBy: [{ created_at: 'desc' }, { id: 'desc' }]
        });

        return rows.map(mapReservation);
    });

    app.get<{ Params: IdParams }>('/api/reservations/:id', async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);
        return fetchReservation(prisma, id);
    });

    app.post<{ Body: CreateReservationBody }>('/api/reservations', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['resource_id', 'user_id', 'scheduled_period_ids'],
                properties: {
                    resource_id: { type: 'integer', minimum: 1 },
                    user_id: { type: 'integer', minimum: 1 },
                    reservation_request_id: {
                        anyOf: [
                            { type: 'integer', minimum: 1 },
                            { type: 'null' }
                        ]
                    },
                    quantity: { type: 'integer', minimum: 1 },
                    scheduled_period_ids: {
                        type: 'array',
                        minItems: 1,
                        items: { type: 'integer', minimum: 1 }
                    }
                }
            }
        }
    }, async (request, reply) =>
    {
        const created = await prisma.$transaction(async (tx) =>
        {
            const reservationId = await insertReservationWithPeriods(tx, {
                resource_id: BigInt(request.body.resource_id),
                user_id: BigInt(request.body.user_id),
                reservation_request_id:
                    request.body.reservation_request_id != null
                        ? BigInt(request.body.reservation_request_id)
                        : null,
                quantity: request.body.quantity ?? 1,
                scheduled_period_ids: request.body.scheduled_period_ids.map((pid) => BigInt(pid))
            });

            return fetchReservation(tx, reservationId);
        });

        broadcastRealtime({
            type: 'reservations:changed',
            action: 'created',
            reservationId: created.id,
            resourceId: created.resource_id,
            userId: created.user_id
        });

        return reply.code(201).send(created);
    });

    app.put<{ Params: IdParams; Body: ReplacePeriodsBody }>('/api/reservations/:id/periods', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['scheduled_period_ids'],
                properties: {
                    scheduled_period_ids: {
                        type: 'array',
                        minItems: 1,
                        items: { type: 'integer', minimum: 1 }
                    }
                }
            }
        }
    }, async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);
        const uniquePeriodIds = [...new Set(request.body.scheduled_period_ids)].map((pid) =>
            BigInt(pid)
        );

        const updated = await prisma.$transaction(async (tx) =>
        {
            const existing = await tx.reservation.findUnique({
                where: { id },
                select: { id: true }
            });

            if (!existing)
            {
                throw new HttpError(404, `Reservation ${id} not found.`);
            }

            await tx.reservation_scheduled_period.deleteMany({
                where: { reservation_id: id }
            });

            for (const periodId of uniquePeriodIds)
            {
                await tx.reservation_scheduled_period.create({
                    data: {
                        reservation_id: id,
                        scheduled_period_id: periodId
                    }
                });
            }

            return fetchReservation(tx, id);
        });

        broadcastRealtime({
            type: 'reservations:changed',
            action: 'periods_replaced',
            reservationId: updated.id,
            resourceId: updated.resource_id,
            userId: updated.user_id
        });

        return updated;
    });

    app.patch<{ Params: IdParams; Body: UpdateReservationStatusBody }>(
        '/api/reservations/:id/status',
        {
            schema: {
                body: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['status'],
                    properties: {
                        status: { type: 'string', enum: [...RESERVATION_STATUSES] }
                    }
                }
            }
        },
        async (request) =>
        {
            const id = parsePositiveIntId(request.params.id);

            const updated = await prisma.$transaction(async (tx) =>
            {
                await tx.reservation.update({
                    where: { id },
                    data: { status: request.body.status }
                });

                return fetchReservation(tx, id);
            });

            broadcastRealtime({
                type: 'reservations:changed',
                action: 'updated',
                reservationId: updated.id,
                resourceId: updated.resource_id,
                userId: updated.user_id
            });

            return updated;
        }
    );

    app.delete<{ Params: IdParams }>('/api/reservations/:id', async (request, reply) =>
    {
        const id = parsePositiveIntId(request.params.id);
        await prisma.reservation.delete({ where: { id } });
        broadcastRealtime({
            type: 'reservations:changed',
            action: 'deleted',
            reservationId: id
        });
        return reply.code(204).send();
    });
};

export default reservationsRoutes;
