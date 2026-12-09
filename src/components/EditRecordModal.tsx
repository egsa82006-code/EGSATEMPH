import React, { useState } from 'react';
import { X } from 'lucide-react';
import {
  AssignedLocation,
  InspectionRecord,
  LOCATION_POINTS,
  TempUnit,
  computeRecordStatus,
} from '../types/inventory';
import { StatusLabel } from './StatusIndicator';
import { apiFetch } from '../lib/appSession';

export interface EditRecordPatch {
  fecha: string;
  hora: string;
  barco: string;
  ubicacion: AssignedLocation;
  temperatura: number;
  unidadTemp: TempUnit;
  humedad: number;
  observaciones: string;
}

interface EditRecordModalProps {
  record: InspectionRecord | null;
  onClose: () => void;
  onUpdated: (updated: InspectionRecord) => void;
  onSaveEdit?: (id: string, patch: EditRecordPatch) => Promise<InspectionRecord>;
}

export const EditRecordModal: React.FC<EditRecordModalProps> = ({
  record,
  onClose,
  onUpdated,
  onSaveEdit,
}) => {
  const [fecha, setFecha] = useState(record?.fecha ?? '');
  const [hora, setHora] = useState(record?.hora ?? '');
  const [barco, setBarco] = useState(record?.barco ?? '');
  const [ubicacion, setUbicacion] = useState<AssignedLocation>(record?.ubicacion ?? 'Silo 1');
  const [temperatura, setTemperatura] = useState(record ? String(record.temperatura) : '');
  const [unidadTemp, setUnidadTemp] = useState<TempUnit>(record?.unidadTemp ?? '°C');
  const [humedad, setHumedad] = useState(record ? String(record.humedad) : '');
  const [observaciones, setObservaciones] = useState(record?.observaciones ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!record) return null;

  const tempNum = Number(temperatura);
  const humNum = Number(humedad);
  const validNums = !Number.isNaN(tempNum) && !Number.isNaN(humNum) && humNum >= 0 && humNum <= 100;
  const previewStatus = validNums ? computeRecordStatus(tempNum, unidadTemp, humNum) : record.estado;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validNums) {
      setError('Verifique temperatura y humedad (0-100%).');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const patch: EditRecordPatch = {
        fecha,
        hora,
        barco: barco.trim() || 'Sin asignar',
        ubicacion,
        temperatura: tempNum,
        unidadTemp,
        humedad: humNum,
        observaciones: observaciones.trim(),
      };

      let updated: InspectionRecord;
      if (onSaveEdit) {
        updated = await onSaveEdit(record.id, patch);
      } else {
        const res = await apiFetch(`/api/records/${encodeURIComponent(record.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo actualizar el registro.');
        }
        updated = data.record as InspectionRecord;
      }

      onUpdated(updated);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al guardar cambios.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#E5E2DC] bg-white p-6 shadow-lg dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex items-center justify-between border-b border-[#E5E2DC] pb-4 dark:border-[#32322E]">
          <div>
            <h3
              id="edit-modal-title"
              className="font-display text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]"
            >
              Editar Registro · <span className="font-mono">{record.id}</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
              El estado operativo se recalcula automáticamente al guardar
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64615A] hover:bg-[#F6F5F2] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
            aria-label="Cerrar editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Fecha
              </label>
              <input
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 font-mono text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Hora
              </label>
              <input
                type="time"
                required
                value={hora}
                onChange={(e) => setHora(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 font-mono text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Barco
              </label>
              <input
                type="text"
                value={barco}
                onChange={(e) => setBarco(e.target.value)}
                placeholder="Sin asignar"
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Ubicación
              </label>
              <select
                value={ubicacion}
                onChange={(e) => setUbicacion(e.target.value as AssignedLocation)}
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              >
                <option value="Sin asignar">Sin asignar</option>
                {LOCATION_POINTS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Temperatura
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="number"
                  step="0.1"
                  required
                  value={temperatura}
                  onChange={(e) => setTemperatura(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 font-mono text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                />
                <select
                  value={unidadTemp}
                  onChange={(e) => setUnidadTemp(e.target.value as TempUnit)}
                  className="rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-2.5 py-2 font-mono text-sm text-[#1C1B18] outline-none dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                >
                  <option value="°C">°C</option>
                  <option value="°F">°F</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Humedad (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                required
                value={humedad}
                onChange={(e) => setHumedad(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 font-mono text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
              Observaciones
            </label>
            <textarea
              rows={2}
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              className="mt-1 w-full resize-none rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3.5 py-2.5 text-xs dark:border-[#32322E] dark:bg-[#141413]">
            <span className="text-[#64615A] dark:text-[#A3A199]">Estado resultante:</span>
            <StatusLabel status={previewStatus} />
          </div>

          {error && (
            <p className="text-xs font-medium text-[#9C3B22] dark:text-[#E07A5F]" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-sm font-medium text-[#1C1B18] hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#1C1B18] px-4 py-2 text-sm font-medium text-[#F6F5F2] hover:bg-[#33312C] disabled:opacity-50 dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
            >
              {saving ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
