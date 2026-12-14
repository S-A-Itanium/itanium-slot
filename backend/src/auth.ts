import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { FastifyRequest } from 'fastify';

import { CLIENT_ID, USER_POOL_ID } from './cognito.js';
import type { UserRole } from './constants.js';
import { prisma } from './database.js';
import { HttpError } from './db-errors.js';
import { parsePositiveIntId } from './utils.js';

declare module 'fastify'
{
    interface FastifyRequest
    {
        actor: { id: bigint; role: UserRole };
    }
}

const verifier = CognitoJwtVerifier.create({
    userPoolId: USER_POOL_ID,
    clientId: CLIENT_ID,
    tokenUse: 'access'
});

const PUBLIC_ROUTES = new Set(['/', '/health', '/api/time', '/ws']);

export async function authenticate(request: FastifyRequest)
{
    const url = request.routeOptions.url;
    if (request.method === 'OPTIONS' || !url || PUBLIC_ROUTES.has(url)) return;

    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new HttpError(401, 'Sign in required.');

    let sub: string;
    try
    {
        sub = (await verifier.verify(token)).sub;
    }
    catch
    {
        throw new HttpError(401, 'Your session is invalid or has expired.');
    }

    // The role is read from the database on every request, so changes apply at once
    const user = await prisma.app_user.findUnique({
        where: { cognito_sub: sub },
        select: { id: true, role: true }
    });
    if (!user) throw new HttpError(403, 'This sign-in has no account in the system.');
    request.actor = user;
}

const forbid = (allowed: boolean) =>
{
    if (!allowed) throw new HttpError(403, 'You do not have permission to do that.');
};

export const isManagedRole = (role: unknown) => role === 'Educator' || role === 'Student';

/** Every access rule lives here. Unlisted writes are Administrator only. */
export async function authorize(request: FastifyRequest)
{
    const url = request.routeOptions.url;
    if (request.method === 'OPTIONS' || !url || PUBLIC_ROUTES.has(url)) return;

    const { id: me, role } = request.actor;
    const admin = role === 'Administrator';
    const staff = admin || role === 'Secretary';
    const body = (request.body ?? {}) as Record<string, unknown>;
    const query = (request.query ?? {}) as Record<string, string | undefined>;
    const params = request.params as { id?: string; bookingId?: string };
    const isMe = (value: unknown) => String(value) === String(me);
    const rowId = () => parsePositiveIntId(params.id ?? '');

    switch (`${request.method} ${url}`)
    {
        case 'GET /api/users':
            return forbid(staff);
        case 'GET /api/users/:id':
            return forbid(staff || isMe(params.id));
        case 'POST /api/users':
            return forbid(admin || (staff && isManagedRole(body.role)));
        case 'PATCH /api/users/:id':
        case 'DELETE /api/users/:id':
        {
            forbid(staff);
            if (request.method === 'DELETE' && isMe(params.id))
            {
                throw new HttpError(409, 'You cannot delete your own account.');
            }
            if (admin) return;
            const target = await prisma.app_user.findUnique({ where: { id: rowId() }, select: { role: true } });
            return forbid(
                (!target || isManagedRole(target.role)) &&
                (body.role === undefined || isManagedRole(body.role))
            );
        }
        case 'GET /api/resources/:id/access':
            return forbid(staff || isMe(query.userId));
        case 'GET /api/reservation-requests':
            if (!staff) query.requesterId = String(me);
            return;
        case 'GET /api/reservation-requests/:id':
        case 'DELETE /api/reservation-requests/:id':
        {
            const row = await prisma.reservation_request.findUnique({ where: { id: rowId() }, select: { requester_id: true } });
            return forbid(!row || isMe(row.requester_id) || (request.method === 'GET' ? staff : admin));
        }
        case 'POST /api/reservation-requests':
            return forbid(admin || isMe(body.requester_id));
        case 'PATCH /api/reservation-requests/:id/answer':
            forbid(role === 'Secretary');
            body.answered_by_id = Number(me);
            return;
        case 'POST /api/reservations':
        case 'POST /api/bookings':
            return forbid(admin || isMe(body.user_id));
        case 'PUT /api/reservations/:id/periods':
        case 'DELETE /api/reservations/:id':
        {
            const row = await prisma.reservation.findUnique({ where: { id: rowId() }, select: { user_id: true } });
            return forbid(admin || !row || isMe(row.user_id));
        }
        case 'PUT /api/bookings/:bookingId/periods':
        case 'DELETE /api/bookings/:bookingId':
        {
            const row = await prisma.reservation.findFirst({ where: { booking_id: params.bookingId }, select: { user_id: true } });
            return forbid(admin || !row || isMe(row.user_id));
        }
        case 'POST /api/scheduled-periods':
            return;
        case 'PATCH /api/reservations/:id/status':
            return forbid(staff);
        default:
            if (request.method === 'GET' || request.method === 'HEAD') return;
            // Resources, room assignments and the timetable are managed by staff
            forbid(/^\/api\/(resources|internal-allocations|class-periods|scheduled-periods)/.test(url) ? staff : admin);
    }
}
