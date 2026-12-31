import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type UserRole = 'operator' | 'admin';
type LocationPoint = 'Silo 1' | 'Silo 2' | 'Silo 3' | 'Bodega 2 Soya';
type AssignedLocation = LocationPoint | 'Sin asignar';
type TempUnit = '°C' | '°F';
type RecordStatus = 'Normal' | 'Advertencia' | 'Alerta';

interface AlertThresholds {
  tempAlertMin: number;
  tempWarningMax: number;
  tempAlertMax: number;
  humWarningMax: number;
  humAlertMax: number;
}

const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  tempAlertMin: 5,
  tempWarningMax: 26,
  tempAlertMax: 30,
  humWarningMax: 65,
  humAlertMax: 75,
};

function validateAlertThresholdsInput(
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

interface InspectionRecord {
  id: string;
  fecha: string;
  hora: string;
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

type WeightUnit = 'lb' | 'kg' | 'qq';
type InventoryClient = 'IDC' | 'KIKIRIKI' | 'FABRICA';

interface RawMaterialItem {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  unidadBase: WeightUnit;
  pesoPorBolsa?: number;
  categoria?: string;
  updatedAt: string;
}

interface InventoryEntryItem {
  id: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  tipo: 'count' | 'adjustment' | 'excel';
  modo: 'direct' | 'bags' | 'pallets';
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

interface InventoryPeriodItem {
  month: string;
  status: 'open' | 'closed';
  entries: InventoryEntryItem[];
  theoreticals: Record<string, number>;
  closedAt?: string;
  reopenedAt?: string;
  updatedAt: string;
}

interface WeeklyPeriodItem {
  weekKey: string;
  status: 'open' | 'closed';
  entries: InventoryEntryItem[];
  theoreticals: Record<string, number>;
  closedAt?: string;
  reopenedAt?: string;
  updatedAt: string;
}

interface WeeklyInventoryItem {
  id: string;
  weekKey: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  pendienteCatalogo: boolean;
  modo: 'direct' | 'bags' | 'pallets';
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

interface InventoryCutItem {
  id: string;
  titulo: string;
  fecha: string;
  scope: 'ALL' | InventoryClient;
  origen?: 'manual' | 'mensual' | 'semanal';
  nota?: string;
  rows: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

function sanitizeMatId(rawCode: string): string {
  const cleaned = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `MP-${Date.now().toString(36).toUpperCase()}`;
}

function normalizeClient(val: unknown): InventoryClient | undefined {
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

function buildMatId(rawCode: string, cliente?: InventoryClient): string {
  const base = sanitizeMatId(rawCode);
  return cliente ? `${cliente}-${base}`.slice(0, 64) : base;
}

function getPrevMonth(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getPrevWeek(weekKey: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!m) return weekKey;
  const year = Number(m[1]);
  const week = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dayOfWeek = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - dayOfWeek + 1 + (week - 1) * 7);
  const prevThursday = new Date(monday);
  prevThursday.setUTCDate(monday.getUTCDate() - 4);
  const yearStart = new Date(Date.UTC(prevThursday.getUTCFullYear(), 0, 1));
  const prevWeekNo = Math.ceil(((prevThursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${prevThursday.getUTCFullYear()}-W${String(prevWeekNo).padStart(2, '0')}`;
}

interface StoredCredential {
  salt: string;
  hash: string;
  version: number;
  updatedAt: string;
}

interface CredentialsStore {
  operator?: StoredCredential;
  admin?: StoredCredential;
}

interface AuthSession {
  role: UserRole;
  ver: number;
  iat: number;
  exp: number;
}

const VALID_LOCATIONS: LocationPoint[] = ['Silo 1', 'Silo 2', 'Silo 3', 'Bodega 2 Soya'];
const ALL_ALLOWED_LOCATIONS: AssignedLocation[] = [...VALID_LOCATIONS, 'Sin asignar'];
const IS_VERCEL = process.env.VERCEL === '1';
const DEFAULT_DATA_DIR =
  process.env.DATA_DIR ||
  (IS_VERCEL ? path.join(os.tmpdir(), 'termopuerto-data') : path.resolve(__dirname, 'data'));
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const HAS_EXPLICIT_SESSION_SECRET = Boolean(
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
);
const SESSION_SECRET = HAS_EXPLICIT_SESSION_SECRET
  ? process.env.SESSION_SECRET!.trim()
  : crypto.randomBytes(32).toString('hex');

const authSessionByReq = new WeakMap<Request, AuthSession>();

function toCelsius(temp: number, unit: TempUnit): number {
  return unit === '°F' ? ((temp - 32) * 5) / 9 : temp;
}

function computeStatus(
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

function getInitialSeedRecords(): InspectionRecord[] {
  const now = new Date();
  const formatOffsetDate = (daysAgo: number): string => {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const seeds: Array<Omit<InspectionRecord, 'estado' | 'createdAt'>> = [
    {
      id: 'REG-2026-001',
      fecha: formatOffsetDate(4),
      hora: '08:15',
      barco: 'MV Orion Leader',
      ubicacion: 'Silo 1',
      temperatura: 22.4,
      unidadTemp: '°C',
      humedad: 54.2,
      observaciones: 'Lectura inicial de descarga sin condensación en escotilla.',
      capturadoPor: 'Turno Mañana',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
    {
      id: 'REG-2026-002',
      fecha: formatOffsetDate(4),
      hora: '14:30',
      barco: 'MV Orion Leader',
      ubicacion: 'Silo 2',
      temperatura: 23.9,
      unidadTemp: '°C',
      humedad: 58.6,
      observaciones: 'Ventilación basal operando de manera nominal.',
      capturadoPor: 'Turno Tarde',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
    {
      id: 'REG-2026-003',
      fecha: formatOffsetDate(3),
      hora: '09:40',
      barco: 'MV Nordic Star',
      ubicacion: 'Bodega 2 Soya',
      temperatura: 27.6,
      unidadTemp: '°C',
      humedad: 68.4,
      observaciones: 'Incremento térmico en sector proa; se activa aireación.',
      capturadoPor: 'Turno Mañana',
      tipoInstrumento: 'Sonda multipunto digital',
    },
    {
      id: 'REG-2026-004',
      fecha: formatOffsetDate(2),
      hora: '11:20',
      barco: 'MV Nordic Star',
      ubicacion: 'Silo 3',
      temperatura: 24.1,
      unidadTemp: '°C',
      humedad: 59.0,
      observaciones: 'Parámetros estables tras trasiego parcial.',
      capturadoPor: 'Turno Mañana',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
    {
      id: 'REG-2026-005',
      fecha: formatOffsetDate(2),
      hora: '17:05',
      barco: 'MV Southern Cross',
      ubicacion: 'Bodega 2 Soya',
      temperatura: 31.2,
      unidadTemp: '°C',
      humedad: 76.8,
      observaciones: 'Punto caliente detectado cerca de mamparo estribor. Requiere revisión.',
      capturadoPor: 'Turno Tarde',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
    {
      id: 'REG-2026-006',
      fecha: formatOffsetDate(1),
      hora: '07:50',
      barco: 'MV Southern Cross',
      ubicacion: 'Silo 1',
      temperatura: 23.2,
      unidadTemp: '°C',
      humedad: 55.8,
      observaciones: 'Control matinal post-ventilación nocturna.',
      capturadoPor: 'Turno Mañana',
      tipoInstrumento: 'Dial analógico',
    },
    {
      id: 'REG-2026-007',
      fecha: formatOffsetDate(1),
      hora: '16:10',
      barco: 'MV Pacific Grain',
      ubicacion: 'Silo 2',
      temperatura: 25.0,
      unidadTemp: '°C',
      humedad: 61.5,
      observaciones: 'Muestra tomada en compuerta superior de inspección.',
      capturadoPor: 'Turno Tarde',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
    {
      id: 'REG-2026-008',
      fecha: formatOffsetDate(0),
      hora: '08:30',
      barco: 'MV Orion Leader',
      ubicacion: 'Silo 3',
      temperatura: 24.4,
      unidadTemp: '°C',
      humedad: 60.2,
      observaciones: 'Ronda matinal completa sin anomalías en grano.',
      capturadoPor: 'Turno Mañana',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
    {
      id: 'REG-2026-009',
      fecha: formatOffsetDate(0),
      hora: '11:45',
      barco: 'Sin asignar',
      ubicacion: 'Sin asignar',
      temperatura: 24.8,
      unidadTemp: '°C',
      humedad: 61.4,
      observaciones: '',
      capturadoPor: 'Operador',
      tipoInstrumento: 'Termohigrómetro digital LCD',
    },
  ];

  return seeds.map((item) => ({
    ...item,
    estado: computeStatus(item.temperatura, item.unidadTemp, item.humedad),
    createdAt: `${item.fecha}T${item.hora}:00.000Z`,
  }));
}

function createStorageHelpers(dataDir: string) {
  const resolvedDataDir = path.resolve(dataDir);
  const recordsFile = path.join(resolvedDataDir, 'records.json');
  const authFile = path.join(resolvedDataDir, 'auth-credentials.json');
  const settingsFile = path.join(resolvedDataDir, 'settings.json');
  const materialsFile = path.join(resolvedDataDir, 'raw-materials.json');
  const periodsFile = path.join(resolvedDataDir, 'inventory-periods.json');
  const weeklyPeriodsFile = path.join(resolvedDataDir, 'weekly-periods.json');
  const weeklyFile = path.join(resolvedDataDir, 'weekly-inventory.json');
  const cutsFile = path.join(resolvedDataDir, 'inventory-cuts.json');
  let cachedRecords: InspectionRecord[] | null = null;
  let cachedCreds: CredentialsStore | null = null;
  let cachedThresholds: AlertThresholds | null = null;
  let cachedMaterials: RawMaterialItem[] | null = null;
  let cachedPeriods: Record<string, InventoryPeriodItem> | null = null;
  let cachedWeeklyPeriods: Record<string, WeeklyPeriodItem> | null = null;
  let cachedWeekly: WeeklyInventoryItem[] | null = null;
  let cachedCuts: InventoryCutItem[] | null = null;

  function ensureStorage(): void {
    if (!fs.existsSync(resolvedDataDir)) {
      fs.mkdirSync(resolvedDataDir, { recursive: true });
    }
    if (!fs.existsSync(recordsFile)) {
      const initial = process.env.SEED_DEMO_DATA === 'true' ? getInitialSeedRecords() : [];
      fs.writeFileSync(recordsFile, JSON.stringify(initial, null, 2), 'utf-8');
      cachedRecords = initial;
    }
  }

  function readRecords(): InspectionRecord[] {
    if (cachedRecords) return cachedRecords.slice();
    ensureStorage();
    try {
      const raw = fs.readFileSync(recordsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      cachedRecords = Array.isArray(parsed) ? parsed : [];
      return cachedRecords.slice();
    } catch {
      cachedRecords = [];
      return [];
    }
  }

  function writeRecords(records: InspectionRecord[]): void {
    ensureStorage();
    cachedRecords = records.slice();
    fs.writeFileSync(recordsFile, JSON.stringify(records, null, 2), 'utf-8');
  }

  function readCredentials(): CredentialsStore {
    if (cachedCreds) return { ...cachedCreds };
    ensureStorage();
    if (!fs.existsSync(authFile)) return {};
    try {
      const raw = fs.readFileSync(authFile, 'utf-8');
      const parsed = JSON.parse(raw);
      cachedCreds = parsed && typeof parsed === 'object' ? (parsed as CredentialsStore) : {};
      return { ...cachedCreds };
    } catch {
      return {};
    }
  }

  function writeCredentials(store: CredentialsStore): void {
    ensureStorage();
    cachedCreds = { ...store };
    fs.writeFileSync(authFile, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
  }

  function readThresholds(): AlertThresholds {
    if (cachedThresholds) return { ...cachedThresholds };
    ensureStorage();
    if (!fs.existsSync(settingsFile)) {
      cachedThresholds = { ...DEFAULT_ALERT_THRESHOLDS };
      return { ...cachedThresholds };
    }
    try {
      const raw = fs.readFileSync(settingsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      const checked = validateAlertThresholdsInput(parsed);
      cachedThresholds = checked.valid ? checked.thresholds : { ...DEFAULT_ALERT_THRESHOLDS };
      return { ...cachedThresholds };
    } catch {
      cachedThresholds = { ...DEFAULT_ALERT_THRESHOLDS };
      return { ...cachedThresholds };
    }
  }

  function writeThresholds(thresholds: AlertThresholds): void {
    ensureStorage();
    cachedThresholds = { ...thresholds };
    fs.writeFileSync(settingsFile, JSON.stringify(thresholds, null, 2), 'utf-8');
  }

  function readMaterials(): RawMaterialItem[] {
    if (cachedMaterials) return cachedMaterials.slice();
    ensureStorage();
    if (!fs.existsSync(materialsFile)) {
      cachedMaterials = [];
      return [];
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(materialsFile, 'utf-8'));
      cachedMaterials = Array.isArray(parsed) ? parsed : [];
      return cachedMaterials.slice();
    } catch {
      cachedMaterials = [];
      return [];
    }
  }

  function writeMaterials(items: RawMaterialItem[]): void {
    ensureStorage();
    cachedMaterials = items.slice();
    fs.writeFileSync(materialsFile, JSON.stringify(items, null, 2), 'utf-8');
  }

  function readPeriodsMap(): Record<string, InventoryPeriodItem> {
    if (cachedPeriods) return { ...cachedPeriods };
    ensureStorage();
    if (!fs.existsSync(periodsFile)) {
      cachedPeriods = {};
      return {};
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(periodsFile, 'utf-8'));
      cachedPeriods = parsed && typeof parsed === 'object' ? parsed : {};
      return { ...cachedPeriods };
    } catch {
      cachedPeriods = {};
      return {};
    }
  }

  function writePeriodsMap(map: Record<string, InventoryPeriodItem>): void {
    ensureStorage();
    cachedPeriods = { ...map };
    fs.writeFileSync(periodsFile, JSON.stringify(map, null, 2), 'utf-8');
  }

  function readWeeklyPeriodsMap(): Record<string, WeeklyPeriodItem> {
    if (cachedWeeklyPeriods) return { ...cachedWeeklyPeriods };
    ensureStorage();
    if (!fs.existsSync(weeklyPeriodsFile)) {
      cachedWeeklyPeriods = {};
      return {};
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(weeklyPeriodsFile, 'utf-8'));
      cachedWeeklyPeriods = parsed && typeof parsed === 'object' ? parsed : {};
      return { ...cachedWeeklyPeriods };
    } catch {
      cachedWeeklyPeriods = {};
      return {};
    }
  }

  function writeWeeklyPeriodsMap(map: Record<string, WeeklyPeriodItem>): void {
    ensureStorage();
    cachedWeeklyPeriods = { ...map };
    fs.writeFileSync(weeklyPeriodsFile, JSON.stringify(map, null, 2), 'utf-8');
  }

  function readWeeklyEntries(): WeeklyInventoryItem[] {
    if (cachedWeekly) return cachedWeekly.slice();
    ensureStorage();
    if (!fs.existsSync(weeklyFile)) {
      cachedWeekly = [];
      return [];
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(weeklyFile, 'utf-8'));
      cachedWeekly = Array.isArray(parsed) ? parsed : [];
      return cachedWeekly.slice();
    } catch {
      cachedWeekly = [];
      return [];
    }
  }

  function writeWeeklyEntries(items: WeeklyInventoryItem[]): void {
    ensureStorage();
    cachedWeekly = items.slice();
    fs.writeFileSync(weeklyFile, JSON.stringify(items, null, 2), 'utf-8');
  }

  function readCuts(): InventoryCutItem[] {
    if (cachedCuts) return cachedCuts.slice();
    ensureStorage();
    if (!fs.existsSync(cutsFile)) {
      cachedCuts = [];
      return [];
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(cutsFile, 'utf-8'));
      cachedCuts = Array.isArray(parsed) ? parsed : [];
      return cachedCuts.slice();
    } catch {
      cachedCuts = [];
      return [];
    }
  }

  function writeCuts(items: InventoryCutItem[]): void {
    ensureStorage();
    cachedCuts = items.slice();
    fs.writeFileSync(cutsFile, JSON.stringify(items, null, 2), 'utf-8');
  }

  return {
    readRecords,
    writeRecords,
    readCredentials,
    writeCredentials,
    readThresholds,
    writeThresholds,
    readMaterials,
    writeMaterials,
    readPeriodsMap,
    writePeriodsMap,
    readWeeklyPeriodsMap,
    writeWeeklyPeriodsMap,
    readWeeklyEntries,
    writeWeeklyEntries,
    readCuts,
    writeCuts,
  };
}

function hashPasswordScrypt(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasswordScrypt(password: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyEnvPasscode(candidate: string, envSecret: string): boolean {
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function getEnvPasscode(role: UserRole): string | null {
  const raw = role === 'admin' ? process.env.ADMIN_PASSCODE : process.env.OPERATOR_PASSCODE;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return null;
}

function isValidUserPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 4 && value.length <= 128 && value.trim().length >= 4;
}

function signSessionToken(role: UserRole, ver: number): { token: string; expiresAt: number } {
  const iat = Date.now();
  const exp = iat + SESSION_TTL_MS;
  const payload: AuthSession = { role, ver, iat, exp };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, expiresAt: exp };
}

function verifySessionToken(token: string): AuthSession | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as AuthSession;
    if (
      (parsed.role !== 'operator' && parsed.role !== 'admin') ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.ver !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function generateNextId(records: InspectionRecord[], fecha: string): string {
  const dateCompact = fecha.replace(/-/g, '') || new Date().toISOString().slice(0, 10).replace(/-/g, '');
  let maxSeq = records.length;
  for (const r of records) {
    const parts = r.id.split('-');
    const num = Number(parts[parts.length - 1]);
    if (!Number.isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }
  return `REG-${dateCompact}-${String(maxSeq + 1).padStart(3, '0')}`;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function createApp(options?: { dataDir?: string; attachFrontend?: boolean }) {
  const app = express();
  const dataDir = options?.dataDir || DEFAULT_DATA_DIR;
  const {
    readRecords,
    writeRecords,
    readCredentials,
    writeCredentials,
    readThresholds,
    writeThresholds,
    readMaterials,
    writeMaterials,
    readPeriodsMap,
    writePeriodsMap,
    readWeeklyPeriodsMap,
    writeWeeklyPeriodsMap,
    readWeeklyEntries,
    writeWeeklyEntries,
    readCuts,
    writeCuts,
  } = createStorageHelpers(dataDir);

  const loginFailures = new Map<string, { count: number; resetAt: number }>();
  const claimedInFlight = new Set<UserRole>();

  app.use(express.json({ limit: '15mb' }));

  const getRoleState = (role: UserRole) => {
    const envSecret = getEnvPasscode(role);
    const creds = readCredentials();
    const stored = creds[role];
    return {
      configured: Boolean(envSecret || stored),
      managedByEnv: Boolean(envSecret),
      envSecret,
      stored,
      currentVer: envSecret ? 0 : (stored?.version ?? 1),
    };
  };

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesión requerida. Ingrese con su perfil para continuar.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'Sesión inválida o expirada. Inicie sesión nuevamente.' });
      return;
    }

    const state = getRoleState(session.role);
    if (!state.configured || (!state.managedByEnv && session.ver !== state.currentVer)) {
      res.status(401).json({ error: 'La contraseña de este perfil fue actualizada. Inicie sesión nuevamente.' });
      return;
    }

    authSessionByReq.set(req, session);
    next();
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      const session = authSessionByReq.get(req);
      if (!session || session.role !== 'admin') {
        res.status(403).json({ error: 'Acción reservada exclusivamente al perfil Administrador.' });
        return;
      }
      next();
    });
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const operatorState = getRoleState('operator');
    const adminState = getRoleState('admin');
    res.json({
      operatorConfigured: operatorState.configured,
      adminConfigured: adminState.configured,
      operatorManagedByEnv: operatorState.managedByEnv,
      adminManagedByEnv: adminState.managedByEnv,
      ephemeralWarning:
        IS_VERCEL &&
        (!operatorState.managedByEnv || !adminState.managedByEnv || !HAS_EXPLICIT_SESSION_SECRET),
    });
  });

  app.post('/api/auth/claim', (req: Request, res: Response) => {
    const { role, password } = req.body ?? {};
    if (role !== 'operator' && role !== 'admin') {
      res.status(400).json({ error: 'Perfil no válido.' });
      return;
    }
    const targetRole: UserRole = role;
    if (!isValidUserPassword(password)) {
      res.status(400).json({ error: 'La contraseña debe tener entre 4 y 128 caracteres.' });
      return;
    }
    if (claimedInFlight.has(targetRole)) {
      res.status(409).json({ error: 'Configuración en curso. Intente nuevamente.' });
      return;
    }

    claimedInFlight.add(targetRole);
    try {
      const state = getRoleState(targetRole);
      if (state.configured) {
        res.status(409).json({
          error: 'Este perfil ya tiene una contraseña configurada. Ingrese con su clave actual.',
        });
        return;
      }

      const { salt, hash } = hashPasswordScrypt(password);
      const creds = readCredentials();
      const nextVer = 1;
      creds[targetRole] = {
        salt,
        hash,
        version: nextVer,
        updatedAt: new Date().toISOString(),
      };
      writeCredentials(creds);

      const { token, expiresAt } = signSessionToken(targetRole, nextVer);
      res.status(201).json({
        token,
        role: targetRole,
        expiresAt,
        managedByEnv: false,
      });
    } finally {
      claimedInFlight.delete(targetRole);
    }
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { role, password } = req.body ?? {};
    if (role !== 'operator' && role !== 'admin') {
      res.status(400).json({ error: 'Seleccione un perfil válido.' });
      return;
    }
    if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
      res.status(400).json({ error: 'Ingrese su contraseña de acceso.' });
      return;
    }

    const rateKey = `${req.ip || 'local'}:${role}`;
    const now = Date.now();
    const record = loginFailures.get(rateKey);
    if (record && record.resetAt > now && record.count >= 10) {
      res.status(429).json({
        error: 'Demasiados intentos fallidos. Espere unos minutos antes de reintentar.',
      });
      return;
    }

    const state = getRoleState(role);
    if (!state.configured) {
      res.status(409).json({
        error: 'Este perfil aún no tiene contraseña inicial configurada.',
      });
      return;
    }

    let valid = false;
    if (state.envSecret) {
      valid = verifyEnvPasscode(password, state.envSecret);
    } else if (state.stored) {
      valid = verifyPasswordScrypt(password, state.stored.salt, state.stored.hash);
    }

    if (!valid) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      loginFailures.set(rateKey, { count: nextCount, resetAt: now + 5 * 60 * 1000 });
      res.status(401).json({
        error: `Contraseña incorrecta para ${role === 'operator' ? 'Operador' : 'Administrador'}.`,
      });
      return;
    }

    loginFailures.delete(rateKey);
    const { token, expiresAt } = signSessionToken(role, state.currentVer);
    res.json({
      token,
      role,
      expiresAt,
      managedByEnv: state.managedByEnv,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
    const session = authSessionByReq.get(req)!;
    const state = getRoleState(session.role);
    res.json({
      role: session.role,
      managedByEnv: state.managedByEnv,
      operatorManagedByEnv: getRoleState('operator').managedByEnv,
    });
  });

  app.post('/api/auth/change-password', requireAuth, (req: Request, res: Response) => {
    const session = authSessionByReq.get(req)!;
    const { currentPassword, newPassword } = req.body ?? {};
    const state = getRoleState(session.role);

    if (state.managedByEnv) {
      res.status(400).json({
        error: 'La contraseña de este perfil está definida en variables de entorno del servidor.',
      });
      return;
    }
    if (typeof currentPassword !== 'string' || !state.stored) {
      res.status(400).json({ error: 'Ingrese su contraseña actual.' });
      return;
    }
    if (!verifyPasswordScrypt(currentPassword, state.stored.salt, state.stored.hash)) {
      res.status(401).json({ error: 'La contraseña actual no es correcta.' });
      return;
    }
    if (!isValidUserPassword(newPassword)) {
      res.status(400).json({ error: 'La nueva contraseña debe tener entre 4 y 128 caracteres.' });
      return;
    }

    const { salt, hash } = hashPasswordScrypt(newPassword);
    const nextVer = state.stored.version + 1;
    const creds = readCredentials();
    creds[session.role] = {
      salt,
      hash,
      version: nextVer,
      updatedAt: new Date().toISOString(),
    };
    writeCredentials(creds);

    const { token, expiresAt } = signSessionToken(session.role, nextVer);
    res.json({
      token,
      role: session.role,
      expiresAt,
      managedByEnv: false,
    });
  });

  app.post('/api/auth/admin-set-operator-password', requireAdmin, (req: Request, res: Response) => {
    const { newPassword } = req.body ?? {};
    const operatorState = getRoleState('operator');
    if (operatorState.managedByEnv) {
      res.status(400).json({
        error: 'La contraseña de Operativo está administrada por variable de entorno (OPERATOR_PASSCODE).',
      });
      return;
    }
    if (!isValidUserPassword(newPassword)) {
      res.status(400).json({ error: 'La nueva contraseña de Operativo debe tener entre 4 y 128 caracteres.' });
      return;
    }

    const { salt, hash } = hashPasswordScrypt(newPassword);
    const nextVer = (operatorState.stored?.version ?? 0) + 1;
    const creds = readCredentials();
    creds.operator = {
      salt,
      hash,
      version: nextVer,
      updatedAt: new Date().toISOString(),
    };
    writeCredentials(creds);

    res.json({ ok: true });
  });

  app.get('/api/records', requireAuth, (_req: Request, res: Response) => {
    const records = readRecords().sort((a, b) => {
      const aKey = `${a.fecha} ${a.hora}`;
      const bKey = `${b.fecha} ${b.hora}`;
      return bKey.localeCompare(aKey);
    });
    res.json({ records });
  });

  app.post('/api/records', requireAuth, (req: Request, res: Response) => {
    const session = authSessionByReq.get(req)!;
    const {
      fecha,
      hora,
      barco,
      ubicacion,
      temperatura,
      unidadTemp,
      humedad,
      observaciones,
      capturadoPor,
      tipoInstrumento,
    } = req.body ?? {};

    const cleanBarco =
      session.role === 'admin' && typeof barco === 'string' && barco.trim().length > 0
        ? barco.trim()
        : 'Sin asignar';

    const cleanUbicacion: AssignedLocation = ALL_ALLOWED_LOCATIONS.includes(ubicacion)
      ? ubicacion
      : 'Sin asignar';

    const tempNum = Number(temperatura);
    const humNum = Number(humedad);
    if (Number.isNaN(tempNum) || Number.isNaN(humNum)) {
      res.status(400).json({ error: 'Temperatura y humedad deben ser valores numéricos válidos.' });
      return;
    }

    if (humNum < 0 || humNum > 100) {
      res.status(400).json({ error: 'La humedad relativa debe estar entre 0% y 100%.' });
      return;
    }

    const cleanUnit: TempUnit = unidadTemp === '°F' ? '°F' : '°C';
    const cleanFecha = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha)
      ? fecha
      : new Date().toISOString().slice(0, 10);
    const cleanHora = typeof hora === 'string' && /^\d{2}:\d{2}$/.test(hora)
      ? hora
      : new Date().toTimeString().slice(0, 5);

    const records = readRecords();
    const newRecord: InspectionRecord = {
      id: generateNextId(records, cleanFecha),
      fecha: cleanFecha,
      hora: cleanHora,
      barco: cleanBarco,
      ubicacion: cleanUbicacion,
      temperatura: Number(tempNum.toFixed(1)),
      unidadTemp: cleanUnit,
      humedad: Number(humNum.toFixed(1)),
      observaciones:
        session.role === 'admin' && typeof observaciones === 'string' ? observaciones.trim() : '',
      estado: computeStatus(tempNum, cleanUnit, humNum, readThresholds()),
      capturadoPor: typeof capturadoPor === 'string' ? capturadoPor.trim() : 'Operador',
      tipoInstrumento: typeof tipoInstrumento === 'string' ? tipoInstrumento.trim() : undefined,
      createdAt: new Date().toISOString(),
    };

    records.unshift(newRecord);
    writeRecords(records);

    res.status(201).json({ record: newRecord });
  });

  app.post('/api/records/bulk-assign', requireAdmin, (req: Request, res: Response) => {
    const { ids, barco, ubicacion, observaciones } = req.body ?? {};
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: 'Seleccione al menos una medición para asignar.' });
      return;
    }
    if (!barco || typeof barco !== 'string' || !barco.trim() || barco.trim() === 'Sin asignar') {
      res.status(400).json({ error: 'Debe indicar el barco o embarcación.' });
      return;
    }
    if (!VALID_LOCATIONS.includes(ubicacion)) {
      res.status(400).json({ error: 'Seleccione una ubicación válida (Silo 1, Silo 2, Silo 3 o Bodega 2 Soya).' });
      return;
    }

    const idSet = new Set<string>(ids.map(String));
    const records = readRecords();
    const updatedRecords: InspectionRecord[] = [];

    const nextRecords = records.map((r) => {
      if (!idSet.has(r.id)) return r;
      const updated: InspectionRecord = {
        ...r,
        barco: barco.trim(),
        ubicacion,
        observaciones:
          typeof observaciones === 'string' && observaciones.trim().length > 0
            ? observaciones.trim()
            : r.observaciones,
        enDevolucion: false,
      };
      delete updated.barcoAnterior;
      delete updated.ubicacionAnterior;
      delete updated.motivoDevolucion;
      delete updated.devueltoAt;
      updatedRecords.push(updated);
      return updated;
    });

    if (updatedRecords.length === 0) {
      res.status(404).json({ error: 'No se encontraron registros con los IDs seleccionados.' });
      return;
    }

    writeRecords(nextRecords);
    res.json({ updatedRecords });
  });

  app.post('/api/records/return-assignment', requireAdmin, (req: Request, res: Response) => {
    const { ids, motivo } = req.body ?? {};
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: 'Seleccione al menos una asignación para regresar.' });
      return;
    }

    const cleanMotivo =
      typeof motivo === 'string' ? motivo.trim().slice(0, 300) : '';
    const idSet = new Set<string>(ids.map(String));
    const records = readRecords();
    const returnedAt = new Date().toISOString();
    const updatedRecords: InspectionRecord[] = [];

    const nextRecords = records.map((r) => {
      if (!idSet.has(r.id)) return r;
      const isCurrentlyAssigned = r.barco && r.barco !== 'Sin asignar';
      if (!isCurrentlyAssigned) return r;

      const updated: InspectionRecord = {
        ...r,
        barco: 'Sin asignar',
        enDevolucion: true,
        barcoAnterior: r.barco.slice(0, 100),
        ubicacionAnterior: r.ubicacion,
        devueltoAt: returnedAt,
      };
      if (cleanMotivo) {
        updated.motivoDevolucion = cleanMotivo;
      } else {
        delete updated.motivoDevolucion;
      }
      updatedRecords.push(updated);
      return updated;
    });

    if (updatedRecords.length === 0) {
      res.status(404).json({
        error: 'No se encontraron asignaciones activas con los IDs seleccionados.',
      });
      return;
    }

    writeRecords(nextRecords);
    res.json({ updatedRecords });
  });

  app.put('/api/records/:id', requireAdmin, (req: Request, res: Response) => {
    const { id } = req.params;
    const records = readRecords();
    const idx = records.findIndex((r) => r.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }

    const existing = records[idx];
    const {
      fecha = existing.fecha,
      hora = existing.hora,
      barco = existing.barco,
      ubicacion = existing.ubicacion,
      temperatura = existing.temperatura,
      unidadTemp = existing.unidadTemp,
      humedad = existing.humedad,
      observaciones = existing.observaciones,
    } = req.body ?? {};

    const cleanBarco =
      typeof barco === 'string' && barco.trim().length > 0 ? barco.trim() : 'Sin asignar';

    if (!ALL_ALLOWED_LOCATIONS.includes(ubicacion)) {
      res.status(400).json({ error: 'Ubicación inválida.' });
      return;
    }

    const tempNum = Number(temperatura);
    const humNum = Number(humedad);
    if (Number.isNaN(tempNum) || Number.isNaN(humNum) || humNum < 0 || humNum > 100) {
      res.status(400).json({ error: 'Valores numéricos inválidos para temperatura o humedad.' });
      return;
    }

    const cleanUnit: TempUnit = unidadTemp === '°F' ? '°F' : '°C';
    const updated: InspectionRecord = {
      ...existing,
      fecha: String(fecha),
      hora: String(hora),
      barco: cleanBarco,
      ubicacion,
      temperatura: Number(tempNum.toFixed(1)),
      unidadTemp: cleanUnit,
      humedad: Number(humNum.toFixed(1)),
      observaciones: typeof observaciones === 'string' ? observaciones.trim() : existing.observaciones,
      estado: computeStatus(tempNum, cleanUnit, humNum, readThresholds()),
    };
    if (cleanBarco !== 'Sin asignar' && ubicacion !== 'Sin asignar') {
      updated.enDevolucion = false;
      delete updated.barcoAnterior;
      delete updated.ubicacionAnterior;
      delete updated.motivoDevolucion;
      delete updated.devueltoAt;
    }

    records[idx] = updated;
    writeRecords(records);
    res.json({ record: updated });
  });

  app.get('/api/settings/thresholds', requireAuth, (_req: Request, res: Response) => {
    res.json({ thresholds: readThresholds() });
  });

  app.put('/api/settings/thresholds', requireAdmin, (req: Request, res: Response) => {
    const checked = validateAlertThresholdsInput(req.body?.thresholds ?? req.body);
    if (!checked.valid) {
      res.status(400).json({ error: checked.error });
      return;
    }

    const thresholds = checked.thresholds;
    writeThresholds(thresholds);

    const recalculate = req.body?.recalculate !== false;
    let updatedCount = 0;
    const records = readRecords();
    const nextRecords = recalculate
      ? records.map((r) => {
          const nextEstado = computeStatus(r.temperatura, r.unidadTemp, r.humedad, thresholds);
          if (nextEstado !== r.estado) {
            updatedCount++;
            return { ...r, estado: nextEstado };
          }
          return r;
        })
      : records;

    if (recalculate && updatedCount > 0) {
      writeRecords(nextRecords);
    }

    res.json({
      thresholds,
      updatedCount,
      records: nextRecords,
    });
  });

  // ---- Raw Material Catalog (read-only for operators picking weekly inventory; writes admin-only) ----
  app.get('/api/inventory/materials', requireAuth, (_req: Request, res: Response) => {
    const materials = readMaterials().sort((a, b) =>
      a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
    );
    res.json({ materials });
  });

  app.post('/api/inventory/materials/import', requireAdmin, (req: Request, res: Response) => {
    const { materials: incoming, mode } = req.body ?? {};
    if (!Array.isArray(incoming) || incoming.length === 0) {
      res.status(400).json({ error: 'Debe enviar al menos una materia prima válida.' });
      return;
    }
    if (incoming.length > 2000) {
      res.status(400).json({ error: 'El archivo excede el máximo de 2000 materias primas.' });
      return;
    }

    const importMode = mode === 'skip_existing' ? 'skip_existing' : 'upsert';
    const current = readMaterials();
    const byId = new Map<string, RawMaterialItem>(current.map((m) => [m.id, m]));
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const nowIso = new Date().toISOString();

    for (const raw of incoming) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const codigo = typeof r.codigo === 'string' ? r.codigo.trim().slice(0, 40) : '';
      const nombre = typeof r.nombre === 'string' ? r.nombre.trim().slice(0, 120) : '';
      if (!codigo || !nombre) continue;

      const cliente = normalizeClient(r.cliente);
      const id = buildMatId(codigo, cliente);
      const exists = byId.has(id);
      if (exists && importMode === 'skip_existing') {
        skippedCount++;
        continue;
      }

      const unit: WeightUnit = r.unidadBase === 'lb' || r.unidadBase === 'qq' ? r.unidadBase : 'kg';
      const item: RawMaterialItem = {
        id,
        codigo,
        nombre,
        unidadBase: unit,
        updatedAt: nowIso,
      };
      if (cliente) item.cliente = cliente;
      const bagWeight = Number(r.pesoPorBolsa);
      if (Number.isFinite(bagWeight) && bagWeight > 0 && bagWeight <= 100000) {
        item.pesoPorBolsa = bagWeight;
      }
      if (typeof r.categoria === 'string' && r.categoria.trim()) {
        item.categoria = r.categoria.trim().slice(0, 60);
      }

      if (exists) updatedCount++;
      else createdCount++;
      byId.set(id, item);
    }

    const merged = Array.from(byId.values()).sort(
      (a, b) =>
        a.codigo.localeCompare(b.codigo, 'es', { numeric: true }) ||
        (a.cliente || '').localeCompare(b.cliente || '')
    );
    writeMaterials(merged);
    res.json({ createdCount, updatedCount, skippedCount, materials: merged });
  });

  app.delete('/api/inventory/materials/:id', requireAdmin, (req: Request, res: Response) => {
    const { id } = req.params;
    const current = readMaterials();
    const next = current.filter((m) => m.id !== id);
    if (next.length === current.length) {
      res.status(404).json({ error: 'Materia prima no encontrada.' });
      return;
    }
    writeMaterials(next);
    res.json({ deletedId: id });
  });

  app.get('/api/inventory/periods/:month', requireAdmin, (req: Request, res: Response) => {
    const { month } = req.params;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'Formato de periodo inválido. Use YYYY-MM.' });
      return;
    }
    const map = readPeriodsMap();
    const period: InventoryPeriodItem = map[month] ?? {
      month,
      status: 'open',
      entries: [],
      theoreticals: {},
      updatedAt: new Date().toISOString(),
    };
    const prevKey = getPrevMonth(month);
    const previousPeriod = map[prevKey] ?? null;
    res.json({ period, previousPeriod });
  });

  app.put('/api/inventory/periods/:month', requireAdmin, (req: Request, res: Response) => {
    const { month } = req.params;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'Formato de periodo inválido. Use YYYY-MM.' });
      return;
    }
    const body = req.body ?? {};
    const status = body.status === 'closed' ? 'closed' : 'open';
    const rawEntries = Array.isArray(body.entries) ? body.entries : [];
    if (rawEntries.length > 1000) {
      res.status(400).json({ error: 'El periodo excede el máximo de 1000 movimientos.' });
      return;
    }

    const map = readPeriodsMap();
    const existing = map[month];
    if (existing?.status === 'closed' && status === 'closed') {
      res.status(409).json({
        error: 'Este mes está cerrado. Reabra el periodo antes de modificar conteos o ajustes.',
      });
      return;
    }

    const cleanEntries: InventoryEntryItem[] = [];
    for (const raw of rawEntries) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      const codigo = typeof e.codigo === 'string' ? e.codigo.trim().slice(0, 40) : '';
      const nombre = typeof e.nombre === 'string' ? e.nombre.trim().slice(0, 120) : '';
      const totalQq = Number(e.totalQq);
      const totalLb = Number(e.totalLb);
      const totalKg = Number(e.totalKg);
      if (!codigo || !nombre || !Number.isFinite(totalQq) || !Number.isFinite(totalLb) || !Number.isFinite(totalKg)) {
        continue;
      }
      const clean: InventoryEntryItem = {
        id: typeof e.id === 'string' && e.id.trim() ? e.id.trim().slice(0, 64) : `ENT-${Date.now()}`,
        codigo,
        nombre,
        tipo: e.tipo === 'adjustment' || e.tipo === 'excel' ? e.tipo : 'count',
        modo: e.modo === 'bags' || e.modo === 'pallets' ? e.modo : 'direct',
        signo: e.signo === -1 ? -1 : 1,
        cantidad: Number.isFinite(Number(e.cantidad)) ? Number(e.cantidad) : 0,
        unidad: e.unidad === 'lb' || e.unidad === 'qq' ? e.unidad : 'kg',
        totalKg,
        totalLb,
        totalQq,
        resumenOriginal: typeof e.resumenOriginal === 'string' ? e.resumenOriginal.slice(0, 120) : '',
        createdAt: typeof e.createdAt === 'string' && e.createdAt.trim() ? e.createdAt : new Date().toISOString(),
      };
      if (Number.isFinite(Number(e.tarimas))) clean.tarimas = Number(e.tarimas);
      if (Number.isFinite(Number(e.bolsas))) clean.bolsas = Number(e.bolsas);
      const entryClient = normalizeClient(e.cliente);
      if (entryClient) clean.cliente = entryClient;
      if (typeof e.motivo === 'string' && e.motivo.trim()) clean.motivo = e.motivo.trim().slice(0, 240);
      cleanEntries.push(clean);
    }

    const cleanTheoreticals: Record<string, number> = {};
    if (body.theoreticals && typeof body.theoreticals === 'object') {
      for (const [k, v] of Object.entries(body.theoreticals as Record<string, unknown>)) {
        const num = Number(v);
        if (k.trim() && Number.isFinite(num) && num >= 0) {
          cleanTheoreticals[k.trim().toUpperCase().slice(0, 60)] = num;
        }
      }
    }

    const nextPeriod: InventoryPeriodItem = {
      month,
      status,
      entries: cleanEntries,
      theoreticals: cleanTheoreticals,
      updatedAt: new Date().toISOString(),
    };
    if (typeof body.closedAt === 'string' && body.closedAt.trim()) {
      nextPeriod.closedAt = body.closedAt.slice(0, 40);
    }
    if (typeof body.reopenedAt === 'string' && body.reopenedAt.trim()) {
      nextPeriod.reopenedAt = body.reopenedAt.slice(0, 40);
    }

    map[month] = nextPeriod;
    writePeriodsMap(map);
    res.json({ period: nextPeriod });
  });

  // ---- Weekly Inventory Periods (Admin Only) ----
  app.get('/api/inventory/weekly-periods/:week', requireAdmin, (req: Request, res: Response) => {
    const { week } = req.params;
    if (!/^\d{4}-W\d{2}$/.test(week)) {
      res.status(400).json({ error: 'Formato de semana inválido. Use YYYY-W##.' });
      return;
    }
    const map = readWeeklyPeriodsMap();
    const period: WeeklyPeriodItem = map[week] ?? {
      weekKey: week,
      status: 'open',
      entries: [],
      theoreticals: {},
      updatedAt: new Date().toISOString(),
    };
    const prevKey = getPrevWeek(week);
    const previousPeriod = map[prevKey] ?? null;
    res.json({ period, previousPeriod });
  });

  app.put('/api/inventory/weekly-periods/:week', requireAdmin, (req: Request, res: Response) => {
    const { week } = req.params;
    if (!/^\d{4}-W\d{2}$/.test(week)) {
      res.status(400).json({ error: 'Formato de semana inválido. Use YYYY-W##.' });
      return;
    }
    const body = req.body ?? {};
    const status = body.status === 'closed' ? 'closed' : 'open';
    const rawEntries = Array.isArray(body.entries) ? body.entries : [];
    if (rawEntries.length > 1000) {
      res.status(400).json({ error: 'La semana excede el máximo de 1000 movimientos.' });
      return;
    }

    const map = readWeeklyPeriodsMap();
    const existing = map[week];
    if (existing?.status === 'closed' && status === 'closed') {
      res.status(409).json({
        error: 'Esta semana está cerrada. Reabra el periodo antes de modificar conteos o ajustes.',
      });
      return;
    }

    const cleanEntries: InventoryEntryItem[] = [];
    for (const raw of rawEntries) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      const codigo = typeof e.codigo === 'string' ? e.codigo.trim().slice(0, 40) : '';
      const nombre = typeof e.nombre === 'string' ? e.nombre.trim().slice(0, 120) : '';
      const totalQq = Number(e.totalQq);
      const totalLb = Number(e.totalLb);
      const totalKg = Number(e.totalKg);
      if (
        !codigo ||
        !nombre ||
        !Number.isFinite(totalQq) ||
        !Number.isFinite(totalLb) ||
        !Number.isFinite(totalKg)
      ) {
        continue;
      }
      const clean: InventoryEntryItem = {
        id:
          typeof e.id === 'string' && e.id.trim()
            ? e.id.trim().slice(0, 64)
            : `WENT-${Date.now()}`,
        codigo,
        nombre,
        tipo: e.tipo === 'adjustment' || e.tipo === 'excel' ? e.tipo : 'count',
        modo: e.modo === 'bags' || e.modo === 'pallets' ? e.modo : 'direct',
        signo: e.signo === -1 ? -1 : 1,
        cantidad: Number.isFinite(Number(e.cantidad)) ? Number(e.cantidad) : 0,
        unidad: e.unidad === 'lb' || e.unidad === 'qq' ? e.unidad : 'kg',
        totalKg,
        totalLb,
        totalQq,
        resumenOriginal:
          typeof e.resumenOriginal === 'string' ? e.resumenOriginal.slice(0, 120) : '',
        createdAt:
          typeof e.createdAt === 'string' && e.createdAt.trim()
            ? e.createdAt
            : new Date().toISOString(),
      };
      if (Number.isFinite(Number(e.tarimas))) clean.tarimas = Number(e.tarimas);
      if (Number.isFinite(Number(e.bolsas))) clean.bolsas = Number(e.bolsas);
      const entryClient = normalizeClient(e.cliente);
      if (entryClient) clean.cliente = entryClient;
      if (typeof e.motivo === 'string' && e.motivo.trim()) {
        clean.motivo = e.motivo.trim().slice(0, 240);
      }
      cleanEntries.push(clean);
    }

    const cleanTheoreticals: Record<string, number> = {};
    if (body.theoreticals && typeof body.theoreticals === 'object') {
      for (const [k, v] of Object.entries(body.theoreticals as Record<string, unknown>)) {
        const num = Number(v);
        if (k.trim() && Number.isFinite(num) && num >= 0) {
          cleanTheoreticals[k.trim().toUpperCase().slice(0, 60)] = num;
        }
      }
    }

    const nextPeriod: WeeklyPeriodItem = {
      weekKey: week,
      status,
      entries: cleanEntries,
      theoreticals: cleanTheoreticals,
      updatedAt: new Date().toISOString(),
    };
    if (typeof body.closedAt === 'string' && body.closedAt.trim()) {
      nextPeriod.closedAt = body.closedAt.slice(0, 40);
    }
    if (typeof body.reopenedAt === 'string' && body.reopenedAt.trim()) {
      nextPeriod.reopenedAt = body.reopenedAt.slice(0, 40);
    }

    map[week] = nextPeriod;
    writeWeeklyPeriodsMap(map);
    res.json({ period: nextPeriod });
  });

  // ---- Weekly Inventory (Operativo + Admin) ----
  app.get('/api/inventory/weekly', requireAuth, (req: Request, res: Response) => {
    const session = authSessionByReq.get(req);
    const weekFilter = typeof req.query.week === 'string' ? req.query.week.trim() : '';
    let entries = readWeeklyEntries().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (weekFilter) entries = entries.filter((e) => e.weekKey === weekFilter);
    if (session?.role === 'operator') {
      entries = entries.filter((e) => e.creadoPorRol === 'operator');
    }
    res.json({ entries });
  });

  app.post('/api/inventory/weekly', requireAuth, (req: Request, res: Response) => {
    const session = authSessionByReq.get(req);
    const e = (req.body ?? {}) as Record<string, unknown>;
    const weekKey = typeof e.weekKey === 'string' ? e.weekKey.trim() : '';
    const nombre = typeof e.nombre === 'string' ? e.nombre.trim().slice(0, 120) : '';
    const codigo = (typeof e.codigo === 'string' && e.codigo.trim() ? e.codigo.trim() : 'SIN-CODIGO').slice(0, 40);
    const cantidad = Number(e.cantidad);
    const totalKg = Number(e.totalKg);
    const totalLb = Number(e.totalLb);
    const totalQq = Number(e.totalQq);
    if (!/^\d{4}-W\d{2}$/.test(weekKey) || !nombre || !Number.isFinite(cantidad) || cantidad <= 0) {
      res.status(400).json({ error: 'Datos de conteo semanal inválidos.' });
      return;
    }
    if (!Number.isFinite(totalKg) || !Number.isFinite(totalLb) || !Number.isFinite(totalQq)) {
      res.status(400).json({ error: 'Totales numéricos inválidos.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const id =
      typeof e.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(e.id.trim())
        ? e.id.trim()
        : `WKL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const item: WeeklyInventoryItem = {
      id,
      weekKey,
      codigo,
      nombre,
      pendienteCatalogo: Boolean(e.pendienteCatalogo),
      modo: e.modo === 'bags' || e.modo === 'pallets' ? e.modo : 'direct',
      cantidad,
      unidad: e.unidad === 'lb' || e.unidad === 'qq' ? e.unidad : 'kg',
      totalKg,
      totalLb,
      totalQq,
      resumenOriginal: typeof e.resumenOriginal === 'string' ? e.resumenOriginal.slice(0, 120) : '',
      creadoPorRol: session?.role === 'admin' ? 'admin' : 'operator',
      ownerId: session?.role === 'admin' ? 'local-admin' : 'local-operator',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const cliente = normalizeClient(e.cliente);
    if (cliente) item.cliente = cliente;
    if (Number.isFinite(Number(e.tarimas)) && Number(e.tarimas) > 0) item.tarimas = Number(e.tarimas);
    if (Number.isFinite(Number(e.bolsas)) && Number(e.bolsas) > 0) item.bolsas = Number(e.bolsas);
    if (typeof e.motivo === 'string' && e.motivo.trim()) item.motivo = e.motivo.trim().slice(0, 240);

    const list = readWeeklyEntries();
    list.unshift(item);
    writeWeeklyEntries(list.slice(0, 1000));
    res.status(201).json({ entry: item });
  });

  app.put('/api/inventory/weekly/:id', requireAdmin, (req: Request, res: Response) => {
    const { id } = req.params;
    const patch = (req.body ?? {}) as Record<string, unknown>;
    const list = readWeeklyEntries();
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Conteo semanal no encontrado.' });
      return;
    }
    const existing = list[idx];
    const next: WeeklyInventoryItem = {
      ...existing,
      codigo:
        typeof patch.codigo === 'string' && patch.codigo.trim()
          ? patch.codigo.trim().slice(0, 40)
          : existing.codigo,
      nombre:
        typeof patch.nombre === 'string' && patch.nombre.trim()
          ? patch.nombre.trim().slice(0, 120)
          : existing.nombre,
      pendienteCatalogo:
        typeof patch.pendienteCatalogo === 'boolean'
          ? patch.pendienteCatalogo
          : existing.pendienteCatalogo,
      updatedAt: new Date().toISOString(),
    };
    const cliente = normalizeClient(patch.cliente);
    if (cliente) next.cliente = cliente;
    list[idx] = next;
    writeWeeklyEntries(list);
    res.json({ entry: next });
  });

  app.delete('/api/inventory/weekly/:id', requireAuth, (req: Request, res: Response) => {
    const session = authSessionByReq.get(req);
    const { id } = req.params;
    const list = readWeeklyEntries();
    const target = list.find((item) => item.id === id);
    if (!target) {
      res.status(404).json({ error: 'Conteo semanal no encontrado.' });
      return;
    }
    if (session?.role !== 'admin' && target.creadoPorRol !== 'operator') {
      res.status(403).json({ error: 'Solo el administrador puede eliminar este registro.' });
      return;
    }
    writeWeeklyEntries(list.filter((item) => item.id !== id));
    res.json({ deletedId: id });
  });

  // ---- Cortes Físico vs Teórico (Admin Only) ----
  app.get('/api/inventory/cuts', requireAdmin, (_req: Request, res: Response) => {
    const cuts = readCuts().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ cuts });
  });

  app.put('/api/inventory/cuts/:id', requireAdmin, (req: Request, res: Response) => {
    const { id } = req.params;
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
      res.status(400).json({ error: 'Identificador de corte inválido.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const titulo = typeof body.titulo === 'string' ? body.titulo.trim().slice(0, 120) : '';
    const fecha = typeof body.fecha === 'string' ? body.fecha.trim() : '';
    if (!titulo || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      res.status(400).json({ error: 'Título y fecha (YYYY-MM-DD) son obligatorios.' });
      return;
    }
    const rawScope = String(body.scope || 'ALL');
    const scope: 'ALL' | InventoryClient =
      rawScope === 'IDC' || rawScope === 'KIKIRIKI' || rawScope === 'FABRICA'
        ? rawScope
        : 'ALL';
    const origen = body.origen === 'mensual' || body.origen === 'semanal' ? body.origen : 'manual';
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
    const nowIso = new Date().toISOString();

    const list = readCuts();
    const existingIdx = list.findIndex((c) => c.id === id);
    const saved: InventoryCutItem = {
      id,
      titulo,
      fecha,
      scope,
      origen,
      ...(typeof body.nota === 'string' && body.nota.trim() ? { nota: body.nota.trim().slice(0, 240) } : {}),
      rows: rows as Array<Record<string, unknown>>,
      createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : nowIso,
      updatedAt: nowIso,
    };
    if (existingIdx >= 0) list[existingIdx] = saved;
    else list.unshift(saved);
    writeCuts(list.slice(0, 100));
    res.json({ cut: saved });
  });

  app.delete('/api/inventory/cuts/:id', requireAdmin, (req: Request, res: Response) => {
    const { id } = req.params;
    const list = readCuts();
    const next = list.filter((c) => c.id !== id);
    if (next.length === list.length) {
      res.status(404).json({ error: 'Corte no encontrado.' });
      return;
    }
    writeCuts(next);
    res.json({ deletedId: id });
  });

  app.delete('/api/records', requireAdmin, (_req: Request, res: Response) => {
    const records = readRecords();
    writeRecords([]);
    res.json({ clearedCount: records.length, records: [] });
  });

  app.delete('/api/records/:id', requireAdmin, (req: Request, res: Response) => {
    const { id } = req.params;
    const records = readRecords();
    const filtered = records.filter((r) => r.id !== id);
    if (filtered.length === records.length) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }
    writeRecords(filtered);
    res.json({ deletedId: id });
  });

  app.post('/api/records/restore', requireAdmin, (req: Request, res: Response) => {
    const { records: incomingRecords, mode } = req.body ?? {};
    const restoreMode = mode === 'replace' ? 'replace' : 'merge';

    if (!Array.isArray(incomingRecords) || incomingRecords.length === 0) {
      res.status(400).json({ error: 'El respaldo debe incluir al menos un registro válido.' });
      return;
    }
    if (incomingRecords.length > 5000) {
      res.status(400).json({ error: 'El respaldo excede el máximo permitido (5000 registros).' });
      return;
    }

    const validated: InspectionRecord[] = [];
    for (let i = 0; i < incomingRecords.length; i++) {
      const item = incomingRecords[i];
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const fecha = typeof r.fecha === 'string' ? r.fecha.trim() : '';
      const hora = typeof r.hora === 'string' ? r.hora.trim() : '';
      const tempNum = Number(r.temperatura);
      const humNum = Number(r.humedad);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
        !/^\d{2}:\d{2}$/.test(hora) ||
        !Number.isFinite(tempNum) ||
        tempNum < -60 ||
        tempNum > 150 ||
        !Number.isFinite(humNum) ||
        humNum < 0 ||
        humNum > 100
      ) {
        continue;
      }

      const cleanUnit: TempUnit = r.unidadTemp === '°F' ? '°F' : '°C';
      const rawLoc = typeof r.ubicacion === 'string' ? (r.ubicacion.trim() as AssignedLocation) : 'Sin asignar';
      const cleanLoc: AssignedLocation = ALL_ALLOWED_LOCATIONS.includes(rawLoc) ? rawLoc : 'Sin asignar';
      const cleanBarco =
        typeof r.barco === 'string' && r.barco.trim().length > 0
          ? r.barco.trim().slice(0, 100)
          : 'Sin asignar';
      const rawId = typeof r.id === 'string' ? r.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-') : '';
      const cleanId =
        rawId.length >= 3 && rawId.length <= 64
          ? rawId
          : `REG-${fecha.replace(/-/g, '')}-RES${String(i + 1).padStart(3, '0')}`;

      const cleanTemp = Number(tempNum.toFixed(1));
      const cleanHum = Number(humNum.toFixed(1));
      const rec: InspectionRecord = {
        id: cleanId,
        fecha,
        hora,
        barco: cleanBarco,
        ubicacion: cleanLoc,
        temperatura: cleanTemp,
        unidadTemp: cleanUnit,
        humedad: cleanHum,
        observaciones: typeof r.observaciones === 'string' ? r.observaciones.trim().slice(0, 500) : '',
        estado: computeStatus(cleanTemp, cleanUnit, cleanHum, readThresholds()),
        createdAt:
          typeof r.createdAt === 'string' && r.createdAt.trim()
            ? r.createdAt.trim()
            : `${fecha}T${hora}:00.000Z`,
      };
      if (typeof r.capturadoPor === 'string' && r.capturadoPor.trim()) {
        rec.capturadoPor = r.capturadoPor.trim().slice(0, 64);
      }
      if (typeof r.tipoInstrumento === 'string' && r.tipoInstrumento.trim()) {
        rec.tipoInstrumento = r.tipoInstrumento.trim().slice(0, 120);
      }
      validated.push(rec);
    }

    if (validated.length === 0) {
      res.status(400).json({ error: 'Ningún registro del respaldo cumplió el formato requerido.' });
      return;
    }

    const current = readRecords();
    let createdCount = 0;
    let updatedCount = 0;
    let finalRecords: InspectionRecord[];

    if (restoreMode === 'replace') {
      finalRecords = validated;
      createdCount = validated.length;
    } else {
      const byId = new Map<string, InspectionRecord>(current.map((r) => [r.id, r]));
      for (const rec of validated) {
        if (byId.has(rec.id)) {
          updatedCount++;
        } else {
          createdCount++;
        }
        byId.set(rec.id, rec);
      }
      finalRecords = Array.from(byId.values());
    }

    finalRecords.sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`));
    writeRecords(finalRecords);

    res.json({
      restoredCount: validated.length,
      createdCount,
      updatedCount,
      records: finalRecords,
    });
  });

  app.post('/api/analyze-image', requireAuth, async (req: Request, res: Response) => {
    const { imageBase64, mimeType } = req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Debe proporcionar una imagen válida para analizar.' });
      return;
    }

    const allowedMime = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];
    const cleanMime = typeof mimeType === 'string' && allowedMime.includes(mimeType) ? mimeType : 'image/jpeg';

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'No se encontró una clave GEMINI_API_KEY configurada en Settings > Secrets.',
      });
      return;
    }

    try {
      const promptText =
        'Lee la temperatura numérica, su unidad ("°C" o "°F"), la humedad (% o %RH), y fecha/hora solo si son visibles en esta imagen de termohigrómetro o medidor de granos. Si el rango ambiental está entre 0-50 sin unidad explícita, usa "°C".';

      const responseFormat = {
        type: 'text' as const,
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            temperatura: {
              type: 'number',
              description: 'Valor numérico de la temperatura leída en el instrumento.',
            },
            unidadTemp: {
              type: 'string',
              description: 'Unidad de temperatura detectada: "°C" o "°F".',
            },
            humedad: {
              type: 'number',
              description: 'Valor numérico de humedad (% o %RH).',
            },
            fechaDetectada: {
              type: 'string',
              description: 'Fecha en formato YYYY-MM-DD si aparece en la imagen, o "".',
            },
            horaDetectada: {
              type: 'string',
              description: 'Hora en formato HH:mm si aparece en la imagen, o "".',
            },
            tipoInstrumento: {
              type: 'string',
              description: 'Tipo de instrumento o bitácora observada.',
            },
            confianza: {
              type: 'string',
              description: 'Nivel de confianza de la lectura OCR: Alta, Media o Baja.',
            },
            notasLectura: {
              type: 'string',
              description: 'Breve descripción de los dígitos o escala leída en la imagen.',
            },
          },
        },
      };

      const totalBudgetMs = IS_VERCEL ? 8500 : 20000;
      const deadline = Date.now() + totalBudgetMs;

      const callModelWithTimeout = async (
        model: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen',
        timeoutMs: number
      ) => {
        const generationConfig =
          model === 'gemini-4-hydrogen' ? { thinking_level: 'low' as const } : undefined;
        let timerId: ReturnType<typeof setTimeout> | undefined;
        try {
          const interactionPromise = ai.interactions.create({
            model,
            input: [
              {
                type: 'image',
                mime_type: cleanMime,
                data: imageBase64,
              },
              {
                type: 'text',
                text: promptText,
              },
            ],
            system_instruction:
              'Eres un especialista en metrología industrial y lectura OCR de termohigrómetros y medidores de humedad de granos en terminales portuarias y silos. Nunca inventes lecturas que no estén presentes en la imagen; si un dato no es legible devuelve null para números o "" para texto.',
            ...(generationConfig ? { generation_config: generationConfig } : {}),
            response_format: responseFormat,
            store: false,
          });
          const timeoutPromise = new Promise<never>((_, reject) => {
            timerId = setTimeout(() => reject(new Error('OCR_TIMEOUT')), timeoutMs);
          });
          return await Promise.race([interactionPromise, timeoutPromise]);
        } finally {
          if (timerId) clearTimeout(timerId);
        }
      };

      let interaction = null;
      let lastErr: unknown = null;

      try {
        interaction = await callModelWithTimeout('gemini-3.5-flash-lite', Math.min(6000, totalBudgetMs));
      } catch (err: unknown) {
        lastErr = err;
        const remainingMs = deadline - Date.now();
        if (remainingMs >= 2500) {
          try {
            interaction = await callModelWithTimeout('gemini-4-hydrogen', remainingMs - 200);
          } catch (fallbackErr: unknown) {
            lastErr = fallbackErr;
          }
        }
      }

      if (!interaction) {
        throw lastErr ?? new Error('Sin respuesta del servicio de análisis.');
      }

      const rawText = (interaction.output_text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      const unidad: TempUnit = parsed.unidadTemp === '°F' || parsed.unidadTemp === 'F' ? '°F' : '°C';
      const confianza =
        parsed.confianza === 'Alta' || parsed.confianza === 'Media' || parsed.confianza === 'Baja'
          ? parsed.confianza
          : 'Media';

      res.json({
        analysis: {
          temperatura: typeof parsed.temperatura === 'number' ? Number(parsed.temperatura.toFixed(1)) : null,
          unidadTemp: unidad,
          humedad: typeof parsed.humedad === 'number' ? Number(parsed.humedad.toFixed(1)) : null,
          fechaDetectada: typeof parsed.fechaDetectada === 'string' ? parsed.fechaDetectada : '',
          horaDetectada: typeof parsed.horaDetectada === 'string' ? parsed.horaDetectada : '',
          tipoInstrumento: typeof parsed.tipoInstrumento === 'string' ? parsed.tipoInstrumento : 'Instrumento térmico',
          confianza,
          notasLectura: typeof parsed.notasLectura === 'string' ? parsed.notasLectura : '',
        },
      });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : 'Error inesperado al analizar la imagen con Gemini.';
      if (errMsg === 'OCR_TIMEOUT') {
        res.status(504).json({
          error: 'La lectura automática superó el tiempo máximo de respuesta. Puede reintentar o ingresar los datos manualmente.',
        });
        return;
      }
      console.error('Gemini image analysis error:', error);
      res.status(502).json({
        error: `No se pudo procesar la lectura automática de la imagen: ${errMsg}`,
      });
    }
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const status = (err as { status?: number })?.status || 500;
    const message = err instanceof Error ? err.message : 'Error interno en la API.';
    res.status(status).json({ error: message });
  });

  if (options?.attachFrontend !== false) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, ws: false, hmr: false },
        appType: 'spa',
        plugins: [
          {
            name: 'disable-vite-client-ws-connect',
            transform(code, id) {
              if (id.includes('/vite/dist/client/client.mjs')) {
                return code
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR WebSocket disabled in Express middleware mode */'
                  )
                  .replace(
                    'else throw new SendBeforeConnectError("send was called before connect");',
                    'else return;'
                  );
              }
              return null;
            },
          },
        ],
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  const PORT = Number(process.env.PORT) || 3000;
  createApp().then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`TermoPuerto server listening on http://0.0.0.0:${PORT}`);
    });
  });
}
