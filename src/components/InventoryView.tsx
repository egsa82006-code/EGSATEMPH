import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  ConsolidatedInventoryRow,
  INVENTORY_CLIENTS,
  InventoryClient,
  InventoryClientFilter,
  InventoryEntry,
  InventoryEntryMode,
  InventoryPeriod,
  InventorySortOption,
  RawMaterial,
  WeightUnit,
  buildConsolidatedRows,
  buildInventoryKey,
  computeEntryMeasurement,
  formatEntryOriginal,
  formatInventoryClientLabel,
  formatMonthLabel,
  formatNumber,
  formatQq,
  formatSignedQq,
  getPreviousMonthKey,
  sortConsolidatedRows,
  sortRawMaterials,
} from '../types/rawMaterialInventory';
import {
  InventoryCatalogImportModal,
  ParsedMaterialImportRow,
} from './InventoryCatalogImportModal';
import { InventoryCountsImportModal } from './InventoryCountsImportModal';
import { InventoryAdjustmentModal } from './InventoryAdjustmentModal';
import { ConfirmDialog } from './ConfirmDialog';
import {
  exportInventoryExcelWorkbook,
  exportInventoryPdfReport,
} from '../utils/inventoryExport';

interface InventoryViewProps {
  month: string;
  onChangeMonth: (nextMonth: string) => void;
  materials: RawMaterial[];
  period: InventoryPeriod;
  previousPeriod: InventoryPeriod | null;
  loading: boolean;
  isFirestoreActive: boolean;
  onImportMaterials: (
    items: ParsedMaterialImportRow[],
    mode: 'upsert' | 'skip_existing'
  ) => Promise<{ createdCount: number; updatedCount: number; skippedCount: number }>;
  onDeleteMaterial: (id: string) => Promise<void>;
  onSavePeriod: (next: InventoryPeriod) => Promise<void>;
}

type TableFilter = 'all' | 'with_diff' | 'with_adjustments' | 'no_theoretical';

export const InventoryView: React.FC<InventoryViewProps> = ({
  month,
  onChangeMonth,
  materials,
  period,
  previousPeriod,
  loading,
  isFirestoreActive,
  onImportMaterials,
  onDeleteMaterial,
  onSavePeriod,
}) => {
  const isClosed = period.status === 'closed';
  const prevMonthLabel = formatMonthLabel(getPreviousMonthKey(month));

  // Client filter state (Todos | IDC | KIKIRIKI)
  const [clientFilter, setClientFilter] = useState<InventoryClientFilter>('ALL');

  // Quick Entry state
  const [searchMaterial, setSearchMaterial] = useState('');
  const [selectedMatId, setSelectedMatId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modo, setModo] = useState<InventoryEntryMode>('bags');
  const [tarimas, setTarimas] = useState('1');
  const [bolsas, setBolsas] = useState('10');
  const [cantidad, setCantidad] = useState('45');
  const [unidad, setUnidad] = useState<WeightUnit>('kg');
  const [nota, setNota] = useState('');
  const [entrySaving, setEntrySaving] = useState(false);

  // Quick create material inline form
  const [showCatalogPanel, setShowCatalogPanel] = useState(false);
  const [newMatCode, setNewMatCode] = useState('');
  const [newMatName, setNewMatName] = useState('');
  const [newMatClient, setNewMatClient] = useState<InventoryClient>('FABRICA');
  const [newMatUnit, setNewMatUnit] = useState<WeightUnit>('kg');
  const [newMatBag, setNewMatBag] = useState('');

  // Table state
  const [tableSearch, setTableSearch] = useState('');
  const [tableFilter, setTableFilter] = useState<TableFilter>('all');
  const [tableSort, setTableSort] = useState<InventorySortOption>('code_asc');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [editingTheoKey, setEditingTheoKey] = useState<string | null>(null);
  const [editingTheoVal, setEditingTheoVal] = useState('');

  // Modals & notices
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [countsModalOpen, setCountsModalOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<ConsolidatedInventoryRow | null>(null);
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');

  const scopedMaterials = useMemo(() => {
    if (clientFilter === 'ALL') return materials;
    return materials.filter((m) => m.cliente === clientFilter);
  }, [materials, clientFilter]);

  const selectedMaterial = useMemo(() => {
    if (!selectedMatId) return null;
    return scopedMaterials.find((m) => m.id === selectedMatId) ?? null;
  }, [scopedMaterials, selectedMatId]);

  const sortedCatalogMaterials = useMemo(
    () => sortRawMaterials(scopedMaterials, tableSort),
    [scopedMaterials, tableSort]
  );

  const matchingMaterials = useMemo(() => {
    const q = searchMaterial.trim().toLowerCase();
    const list = !q
      ? sortedCatalogMaterials
      : sortedCatalogMaterials.filter(
          (m) =>
            m.codigo.toLowerCase().includes(q) ||
            m.nombre.toLowerCase().includes(q) ||
            (m.categoria && m.categoria.toLowerCase().includes(q))
        );
    return list.slice(0, 12);
  }, [sortedCatalogMaterials, searchMaterial]);

  const livePreview = useMemo(() => {
    const qtyNum = Number(cantidad);
    const bagsNum = Number(bolsas);
    const palletsNum = Number(tarimas);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) return null;
    if (modo === 'bags' && (!Number.isFinite(bagsNum) || bagsNum <= 0)) return null;
    if (
      modo === 'pallets' &&
      (!Number.isFinite(palletsNum) || palletsNum <= 0 || !Number.isFinite(bagsNum) || bagsNum <= 0)
    ) {
      return null;
    }
    return computeEntryMeasurement({
      modo,
      cantidad: qtyNum,
      bolsas: modo === 'direct' ? undefined : bagsNum,
      tarimas: modo === 'pallets' ? palletsNum : undefined,
      unidad,
      signo: 1,
    });
  }, [modo, tarimas, bolsas, cantidad, unidad]);

  const consolidatedRows = useMemo(
    () =>
      sortConsolidatedRows(
        buildConsolidatedRows(materials, period, previousPeriod, clientFilter),
        tableSort
      ),
    [materials, period, previousPeriod, clientFilter, tableSort]
  );

  const clientMaterialCounts = useMemo(() => {
    return {
      ALL: materials.length,
      IDC: materials.filter((m) => m.cliente === 'IDC').length,
      KIKIRIKI: materials.filter((m) => m.cliente === 'KIKIRIKI').length,
      FABRICA: materials.filter((m) => m.cliente === 'FABRICA').length,
    };
  }, [materials]);

  const filteredRows = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return consolidatedRows.filter((r) => {
      if (q) {
        const hay = `${r.codigo} ${r.nombre} ${r.categoria || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (tableFilter === 'with_diff') {
        return r.diffTeoricoQq !== null && Math.abs(r.diffTeoricoQq) > 0.005;
      }
      if (tableFilter === 'with_adjustments') {
        return r.adjustmentCount > 0;
      }
      if (tableFilter === 'no_theoretical') {
        return r.teoricoQq === null;
      }
      return true;
    });
  }, [consolidatedRows, tableSearch, tableFilter]);

  const toggleColumnSort = (column: 'code' | 'name') => {
    setTableSort((prev) => {
      if (column === 'code') return prev === 'code_asc' ? 'code_desc' : 'code_asc';
      return prev === 'name_asc' ? 'name_desc' : 'name_asc';
    });
  };

  const kpis = useMemo(() => {
    const totalFisico = consolidatedRows.reduce((s, r) => s + r.fisicoQq, 0);
    const totalAjustes = consolidatedRows.reduce((s, r) => s + r.ajusteQq, 0);
    const totalFinal = consolidatedRows.reduce((s, r) => s + r.totalFinalQq, 0);
    const totalPrev = previousPeriod
      ? consolidatedRows.reduce((s, r) => s + (r.mesAnteriorQq ?? 0), 0)
      : null;
    const hasTheo = consolidatedRows.some((r) => r.teoricoQq !== null);
    const totalDiffTheo = hasTheo
      ? consolidatedRows.reduce((s, r) => s + (r.diffTeoricoQq ?? 0), 0)
      : null;
    return { totalFisico, totalAjustes, totalFinal, totalPrev, totalDiffTheo };
  }, [consolidatedRows, previousPeriod]);

  const handleSelectMaterial = (mat: RawMaterial) => {
    setSelectedMatId(mat.id);
    setSearchMaterial(
      `${mat.cliente ? `[${formatInventoryClientLabel(mat.cliente)}] ` : ''}${mat.codigo} · ${mat.nombre}`
    );
    setUnidad(mat.unidadBase);
    if (mat.pesoPorBolsa && mat.pesoPorBolsa > 0) {
      setCantidad(String(mat.pesoPorBolsa));
    }
    setPickerOpen(false);
  };

  const handleAddQuickEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorNotice('');
    setStatusNotice('');
    if (isClosed) {
      setErrorNotice('Este mes está cerrado. Reábrelo para registrar nuevos conteos.');
      return;
    }
    const targetMat =
      selectedMaterial ??
      scopedMaterials.find(
        (m) =>
          m.codigo.toLowerCase() === searchMaterial.trim().toLowerCase() ||
          m.nombre.toLowerCase() === searchMaterial.trim().toLowerCase()
      );
    if (!targetMat) {
      setErrorNotice(
        'Selecciona una materia prima del catálogo (puedes buscar por código o nombre, o subir el catálogo del cliente en Configuraciones).'
      );
      return;
    }
    if (!livePreview) {
      setErrorNotice('Ingresa cantidades mayores que cero.');
      return;
    }

    setEntrySaving(true);
    try {
      const entry: InventoryEntry = {
        id: `CNT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        codigo: targetMat.codigo,
        nombre: targetMat.nombre,
        ...(targetMat.cliente ? { cliente: targetMat.cliente } : {}),
        tipo: 'count',
        modo,
        signo: 1,
        ...(modo === 'pallets' ? { tarimas: Number(tarimas) } : {}),
        ...(modo !== 'direct' ? { bolsas: Number(bolsas) } : {}),
        cantidad: Number(cantidad),
        unidad,
        totalKg: livePreview.totalKg,
        totalLb: livePreview.totalLb,
        totalQq: livePreview.totalQq,
        resumenOriginal: livePreview.resumenOriginal,
        ...(nota.trim() ? { motivo: nota.trim().slice(0, 240) } : {}),
        createdAt: new Date().toISOString(),
      };
      await onSavePeriod({
        ...period,
        entries: [entry, ...period.entries],
      });
      setStatusNotice(
        `Agregado ${targetMat.cliente ? `[${formatInventoryClientLabel(targetMat.cliente)}] ` : ''}${targetMat.codigo} · ${formatQq(entry.totalQq)} qq (${entry.resumenOriginal}).`
      );
      setNota('');
      setSelectedMatId('');
      setSearchMaterial('');
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo guardar el conteo.');
    } finally {
      setEntrySaving(false);
    }
  };

  const handleAddSingleMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorNotice('');
    if (!newMatCode.trim() || !newMatName.trim()) {
      setErrorNotice('Ingresa código y nombre de la materia prima.');
      return;
    }
    const targetClient: InventoryClient = clientFilter === 'ALL' ? newMatClient : clientFilter;
    try {
      const bagNum = Number(newMatBag);
      const res = await onImportMaterials(
        [
          {
            codigo: newMatCode.trim(),
            nombre: newMatName.trim(),
            cliente: targetClient,
            unidadBase: newMatUnit,
            ...(Number.isFinite(bagNum) && bagNum > 0 ? { pesoPorBolsa: bagNum } : {}),
          },
        ],
        'upsert'
      );
      setStatusNotice(
        res.createdCount > 0
          ? `Materia prima ${newMatCode.trim()} agregada a ${formatInventoryClientLabel(targetClient)}.`
          : `Materia prima ${newMatCode.trim()} actualizada en ${formatInventoryClientLabel(targetClient)}.`
      );
      setNewMatCode('');
      setNewMatName('');
      setNewMatBag('');
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo agregar la materia prima.');
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (isClosed) return;
    setErrorNotice('');
    try {
      await onSavePeriod({
        ...period,
        entries: period.entries.filter((e) => e.id !== entryId),
      });
      setStatusNotice('Movimiento eliminado del cierre mensual.');
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo eliminar el movimiento.');
    }
  };

  const handleSaveTheoretical = async (row: ConsolidatedInventoryRow) => {
    if (isClosed) return;
    const key = buildInventoryKey(row.codigo, row.cliente);
    const raw = editingTheoVal.trim().replace(',', '.');
    const nextTheo = { ...(period.theoreticals || {}) };
    if (raw === '') {
      delete nextTheo[key];
      if (!row.cliente) delete nextTheo[row.codigo.trim().toUpperCase()];
    } else {
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        setErrorNotice('El saldo teórico debe ser un número mayor o igual a 0.');
        return;
      }
      nextTheo[key] = num;
    }
    try {
      await onSavePeriod({ ...period, theoreticals: nextTheo });
      setEditingTheoKey(null);
      setEditingTheoVal('');
      setStatusNotice(
        `Saldo teórico actualizado para ${row.cliente ? `[${formatInventoryClientLabel(row.cliente)}] ` : ''}${row.codigo}.`
      );
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo guardar el saldo teórico.');
    }
  };

  const handleApplyAdjustment = async (entry: InventoryEntry) => {
    await onSavePeriod({
      ...period,
      entries: [entry, ...period.entries],
    });
    setStatusNotice(
      `Ajuste registrado en ${entry.cliente ? `[${formatInventoryClientLabel(entry.cliente)}] ` : ''}${entry.codigo}: ${formatSignedQq(entry.totalQq)} (${entry.motivo}).`
    );
  };

  const handleToggleLockMonth = async () => {
    setLockBusy(true);
    setErrorNotice('');
    try {
      const nowIso = new Date().toISOString();
      if (isClosed) {
        await onSavePeriod({ ...period, status: 'open', reopenedAt: nowIso });
        setStatusNotice(`Periodo ${formatMonthLabel(month)} reabierto para edición.`);
      } else {
        await onSavePeriod({ ...period, status: 'closed', closedAt: nowIso });
        setStatusNotice(`Periodo ${formatMonthLabel(month)} cerrado y bloqueado.`);
      }
      setConfirmLockOpen(false);
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo cambiar el estado del mes.');
    } finally {
      setLockBusy(false);
    }
  };

  const toggleExpand = (rowKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  return (
    <div className="space-y-5">
      {/* Top Controls Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Filtrar por cliente"
            className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-[#1F2937] dark:bg-[#0B1120]"
          >
            {(
              [
                ['ALL', `Todos (${clientMaterialCounts.ALL})`],
                ['IDC', `IDC (${clientMaterialCounts.IDC})`],
                ['KIKIRIKI', `KIKIRIKI (${clientMaterialCounts.KIKIRIKI})`],
                ['FABRICA', `Fábrica (${clientMaterialCounts.FABRICA})`],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={clientFilter === val}
                onClick={() => {
                  setClientFilter(val);
                  setSelectedMatId('');
                  setSearchMaterial('');
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  clientFilter === val
                    ? val === 'FABRICA'
                      ? 'bg-[#0F766E] text-white shadow-xs dark:bg-[#14B8A6] dark:text-[#042F2E]'
                      : 'bg-[#2563EB] text-white shadow-xs dark:bg-[#3B82F6]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="month"
            aria-label="Mes de cierre"
            value={month}
            onChange={(e) => {
              if (e.target.value) onChangeMonth(e.target.value);
            }}
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 font-mono text-xs font-medium text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
          />
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {formatMonthLabel(month)} · vs {prevMonthLabel} ·{' '}
            {isFirestoreActive ? 'Firestore' : 'Local'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCatalogModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Importar Catálogo</span>
          </button>
          <button
            type="button"
            disabled={isClosed}
            onClick={() => setCountsModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#22C55E]" />
            <span>Importar Conteos</span>
          </button>
          <button
            type="button"
            disabled={consolidatedRows.length === 0}
            onClick={() => exportInventoryExcelWorkbook(period, consolidatedRows, clientFilter)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <Download className="h-3.5 w-3.5 text-[#22C55E]" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            disabled={consolidatedRows.length === 0}
            onClick={() => exportInventoryPdfReport(period, consolidatedRows, clientFilter)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmLockOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition-colors ${
              isClosed
                ? 'bg-[#B45309] hover:bg-[#92400E] dark:bg-[#D97706]'
                : 'bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]'
            }`}
          >
            {isClosed ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span>{isClosed ? 'Reabrir Mes' : 'Cerrar Mes'}</span>
          </button>
        </div>
      </section>

      {statusNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-4 py-2.5 text-xs text-[#15803D] dark:text-[#4ADE80]"
        >
          <span>{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice('')} className="hover:underline">
            Cerrar
          </button>
        </div>
      )}

      {errorNotice && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]"
        >
          <span>{errorNotice}</span>
          <button type="button" onClick={() => setErrorNotice('')} className="hover:underline">
            Cerrar
          </button>
        </div>
      )}

      {/* KPI Row */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Materias Primas</div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {scopedMaterials.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {consolidatedRows.length} en el cierre ·{' '}
            {consolidatedRows.reduce((s, r) => s + r.entryCount, 0)} mov.
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Total Final (qq)</div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {formatQq(kpis.totalFinal)} <span className="text-base font-medium">qq</span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
            Físico {formatQq(kpis.totalFisico)} · Ajustes {formatSignedQq(kpis.totalAjustes)}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Dif. Físico vs Teórico</div>
          <div
            className={`mt-2 font-mono text-3xl font-semibold tabular-nums ${
              kpis.totalDiffTheo === null
                ? 'text-[#64748B] dark:text-[#94A3B8]'
                : Math.abs(kpis.totalDiffTheo) < 0.01
                ? 'text-[#15803D] dark:text-[#4ADE80]'
                : kpis.totalDiffTheo > 0
                ? 'text-[#2563EB] dark:text-[#60A5FA]'
                : 'text-[#B91C1C] dark:text-[#F87171]'
            }`}
          >
            {kpis.totalDiffTheo !== null ? formatSignedQq(kpis.totalDiffTheo) : '—'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {kpis.totalPrev !== null
              ? `Mes ant.: ${formatQq(kpis.totalPrev)} qq`
              : `Sin cierre en ${prevMonthLabel}`}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Estado del Mes</div>
          <div
            className={`mt-2 font-display text-3xl font-semibold ${
              isClosed
                ? 'text-[#B45309] dark:text-[#FBBF24]'
                : 'text-[#15803D] dark:text-[#4ADE80]'
            }`}
          >
            {isClosed ? 'Cerrado' : 'Abierto'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            Factor: 1 kg = 2.2046 lb · 1 qq = 100 lb
          </div>
        </div>
      </section>

      {/* Ingreso Rápido */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Ingreso Rápido
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Busca por código o nombre y digita en lb, kg o quintales; el total siempre se guarda en quintales (qq).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCatalogPanel((prev) => !prev)}
            className="text-xs font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]"
          >
            {showCatalogPanel
              ? 'Ocultar catálogo'
              : `Gestionar catálogo (${scopedMaterials.length})`}
          </button>
        </div>

        <form onSubmit={handleAddQuickEntry} className="mt-4 space-y-4">
          <div className="grid gap-3 lg:grid-cols-12">
            {/* Searchable Material Picker */}
            <div className="relative lg:col-span-4">
              <label
                htmlFor="inv-mat-search"
                className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]"
              >
                Materia prima (código o nombre)
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                <input
                  id="inv-mat-search"
                  type="text"
                  disabled={isClosed}
                  value={searchMaterial}
                  onFocus={() => setPickerOpen(true)}
                  onBlur={() => setTimeout(() => setPickerOpen(false), 160)}
                  onChange={(e) => {
                    setSearchMaterial(e.target.value);
                    setSelectedMatId('');
                    setPickerOpen(true);
                  }}
                  placeholder={
                    scopedMaterials.length === 0
                      ? clientFilter === 'ALL'
                        ? 'Sube los catálogos de Fábrica, IDC o KIKIRIKI...'
                        : `Sin códigos cargados para ${formatInventoryClientLabel(clientFilter)}...`
                      : 'Ej. 6 o Maíz Amarillo...'
                  }
                  className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2 pl-8 pr-3 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
              {pickerOpen && matchingMaterials.length > 0 && (
                <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white shadow-lg dark:border-[#273549] dark:bg-[#111827]">
                  {matchingMaterials.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectMaterial(m);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                    >
                      <span className="truncate">
                        {m.cliente && (
                          <span
                            className={`mr-1.5 font-mono text-[10px] font-semibold ${
                              m.cliente === 'FABRICA'
                                ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                                : 'text-[#2563EB] dark:text-[#60A5FA]'
                            }`}
                          >
                            [{formatInventoryClientLabel(m.cliente)}]
                          </span>
                        )}
                        <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {m.codigo}
                        </span>
                        <span className="text-[#64748B] dark:text-[#94A3B8]"> · {m.nombre}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {m.pesoPorBolsa ? `${m.pesoPorBolsa} ${m.unidadBase}` : m.unidadBase}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Mode Segmented Toggle */}
            <div className="lg:col-span-3">
              <span className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Forma de ingreso
              </span>
              <div className="mt-1 flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-[#1F2937] dark:bg-[#0B1120]">
                {(
                  [
                    ['bags', 'Bolsas'],
                    ['pallets', 'Tarimas'],
                    ['direct', 'Directo'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    disabled={isClosed}
                    onClick={() => setModo(val)}
                    className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      modo === val
                        ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Numeric Inputs */}
            <div className="flex flex-wrap items-end gap-2 lg:col-span-5">
              {modo === 'pallets' && (
                <div className="w-20">
                  <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Tarimas
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    disabled={isClosed}
                    value={tarimas}
                    onChange={(e) => setTarimas(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                </div>
              )}
              {modo !== 'direct' && (
                <div className="w-24">
                  <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    {modo === 'pallets' ? 'Bolsas/tar.' : 'Bolsas'}
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    disabled={isClosed}
                    value={bolsas}
                    onChange={(e) => setBolsas(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                </div>
              )}
              <div className="min-w-[84px] flex-1">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  {modo === 'direct' ? 'Cantidad' : 'Peso/bolsa'}
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  disabled={isClosed}
                  value={cantidad}
                  onChange={(e) => setCantidad(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>

              <div>
                <span className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Unidad
                </span>
                <div className="mt-1 flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-[#1F2937] dark:bg-[#0B1120]">
                  {(['lb', 'kg', 'qq'] as WeightUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      disabled={isClosed}
                      onClick={() => setUnidad(u)}
                      className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-semibold transition-colors ${
                        unidad === u
                          ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                          : 'text-[#64748B] dark:text-[#94A3B8]'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-3">
              <input
                type="text"
                disabled={isClosed}
                maxLength={240}
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                placeholder="Nota opcional (ej. Bodega 2, estiba norte...)"
                className="w-full max-w-xs rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
              {livePreview && (
                <div className="rounded-lg border border-[#22C55E]/35 bg-[#22C55E]/10 px-3 py-1.5 font-mono text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
                  {formatNumber(livePreview.totalKg)} kg → {formatNumber(livePreview.totalLb)} lb →{' '}
                  <strong>{formatQq(livePreview.totalQq)} qq</strong>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isClosed || entrySaving || !livePreview}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-40 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{entrySaving ? 'Guardando...' : 'Agregar'}</span>
            </button>
          </div>
        </form>

        {/* Inline Catalog Manager */}
        {showCatalogPanel && (
          <div className="mt-5 border-t border-[#E2E8F0] pt-4 dark:border-[#1F2937]">
            <form
              onSubmit={handleAddSingleMaterial}
              className="flex flex-wrap items-end gap-2.5"
            >
              <div className="w-32">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Código
                </label>
                <input
                  type="text"
                  required
                  value={newMatCode}
                  onChange={(e) => setNewMatCode(e.target.value)}
                  placeholder="MP-010"
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
              <div className="min-w-[180px] flex-1">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Nombre de materia prima
                </label>
                <input
                  type="text"
                  required
                  value={newMatName}
                  onChange={(e) => setNewMatName(e.target.value)}
                  placeholder="Harina de Pescado"
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
              <div className="w-24">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Unidad
                </label>
                <select
                  value={newMatUnit}
                  onChange={(e) => setNewMatUnit(e.target.value as WeightUnit)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                >
                  <option value="kg">kg</option>
                  <option value="lb">lb</option>
                  <option value="qq">qq</option>
                </select>
              </div>
              <div className="w-28">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Peso bolsa (opc.)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={newMatBag}
                  onChange={(e) => setNewMatBag(e.target.value)}
                  placeholder="45"
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
              {clientFilter === 'ALL' && (
                <div className="w-28">
                  <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Cliente
                  </label>
                  <select
                    value={newMatClient}
                    onChange={(e) => setNewMatClient(e.target.value as InventoryClient)}
                    className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  >
                    {INVENTORY_CLIENTS.map((c) => (
                      <option key={c} value={c}>
                        {formatInventoryClientLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button
                type="submit"
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
              >
                Guardar MP
              </button>
            </form>

            {sortedCatalogMaterials.length > 0 && (
              <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-[#E2E8F0] dark:border-[#1F2937]">
                <table className="w-full border-collapse text-left text-xs">
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                    {sortedCatalogMaterials.map((m) => (
                      <tr key={m.id}>
                        <td
                          className={`px-3 py-1.5 font-mono text-[11px] font-semibold ${
                            m.cliente === 'FABRICA'
                              ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                              : 'text-[#2563EB] dark:text-[#60A5FA]'
                          }`}
                        >
                          {formatInventoryClientLabel(m.cliente)}
                        </td>
                        <td className="px-3 py-1.5 font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {m.codigo}
                        </td>
                        <td className="px-3 py-1.5 text-[#475569] dark:text-[#CBD5E1]">
                          {m.nombre}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[#64748B] dark:text-[#94A3B8]">
                          {m.pesoPorBolsa ? `${m.pesoPorBolsa} ${m.unidadBase}` : m.unidadBase}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteMaterial(m.id)}
                            aria-label={`Eliminar ${m.codigo}`}
                            className="rounded p-1 text-[#64748B] hover:text-[#EF4444]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Consolidated Monthly Table */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1F2937]">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Cierre Mensual de Materias Primas
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Haz clic en una fila para desplegar cada conteo y ajuste registrado. Comparación automática contra saldo teórico y {prevMonthLabel}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Ordenar materias primas"
              value={tableSort}
              onChange={(e) => setTableSort(e.target.value as InventorySortOption)}
              className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
            >
              <option value="code_asc">Orden: Código (1 → 9)</option>
              <option value="code_desc">Orden: Código (9 → 1)</option>
              <option value="name_asc">Orden: Nombre (A → Z)</option>
              <option value="name_desc">Orden: Nombre (Z → A)</option>
            </select>
            <select
              aria-label="Filtrar filas"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value as TableFilter)}
              className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
            >
              <option value="all">Todas las líneas</option>
              <option value="with_diff">Con diferencia vs teórico</option>
              <option value="with_adjustments">Con ajustes</option>
              <option value="no_theoretical">Sin teórico</option>
            </select>
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
              <input
                type="search"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Buscar código o materia..."
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-1.5 pl-8 pr-3 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2.5 p-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 w-full animate-pulse rounded-md bg-[#F1F5F9] dark:bg-[#0B1120]" />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              Aún no hay conteos registrados en {formatMonthLabel(month)}.
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Importa tu catálogo desde Excel o digita un ingreso arriba para comenzar el cierre mensual.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  <th className="w-8 px-2 py-3" />
                  <th className="px-3 py-3 whitespace-nowrap">Cliente</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('code')}
                      className="inline-flex items-center gap-1 font-medium hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                    >
                      <span>Código</span>
                      {tableSort === 'code_asc' ? (
                        <ArrowUp className="h-3 w-3 text-[#3B82F6]" aria-hidden="true" />
                      ) : tableSort === 'code_desc' ? (
                        <ArrowDown className="h-3 w-3 text-[#3B82F6]" aria-hidden="true" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />
                      )}
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('name')}
                      className="inline-flex items-center gap-1 font-medium hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                    >
                      <span>Materia Prima</span>
                      {tableSort === 'name_asc' ? (
                        <ArrowUp className="h-3 w-3 text-[#3B82F6]" aria-hidden="true" />
                      ) : tableSort === 'name_desc' ? (
                        <ArrowDown className="h-3 w-3 text-[#3B82F6]" aria-hidden="true" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />
                      )}
                    </button>
                  </th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Físico (qq)</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Ajustes (qq)</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Total (qq)</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Teórico (qq)</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Dif. Teórico</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Mes Ant.</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Var. Mes Ant.</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                {filteredRows.map((row) => {
                  const expanded = expandedKeys.has(row.rowKey);
                  const isEditingTheo = editingTheoKey === row.rowKey;

                  return (
                    <React.Fragment key={row.rowKey}>
                      <tr className="transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#162033]/70">
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExpand(row.rowKey)}
                            aria-label={`Ver detalle de ${row.codigo}`}
                            className="rounded p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
                          >
                            {expanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                        <td
                          className={`px-3 py-2.5 font-mono text-[11px] font-semibold whitespace-nowrap ${
                            row.cliente === 'FABRICA'
                              ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                              : 'text-[#2563EB] dark:text-[#60A5FA]'
                          }`}
                        >
                          {formatInventoryClientLabel(row.cliente)}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-medium whitespace-nowrap text-[#0F172A] dark:text-[#E2E8F0]">
                          {row.codigo}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {row.nombre}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {row.entryCount} mov.
                            {row.adjustmentCount > 0 ? ` · ${row.adjustmentCount} ajuste(s)` : ''}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#475569] dark:text-[#CBD5E1]">
                          {formatQq(row.fisicoQq)}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                            row.ajusteQq === 0
                              ? 'text-[#64748B] dark:text-[#94A3B8]'
                              : row.ajusteQq > 0
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : 'text-[#B91C1C] dark:text-[#F87171]'
                          }`}
                        >
                          {row.ajusteQq === 0 ? '—' : formatSignedQq(row.ajusteQq)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-[#0F172A] dark:text-[#F1F5F9]">
                          {formatQq(row.totalFinalQq)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {isEditingTheo ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                autoFocus
                                value={editingTheoVal}
                                onChange={(e) => setEditingTheoVal(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleSaveTheoretical(row);
                                  if (e.key === 'Escape') setEditingTheoKey(null);
                                }}
                                className="w-20 rounded border border-[#3B82F6] bg-white px-1.5 py-0.5 text-right font-mono text-xs text-[#0F172A] outline-none dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveTheoretical(row)}
                                className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA]"
                              >
                                OK
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => {
                                setEditingTheoKey(row.rowKey);
                                setEditingTheoVal(
                                  row.teoricoQq !== null ? String(row.teoricoQq) : ''
                                );
                              }}
                              title="Editar saldo teórico en qq"
                              className="text-[#475569] underline-offset-2 hover:underline disabled:no-underline dark:text-[#CBD5E1]"
                            >
                              {row.teoricoQq !== null ? formatQq(row.teoricoQq) : 'Definir'}
                            </button>
                          )}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                            row.diffTeoricoQq === null
                              ? 'text-[#64748B] dark:text-[#94A3B8]'
                              : Math.abs(row.diffTeoricoQq) < 0.01
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : row.diffTeoricoQq > 0
                              ? 'text-[#2563EB] dark:text-[#60A5FA]'
                              : 'text-[#B91C1C] dark:text-[#F87171]'
                          }`}
                        >
                          {row.diffTeoricoQq !== null ? (
                            <>
                              {formatSignedQq(row.diffTeoricoQq)}
                              {row.diffTeoricoPct !== null && (
                                <span className="ml-1 text-[10px] opacity-80">
                                  ({row.diffTeoricoPct > 0 ? '+' : ''}
                                  {formatNumber(row.diffTeoricoPct, 1)}%)
                                </span>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#64748B] dark:text-[#94A3B8]">
                          {row.mesAnteriorQq !== null ? formatQq(row.mesAnteriorQq) : '—'}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#64748B] dark:text-[#94A3B8]">
                          {row.varMesAntQq !== null ? formatSignedQq(row.varMesAntQq) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isClosed}
                            onClick={() => setAdjustTarget(row)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#0F172A] transition-colors hover:border-[#F59E0B] hover:text-[#B45309] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:text-[#FBBF24]"
                            title="Registrar ajuste"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            <span>Ajuste</span>
                          </button>
                        </td>
                      </tr>

                      {expanded && (
                        <tr className="bg-[#F8FAFC]/80 dark:bg-[#0B1120]/70">
                          <td colSpan={12} className="px-6 py-3">
                            {row.entries.length === 0 ? (
                              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                                Sin movimientos en este periodo (solo referencia teórica o de mes anterior).
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {row.entries.map((entry) => (
                                  <div
                                    key={entry.id}
                                    className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0]/70 py-1.5 text-xs last:border-b-0 dark:border-[#1F2937]"
                                  >
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                      <span
                                        className={`font-medium ${
                                          entry.tipo === 'adjustment'
                                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                                            : entry.tipo === 'excel'
                                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                                            : 'text-[#2563EB] dark:text-[#60A5FA]'
                                        }`}
                                      >
                                        {entry.tipo === 'adjustment'
                                          ? 'Ajuste'
                                          : entry.tipo === 'excel'
                                          ? 'Excel'
                                          : 'Conteo'}
                                      </span>
                                      <span className="font-mono text-[#0F172A] dark:text-[#E2E8F0]">
                                        {formatEntryOriginal(entry)}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                        ({formatNumber(entry.totalKg)} kg · {formatNumber(entry.totalLb)} lb)
                                      </span>
                                      {entry.motivo && (
                                        <span className="text-[#475569] dark:text-[#CBD5E1]">
                                          · {entry.motivo}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-3">
                                      <span
                                        className={`font-mono font-semibold tabular-nums ${
                                          entry.totalQq < 0
                                            ? 'text-[#B91C1C] dark:text-[#F87171]'
                                            : 'text-[#0F172A] dark:text-[#F1F5F9]'
                                        }`}
                                      >
                                        {entry.tipo === 'adjustment'
                                          ? formatSignedQq(entry.totalQq)
                                          : `${formatQq(entry.totalQq)} qq`}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                        {entry.createdAt.slice(0, 16).replace('T', ' ')}
                                      </span>
                                      {!isClosed && (
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteEntry(entry.id)}
                                          aria-label="Eliminar movimiento"
                                          className="rounded p-1 text-[#64748B] hover:text-[#EF4444]"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <InventoryCatalogImportModal
        open={catalogModalOpen}
        fixedClient={clientFilter === 'ALL' ? undefined : clientFilter}
        onClose={() => setCatalogModalOpen(false)}
        onConfirmImport={async (items, mode) => {
          const res = await onImportMaterials(items, mode);
          setStatusNotice(
            `Catálogo actualizado: ${res.createdCount} agregado(s), ${res.updatedCount} actualizado(s), ${res.skippedCount} omitido(s).`
          );
          return res;
        }}
      />

      <InventoryCountsImportModal
        open={countsModalOpen}
        materials={scopedMaterials}
        activeClient={clientFilter === 'ALL' ? undefined : clientFilter}
        onClose={() => setCountsModalOpen(false)}
        onConfirmImport={async (importedEntries, theoUpdates) => {
          await onSavePeriod({
            ...period,
            entries: [...importedEntries, ...period.entries],
            theoreticals: { ...period.theoreticals, ...theoUpdates },
          });
          setStatusNotice(
            `Importados ${importedEntries.length} conteo(s) y ${Object.keys(theoUpdates).length} saldo(s) teórico(s) desde Excel.`
          );
        }}
      />

      {adjustTarget && (
        <InventoryAdjustmentModal
          key={adjustTarget.rowKey}
          open={Boolean(adjustTarget)}
          codigo={adjustTarget.codigo}
          nombre={adjustTarget.nombre}
          cliente={adjustTarget.cliente}
          defaultUnit={adjustTarget.unidadBase}
          defaultBagWeight={adjustTarget.pesoPorBolsa}
          currentTotalQq={adjustTarget.totalFinalQq}
          onClose={() => setAdjustTarget(null)}
          onConfirm={handleApplyAdjustment}
        />
      )}

      <ConfirmDialog
        open={confirmLockOpen}
        title={
          isClosed
            ? `Reabrir cierre de ${formatMonthLabel(month)}`
            : `Cerrar inventario de ${formatMonthLabel(month)}`
        }
        description={
          isClosed
            ? 'Al reabrir el mes podrás agregar conteos, importar Excel, editar teóricos o registrar ajustes nuevamente.'
            : 'Al cerrar el mes el periodo quedará bloqueado para evitar modificaciones accidentales. Podrás reabrirlo como Administrador si lo necesitas.'
        }
        details={[
          `Total final: ${formatQq(kpis.totalFinal)} qq`,
          `Materias primas en cierre: ${consolidatedRows.length}`,
          `Movimientos registrados: ${period.entries.length}`,
        ]}
        confirmLabel={isClosed ? 'Sí, Reabrir Mes' : 'Sí, Cerrar Mes'}
        loading={lockBusy}
        onConfirm={handleToggleLockMonth}
        onCancel={() => setConfirmLockOpen(false)}
      />
    </div>
  );
};
