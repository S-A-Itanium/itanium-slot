import type { FastifyPluginAsync } from 'fastify';

import { prisma } from '../database.js';
import { broadcastRealtime } from '../realtime.js';
import { parsePositiveIntId } from '../utils.js';

type AllocationQuery = {
    externalResourceId?: string;
    roomId?: string;
};

type InternalAllocationQuery = {
    internalResourceId?: string;
    roomId?: string;
};

type AllocationParams = {
    externalResourceId: string;
    roomId: string;
};

type InternalAllocationParams = {
    internalResourceId: string;
    roomId: string;
};

type UpsertAllocationBody = {
    unit_count: number;
    out_of_service_count?: number;
};

const allocationsRoutes: FastifyPluginAsync = async (app) =>
{
    app.get<{ Querystring: AllocationQuery }>('/api/allocations', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    externalResourceId: { type: 'string', pattern: '^[1-9]\\d*$' },
                    roomId: { type: 'string', pattern: '^[1-9]\\d*$' }
                }
            }
        }
    }, async (request) =>
    {
        const rows = await prisma.external_resource_room.findMany({
            where: {
                ...(request.query.externalResourceId
                    ? {
                          external_resource_id: parsePositiveIntId(
                              request.query.externalResourceId,
                              'externalResourceId'
                          )
                      }
                    : {}),
                ...(request.query.roomId
                    ? { room_id: parsePositiveIntId(request.query.roomId, 'roomId') }
                    : {})
            },
            include: {
                external_resource: {
                    include: { resource: { select: { name: true } } }
                },
                room: {
                    include: { resource: { select: { name: true } } }
                }
            },
            orderBy: [{ external_resource_id: 'asc' }, { room_id: 'asc' }]
        });

        return rows.map((row) => ({
            external_resource_id: row.external_resource_id,
            external_resource_name: row.external_resource.resource.name,
            room_id: row.room_id,
            room_name: row.room.resource.name,
            unit_count: row.unit_count,
            out_of_service_count: row.out_of_service_count
        }));
    });

    app.put<{ Params: AllocationParams; Body: UpsertAllocationBody }>(
        '/api/allocations/:externalResourceId/rooms/:roomId',
        {
            schema: {
                body: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['unit_count'],
                    properties: {
                        unit_count: { type: 'integer', minimum: 1 },
                        out_of_service_count: { type: 'integer', minimum: 0 }
                    }
                }
            }
        },
        async (request) =>
        {
            const externalResourceId = parsePositiveIntId(
                request.params.externalResourceId,
                'externalResourceId'
            );
            const roomId = parsePositiveIntId(request.params.roomId, 'roomId');
            const outOfServiceCount = request.body.out_of_service_count ?? 0;

            const saved = await prisma.external_resource_room.upsert({
                where: {
                    external_resource_id_room_id: {
                        external_resource_id: externalResourceId,
                        room_id: roomId
                    }
                },
                create: {
                    external_resource_id: externalResourceId,
                    room_id: roomId,
                    unit_count: request.body.unit_count,
                    out_of_service_count: outOfServiceCount
                },
                update: {
                    unit_count: request.body.unit_count,
                    out_of_service_count: outOfServiceCount
                }
            });

            broadcastRealtime({
                type: 'resources:changed',
                action: 'allocation_updated',
                resourceId: externalResourceId,
                roomId
            });

            return saved;
        }
    );

    app.delete<{ Params: AllocationParams }>(
        '/api/allocations/:externalResourceId/rooms/:roomId',
        async (request, reply) =>
        {
            const externalResourceId = parsePositiveIntId(
                request.params.externalResourceId,
                'externalResourceId'
            );
            const roomId = parsePositiveIntId(request.params.roomId, 'roomId');

            await prisma.external_resource_room.delete({
                where: {
                    external_resource_id_room_id: {
                        external_resource_id: externalResourceId,
                        room_id: roomId
                    }
                }
            });

            broadcastRealtime({
                type: 'resources:changed',
                action: 'allocation_deleted',
                resourceId: externalResourceId,
                roomId
            });

            return reply.code(204).send();
        }
    );

    app.get<{ Querystring: InternalAllocationQuery }>('/api/internal-allocations', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    internalResourceId: { type: 'string', pattern: '^[1-9]\\d*$' },
                    roomId: { type: 'string', pattern: '^[1-9]\\d*$' }
                }
            }
        }
    }, async (request) =>
    {
        const rows = await prisma.internal_resource_room.findMany({
            where: {
                ...(request.query.internalResourceId
                    ? {
                          internal_resource_id: parsePositiveIntId(
                              request.query.internalResourceId,
                              'internalResourceId'
                          )
                      }
                    : {}),
                ...(request.query.roomId
                    ? { room_id: parsePositiveIntId(request.query.roomId, 'roomId') }
                    : {})
            },
            include: {
                internal_resource: {
                    include: { resource: { select: { name: true } } }
                },
                room: {
                    include: { resource: { select: { name: true } } }
                }
            },
            orderBy: [{ internal_resource_id: 'asc' }, { room_id: 'asc' }]
        });

        return rows.map((row) => ({
            internal_resource_id: row.internal_resource_id,
            internal_resource_name: row.internal_resource.resource.name,
            room_id: row.room_id,
            room_name: row.room.resource.name,
            unit_count: row.unit_count,
            out_of_service_count: row.out_of_service_count
        }));
    });

    app.put<{ Params: InternalAllocationParams; Body: UpsertAllocationBody }>(
        '/api/internal-allocations/:internalResourceId/rooms/:roomId',
        {
            schema: {
                body: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['unit_count'],
                    properties: {
                        unit_count: { type: 'integer', minimum: 1 },
                        out_of_service_count: { type: 'integer', minimum: 0 }
                    }
                }
            }
        },
        async (request) =>
        {
            const internalResourceId = parsePositiveIntId(
                request.params.internalResourceId,
                'internalResourceId'
            );
            const roomId = parsePositiveIntId(request.params.roomId, 'roomId');
            const outOfServiceCount = request.body.out_of_service_count ?? 0;

            const saved = await prisma.internal_resource_room.upsert({
                where: {
                    internal_resource_id_room_id: {
                        internal_resource_id: internalResourceId,
                        room_id: roomId
                    }
                },
                create: {
                    internal_resource_id: internalResourceId,
                    room_id: roomId,
                    unit_count: request.body.unit_count,
                    out_of_service_count: outOfServiceCount
                },
                update: {
                    unit_count: request.body.unit_count,
                    out_of_service_count: outOfServiceCount
                }
            });

            broadcastRealtime({
                type: 'resources:changed',
                action: 'allocation_updated',
                resourceId: internalResourceId,
                roomId
            });

            return saved;
        }
    );

    app.delete<{ Params: InternalAllocationParams }>(
        '/api/internal-allocations/:internalResourceId/rooms/:roomId',
        async (request, reply) =>
        {
            const internalResourceId = parsePositiveIntId(
                request.params.internalResourceId,
                'internalResourceId'
            );
            const roomId = parsePositiveIntId(request.params.roomId, 'roomId');

            await prisma.internal_resource_room.delete({
                where: {
                    internal_resource_id_room_id: {
                        internal_resource_id: internalResourceId,
                        room_id: roomId
                    }
                }
            });

            broadcastRealtime({
                type: 'resources:changed',
                action: 'allocation_deleted',
                resourceId: internalResourceId,
                roomId
            });

            return reply.code(204).send();
        }
    );
};

export default allocationsRoutes;
