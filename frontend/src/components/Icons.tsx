import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function BaseIcon({ size = 18, children, ...rest }: IconProps)
{
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            {...rest}
        >
            {children}
        </svg>
    );
}

export function UserIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20c1.8-3.6 4.7-5.5 8-5.5s6.2 1.9 8 5.5" />
        </BaseIcon>
    );
}

export function UsersIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </BaseIcon>
    );
}

export function CalendarIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
        </BaseIcon>
    );
}

export function LayersIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polygon points="12 2 2 7 12 12 22 7 12 2" />
            <polyline points="2 17 12 22 22 17" />
            <polyline points="2 12 12 17 22 12" />
        </BaseIcon>
    );
}

export function InboxIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
            <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </BaseIcon>
    );
}

export function ClockIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
        </BaseIcon>
    );
}

export function PlusIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
        </BaseIcon>
    );
}

export function MenuIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
        </BaseIcon>
    );
}

export function ArrowLeftIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
        </BaseIcon>
    );
}

export function ChevronDownIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="6 9 12 15 18 9" />
        </BaseIcon>
    );
}

export function ChevronRightIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="9 18 15 12 9 6" />
        </BaseIcon>
    );
}

export function EditIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
        </BaseIcon>
    );
}

export function TrashIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        </BaseIcon>
    );
}

export function CheckIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="20 6 9 17 4 12" />
        </BaseIcon>
    );
}

export function XIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
        </BaseIcon>
    );
}

export function LogOutIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
        </BaseIcon>
    );
}

export function TerminalIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="4 17 10 11 4 5" />
            <line x1="12" y1="19" x2="20" y2="19" />
        </BaseIcon>
    );
}

export function RefreshIcon(props: IconProps)
{
    return (
        <BaseIcon {...props}>
            <polyline points="23 4 23 10 17 10" />
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </BaseIcon>
    );
}
