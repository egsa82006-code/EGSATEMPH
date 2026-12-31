import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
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
  X,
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
  WeeklyInventoryEntry,
  WeeklyPeriod,
  WeightUnit,
  buildConsolidatedRows,
  buildInventoryKey,
  computeEntryMeasurement,
  formatEntryOriginal,
  formatInventoryClientLabel,
  formatNumber,
  formatQq,
  formatSignedQq,
  formatWeekLabel,
  getPreviousWeekKey,
  getWeekDateOptions,
  round4,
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
  weekKey: string;
  onChangeWeek: (nextWeek: string) => void;
  materials: RawMaterial[];
  entries: WeeklyInventoryEntry[];
  weeklyPeriod: WeeklyPeriod;
  previousWeeklyPeriod: WeeklyPeriod | null;
  loading: boolean;
  isFirestoreActive: boolean;
  onImportMaterials: (
    items: ParsedMaterialImportRow[],
    mode: 'upsert' | 'skip_existing'
  ) => Promise<{ createdCount: number; updatedCount: number; skippedCount: number }>;
  onDeleteMaterial: (id: string) => Promise<void>;
  onSaveWeeklyPeriod: (next: WeeklyPeriod) => Promise<void>;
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

type TableFilter = 'all' | 'with_diff' | 'with_adjustments' | 'no_theoretical';

function makePendingSyntheticCode(nombre: string, cliente?: InventoryClient): string {
  const slug = nombre
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `PEND-${cliente ?? 'GEN'}-${slug || 'ITEM'}`;
}

function toInventoryEntry(
  e: WeeklyInventoryEntry,
  pendingCode?: string
): InventoryEntry {
  const out: InventoryEntry = {
    id: e.id,
    codigo: pendingCode ?? e.codigo,
    nombre: e.nombre,
    tipo: 'count',
    modo: e.modo,
    signo: 1,
    cantidad: e.cantidad,
    unidad: e.unidad,
    totalKg: e.totalKg,
    totalLb: e.totalLb,
    totalQq: e.totalQq,
    resumenOriginal: e.resumenOriginal,
    createdAt: e.createdAt,
  };
  if (e.cliente) out.cliente = e.cliente;
  if (e.tarimas !== undefined) out.tarimas = e.tarimas;
  if (e.bolsas !== undefined) out.bolsas = e.bolsas;
  if (e.motivo) out.motivo = e.motivo;
  return out;
}

export const WeeklyInventoryAdminView: React.FC<WeeklyInventoryAdminViewProps> = ({
  weekKey,
  onChangeWeek,
  materials,
  entries,
  weeklyPeriod,
  previousWeeklyPeriod,
  loading,
  isFirestoreActive,
  onImportMaterials,
  onDeleteMaterial,
  onSaveWeeklyPeriod,
  onAssignToCatalog,
  onDeleteEntry,
  onAddEntry,
}) => {
  const isClosed = weeklyPeriod.status === 'closed';
  const prevWeekKey = getPreviousWeekKey(weekKey);
  const prevWeekLabel = formatWeekLabel(prevWeekKey);

  const weekOptions = useMemo(() => {
    const base = getWeekDateOptions(16);
    const seen = new Set(base.map((w) => w.key));
    if (weekKey && !seen.has(weekKey)) {
      seen.add(weekKey);
      base.push({ key: weekKey, label: formatWeekLabel(weekKey) });
    }
    for (const e of entries) {
      if (e.weekKey && !seen.has(e.weekKey)) {
        seen.add(e.weekKey);
        base.push({ key: e.weekKey, label: formatWeekLabel(e.weekKey) });
      }
    }
    return base.sort((a, b) => b.key.localeCompare(a.key));
  }, [entries, weekKey]);

  // Client filter state (Todos | IDC | KIKIRIKI | Fábrica)
  const [clientFilter, setClientFilter] = useState<InventoryClientFilter>('ALL');

  // Quick Entry state (always visible, identical to Inventario Mensual + Operator new material switch)
  const [inputSource, setInputSource] = useState<'catalog' | 'new'>('catalog');
  const [newPendingName, setNewPendingName] = useState('');
  const [newPendingClient, setNewPendingClient] = useState<InventoryClient | ''>('');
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
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');

  // Assign pending unregistered material modal state
  const [assignTarget, setAssignTarget] = useState<PendingGroup | null>(null);
  const [assignCode, setAssignCode] = useState('');
  const [assignName, setAssignName] = useState('');
  const [assignClient, setAssignClient] = useState<InventoryClient>('FABRICA');
  const [assignUnit, setAssignUnit] = useState<WeightUnit>('kg');
  const [assignBagWeight, setAssignBagWeight] = useState('');
  const [assigning, setAssigning] = useState(false);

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

  // Fast lookups for weekly_inventory origin & pending synthetic codes
  const weeklyEntryMeta = useMemo(() => {
    const map = new Map<string, WeeklyInventoryEntry>();
    for (const e of entries) map.set(e.id, e);
    return map;
  }, [entries]);

  const { mergedCurrentPeriod, mergedPreviousPeriod, pendingCodes } = useMemo(() => {
    const pendCodes = new Map<string, string>(); // syntheticCode -> 'SIN-COD'
    const currentWeeklyEntries: InventoryEntry[] = [];
    const prevWeeklyEntries: InventoryEntry[] = [];

    for (const e of entries) {
      if (e.weekKey === weekKey) {
        if (e.pendienteCatalogo) {
          const synth = makePendingSyntheticCode(e.nombre, e.cliente);
          pendCodes.set(synth, 'SIN-COD');
          currentWeeklyEntries.push(toInventoryEntry(e, synth));
        } else {
          currentWeeklyEntries.push(toInventoryEntry(e));
        }
      } else if (e.weekKey === prevWeekKey) {
        if (e.pendienteCatalogo) {
          const synth = makePendingSyntheticCode(e.nombre, e.cliente);
          prevWeeklyEntries.push(toInventoryEntry(e, synth));
        } else {
          prevWeeklyEntries.push(toInventoryEntry(e));
        }
      }
    }

    const curPeriod: InventoryPeriod = {
      month: weekKey,
      status: weeklyPeriod.status,
      entries: [...currentWeeklyEntries, ...weeklyPeriod.entries],
      theoreticals: weeklyPeriod.theoreticals || {},
      closedAt: weeklyPeriod.closedAt,
      reopenedAt: weeklyPeriod.reopenedAt,
      updatedAt: weeklyPeriod.updatedAt,
    };

    const hasPrevData =
      prevWeeklyEntries.length > 0 ||
      Boolean(previousWeeklyPeriod && previousWeeklyPeriod.entries.length > 0);
    const prevPeriod: InventoryPeriod | null = hasPrevData
      ? {
          month: prevWeekKey,
          status: previousWeeklyPeriod?.status ?? 'open',
          entries: [...prevWeeklyEntries, ...(previousWeeklyPeriod?.entries ?? [])],
          theoreticals: previousWeeklyPeriod?.theoreticals ?? {},
          updatedAt: previousWeeklyPeriod?.updatedAt ?? new Date().toISOString(),
        }
      : null;

    return {
      mergedCurrentPeriod: curPeriod,
      mergedPreviousPeriod: prevPeriod,
      pendingCodes: pendCodes,
    };
  }, [entries, weekKey, prevWeekKey, weeklyPeriod, previousWeeklyPeriod]);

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

  const consolidatedRows = useMemo(() => {
    const base = sortConsolidatedRows(
      buildConsolidatedRows(materials, mergedCurrentPeriod, mergedPreviousPeriod, clientFilter),
      tableSort
    );
    // Float pending unregistered items to top so admins immediately spot them
    return [...base].sort((a, b) => {
      const aPend = pendingCodes.has(a.codigo);
      const bPend = pendingCodes.has(b.codigo);
      if (aPend !== bPend) return aPend ? -1 : 1;
      return 0;
    });
  }, [materials, mergedCurrentPeriod, mergedPreviousPeriod, clientFilter, tableSort, pendingCodes]);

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
        const displayCode = pendingCodes.has(r.codigo) ? 'SIN-COD' : r.codigo;
        const hay = `${displayCode} ${r.nombre} ${r.categoria || ''} ${formatInventoryClientLabel(r.cliente)}`.toLowerCase();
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
  }, [consolidatedRows, tableSearch, tableFilter, pendingCodes]);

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
    const totalPrev = mergedPreviousPeriod
      ? consolidatedRows.reduce((s, r) => s + (r.mesAnteriorQq ?? 0), 0)
      : null;
    const hasTheo = consolidatedRows.some((r) => r.teoricoQq !== null);
    const totalDiffTheo = hasTheo
      ? consolidatedRows.reduce((s, r) => s + (r.diffTeoricoQq ?? 0), 0)
      : null;
    return { totalFisico, totalAjustes, totalFinal, totalPrev, totalDiffTheo };
  }, [consolidatedRows, mergedPreviousPeriod]);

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
      setErrorNotice('Esta semana está cerrada. Reábrela para registrar nuevos conteos.');
      return;
    }
    if (!livePreview) {
      setErrorNotice('Ingresa cantidades mayores que cero.');
      return;
    }

    let codigo = 'SIN-CODIGO';
    let nombre = '';
    let cliente: InventoryClient | undefined;
    let pendienteCatalogo = false;

    if (inputSource === 'catalog') {
      const targetMat =
        selectedMaterial ??
        scopedMaterials.find(
          (m) =>
            m.codigo.toLowerCase() === searchMaterial.trim().toLowerCase() ||
            m.nombre.toLowerCase() === searchMaterial.trim().toLowerCase()
        );
      if (!targetMat) {
        setErrorNotice(
          'Selecciona una materia prima del catálogo o cambia a "+ Nueva materia prima".'
        );
        return;
      }
      codigo = targetMat.codigo;
      nombre = targetMat.nombre;
      cliente = targetMat.cliente;
      pendienteCatalogo = false;
    } else {
      const cleanName = newPendingName.trim();
      if (!cleanName) {
        setErrorNotice('Escribe el nombre de la nueva materia prima.');
        return;
      }
      codigo = 'SIN-CODIGO';
      nombre = cleanName;
      cliente = newPendingClient || undefined;
      pendienteCatalogo = true;
    }

    setEntrySaving(true);
    try {
      await onAddEntry({
        id: `WKL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        weekKey,
        codigo,
        nombre,
        ...(cliente ? { cliente } : {}),
        pendienteCatalogo,
        modo,
        ...(modo === 'pallets' ? { tarimas: Number(tarimas) } : {}),
        ...(modo !== 'direct' ? { bolsas: Number(bolsas) } : {}),
        cantidad: Number(cantidad),
        unidad,
        totalKg: livePreview.totalKg,
        totalLb: livePreview.totalLb,
        totalQq: livePreview.totalQq,
        resumenOriginal: livePreview.resumenOriginal,
        ...(nota.trim() ? { motivo: nota.trim().slice(0, 240) } : {}),
        creadoPorRol: 'admin',
      });
      setStatusNotice(
        pendienteCatalogo
          ? `Registrado "${nombre}" (${formatQq(livePreview.totalQq)} qq) como pendiente de catálogo. Puedes asignarle código desde el aviso superior.`
          : `Agregado ${cliente ? `[${formatInventoryClientLabel(cliente)}] ` : ''}${codigo} · ${formatQq(livePreview.totalQq)} qq (${livePreview.resumenOriginal}).`
      );
      setNota('');
      if (inputSource === 'new') {
        setNewPendingName('');
        setNewPendingClient('');
      } else {
        setSelectedMatId('');
        setSearchMaterial('');
      }
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo guardar el conteo semanal.');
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
    setDeletingId(entryId);
    setErrorNotice('');
    try {
      if (weeklyEntryMeta.has(entryId)) {
        await onDeleteEntry(entryId);
      } else {
        await onSaveWeeklyPeriod({
          ...weeklyPeriod,
          entries: weeklyPeriod.entries.filter((e) => e.id !== entryId),
        });
      }
      setStatusNotice('Movimiento eliminado del inventario semanal.');
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo eliminar el movimiento.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveTheoretical = async (row: ConsolidatedInventoryRow) => {
    if (isClosed) return;
    const key = buildInventoryKey(row.codigo, row.cliente);
    const raw = editingTheoVal.trim().replace(',', '.');
    const nextTheo = { ...(weeklyPeriod.theoreticals || {}) };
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
      await onSaveWeeklyPeriod({ ...weeklyPeriod, theoreticals: nextTheo });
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
    await onSaveWeeklyPeriod({
      ...weeklyPeriod,
      entries: [entry, ...weeklyPeriod.entries],
    });
    setStatusNotice(
      `Ajuste registrado en ${entry.cliente ? `[${formatInventoryClientLabel(entry.cliente)}] ` : ''}${entry.codigo}: ${formatSignedQq(entry.totalQq)} (${entry.motivo}).`
    );
  };

  const handleToggleLockWeek = async () => {
    setLockBusy(true);
    setErrorNotice('');
    try {
      const nowIso = new Date().toISOString();
      if (isClosed) {
        await onSaveWeeklyPeriod({ ...weeklyPeriod, status: 'open', reopenedAt: nowIso });
        setStatusNotice(`${formatWeekLabel(weekKey)} reabierta para edición.`);
      } else {
        await onSaveWeeklyPeriod({ ...weeklyPeriod, status: 'closed', closedAt: nowIso });
        setStatusNotice(`${formatWeekLabel(weekKey)} cerrada y bloqueada.`);
      }
      setConfirmLockOpen(false);
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo cambiar el estado de la semana.');
    } finally {
      setLockBusy(false);
    }
  };

  const openAssignModal = (group: PendingGroup) => {
    setAssignTarget(group);
    setAssignCode('');
    setAssignName(group.nombre);
    setAssignClient(group.cliente ?? 'FABRICA');
    setAssignUnit('kg');
    setAssignBagWeight('');
    setErrorNotice('');
  };

  const handleConfirmAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;
    const cleanCode = assignCode.trim();
    const cleanName = assignName.trim();
    if (!cleanCode || !cleanName) {
      setErrorNotice('Código y nombre son obligatorios para registrar la materia prima.');
      return;
    }
    const bagNum = assignBagWeight.trim() ? parseFloat(assignBagWeight) : undefined;
    if (bagNum !== undefined && (!Number.isFinite(bagNum) || bagNum <= 0)) {
      setErrorNotice('El peso por bolsa debe ser un número positivo.');
      return;
    }

    setAssigning(true);
    setErrorNotice('');
    try {
      await onAssignToCatalog({
        entryIds: assignTarget.entryIds,
        codigo: cleanCode,
        nombre: cleanName,
        cliente: assignClient,
        unidadBase: assignUnit,
        ...(bagNum ? { pesoPorBolsa: bagNum } : {}),
      });
      setStatusNotice(
        `"${cleanName}" fue registrada en el catálogo como ${cleanCode} (${formatInventoryClientLabel(assignClient)}) y se actualizaron ${assignTarget.entryIds.length} movimiento(s).`
      );
      setAssignTarget(null);
    } catch (err: unknown) {
      setErrorNotice(err instanceof Error ? err.message : 'No se pudo asignar al catálogo.');
    } finally {
      setAssigning(false);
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

  // Short export rows normalize synthetic pending code to 'SIN-CODIGO'
  const exportRows = useMemo(
    () =>
      consolidatedRows.map((r) =>
        pendingCodes.has(r.codigo) ? { ...r, codigo: 'SIN-CODIGO' } : r
      ),
    [consolidatedRows, pendingCodes]
  );

  const exportPeriod = useMemo<InventoryPeriod>(
    () => ({
      ...mergedCurrentPeriod,
      entries: mergedCurrentPeriod.entries.map((e) =>
        pendingCodes.has(e.codigo) ? { ...e, codigo: 'SIN-CODIGO' } : e
      ),
    }),
    [mergedCurrentPeriod, pendingCodes]
  );

  return (
    <div className="space-y-5">
      {/* Alert Banner for Unregistered Raw Materials reported by Operators */}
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

      {/* Top Controls Toolbar (matching Inventario Mensual) */}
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
          <select
            value={weekKey}
            onChange={(e) => {
              if (e.target.value) onChangeWeek(e.target.value);
            }}
            aria-label="Semana de inventario"
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 font-mono text-xs font-medium text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
          >
            {weekOptions.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {weekKey} · vs {prevWeekKey} · {isFirestoreActive ? 'Firestore' : 'Local'}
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
            onClick={() => exportInventoryExcelWorkbook(exportPeriod, exportRows, clientFilter)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <Download className="h-3.5 w-3.5 text-[#22C55E]" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            disabled={consolidatedRows.length === 0}
            onClick={() => exportInventoryPdfReport(exportPeriod, exportRows, clientFilter)}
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
            <span>{isClosed ? 'Reabrir Semana' : 'Cerrar Semana'}</span>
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

      {/* KPI Row (matching Inventario Mensual) */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Materias Primas</div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {scopedMaterials.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {consolidatedRows.length} en la semana ·{' '}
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
              ? `Sem. ant.: ${formatQq(kpis.totalPrev)} qq`
              : `Sin registros en ${prevWeekKey}`}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Estado de la Semana</div>
          <div
            className={`mt-2 font-display text-3xl font-semibold ${
              isClosed
                ? 'text-[#B45309] dark:text-[#FBBF24]'
                : 'text-[#15803D] dark:text-[#4ADE80]'
            }`}
          >
            {isClosed ? 'Cerrada' : 'Abierta'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            Factor: 1 kg = 2.2046 lb · 1 qq = 100 lb
          </div>
        </div>
      </section>

      {/* Ingreso Rápido (always visible, identical to Inventario Mensual) */}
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
          {/* Source Switch: Del catálogo vs + Nueva materia prima */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#273549] dark:bg-[#0B1120]">
              <button
                type="button"
                disabled={isClosed}
                onClick={() => {
                  setInputSource('catalog');
                  setErrorNotice('');
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  inputSource === 'catalog'
                    ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Del catálogo ({scopedMaterials.length})
              </button>
              <button
                type="button"
                disabled={isClosed}
                onClick={() => {
                  setInputSource('new');
                  if (!newPendingClient && clientFilter !== 'ALL') {
                    setNewPendingClient(clientFilter);
                  }
                  setErrorNotice('');
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  inputSource === 'new'
                    ? 'bg-[#D97706] text-white shadow-xs dark:bg-[#B45309]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                + Nueva materia prima
              </button>
            </div>
            {inputSource === 'new' && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#B45309] dark:text-[#FBBF24]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Se guardará como pendiente de catálogo para asignarle código después.
              </span>
            )}
          </div>

          <div className="grid gap-3 lg:grid-cols-12">
            {/* Searchable Material Picker OR New Material Inputs */}
            {inputSource === 'catalog' ? (
              <div className="relative lg:col-span-4">
                <label
                  htmlFor="wk-mat-search"
                  className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Materia prima (código o nombre)
                </label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                  <input
                    id="wk-mat-search"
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
            ) : (
              <div className="grid gap-2 sm:grid-cols-3 lg:col-span-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="wk-new-mat-name"
                    className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]"
                  >
                    Nombre de la nueva materia prima *
                  </label>
                  <input
                    id="wk-new-mat-name"
                    type="text"
                    disabled={isClosed}
                    value={newPendingName}
                    onChange={(e) => setNewPendingName(e.target.value)}
                    placeholder="Ej. Harina de Pescado Especial"
                    maxLength={120}
                    className="mt-1 w-full rounded-lg border border-[#D97706]/50 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#D97706] disabled:opacity-50 dark:border-[#D97706]/40 dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="wk-new-mat-client"
                    className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]"
                  >
                    Cliente (opc.)
                  </label>
                  <select
                    id="wk-new-mat-client"
                    disabled={isClosed}
                    value={newPendingClient}
                    onChange={(e) => setNewPendingClient(e.target.value as InventoryClient | '')}
                    className="mt-1 w-full rounded-lg border border-[#D97706]/50 bg-[#F8FAFC] px-2 py-2 text-xs text-[#0F172A] outline-none focus:border-[#D97706] disabled:opacity-50 dark:border-[#D97706]/40 dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  >
                    <option value="">Sin asignar</option>
                    {INVENTORY_CLIENTS.map((c) => (
                      <option key={c} value={c}>
                        {formatInventoryClientLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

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
            <form onSubmit={handleAddSingleMaterial} className="flex flex-wrap items-end gap-2.5">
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

      {/* Consolidated Weekly Table (matching Cierre Mensual de Materias Primas) */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1F2937]">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Cierre Semanal de Materias Primas
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Haz clic en una fila para desplegar cada conteo operativo, administrativo y ajuste registrado. Comparación automática contra saldo teórico y {prevWeekLabel}.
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

        {loading && consolidatedRows.length === 0 ? (
          <div className="space-y-2.5 p-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 w-full animate-pulse rounded-md bg-[#F1F5F9] dark:bg-[#0B1120]" />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              Aún no hay conteos registrados en {formatWeekLabel(weekKey)}.
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Importa tu catálogo desde Excel, espera registros operativos o digita un ingreso arriba para comenzar el inventario semanal.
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
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Sem. Ant.</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Var. Sem. Ant.</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                {filteredRows.map((row) => {
                  const expanded = expandedKeys.has(row.rowKey);
                  const isEditingTheo = editingTheoKey === row.rowKey;
                  const isPending = pendingCodes.has(row.codigo);

                  return (
                    <React.Fragment key={row.rowKey}>
                      <tr className="transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#162033]/70">
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExpand(row.rowKey)}
                            aria-label={`Ver detalle de ${isPending ? row.nombre : row.codigo}`}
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
                              : row.cliente
                              ? 'text-[#2563EB] dark:text-[#60A5FA]'
                              : 'text-[#64748B] dark:text-[#94A3B8]'
                          }`}
                        >
                          {row.cliente ? formatInventoryClientLabel(row.cliente) : 'Sin asignar'}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-medium whitespace-nowrap text-[#0F172A] dark:text-[#E2E8F0]">
                          {isPending ? 'SIN-COD' : row.codigo}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            <span>{row.nombre}</span>
                            {isPending && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#D97706]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                No registrada
                              </span>
                            )}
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
                          {isPending ? (
                            <span className="text-[#94A3B8]">—</span>
                          ) : isEditingTheo ? (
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
                            disabled={isClosed || isPending}
                            onClick={() => setAdjustTarget(row)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#0F172A] transition-colors hover:border-[#F59E0B] hover:text-[#B45309] disabled:opacity-40 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:text-[#FBBF24]"
                            title={
                              isPending
                                ? 'Asigna primero esta materia prima al catálogo'
                                : 'Registrar ajuste'
                            }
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
                                Sin movimientos en esta semana (solo referencia teórica o de semana anterior).
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {row.entries.map((entry) => {
                                  const wMeta = weeklyEntryMeta.get(entry.id);
                                  const label =
                                    entry.tipo === 'adjustment'
                                      ? 'Ajuste'
                                      : entry.tipo === 'excel'
                                      ? 'Excel'
                                      : wMeta?.creadoPorRol === 'operator'
                                      ? 'Operativo'
                                      : 'Admin';
                                  const labelColor =
                                    entry.tipo === 'adjustment'
                                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                                      : entry.tipo === 'excel'
                                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                                      : wMeta?.creadoPorRol === 'operator'
                                      ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                                      : 'text-[#2563EB] dark:text-[#60A5FA]';

                                  return (
                                    <div
                                      key={entry.id}
                                      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0]/70 py-1.5 text-xs last:border-b-0 dark:border-[#1F2937]"
                                    >
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                        <span className={`font-medium ${labelColor}`}>
                                          {label}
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
                                            disabled={deletingId === entry.id}
                                            onClick={() => void handleDeleteEntry(entry.id)}
                                            aria-label="Eliminar movimiento"
                                            className="rounded p-1 text-[#64748B] hover:text-[#EF4444] disabled:opacity-40"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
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
          await onSaveWeeklyPeriod({
            ...weeklyPeriod,
            entries: [...importedEntries, ...weeklyPeriod.entries],
            theoreticals: { ...weeklyPeriod.theoreticals, ...theoUpdates },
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
            ? `Reabrir cierre de ${formatWeekLabel(weekKey)}`
            : `Cerrar inventario de ${formatWeekLabel(weekKey)}`
        }
        description={
          isClosed
            ? 'Al reabrir la semana podrás agregar conteos, importar Excel, editar teóricos o registrar ajustes nuevamente.'
            : 'Al cerrar la semana el periodo quedará bloqueado para evitar modificaciones accidentales. Podrás reabrirla como Administrador si lo necesitas.'
        }
        details={[
          `Total final: ${formatQq(kpis.totalFinal)} qq`,
          `Materias primas en semana: ${consolidatedRows.length}`,
          `Movimientos registrados: ${mergedCurrentPeriod.entries.length}`,
        ]}
        confirmLabel={isClosed ? 'Sí, Reabrir Semana' : 'Sí, Cerrar Semana'}
        loading={lockBusy}
        onConfirm={handleToggleLockWeek}
        onCancel={() => setConfirmLockOpen(false)}
      />

      {/* Assign Pending Unregistered Material to Catalog Modal */}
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
