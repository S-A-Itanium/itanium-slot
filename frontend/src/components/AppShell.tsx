import { useState, type ReactNode } from 'react';

import { ConfirmDialog } from './ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import {
    CalendarIcon,
    ClockIcon,
    InboxIcon,
    LayersIcon,
    LogOutIcon,
    MenuIcon,
    UserIcon,
    UsersIcon,
    XIcon
} from './Icons';

export type NavSection =
    | 'reservations'
    | 'resources'
    | 'requests'
    | 'accounts'
    | 'scheduling';

type AppShellProps = {
    activeSection: NavSection;
    onNavigate: (section: NavSection) => void;
    children: ReactNode;
};

export function AppShell({
    activeSection,
    onNavigate,
    children
}: AppShellProps)
{
    const { user, openRequestCount, logout } = useAuth();
    const { connected, serverDate, serverTimeStr } = useRealtime();
    const [menuOpen, setMenuOpen] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
    const [confirmLogout, setConfirmLogout] = useState(false);

    if (!user) return null;

    const navItems: Array<{
        id: NavSection;
        label: string;
        icon: ReactNode;
        badge?: number;
    }> = [
        {
            id: 'reservations',
            label: 'Reservations',
            icon: <CalendarIcon size={17} />
        },
        {
            id: 'resources',
            label: 'Resources',
            icon: <LayersIcon size={17} />
        }
    ];

    if (user.role === 'Secretary' || user.role === 'Administrator')
    {
        navItems.push({
            id: 'requests',
            label: 'Requests',
            icon: <InboxIcon size={17} />,
            badge: openRequestCount > 0 ? openRequestCount : undefined
        });
    }

    if (user.role === 'Secretary' || user.role === 'Administrator')
    {
        navItems.push({
            id: 'accounts',
            label: 'Accounts',
            icon: <UsersIcon size={17} />
        });
        navItems.push({
            id: 'scheduling',
            label: 'Class Periods',
            icon: <ClockIcon size={17} />
        });
    }

    const handleSelectNav = (id: NavSection) =>
    {
        onNavigate(id);
        setMobileDrawerOpen(false);
        setMenuOpen(false);
    };

    return (
        <div className="app-layout">
            <aside className={`sidebar${mobileDrawerOpen ? ' open' : ''}`}>
                <div className="sidebar-header">
                    <div>
                        <h1 className="brand-title">Itanium Slot</h1>
                        <div className="brand-sub">University Resources</div>
                        <div
                            className="row-gap"
                            style={{ marginTop: 6, fontSize: '0.72rem' }}
                        >
                            <span
                                style={{
                                    width: 7,
                                    height: 7,
                                    background: connected
                                        ? 'var(--success)'
                                        : 'var(--warning)',
                                    display: 'inline-block'
                                }}
                            />
                            <span className="muted">
                                {connected ? 'Live' : 'Syncing'}, {serverDate}{' '}
                                {serverTimeStr.slice(0, 5)}
                            </span>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="btn btn-ghost btn-icon mobile-only"
                        style={{ display: mobileDrawerOpen ? 'inline-flex' : 'none' }}
                        onClick={() => setMobileDrawerOpen(false)}
                        aria-label="Close navigation"
                    >
                        <XIcon size={18} />
                    </button>
                </div>

                <nav className="sidebar-nav" aria-label="Main navigation">
                    {navItems.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            className={`nav-item${activeSection === item.id ? ' active' : ''}`}
                            onClick={() => handleSelectNav(item.id)}
                        >
                            <span className="nav-item-left">
                                {item.icon}
                                <span>{item.label}</span>
                            </span>
                            {item.badge !== undefined ? (
                                <span className="nav-badge">{item.badge}</span>
                            ) : null}
                        </button>
                    ))}
                </nav>

                <div className="sidebar-footer">
                    {menuOpen ? (
                        <div className="user-menu-popover">
                            <div
                                className="small muted"
                                style={{
                                    padding: '6px 10px',
                                    borderBottom: '1px solid var(--surface-border)',
                                    marginBottom: 4
                                }}
                            >
                                <div>{user.email}</div>
                            </div>
                            <button
                                type="button"
                                className="menu-action danger"
                                onClick={() =>
                                {
                                    setMenuOpen(false);
                                    setConfirmLogout(true);
                                }}
                            >
                                <LogOutIcon size={15} />
                                <span>Log out</span>
                            </button>
                        </div>
                    ) : null}

                    <div className="user-pill">
                        <div className="user-pill-info">
                            <div className="user-avatar">
                                <UserIcon size={16} />
                            </div>
                            <div className="user-meta">
                                <div className="user-name">{user.name}</div>
                                <div className="user-role">{user.role}</div>
                            </div>
                        </div>
                        <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            onClick={() => setMenuOpen((prev) => !prev)}
                            aria-label="Account menu"
                            title="Account menu"
                        >
                            <MenuIcon size={17} />
                        </button>
                    </div>
                </div>
            </aside>

            <div className="main-area">
                <header className="mobile-topbar">
                    <button
                        type="button"
                        className="btn btn-icon"
                        onClick={() => setMobileDrawerOpen(true)}
                        aria-label="Open navigation"
                    >
                        <MenuIcon size={18} />
                    </button>
                    <strong style={{ fontSize: '1rem' }}>Itanium Slot</strong>
                    <span className="badge">{user.role}</span>
                </header>

                <main className="page-container">{children}</main>
            </div>

            <ConfirmDialog
                open={confirmLogout}
                title="Log out"
                message="Are you sure you want to log out of Itanium Slot?"
                confirmLabel="Log out"
                danger={false}
                onConfirm={() =>
                {
                    setConfirmLogout(false);
                    logout();
                }}
                onCancel={() => setConfirmLogout(false)}
            />
        </div>
    );
}
