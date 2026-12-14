import { useState } from 'react';

import { useRealtime } from '../context/RealtimeContext';
import {
    formatOrdinalPeriod,
    formatTimeShort,
    RESERVATION_STATUS_LABELS,
    type ClassPeriod,
    type Reservation
} from '../types/domain';
import { addDaysIso, formatDayColumn, getMondayOfWeek } from './PeriodMatrixGrid';

type ReservationGridProps = {
    classPeriods: ClassPeriod[];
    reservations: Reservation[];
    showUser: boolean;
    anchor: string;
    onAnchorChange: (date: string) => void;
    onInspect: (bookingId: string) => void;
};

const STATUS_CLASS = {
    Aproved: 'approved',
    AwaitingAproval: 'awaiting',
    Declined: 'declined'
} as const;

export function groupByBooking(reservations: Reservation[]): Reservation[][]
{
    const groups = new Map<string, Reservation[]>();
    for (const r of reservations)
    {
        groups.set(r.booking_id, [...(groups.get(r.booking_id) ?? []), r]);
    }
    return [...groups.values()];
}

export function ReservationGrid({
    classPeriods,
    reservations,
    showUser,
    anchor,
    onAnchorChange: setAnchor,
    onInspect
}: ReservationGridProps)
{
    const { serverDate } = useRealtime();
    const [activeId, setActiveId] = useState<string | null>(null);
    const monday = getMondayOfWeek(anchor);
    const week = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
    const bookedOn = (date: string) =>
        reservations.some((r) => r.scheduled_periods.some((p) => p.period_date === date));
    // Weekend columns appear only when something is booked on them
    const days = week.filter((d, i) => i < 5 || bookedOn(d));

    return (
        <div className="card">
            <div className="row-between" style={{ marginBottom: 12 }}>
                <div className="row-gap">
                    <button type="button" className="btn btn-sm" onClick={() => setAnchor(addDaysIso(anchor, -7))}>
                        Previous week
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setAnchor(serverDate)}>
                        This week
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setAnchor(addDaysIso(anchor, 7))}>
                        Next week
                    </button>
                </div>
                <span className="small muted">
                    {formatDayColumn(week[0]).dateLabel} to {formatDayColumn(week[6]).dateLabel}
                    {week.some(bookedOn) ? '' : ', nothing booked'}
                </span>
            </div>

            <div className="period-matrix-wrap">
                <table className="period-matrix reservation-grid">
                    <thead>
                        <tr>
                            <th aria-label="Period" />
                            {days.map((d) => (
                                <th key={d} className={d === serverDate ? 'today' : undefined}>
                                    <div>{formatDayColumn(d).weekday}</div>
                                    <div className="period-matrix-day-sub">
                                        {formatDayColumn(d).dateLabel}
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {classPeriods.map((cp, idx) => (
                            <tr key={cp.id}>
                                <th scope="row">
                                    <div>{formatOrdinalPeriod(idx)}</div>
                                    <div className="period-matrix-time-sub">
                                        {formatTimeShort(cp.start_time)}–{formatTimeShort(cp.end_time)}
                                    </div>
                                </th>
                                {days.map((d) => (
                                    <td key={d}>
                                        {groupByBooking(
                                            reservations.filter((r) =>
                                                r.scheduled_periods.some(
                                                    (p) => p.period_date === d && p.class_period_id === cp.id
                                                )
                                            )
                                        ).map((items) => {
                                            const id = items[0].booking_id;
                                            const mixed = items.some((r) => r.status !== items[0].status);
                                            const status = items.some((r) => r.status === 'AwaitingAproval')
                                                ? 'AwaitingAproval'
                                                : items.some((r) => r.status === 'Aproved')
                                                  ? 'Aproved'
                                                  : 'Declined';

                                            return (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    className={`grid-entry ${STATUS_CLASS[status]}${activeId && activeId !== id ? ' dimmed' : ''}`}
                                                    onMouseEnter={() => setActiveId(id)}
                                                    onMouseLeave={() => setActiveId(null)}
                                                    onFocus={() => setActiveId(id)}
                                                    onBlur={() => setActiveId(null)}
                                                    onClick={() => onInspect(id)}
                                                >
                                                    {items.map((r) => (
                                                        <strong key={r.id}>
                                                            {r.resource_name}
                                                            {r.quantity > 1 ? ` ×${r.quantity}` : ''}
                                                            {mixed ? ` (${RESERVATION_STATUS_LABELS[r.status]})` : ''}
                                                        </strong>
                                                    ))}
                                                    {showUser ? <span>{items[0].user_name}</span> : null}
                                                    {mixed ? null : <span>{RESERVATION_STATUS_LABELS[status]}</span>}
                                                </button>
                                            );
                                        })}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
