import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

import { HttpError } from './db-errors.js';

export function parsePositiveIntId(raw: string, label = 'id'): bigint
{
    if (!/^[1-9]\d*$/.test(raw))
    {
        throw new HttpError(400, `Invalid ${label}: expected a positive integer.`);
    }

    return BigInt(raw);
}

export function hashPassword(password: string): string
{
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean
{
    const parts = storedHash.split(':');
    if (parts.length !== 2)
    {
        return false;
    }

    const [salt, derivedHex] = parts;
    if (!salt || !derivedHex)
    {
        return false;
    }

    const derived = scryptSync(password, salt, 64);
    const expected = Buffer.from(derivedHex, 'hex');
    if (derived.length !== expected.length)
    {
        return false;
    }

    return timingSafeEqual(derived, expected);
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
    return new Date(`${dateStr}T00:00:00.000Z`);
}
