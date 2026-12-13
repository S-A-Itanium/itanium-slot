import type { HttpResponsePayload } from '../../lib/api';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ParamSpec = {
    name: string;
    description: string;
    defaultValue?: string;
    required?: boolean;
    options?: string[];
};

export type EndpointDefinition = {
    id: string;
    group: string;
    method: HttpMethod;
    path: string;
    title: string;
    description: string;
    dbNotes?: string;
    pathParams?: ParamSpec[];
    queryParams?: ParamSpec[];
    defaultBody?: unknown;
};

export type HeaderPair = {
    id: string;
    key: string;
    value: string;
};

export type HistoryEntry = {
    id: string;
    method: HttpMethod;
    path: string;
    baseUrl: string;
    bodyText: string;
    status: number | null;
    ok: boolean;
    durationMs: number;
    timestamp: string;
    response?: HttpResponsePayload;
    error?: string;
};
