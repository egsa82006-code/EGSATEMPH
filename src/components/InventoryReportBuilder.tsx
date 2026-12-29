import React, { useMemo, useState } from 'react';
import {
  FileDown,
  FileSpreadsheet,
  Filter,
  Printer,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  InventoryClientFilter,
  InventoryPeriod,
  InventorySortOption,
  RawMaterial,
  buildConsolidatedRows,
  formatEntryOriginal,
  formatInventoryClientLabel,
  formatMonthLabel,
  formatNumber,
  formatQq,
  formatSignedQq,
  getPreviousMonthKey,
} from '../types/rawMaterialInventory';
import {
  InventoryReportOptions,
  InventoryReportTableFilter,
  exportInventoryExcelWorkbook,
  exportInventoryPdfReport,
  filterAndSortInventoryRows,
} from '../utils/inventoryExport';
import { getLocalDateString, getLocalTimeString } from '../types/inventory';
import { isEmbeddedIframe } from '../utils/backup';

interface InventoryReportBuilderProps {
  month: string;
  onChangeMonth: (nextMonth: string) => void;
  materials: RawMaterial[];
  period: InventoryPeriod;
  previousPeriod: InventoryPeriod | null;
  loading?: boolean;
}

const DEFAULT_OPTIONS: Required<InventoryReportOptions> = {
  scope: 'ALL',
  sortBy: 'code_asc',
  tableFilter: 'all',
  search: '',
  showHeaderSubtitle: false,
  headerSubtitle: '',
  reportTitle: 'Cierre Mensual de Materias Primas',
  authorName: 'Administrador / Auditoría de Cierre',
  reportNotes: '',
  includeKpis: true,
  includeTable: true,
  includeClientColumn: true,
  includeTheoreticalColumns: true,
  includePrevMonthColumns: true,
  includeAdjustments: true,
  includeEntriesDetail: false,
  includeSignatures: true,
};

export const InventoryReportBuilder: React.FC<InventoryReportBuilderProps> = ({
  month,
  onChangeMonth,
  materials,
  period,
  previousPeriod,
  loading = false,
}) => {
  const [opts, setOpts] = useState<Required<InventoryReportOptions>>(DEFAULT_OPTIONS);
  const [downloading, setDownloading] = useState(false);
  const [pdfHint, setPdfHint] = useState(false);

  const prevMonthLabel = formatMonthLabel(getPreviousMonthKey(month));

  const clientCounts = useMemo(
    () => ({
      ALL: materials.length,
      IDC: materials.filter((m) => m.cliente === 'IDC').length,
      KIKIRIKI: materials.filter((m) => m.cliente === 'KIKIRIKI').length,
      FABRICA: materials.filter((m) => m.cliente === 'FABRICA').length,
    }),
    [materials]
  );

  const baseRows = useMemo(
    () => buildConsolidatedRows(materials, period, previousPeriod, opts.scope),
    [materials, period, previousPeriod, opts.scope]
  );

  const visibleRows = useMemo(
    () =>
      filterAndSortInventoryRows(baseRows, {
        sortBy: opts.sortBy,
        tableFilter: opts.tableFilter,
        search: opts.search,
      }),
    [baseRows, opts.sortBy, opts.tableFilter, opts.search]
  );

  const adjustments = useMemo(() => {
    const seen = new Set<string>();
    const list = [];
    for (const r of visibleRows) {
      for (const e of r.entries) {
        if (e.tipo !== 'adjustment' || seen.has(e.id)) continue;
        seen.add(e.id);
        list.push(e);
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [visibleRows]);

  const allEntries = useMemo(() => {
    const seen = new Set<string>();
    const list = [];
    for (const r of visibleRows) {
      for (const e of r.entries) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        list.push(e);
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [visibleRows]);

  const kpis = useMemo(() => {
    const totalFisico = visibleRows.reduce((s, r) => s + r.fisicoQq, 0);
    const totalAjustes = visibleRows.reduce((s, r) => s + r.ajusteQq, 0);
    const totalFinal = visibleRows.reduce((s, r) => s + r.totalFinalQq, 0);
    const hasTheo = visibleRows.some((r) => r.teoricoQq !== null);
    const totalDiffTheo = hasTheo
      ? visibleRows.reduce((s, r) => s + (r.diffTeoricoQq ?? 0), 0)
      : null;
    return { totalFisico, totalAjustes, totalFinal, totalDiffTheo };
  }, [visibleRows]);

  const handleDownloadPdf = () => {
    setDownloading(true);
    try {
      exportInventoryPdfReport(period, visibleRows, opts);
      if (isEmbeddedIframe()) setPdfHint(true);
    } finally {
      setDownloading(false);
    }
  };

  const handleReset = () => {
    setOpts(DEFAULT_OPTIONS);
  };

  const scopeLabel =
    opts.scope === 'ALL'
      ? 'Todos (IDC + KIKIRIKI + Fábrica)'
      : formatInventoryClientLabel(opts.scope);

  const issuedDate = getLocalDateString();
  const issuedTime = getLocalTimeString();

  let secNum = 1;
  const tableSecNum = opts.includeTable ? secNum++ : 0;
  const adjSecNum = opts.includeAdjustments && adjustments.length > 0 ? secNum++ : 0;
  const entriesSecNum = opts.includeEntriesDetail && allEntries.length > 0 ? secNum++ : 0;

  return (
    <div className="space-y-6">
      {/* Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={() => exportInventoryExcelWorkbook(period, visibleRows, opts.scope)}
          disabled={loading || visibleRows.length === 0}
          className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-40 dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
        >
          <FileSpreadsheet className="h-4 w-4 text-[#22C55E]" />
          <span>Descargar Excel</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadPdf}
          disabled={loading || downloading || visibleRows.length === 0}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:opacity-40 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
        >
          <FileDown className="h-4 w-4" />
          <span>{downloading ? 'Generando PDF...' : 'Descargar PDF'}</span>
        </button>

        <button
          type="button"
          onClick={() => window.print()}
          disabled={loading || visibleRows.length === 0}
          className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-40 dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
        >
          <Printer className="h-4 w-4" />
          <span>Imprimir Reporte</span>
        </button>
      </div>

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

      {/* Parameters & Filters Panel */}
      <section className="no-print rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4 dark:border-[#1F2937]">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#0F172A] dark:text-[#F1F5F9]" />
            <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Parámetros y Filtros de Inventario
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
              {visibleRows.length} materia(s) prima(s) en reporte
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
          {/* Left 7 cols: Filters */}
          <div className="space-y-5 lg:col-span-7">
            <div>
              <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Cliente / Origen
              </span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(
                  [
                    ['ALL', `Todos (${clientCounts.ALL})`],
                    ['IDC', `IDC (${clientCounts.IDC})`],
                    ['KIKIRIKI', `KIKIRIKI (${clientCounts.KIKIRIKI})`],
                    ['FABRICA', `Fábrica (${clientCounts.FABRICA})`],
                  ] as Array<[InventoryClientFilter, string]>
                ).map(([val, label]) => {
                  const active = opts.scope === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setOpts((prev) => ({ ...prev, scope: val }))}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? val === 'FABRICA'
                            ? 'border-[#0F766E] bg-[#0F766E] text-white dark:border-[#14B8A6] dark:bg-[#14B8A6] dark:text-[#042F2E]'
                            : 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="inv-report-month"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Mes de cierre
                </label>
                <input
                  id="inv-report-month"
                  type="month"
                  value={month}
                  onChange={(e) => {
                    if (e.target.value) onChangeMonth(e.target.value);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>

              <div>
                <label
                  htmlFor="inv-report-sort"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Orden de las materias primas
                </label>
                <select
                  id="inv-report-sort"
                  value={opts.sortBy}
                  onChange={(e) =>
                    setOpts((prev) => ({ ...prev, sortBy: e.target.value as InventorySortOption }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                >
                  <option value="code_asc">Código (1 → 9)</option>
                  <option value="code_desc">Código (9 → 1)</option>
                  <option value="name_asc">Nombre (A → Z)</option>
                  <option value="name_desc">Nombre (Z → A)</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="inv-report-filter"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Mostrar líneas
                </label>
                <select
                  id="inv-report-filter"
                  value={opts.tableFilter}
                  onChange={(e) =>
                    setOpts((prev) => ({
                      ...prev,
                      tableFilter: e.target.value as InventoryReportTableFilter,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                >
                  <option value="all">Todas las líneas</option>
                  <option value="with_movements">Solo con movimientos</option>
                  <option value="with_diff">Con diferencia vs teórico</option>
                  <option value="with_adjustments">Solo con ajustes</option>
                  <option value="no_theoretical">Sin saldo teórico</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="inv-report-search"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Buscar código o materia prima (opcional)
                </label>
                <div className="relative mt-1.5">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                  <input
                    id="inv-report-search"
                    type="search"
                    value={opts.search}
                    onChange={(e) => setOpts((prev) => ({ ...prev, search: e.target.value }))}
                    placeholder="Ej. 17 o Lysina..."
                    className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2 pl-8 pr-3 text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 cols: Document Customization & Checkboxes */}
          <div className="space-y-4 border-t border-[#E2E8F0] pt-5 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 dark:border-[#1F2937]">
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={opts.showHeaderSubtitle}
                  onChange={(e) =>
                    setOpts((prev) => ({ ...prev, showHeaderSubtitle: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Agregar antetítulo / empresa en el encabezado (opcional)</span>
              </label>

              {opts.showHeaderSubtitle && (
                <input
                  type="text"
                  maxLength={75}
                  value={opts.headerSubtitle}
                  onChange={(e) =>
                    setOpts((prev) => ({ ...prev, headerSubtitle: e.target.value }))
                  }
                  placeholder="Ej. Fábrica de Concentrado · Control de Bodega"
                  className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="inv-report-title"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Título del reporte
              </label>
              <input
                id="inv-report-title"
                type="text"
                maxLength={80}
                value={opts.reportTitle}
                onChange={(e) => setOpts((prev) => ({ ...prev, reportTitle: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <label
                htmlFor="inv-report-author"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Responsable / Emisor
              </label>
              <input
                id="inv-report-author"
                type="text"
                maxLength={50}
                value={opts.authorName}
                onChange={(e) => setOpts((prev) => ({ ...prev, authorName: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <label
                htmlFor="inv-report-notes"
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Nota ejecutiva / Observación de encabezado (opcional)
              </label>
              <textarea
                id="inv-report-notes"
                rows={2}
                maxLength={180}
                value={opts.reportNotes}
                onChange={(e) => setOpts((prev) => ({ ...prev, reportNotes: e.target.value }))}
                placeholder="Ej. Cierre mensual verificado con bodega central..."
                className="mt-1 w-full resize-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Bloques y columnas incluidos en PDF e Impresión
              </span>
              <div className="mt-2 space-y-2 text-xs text-[#0F172A] dark:text-[#F1F5F9]">
                {(
                  [
                    ['includeKpis', 'Tarjetas KPI de Resumen'],
                    ['includeTable', 'Tabla Consolidada de Materias Primas'],
                    ['includeClientColumn', 'Columna Cliente / Origen'],
                    ['includeTheoreticalColumns', 'Columnas Teórico y Diferencia'],
                    ['includePrevMonthColumns', 'Columnas Mes Anterior y Variación'],
                    ['includeAdjustments', 'Detalle de Ajustes Registrados'],
                    ['includeEntriesDetail', 'Detalle de Todos los Conteos e Ingresos'],
                    ['includeSignatures', 'Firmas de Conformidad'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={opts[key]}
                      onChange={(e) =>
                        setOpts((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#0F172A]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Print-Ready Inventory Report Sheet */}
      <article
        id="inventory-report-print-sheet"
        className="print-only-sheet mx-auto max-w-6xl rounded-2xl border border-[#E2E8F0] bg-white p-6 text-[#0F172A] shadow-sm sm:p-8"
      >
        <header className="rounded-xl bg-[#0F172A] px-6 py-5 text-[#F8FAFC]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              {opts.showHeaderSubtitle && opts.headerSubtitle.trim() && (
                <p className="mb-1 text-xs font-medium tracking-wide text-[#F59E0B]">
                  {opts.headerSubtitle.trim()}
                </p>
              )}
              <h2 className="font-display text-xl font-bold tracking-tight">
                {opts.reportTitle.trim() || 'Cierre Mensual de Materias Primas'}
              </h2>
              <p className="mt-1 text-xs text-[#CBD5E1]">
                Periodo: {formatMonthLabel(month)} · Cliente: {scopeLabel} · Estado:{' '}
                {period.status === 'closed' ? 'Cerrado' : 'Abierto'} · Factor kg -&gt; lb: 2.2046
              </p>
            </div>
            <div className="text-right font-mono text-xs text-[#CBD5E1]">
              <p>Emitido: {issuedDate} {issuedTime}</p>
              {opts.authorName.trim() && (
                <p className="mt-0.5">Emisor: {opts.authorName.trim()}</p>
              )}
            </div>
          </div>
        </header>

        {opts.reportNotes.trim() && (
          <div className="mt-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs text-[#334155]">
            <strong>Nota:</strong> {opts.reportNotes.trim()}
          </div>
        )}

        {loading ? (
          <div className="mt-8 space-y-2.5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 w-full animate-pulse rounded-md bg-[#F1F5F9]" />
            ))}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-[#CBD5E1] px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              No hay materias primas que coincidan con los filtros seleccionados.
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              Cambia el mes, el cliente/origen o restablece los filtros arriba.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            {opts.includeKpis && (
              <section className="print-break-inside-avoid grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <p className="text-[11px] font-medium text-[#64748B]">Materias Primas</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A]">
                    {formatNumber(visibleRows.length, 0)}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <p className="text-[11px] font-medium text-[#64748B]">Físico (qq)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#0F172A]">
                    {formatQq(kpis.totalFisico)} qq
                  </p>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <p className="text-[11px] font-medium text-[#64748B]">Ajustes (qq)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#0F172A]">
                    {formatSignedQq(kpis.totalAjustes)}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <p className="text-[11px] font-medium text-[#64748B]">Total Final (qq)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#0F172A]">
                    {formatQq(kpis.totalFinal)} qq
                  </p>
                </div>
                {opts.includeTheoreticalColumns && (
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Dif. vs Teórico</p>
                    <p className="mt-1 font-mono text-xl font-bold text-[#0F172A]">
                      {kpis.totalDiffTheo !== null
                        ? formatSignedQq(kpis.totalDiffTheo)
                        : 'Sin teóricos'}
                    </p>
                  </div>
                )}
              </section>
            )}

            {opts.includeTable && (
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-bold tracking-tight text-[#0F172A] uppercase">
                  {tableSecNum}. Consolidado de Materias Primas ({visibleRows.length})
                </h3>
                <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#0F172A] font-semibold text-[#F8FAFC]">
                        {opts.includeClientColumn && <th className="px-3 py-2.5">Cliente</th>}
                        <th className="px-3 py-2.5">Código</th>
                        <th className="px-3 py-2.5">Materia Prima</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Físico (qq)</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Ajustes (qq)</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Total Final (qq)</th>
                        {opts.includeTheoreticalColumns && (
                          <>
                            <th className="px-3 py-2.5 text-right whitespace-nowrap">Teórico (qq)</th>
                            <th className="px-3 py-2.5 text-right whitespace-nowrap">Dif. Teórico</th>
                          </>
                        )}
                        {opts.includePrevMonthColumns && (
                          <>
                            <th className="px-3 py-2.5 text-right whitespace-nowrap">
                              Mes Ant. ({prevMonthLabel})
                            </th>
                            <th className="px-3 py-2.5 text-right whitespace-nowrap">Var. Mes Ant.</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {visibleRows.map((r) => (
                        <tr key={r.rowKey}>
                          {opts.includeClientColumn && (
                            <td className="px-3 py-2 text-[11px] font-medium whitespace-nowrap text-[#334155]">
                              {formatInventoryClientLabel(r.cliente)}
                            </td>
                          )}
                          <td className="px-3 py-2 font-mono font-medium whitespace-nowrap">
                            {r.codigo}
                          </td>
                          <td className="px-3 py-2 font-medium text-[#0F172A]">{r.nombre}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatQq(r.fisicoQq)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {r.ajusteQq === 0 ? '-' : formatSignedQq(r.ajusteQq)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                            {formatQq(r.totalFinalQq)}
                          </td>
                          {opts.includeTheoreticalColumns && (
                            <>
                              <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {r.teoricoQq !== null ? formatQq(r.teoricoQq) : '-'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {r.diffTeoricoQq !== null
                                  ? `${formatSignedQq(r.diffTeoricoQq)}${r.diffTeoricoPct !== null ? ` (${r.diffTeoricoPct > 0 ? '+' : ''}${formatNumber(r.diffTeoricoPct, 1)}%)` : ''}`
                                  : '-'}
                              </td>
                            </>
                          )}
                          {opts.includePrevMonthColumns && (
                            <>
                              <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {r.mesAnteriorQq !== null ? formatQq(r.mesAnteriorQq) : '-'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {r.varMesAntQq !== null
                                  ? `${formatSignedQq(r.varMesAntQq)}${r.varMesAntPct !== null ? ` (${r.varMesAntPct > 0 ? '+' : ''}${formatNumber(r.varMesAntPct, 1)}%)` : ''}`
                                  : '-'}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {opts.includeAdjustments && adjustments.length > 0 && (
              <section className="print-break-inside-avoid space-y-2.5">
                <h3 className="font-display text-sm font-bold tracking-tight text-[#0F172A] uppercase">
                  {adjSecNum}. Detalle de Ajustes Registrados ({adjustments.length})
                </h3>
                <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-[#B45309] font-semibold text-white">
                        <th className="px-3 py-2 whitespace-nowrap">Fecha</th>
                        <th className="px-3 py-2 whitespace-nowrap">Cliente</th>
                        <th className="px-3 py-2 whitespace-nowrap">Código</th>
                        <th className="px-3 py-2">Materia Prima</th>
                        <th className="px-3 py-2 whitespace-nowrap">Ajuste Original</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Quintales (qq)</th>
                        <th className="px-3 py-2">Motivo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {adjustments.map((e) => (
                        <tr key={e.id}>
                          <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap text-[#64748B]">
                            {e.createdAt.slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {formatInventoryClientLabel(e.cliente)}
                          </td>
                          <td className="px-3 py-2 font-mono whitespace-nowrap">{e.codigo}</td>
                          <td className="px-3 py-2 font-medium">{e.nombre}</td>
                          <td className="px-3 py-2 font-mono whitespace-nowrap">
                            {formatEntryOriginal(e)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatSignedQq(e.totalQq)}
                          </td>
                          <td className="px-3 py-2 text-[#475569]">{e.motivo || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {opts.includeEntriesDetail && allEntries.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-bold tracking-tight text-[#0F172A] uppercase">
                  {entriesSecNum}. Detalle de Movimientos e Ingresos ({allEntries.length})
                </h3>
                <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-[#1E293B] font-semibold text-white">
                        <th className="px-2.5 py-2 whitespace-nowrap">Fecha</th>
                        <th className="px-2.5 py-2 whitespace-nowrap">Tipo</th>
                        <th className="px-2.5 py-2 whitespace-nowrap">Cliente</th>
                        <th className="px-2.5 py-2 whitespace-nowrap">Código</th>
                        <th className="px-2.5 py-2">Materia Prima</th>
                        <th className="px-2.5 py-2 whitespace-nowrap">Original</th>
                        <th className="px-2.5 py-2 text-right whitespace-nowrap">Kg</th>
                        <th className="px-2.5 py-2 text-right whitespace-nowrap">Lb</th>
                        <th className="px-2.5 py-2 text-right whitespace-nowrap">Total (qq)</th>
                        <th className="px-2.5 py-2">Notas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {allEntries.map((e) => (
                        <tr key={e.id}>
                          <td className="px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap text-[#64748B]">
                            {e.createdAt.slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            {e.tipo === 'adjustment' ? 'Ajuste' : e.tipo === 'excel' ? 'Excel' : 'Conteo'}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            {formatInventoryClientLabel(e.cliente)}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">{e.codigo}</td>
                          <td className="px-2.5 py-1.5">{e.nombre}</td>
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">
                            {formatEntryOriginal(e)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatNumber(e.totalKg)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatNumber(e.totalLb)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {e.tipo === 'adjustment' ? formatSignedQq(e.totalQq) : `${formatQq(e.totalQq)} qq`}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#475569]">{e.motivo || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {opts.includeSignatures && (
              <section className="print-break-inside-avoid pt-8">
                <div className="grid grid-cols-2 gap-10 pt-4">
                  <div className="border-t border-[#94A3B8] pt-2 text-center text-xs text-[#64748B]">
                    Responsable de Bodega / Inventario
                  </div>
                  <div className="border-t border-[#94A3B8] pt-2 text-center text-xs text-[#64748B]">
                    {opts.authorName.trim() || 'Administrador / Auditoría de Cierre'}
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </article>
    </div>
  );
};
