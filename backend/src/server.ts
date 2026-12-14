import 'dotenv/config';

import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';

import { authenticate, authorize } from './auth.js';
import { checkConnection, prisma } from './database.js';
import { HttpError, mapDbError } from './db-errors.js';
import {
    getServerTimeIso,
    registerRealtimeClient,
    startRealtimeHeartbeat,
    stopRealtimeHeartbeat
} from './realtime.js';
import allocationsRoutes from './routes/allocations.js';
import metaRoutes from './routes/meta.js';
import reservationsRoutes from './routes/reservations.js';
import resourcesRoutes from './routes/resources.js';
import schedulingRoutes from './routes/scheduling.js';
import usersRoutes from './routes/users.js';
import { serializeBigInts } from './utils.js';

const app = Fastify({
    logger: true
});

const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])
];

app.setErrorHandler((error: Error & { validation?: unknown }, request, reply) =>
{
    if (error instanceof HttpError)
    {
        return reply.code(error.statusCode).send({
            error: error.message,
            ...(error.details !== undefined ? { details: error.details } : {})
        });
    }

    if (error.validation)
    {
        return reply.code(400).send({
            error: 'Invalid request.',
            details: error.message
        });
    }

    // Fastify's own client errors: bad JSON, unsupported media type, body too large
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500)
    {
        return reply.code(status).send({ error: error.message });
    }

    const mappedDb = mapDbError(error);
    if (mappedDb)
    {
        return reply.code(mappedDb.statusCode).send(mappedDb.body);
    }

    request.log.error(error);
    return reply.code(500).send({
        error: 'An unexpected server error occurred.'
    });
});

await app.register(cors, {
    origin: (origin, cb) =>
    {
        if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.amplifyapp.com'))
        {
            cb(null, true);
            return;
        }
        cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
});

await app.register(websocket);

app.addHook('onRequest', authenticate);
app.addHook('preHandler', authorize);

app.get('/ws', { websocket: true }, (socket) =>
{
    registerRealtimeClient(socket);
});

app.get('/api/time', async () => ({
    serverTime: getServerTimeIso()
}));

app.addHook('preSerialization', async (_request, _reply, payload) =>
{
    return serializeBigInts(payload);
});

app.get('/', async () => ({
    name: 'University Resources API',
    status: 'running',
    database: 'PostgreSQL + Prisma ORM 7 (university_resources)'
}));

app.get('/health', async (_request, reply) =>
{
    try
    {
        await checkConnection();
        return { status: 'ok', database: 'connected' };
    }
    catch (error)
    {
        return reply.code(503).send({
            status: 'error',
            database: 'disconnected',
            error: error instanceof Error ? error.message : 'Database check failed'
        });
    }
});

await app.register(metaRoutes);
await app.register(usersRoutes);
await app.register(resourcesRoutes);
await app.register(allocationsRoutes);
await app.register(schedulingRoutes);
await app.register(reservationsRoutes);

app.addHook('onClose', async () =>
{
    stopRealtimeHeartbeat();
    await prisma.$disconnect();
});

const start = async () =>
{
    try
    {
        await prisma.$connect();
        startRealtimeHeartbeat();

        const port = Number(process.env.PORT ?? 3000);

        await app.listen({
            host: '0.0.0.0',
            port
        });
    }
    catch (error)
    {
        app.log.error(error);
        await prisma.$disconnect().catch(() => undefined);
        process.exit(1);
    }
};

void start();
