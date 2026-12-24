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

export function computeRecordStatus(
  temperatura: number,
  unidadTemp: TempUnit,
  humedad: number
): RecordStatus {
  const tempC = toCelsius(temperatura, unidadTemp);
  if (tempC > 30 || tempC < 5 || humedad > 75) {
    return 'Alerta';
  }
  if (tempC > 26 || humedad > 65) {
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
