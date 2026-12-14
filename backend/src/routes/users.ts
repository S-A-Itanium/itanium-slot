import type { FastifyPluginAsync } from 'fastify';

import { USER_ROLES, type UserRole } from '../constants.js';
import { prisma } from '../database.js';
import { HttpError } from '../db-errors.js';
import { broadcastRealtime } from '../realtime.js';
import { hashPassword, parsePositiveIntId, verifyPassword } from '../utils.js';

type LoginBody = {
    email: string;
    password: string;
};

type CreateUserBody = {
    name: string;
    email: string;
    password: string;
    role: UserRole;
};

type UpdateUserBody = {
    name?: string;
    email?: string;
    password?: string;
    role?: UserRole;
};

type ListUsersQuery = {
    role?: UserRole;
};

type IdParams = {
    id: string;
};

const USER_PUBLIC_SELECT = {
    id: true,
    name: true,
    email: true,
    role: true
} as const;

const usersRoutes: FastifyPluginAsync = async (app) =>
{
    app.post<{ Body: LoginBody }>('/api/auth/login', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['email', 'password'],
                properties: {
                    email: { type: 'string', minLength: 1, maxLength: 320 },
                    password: { type: 'string', minLength: 1, maxLength: 200 }
                }
            }
        }
    }, async (request) =>
    {
        const email = request.body.email.trim();
        if (!email)
        {
            throw new HttpError(400, 'Email cannot be empty.');
        }

        const user = await prisma.app_user.findFirst({
            where: {
                email: {
                    equals: email,
                    mode: 'insensitive'
                }
            }
        });

        if (!user || !verifyPassword(request.body.password, user.password_hash))
        {
            throw new HttpError(401, 'Invalid email or password.');
        }

        return {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role
        };
    });

    app.get<{ Querystring: ListUsersQuery }>('/api/users', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    role: { type: 'string', enum: [...USER_ROLES] }
                }
            }
        }
    }, async (request) =>
    {
        return prisma.app_user.findMany({
            where: request.query.role ? { role: request.query.role } : undefined,
            select: USER_PUBLIC_SELECT,
            orderBy: { id: 'asc' }
        });
    });

    app.get<{ Params: IdParams }>('/api/users/:id', async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);
        const user = await prisma.app_user.findUnique({
            where: { id },
            select: USER_PUBLIC_SELECT
        });

        if (!user)
        {
            throw new HttpError(404, `User ${id} not found.`);
        }

        return user;
    });

    app.post<{ Body: CreateUserBody }>('/api/users', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'email', 'password', 'role'],
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 },
                    email: { type: 'string', minLength: 3, maxLength: 320 },
                    password: { type: 'string', minLength: 4, maxLength: 200 },
                    role: { type: 'string', enum: [...USER_ROLES] }
                }
            }
        }
    }, async (request, reply) =>
    {
        const name = request.body.name.trim();
        const email = request.body.email.trim();

        if (!name || !email)
        {
            throw new HttpError(400, 'Name and email cannot be empty.');
        }

        const user = await prisma.app_user.create({
            data: {
                name,
                email,
                password_hash: hashPassword(request.body.password),
                role: request.body.role
            },
            select: USER_PUBLIC_SELECT
        });

        broadcastRealtime({
            type: 'users:changed',
            action: 'created',
            userId: user.id
        });

        return reply.code(201).send(user);
    });

    app.patch<{ Params: IdParams; Body: UpdateUserBody }>('/api/users/:id', {
        schema: {
            body: {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 },
                    email: { type: 'string', minLength: 3, maxLength: 320 },
                    password: { type: 'string', minLength: 4, maxLength: 200 },
                    role: { type: 'string', enum: [...USER_ROLES] }
                }
            }
        }
    }, async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);

        if (request.body.name !== undefined && !request.body.name.trim())
        {
            throw new HttpError(400, 'Name cannot be empty.');
        }

        if (request.body.email !== undefined && !request.body.email.trim())
        {
            throw new HttpError(400, 'Email cannot be empty.');
        }

        const updated = await prisma.app_user.update({
            where: { id },
            data: {
                ...(request.body.name !== undefined ? { name: request.body.name.trim() } : {}),
                ...(request.body.email !== undefined ? { email: request.body.email.trim() } : {}),
                ...(request.body.password !== undefined
                    ? { password_hash: hashPassword(request.body.password) }
                    : {}),
                ...(request.body.role !== undefined ? { role: request.body.role } : {})
            },
            select: USER_PUBLIC_SELECT
        });

        broadcastRealtime({
            type: 'users:changed',
            action: 'updated',
            userId: updated.id
        });

        return updated;
    });

    app.delete<{ Params: IdParams }>('/api/users/:id', async (request, reply) =>
    {
        const id = parsePositiveIntId(request.params.id);
        await prisma.app_user.delete({ where: { id } });
        broadcastRealtime({
            type: 'users:changed',
            action: 'deleted',
            userId: id
        });
        return reply.code(204).send();
    });
};

export default usersRoutes;
