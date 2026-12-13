import type {
    Allocation,
    ClassPeriod,
    InternalAllocation,
    MetaResponse,
    PermissionMatrixRow,
    Reservation,
    ReservationRequestDetail,
    ReservationRequestStatus,
    ReservationRequestSummary,
    ReservationStatus,
    Resource,
    ResourceDetail,
    ResourcePermission,
    ResourceType,
    ScheduledPeriod,
    User,
    UserRole
} from '../types/domain';

export const DEFAULT_API_URL = (
    import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3000'
).replace(/\/$/, '');

export class ApiError extends Error
{
    readonly status: number;

    constructor(status: number, message: string)
    {
        super(message);
        this.status = status;
    }
}

function humanizeServerError(status: number, rawMessage: string, code?: string): string
{
    const lower = rawMessage.toLowerCase();

    if (lower.includes('invalid email or password'))
    {
        return 'Invalid email or password.';
    }
    if (lower.includes('not available in scheduled period'))
    {
        return 'One or more selected time slots are no longer available for this resource.';
    }
    if (lower.includes('out of service or has too few units'))
    {
        return 'This resource is out of service or does not have enough available units.';
    }
    if (lower.includes('may not reserve or request'))
    {
        return 'Your account does not have permission to reserve this resource.';
    }
    if (lower.includes('already been answered'))
    {
        return 'This reservation request has already been answered.';
    }
    if (lower.includes('only a secretary can answer'))
    {
        return 'Only a Secretary can approve or decline reservation requests.';
    }
    if (lower.includes('periods cannot be changed after a request is answered'))
    {
        return 'Periods cannot be modified after a reservation request has been answered.';
    }
    if (lower.includes('do not match its totals'))
    {
        return 'Room placements exceed the resource total or out-of-service unit counts.';
    }
    if (lower.includes('class_period') || code === '23P01')
    {
        return 'This time window overlaps an existing class period.';
    }
    if (
        lower.includes('still referenced') ||
        lower.includes('foreign key') ||
        code === '23503' ||
        code === 'P2003'
    )
    {
        return 'This item cannot be removed because it is currently in use by existing records.';
    }
    if (
        lower.includes('unique') ||
        lower.includes('already exists') ||
        code === '23505' ||
        code === 'P2002'
    )
    {
        return 'An entry with these details already exists.';
    }
    if (lower.includes('out_of_service_count'))
    {
        return 'Out-of-service count cannot exceed the total unit count.';
    }
    if (status === 404)
    {
        return 'The requested record could not be found.';
    }
    if (status >= 500)
    {
        return 'Something went wrong on the server. Please try again.';
    }
    return rawMessage;
}

async function request<T>(
    baseUrl: string,
    path: string,
    options: {
        method?: string;
        body?: unknown;
    } = {}
): Promise<T>
{
    const url = `${baseUrl.replace(/\/$/, '')}${path}`;
    const headers: Record<string, string> = {};
    let serializedBody: string | undefined;

    if (options.body !== undefined)
    {
        headers['Content-Type'] = 'application/json';
        serializedBody = JSON.stringify(options.body);
    }

    let response: Response;
    try
    {
        response = await fetch(url, {
            method: options.method ?? 'GET',
            headers,
            body: serializedBody
        });
    }
    catch
    {
        throw new ApiError(
            0,
            'Unable to reach the server. Please check your connection and try again.'
        );
    }

    if (response.status === 204)
    {
        return undefined as T;
    }

    const text = await response.text();
    let parsed: Record<string, unknown> | null = null;
    if (text.trim())
    {
        try
        {
            parsed = JSON.parse(text) as Record<string, unknown>;
        }
        catch
        {
            parsed = null;
        }
    }

    if (!response.ok)
    {
        const rawMessage =
            (parsed && typeof parsed.error === 'string' && parsed.error) ||
            response.statusText ||
            'Request failed.';
        const code = parsed && typeof parsed.code === 'string' ? parsed.code : undefined;

        throw new ApiError(
            response.status,
            humanizeServerError(response.status, rawMessage, code)
        );
    }

    return parsed as T;
}

export function createApiClient(baseUrl: string = DEFAULT_API_URL)
{
    return {
        health: () =>
            request<{ status: string }>(baseUrl, '/health'),

        getServerTime: () =>
            request<{ serverTime: string }>(baseUrl, '/api/time'),

        getMeta: () => request<MetaResponse>(baseUrl, '/api/meta'),

        getPermissionMatrix: () =>
            request<PermissionMatrixRow[]>(baseUrl, '/api/permission-matrix'),

        login: (email: string, password: string) =>
            request<User>(baseUrl, '/api/auth/login', {
                method: 'POST',
                body: { email, password }
            }),

        listUsers: (role?: UserRole) =>
            request<User[]>(
                baseUrl,
                role ? `/api/users?role=${encodeURIComponent(role)}` : '/api/users'
            ),

        getUser: (id: number) => request<User>(baseUrl, `/api/users/${id}`),

        createUser: (input: {
            name: string;
            email: string;
            password: string;
            role: UserRole;
        }) =>
            request<User>(baseUrl, '/api/users', {
                method: 'POST',
                body: input
            }),

        updateUser: (
            id: number,
            input: {
                name?: string;
                email?: string;
                password?: string;
                role?: UserRole;
            }
        ) =>
            request<User>(baseUrl, `/api/users/${id}`, {
                method: 'PATCH',
                body: input
            }),

        deleteUser: (id: number) =>
            request<void>(baseUrl, `/api/users/${id}`, {
                method: 'DELETE'
            }),

        listResources: (type?: ResourceType) =>
            request<Resource[]>(
                baseUrl,
                type ? `/api/resources?type=${encodeURIComponent(type)}` : '/api/resources'
            ),

        getResource: (id: number) =>
            request<ResourceDetail>(baseUrl, `/api/resources/${id}`),

        createRoom: (input: {
            name: string;
            permission: ResourcePermission;
            is_out_of_service?: boolean;
        }) =>
            request<Resource>(baseUrl, '/api/resources/rooms', {
                method: 'POST',
                body: input
            }),

        updateRoom: (
            id: number,
            input: {
                name?: string;
                permission?: ResourcePermission;
                is_out_of_service?: boolean;
            }
        ) =>
            request<Resource>(baseUrl, `/api/resources/rooms/${id}`, {
                method: 'PATCH',
                body: input
            }),

        createInternalResource: (input: { name: string }) =>
            request<Resource>(baseUrl, '/api/resources/internal', {
                method: 'POST',
                body: input
            }),

        updateInternalResource: (id: number, input: { name?: string }) =>
            request<Resource>(baseUrl, `/api/resources/internal/${id}`, {
                method: 'PATCH',
                body: input
            }),

        createExternalResource: (input: {
            name: string;
            permission: ResourcePermission;
            unit_count: number;
            out_of_service_count?: number;
        }) =>
            request<Resource>(baseUrl, '/api/resources/external', {
                method: 'POST',
                body: input
            }),

        updateExternalResource: (
            id: number,
            input: {
                name?: string;
                permission?: ResourcePermission;
                unit_count?: number;
                out_of_service_count?: number;
            }
        ) =>
            request<Resource>(baseUrl, `/api/resources/external/${id}`, {
                method: 'PATCH',
                body: input
            }),

        deleteResource: (id: number) =>
            request<void>(baseUrl, `/api/resources/${id}`, {
                method: 'DELETE'
            }),

        listAllocations: (filters?: {
            externalResourceId?: number;
            roomId?: number;
        }) =>
            {
                const params = new URLSearchParams();
                if (filters?.externalResourceId)
                {
                    params.set('externalResourceId', String(filters.externalResourceId));
                }
                if (filters?.roomId)
                {
                    params.set('roomId', String(filters.roomId));
                }
                const qs = params.toString();
                return request<Allocation[]>(
                    baseUrl,
                    qs ? `/api/allocations?${qs}` : '/api/allocations'
                );
            },

        upsertAllocation: (
            externalResourceId: number,
            roomId: number,
            input: { unit_count: number; out_of_service_count?: number }
        ) =>
            request<Allocation>(
                baseUrl,
                `/api/allocations/${externalResourceId}/rooms/${roomId}`,
                {
                    method: 'PUT',
                    body: input
                }
            ),

        deleteAllocation: (externalResourceId: number, roomId: number) =>
            request<void>(
                baseUrl,
                `/api/allocations/${externalResourceId}/rooms/${roomId}`,
                { method: 'DELETE' }
            ),

        listInternalAllocations: (filters?: {
            internalResourceId?: number;
            roomId?: number;
        }) =>
            {
                const params = new URLSearchParams();
                if (filters?.internalResourceId)
                {
                    params.set('internalResourceId', String(filters.internalResourceId));
                }
                if (filters?.roomId)
                {
                    params.set('roomId', String(filters.roomId));
                }
                const qs = params.toString();
                return request<InternalAllocation[]>(
                    baseUrl,
                    qs ? `/api/internal-allocations?${qs}` : '/api/internal-allocations'
                );
            },

        upsertInternalAllocation: (
            internalResourceId: number,
            roomId: number,
            input: { unit_count: number; out_of_service_count?: number }
        ) =>
            request<InternalAllocation>(
                baseUrl,
                `/api/internal-allocations/${internalResourceId}/rooms/${roomId}`,
                {
                    method: 'PUT',
                    body: input
                }
            ),

        deleteInternalAllocation: (internalResourceId: number, roomId: number) =>
            request<void>(
                baseUrl,
                `/api/internal-allocations/${internalResourceId}/rooms/${roomId}`,
                { method: 'DELETE' }
            ),

        listClassPeriods: () =>
            request<ClassPeriod[]>(baseUrl, '/api/class-periods'),

        createClassPeriod: (input: { start_time: string; end_time: string }) =>
            request<ClassPeriod>(baseUrl, '/api/class-periods', {
                method: 'POST',
                body: input
            }),

        deleteClassPeriod: (id: number) =>
            request<void>(baseUrl, `/api/class-periods/${id}`, {
                method: 'DELETE'
            }),

        listScheduledPeriods: (filters?: { date?: string; classPeriodId?: number }) =>
            {
                const params = new URLSearchParams();
                if (filters?.date) params.set('date', filters.date);
                if (filters?.classPeriodId)
                {
                    params.set('classPeriodId', String(filters.classPeriodId));
                }
                const qs = params.toString();
                return request<ScheduledPeriod[]>(
                    baseUrl,
                    qs ? `/api/scheduled-periods?${qs}` : '/api/scheduled-periods'
                );
            },

        createScheduledPeriod: (input: {
            class_period_id: number;
            period_date: string;
        }) =>
            request<ScheduledPeriod>(baseUrl, '/api/scheduled-periods', {
                method: 'POST',
                body: input
            }),

        listReservationRequests: (filters?: {
            status?: ReservationRequestStatus;
            requesterId?: number;
        }) =>
            {
                const params = new URLSearchParams();
                if (filters?.status) params.set('status', filters.status);
                if (filters?.requesterId)
                {
                    params.set('requesterId', String(filters.requesterId));
                }
                const qs = params.toString();
                return request<ReservationRequestSummary[]>(
                    baseUrl,
                    qs
                        ? `/api/reservation-requests?${qs}`
                        : '/api/reservation-requests'
                );
            },

        getReservationRequest: (id: number) =>
            request<ReservationRequestDetail>(
                baseUrl,
                `/api/reservation-requests/${id}`
            ),

        createReservationRequest: (input: {
            requester_id: number;
            request_message?: string;
            items: Array<{
                resource_id: number;
                quantity?: number;
                scheduled_period_ids: number[];
            }>;
        }) =>
            request<ReservationRequestDetail>(
                baseUrl,
                '/api/reservation-requests',
                {
                    method: 'POST',
                    body: input
                }
            ),

        answerReservationRequest: (
            id: number,
            input: {
                answered_by_id: number;
                status: 'Aproved' | 'Declined';
                answer_message?: string | null;
            }
        ) =>
            request<ReservationRequestDetail>(
                baseUrl,
                `/api/reservation-requests/${id}/answer`,
                {
                    method: 'PATCH',
                    body: input
                }
            ),

        deleteReservationRequest: (id: number) =>
            request<void>(baseUrl, `/api/reservation-requests/${id}`, {
                method: 'DELETE'
            }),

        listReservations: (filters?: {
            userId?: number;
            resourceId?: number;
            status?: ReservationStatus;
            requestId?: number;
        }) =>
            {
                const params = new URLSearchParams();
                if (filters?.userId) params.set('userId', String(filters.userId));
                if (filters?.resourceId)
                {
                    params.set('resourceId', String(filters.resourceId));
                }
                if (filters?.status) params.set('status', filters.status);
                if (filters?.requestId)
                {
                    params.set('requestId', String(filters.requestId));
                }
                const qs = params.toString();
                return request<Reservation[]>(
                    baseUrl,
                    qs ? `/api/reservations?${qs}` : '/api/reservations'
                );
            },

        createReservation: (input: {
            resource_id: number;
            user_id: number;
            reservation_request_id?: number | null;
            quantity?: number;
            scheduled_period_ids: number[];
        }) =>
            request<Reservation>(baseUrl, '/api/reservations', {
                method: 'POST',
                body: input
            }),

        replaceReservationPeriods: (id: number, scheduledPeriodIds: number[]) =>
            request<Reservation>(baseUrl, `/api/reservations/${id}/periods`, {
                method: 'PUT',
                body: { scheduled_period_ids: scheduledPeriodIds }
            }),

        deleteReservation: (id: number) =>
            request<void>(baseUrl, `/api/reservations/${id}`, {
                method: 'DELETE'
            })
    };
}

export type ApiClient = ReturnType<typeof createApiClient>;
