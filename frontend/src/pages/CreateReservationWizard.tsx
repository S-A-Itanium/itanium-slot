import { useCallback, useEffect, useMemo, useState } from 'react';

import { ArrowLeftIcon, LayersIcon } from '../components/Icons';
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

    const [step, setStep] = useState<1 | 2>(1);
    const [classPeriods, setClassPeriods] = useState<ClassPeriod[]>([]);
    const [scheduledPeriods, setScheduledPeriods] = useState<ScheduledPeriod[]>([]);
    const [resources, setResources] = useState<Resource[]>([]);
    const [internalAllocations, setInternalAllocations] = useState<InternalAllocation[]>(
        []
    );
    const [approvedReservations, setApprovedReservations] = useState<Reservation[]>([]);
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
    const [showOnlyAvailable, setShowOnlyAvailable] = useState(false);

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
                const [cps, sps, resList, intAllocs, approved, usersList] =
                    await Promise.all([
                        api.listClassPeriods(),
                        api.listScheduledPeriods(),
                        api.listResources(),
                        api.listInternalAllocations(),
                        api.listReservations({ status: 'Aproved' }),
                        user?.role === 'Administrator'
                            ? api.listUsers()
                            : Promise.resolve([])
                    ]);

                setClassPeriods(cps);
                setScheduledPeriods(sps);
                setResources(resList);
                setInternalAllocations(intAllocs);
                setApprovedReservations(approved);
                if (user?.role === 'Administrator')
                {
                    setAllUsers(usersList);
                    const firstBookable = usersList.find(
                        (u) => u.role !== 'Administrator'
                    );
                    if (firstBookable)
                    {
                        setOnBehalfUserId((prev) =>
                            prev === user.id ? firstBookable.id : prev
                        );
                    }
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
                if (step === 2)
                {
                    setLiveNotice(
                        'Availability updated in real time based on recent changes.'
                    );
                }
            }
        );
    }, [subscribe, loadWizardData, step]);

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
                    reason:
                        effectiveUser.role === 'Administrator'
                            ? 'Select a Secretary, Educator, or Student user above to book on their behalf.'
                            : `Your role (${effectiveUser.role}) cannot reserve or request this resource.`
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

    const hasExpiredSelectedSlots = useMemo(
        () =>
            selectedSlots.some(
                (s) =>
                    s.date < serverDate ||
                    (s.date === serverDate && s.classPeriod.end_time <= serverTimeStr)
            ),
        [selectedSlots, serverDate, serverTimeStr]
    );

    // Prune any checked resource that became unavailable via real-time update
    useEffect(() =>
    {
        setSelectedResources((prev) =>
        {
            let changed = false;
            const next: Record<number, number> = {};
            for (const [idStr, qty] of Object.entries(prev))
            {
                const id = Number(idStr);
                const st = availabilityMap.get(id);
                if (st && (st.kind === 'DIRECT' || st.kind === 'REQUEST'))
                {
                    const clamped = Math.min(qty, st.freeUnits);
                    if (clamped !== qty) changed = true;
                    next[id] = clamped;
                }
                else
                {
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [availabilityMap]);

    const toggleSelectResource = (res: Resource, status: AvailabilityStatus) =>
    {
        if (status.kind !== 'DIRECT' && status.kind !== 'REQUEST') return;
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

    const handleGoStep2 = async () =>
    {
        if (selectedSlots.length === 0) return;
        setError(null);
        try
        {
            const [freshRes, freshIntAllocs, freshApproved] = await Promise.all([
                api.listResources(),
                api.listInternalAllocations(),
                api.listReservations({ status: 'Aproved' })
            ]);
            setResources(freshRes);
            setInternalAllocations(freshIntAllocs);
            setApprovedReservations(freshApproved);
            setStep(2);
        }
        catch (err)
        {
            setError(
                err instanceof Error ? err.message : 'Failed to verify availability.'
            );
        }
    };

    const handleSubmitBooking = async () =>
    {
        if (!effectiveUser) return;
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

            for (const item of direct)
            {
                await api.createReservation({
                    resource_id: item.resource.id,
                    user_id: effectiveUser.id,
                    quantity: item.quantity,
                    scheduled_period_ids: periodIds
                });
            }

            if (request.length > 0)
            {
                await api.createReservationRequest({
                    requester_id: effectiveUser.id,
                    request_message: requestMessage.trim(),
                    items: request.map((item) => ({
                        resource_id: item.resource.id,
                        quantity: item.quantity,
                        scheduled_period_ids: periodIds
                    }))
                });
            }

            await refreshOpenRequestsCount();

            const parts: string[] = [];
            if (direct.length > 0)
            {
                parts.push(
                    `${direct.length} reservation${direct.length > 1 ? 's' : ''} confirmed`
                );
            }
            if (request.length > 0)
            {
                parts.push(
                    `1 reservation request (${request.length} item${
                        request.length > 1 ? 's' : ''
                    }) sent for approval`
                );
            }
            onComplete(parts.join(' and ') + '.');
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
            if (showOnlyAvailable)
            {
                const st = availabilityMap.get(r.id);
                return st?.kind === 'DIRECT' || st?.kind === 'REQUEST';
            }
            return true;
        });
    }, [resources, resourceSearch, showOnlyAvailable, availabilityMap]);

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Create Reservation</h2>
                    <p className="page-subtitle">
                        {step === 1
                            ? 'Step 1 of 2 — Click periods in the weekly schedule to select them.'
                            : 'Step 2 of 2 — Select available rooms or external resources.'}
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

            {liveNotice ? (
                <div className="alert alert-info" style={{ marginBottom: 16 }}>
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

            {hasExpiredSelectedSlots ? (
                <div className="alert alert-warning" style={{ marginBottom: 16 }}>
                    <span>
                        One or more selected periods have already ended based on server
                        time. Unselect past slots before confirming.
                    </span>
                </div>
            ) : null}

            {loading ? (
                <div className="card muted">Loading class periods and resources...</div>
            ) : step === 1 ? (
                <div>
                    {classPeriods.length === 0 ? (
                        <div className="empty-state">
                            <strong>No class periods configured yet.</strong>
                            <p className="small muted" style={{ marginTop: 6 }}>
                                {user?.role === 'Administrator' ||
                                user?.role === 'Secretary'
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

                            <div
                                className="card row-between"
                                style={{ marginTop: 18, padding: '14px 16px' }}
                            >
                                <div>
                                    <strong>
                                        {selectedSlots.length} period
                                        {selectedSlots.length === 1 ? '' : 's'} selected
                                    </strong>
                                    {selectedSlots.length > 0 ? (
                                        <div className="row-gap" style={{ marginTop: 6 }}>
                                            {selectedSlots.slice(0, 6).map((s) => (
                                                <span key={s.key} className="badge badge-info">
                                                    {s.date}{' '}
                                                    {formatTimeShort(s.classPeriod.start_time)}
                                                </span>
                                            ))}
                                            {selectedSlots.length > 6 ? (
                                                <span className="small muted">
                                                    +{selectedSlots.length - 6} more
                                                </span>
                                            ) : null}
                                            <button
                                                type="button"
                                                className="btn btn-ghost btn-sm"
                                                onClick={() => setSelectedSlotsMap({})}
                                            >
                                                Clear
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="small muted">
                                            Select at least one cell to continue.
                                        </div>
                                    )}
                                </div>

                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={selectedSlots.length === 0}
                                    onClick={() => void handleGoStep2()}
                                >
                                    Next →
                                </button>
                            </div>
                        </>
                    )}
                </div>
            ) : (
                <div>
                    <div
                        className="card row-between"
                        style={{ marginBottom: 16, padding: '12px 14px' }}
                    >
                        <div className="row-gap">
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setStep(1)}
                            >
                                ← Change Periods
                            </button>
                            <div className="row-gap">
                                {selectedSlots.map((s) => (
                                    <span key={s.key} className="badge badge-info">
                                        {s.date} · {formatTimeShort(s.classPeriod.start_time)}–
                                        {formatTimeShort(s.classPeriod.end_time)}
                                    </span>
                                ))}
                            </div>
                        </div>

                        {user?.role === 'Administrator' ? (
                            <label className="row-gap small">
                                <span className="muted">Reserve for:</span>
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
                                            {u.name} ({u.role})
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ) : null}
                    </div>

                    <div className="row-between" style={{ marginBottom: 14 }}>
                        <div className="row-gap">
                            <LayersIcon size={17} />
                            <strong>Resources</strong>
                        </div>
                        <div className="row-gap">
                            <label className="row-gap small" style={{ cursor: 'pointer' }}>
                                <input
                                    type="checkbox"
                                    checked={showOnlyAvailable}
                                    onChange={(e) => setShowOnlyAvailable(e.target.checked)}
                                />
                                <span>Only available</span>
                            </label>
                            <input
                                className="input"
                                style={{ width: 220, padding: '6px 10px' }}
                                type="search"
                                placeholder="Search resources..."
                                value={resourceSearch}
                                onChange={(e) => setResourceSearch(e.target.value)}
                            />
                        </div>
                    </div>

                    {filteredResources.length === 0 ? (
                        <div className="empty-state">No resources match your filter.</div>
                    ) : (
                        <div className="list-stack">
                            {filteredResources.map((res) => {
                                const status = availabilityMap.get(res.id);
                                if (!status) return null;

                                const selectable =
                                    status.kind === 'DIRECT' || status.kind === 'REQUEST';
                                const qty = selectedResources[res.id] ?? 0;
                                const isChecked = qty > 0;

                                return (
                                    <div
                                        key={res.id}
                                        className="card"
                                        style={{
                                            borderColor: isChecked
                                                ? 'var(--accent)'
                                                : undefined,
                                            background: isChecked
                                                ? 'rgba(37, 99, 235, 0.1)'
                                                : undefined,
                                            opacity: selectable ? 1 : 0.78
                                        }}
                                    >
                                        <div className="row-between">
                                            <div className="row-gap">
                                                <input
                                                    type="checkbox"
                                                    disabled={!selectable}
                                                    checked={isChecked}
                                                    onChange={() =>
                                                        toggleSelectResource(res, status)
                                                    }
                                                    style={{ width: 17, height: 17 }}
                                                />
                                                <div>
                                                    <div
                                                        className="row-gap"
                                                        style={{ fontWeight: 600 }}
                                                    >
                                                        <span>{res.name}</span>
                                                        <span className="badge">
                                                            {
                                                                RESOURCE_TYPE_LABELS[
                                                                    res.resource_type
                                                                ]
                                                            }
                                                        </span>
                                                    </div>

                                                    <div
                                                        className="small muted"
                                                        style={{ marginTop: 3 }}
                                                    >
                                                        {status.kind === 'DIRECT' ? (
                                                            <span>
                                                                {res.resource_type ===
                                                                'ExternalResource'
                                                                    ? `${status.freeUnits} unit(s) free in selected period(s)`
                                                                    : 'Room is free in all selected periods'}
                                                            </span>
                                                        ) : status.kind === 'REQUEST' ? (
                                                            <span>
                                                                {res.resource_type ===
                                                                'ExternalResource'
                                                                    ? `${status.freeUnits} unit(s) free — requires Secretary approval`
                                                                    : 'Room is free — requires Secretary approval'}
                                                            </span>
                                                        ) : status.kind === 'RESERVED' ? (
                                                            <span>{status.conflictSummary}</span>
                                                        ) : status.kind === 'INTERNAL' ? (
                                                            <span>
                                                                {status.roomNames.length > 0
                                                                    ? `Included in ${status.roomNames.join(
                                                                          ', '
                                                                      )} — reserve a room instead`
                                                                    : 'Internal equipment — assign to a room to include in bookings'}
                                                            </span>
                                                        ) : (
                                                            <span>{status.reason}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="row-gap">
                                                {isChecked &&
                                                res.resource_type === 'ExternalResource' &&
                                                (status.kind === 'DIRECT' ||
                                                    status.kind === 'REQUEST') ? (
                                                    <label className="row-gap small">
                                                        <span>Qty:</span>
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

                                                {status.kind === 'DIRECT' ? (
                                                    <span className="badge badge-success">
                                                        Available · Direct
                                                    </span>
                                                ) : status.kind === 'REQUEST' ? (
                                                    <span className="badge badge-warning">
                                                        Available · Request Required
                                                    </span>
                                                ) : status.kind === 'RESERVED' ? (
                                                    <span className="badge badge-danger">
                                                        Unavailable · Already Reserved
                                                    </span>
                                                ) : status.kind === 'NO_PERMISSION' ? (
                                                    <span className="badge">
                                                        Unavailable · No Permission
                                                    </span>
                                                ) : status.kind === 'OUT_OF_SERVICE' ? (
                                                    <span className="badge badge-danger">
                                                        Unavailable · Out of Service
                                                    </span>
                                                ) : (
                                                    <span className="badge">
                                                        Included with Room
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="card" style={{ marginTop: 20 }}>
                        <h3 style={{ margin: '0 0 10px', fontSize: '1.02rem' }}>
                            Booking Summary
                        </h3>

                        {selectedSummary.direct.length === 0 &&
                        selectedSummary.request.length === 0 ? (
                            <p className="small muted" style={{ margin: 0 }}>
                                Select one or more available resources above to create a
                                reservation or request.
                            </p>
                        ) : (
                            <div className="form-stack">
                                {selectedSummary.direct.length > 0 ? (
                                    <div className="alert alert-success">
                                        <div>
                                            <strong>
                                                Direct Reservations (
                                                {selectedSummary.direct.length})
                                            </strong>
                                            <div className="small" style={{ marginTop: 2 }}>
                                                Confirmed immediately:{' '}
                                                {selectedSummary.direct
                                                    .map((d) =>
                                                        d.quantity > 1
                                                            ? `${d.resource.name} ×${d.quantity}`
                                                            : d.resource.name
                                                    )
                                                    .join(', ')}
                                            </div>
                                        </div>
                                    </div>
                                ) : null}

                                {selectedSummary.request.length > 0 ? (
                                    <>
                                        <div className="alert alert-warning">
                                            <div>
                                                <strong>
                                                    Reservation Request (
                                                    {selectedSummary.request.length} item
                                                    {selectedSummary.request.length > 1
                                                        ? 's'
                                                        : ''}
                                                    )
                                                </strong>
                                                <div className="small" style={{ marginTop: 2 }}>
                                                    Requires Secretary approval:{' '}
                                                    {selectedSummary.request
                                                        .map((r) =>
                                                            r.quantity > 1
                                                                ? `${r.resource.name} ×${r.quantity}`
                                                                : r.resource.name
                                                        )
                                                        .join(', ')}
                                                </div>
                                            </div>
                                        </div>

                                        <label className="field">
                                            <span className="field-label">
                                                Request Message (sent to Secretary)
                                            </span>
                                            <textarea
                                                className="textarea"
                                                maxLength={2000}
                                                value={requestMessage}
                                                onChange={(e) =>
                                                    setRequestMessage(e.target.value)
                                                }
                                                placeholder="Describe the class, event, or reason for requesting these resources..."
                                            />
                                        </label>
                                    </>
                                ) : null}

                                <div className="row-between">
                                    <button
                                        type="button"
                                        className="btn"
                                        onClick={() => setStep(1)}
                                    >
                                        ← Back to Periods
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-primary"
                                        disabled={submitting}
                                        onClick={() => void handleSubmitBooking()}
                                    >
                                        {submitting
                                            ? 'Submitting...'
                                            : selectedSummary.request.length > 0 &&
                                                selectedSummary.direct.length === 0
                                              ? 'Submit Reservation Request'
                                              : selectedSummary.request.length > 0
                                                ? 'Confirm Direct & Send Request'
                                                : 'Confirm Reservation'}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
