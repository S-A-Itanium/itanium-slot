import { useCallback, useEffect, useMemo, useState } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import { CalendarIcon, PlusIcon, RefreshIcon, TrashIcon } from '../components/Icons';
import { Modal } from '../components/Modal';
import {
    PeriodMatrixGrid,
    type SelectedPeriodSlot
} from '../components/PeriodMatrixGrid';
import { groupByBooking, ReservationGrid } from '../components/ReservationGrid';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useTimezone } from '../context/TimezoneContext';
import {
    formatTimeShort,
    REQUEST_STATUS_LABELS,
    RESERVATION_STATUS_LABELS,
    RESOURCE_TYPE_LABELS,
    type ClassPeriod,
    type Reservation,
    type ReservationRequestSummary,
    type ReservationStatus,
    type ScheduledPeriod
} from '../types/domain';
import { CreateReservationWizard } from './CreateReservationWizard';

type ReservationsTab = 'my' | 'my_requests' | 'all';

type TimeFilter = 'ALL' | 'IN_PROGRESS' | 'UPCOMING' | 'COMPLETED';

function getReservationTiming(
    res: Reservation,
    serverDate: string,
    serverTimeStr: string
): 'IN_PROGRESS' | 'UPCOMING' | 'COMPLETED'
{
    if (res.scheduled_periods.length === 0) return 'UPCOMING';

    let hasActive = false;
    let hasFuture = false;
    for (const sp of res.scheduled_periods)
    {
        if (
            sp.period_date === serverDate &&
            sp.start_time <= serverTimeStr &&
            serverTimeStr < sp.end_time
        )
        {
            hasActive = true;
        }
        else if (
            sp.period_date > serverDate ||
            (sp.period_date === serverDate && sp.start_time > serverTimeStr)
        )
        {
            hasFuture = true;
        }
    }

    if (hasActive && res.status === 'Aproved') return 'IN_PROGRESS';
    if (hasActive || hasFuture) return 'UPCOMING';
    return 'COMPLETED';
}

export function ReservationsPage()
{
    const { api, user, refreshOpenRequestsCount } = useAuth();
    const { serverDate, serverTimeStr, subscribe } = useRealtime();
    const { formatDateTime } = useTimezone();
    const isAdmin = user?.role === 'Administrator';
    const isSecretary = user?.role === 'Secretary';

    const [creating, setCreating] = useState(false);
    const [tab, setTab] = useState<ReservationsTab>(() =>
        isAdmin ? 'all' : 'my'
    );

    const [reservations, setReservations] = useState<Reservation[]>([]);
    const [myRequests, setMyRequests] = useState<ReservationRequestSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    const [statusFilter, setStatusFilter] = useState<ReservationStatus | 'ALL'>('ALL');
    const [timeFilter, setTimeFilter] = useState<TimeFilter>('ALL');
    const [search, setSearch] = useState('');

    const [view, setView] = useState<'list' | 'grid'>('list');
    const [inspectId, setInspectId] = useState<string | null>(null);
    const [weekAnchor, setWeekAnchor] = useState(serverDate);

    // Delete confirmation: a whole reservation, or one resource in it
    const [removeTarget, setRemoveTarget] = useState<{
        items: Reservation[];
        whole: boolean;
    } | null>(null);
    const [deleteReqTarget, setDeleteReqTarget] =
        useState<ReservationRequestSummary | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Edit Periods Modal
    const [editPeriodsTarget, setEditPeriodsTarget] = useState<Reservation[] | null>(null);
    const [classPeriods, setClassPeriods] = useState<ClassPeriod[]>([]);
    const [scheduledPeriods, setScheduledPeriods] = useState<ScheduledPeriod[]>([]);
    const [selectedEditSlots, setSelectedEditSlots] = useState<
        Record<string, SelectedPeriodSlot>
    >({});
    const [savingPeriods, setSavingPeriods] = useState(false);
    const [editPeriodsError, setEditPeriodsError] = useState<string | null>(null);

    const loadData = useCallback(
        async (silent = false) =>
        {
            if (!user) return;
            if (!silent)
            {
                setLoading(true);
            }
            setError(null);
            try
            {
                const [resList, reqList, cps] = await Promise.all([
                    tab === 'all'
                        ? api.listReservations()
                        : api.listReservations({ userId: user.id }),
                    api.listReservationRequests({ requesterId: user.id }),
                    api.listClassPeriods()
                ]);
                setReservations(resList);
                setMyRequests(reqList);
                setClassPeriods(cps);
            }
            catch (err)
            {
                if (!silent)
                {
                    setError(
                        err instanceof Error
                            ? err.message
                            : 'Failed to load reservations.'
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
        [api, user, tab]
    );

    useEffect(() =>
    {
        if (!creating)
        {
            void loadData(false);
        }
    }, [loadData, creating]);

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
                if (!creating)
                {
                    void loadData(true);
                }
            }
        );
    }, [subscribe, loadData, creating]);

    const openEditPeriods = async (items: Reservation[]) =>
    {
        setEditPeriodsTarget(items);
        setEditPeriodsError(null);

        try
        {
            const [cps, sps] = await Promise.all([
                api.listClassPeriods(),
                api.listScheduledPeriods()
            ]);
            setClassPeriods(cps);
            setScheduledPeriods(sps);

            const initial: Record<string, SelectedPeriodSlot> = {};
            for (const sp of items.flatMap((r) => r.scheduled_periods))
            {
                const cp = cps.find((c) => c.id === sp.class_period_id) ?? {
                    id: sp.class_period_id,
                    start_time: sp.start_time,
                    end_time: sp.end_time
                };
                const key = `${sp.period_date}|${sp.class_period_id}`;
                initial[key] = {
                    key,
                    date: sp.period_date,
                    classPeriod: cp
                };
            }
            setSelectedEditSlots(initial);
        }
        catch (err)
        {
            setEditPeriodsError(
                err instanceof Error ? err.message : 'Failed to load class periods.'
            );
        }
    };

    const handleSavePeriods = async () =>
    {
        if (!editPeriodsTarget) return;
        const slots = Object.values(selectedEditSlots);
        if (slots.length === 0)
        {
            setEditPeriodsError('Select at least one scheduled period.');
            return;
        }

        setSavingPeriods(true);
        setEditPeriodsError(null);
        try
        {
            const currentScheduled = [...scheduledPeriods];
            const periodIds: number[] = [];

            for (const slot of slots)
            {
                const found = currentScheduled.find(
                    (sp) =>
                        sp.period_date === slot.date &&
                        sp.class_period_id === slot.classPeriod.id
                );
                if (found)
                {
                    periodIds.push(found.id);
                }
                else
                {
                    const created = await api.createScheduledPeriod({
                        class_period_id: slot.classPeriod.id,
                        period_date: slot.date
                    });
                    currentScheduled.push(created);
                    periodIds.push(created.id);
                }
            }

            await api.replaceBookingPeriods(editPeriodsTarget[0].booking_id, periodIds);
            setFeedback('Reservation periods updated.');
            setEditPeriodsTarget(null);
            await loadData(true);
        }
        catch (err)
        {
            setEditPeriodsError(
                err instanceof Error ? err.message : 'Failed to update reservation periods.'
            );
        }
        finally
        {
            setSavingPeriods(false);
        }
    };

    const handleRemove = async () =>
    {
        if (!removeTarget) return;
        setDeleting(true);
        setError(null);
        try
        {
            if (removeTarget.whole)
            {
                await api.deleteBooking(removeTarget.items[0].booking_id);
                setFeedback('Reservation removed.');
            }
            else
            {
                await api.deleteReservation(removeTarget.items[0].id);
                setFeedback(`${removeTarget.items[0].resource_name} removed from the reservation.`);
            }
            await refreshOpenRequestsCount();
            await loadData(true);
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to remove reservation.');
        }
        finally
        {
            setRemoveTarget(null);
            setDeleting(false);
        }
    };

    const handleDeleteRequest = async () =>
    {
        if (!deleteReqTarget) return;
        setDeleting(true);
        setError(null);
        try
        {
            await api.deleteReservationRequest(deleteReqTarget.id);
            setFeedback(`Request #${deleteReqTarget.id} deleted.`);
            setDeleteReqTarget(null);
            await refreshOpenRequestsCount();
            await loadData(true);
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to delete request.');
            setDeleteReqTarget(null);
        }
        finally
        {
            setDeleting(false);
        }
    };

    const filteredReservations = useMemo(() =>
    {
        const q = search.trim().toLowerCase();
        return reservations.filter((r) =>
        {
            if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
            if (timeFilter !== 'ALL')
            {
                const timing = getReservationTiming(r, serverDate, serverTimeStr);
                if (timing !== timeFilter) return false;
            }
            if (!q) return true;
            return (
                r.resource_name.toLowerCase().includes(q) ||
                r.user_name.toLowerCase().includes(q) ||
                r.scheduled_periods.some((p) => p.period_date.includes(q))
            );
        });
    }, [reservations, statusFilter, timeFilter, serverDate, serverTimeStr, search]);

    if (creating)
    {
        return (
            <CreateReservationWizard
                onCancel={() => setCreating(false)}
                onComplete={(msg) =>
                {
                    setCreating(false);
                    setFeedback(msg);
                    void loadData(true);
                }}
            />
        );
    }

    const renderStatusBadge = (status: ReservationStatus) =>
    {
        if (status === 'Aproved')
        {
            return (
                <span className="badge badge-success">
                    {RESERVATION_STATUS_LABELS[status]}
                </span>
            );
        }
        if (status === 'AwaitingAproval')
        {
            return (
                <span className="badge badge-warning">
                    {RESERVATION_STATUS_LABELS[status]}
                </span>
            );
        }
        return (
            <span className="badge badge-danger">
                {RESERVATION_STATUS_LABELS[status]}
            </span>
        );
    };

    // A reservation shows all of its resources, even if only one matched a filter
    const matching = new Set(filteredReservations.map((r) => r.booking_id));
    const bookings = groupByBooking(reservations.filter((r) => matching.has(r.booking_id)));
    const inspected = groupByBooking(reservations).find((b) => b[0].booking_id === inspectId);

    const renderBooking = (items: Reservation[]) =>
    {
        const first = items[0];
        const canChange = isAdmin || first.user_id === user?.id;
        const canEdit = items.every(
            (r) => r.reservation_request_id === null || r.status === 'AwaitingAproval'
        );
        const periods = [
            ...new Map(items.flatMap((r) => r.scheduled_periods).map((p) => [p.id, p])).values()
        ].sort((a, b) =>
            `${a.period_date}${a.start_time}`.localeCompare(`${b.period_date}${b.start_time}`)
        );

        return (
            <div key={first.booking_id} className="card">
                <div className="row-between">
                    <strong>
                        {items.length} resource{items.length > 1 ? 's' : ''}
                        {tab === 'all' ? ` for ${first.user_name} (${first.user_role})` : ''}
                    </strong>
                    <span className="small muted">Created {formatDateTime(first.created_at)}</span>
                </div>

                {items.map((r) => (
                    <div key={r.id} className="row-between" style={{ marginTop: 8 }}>
                        <div className="row-gap">
                            <span>
                                {r.resource_name}
                                {r.quantity > 1 ? ` ×${r.quantity}` : ''}
                            </span>
                            <span className="small muted">
                                {RESOURCE_TYPE_LABELS[r.resource_type]}
                                {r.reservation_request_id ? `, request #${r.reservation_request_id}` : ''}
                            </span>
                        </div>
                        <div className="row-gap">
                            {renderStatusBadge(r.status)}
                            {canChange && items.length > 1 ? (
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    aria-label={`Remove ${r.resource_name}`}
                                    onClick={() => {
                                        setInspectId(null);
                                        setRemoveTarget({ items: [r], whole: false });
                                    }}
                                >
                                    <TrashIcon size={13} />
                                </button>
                            ) : null}
                        </div>
                    </div>
                ))}

                <div className="row-gap" style={{ marginTop: 10 }}>
                    <CalendarIcon size={15} />
                    {periods.map((sp) => (
                        <span key={sp.id} className="badge badge-info">
                            {sp.period_date}, {formatTimeShort(sp.start_time)}–{formatTimeShort(sp.end_time)}
                        </span>
                    ))}
                </div>

                {canChange ? (
                    <div className="row-gap" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
                        {canEdit ? (
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                    setInspectId(null);
                                    void openEditPeriods(items);
                                }}
                            >
                                Edit Periods
                            </button>
                        ) : (
                            <span className="small muted">
                                Periods are locked: a request in this reservation was answered.
                            </span>
                        )}
                        <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => {
                                setInspectId(null);
                                setRemoveTarget({ items, whole: true });
                            }}
                        >
                            <TrashIcon size={13} />
                            <span>Remove Reservation</span>
                        </button>
                    </div>
                ) : null}
            </div>
        );
    };

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Reservations</h2>
                    <p className="page-subtitle">
                        {isAdmin
                            ? 'Inspect and manage all university reservations or create bookings for users.'
                            : 'View your active bookings, track approval requests, and reserve rooms or equipment.'}
                    </p>
                </div>
                <div className="toolbar">
                    <button
                        type="button"
                        className="btn"
                        onClick={() => void loadData()}
                        disabled={loading}
                    >
                        <RefreshIcon size={15} />
                        <span>Refresh</span>
                    </button>
                    <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setCreating(true)}
                    >
                        <PlusIcon size={16} />
                        <span>Create Reservation</span>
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

            <div className="row-between" style={{ marginBottom: 18 }}>
                <div className="tabs">
                    {isAdmin ? (
                        <button
                            type="button"
                            className={`tab-btn${tab === 'all' ? ' active' : ''}`}
                            onClick={() => setTab('all')}
                        >
                            All Reservations
                        </button>
                    ) : null}
                    <button
                        type="button"
                        className={`tab-btn${tab === 'my' ? ' active' : ''}`}
                        onClick={() => setTab('my')}
                    >
                        My Reservations
                    </button>
                    <button
                        type="button"
                        className={`tab-btn${tab === 'my_requests' ? ' active' : ''}`}
                        onClick={() => setTab('my_requests')}
                    >
                        My Requests ({myRequests.length})
                    </button>
                    {isSecretary ? (
                        <button
                            type="button"
                            className={`tab-btn${tab === 'all' ? ' active' : ''}`}
                            onClick={() => setTab('all')}
                        >
                            All Reservations
                        </button>
                    ) : null}
                </div>

                {tab !== 'my_requests' ? (
                    <div className="row-gap">
                        <div className="tabs" role="group" aria-label="View">
                            {(['list', 'grid'] as const).map((v) => (
                                <button
                                    key={v}
                                    type="button"
                                    className={`tab-btn${view === v ? ' active' : ''}`}
                                    aria-pressed={view === v}
                                    onClick={() => setView(v)}
                                >
                                    {v === 'list' ? 'List' : 'Grid'}
                                </button>
                            ))}
                        </div>
                        <select
                            className="select"
                            style={{ width: 'auto', padding: '7px 10px' }}
                            value={statusFilter}
                            onChange={(e) =>
                                setStatusFilter(
                                    e.target.value as ReservationStatus | 'ALL'
                                )
                            }
                        >
                            <option value="ALL">All Statuses</option>
                            <option value="Aproved">Approved</option>
                            <option value="AwaitingAproval">Awaiting Approval</option>
                            <option value="Declined">Declined</option>
                        </select>
                        <select
                            className="select"
                            style={{ width: 'auto', padding: '7px 10px' }}
                            value={timeFilter}
                            onChange={(e) =>
                                setTimeFilter(e.target.value as TimeFilter)
                            }
                        >
                            <option value="ALL">Any Time</option>
                            <option value="IN_PROGRESS">In Progress Now</option>
                            <option value="UPCOMING">Upcoming</option>
                            <option value="COMPLETED">Completed</option>
                        </select>
                        <input
                            className="input"
                            style={{ width: 220, padding: '7px 10px' }}
                            type="search"
                            placeholder="Search resource, user, date..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                ) : null}
            </div>

            {loading ? (
                <div className="card muted">Loading reservations...</div>
            ) : tab === 'my_requests' ? (
                myRequests.length === 0 ? (
                    <div className="empty-state">
                        You have not submitted any reservation requests yet.
                    </div>
                ) : (
                    <div className="list-stack">
                        {myRequests.map((rq) => (
                            <div key={rq.id} className="card">
                                <div className="row-between">
                                    <div className="row-gap">
                                        <strong>Request #{rq.id}</strong>
                                        <span
                                            className={`badge ${
                                                rq.status === 'Aproved'
                                                    ? 'badge-success'
                                                    : rq.status === 'Declined'
                                                      ? 'badge-danger'
                                                      : 'badge-warning'
                                            }`}
                                        >
                                            {REQUEST_STATUS_LABELS[rq.status]}
                                        </span>
                                        <span className="badge">
                                            {rq.reservation_count} item
                                            {rq.reservation_count === 1 ? '' : 's'}
                                        </span>
                                    </div>
                                    <span className="small muted">
                                        {formatDateTime(rq.created_at)}
                                    </span>
                                </div>

                                {rq.request_message ? (
                                    <p
                                        className="small"
                                        style={{ margin: '10px 0 0', color: 'var(--text)' }}
                                    >
                                        <strong>Your message:</strong> {rq.request_message}
                                    </p>
                                ) : null}

                                {rq.status !== 'Open' ? (
                                    <div
                                        className="card-raised"
                                        style={{ marginTop: 10, padding: '10px 12px' }}
                                    >
                                        <div className="small muted">
                                            Answered by {rq.answered_by_name ?? 'Secretary'} on{' '}
                                            {formatDateTime(rq.answered_at)}
                                        </div>
                                        <div className="small" style={{ marginTop: 4 }}>
                                            {rq.answer_message || 'No response message.'}
                                        </div>
                                    </div>
                                ) : (
                                    <div
                                        className="row-gap"
                                        style={{
                                            justifyContent: 'flex-end',
                                            marginTop: 10
                                        }}
                                    >
                                        <button
                                            type="button"
                                            className="btn btn-danger btn-sm"
                                            onClick={() => setDeleteReqTarget(rq)}
                                        >
                                            <TrashIcon size={13} />
                                            <span>Withdraw Request</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )
            ) : view === 'grid' ? (
                <ReservationGrid
                    classPeriods={classPeriods}
                    reservations={filteredReservations}
                    showUser={tab === 'all'}
                    anchor={weekAnchor}
                    onAnchorChange={setWeekAnchor}
                    onInspect={setInspectId}
                />
            ) : filteredReservations.length === 0 ? (
                <div className="empty-state">
                    <p style={{ margin: '0 0 12px' }}>No reservations found.</p>
                    <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setCreating(true)}
                    >
                        <PlusIcon size={15} />
                        <span>Create Reservation</span>
                    </button>
                </div>
            ) : (
                <div className="list-stack">
                    {bookings.map(renderBooking)}
                </div>
            )}

            <Modal
                open={inspected !== undefined}
                title="Reservation"
                wide
                onClose={() => setInspectId(null)}
            >
                {inspected ? renderBooking(inspected) : null}
            </Modal>

            {/* Edit Periods Modal */}
            <Modal
                open={editPeriodsTarget !== null}
                title={
                    editPeriodsTarget
                        ? `Edit Periods — ${editPeriodsTarget.map((r) => r.resource_name).join(', ')}`
                        : ''
                }
                wide
                onClose={() => setEditPeriodsTarget(null)}
                footer={
                    <>
                        <button
                            type="button"
                            className="btn"
                            onClick={() => setEditPeriodsTarget(null)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="btn btn-primary"
                            disabled={savingPeriods}
                            onClick={() => void handleSavePeriods()}
                        >
                            {savingPeriods ? 'Saving...' : 'Save Periods'}
                        </button>
                    </>
                }
            >
                {editPeriodsError ? (
                    <div className="alert alert-error" style={{ marginBottom: 12 }}>
                        {editPeriodsError}
                    </div>
                ) : null}

                {classPeriods.length === 0 ? (
                    <div className="empty-state">No class periods defined.</div>
                ) : (
                    <PeriodMatrixGrid
                        classPeriods={classPeriods}
                        selectedSlotsMap={selectedEditSlots}
                        initialDate={editPeriodsTarget?.[0].scheduled_periods[0]?.period_date}
                        onToggleSlot={(date, cp) =>
                            setSelectedEditSlots((prev) => {
                                const key = `${date}|${cp.id}`;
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
                            })
                        }
                    />
                )}

                {Object.keys(selectedEditSlots).length > 0 ? (
                    <div className="row-gap" style={{ marginTop: 14 }}>
                        {Object.values(selectedEditSlots).map((slot) => (
                            <span key={slot.key} className="badge badge-info">
                                {slot.date}, {formatTimeShort(slot.classPeriod.start_time)}–
                                {formatTimeShort(slot.classPeriod.end_time)}
                            </span>
                        ))}
                    </div>
                ) : null}
            </Modal>

            <ConfirmDialog
                open={removeTarget !== null}
                title={removeTarget?.whole ? 'Remove Reservation' : 'Remove Resource'}
                message={
                    removeTarget
                        ? `Remove ${removeTarget.items.map((r) => r.resource_name).join(', ')}${removeTarget.whole ? ' and cancel the reservation' : ' from this reservation'}?`
                        : ''
                }
                confirmLabel="Remove"
                loading={deleting}
                onConfirm={() => void handleRemove()}
                onCancel={() => setRemoveTarget(null)}
            />

            <ConfirmDialog
                open={deleteReqTarget !== null}
                title="Withdraw Request"
                message={
                    deleteReqTarget
                        ? `Withdraw reservation request #${deleteReqTarget.id} and its pending items?`
                        : ''
                }
                confirmLabel="Withdraw"
                loading={deleting}
                onConfirm={() => void handleDeleteRequest()}
                onCancel={() => setDeleteReqTarget(null)}
            />
        </div>
    );
}
