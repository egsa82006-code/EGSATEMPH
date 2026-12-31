export type WeightUnit = 'lb' | 'kg' | 'qq';
export type InventoryEntryMode = 'direct' | 'bags' | 'pallets';
export type InventoryEntryType = 'count' | 'adjustment' | 'excel';
export type InventoryPeriodStatus = 'open' | 'closed';
export type InventoryClient = 'IDC' | 'KIKIRIKI' | 'FABRICA';
export type InventoryClientFilter = 'ALL' | InventoryClient;

export const INVENTORY_CLIENTS: InventoryClient[] = ['IDC', 'KIKIRIKI', 'FABRICA'];

export function formatInventoryClientLabel(client?: InventoryClient): string {
  if (client === 'FABRICA') return 'Fábrica';
  if (client === 'IDC') return 'IDC';
  if (client === 'KIKIRIKI') return 'KIKIRIKI';
  return 'General';
}

/** Exact conversion factors requested by the plant */
export const KG_TO_LB_FACTOR = 2.2046;
export const LB_PER_QUINTAL = 100;

export interface RawMaterial {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  unidadBase: WeightUnit;
  pesoPorBolsa?: number;
  categoria?: string;
  updatedAt: string;
}

export interface InventoryEntry {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  tipo: InventoryEntryType;
  modo: InventoryEntryMode;
  signo: 1 | -1;
  tarimas?: number;
  bolsas?: number;
  cantidad: number;
  unidad: WeightUnit;
  totalKg: number;
  totalLb: number;
  totalQq: number;
  resumenOriginal: string;
  motivo?: string;
  createdAt: string;
}

export interface InventoryPeriod {
  month: string; // YYYY-MM
  status: InventoryPeriodStatus;
  entries: InventoryEntry[];
  theoreticals: Record<string, number>; // codigo -> quintales teóricos
  closedAt?: string;
  reopenedAt?: string;
  updatedAt: string;
}

export interface ConsolidatedInventoryRow {
  rowKey: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  categoria?: string;
  unidadBase: WeightUnit;
  pesoPorBolsa?: number;
  fisicoQq: number;
  ajusteQq: number;
  totalFinalQq: number;
  teoricoQq: number | null;
  diffTeoricoQq: number | null;
  diffTeoricoPct: number | null;
  mesAnteriorQq: number | null;
  varMesAntQq: number | null;
  varMesAntPct: number | null;
  entryCount: number;
  adjustmentCount: number;
  entries: InventoryEntry[];
}

export function normalizeInventoryClient(val: unknown): InventoryClient | undefined {
  const s = String(val ?? '')
    .trim()
    .toUpperCase();
  if (s === 'IDC') return 'IDC';
  if (s === 'KIKIRIKI') return 'KIKIRIKI';
  if (
    s === 'FABRICA' ||
    s === 'FÁBRICA' ||
    s === 'PROPIO' ||
    s === 'PROPIA' ||
    s === 'EGSA' ||
    s === 'PLANTA' ||
    s === 'GENERAL'
  ) {
    return 'FABRICA';
  }
  return undefined;
}

export function sanitizeMaterialId(rawCode: string): string {
  const cleaned = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `MP-${Date.now().toString(36).toUpperCase()}`;
}

export function buildMaterialDocId(rawCode: string, cliente?: InventoryClient): string {
  const base = sanitizeMaterialId(rawCode);
  if (!cliente) return base;
  return `${cliente}-${base}`.slice(0, 64);
}

export function buildInventoryKey(rawCode: string, cliente?: InventoryClient): string {
  const codeKey = rawCode.trim().toUpperCase();
  return cliente ? `${cliente}:${codeKey}` : codeKey;
}

export function parseInventoryKey(key: string): { cliente?: InventoryClient; codigo: string } {
  const idx = key.indexOf(':');
  if (idx > 0) {
    const maybeClient = normalizeInventoryClient(key.slice(0, idx));
    if (maybeClient) {
      return { cliente: maybeClient, codigo: key.slice(idx + 1).trim().toUpperCase() };
    }
  }
  return { codigo: key.trim().toUpperCase() };
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatQq(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatNumber(value: number, decimals = 2): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSignedQq(value: number): string {
  const prefix = value > 0.00005 ? '+' : '';
  return `${prefix}${formatQq(value)} qq`;
}

export function formatEntryOriginal(entry: InventoryEntry): string {
  return computeEntryMeasurement({
    modo: entry.modo,
    cantidad: entry.cantidad,
    bolsas: entry.bolsas,
    tarimas: entry.tarimas,
    unidad: entry.unidad,
    signo: entry.signo,
  }).resumenOriginal;
}

export function convertWeight(
  rawQty: number,
  unit: WeightUnit,
  signo: 1 | -1 = 1
): { totalKg: number; totalLb: number; totalQq: number } {
  const absQty = Math.abs(Number.isFinite(rawQty) ? rawQty : 0);
  let lb: number;
  let kg: number;
  if (unit === 'kg') {
    kg = absQty;
    lb = absQty * KG_TO_LB_FACTOR;
  } else if (unit === 'lb') {
    lb = absQty;
    kg = absQty / KG_TO_LB_FACTOR;
  } else {
    lb = absQty * LB_PER_QUINTAL;
    kg = lb / KG_TO_LB_FACTOR;
  }
  const qq = lb / LB_PER_QUINTAL;
  return {
    totalKg: round4(kg * signo),
    totalLb: round4(lb * signo),
    totalQq: round4(qq * signo),
  };
}

export function computeEntryMeasurement(input: {
  modo: InventoryEntryMode;
  cantidad: number;
  bolsas?: number;
  tarimas?: number;
  unidad: WeightUnit;
  signo?: 1 | -1;
}): {
  rawWeight: number;
  totalKg: number;
  totalLb: number;
  totalQq: number;
  resumenOriginal: string;
} {
  const signo: 1 | -1 = input.signo === -1 ? -1 : 1;
  const signPrefix = signo === -1 ? '-' : '';
  const cant = Math.max(0, Number(input.cantidad) || 0);
  const bolsas = Math.max(0, Number(input.bolsas) || 0);
  const tarimas = Math.max(0, Number(input.tarimas) || 0);

  let rawWeight = cant;
  let resumenOriginal = `${signPrefix}${formatNumber(cant, cant % 1 === 0 ? 0 : 2)} ${input.unidad}`;

  if (input.modo === 'bags') {
    rawWeight = bolsas * cant;
    resumenOriginal = `${signPrefix}${formatNumber(bolsas, bolsas % 1 === 0 ? 0 : 2)} bolsas × ${formatNumber(cant, cant % 1 === 0 ? 0 : 2)} ${input.unidad}`;
  } else if (input.modo === 'pallets') {
    rawWeight = tarimas * bolsas * cant;
    resumenOriginal = `${signPrefix}${formatNumber(tarimas, tarimas % 1 === 0 ? 0 : 2)} tarimas × ${formatNumber(bolsas, bolsas % 1 === 0 ? 0 : 2)} bolsas × ${formatNumber(cant, cant % 1 === 0 ? 0 : 2)} ${input.unidad}`;
  }

  const converted = convertWeight(rawWeight, input.unidad, signo);
  return {
    rawWeight: round4(rawWeight),
    ...converted,
    resumenOriginal,
  };
}

export function getCurrentMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getPreviousMonthKey(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return getCurrentMonthKey();
  let year = Number(match[1]);
  let month = Number(match[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const idx = Number(match[2]) - 1;
  const name = MONTH_NAMES_ES[idx] ?? match[2];
  return `${name} ${match[1]}`;
}

export function buildPeriodTotalsMap(
  period: InventoryPeriod | null,
  clientFilter: InventoryClientFilter = 'ALL'
): Map<string, number> {
  const totals = new Map<string, number>();
  if (!period) return totals;
  for (const entry of period.entries) {
    if (clientFilter !== 'ALL' && entry.cliente !== clientFilter) continue;
    const key = buildInventoryKey(entry.codigo, entry.cliente);
    totals.set(key, round4((totals.get(key) ?? 0) + entry.totalQq));
  }
  return totals;
}

export function buildConsolidatedRows(
  materials: RawMaterial[],
  currentPeriod: InventoryPeriod,
  previousPeriod: InventoryPeriod | null,
  clientFilter: InventoryClientFilter = 'ALL'
): ConsolidatedInventoryRow[] {
  const materialByKey = new Map<string, RawMaterial>();
  const allKeys = new Set<string>();

  for (const m of materials) {
    if (clientFilter !== 'ALL' && m.cliente !== clientFilter) continue;
    const key = buildInventoryKey(m.codigo, m.cliente);
    materialByKey.set(key, m);
  }

  const prevTotals = buildPeriodTotalsMap(previousPeriod, clientFilter);
  const grouped = new Map<string, InventoryEntry[]>();

  for (const entry of currentPeriod.entries) {
    if (clientFilter !== 'ALL' && entry.cliente !== clientFilter) continue;
    const key = buildInventoryKey(entry.codigo, entry.cliente);
    allKeys.add(key);
    const list = grouped.get(key) ?? [];
    list.push(entry);
    grouped.set(key, list);
  }

  for (const rawKey of Object.keys(currentPeriod.theoreticals || {})) {
    const parsed = parseInventoryKey(rawKey);
    if (clientFilter !== 'ALL' && parsed.cliente !== clientFilter) continue;
    const key = buildInventoryKey(parsed.codigo, parsed.cliente);
    allKeys.add(key);
  }

  for (const [key] of prevTotals) {
    allKeys.add(key);
  }

  const rows: ConsolidatedInventoryRow[] = [];
  for (const rowKey of allKeys) {
    const parsed = parseInventoryKey(rowKey);
    const mat = materialByKey.get(rowKey);
    const entries = (grouped.get(rowKey) ?? []).slice().sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    let fisicoQq = 0;
    let ajusteQq = 0;
    let adjustmentCount = 0;
    for (const e of entries) {
      if (e.tipo === 'adjustment') {
        ajusteQq += e.totalQq;
        adjustmentCount++;
      } else {
        fisicoQq += e.totalQq;
      }
    }
    fisicoQq = round4(fisicoQq);
    ajusteQq = round4(ajusteQq);
    const totalFinalQq = round4(fisicoQq + ajusteQq);

    const teoricoRaw =
      currentPeriod.theoreticals[rowKey] ??
      (!parsed.cliente ? currentPeriod.theoreticals[parsed.codigo] : undefined);
    const teoricoQq =
      typeof teoricoRaw === 'number' && Number.isFinite(teoricoRaw) ? round4(teoricoRaw) : null;
    const diffTeoricoQq = teoricoQq !== null ? round4(totalFinalQq - teoricoQq) : null;
    const diffTeoricoPct =
      teoricoQq !== null && teoricoQq !== 0
        ? round2(((totalFinalQq - teoricoQq) / teoricoQq) * 100)
        : null;

    const mesAnteriorQq = prevTotals.has(rowKey) ? round4(prevTotals.get(rowKey)!) : null;
    const varMesAntQq = mesAnteriorQq !== null ? round4(totalFinalQq - mesAnteriorQq) : null;
    const varMesAntPct =
      mesAnteriorQq !== null && mesAnteriorQq !== 0
        ? round2(((totalFinalQq - mesAnteriorQq) / mesAnteriorQq) * 100)
        : null;

    const cliente = mat?.cliente ?? entries[0]?.cliente ?? parsed.cliente;
    const codigo = mat?.codigo || entries[0]?.codigo || parsed.codigo;
    const displayName = mat?.nombre || entries[0]?.nombre || codigo;

    rows.push({
      rowKey,
      codigo,
      nombre: displayName,
      cliente,
      categoria: mat?.categoria,
      unidadBase: mat?.unidadBase || 'kg',
      pesoPorBolsa: mat?.pesoPorBolsa,
      fisicoQq,
      ajusteQq,
      totalFinalQq,
      teoricoQq,
      diffTeoricoQq,
      diffTeoricoPct,
      mesAnteriorQq,
      varMesAntQq,
      varMesAntPct,
      entryCount: entries.length,
      adjustmentCount,
      entries,
    });
  }

  return sortConsolidatedRows(rows, 'code_asc');
}

export type InventorySortOption = 'code_asc' | 'code_desc' | 'name_asc' | 'name_desc';

export function compareByCode(a: string, b: string): number {
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}

export function sortRawMaterials(
  materials: RawMaterial[],
  sortBy: InventorySortOption = 'code_asc'
): RawMaterial[] {
  return [...materials].sort((a, b) => {
    if (sortBy === 'code_desc') {
      return compareByCode(b.codigo, a.codigo) || (a.cliente || '').localeCompare(b.cliente || '');
    }
    if (sortBy === 'name_asc') {
      return (
        a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) ||
        compareByCode(a.codigo, b.codigo) ||
        (a.cliente || '').localeCompare(b.cliente || '')
      );
    }
    if (sortBy === 'name_desc') {
      return (
        b.nombre.localeCompare(a.nombre, 'es', { sensitivity: 'base' }) ||
        compareByCode(a.codigo, b.codigo) ||
        (a.cliente || '').localeCompare(b.cliente || '')
      );
    }
    return compareByCode(a.codigo, b.codigo) || (a.cliente || '').localeCompare(b.cliente || '');
  });
}

export function sortConsolidatedRows(
  rows: ConsolidatedInventoryRow[],
  sortBy: InventorySortOption = 'code_asc'
): ConsolidatedInventoryRow[] {
  return [...rows].sort((a, b) => {
    if (sortBy === 'code_desc') {
      return compareByCode(b.codigo, a.codigo) || (a.cliente || '').localeCompare(b.cliente || '');
    }
    if (sortBy === 'name_asc') {
      return (
        a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) ||
        compareByCode(a.codigo, b.codigo) ||
        (a.cliente || '').localeCompare(b.cliente || '')
      );
    }
    if (sortBy === 'name_desc') {
      return (
        b.nombre.localeCompare(a.nombre, 'es', { sensitivity: 'base' }) ||
        compareByCode(a.codigo, b.codigo) ||
        (a.cliente || '').localeCompare(b.cliente || '')
      );
    }
    return compareByCode(a.codigo, b.codigo) || (a.cliente || '').localeCompare(b.cliente || '');
  });
}

export function createEmptyPeriod(month: string): InventoryPeriod {
  return {
    month,
    status: 'open',
    entries: [],
    theoreticals: {},
    updatedAt: new Date().toISOString(),
  };
}

// ---- Weekly Inventory (Operativo + Admin) ----
export interface WeeklyInventoryEntry {
  id: string;
  weekKey: string; // e.g. 2026-W53
  codigo: string; // 'SIN-CODIGO' while pendienteCatalogo is true
  nombre: string;
  cliente?: InventoryClient;
  pendienteCatalogo: boolean;
  modo: InventoryEntryMode;
  tarimas?: number;
  bolsas?: number;
  cantidad: number;
  unidad: WeightUnit;
  totalKg: number;
  totalLb: number;
  totalQq: number;
  resumenOriginal: string;
  motivo?: string;
  creadoPorRol: 'operator' | 'admin';
  ownerId?: string;
  createdAt: string;
  updatedAt: string;
}

export function getIsoWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function formatWeekLabel(weekKey: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!m) return weekKey;
  const year = Number(m[1]);
  const week = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dayOfWeek = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - dayOfWeek + 1 + (week - 1) * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const fmt = (dt: Date) =>
    `${dt.getUTCDate()} ${MONTH_NAMES_ES[dt.getUTCMonth()]?.slice(0, 3).toLowerCase() ?? ''}`;
  return `Semana ${week}, ${year} (${fmt(monday)} - ${fmt(sunday)})`;
}

export function getWeekDateOptions(count = 12): Array<{ key: string; label: string }> {
  const out: Array<{ key: string; label: string }> = [];
  const seen = new Set<string>();
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - i * 7);
    const key = getIsoWeekKey(dt);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label: formatWeekLabel(key) });
  }
  return out;
}

export interface WeeklyPeriod {
  weekKey: string; // YYYY-W##
  status: InventoryPeriodStatus;
  entries: InventoryEntry[]; // Admin Excel imports & adjustments
  theoreticals: Record<string, number>; // key -> quintales teóricos
  closedAt?: string;
  reopenedAt?: string;
  updatedAt: string;
}

export function createEmptyWeeklyPeriod(weekKey: string): WeeklyPeriod {
  return {
    weekKey,
    status: 'open',
    entries: [],
    theoreticals: {},
    updatedAt: new Date().toISOString(),
  };
}

export function isWeekKey(key: string): boolean {
  return /^\d{4}-W\d{2}$/.test(key);
}

export function getPreviousWeekKey(weekKey: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!m) return getIsoWeekKey();
  const year = Number(m[1]);
  const week = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dayOfWeek = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - dayOfWeek + 1 + (week - 1) * 7);
  // Step back 7 days to previous week's Monday (use local getters via UTC fields)
  const prevThursday = new Date(monday);
  prevThursday.setUTCDate(monday.getUTCDate() - 4);
  const yearStart = new Date(Date.UTC(prevThursday.getUTCFullYear(), 0, 1));
  const prevWeekNo = Math.ceil(((prevThursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${prevThursday.getUTCFullYear()}-W${String(prevWeekNo).padStart(2, '0')}`;
}

export function getPreviousPeriodKey(key: string): string {
  return isWeekKey(key) ? getPreviousWeekKey(key) : getPreviousMonthKey(key);
}

export function formatPeriodLabel(key: string): string {
  return isWeekKey(key) ? formatWeekLabel(key) : formatMonthLabel(key);
}

// ---- Cortes (Físico vs Teórico) ----
export type CutDifferenceLocation = 'fisico' | 'teorico' | 'cuadrado';

export interface InventoryCutRow {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  fisicoCantidad: number;
  fisicoUnidad: WeightUnit;
  fisicoQq: number;
  teoricoCantidad: number;
  teoricoUnidad: WeightUnit;
  teoricoQq: number;
  diferenciaQq: number; // fisicoQq - teoricoQq
  diferenciaPct: number | null;
  ubicacionDiferencia: CutDifferenceLocation;
  nota?: string;
}

export interface InventoryCut {
  id: string;
  titulo: string;
  fecha: string; // YYYY-MM-DD
  scope: InventoryClientFilter;
  origen?: 'manual' | 'mensual' | 'semanal';
  nota?: string;
  rows: InventoryCutRow[];
  createdAt: string;
  updatedAt: string;
}

export function computeCutRow(input: {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  fisicoCantidad: number;
  fisicoUnidad: WeightUnit;
  teoricoCantidad: number;
  teoricoUnidad: WeightUnit;
  nota?: string;
}): InventoryCutRow {
  const fisicoQq = convertWeight(input.fisicoCantidad, input.fisicoUnidad, 1).totalQq;
  const teoricoQq = convertWeight(input.teoricoCantidad, input.teoricoUnidad, 1).totalQq;
  const diferenciaQq = round4(fisicoQq - teoricoQq);
  const diferenciaPct =
    teoricoQq > 0 ? round2((diferenciaQq / teoricoQq) * 100) : null;
  const ubicacionDiferencia: CutDifferenceLocation =
    Math.abs(diferenciaQq) <= 0.005
      ? 'cuadrado'
      : diferenciaQq > 0
      ? 'fisico'
      : 'teorico';
  return {
    id: input.id,
    codigo: input.codigo,
    nombre: input.nombre,
    ...(input.cliente ? { cliente: input.cliente } : {}),
    fisicoCantidad: input.fisicoCantidad,
    fisicoUnidad: input.fisicoUnidad,
    fisicoQq,
    teoricoCantidad: input.teoricoCantidad,
    teoricoUnidad: input.teoricoUnidad,
    teoricoQq,
    diferenciaQq,
    diferenciaPct,
    ubicacionDiferencia,
    ...(input.nota?.trim() ? { nota: input.nota.trim().slice(0, 200) } : {}),
  };
}

