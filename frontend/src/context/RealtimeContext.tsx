import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode
} from 'react';

import { createApiClient, DEFAULT_API_URL } from '../services/apiClient';
import { toIsoDateLocal } from '../types/domain';

export type RealtimeEventType =
    | 'welcome'
    | 'server:time'
    | 'pong'
    | 'users:changed'
    | 'resources:changed'
    | 'scheduling:changed'
    | 'reservations:changed'
    | 'requests:changed';

export type RealtimeMessage = {
    type: RealtimeEventType;
    action?: string;
    serverTime?: string;
    userId?: number;
    resourceId?: number;
    roomId?: number;
    reservationId?: number;
    requestId?: number;
    requesterId?: number;
    status?: string;
};

type Listener = (msg: RealtimeMessage) => void;

type RealtimeContextValue = {
    connected: boolean;
    serverNow: Date;
    serverDate: string;
    serverTimeStr: string;
    subscribe: (
        types: RealtimeEventType[],
        listener: Listener
    ) => () => void;
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

function toWsUrl(httpUrl: string): string
{
    const base = httpUrl.replace(/\/$/, '');
    if (base.startsWith('https://'))
    {
        return `wss://${base.slice('https://'.length)}/ws`;
    }
    if (base.startsWith('http://'))
    {
        return `ws://${base.slice('http://'.length)}/ws`;
    }
    return `ws://${base}/ws`;
}

function formatClockHHMMSS(d: Date): string
{
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
}

export function RealtimeProvider({ children }: { children: ReactNode })
{
    const [connected, setConnected] = useState(false);
    const offsetRef = useRef<number>(0);
    const [serverNow, setServerNow] = useState<Date>(() => new Date());
    const listenersRef = useRef<
        Set<{ types: Set<RealtimeEventType>; listener: Listener }>
    >(new Set());

    const syncClockFromIso = useCallback((iso?: string) =>
    {
        if (!iso) return;
        const parsed = Date.parse(iso);
        if (!Number.isNaN(parsed))
        {
            offsetRef.current = parsed - Date.now();
            setServerNow(new Date(Date.now() + offsetRef.current));
        }
    }, []);

    // Fallback HTTP server time sync on mount
    useEffect(() =>
    {
        const api = createApiClient(DEFAULT_API_URL);
        api.getServerTime()
            .then((res) => syncClockFromIso(res.serverTime))
            .catch(() => undefined);
    }, [syncClockFromIso]);

    // 1-second authoritative server clock tick
    useEffect(() =>
    {
        const id = setInterval(() =>
        {
            setServerNow(new Date(Date.now() + offsetRef.current));
        }, 1000);
        return () => clearInterval(id);
    }, []);

    // WebSocket connection with automatic reconnect
    useEffect(() =>
    {
        let disposed = false;
        let ws: WebSocket | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let pingTimer: ReturnType<typeof setInterval> | null = null;
        let attempt = 0;

        const connect = () =>
        {
            if (disposed) return;
            const url = toWsUrl(DEFAULT_API_URL);
            try
            {
                ws = new WebSocket(url);
            }
            catch
            {
                scheduleReconnect();
                return;
            }

            ws.onopen = () =>
            {
                if (disposed) return;
                attempt = 0;
                setConnected(true);
                if (pingTimer) clearInterval(pingTimer);
                pingTimer = setInterval(() =>
                {
                    if (ws && ws.readyState === WebSocket.OPEN)
                    {
                        ws.send(JSON.stringify({ type: 'ping' }));
                    }
                }, 25_000);
            };

            ws.onmessage = (evt) =>
            {
                if (disposed) return;
                try
                {
                    const msg = JSON.parse(String(evt.data)) as RealtimeMessage;
                    if (msg.serverTime)
                    {
                        syncClockFromIso(msg.serverTime);
                    }
                    for (const sub of listenersRef.current)
                    {
                        if (sub.types.has(msg.type))
                        {
                            sub.listener(msg);
                        }
                    }
                }
                catch
                {
                    // Ignore malformed frames
                }
            };

            ws.onclose = () =>
            {
                if (disposed) return;
                setConnected(false);
                if (pingTimer)
                {
                    clearInterval(pingTimer);
                    pingTimer = null;
                }
                scheduleReconnect();
            };

            ws.onerror = () =>
            {
                if (ws && ws.readyState === WebSocket.OPEN)
                {
                    ws.close();
                }
            };
        };

        const scheduleReconnect = () =>
        {
            if (disposed) return;
            const delay = Math.min(10_000, 1000 * Math.pow(1.6, attempt));
            attempt++;
            reconnectTimer = setTimeout(connect, delay);
        };

        connect();

        return () =>
        {
            disposed = true;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            if (pingTimer) clearInterval(pingTimer);
            if (ws)
            {
                ws.onclose = null;
                ws.close();
            }
        };
    }, [syncClockFromIso]);

    const subscribe = useCallback(
        (types: RealtimeEventType[], listener: Listener) =>
        {
            const entry = { types: new Set(types), listener };
            listenersRef.current.add(entry);
            return () =>
            {
                listenersRef.current.delete(entry);
            };
        },
        []
    );

    const serverDate = toIsoDateLocal(serverNow);
    const serverTimeStr = formatClockHHMMSS(serverNow);

    return (
        <RealtimeContext.Provider
            value={{
                connected,
                serverNow,
                serverDate,
                serverTimeStr,
                subscribe
            }}
        >
            {children}
        </RealtimeContext.Provider>
    );
}

export function useRealtime()
{
    const ctx = useContext(RealtimeContext);
    if (!ctx)
    {
        throw new Error('useRealtime must be used inside RealtimeProvider');
    }
    return ctx;
}
