import { useEffect, useState } from 'react';

import { AppShell, type NavSection } from './components/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { TimezoneProvider } from './context/TimezoneContext';
import { AccountsPage } from './pages/AccountsPage';
import { LoginPage } from './pages/LoginPage';
import { RequestsPage } from './pages/RequestsPage';
import { ReservationsPage } from './pages/ReservationsPage';
import { ResourcesPage } from './pages/ResourcesPage';
import { SchedulingPage } from './pages/SchedulingPage';

function AppRouter()
{
    const { user, initializing } = useAuth();
    const [section, setSection] = useState<NavSection>('reservations');

    useEffect(() =>
    {
        if (!user) return;
        if (section === 'accounts' &&
            user.role !== 'Administrator' &&
            user.role !== 'Secretary')
        {
            setSection('reservations');
        }
        else if (
            section === 'requests' &&
            user.role !== 'Secretary' &&
            user.role !== 'Administrator'
        )
        {
            setSection('reservations');
        }
        else if (
            section === 'scheduling' &&
            user.role !== 'Administrator' &&
            user.role !== 'Secretary'
        )
        {
            setSection('reservations');
        }
    }, [user, section]);

    if (initializing)
    {
        return (
            <div className="login-page">
                <div className="login-card" style={{ textAlign: 'center' }}>
                    <h1 className="login-title">Itanium Slot</h1>
                    <p className="login-subtitle">Loading...</p>
                </div>
            </div>
        );
    }

    if (!user)
    {
        return <LoginPage />;
    }

    return (
        <AppShell activeSection={section} onNavigate={setSection}>
            {section === 'reservations' ? <ReservationsPage /> : null}
            {section === 'resources' ? <ResourcesPage /> : null}
            {section === 'requests' ? <RequestsPage /> : null}
            {section === 'accounts' ? <AccountsPage /> : null}
            {section === 'scheduling' ? <SchedulingPage /> : null}
        </AppShell>
    );
}

export default function App()
{
    return (
        <RealtimeProvider>
            <AuthProvider>
                <TimezoneProvider>
                    <AppRouter />
                </TimezoneProvider>
            </AuthProvider>
        </RealtimeProvider>
    );
}
