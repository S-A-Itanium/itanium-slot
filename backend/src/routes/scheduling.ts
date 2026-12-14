import type { FastifyPluginAsync } from 'fastify';

import { prisma } from '../database.js';
import { broadcastRealtime } from '../realtime.js';
import {
    formatDateOnly,
    formatTimeOnly,
    parseDateOnly,
    parsePositiveIntId,
    parseTimeToDate
} from '../utils.js';

type CreateClassPeriodBody = {
    start_time: string;
    end_time: string;
};

type ScheduledPeriodQuery = {
    date?: string;
    classPeriodId?: string;
};

type CreateScheduledPeriodBody = {
    class_period_id: number;
    period_date: string;
};

type IdParams = {
    id: string;
};

const TIME_PATTERN = '^([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d)?$';
const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

function mapClassPeriod(cp: { id: bigint; start_time: Date; end_time: Date })
{
    return {
        id: cp.id,
        start_time: formatTimeOnly(cp.start_time),
        end_time: formatTimeOnly(cp.end_time)
    };
}

function mapScheduledPeriod(sp: {
    id: bigint;
    class_period_id: bigint;
    period_date: Date;
    class_period: { start_time: Date; end_time: Date };
})
{
    return {
        id: sp.id,
        class_period_id: sp.class_period_id,
        period_date: formatDateOnly(sp.period_date),
        start_time: formatTimeOnly(sp.class_period.start_time),
        end_time: formatTimeOnly(sp.class_period.end_time)
    };
}

const schedulingRoutes: FastifyPluginAsync = async (app) =>
{
    app.get('/api/class-periods', async () =>
    {
        const rows = await prisma.class_period.findMany({
            orderBy: { start_time: 'asc' }
        });
        return rows.map(mapClassPeriod);
    });

    app.post<{ Body: CreateClassPeriodBody }>('/api/class-periods', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['start_time', 'end_time'],
                properties: {
                    start_time: { type: 'string', pattern: TIME_PATTERN },
                    end_time: { type: 'string', pattern: TIME_PATTERN }
                }
            }
        }
    }, async (request, reply) =>
    {
        const created = await prisma.class_period.create({
            data: {
                start_time: parseTimeToDate(request.body.start_time),
                end_time: parseTimeToDate(request.body.end_time)
            }
        });
        broadcastRealtime({
            type: 'scheduling:changed',
            action: 'class_period_created'
        });
        return reply.code(201).send(mapClassPeriod(created));
    });

    app.delete<{ Params: IdParams }>('/api/class-periods/:id', async (request, reply) =>
    {
        const id = parsePositiveIntId(request.params.id);
        await prisma.class_period.delete({ where: { id } });
        broadcastRealtime({
            type: 'scheduling:changed',
            action: 'class_period_deleted'
        });
        return reply.code(204).send();
    });

    app.get<{ Querystring: ScheduledPeriodQuery }>('/api/scheduled-periods', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    date: { type: 'string', pattern: DATE_PATTERN },
                    classPeriodId: { type: 'string', pattern: '^[1-9]\\d*$' }
                }
            }
        }
    }, async (request) =>
    {
        const rows = await prisma.scheduled_period.findMany({
            where: {
                ...(request.query.date ? { period_date: parseDateOnly(request.query.date) } : {}),
                ...(request.query.classPeriodId
                    ? {
                          class_period_id: parsePositiveIntId(
                              request.query.classPeriodId,
                              'classPeriodId'
                          )
                      }
                    : {})
            },
            include: { class_period: true },
            orderBy: [{ period_date: 'asc' }, { class_period: { start_time: 'asc' } }]
        });

        return rows.map(mapScheduledPeriod);
    });

    app.post<{ Body: CreateScheduledPeriodBody }>('/api/scheduled-periods', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['class_period_id', 'period_date'],
                properties: {
                    class_period_id: { type: 'integer', minimum: 1 },
                    period_date: { type: 'string', pattern: DATE_PATTERN }
                }
            }
        }
    }, async (request, reply) =>
    {
        const created = await prisma.scheduled_period.create({
            data: {
                class_period_id: BigInt(request.body.class_period_id),
                period_date: parseDateOnly(request.body.period_date)
            },
            include: { class_period: true }
        });

        broadcastRealtime({
            type: 'scheduling:changed',
            action: 'scheduled_period_created'
        });

        return reply.code(201).send(mapScheduledPeriod(created));
    });

    app.delete<{ Params: IdParams }>('/api/scheduled-periods/:id', async (request, reply) =>
    {
        const id = parsePositiveIntId(request.params.id);
        await prisma.scheduled_period.delete({ where: { id } });
        broadcastRealtime({
            type: 'scheduling:changed',
            action: 'scheduled_period_deleted'
        });
        return reply.code(204).send();
    });
};

export default schedulingRoutes;
