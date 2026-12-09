import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E5E2DC] bg-white p-6 shadow-lg dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                destructive
                  ? 'bg-[#E07A5F]/15 text-[#9C3B22] dark:text-[#E07A5F]'
                  : 'bg-[#D4A373]/15 text-[#7A4E21] dark:text-[#D4A373]'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3
              id="confirm-dialog-title"
              className="text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg p-1.5 text-[#64615A] hover:bg-[#F6F5F2] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#64615A] dark:text-[#A3A199]">
          {description}
        </p>

        {details && details.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] p-3 text-xs text-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]">
            {details.map((item, index) => (
              <li key={index} className="font-mono">
                {item}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-sm font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] disabled:opacity-50 dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${
              destructive
                ? 'bg-[#E07A5F] text-white hover:bg-[#cc684e]'
                : 'bg-[#1C1B18] text-[#F6F5F2] hover:bg-[#33312C] dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]'
            }`}
          >
            {loading ? 'Procesando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
