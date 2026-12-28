import { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebaseAuth';
import {
  AlertThresholds,
  AssignedLocation,
  DEFAULT_ALERT_THRESHOLDS,
  InspectionRecord,
  LocationPoint,
  TempUnit,
  computeRecordStatus,
} from '../types/inventory';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const COLLECTION_NAME = 'inspection_records';
const BOOTSTRAP_ADMIN_EMAIL = 'egsa82006@gmail.com';

export function isFirebaseAdminUser(user: User | null): boolean {
  return Boolean(user && user.emailVerified && user.email === BOOTSTRAP_ADMIN_EMAIL);
}

function sanitizeId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
}

function generateFirestoreRecordId(fecha: string): string {
  const dateCompact = fecha.replace(/-/g, '');
  const randomSuffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  return sanitizeId(`REG-${dateCompact}-${randomSuffix}`);
}

export function subscribeToInspectionRecords(
  user: User,
  onData: (records: InspectionRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = COLLECTION_NAME;
  const adminAccess = isFirebaseAdminUser(user);

  const q = adminAccess
    ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(150))
    : query(
        collection(db, path),
        where('ownerId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        limit(150)
      );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: InspectionRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdTs = d.createdAt instanceof Timestamp ? d.createdAt.toDate().toISOString() : new Date().toISOString();
        return {
          id: String(d.id || docSnap.id),
          fecha: String(d.fecha || ''),
          hora: String(d.hora || ''),
          barco: String(d.barco || 'Sin asignar'),
          ubicacion: (d.ubicacion as AssignedLocation) || 'Sin asignar',
          temperatura: Number(d.temperatura ?? 0),
          unidadTemp: d.unidadTemp === '°F' ? '°F' : '°C',
          humedad: Number(d.humedad ?? 0),
          observaciones: String(d.observaciones || ''),
          estado: d.estado || 'Normal',
          capturadoPor: d.capturadoPor ? String(d.capturadoPor) : undefined,
          tipoInstrumento: d.tipoInstrumento ? String(d.tipoInstrumento) : undefined,
          enDevolucion: Boolean(d.enDevolucion),
          barcoAnterior: d.barcoAnterior ? String(d.barcoAnterior) : undefined,
          ubicacionAnterior: d.ubicacionAnterior ? (d.ubicacionAnterior as AssignedLocation) : undefined,
          motivoDevolucion: d.motivoDevolucion ? String(d.motivoDevolucion) : undefined,
          devueltoAt: d.devueltoAt ? String(d.devueltoAt) : undefined,
          createdAt: createdTs,
        };
      });
      items.sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export interface CreateRecordInput {
  fecha: string;
  hora: string;
  barco: string;
  ubicacion: AssignedLocation;
  temperatura: number;
  unidadTemp: TempUnit;
  humedad: number;
  observaciones: string;
  capturadoPor?: string;
  tipoInstrumento?: string;
}

export async function createFirestoreRecord(
  user: User,
  input: CreateRecordInput,
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS
): Promise<InspectionRecord> {
  const recordId = generateFirestoreRecordId(input.fecha);
  const path = `${COLLECTION_NAME}/${recordId}`;
  const cleanBarco = (input.barco.trim() || 'Sin asignar').slice(0, 100);
  const cleanObs = input.observaciones.trim().slice(0, 500);
  const cleanTemp = Number(input.temperatura.toFixed(1));
  const cleanHum = Number(input.humedad.toFixed(1));
  const estado = computeRecordStatus(cleanTemp, input.unidadTemp, cleanHum, thresholds);

  const payload: Record<string, unknown> = {
    id: recordId,
    fecha: input.fecha.slice(0, 10),
    hora: input.hora.slice(0, 5),
    barco: cleanBarco,
    ubicacion: input.ubicacion,
    temperatura: cleanTemp,
    unidadTemp: input.unidadTemp,
    humedad: cleanHum,
    observaciones: cleanObs,
    estado,
    ownerId: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.capturadoPor?.trim()) {
    payload.capturadoPor = input.capturadoPor.trim().slice(0, 64);
  }
  if (input.tipoInstrumento?.trim()) {
    payload.tipoInstrumento = input.tipoInstrumento.trim().slice(0, 120);
  }

  try {
    await setDoc(doc(db, COLLECTION_NAME, recordId), payload);
    return {
      id: recordId,
      fecha: String(payload.fecha),
      hora: String(payload.hora),
      barco: cleanBarco,
      ubicacion: input.ubicacion,
      temperatura: cleanTemp,
      unidadTemp: input.unidadTemp,
      humedad: cleanHum,
      observaciones: cleanObs,
      estado,
      capturadoPor: payload.capturadoPor as string | undefined,
      tipoInstrumento: payload.tipoInstrumento as string | undefined,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function bulkAssignFirestoreRecords(
  records: InspectionRecord[],
  ids: string[],
  barco: string,
  ubicacion: LocationPoint,
  observaciones: string
): Promise<InspectionRecord[]> {
  const cleanBarco = barco.trim().slice(0, 100);
  const cleanObs = observaciones.trim().slice(0, 500);
  const batch = writeBatch(db);
  const idSet = new Set(ids);
  const updated: InspectionRecord[] = [];

  for (const r of records) {
    if (!idSet.has(r.id)) continue;
    const nextObs = cleanObs.length > 0 ? cleanObs : r.observaciones;
    batch.update(doc(db, COLLECTION_NAME, r.id), {
      barco: cleanBarco,
      ubicacion,
      observaciones: nextObs,
      enDevolucion: false,
      barcoAnterior: deleteField(),
      ubicacionAnterior: deleteField(),
      motivoDevolucion: deleteField(),
      devueltoAt: deleteField(),
      updatedAt: serverTimestamp(),
    });
    updated.push({
      ...r,
      barco: cleanBarco,
      ubicacion,
      observaciones: nextObs,
      enDevolucion: false,
      barcoAnterior: undefined,
      ubicacionAnterior: undefined,
      motivoDevolucion: undefined,
      devueltoAt: undefined,
    });
  }

  try {
    await batch.commit();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, COLLECTION_NAME);
  }
}

export async function returnFirestoreAssignments(
  records: InspectionRecord[],
  ids: string[],
  motivo: string
): Promise<InspectionRecord[]> {
  const cleanMotivo = motivo.trim().slice(0, 300);
  const returnedAt = new Date().toISOString();
  const idSet = new Set(ids);
  const batch = writeBatch(db);
  const updated: InspectionRecord[] = [];

  for (const r of records) {
    if (!idSet.has(r.id)) continue;
    if (!r.barco || r.barco === 'Sin asignar') continue;

    const patchPayload: Record<string, unknown> = {
      barco: 'Sin asignar',
      enDevolucion: true,
      barcoAnterior: r.barco.slice(0, 100),
      ubicacionAnterior: r.ubicacion,
      devueltoAt: returnedAt,
      updatedAt: serverTimestamp(),
    };
    if (cleanMotivo) {
      patchPayload.motivoDevolucion = cleanMotivo;
    } else {
      patchPayload.motivoDevolucion = deleteField();
    }

    batch.update(doc(db, COLLECTION_NAME, r.id), patchPayload);
    updated.push({
      ...r,
      barco: 'Sin asignar',
      enDevolucion: true,
      barcoAnterior: r.barco.slice(0, 100),
      ubicacionAnterior: r.ubicacion,
      motivoDevolucion: cleanMotivo || undefined,
      devueltoAt: returnedAt,
    });
  }

  if (updated.length === 0) return [];

  try {
    await batch.commit();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, COLLECTION_NAME);
  }
}

export async function updateFirestoreRecord(
  id: string,
  patch: {
    fecha: string;
    hora: string;
    barco: string;
    ubicacion: AssignedLocation;
    temperatura: number;
    unidadTemp: TempUnit;
    humedad: number;
    observaciones: string;
  },
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS
): Promise<InspectionRecord> {
  const path = `${COLLECTION_NAME}/${id}`;
  const cleanBarco = (patch.barco.trim() || 'Sin asignar').slice(0, 100);
  const cleanObs = patch.observaciones.trim().slice(0, 500);
  const cleanTemp = Number(patch.temperatura.toFixed(1));
  const cleanHum = Number(patch.humedad.toFixed(1));
  const estado = computeRecordStatus(cleanTemp, patch.unidadTemp, cleanHum, thresholds);
  const isAssignedNow = cleanBarco !== 'Sin asignar' && patch.ubicacion !== 'Sin asignar';

  try {
    const updatePayload: Record<string, unknown> = {
      fecha: patch.fecha.slice(0, 10),
      hora: patch.hora.slice(0, 5),
      barco: cleanBarco,
      ubicacion: patch.ubicacion,
      temperatura: cleanTemp,
      unidadTemp: patch.unidadTemp,
      humedad: cleanHum,
      observaciones: cleanObs,
      estado,
      updatedAt: serverTimestamp(),
    };
    if (isAssignedNow) {
      updatePayload.enDevolucion = false;
      updatePayload.barcoAnterior = deleteField();
      updatePayload.ubicacionAnterior = deleteField();
      updatePayload.motivoDevolucion = deleteField();
      updatePayload.devueltoAt = deleteField();
    }
    await updateDoc(doc(db, COLLECTION_NAME, id), updatePayload);
    return {
      id,
      fecha: patch.fecha,
      hora: patch.hora,
      barco: cleanBarco,
      ubicacion: patch.ubicacion,
      temperatura: cleanTemp,
      unidadTemp: patch.unidadTemp,
      humedad: cleanHum,
      observaciones: cleanObs,
      estado,
      enDevolucion: isAssignedNow ? false : undefined,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFirestoreRecord(id: string): Promise<void> {
  const path = `${COLLECTION_NAME}/${id}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllFirestoreRecords(recordIds: string[]): Promise<number> {
  if (recordIds.length === 0) return 0;
  let deletedCount = 0;
  const CHUNK_SIZE = 200;

  for (let i = 0; i < recordIds.length; i += CHUNK_SIZE) {
    const slice = recordIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const id of slice) {
      batch.delete(doc(db, COLLECTION_NAME, id));
    }
    try {
      await batch.commit();
      deletedCount += slice.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTION_NAME);
    }
  }

  return deletedCount;
}

export async function importLocalRecordsToFirestore(
  user: User,
  localRecords: InspectionRecord[],
  existingIds: Set<string>
): Promise<number> {
  const toImport = localRecords.filter((r) => !existingIds.has(r.id)).slice(0, 20);
  if (toImport.length === 0) return 0;

  const batch = writeBatch(db);
  for (const r of toImport) {
    const cleanId = sanitizeId(r.id);
    const payload: Record<string, unknown> = {
      id: cleanId,
      fecha: r.fecha.slice(0, 10),
      hora: r.hora.slice(0, 5),
      barco: (r.barco || 'Sin asignar').slice(0, 100),
      ubicacion: r.ubicacion || 'Sin asignar',
      temperatura: Number(r.temperatura.toFixed(1)),
      unidadTemp: r.unidadTemp,
      humedad: Number(r.humedad.toFixed(1)),
      observaciones: (r.observaciones || '').slice(0, 500),
      estado: r.estado,
      ownerId: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (r.capturadoPor) payload.capturadoPor = r.capturadoPor.slice(0, 64);
    if (r.tipoInstrumento) payload.tipoInstrumento = r.tipoInstrumento.slice(0, 120);

    batch.set(doc(db, COLLECTION_NAME, cleanId), payload);
  }

  try {
    await batch.commit();
    return toImport.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
  }
}

export async function restoreFirestoreRecords(
  user: User,
  recordsToRestore: InspectionRecord[],
  existingIds: Set<string>,
  overwriteExisting: boolean,
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS
): Promise<{ createdCount: number; updatedCount: number }> {
  let createdCount = 0;
  let updatedCount = 0;
  const CHUNK_SIZE = 200;

  for (let i = 0; i < recordsToRestore.length; i += CHUNK_SIZE) {
    const slice = recordsToRestore.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    let opsInBatch = 0;

    for (const r of slice) {
      const cleanId = sanitizeId(r.id);
      const cleanBarco = (r.barco.trim() || 'Sin asignar').slice(0, 100);
      const cleanObs = (r.observaciones || '').trim().slice(0, 500);
      const cleanTemp = Number(r.temperatura.toFixed(1));
      const cleanHum = Number(r.humedad.toFixed(1));
      const estado = computeRecordStatus(cleanTemp, r.unidadTemp, cleanHum, thresholds);

      if (!existingIds.has(cleanId)) {
        const payload: Record<string, unknown> = {
          id: cleanId,
          fecha: r.fecha.slice(0, 10),
          hora: r.hora.slice(0, 5),
          barco: cleanBarco,
          ubicacion: r.ubicacion || 'Sin asignar',
          temperatura: cleanTemp,
          unidadTemp: r.unidadTemp,
          humedad: cleanHum,
          observaciones: cleanObs,
          estado,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (r.capturadoPor?.trim()) payload.capturadoPor = r.capturadoPor.trim().slice(0, 64);
        if (r.tipoInstrumento?.trim()) payload.tipoInstrumento = r.tipoInstrumento.trim().slice(0, 120);

        batch.set(doc(db, COLLECTION_NAME, cleanId), payload);
        existingIds.add(cleanId);
        createdCount++;
        opsInBatch++;
      } else if (overwriteExisting) {
        batch.update(doc(db, COLLECTION_NAME, cleanId), {
          fecha: r.fecha.slice(0, 10),
          hora: r.hora.slice(0, 5),
          barco: cleanBarco,
          ubicacion: r.ubicacion || 'Sin asignar',
          temperatura: cleanTemp,
          unidadTemp: r.unidadTemp,
          humedad: cleanHum,
          observaciones: cleanObs,
          estado,
          updatedAt: serverTimestamp(),
        });
        updatedCount++;
        opsInBatch++;
      }
    }

    if (opsInBatch > 0) {
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
      }
    }
  }

  return { createdCount, updatedCount };
}

export async function recalculateFirestoreStatuses(
  records: InspectionRecord[],
  thresholds: AlertThresholds
): Promise<{ updatedCount: number; updatedRecords: InspectionRecord[] }> {
  const changed: InspectionRecord[] = [];
  const nextAll: InspectionRecord[] = records.map((r) => {
    const nextEstado = computeRecordStatus(r.temperatura, r.unidadTemp, r.humedad, thresholds);
    if (nextEstado !== r.estado) {
      const updated = { ...r, estado: nextEstado };
      changed.push(updated);
      return updated;
    }
    return r;
  });

  const CHUNK_SIZE = 200;
  for (let i = 0; i < changed.length; i += CHUNK_SIZE) {
    const slice = changed.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const r of slice) {
      batch.update(doc(db, COLLECTION_NAME, r.id), {
        estado: r.estado,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, COLLECTION_NAME);
    }
  }

  return { updatedCount: changed.length, updatedRecords: nextAll };
}
