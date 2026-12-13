import type { EndpointDefinition } from './types';

const USER_ROLES = ['Administrator', 'Secretary', 'Educator', 'Student'];
const RESOURCE_TYPES = ['Room', 'InternalResource', 'ExternalResource'];
const RESERVATION_STATUSES = ['AwaitingAproval', 'Aproved', 'Declined'];
const REQUEST_STATUSES = ['Open', 'Aproved', 'Declined'];

export const ENDPOINTS: EndpointDefinition[] = [
    // System & Metadata
    {
        id: 'sys-root',
        group: 'System & Metadata',
        method: 'GET',
        path: '/',
        title: 'API Info',
        description: 'Returns basic API service metadata.'
    },
    {
        id: 'sys-health',
        group: 'System & Metadata',
        method: 'GET',
        path: '/health',
        title: 'Health Check',
        description: 'Checks API availability and verifies PostgreSQL connectivity with SELECT 1.'
    },
    {
        id: 'sys-meta',
        group: 'System & Metadata',
        method: 'GET',
        path: '/api/meta',
        title: 'Database Metadata',
        description: 'Returns all database enum values, permission_matrix rows, and table row counts.'
    },
    {
        id: 'sys-matrix',
        group: 'System & Metadata',
        method: 'GET',
        path: '/api/permission-matrix',
        title: 'Permission Matrix',
        description: 'Lists the seeded (permission, role) -> access rules from permission_matrix.'
    },

    // Users
    {
        id: 'users-list',
        group: 'Users',
        method: 'GET',
        path: '/api/users',
        title: 'List Users',
        description: 'Returns all app_user records (password hashes excluded), optionally filtered by role.',
        queryParams: [
            {
                name: 'role',
                description: 'Filter by user_role enum',
                options: USER_ROLES
            }
        ]
    },
    {
        id: 'users-get',
        group: 'Users',
        method: 'GET',
        path: '/api/users/:id',
        title: 'Get User',
        description: 'Fetches a single user by ID.',
        pathParams: [
            { name: 'id', description: 'User ID', defaultValue: '1', required: true }
        ]
    },
    {
        id: 'users-create',
        group: 'Users',
        method: 'POST',
        path: '/api/users',
        title: 'Create User',
        description: 'Creates a new app_user with an scrypt-hashed password.',
        dbNotes: 'Enforces unique lower(email) index (409 on duplicate) and user_role enum.',
        defaultBody: {
            name: 'Ada Lovelace',
            email: 'ada@university.edu',
            password: 'password123',
            role: 'Educator'
        }
    },
    {
        id: 'users-update',
        group: 'Users',
        method: 'PATCH',
        path: '/api/users/:id',
        title: 'Update User',
        description: 'Updates one or more fields on an existing user.',
        pathParams: [
            { name: 'id', description: 'User ID', defaultValue: '1', required: true }
        ],
        defaultBody: {
            name: 'Ada Lovelace',
            role: 'Secretary'
        }
    },
    {
        id: 'users-delete',
        group: 'Users',
        method: 'DELETE',
        path: '/api/users/:id',
        title: 'Delete User',
        description: 'Deletes a user. Fails with 409 if referenced by reservations or requests (ON DELETE RESTRICT).',
        pathParams: [
            { name: 'id', description: 'User ID', defaultValue: '1', required: true }
        ]
    },

    // Resources
    {
        id: 'res-list',
        group: 'Resources',
        method: 'GET',
        path: '/api/resources',
        title: 'List Resources',
        description: 'Lists all resources with subtype fields and computed resource_capacity(id).',
        queryParams: [
            {
                name: 'type',
                description: 'Filter by resource_type enum',
                options: RESOURCE_TYPES
            }
        ]
    },
    {
        id: 'res-get',
        group: 'Resources',
        method: 'GET',
        path: '/api/resources/:id',
        title: 'Get Resource',
        description: 'Fetches a resource with its subtype fields, capacity, and room/internal/external links.',
        pathParams: [
            { name: 'id', description: 'Resource ID', defaultValue: '1', required: true }
        ]
    },
    {
        id: 'res-access',
        group: 'Resources',
        method: 'GET',
        path: '/api/resources/:id/access',
        title: 'Check User Access',
        description: 'Calls PostgreSQL user_access(userId, resourceId) and resource_capacity(resourceId).',
        pathParams: [
            { name: 'id', description: 'Resource ID', defaultValue: '1', required: true }
        ],
        queryParams: [
            { name: 'userId', description: 'User ID to evaluate', defaultValue: '1', required: true }
        ]
    },
    {
        id: 'res-create-room',
        group: 'Resources',
        method: 'POST',
        path: '/api/resources/rooms',
        title: 'Create Room',
        description: 'Creates a resource + room subtype row inside a transaction.',
        defaultBody: {
            name: 'Room 101',
            permission: 'StaffDirect_StudentReq',
            is_out_of_service: false
        }
    },
    {
        id: 'res-update-room',
        group: 'Resources',
        method: 'PATCH',
        path: '/api/resources/rooms/:id',
        title: 'Update Room',
        description: 'Updates a Room name, permission, or out-of-service flag.',
        pathParams: [
            { name: 'id', description: 'Room resource ID', defaultValue: '1', required: true }
        ],
        defaultBody: {
            permission: 'DirectAll',
            is_out_of_service: false
        }
    },
    {
        id: 'res-create-internal',
        group: 'Resources',
        method: 'POST',
        path: '/api/resources/internal',
        title: 'Create Internal Resource',
        description: 'Creates an InternalResource attached to an existing Room (not independently reservable).',
        defaultBody: {
            name: 'Ceiling Projector',
            room_id: 1
        }
    },
    {
        id: 'res-update-internal',
        group: 'Resources',
        method: 'PATCH',
        path: '/api/resources/internal/:id',
        title: 'Update Internal Resource',
        description: 'Updates an InternalResource name or parent room_id.',
        pathParams: [
            { name: 'id', description: 'InternalResource ID', defaultValue: '2', required: true }
        ],
        defaultBody: {
            name: '4K Ceiling Projector',
            room_id: 1
        }
    },
    {
        id: 'res-create-external',
        group: 'Resources',
        method: 'POST',
        path: '/api/resources/external',
        title: 'Create External Resource',
        description: 'Creates an ExternalResource with unit_count and optional out_of_service_count.',
        defaultBody: {
            name: 'HDMI Adapter Kit',
            permission: 'SecDirect_AllReq',
            unit_count: 10,
            out_of_service_count: 1
        }
    },
    {
        id: 'res-update-external',
        group: 'Resources',
        method: 'PATCH',
        path: '/api/resources/external/:id',
        title: 'Update External Resource',
        description: 'Updates an ExternalResource. Triggers external_resource_check against room allocations.',
        pathParams: [
            { name: 'id', description: 'ExternalResource ID', defaultValue: '3', required: true }
        ],
        defaultBody: {
            unit_count: 12,
            out_of_service_count: 2
        }
    },
    {
        id: 'res-delete',
        group: 'Resources',
        method: 'DELETE',
        path: '/api/resources/:id',
        title: 'Delete Resource',
        description: 'Deletes a resource (cascades to subtype; fails with 409 if referenced by reservations or internal resources).',
        pathParams: [
            { name: 'id', description: 'Resource ID', defaultValue: '1', required: true }
        ]
    },

    // Allocations
    {
        id: 'alloc-list',
        group: 'Allocations',
        method: 'GET',
        path: '/api/allocations',
        title: 'List Room Allocations',
        description: 'Lists external_resource_room rows showing units placed inside rooms.',
        queryParams: [
            { name: 'externalResourceId', description: 'Filter by external resource ID' },
            { name: 'roomId', description: 'Filter by room ID' }
        ]
    },
    {
        id: 'alloc-upsert',
        group: 'Allocations',
        method: 'PUT',
        path: '/api/allocations/:externalResourceId/rooms/:roomId',
        title: 'Upsert Room Allocation',
        description: 'Places units of an external resource into a room. Trigger trg_check_allocation enforces totals.',
        pathParams: [
            { name: 'externalResourceId', description: 'External resource ID', defaultValue: '3', required: true },
            { name: 'roomId', description: 'Room ID', defaultValue: '1', required: true }
        ],
        defaultBody: {
            unit_count: 3,
            out_of_service_count: 0
        }
    },
    {
        id: 'alloc-delete',
        group: 'Allocations',
        method: 'DELETE',
        path: '/api/allocations/:externalResourceId/rooms/:roomId',
        title: 'Delete Room Allocation',
        description: 'Removes an external resource allocation from a room.',
        pathParams: [
            { name: 'externalResourceId', description: 'External resource ID', defaultValue: '3', required: true },
            { name: 'roomId', description: 'Room ID', defaultValue: '1', required: true }
        ]
    },

    // Scheduling
    {
        id: 'sched-class-list',
        group: 'Scheduling',
        method: 'GET',
        path: '/api/class-periods',
        title: 'List Class Periods',
        description: 'Lists time-of-day class period templates ordered by start_time.'
    },
    {
        id: 'sched-class-create',
        group: 'Scheduling',
        method: 'POST',
        path: '/api/class-periods',
        title: 'Create Class Period',
        description: 'Creates a class_period. GiST EXCLUDE constraint rejects overlapping time ranges with 409.',
        defaultBody: {
            start_time: '08:00',
            end_time: '09:30'
        }
    },
    {
        id: 'sched-class-delete',
        group: 'Scheduling',
        method: 'DELETE',
        path: '/api/class-periods/:id',
        title: 'Delete Class Period',
        description: 'Deletes a class period (fails with 409 if referenced by scheduled_period).',
        pathParams: [
            { name: 'id', description: 'Class period ID', defaultValue: '1', required: true }
        ]
    },
    {
        id: 'sched-period-list',
        group: 'Scheduling',
        method: 'GET',
        path: '/api/scheduled-periods',
        title: 'List Scheduled Periods',
        description: 'Lists scheduled_period dates joined with their class_period start/end times.',
        queryParams: [
            { name: 'date', description: 'Filter by date (YYYY-MM-DD)' },
            { name: 'classPeriodId', description: 'Filter by class_period_id' }
        ]
    },
    {
        id: 'sched-period-create',
        group: 'Scheduling',
        method: 'POST',
        path: '/api/scheduled-periods',
        title: 'Create Scheduled Period',
        description: 'Schedules a class_period on a specific calendar date (YYYY-MM-DD).',
        defaultBody: {
            class_period_id: 1,
            period_date: '2026-12-15'
        }
    },
    {
        id: 'sched-period-delete',
        group: 'Scheduling',
        method: 'DELETE',
        path: '/api/scheduled-periods/:id',
        title: 'Delete Scheduled Period',
        description: 'Deletes a scheduled period (fails with 409 if referenced by reservation_scheduled_period).',
        pathParams: [
            { name: 'id', description: 'Scheduled period ID', defaultValue: '1', required: true }
        ]
    },

    // Reservation Requests
    {
        id: 'req-list',
        group: 'Reservation Requests',
        method: 'GET',
        path: '/api/reservation-requests',
        title: 'List Requests',
        description: 'Lists reservation_request records with requester, answerer, and reservation count.',
        queryParams: [
            { name: 'status', description: 'Filter by request status', options: REQUEST_STATUSES },
            { name: 'requesterId', description: 'Filter by requester user ID' }
        ]
    },
    {
        id: 'req-get',
        group: 'Reservation Requests',
        method: 'GET',
        path: '/api/reservation-requests/:id',
        title: 'Get Request Details',
        description: 'Fetches a reservation request along with all nested reservations and their periods.',
        pathParams: [
            { name: 'id', description: 'Reservation request ID', defaultValue: '1', required: true }
        ]
    },
    {
        id: 'req-create',
        group: 'Reservation Requests',
        method: 'POST',
        path: '/api/reservation-requests',
        title: 'Create Request',
        description: 'Creates an Open reservation_request and optionally attaches initial pending reservations in one transaction.',
        defaultBody: {
            requester_id: 1,
            request_message: 'Need resources for Friday lab session',
            items: [
                {
                    resource_id: 1,
                    quantity: 1,
                    scheduled_period_ids: [1]
                }
            ]
        }
    },
    {
        id: 'req-answer',
        group: 'Reservation Requests',
        method: 'PATCH',
        path: '/api/reservation-requests/:id/answer',
        title: 'Answer Request',
        description: 'Approves or declines an Open request. Only a Secretary can answer; triggers cascade to pending reservations & check_availability.',
        pathParams: [
            { name: 'id', description: 'Reservation request ID', defaultValue: '1', required: true }
        ],
        defaultBody: {
            answered_by_id: 2,
            status: 'Aproved',
            answer_message: 'Approved by department office'
        }
    },
    {
        id: 'req-delete',
        group: 'Reservation Requests',
        method: 'DELETE',
        path: '/api/reservation-requests/:id',
        title: 'Delete Request',
        description: 'Deletes a reservation request and cascades to its reservations.',
        pathParams: [
            { name: 'id', description: 'Reservation request ID', defaultValue: '1', required: true }
        ]
    },

    // Reservations
    {
        id: 'resv-list',
        group: 'Reservations',
        method: 'GET',
        path: '/api/reservations',
        title: 'List Reservations',
        description: 'Lists reservations with resource, user, and scheduled_periods array.',
        queryParams: [
            { name: 'userId', description: 'Filter by user ID' },
            { name: 'resourceId', description: 'Filter by resource ID' },
            { name: 'status', description: 'Filter by reservation status', options: RESERVATION_STATUSES },
            { name: 'requestId', description: 'Filter by reservation_request_id' }
        ]
    },
    {
        id: 'resv-get',
        group: 'Reservations',
        method: 'GET',
        path: '/api/reservations/:id',
        title: 'Get Reservation',
        description: 'Fetches a single reservation with its scheduled periods.',
        pathParams: [
            { name: 'id', description: 'Reservation ID', defaultValue: '1', required: true }
        ]
    },
    {
        id: 'resv-create',
        group: 'Reservations',
        method: 'POST',
        path: '/api/reservations',
        title: 'Create Reservation',
        description: 'Creates a direct or request-linked reservation and attaches scheduled_period_ids in a transaction.',
        dbNotes: 'Triggers trg_reservation_guard (user_access + capacity) and trg_period_availability (check_availability).',
        defaultBody: {
            resource_id: 1,
            user_id: 1,
            reservation_request_id: null,
            quantity: 1,
            scheduled_period_ids: [1]
        }
    },
    {
        id: 'resv-periods',
        group: 'Reservations',
        method: 'PUT',
        path: '/api/reservations/:id/periods',
        title: 'Replace Reservation Periods',
        description: 'Replaces scheduled periods for a reservation. Blocked by trg_period_guard if its request was already answered.',
        pathParams: [
            { name: 'id', description: 'Reservation ID', defaultValue: '1', required: true }
        ],
        defaultBody: {
            scheduled_period_ids: [1]
        }
    },
    {
        id: 'resv-status',
        group: 'Reservations',
        method: 'PATCH',
        path: '/api/reservations/:id/status',
        title: 'Update Reservation Status',
        description: 'Updates a reservation status. Enforces trg_reservation_guard and check_availability.',
        pathParams: [
            { name: 'id', description: 'Reservation ID', defaultValue: '1', required: true }
        ],
        defaultBody: {
            status: 'Declined'
        }
    },
    {
        id: 'resv-delete',
        group: 'Reservations',
        method: 'DELETE',
        path: '/api/reservations/:id',
        title: 'Delete Reservation',
        description: 'Deletes a reservation and cascades to reservation_scheduled_period.',
        pathParams: [
            { name: 'id', description: 'Reservation ID', defaultValue: '1', required: true }
        ]
    }
];
