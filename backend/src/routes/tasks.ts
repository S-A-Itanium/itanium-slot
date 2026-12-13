import type { FastifyPluginAsync } from 'fastify';

import { prisma } from '../database.js';

type CreateTaskBody = {
    title: string;
    description?: string;
};

type UpdateTaskBody = {
    title?: string;
    description?: string | null;
    completed?: boolean;
};

type TaskParams = {
    id: string;
};

const tasksRoutes: FastifyPluginAsync = async (app) =>
{
    app.get('/api/tasks', async () =>
    {
        return prisma.task.findMany({
            orderBy: {
                createdAt: 'desc'
            }
        });
    });

    app.post<{ Body: CreateTaskBody }>('/api/tasks', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['title'],
                properties: {
                    title: {
                        type: 'string',
                        minLength: 1,
                        maxLength: 200
                    },
                    description: {
                        type: 'string',
                        maxLength: 2000
                    }
                }
            }
        }
    }, async (request, reply) =>
    {
        const title = request.body.title.trim();

        if (!title)
        {
            return reply.code(400).send({
                error: 'Task title cannot be empty.'
            });
        }

        const task = await prisma.task.create({
            data: {
                title,
                description: request.body.description?.trim() || null
            }
        });

        return reply.code(201).send(task);
    });

    app.patch<{ Params: TaskParams; Body: UpdateTaskBody }>('/api/tasks/:id', {
        schema: {
            params: {
                type: 'object',
                required: ['id'],
                properties: {
                    id: { type: 'string', format: 'uuid' }
                }
            },
            body: {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: {
                    title: {
                        type: 'string',
                        minLength: 1,
                        maxLength: 200
                    },
                    description: {
                        anyOf: [
                            { type: 'string', maxLength: 2000 },
                            { type: 'null' }
                        ]
                    },
                    completed: {
                        type: 'boolean'
                    }
                }
            }
        }
    }, async (request, reply) =>
    {
        const existing = await prisma.task.findUnique({
            where: { id: request.params.id }
        });

        if (!existing)
        {
            return reply.code(404).send({ error: 'Task not found.' });
        }

        if (request.body.title !== undefined && !request.body.title.trim())
        {
            return reply.code(400).send({ error: 'Task title cannot be empty.' });
        }

        const task = await prisma.task.update({
            where: { id: request.params.id },
            data: {
                ...(request.body.title !== undefined
                    ? { title: request.body.title.trim() }
                    : {}),
                ...(request.body.description !== undefined
                    ? { description: request.body.description?.trim() || null }
                    : {}),
                ...(request.body.completed !== undefined
                    ? { completed: request.body.completed }
                    : {})
            }
        });

        return task;
    });

    app.delete<{ Params: TaskParams }>('/api/tasks/:id', {
        schema: {
            params: {
                type: 'object',
                required: ['id'],
                properties: {
                    id: { type: 'string', format: 'uuid' }
                }
            }
        }
    }, async (request, reply) =>
    {
        const existing = await prisma.task.findUnique({
            where: { id: request.params.id }
        });

        if (!existing)
        {
            return reply.code(404).send({ error: 'Task not found.' });
        }

        await prisma.task.delete({
            where: { id: request.params.id }
        });

        return reply.code(204).send();
    });
};

export default tasksRoutes;
