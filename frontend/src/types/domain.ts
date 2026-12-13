export const USER_ROLES = [
    'Administrator',
    'Secretary',
    'Educator',
    'Student'
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const RESOURCE_TYPES = [
    'Room',
    'InternalResource',
    'ExternalResource'
] as const;

export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_PERMISSIONS = [
    'DirectAll',
    'StaffDirect_StudentReq',
    'StaffDirectOnly',
    'SecDirect_AllReq',
    'SecDirect_EduReq',
    'SecDirectOnly'
] as const;

export type ResourcePermission = (typeof RESOURCE_PERMISSIONS)[number];

export type AccessLevel = 'DIRECT' | 'REQUEST';

export type ReservationStatus = 'AwaitingAproval' | 'Aproved' | 'Declined';

export type ReservationRequestStatus = 'Open' | 'Aproved' | 'Declined';

export type User = {
    id: number;
    name: string;
    email: string;
    role: UserRole;
};

export type RoomResource = {
    id: number;
    resource_type: 'Room';
    name: string;
    capacity: number | null;
    permission: ResourcePermission;
    is_out_of_service: boolean;
};

export type InternalResource = {
    id: number;
    resource_type: 'InternalResource';
    name: string;
    capacity: number | null;
    room_count: number;
    unit_count: number;
    out_of_service_count: number;
};

export type ExternalResource = {
    id: number;
    resource_type: 'ExternalResource';
    name: string;
    capacity: number | null;
    permission: ResourcePermission;
    unit_count: number;
    out_of_service_count: number;
};

export type Resource = RoomResource | InternalResource | ExternalResource;

export type RoomDetail = RoomResource & {
    internal_allocations: Array<{
        internal_resource_id: number;
        internal_resource_name: string;
        unit_count: number;
        out_of_service_count: number;
    }>;
    external_allocations: Array<{
        external_resource_id: number;
        external_resource_name: string;
        unit_count: number;
        out_of_service_count: number;
    }>;
};

export type InternalDetail = InternalResource & {
    room_allocations: Array<{
        room_id: number;
        room_name: string;
        unit_count: number;
        out_of_service_count: number;
    }>;
};

export type ExternalDetail = ExternalResource & {
    room_allocations: Array<{
        room_id: number;
        room_name: string;
        unit_count: number;
        out_of_service_count: number;
    }>;
};

export type ResourceDetail = RoomDetail | InternalDetail | ExternalDetail;

export type Allocation = {
    external_resource_id: number;
    external_resource_name: string;
    room_id: number;
    room_name: string;
    unit_count: number;
    out_of_service_count: number;
};

export type InternalAllocation = {
    internal_resource_id: number;
    internal_resource_name: string;
    room_id: number;
    room_name: string;
    unit_count: number;
    out_of_service_count: number;
};

export type ClassPeriod = {
    id: number;
    start_time: string;
    end_time: string;
};

export type ScheduledPeriod = {
    id: number;
    class_period_id: number;
    period_date: string;
    start_time: string;
    end_time: string;
};

export type Reservation = {
    id: number;
    resource_id: number;
    resource_name: string;
    resource_type: ResourceType;
    user_id: number;
    user_name: string;
    user_role: UserRole;
    reservation_request_id: number | null;
    quantity: number;
    status: ReservationStatus;
    created_at: string;
    scheduled_periods: ScheduledPeriod[];
};

export type ReservationRequestSummary = {
    id: number;
    requester_id: number;
    requester_name: string;
    requester_role: UserRole;
    answered_by_id: number | null;
    answered_by_name: string | null;
    request_message: string;
    answer_message: string | null;
    status: ReservationRequestStatus;
    created_at: string;
    answered_at: string | null;
    reservation_count: number;
};

export type ReservationRequestDetail = {
    id: number;
    requester_id: number;
    requester_name: string;
    requester_role: UserRole;
    answered_by_id: number | null;
    answered_by_name: string | null;
    answered_by_role: UserRole | null;
    request_message: string;
    answer_message: string | null;
    status: ReservationRequestStatus;
    created_at: string;
    answered_at: string | null;
    reservations: Reservation[];
};

export type PermissionMatrixRow = {
    permission: ResourcePermission;
    role: UserRole;
    access: AccessLevel;
};

export type MetaResponse = {
    enums: {
        user_role: UserRole[];
        resource_type: ResourceType[];
        resource_permission: ResourcePermission[];
        access_level: AccessLevel[];
        reservation_status: ReservationStatus[];
        reservation_request_status: ReservationRequestStatus[];
    };
    permission_matrix: PermissionMatrixRow[];
    counts: Record<string, number>;
};

export const PERMISSION_LABELS: Record<ResourcePermission, string> = {
    DirectAll: 'Direct for Everyone',
    StaffDirect_StudentReq: 'Staff Direct · Student Request',
    StaffDirectOnly: 'Staff Only (Direct)',
    SecDirect_AllReq: 'Secretary Direct · Everyone Request',
    SecDirect_EduReq: 'Secretary Direct · Educator Request',
    SecDirectOnly: 'Secretary Only (Direct)'
};

export const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
    Room: 'Room',
    InternalResource: 'Internal Resource',
    ExternalResource: 'External Resource'
};

export const ROLE_PLURAL_LABELS: Record<UserRole, string> = {
    Administrator: 'Administrators',
    Secretary: 'Secretaries',
    Educator: 'Educators',
    Student: 'Students'
};

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
    AwaitingAproval: 'Awaiting Approval',
    Aproved: 'Approved',
    Declined: 'Declined'
};

export const REQUEST_STATUS_LABELS: Record<ReservationRequestStatus, string> = {
    Open: 'Open',
    Aproved: 'Approved',
    Declined: 'Declined'
};

export function formatTimeShort(timeStr: string): string
{
    return timeStr.slice(0, 5);
}

export function formatOrdinalPeriod(indexZeroBased: number): string
{
    const n = indexZeroBased + 1;
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    switch (n % 10)
    {
        case 1:
            return `${n}st`;
        case 2:
            return `${n}nd`;
        case 3:
            return `${n}rd`;
        default:
            return `${n}th`;
    }
}

export function formatDateTime(iso: string | null): string
{
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

export function formatDateLabel(dateStr: string): string
{
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC'
    });
}

export function toIsoDateLocal(date: Date): string
{
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function getAccessForRole(
    matrix: PermissionMatrixRow[],
    permission: ResourcePermission,
    role: UserRole
): AccessLevel | null
{
    const match = matrix.find((r) => r.permission === permission && r.role === role);
    return match ? match.access : null;
}

export function getPermissionRoleBreakdown(
    matrix: PermissionMatrixRow[],
    permission: ResourcePermission
): Array<{ role: Exclude<UserRole, 'Administrator'>; access: AccessLevel | null }>
{
    const roles: Array<Exclude<UserRole, 'Administrator'>> = [
        'Secretary',
        'Educator',
        'Student'
    ];
    return roles.map((role) => ({
        role,
        access: getAccessForRole(matrix, permission, role)
    }));
}
