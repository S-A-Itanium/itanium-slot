import { useCallback, useEffect, useMemo, useState } from 'react';

import {
    DEFAULT_API_URL,
    executeHttpRequest,
    type HttpResponsePayload
} from '../../lib/api';
import { ENDPOINTS } from './endpoints';
import type {
    EndpointDefinition,
    HeaderPair,
    HistoryEntry,
    HttpMethod
} from './types';
import './TesterPage.css';

const STORAGE_BASE_URL_KEY = 'endpoint-tester:baseUrl';
const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

type ResponseTab = 'pretty' | 'raw' | 'headers';
type UtilityTab = 'history' | 'snapshot';

type SnapshotData = {
    meta?: {
        counts?: Record<string, number>;
    };
    users?: Array<{ id: number; name: string; email: string; role: string }>;
    resources?: Array<{ id: number; name: string; resource_type: string; capacity: number | null }>;
    scheduledPeriods?: Array<{ id: number; period_date: string; start_time: string; end_time: string }>;
    requests?: Array<{ id: number; requester_id: number; status: string }>;
};

function buildPathWithParams(
    template: string,
    pathValues: Record<string, string>,
    queryValues: Record<string, string>
): string
{
    let resolved = template;

    for (const [key, val] of Object.entries(pathValues))
    {
        const encoded = encodeURIComponent(val.trim() || `:${key}`);
        resolved = resolved.replace(`:${key}`, encoded);
    }

    const searchParams = new URLSearchParams();
    for (const [key, val] of Object.entries(queryValues))
    {
        if (val.trim() !== '')
        {
            searchParams.set(key, val.trim());
        }
    }

    const qs = searchParams.toString();
    return qs ? `${resolved}?${qs}` : resolved;
}

function getDefaultPathValues(endpoint: EndpointDefinition): Record<string, string>
{
    const values: Record<string, string> = {};
    for (const param of endpoint.pathParams ?? [])
    {
        values[param.name] = param.defaultValue ?? '';
    }
    return values;
}

function getDefaultQueryValues(endpoint: EndpointDefinition): Record<string, string>
{
    const values: Record<string, string> = {};
    for (const param of endpoint.queryParams ?? [])
    {
        values[param.name] = param.defaultValue ?? '';
    }
    return values;
}

function getDefaultBodyText(endpoint: EndpointDefinition): string
{
    if (endpoint.defaultBody === undefined)
    {
        return '';
    }
    return JSON.stringify(endpoint.defaultBody, null, 2);
}

function formatBytes(bytes: number): string
{
    if (bytes < 1024)
    {
        return `${bytes} B`;
    }
    return `${(bytes / 1024).toFixed(1)} KB`;
}

function getStatusClass(status: number | null): string
{
    if (status === null) return 'status-error';
    if (status >= 200 && status < 300) return 'status-2xx';
    if (status >= 300 && status < 400) return 'status-3xx';
    if (status >= 400 && status < 500) return 'status-4xx';
    return 'status-5xx';
}

export default function TesterPage()
{
    const [baseUrl, setBaseUrl] = useState<string>(() =>
    {
        try
        {
            return localStorage.getItem(STORAGE_BASE_URL_KEY) || DEFAULT_API_URL;
        }
        catch
        {
            return DEFAULT_API_URL;
        }
    });

    const [healthState, setHealthState] = useState<{
        status: 'checking' | 'online' | 'offline';
        latencyMs?: number;
        detail?: string;
    }>({ status: 'checking' });

    const [searchQuery, setSearchQuery] = useState('');
    const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointDefinition>(ENDPOINTS[0]);
    const [method, setMethod] = useState<HttpMethod>(ENDPOINTS[0].method);
    const [pathValues, setPathValues] = useState<Record<string, string>>(() =>
        getDefaultPathValues(ENDPOINTS[0])
    );
    const [queryValues, setQueryValues] = useState<Record<string, string>>(() =>
        getDefaultQueryValues(ENDPOINTS[0])
    );
    const [requestPath, setRequestPath] = useState<string>(ENDPOINTS[0].path);
    const [bodyText, setBodyText] = useState<string>(() => getDefaultBodyText(ENDPOINTS[0]));
    const [headersOpen, setHeadersOpen] = useState(false);
    const [customHeaders, setCustomHeaders] = useState<HeaderPair[]>([]);

    const [sending, setSending] = useState(false);
    const [requestError, setRequestError] = useState<string | null>(null);
    const [response, setResponse] = useState<HttpResponsePayload | null>(null);
    const [responseTab, setResponseTab] = useState<ResponseTab>('pretty');
    const [copied, setCopied] = useState(false);

    const [utilityTab, setUtilityTab] = useState<UtilityTab>('history');
    const [history, setHistory] = useState<HistoryEntry[]>([]);
    const [snapshot, setSnapshot] = useState<SnapshotData | null>(null);
    const [snapshotLoading, setSnapshotLoading] = useState(false);
    const [snapshotError, setSnapshotError] = useState<string | null>(null);

    useEffect(() =>
    {
        try
        {
            localStorage.setItem(STORAGE_BASE_URL_KEY, baseUrl);
        }
        catch
        {
            // ignore storage errors
        }
    }, [baseUrl]);

    const checkHealth = useCallback(async (targetBaseUrl: string) =>
    {
        setHealthState({ status: 'checking' });
        try
        {
            const res = await executeHttpRequest({
                baseUrl: targetBaseUrl,
                method: 'GET',
                path: '/health'
            });

            if (res.ok)
            {
                setHealthState({
                    status: 'online',
                    latencyMs: res.durationMs,
                    detail: 'DB connected'
                });
            }
            else
            {
                setHealthState({
                    status: 'offline',
                    latencyMs: res.durationMs,
                    detail: `HTTP ${res.status}`
                });
            }
        }
        catch
        {
            setHealthState({ status: 'offline', detail: 'Unreachable' });
        }
    }, []);

    useEffect(() =>
    {
        void checkHealth(baseUrl);
    }, [baseUrl, checkHealth]);

    const groupedEndpoints = useMemo(() =>
    {
        const q = searchQuery.trim().toLowerCase();
        const filtered = q
            ? ENDPOINTS.filter((ep) =>
                  `${ep.group} ${ep.method} ${ep.path} ${ep.title} ${ep.description}`
                      .toLowerCase()
                      .includes(q)
              )
            : ENDPOINTS;

        const groups = new Map<string, EndpointDefinition[]>();
        for (const ep of filtered)
        {
            const list = groups.get(ep.group) ?? [];
            list.push(ep);
            groups.set(ep.group, list);
        }
        return Array.from(groups.entries());
    }, [searchQuery]);

    const bodyJsonValidation = useMemo(() =>
    {
        if (method === 'GET' || method === 'DELETE' || bodyText.trim() === '')
        {
            return { valid: true, error: null as string | null };
        }

        try
        {
            JSON.parse(bodyText);
            return { valid: true, error: null as string | null };
        }
        catch (err)
        {
            return {
                valid: false,
                error: err instanceof Error ? err.message : 'Invalid JSON'
            };
        }
    }, [bodyText, method]);

    function selectPreset(ep: EndpointDefinition)
    {
        const nextPathVals = getDefaultPathValues(ep);
        const nextQueryVals = getDefaultQueryValues(ep);
        setSelectedEndpoint(ep);
        setMethod(ep.method);
        setPathValues(nextPathVals);
        setQueryValues(nextQueryVals);
        setRequestPath(buildPathWithParams(ep.path, nextPathVals, nextQueryVals));
        setBodyText(getDefaultBodyText(ep));
        setRequestError(null);
    }

    function updatePathParam(name: string, value: string)
    {
        const next = { ...pathValues, [name]: value };
        setPathValues(next);
        setRequestPath(buildPathWithParams(selectedEndpoint.path, next, queryValues));
    }

    function updateQueryParam(name: string, value: string)
    {
        const next = { ...queryValues, [name]: value };
        setQueryValues(next);
        setRequestPath(buildPathWithParams(selectedEndpoint.path, pathValues, next));
    }

    function addHeaderPair()
    {
        setCustomHeaders((prev) => [
            ...prev,
            { id: `${Date.now()}-${Math.random()}`, key: '', value: '' }
        ]);
    }

    function updateHeaderPair(id: string, field: 'key' | 'value', val: string)
    {
        setCustomHeaders((prev) =>
            prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
        );
    }

    function removeHeaderPair(id: string)
    {
        setCustomHeaders((prev) => prev.filter((item) => item.id !== id));
    }

    function formatBodyJson()
    {
        if (!bodyText.trim()) return;
        try
        {
            const parsed = JSON.parse(bodyText);
            setBodyText(JSON.stringify(parsed, null, 2));
        }
        catch
        {
            // keep raw text if invalid JSON
        }
    }

    const loadSnapshot = useCallback(async () =>
    {
        setSnapshotLoading(true);
        setSnapshotError(null);
        try
        {
            const [metaRes, usersRes, resourcesRes, periodsRes, requestsRes] = await Promise.all([
                executeHttpRequest({ baseUrl, method: 'GET', path: '/api/meta' }),
                executeHttpRequest({ baseUrl, method: 'GET', path: '/api/users' }),
                executeHttpRequest({ baseUrl, method: 'GET', path: '/api/resources' }),
                executeHttpRequest({ baseUrl, method: 'GET', path: '/api/scheduled-periods' }),
                executeHttpRequest({ baseUrl, method: 'GET', path: '/api/reservation-requests' })
            ]);

            setSnapshot({
                meta: (metaRes.parsedJson as SnapshotData['meta']) ?? undefined,
                users: Array.isArray(usersRes.parsedJson) ? usersRes.parsedJson : [],
                resources: Array.isArray(resourcesRes.parsedJson) ? resourcesRes.parsedJson : [],
                scheduledPeriods: Array.isArray(periodsRes.parsedJson)
                    ? periodsRes.parsedJson
                    : [],
                requests: Array.isArray(requestsRes.parsedJson) ? requestsRes.parsedJson : []
            });
        }
        catch (err)
        {
            setSnapshotError(err instanceof Error ? err.message : 'Failed to load snapshot.');
        }
        finally
        {
            setSnapshotLoading(false);
        }
    }, [baseUrl]);

    const handleSend = useCallback(async () =>
    {
        setSending(true);
        setRequestError(null);
        setCopied(false);

        const headerMap: Record<string, string> = {};
        for (const pair of customHeaders)
        {
            if (pair.key.trim())
            {
                headerMap[pair.key.trim()] = pair.value;
            }
        }

        const start = performance.now();

        try
        {
            const res = await executeHttpRequest({
                baseUrl,
                method,
                path: requestPath,
                headers: headerMap,
                body: bodyText
            });

            setResponse(res);
            setHistory((prev) => [
                {
                    id: `${Date.now()}-${Math.random()}`,
                    method,
                    path: requestPath,
                    baseUrl,
                    bodyText,
                    status: res.status,
                    ok: res.ok,
                    durationMs: res.durationMs,
                    timestamp: res.timestamp,
                    response: res
                },
                ...prev.slice(0, 29)
            ]);
        }
        catch (err)
        {
            const message = err instanceof Error ? err.message : 'Request failed.';
            const elapsed = Math.round(performance.now() - start);
            setRequestError(message);
            setResponse(null);
            setHistory((prev) => [
                {
                    id: `${Date.now()}-${Math.random()}`,
                    method,
                    path: requestPath,
                    baseUrl,
                    bodyText,
                    status: null,
                    ok: false,
                    durationMs: elapsed,
                    timestamp: new Date().toLocaleTimeString(),
                    error: message
                },
                ...prev.slice(0, 29)
            ]);
        }
        finally
        {
            setSending(false);
        }
    }, [baseUrl, bodyText, customHeaders, method, requestPath]);

    function replayHistoryEntry(entry: HistoryEntry)
    {
        setMethod(entry.method);
        setRequestPath(entry.path);
        setBodyText(entry.bodyText);
        setRequestError(entry.error ?? null);
        setResponse(entry.response ?? null);
    }

    async function copyResponse()
    {
        if (!response) return;
        const content =
            response.isJson && responseTab === 'pretty'
                ? JSON.stringify(response.parsedJson, null, 2)
                : response.rawBody;

        try
        {
            await navigator.clipboard.writeText(content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }
        catch
        {
            // ignore clipboard errors
        }
    }

    const formattedResponseBody = useMemo(() =>
    {
        if (!response) return '';
        if (response.rawBody.trim() === '') return '(empty response body)';
        if (responseTab === 'pretty' && response.isJson)
        {
            return JSON.stringify(response.parsedJson, null, 2);
        }
        return response.rawBody;
    }, [response, responseTab]);

    const showBodyEditor = method === 'POST' || method === 'PUT' || method === 'PATCH';

    return (
        <div className="tester-shell">
            <header className="tester-topbar">
                <div className="brand">
                    <span className="brand-mark" aria-hidden="true">⌘</span>
                    <div>
                        <span className="brand-title">
                            University Resources<span className="brand-accent">.api</span>
                        </span>
                        <span className="brand-sub">Interactive Endpoint Tester</span>
                    </div>
                </div>

                <div className="base-url-bar">
                    <label htmlFor="base-url-input" className="base-url-label">
                        BASE URL
                    </label>
                    <input
                        id="base-url-input"
                        type="url"
                        className="base-url-input"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder="http://127.0.0.1:3000"
                    />
                    <button
                        type="button"
                        className="btn btn-quiet"
                        onClick={() => setBaseUrl(DEFAULT_API_URL)}
                        title="Reset to VITE_API_URL"
                    >
                        Reset
                    </button>
                    <button
                        type="button"
                        className="btn btn-quiet"
                        onClick={() => void checkHealth(baseUrl)}
                    >
                        Ping /health
                    </button>
                    <div className={`health-pill health-${healthState.status}`}>
                        <span className="health-dot" aria-hidden="true" />
                        <span>
                            {healthState.status === 'checking'
                                ? 'Checking...'
                                : healthState.status === 'online'
                                  ? `Online${healthState.latencyMs !== undefined ? ` · ${healthState.latencyMs}ms` : ''}`
                                  : `Offline${healthState.detail ? ` · ${healthState.detail}` : ''}`}
                        </span>
                    </div>
                </div>
            </header>

            <div className="tester-workspace">
                <aside className="catalog-sidebar" aria-label="Endpoint catalog">
                    <div className="catalog-search-wrap">
                        <input
                            type="search"
                            className="catalog-search"
                            placeholder="Filter endpoints (e.g. reservation, room)..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <span className="catalog-count">{ENDPOINTS.length} routes</span>
                    </div>

                    <div className="catalog-groups">
                        {groupedEndpoints.length === 0 ? (
                            <p className="catalog-empty">No endpoints match "{searchQuery}".</p>
                        ) : (
                            groupedEndpoints.map(([group, items]) => (
                                <div key={group} className="catalog-group">
                                    <h3 className="catalog-group-title">{group}</h3>
                                    <div className="catalog-list">
                                        {items.map((ep) => {
                                            const active = ep.id === selectedEndpoint.id;
                                            return (
                                                <button
                                                    key={ep.id}
                                                    type="button"
                                                    className={`catalog-item ${active ? 'is-active' : ''}`}
                                                    onClick={() => selectPreset(ep)}
                                                >
                                                    <span className={`method-badge method-${ep.method}`}>
                                                        {ep.method}
                                                    </span>
                                                    <span className="catalog-item-meta">
                                                        <span className="catalog-item-title">
                                                            {ep.title}
                                                        </span>
                                                        <span className="catalog-item-path">
                                                            {ep.path}
                                                        </span>
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </aside>

                <main className="tester-main">
                    <section className="panel request-panel">
                        <div className="endpoint-header">
                            <div>
                                <div className="endpoint-eyebrow">
                                    {selectedEndpoint.group} · {selectedEndpoint.title}
                                </div>
                                <p className="endpoint-description">
                                    {selectedEndpoint.description}
                                </p>
                                {selectedEndpoint.dbNotes && (
                                    <p className="endpoint-db-note">{selectedEndpoint.dbNotes}</p>
                                )}
                            </div>
                        </div>

                        <form
                            className="request-bar"
                            onSubmit={(e) =>
                            {
                                e.preventDefault();
                                void handleSend();
                            }}
                        >
                            <select
                                aria-label="HTTP Method"
                                className={`method-select method-${method}`}
                                value={method}
                                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                            >
                                {HTTP_METHODS.map((m) => (
                                    <option key={m} value={m}>
                                        {m}
                                    </option>
                                ))}
                            </select>

                            <input
                                type="text"
                                aria-label="Request Path"
                                className="path-input"
                                value={requestPath}
                                onChange={(e) => setRequestPath(e.target.value)}
                                placeholder="/api/..."
                            />

                            <button
                                type="submit"
                                className="btn btn-primary send-button"
                                disabled={sending}
                            >
                                {sending ? 'Sending...' : 'Send Request'}
                            </button>
                        </form>

                        {(selectedEndpoint.pathParams?.length ||
                            selectedEndpoint.queryParams?.length) && (
                            <div className="params-grid">
                                {selectedEndpoint.pathParams &&
                                    selectedEndpoint.pathParams.length > 0 && (
                                        <div className="param-box">
                                            <h4>Path Parameters</h4>
                                            {selectedEndpoint.pathParams.map((param) => (
                                                <label key={param.name} className="param-row">
                                                    <span className="param-name">
                                                        :{param.name}
                                                        {param.required ? ' *' : ''}
                                                    </span>
                                                    <input
                                                        type="text"
                                                        className="param-input"
                                                        value={pathValues[param.name] ?? ''}
                                                        onChange={(e) =>
                                                            updatePathParam(
                                                                param.name,
                                                                e.target.value
                                                            )
                                                        }
                                                        placeholder={param.description}
                                                    />
                                                </label>
                                            ))}
                                        </div>
                                    )}

                                {selectedEndpoint.queryParams &&
                                    selectedEndpoint.queryParams.length > 0 && (
                                        <div className="param-box">
                                            <h4>Query Parameters</h4>
                                            {selectedEndpoint.queryParams.map((param) => (
                                                <label key={param.name} className="param-row">
                                                    <span className="param-name">
                                                        ?{param.name}
                                                        {param.required ? ' *' : ''}
                                                    </span>
                                                    {param.options ? (
                                                        <select
                                                            className="param-input"
                                                            value={queryValues[param.name] ?? ''}
                                                            onChange={(e) =>
                                                                updateQueryParam(
                                                                    param.name,
                                                                    e.target.value
                                                                )
                                                            }
                                                        >
                                                            <option value="">(any)</option>
                                                            {param.options.map((opt) => (
                                                                <option key={opt} value={opt}>
                                                                    {opt}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    ) : (
                                                        <input
                                                            type="text"
                                                            className="param-input"
                                                            value={queryValues[param.name] ?? ''}
                                                            onChange={(e) =>
                                                                updateQueryParam(
                                                                    param.name,
                                                                    e.target.value
                                                                )
                                                            }
                                                            placeholder={param.description}
                                                        />
                                                    )}
                                                </label>
                                            ))}
                                        </div>
                                    )}
                            </div>
                        )}

                        <div className="headers-section">
                            <button
                                type="button"
                                className="section-toggle"
                                onClick={() => setHeadersOpen((v) => !v)}
                            >
                                <span>
                                    Custom Headers ({customHeaders.filter((h) => h.key.trim()).length})
                                </span>
                                <span>{headersOpen ? 'Hide' : 'Show'}</span>
                            </button>

                            {headersOpen && (
                                <div className="headers-list">
                                    {customHeaders.map((pair) => (
                                        <div key={pair.id} className="header-row">
                                            <input
                                                type="text"
                                                className="param-input"
                                                placeholder="Header name"
                                                value={pair.key}
                                                onChange={(e) =>
                                                    updateHeaderPair(pair.id, 'key', e.target.value)
                                                }
                                            />
                                            <input
                                                type="text"
                                                className="param-input"
                                                placeholder="Header value"
                                                value={pair.value}
                                                onChange={(e) =>
                                                    updateHeaderPair(
                                                        pair.id,
                                                        'value',
                                                        e.target.value
                                                    )
                                                }
                                            />
                                            <button
                                                type="button"
                                                className="btn btn-quiet"
                                                onClick={() => removeHeaderPair(pair.id)}
                                            >
                                                ×
                                            </button>
                                        </div>
                                    ))}
                                    <button
                                        type="button"
                                        className="btn btn-quiet"
                                        onClick={addHeaderPair}
                                    >
                                        + Add Header
                                    </button>
                                </div>
                            )}
                        </div>

                        {showBodyEditor && (
                            <div className="body-section">
                                <div className="body-toolbar">
                                    <div className="body-title-group">
                                        <span>JSON Request Body</span>
                                        {!bodyJsonValidation.valid && (
                                            <span className="json-invalid-badge">
                                                Invalid JSON: {bodyJsonValidation.error}
                                            </span>
                                        )}
                                    </div>
                                    <div className="body-actions">
                                        <button
                                            type="button"
                                            className="btn btn-quiet"
                                            onClick={formatBodyJson}
                                        >
                                            Format
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-quiet"
                                            onClick={() =>
                                                setBodyText(getDefaultBodyText(selectedEndpoint))
                                            }
                                        >
                                            Reset Example
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-quiet"
                                            onClick={() => setBodyText('')}
                                        >
                                            Clear
                                        </button>
                                    </div>
                                </div>
                                <textarea
                                    className="body-editor"
                                    value={bodyText}
                                    onChange={(e) => setBodyText(e.target.value)}
                                    onKeyDown={(e) =>
                                    {
                                        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter')
                                        {
                                            e.preventDefault();
                                            void handleSend();
                                        }
                                    }}
                                    spellCheck={false}
                                    placeholder="{}"
                                />
                            </div>
                        )}
                    </section>

                    <section className="panel response-panel">
                        <div className="response-header">
                            <div className="response-meta">
                                <span className="panel-label">RESPONSE</span>
                                {response && (
                                    <>
                                        <span
                                            className={`status-pill ${getStatusClass(response.status)}`}
                                        >
                                            {response.status} {response.statusText}
                                        </span>
                                        <span className="meta-chip">{response.durationMs} ms</span>
                                        <span className="meta-chip">
                                            {formatBytes(response.sizeBytes)}
                                        </span>
                                        <span className="meta-chip">{response.timestamp}</span>
                                    </>
                                )}
                            </div>

                            {response && (
                                <div className="response-controls">
                                    <div className="tab-group">
                                        <button
                                            type="button"
                                            className={`tab-btn ${responseTab === 'pretty' ? 'is-active' : ''}`}
                                            onClick={() => setResponseTab('pretty')}
                                        >
                                            Pretty
                                        </button>
                                        <button
                                            type="button"
                                            className={`tab-btn ${responseTab === 'raw' ? 'is-active' : ''}`}
                                            onClick={() => setResponseTab('raw')}
                                        >
                                            Raw
                                        </button>
                                        <button
                                            type="button"
                                            className={`tab-btn ${responseTab === 'headers' ? 'is-active' : ''}`}
                                            onClick={() => setResponseTab('headers')}
                                        >
                                            Headers ({response.headers.length})
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-quiet"
                                        onClick={() => void copyResponse()}
                                    >
                                        {copied ? 'Copied' : 'Copy'}
                                    </button>
                                </div>
                            )}
                        </div>

                        {requestError ? (
                            <div className="response-error-box">{requestError}</div>
                        ) : !response ? (
                            <div className="response-empty">
                                Select an endpoint from the catalog and click{' '}
                                <strong>Send Request</strong> (or press <code>Ctrl+Enter</code> in
                                the JSON editor).
                            </div>
                        ) : responseTab === 'headers' ? (
                            <div className="headers-table-wrap">
                                <table className="headers-table">
                                    <thead>
                                        <tr>
                                            <th>Header</th>
                                            <th>Value</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {response.headers.map(([key, value]) => (
                                            <tr key={key}>
                                                <td>{key}</td>
                                                <td>{value}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <pre className="response-code">{formattedResponseBody}</pre>
                        )}
                    </section>

                    <section className="panel utility-panel">
                        <div className="utility-header">
                            <div className="tab-group">
                                <button
                                    type="button"
                                    className={`tab-btn ${utilityTab === 'history' ? 'is-active' : ''}`}
                                    onClick={() => setUtilityTab('history')}
                                >
                                    History ({history.length})
                                </button>
                                <button
                                    type="button"
                                    className={`tab-btn ${utilityTab === 'snapshot' ? 'is-active' : ''}`}
                                    onClick={() => setUtilityTab('snapshot')}
                                >
                                    Live DB Snapshot
                                </button>
                            </div>

                            {utilityTab === 'history' ? (
                                history.length > 0 && (
                                    <button
                                        type="button"
                                        className="btn btn-quiet"
                                        onClick={() => setHistory([])}
                                    >
                                        Clear History
                                    </button>
                                )
                            ) : (
                                <button
                                    type="button"
                                    className="btn btn-quiet"
                                    disabled={snapshotLoading}
                                    onClick={() => void loadSnapshot()}
                                >
                                    {snapshotLoading ? 'Loading...' : 'Refresh Snapshot'}
                                </button>
                            )}
                        </div>

                        {utilityTab === 'history' ? (
                            history.length === 0 ? (
                                <p className="utility-empty">
                                    Executed requests appear here so you can replay or compare
                                    responses.
                                </p>
                            ) : (
                                <div className="history-list">
                                    {history.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className="history-item"
                                            onClick={() => replayHistoryEntry(item)}
                                        >
                                            <span className={`method-badge method-${item.method}`}>
                                                {item.method}
                                            </span>
                                            <span className="history-path">{item.path}</span>
                                            <span
                                                className={`status-pill ${getStatusClass(item.status)}`}
                                            >
                                                {item.status ?? 'ERR'}
                                            </span>
                                            <span className="meta-chip">{item.durationMs}ms</span>
                                            <span className="meta-chip">{item.timestamp}</span>
                                        </button>
                                    ))}
                                </div>
                            )
                        ) : (
                            <div className="snapshot-content">
                                {snapshotError && (
                                    <div className="response-error-box">{snapshotError}</div>
                                )}
                                {!snapshot ? (
                                    <p className="utility-empty">
                                        Click <strong>Refresh Snapshot</strong> to load current
                                        table counts, users, resources, scheduled periods, and
                                        requests for quick ID reference.
                                    </p>
                                ) : (
                                    <div className="snapshot-grid">
                                        <div className="snapshot-card">
                                            <h4>Users ({snapshot.users?.length ?? 0})</h4>
                                            <ul>
                                                {(snapshot.users ?? []).slice(0, 12).map((u) => (
                                                    <li key={u.id}>
                                                        <code>#{u.id}</code> {u.name} (
                                                        <span>{u.role}</span>)
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                        <div className="snapshot-card">
                                            <h4>Resources ({snapshot.resources?.length ?? 0})</h4>
                                            <ul>
                                                {(snapshot.resources ?? []).slice(0, 12).map((r) => (
                                                    <li key={r.id}>
                                                        <code>#{r.id}</code> {r.name} (
                                                        <span>
                                                            {r.resource_type}
                                                            {r.capacity !== null
                                                                ? `, cap=${r.capacity}`
                                                                : ''}
                                                        </span>
                                                        )
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                        <div className="snapshot-card">
                                            <h4>
                                                Scheduled Periods (
                                                {snapshot.scheduledPeriods?.length ?? 0})
                                            </h4>
                                            <ul>
                                                {(snapshot.scheduledPeriods ?? [])
                                                    .slice(0, 12)
                                                    .map((sp) => (
                                                        <li key={sp.id}>
                                                            <code>#{sp.id}</code> {sp.period_date}{' '}
                                                            <span>
                                                                {sp.start_time.slice(0, 5)}–
                                                                {sp.end_time.slice(0, 5)}
                                                            </span>
                                                        </li>
                                                    ))}
                                            </ul>
                                        </div>
                                        <div className="snapshot-card">
                                            <h4>
                                                Requests ({snapshot.requests?.length ?? 0})
                                            </h4>
                                            <ul>
                                                {(snapshot.requests ?? []).slice(0, 12).map((rq) => (
                                                    <li key={rq.id}>
                                                        <code>#{rq.id}</code> requester #
                                                        {rq.requester_id} (<span>{rq.status}</span>)
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>
                </main>
            </div>
        </div>
    );
}
