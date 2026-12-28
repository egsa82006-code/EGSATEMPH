import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pencil,
  Search,
  Trash2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Printer,
  HardDrive,
  Undo2,
  CheckCircle2,
} from 'lucide-react';
import {
  AlertThresholds,
  AssignedLocation,
  DEFAULT_ALERT_THRESHOLDS,
  InspectionRecord,
  LOCATION_POINTS,
  RecordStatus,
  computeRecordStatus,
  isRecordAssigned,
  isRecordReturned,
  isRecordUnassigned,
  toCelsius,
} from '../types/inventory';
import { LocationLabel, StatusLabel } from './StatusIndicator';
import { ThermalTrendChart } from './AdminCharts';
import { EditRecordModal, EditRecordPatch } from './EditRecordModal';
import { ConfirmDialog } from './ConfirmDialog';
import { ReturnAssignmentModal } from './ReturnAssignmentModal';
import { downloadCsvFile, downloadExcelWorkbook } from '../utils/exportExcel';
import { isEmbeddedIframe } from '../utils/backup';
import { apiFetch } from '../lib/appSession';

interface AdminDashboardViewProps {
  records: InspectionRecord[];
  loading: boolean;
  thresholds?: AlertThresholds;
  onRecordUpdated: (updated: InspectionRecord) => void;
  onRecordDeleted: (deletedId: string) => void;
  onRecordsReturned?: (updatedRecords: InspectionRecord[]) => void;
  onSaveEdit?: (id: string, patch: EditRecordPatch) => Promise<InspectionRecord>;
  onDeleteRecord?: (id: string) => Promise<void>;
  onReturnAssignments?: (ids: string[], motivo: string) => Promise<InspectionRecord[]>;
  onOpenWorkspace: () => void;
  onOpenCapture: () => void;
  onOpenAssign: () => void;
  onOpenReturnedQueue?: () => void;
  onOpenReports?: (vessel: string, dateFrom: string, dateTo: string) => void;
  onOpenBackup?: () => void;
  onClearAllRecords?: () => Promise<void>;
}

const PAGE_SIZE = 8;

const STATUS_BAR_CLASS: Record<RecordStatus, string> = {
  Normal: 'bg-[#22C55E]',
  Advertencia: 'bg-[#F59E0B]',
  Alerta: 'bg-[#EF4444]',
};

const STATUS_TEXT_CLASS: Record<RecordStatus, string> = {
  Normal: 'text-[#15803D] dark:text-[#4ADE80]',
  Advertencia: 'text-[#B45309] dark:text-[#FBBF24]',
  Alerta: 'text-[#B91C1C] dark:text-[#F87171]',
};

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  records,
  loading,
  thresholds = DEFAULT_ALERT_THRESHOLDS,
  onRecordUpdated,
  onRecordDeleted,
  onRecordsReturned,
  onSaveEdit,
  onDeleteRecord,
  onReturnAssignments,
  onOpenWorkspace,
  onOpenCapture,
  onOpenAssign,
  onOpenReturnedQueue,
  onOpenReports,
  onOpenBackup,
  onClearAllRecords,
}) => {
  const [vesselFilter, setVesselFilter] = useState<string>('Todos');
  const [locationFilter, setLocationFilter] = useState<'Todos' | AssignedLocation>('Todos');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [downloadHint, setDownloadHint] = useState<boolean>(false);

  const [editingRecord, setEditingRecord] = useState<InspectionRecord | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<InspectionRecord | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [returningRecord, setReturningRecord] = useState<InspectionRecord | null>(null);
  const [returningLoading, setReturningLoading] = useState(false);
  const [returnSuccess, setReturnSuccess] = useState<string>('');
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [clearingAllLoading, setClearingAllLoading] = useState(false);

  const vessels = useMemo(() => {
    return Array.from(new Set(records.map((r) => r.barco))).sort();
  }, [records]);

  const pendingAssignCount = useMemo(() => {
    return records.filter((r) => isRecordUnassigned(r) && !isRecordReturned(r)).length;
  }, [records]);

  const returnedAssignCount = useMemo(() => {
    return records.filter((r) => isRecordReturned(r)).length;
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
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
  }, [records, vesselFilter, locationFilter, dateFrom, dateTo, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  // Silo / Bodega cards showing AVERAGES and the 3 summary rows moved from Cola de Asignación
  const siloCards = useMemo(() => {
    return LOCATION_POINTS.map((loc) => {
      const subset = filteredRecords.filter((r) => r.ubicacion === loc);
      const totalCount = records.filter((r) => r.ubicacion === loc).length;
      if (subset.length === 0) {
        return {
          loc,
          filteredCount: 0,
          totalCount,
          avgTempC: null as number | null,
          avgHum: null as number | null,
          status: null as RecordStatus | null,
          alertCount: 0,
          warningCount: 0,
          barPct: 0,
        };
      }
      const tempsC = subset.map((r) => toCelsius(r.temperatura, r.unidadTemp));
      const avgTempC = Number((tempsC.reduce((a, b) => a + b, 0) / tempsC.length).toFixed(1));
      const avgHum = Number(
        (subset.reduce((a, r) => a + r.humedad, 0) / subset.length).toFixed(1)
      );
      const status = computeRecordStatus(avgTempC, '°C', avgHum, thresholds);
      const scaleMax = Math.max(42, thresholds.tempAlertMax + 12);
      return {
        loc,
        filteredCount: subset.length,
        totalCount,
        avgTempC,
        avgHum,
        status,
        alertCount: subset.filter((r) => r.estado === 'Alerta').length,
        warningCount: subset.filter((r) => r.estado === 'Advertencia').length,
        barPct: Math.max(8, Math.min(100, Math.round((avgTempC / scaleMax) * 100))),
      };
    });
  }, [filteredRecords, records, thresholds]);

  const handleResetFilters = () => {
    setVesselFilter('Todos');
    setLocationFilter('Todos');
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const handleConfirmDelete = async () => {
    if (!deletingRecord) return;
    setDeletingLoading(true);
    try {
      if (onDeleteRecord) {
        await onDeleteRecord(deletingRecord.id);
      } else {
        const res = await apiFetch(`/api/records/${encodeURIComponent(deletingRecord.id)}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('No se pudo eliminar el registro.');
      }
      onRecordDeleted(deletingRecord.id);
      setDeletingRecord(null);
    } catch (err) {
      console.error(err);
    } finally {
      setDeletingLoading(false);
    }
  };

  const handleConfirmClearAll = async () => {
    if (!onClearAllRecords) return;
    setClearingAllLoading(true);
    try {
      await onClearAllRecords();
      setConfirmClearAllOpen(false);
      setCurrentPage(1);
    } catch (err) {
      console.error(err);
    } finally {
      setClearingAllLoading(false);
    }
  };

  const handleConfirmReturnSingle = async (motivo: string) => {
    if (!returningRecord || !onReturnAssignments) return;
    setReturningLoading(true);
    setReturnSuccess('');
    try {
      const updated = await onReturnAssignments([returningRecord.id], motivo);
      onRecordsReturned?.(updated);
      setReturnSuccess(
        `Se regresó ${returningRecord.id} a la pestaña "Devueltas" en Asignar Mediciones.`
      );
      setReturningRecord(null);
    } catch (err) {
      console.error(err);
    } finally {
      setReturningLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Filter + Export Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filtrar por barco"
            value={vesselFilter}
            onChange={(e) => {
              setVesselFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
          >
            <option value="Todos">Barco: Todos</option>
            {vessels.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por ubicación"
            value={locationFilter}
            onChange={(e) => {
              setLocationFilter(e.target.value as 'Todos' | AssignedLocation);
              setCurrentPage(1);
            }}
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
          >
            <option value="Todos">Ubicación: Todas</option>
            {LOCATION_POINTS.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
            <option value="Sin asignar">Sin asignar</option>
          </select>

          <input
            type="date"
            aria-label="Fecha desde"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setCurrentPage(1);
            }}
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
          />
          <input
            type="date"
            aria-label="Fecha hasta"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setCurrentPage(1);
            }}
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
          />

          {(vesselFilter !== 'Todos' || locationFilter !== 'Todos' || dateFrom || dateTo || searchQuery) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpiar</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadExcelWorkbook(filteredRecords);
              if (isEmbeddedIframe()) setDownloadHint(true);
            }}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#22C55E]" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => {
              downloadCsvFile(filteredRecords);
              if (isEmbeddedIframe()) setDownloadHint(true);
            }}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          {onOpenReports && (
            <button
              type="button"
              onClick={() => onOpenReports(vesselFilter, dateFrom, dateTo)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
          )}
          {onOpenBackup && (
            <button
              type="button"
              onClick={onOpenBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <HardDrive className="h-3.5 w-3.5" />
              <span>Respaldo</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <span>Sheets</span>
          </button>
        </div>
      </section>

      {downloadHint && onOpenBackup && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#92400E] dark:text-[#FCD34D]"
        >
          <span>
            Si tu navegador bloqueó la descarga directa, abre <strong>Respaldo</strong> para copiar el CSV/JSON al portapapeles.
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenBackup}
              className="font-semibold underline underline-offset-2"
            >
              Abrir Respaldo
            </button>
            <button type="button" onClick={() => setDownloadHint(false)} className="hover:underline">
              Cerrar
            </button>
          </div>
        </div>
      )}

      {returnSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-4 py-2.5 text-xs text-[#15803D] dark:text-[#4ADE80]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">{returnSuccess}</span>
          </div>
          <div className="flex items-center gap-3">
            {onOpenReturnedQueue && (
              <button
                type="button"
                onClick={onOpenReturnedQueue}
                className="font-semibold underline underline-offset-2"
              >
                Ir a Devueltas
              </button>
            )}
            <button type="button" onClick={() => setReturnSuccess('')} className="hover:underline">
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Row 1 (Opción B): 4 Silo / Bodega Cards showing Averages + Summary Metrics */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {siloCards.map((card) => {
          const isSelected = locationFilter === card.loc;
          return (
            <button
              key={card.loc}
              type="button"
              onClick={() => {
                setLocationFilter(isSelected ? 'Todos' : card.loc);
                setCurrentPage(1);
              }}
              className={`group flex flex-col rounded-lg border p-5 text-left transition-colors ${
                isSelected
                  ? 'border-[#3B82F6] bg-white dark:bg-[#152036]'
                  : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1] dark:border-[#1F2937] dark:bg-[#111827] dark:hover:border-[#334155]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#0F172A] dark:text-[#E2E8F0]">{card.loc}</span>
                {card.status ? (
                  <span className={`font-medium ${STATUS_TEXT_CLASS[card.status]}`}>
                    {card.status}
                  </span>
                ) : (
                  <span className="text-[#94A3B8]">Sin datos</span>
                )}
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <div className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                  {card.avgTempC !== null ? `${card.avgTempC.toFixed(1)} °C` : '—'}
                </div>
                <span className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Promedio
                </span>
              </div>

              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-[#1F2937]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    card.status ? STATUS_BAR_CLASS[card.status] : 'bg-transparent'
                  }`}
                  style={{ width: `${card.barPct}%` }}
                />
              </div>

              <div className="mt-4 w-full space-y-1.5 border-t border-[#E2E8F0] pt-3 text-xs dark:border-[#1F2937]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Promedio filtrado</span>
                  <span className="font-mono font-medium tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                    {card.avgTempC !== null && card.avgHum !== null
                      ? `${card.avgTempC.toFixed(1)}°C · ${card.avgHum.toFixed(1)}%`
                      : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Alertas / Advertencias</span>
                  <span className="font-mono font-medium tabular-nums">
                    <span className="text-[#B91C1C] dark:text-[#F87171]">{card.alertCount}</span>
                    <span className="text-[#64748B] dark:text-[#94A3B8]"> / </span>
                    <span className="text-[#B45309] dark:text-[#FBBF24]">{card.warningCount}</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Total en tabla</span>
                  <span className="font-mono font-medium tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                    {card.filteredCount} de {card.totalCount}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Row 2 (Opción B): Trend Chart (2/3) + Cola de Asignación (1/3) */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <ThermalTrendChart records={filteredRecords} />
        </div>

        <aside className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827] lg:col-span-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Cola de Asignación
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Lecturas listas para vincular a embarcación y silo
            </p>

            <div className="mt-5 grid grid-cols-2 divide-x divide-[#E2E8F0] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] dark:divide-[#1F2937] dark:border-[#1F2937] dark:bg-[#0B1120]">
              <div className="px-4 py-6 text-center">
                <div className="font-mono text-3xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                  {pendingAssignCount}
                </div>
                <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">Sin asignar</div>
              </div>
              <div className="px-4 py-6 text-center">
                <div className="font-mono text-3xl font-semibold tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                  {returnedAssignCount}
                </div>
                <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">Devueltas</div>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={onOpenAssign}
              className="w-full rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              Asignar Mediciones
            </button>
            {onOpenReturnedQueue && (
              <button
                type="button"
                onClick={onOpenReturnedQueue}
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
              >
                Revisar Devueltas ({returnedAssignCount})
              </button>
            )}
          </div>
        </aside>
      </section>

      {/* Row 3 (Opción B): High-Density Base de Datos Consolidada */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1F2937]">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Base de Datos Consolidada
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Registro histórico auditado listo para Excel y Google Sheets
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B] dark:text-[#94A3B8]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Buscar ID, barco u observación..."
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-1.5 pl-8 pr-3 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            {onClearAllRecords && records.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearAllOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-1.5 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#EF4444]/20 dark:text-[#F87171]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Vaciar</span>
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="space-y-2.5 p-5">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-10 w-full animate-pulse rounded-md bg-[#F1F5F9] dark:bg-[#0B1120]"
              />
            ))}
          </div>
        ) : paginatedRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              {records.length === 0
                ? 'Aún no hay mediciones registradas.'
                : 'No hay registros que coincidan con los filtros aplicados.'}
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              {records.length === 0
                ? 'Capture una nueva medición en campo o restaure un respaldo para comenzar.'
                : 'Ajuste los filtros superiores o capture una nueva medición.'}
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              {records.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
                >
                  Limpiar Filtros
                </button>
              )}
              <button
                type="button"
                onClick={onOpenCapture}
                className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:bg-[#3B82F6]"
              >
                Nueva Captura
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                    <th className="px-3 py-3 whitespace-nowrap">ID Registro</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Fecha</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Hora</th>
                    <th className="px-3 py-3 whitespace-nowrap">Barco</th>
                    <th className="px-3 py-3 whitespace-nowrap">Ubicación</th>
                    <th className="px-2.5 py-3 text-right whitespace-nowrap">Temp</th>
                    <th className="px-2.5 py-3 text-right whitespace-nowrap">Humedad</th>
                    <th className="px-3 py-3">Observaciones</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Estado</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                  {paginatedRecords.map((r) => {
                    const canReturn = Boolean(onReturnAssignments && isRecordAssigned(r));
                    return (
                      <tr
                        key={r.id}
                        className="transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#162033]/70"
                      >
                        <td className="px-3 py-2.5 font-mono font-medium whitespace-nowrap text-[#0F172A] dark:text-[#E2E8F0]">
                          {r.id}
                        </td>
                        <td className="px-2.5 py-2.5 font-mono whitespace-nowrap text-[#64748B] dark:text-[#94A3B8]">
                          {r.fecha}
                        </td>
                        <td className="px-2.5 py-2.5 font-mono whitespace-nowrap text-[#64748B] dark:text-[#94A3B8]">
                          {r.hora}
                        </td>
                        <td className="px-3 py-2.5 font-medium whitespace-nowrap text-[#0F172A] dark:text-[#F1F5F9]">
                          {isRecordReturned(r) ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                              <Undo2 className="h-3 w-3" />
                              Devuelta
                            </span>
                          ) : (
                            r.barco
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <LocationLabel location={r.ubicacion} />
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono font-medium tabular-nums whitespace-nowrap text-[#0F172A] dark:text-[#F1F5F9]">
                          {r.temperatura.toFixed(1)} {r.unidadTemp}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono font-medium tabular-nums whitespace-nowrap text-[#0F172A] dark:text-[#F1F5F9]">
                          {r.humedad.toFixed(1)}%
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-2.5 text-[#64748B] dark:text-[#94A3B8]">
                          {r.observaciones || '—'}
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <StatusLabel status={r.estado} />
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canReturn && (
                              <button
                                type="button"
                                onClick={() => setReturningRecord(r)}
                                className="rounded-md p-1.5 text-[#B45309] transition-colors hover:bg-[#F59E0B]/15 dark:text-[#FBBF24]"
                                aria-label={`Regresar ${r.id} a asignación`}
                                title="Regresar a Asignar Mediciones"
                              >
                                <Undo2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setEditingRecord(r)}
                              className="rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-[#E2E8F0] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
                              aria-label={`Editar ${r.id}`}
                              title="Editar"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingRecord(r)}
                              className="rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-[#EF4444]/15 hover:text-[#B91C1C] dark:text-[#94A3B8] dark:hover:text-[#F87171]"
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

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-5 py-3 text-xs text-[#64748B] dark:border-[#1F2937] dark:text-[#94A3B8]">
              <span className="font-mono tabular-nums">
                Mostrando {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredRecords.length)} de {filteredRecords.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-medium text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Anterior</span>
                </button>
                <span className="font-mono tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-medium text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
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
        thresholds={thresholds}
        onClose={() => setEditingRecord(null)}
        onUpdated={onRecordUpdated}
        onSaveEdit={onSaveEdit}
      />

      <ReturnAssignmentModal
        key={`return-${returningRecord?.id ?? 'closed'}`}
        open={Boolean(returningRecord)}
        records={returningRecord ? [returningRecord] : []}
        loading={returningLoading}
        onConfirm={handleConfirmReturnSingle}
        onCancel={() => setReturningRecord(null)}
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

      <ConfirmDialog
        open={confirmClearAllOpen}
        title="Vaciar todas las mediciones"
        description="Esta acción eliminará permanentemente todas las mediciones registradas para dejar la plataforma limpia. Si desea conservar el historial, descargue primero una Copia de Seguridad."
        details={[
          `Total a eliminar: ${records.length} registro(s)`,
          'Los registros eliminados no se podrán recuperar sin respaldo.',
        ]}
        confirmLabel="Sí, Vaciar Todo"
        destructive
        loading={clearingAllLoading}
        onConfirm={handleConfirmClearAll}
        onCancel={() => setConfirmClearAllOpen(false)}
      />
    </div>
  );
};
