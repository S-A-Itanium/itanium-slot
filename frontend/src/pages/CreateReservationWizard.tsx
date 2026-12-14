import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ArrowLeftIcon } from '../components/Icons';
import {
    PeriodMatrixGrid,
    type SelectedPeriodSlot
} from '../components/PeriodMatrixGrid';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import {
    formatTimeShort,
    getAccessForRole,
    RESOURCE_TYPE_LABELS,
    type ClassPeriod,
    type InternalAllocation,
    type Reservation,
    type ReservationRequestSummary,
    type Resource,
    type ScheduledPeriod,
    type User
} from '../types/domain';

type CreateReservationWizardProps = {
    onCancel: () => void;
    onComplete: (message: string) => void;
};

type AvailabilityStatus =
    | { kind: 'DIRECT'; freeUnits: number }
    | { kind: 'REQUEST'; freeUnits: number }
    | { kind: 'RESERVED'; conflictSummary: string }
    | { kind: 'NO_PERMISSION'; reason: string }
    | { kind: 'OUT_OF_SERVICE'; reason: string }
    | { kind: 'INTERNAL'; roomNames: string[] };

export function CreateReservationWizard({
    onCancel,
    onComplete
}: CreateReservationWizardProps)
{
    const { api, user, permissionMatrix, refreshOpenRequestsCount } = useAuth();
    const { serverDate, serverTimeStr, subscribe } = useRealtime();

    const [classPeriods, setClassPeriods] = useState<ClassPeriod[]>([]);
    const [scheduledPeriods, setScheduledPeriods] = useState<ScheduledPeriod[]>([]);
    const [resources, setResources] = useState<Resource[]>([]);
    const [internalAllocations, setInternalAllocations] = useState<InternalAllocation[]>(
        []
    );
    const [approvedReservations, setApprovedReservations] = useState<Reservation[]>([]);
    const [openRequests, setOpenRequests] = useState<ReservationRequestSummary[]>([]);
    const [allUsers, setAllUsers] = useState<User[]>([]);

    const [selectedSlotsMap, setSelectedSlotsMap] = useState<
        Record<string, SelectedPeriodSlot>
    >({});
    const [selectedResources, setSelectedResources] = useState<Record<number, number>>(
        {}
    );
    const [requestMessage, setRequestMessage] = useState('');
    const [onBehalfUserId, setOnBehalfUserId] = useState<number>(user?.id ?? 0);

    const [resourceSearch, setResourceSearch] = useState('');
    const [showUnavailable, setShowUnavailable] = useState(false);
    const [removedNotice, setRemovedNotice] = useState<string | null>(null);

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [liveNotice, setLiveNotice] = useState<string | null>(null);

    const loadWizardData = useCallback(
        async (silent = false) =>
        {
            if (!silent)
            {
                setLoading(true);
            }
            setError(null);
            try
            {
                const [cps, sps, resList, intAllocs, approved, usersList, openReqs] =
                    await Promise.all([
                        api.listClassPeriods(),
                        api.listScheduledPeriods(),
                        api.listResources(),
                        api.listInternalAllocations(),
                        api.listReservations({ status: 'Aproved' }),
                        user?.role === 'Administrator'
                            ? api.listUsers()
                            : Promise.resolve([]),
                        api.listReservationRequests({ status: 'Open' })
                    ]);

                setClassPeriods(cps);
                setScheduledPeriods(sps);
                setResources(resList);
                setInternalAllocations(intAllocs);
                setApprovedReservations(approved);
                setOpenRequests(openReqs);
                if (user?.role === 'Administrator')
                {
                    setAllUsers(usersList);
                }
            }
            catch (err)
            {
                if (!silent)
                {
                    setError(
                        err instanceof Error
                            ? err.message
                            : 'Failed to load scheduling data.'
                    );
                }
            }
            finally
            {
                if (!silent)
                {
                    setLoading(false);
                }
            }
        },
        [api, user]
    );

    useEffect(() =>
    {
        void loadWizardData(false);
    }, [loadWizardData]);

    const hasSelectedSlots = Object.keys(selectedSlotsMap).length > 0;
    const hasSelection = useRef(hasSelectedSlots);
    hasSelection.current = hasSelectedSlots;

    // Fetch fresh availability when the list first appears
    useEffect(() =>
    {
        if (hasSelectedSlots)
        {
            void loadWizardData(true);
        }
        else
        {
            setLiveNotice(null);
            setRemovedNotice(null);
        }
    }, [hasSelectedSlots, loadWizardData]);

    useEffect(() =>
    {
        return subscribe(
            [
                'reservations:changed',
                'requests:changed',
                'resources:changed',
                'scheduling:changed'
            ],
            () =>
            {
                void loadWizardData(true);
                if (hasSelection.current)
                {
                    setLiveNotice('Availability changed. The list below is up to date.');
                }
            }
        );
    }, [subscribe, loadWizardData]);

    const effectiveUser: User | null = useMemo(() =>
    {
        if (!user) return null;
        if (user.role !== 'Administrator') return user;
        return allUsers.find((u) => u.id === onBehalfUserId) ?? user;
    }, [user, allUsers, onBehalfUserId]);

    const selectedSlots = useMemo(() =>
    {
        return Object.values(selectedSlotsMap).sort((a, b) =>
            a.date !== b.date
                ? a.date.localeCompare(b.date)
                : a.classPeriod.start_time.localeCompare(b.classPeriod.start_time)
        );
    }, [selectedSlotsMap]);

    const toggleSlot = (date: string, cp: ClassPeriod) =>
    {
        const key = `${date}|${cp.id}`;
        setSelectedSlotsMap((prev) =>
        {
            const copy = { ...prev };
            if (copy[key])
            {
                delete copy[key];
            }
            else
            {
                copy[key] = { key, date, classPeriod: cp };
            }
            return copy;
        });
    };

    const availabilityMap = useMemo(() =>
    {
        const map = new Map<number, AvailabilityStatus>();
        if (!effectiveUser) return map;

        for (const res of resources)
        {
            if (res.resource_type === 'InternalResource')
            {
                const roomNames = internalAllocations
                    .filter((al) => al.internal_resource_id === res.id)
                    .map((al) => al.room_name);
                map.set(res.id, {
                    kind: 'INTERNAL',
                    roomNames
                });
                continue;
            }

            const access = getAccessForRole(
                permissionMatrix,
                res.permission,
                effectiveUser.role
            );

            if (!access)
            {
                map.set(res.id, {
                    kind: 'NO_PERMISSION',
                    reason: `Your role (${effectiveUser.role}) cannot reserve or request this resource.`
                });
                continue;
            }

            const cap = res.capacity ?? 0;
            if ((res.resource_type === 'Room' && res.is_out_of_service) || cap <= 0)
            {
                map.set(res.id, {
                    kind: 'OUT_OF_SERVICE',
                    reason:
                        res.resource_type === 'Room'
                            ? 'This room is currently out of service.'
                            : 'No units are currently available.'
                });
                continue;
            }

            let minFree = cap;
            const conflictedSlots: string[] = [];

            for (const slot of selectedSlots)
            {
                let bookedQty = 0;
                for (const existing of approvedReservations)
                {
                    if (existing.resource_id !== res.id) continue;
                    const overlaps = existing.scheduled_periods.some(
                        (sp) =>
                            sp.period_date === slot.date &&
                            sp.class_period_id === slot.classPeriod.id
                    );
                    if (overlaps)
                    {
                        bookedQty += existing.quantity;
                    }
                }

                const freeInSlot = cap - bookedQty;
                if (freeInSlot < minFree)
                {
                    minFree = freeInSlot;
                }
                if (freeInSlot <= 0)
                {
                    conflictedSlots.push(
                        `${slot.date} ${formatTimeShort(slot.classPeriod.start_time)}`
                    );
                }
            }

            if (minFree <= 0)
            {
                map.set(res.id, {
                    kind: 'RESERVED',
                    conflictSummary: `Already booked on ${conflictedSlots
                        .slice(0, 2)
                        .join(', ')}${
                        conflictedSlots.length > 2
                            ? ` (+${conflictedSlots.length - 2} more)`
                            : ''
                    }`
                });
                continue;
            }

            map.set(res.id, {
                kind: access,
                freeUnits: minFree
            });
        }

        return map;
    }, [
        effectiveUser,
        resources,
        internalAllocations,
        permissionMatrix,
        selectedSlots,
        approvedReservations
    ]);

    // Precise check: load AwaitingAproval reservations to find resource+period overlaps
    const [awaitingReservations, setAwaitingReservations] = useState<Reservation[]>([]);

    useEffect(() =>
    {
        if (openRequests.length === 0)
        {
            setAwaitingReservations([]);
            return;
        }
        api.listReservations({ status: 'AwaitingAproval' })
            .then(setAwaitingReservations)
            .catch(() => setAwaitingReservations([]));
    }, [api, openRequests]);

    // Resource IDs that have at least one pending (AwaitingAproval) reservation
    // overlapping any of the currently selected slots.
    const pendingResourceIds = useMemo(() =>
    {
        const ids = new Set<number>();
        if (selectedSlots.length === 0) return ids;

        for (const res of resources)
        {
            for (const slot of selectedSlots)
            {
                const hasPending = awaitingReservations.some(
                    (r) =>
                        r.resource_id === res.id &&
                        r.scheduled_periods.some(
                            (sp) =>
                                sp.period_date === slot.date &&
                                sp.class_period_id === slot.classPeriod.id
                        )
                );
                if (hasPending)
                {
                    ids.add(res.id);
                    break;
                }
            }
        }
        return ids;
    }, [selectedSlots, awaitingReservations, resources]);

    const hasExpiredSelectedSlots = useMemo(
        () =>
            selectedSlots.some(
                (s) =>
                    s.date < serverDate ||
                    (s.date === serverDate && s.classPeriod.end_time <= serverTimeStr)
            ),
        [selectedSlots, serverDate, serverTimeStr]
    );

    // Uncheck or clamp resources that the current periods can no longer satisfy,
    // and say so: the change happens while the person is looking at the list.
    useEffect(() =>
    {
        const next: Record<number, number> = {};
        const notes: string[] = [];
        for (const [idStr, qty] of Object.entries(selectedResources))
        {
            const id = Number(idStr);
            const st = availabilityMap.get(id);
            const name = resources.find((r) => r.id === id)?.name ?? `Resource ${id}`;
            if (st && (st.kind === 'DIRECT' || st.kind === 'REQUEST'))
            {
                next[id] = Math.min(qty, st.freeUnits);
                if (next[id] !== qty)
                {
                    notes.push(`${name} lowered to ${next[id]}`);
                }
            }
            else
            {
                notes.push(`${name} unchecked`);
            }
        }

        if (notes.length > 0)
        {
            setSelectedResources(next);
            setRemovedNotice(
                `Not free for every selected period: ${notes.join(', ')}.`
            );
        }
    }, [availabilityMap, resources, selectedResources]);

    const toggleSelectResource = (res: Resource, status: AvailabilityStatus) =>
    {
        if (status.kind !== 'DIRECT' && status.kind !== 'REQUEST') return;
        setRemovedNotice(null);
        setSelectedResources((prev) =>
        {
            const copy = { ...prev };
            if (copy[res.id])
            {
                delete copy[res.id];
            }
            else
            {
                copy[res.id] = 1;
            }
            return copy;
        });
    };

    const updateResourceQty = (resId: number, qty: number, maxQty: number) =>
    {
        const clamped = Math.max(1, Math.min(maxQty, qty));
        setSelectedResources((prev) => ({ ...prev, [resId]: clamped }));
    };

    const selectedSummary = useMemo(() =>
    {
        const direct: Array<{ resource: Resource; quantity: number }> = [];
        const request: Array<{ resource: Resource; quantity: number }> = [];

        for (const [idStr, qty] of Object.entries(selectedResources))
        {
            const id = Number(idStr);
            const res = resources.find((r) => r.id === id);
            const st = availabilityMap.get(id);
            if (!res || !st) continue;
            if (st.kind === 'DIRECT')
            {
                direct.push({ resource: res, quantity: qty });
            }
            else if (st.kind === 'REQUEST')
            {
                request.push({ resource: res, quantity: qty });
            }
        }

        return { direct, request };
    }, [selectedResources, resources, availabilityMap]);

    const describeItems = (items: Array<{ resource: Resource; quantity: number }>) =>
        items
            .map((i) => (i.quantity > 1 ? `${i.resource.name} ×${i.quantity}` : i.resource.name))
            .join(', ');

    const handleSubmitBooking = async () =>
    {
        if (!effectiveUser || selectedSlots.length === 0) return;
        const { direct, request } = selectedSummary;
        if (direct.length === 0 && request.length === 0) return;

        setSubmitting(true);
        setError(null);

        try
        {
            const currentScheduled = [...scheduledPeriods];
            const periodIds: number[] = [];

            for (const slot of selectedSlots)
            {
                const existing = currentScheduled.find(
                    (sp) =>
                        sp.period_date === slot.date &&
                        sp.class_period_id === slot.classPeriod.id
                );
                if (existing)
                {
                    periodIds.push(existing.id);
                }
                else
                {
                    try
                    {
                        const created = await api.createScheduledPeriod({
                            class_period_id: slot.classPeriod.id,
                            period_date: slot.date
                        });
                        currentScheduled.push(created);
                        periodIds.push(created.id);
                    }
                    catch
                    {
                        const reloaded = await api.listScheduledPeriods({
                            date: slot.date,
                            classPeriodId: slot.classPeriod.id
                        });
                        if (reloaded[0])
                        {
                            periodIds.push(reloaded[0].id);
                        }
                        else
                        {
                            throw new Error(
                                `Unable to reserve time slot on ${slot.date}.`
                            );
                        }
                    }
                }
            }

            await api.createBooking({
                user_id: effectiveUser.id,
                scheduled_period_ids: periodIds,
                request_message: requestMessage.trim(),
                items: [...direct, ...request].map((item) => ({
                    resource_id: item.resource.id,
                    quantity: item.quantity
                }))
            });

            await refreshOpenRequestsCount();

            // One resource needing approval keeps the whole reservation pending
            const pendingCount = direct.length + request.length;
            onComplete(
                request.length === 0
                    ? 'Reservation confirmed.'
                    : `Reservation request sent. ${pendingCount} resource${pendingCount > 1 ? 's' : ''} awaiting approval.`
            );
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to create reservation.');
        }
        finally
        {
            setSubmitting(false);
        }
    };

    const filteredResources = useMemo(() =>
    {
        const q = resourceSearch.trim().toLowerCase();
        return resources.filter((r) =>
        {
            if (q && !r.name.toLowerCase().includes(q)) return false;
            if (!showUnavailable)
            {
                const st = availabilityMap.get(r.id);
                return st?.kind === 'DIRECT' || st?.kind === 'REQUEST';
            }
            return true;
        });
    }, [resources, resourceSearch, showUnavailable, availabilityMap]);

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Create Reservation</h2>
                    <p className="page-subtitle">
                        Select periods in the schedule. Free resources appear underneath.
                    </p>
                </div>
                <button type="button" className="btn" onClick={onCancel}>
                    <ArrowLeftIcon size={16} />
                    <span>Back to Reservations</span>
                </button>
            </div>

            {error ? (
                <div className="alert alert-error" style={{ marginBottom: 16 }}>
                    <span>{error}</span>
                </div>
            ) : null}

            {loading ? (
                <div className="card muted">Loading class periods and resources...</div>
            ) : classPeriods.length === 0 ? (
                <div className="empty-state">
                    <strong>No class periods configured yet.</strong>
                    <p className="small muted" style={{ marginTop: 6 }}>
                        {user?.role === 'Administrator' || user?.role === 'Secretary'
                            ? 'Open "Class Periods" in the sidebar to define daily time blocks first.'
                            : 'An Administrator must configure daily class periods before bookings can be made.'}
                    </p>
                </div>
            ) : (
                <>
                    <div className="card">
                        <PeriodMatrixGrid
                            classPeriods={classPeriods}
                            selectedSlotsMap={selectedSlotsMap}
                            onToggleSlot={toggleSlot}
                        />
                    </div>

                    {selectedSlots.length === 0 ? (
                        <p className="muted section-gap">
                            No periods selected. Select one to see what is free.
                        </p>
                    ) : (
                        <section className="section-gap">
                            <div className="row-gap">
                                <strong className="small">
                                    {selectedSlots.length} period
                                    {selectedSlots.length === 1 ? '' : 's'}
                                </strong>
                                {selectedSlots.map((s) => (
                                    <button
                                        key={s.key}
                                        type="button"
                                        className="slot-chip"
                                        aria-label={`Remove ${s.date} ${formatTimeShort(s.classPeriod.start_time)}`}
                                        onClick={() => toggleSlot(s.date, s.classPeriod)}
                                    >
                                        {s.date} {formatTimeShort(s.classPeriod.start_time)}
                                        <span aria-hidden="true">×</span>
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setSelectedSlotsMap({})}
                                >
                                    Clear all
                                </button>
                            </div>

                            {hasExpiredSelectedSlots ? (
                                <div className="alert alert-warning section-gap">
                                    <span>
                                        A selected period has already ended. Remove it
                                        before confirming.
                                    </span>
                                </div>
                            ) : null}

                            {liveNotice ? (
                                <div className="alert alert-info section-gap" role="status">
                                    <span>{liveNotice}</span>
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => setLiveNotice(null)}
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            ) : null}

                            {removedNotice ? (
                                <div className="alert alert-warning section-gap" role="status">
                                    <span>{removedNotice}</span>
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => setRemovedNotice(null)}
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            ) : null}

                            <div className="row-between section-gap">
                                <h3 className="section-heading" aria-live="polite">
                                    {showUnavailable ? 'Resources' : 'Available resources'}{' '}
                                    <span className="muted">{filteredResources.length}</span>
                                </h3>
                                <div className="row-gap">
                                    {user?.role === 'Administrator' ? (
                                        <label className="row-gap small">
                                            <span className="muted">Reserve for</span>
                                            <select
                                                className="select"
                                                style={{ width: 'auto', padding: '5px 10px' }}
                                                value={onBehalfUserId}
                                                onChange={(e) => {
                                                    setOnBehalfUserId(Number(e.target.value));
                                                    setSelectedResources({});
                                                }}
                                            >
                                                {allUsers.map((u) => (
                                                    <option key={u.id} value={u.id}>
                                                        {u.id === user.id ? `${u.name} (yourself)` : `${u.name} (${u.role})`}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    ) : null}
                                    <label className="row-gap small">
                                        <input
                                            type="checkbox"
                                            checked={showUnavailable}
                                            onChange={(e) =>
                                                setShowUnavailable(e.target.checked)
                                            }
                                        />
                                        <span>Show unavailable</span>
                                    </label>
                                    <input
                                        className="input"
                                        style={{ width: 220, padding: '6px 10px' }}
                                        type="search"
                                        aria-label="Search resources"
                                        placeholder="Search resources"
                                        value={resourceSearch}
                                        onChange={(e) => setResourceSearch(e.target.value)}
                                    />
                                </div>
                            </div>

                            {filteredResources.length === 0 ? (
                                <div className="empty-state">
                                    {resourceSearch.trim()
                                        ? 'No resources match your search.'
                                        : 'Nothing is free for all the selected periods. Remove a period, or turn on "Show unavailable" to see why.'}
                                </div>
                            ) : (
                                <div className="resource-list">
                                    {filteredResources.map((res) => {
                                        const status = availabilityMap.get(res.id);
                                        if (!status) return null;

                                        const selectable =
                                            status.kind === 'DIRECT' ||
                                            status.kind === 'REQUEST';
                                        const qty = selectedResources[res.id] ?? 0;
                                        const isChecked = qty > 0;
                                        const units =
                                            selectable &&
                                            res.resource_type === 'ExternalResource'
                                                ? `, ${status.freeUnits} free`
                                                : '';
                                        const hasPending = pendingResourceIds.has(res.id);

                                        return (
                                            <div
                                                key={res.id}
                                                className={`resource-row${isChecked ? ' selected' : ''}${selectable ? '' : ' unavailable'}`}
                                            >
                                                <label className="resource-main">
                                                    <input
                                                        type="checkbox"
                                                        disabled={!selectable}
                                                        checked={isChecked}
                                                        onChange={() =>
                                                            toggleSelectResource(res, status)
                                                        }
                                                    />
                                                    <span>
                                                        <span className="resource-name">
                                                            {res.name}
                                                        </span>
                                                        <span className="small muted">
                                                            {
                                                                RESOURCE_TYPE_LABELS[
                                                                    res.resource_type
                                                                ]
                                                            }
                                                            {units}
                                                            {status.kind === 'RESERVED'
                                                                ? `. ${status.conflictSummary}`
                                                                : status.kind === 'INTERNAL'
                                                                  ? status.roomNames.length > 0
                                                                      ? `. Included in ${status.roomNames.join(', ')}, reserve the room instead`
                                                                      : '. Not assigned to a room yet'
                                                                  : status.kind ===
                                                                          'NO_PERMISSION' ||
                                                                      status.kind ===
                                                                          'OUT_OF_SERVICE'
                                                                    ? `. ${status.reason}`
                                                                    : ''}
                                                        </span>
                                                    </span>
                                                </label>

                                                <div className="row-gap">
                                                    {isChecked &&
                                                    res.resource_type === 'ExternalResource' &&
                                                    (status.kind === 'DIRECT' ||
                                                        status.kind === 'REQUEST') ? (
                                                        <label className="row-gap small">
                                                            <span>Qty</span>
                                                            <input
                                                                className="input"
                                                                type="number"
                                                                min={1}
                                                                max={status.freeUnits}
                                                                value={qty}
                                                                onChange={(e) =>
                                                                    updateResourceQty(
                                                                        res.id,
                                                                        Number(e.target.value),
                                                                        status.freeUnits
                                                                    )
                                                                }
                                                                style={{
                                                                    width: 68,
                                                                    padding: '4px 8px'
                                                                }}
                                                            />
                                                        </label>
                                                    ) : null}

                                                    {hasPending ? (
                                                        <span
                                                            className="badge badge-warning"
                                                            title="There is an open reservation request for this resource on the selected period(s)"
                                                        >
                                                            Pending request
                                                        </span>
                                                    ) : null}

                                                    {status.kind === 'DIRECT' ? (
                                                        <span className="badge badge-success">
                                                            Book directly
                                                        </span>
                                                    ) : status.kind === 'REQUEST' ? (
                                                        <span className="badge badge-warning">
                                                            Needs approval
                                                        </span>
                                                    ) : status.kind === 'RESERVED' ? (
                                                        <span className="badge badge-danger">
                                                            Reserved
                                                        </span>
                                                    ) : status.kind === 'NO_PERMISSION' ? (
                                                        <span className="badge">No permission</span>
                                                    ) : status.kind === 'OUT_OF_SERVICE' ? (
                                                        <span className="badge badge-danger">
                                                            Out of service
                                                        </span>
                                                    ) : (
                                                        <span className="badge">Part of a room</span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {selectedSummary.direct.length > 0 ||
                            selectedSummary.request.length > 0 ? (
                                <div className="card form-stack section-gap">
                                    {selectedSummary.request.length === 0 ? (
                                        <div className="small">
                                            <strong>Confirmed immediately: </strong>
                                            {describeItems(selectedSummary.direct)}
                                        </div>
                                    ) : (
                                        <>
                                            <div className="small">
                                                <strong>Sent to the Secretary: </strong>
                                                {describeItems([
                                                    ...selectedSummary.request,
                                                    ...selectedSummary.direct
                                                ])}
                                            </div>
                                            {selectedSummary.direct.length > 0 ? (
                                                <div className="small muted">
                                                    {describeItems(selectedSummary.direct)}{' '}
                                                    could be booked directly, but it stays pending
                                                    with the rest until the Secretary answers the
                                                    request.
                                                </div>
                                            ) : null}
                                            <label className="field">
                                                <span className="field-label">
                                                    Message to the Secretary
                                                </span>
                                                <textarea
                                                    className="textarea"
                                                    maxLength={2000}
                                                    value={requestMessage}
                                                    onChange={(e) =>
                                                        setRequestMessage(e.target.value)
                                                    }
                                                    placeholder="Class, event, or reason for the request"
                                                />
                                            </label>
                                        </>
                                    )}

                                    <div>
                                        <button
                                            type="button"
                                            className="btn btn-primary"
                                            disabled={submitting}
                                            onClick={() => void handleSubmitBooking()}
                                        >
                                            {submitting
                                                ? 'Submitting...'
                                                : selectedSummary.request.length === 0
                                                  ? 'Confirm Reservation'
                                                  : 'Submit Reservation Request'}
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                        </section>
                    )}
                </>
            )}
        </div>
    );
}
