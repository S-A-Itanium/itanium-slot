import type { WebSocket } from 'ws';

import { serializeBigInts } from './utils.js';

export type RealtimeDomainEvent =
    | {
          type: 'welcome' | 'server:time' | 'pong';
          serverTime: string;
      }
    | {
          type: 'users:changed';
          action: 'created' | 'updated' | 'deleted';
          userId?: bigint | number;
          serverTime?: string;
      }
    | {
          type: 'resources:changed';
          action:
              | 'created'
              | 'updated'
              | 'deleted'
              | 'allocation_updated'
              | 'allocation_deleted';
          resourceId?: bigint | number;
          roomId?: bigint | number;
          serverTime?: string;
      }
    | {
          type: 'scheduling:changed';
          action: 'class_period_created' | 'class_period_deleted' | 'scheduled_period_created' | 'scheduled_period_deleted';
          serverTime?: string;
      }
    | {
          type: 'reservations:changed';
          action: 'created' | 'updated' | 'periods_replaced' | 'deleted';
          reservationId?: bigint | number;
          resourceId?: bigint | number;
          userId?: bigint | number;
          serverTime?: string;
      }
    | {
          type: 'requests:changed';
          action: 'created' | 'answered' | 'deleted';
          requestId?: bigint | number;
          requesterId?: bigint | number;
          status?: string;
          serverTime?: string;
      };

const clients = new Set<WebSocket>();
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

export function getServerTimeIso(): string
{
    return new Date().toISOString();
}

export function registerRealtimeClient(socket: WebSocket)
{
    clients.add(socket);

    try
    {
        socket.send(
            JSON.stringify({
                type: 'welcome',
                serverTime: getServerTimeIso()
            })
        );
    }
    catch
    {
        clients.delete(socket);
        return;
    }

    socket.on('message', (raw) =>
    {
        try
        {
            const parsed = JSON.parse(raw.toString()) as { type?: string };
            if (parsed.type === 'ping' && socket.readyState === socket.OPEN)
            {
                socket.send(
                    JSON.stringify({
                        type: 'pong',
                        serverTime: getServerTimeIso()
                    })
                );
            }
        }
        catch
        {
            // Ignore malformed client frames
        }
    });

    socket.on('close', () =>
    {
        clients.delete(socket);
    });

    socket.on('error', () =>
    {
        clients.delete(socket);
    });
}

export function broadcastRealtime(event: RealtimeDomainEvent)
{
    if (clients.size === 0) return;

    const payload = JSON.stringify(
        serializeBigInts({
            ...event,
            serverTime: event.serverTime ?? getServerTimeIso()
        })
    );

    for (const client of clients)
    {
        if (client.readyState === client.OPEN)
        {
            try
            {
                client.send(payload);
            }
            catch
            {
                clients.delete(client);
            }
        }
        else if (client.readyState !== client.CONNECTING)
        {
            clients.delete(client);
        }
    }
}

export function startRealtimeHeartbeat()
{
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(() =>
    {
        broadcastRealtime({
            type: 'server:time',
            serverTime: getServerTimeIso()
        });
    }, 15_000);
}

export function stopRealtimeHeartbeat()
{
    if (heartbeatTimer)
    {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
    }
    for (const client of clients)
    {
        try
        {
            client.close();
        }
        catch
        {
            // Ignore close errors
        }
    }
    clients.clear();
}
