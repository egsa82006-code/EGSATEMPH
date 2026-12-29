import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  INVENTORY_CLIENTS,
  InventoryClient,
  InventoryClientFilter,
  InventoryEntryMode,
  RawMaterial,
  WeeklyInventoryEntry,
  WeightUnit,
  compareByCode,
  computeEntryMeasurement,
  formatInventoryClientLabel,
  formatNumber,
  formatQq,
  formatWeekLabel,
  getIsoWeekKey,
  getWeekDateOptions,
  round4,
  sortRawMaterials,
} from '../types/rawMaterialInventory';
import type { CreateWeeklyEntryPayload } from './WeeklyInventoryOperatorView';

interface AssignPendingPayload {
  entryIds: string[];
  codigo: string;
  nombre: string;
  cliente: InventoryClient;
  unidadBase: WeightUnit;
  pesoPorBolsa?: number;
}

interface WeeklyInventoryAdminViewProps {
  materials: RawMaterial[];
  entries: WeeklyInventoryEntry[];
  loading: boolean;
  onAssignToCatalog: (payload: AssignPendingPayload) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onAddEntry: (entry: CreateWeeklyEntryPayload) => Promise<void>;
}

interface PendingGroup {
  key: string;
  nombre: string;
  cliente?: InventoryClient;
  entryIds: string[];
  weeks: string[];
  totalQq: number;
  latestNote?: string;
}

interface GroupedWeeklyRow {
  groupKey: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  pendienteCatalogo: boolean;
  totalQq: number;
  totalKg: number;
  totalLb: number;
  entries: WeeklyInventoryEntry[];
}

export const WeeklyInventoryAdminView: React.FC<WeeklyInventoryAdminViewProps> = ({
  materials,
  entries,
  loading,
  onAssignToCatalog,
  onDeleteEntry,
  onAddEntry,
}) => {
  const weekOptions = useMemo(() => {
    const base = getWeekDateOptions(16);
    const seen = new Set(base.map((w) => w.key));
    for (const e of entries) {
      if (e.weekKey && !seen.has(e.weekKey)) {
        seen.add(e.weekKey);
        base.push({ key: e.weekKey, label: formatWeekLabel(e.weekKey) });
      }
    }
    return base.sort((a, b) => b.key.localeCompare(a.key));
  }, [entries]);

  const [selectedWeek, setSelectedWeek] = useState<string>(() => getIsoWeekKey());
  const [clientFilter, setClientFilter] = useState<InventoryClientFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Quick admin entry
  const [quickOpen, setQuickOpen] = useState<boolean>(false);
  const [quickMaterialId, setQuickMaterialId] = useState<string>('');
  const [quickMode, setQuickMode] = useState<InventoryEntryMode>('bags');
  const [quickPallets, setQuickPallets] = useState<string>('1');
  const [quickBags, setQuickBags] = useState<string>('10');
  const [quickAmount, setQuickAmount] = useState<string>('45');
  const [quickUnit, setQuickUnit] = useState<WeightUnit>('kg');
  const [quickNote, setQuickNote] = useState<string>('');
  const [quickSaving, setQuickSaving] = useState<boolean>(false);

  // Assign modal state
  const [assignTarget, setAssignTarget] = useState<PendingGroup | null>(null);
  const [assignCode, setAssignCode] = useState<string>('');
  const [assignName, setAssignName] = useState<string>('');
  const [assignClient, setAssignClient] = useState<InventoryClient>('FABRICA');
  const [assignUnit, setAssignUnit] = useState<WeightUnit>('kg');
  const [assignBagWeight, setAssignBagWeight] = useState<string>('');
  const [assigning, setAssigning] = useState<boolean>(false);

  // Pending unregistered materials across ALL weeks
  const pendingGroups = useMemo<PendingGroup[]>(() => {
    const map = new Map<string, PendingGroup>();
    for (const e of entries) {
      if (!e.pendienteCatalogo) continue;
      const key = `${e.nombre.trim().toLowerCase()}|${e.cliente ?? ''}`;
      const existing = map.get(key);
      if (existing) {
        existing.entryIds.push(e.id);
        existing.totalQq = round4(existing.totalQq + e.totalQq);
        if (!existing.weeks.includes(e.weekKey)) existing.weeks.push(e.weekKey);
        if (!existing.latestNote && e.motivo) existing.latestNote = e.motivo;
      } else {
        map.set(key, {
          key,
          nombre: e.nombre,
          cliente: e.cliente,
          entryIds: [e.id],
          weeks: [e.weekKey],
          totalQq: round4(e.totalQq),
          latestNote: e.motivo,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [entries]);

  const weekEntries = useMemo(() => {
    return entries.filter((e) => e.weekKey === selectedWeek);
  }, [entries, selectedWeek]);

  const clientCounts = useMemo(() => {
    const counts: Record<InventoryClientFilter, number> = {
      ALL: weekEntries.length,
      IDC: 0,
      KIKIRIKI: 0,
      FABRICA: 0,
    };
    for (const e of weekEntries) {
      if (e.cliente && e.cliente in counts) counts[e.cliente]++;
    }
    return counts;
  }, [weekEntries]);

  const groupedRows = useMemo<GroupedWeeklyRow[]>(() => {
    const filtered = weekEntries
      .filter((e) => clientFilter === 'ALL' || e.cliente === clientFilter)
      .filter((e) => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return true;
        return (
          e.codigo.toLowerCase().includes(q) ||
          e.nombre.toLowerCase().includes(q) ||
          (e.cliente && formatInventoryClientLabel(e.cliente).toLowerCase().includes(q))
        );
      });

    const map = new Map<string, GroupedWeeklyRow>();
    for (const e of filtered) {
      const groupKey = e.pendienteCatalogo
        ? `PENDING|${e.nombre.trim().toLowerCase()}|${e.cliente ?? ''}`
        : `${e.cliente ?? ''}|${e.codigo.trim().toUpperCase()}`;
      const existing = map.get(groupKey);
      if (existing) {
        existing.totalQq = round4(existing.totalQq + e.totalQq);
        existing.totalKg = round4(existing.totalKg + e.totalKg);
        existing.totalLb = round4(existing.totalLb + e.totalLb);
        existing.entries.push(e);
      } else {
        map.set(groupKey, {
          groupKey,
          codigo: e.codigo,
          nombre: e.nombre,
          cliente: e.cliente,
          pendienteCatalogo: e.pendienteCatalogo,
          totalQq: round4(e.totalQq),
          totalKg: round4(e.totalKg),
          totalLb: round4(e.totalLb),
          entries: [e],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.pendienteCatalogo !== b.pendienteCatalogo) return a.pendienteCatalogo ? -1 : 1;
      return compareByCode(a.codigo, b.codigo) || a.nombre.localeCompare(b.nombre, 'es');
    });
  }, [weekEntries, clientFilter, searchTerm]);

  const kpis = useMemo(() => {
    const totalQq = round4(groupedRows.reduce((s, r) => s + r.totalQq, 0));
    const totalMovs = groupedRows.reduce((s, r) => s + r.entries.length, 0);
    const pendingInView = groupedRows.filter((r) => r.pendienteCatalogo).length;
    return { items: groupedRows.length, totalQq, totalMovs, pendingInView };
  }, [groupedRows]);

  const sortedCatalog = useMemo(() => sortRawMaterials(materials, 'code_asc'), [materials]);

  const quickPreview = useMemo(() => {
    return computeEntryMeasurement({
      modo: quickMode,
      cantidad: parseFloat(quickAmount) || 0,
      bolsas: quickMode === 'direct' ? undefined : parseFloat(quickBags) || 0,
      tarimas: quickMode === 'pallets' ? parseFloat(quickPallets) || 0 : undefined,
      unidad: quickUnit,
      signo: 1,
    });
  }, [quickMode, quickAmount, quickBags, quickPallets, quickUnit]);

  const openAssignModal = (group: PendingGroup) => {
    setAssignTarget(group);
    setAssignCode('');
    setAssignName(group.nombre);
    setAssignClient(group.cliente ?? 'FABRICA');
    setAssignUnit('kg');
    setAssignBagWeight('');
    setErrorMsg('');
  };

  const handleConfirmAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;
    const cleanCode = assignCode.trim();
    const cleanName = assignName.trim();
    if (!cleanCode || !cleanName) {
      setErrorMsg('Código y nombre son obligatorios para registrar la materia prima.');
      return;
    }
    const bagNum = assignBagWeight.trim() ? parseFloat(assignBagWeight) : undefined;
    if (bagNum !== undefined && (!Number.isFinite(bagNum) || bagNum <= 0)) {
      setErrorMsg('El peso por bolsa debe ser un número positivo.');
      return;
    }

    setAssigning(true);
    setErrorMsg('');
    try {
      await onAssignToCatalog({
        entryIds: assignTarget.entryIds,
        codigo: cleanCode,
        nombre: cleanName,
        cliente: assignClient,
        unidadBase: assignUnit,
        ...(bagNum ? { pesoPorBolsa: bagNum } : {}),
      });
      setNotice(
        `"${cleanName}" fue registrada en el catálogo como ${cleanCode} (${formatInventoryClientLabel(assignClient)}) y se actualizaron ${assignTarget.entryIds.length} movimiento(s).`
      );
      setAssignTarget(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo asignar al catálogo.');
    } finally {
      setAssigning(false);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const mat = materials.find((m) => m.id === quickMaterialId);
    if (!mat) {
      setErrorMsg('Selecciona una materia prima del catálogo.');
      return;
    }
    const cantNum = parseFloat(quickAmount);
    if (!Number.isFinite(cantNum) || cantNum <= 0) {
      setErrorMsg('Ingresa una cantidad mayor a cero.');
      return;
    }
    setQuickSaving(true);
    setErrorMsg('');
    try {
      await onAddEntry({
        id: `WKL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        weekKey: selectedWeek,
        codigo: mat.codigo,
        nombre: mat.nombre,
        ...(mat.cliente ? { cliente: mat.cliente } : {}),
        pendienteCatalogo: false,
        modo: quickMode,
        ...(quickMode === 'pallets' ? { tarimas: parseFloat(quickPallets) || 1 } : {}),
        ...(quickMode === 'bags' || quickMode === 'pallets' ? { bolsas: parseFloat(quickBags) || 1 } : {}),
        cantidad: cantNum,
        unidad: quickUnit,
        totalKg: quickPreview.totalKg,
        totalLb: quickPreview.totalLb,
        totalQq: quickPreview.totalQq,
        resumenOriginal: quickPreview.resumenOriginal,
        ...(quickNote.trim() ? { motivo: quickNote.trim().slice(0, 240) } : {}),
        creadoPorRol: 'admin',
      });
      setQuickNote('');
      setQuickOpen(false);
      setNotice(`Movimiento semanal agregado para ${mat.codigo} — ${mat.nombre}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo agregar el registro.');
    } finally {
      setQuickSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setErrorMsg('');
    try {
      await onDeleteEntry(id);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el registro.');
    } finally {
      setDeletingId(null);
    }
  };

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleExportExcel = () => {
    const summaryRows = groupedRows.map((r) => ({
      Cliente: r.cliente ? formatInventoryClientLabel(r.cliente) : 'Sin asignar',
      Código: r.pendienteCatalogo ? 'SIN-CODIGO' : r.codigo,
      'Materia Prima': r.nombre,
      Estado: r.pendienteCatalogo ? 'Pendiente de catálogo' : 'En catálogo',
      Movimientos: r.entries.length,
      'Total (kg)': Number(r.totalKg.toFixed(2)),
      'Total (lb)': Number(r.totalLb.toFixed(2)),
      'Total (qq)': Number(r.totalQq.toFixed(2)),
    }));
    const detailRows = groupedRows.flatMap((r) =>
      r.entries.map((e) => ({
        Semana: e.weekKey,
        Cliente: e.cliente ? formatInventoryClientLabel(e.cliente) : 'Sin asignar',
        Código: e.pendienteCatalogo ? 'SIN-CODIGO' : e.codigo,
        'Materia Prima': e.nombre,
        Origen: e.creadoPorRol === 'admin' ? 'Administrador' : 'Operativo',
        'Ingreso Original': e.resumenOriginal,
        'Total (qq)': Number(e.totalQq.toFixed(2)),
        Nota: e.motivo ?? '',
        Fecha: e.createdAt.slice(0, 16).replace('T', ' '),
      }))
    );

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(summaryRows);
    const ws2 = XLSX.utils.json_to_sheet(detailRows);
    XLSX.utils.book_append_sheet(wb, ws1, 'Resumen Semanal');
    XLSX.utils.book_append_sheet(wb, ws2, 'Detalle');
    XLSX.writeFile(wb, `Inventario_Semanal_${selectedWeek}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* Alert Banner for Unregistered Raw Materials */}
      {pendingGroups.length > 0 && (
        <section
          role="alert"
          className="rounded-lg border border-[#D97706]/50 bg-[#FFFBEB] p-4 dark:border-[#D97706]/40 dark:bg-[#451A03]/30"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />
              <div>
                <h3 className="text-sm font-semibold text-[#92400E] dark:text-[#FDE68A]">
                  Hay {pendingGroups.length} materia(s) prima(s) nueva(s) sin asignar ni registrar en el catálogo
                </h3>
                <p className="mt-0.5 text-xs text-[#A16207] dark:text-[#FCD34D]">
                  Fueron reportadas desde el panel operativo. Asígnales un código y cliente para incorporarlas al catálogo oficial.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3 divide-y divide-[#FCD34D]/50 rounded-lg border border-[#F59E0B]/40 bg-white dark:divide-[#92400E]/40 dark:border-[#B45309]/40 dark:bg-[#0F172A]/80">
            {pendingGroups.map((g) => (
              <div
                key={g.key}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    {g.nombre}{' '}
                    <span className="font-mono font-normal text-[#B45309] dark:text-[#FBBF24]">
                      · {formatQq(g.totalQq)} qq
                    </span>
                  </div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {g.entryIds.length} mov. · Semana(s): {g.weeks.join(', ')}
                    {g.cliente ? ` · Sugerido: ${formatInventoryClientLabel(g.cliente)}` : ''}
                    {g.latestNote ? ` · Nota: "${g.latestNote}"` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openAssignModal(g)}
                  className="shrink-0 rounded-lg bg-[#D97706] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#B45309]"
                >
                  Asignar al catálogo
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/10 px-4 py-2.5 text-xs text-[#15803D] dark:text-[#4ADE80]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="font-medium hover:underline"
          >
            Cerrar
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]">
          {errorMsg}
        </div>
      )}

      {/* Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white px-4 py-3 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', ...INVENTORY_CLIENTS] as InventoryClientFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setClientFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                clientFilter === f
                  ? 'bg-[#2563EB] text-white dark:bg-[#3B82F6]'
                  : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-[#334155]'
              }`}
            >
              {f === 'ALL' ? 'Todos' : formatInventoryClientLabel(f)} ({clientCounts[f]})
            </button>
          ))}
          <select
            value={selectedWeek}
            onChange={(e) => setSelectedWeek(e.target.value)}
            aria-label="Seleccionar semana"
            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
          >
            {weekOptions.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:bg-[#3B82F6]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Agregar conteo</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={groupedRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </section>

      {/* Admin Quick Add Form */}
      {quickOpen && (
        <form
          onSubmit={handleQuickAdd}
          className="grid gap-3 rounded-lg border border-[#2563EB]/30 bg-white p-4 md:grid-cols-12 dark:bg-[#111827]"
        >
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Materia prima (catálogo)
            </label>
            <select
              value={quickMaterialId}
              onChange={(e) => {
                setQuickMaterialId(e.target.value);
                const mat = materials.find((m) => m.id === e.target.value);
                if (mat?.unidadBase) setQuickUnit(mat.unidadBase);
                if (mat?.pesoPorBolsa) setQuickAmount(String(mat.pesoPorBolsa));
              }}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <option value="">Selecciona...</option>
              {sortedCatalog.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.codigo} — {m.nombre} ({formatInventoryClientLabel(m.cliente)})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Modo
            </label>
            <select
              value={quickMode}
              onChange={(e) => setQuickMode(e.target.value as InventoryEntryMode)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <option value="bags">Bolsas</option>
              <option value="pallets">Tarimas</option>
              <option value="direct">Directo</option>
            </select>
          </div>
          {quickMode === 'pallets' && (
            <div className="md:col-span-1">
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Tar.
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                value={quickPallets}
                onChange={(e) => setQuickPallets(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
          )}
          {(quickMode === 'bags' || quickMode === 'pallets') && (
            <div className="md:col-span-1">
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Bolsas
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                value={quickBags}
                onChange={(e) => setQuickBags(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
          )}
          <div className={quickMode === 'pallets' ? 'md:col-span-2' : quickMode === 'bags' ? 'md:col-span-2' : 'md:col-span-3'}>
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              {quickMode === 'direct' ? 'Peso total' : 'Peso/bolsa'}
            </label>
            <div className="flex gap-1">
              <input
                type="number"
                min="0.01"
                step="any"
                value={quickAmount}
                onChange={(e) => setQuickAmount(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              />
              <select
                value={quickUnit}
                onChange={(e) => setQuickUnit(e.target.value as WeightUnit)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              >
                <option value="kg">kg</option>
                <option value="lb">lb</option>
                <option value="qq">qq</option>
              </select>
            </div>
          </div>
          <div className="md:col-span-2 flex items-end gap-2">
            <button
              type="submit"
              disabled={quickSaving}
              className="w-full rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              {quickSaving ? '...' : `Guardar (${formatQq(quickPreview.totalQq)} qq)`}
            </button>
          </div>
          <div className="md:col-span-12">
            <input
              type="text"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
              placeholder="Nota opcional..."
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs dark:border-[#334155] dark:bg-[#0F172A]"
            />
          </div>
        </form>
      )}

      {/* KPI Cards */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            Materias Primas
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {kpis.items}
          </div>
          <div className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            {kpis.totalMovs} movimiento(s) en la semana
          </div>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            Total Semanal (qq)
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {formatQq(kpis.totalQq)} <span className="text-sm font-normal text-[#64748B]">qq</span>
          </div>
          <div className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            {formatNumber(kpis.totalQq * 100)} lb equivalentes
          </div>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            Pendientes de Catálogo
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-bold ${
              pendingGroups.length > 0
                ? 'text-[#B45309] dark:text-[#FBBF24]'
                : 'text-[#15803D] dark:text-[#4ADE80]'
            }`}
          >
            {pendingGroups.length}
          </div>
          <div className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            {kpis.pendingInView} en esta semana
          </div>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            Catálogo Disponible
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {materials.length}
          </div>
          <div className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Visible en panel operativo
          </div>
        </div>
      </section>

      {/* Grouped Weekly Table */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3 dark:border-[#1F2937]">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Resumen Semanal — {formatWeekLabel(selectedWeek)}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Haz clic en una fila para ver cada ingreso operativo o administrativo registrado.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar código o materia..."
              className="w-full rounded-lg border border-[#CBD5E1] bg-white py-1.5 pr-3 pl-8 text-xs text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
        </div>

        {loading && entries.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
            Cargando inventario semanal...
          </div>
        ) : groupedRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <Package className="mb-2 h-7 w-7 text-[#94A3B8]" />
            <p className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Aún no hay conteos semanales registrados para esta semana.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  <th className="w-8 px-3 py-2.5" />
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Código</th>
                  <th className="px-3 py-2.5">Materia Prima</th>
                  <th className="px-3 py-2.5 text-right">Total (kg)</th>
                  <th className="px-3 py-2.5 text-right">Total (lb)</th>
                  <th className="px-3 py-2.5 text-right">Total (qq)</th>
                  <th className="px-3 py-2.5 text-right">Mov.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                {groupedRows.map((row) => {
                  const isOpen = expandedKeys.has(row.groupKey);
                  return (
                    <React.Fragment key={row.groupKey}>
                      <tr
                        onClick={() => toggleExpand(row.groupKey)}
                        className="cursor-pointer transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50"
                      >
                        <td className="px-3 py-2.5 text-[#94A3B8]">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[#475569] dark:text-[#CBD5E1]">
                          {row.cliente ? formatInventoryClientLabel(row.cliente) : 'Sin asignar'}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {row.pendienteCatalogo ? 'SIN-COD' : row.codigo}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {row.nombre}
                          </span>
                          {row.pendienteCatalogo && (
                            <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#D97706]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              No registrada
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[#475569] dark:text-[#CBD5E1]">
                          {formatNumber(row.totalKg)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[#475569] dark:text-[#CBD5E1]">
                          {formatNumber(row.totalLb)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {formatQq(row.totalQq)} qq
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[#64748B] dark:text-[#94A3B8]">
                          {row.entries.length}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#F8FAFC] dark:bg-[#0B1120]/60">
                          <td colSpan={8} className="px-6 py-3">
                            <div className="space-y-1.5">
                              {row.entries.map((entry) => (
                                <div
                                  key={entry.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-white px-3 py-2 text-xs dark:border-[#1F2937] dark:bg-[#111827]"
                                >
                                  <div className="flex flex-wrap items-center gap-3">
                                    <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                      {entry.createdAt.slice(0, 16).replace('T', ' ')}
                                    </span>
                                    <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1]">
                                      {entry.creadoPorRol === 'admin' ? 'Admin' : 'Operativo'}
                                    </span>
                                    <span className="font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                                      {entry.resumenOriginal}
                                    </span>
                                    {entry.motivo && (
                                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                        — {entry.motivo}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                                      {formatQq(entry.totalQq)} qq
                                    </span>
                                    <button
                                      type="button"
                                      disabled={deletingId === entry.id}
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        handleDelete(entry.id);
                                      }}
                                      className="rounded p-1 text-[#64748B] hover:bg-[#EF4444]/10 hover:text-[#DC2626] dark:text-[#94A3B8]"
                                      aria-label="Eliminar movimiento"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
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

      {/* Assign Pending Material to Catalog Modal */}
      {assignTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xl dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Asignar materia prima al catálogo
                </h3>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Se registrará en el catálogo y se vincularán {assignTarget.entryIds.length}{' '}
                  movimiento(s) pendientes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="rounded-md p-1 text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                aria-label="Cerrar modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmAssign} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Código *
                </label>
                <input
                  type="text"
                  required
                  value={assignCode}
                  onChange={(e) => setAssignCode(e.target.value)}
                  placeholder="Ej. 1050"
                  maxLength={40}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Nombre oficial *
                </label>
                <input
                  type="text"
                  required
                  value={assignName}
                  onChange={(e) => setAssignName(e.target.value)}
                  maxLength={120}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Cliente / Origen
                  </label>
                  <select
                    value={assignClient}
                    onChange={(e) => setAssignClient(e.target.value as InventoryClient)}
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  >
                    {INVENTORY_CLIENTS.map((c) => (
                      <option key={c} value={c}>
                        {formatInventoryClientLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Unidad base
                  </label>
                  <select
                    value={assignUnit}
                    onChange={(e) => setAssignUnit(e.target.value as WeightUnit)}
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  >
                    <option value="kg">kg</option>
                    <option value="lb">lb</option>
                    <option value="qq">qq</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Peso por bolsa (opcional)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={assignBagWeight}
                  onChange={(e) => setAssignBagWeight(e.target.value)}
                  placeholder="Ej. 45"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssignTarget(null)}
                  className="rounded-lg border border-[#CBD5E1] px-3.5 py-2 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] dark:border-[#334155] dark:text-[#CBD5E1] dark:hover:bg-[#1E293B]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={assigning}
                  className="rounded-lg bg-[#D97706] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B45309] disabled:opacity-50"
                >
                  {assigning ? 'Asignando...' : 'Registrar y asignar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
