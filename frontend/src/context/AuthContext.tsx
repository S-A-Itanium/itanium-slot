import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode
} from 'react';

import {
    ApiError,
    createApiClient,
    DEFAULT_API_URL,
    type ApiClient
} from '../services/apiClient';
import { chooseNewPassword, SESSION_EXPIRED, signIn, signOut } from '../services/cognito';
import { useRealtime } from './RealtimeContext';
import type { PermissionMatrixRow, User } from '../types/domain';

const STORAGE_USER_KEY = 'itanium-slot:user';

type AuthContextValue = {
    user: User | null;
    api: ApiClient;
    permissionMatrix: PermissionMatrixRow[];
    openRequestCount: number;
    initializing: boolean;
    login: (email: string, password: string) => Promise<string | null>;
    completeNewPassword: (email: string, password: string, session: string) => Promise<void>;
    logout: () => void;
    refreshUser: () => Promise<void>;
    refreshOpenRequestsCount: () => Promise<void>;
    refreshPermissionMatrix: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredUser(): User | null
{
    try
    {
        const raw = localStorage.getItem(STORAGE_USER_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as User;
        if (parsed && typeof parsed.id === 'number' && typeof parsed.role === 'string')
        {
            return parsed;
        }
        return null;
    }
    catch
    {
        return null;
    }
}

function saveStoredUser(user: User | null)
{
    try
    {
        if (user)
        {
            localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
        }
        else
        {
            localStorage.removeItem(STORAGE_USER_KEY);
        }
    }
    catch
    {
        // Ignore storage errors
    }
}

export function AuthProvider({ children }: { children: ReactNode })
{
    const { subscribe } = useRealtime();
    const [user, setUser] = useState<User | null>(loadStoredUser);
    const [permissionMatrix, setPermissionMatrix] = useState<PermissionMatrixRow[]>([]);
    const [openRequestCount, setOpenRequestCount] = useState<number>(0);
    const [initializing, setInitializing] = useState<boolean>(true);

    const api = useMemo(() => createApiClient(DEFAULT_API_URL), []);

    const refreshPermissionMatrix = useCallback(async () =>
    {
        try
        {
            const rows = await api.getPermissionMatrix();
            setPermissionMatrix(rows);
        }
        catch
        {
            // Ignore transient fetch errors
        }
    }, [api]);

    const refreshOpenRequestsCount = useCallback(async () =>
    {
        if (!user || (user.role !== 'Secretary' && user.role !== 'Administrator'))
        {
            setOpenRequestCount(0);
            return;
        }
        try
        {
            const open = await api.listReservationRequests({ status: 'Open' });
            setOpenRequestCount(open.length);
        }
        catch
        {
            // Ignore transient fetch errors
        }
    }, [api, user]);

    const refreshUser = useCallback(async () =>
    {
        if (!user) return;
        try
        {
            const fresh = await api.getUser(user.id);
            setUser(fresh);
            saveStoredUser(fresh);
        }
        catch (err)
        {
            if (err instanceof ApiError && err.status === 404)
            {
                setUser(null);
                saveStoredUser(null);
            }
        }
    }, [api, user]);

    useEffect(() =>
    {
        let cancelled = false;

        async function bootstrap()
        {
            setInitializing(true);
            if (user)
            {
                try
                {
                    const fresh = await api.getMe();
                    if (!cancelled)
                    {
                        setUser(fresh);
                        saveStoredUser(fresh);
                    }
                }
                catch (err)
                {
                    if (!cancelled && err instanceof ApiError && [401, 403].includes(err.status))
                    {
                        setUser(null);
                        saveStoredUser(null);
                    }
                }
            }
            if (!cancelled)
            {
                setInitializing(false);
            }
        }

        void bootstrap();

        return () =>
        {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [api]);

    // The matrix needs a signed-in user
    useEffect(() =>
    {
        if (user) void refreshPermissionMatrix();
    }, [user?.id, refreshPermissionMatrix]);

    useEffect(() =>
    {
        void refreshOpenRequestsCount();
    }, [refreshOpenRequestsCount]);

    useEffect(() =>
    {
        return subscribe(['requests:changed', 'users:changed'], (msg) =>
        {
            if (msg.type === 'requests:changed')
            {
                void refreshOpenRequestsCount();
            }
            if (msg.type === 'users:changed' && user && msg.userId === user.id)
            {
                void refreshUser();
            }
        });
    }, [subscribe, refreshOpenRequestsCount, refreshUser, user]);

    const loadMe = useCallback(async () =>
    {
        try
        {
            const me = await api.getMe();
            setUser(me);
            saveStoredUser(me);
        }
        catch (err)
        {
            signOut();
            throw err;
        }
    }, [api]);

    const login = useCallback(
        async (email: string, password: string) =>
        {
            if (!email.trim() || !password)
            {
                throw new Error('Please enter both email and password.');
            }
            const session = await signIn(email.trim(), password);
            if (!session) await loadMe();
            return session;
        },
        [loadMe]
    );

    const completeNewPassword = useCallback(
        async (email: string, password: string, session: string) =>
        {
            await chooseNewPassword(email.trim(), password, session);
            await loadMe();
        },
        [loadMe]
    );

    const logout = useCallback(() =>
    {
        signOut();
        setUser(null);
        setOpenRequestCount(0);
        saveStoredUser(null);
    }, []);

    useEffect(() =>
    {
        window.addEventListener(SESSION_EXPIRED, logout);
        return () => window.removeEventListener(SESSION_EXPIRED, logout);
    }, [logout]);

    return (
        <AuthContext.Provider
            value={{
                user,
                api,
                permissionMatrix,
                openRequestCount,
                initializing,
                login,
                completeNewPassword,
                logout,
                refreshUser,
                refreshOpenRequestsCount,
                refreshPermissionMatrix
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth()
{
    const ctx = useContext(AuthContext);
    if (!ctx)
    {
        throw new Error('useAuth must be used inside AuthProvider');
    }
    return ctx;
}
