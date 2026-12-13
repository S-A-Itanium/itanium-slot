export const DEFAULT_API_URL = (
    import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3000'
).replace(/\/$/, '');

export type HttpResponsePayload = {
    ok: boolean;
    status: number;
    statusText: string;
    durationMs: number;
    sizeBytes: number;
    headers: Array<[string, string]>;
    rawBody: string;
    parsedJson: unknown | null;
    isJson: boolean;
    timestamp: string;
};

export async function executeHttpRequest(input: {
    baseUrl: string;
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
}): Promise<HttpResponsePayload>
{
    const normalizedBase = input.baseUrl.trim().replace(/\/$/, '');
    const normalizedPath = input.path.startsWith('/') ? input.path : `/${input.path}`;
    const url = `${normalizedBase}${normalizedPath}`;

    const requestHeaders = new Headers(input.headers ?? {});
    const hasBody =
        input.method !== 'GET' &&
        input.method !== 'HEAD' &&
        input.body !== undefined &&
        input.body.trim().length > 0;

    if (hasBody && !requestHeaders.has('Content-Type'))
    {
        requestHeaders.set('Content-Type', 'application/json');
    }

    const start = performance.now();
    let response: Response;

    try
    {
        response = await fetch(url, {
            method: input.method,
            headers: requestHeaders,
            body: hasBody ? input.body : undefined
        });
    }
    catch
    {
        throw new Error(`Cannot reach ${normalizedBase}. Check the API URL and verify the backend is running.`);
    }

    const rawBody = await response.text();
    const durationMs = Math.round(performance.now() - start);
    const sizeBytes = new TextEncoder().encode(rawBody).length;

    let parsedJson: unknown | null = null;
    let isJson = false;

    if (rawBody.trim().length > 0)
    {
        try
        {
            parsedJson = JSON.parse(rawBody);
            isJson = true;
        }
        catch
        {
            parsedJson = null;
            isJson = false;
        }
    }

    const headers: Array<[string, string]> = [];
    response.headers.forEach((value, key) =>
    {
        headers.push([key, value]);
    });

    return {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        durationMs,
        sizeBytes,
        headers,
        rawBody,
        parsedJson,
        isJson,
        timestamp: new Date().toLocaleTimeString()
    };
}
