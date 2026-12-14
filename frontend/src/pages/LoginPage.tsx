import { useState, type FormEvent } from 'react';

import { useAuth } from '../context/AuthContext';

export function LoginPage()
{
    const { login, completeNewPassword } = useAuth();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    // Set when Cognito asks for a new password before the first sign-in
    const [session, setSession] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async (e: FormEvent) =>
    {
        e.preventDefault();
        setError(null);
        setSubmitting(true);
        try
        {
            if (session)
            {
                await completeNewPassword(email, newPassword, session);
            }
            else
            {
                setSession(await login(email, password));
            }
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

    return (
        <div className="login-page">
            <div className="login-card">
                <div className="login-header">
                    <h1 className="login-title">Itanium Slot</h1>
                    <p className="login-subtitle">
                        {session ? 'Choose your own password to continue' : 'Login'}
                    </p>
                </div>

                {error ? (
                    <div className="alert alert-error" style={{ marginBottom: 16 }}>
                        <span>{error}</span>
                    </div>
                ) : null}

                <form className="form-stack" onSubmit={handleSubmit}>
                    {session ? (
                        <label className="field">
                            <span className="field-label">New password</span>
                            <input
                                className="input"
                                type="password"
                                required
                                minLength={8}
                                autoComplete="new-password"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                            />
                        </label>
                    ) : (
                        <>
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
                                />
                            </label>
                        </>
                    )}

                    <button type="submit" className="btn btn-primary" disabled={submitting} style={{ marginTop: 4 }}>
                        {submitting ? 'Signing in...' : session ? 'Save and continue' : 'Login'}
                    </button>
                </form>
            </div>
        </div>
    );
}
