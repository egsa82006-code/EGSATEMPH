import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  AssignedLocation,
  InspectionRecord,
  LOCATION_POINTS,
  isRecordAssigned,
  isRecordReturned,
} from '../types/inventory';
import { LocationLabel, StatusLabel } from './StatusIndicator';
import { EditRecordModal, EditRecordPatch } from './EditRecordModal';
import { ConfirmDialog } from './ConfirmDialog';
import { ReturnAssignmentModal } from './ReturnAssignmentModal';

interface AssignedRecordsViewProps {
  records: InspectionRecord[];
  loading: boolean;
  onRecordUpdated: (updated: InspectionRecord) => void;
  onRecordDeleted: (deletedId: string) => void;
  onRecordsReturned: (updatedRecords: InspectionRecord[]) => void;
  onSaveEdit: (id: string, patch: EditRecordPatch) => Promise<InspectionRecord>;
  onDeleteRecord: (id: string) => Promise<void>;
  onReturnAssignments: (ids: string[], motivo: string) => Promise<InspectionRecord[]>;
  onOpenReturnedQueue: () => void;
}

const PAGE_SIZE = 10;

export const AssignedRecordsView: React.FC<AssignedRecordsViewProps> = ({
  records,
  loading,
  onRecordUpdated,
  onRecordDeleted,
  onRecordsReturned,
  onSaveEdit,
  onDeleteRecord,
  onReturnAssignments,
  onOpenReturnedQueue,
}) => {
  const [vesselFilter, setVesselFilter] = useState<string>('Todos');
  const [locationFilter, setLocationFilter] = useState<'Todos' | AssignedLocation>('Todos');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [editingRecord, setEditingRecord] = useState<InspectionRecord | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<InspectionRecord | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  const [returningRecords, setReturningRecords] = useState<InspectionRecord[]>([]);
  const [returningLoading, setReturningLoading] = useState(false);
  const [returnSuccess, setReturnSuccess] = useState<string>('');
  const [returnError, setReturnError] = useState<string>('');

  const assignedRecords = useMemo(
    () => records.filter((r) => isRecordAssigned(r)),
    [records]
  );

  const returnedCount = useMemo(
    () => records.filter((r) => isRecordReturned(r)).length,
    [records]
  );

  const vessels = useMemo(
    () => Array.from(new Set(assignedRecords.map((r) => r.barco))).sort(),
    [assignedRecords]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assignedRecords.filter((r) => {
      if (vesselFilter !== 'Todos' && r.barco !== vesselFilter) return false;
      if (locationFilter !== 'Todos' && r.ubicacion !== locationFilter) return false;
      if (dateFrom && r.fecha < dateFrom) return false;
      if (dateTo && r.fecha > dateTo) return false;
      if (q) {
        const hay = `${r.id} ${r.barco} ${r.ubicacion} ${r.observaciones} ${r.estado}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assignedRecords, vesselFilter, locationFilter, dateFrom, dateTo, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allPageSelected =
    paginatedRecords.length > 0 &&
    paginatedRecords.every((r) => selectedIds.includes(r.id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(paginatedRecords.map((r) => r.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...paginatedRecords.map((r) => r.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleResetFilters = () => {
    setVesselFilter('Todos');
    setLocationFilter('Todos');
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
    setCurrentPage(1);
    setSelectedIds([]);
  };

  const handleOpenBatchReturn = () => {
    const idSet = new Set(selectedIds);
    const targets = assignedRecords.filter((r) => idSet.has(r.id));
    if (targets.length === 0) return;
    setReturnError('');
    setReturningRecords(targets);
  };

  const handleConfirmReturn = async (motivo: string) => {
    if (returningRecords.length === 0) return;
    setReturningLoading(true);
    setReturnError('');
    setReturnSuccess('');
    try {
      const ids = returningRecords.map((r) => r.id);
      const updated = await onReturnAssignments(ids, motivo);
      onRecordsReturned(updated);
      const returnedSet = new Set(ids);
      setSelectedIds((prev) => prev.filter((id) => !returnedSet.has(id)));
      setReturnSuccess(
        updated.length === 1
          ? `Se regresó ${updated[0].id} a la pestaña "Devueltas" en Asignar Mediciones.`
          : `Se regresaron ${updated.length} asignaciones a la pestaña "Devueltas" en Asignar Mediciones.`
      );
      setReturningRecords([]);
    } catch (err: unknown) {
      setReturnError(
        err instanceof Error ? err.message : 'No se pudieron regresar las asignaciones.'
      );
    } finally {
      setReturningLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRecord) return;
    setDeletingLoading(true);
    try {
      await onDeleteRecord(deletingRecord.id);
      onRecordDeleted(deletingRecord.id);
      setSelectedIds((prev) => prev.filter((id) => id !== deletingRecord.id));
      setDeletingRecord(null);
    } catch (err) {
      console.error(err);
    } finally {
      setDeletingLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E2DC] pb-5 dark:border-[#32322E]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1C1B18] dark:text-[#F4F4F0]">
            Listado de Asignaciones Consolidadas
          </h1>
          <p className="mt-1 text-sm text-[#64615A] dark:text-[#A3A199]">
            Consulte las mediciones ya vinculadas a una embarcación y regrese cualquier registro a Asignar Mediciones cuando necesite corregirlo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {returnedCount > 0 && (
            <button
              type="button"
              onClick={onOpenReturnedQueue}
              className="inline-flex items-center gap-2 rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 px-3.5 py-2.5 text-xs font-medium text-[#7A4E21] transition-colors hover:bg-[#D4A373]/25 dark:border-[#D4A373]/30 dark:text-[#D4A373]"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Ver Devueltas ({returnedCount})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={handleOpenBatchReturn}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1C1B18] px-4 py-2.5 text-sm font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
            >
              <Undo2 className="h-4 w-4" />
              <span>Regresar a Asignación ({selectedIds.length})</span>
            </button>
          )}
        </div>
      </div>

      {returnSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#9CB380]/50 bg-[#9CB380]/15 px-5 py-3.5 text-sm dark:border-[#9CB380]/30 dark:bg-[#9CB380]/10"
        >
          <div className="flex items-center gap-2.5 text-[#2E4618] dark:text-[#B8CE9C]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">{returnSuccess}</span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={onOpenReturnedQueue}
              className="font-semibold text-[#2E4618] underline underline-offset-2 dark:text-[#B8CE9C]"
            >
              Ir a Devueltas
            </button>
            <button
              type="button"
              onClick={() => setReturnSuccess('')}
              className="text-[#2E4618]/80 hover:underline dark:text-[#B8CE9C]/80"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {returnError && (
        <div
          role="alert"
          className="rounded-xl border border-[#E07A5F]/40 bg-[#E07A5F]/10 px-4 py-3 text-xs font-medium text-[#9C3B22] dark:text-[#E07A5F]"
        >
          {returnError}
        </div>
      )}

      {/* Filters */}
      <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[180px] flex-1">
            <label
              htmlFor="assign-list-vessel"
              className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
            >
              Barco
            </label>
            <select
              id="assign-list-vessel"
              value={vesselFilter}
              onChange={(e) => {
                setVesselFilter(e.target.value);
                setCurrentPage(1);
                setSelectedIds([]);
              }}
              className="mt-1.5 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
            >
              <option value="Todos">Todos los barcos</option>
              {vessels.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[260px] flex-2">
            <span className="block text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
              Ubicación
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] p-1 dark:border-[#32322E] dark:bg-[#141413]">
              {(['Todos', ...LOCATION_POINTS] as const).map((loc) => {
                const active = locationFilter === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      setLocationFilter(loc);
                      setCurrentPage(1);
                      setSelectedIds([]);
                    }}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white text-[#1C1B18] shadow-xs dark:bg-[#2A2A27] dark:text-[#F4F4F0]'
                        : 'text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                    }`}
                  >
                    {loc}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="assign-list-from"
              className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
            >
              Desde
            </label>
            <input
              id="assign-list-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setCurrentPage(1);
              }}
              className="mt-1.5 block rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 font-mono text-xs text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
            />
          </div>

          <div>
            <label
              htmlFor="assign-list-to"
              className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
            >
              Hasta
            </label>
            <input
              id="assign-list-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setCurrentPage(1);
              }}
              className="mt-1.5 block rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 font-mono text-xs text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
            />
          </div>

          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-xs font-medium text-[#64615A] transition-colors hover:bg-[#F6F5F2] hover:text-[#1C1B18] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#A3A199] dark:hover:bg-[#2A2A27] dark:hover:text-[#F4F4F0]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Limpiar</span>
          </button>
        </div>
      </section>

      {/* Consolidated Assignments Table */}
      <section className="rounded-xl border border-[#E5E2DC] bg-white dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E2DC] p-5 dark:border-[#32322E]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
              Asignaciones Activas ({filteredRecords.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
              Seleccione una o varias filas para regresarlas a Asignar Mediciones → Devueltas
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64615A] dark:text-[#A3A199]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Buscar ID, barco u observación..."
              className="w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] py-2 pl-9 pr-3 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
            />
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-10 w-full animate-pulse rounded-lg bg-[#F6F5F2] dark:bg-[#141413]"
              />
            ))}
          </div>
        ) : paginatedRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#1C1B18] dark:text-[#F4F4F0]">
              {assignedRecords.length === 0
                ? 'Aún no hay mediciones asignadas a embarcaciones.'
                : 'No hay asignaciones que coincidan con los filtros aplicados.'}
            </p>
            <p className="mt-1 text-xs text-[#64615A] dark:text-[#A3A199]">
              {assignedRecords.length === 0
                ? 'Asigne lecturas pendientes desde la pestaña Asignar Mediciones.'
                : 'Ajuste los filtros superiores para ver otras asignaciones.'}
            </p>
            {assignedRecords.length > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-xs font-medium text-[#1C1B18] hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0]"
              >
                Limpiar Filtros
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DC] bg-[#FAF9F6] text-xs font-medium text-[#64615A] dark:border-[#32322E] dark:bg-[#191917] dark:text-[#A3A199]">
                    <th className="w-10 px-3 py-3">
                      <button
                        type="button"
                        onClick={toggleSelectPage}
                        className="flex items-center justify-center text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]"
                        aria-label="Seleccionar todas las filas de esta página"
                      >
                        {allPageSelected ? (
                          <CheckSquare className="h-4 w-4 text-[#1C1B18] dark:text-[#F4F4F0]" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                    </th>
                    <th className="px-3 py-3 whitespace-nowrap">ID_Registro</th>
                    <th className="px-3 py-3 whitespace-nowrap">Fecha</th>
                    <th className="px-3 py-3 whitespace-nowrap">Hora</th>
                    <th className="px-3 py-3 whitespace-nowrap">Barco</th>
                    <th className="px-3 py-3 whitespace-nowrap">Ubicación (Silo/Bodega)</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Temp</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Humedad_%</th>
                    <th className="px-3 py-3">Observaciones</th>
                    <th className="px-3 py-3 whitespace-nowrap">Estado</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#32322E]">
                  {paginatedRecords.map((r) => {
                    const checked = selectedIds.includes(r.id);
                    return (
                      <tr
                        key={r.id}
                        className={`transition-colors ${
                          checked
                            ? 'bg-[#F6F5F2] dark:bg-[#272724]'
                            : 'hover:bg-[#FAF9F6] dark:hover:bg-[#252522]'
                        }`}
                      >
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => toggleSelectId(r.id)}
                            className="flex items-center justify-center"
                            aria-label={`Seleccionar ${r.id}`}
                          >
                            {checked ? (
                              <CheckSquare className="h-4 w-4 text-[#1C1B18] dark:text-[#F4F4F0]" />
                            ) : (
                              <Square className="h-4 w-4 text-[#A3A199]" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.id}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs whitespace-nowrap text-[#64615A] dark:text-[#A3A199]">
                          {r.fecha}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs whitespace-nowrap text-[#64615A] dark:text-[#A3A199]">
                          {r.hora}
                        </td>
                        <td className="px-3 py-3 font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.barco}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <LocationLabel location={r.ubicacion} />
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.temperatura.toFixed(1)} {r.unidadTemp}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.humedad.toFixed(1)}%
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-3 text-xs text-[#64615A] dark:text-[#A3A199]">
                          {r.observaciones || '—'}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <StatusLabel status={r.estado} />
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setReturnError('');
                                setReturningRecords([r]);
                              }}
                              title="Regresar a Asignar Mediciones"
                              className="inline-flex items-center gap-1 rounded-md border border-[#D4A373]/50 bg-[#D4A373]/10 px-2 py-1 text-xs font-medium text-[#7A4E21] transition-colors hover:bg-[#D4A373]/25 dark:border-[#D4A373]/30 dark:text-[#D4A373]"
                              aria-label={`Regresar ${r.id} a asignación`}
                            >
                              <Undo2 className="h-3 w-3" />
                              <span>Regresar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingRecord(r)}
                              className="rounded-md p-1.5 text-[#64615A] transition-colors hover:bg-[#F6F5F2] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:bg-[#2A2A27] dark:hover:text-[#F4F4F0]"
                              aria-label={`Editar ${r.id}`}
                              title="Editar"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingRecord(r)}
                              className="rounded-md p-1.5 text-[#64615A] transition-colors hover:bg-[#E07A5F]/15 hover:text-[#9C3B22] dark:text-[#A3A199] dark:hover:text-[#E07A5F]"
                              aria-label={`Eliminar ${r.id}`}
                              title="Eliminar"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E2DC] px-5 py-3.5 text-xs text-[#64615A] dark:border-[#32322E] dark:text-[#A3A199]">
              <span className="font-mono">
                Mostrando {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredRecords.length)} de {filteredRecords.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1.5 font-medium text-[#1C1B18] hover:bg-[#F6F5F2] disabled:opacity-40 dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Anterior</span>
                </button>
                <span className="font-mono">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1.5 font-medium text-[#1C1B18] hover:bg-[#F6F5F2] disabled:opacity-40 dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0]"
                >
                  <span>Siguiente</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <EditRecordModal
        key={`edit-${editingRecord?.id ?? 'closed'}`}
        record={editingRecord}
        onClose={() => setEditingRecord(null)}
        onUpdated={onRecordUpdated}
        onSaveEdit={onSaveEdit}
      />

      <ReturnAssignmentModal
        key={`return-${returningRecords.map((r) => r.id).join(',') || 'closed'}`}
        open={returningRecords.length > 0}
        records={returningRecords}
        loading={returningLoading}
        onConfirm={handleConfirmReturn}
        onCancel={() => setReturningRecords([])}
      />

      <ConfirmDialog
        open={Boolean(deletingRecord)}
        title="Eliminar registro de medición"
        description="Esta acción eliminará permanentemente el registro de la base de datos operativa."
        details={
          deletingRecord
            ? [
                `${deletingRecord.id} · ${deletingRecord.barco} (${deletingRecord.ubicacion})`,
                `${deletingRecord.fecha} ${deletingRecord.hora} · ${deletingRecord.temperatura}${deletingRecord.unidadTemp} · ${deletingRecord.humedad}%`,
              ]
            : undefined
        }
        confirmLabel="Eliminar Registro"
        destructive
        loading={deletingLoading}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingRecord(null)}
      />
    </div>
  );
};
