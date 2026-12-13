import 'dotenv/config';

import Fastify from 'fastify';
import cors from '@fastify/cors';

import { prisma } from './database.js';
import tasksRoutes from './routes/tasks.js';

const app = Fastify({
    logger: true
});

// Register CORS once, before application routes. The plugin handles OPTIONS
// preflight requests for every route automatically.

//NEW
const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])
];
//

/* MODIFIED
await app.register(cors, {
    origin: [
        'http://localhost:5173',
        'http://127.0.0.1:5173'
    ],
    methods: [
        'GET',
        'POST',
        'PATCH',
        'DELETE',
        'OPTIONS'
    ],
    allowedHeaders: [
        'Content-Type',
        'Authorization'
    ]
});
*/
await app.register(cors, {
    origin: (origin, cb) => {
        // Permite peticiones sin origin (como curl/healthchecks), localhost, FRONTEND_URL o cualquier subdominio .amplifyapp.com
        if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.amplifyapp.com')) {
            cb(null, true);
            return;
        }
        cb(new Error('Not allowed by CORS'), false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
});
//


app.get('/', async () => ({
    name: 'React + Fastify + PostgreSQL API',
    status: 'running'
}));

app.get('/health', async () => ({
    status: 'ok'
}));

await app.register(tasksRoutes);

app.setErrorHandler((error: Error & { validation?: unknown }, request, reply) =>
{
    request.log.error(error);

    if (error.validation)
    {
        return reply.code(400).send({
            error: 'Invalid request.',
            details: error.message
        });
    }

    return reply.code(500).send({
        error: 'An unexpected server error occurred.'
    });
});

app.addHook('onClose', async () =>
{
    await prisma.$disconnect();
});

const start = async () =>
{
    try
    {
        await prisma.$connect();

        const port = Number(process.env.PORT ?? 3000);

        await app.listen({
            host: '0.0.0.0', //MODIFIED: 127.0.0.1
            port
        });
    }
    catch (error)
    {
        app.log.error(error);
        await prisma.$disconnect();
        process.exit(1);
    }
};

void start();
