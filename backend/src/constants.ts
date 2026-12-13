export const USER_ROLES = [
    'Administrator',
    'Secretary',
    'Educator',
    'Student'
] as const;

export const RESOURCE_TYPES = [
    'Room',
    'InternalResource',
    'ExternalResource'
] as const;

export const RESOURCE_PERMISSIONS = [
    'DirectAll',
    'StaffDirect_StudentReq',
    'StaffDirectOnly',
    'SecDirect_AllReq',
    'SecDirect_EduReq',
    'SecDirectOnly'
] as const;

export const ACCESS_LEVELS = ['DIRECT', 'REQUEST'] as const;

export const RESERVATION_STATUSES = [
    'AwaitingAproval',
    'Aproved',
    'Declined'
] as const;

export const RESERVATION_REQUEST_STATUSES = [
    'Open',
    'Aproved',
    'Declined'
] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export type ResourcePermission = (typeof RESOURCE_PERMISSIONS)[number];
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export type ReservationRequestStatus = (typeof RESERVATION_REQUEST_STATUSES)[number];
