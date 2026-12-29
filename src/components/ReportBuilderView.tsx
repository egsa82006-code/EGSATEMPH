import React, { useMemo, useState } from 'react';
import {
  Calendar,
  FileDown,
  Filter,
  Package,
  Printer,
  RotateCcw,
  Ship,
  Thermometer,
} from 'lucide-react';
import {
  AssignedLocation,
  InspectionRecord,
  LOCATION_POINTS,
  RecordStatus,
  getLocalDateString,
  getLocalTimeString,
  toCelsius,
} from '../types/inventory';
import {
  ReportFilterConfig,
  ReportTimePreset,
  computeReportAnalytics,
  downloadReportPdf,
  filterRecordsForReport,
  formatPeriodLabel,
  getPresetDateRange,
} from '../utils/reportPdf';
import { isEmbeddedIframe } from '../utils/backup';
import { InventoryPeriod, RawMaterial } from '../types/rawMaterialInventory';
import { InventoryReportBuilder } from './InventoryReportBuilder';

interface ReportBuilderViewProps {
  records: InspectionRecord[];
  initialVessel?: string;
  initialDateFrom?: string;
  initialDateTo?: string;
  inventoryMonth?: string;
  onChangeInventoryMonth?: (nextMonth: string) => void;
  materials?: RawMaterial[];
  inventoryPeriod?: InventoryPeriod;
  previousInventoryPeriod?: InventoryPeriod | null;
  inventoryLoading?: boolean;
}

const PRESET_OPTIONS: Array<{ id: ReportTimePreset; label: string }> = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: 'Últimos 7 días' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: 'month', label: 'Mes actual' },
  { id: 'all', label: 'Todo el historial' },
  { id: 'custom', label: 'Personalizado' },
];

const STATUS_OPTIONS: RecordStatus[] = ['Normal', 'Advertencia', 'Alerta'];
const ALL_LOCATION_CHOICES: AssignedLocation[] = [...LOCATION_POINTS, 'Sin asignar'];

export const ReportBuilderView: React.FC<ReportBuilderViewProps> = ({
  records,
  initialVessel = 'Todos',
  initialDateFrom = '',
  initialDateTo = '',
  inventoryMonth,
  onChangeInventoryMonth,
  materials,
  inventoryPeriod,
  previousInventoryPeriod = null,
  inventoryLoading = false,
}) => {
  const hasInventoryOption = Boolean(inventoryPeriod && materials && inventoryMonth && onChangeInventoryMonth);
  const [reportType, setReportType] = useState<'temperatures' | 'inventory'>('temperatures');
  const defaultRange = useMemo(() => {
    if (initialDateFrom || initialDateTo) {
      return { preset: 'custom' as ReportTimePreset, dateFrom: initialDateFrom, dateTo: initialDateTo };
    }
    return { preset: '7d' as ReportTimePreset, ...getPresetDateRange('7d') };
  }, [initialDateFrom, initialDateTo]);

  const [config, setConfig] = useState<ReportFilterConfig>({
    preset: defaultRange.preset,
    dateFrom: defaultRange.dateFrom,
    timeFrom: '00:00',
    dateTo: defaultRange.dateTo,
    timeTo: '23:59',
    vessel: initialVessel,
    locations: [],
    statuses: [],
    includeDashboard: true,
    includeSummaryByGroup: true,
    includeTable: true,
    includeSignatures: true,
    showHeaderSubtitle: false,
    headerSubtitle: '',
    reportTitle: 'Reporte Operativo de Trazabilidad Térmica y Humedad',
    reportNotes: '',
    authorName: 'Administración Portuaria',
  });

  const [downloading, setDownloading] = useState(false);
  const [pdfHint, setPdfHint] = useState(false);

  const vesselOptions = useMemo(() => {
    return Array.from(new Set(records.map((r) => r.barco))).sort();
  }, [records]);

  const filteredRecords = useMemo(
    () => filterRecordsForReport(records, config),
    [records, config]
  );

  const analytics = useMemo(
    () => computeReportAnalytics(filteredRecords),
    [filteredRecords]
  );

  const handleSelectPreset = (preset: ReportTimePreset) => {
    if (preset === 'custom') {
      setConfig((prev) => ({ ...prev, preset: 'custom' }));
      return;
    }
    const range = getPresetDateRange(preset);
    setConfig((prev) => ({
      ...prev,
      preset,
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
      timeFrom: '00:00',
      timeTo: '23:59',
    }));
  };

  const toggleLocation = (loc: AssignedLocation) => {
    setConfig((prev) => {
      const exists = prev.locations.includes(loc);
      return {
        ...prev,
        locations: exists
          ? prev.locations.filter((item) => item !== loc)
          : [...prev.locations, loc],
      };
    });
  };

  const toggleStatus = (status: RecordStatus) => {
    setConfig((prev) => {
      const exists = prev.statuses.includes(status);
      return {
        ...prev,
        statuses: exists
          ? prev.statuses.filter((item) => item !== status)
          : [...prev.statuses, status],
      };
    });
  };

  const handleReset = () => {
    const range = getPresetDateRange('7d');
    setConfig({
      preset: '7d',
      dateFrom: range.dateFrom,
      timeFrom: '00:00',
      dateTo: range.dateTo,
      timeTo: '23:59',
      vessel: 'Todos',
      locations: [],
      statuses: [],
      includeDashboard: true,
      includeSummaryByGroup: true,
      includeTable: true,
      includeSignatures: true,
      showHeaderSubtitle: false,
      headerSubtitle: '',
      reportTitle: 'Reporte Operativo de Trazabilidad Térmica y Humedad',
      reportNotes: '',
      authorName: 'Administración Portuaria',
    });
  };

  const handleDownloadPdf = () => {
    setDownloading(true);
    try {
      downloadReportPdf(filteredRecords, config);
      if (isEmbeddedIframe()) {
        setPdfHint(true);
      }
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Print-safe SVG chart math
  const chartW = 560;
  const chartH = 190;
  const padL = 38;
  const padR = 38;
  const padT = 16;
  const padB = 30;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const series = analytics.chronological;
  const tVals = series.map((r) => toCelsius(r.temperatura, r.unidadTemp));
  const minT = tVals.length ? Math.floor(Math.min(...tVals, 15) - 2) : 15;
  const maxT = tVals.length ? Math.ceil(Math.max(...tVals, 32) + 2) : 35;
  const minH = 10;
  const maxH = 95;

  const getChartX = (idx: number, total: number) =>
    total <= 1 ? padL + innerW / 2 : padL + (idx / (total - 1)) * innerW;
  const getTempY = (val: number) =>
    padT + innerH - Math.max(0, Math.min(1, (val - minT) / Math.max(1, maxT - minT))) * innerH;
  const getHumY = (val: number) =>
    padT + innerH - Math.max(0, Math.min(1, (val - minH) / Math.max(1, maxH - minH))) * innerH;

  const tempPath = series
    .map((r, i) => `${i === 0 ? 'M' : 'L'} ${getChartX(i, series.length).toFixed(1)} ${getTempY(toCelsius(r.temperatura, r.unidadTemp)).toFixed(1)}`)
    .join(' ');
  const humPath = series
    .map((r, i) => `${i === 0 ? 'M' : 'L'} ${getChartX(i, series.length).toFixed(1)} ${getHumY(r.humedad).toFixed(1)}`)
    .join(' ');

  const issuedDate = getLocalDateString();
  const issuedTime = getLocalTimeString();

  return (
    <div className="space-y-6">
      {/* Top Action Header (hidden when printing) */}
      <div className="no-print flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5 dark:border-[#1F2937]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Generador de Reportes PDF e Impresión
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
            {reportType === 'inventory'
              ? 'Elige el mes, cliente u origen, orden y qué bloques o columnas incluir en el reporte de cierre de materias primas.'
              : 'Seleccione el periodo exacto, filtre por embarcación, silo o estado y genere un reporte sólido con dashboard integrado.'}
          </p>
          {hasInventoryOption && (
            <div
              role="tablist"
              aria-label="Tipo de reporte"
              className="mt-3 inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#1F2937] dark:bg-[#0B1120]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={reportType === 'temperatures'}
                onClick={() => setReportType('temperatures')}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  reportType === 'temperatures'
                    ? 'bg-[#0F172A] text-[#F8FAFC] shadow-xs dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Thermometer className="h-3.5 w-3.5" />
                <span>Temperaturas y Humedad</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={reportType === 'inventory'}
                onClick={() => setReportType('inventory')}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  reportType === 'inventory'
                    ? 'bg-[#0F172A] text-[#F8FAFC] shadow-xs dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                <span>Inventario de Materias Primas</span>
              </button>
            </div>
          )}
        </div>

        {reportType === 'temperatures' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading || filteredRecords.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:opacity-40 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
            >
              <FileDown className="h-4 w-4" />
              <span>{downloading ? 'Generando PDF...' : 'Descargar PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={filteredRecords.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-40 dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <Printer className="h-4 w-4" />
              <span>Imprimir Reporte</span>
            </button>
          </div>
        )}
      </div>

      {reportType === 'inventory' && hasInventoryOption ? (
        <InventoryReportBuilder
          month={inventoryMonth!}
          onChangeMonth={onChangeInventoryMonth!}
          materials={materials!}
          period={inventoryPeriod!}
          previousPeriod={previousInventoryPeriod}
          loading={inventoryLoading}
        />
      ) : (
        <>

      {pdfHint && (
        <div
          role="status"
          className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/15 px-4 py-3 text-xs text-[#334155] dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/10 dark:text-[#CBD5E1]"
        >
          <span>
            Si tu navegador bloqueó la descarga automática del PDF, pulsa <strong>Imprimir Reporte</strong> y elige <strong>Guardar como PDF</strong>.
          </span>
          <button
            type="button"
            onClick={() => setPdfHint(false)}
            className="font-medium text-[#0F172A] underline underline-offset-2 dark:text-[#F1F5F9]"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Configuration & Filters Panel (hidden when printing) */}
      <section className="no-print rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4 dark:border-[#1F2937]">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#0F172A] dark:text-[#F1F5F9]" />
            <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Parámetros y Filtros del Reporte
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
              {filteredRecords.length} registro(s) en rango
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#64748B] transition-colors hover:text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restablecer</span>
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          {/* Left 7 cols: Time & Operational Filters */}
          <div className="space-y-5 lg:col-span-7">
            {/* Time Presets */}
            <div>
              <span className="flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                <Calendar className="h-3.5 w-3.5" />
                <span>Periodo de tiempo</span>
              </span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESET_OPTIONS.map((opt) => {
                  const active = config.preset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectPreset(opt.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#1F2937] dark:bg-[#0B1120]">
                  <span className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Desde (Fecha y Hora)
                  </span>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="date"
                      value={config.dateFrom}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          preset: 'custom',
                          dateFrom: e.target.value,
                        }))
                      }
                      aria-label="Fecha inicial del reporte"
                      className="w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9]"
                    />
                    <input
                      type="time"
                      value={config.timeFrom}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          preset: 'custom',
                          timeFrom: e.target.value,
                        }))
                      }
                      aria-label="Hora inicial del reporte"
                      className="w-28 rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 font-mono text-xs text-[#0F172A] outline-none dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9]"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#1F2937] dark:bg-[#0B1120]">
                  <span className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Hasta (Fecha y Hora)
                  </span>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="date"
                      value={config.dateTo}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          preset: 'custom',
                          dateTo: e.target.value,
                        }))
                      }
                      aria-label="Fecha final del reporte"
                      className="w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9]"
                    />
                    <input
                      type="time"
                      value={config.timeTo}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          preset: 'custom',
                          timeTo: e.target.value,
                        }))
                      }
                      aria-label="Hora final del reporte"
                      className="w-28 rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 font-mono text-xs text-[#0F172A] outline-none dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Vessel + Locations + Status */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="report-vessel"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  <Ship className="h-3.5 w-3.5" />
                  <span>Embarcación / Barco</span>
                </label>
                <select
                  id="report-vessel"
                  value={config.vessel}
                  onChange={(e) => setConfig((prev) => ({ ...prev, vessel: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                >
                  <option value="Todos">Todos los barcos</option>
                  {vesselOptions.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Estado operativo (opcional)
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, statuses: [] }))}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      config.statuses.length === 0
                        ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]'
                    }`}
                  >
                    Todos
                  </button>
                  {STATUS_OPTIONS.map((st) => {
                    const active = config.statuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => toggleStatus(st)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Ubicaciones a incluir (vacío = todas)
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, locations: [] }))}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    config.locations.length === 0
                      ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]'
                  }`}
                >
                  Todas
                </button>
                {ALL_LOCATION_CHOICES.map((loc) => {
                  const active = config.locations.includes(loc);
                  return (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => toggleLocation(loc)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]'
                      }`}
                    >
                      {loc}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 5 cols: Document Customization & Sections */}
          <div className="space-y-4 border-t border-[#E2E8F0] pt-5 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 dark:border-[#1F2937]">
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={config.showHeaderSubtitle}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showHeaderSubtitle: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Agregar antetítulo / empresa en el encabezado (opcional)</span>
              </label>

              {config.showHeaderSubtitle && (
                <div>
                  <label
                    htmlFor="report-subtitle"
                    className="sr-only"
                  >
                    Texto del antetítulo del reporte
                  </label>
                  <input
                    id="report-subtitle"
                    type="text"
                    maxLength={75}
                    value={config.headerSubtitle}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, headerSubtitle: e.target.value }))
                    }
                    placeholder="Ej. Terminal Marítima · Control de Calidad"
                    className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="report-title"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Título del reporte
              </label>
              <input
                id="report-title"
                type="text"
                maxLength={80}
                value={config.reportTitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, reportTitle: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <label
                htmlFor="report-author"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Responsable / Emisor
              </label>
              <input
                id="report-author"
                type="text"
                maxLength={50}
                value={config.authorName}
                onChange={(e) => setConfig((prev) => ({ ...prev, authorName: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <label
                htmlFor="report-notes"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Nota ejecutiva / Observación de encabezado (opcional)
              </label>
              <textarea
                id="report-notes"
                rows={2}
                maxLength={180}
                value={config.reportNotes}
                onChange={(e) => setConfig((prev) => ({ ...prev, reportNotes: e.target.value }))}
                placeholder="Ej. Auditoría de descarga turno diurno sin novedades críticas..."
                className="mt-1 w-full resize-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Bloques incluidos en PDF e Impresión
              </span>
              <div className="mt-2 space-y-2 text-xs text-[#0F172A] dark:text-[#F1F5F9]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.includeDashboard}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, includeDashboard: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Dashboard Ejecutivo (KPIs y Gráficos)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.includeSummaryByGroup}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, includeSummaryByGroup: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Consolidado por Embarcación y Silo</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.includeTable}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, includeTable: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Tabla Detallada de Mediciones</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.includeSignatures}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, includeSignatures: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Firmas de Conformidad</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Print-Ready Executive Report Sheet (Ink-on-white paper aesthetic) */}
      <article
        id="report-print-sheet"
        className="print-only-sheet mx-auto max-w-5xl rounded-2xl border border-[#E2E8F0] bg-white p-6 text-[#0F172A] shadow-sm sm:p-8"
      >
        {/* Official Report Header */}
        <header className="rounded-xl bg-[#0F172A] px-6 py-5 text-[#F8FAFC]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              {config.showHeaderSubtitle && config.headerSubtitle.trim() && (
                <p className="mb-1 text-xs font-medium tracking-wide text-[#F59E0B]">
                  {config.headerSubtitle.trim()}
                </p>
              )}
              <h2 className="font-display text-xl font-bold tracking-tight">
                {config.reportTitle.trim() || 'Reporte Operativo de Trazabilidad'}
              </h2>
            </div>
            <div className="text-right font-mono text-xs text-[#CBD5E1]">
              <p>Emitido: {issuedDate} {issuedTime}</p>
              {config.authorName.trim() && <p className="mt-0.5">Responsable: {config.authorName}</p>}
            </div>
          </div>
        </header>

        {/* Active Scope Summary Strip */}
        <div className="mt-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#0F172A]">
              Periodo analizado: <span className="font-mono">{formatPeriodLabel(config)}</span>
            </span>
            <span className="font-mono font-semibold text-[#0F172A]">
              {analytics.total} registro(s) auditado(s)
            </span>
          </div>
          <p className="mt-1 text-[#64748B]">
            Barco: <strong className="text-[#0F172A]">{config.vessel}</strong> · Ubicaciones:{' '}
            <strong className="text-[#0F172A]">
              {config.locations.length > 0 ? config.locations.join(', ') : 'Todas'}
            </strong>{' '}
            · Estados:{' '}
            <strong className="text-[#0F172A]">
              {config.statuses.length > 0 ? config.statuses.join(', ') : 'Todos'}
            </strong>
          </p>
          {config.reportNotes.trim() && (
            <p className="mt-1.5 border-t border-[#E2E8F0] pt-1.5 text-[#334155]">
              <strong>Nota:</strong> {config.reportNotes.trim()}
            </p>
          )}
        </div>

        {filteredRecords.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-[#CBD5E1] px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              No hay mediciones dentro del periodo y filtros seleccionados.
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              Amplíe el rango de fechas o restablezca los filtros de barco y ubicación.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-7">
            {/* Section 1: Dashboard KPIs + Charts */}
            {config.includeDashboard && (
              <section className="print-break-inside-avoid space-y-4">
                <h3 className="font-display text-sm font-bold tracking-tight text-[#0F172A] uppercase">
                  1. Dashboard Ejecutivo e Indicadores Clave
                </h3>

                {/* 4 Solid KPI Cards */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Temperatura Media</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A]">
                      {analytics.avgTempC !== null ? `${analytics.avgTempC} °C` : '—'}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[#64748B]">
                      Mín {analytics.minTempC}° · Máx {analytics.maxTempC}°
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Humedad Media</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A]">
                      {analytics.avgHum !== null ? `${analytics.avgHum} %` : '—'}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[#64748B]">
                      Mín {analytics.minHum}% · Máx {analytics.maxHum}%
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Cobertura Operativa</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A]">
                      {analytics.total}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      {analytics.vesselCount} barco(s) · {analytics.unassignedCount} sin asignar
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Cumplimiento Normal</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A]">
                      {analytics.compliancePct}%
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      {analytics.alertCount} alerta(s) · {analytics.warningCount} adv.
                    </p>
                  </div>
                </div>

                {/* 2 Embedded Dashboard Charts */}
                <div className="grid gap-4 md:grid-cols-12">
                  {/* Line Chart */}
                  <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 md:col-span-7">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-[#0F172A]">
                        Evolución Térmica (°C) y Humedad (%)
                      </h4>
                      <div className="flex items-center gap-3 text-[10px] text-[#64748B]">
                        <span className="inline-flex items-center gap-1">
                          <span className="inline-block h-0.5 w-3 bg-[#EF4444]" />
                          Temp °C
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="inline-block h-0.5 w-3 bg-[#22C55E]" />
                          Hum %
                        </span>
                      </div>
                    </div>

                    <svg
                      viewBox={`0 0 ${chartW} ${chartH}`}
                      className="mt-2 h-44 w-full"
                      role="img"
                      aria-label="Tendencia térmica y de humedad del reporte"
                    >
                      {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
                        const y = padT + t * innerH;
                        const tTick = Math.round(maxT - t * (maxT - minT));
                        const hTick = Math.round(maxH - t * (maxH - minH));
                        return (
                          <g key={idx}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={chartW - padR}
                              y2={y}
                              stroke="#E2E8F0"
                              strokeWidth="1"
                              strokeDasharray={idx === 4 ? undefined : '3 3'}
                            />
                            <text
                              x={padL - 6}
                              y={y + 3}
                              textAnchor="end"
                              fill="#64748B"
                              fontSize="9"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {tTick}°
                            </text>
                            <text
                              x={chartW - padR + 6}
                              y={y + 3}
                              textAnchor="start"
                              fill="#64748B"
                              fontSize="9"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {hTick}%
                            </text>
                          </g>
                        );
                      })}

                      {series.length > 1 && (
                        <>
                          <path d={humPath} fill="none" stroke="#22C55E" strokeWidth="2" />
                          <path d={tempPath} fill="none" stroke="#EF4444" strokeWidth="2" />
                        </>
                      )}

                      {series.map((r, i) => {
                        const x = getChartX(i, series.length);
                        const yT = getTempY(toCelsius(r.temperatura, r.unidadTemp));
                        const yH = getHumY(r.humedad);
                        const showLbl =
                          series.length <= 5 ||
                          i === 0 ||
                          i === series.length - 1 ||
                          i % Math.ceil(series.length / 4) === 0;
                        return (
                          <g key={r.id}>
                            <circle cx={x} cy={yH} r="2.8" fill="#22C55E" />
                            <circle cx={x} cy={yT} r="2.8" fill="#EF4444" />
                            {showLbl && (
                              <text
                                x={x}
                                y={chartH - 8}
                                textAnchor="middle"
                                fill="#64748B"
                                fontSize="8.5"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {r.fecha.slice(5)} {r.hora}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Comparative Bars */}
                  <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 md:col-span-5">
                    <h4 className="text-xs font-semibold text-[#0F172A]">
                      Comparativa por Silo y Bodega
                    </h4>
                    <div className="mt-3 space-y-3">
                      {analytics.byLocation.slice(0, 4).map((loc) => {
                        const tPct = Math.min(100, Math.round((loc.avgTempC / 45) * 100));
                        const hPct = Math.min(100, Math.round(loc.avgHum));
                        return (
                          <div key={loc.location} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-medium text-[#0F172A]">{loc.location}</span>
                              <span className="font-mono text-[#64748B]">
                                {loc.count > 0
                                  ? `${loc.avgTempC}°C · ${loc.avgHum}% (${loc.count})`
                                  : 'Sin datos'}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F8FAFC]">
                              <div
                                className="h-full rounded-full bg-[#F59E0B]"
                                style={{ width: `${loc.count > 0 ? tPct : 0}%` }}
                              />
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F8FAFC]">
                              <div
                                className="h-full rounded-full bg-[#22C55E]"
                                style={{ width: `${loc.count > 0 ? hPct : 0}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Section 2: Solid Aggregated Summary */}
            {config.includeSummaryByGroup && analytics.byVesselAndLocation.length > 0 && (
              <section className="print-break-inside-avoid space-y-3">
                <h3 className="font-display text-sm font-bold tracking-tight text-[#0F172A] uppercase">
                  {config.includeDashboard ? '2' : '1'}. Consolidado por Embarcación y Ubicación
                </h3>

                <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-semibold text-[#0F172A]">
                        <th className="px-3 py-2.5">Embarcación</th>
                        <th className="px-3 py-2.5">Ubicación</th>
                        <th className="px-3 py-2.5 text-right">Lecturas</th>
                        <th className="px-3 py-2.5 text-right">Temp Prom</th>
                        <th className="px-3 py-2.5 text-right">Rango Temp</th>
                        <th className="px-3 py-2.5 text-right">Hum Prom</th>
                        <th className="px-3 py-2.5 text-right">Alertas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {analytics.byVesselAndLocation.map((row) => (
                        <tr key={`${row.barco}-${row.ubicacion}`}>
                          <td className="px-3 py-2 font-medium text-[#0F172A]">{row.barco}</td>
                          <td className="px-3 py-2 font-medium text-[#334155]">{row.ubicacion}</td>
                          <td className="px-3 py-2 text-right font-mono">{row.count}</td>
                          <td className="px-3 py-2 text-right font-mono">{row.avgTempC} °C</td>
                          <td className="px-3 py-2 text-right font-mono text-[#64748B]">
                            {row.minTempC}° / {row.maxTempC}°
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{row.avgHum}%</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {row.alertCount > 0 ? (
                              <span className="font-semibold text-[#B91C1C]">
                                {row.alertCount}
                              </span>
                            ) : (
                              '0'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Section 3: Detailed Audit Table */}
            {config.includeTable && (
              <section className="space-y-3">
                <h3 className="font-display text-sm font-bold tracking-tight text-[#0F172A] uppercase">
                  {1 + (config.includeDashboard ? 1 : 0) + (config.includeSummaryByGroup && analytics.byVesselAndLocation.length > 0 ? 1 : 0)}. Detalle de Mediciones Auditadas
                </h3>

                <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#0F172A] font-semibold text-[#F8FAFC]">
                        <th className="px-3 py-2.5 whitespace-nowrap">ID</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Fecha</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Hora</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Barco</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Ubicación</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Temp</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Humedad</th>
                        <th className="px-3 py-2.5">Observaciones</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {filteredRecords.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2 font-mono text-[11px] font-medium whitespace-nowrap text-[#0F172A]">
                            {r.id}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap text-[#64748B]">
                            {r.fecha}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap text-[#64748B]">
                            {r.hora}
                          </td>
                          <td className="px-3 py-2 font-medium whitespace-nowrap text-[#0F172A]">
                            {r.barco}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-[#334155]">
                            {r.ubicacion}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-medium whitespace-nowrap">
                            {r.temperatura.toFixed(1)} {r.unidadTemp}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-medium whitespace-nowrap">
                            {r.humedad.toFixed(1)}%
                          </td>
                          <td className="max-w-[200px] px-3 py-2 text-[11px] text-[#64748B]">
                            {r.observaciones || '—'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                                r.estado === 'Alerta'
                                  ? 'bg-[#EF4444]/20 text-[#B91C1C]'
                                  : r.estado === 'Advertencia'
                                  ? 'bg-[#F59E0B]/25 text-[#B45309]'
                                  : 'bg-[#22C55E]/20 text-[#15803D]'
                              }`}
                            >
                              {r.estado}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Section 4: Signatures */}
            {config.includeSignatures && (
              <section className="print-break-inside-avoid pt-8">
                <div className="grid grid-cols-2 gap-10 pt-4">
                  <div className="border-t border-[#94A3B8] pt-2 text-center text-xs text-[#64748B]">
                    Inspector / Control de Calidad
                  </div>
                  <div className="border-t border-[#94A3B8] pt-2 text-center text-xs text-[#64748B]">
                    Supervisor / Administrador de Terminal
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </article>
        </>
      )}
    </div>
  );
};
