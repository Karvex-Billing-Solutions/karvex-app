import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';
import { inputClass } from './Field';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'neutral';
  input?: { label: string; placeholder?: string; value: string; onChange: (v: string) => void };
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  input,
  confirmDisabled,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      size="sm"
      onClose={onCancel}
      footer={
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="btn btn-secondary">{cancelLabel}</button>
          <button
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
          >
            {confirmLabel}
          </button>
        </div>
      }
    >
      <div className="flex items-start gap-3">
        <span className={`h-8 w-8 shrink-0 rounded-md flex items-center justify-center ${tone === 'danger' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
          <AlertTriangle className="h-5 w-5" />
        </span>
        <p className="text-sm text-slate-700 pt-1">{message}</p>
      </div>
      {input && (
        <label className="block mt-4">
          <span className="block text-xs font-medium text-slate-600 mb-1">{input.label}</span>
          <input
            className={inputClass}
            value={input.value}
            maxLength={200}
            placeholder={input.placeholder}
            autoFocus
            onChange={(e) => input.onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !confirmDisabled) onConfirm(); }}
          />
        </label>
      )}
    </Modal>
  );
}
