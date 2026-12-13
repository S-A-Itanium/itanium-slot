import { useEffect, type ReactNode } from 'react';
import { XIcon } from './Icons';

type ModalProps = {
    open: boolean;
    title: string;
    onClose: () => void;
    wide?: boolean;
    children: ReactNode;
    footer?: ReactNode;
};

export function Modal({ open, title, onClose, wide, children, footer }: ModalProps)
{
    useEffect(() =>
    {
        if (!open) return;
        const onKey = (e: KeyboardEvent) =>
        {
            if (e.key === 'Escape')
            {
                onClose();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            onMouseDown={(e) =>
            {
                if (e.target === e.currentTarget)
                {
                    onClose();
                }
            }}
        >
            <div className={`modal-panel${wide ? ' wide' : ''}`}>
                <div className="modal-header">
                    <h2 className="modal-title">{title}</h2>
                    <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={onClose}
                        aria-label="Close modal"
                    >
                        <XIcon size={18} />
                    </button>
                </div>
                <div>{children}</div>
                {footer ? <div className="modal-footer">{footer}</div> : null}
            </div>
        </div>
    );
}
