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
        className="w-full max-w-md rounded-xl border border-[#E5E2DC] bg-white p-6 shadow-lg dark:border-[#32322E] dark:bg-[#20201E]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#D4A373]/20 text-[#7A4E21] dark:text-[#D4A373]">
              <Undo2 className="h-5 w-5" />
            </div>
            <h3
              id="return-assignment-title"
              className="text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]"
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
            className="rounded-lg p-1.5 text-[#64615A] hover:bg-[#F6F5F2] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#64615A] dark:text-[#A3A199]">
          {isSingle
            ? 'Esta medición se desvinculará de su barco actual y pasará a la pestaña "Devueltas" en Asignar Mediciones para que puedas corregirla y reasignarla.'
            : 'Estas mediciones se desvincularán de su barco actual y pasarán a la pestaña "Devueltas" en Asignar Mediciones para que puedas corregirlas y reasignarlas.'}
        </p>

        <ul className="mt-3 space-y-1.5 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] p-3 text-xs text-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]">
          {previewList.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 font-mono">
              <span className="truncate font-semibold">{r.id}</span>
              <span className="truncate text-[#64615A] dark:text-[#A3A199]">
                {r.barco} · {r.ubicacion}
              </span>
            </li>
          ))}
          {remaining > 0 && (
            <li className="text-[#64615A] dark:text-[#A3A199]">
              + {remaining} medición(es) adicional(es)
            </li>
          )}
        </ul>

        <div className="mt-4">
          <label
            htmlFor="return-motivo"
            className="block text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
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
            className="mt-1.5 w-full resize-none rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none transition-colors focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:focus:border-[#F4F4F0]"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {MOTIVE_SUGGESTIONS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setMotivo(motivo === item ? '' : item)}
                className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                  motivo === item
                    ? 'border-[#1C1B18] bg-[#1C1B18] text-[#F6F5F2] dark:border-[#F4F4F0] dark:bg-[#F4F4F0] dark:text-[#141413]'
                    : 'border-[#E5E2DC] bg-[#F6F5F2] text-[#64615A] hover:text-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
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
            className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-sm font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] disabled:opacity-50 dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C1B18] px-4 py-2 text-sm font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] disabled:opacity-50 dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
          >
            <Undo2 className="h-4 w-4" />
            <span>{loading ? 'Regresando...' : 'Regresar a Asignación'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
