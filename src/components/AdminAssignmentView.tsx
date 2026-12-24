import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Ship,
  Calendar,
  CheckSquare,
  Square,
  AlertCircle,
  Undo2,
} from 'lucide-react';
import {
  InspectionRecord,
  LOCATION_POINTS,
  LocationPoint,
  getLocalDateString,
  isRecordReturned,
  isRecordUnassigned,
} from '../types/inventory';
import { LocationLabel, StatusLabel } from './StatusIndicator';
import { apiFetch } from '../lib/appSession';

export type AssignmentFilterMode = 'pending' | 'today' | 'all' | 'returned';

interface AdminAssignmentViewProps {
  records: InspectionRecord[];
  knownVessels: string[];
  initialFilter?: AssignmentFilterMode;
  onRecordsAssigned: (updatedRecords: InspectionRecord[]) => void;
  onBulkAssign?: (
    ids: string[],
    barco: string,
    ubicacion: LocationPoint,
    observaciones: string
  ) => Promise<InspectionRecord[]>;
}

const DEFAULT_VESSELS = [
  'MV Orion Leader',
  'MV Nordic Star',
  'MV Southern Cross',
  'MV Pacific Grain',
];

export const AdminAssignmentView: React.FC<AdminAssignmentViewProps> = ({
  records,
  knownVessels,
  initialFilter = 'pending',
  onRecordsAssigned,
  onBulkAssign,
}) => {
  const todayStr = getLocalDateString();
  const [filterMode, setFilterMode] = useState<AssignmentFilterMode>(initialFilter);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [barco, setBarco] = useState<string>('');
  const [ubicacion, setUbicacion] = useState<LocationPoint | ''>('');
  const [observaciones, setObservaciones] = useState<string>('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const vesselSuggestions = useMemo(() => {
    return Array.from(
      new Set([...knownVessels.filter((v) => v !== 'Sin asignar'), ...DEFAULT_VESSELS])
    ).slice(0, 6);
  }, [knownVessels]);

  const pendingCount = useMemo(
    () => records.filter((r) => isRecordUnassigned(r) && !isRecordReturned(r)).length,
    [records]
  );

  const returnedCount = useMemo(
    () => records.filter((r) => isRecordReturned(r)).length,
    [records]
  );

  const todayCount = useMemo(
    () => records.filter((r) => r.fecha === todayStr).length,
    [records, todayStr]
  );

  const visibleRecords = useMemo(() => {
    if (filterMode === 'pending') {
      return records.filter((r) => isRecordUnassigned(r) && !isRecordReturned(r));
    }
    if (filterMode === 'returned') {
      return records
        .filter((r) => isRecordReturned(r))
        .sort((a, b) => (b.devueltoAt || '').localeCompare(a.devueltoAt || ''));
    }
    if (filterMode === 'today') {
      return records.filter((r) => r.fecha === (selectedDate || todayStr));
    }
    return records;
  }, [records, filterMode, selectedDate, todayStr]);

  const toggleSelectId = (id: string) => {
    setErrorMsg('');
    setSelectedIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
      if (!exists && !ubicacion) {
        const rec = records.find((item) => item.id === id);
        if (rec && rec.ubicacion !== 'Sin asignar') {
          setUbicacion(rec.ubicacion);
        }
      }
      return next;
    });
  };

  const allVisibleSelected =
    visibleRecords.length > 0 && visibleRecords.every((r) => selectedIds.includes(r.id));

  const toggleSelectAll = () => {
    setErrorMsg('');
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleRecords.map((r) => r.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...visibleRecords.map((r) => r.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleAssignSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) {
      setErrorMsg('Seleccione al menos una medición del listado.');
      return;
    }
    if (!barco.trim()) {
      setErrorMsg('Ingrese o seleccione el nombre de la embarcación.');
      return;
    }
    if (!ubicacion) {
      setErrorMsg('Seleccione la ubicación o punto de extracción.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      let updated: InspectionRecord[];
      if (onBulkAssign) {
        updated = await onBulkAssign(selectedIds, barco.trim(), ubicacion, observaciones.trim());
      } else {
        const res = await apiFetch('/api/records/bulk-assign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ids: selectedIds,
            barco: barco.trim(),
            ubicacion,
            observaciones: observaciones.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudieron asignar las mediciones.');
        }
        updated = data.updatedRecords as InspectionRecord[];
      }

      onRecordsAssigned(updated);
      setSuccessMsg(
        `Se asignaron ${updated.length} medición(es) a ${barco.trim()} · ${ubicacion}.`
      );
      setSelectedIds([]);
      setObservaciones('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al asignar mediciones.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAssignSingle = async (recordId: string) => {
    const targetRecord = records.find((item) => item.id === recordId);
    const resolvedLocation =
      ubicacion ||
      (targetRecord && targetRecord.ubicacion !== 'Sin asignar' ? targetRecord.ubicacion : '');

    if (!barco.trim() || !resolvedLocation) {
      setSelectedIds([recordId]);
      if (targetRecord && targetRecord.ubicacion !== 'Sin asignar' && !ubicacion) {
        setUbicacion(targetRecord.ubicacion);
      }
      setErrorMsg('Complete Barco y Ubicación en el panel derecho para asignar esta medición.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      let updated: InspectionRecord[];
      if (onBulkAssign) {
        updated = await onBulkAssign([recordId], barco.trim(), resolvedLocation, observaciones.trim());
      } else {
        const res = await apiFetch('/api/records/bulk-assign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ids: [recordId],
            barco: barco.trim(),
            ubicacion: resolvedLocation,
            observaciones: observaciones.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo asignar la medición.');
        }
        updated = data.updatedRecords as InspectionRecord[];
      }
      onRecordsAssigned(updated);
      setSelectedIds((prev) => prev.filter((id) => id !== recordId));
      setSuccessMsg(`Medición ${recordId} asignada a ${barco.trim()} · ${resolvedLocation}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al asignar la medición.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5 dark:border-[#1F2937]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Asignación de Mediciones a Embarcaciones
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
            Revise las mediciones capturadas en campo y asígnelas al barco y silo o bodega correspondiente.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">
          <span>Pendientes: {pendingCount}</span>
          <span aria-hidden="true">·</span>
          <span>Devueltas: {returnedCount}</span>
          <span aria-hidden="true">·</span>
          <span>Hoy: {todayCount}</span>
        </div>
      </div>

      {successMsg && (
        <div
          className="flex items-center justify-between gap-4 rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/15 px-5 py-3.5 text-sm dark:border-[#22C55E]/30 dark:bg-[#22C55E]/10"
          role="status"
        >
          <div className="flex items-center gap-2.5 text-[#15803D] dark:text-[#4ADE80]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="text-xs font-medium text-[#15803D] underline-offset-2 hover:underline dark:text-[#4ADE80]"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: List of Daily / Pending / All Measurements */}
        <section className="rounded-xl border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] p-5 dark:border-[#1F2937]">
            <div className="flex flex-wrap gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#1F2937] dark:bg-[#0B1120]">
              <button
                type="button"
                onClick={() => {
                  setFilterMode('pending');
                  setSelectedIds([]);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  filterMode === 'pending'
                    ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Pendientes ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMode('today');
                  setSelectedIds([]);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  filterMode === 'today'
                    ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Mediciones del día
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMode('all');
                  setSelectedIds([]);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  filterMode === 'all'
                    ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Todas ({records.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMode('returned');
                  setSelectedIds([]);
                }}
                title="Regreso de asignación — Mediciones devueltas desde Asignaciones o Base de Datos Consolidada"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  filterMode === 'returned'
                    ? 'bg-white text-[#B45309] shadow-xs dark:bg-[#1E293B] dark:text-[#F59E0B]'
                    : returnedCount > 0
                    ? 'text-[#B45309] hover:bg-white/60 dark:text-[#F59E0B] dark:hover:bg-[#1E293B]/60'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Devueltas ({returnedCount})</span>
              </button>
            </div>

            {filterMode === 'today' && (
              <div className="flex items-center gap-2">
                <Calendar className="h-3.5 w-3.5 text-[#64748B] dark:text-[#94A3B8]" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
            )}
          </div>

          {filterMode === 'returned' && (
            <div className="flex items-start gap-2.5 border-b border-[#E2E8F0] bg-[#F59E0B]/10 px-5 py-3 text-xs text-[#B45309] dark:border-[#1F2937] dark:bg-[#F59E0B]/10 dark:text-[#FBBF24]">
              <Undo2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <strong>Regreso de asignación:</strong> Aquí aparecen todas las mediciones devueltas desde el listado de Asignaciones o la Base de Datos Consolidada. Selecciona una o varias para reasignarlas.
              </span>
            </div>
          )}

          {visibleRecords.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                {filterMode === 'pending'
                  ? 'No hay mediciones pendientes de asignación.'
                  : filterMode === 'returned'
                  ? 'No hay mediciones en regreso de asignación.'
                  : 'No se encontraron mediciones para la fecha seleccionada.'}
              </p>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                {filterMode === 'pending'
                  ? 'Todas las lecturas capturadas ya cuentan con embarcación y silo asignados.'
                  : filterMode === 'returned'
                  ? 'Cuando regreses una asignación desde el módulo Asignaciones o la Base de Datos Consolidada, aparecerá aquí.'
                  : 'Pruebe otra fecha o cambie a la vista de todas las mediciones.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B] dark:border-[#1F2937] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                    <th className="w-10 px-4 py-3">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="flex items-center justify-center text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
                        aria-label="Seleccionar todas las filas visibles"
                      >
                        {allVisibleSelected ? (
                          <CheckSquare className="h-4 w-4 text-[#0F172A] dark:text-[#F1F5F9]" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                    </th>
                    <th className="px-3 py-3 whitespace-nowrap">Registro</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Lectura</th>
                    <th className="px-3 py-3 whitespace-nowrap">Embarcación y Ubicación</th>
                    <th className="px-3 py-3 whitespace-nowrap">Estado</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                  {visibleRecords.map((r) => {
                    const checked = selectedIds.includes(r.id);
                    const unassigned = isRecordUnassigned(r);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => toggleSelectId(r.id)}
                        className={`cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#F8FAFC] dark:bg-[#162033]'
                            : 'hover:bg-[#F8FAFC] dark:hover:bg-[#162033]'
                        }`}
                      >
                        <td className="px-4 py-3">
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-[#0F172A] dark:text-[#F1F5F9]" />
                          ) : (
                            <Square className="h-4 w-4 text-[#94A3B8]" />
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                            {r.id}
                          </div>
                          <div className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                            {r.fecha} · {r.hora}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-mono text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                            {r.temperatura.toFixed(1)} {r.unidadTemp}
                          </div>
                          <div className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                            {r.humedad.toFixed(1)}% HR
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {isRecordReturned(r) ? (
                              <>
                                <span className="inline-flex items-center gap-1 rounded-md bg-[#F59E0B]/20 px-1.5 py-0.5 text-[11px] font-semibold text-[#B45309] dark:text-[#F59E0B]">
                                  <Undo2 className="h-2.5 w-2.5" />
                                  Devuelta
                                </span>
                                {r.barcoAnterior && (
                                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                    Antes: {r.barcoAnterior}
                                  </span>
                                )}
                              </>
                            ) : unassigned ? (
                              <span className="text-[#B91C1C] dark:text-[#EF4444]">
                                Sin barco asignado
                              </span>
                            ) : (
                              r.barco
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <LocationLabel location={r.ubicacion} />
                            {isRecordReturned(r) && r.motivoDevolucion && (
                              <span className="max-w-[180px] truncate text-[11px] text-[#64748B] dark:text-[#94A3B8]" title={r.motivoDevolucion}>
                                · {r.motivoDevolucion}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <StatusLabel status={r.estado} />
                        </td>
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleQuickAssignSingle(r.id)}
                            disabled={saving}
                            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                          >
                            {isRecordReturned(r) ? 'Reasignar' : unassigned ? 'Asignar' : 'Reasignar'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Assignment Form (Section 03 moved exclusively to Admin) */}
        <section className="h-fit rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827] lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Asignación Operativa
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Asigne una o varias mediciones seleccionadas a su embarcación y ubicación
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              {selectedIds.length} selec.
            </span>
          </div>

          <form onSubmit={handleAssignSelected} className="mt-5 space-y-5">
            {/* Barco */}
            <div>
              <label
                htmlFor="admin-assign-barco"
                className="flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                <Ship className="h-3.5 w-3.5" />
                <span>Barco / Embarcación *</span>
              </label>
              <input
                id="admin-assign-barco"
                type="text"
                required
                value={barco}
                onChange={(e) => {
                  setBarco(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="Ej. MV Orion Leader"
                className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {vesselSuggestions.map((vessel) => (
                  <button
                    key={vessel}
                    type="button"
                    onClick={() => {
                      setBarco(vessel);
                      setErrorMsg('');
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      barco === vessel
                        ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {vessel}
                  </button>
                ))}
              </div>
            </div>

            {/* Ubicación */}
            <div>
              <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Ubicación / Punto de Extracción *
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {LOCATION_POINTS.map((point) => {
                  const active = ubicacion === point;
                  return (
                    <button
                      key={point}
                      type="button"
                      onClick={() => {
                        setUbicacion(point);
                        setErrorMsg('');
                      }}
                      className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {point}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Observación */}
            <div>
              <label
                htmlFor="admin-assign-obs"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Observación de asignación (Opcional)
              </label>
              <textarea
                id="admin-assign-obs"
                rows={2}
                maxLength={240}
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                placeholder="Ej. Lectura validada correspondiente a bodega de proa..."
                className="mt-1.5 w-full resize-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
              />
            </div>

            {errorMsg && (
              <div
                className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#B91C1C] dark:text-[#F87171]"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving || selectedIds.length === 0 || !barco.trim() || !ubicacion}
              className="w-full rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
            >
              {saving
                ? 'Asignando...'
                : selectedIds.length > 0
                ? `Asignar ${selectedIds.length} Medición(es)`
                : 'Seleccione mediciones del listado'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
