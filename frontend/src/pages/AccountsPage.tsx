import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import {
    ArrowLeftIcon,
    EditIcon,
    PlusIcon,
    RefreshIcon,
    TrashIcon,
    UserIcon
} from '../components/Icons';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useTimezone } from '../context/TimezoneContext';
import {
    ROLE_PLURAL_LABELS,
    USER_ROLES,
    type User,
    type UserRole
} from '../types/domain';
import { TIMEZONE_OPTIONS } from '../utils/timezone';

type FormMode =
    | { kind: 'list' }
    | { kind: 'create' }
    | { kind: 'edit'; user: User };

export function AccountsPage()
{
    const { api, user: currentUser, refreshUser } = useAuth();
    const { subscribe } = useRealtime();
    const { timezone, setTimezone } = useTimezone();

    const isSecretary = currentUser?.role === 'Secretary';
    const isAdmin = currentUser?.role === 'Administrator';
    const managedRoles: readonly UserRole[] = isSecretary
        ? ['Educator', 'Student']
        : USER_ROLES;

    const [users, setUsers] = useState<User[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState<UserRole | 'ALL'>('ALL');

    const [mode, setMode] = useState<FormMode>({ kind: 'list' });
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState<UserRole>('Student');
    const [saving, setSaving] = useState(false);

    const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
    const [deleting, setDeleting] = useState(false);

    const loadUsers = useCallback(async () =>
    {
        setLoading(true);
        setError(null);
        try
        {
            const list = await api.listUsers();
            setUsers(
                isSecretary
                    ? list.filter((u) => u.role === 'Educator' || u.role === 'Student')
                    : list
            );
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to load accounts.');
        }
        finally
        {
            setLoading(false);
        }
    }, [api, isSecretary]);

    useEffect(() =>
    {
        void loadUsers();
    }, [loadUsers]);

    useEffect(() =>
    {
        return subscribe(['users:changed'], () =>
        {
            void loadUsers();
        });
    }, [subscribe, loadUsers]);

    const openCreate = () =>
    {
        setName('');
        setEmail('');
        setPassword('');
        setRole('Student');
        setError(null);
        setMode({ kind: 'create' });
    };

    const openEdit = (target: User) =>
    {
        setName(target.name);
        setEmail(target.email);
        setPassword('');
        setRole(target.role);
        setError(null);
        setMode({ kind: 'edit', user: target });
    };

    const handleSave = async (e: FormEvent) =>
    {
        e.preventDefault();
        setError(null);
        setSaving(true);

        try
        {
            if (mode.kind === 'create')
            {
                const created = await api.createUser({
                    name: name.trim(),
                    email: email.trim(),
                    password,
                    role
                });
                setFeedback(`Account "${created.name}" created.`);
                setMode({ kind: 'list' });
                await loadUsers();
            }
            else if (mode.kind === 'edit')
            {
                const payload: {
                    name?: string;
                    email?: string;
                    password?: string;
                    role?: UserRole;
                } = {
                    name: name.trim(),
                    email: email.trim(),
                    role
                };
                if (password.trim().length > 0)
                {
                    payload.password = password;
                }

                const updated = await api.updateUser(mode.user.id, payload);
                setFeedback(`Account "${updated.name}" updated.`);
                if (currentUser && updated.id === currentUser.id)
                {
                    await refreshUser();
                }
                setMode({ kind: 'list' });
                await loadUsers();
            }
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Failed to save account.');
        }
        finally
        {
            setSaving(false);
        }
    };

    const handleDelete = async () =>
    {
        if (!deleteTarget) return;
        setDeleting(true);
        setError(null);
        try
        {
            await api.deleteUser(deleteTarget.id);
            setFeedback(`Account "${deleteTarget.name}" deleted.`);
            setDeleteTarget(null);
            await loadUsers();
        }
        catch (err)
        {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Failed to delete account. It may have linked reservations or requests.'
            );
            setDeleteTarget(null);
        }
        finally
        {
            setDeleting(false);
        }
    };

    const filteredUsers = useMemo(() =>
    {
        const q = search.trim().toLowerCase();
        return users.filter((u) =>
        {
            if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
            if (!q) return true;
            return (
                u.name.toLowerCase().includes(q) ||
                u.email.toLowerCase().includes(q) ||
                u.role.toLowerCase().includes(q)
            );
        });
    }, [users, search, roleFilter]);

    const grouped = useMemo(() =>
    {
        return managedRoles.map((r) => ({
            role: r,
            label: ROLE_PLURAL_LABELS[r],
            items: filteredUsers.filter((u) => u.role === r)
        })).filter((g) => roleFilter === 'ALL' || g.role === roleFilter);
    }, [filteredUsers, roleFilter, managedRoles]);

    if (mode.kind !== 'list')
    {
        const isCreate = mode.kind === 'create';
        return (
            <div>
                <div className="page-header">
                    <div>
                        <h2 className="page-title">
                            {isCreate ? 'Create Account' : 'Modify Account'}
                        </h2>
                        <p className="page-subtitle">
                            {isCreate
                                ? 'Register a new user and assign their university role.'
                                : `Editing ${mode.user.name} (${mode.user.email})`}
                        </p>
                    </div>
                    <button
                        type="button"
                        className="btn"
                        onClick={() =>
                        {
                            setError(null);
                            setMode({ kind: 'list' });
                        }}
                    >
                        <ArrowLeftIcon size={16} />
                        <span>Back to Accounts</span>
                    </button>
                </div>

                {error ? (
                    <div className="alert alert-error" style={{ marginBottom: 16 }}>
                        <span>{error}</span>
                    </div>
                ) : null}

                <div className="card" style={{ maxWidth: 560 }}>
                    <form className="form-stack" onSubmit={handleSave}>
                        <label className="field">
                            <span className="field-label">Name</span>
                            <input
                                className="input"
                                type="text"
                                required
                                maxLength={200}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Full name"
                            />
                        </label>

                        <label className="field">
                            <span className="field-label">Mail</span>
                            <input
                                className="input"
                                type="email"
                                required
                                maxLength={320}
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="name@university.edu"
                            />
                        </label>

                        <label className="field">
                            <span className="field-label">
                                {isCreate
                                    ? 'Temporary password'
                                    : 'New temporary password (leave blank to keep current)'}
                            </span>
                            <input
                                className="input"
                                type="password"
                                required={isCreate}
                                minLength={8}
                                maxLength={200}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder={isCreate ? 'Minimum 8 characters' : '••••••••'}
                            />
                            {isCreate && password.length > 0 && password.length < 8 ? (
                                <span className="field-hint field-hint-error">
                                    At least 8 characters required ({password.length}/8)
                                </span>
                            ) : null}
                        </label>

                        <label className="field">
                            <span className="field-label">Role</span>
                            <select
                                className="select"
                                value={role}
                                onChange={(e) => setRole(e.target.value as UserRole)}
                            >
                                {managedRoles.map((r) => (
                                    <option key={r} value={r}>
                                        {r}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <div className="row-between" style={{ marginTop: 8 }}>
                            <button
                                type="button"
                                className="btn"
                                onClick={() => setMode({ kind: 'list' })}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="btn btn-primary"
                                disabled={saving}
                            >
                                {saving
                                    ? 'Saving...'
                                    : isCreate
                                      ? 'Create Account'
                                      : 'Save Changes'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h2 className="page-title">Accounts</h2>
                    <p className="page-subtitle">
                        {isSecretary
                            ? 'Manage educator and student accounts.'
                            : 'Manage university users across Administrator, Secretary, Educator, and Student roles.'}
                    </p>
                </div>
                <div className="toolbar">
                    <button
                        type="button"
                        className="btn"
                        onClick={() => void loadUsers()}
                        disabled={loading}
                    >
                        <RefreshIcon size={15} />
                        <span>Refresh</span>
                    </button>
                    <button type="button" className="btn btn-primary" onClick={openCreate}>
                        <PlusIcon size={16} />
                        <span>Create Account</span>
                    </button>
                </div>
            </div>

            {isAdmin ? (
                <div className="card" style={{ marginBottom: 20 }}>
                    <div className="row-between" style={{ alignItems: 'center' }}>
                        <div>
                            <strong className="small">Display Timezone</strong>
                            <p className="small muted" style={{ margin: '2px 0 0' }}>
                                All dates and times across the application will be shown in this timezone.
                            </p>
                        </div>
                        <select
                            className="select"
                            style={{ width: 'auto', minWidth: 220, padding: '6px 10px' }}
                            value={timezone}
                            onChange={(e) => setTimezone(e.target.value)}
                        >
                            {TIMEZONE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            ) : null}

            {feedback ? (
                <div className="alert alert-success" style={{ marginBottom: 14 }}>
                    <span>{feedback}</span>
                    <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setFeedback(null)}
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            {error ? (
                <div className="alert alert-error" style={{ marginBottom: 14 }}>
                    <span>{error}</span>
                    <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setError(null)}
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            <div className="row-between" style={{ marginBottom: 20 }}>
                <div className="tabs">
                    <button
                        type="button"
                        className={`tab-btn${roleFilter === 'ALL' ? ' active' : ''}`}
                        onClick={() => setRoleFilter('ALL')}
                    >
                        All ({users.length})
                    </button>
                    {managedRoles.map((r) => (
                        <button
                            key={r}
                            type="button"
                            className={`tab-btn${roleFilter === r ? ' active' : ''}`}
                            onClick={() => setRoleFilter(r)}
                        >
                            {ROLE_PLURAL_LABELS[r]} (
                            {users.filter((u) => u.role === r).length})
                        </button>
                    ))}
                </div>

                <input
                    className="input"
                    style={{ maxWidth: 260 }}
                    type="search"
                    placeholder="Search name or email..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>

            {loading ? (
                <div className="card muted">Loading accounts...</div>
            ) : (
                grouped.map((group) => (
                    <section key={group.role} className="section-block">
                        <div className="section-header-line">
                            <span className="section-title-row">
                                {group.label}
                                <span className="badge">{group.items.length}</span>
                            </span>
                        </div>

                        {group.items.length === 0 ? (
                            <div className="small muted" style={{ padding: '8px 2px' }}>
                                No {group.label.toLowerCase()} match your filter.
                            </div>
                        ) : (
                            <div className="list-stack">
                                {group.items.map((account) => {
                                    const isSelf = currentUser?.id === account.id;
                                    return (
                                        <div
                                            key={account.id}
                                            className="card row-between"
                                            style={{ padding: '12px 14px' }}
                                        >
                                            <div className="row-gap">
                                                <div className="user-avatar">
                                                    <UserIcon size={15} />
                                                </div>
                                                <div>
                                                    <div
                                                        className="row-gap"
                                                        style={{ fontWeight: 600 }}
                                                    >
                                                        <span>{account.name}</span>
                                                        {isSelf ? (
                                                            <span className="badge badge-info">
                                                                You
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                    <div className="small muted">
                                                        {account.email}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="row-gap">
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => openEdit(account)}
                                                >
                                                    <EditIcon size={14} />
                                                    <span>Edit</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-danger btn-sm"
                                                    disabled={isSelf}
                                                    title={
                                                        isSelf
                                                            ? 'Cannot delete your own active session'
                                                            : 'Delete account'
                                                    }
                                                    onClick={() => setDeleteTarget(account)}
                                                >
                                                    <TrashIcon size={14} />
                                                    <span>Remove</span>
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                ))
            )}

            <button
                type="button"
                className="fab-btn"
                onClick={openCreate}
                title="Create Account"
                aria-label="Create Account"
            >
                <PlusIcon size={22} />
            </button>

            <ConfirmDialog
                open={deleteTarget !== null}
                title="Delete Account"
                message={
                    deleteTarget
                        ? `Are you sure you want to remove "${deleteTarget.name}" (${deleteTarget.email})?`
                        : ''
                }
                confirmLabel="Delete Account"
                loading={deleting}
                onConfirm={() => void handleDelete()}
                onCancel={() => setDeleteTarget(null)}
            />
        </div>
    );
}
