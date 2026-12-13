import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import {
    ChevronDownIcon,
    ChevronRightIcon,
    EditIcon,
    PlusIcon,
    RefreshIcon,
    TrashIcon
} from '../components/Icons';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import {
    getAccessForRole,
    getPermissionRoleBreakdown,
    PERMISSION_LABELS,
    RESOURCE_PERMISSIONS,
    type Allocation,
    type ExternalResource,
    type InternalAllocation,
    type InternalResource,
    type Resource,
    type ResourcePermission,
    type ResourceType,
    type RoomResource
} from '../types/domain';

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
    const canManage =
        user?.role === 'Administrator' || user?.role === 'Secretary';

    const [resources, setResources] = useState<Resource[]>([]);
    const [externalAllocations, setExternalAllocations] = useState<Allocation[]>([]);
    const [internalAllocations, setInternalAllocations] = useState<InternalAllocation[]>(
        []
    );
    const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
    const [collapsedSections, setCollapsedSections] = useState<
        Record<ResourceType, boolean>
    >({
        Room: false,
        InternalResource: false,
        ExternalResource: false
    });

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState<ResourceType | 'ALL'>('ALL');
    const [showMatrixModal, setShowMatrixModal] = useState(false);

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

    // Room binding modal (for both Internal -> Room and External -> Room)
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

    const loadAll = useCallback(async () =>
    {
        setLoading(true);
        setError(null);
        try
        {
            const [resList, extAllocs, intAllocs] = await Promise.all([
                api.listResources(),
                api.listAllocations(),
                api.listInternalAllocations()
            ]);
            setResources(resList);
            setExternalAllocations(extAllocs);
            setInternalAllocations(intAllocs);
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to load resources.');
        }
        finally
        {
            setLoading(false);
        }
    }, [api]);

    useEffect(() =>
    {
        void loadAll();
    }, [loadAll]);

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

    const toggleExpand = (id: number) =>
    {
        setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
    };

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
                    await api.createInternalResource({
                        name: formName.trim()
                    });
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
                    await api.updateInternalResource(id, {
                        name: formName.trim()
                    });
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
            await loadAll();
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
            await loadAll();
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
            setDeleteTarget(null);
            await loadAll();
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
            await loadAll();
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
            await loadAll();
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

    const jumpToResource = (id: number) =>
    {
        setTypeFilter('ALL');
        setSearch('');
        setExpandedIds((prev) => ({ ...prev, [id]: true }));
        const target = resources.find((r) => r.id === id);
        if (target)
        {
            setCollapsedSections((prev) => ({ ...prev, [target.resource_type]: false }));
        }
        setTimeout(() =>
        {
            document
                .getElementById(`resource-card-${id}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
    };

    const q = search.trim().toLowerCase();
    const filteredRooms = rooms.filter((r) => !q || r.name.toLowerCase().includes(q));
    const filteredInternals = internals.filter(
        (r) => !q || r.name.toLowerCase().includes(q)
    );
    const filteredExternals = externals.filter(
        (r) => !q || r.name.toLowerCase().includes(q)
    );

    const renderAccessPill = (permission: ResourcePermission) =>
    {
        if (!user || user.role === 'Administrator') return null;
        const level = getAccessForRole(permissionMatrix, permission, user.role);
        if (level === 'DIRECT')
        {
            return <span className="badge badge-success">Directly Reservable</span>;
        }
        if (level === 'REQUEST')
        {
            return <span className="badge badge-warning">Requires Request</span>;
        }
        return <span className="badge badge-danger">Not Reservable</span>;
    };

    const renderPermissionBreakdown = (permission: ResourcePermission) =>
    {
        const rows = getPermissionRoleBreakdown(permissionMatrix, permission);
        return (
            <div
                style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 6,
                    background: '#0d1118',
                    border: '1px solid var(--surface-border)',
                    fontSize: '0.78rem'
                }}
            >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    Permissions: {PERMISSION_LABELS[permission]}
                </div>
                <div className="row-gap" style={{ color: 'var(--text-muted)' }}>
                    {rows.map((r) => (
                        <span key={r.role} className="badge">
                            {r.role} |{' '}
                            {r.access === 'DIRECT'
                                ? 'Direct'
                                : r.access === 'REQUEST'
                                  ? 'Request'
                                  : 'None'}
                        </span>
                    ))}
                </div>
            </div>
        );
    };

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Resources</h2>
                    <p className="page-subtitle">
                        {canManage
                            ? 'Manage rooms, internal equipment, loanable external resources, and room assignments.'
                            : 'Browse campus rooms and equipment along with your booking access.'}
                    </p>
                </div>
                <div className="toolbar">
                    <button
                        type="button"
                        className="btn"
                        onClick={() => setShowMatrixModal(true)}
                    >
                        Permission Levels
                    </button>
                    <button
                        type="button"
                        className="btn"
                        onClick={() => void loadAll()}
                        disabled={loading}
                    >
                        <RefreshIcon size={15} />
                        <span>Refresh</span>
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

            <div className="row-between" style={{ marginBottom: 20 }}>
                <div className="tabs">
                    <button
                        type="button"
                        className={`tab-btn${typeFilter === 'ALL' ? ' active' : ''}`}
                        onClick={() => setTypeFilter('ALL')}
                    >
                        All ({resources.length})
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${typeFilter === 'Room' ? ' active' : ''}`}
                        onClick={() => setTypeFilter('Room')}
                    >
                        Rooms ({rooms.length})
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${typeFilter === 'InternalResource' ? ' active' : ''}`}
                        onClick={() => setTypeFilter('InternalResource')}
                    >
                        Internal ({internals.length})
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${typeFilter === 'ExternalResource' ? ' active' : ''}`}
                        onClick={() => setTypeFilter('ExternalResource')}
                    >
                        External ({externals.length})
                    </button>
                </div>

                <input
                    className="input"
                    style={{ maxWidth: 260 }}
                    type="search"
                    placeholder="Filter resources..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>

            {loading ? (
                <div className="card muted">Loading resources...</div>
            ) : (
                <>
                    {/* ROOMS SECTION */}
                    {typeFilter === 'ALL' || typeFilter === 'Room' ? (
                        <section className="section-block">
                            <div className="section-header-line">
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm section-title-row"
                                    style={{ paddingLeft: 0 }}
                                    onClick={() =>
                                        setCollapsedSections((p) => ({
                                            ...p,
                                            Room: !p.Room
                                        }))
                                    }
                                >
                                    {collapsedSections.Room ? (
                                        <ChevronRightIcon size={17} />
                                    ) : (
                                        <ChevronDownIcon size={17} />
                                    )}
                                    <span>Rooms</span>
                                    <span className="badge">{filteredRooms.length}</span>
                                </button>
                                {canManage ? (
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-primary"
                                        onClick={() => openCreateModal('Room')}
                                    >
                                        <PlusIcon size={14} />
                                        <span>Add Room</span>
                                    </button>
                                ) : null}
                            </div>

                            {!collapsedSections.Room ? (
                                filteredRooms.length === 0 ? (
                                    <div className="empty-state">No rooms found.</div>
                                ) : (
                                    <div className="list-stack">
                                        {filteredRooms.map((room) => {
                                            const isExpanded = Boolean(expandedIds[room.id]);
                                            const roomInternals = internalAllocations.filter(
                                                (al) => al.room_id === room.id
                                            );
                                            const roomExternals = externalAllocations.filter(
                                                (al) => al.room_id === room.id
                                            );

                                            return (
                                                <div
                                                    key={room.id}
                                                    id={`resource-card-${room.id}`}
                                                    className="card"
                                                >
                                                    <div className="row-between">
                                                        <button
                                                            type="button"
                                                            className="btn btn-ghost btn-sm"
                                                            style={{
                                                                padding: '2px 4px',
                                                                fontSize: '1rem',
                                                                fontWeight: 600,
                                                                color: 'var(--text)'
                                                            }}
                                                            onClick={() =>
                                                                toggleExpand(room.id)
                                                            }
                                                        >
                                                            {isExpanded ? (
                                                                <ChevronDownIcon size={17} />
                                                            ) : (
                                                                <ChevronRightIcon size={17} />
                                                            )}
                                                            <span>{room.name}</span>
                                                        </button>

                                                        <div className="row-gap">
                                                            {room.is_out_of_service ? (
                                                                <span className="badge badge-danger">
                                                                    Out of Service
                                                                </span>
                                                            ) : (
                                                                <span className="badge badge-success">
                                                                    Available
                                                                </span>
                                                            )}
                                                            {renderAccessPill(room.permission)}
                                                        </div>
                                                    </div>

                                                    {renderPermissionBreakdown(room.permission)}

                                                    {isExpanded ? (
                                                        <div
                                                            style={{
                                                                marginTop: 12,
                                                                display: 'flex',
                                                                flexDirection: 'column',
                                                                gap: 10
                                                            }}
                                                        >
                                                            {/* Internal resources assigned to this room */}
                                                            <div className="card-raised">
                                                                <div
                                                                    className="row-between"
                                                                    style={{ marginBottom: 8 }}
                                                                >
                                                                    <strong className="small">
                                                                        Internal Resources (
                                                                        {roomInternals.length})
                                                                    </strong>
                                                                    {canManage &&
                                                                    internals.length > 0 ? (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-sm"
                                                                            onClick={() =>
                                                                                openBindingModal(
                                                                                    {
                                                                                        kind: 'internal',
                                                                                        roomId: room.id
                                                                                    }
                                                                                )
                                                                            }
                                                                        >
                                                                            <PlusIcon size={13} />
                                                                            <span>
                                                                                Assign Internal
                                                                            </span>
                                                                        </button>
                                                                    ) : null}
                                                                </div>
                                                                {roomInternals.length === 0 ? (
                                                                    <div className="small muted">
                                                                        No internal resources
                                                                        assigned to this room.
                                                                    </div>
                                                                ) : (
                                                                    <div className="list-stack">
                                                                        {roomInternals.map(
                                                                            (al) => {
                                                                                const working =
                                                                                    al.unit_count -
                                                                                    al.out_of_service_count;
                                                                                return (
                                                                                    <div
                                                                                        key={`${al.internal_resource_id}-${al.room_id}`}
                                                                                        className="row-between"
                                                                                        style={{
                                                                                            padding:
                                                                                                '6px 8px',
                                                                                            background:
                                                                                                '#0d1118',
                                                                                            borderRadius: 5,
                                                                                            border: '1px solid var(--surface-border)'
                                                                                        }}
                                                                                    >
                                                                                        <div>
                                                                                            <div
                                                                                                className="small"
                                                                                                style={{
                                                                                                    fontWeight: 600
                                                                                                }}
                                                                                            >
                                                                                                {
                                                                                                    al.internal_resource_name
                                                                                                }
                                                                                            </div>
                                                                                            <div
                                                                                                className="small muted"
                                                                                                style={{
                                                                                                    fontSize:
                                                                                                        '0.74rem'
                                                                                                }}
                                                                                            >
                                                                                                {
                                                                                                    working
                                                                                                }{' '}
                                                                                                Available
                                                                                                ·{' '}
                                                                                                {
                                                                                                    al.out_of_service_count
                                                                                                }{' '}
                                                                                                Out
                                                                                                of
                                                                                                Service
                                                                                            </div>
                                                                                        </div>
                                                                                        <div className="row-gap">
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-ghost btn-sm"
                                                                                                onClick={() =>
                                                                                                    jumpToResource(
                                                                                                        al.internal_resource_id
                                                                                                    )
                                                                                                }
                                                                                            >
                                                                                                View
                                                                                                Resource
                                                                                            </button>
                                                                                            {canManage ? (
                                                                                                <>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-sm"
                                                                                                        onClick={() =>
                                                                                                            openBindingModal(
                                                                                                                {
                                                                                                                    kind: 'internal',
                                                                                                                    resourceId:
                                                                                                                        al.internal_resource_id,
                                                                                                                    roomId: al.room_id,
                                                                                                                    unitCount:
                                                                                                                        al.unit_count,
                                                                                                                    outOfServiceCount:
                                                                                                                        al.out_of_service_count,
                                                                                                                    isEdit: true
                                                                                                                }
                                                                                                            )
                                                                                                        }
                                                                                                    >
                                                                                                        Edit
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-danger btn-sm"
                                                                                                        onClick={() =>
                                                                                                            setDeleteBindingTarget(
                                                                                                                {
                                                                                                                    kind: 'internal',
                                                                                                                    resourceId:
                                                                                                                        al.internal_resource_id,
                                                                                                                    roomId: al.room_id,
                                                                                                                    label: `${al.internal_resource_name} in ${room.name}`
                                                                                                                }
                                                                                                            )
                                                                                                        }
                                                                                                    >
                                                                                                        Remove
                                                                                                    </button>
                                                                                                </>
                                                                                            ) : null}
                                                                                        </div>
                                                                                    </div>
                                                                                );
                                                                            }
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* External resource placements in room */}
                                                            <div className="card-raised">
                                                                <div
                                                                    className="row-between"
                                                                    style={{ marginBottom: 8 }}
                                                                >
                                                                    <strong className="small">
                                                                        Placed External
                                                                        Resources (
                                                                        {roomExternals.length})
                                                                    </strong>
                                                                    {canManage &&
                                                                    externals.length > 0 ? (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-sm"
                                                                            onClick={() =>
                                                                                openBindingModal(
                                                                                    {
                                                                                        kind: 'external',
                                                                                        roomId: room.id
                                                                                    }
                                                                                )
                                                                            }
                                                                        >
                                                                            <PlusIcon size={13} />
                                                                            <span>
                                                                                Place External
                                                                            </span>
                                                                        </button>
                                                                    ) : null}
                                                                </div>
                                                                {roomExternals.length === 0 ? (
                                                                    <div className="small muted">
                                                                        No external resources
                                                                        placed in this room.
                                                                    </div>
                                                                ) : (
                                                                    <div className="list-stack">
                                                                        {roomExternals.map(
                                                                            (al) => {
                                                                                const working =
                                                                                    al.unit_count -
                                                                                    al.out_of_service_count;
                                                                                return (
                                                                                    <div
                                                                                        key={`${al.external_resource_id}-${al.room_id}`}
                                                                                        className="row-between"
                                                                                        style={{
                                                                                            padding:
                                                                                                '6px 8px',
                                                                                            background:
                                                                                                '#0d1118',
                                                                                            borderRadius: 5,
                                                                                            border: '1px solid var(--surface-border)'
                                                                                        }}
                                                                                    >
                                                                                        <div>
                                                                                            <div
                                                                                                className="small"
                                                                                                style={{
                                                                                                    fontWeight: 600
                                                                                                }}
                                                                                            >
                                                                                                {
                                                                                                    al.external_resource_name
                                                                                                }
                                                                                            </div>
                                                                                            <div
                                                                                                className="small muted"
                                                                                                style={{
                                                                                                    fontSize:
                                                                                                        '0.74rem'
                                                                                                }}
                                                                                            >
                                                                                                {
                                                                                                    working
                                                                                                }{' '}
                                                                                                Available
                                                                                                ·{' '}
                                                                                                {
                                                                                                    al.out_of_service_count
                                                                                                }{' '}
                                                                                                Out
                                                                                                of
                                                                                                Service
                                                                                            </div>
                                                                                        </div>
                                                                                        <div className="row-gap">
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-ghost btn-sm"
                                                                                                onClick={() =>
                                                                                                    jumpToResource(
                                                                                                        al.external_resource_id
                                                                                                    )
                                                                                                }
                                                                                            >
                                                                                                View
                                                                                                Resource
                                                                                            </button>
                                                                                            {canManage ? (
                                                                                                <>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-sm"
                                                                                                        onClick={() =>
                                                                                                            openBindingModal(
                                                                                                                {
                                                                                                                    kind: 'external',
                                                                                                                    resourceId:
                                                                                                                        al.external_resource_id,
                                                                                                                    roomId: al.room_id,
                                                                                                                    unitCount:
                                                                                                                        al.unit_count,
                                                                                                                    outOfServiceCount:
                                                                                                                        al.out_of_service_count,
                                                                                                                    isEdit: true
                                                                                                                }
                                                                                                            )
                                                                                                        }
                                                                                                    >
                                                                                                        Edit
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-danger btn-sm"
                                                                                                        onClick={() =>
                                                                                                            setDeleteBindingTarget(
                                                                                                                {
                                                                                                                    kind: 'external',
                                                                                                                    resourceId:
                                                                                                                        al.external_resource_id,
                                                                                                                    roomId: al.room_id,
                                                                                                                    label: `${al.external_resource_name} in ${room.name}`
                                                                                                                }
                                                                                                            )
                                                                                                        }
                                                                                                    >
                                                                                                        Remove
                                                                                                    </button>
                                                                                                </>
                                                                                            ) : null}
                                                                                        </div>
                                                                                    </div>
                                                                                );
                                                                            }
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ) : null}

                                                    {canManage ? (
                                                        <div
                                                            className="row-between"
                                                            style={{ marginTop: 12 }}
                                                        >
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
                                                                    ? 'Mark Available'
                                                                    : 'Mark Out of Service'}
                                                            </button>
                                                            <div className="row-gap">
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
                                                                    <span>Remove</span>
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                            ) : null}
                        </section>
                    ) : null}

                    {/* INTERNAL RESOURCES SECTION */}
                    {typeFilter === 'ALL' || typeFilter === 'InternalResource' ? (
                        <section className="section-block">
                            <div className="section-header-line">
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm section-title-row"
                                    style={{ paddingLeft: 0 }}
                                    onClick={() =>
                                        setCollapsedSections((p) => ({
                                            ...p,
                                            InternalResource: !p.InternalResource
                                        }))
                                    }
                                >
                                    {collapsedSections.InternalResource ? (
                                        <ChevronRightIcon size={17} />
                                    ) : (
                                        <ChevronDownIcon size={17} />
                                    )}
                                    <span>Internal</span>
                                    <span className="badge">{filteredInternals.length}</span>
                                </button>
                                {canManage ? (
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-primary"
                                        onClick={() => openCreateModal('InternalResource')}
                                    >
                                        <PlusIcon size={14} />
                                        <span>Add Internal</span>
                                    </button>
                                ) : null}
                            </div>

                            {!collapsedSections.InternalResource ? (
                                filteredInternals.length === 0 ? (
                                    <div className="empty-state">
                                        No internal resources found.
                                    </div>
                                ) : (
                                    <div className="list-stack">
                                        {filteredInternals.map((ir) => {
                                            const irRooms = internalAllocations.filter(
                                                (al) => al.internal_resource_id === ir.id
                                            );
                                            const availableUnits =
                                                ir.unit_count - ir.out_of_service_count;
                                            const isExpanded = Boolean(expandedIds[ir.id]);

                                            return (
                                                <div
                                                    key={ir.id}
                                                    id={`resource-card-${ir.id}`}
                                                    className="card"
                                                >
                                                    <div className="row-between">
                                                        <button
                                                            type="button"
                                                            className="btn btn-ghost btn-sm"
                                                            style={{
                                                                padding: '2px 4px',
                                                                fontSize: '1rem',
                                                                fontWeight: 600,
                                                                color: 'var(--text)'
                                                            }}
                                                            onClick={() =>
                                                                toggleExpand(ir.id)
                                                            }
                                                        >
                                                            {isExpanded ? (
                                                                <ChevronDownIcon size={17} />
                                                            ) : (
                                                                <ChevronRightIcon size={17} />
                                                            )}
                                                            <span>{ir.name}</span>
                                                        </button>
                                                        <span className="badge">
                                                            Included with room
                                                        </span>
                                                    </div>

                                                    <div
                                                        className="small muted"
                                                        style={{ marginTop: 6 }}
                                                    >
                                                        {availableUnits} Available ·{' '}
                                                        {ir.out_of_service_count} Out of
                                                        Service · Across {irRooms.length}{' '}
                                                        room{irRooms.length === 1 ? '' : 's'}
                                                    </div>

                                                    {isExpanded ? (
                                                        <div
                                                            className="card-raised"
                                                            style={{ marginTop: 10 }}
                                                        >
                                                            <div
                                                                className="row-between"
                                                                style={{ marginBottom: 8 }}
                                                            >
                                                                <strong className="small">
                                                                    Rooms ({irRooms.length})
                                                                </strong>
                                                                {canManage && rooms.length > 0 ? (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-sm"
                                                                        onClick={() =>
                                                                            openBindingModal({
                                                                                kind: 'internal',
                                                                                resourceId:
                                                                                    ir.id
                                                                            })
                                                                        }
                                                                    >
                                                                        <PlusIcon size={13} />
                                                                        <span>Assign to Room</span>
                                                                    </button>
                                                                ) : null}
                                                            </div>

                                                            {irRooms.length === 0 ? (
                                                                <div className="small muted">
                                                                    Not assigned to any rooms
                                                                    yet.
                                                                </div>
                                                            ) : (
                                                                <div className="list-stack">
                                                                    {irRooms.map((al) => {
                                                                        const working =
                                                                            al.unit_count -
                                                                            al.out_of_service_count;
                                                                        return (
                                                                            <div
                                                                                key={al.room_id}
                                                                                className="row-between"
                                                                                style={{
                                                                                    padding:
                                                                                        '6px 8px',
                                                                                    background:
                                                                                        '#0d1118',
                                                                                    borderRadius: 5,
                                                                                    border: '1px solid var(--surface-border)'
                                                                                }}
                                                                            >
                                                                                <div>
                                                                                    <div
                                                                                        className="small"
                                                                                        style={{
                                                                                            fontWeight: 600
                                                                                        }}
                                                                                    >
                                                                                        {
                                                                                            al.room_name
                                                                                        }
                                                                                    </div>
                                                                                    <div
                                                                                        className="small muted"
                                                                                        style={{
                                                                                            fontSize:
                                                                                                '0.74rem'
                                                                                        }}
                                                                                    >
                                                                                        {working}{' '}
                                                                                        Available ·{' '}
                                                                                        {
                                                                                            al.out_of_service_count
                                                                                        }{' '}
                                                                                        Out of
                                                                                        Service
                                                                                    </div>
                                                                                </div>
                                                                                <div className="row-gap">
                                                                                    <button
                                                                                        type="button"
                                                                                        className="btn btn-ghost btn-sm"
                                                                                        onClick={() =>
                                                                                            jumpToResource(
                                                                                                al.room_id
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        View Room
                                                                                    </button>
                                                                                    {canManage ? (
                                                                                        <>
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-sm"
                                                                                                onClick={() =>
                                                                                                    openBindingModal(
                                                                                                        {
                                                                                                            kind: 'internal',
                                                                                                            resourceId:
                                                                                                                ir.id,
                                                                                                            roomId: al.room_id,
                                                                                                            unitCount:
                                                                                                                al.unit_count,
                                                                                                            outOfServiceCount:
                                                                                                                al.out_of_service_count,
                                                                                                            isEdit: true
                                                                                                        }
                                                                                                    )
                                                                                                }
                                                                                            >
                                                                                                Edit
                                                                                            </button>
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-danger btn-sm"
                                                                                                onClick={() =>
                                                                                                    setDeleteBindingTarget(
                                                                                                        {
                                                                                                            kind: 'internal',
                                                                                                            resourceId:
                                                                                                                ir.id,
                                                                                                            roomId: al.room_id,
                                                                                                            label: `${ir.name} in ${al.room_name}`
                                                                                                        }
                                                                                                    )
                                                                                                }
                                                                                            >
                                                                                                Remove
                                                                                            </button>
                                                                                        </>
                                                                                    ) : null}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : null}

                                                    {canManage ? (
                                                        <div
                                                            className="row-gap"
                                                            style={{
                                                                justifyContent: 'flex-end',
                                                                marginTop: 10
                                                            }}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="btn btn-sm"
                                                                onClick={() => openEditModal(ir)}
                                                            >
                                                                <EditIcon size={13} />
                                                                <span>Edit</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-danger btn-sm"
                                                                onClick={() =>
                                                                    setDeleteTarget(ir)
                                                                }
                                                            >
                                                                <TrashIcon size={13} />
                                                                <span>Remove</span>
                                                            </button>
                                                        </div>
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                            ) : null}
                        </section>
                    ) : null}

                    {/* EXTERNAL RESOURCES SECTION */}
                    {typeFilter === 'ALL' || typeFilter === 'ExternalResource' ? (
                        <section className="section-block">
                            <div className="section-header-line">
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm section-title-row"
                                    style={{ paddingLeft: 0 }}
                                    onClick={() =>
                                        setCollapsedSections((p) => ({
                                            ...p,
                                            ExternalResource: !p.ExternalResource
                                        }))
                                    }
                                >
                                    {collapsedSections.ExternalResource ? (
                                        <ChevronRightIcon size={17} />
                                    ) : (
                                        <ChevronDownIcon size={17} />
                                    )}
                                    <span>External</span>
                                    <span className="badge">{filteredExternals.length}</span>
                                </button>
                                {canManage ? (
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-primary"
                                        onClick={() => openCreateModal('ExternalResource')}
                                    >
                                        <PlusIcon size={14} />
                                        <span>Add External</span>
                                    </button>
                                ) : null}
                            </div>

                            {!collapsedSections.ExternalResource ? (
                                filteredExternals.length === 0 ? (
                                    <div className="empty-state">
                                        No external resources found.
                                    </div>
                                ) : (
                                    <div className="list-stack">
                                        {filteredExternals.map((ext) => {
                                            const extAllocs = externalAllocations.filter(
                                                (al) => al.external_resource_id === ext.id
                                            );
                                            const allocatedWorking = extAllocs.reduce(
                                                (acc, a) =>
                                                    acc + (a.unit_count - a.out_of_service_count),
                                                0
                                            );
                                            const loanableCap = ext.capacity ?? 0;
                                            const isExpanded = Boolean(expandedIds[ext.id]);

                                            return (
                                                <div
                                                    key={ext.id}
                                                    id={`resource-card-${ext.id}`}
                                                    className="card"
                                                >
                                                    <div className="row-between">
                                                        <button
                                                            type="button"
                                                            className="btn btn-ghost btn-sm"
                                                            style={{
                                                                padding: '2px 4px',
                                                                fontSize: '1rem',
                                                                fontWeight: 600,
                                                                color: 'var(--text)'
                                                            }}
                                                            onClick={() =>
                                                                toggleExpand(ext.id)
                                                            }
                                                        >
                                                            {isExpanded ? (
                                                                <ChevronDownIcon size={17} />
                                                            ) : (
                                                                <ChevronRightIcon size={17} />
                                                            )}
                                                            <span>{ext.name}</span>
                                                        </button>

                                                        <div className="row-gap">
                                                            {loanableCap > 0 ? (
                                                                <span className="badge badge-success">
                                                                    {loanableCap} Available
                                                                </span>
                                                            ) : (
                                                                <span className="badge badge-danger">
                                                                    0 Available
                                                                </span>
                                                            )}
                                                            {renderAccessPill(ext.permission)}
                                                        </div>
                                                    </div>

                                                    <div
                                                        className="small muted"
                                                        style={{ marginTop: 6 }}
                                                    >
                                                        {loanableCap} Available ·{' '}
                                                        {allocatedWorking} In Rooms ·{' '}
                                                        {ext.out_of_service_count} Out of Service ·{' '}
                                                        {ext.unit_count} Total
                                                    </div>

                                                    {renderPermissionBreakdown(ext.permission)}

                                                    {isExpanded ? (
                                                        <div
                                                            className="card-raised"
                                                            style={{ marginTop: 10 }}
                                                        >
                                                            <div
                                                                className="row-between"
                                                                style={{ marginBottom: 8 }}
                                                            >
                                                                <strong className="small">
                                                                    Room Placements (
                                                                    {extAllocs.length})
                                                                </strong>
                                                                {canManage && rooms.length > 0 ? (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-sm"
                                                                        onClick={() =>
                                                                            openBindingModal({
                                                                                kind: 'external',
                                                                                resourceId:
                                                                                    ext.id
                                                                            })
                                                                        }
                                                                    >
                                                                        <PlusIcon size={13} />
                                                                        <span>
                                                                            Place in Room
                                                                        </span>
                                                                    </button>
                                                                ) : null}
                                                            </div>

                                                            {extAllocs.length === 0 ? (
                                                                <div className="small muted">
                                                                    All working units are
                                                                    available for reservation.
                                                                </div>
                                                            ) : (
                                                                <div className="list-stack">
                                                                    {extAllocs.map((al) => {
                                                                        const working =
                                                                            al.unit_count -
                                                                            al.out_of_service_count;
                                                                        return (
                                                                            <div
                                                                                key={al.room_id}
                                                                                className="row-between"
                                                                                style={{
                                                                                    padding:
                                                                                        '6px 8px',
                                                                                    background:
                                                                                        '#0d1118',
                                                                                    borderRadius: 5,
                                                                                    border: '1px solid var(--surface-border)'
                                                                                }}
                                                                            >
                                                                                <div>
                                                                                    <div
                                                                                        className="small"
                                                                                        style={{
                                                                                            fontWeight: 600
                                                                                        }}
                                                                                    >
                                                                                        {
                                                                                            al.room_name
                                                                                        }
                                                                                    </div>
                                                                                    <div
                                                                                        className="small muted"
                                                                                        style={{
                                                                                            fontSize:
                                                                                                '0.74rem'
                                                                                        }}
                                                                                    >
                                                                                        {working}{' '}
                                                                                        Available ·{' '}
                                                                                        {
                                                                                            al.out_of_service_count
                                                                                        }{' '}
                                                                                        Out of
                                                                                        Service
                                                                                    </div>
                                                                                </div>
                                                                                <div className="row-gap">
                                                                                    <button
                                                                                        type="button"
                                                                                        className="btn btn-ghost btn-sm"
                                                                                        onClick={() =>
                                                                                            jumpToResource(
                                                                                                al.room_id
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        View Room
                                                                                    </button>
                                                                                    {canManage ? (
                                                                                        <>
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-sm"
                                                                                                onClick={() =>
                                                                                                    openBindingModal(
                                                                                                        {
                                                                                                            kind: 'external',
                                                                                                            resourceId:
                                                                                                                ext.id,
                                                                                                            roomId: al.room_id,
                                                                                                            unitCount:
                                                                                                                al.unit_count,
                                                                                                            outOfServiceCount:
                                                                                                                al.out_of_service_count,
                                                                                                            isEdit: true
                                                                                                        }
                                                                                                    )
                                                                                                }
                                                                                            >
                                                                                                Edit
                                                                                            </button>
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-danger btn-sm"
                                                                                                onClick={() =>
                                                                                                    setDeleteBindingTarget(
                                                                                                        {
                                                                                                            kind: 'external',
                                                                                                            resourceId:
                                                                                                                ext.id,
                                                                                                            roomId: al.room_id,
                                                                                                            label: `${ext.name} in ${al.room_name}`
                                                                                                        }
                                                                                                    )
                                                                                                }
                                                                                            >
                                                                                                Remove
                                                                                            </button>
                                                                                        </>
                                                                                    ) : null}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : null}

                                                    {canManage ? (
                                                        <div
                                                            className="row-gap"
                                                            style={{
                                                                justifyContent: 'flex-end',
                                                                marginTop: 10
                                                            }}
                                                        >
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
                                                                onClick={() =>
                                                                    setDeleteTarget(ext)
                                                                }
                                                            >
                                                                <TrashIcon size={13} />
                                                                <span>Remove</span>
                                                            </button>
                                                        </div>
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                            ) : null}
                        </section>
                    ) : null}
                </>
            )}

            {/* Create / Modify Resource Modal */}
            <Modal
                open={formState.open}
                title={
                    formState.open
                        ? `${formState.mode === 'create' ? 'Create' : 'Modify'} ${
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
                                  ? 'Create Resource'
                                  : 'Save Changes'}
                        </button>
                    </>
                }
            >
                {formState.open ? (
                    <form id="resource-form" className="form-stack" onSubmit={handleFormSubmit}>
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
                            <label className="field">
                                <span className="field-label">Permission Level</span>
                                <select
                                    className="select"
                                    value={formPermission}
                                    onChange={(e) =>
                                        setFormPermission(e.target.value as ResourcePermission)
                                    }
                                >
                                    {RESOURCE_PERMISSIONS.map((perm) => (
                                        <option key={perm} value={perm}>
                                            {PERMISSION_LABELS[perm]}
                                        </option>
                                    ))}
                                </select>
                                {renderPermissionBreakdown(formPermission)}
                            </label>
                        ) : null}

                        {formState.type === 'Room' ? (
                            <label className="row-gap" style={{ cursor: 'pointer' }}>
                                <input
                                    type="checkbox"
                                    checked={formOutOfService}
                                    onChange={(e) => setFormOutOfService(e.target.checked)}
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
                                    <span className="field-label">Total Unit Count</span>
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
                                    <span className="field-label">Out of Service Count</span>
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

            {/* Bind Internal or External Resource to Room Modal */}
            <Modal
                open={bindingState.open}
                title={
                    bindingState.open
                        ? bindingState.kind === 'internal'
                            ? bindingState.isEdit
                                ? 'Edit Internal Resource in Room'
                                : 'Assign Internal Resource to Room'
                            : bindingState.isEdit
                              ? 'Edit External Resource Placement'
                              : 'Place External Resource in Room'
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
                            {bindingBusy ? 'Saving...' : 'Save Assignment'}
                        </button>
                    </>
                }
            >
                {bindingState.open ? (
                    <form id="binding-form" className="form-stack" onSubmit={handleSaveBinding}>
                        {bindingError ? (
                            <div className="alert alert-error">{bindingError}</div>
                        ) : null}

                        <label className="field">
                            <span className="field-label">
                                {bindingState.kind === 'internal'
                                    ? 'Internal Resource'
                                    : 'External Resource'}
                            </span>
                            <select
                                className="select"
                                disabled={bindingState.isEdit}
                                value={bindingState.resourceId}
                                onChange={(e) =>
                                    setBindingState((s) =>
                                        s.open
                                            ? { ...s, resourceId: Number(e.target.value) }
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
                                        s.open ? { ...s, roomId: Number(e.target.value) } : s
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
                                                ? { ...s, unitCount: Number(e.target.value) }
                                                : s
                                        )
                                    }
                                />
                            </label>
                            <label className="field">
                                <span className="field-label">Out of Service in Room</span>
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
                                                      outOfServiceCount: Number(e.target.value)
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

            {/* Permission Levels Modal */}
            <Modal
                open={showMatrixModal}
                title="Resource Permission Levels"
                wide
                onClose={() => setShowMatrixModal(false)}
                footer={
                    <button
                        type="button"
                        className="btn"
                        onClick={() => setShowMatrixModal(false)}
                    >
                        Close
                    </button>
                }
            >
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>Permission Level</th>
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
                title="Remove Room Assignment"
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
        </div>
    );
}
