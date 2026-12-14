import { HttpError } from './db-errors.js';

export function parsePositiveIntId(raw: string, label = 'id'): bigint
{
    if (!/^[1-9]\d*$/.test(raw))
    {
        throw new HttpError(400, `Invalid ${label}: expected a positive integer.`);
    }

    return BigInt(raw);
}

export function serializeBigInts(value: unknown): unknown
{
    if (typeof value === 'bigint')
    {
        const num = Number(value);
        return Number.isSafeInteger(num) ? num : value.toString();
    }

    if (value instanceof Date || value === null || typeof value !== 'object')
    {
        return value;
    }

    if (Array.isArray(value))
    {
        return value.map(serializeBigInts);
    }

    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value))
    {
        out[key] = serializeBigInts(val);
    }
    return out;
}

export function formatTimeOnly(value: Date): string
{
    return value.toISOString().slice(11, 19);
}

export function formatDateOnly(value: Date): string
{
    return value.toISOString().slice(0, 10);
}

export function parseTimeToDate(timeStr: string): Date
{
    const normalized = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
    return new Date(`1970-01-01T${normalized}Z`);
}

export function parseDateOnly(dateStr: string): Date
{
    const exact = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(exact.getTime()) || exact.toISOString().slice(0, 10) !== dateStr)
    {
        throw new HttpError(400, `${dateStr} is not a valid date.`);
    }

    return new Date(`${dateStr}T00:00:00.000Z`);
}
