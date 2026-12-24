import React, { useState } from 'react';
import { Undo2, X } from 'lucide-react';
import type { InspectionRecord } from '../types/inventory';

interface ReturnAssignmentModalProps {
  open: boolean;
  records: InspectionRecord[];
  loading?: boolean;
  onConfirm: (motivo: string) => void;
  onCancel: () => void;
}

const MOTIVE_SUGGESTIONS = [
  'Barco incorrecto',
  'Cambio de silo o bodega',
  'Error de turno',
  'Pendiente de verificación',
];

export const ReturnAssignmentModal: React.FC<ReturnAssignmentModalProps> = ({
  open,
  records,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const [motivo, setMotivo] = useState('');

  if (!open || records.length === 0) return null;

  const isSingle = records.length === 1;
  const previewList = records.slice(0, 4);
  const remaining = records.length - previewList.length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(motivo.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-assignment-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-lg dark:border-[#1F2937] dark:bg-[#111827]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B]">
              <Undo2 className="h-5 w-5" />
            </div>
            <h3
              id="return-assignment-title"
              className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {isSingle
                ? 'Regresar asignación'
                : `Regresar ${records.length} asignaciones`}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F8FAFC] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
          {isSingle
            ? 'Esta medición se desvinculará de su barco actual y pasará a la pestaña "Devueltas" en Asignar Mediciones para que puedas corregirla y reasignarla.'
            : 'Estas mediciones se desvincularán de su barco actual y pasarán a la pestaña "Devueltas" en Asignar Mediciones para que puedas corregirlas y reasignarlas.'}
        </p>

        <ul className="mt-3 space-y-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]">
          {previewList.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 font-mono">
              <span className="truncate font-semibold">{r.id}</span>
              <span className="truncate text-[#64748B] dark:text-[#94A3B8]">
                {r.barco} · {r.ubicacion}
              </span>
            </li>
          ))}
          {remaining > 0 && (
            <li className="text-[#64748B] dark:text-[#94A3B8]">
              + {remaining} medición(es) adicional(es)
            </li>
          )}
        </ul>

        <div className="mt-4">
          <label
            htmlFor="return-motivo"
            className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
          >
            Motivo de devolución (Opcional)
          </label>
          <textarea
            id="return-motivo"
            rows={2}
            maxLength={300}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej. Barco incorrecto, debe asignarse a otro lote..."
            className="mt-1.5 w-full resize-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {MOTIVE_SUGGESTIONS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setMotivo(motivo === item ? '' : item)}
                className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                  motivo === item
                    ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:opacity-50 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
          >
            <Undo2 className="h-4 w-4" />
            <span>{loading ? 'Regresando...' : 'Regresar a Asignación'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
