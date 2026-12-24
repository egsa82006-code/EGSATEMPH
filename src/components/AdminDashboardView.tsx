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
  AssignedLocation,
  InspectionRecord,
  LOCATION_POINTS,
  isRecordAssigned,
  isRecordReturned,
  isRecordUnassigned,
  toCelsius,
} from '../types/inventory';
import { LocationLabel, StatusLabel } from './StatusIndicator';
import { AdminCharts } from './AdminCharts';
import { EditRecordModal, EditRecordPatch } from './EditRecordModal';
import { ConfirmDialog } from './ConfirmDialog';
import { ReturnAssignmentModal } from './ReturnAssignmentModal';
import { downloadCsvFile, downloadExcelWorkbook } from '../utils/exportExcel';
import { isEmbeddedIframe } from '../utils/backup';
import { apiFetch } from '../lib/appSession';

interface AdminDashboardViewProps {
  records: InspectionRecord[];
  loading: boolean;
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

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  records,
  loading,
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

  // Reset to page 1 when filters change
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  // KPIs
  const kpis = useMemo(() => {
    if (filteredRecords.length === 0) {
      return {
        avgTemp: null as number | null,
        minTemp: null as number | null,
        maxTemp: null as number | null,
        avgHum: null as number | null,
        alertCount: 0,
        warningCount: 0,
        breakdown: LOCATION_POINTS.map((loc) => ({ loc, count: 0 })),
      };
    }

    const tempsC = filteredRecords.map((r) => toCelsius(r.temperatura, r.unidadTemp));
    const avgTemp = tempsC.reduce((a, b) => a + b, 0) / tempsC.length;
    const minTemp = Math.min(...tempsC);
    const maxTemp = Math.max(...tempsC);
    const avgHum = filteredRecords.reduce((a, r) => a + r.humedad, 0) / filteredRecords.length;
    const alertCount = filteredRecords.filter((r) => r.estado === 'Alerta').length;
    const warningCount = filteredRecords.filter((r) => r.estado === 'Advertencia').length;
    const breakdown = LOCATION_POINTS.map((loc) => ({
      loc,
      count: filteredRecords.filter((r) => r.ubicacion === loc).length,
    }));

    return {
      avgTemp: Number(avgTemp.toFixed(1)),
      minTemp: Number(minTemp.toFixed(1)),
      maxTemp: Number(maxTemp.toFixed(1)),
      avgHum: Number(avgHum.toFixed(1)),
      alertCount,
      warningCount,
      breakdown,
    };
  }, [filteredRecords]);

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
        if (!res.ok) {
          throw new Error('No se pudo eliminar el registro.');
        }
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
    <div className="space-y-6">
      {/* Header + Export CTA */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E2DC] pb-5 dark:border-[#32322E]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1C1B18] dark:text-[#F4F4F0]">
            Dashboard Ejecutivo de Trazabilidad
          </h1>
          <p className="mt-1 text-sm text-[#64615A] dark:text-[#A3A199]">
            Monitoreo consolidado de temperatura y humedad por embarcación, silo y bodega.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              downloadExcelWorkbook(filteredRecords);
              if (isEmbeddedIframe()) setDownloadHint(true);
            }}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1C1B18] px-4 py-2.5 text-sm font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] disabled:opacity-40 dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Exportar Cuadro a Excel / Sheets</span>
          </button>
          <button
            type="button"
            onClick={() => {
              downloadCsvFile(filteredRecords);
              if (isEmbeddedIframe()) setDownloadHint(true);
            }}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-sm font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] disabled:opacity-40 dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
          >
            <Download className="h-4 w-4" />
            <span>CSV</span>
          </button>
          {onOpenReports && (
            <button
              type="button"
              onClick={() => onOpenReports(vesselFilter, dateFrom, dateTo)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-sm font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
            >
              <Printer className="h-4 w-4" />
              <span>Reporte PDF / Imprimir</span>
            </button>
          )}
          {onOpenBackup && (
            <button
              type="button"
              onClick={onOpenBackup}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-sm font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
            >
              <HardDrive className="h-4 w-4" />
              <span>Copia de Seguridad</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-sm font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
          >
            <span>Sincronizar Google Sheets</span>
          </button>
        </div>
      </div>

      {downloadHint && onOpenBackup && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 px-4 py-3 text-xs text-[#43403A] dark:border-[#D4A373]/30 dark:bg-[#D4A373]/10 dark:text-[#D5D2CA]"
        >
          <span>
            Si tu navegador bloqueó la descarga directa del archivo, abre <strong>Copia de Seguridad</strong> para copiar el CSV/JSON al portapapeles o compartirlo.
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenBackup}
              className="font-semibold text-[#1C1B18] underline underline-offset-2 dark:text-[#F4F4F0]"
            >
              Abrir Respaldo
            </button>
            <button
              type="button"
              onClick={() => setDownloadHint(false)}
              className="text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199]"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Pending & Returned Assignment Callout Banner */}
      {(pendingAssignCount > 0 || returnedAssignCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 px-5 py-4 text-sm dark:border-[#D4A373]/30 dark:bg-[#D4A373]/10">
          <div>
            <p className="font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
              {pendingAssignCount > 0
                ? `${pendingAssignCount} medición(es) capturada(s) pendiente(s) de asignar a barco y silo`
                : `${returnedAssignCount} medición(es) en regreso de asignación por corregir`}
              {pendingAssignCount > 0 && returnedAssignCount > 0
                ? ` · ${returnedAssignCount} devuelta(s)`
                : ''}
            </p>
            <p className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
              Revise el listado de mediciones realizadas para vincular cada lectura con su embarcación.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {returnedAssignCount > 0 && onOpenReturnedQueue && (
              <button
                type="button"
                onClick={onOpenReturnedQueue}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4A373]/60 bg-white px-3.5 py-2 text-xs font-medium text-[#7A4E21] transition-colors hover:bg-[#FAF9F6] dark:bg-[#20201E] dark:text-[#D4A373]"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Ver Devueltas ({returnedAssignCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAssign}
              className="rounded-lg bg-[#1C1B18] px-4 py-2 text-xs font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
            >
              Asignar Mediciones
            </button>
          </div>
        </div>
      )}

      {returnSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#9CB380]/50 bg-[#9CB380]/15 px-5 py-3 text-xs text-[#2E4618] dark:border-[#9CB380]/30 dark:bg-[#9CB380]/10 dark:text-[#B8CE9C]"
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
            <button
              type="button"
              onClick={() => setReturnSuccess('')}
              className="hover:underline"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Superior Filters */}
      <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[180px] flex-1">
            <label
              htmlFor="filter-vessel"
              className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
            >
              Barco
            </label>
            <select
              id="filter-vessel"
              value={vesselFilter}
              onChange={(e) => {
                setVesselFilter(e.target.value);
                setCurrentPage(1);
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

          <div className="flex-2 min-w-[280px]">
            <span className="block text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
              Ubicación
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] p-1 dark:border-[#32322E] dark:bg-[#141413]">
              {(['Todos', ...LOCATION_POINTS, 'Sin asignar'] as const).map((loc) => {
                const active = locationFilter === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      setLocationFilter(loc);
                      setCurrentPage(1);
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
              htmlFor="filter-from"
              className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
            >
              Desde
            </label>
            <input
              id="filter-from"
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
              htmlFor="filter-to"
              className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
            >
              Hasta
            </label>
            <input
              id="filter-to"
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

      {/* KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 dark:border-[#32322E] dark:bg-[#20201E]">
          <p className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
            Temperatura Promedio
          </p>
          <p className="mt-2 font-mono text-3xl font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
            {kpis.avgTemp !== null ? `${kpis.avgTemp} °C` : '—'}
          </p>
          <p className="mt-2 font-mono text-xs text-[#64615A] dark:text-[#A3A199]">
            {kpis.minTemp !== null
              ? `Mín ${kpis.minTemp}°C · Máx ${kpis.maxTemp}°C`
              : 'Sin lecturas en rango'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 dark:border-[#32322E] dark:bg-[#20201E]">
          <p className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
            Humedad Relativa Promedio
          </p>
          <p className="mt-2 font-mono text-3xl font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
            {kpis.avgHum !== null ? `${kpis.avgHum} %` : '—'}
          </p>
          <p className="mt-2 text-xs text-[#64615A] dark:text-[#A3A199]">
            {kpis.alertCount > 0
              ? `${kpis.alertCount} alerta(s) · ${kpis.warningCount} advertencia(s)`
              : kpis.warningCount > 0
              ? `${kpis.warningCount} lectura(s) en advertencia`
              : 'Rangos operativos estables'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 dark:border-[#32322E] dark:bg-[#20201E]">
          <p className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
            Total de Mediciones
          </p>
          <p className="mt-2 font-mono text-3xl font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
            {filteredRecords.length}
          </p>
          <p className="mt-2 text-xs text-[#64615A] dark:text-[#A3A199]">
            De {records.length} registro(s) en base histórica
          </p>
        </div>

        <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 dark:border-[#32322E] dark:bg-[#20201E]">
          <p className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
            Desglose por Silo / Bodega
          </p>
          <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {kpis.breakdown.map((item) => (
              <div key={item.loc} className="flex items-center justify-between">
                <dt className="truncate text-[#64615A] dark:text-[#A3A199]">{item.loc}</dt>
                <dd className="font-mono font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                  {item.count}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Minimalist Charts */}
      <AdminCharts records={filteredRecords} />

      {/* Detailed Table */}
      <section className="rounded-xl border border-[#E5E2DC] bg-white dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E2DC] p-5 dark:border-[#32322E]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
              Base de Datos Consolidada
            </h2>
            <p className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
              Tabla auditada lista para exportación a Excel y Google Sheets
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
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

            {onClearAllRecords && records.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearAllOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E07A5F]/40 bg-[#E07A5F]/10 px-3 py-2 text-xs font-medium text-[#9C3B22] transition-colors hover:bg-[#E07A5F]/20 dark:border-[#E07A5F]/30 dark:text-[#E07A5F] dark:hover:bg-[#E07A5F]/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Vaciar Mediciones</span>
              </button>
            )}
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
              {records.length === 0
                ? 'Aún no hay mediciones registradas.'
                : 'No hay registros que coincidan con los filtros aplicados.'}
            </p>
            <p className="mt-1 text-xs text-[#64615A] dark:text-[#A3A199]">
              {records.length === 0
                ? 'Capture una nueva medición en campo o restaure una Copia de Seguridad para comenzar.'
                : 'Ajuste los filtros superiores o capture una nueva medición en campo.'}
            </p>
            <div className="mt-4 flex items-center gap-3">
              {records.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-xs font-medium text-[#1C1B18] hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0]"
                >
                  Limpiar Filtros
                </button>
              )}
              <button
                type="button"
                onClick={onOpenCapture}
                className="rounded-lg bg-[#1C1B18] px-4 py-2 text-xs font-medium text-[#F6F5F2] hover:bg-[#33312C] dark:bg-[#F4F4F0] dark:text-[#141413]"
              >
                Nueva Captura
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DC] bg-[#FAF9F6] text-xs font-medium text-[#64615A] dark:border-[#32322E] dark:bg-[#191917] dark:text-[#A3A199]">
                    <th className="px-3 py-3 whitespace-nowrap">ID_Registro</th>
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
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#32322E]">
                  {paginatedRecords.map((r) => {
                    const canReturn = Boolean(onReturnAssignments && isRecordAssigned(r));
                    return (
                      <tr
                        key={r.id}
                        className="transition-colors hover:bg-[#FAF9F6] dark:hover:bg-[#252522]"
                      >
                        <td className="px-3 py-3 font-mono text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.id}
                        </td>
                        <td className="px-2.5 py-3 font-mono text-xs whitespace-nowrap text-[#64615A] dark:text-[#A3A199]">
                          {r.fecha}
                        </td>
                        <td className="px-2.5 py-3 font-mono text-xs whitespace-nowrap text-[#64615A] dark:text-[#A3A199]">
                          {r.hora}
                        </td>
                        <td className="px-3 py-3 text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {isRecordReturned(r) ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#D4A373]/20 px-1.5 py-0.5 text-[11px] font-semibold text-[#7A4E21] dark:text-[#D4A373]">
                              <Undo2 className="h-2.5 w-2.5" />
                              Devuelta
                            </span>
                          ) : (
                            r.barco
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <LocationLabel location={r.ubicacion} />
                        </td>
                        <td className="px-2.5 py-3 text-right font-mono text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.temperatura.toFixed(1)} {r.unidadTemp}
                        </td>
                        <td className="px-2.5 py-3 text-right font-mono text-xs font-medium whitespace-nowrap text-[#1C1B18] dark:text-[#F4F4F0]">
                          {r.humedad.toFixed(1)}%
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-3 text-xs text-[#64615A] dark:text-[#A3A199]">
                          {r.observaciones || '—'}
                        </td>
                        <td className="px-2.5 py-3 whitespace-nowrap">
                          <StatusLabel status={r.estado} />
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canReturn && (
                              <button
                                type="button"
                                onClick={() => setReturningRecord(r)}
                                className="rounded-md p-1.5 text-[#7A4E21] transition-colors hover:bg-[#D4A373]/20 dark:text-[#D4A373]"
                                aria-label={`Regresar ${r.id} a asignación`}
                                title="Regresar a Asignar Mediciones"
                              >
                                <Undo2 className="h-3.5 w-3.5" />
                              </button>
                            )}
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
