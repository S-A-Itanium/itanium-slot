import { useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../context/AuthContext';

export function LoginPage()
{
    const { api, login, loginAsUser } = useAuth();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    // First-time setup if no accounts exist yet
    const [noUsers, setNoUsers] = useState(false);
    const [setupName, setSetupName] = useState('');
    const [setupEmail, setSetupEmail] = useState('');
    const [setupPassword, setSetupPassword] = useState('');
    const [setupBusy, setSetupBusy] = useState(false);

    useEffect(() =>
    {
        let cancelled = false;
        api.listUsers()
            .then((users) =>
            {
                if (!cancelled)
                {
                    setNoUsers(users.length === 0);
                }
            })
            .catch(() =>
            {
                // Ignore if unreachable at boot; login submission will surface message
            });
        return () =>
        {
            cancelled = true;
        };
    }, [api]);

    const handleSubmit = async (e: FormEvent) =>
    {
        e.preventDefault();
        setError(null);
        setSubmitting(true);
        try
        {
            await login(email, password);
        }
        catch (err)
        {
            setError(err instanceof Error ? err.message : 'Unable to sign in.');
        }
        finally
        {
            setSubmitting(false);
        }
    };

    const handleBootstrapAdmin = async (e: FormEvent) =>
    {
        e.preventDefault();
        setError(null);
        setSetupBusy(true);
        try
        {
            const created = await api.createUser({
                name: setupName.trim(),
                email: setupEmail.trim(),
                password: setupPassword,
                role: 'Administrator'
            });
            loginAsUser(created);
        }
        catch (err)
        {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Failed to create initial administrator.'
            );
        }
        finally
        {
            setSetupBusy(false);
        }
    };

    return (
        <div className="login-page">
            <div className="login-card">
                <div className="login-header">
                    <h1 className="login-title">Itanium Slot</h1>
                    <p className="login-subtitle">Login</p>
                </div>

                {error ? (
                    <div className="alert alert-error" style={{ marginBottom: 16 }}>
                        <span>{error}</span>
                    </div>
                ) : null}

                {noUsers ? (
                    <div className="card-raised">
                        <div style={{ fontWeight: 600, marginBottom: 4 }}>
                            Initial Setup
                        </div>
                        <p className="small muted" style={{ margin: '0 0 12px' }}>
                            No accounts have been created yet. Create the first
                            Administrator account to begin.
                        </p>
                        <form className="form-stack" onSubmit={handleBootstrapAdmin}>
                            <label className="field">
                                <span className="field-label">Admin Name</span>
                                <input
                                    className="input"
                                    type="text"
                                    required
                                    value={setupName}
                                    onChange={(e) => setSetupName(e.target.value)}
                                    placeholder="Ada Lovelace"
                                />
                            </label>
                            <label className="field">
                                <span className="field-label">Mail</span>
                                <input
                                    className="input"
                                    type="email"
                                    required
                                    value={setupEmail}
                                    onChange={(e) => setSetupEmail(e.target.value)}
                                    placeholder="admin@university.edu"
                                />
                            </label>
                            <label className="field">
                                <span className="field-label">Password</span>
                                <input
                                    className="input"
                                    type="password"
                                    minLength={4}
                                    required
                                    value={setupPassword}
                                    onChange={(e) => setSetupPassword(e.target.value)}
                                    placeholder="••••••••"
                                />
                            </label>
                            <button
                                type="submit"
                                className="btn btn-primary"
                                disabled={setupBusy}
                            >
                                {setupBusy ? 'Creating Admin...' : 'Create Administrator & Enter'}
                            </button>
                        </form>
                    </div>
                ) : (
                    <form className="form-stack" onSubmit={handleSubmit}>
                        <label className="field">
                            <span className="field-label">Mail</span>
                            <input
                                className="input"
                                type="email"
                                required
                                autoComplete="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="name@university.edu"
                            />
                        </label>

                        <label className="field">
                            <span className="field-label">Password</span>
                            <input
                                className="input"
                                type="password"
                                required
                                autoComplete="current-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                            />
                        </label>

                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={submitting}
                            style={{ marginTop: 4 }}
                        >
                            {submitting ? 'Signing in...' : 'Login'}
                        </button>
                    </form>
                )}
            </div>
        </div>
    );
}
