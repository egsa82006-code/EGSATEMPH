export type UserRole = 'operator' | 'admin';

export type LocationPoint = 'Silo 1' | 'Silo 2' | 'Silo 3' | 'Bodega 2 Soya';

export type AssignedLocation = LocationPoint | 'Sin asignar';

export const LOCATION_POINTS: LocationPoint[] = [
  'Silo 1',
  'Silo 2',
  'Silo 3',
  'Bodega 2 Soya',
];

export type TempUnit = '°C' | '°F';

export type RecordStatus = 'Normal' | 'Advertencia' | 'Alerta';

export interface InspectionRecord {
  id: string;
  fecha: string; // YYYY-MM-DD
  hora: string; // HH:mm
  barco: string;
  ubicacion: AssignedLocation;
  temperatura: number;
  unidadTemp: TempUnit;
  humedad: number;
  observaciones: string;
  estado: RecordStatus;
  capturadoPor?: string;
  tipoInstrumento?: string;
  enDevolucion?: boolean;
  barcoAnterior?: string;
  ubicacionAnterior?: AssignedLocation;
  motivoDevolucion?: string;
  devueltoAt?: string;
  createdAt: string;
}

export function isRecordReturned(record: InspectionRecord): boolean {
  return Boolean(record.enDevolucion);
}

export function isRecordUnassigned(record: InspectionRecord): boolean {
  return (
    !record.barco ||
    record.barco === 'Sin asignar' ||
    !record.ubicacion ||
    record.ubicacion === 'Sin asignar'
  );
}

export function isRecordAssigned(record: InspectionRecord): boolean {
  return !isRecordUnassigned(record) && !isRecordReturned(record);
}

export interface ImageAnalysisResult {
  temperatura: number | null;
  unidadTemp: TempUnit;
  humedad: number | null;
  fechaDetectada: string;
  horaDetectada: string;
  tipoInstrumento: string;
  confianza: 'Alta' | 'Media' | 'Baja';
  notasLectura: string;
}

export interface CalendarInspectionEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: {
    dateTime?: string;
    date?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
  };
  htmlLink?: string;
}

export function toCelsius(temp: number, unit: TempUnit): number {
  if (unit === '°F') {
    return Number((((temp - 32) * 5) / 9).toFixed(1));
  }
  return temp;
}

export interface AlertThresholds {
  tempAlertMin: number;
  tempWarningMax: number;
  tempAlertMax: number;
  humWarningMax: number;
  humAlertMax: number;
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  tempAlertMin: 5,
  tempWarningMax: 26,
  tempAlertMax: 30,
  humWarningMax: 65,
  humAlertMax: 75,
};

export function validateAlertThresholds(
  raw: unknown
): { valid: true; thresholds: AlertThresholds } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Datos de configuración inválidos.' };
  }
  const obj = raw as Record<string, unknown>;
  const tempAlertMin = Number(obj.tempAlertMin);
  const tempWarningMax = Number(obj.tempWarningMax);
  const tempAlertMax = Number(obj.tempAlertMax);
  const humWarningMax = Number(obj.humWarningMax);
  const humAlertMax = Number(obj.humAlertMax);

  const nums = [tempAlertMin, tempWarningMax, tempAlertMax, humWarningMax, humAlertMax];
  if (nums.some((n) => !Number.isFinite(n))) {
    return { valid: false, error: 'Todos los umbrales deben ser números válidos.' };
  }
  if (tempAlertMin < -60 || tempAlertMax > 150) {
    return { valid: false, error: 'Los límites de temperatura deben estar entre -60 °C y 150 °C.' };
  }
  if (!(tempAlertMin < tempWarningMax && tempWarningMax < tempAlertMax)) {
    return {
      valid: false,
      error: 'Debe cumplirse: Temp. mínima alerta < Temp. advertencia < Temp. máxima alerta.',
    };
  }
  if (humWarningMax < 0 || humAlertMax > 100 || humWarningMax > humAlertMax) {
    return {
      valid: false,
      error: 'La humedad debe estar entre 0% y 100%, con Advertencia ≤ Alerta.',
    };
  }

  return {
    valid: true,
    thresholds: {
      tempAlertMin: Number(tempAlertMin.toFixed(1)),
      tempWarningMax: Number(tempWarningMax.toFixed(1)),
      tempAlertMax: Number(tempAlertMax.toFixed(1)),
      humWarningMax: Number(humWarningMax.toFixed(1)),
      humAlertMax: Number(humAlertMax.toFixed(1)),
    },
  };
}

export function computeRecordStatus(
  temperatura: number,
  unidadTemp: TempUnit,
  humedad: number,
  thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS
): RecordStatus {
  const tempC = toCelsius(temperatura, unidadTemp);
  if (
    tempC > thresholds.tempAlertMax ||
    tempC < thresholds.tempAlertMin ||
    humedad > thresholds.humAlertMax
  ) {
    return 'Alerta';
  }
  if (tempC > thresholds.tempWarningMax || humedad > thresholds.humWarningMax) {
    return 'Advertencia';
  }
  return 'Normal';
}

export function getLocalDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeString(date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}
