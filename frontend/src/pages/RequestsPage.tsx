import { useCallback, useEffect, useMemo, useState } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import { ArrowLeftIcon, CheckIcon, RefreshIcon, XIcon } from '../components/Icons';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useTimezone } from '../context/TimezoneContext';
import {
    formatTimeShort,
    REQUEST_STATUS_LABELS,
    RESERVATION_STATUS_LABELS,
    RESOURCE_TYPE_LABELS,
    type Reservation,
    type ReservationRequestDetail,
    type ReservationRequestSummary,
    type Resource
} from '../types/domain';

type RequestFilterTab = 'Open' | 'Closed' | 'Aproved' | 'Declined';

export function RequestsPage()
{
    const { api, user, refreshOpenRequestsCount } = useAuth();
    const { subscribe } = useRealtime();
    const { formatDateTime } = useTimezone();
    const isSecretary = user?.role === 'Secretary';

    const [activeTab, setActiveTab] = useState<RequestFilterTab>('Open');
    const [requests, setRequests] = useState<ReservationRequestSummary[]>([]);
    const [selectedDetail, setSelectedDetail] =
        useState<ReservationRequestDetail | null>(null);

    const [resources, setResources] = useState<Resource[]>([]);
    const [approvedReservations, setApprovedReservations] = useState<Reservation[]>([]);
    const [openRequests, setOpenRequests] = useState<ReservationRequestDetail[]>([]);
    const [answerMessage, setAnswerMessage] = useState('');
    const [pendingApproval, setPendingApproval] = useState(false);

    const [loading, setLoading] = useState(true);
    const [detailLoading, setDetailLoading] = useState(false);
    const [answering, setAnswering] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    const loadRequests = useCallback(
        async (silent = false) =>
        {
            if (!silent) setLoading(true);
            setError(null);
            try
            {
                const list = await api.listReservationRequests();
                setRequests(list);
                await refreshOpenRequestsCount();
            }
            catch (err)
            {
                if (!silent)
                {
                    setError(
                        err instanceof Error ? err.message : 'Failed to load requests.'
                    );
                }
            }
            finally
            {
                if (!silent) setLoading(false);
            }
        },
        [api, refreshOpenRequestsCount]
    );

    useEffect(() =>
    {
        void loadRequests(false);
    }, [loadRequests]);

    useEffect(() =>
    {
        return subscribe(
            ['requests:changed', 'reservations:changed', 'resources:changed'],
            () =>
            {
                void loadRequests(true);
                if (selectedDetail)
                {
                    void Promise.all([
                        api.getReservationRequest(selectedDetail.id),
                        api.listResources(),
                        api.listReservations({ status: 'Aproved' }),
                        api.listReservationRequests({ status: 'Open' })
                    ])
                        .then(([detail, resList, approved, openReqs]) =>
                        {
                            setSelectedDetail(detail);
                            setResources(resList);
                            setApprovedReservations(approved);
                            const otherOpenIds = openReqs
                                .filter((r) => r.id !== selectedDetail.id)
                                .map((r) => r.id);
                            void Promise.all(
                                otherOpenIds.map((rid) => api.getReservationRequest(rid))
                            ).then(setOpenRequests).catch(() => undefined);
                        })
                        .catch(() => undefined);
                }
            }
        );
    }, [subscribe, loadRequests, selectedDetail, api]);

    const openDetail = async (id: number) =>
    {
        setDetailLoading(true);
        setError(null);
        setAnswerMessage('');
        try
        {
            const [detail, resList, approved, openReqs] = await Promise.all([
                api.getReservationRequest(id),
                api.listResources(),
                api.listReservations({ status: 'Aproved' }),
                api.listReservationRequests({ status: 'Open' })
            ]);
            setSelectedDetail(detail);
            setResources(resList);
            setApprovedReservations(approved);
            // Load full details for all open requests (excluding the one being viewed)
            const otherOpenIds = openReqs.filter((r) => r.id !== id).map((r) => r.id);
            const otherOpenDetails = await Promise.all(
                otherOpenIds.map((rid) => api.getReservationRequest(rid))
            );
            setOpenRequests(otherOpenDetails);
        }
        catch (err)
        {
            setError(
                err instanceof Error ? err.message : 'Failed to load request detail.'
            );
        }
        finally
        {
            setDetailLoading(false);
        }
    };

    const handleAnswer = async (decision: 'Aproved' | 'Declined') =>
    {
        if (!selectedDetail || !user) return;
        setAnswering(true);
        setError(null);
        try
        {
            const updated = await api.answerReservationRequest(selectedDetail.id, {
                answered_by_id: user.id,
                status: decision,
                answer_message: answerMessage.trim() || null
            });
            setSelectedDetail(updated);
            setFeedback(
                `Request #${updated.id} ${
                    decision === 'Aproved' ? 'approved' : 'declined'
                }.`
            );
            await loadRequests();
        }
        catch (err)
        {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Failed to answer request. Check if any item conflicts with existing approved reservations.'
            );
        }
        finally
        {
            setAnswering(false);
            setPendingApproval(false);
        }
    };

    // Requests that would be automatically declined if the selected request is approved,
    // because they share at least one resource+period combination that would exceed capacity.
    const approvalCollisions = useMemo(() =>
    {
        if (!selectedDetail || selectedDetail.status !== 'Open') return [];

        const colliding: Array<{ id: number; requesterName: string; resourceNames: string[] }> = [];

        for (const other of openRequests)
        {
            const conflictingResources: string[] = [];

            for (const thisItem of selectedDetail.reservations)
            {
                const res = resources.find((r) => r.id === thisItem.resource_id);
                const cap = res?.capacity ?? 0;
                if (cap <= 0) continue;

                for (const otherItem of other.reservations)
                {
                    if (otherItem.resource_id !== thisItem.resource_id) continue;

                    // Find shared scheduled periods
                    const sharedPeriods = thisItem.scheduled_periods.filter((sp) =>
                        otherItem.scheduled_periods.some((osp) => osp.id === sp.id)
                    );

                    for (const sp of sharedPeriods)
                    {
                        // If we approve thisItem, what's already booked for this period?
                        let alreadyBooked = thisItem.quantity;
                        for (const approved of approvedReservations)
                        {
                            if (approved.resource_id !== thisItem.resource_id) continue;
                            if (approved.scheduled_periods.some((asp) => asp.id === sp.id))
                            {
                                alreadyBooked += approved.quantity;
                            }
                        }

                        if (alreadyBooked + otherItem.quantity > cap)
                        {
                            if (!conflictingResources.includes(thisItem.resource_name ?? String(thisItem.resource_id)))
                            {
                                conflictingResources.push(thisItem.resource_name ?? String(thisItem.resource_id));
                            }
                        }
                    }
                }
            }

            if (conflictingResources.length > 0)
            {
                colliding.push({
                    id: other.id,
                    requesterName: other.requester_name,
                    resourceNames: conflictingResources
                });
            }
        }

        return colliding;
    }, [selectedDetail, openRequests, approvedReservations, resources]);

    const filteredRequests = useMemo(() =>
    {
        return requests.filter((r) =>
        {
            if (activeTab === 'Open') return r.status === 'Open';
            if (activeTab === 'Closed') return r.status !== 'Open';
            return r.status === activeTab;
        });
    }, [requests, activeTab]);

    const counts = useMemo(
        () => ({
            Open: requests.filter((r) => r.status === 'Open').length,
            Closed: requests.filter((r) => r.status !== 'Open').length,
            Aproved: requests.filter((r) => r.status === 'Aproved').length,
            Declined: requests.filter((r) => r.status === 'Declined').length
        }),
        [requests]
    );

    const detailConflicts = useMemo(() =>
    {
        const conflicts = new Map<number, string>();
        if (!selectedDetail || selectedDetail.status !== 'Open') return conflicts;

        for (const item of selectedDetail.reservations)
        {
            const res = resources.find((r) => r.id === item.resource_id);
            const cap = res?.capacity ?? 0;
            if (cap < item.quantity)
            {
                conflicts.set(
                    item.id,
                    `Capacity is ${cap}, requested ${item.quantity}`
                );
                continue;
            }

            for (const sp of item.scheduled_periods)
            {
                let booked = 0;
                for (const other of approvedReservations)
                {
                    if (other.resource_id !== item.resource_id) continue;
                    if (other.scheduled_periods.some((osp) => osp.id === sp.id))
                    {
                        booked += other.quantity;
                    }
                }
                if (booked + item.quantity > cap)
                {
                    conflicts.set(
                        item.id,
                        `Conflict on ${sp.period_date} ${formatTimeShort(
                            sp.start_time
                        )} (${booked}/${cap} already booked)`
                    );
                    break;
                }
            }
        }
        return conflicts;
    }, [selectedDetail, resources, approvedReservations]);

    if (selectedDetail)
    {
        const isOpen = selectedDetail.status === 'Open';
        return (
            <div>
                <div className="page-header">
                    <div>
                        <div className="row-gap">
                            <h2 className="page-title">Request #{selectedDetail.id}</h2>
                            <span
                                className={`badge ${
                                    selectedDetail.status === 'Aproved'
                                        ? 'badge-success'
                                        : selectedDetail.status === 'Declined'
                                          ? 'badge-danger'
                                          : 'badge-warning'
                                }`}
                            >
                                {REQUEST_STATUS_LABELS[selectedDetail.status]}
                            </span>
                        </div>
                        <p className="page-subtitle">
                            Requested by {selectedDetail.requester_name} (
                            {selectedDetail.requester_role}),{' '}
                            {formatDateTime(selectedDetail.created_at)}
                        </p>
                    </div>

                    <button
                        type="button"
                        className="btn"
                        onClick={() =>
                        {
                            setSelectedDetail(null);
                            setError(null);
                        }}
                    >
                        <ArrowLeftIcon size={16} />
                        <span>Back to Requests</span>
                    </button>
                </div>

                {error ? (
                    <div className="alert alert-error" style={{ marginBottom: 16 }}>
                        <span>{error}</span>
                    </div>
                ) : null}

                {feedback ? (
                    <div className="alert alert-success" style={{ marginBottom: 16 }}>
                        <span>{feedback}</span>
                    </div>
                ) : null}

                <div className="card" style={{ marginBottom: 16 }}>
                    <div className="field-label" style={{ marginBottom: 6 }}>
                        Requester Message
                    </div>
                    <p style={{ margin: 0, lineHeight: 1.5 }}>
                        {selectedDetail.request_message || (
                            <span className="muted">No message provided.</span>
                        )}
                    </p>
                </div>

                <section className="section-block">
                    <div className="section-header-line">
                        <span className="section-title-row">
                            Requested Resources ({selectedDetail.reservations.length})
                        </span>
                    </div>

                    {selectedDetail.reservations.length === 0 ? (
                        <div className="empty-state">
                            This request has no attached reservation items.
                        </div>
                    ) : (
                        <div className="list-stack">
                            {selectedDetail.reservations.map((item) => {
                                const conflict = detailConflicts.get(item.id);
                                return (
                                    <div key={item.id} className="card">
                                        <div className="row-between">
                                            <div className="row-gap">
                                                <strong>{item.resource_name}</strong>
                                                <span className="badge">
                                                    {
                                                        RESOURCE_TYPE_LABELS[
                                                            item.resource_type
                                                        ]
                                                    }
                                                </span>
                                                {item.quantity > 1 ? (
                                                    <span className="badge badge-info">
                                                        Qty: {item.quantity}
                                                    </span>
                                                ) : null}
                                            </div>
                                            <span
                                                className={`badge ${
                                                    item.status === 'Aproved'
                                                        ? 'badge-success'
                                                        : item.status === 'Declined'
                                                          ? 'badge-danger'
                                                          : 'badge-warning'
                                                }`}
                                            >
                                                {RESERVATION_STATUS_LABELS[item.status]}
                                            </span>
                                        </div>

                                        <div className="row-gap" style={{ marginTop: 10 }}>
                                            {item.scheduled_periods.map((sp) => (
                                                <span key={sp.id} className="badge badge-info">
                                                    {sp.period_date},{' '}
                                                    {formatTimeShort(sp.start_time)}–
                                                    {formatTimeShort(sp.end_time)}
                                                </span>
                                            ))}
                                        </div>

                                        {conflict ? (
                                            <div
                                                className="alert alert-error"
                                                style={{ marginTop: 10 }}
                                            >
                                                <span>{conflict}</span>
                                            </div>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {isOpen ? (
                    isSecretary ? (
                        <div className="card">
                            <h3 style={{ margin: '0 0 12px', fontSize: '1.02rem' }}>
                                Decision
                            </h3>
                            <label className="field" style={{ marginBottom: 14 }}>
                                <span className="field-label">
                                    Response Message (optional)
                                </span>
                                <textarea
                                    className="textarea"
                                    maxLength={2000}
                                    value={answerMessage}
                                    onChange={(e) => setAnswerMessage(e.target.value)}
                                    placeholder="Add a note for the requester (e.g. pickup instructions or reason for declining)..."
                                />
                            </label>

                            {detailConflicts.size > 0 ? (
                                <div
                                    className="alert alert-warning"
                                    style={{ marginBottom: 14 }}
                                >
                                    One or more requested slots now conflict with approved
                                    reservations. Approving is blocked until conflicting
                                    reservations are resolved.
                                </div>
                            ) : null}

                            {approvalCollisions.length > 0 ? (
                                <div
                                    className="alert alert-warning"
                                    style={{ marginBottom: 14 }}
                                >
                                    <strong>Approving this request will affect {approvalCollisions.length} other open request{approvalCollisions.length === 1 ? '' : 's'}:</strong>
                                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                                        {approvalCollisions.map((c) => (
                                            <li key={c.id} style={{ marginBottom: 2 }}>
                                                Request #{c.id} ({c.requesterName}) — {c.resourceNames.join(', ')}
                                            </li>
                                        ))}
                                    </ul>
                                    <span className="small muted" style={{ display: 'block', marginTop: 6 }}>
                                        Those requests may be automatically declined if approving this one leaves no capacity.
                                    </span>
                                </div>
                            ) : null}

                            <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                                <button
                                    type="button"
                                    className="btn btn-danger"
                                    disabled={answering}
                                    onClick={() => void handleAnswer('Declined')}
                                >
                                    <XIcon size={15} />
                                    <span>Decline</span>
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-success"
                                    disabled={answering || detailConflicts.size > 0}
                                    onClick={() =>
                                    {
                                        if (approvalCollisions.length > 0)
                                        {
                                            setPendingApproval(true);
                                        }
                                        else
                                        {
                                            void handleAnswer('Aproved');
                                        }
                                    }}
                                >
                                    <CheckIcon size={15} />
                                    <span>Approve</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="alert alert-info">
                            Only Secretaries can approve or decline reservation requests.
                        </div>
                    )
                ) : (
                    <div className="card">
                        <div className="small muted">
                            Answered by {selectedDetail.answered_by_name ?? 'Secretary'} (
                            {selectedDetail.answered_by_role ?? 'Secretary'}) on{' '}
                            {formatDateTime(selectedDetail.answered_at)}
                        </div>
                        <p style={{ margin: '8px 0 0' }}>
                            {selectedDetail.answer_message || (
                                <span className="muted">No answer message provided.</span>
                            )}
                        </p>
                    </div>
                )}

                <ConfirmDialog
                    open={pendingApproval}
                    title="Approve with Potential Conflicts"
                    danger={false}
                    confirmLabel="Approve Anyway"
                    loading={answering}
                    message={`Approving Request #${selectedDetail.id} may cause ${approvalCollisions.length} other open request${approvalCollisions.length === 1 ? '' : 's'} to be declined due to resource capacity conflicts: ${approvalCollisions.map((c) => `#${c.id} (${c.requesterName})`).join(', ')}. Continue?`}
                    onConfirm={() => void handleAnswer('Aproved')}
                    onCancel={() => setPendingApproval(false)}
                />
            </div>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Reservation Requests</h2>
                    <p className="page-subtitle">
                        {isSecretary
                            ? 'Review pending reservation requests and approve or decline with a message.'
                            : 'Audit open and closed reservation requests across the university.'}
                    </p>
                </div>
                <button
                    type="button"
                    className="btn"
                    onClick={() => void loadRequests()}
                    disabled={loading}
                >
                    <RefreshIcon size={15} />
                    <span>Refresh</span>
                </button>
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

            <div className="tabs" style={{ marginBottom: 18 }}>
                <button
                    type="button"
                    className={`tab-btn${activeTab === 'Open' ? ' active' : ''}`}
                    onClick={() => setActiveTab('Open')}
                >
                    Open ({counts.Open})
                </button>
                <button
                    type="button"
                    className={`tab-btn${activeTab === 'Closed' ? ' active' : ''}`}
                    onClick={() => setActiveTab('Closed')}
                >
                    Closed ({counts.Closed})
                </button>
                <button
                    type="button"
                    className={`tab-btn${activeTab === 'Aproved' ? ' active' : ''}`}
                    onClick={() => setActiveTab('Aproved')}
                >
                    Approved ({counts.Aproved})
                </button>
                <button
                    type="button"
                    className={`tab-btn${activeTab === 'Declined' ? ' active' : ''}`}
                    onClick={() => setActiveTab('Declined')}
                >
                    Declined ({counts.Declined})
                </button>
            </div>

            {loading || detailLoading ? (
                <div className="card muted">
                    {detailLoading ? 'Loading request details...' : 'Loading requests...'}
                </div>
            ) : filteredRequests.length === 0 ? (
                <div className="empty-state">
                    No {activeTab === 'Aproved' ? 'approved' : activeTab.toLowerCase()}{' '}
                    requests found.
                </div>
            ) : (
                <div className="list-stack">
                    {filteredRequests.map((rq) => (
                        <div
                            key={rq.id}
                            className="card"
                            style={{ cursor: 'pointer' }}
                            onClick={() => void openDetail(rq.id)}
                        >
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
                                        {rq.requester_name}, {rq.requester_role}
                                    </span>
                                    <span className="badge badge-info">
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
                                    className="small muted"
                                    style={{ margin: '8px 0 0', lineHeight: 1.45 }}
                                >
                                    {rq.request_message}
                                </p>
                            ) : null}

                            {rq.status !== 'Open' && rq.answered_by_name ? (
                                <div
                                    className="small muted"
                                    style={{ marginTop: 8, fontSize: '0.76rem' }}
                                >
                                    Answered by {rq.answered_by_name}
                                    {rq.answer_message ? `: "${rq.answer_message}"` : ''}
                                </div>
                            ) : null}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
