import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import { PlusIcon, RefreshIcon, TrashIcon } from '../components/Icons';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import {
    formatOrdinalPeriod,
    formatTimeShort,
    type ClassPeriod
} from '../types/domain';

const STANDARD_PERIODS = [
    { start_time: '08:00', end_time: '09:00' },
    { start_time: '09:00', end_time: '10:00' },
    { start_time: '10:00', end_time: '11:00' },
    { start_time: '11:00', end_time: '12:00' },
    { start_time: '13:00', end_time: '14:00' },
    { start_time: '14:00', end_time: '15:00' },
    { start_time: '15:00', end_time: '16:00' },
    { start_time: '16:00', end_time: '17:00' }
];

export function SchedulingPage()
{
    const { api, user } = useAuth();
    const { subscribe } = useRealtime();
    const isAdmin = user?.role === 'Administrator';

    const [classPeriods, setClassPeriods] = useState<ClassPeriod[]>([]);
    const [startTime, setStartTime] = useState('08:00');
    const [endTime, setEndTime] = useState('09:00');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    const [deleteClassTarget, setDeleteClassTarget] = useState<ClassPeriod | null>(null);

    const loadData = useCallback(async () =>
    {
        setLoading(true);
        setError(null);
        try
        {
            const cps = await api.listClassPeriods();
            setClassPeriods(cps);
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to load class periods.');
        }
        finally
        {
            setLoading(false);
        }
    }, [api]);

    useEffect(() =>
    {
        void loadData();
    }, [loadData]);

    useEffect(() =>
    {
        return subscribe(['scheduling:changed'], () =>
        {
            void loadData();
        });
    }, [subscribe, loadData]);

    const handleCreateClassPeriod = async (e: FormEvent) =>
    {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try
        {
            await api.createClassPeriod({ start_time: startTime, end_time: endTime });
            setFeedback(`Added class period ${startTime} – ${endTime}.`);
            await loadData();
        }
        catch (err)
        {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Failed to add class period.'
            );
        }
        finally
        {
            setBusy(false);
        }
    };

    const handleSeedStandard = async () =>
    {
        setError(null);
        setBusy(true);
        let createdCount = 0;
        try
        {
            for (const slot of STANDARD_PERIODS)
            {
                try
                {
                    await api.createClassPeriod(slot);
                    createdCount++;
                }
                catch
                {
                    // Skip overlapping periods
                }
            }
            setFeedback(
                createdCount > 0
                    ? `Added ${createdCount} standard class periods.`
                    : 'Standard periods already overlap existing slots.'
            );
            await loadData();
        }
        finally
        {
            setBusy(false);
        }
    };

    const handleDeleteClassPeriod = async () =>
    {
        if (!deleteClassTarget) return;
        setBusy(true);
        setError(null);
        try
        {
            await api.deleteClassPeriod(deleteClassTarget.id);
            setFeedback('Class period deleted.');
            setDeleteClassTarget(null);
            await loadData();
        }
        catch (err)
        {
            setError(
                err instanceof Error ? err.message : 'Failed to delete class period.'
            );
            setDeleteClassTarget(null);
        }
        finally
        {
            setBusy(false);
        }
    };

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Class Periods</h2>
                    <p className="page-subtitle">
                        Define the daily time blocks available for weekly reservations.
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

            <section className="card" style={{ maxWidth: 680 }}>
                <div className="row-between" style={{ marginBottom: 14 }}>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '1.02rem' }}>
                            Daily Time Blocks ({classPeriods.length})
                        </h3>
                        <div className="small muted">
                            Time blocks cannot overlap one another.
                        </div>
                    </div>
                    {isAdmin && classPeriods.length === 0 ? (
                        <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy}
                            onClick={() => void handleSeedStandard()}
                        >
                            Seed 08:00–17:00
                        </button>
                    ) : null}
                </div>

                <form
                    className="row-gap"
                    style={{ marginBottom: 18 }}
                    onSubmit={handleCreateClassPeriod}
                >
                    <input
                        className="input"
                        style={{ width: 125 }}
                        type="time"
                        required
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                    />
                    <span className="muted">to</span>
                    <input
                        className="input"
                        style={{ width: 125 }}
                        type="time"
                        required
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                    />
                    <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                    >
                        <PlusIcon size={14} />
                        <span>Add Period</span>
                    </button>
                </form>

                {loading ? (
                    <div className="muted small">Loading class periods...</div>
                ) : classPeriods.length === 0 ? (
                    <div className="empty-state">
                        No class periods configured yet. Add periods above or click "Seed
                        08:00–17:00".
                    </div>
                ) : (
                    <div className="list-stack">
                        {classPeriods.map((cp, index) => (
                            <div
                                key={cp.id}
                                className="card-raised row-between"
                                style={{ padding: '10px 12px' }}
                            >
                                <div>
                                    <strong>{formatOrdinalPeriod(index)}</strong>
                                    <span className="muted" style={{ marginLeft: 12 }}>
                                        {formatTimeShort(cp.start_time)} –{' '}
                                        {formatTimeShort(cp.end_time)}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    onClick={() => setDeleteClassTarget(cp)}
                                >
                                    <TrashIcon size={13} />
                                    <span>Delete</span>
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <ConfirmDialog
                open={deleteClassTarget !== null}
                title="Delete Class Period"
                message={
                    deleteClassTarget
                        ? `Delete class period ${formatTimeShort(deleteClassTarget.start_time)} – ${formatTimeShort(deleteClassTarget.end_time)}?`
                        : ''
                }
                confirmLabel="Delete"
                loading={busy}
                onConfirm={() => void handleDeleteClassPeriod()}
                onCancel={() => setDeleteClassTarget(null)}
            />
        </div>
    );
}
