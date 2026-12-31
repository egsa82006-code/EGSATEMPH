import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebaseAuth';
import { OperationType, handleFirestoreError } from './firestoreRecords';
import {
  InventoryClient,
  InventoryClientFilter,
  InventoryCut,
  InventoryCutRow,
  InventoryEntry,
  InventoryEntryMode,
  WeeklyInventoryEntry,
  WeeklyPeriod,
  WeightUnit,
  createEmptyWeeklyPeriod,
  getPreviousWeekKey,
  normalizeInventoryClient,
} from '../types/rawMaterialInventory';

const WEEKLY_COLLECTION = 'weekly_inventory';
const WEEKLY_PERIODS_COLLECTION = 'weekly_periods';
const CUTS_COLLECTION = 'inventory_cuts';

function parseTimestamp(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function hydrateWeeklyEntry(id: string, d: Record<string, unknown>): WeeklyInventoryEntry {
  const modo: InventoryEntryMode =
    d.modo === 'bags' || d.modo === 'pallets' ? d.modo : 'direct';
  const unidad: WeightUnit =
    d.unidad === 'lb' || d.unidad === 'qq' ? d.unidad : 'kg';
  const entry: WeeklyInventoryEntry = {
    id: String(d.id || id),
    weekKey: String(d.weekKey || ''),
    codigo: String(d.codigo || 'SIN-CODIGO'),
    nombre: String(d.nombre || ''),
    pendienteCatalogo: Boolean(d.pendienteCatalogo),
    modo,
    cantidad: Number(d.cantidad) || 0,
    unidad,
    totalKg: Number(d.totalKg) || 0,
    totalLb: Number(d.totalLb) || 0,
    totalQq: Number(d.totalQq) || 0,
    resumenOriginal: String(d.resumenOriginal || ''),
    creadoPorRol: d.creadoPorRol === 'admin' ? 'admin' : 'operator',
    ownerId: typeof d.ownerId === 'string' ? d.ownerId : undefined,
    createdAt: parseTimestamp(d.createdAt),
    updatedAt: parseTimestamp(d.updatedAt),
  };
  const cliente = normalizeInventoryClient(d.cliente);
  if (cliente) entry.cliente = cliente;
  if (typeof d.tarimas === 'number' && Number.isFinite(d.tarimas)) entry.tarimas = d.tarimas;
  if (typeof d.bolsas === 'number' && Number.isFinite(d.bolsas)) entry.bolsas = d.bolsas;
  if (typeof d.motivo === 'string' && d.motivo.trim()) entry.motivo = d.motivo.trim().slice(0, 240);
  return entry;
}

export async function fetchFirestoreWeeklyEntries(options: {
  isAdmin: boolean;
  uid: string;
}): Promise<WeeklyInventoryEntry[]> {
  try {
    const q = options.isAdmin
      ? query(collection(db, WEEKLY_COLLECTION), limit(500))
      : query(
          collection(db, WEEKLY_COLLECTION),
          where('ownerId', '==', options.uid),
          limit(250)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => hydrateWeeklyEntry(docSnap.id, docSnap.data()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, WEEKLY_COLLECTION);
  }
}

export async function createFirestoreWeeklyEntry(
  entry: Omit<WeeklyInventoryEntry, 'ownerId' | 'createdAt' | 'updatedAt'>,
  uid: string
): Promise<WeeklyInventoryEntry> {
  const path = `${WEEKLY_COLLECTION}/${entry.id}`;
  const payload: Record<string, unknown> = {
    id: entry.id.slice(0, 64),
    weekKey: entry.weekKey,
    codigo: entry.codigo.trim().slice(0, 40) || 'SIN-CODIGO',
    nombre: entry.nombre.trim().slice(0, 120),
    pendienteCatalogo: Boolean(entry.pendienteCatalogo),
    modo: entry.modo,
    cantidad: Number(entry.cantidad),
    unidad: entry.unidad,
    totalKg: Number(entry.totalKg),
    totalLb: Number(entry.totalLb),
    totalQq: Number(entry.totalQq),
    resumenOriginal: entry.resumenOriginal.slice(0, 120),
    creadoPorRol: entry.creadoPorRol,
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (entry.cliente) payload.cliente = entry.cliente;
  if (typeof entry.tarimas === 'number' && entry.tarimas > 0) payload.tarimas = entry.tarimas;
  if (typeof entry.bolsas === 'number' && entry.bolsas > 0) payload.bolsas = entry.bolsas;
  if (entry.motivo?.trim()) payload.motivo = entry.motivo.trim().slice(0, 240);

  try {
    await setDoc(doc(db, WEEKLY_COLLECTION, entry.id), payload);
    const nowIso = new Date().toISOString();
    return {
      ...entry,
      ownerId: uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function assignFirestoreWeeklyEntryToCatalog(
  entryId: string,
  catalog: { codigo: string; nombre: string; cliente?: InventoryClient }
): Promise<void> {
  const path = `${WEEKLY_COLLECTION}/${entryId}`;
  const patch: Record<string, unknown> = {
    codigo: catalog.codigo.trim().slice(0, 40),
    nombre: catalog.nombre.trim().slice(0, 120),
    pendienteCatalogo: false,
    updatedAt: serverTimestamp(),
  };
  if (catalog.cliente) patch.cliente = catalog.cliente;
  try {
    await updateDoc(doc(db, WEEKLY_COLLECTION, entryId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFirestoreWeeklyEntry(entryId: string): Promise<void> {
  const path = `${WEEKLY_COLLECTION}/${entryId}`;
  try {
    await deleteDoc(doc(db, WEEKLY_COLLECTION, entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---- Weekly Periods (Admin Only — Excel imports, adjustments, theoreticals, lock) ----
function hydrateWeeklyPeriod(
  weekKey: string,
  d: Record<string, unknown> | undefined
): WeeklyPeriod {
  if (!d) return createEmptyWeeklyPeriod(weekKey);
  const rawEntries = Array.isArray(d.entries) ? (d.entries as InventoryEntry[]) : [];
  const rawTheo =
    d.theoreticals && typeof d.theoreticals === 'object'
      ? (d.theoreticals as Record<string, number>)
      : {};
  const period: WeeklyPeriod = {
    weekKey,
    status: d.status === 'closed' ? 'closed' : 'open',
    entries: rawEntries,
    theoreticals: rawTheo,
    updatedAt: parseTimestamp(d.updatedAt),
  };
  if (typeof d.closedAt === 'string' && d.closedAt.trim()) period.closedAt = d.closedAt;
  if (typeof d.reopenedAt === 'string' && d.reopenedAt.trim()) period.reopenedAt = d.reopenedAt;
  return period;
}

function sanitizeWeeklyPeriodEntries(entries: InventoryEntry[]): InventoryEntry[] {
  return entries.slice(0, 1000).map((e) => {
    const clean: InventoryEntry = {
      id: String(e.id),
      codigo: String(e.codigo).slice(0, 40),
      nombre: String(e.nombre).slice(0, 120),
      tipo: e.tipo === 'adjustment' || e.tipo === 'excel' ? e.tipo : 'count',
      modo: e.modo === 'bags' || e.modo === 'pallets' ? e.modo : 'direct',
      signo: e.signo === -1 ? -1 : 1,
      cantidad: Number(e.cantidad),
      unidad: e.unidad === 'lb' || e.unidad === 'qq' ? e.unidad : 'kg',
      totalKg: Number(e.totalKg),
      totalLb: Number(e.totalLb),
      totalQq: Number(e.totalQq),
      resumenOriginal: String(e.resumenOriginal).slice(0, 120),
      createdAt: String(e.createdAt),
    };
    if (typeof e.tarimas === 'number' && Number.isFinite(e.tarimas)) clean.tarimas = e.tarimas;
    if (typeof e.bolsas === 'number' && Number.isFinite(e.bolsas)) clean.bolsas = e.bolsas;
    const cliente = normalizeInventoryClient(e.cliente);
    if (cliente) clean.cliente = cliente;
    if (e.motivo?.trim()) clean.motivo = e.motivo.trim().slice(0, 240);
    return clean;
  });
}

export async function fetchFirestoreWeeklyPeriodPair(
  weekKey: string
): Promise<{ period: WeeklyPeriod; previousPeriod: WeeklyPeriod | null }> {
  const prevWeekKey = getPreviousWeekKey(weekKey);
  try {
    const [curSnap, prevSnap] = await Promise.all([
      getDoc(doc(db, WEEKLY_PERIODS_COLLECTION, weekKey)),
      getDoc(doc(db, WEEKLY_PERIODS_COLLECTION, prevWeekKey)),
    ]);
    return {
      period: curSnap.exists()
        ? hydrateWeeklyPeriod(weekKey, curSnap.data())
        : createEmptyWeeklyPeriod(weekKey),
      previousPeriod: prevSnap.exists()
        ? hydrateWeeklyPeriod(prevWeekKey, prevSnap.data())
        : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${WEEKLY_PERIODS_COLLECTION}/${weekKey}`);
  }
}

export async function saveFirestoreWeeklyPeriod(period: WeeklyPeriod): Promise<WeeklyPeriod> {
  const path = `${WEEKLY_PERIODS_COLLECTION}/${period.weekKey}`;
  const cleanEntries = sanitizeWeeklyPeriodEntries(period.entries);
  const cleanTheoreticals: Record<string, number> = {};
  for (const [k, v] of Object.entries(period.theoreticals || {})) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      cleanTheoreticals[k.trim().toUpperCase().slice(0, 60)] = v;
    }
  }

  const payload: Record<string, unknown> = {
    weekKey: period.weekKey,
    status: period.status === 'closed' ? 'closed' : 'open',
    entries: cleanEntries,
    theoreticals: cleanTheoreticals,
    updatedAt: serverTimestamp(),
  };
  if (period.closedAt) payload.closedAt = period.closedAt.slice(0, 40);
  if (period.reopenedAt) payload.reopenedAt = period.reopenedAt.slice(0, 40);

  try {
    await setDoc(doc(db, WEEKLY_PERIODS_COLLECTION, period.weekKey), payload);
    return {
      ...period,
      entries: cleanEntries,
      theoreticals: cleanTheoreticals,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---- Cortes (Físico vs Teórico — Admin Only) ----
function hydrateCut(id: string, d: Record<string, unknown>): InventoryCut {
  const rawScope = String(d.scope || 'ALL');
  const scope: InventoryClientFilter =
    rawScope === 'IDC' || rawScope === 'KIKIRIKI' || rawScope === 'FABRICA'
      ? rawScope
      : 'ALL';
  const origen =
    d.origen === 'mensual' || d.origen === 'semanal' ? d.origen : 'manual';
  const rows = Array.isArray(d.rows) ? (d.rows as InventoryCutRow[]) : [];
  const cut: InventoryCut = {
    id: String(d.id || id),
    titulo: String(d.titulo || 'Corte de Inventario'),
    fecha: String(d.fecha || new Date().toISOString().slice(0, 10)),
    scope,
    origen,
    rows,
    createdAt: parseTimestamp(d.createdAt),
    updatedAt: parseTimestamp(d.updatedAt),
  };
  if (typeof d.nota === 'string' && d.nota.trim()) cut.nota = d.nota.trim().slice(0, 240);
  return cut;
}

export async function fetchFirestoreCuts(): Promise<InventoryCut[]> {
  try {
    const snap = await getDocs(query(collection(db, CUTS_COLLECTION), limit(100)));
    return snap.docs
      .map((docSnap) => hydrateCut(docSnap.id, docSnap.data()))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, CUTS_COLLECTION);
  }
}

export async function saveFirestoreCut(
  cut: Omit<InventoryCut, 'createdAt' | 'updatedAt'> & { createdAt?: string }
): Promise<InventoryCut> {
  const path = `${CUTS_COLLECTION}/${cut.id}`;
  const cleanRows = cut.rows.slice(0, 500).map((r) => {
    const item: Record<string, unknown> = {
      id: r.id,
      codigo: r.codigo.slice(0, 40),
      nombre: r.nombre.slice(0, 120),
      fisicoCantidad: Number(r.fisicoCantidad) || 0,
      fisicoUnidad: r.fisicoUnidad,
      fisicoQq: Number(r.fisicoQq) || 0,
      teoricoCantidad: Number(r.teoricoCantidad) || 0,
      teoricoUnidad: r.teoricoUnidad,
      teoricoQq: Number(r.teoricoQq) || 0,
      diferenciaQq: Number(r.diferenciaQq) || 0,
      diferenciaPct: r.diferenciaPct === null ? null : Number(r.diferenciaPct),
      ubicacionDiferencia: r.ubicacionDiferencia,
    };
    if (r.cliente) item.cliente = r.cliente;
    if (r.nota?.trim()) item.nota = r.nota.trim().slice(0, 200);
    return item;
  });

  const basePayload: Record<string, unknown> = {
    id: cut.id.slice(0, 64),
    titulo: cut.titulo.trim().slice(0, 120),
    fecha: cut.fecha,
    scope: cut.scope,
    origen: cut.origen ?? 'manual',
    rows: cleanRows,
    updatedAt: serverTimestamp(),
  };
  if (cut.nota?.trim()) basePayload.nota = cut.nota.trim().slice(0, 240);

  try {
    const ref = doc(db, CUTS_COLLECTION, cut.id);
    const snap = await getDoc(ref);
    const nowIso = new Date().toISOString();
    if (snap.exists()) {
      await updateDoc(ref, basePayload);
      return {
        ...cut,
        createdAt: parseTimestamp(snap.data().createdAt),
        updatedAt: nowIso,
      };
    }
    await setDoc(ref, {
      ...basePayload,
      createdAt: serverTimestamp(),
    });
    return {
      ...cut,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFirestoreCut(cutId: string): Promise<void> {
  const path = `${CUTS_COLLECTION}/${cutId}`;
  try {
    await deleteDoc(doc(db, CUTS_COLLECTION, cutId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
