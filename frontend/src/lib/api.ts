const API_URL = (import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');

export async function apiRequest<T>(
    endpoint: string,
    options: RequestInit = {}
): Promise<T>
{
    const headers = new Headers(options.headers);

    if (options.body !== undefined && !headers.has('Content-Type'))
    {
        headers.set('Content-Type', 'application/json');
    }

    let response: Response;

    try
    {
        response = await fetch(`${API_URL}${endpoint}`, {
            ...options,
            headers
        });
    }
    catch
    {
        throw new Error(`Cannot reach the API at ${API_URL}. Is the backend running?`);
    }

    if (!response.ok)
    {
        const payload = await response.json().catch(() => null) as { error?: string } | null;

        throw new Error(payload?.error ?? `Request failed with HTTP ${response.status}.`);
    }

    if (response.status === 204)
    {
        return undefined as T;
    }

    return response.json() as Promise<T>;
}
