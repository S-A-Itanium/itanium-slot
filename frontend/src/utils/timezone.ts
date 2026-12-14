/**
 * Timezone preference for display purposes.
 * Administrators can configure this; all other users always see their browser locale.
 * Stored in localStorage as an IANA timezone string (e.g. "America/Montevideo").
 */

const STORAGE_KEY = 'itanium-slot:display-timezone';

export const DEFAULT_TIMEZONE = 'America/Montevideo'; // UTC-3

export function getDisplayTimezone(): string
{
    try
    {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && isValidTimezone(stored)) return stored;
    }
    catch
    {
        // localStorage unavailable
    }
    return DEFAULT_TIMEZONE;
}

export function setDisplayTimezone(tz: string): void
{
    try
    {
        localStorage.setItem(STORAGE_KEY, tz);
    }
    catch
    {
        // Ignore storage errors
    }
}

export function isValidTimezone(tz: string): boolean
{
    try
    {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
    }
    catch
    {
        return false;
    }
}

/**
 * A curated list of timezones offered in the admin selector.
 * Format: { label, value } where value is an IANA timezone string.
 */
export const TIMEZONE_OPTIONS: Array<{ label: string; value: string }> = [
    { label: 'UTC-12 (Baker Island)', value: 'Etc/GMT+12' },
    { label: 'UTC-11 (Samoa)', value: 'Pacific/Apia' },
    { label: 'UTC-10 (Honolulu)', value: 'Pacific/Honolulu' },
    { label: 'UTC-9 (Anchorage)', value: 'America/Anchorage' },
    { label: 'UTC-8 (Los Angeles)', value: 'America/Los_Angeles' },
    { label: 'UTC-7 (Denver)', value: 'America/Denver' },
    { label: 'UTC-6 (Chicago)', value: 'America/Chicago' },
    { label: 'UTC-5 (New York)', value: 'America/New_York' },
    { label: 'UTC-4 (Halifax)', value: 'America/Halifax' },
    { label: 'UTC-3 (Montevideo)', value: 'America/Montevideo' },
    { label: 'UTC-3 (Buenos Aires)', value: 'America/Argentina/Buenos_Aires' },
    { label: 'UTC-3 (São Paulo)', value: 'America/Sao_Paulo' },
    { label: 'UTC-2 (South Georgia)', value: 'Atlantic/South_Georgia' },
    { label: 'UTC-1 (Azores)', value: 'Atlantic/Azores' },
    { label: 'UTC+0 (London)', value: 'Europe/London' },
    { label: 'UTC+1 (Paris)', value: 'Europe/Paris' },
    { label: 'UTC+2 (Kyiv)', value: 'Europe/Kyiv' },
    { label: 'UTC+3 (Moscow)', value: 'Europe/Moscow' },
    { label: 'UTC+4 (Dubai)', value: 'Asia/Dubai' },
    { label: 'UTC+5 (Karachi)', value: 'Asia/Karachi' },
    { label: 'UTC+5:30 (Kolkata)', value: 'Asia/Kolkata' },
    { label: 'UTC+6 (Dhaka)', value: 'Asia/Dhaka' },
    { label: 'UTC+7 (Bangkok)', value: 'Asia/Bangkok' },
    { label: 'UTC+8 (Shanghai)', value: 'Asia/Shanghai' },
    { label: 'UTC+9 (Tokyo)', value: 'Asia/Tokyo' },
    { label: 'UTC+10 (Sydney)', value: 'Australia/Sydney' },
    { label: 'UTC+11 (Noumea)', value: 'Pacific/Noumea' },
    { label: 'UTC+12 (Auckland)', value: 'Pacific/Auckland' },
];

/**
 * Format an ISO datetime string using the configured display timezone.
 */
export function formatDateTimeInTz(iso: string | null, tz: string): string
{
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: tz
    });
}
