import type { FastifyPluginAsync } from 'fastify';

import {
    RESOURCE_PERMISSIONS,
    RESOURCE_TYPES,
    type ResourcePermission,
    type ResourceType
} from '../constants.js';
import { prisma, type DbClient } from '../database.js';
import { HttpError } from '../db-errors.js';
import { broadcastRealtime } from '../realtime.js';
import { parsePositiveIntId } from '../utils.js';

type CreateRoomBody = {
    name: string;
    permission: ResourcePermission;
    is_out_of_service?: boolean;
};

type UpdateRoomBody = {
    name?: string;
    permission?: ResourcePermission;
    is_out_of_service?: boolean;
};

type CreateInternalBody = {
    name: string;
};

type UpdateInternalBody = {
    name?: string;
};

type CreateExternalBody = {
    name: string;
    permission: ResourcePermission;
    unit_count: number;
    out_of_service_count?: number;
};

type UpdateExternalBody = {
    name?: string;
    permission?: ResourcePermission;
    unit_count?: number;
    out_of_service_count?: number;
};

type ListResourcesQuery = {
    type?: ResourceType;
};

type AccessQuery = {
    userId: string;
};

type IdParams = {
    id: string;
};

const RESOURCE_INCLUDE = {
    room: true,
    internal_resource: {
        include: {
            internal_resource_rooms: {
                select: {
                    unit_count: true,
                    out_of_service_count: true
                }
            }
        }
    },
    external_resource: true
} as const;

function assertNonEmptyName(name: string): string
{
    const trimmed = name.trim();
    if (!trimmed)
    {
        throw new HttpError(400, 'Resource name cannot be empty.');
    }
    return trimmed;
}

function formatResource(
    row: {
        id: bigint;
        resource_type: ResourceType;
        name: string;
        room: { permission: ResourcePermission; is_out_of_service: boolean } | null;
        internal_resource: {
            internal_resource_rooms: Array<{
                unit_count: number;
                out_of_service_count: number;
            }>;
        } | null;
        external_resource: {
            permission: ResourcePermission;
            unit_count: number;
            out_of_service_count: number;
        } | null;
    },
    capacity: bigint | null
)
{
    const base = {
        id: row.id,
        resource_type: row.resource_type,
        name: row.name,
        capacity
    };

    if (row.resource_type === 'Room' && row.room)
    {
        return {
            ...base,
            permission: row.room.permission,
            is_out_of_service: row.room.is_out_of_service
        };
    }

    if (row.resource_type === 'InternalResource' && row.internal_resource)
    {
        const totalUnits = row.internal_resource.internal_resource_rooms.reduce(
            (sum, r) => sum + r.unit_count,
            0
        );
        const outOfServiceCount =
            row.internal_resource.internal_resource_rooms.reduce(
                (sum, r) => sum + r.out_of_service_count,
                0
            );
        return {
            ...base,
            room_count: row.internal_resource.internal_resource_rooms.length,
            unit_count: totalUnits,
            out_of_service_count: outOfServiceCount
        };
    }

    if (row.resource_type === 'ExternalResource' && row.external_resource)
    {
        return {
            ...base,
            permission: row.external_resource.permission,
            unit_count: row.external_resource.unit_count,
            out_of_service_count: row.external_resource.out_of_service_count
        };
    }

    return base;
}

async function fetchResource(db: DbClient, id: bigint)
{
    const [row, capRows] = await Promise.all([
        db.resource.findUnique({
            where: { id },
            include: RESOURCE_INCLUDE
        }),
        db.$queryRaw<Array<{ capacity: bigint | null }>>`
            SELECT resource_capacity(${id}) AS capacity
        `
    ]);

    if (!row)
    {
        throw new HttpError(404, `Resource ${id} not found.`);
    }

    return formatResource(row, capRows[0]?.capacity ?? null);
}

const resourcesRoutes: FastifyPluginAsync = async (app) =>
{
    app.get<{ Querystring: ListResourcesQuery }>('/api/resources', {
        schema: {
            querystring: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    type: { type: 'string', enum: [...RESOURCE_TYPES] }
                }
            }
        }
    }, async (request) =>
    {
        const [rows, capacities] = await Promise.all([
            prisma.resource.findMany({
                where: request.query.type ? { resource_type: request.query.type } : undefined,
                include: RESOURCE_INCLUDE,
                orderBy: { id: 'asc' }
            }),
            prisma.$queryRaw<Array<{ id: bigint; capacity: bigint | null }>>`
                SELECT id, resource_capacity(id) AS capacity FROM resource
            `
        ]);

        const capacityMap = new Map<bigint, bigint | null>();
        for (const item of capacities)
        {
            capacityMap.set(item.id, item.capacity);
        }

        return rows.map((row) => formatResource(row, capacityMap.get(row.id) ?? null));
    });

    app.get<{ Params: IdParams }>('/api/resources/:id', async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);
        const resource = await fetchResource(prisma, id);

        if (resource.resource_type === 'Room')
        {
            const [internalAllocs, externalAllocs] = await Promise.all([
                prisma.internal_resource_room.findMany({
                    where: { room_id: id },
                    include: {
                        internal_resource: {
                            include: { resource: { select: { name: true } } }
                        }
                    },
                    orderBy: { internal_resource_id: 'asc' }
                }),
                prisma.external_resource_room.findMany({
                    where: { room_id: id },
                    include: {
                        external_resource: {
                            include: { resource: { select: { name: true } } }
                        }
                    },
                    orderBy: { external_resource_id: 'asc' }
                })
            ]);

            return {
                ...resource,
                internal_allocations: internalAllocs.map((al) => ({
                    internal_resource_id: al.internal_resource_id,
                    internal_resource_name: al.internal_resource.resource.name,
                    unit_count: al.unit_count,
                    out_of_service_count: al.out_of_service_count
                })),
                external_allocations: externalAllocs.map((al) => ({
                    external_resource_id: al.external_resource_id,
                    external_resource_name: al.external_resource.resource.name,
                    unit_count: al.unit_count,
                    out_of_service_count: al.out_of_service_count
                }))
            };
        }

        if (resource.resource_type === 'InternalResource')
        {
            const allocations = await prisma.internal_resource_room.findMany({
                where: { internal_resource_id: id },
                include: {
                    room: {
                        include: { resource: { select: { name: true } } }
                    }
                },
                orderBy: { room_id: 'asc' }
            });

            return {
                ...resource,
                room_allocations: allocations.map((al) => ({
                    room_id: al.room_id,
                    room_name: al.room.resource.name,
                    unit_count: al.unit_count,
                    out_of_service_count: al.out_of_service_count
                }))
            };
        }

        if (resource.resource_type === 'ExternalResource')
        {
            const allocations = await prisma.external_resource_room.findMany({
                where: { external_resource_id: id },
                include: {
                    room: {
                        include: { resource: { select: { name: true } } }
                    }
                },
                orderBy: { room_id: 'asc' }
            });

            return {
                ...resource,
                room_allocations: allocations.map((al) => ({
                    room_id: al.room_id,
                    room_name: al.room.resource.name,
                    unit_count: al.unit_count,
                    out_of_service_count: al.out_of_service_count
                }))
            };
        }

        return resource;
    });

    app.get<{ Params: IdParams; Querystring: AccessQuery }>('/api/resources/:id/access', {
        schema: {
            querystring: {
                type: 'object',
                required: ['userId'],
                additionalProperties: false,
                properties: {
                    userId: { type: 'string', pattern: '^[1-9]\\d*$' }
                }
            }
        }
    }, async (request) =>
    {
        const resourceId = parsePositiveIntId(request.params.id);
        const userId = parsePositiveIntId(request.query.userId, 'userId');

        const [user, accessRows] = await Promise.all([
            prisma.app_user.findUnique({
                where: { id: userId },
                select: { id: true, name: true, role: true }
            }),
            prisma.$queryRaw<
                Array<{
                    id: bigint;
                    name: string;
                    resource_type: ResourceType;
                    access: string | null;
                    capacity: bigint | null;
                }>
            >`
                SELECT id, name, resource_type,
                       user_access(${userId}, id) AS access,
                       resource_capacity(id) AS capacity
                  FROM resource
                 WHERE id = ${resourceId}
            `
        ]);

        if (!user)
        {
            throw new HttpError(404, `User ${userId} not found.`);
        }

        if (accessRows.length === 0)
        {
            throw new HttpError(404, `Resource ${resourceId} not found.`);
        }

        return {
            user,
            resource: accessRows[0]
        };
    });

    app.post<{ Body: CreateRoomBody }>('/api/resources/rooms', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'permission'],
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 },
                    permission: { type: 'string', enum: [...RESOURCE_PERMISSIONS] },
                    is_out_of_service: { type: 'boolean' }
                }
            }
        }
    }, async (request, reply) =>
    {
        const name = assertNonEmptyName(request.body.name);
        const isOutOfService = request.body.is_out_of_service ?? false;

        const created = await prisma.$transaction(async (tx) =>
        {
            const base = await tx.resource.create({
                data: {
                    resource_type: 'Room',
                    name
                }
            });

            await tx.room.create({
                data: {
                    resource_id: base.id,
                    permission: request.body.permission,
                    is_out_of_service: isOutOfService
                }
            });

            return fetchResource(tx, base.id);
        });

        broadcastRealtime({
            type: 'resources:changed',
            action: 'created',
            resourceId: created.id
        });

        return reply.code(201).send(created);
    });

    app.patch<{ Params: IdParams; Body: UpdateRoomBody }>('/api/resources/rooms/:id', {
        schema: {
            body: {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 },
                    permission: { type: 'string', enum: [...RESOURCE_PERMISSIONS] },
                    is_out_of_service: { type: 'boolean' }
                }
            }
        }
    }, async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);

        const updated = await prisma.$transaction(async (tx) =>
        {
            const existing = await fetchResource(tx, id);
            if (existing.resource_type !== 'Room')
            {
                throw new HttpError(400, `Resource ${id} is a ${existing.resource_type}, not a Room.`);
            }

            if (request.body.name !== undefined)
            {
                await tx.resource.update({
                    where: { id },
                    data: { name: assertNonEmptyName(request.body.name) }
                });
            }

            if (
                request.body.permission !== undefined ||
                request.body.is_out_of_service !== undefined
            )
            {
                await tx.room.update({
                    where: { resource_id: id },
                    data: {
                        ...(request.body.permission !== undefined
                            ? { permission: request.body.permission }
                            : {}),
                        ...(request.body.is_out_of_service !== undefined
                            ? { is_out_of_service: request.body.is_out_of_service }
                            : {})
                    }
                });
            }

            return fetchResource(tx, id);
        });

        broadcastRealtime({
            type: 'resources:changed',
            action: 'updated',
            resourceId: id
        });

        return updated;
    });

    app.post<{ Body: CreateInternalBody }>('/api/resources/internal', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['name'],
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 }
                }
            }
        }
    }, async (request, reply) =>
    {
        const name = assertNonEmptyName(request.body.name);

        const created = await prisma.$transaction(async (tx) =>
        {
            const base = await tx.resource.create({
                data: {
                    resource_type: 'InternalResource',
                    name
                }
            });

            await tx.internal_resource.create({
                data: {
                    resource_id: base.id
                }
            });

            return fetchResource(tx, base.id);
        });

        broadcastRealtime({
            type: 'resources:changed',
            action: 'created',
            resourceId: created.id
        });

        return reply.code(201).send(created);
    });

    app.patch<{ Params: IdParams; Body: UpdateInternalBody }>('/api/resources/internal/:id', {
        schema: {
            body: {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 }
                }
            }
        }
    }, async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);

        const updated = await prisma.$transaction(async (tx) =>
        {
            const existing = await fetchResource(tx, id);
            if (existing.resource_type !== 'InternalResource')
            {
                throw new HttpError(
                    400,
                    `Resource ${id} is a ${existing.resource_type}, not an InternalResource.`
                );
            }

            if (request.body.name !== undefined)
            {
                await tx.resource.update({
                    where: { id },
                    data: { name: assertNonEmptyName(request.body.name) }
                });
            }

            return fetchResource(tx, id);
        });

        broadcastRealtime({
            type: 'resources:changed',
            action: 'updated',
            resourceId: id
        });

        return updated;
    });

    app.post<{ Body: CreateExternalBody }>('/api/resources/external', {
        schema: {
            body: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'permission', 'unit_count'],
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 },
                    permission: { type: 'string', enum: [...RESOURCE_PERMISSIONS] },
                    unit_count: { type: 'integer', minimum: 0 },
                    out_of_service_count: { type: 'integer', minimum: 0 }
                }
            }
        }
    }, async (request, reply) =>
    {
        const name = assertNonEmptyName(request.body.name);
        const outOfServiceCount = request.body.out_of_service_count ?? 0;

        const created = await prisma.$transaction(async (tx) =>
        {
            const base = await tx.resource.create({
                data: {
                    resource_type: 'ExternalResource',
                    name
                }
            });

            await tx.external_resource.create({
                data: {
                    resource_id: base.id,
                    permission: request.body.permission,
                    unit_count: request.body.unit_count,
                    out_of_service_count: outOfServiceCount
                }
            });

            return fetchResource(tx, base.id);
        });

        broadcastRealtime({
            type: 'resources:changed',
            action: 'created',
            resourceId: created.id
        });

        return reply.code(201).send(created);
    });

    app.patch<{ Params: IdParams; Body: UpdateExternalBody }>('/api/resources/external/:id', {
        schema: {
            body: {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: {
                    name: { type: 'string', minLength: 1, maxLength: 200 },
                    permission: { type: 'string', enum: [...RESOURCE_PERMISSIONS] },
                    unit_count: { type: 'integer', minimum: 0 },
                    out_of_service_count: { type: 'integer', minimum: 0 }
                }
            }
        }
    }, async (request) =>
    {
        const id = parsePositiveIntId(request.params.id);

        const updated = await prisma.$transaction(async (tx) =>
        {
            const existing = await fetchResource(tx, id);
            if (existing.resource_type !== 'ExternalResource')
            {
                throw new HttpError(
                    400,
                    `Resource ${id} is a ${existing.resource_type}, not an ExternalResource.`
                );
            }

            if (request.body.name !== undefined)
            {
                await tx.resource.update({
                    where: { id },
                    data: { name: assertNonEmptyName(request.body.name) }
                });
            }

            if (
                request.body.permission !== undefined ||
                request.body.unit_count !== undefined ||
                request.body.out_of_service_count !== undefined
            )
            {
                await tx.external_resource.update({
                    where: { resource_id: id },
                    data: {
                        ...(request.body.permission !== undefined
                            ? { permission: request.body.permission }
                            : {}),
                        ...(request.body.unit_count !== undefined
                            ? { unit_count: request.body.unit_count }
                            : {}),
                        ...(request.body.out_of_service_count !== undefined
                            ? { out_of_service_count: request.body.out_of_service_count }
                            : {})
                    }
                });
            }

            return fetchResource(tx, id);
        });

        broadcastRealtime({
            type: 'resources:changed',
            action: 'updated',
            resourceId: id
        });

        return updated;
    });

    app.delete<{ Params: IdParams }>('/api/resources/:id', async (request, reply) =>
    {
        const id = parsePositiveIntId(request.params.id);
        await prisma.resource.delete({ where: { id } });
        broadcastRealtime({
            type: 'resources:changed',
            action: 'deleted',
            resourceId: id
        });
        return reply.code(204).send();
    });
};

export default resourcesRoutes;
