import { useMemo, useState } from 'react';

import { useRealtime } from '../context/RealtimeContext';
import {
    formatOrdinalPeriod,
    formatTimeShort,
    type ClassPeriod
} from '../types/domain';

export type SelectedPeriodSlot = {
    key: string; // `${date}|${classPeriodId}`
    date: string;
    classPeriod: ClassPeriod;
};

type PeriodMatrixGridProps = {
    classPeriods: ClassPeriod[];
    selectedSlotsMap: Record<string, SelectedPeriodSlot>;
    onToggleSlot: (date: string, classPeriod: ClassPeriod) => void;
    initialDate?: string;
    lockPastSlots?: boolean;
};

function addDaysIso(isoDate: string, deltaDays: number): string
{
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
}

function getMondayOfWeek(anchorIso: string): string
{
    const [y, m, d] = anchorIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayOfWeek = dt.getUTCDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    return addDaysIso(anchorIso, mondayOffset);
}

function formatDayColumn(isoDate: string): { weekday: string; dateLabel: string }
{
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return {
        weekday: dt.toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' }),
        dateLabel: dt.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC'
        })
    };
}

export function PeriodMatrixGrid({
    classPeriods,
    selectedSlotsMap,
    onToggleSlot,
    initialDate,
    lockPastSlots = true
}: PeriodMatrixGridProps)
{
    const { serverDate, serverTimeStr } = useRealtime();
    const [anchorDate, setAnchorDate] = useState<string>(
        () => initialDate ?? serverDate
    );
    const [includeWeekend, setIncludeWeekend] = useState(false);

    const weekDates = useMemo(() =>
    {
        const monday = getMondayOfWeek(anchorDate);
        const days = includeWeekend ? 7 : 5;
        return Array.from({ length: days }, (_, i) => addDaysIso(monday, i));
    }, [anchorDate, includeWeekend]);

    const weekRangeLabel = useMemo(() =>
    {
        if (weekDates.length === 0) return '';
        const first = formatDayColumn(weekDates[0]).dateLabel;
        const last = formatDayColumn(weekDates[weekDates.length - 1]).dateLabel;
        return `${first} – ${last}`;
    }, [weekDates]);

    return (
        <div>
            <div
                className="row-between"
                style={{ marginBottom: 14, gap: 10, flexWrap: 'wrap' }}
            >
                <div className="row-gap">
                    <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setAnchorDate((d) => addDaysIso(d, -7))}
                    >
                        ← Prev Week
                    </button>
                    <input
                        className="input"
                        style={{ width: 150, padding: '6px 10px' }}
                        type="date"
                        value={anchorDate}
                        onChange={(e) =>
                            e.target.value && setAnchorDate(e.target.value)
                        }
                    />
                    <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setAnchorDate((d) => addDaysIso(d, 7))}
                    >
                        Next Week →
                    </button>
                    <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setAnchorDate(serverDate)}
                    >
                        This Week
                    </button>
                </div>

                <div className="row-gap">
                    <span className="small muted">{weekRangeLabel}</span>
                    <label className="row-gap small" style={{ cursor: 'pointer' }}>
                        <input
                            type="checkbox"
                            checked={includeWeekend}
                            onChange={(e) => setIncludeWeekend(e.target.checked)}
                        />
                        <span>Weekend</span>
                    </label>
                </div>
            </div>

            <div className="period-matrix-wrap">
                <table className="period-matrix">
                    <thead>
                        <tr>
                            <th aria-label="Period" />
                            {weekDates.map((d) => {
                                const info = formatDayColumn(d);
                                const isToday = d === serverDate;
                                return (
                                    <th
                                        key={d}
                                        style={isToday ? { color: '#93c5fd' } : undefined}
                                    >
                                        <div>
                                            {info.weekday}
                                            {isToday ? ' · Today' : ''}
                                        </div>
                                        <div className="period-matrix-day-sub">
                                            {info.dateLabel}
                                        </div>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {classPeriods.map((cp, idx) => (
                            <tr key={cp.id}>
                                <th scope="row">
                                    <div>{formatOrdinalPeriod(idx)}</div>
                                    <div className="period-matrix-time-sub">
                                        {formatTimeShort(cp.start_time)}–
                                        {formatTimeShort(cp.end_time)}
                                    </div>
                                </th>
                                {weekDates.map((d) => {
                                    const key = `${d}|${cp.id}`;
                                    const selected = Boolean(selectedSlotsMap[key]);
                                    const isPast =
                                        d < serverDate ||
                                        (d === serverDate &&
                                            cp.end_time <= serverTimeStr);
                                    const isCurrent =
                                        d === serverDate &&
                                        cp.start_time <= serverTimeStr &&
                                        serverTimeStr < cp.end_time;
                                    const disabled = lockPastSlots && isPast && !selected;

                                    return (
                                        <td key={key}>
                                            <button
                                                type="button"
                                                disabled={disabled}
                                                className={`period-matrix-cell-btn${
                                                    selected ? ' selected' : ''
                                                }${isCurrent ? ' current' : ''}${
                                                    isPast ? ' past' : ''
                                                }`}
                                                aria-pressed={selected}
                                                title={
                                                    isCurrent
                                                        ? 'In progress right now (server time)'
                                                        : isPast
                                                          ? 'This period has already ended'
                                                          : `${formatOrdinalPeriod(
                                                                idx
                                                            )} · ${d}`
                                                }
                                                aria-label={`${formatOrdinalPeriod(
                                                    idx
                                                )} period on ${d}`}
                                                onClick={() => onToggleSlot(d, cp)}
                                            >
                                                {selected
                                                    ? 'x'
                                                    : isCurrent
                                                      ? 'Now'
                                                      : isPast
                                                        ? '—'
                                                        : ''}
                                            </button>
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
