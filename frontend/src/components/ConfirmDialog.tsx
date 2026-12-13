import { Modal } from './Modal';

type ConfirmDialogProps = {
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    loading?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
};

export function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel = 'Confirm',
    danger = true,
    loading = false,
    onConfirm,
    onCancel
}: ConfirmDialogProps)
{
    return (
        <Modal
            open={open}
            title={title}
            onClose={onCancel}
            footer={
                <>
                    <button type="button" className="btn" onClick={onCancel} disabled={loading}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
                        onClick={onConfirm}
                        disabled={loading}
                    >
                        {loading ? 'Processing...' : confirmLabel}
                    </button>
                </>
            }
        >
            <p style={{ margin: 0, lineHeight: 1.5, color: 'var(--text-muted)' }}>{message}</p>
        </Modal>
    );
}
