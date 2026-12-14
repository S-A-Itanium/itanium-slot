import {
    createContext,
    useCallback,
    useContext,
    useState,
    type ReactNode
} from 'react';

import {
    DEFAULT_TIMEZONE,
    formatDateTimeInTz,
    getDisplayTimezone,
    setDisplayTimezone
} from '../utils/timezone';

type TimezoneContextValue = {
    timezone: string;
    setTimezone: (tz: string) => void;
    formatDateTime: (iso: string | null) => string;
};

const TimezoneContext = createContext<TimezoneContextValue | null>(null);

export function TimezoneProvider({ children }: { children: ReactNode })
{
    const [timezone, setTimezoneState] = useState<string>(getDisplayTimezone);

    const setTimezone = useCallback((tz: string) =>
    {
        setDisplayTimezone(tz);
        setTimezoneState(tz);
    }, []);

    const formatDateTime = useCallback(
        (iso: string | null) => formatDateTimeInTz(iso, timezone),
        [timezone]
    );

    return (
        <TimezoneContext.Provider value={{ timezone, setTimezone, formatDateTime }}>
            {children}
        </TimezoneContext.Provider>
    );
}

export function useTimezone()
{
    const ctx = useContext(TimezoneContext);
    if (!ctx)
    {
        throw new Error('useTimezone must be used inside TimezoneProvider');
    }
    return ctx;
}

export { DEFAULT_TIMEZONE };
