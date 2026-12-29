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
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebaseAuth';
import { OperationType, handleFirestoreError } from './firestoreRecords';
import {
  InventoryClient,
  InventoryEntry,
  InventoryPeriod,
  RawMaterial,
  WeightUnit,
  buildMaterialDocId,
  createEmptyPeriod,
  getPreviousMonthKey,
  normalizeInventoryClient,
} from '../types/rawMaterialInventory';

const MATERIALS_COLLECTION = 'raw_materials';
const PERIODS_COLLECTION = 'inventory_periods';

function parseTimestamp(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

export async function fetchFirestoreMaterials(): Promise<RawMaterial[]> {
  try {
    const snap = await getDocs(query(collection(db, MATERIALS_COLLECTION), limit(500)));
    const items: RawMaterial[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const unit: WeightUnit =
        d.unidadBase === 'lb' || d.unidadBase === 'qq' ? d.unidadBase : 'kg';
      const item: RawMaterial = {
        id: String(d.id || docSnap.id),
        codigo: String(d.codigo || docSnap.id),
        nombre: String(d.nombre || ''),
        unidadBase: unit,
        updatedAt: parseTimestamp(d.updatedAt),
      };
      const cliente = normalizeInventoryClient(d.cliente);
      if (cliente) item.cliente = cliente;
      if (typeof d.pesoPorBolsa === 'number' && Number.isFinite(d.pesoPorBolsa) && d.pesoPorBolsa > 0) {
        item.pesoPorBolsa = d.pesoPorBolsa;
      }
      if (typeof d.categoria === 'string' && d.categoria.trim()) {
        item.categoria = d.categoria.trim().slice(0, 60);
      }
      return item;
    });
    return items.sort(
      (a, b) =>
        a.codigo.localeCompare(b.codigo, 'es', { numeric: true }) ||
        (a.cliente || '').localeCompare(b.cliente || '')
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, MATERIALS_COLLECTION);
  }
}

export async function importFirestoreMaterials(
  incoming: Array<{
    codigo: string;
    nombre: string;
    cliente?: InventoryClient;
    unidadBase: WeightUnit;
    pesoPorBolsa?: number;
    categoria?: string;
  }>,
  existing: RawMaterial[],
  mode: 'upsert' | 'skip_existing'
): Promise<{
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  materials: RawMaterial[];
}> {
  const byId = new Map<string, RawMaterial>(existing.map((m) => [m.id, m]));
  const toWrite: RawMaterial[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const nowIso = new Date().toISOString();

  for (const raw of incoming) {
    const codigo = raw.codigo.trim().slice(0, 40);
    const nombre = raw.nombre.trim().slice(0, 120);
    if (!codigo || !nombre) continue;
    const cliente = normalizeInventoryClient(raw.cliente);
    const id = buildMaterialDocId(codigo, cliente);
    const exists = byId.has(id);

    if (exists && mode === 'skip_existing') {
      skippedCount++;
      continue;
    }

    const item: RawMaterial = {
      id,
      codigo,
      nombre,
      unidadBase: raw.unidadBase === 'lb' || raw.unidadBase === 'qq' ? raw.unidadBase : 'kg',
      updatedAt: nowIso,
    };
    if (cliente) item.cliente = cliente;
    if (typeof raw.pesoPorBolsa === 'number' && Number.isFinite(raw.pesoPorBolsa) && raw.pesoPorBolsa > 0) {
      item.pesoPorBolsa = Math.min(100000, Number(raw.pesoPorBolsa));
    }
    if (raw.categoria?.trim()) {
      item.categoria = raw.categoria.trim().slice(0, 60);
    }

    if (exists) updatedCount++;
    else createdCount++;
    byId.set(id, item);
    toWrite.push(item);
  }

  const CHUNK_SIZE = 200;
  for (let i = 0; i < toWrite.length; i += CHUNK_SIZE) {
    const slice = toWrite.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of slice) {
      const payload: Record<string, unknown> = {
        id: item.id,
        codigo: item.codigo,
        nombre: item.nombre,
        unidadBase: item.unidadBase,
        updatedAt: serverTimestamp(),
      };
      if (item.cliente) payload.cliente = item.cliente;
      if (item.pesoPorBolsa !== undefined) payload.pesoPorBolsa = item.pesoPorBolsa;
      if (item.categoria !== undefined) payload.categoria = item.categoria;
      batch.set(doc(db, MATERIALS_COLLECTION, item.id), payload);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, MATERIALS_COLLECTION);
    }
  }

  const materials = Array.from(byId.values()).sort(
    (a, b) =>
      a.codigo.localeCompare(b.codigo, 'es', { numeric: true }) ||
      (a.cliente || '').localeCompare(b.cliente || '')
  );
  return { createdCount, updatedCount, skippedCount, materials };
}

export async function deleteFirestoreMaterial(id: string): Promise<void> {
  const path = `${MATERIALS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, MATERIALS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function hydratePeriod(month: string, d: Record<string, unknown> | undefined): InventoryPeriod {
  if (!d) return createEmptyPeriod(month);
  const rawEntries = Array.isArray(d.entries) ? (d.entries as InventoryEntry[]) : [];
  const rawTheo =
    d.theoreticals && typeof d.theoreticals === 'object'
      ? (d.theoreticals as Record<string, number>)
      : {};
  const period: InventoryPeriod = {
    month,
    status: d.status === 'closed' ? 'closed' : 'open',
    entries: rawEntries,
    theoreticals: rawTheo,
    updatedAt: parseTimestamp(d.updatedAt),
  };
  if (typeof d.closedAt === 'string' && d.closedAt.trim()) period.closedAt = d.closedAt;
  if (typeof d.reopenedAt === 'string' && d.reopenedAt.trim()) period.reopenedAt = d.reopenedAt;
  return period;
}

export async function fetchFirestorePeriodPair(
  month: string
): Promise<{ period: InventoryPeriod; previousPeriod: InventoryPeriod | null }> {
  const prevMonth = getPreviousMonthKey(month);
  try {
    const [curSnap, prevSnap] = await Promise.all([
      getDoc(doc(db, PERIODS_COLLECTION, month)),
      getDoc(doc(db, PERIODS_COLLECTION, prevMonth)),
    ]);
    return {
      period: curSnap.exists() ? hydratePeriod(month, curSnap.data()) : createEmptyPeriod(month),
      previousPeriod: prevSnap.exists() ? hydratePeriod(prevMonth, prevSnap.data()) : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${PERIODS_COLLECTION}/${month}`);
  }
}

function sanitizeEntriesForFirestore(entries: InventoryEntry[]): InventoryEntry[] {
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

export async function saveFirestorePeriod(period: InventoryPeriod): Promise<InventoryPeriod> {
  const path = `${PERIODS_COLLECTION}/${period.month}`;
  const cleanEntries = sanitizeEntriesForFirestore(period.entries);
  const cleanTheoreticals: Record<string, number> = {};
  for (const [k, v] of Object.entries(period.theoreticals || {})) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      cleanTheoreticals[k.trim().toUpperCase().slice(0, 60)] = v;
    }
  }

  const payload: Record<string, unknown> = {
    month: period.month,
    status: period.status === 'closed' ? 'closed' : 'open',
    entries: cleanEntries,
    theoreticals: cleanTheoreticals,
    updatedAt: serverTimestamp(),
  };
  if (period.closedAt) payload.closedAt = period.closedAt.slice(0, 40);
  if (period.reopenedAt) payload.reopenedAt = period.reopenedAt.slice(0, 40);

  try {
    await setDoc(doc(db, PERIODS_COLLECTION, period.month), payload);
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
