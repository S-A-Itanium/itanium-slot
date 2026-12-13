import type { FastifyPluginAsync } from 'fastify';

import {
    ACCESS_LEVELS,
    RESERVATION_REQUEST_STATUSES,
    RESERVATION_STATUSES,
    RESOURCE_PERMISSIONS,
    RESOURCE_TYPES,
    USER_ROLES
} from '../constants.js';
import { prisma } from '../database.js';

const metaRoutes: FastifyPluginAsync = async (app) =>
{
    app.get('/api/meta', async () =>
    {
        const [
            permissionMatrix,
            appUserCount,
            resourceCount,
            roomCount,
            internalResourceCount,
            externalResourceCount,
            allocationCount,
            classPeriodCount,
            scheduledPeriodCount,
            reservationRequestCount,
            reservationCount
        ] = await Promise.all([
            prisma.permission_matrix.findMany({
                orderBy: [{ permission: 'asc' }, { role: 'asc' }]
            }),
            prisma.app_user.count(),
            prisma.resource.count(),
            prisma.room.count(),
            prisma.internal_resource.count(),
            prisma.external_resource.count(),
            prisma.external_resource_room.count(),
            prisma.class_period.count(),
            prisma.scheduled_period.count(),
            prisma.reservation_request.count(),
            prisma.reservation.count()
        ]);

        return {
            enums: {
                user_role: USER_ROLES,
                resource_type: RESOURCE_TYPES,
                resource_permission: RESOURCE_PERMISSIONS,
                access_level: ACCESS_LEVELS,
                reservation_status: RESERVATION_STATUSES,
                reservation_request_status: RESERVATION_REQUEST_STATUSES
            },
            permission_matrix: permissionMatrix,
            counts: {
                app_user: appUserCount,
                resource: resourceCount,
                room: roomCount,
                internal_resource: internalResourceCount,
                external_resource: externalResourceCount,
                external_resource_room: allocationCount,
                class_period: classPeriodCount,
                scheduled_period: scheduledPeriodCount,
                reservation_request: reservationRequestCount,
                reservation: reservationCount
            }
        };
    });

    app.get('/api/permission-matrix', async () =>
    {
        return prisma.permission_matrix.findMany({
            orderBy: [{ permission: 'asc' }, { role: 'asc' }]
        });
    });
};

export default metaRoutes;
