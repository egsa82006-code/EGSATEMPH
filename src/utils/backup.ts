import {
  AssignedLocation,
  InspectionRecord,
  LOCATION_POINTS,
  TempUnit,
  computeRecordStatus,
  getLocalDateString,
} from '../types/inventory';

export interface TermoPuertoBackup {
  format: 'termopuerto-backup-v1';
  app: 'TermoPuerto';
  exportedAt: string;
  source: 'firestore' | 'local';
  totalRecords: number;
  records: InspectionRecord[];
}

export interface ParsedBackupResult {
  validRecords: InspectionRecord[];
  rejectedCount: number;
  exportedAt: string | null;
  source: string | null;
}

const VALID_LOCATIONS = new Set<AssignedLocation>([...LOCATION_POINTS, 'Sin asignar']);

function sanitizeBackupId(raw: unknown, fallbackIdx: number, fecha: string): string {
  const base = typeof raw === 'string' ? raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-') : '';
  if (base.length >= 3 && base.length <= 64) {
    return base;
  }
  const compact = fecha.replace(/-/g, '') || '00000000';
  return `REG-${compact}-RES${String(fallbackIdx + 1).padStart(3, '0')}`;
}

export function buildBackupPayload(
  records: InspectionRecord[],
  source: 'firestore' | 'local'
): TermoPuertoBackup {
  const sorted = [...records].sort((a, b) =>
    `${b.fecha} ${b.hora} ${b.id}`.localeCompare(`${a.fecha} ${a.hora} ${a.id}`)
  );
  return {
    format: 'termopuerto-backup-v1',
    app: 'TermoPuerto',
    exportedAt: new Date().toISOString(),
    source,
    totalRecords: sorted.length,
    records: sorted,
  };
}

export function stringifyBackup(backup: TermoPuertoBackup): string {
  return JSON.stringify(backup, null, 2);
}

export function parseAndValidateBackup(rawText: string): ParsedBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('El archivo o texto pegado no contiene un JSON válido.');
  }

  let candidateList: unknown[] | null = null;
  let exportedAt: string | null = null;
  let source: string | null = null;

  if (Array.isArray(parsed)) {
    candidateList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (obj.format && obj.format !== 'termopuerto-backup-v1') {
      throw new Error('Formato de respaldo no compatible.');
    }
    if (Array.isArray(obj.records)) {
      candidateList = obj.records;
      exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : null;
      source = typeof obj.source === 'string' ? obj.source : null;
    }
  }

  if (!candidateList) {
    throw new Error('No se encontró la lista de registros ("records") en el respaldo.');
  }

  const seenIds = new Set<string>();
  const validRecords: InspectionRecord[] = [];
  let rejectedCount = 0;

  candidateList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      rejectedCount++;
      return;
    }
    const r = item as Record<string, unknown>;
    const fecha = typeof r.fecha === 'string' ? r.fecha.trim() : '';
    const hora = typeof r.hora === 'string' ? r.hora.trim() : '';
    const temp = Number(r.temperatura);
    const hum = Number(r.humedad);

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
      !/^\d{2}:\d{2}$/.test(hora) ||
      !Number.isFinite(temp) ||
      temp < -60 ||
      temp > 150 ||
      !Number.isFinite(hum) ||
      hum < 0 ||
      hum > 100
    ) {
      rejectedCount++;
      return;
    }

    const unidadTemp: TempUnit = r.unidadTemp === '°F' ? '°F' : '°C';
    const rawLoc = typeof r.ubicacion === 'string' ? (r.ubicacion.trim() as AssignedLocation) : 'Sin asignar';
    const ubicacion: AssignedLocation = VALID_LOCATIONS.has(rawLoc) ? rawLoc : 'Sin asignar';
    const barco =
      typeof r.barco === 'string' && r.barco.trim().length > 0
        ? r.barco.trim().slice(0, 100)
        : 'Sin asignar';
    const observaciones =
      typeof r.observaciones === 'string' ? r.observaciones.trim().slice(0, 500) : '';

    let id = sanitizeBackupId(r.id, idx, fecha);
    if (seenIds.has(id)) {
      id = sanitizeBackupId(`${id}-${idx}`, idx, fecha);
    }
    seenIds.add(id);

    const cleanTemp = Number(temp.toFixed(1));
    const cleanHum = Number(hum.toFixed(1));

    const record: InspectionRecord = {
      id,
      fecha,
      hora,
      barco,
      ubicacion,
      temperatura: cleanTemp,
      unidadTemp,
      humedad: cleanHum,
      observaciones,
      estado: computeRecordStatus(cleanTemp, unidadTemp, cleanHum),
      createdAt:
        typeof r.createdAt === 'string' && r.createdAt.trim()
          ? r.createdAt.trim()
          : `${fecha}T${hora}:00.000Z`,
    };

    if (typeof r.capturadoPor === 'string' && r.capturadoPor.trim()) {
      record.capturadoPor = r.capturadoPor.trim().slice(0, 64);
    }
    if (typeof r.tipoInstrumento === 'string' && r.tipoInstrumento.trim()) {
      record.tipoInstrumento = r.tipoInstrumento.trim().slice(0, 120);
    }
    if (r.enDevolucion === true) {
      record.enDevolucion = true;
      if (typeof r.barcoAnterior === 'string' && r.barcoAnterior.trim()) {
        record.barcoAnterior = r.barcoAnterior.trim().slice(0, 100);
      }
      const rawPrevLoc =
        typeof r.ubicacionAnterior === 'string'
          ? (r.ubicacionAnterior.trim() as AssignedLocation)
          : undefined;
      if (rawPrevLoc && VALID_LOCATIONS.has(rawPrevLoc)) {
        record.ubicacionAnterior = rawPrevLoc;
      }
      if (typeof r.motivoDevolucion === 'string' && r.motivoDevolucion.trim()) {
        record.motivoDevolucion = r.motivoDevolucion.trim().slice(0, 300);
      }
      if (typeof r.devueltoAt === 'string' && r.devueltoAt.trim()) {
        record.devueltoAt = r.devueltoAt.trim().slice(0, 40);
      }
    }

    validRecords.push(record);
  });

  if (validRecords.length === 0) {
    throw new Error('El respaldo no contiene mediciones válidas para restaurar.');
  }

  return {
    validRecords,
    rejectedCount,
    exportedAt,
    source,
  };
}

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function triggerSafeFileDownload(
  content: string,
  filename: string,
  mimeType = 'application/json;charset=utf-8;'
): { attempted: boolean; inIframe: boolean } {
  const inIframe = isEmbeddedIframe();
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    return { attempted: true, inIframe };
  } catch {
    return { attempted: false, inIframe };
  }
}

export function canUseNativeFileShare(filename = 'respaldo.json'): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof File === 'undefined') return false;
  try {
    if (typeof navigator.canShare === 'function') {
      const probe = new File(['{}'], filename, { type: 'application/json' });
      return navigator.canShare({ files: [probe] });
    }
    return true;
  } catch {
    return false;
  }
}

export async function shareBackupFile(
  content: string,
  filename: string,
  mimeType = 'application/json'
): Promise<boolean> {
  if (!canUseNativeFileShare(filename)) return false;
  const file = new File([content], filename, { type: mimeType });
  await navigator.share({
    title: `Respaldo TermoPuerto (${getLocalDateString()})`,
    files: [file],
  });
  return true;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below if iframe Permissions-Policy blocks async clipboard
    }
  }

  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}
