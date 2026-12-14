import type { FastifyPluginAsync } from 'fastify';

import { randomBytes } from 'node:crypto';

import { createAccount, deleteAccount, setEmail, setPassword } from '../cognito.js';
import { USER_ROLES, type UserRole } from '../constants.js';
import { prisma } from '../database.js';
import { HttpError } from '../db-errors.js';
import { broadcastRealtime } from '../realtime.js';
import { parsePositiveIntId } from '../utils.js';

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
    app.get('/api/me', async (request) =>
        prisma.app_user.findUniqueOrThrow({
            where: { id: request.actor.id },
            select: USER_PUBLIC_SELECT
        })
    );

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
            where: {
                AND: [
                    request.query.role ? { role: request.query.role } : {},
                    // Secretaries only see the accounts they manage
                    request.actor.role === 'Secretary' ? { role: { in: ['Educator', 'Student'] } } : {}
                ]
            },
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
                    password: { type: 'string', minLength: 8, maxLength: 200 },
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

        // A duplicate email fails on the insert, before Cognito is touched
        const user = await prisma.$transaction(async (tx) =>
        {
            const row = await tx.app_user.create({
                data: { name, email, role: request.body.role },
                select: USER_PUBLIC_SELECT
            });
            const sub = await createAccount(email, request.body.password);
            await tx.app_user.update({ where: { id: row.id }, data: { cognito_sub: sub } });
            return row;
        }, { timeout: 15_000 });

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
                    password: { type: 'string', minLength: 8, maxLength: 200 },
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

        const { name, password, role } = request.body;
        const email = request.body.email?.trim();

        const updated = await prisma.$transaction(async (tx) =>
        {
            const before = await tx.app_user.findUniqueOrThrow({ where: { id } });
            const row = await tx.app_user.update({
                where: { id },
                data: { name: name?.trim(), email, role },
                select: USER_PUBLIC_SELECT
            });

            let sub = before.cognito_sub;
            if (sub && email && email !== before.email) await setEmail(sub, email);
            if (password !== undefined)
            {
                // Someone else's password is temporary; your own stays
                const permanent = id === request.actor.id;
                if (!sub)
                {
                    sub = await createAccount(row.email, `Tmp-${randomBytes(12).toString('base64url')}7a`);
                    await tx.app_user.update({ where: { id }, data: { cognito_sub: sub } });
                }
                await setPassword(sub, password, permanent);
            }
            return row;
        }, { timeout: 15_000 });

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
        await prisma.$transaction(async (tx) =>
        {
            // Fails with 409 if the user still has reservations
            const row = await tx.app_user.delete({ where: { id } });
            if (row.cognito_sub) await deleteAccount(row.cognito_sub);
        }, { timeout: 15_000 });
        broadcastRealtime({
            type: 'users:changed',
            action: 'deleted',
            userId: id
        });
        return reply.code(204).send();
    });
};

export default usersRoutes;
