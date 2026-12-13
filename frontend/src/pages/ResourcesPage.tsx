import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import {
    ArrowLeftIcon,
    EditIcon,
    PlusIcon,
    RefreshIcon,
    TrashIcon
} from '../components/Icons';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import {
    getAccessForRole,
    getPermissionRoleBreakdown,
    PERMISSION_LABELS,
    RESOURCE_PERMISSIONS,
    type Allocation,
    type ExternalResource,
    type InternalAllocation,
    type InternalResource,
    type Reservation,
    type Resource,
    type ResourcePermission,
    type ResourceType,
    type RoomResource
} from '../types/domain';

type ResourceTab = 'Room' | 'InternalResource' | 'ExternalResource' | 'Permissions';

type DetailTarget =
    | null
    | { kind: 'room'; id: number }
    | { kind: 'internal'; id: number }
    | { kind: 'external'; id: number };

type ResourceFormState =
    | { open: false }
    | {
          open: true;
          mode: 'create' | 'edit';
          type: ResourceType;
          editing?: Resource;
      };

type RoomBindingModalState =
    | { open: false }
    | {
          open: true;
          kind: 'internal' | 'external';
          resourceId: number;
          roomId: number;
          unitCount: number;
          outOfServiceCount: number;
          isEdit: boolean;
      };

export function ResourcesPage()
{
    const { api, user, permissionMatrix } = useAuth();
    const { serverDate, serverTimeStr, subscribe } = useRealtime();
    const canManage =
        user?.role === 'Administrator' || user?.role === 'Secretary';

    const [activeTab, setActiveTab] = useState<ResourceTab>('Room');
    const [detailTarget, setDetailTarget] = useState<DetailTarget>(null);
    const [search, setSearch] = useState('');

    const [resources, setResources] = useState<Resource[]>([]);
    const [externalAllocations, setExternalAllocations] = useState<Allocation[]>([]);
    const [internalAllocations, setInternalAllocations] = useState<InternalAllocation[]>(
        []
    );
    const [approvedReservations, setApprovedReservations] = useState<Reservation[]>([]);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Create / Edit resource modal
    const [formState, setFormState] = useState<ResourceFormState>({ open: false });
    const [formName, setFormName] = useState('');
    const [formPermission, setFormPermission] =
        useState<ResourcePermission>('StaffDirect_StudentReq');
    const [formOutOfService, setFormOutOfService] = useState(false);
    const [formUnitCount, setFormUnitCount] = useState<number>(1);
    const [formOosCount, setFormOosCount] = useState<number>(0);
    const [formBusy, setFormBusy] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    // Room binding modal
    const [bindingState, setBindingState] = useState<RoomBindingModalState>({
        open: false
    });
    const [bindingBusy, setBindingBusy] = useState(false);
    const [bindingError, setBindingError] = useState<string | null>(null);

    // Delete confirmation
    const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null);
    const [deleteBindingTarget, setDeleteBindingTarget] = useState<{
        kind: 'internal' | 'external';
        resourceId: number;
        roomId: number;
        label: string;
    } | null>(null);
    const [deleting, setDeleting] = useState(false);

    const loadAll = useCallback(
        async (silent = false) =>
        {
            if (!silent) setLoading(true);
            setError(null);
            try
            {
                const [resList, extAllocs, intAllocs, approved] = await Promise.all([
                    api.listResources(),
                    api.listAllocations(),
                    api.listInternalAllocations(),
                    api.listReservations({ status: 'Aproved' })
                ]);
                setResources(resList);
                setExternalAllocations(extAllocs);
                setInternalAllocations(intAllocs);
                setApprovedReservations(approved);
            }
            catch (err)
            {
                if (!silent)
                {
                    setError(
                        err instanceof Error ? err.message : 'Failed to load resources.'
                    );
                }
            }
            finally
            {
                if (!silent) setLoading(false);
            }
        },
        [api]
    );

    useEffect(() =>
    {
        void loadAll(false);
    }, [loadAll]);

    useEffect(() =>
    {
        return subscribe(
            ['resources:changed', 'reservations:changed', 'requests:changed'],
            () =>
            {
                void loadAll(true);
            }
        );
    }, [subscribe, loadAll]);

    const rooms = useMemo(
        () => resources.filter((r): r is RoomResource => r.resource_type === 'Room'),
        [resources]
    );
    const internals = useMemo(
        () =>
            resources.filter(
                (r): r is InternalResource => r.resource_type === 'InternalResource'
            ),
        [resources]
    );
    const externals = useMemo(
        () =>
            resources.filter(
                (r): r is ExternalResource => r.resource_type === 'ExternalResource'
            ),
        [resources]
    );

    // Live units booked right now at authoritative serverDate / serverTimeStr
    const activeBookedNow = useMemo(() =>
    {
        const map = new Map<number, number>();
        for (const res of approvedReservations)
        {
            const activeNow = res.scheduled_periods.some(
                (sp) =>
                    sp.period_date === serverDate &&
                    sp.start_time <= serverTimeStr &&
                    serverTimeStr < sp.end_time
            );
            if (activeNow)
            {
                map.set(res.resource_id, (map.get(res.resource_id) ?? 0) + res.quantity);
            }
        }
        return map;
    }, [approvedReservations, serverDate, serverTimeStr]);

    const openCreateModal = (type: ResourceType) =>
    {
        setFormName('');
        setFormPermission('StaffDirect_StudentReq');
        setFormOutOfService(false);
        setFormUnitCount(1);
        setFormOosCount(0);
        setFormError(null);
        setFormState({ open: true, mode: 'create', type });
    };

    const openEditModal = (res: Resource) =>
    {
        setFormName(res.name);
        setFormError(null);
        if (res.resource_type === 'Room')
        {
            setFormPermission(res.permission);
            setFormOutOfService(res.is_out_of_service);
        }
        else if (res.resource_type === 'ExternalResource')
        {
            setFormPermission(res.permission);
            setFormUnitCount(res.unit_count);
            setFormOosCount(res.out_of_service_count);
        }
        setFormState({
            open: true,
            mode: 'edit',
            type: res.resource_type,
            editing: res
        });
    };

    const handleFormSubmit = async (e: FormEvent) =>
    {
        e.preventDefault();
        if (!formState.open) return;

        setFormBusy(true);
        setFormError(null);
        try
        {
            if (formState.mode === 'create')
            {
                if (formState.type === 'Room')
                {
                    await api.createRoom({
                        name: formName.trim(),
                        permission: formPermission,
                        is_out_of_service: formOutOfService
                    });
                }
                else if (formState.type === 'InternalResource')
                {
                    await api.createInternalResource({ name: formName.trim() });
                }
                else
                {
                    await api.createExternalResource({
                        name: formName.trim(),
                        permission: formPermission,
                        unit_count: formUnitCount,
                        out_of_service_count: formOosCount
                    });
                }
                setFeedback(`Resource "${formName.trim()}" created.`);
            }
            else if (formState.editing)
            {
                const id = formState.editing.id;
                if (formState.type === 'Room')
                {
                    await api.updateRoom(id, {
                        name: formName.trim(),
                        permission: formPermission,
                        is_out_of_service: formOutOfService
                    });
                }
                else if (formState.type === 'InternalResource')
                {
                    await api.updateInternalResource(id, { name: formName.trim() });
                }
                else
                {
                    await api.updateExternalResource(id, {
                        name: formName.trim(),
                        permission: formPermission,
                        unit_count: formUnitCount,
                        out_of_service_count: formOosCount
                    });
                }
                setFeedback(`Resource "${formName.trim()}" updated.`);
            }
            setFormState({ open: false });
            await loadAll(true);
        }
        catch (err)
        {
            setFormError(err instanceof Error ? err.message : 'Failed to save resource.');
        }
        finally
        {
            setFormBusy(false);
        }
    };

    const handleToggleRoomOutOfService = async (room: RoomResource) =>
    {
        setError(null);
        try
        {
            await api.updateRoom(room.id, {
                is_out_of_service: !room.is_out_of_service
            });
            setFeedback(
                `"${room.name}" marked ${!room.is_out_of_service ? 'Out of Service' : 'Available'}.`
            );
            await loadAll(true);
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to update room status.');
        }
    };

    const handleDeleteResource = async () =>
    {
        if (!deleteTarget) return;
        setDeleting(true);
        setError(null);
        try
        {
            await api.deleteResource(deleteTarget.id);
            setFeedback(`Resource "${deleteTarget.name}" removed.`);
            if (detailTarget && detailTarget.id === deleteTarget.id)
            {
                setDetailTarget(null);
            }
            setDeleteTarget(null);
            await loadAll(true);
        }
        catch (err)
        {
            setError(
                err instanceof Error ? err.message : 'Could not remove this resource.'
            );
            setDeleteTarget(null);
        }
        finally
        {
            setDeleting(false);
        }
    };

    const openBindingModal = (opts: {
        kind: 'internal' | 'external';
        resourceId?: number;
        roomId?: number;
        unitCount?: number;
        outOfServiceCount?: number;
        isEdit?: boolean;
    }) =>
    {
        const defaultResId =
            opts.kind === 'internal'
                ? (opts.resourceId ?? internals[0]?.id ?? 0)
                : (opts.resourceId ?? externals[0]?.id ?? 0);

        setBindingError(null);
        setBindingState({
            open: true,
            kind: opts.kind,
            resourceId: defaultResId,
            roomId: opts.roomId ?? rooms[0]?.id ?? 0,
            unitCount: opts.unitCount ?? 1,
            outOfServiceCount: opts.outOfServiceCount ?? 0,
            isEdit: Boolean(opts.isEdit)
        });
    };

    const handleSaveBinding = async (e: FormEvent) =>
    {
        e.preventDefault();
        if (!bindingState.open) return;
        setBindingBusy(true);
        setBindingError(null);
        try
        {
            if (bindingState.kind === 'internal')
            {
                await api.upsertInternalAllocation(
                    bindingState.resourceId,
                    bindingState.roomId,
                    {
                        unit_count: bindingState.unitCount,
                        out_of_service_count: bindingState.outOfServiceCount
                    }
                );
                setFeedback('Internal resource room assignment saved.');
            }
            else
            {
                await api.upsertAllocation(
                    bindingState.resourceId,
                    bindingState.roomId,
                    {
                        unit_count: bindingState.unitCount,
                        out_of_service_count: bindingState.outOfServiceCount
                    }
                );
                setFeedback('External resource room placement saved.');
            }
            setBindingState({ open: false });
            await loadAll(true);
        }
        catch (err)
        {
            setBindingError(
                err instanceof Error ? err.message : 'Failed to save room assignment.'
            );
        }
        finally
        {
            setBindingBusy(false);
        }
    };

    const handleDeleteBinding = async () =>
    {
        if (!deleteBindingTarget) return;
        setDeleting(true);
        setError(null);
        try
        {
            if (deleteBindingTarget.kind === 'internal')
            {
                await api.deleteInternalAllocation(
                    deleteBindingTarget.resourceId,
                    deleteBindingTarget.roomId
                );
            }
            else
            {
                await api.deleteAllocation(
                    deleteBindingTarget.resourceId,
                    deleteBindingTarget.roomId
                );
            }
            setFeedback(`Removed (${deleteBindingTarget.label}).`);
            setDeleteBindingTarget(null);
            await loadAll(true);
        }
        catch (err)
        {
            setError(
                err instanceof Error ? err.message : 'Failed to remove assignment.'
            );
            setDeleteBindingTarget(null);
        }
        finally
        {
            setDeleting(false);
        }
    };

    const renderAccessPill = (permission: ResourcePermission) =>
    {
        if (!user || user.role === 'Administrator') return null;
        const level = getAccessForRole(permissionMatrix, permission, user.role);
        if (level === 'DIRECT')
        {
            return <span className="badge badge-success">Direct Booking</span>;
        }
        if (level === 'REQUEST')
        {
            return <span className="badge badge-warning">Requires Approval</span>;
        }
        return <span className="badge">View Only</span>;
    };

    const renderPermissionTable = (permission: ResourcePermission) =>
    {
        const rows = getPermissionRoleBreakdown(permissionMatrix, permission);
        return (
            <table className="perm-mini-table" aria-label="Role permissions">
                <thead>
                    <tr>
                        <th>Policy</th>
                        {rows.map((r) => (
                            <th key={r.role}>{r.role}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td style={{ fontWeight: 500, color: 'var(--text-muted)' }}>
                            {PERMISSION_LABELS[permission]}
                        </td>
                        {rows.map((r) => (
                            <td key={r.role}>
                                {r.access === 'DIRECT' ? (
                                    <span style={{ color: 'var(--success)', fontWeight: 600 }}>
                                        Direct
                                    </span>
                                ) : r.access === 'REQUEST' ? (
                                    <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
                                        Request
                                    </span>
                                ) : (
                                    <span className="muted">—</span>
                                )}
                            </td>
                        ))}
                    </tr>
                </tbody>
            </table>
        );
    };

    const q = search.trim().toLowerCase();
    const filteredRooms = rooms.filter((r) => !q || r.name.toLowerCase().includes(q));
    const filteredInternals = internals.filter(
        (r) => !q || r.name.toLowerCase().includes(q)
    );
    const filteredExternals = externals.filter(
        (r) => !q || r.name.toLowerCase().includes(q)
    );

    const detailRoom =
        detailTarget?.kind === 'room'
            ? rooms.find((r) => r.id === detailTarget.id) ?? null
            : null;
    const detailInternal =
        detailTarget?.kind === 'internal'
            ? internals.find((r) => r.id === detailTarget.id) ?? null
            : null;
    const detailExternal =
        detailTarget?.kind === 'external'
            ? externals.find((r) => r.id === detailTarget.id) ?? null
            : null;

    // FLAT DETAIL VIEW (replaces deep nested accordions)
    if (detailRoom)
    {
        const roomInternals = internalAllocations.filter(
            (al) => al.room_id === detailRoom.id
        );
        const roomExternals = externalAllocations.filter(
            (al) => al.room_id === detailRoom.id
        );
        const inUseNow = (activeBookedNow.get(detailRoom.id) ?? 0) > 0;

        return (
            <div>
                <div className="page-header">
                    <div>
                        <div className="row-gap">
                            <h2 className="page-title">{detailRoom.name}</h2>
                            {detailRoom.is_out_of_service ? (
                                <span className="badge badge-danger">Out of Service</span>
                            ) : inUseNow ? (
                                <span className="badge badge-info">In Use Now</span>
                            ) : (
                                <span className="badge badge-success">Available</span>
                            )}
                            {renderAccessPill(detailRoom.permission)}
                        </div>
                        <p className="page-subtitle">
                            Room details, permissions, and assigned equipment.
                        </p>
                    </div>
                    <div className="toolbar">
                        {canManage ? (
                            <>
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={() =>
                                        void handleToggleRoomOutOfService(detailRoom)
                                    }
                                >
                                    {detailRoom.is_out_of_service
                                        ? 'Mark Available'
                                        : 'Mark Out of Service'}
                                </button>
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={() => openEditModal(detailRoom)}
                                >
                                    <EditIcon size={14} />
                                    <span>Edit Room</span>
                                </button>
                            </>
                        ) : null}
                        <button
                            type="button"
                            className="btn"
                            onClick={() => setDetailTarget(null)}
                        >
                            <ArrowLeftIcon size={15} />
                            <span>Back</span>
                        </button>
                    </div>
                </div>

                {feedback ? (
                    <div className="alert alert-success" style={{ marginBottom: 14 }}>
                        <span>{feedback}</span>
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setFeedback(null)}
                        >
                            Dismiss
                        </button>
                    </div>
                ) : null}

                <div className="card" style={{ marginBottom: 18 }}>
                    <div className="field-label" style={{ marginBottom: 8 }}>
                        Booking Permissions
                    </div>
                    {renderPermissionTable(detailRoom.permission)}
                </div>

                <div className="card" style={{ marginBottom: 18 }}>
                    <div className="row-between" style={{ marginBottom: 12 }}>
                        <strong style={{ fontSize: '1rem' }}>
                            Internal Equipment ({roomInternals.length})
                        </strong>
                        {canManage && internals.length > 0 ? (
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() =>
                                    openBindingModal({
                                        kind: 'internal',
                                        roomId: detailRoom.id
                                    })
                                }
                            >
                                <PlusIcon size={14} />
                                <span>Assign Internal</span>
                            </button>
                        ) : null}
                    </div>

                    {roomInternals.length === 0 ? (
                        <div className="empty-state">
                            No internal equipment assigned to this room.
                        </div>
                    ) : (
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Equipment</th>
                                    <th>Available</th>
                                    <th>Out of Service</th>
                                    <th style={{ textAlign: 'right' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {roomInternals.map((al) => (
                                    <tr key={al.internal_resource_id}>
                                        <td style={{ fontWeight: 600 }}>
                                            {al.internal_resource_name}
                                        </td>
                                        <td>{al.unit_count - al.out_of_service_count}</td>
                                        <td>{al.out_of_service_count}</td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div
                                                className="row-gap"
                                                style={{ justifyContent: 'flex-end' }}
                                            >
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost btn-sm"
                                                    onClick={() => {
                                                        setActiveTab('InternalResource');
                                                        setDetailTarget({
                                                            kind: 'internal',
                                                            id: al.internal_resource_id
                                                        });
                                                    }}
                                                >
                                                    View
                                                </button>
                                                {canManage ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={() =>
                                                                openBindingModal({
                                                                    kind: 'internal',
                                                                    resourceId:
                                                                        al.internal_resource_id,
                                                                    roomId: al.room_id,
                                                                    unitCount: al.unit_count,
                                                                    outOfServiceCount:
                                                                        al.out_of_service_count,
                                                                    isEdit: true
                                                                })
                                                            }
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-danger btn-sm"
                                                            onClick={() =>
                                                                setDeleteBindingTarget({
                                                                    kind: 'internal',
                                                                    resourceId:
                                                                        al.internal_resource_id,
                                                                    roomId: al.room_id,
                                                                    label: `${al.internal_resource_name} in ${detailRoom.name}`
                                                                })
                                                            }
                                                        >
                                                            Remove
                                                        </button>
                                                    </>
                                                ) : null}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>

                <div className="card">
                    <div className="row-between" style={{ marginBottom: 12 }}>
                        <strong style={{ fontSize: '1rem' }}>
                            Placed External Equipment ({roomExternals.length})
                        </strong>
                        {canManage && externals.length > 0 ? (
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() =>
                                    openBindingModal({
                                        kind: 'external',
                                        roomId: detailRoom.id
                                    })
                                }
                            >
                                <PlusIcon size={14} />
                                <span>Place External</span>
                            </button>
                        ) : null}
                    </div>

                    {roomExternals.length === 0 ? (
                        <div className="empty-state">
                            No external equipment placed in this room.
                        </div>
                    ) : (
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Resource</th>
                                    <th>Available</th>
                                    <th>Out of Service</th>
                                    <th style={{ textAlign: 'right' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {roomExternals.map((al) => (
                                    <tr key={al.external_resource_id}>
                                        <td style={{ fontWeight: 600 }}>
                                            {al.external_resource_name}
                                        </td>
                                        <td>{al.unit_count - al.out_of_service_count}</td>
                                        <td>{al.out_of_service_count}</td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div
                                                className="row-gap"
                                                style={{ justifyContent: 'flex-end' }}
                                            >
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost btn-sm"
                                                    onClick={() => {
                                                        setActiveTab('ExternalResource');
                                                        setDetailTarget({
                                                            kind: 'external',
                                                            id: al.external_resource_id
                                                        });
                                                    }}
                                                >
                                                    View
                                                </button>
                                                {canManage ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={() =>
                                                                openBindingModal({
                                                                    kind: 'external',
                                                                    resourceId:
                                                                        al.external_resource_id,
                                                                    roomId: al.room_id,
                                                                    unitCount: al.unit_count,
                                                                    outOfServiceCount:
                                                                        al.out_of_service_count,
                                                                    isEdit: true
                                                                })
                                                            }
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-danger btn-sm"
                                                            onClick={() =>
                                                                setDeleteBindingTarget({
                                                                    kind: 'external',
                                                                    resourceId:
                                                                        al.external_resource_id,
                                                                    roomId: al.room_id,
                                                                    label: `${al.external_resource_name} in ${detailRoom.name}`
                                                                })
                                                            }
                                                        >
                                                            Remove
                                                        </button>
                                                    </>
                                                ) : null}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>

                {renderSharedModals()}
            </div>
        );
    }

    if (detailInternal)
    {
        const irRooms = internalAllocations.filter(
            (al) => al.internal_resource_id === detailInternal.id
        );
        return (
            <div>
                <div className="page-header">
                    <div>
                        <div className="row-gap">
                            <h2 className="page-title">{detailInternal.name}</h2>
                            <span className="badge">Internal Resource</span>
                        </div>
                        <p className="page-subtitle">
                            Room assignments and unit counts for this equipment.
                        </p>
                    </div>
                    <div className="toolbar">
                        {canManage ? (
                            <button
                                type="button"
                                className="btn"
                                onClick={() => openEditModal(detailInternal)}
                            >
                                <EditIcon size={14} />
                                <span>Rename</span>
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className="btn"
                            onClick={() => setDetailTarget(null)}
                        >
                            <ArrowLeftIcon size={15} />
                            <span>Back</span>
                        </button>
                    </div>
                </div>

                {feedback ? (
                    <div className="alert alert-success" style={{ marginBottom: 14 }}>
                        <span>{feedback}</span>
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setFeedback(null)}
                        >
                            Dismiss
                        </button>
                    </div>
                ) : null}

                <div className="card">
                    <div className="row-between" style={{ marginBottom: 12 }}>
                        <strong style={{ fontSize: '1rem' }}>
                            Assigned Rooms ({irRooms.length})
                        </strong>
                        {canManage && rooms.length > 0 ? (
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() =>
                                    openBindingModal({
                                        kind: 'internal',
                                        resourceId: detailInternal.id
                                    })
                                }
                            >
                                <PlusIcon size={14} />
                                <span>Assign to Room</span>
                            </button>
                        ) : null}
                    </div>

                    {irRooms.length === 0 ? (
                        <div className="empty-state">
                            Not assigned to any rooms yet.
                        </div>
                    ) : (
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Room</th>
                                    <th>Available</th>
                                    <th>Out of Service</th>
                                    <th style={{ textAlign: 'right' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {irRooms.map((al) => (
                                    <tr key={al.room_id}>
                                        <td style={{ fontWeight: 600 }}>{al.room_name}</td>
                                        <td>{al.unit_count - al.out_of_service_count}</td>
                                        <td>{al.out_of_service_count}</td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div
                                                className="row-gap"
                                                style={{ justifyContent: 'flex-end' }}
                                            >
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost btn-sm"
                                                    onClick={() => {
                                                        setActiveTab('Room');
                                                        setDetailTarget({
                                                            kind: 'room',
                                                            id: al.room_id
                                                        });
                                                    }}
                                                >
                                                    View Room
                                                </button>
                                                {canManage ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={() =>
                                                                openBindingModal({
                                                                    kind: 'internal',
                                                                    resourceId:
                                                                        detailInternal.id,
                                                                    roomId: al.room_id,
                                                                    unitCount: al.unit_count,
                                                                    outOfServiceCount:
                                                                        al.out_of_service_count,
                                                                    isEdit: true
                                                                })
                                                            }
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-danger btn-sm"
                                                            onClick={() =>
                                                                setDeleteBindingTarget({
                                                                    kind: 'internal',
                                                                    resourceId:
                                                                        detailInternal.id,
                                                                    roomId: al.room_id,
                                                                    label: `${detailInternal.name} in ${al.room_name}`
                                                                })
                                                            }
                                                        >
                                                            Remove
                                                        </button>
                                                    </>
                                                ) : null}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>

                {renderSharedModals()}
            </div>
        );
    }

    if (detailExternal)
    {
        const extAllocs = externalAllocations.filter(
            (al) => al.external_resource_id === detailExternal.id
        );
        const loanable = detailExternal.capacity ?? 0;
        const bookedNow = activeBookedNow.get(detailExternal.id) ?? 0;

        return (
            <div>
                <div className="page-header">
                    <div>
                        <div className="row-gap">
                            <h2 className="page-title">{detailExternal.name}</h2>
                            <span className="badge badge-success">
                                {Math.max(0, loanable - bookedNow)} Free Now
                            </span>
                            {renderAccessPill(detailExternal.permission)}
                        </div>
                        <p className="page-subtitle">
                            {loanable} loanable · {bookedNow} reserved right now ·{' '}
                            {detailExternal.out_of_service_count} out of service ·{' '}
                            {detailExternal.unit_count} total units
                        </p>
                    </div>
                    <div className="toolbar">
                        {canManage ? (
                            <button
                                type="button"
                                className="btn"
                                onClick={() => openEditModal(detailExternal)}
                            >
                                <EditIcon size={14} />
                                <span>Edit</span>
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className="btn"
                            onClick={() => setDetailTarget(null)}
                        >
                            <ArrowLeftIcon size={15} />
                            <span>Back</span>
                        </button>
                    </div>
                </div>

                {feedback ? (
                    <div className="alert alert-success" style={{ marginBottom: 14 }}>
                        <span>{feedback}</span>
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setFeedback(null)}
                        >
                            Dismiss
                        </button>
                    </div>
                ) : null}

                <div className="card" style={{ marginBottom: 18 }}>
                    <div className="field-label" style={{ marginBottom: 8 }}>
                        Booking Permissions
                    </div>
                    {renderPermissionTable(detailExternal.permission)}
                </div>

                <div className="card">
                    <div className="row-between" style={{ marginBottom: 12 }}>
                        <strong style={{ fontSize: '1rem' }}>
                            Room Placements ({extAllocs.length})
                        </strong>
                        {canManage && rooms.length > 0 ? (
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() =>
                                    openBindingModal({
                                        kind: 'external',
                                        resourceId: detailExternal.id
                                    })
                                }
                            >
                                <PlusIcon size={14} />
                                <span>Place in Room</span>
                            </button>
                        ) : null}
                    </div>

                    {extAllocs.length === 0 ? (
                        <div className="empty-state">
                            All working units are in the loanable pool.
                        </div>
                    ) : (
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Room</th>
                                    <th>Available</th>
                                    <th>Out of Service</th>
                                    <th style={{ textAlign: 'right' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {extAllocs.map((al) => (
                                    <tr key={al.room_id}>
                                        <td style={{ fontWeight: 600 }}>{al.room_name}</td>
                                        <td>{al.unit_count - al.out_of_service_count}</td>
                                        <td>{al.out_of_service_count}</td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div
                                                className="row-gap"
                                                style={{ justifyContent: 'flex-end' }}
                                            >
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost btn-sm"
                                                    onClick={() => {
                                                        setActiveTab('Room');
                                                        setDetailTarget({
                                                            kind: 'room',
                                                            id: al.room_id
                                                        });
                                                    }}
                                                >
                                                    View Room
                                                </button>
                                                {canManage ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={() =>
                                                                openBindingModal({
                                                                    kind: 'external',
                                                                    resourceId:
                                                                        detailExternal.id,
                                                                    roomId: al.room_id,
                                                                    unitCount: al.unit_count,
                                                                    outOfServiceCount:
                                                                        al.out_of_service_count,
                                                                    isEdit: true
                                                                })
                                                            }
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-danger btn-sm"
                                                            onClick={() =>
                                                                setDeleteBindingTarget({
                                                                    kind: 'external',
                                                                    resourceId:
                                                                        detailExternal.id,
                                                                    roomId: al.room_id,
                                                                    label: `${detailExternal.name} in ${al.room_name}`
                                                                })
                                                            }
                                                        >
                                                            Remove
                                                        </button>
                                                    </>
                                                ) : null}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>

                {renderSharedModals()}
            </div>
        );
    }

    function renderSharedModals()
    {
        return (
            <>
                <Modal
                    open={formState.open}
                    title={
                        formState.open
                            ? `${formState.mode === 'create' ? 'Create' : 'Edit'} ${
                                  formState.type === 'Room'
                                      ? 'Room'
                                      : formState.type === 'InternalResource'
                                        ? 'Internal Resource'
                                        : 'External Resource'
                              }`
                            : ''
                    }
                    onClose={() => setFormState({ open: false })}
                    footer={
                        <>
                            <button
                                type="button"
                                className="btn"
                                onClick={() => setFormState({ open: false })}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="resource-form"
                                className="btn btn-primary"
                                disabled={formBusy}
                            >
                                {formBusy
                                    ? 'Saving...'
                                    : formState.open && formState.mode === 'create'
                                      ? 'Create'
                                      : 'Save'}
                            </button>
                        </>
                    }
                >
                    {formState.open ? (
                        <form
                            id="resource-form"
                            className="form-stack"
                            onSubmit={handleFormSubmit}
                        >
                            {formError ? (
                                <div className="alert alert-error">{formError}</div>
                            ) : null}

                            <label className="field">
                                <span className="field-label">Name</span>
                                <input
                                    className="input"
                                    type="text"
                                    required
                                    maxLength={200}
                                    value={formName}
                                    onChange={(e) => setFormName(e.target.value)}
                                    placeholder={
                                        formState.type === 'Room'
                                            ? 'Room A / Lab 204'
                                            : formState.type === 'InternalResource'
                                              ? 'TV / Whiteboard'
                                              : 'Broom / Portable Speaker'
                                    }
                                />
                            </label>

                            {formState.type === 'Room' ||
                            formState.type === 'ExternalResource' ? (
                                <div className="field">
                                    <span className="field-label">Permission Level</span>
                                    <select
                                        className="select"
                                        value={formPermission}
                                        onChange={(e) =>
                                            setFormPermission(
                                                e.target.value as ResourcePermission
                                            )
                                        }
                                    >
                                        {RESOURCE_PERMISSIONS.map((perm) => (
                                            <option key={perm} value={perm}>
                                                {PERMISSION_LABELS[perm]}
                                            </option>
                                        ))}
                                    </select>
                                    <div style={{ marginTop: 6 }}>
                                        {renderPermissionTable(formPermission)}
                                    </div>
                                </div>
                            ) : null}

                            {formState.type === 'Room' ? (
                                <label className="row-gap" style={{ cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={formOutOfService}
                                        onChange={(e) =>
                                            setFormOutOfService(e.target.checked)
                                        }
                                    />
                                    <span className="small">
                                        Room is currently Out of Service
                                    </span>
                                </label>
                            ) : null}

                            {formState.type === 'ExternalResource' ? (
                                <div
                                    style={{
                                        display: 'grid',
                                        gridTemplateColumns: '1fr 1fr',
                                        gap: 12
                                    }}
                                >
                                    <label className="field">
                                        <span className="field-label">Total Units</span>
                                        <input
                                            className="input"
                                            type="number"
                                            min={0}
                                            required
                                            value={formUnitCount}
                                            onChange={(e) =>
                                                setFormUnitCount(Number(e.target.value))
                                            }
                                        />
                                    </label>
                                    <label className="field">
                                        <span className="field-label">Out of Service</span>
                                        <input
                                            className="input"
                                            type="number"
                                            min={0}
                                            max={formUnitCount}
                                            required
                                            value={formOosCount}
                                            onChange={(e) =>
                                                setFormOosCount(Number(e.target.value))
                                            }
                                        />
                                    </label>
                                </div>
                            ) : null}
                        </form>
                    ) : null}
                </Modal>

                <Modal
                    open={bindingState.open}
                    title={
                        bindingState.open
                            ? bindingState.kind === 'internal'
                                ? bindingState.isEdit
                                    ? 'Edit Room Assignment'
                                    : 'Assign Internal Equipment to Room'
                                : bindingState.isEdit
                                  ? 'Edit Room Placement'
                                  : 'Place External Equipment in Room'
                            : ''
                    }
                    onClose={() => setBindingState({ open: false })}
                    footer={
                        <>
                            <button
                                type="button"
                                className="btn"
                                onClick={() => setBindingState({ open: false })}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="binding-form"
                                className="btn btn-primary"
                                disabled={bindingBusy}
                            >
                                {bindingBusy ? 'Saving...' : 'Save'}
                            </button>
                        </>
                    }
                >
                    {bindingState.open ? (
                        <form
                            id="binding-form"
                            className="form-stack"
                            onSubmit={handleSaveBinding}
                        >
                            {bindingError ? (
                                <div className="alert alert-error">{bindingError}</div>
                            ) : null}

                            <label className="field">
                                <span className="field-label">
                                    {bindingState.kind === 'internal'
                                        ? 'Internal Equipment'
                                        : 'External Resource'}
                                </span>
                                <select
                                    className="select"
                                    disabled={bindingState.isEdit}
                                    value={bindingState.resourceId}
                                    onChange={(e) =>
                                        setBindingState((s) =>
                                            s.open
                                                ? {
                                                      ...s,
                                                      resourceId: Number(e.target.value)
                                                  }
                                                : s
                                        )
                                    }
                                >
                                    {(bindingState.kind === 'internal'
                                        ? internals
                                        : externals
                                    ).map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {item.name}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label className="field">
                                <span className="field-label">Room</span>
                                <select
                                    className="select"
                                    disabled={bindingState.isEdit}
                                    value={bindingState.roomId}
                                    onChange={(e) =>
                                        setBindingState((s) =>
                                            s.open
                                                ? { ...s, roomId: Number(e.target.value) }
                                                : s
                                        )
                                    }
                                >
                                    {rooms.map((rm) => (
                                        <option key={rm.id} value={rm.id}>
                                            {rm.name}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <div
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: '1fr 1fr',
                                    gap: 12
                                }}
                            >
                                <label className="field">
                                    <span className="field-label">Count in Room</span>
                                    <input
                                        className="input"
                                        type="number"
                                        min={1}
                                        required
                                        value={bindingState.unitCount}
                                        onChange={(e) =>
                                            setBindingState((s) =>
                                                s.open
                                                    ? {
                                                          ...s,
                                                          unitCount: Number(e.target.value)
                                                      }
                                                    : s
                                            )
                                        }
                                    />
                                </label>
                                <label className="field">
                                    <span className="field-label">Out of Service</span>
                                    <input
                                        className="input"
                                        type="number"
                                        min={0}
                                        max={bindingState.unitCount}
                                        required
                                        value={bindingState.outOfServiceCount}
                                        onChange={(e) =>
                                            setBindingState((s) =>
                                                s.open
                                                    ? {
                                                          ...s,
                                                          outOfServiceCount: Number(
                                                              e.target.value
                                                          )
                                                      }
                                                    : s
                                            )
                                        }
                                    />
                                </label>
                            </div>
                        </form>
                    ) : null}
                </Modal>

                <ConfirmDialog
                    open={deleteTarget !== null}
                    title="Remove Resource"
                    message={
                        deleteTarget
                            ? `Are you sure you want to remove "${deleteTarget.name}"?`
                            : ''
                    }
                    confirmLabel="Remove"
                    loading={deleting}
                    onConfirm={() => void handleDeleteResource()}
                    onCancel={() => setDeleteTarget(null)}
                />

                <ConfirmDialog
                    open={deleteBindingTarget !== null}
                    title="Remove Assignment"
                    message={
                        deleteBindingTarget
                            ? `Remove "${deleteBindingTarget.label}"?`
                            : ''
                    }
                    confirmLabel="Remove"
                    loading={deleting}
                    onConfirm={() => void handleDeleteBinding()}
                    onCancel={() => setDeleteBindingTarget(null)}
                />
            </>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Resources</h2>
                    <p className="page-subtitle">
                        {canManage
                            ? 'Manage rooms, internal equipment, external resources, and booking permissions.'
                            : 'Browse campus rooms, equipment, live status, and booking permissions.'}
                    </p>
                </div>
                <div className="toolbar">
                    <button
                        type="button"
                        className="btn"
                        onClick={() => void loadAll(false)}
                        disabled={loading}
                    >
                        <RefreshIcon size={15} />
                        <span>Refresh</span>
                    </button>
                    {canManage && activeTab !== 'Permissions' ? (
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => openCreateModal(activeTab)}
                        >
                            <PlusIcon size={15} />
                            <span>
                                {activeTab === 'Room'
                                    ? 'Add Room'
                                    : activeTab === 'InternalResource'
                                      ? 'Add Internal'
                                      : 'Add External'}
                            </span>
                        </button>
                    ) : null}
                </div>
            </div>

            {feedback ? (
                <div className="alert alert-success" style={{ marginBottom: 14 }}>
                    <span>{feedback}</span>
                    <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setFeedback(null)}
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            {error ? (
                <div className="alert alert-error" style={{ marginBottom: 14 }}>
                    <span>{error}</span>
                    <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setError(null)}
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            <div className="row-between" style={{ marginBottom: 18 }}>
                <div className="tabs">
                    <button
                        type="button"
                        className={`tab-btn${activeTab === 'Room' ? ' active' : ''}`}
                        onClick={() => setActiveTab('Room')}
                    >
                        Rooms ({rooms.length})
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${
                            activeTab === 'InternalResource' ? ' active' : ''
                        }`}
                        onClick={() => setActiveTab('InternalResource')}
                    >
                        Internal ({internals.length})
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${
                            activeTab === 'ExternalResource' ? ' active' : ''
                        }`}
                        onClick={() => setActiveTab('ExternalResource')}
                    >
                        External ({externals.length})
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${activeTab === 'Permissions' ? ' active' : ''}`}
                        onClick={() => setActiveTab('Permissions')}
                    >
                        Permissions
                    </button>
                </div>

                {activeTab !== 'Permissions' ? (
                    <input
                        className="input"
                        style={{ maxWidth: 240 }}
                        type="search"
                        placeholder="Search..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                ) : null}
            </div>

            {loading ? (
                <div className="card muted">Loading resources...</div>
            ) : activeTab === 'Permissions' ? (
                <div className="card">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Permission Policy</th>
                                <th>Secretary</th>
                                <th>Educator</th>
                                <th>Student</th>
                            </tr>
                        </thead>
                        <tbody>
                            {RESOURCE_PERMISSIONS.map((perm) => {
                                const breakdown = getPermissionRoleBreakdown(
                                    permissionMatrix,
                                    perm
                                );
                                return (
                                    <tr key={perm}>
                                        <td style={{ fontWeight: 600 }}>
                                            {PERMISSION_LABELS[perm]}
                                        </td>
                                        {breakdown.map((cell) => (
                                            <td key={cell.role}>
                                                {cell.access === 'DIRECT' ? (
                                                    <span className="badge badge-success">
                                                        Direct
                                                    </span>
                                                ) : cell.access === 'REQUEST' ? (
                                                    <span className="badge badge-warning">
                                                        Request
                                                    </span>
                                                ) : (
                                                    <span className="muted">—</span>
                                                )}
                                            </td>
                                        ))}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : activeTab === 'Room' ? (
                filteredRooms.length === 0 ? (
                    <div className="empty-state">No rooms found.</div>
                ) : (
                    <div className="list-stack">
                        {filteredRooms.map((room) => {
                            const intCount = internalAllocations.filter(
                                (al) => al.room_id === room.id
                            ).length;
                            const extCount = externalAllocations.filter(
                                (al) => al.room_id === room.id
                            ).length;
                            const inUseNow = (activeBookedNow.get(room.id) ?? 0) > 0;

                            return (
                                <div key={room.id} className="card">
                                    <div className="row-between">
                                        <div>
                                            <div className="row-gap">
                                                <strong style={{ fontSize: '1.05rem' }}>
                                                    {room.name}
                                                </strong>
                                                {room.is_out_of_service ? (
                                                    <span className="badge badge-danger">
                                                        Out of Service
                                                    </span>
                                                ) : inUseNow ? (
                                                    <span className="badge badge-info">
                                                        In Use Now
                                                    </span>
                                                ) : (
                                                    <span className="badge badge-success">
                                                        Available
                                                    </span>
                                                )}
                                                {renderAccessPill(room.permission)}
                                            </div>
                                            <div
                                                className="small muted"
                                                style={{ marginTop: 4 }}
                                            >
                                                {intCount} internal · {extCount} external
                                                equipment
                                            </div>
                                        </div>

                                        <div className="row-gap">
                                            <button
                                                type="button"
                                                className="btn btn-sm"
                                                onClick={() =>
                                                    setDetailTarget({
                                                        kind: 'room',
                                                        id: room.id
                                                    })
                                                }
                                            >
                                                Equipment ({intCount + extCount})
                                            </button>
                                            {canManage ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={() =>
                                                            void handleToggleRoomOutOfService(
                                                                room
                                                            )
                                                        }
                                                    >
                                                        {room.is_out_of_service
                                                            ? 'Enable'
                                                            : 'Out of Service'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={() =>
                                                            openEditModal(room)
                                                        }
                                                    >
                                                        <EditIcon size={13} />
                                                        <span>Edit</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-danger btn-sm"
                                                        onClick={() =>
                                                            setDeleteTarget(room)
                                                        }
                                                    >
                                                        <TrashIcon size={13} />
                                                    </button>
                                                </>
                                            ) : null}
                                        </div>
                                    </div>

                                    <div style={{ marginTop: 10 }}>
                                        {renderPermissionTable(room.permission)}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )
            ) : activeTab === 'InternalResource' ? (
                filteredInternals.length === 0 ? (
                    <div className="empty-state">No internal resources found.</div>
                ) : (
                    <div className="card">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Internal Equipment</th>
                                    <th>Available</th>
                                    <th>Out of Service</th>
                                    <th>Assigned Rooms</th>
                                    <th style={{ textAlign: 'right' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredInternals.map((ir) => {
                                    const availableUnits =
                                        ir.unit_count - ir.out_of_service_count;
                                    return (
                                        <tr key={ir.id}>
                                            <td style={{ fontWeight: 600 }}>
                                                {ir.name}
                                            </td>
                                            <td>{availableUnits}</td>
                                            <td>{ir.out_of_service_count}</td>
                                            <td>{ir.room_count}</td>
                                            <td style={{ textAlign: 'right' }}>
                                                <div
                                                    className="row-gap"
                                                    style={{ justifyContent: 'flex-end' }}
                                                >
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={() =>
                                                            setDetailTarget({
                                                                kind: 'internal',
                                                                id: ir.id
                                                            })
                                                        }
                                                    >
                                                        Rooms ({ir.room_count})
                                                    </button>
                                                    {canManage ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                className="btn btn-sm"
                                                                onClick={() =>
                                                                    openEditModal(ir)
                                                                }
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-danger btn-sm"
                                                                onClick={() =>
                                                                    setDeleteTarget(ir)
                                                                }
                                                            >
                                                                Remove
                                                            </button>
                                                        </>
                                                    ) : null}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )
            ) : filteredExternals.length === 0 ? (
                <div className="empty-state">No external resources found.</div>
            ) : (
                <div className="list-stack">
                    {filteredExternals.map((ext) => {
                        const extAllocs = externalAllocations.filter(
                            (al) => al.external_resource_id === ext.id
                        );
                        const allocatedWorking = extAllocs.reduce(
                            (acc, a) => acc + (a.unit_count - a.out_of_service_count),
                            0
                        );
                        const loanable = ext.capacity ?? 0;
                        const bookedNow = activeBookedNow.get(ext.id) ?? 0;
                        const freeNow = Math.max(0, loanable - bookedNow);

                        return (
                            <div key={ext.id} className="card">
                                <div className="row-between">
                                    <div>
                                        <div className="row-gap">
                                            <strong style={{ fontSize: '1.05rem' }}>
                                                {ext.name}
                                            </strong>
                                            {freeNow > 0 ? (
                                                <span className="badge badge-success">
                                                    {freeNow} Free Now
                                                </span>
                                            ) : (
                                                <span className="badge badge-danger">
                                                    0 Free Now
                                                </span>
                                            )}
                                            {renderAccessPill(ext.permission)}
                                        </div>
                                        <div className="small muted" style={{ marginTop: 4 }}>
                                            {loanable} Loanable · {bookedNow} Reserved Now ·{' '}
                                            {allocatedWorking} In Rooms ·{' '}
                                            {ext.out_of_service_count} Out of Service ·{' '}
                                            {ext.unit_count} Total
                                        </div>
                                    </div>

                                    <div className="row-gap">
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() =>
                                                setDetailTarget({
                                                    kind: 'external',
                                                    id: ext.id
                                                })
                                            }
                                        >
                                            Placements ({extAllocs.length})
                                        </button>
                                        {canManage ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => openEditModal(ext)}
                                                >
                                                    <EditIcon size={13} />
                                                    <span>Edit</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-danger btn-sm"
                                                    onClick={() => setDeleteTarget(ext)}
                                                >
                                                    <TrashIcon size={13} />
                                                </button>
                                            </>
                                        ) : null}
                                    </div>
                                </div>

                                <div style={{ marginTop: 10 }}>
                                    {renderPermissionTable(ext.permission)}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {renderSharedModals()}
        </div>
    );
}
