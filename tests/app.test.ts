import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { Server } from 'node:http';
import {
  computeRecordStatus,
  isRecordUnassigned,
  toCelsius,
  type InspectionRecord,
} from '../src/types/inventory.ts';
import { buildExportRows } from '../src/utils/exportExcel.ts';
import {
  buildReportPdfDoc,
  computeReportAnalytics,
  filterRecordsForReport,
  type ReportFilterConfig,
} from '../src/utils/reportPdf.ts';
import { extractSpreadsheetId } from '../src/services/googleWorkspace.ts';
import {
  buildBackupPayload,
  parseAndValidateBackup,
  stringifyBackup,
} from '../src/utils/backup.ts';
import {
  buildConsolidatedRows,
  computeCutRow,
  computeEntryMeasurement,
  createEmptyPeriod,
  formatEntryOriginal,
  formatInventoryClientLabel,
  formatQq,
  getIsoWeekKey,
  getPreviousWeekKey,
  normalizeInventoryClient,
  sortConsolidatedRows,
  type InventoryPeriod,
  type RawMaterial,
} from '../src/types/rawMaterialInventory.ts';
import {
  buildInventoryPdfDoc,
  filterAndSortInventoryRows,
} from '../src/utils/inventoryExport.ts';
import * as XLSX from 'xlsx';
import {
  buildSheetRecords,
  detectHasHeaderRow,
  extractSheetMatrix,
} from '../src/utils/excelSheet.ts';
import { createApp } from '../server.ts';
import vercelHandler from '../api/index.ts';

let server: Server;
let baseUrl = '';
let tmpDir = '';

test.before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'termopuerto-test-'));
  const app = await createApp({ dataDir: tmpDir, attachFrontend: false });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Domain: toCelsius converts °F to °C and preserves °C', () => {
  assert.equal(toCelsius(25, '°C'), 25);
  assert.equal(toCelsius(68, '°F'), 20);
  assert.equal(toCelsius(86, '°F'), 30);
});

test('Domain: computeRecordStatus evaluates Normal, Advertencia, and Alerta accurately', () => {
  assert.equal(computeRecordStatus(24.8, '°C', 61.4), 'Normal');
  assert.equal(computeRecordStatus(24.0, '°C', 15.8), 'Normal');
  assert.equal(computeRecordStatus(27.3, '°C', 15.8), 'Advertencia');
  assert.equal(computeRecordStatus(26.5, '°C', 55), 'Advertencia');
  assert.equal(computeRecordStatus(22.0, '°C', 68), 'Advertencia');
  assert.equal(computeRecordStatus(30.5, '°C', 50), 'Alerta');
  assert.equal(computeRecordStatus(4.5, '°C', 50), 'Alerta');
  assert.equal(computeRecordStatus(24.0, '°C', 76.0), 'Alerta');
  assert.equal(computeRecordStatus(88.0, '°F', 50), 'Alerta');
});

test('Domain: isRecordUnassigned detects Sin asignar vessels or locations', () => {
  const base: InspectionRecord = {
    id: 'REG-1',
    fecha: '2026-12-07',
    hora: '10:00',
    barco: 'Sin asignar',
    ubicacion: 'Sin asignar',
    temperatura: 24,
    unidadTemp: '°C',
    humedad: 58,
    observaciones: '',
    estado: 'Normal',
    createdAt: '2026-12-07T10:00:00.000Z',
  };

  assert.equal(isRecordUnassigned(base), true);
  assert.equal(isRecordUnassigned({ ...base, barco: 'MV Orion Leader' }), true);
  assert.equal(isRecordUnassigned({ ...base, ubicacion: 'Silo 1' }), true);
  assert.equal(
    isRecordUnassigned({ ...base, barco: 'MV Orion Leader', ubicacion: 'Silo 1' }),
    false
  );
});

test('Utils: buildExportRows outputs exact 10 audit columns', () => {
  const sample: InspectionRecord = {
    id: 'REG-20261207-099',
    fecha: '2026-12-07',
    hora: '12:00',
    barco: 'MV Pacific Grain',
    ubicacion: 'Bodega 2 Soya',
    temperatura: 25.4,
    unidadTemp: '°C',
    humedad: 60.2,
    observaciones: 'Sin novedad',
    estado: 'Normal',
    createdAt: '2026-12-07T12:00:00.000Z',
  };

  const rows = buildExportRows([sample]);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]), [
    'ID_Registro',
    'Fecha',
    'Hora',
    'Barco',
    'Ubicación (Silo/Bodega)',
    'Temperatura',
    'Unidad_Temp',
    'Humedad_%',
    'Observaciones',
    'Estado',
  ]);
  assert.equal(rows[0].Barco, 'MV Pacific Grain');
  assert.equal(rows[0]['Ubicación (Silo/Bodega)'], 'Bodega 2 Soya');
});

test('Workspace: extractSpreadsheetId parses URLs and raw IDs', () => {
  assert.equal(
    extractSpreadsheetId('https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(
    extractSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
});

test('API Auth & RBAC: blocks unauthenticated requests, locks first-run claim, and enforces role access', async () => {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);

  // Unauthenticated access to records and OCR must fail with 401
  const unauthRecords = await fetch(`${baseUrl}/api/records`);
  assert.equal(unauthRecords.status, 401);

  const unauthOcr = await fetch(`${baseUrl}/api/analyze-image`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'abc', mimeType: 'image/jpeg' }),
  });
  assert.equal(unauthOcr.status, 401);

  // Initial status shows unconfigured before first claim
  const statusBefore = await (await fetch(`${baseUrl}/api/auth/status`)).json();
  assert.equal(statusBefore.operatorConfigured, false);
  assert.equal(statusBefore.adminConfigured, false);

  // Claim operator and admin user-chosen passwords once
  const opClaim = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'op-shift-pass' }),
  });
  assert.equal(opClaim.status, 201);
  const { token: opToken } = await opClaim.json();
  assert.ok(opToken);

  // Second claim attempt for operator must be rejected with 409
  const opReclaim = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'hijack-pass' }),
  });
  assert.equal(opReclaim.status, 409);

  const adminClaim = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  assert.equal(adminClaim.status, 201);
  const { token: adminToken } = await adminClaim.json();
  assert.ok(adminToken);

  // Wrong password login rejected with 401
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'wrong-password' }),
  });
  assert.equal(badLogin.status, 401);

  // Operator token cannot perform admin-only bulk-assign or delete (403)
  const opForbiddenAssign = await fetch(`${baseUrl}/api/records/bulk-assign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opToken}`,
    },
    body: JSON.stringify({ ids: ['REG-2026-001'], barco: 'MV Test', ubicacion: 'Silo 1' }),
  });
  assert.equal(opForbiddenAssign.status, 403);

  // Operator capture -> Admin bulk-assign -> Edit -> Delete lifecycle
  const createRes = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opToken}`,
    },
    body: JSON.stringify({
      fecha: '2026-12-07',
      hora: '12:45',
      barco: 'Attempted Spoof Vessel',
      ubicacion: 'Silo 1',
      temperatura: 27.3,
      unidadTemp: '°C',
      humedad: 15.8,
      capturadoPor: 'Operador Test',
    }),
  });
  assert.equal(createRes.status, 201);
  const createdData = await createRes.json();
  const createdId = createdData.record.id;
  // Server enforces Sin asignar for barco while allowing operator to choose a valid Silo/ubicacion
  assert.equal(createdData.record.barco, 'Sin asignar');
  assert.equal(createdData.record.ubicacion, 'Silo 1');
  assert.equal(createdData.record.estado, 'Advertencia');

  const assignRes = await fetch(`${baseUrl}/api/records/bulk-assign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      ids: [createdId],
      barco: 'MV Test Orion',
      ubicacion: 'Bodega 2 Soya',
      observaciones: 'Asignación verificada en prueba',
    }),
  });
  assert.equal(assignRes.status, 200);

  // Operator cannot return assignments (403)
  const opReturnForbidden = await fetch(`${baseUrl}/api/records/return-assignment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opToken}`,
    },
    body: JSON.stringify({ ids: [createdId], motivo: 'Intento sin permiso' }),
  });
  assert.equal(opReturnForbidden.status, 403);

  // Admin returns assignment to Asignar Mediciones -> Devueltas
  const returnRes = await fetch(`${baseUrl}/api/records/return-assignment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ ids: [createdId], motivo: 'Barco incorrecto' }),
  });
  assert.equal(returnRes.status, 200);
  const returnData = await returnRes.json();
  assert.equal(returnData.updatedRecords[0].barco, 'Sin asignar');
  assert.equal(returnData.updatedRecords[0].enDevolucion, true);
  assert.equal(returnData.updatedRecords[0].barcoAnterior, 'MV Test Orion');
  assert.equal(returnData.updatedRecords[0].motivoDevolucion, 'Barco incorrecto');

  // Re-assigning clears enDevolucion and return metadata
  const reassignRes = await fetch(`${baseUrl}/api/records/bulk-assign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      ids: [createdId],
      barco: 'MV Test Corrected',
      ubicacion: 'Silo 2',
    }),
  });
  assert.equal(reassignRes.status, 200);
  const reassignData = await reassignRes.json();
  assert.equal(reassignData.updatedRecords[0].barco, 'MV Test Corrected');
  assert.equal(reassignData.updatedRecords[0].enDevolucion, false);
  assert.equal(reassignData.updatedRecords[0].barcoAnterior, undefined);

  const editRes = await fetch(`${baseUrl}/api/records/${encodeURIComponent(createdId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ temperatura: 31.8 }),
  });
  assert.equal(editRes.status, 200);
  const editData = await editRes.json();
  assert.equal(editData.record.estado, 'Alerta');

  const delRes = await fetch(`${baseUrl}/api/records/${encodeURIComponent(createdId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(delRes.status, 200);

  // User changes password and older token is invalidated
  const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opToken}`,
    },
    body: JSON.stringify({
      currentPassword: 'op-shift-pass',
      newPassword: 'op-new-password',
    }),
  });
  assert.equal(changeRes.status, 200);
  const { token: newOpToken } = await changeRes.json();
  assert.ok(newOpToken);

  const oldTokenCheck = await fetch(`${baseUrl}/api/records`, {
    headers: { Authorization: `Bearer ${opToken}` },
  });
  assert.equal(oldTokenCheck.status, 401);

  const newTokenCheck = await fetch(`${baseUrl}/api/records`, {
    headers: { Authorization: `Bearer ${newOpToken}` },
  });
  assert.equal(newTokenCheck.status, 200);
});

test('API: rejects invalid payloads with JSON 400 errors', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  const { token: adminToken } = await loginRes.json();

  const badHumidity = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      fecha: '2026-12-07',
      hora: '12:00',
      temperatura: 25,
      unidadTemp: '°C',
      humedad: 150,
    }),
  });
  assert.equal(badHumidity.status, 400);

  const emptyImg = await fetch(`${baseUrl}/api/analyze-image`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ imageBase64: '', mimeType: 'image/jpeg' }),
  });
  assert.equal(emptyImg.status, 400);
});

test('Reports: filters by time range/vessel/location/status, computes dashboard KPIs, and generates PDF', () => {
  const sampleRecords: InspectionRecord[] = [
    {
      id: 'REG-1',
      fecha: '2026-12-08',
      hora: '08:00',
      barco: 'MV Orion Leader',
      ubicacion: 'Silo 1',
      temperatura: 24.0,
      unidadTemp: '°C',
      humedad: 58.0,
      observaciones: 'Normal',
      estado: 'Normal',
      createdAt: '2026-12-08T08:00:00.000Z',
    },
    {
      id: 'REG-2',
      fecha: '2026-12-09',
      hora: '10:30',
      barco: 'MV Orion Leader',
      ubicacion: 'Silo 2',
      temperatura: 31.5,
      unidadTemp: '°C',
      humedad: 78.0,
      observaciones: 'Punto caliente',
      estado: 'Alerta',
      createdAt: '2026-12-09T10:30:00.000Z',
    },
    {
      id: 'REG-3',
      fecha: '2026-12-09',
      hora: '15:00',
      barco: 'MV Nordic Star',
      ubicacion: 'Bodega 2 Soya',
      temperatura: 25.0,
      unidadTemp: '°C',
      humedad: 60.0,
      observaciones: 'Estable',
      estado: 'Normal',
      createdAt: '2026-12-09T15:00:00.000Z',
    },
  ];

  const config: ReportFilterConfig = {
    preset: 'custom',
    dateFrom: '2026-12-09',
    timeFrom: '09:00',
    dateTo: '2026-12-09',
    timeTo: '18:00',
    vessel: 'MV Orion Leader',
    locations: ['Silo 2'],
    statuses: ['Alerta'],
    includeDashboard: true,
    includeSummaryByGroup: true,
    includeTable: true,
    includeSignatures: true,
    showHeaderSubtitle: false,
    headerSubtitle: '',
    reportTitle: 'Reporte Turno Prueba',
    reportNotes: 'Verificación de alerta térmica',
    authorName: 'QA Admin',
  };

  const filtered = filterRecordsForReport(sampleRecords, config);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'REG-2');

  const analytics = computeReportAnalytics(filtered);
  assert.equal(analytics.total, 1);
  assert.equal(analytics.avgTempC, 31.5);
  assert.equal(analytics.alertCount, 1);
  assert.equal(analytics.compliancePct, 0);

  const doc = buildReportPdfDoc(filtered, config);
  const pdfBytes = doc.output('arraybuffer');
  assert.ok(pdfBytes.byteLength > 1000);

  const docWithSubtitle = buildReportPdfDoc(filtered, {
    ...config,
    showHeaderSubtitle: true,
    headerSubtitle: 'Terminal Granelera Sur',
  });
  assert.ok(docWithSubtitle.output('arraybuffer').byteLength > 1000);
});

test('Vercel adapter: api/index.ts handles /api/health and /api/auth/status cleanly', async () => {
  const vercelTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'termopuerto-vercel-test-'));
  const prevDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = vercelTmp;

  const adapterServer = http.createServer((req, res) => {
    void vercelHandler(req, res);
  });

  try {
    await new Promise<void>((resolve) => adapterServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = adapterServer.address();
    assert.ok(addr && typeof addr !== 'string');
    const adapterUrl = `http://127.0.0.1:${addr.port}`;

    const health = await fetch(`${adapterUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });

    const status = await fetch(`${adapterUrl}/api/auth/status`);
    assert.equal(status.status, 200);
    const body = await status.json();
    assert.equal(typeof body.operatorConfigured, 'boolean');
    assert.equal(typeof body.adminConfigured, 'boolean');
  } finally {
    if (prevDataDir === undefined) {
      delete process.env.DATA_DIR;
    } else {
      process.env.DATA_DIR = prevDataDir;
    }
    await new Promise<void>((resolve) => adapterServer.close(() => resolve()));
    fs.rmSync(vercelTmp, { recursive: true, force: true });
  }
});

test('Backup & Restore: validates backup schema, recomputes status, and enforces admin RBAC', async () => {
  const sample: InspectionRecord[] = [
    {
      id: 'REG-BACKUP-001',
      fecha: '2026-12-10',
      hora: '09:15',
      barco: 'MV Atlantic Grain',
      ubicacion: 'Silo 1',
      temperatura: 33.0,
      unidadTemp: '°C',
      humedad: 79.0,
      observaciones: 'Respaldo de prueba',
      estado: 'Normal', // Intentionally stale/wrong to verify recompute
      createdAt: '2026-12-10T09:15:00.000Z',
    },
  ];

  const payload = buildBackupPayload(sample, 'local');
  const jsonText = stringifyBackup(payload);
  const parsed = parseAndValidateBackup(jsonText);
  assert.equal(parsed.validRecords.length, 1);
  assert.equal(parsed.validRecords[0].estado, 'Alerta');

  // Operator cannot restore backups (403)
  const opLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'op-new-password' }),
  });
  const { token: opToken } = await opLogin.json();
  assert.ok(opToken);

  const opRestore = await fetch(`${baseUrl}/api/records/restore`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opToken}`,
    },
    body: JSON.stringify({ records: parsed.validRecords, mode: 'merge' }),
  });
  assert.equal(opRestore.status, 403);

  // Admin can restore in merge mode
  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  const { token: adminToken } = await adminLogin.json();

  const adminRestore = await fetch(`${baseUrl}/api/records/restore`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ records: parsed.validRecords, mode: 'merge' }),
  });
  assert.equal(adminRestore.status, 200);
  const restoreBody = await adminRestore.json();
  assert.equal(restoreBody.createdCount, 1);
  assert.ok(restoreBody.records.some((r: InspectionRecord) => r.id === 'REG-BACKUP-001'));

  // Operator cannot clear all records (403)
  const opClear = await fetch(`${baseUrl}/api/records`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${opToken}` },
  });
  assert.equal(opClear.status, 403);

  // Admin can wipe all records cleanly
  const adminClear = await fetch(`${baseUrl}/api/records`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminClear.status, 200);
  const clearBody = await adminClear.json();
  assert.deepEqual(clearBody.records, []);

  const afterClear = await fetch(`${baseUrl}/api/records`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(afterClear.status, 200);
  const afterData = await afterClear.json();
  assert.deepEqual(afterData.records, []);
});

test('Settings: GET/PUT /api/settings/thresholds enforces RBAC, validates bounds, and recalculates records', async () => {
  const opLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'op-new-password' }),
  });
  const { token: opToken } = await opLogin.json();

  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  const { token: adminToken } = await adminLogin.json();

  // Unauthenticated blocked
  const unauthGet = await fetch(`${baseUrl}/api/settings/thresholds`);
  assert.equal(unauthGet.status, 401);

  // Authenticated GET returns defaults
  const getDefaults = await fetch(`${baseUrl}/api/settings/thresholds`, {
    headers: { Authorization: `Bearer ${opToken}` },
  });
  assert.equal(getDefaults.status, 200);
  const defaultBody = await getDefaults.json();
  assert.equal(defaultBody.thresholds.tempWarningMax, 26);
  assert.equal(defaultBody.thresholds.tempAlertMax, 30);

  // Operator forbidden from updating thresholds
  const opPut = await fetch(`${baseUrl}/api/settings/thresholds`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opToken}`,
    },
    body: JSON.stringify({
      thresholds: { tempAlertMin: 5, tempWarningMax: 24, tempAlertMax: 28, humWarningMax: 60, humAlertMax: 70 },
    }),
  });
  assert.equal(opPut.status, 403);

  // Invalid bounds return 400
  const invalidPut = await fetch(`${baseUrl}/api/settings/thresholds`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      thresholds: { tempAlertMin: 30, tempWarningMax: 25, tempAlertMax: 20, humWarningMax: 80, humAlertMax: 70 },
    }),
  });
  assert.equal(invalidPut.status, 400);

  // Seed a record at 25.0 °C (Normal under default <=26)
  const createRes = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      fecha: '2026-12-28',
      hora: '10:00',
      barco: 'MV Threshold Test',
      ubicacion: 'Silo 1',
      temperatura: 25.0,
      unidadTemp: '°C',
      humedad: 50.0,
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).record as InspectionRecord;
  assert.equal(created.estado, 'Normal');

  // Lower tempAlertMax to 24 °C and recalculate automatically
  const updateRes = await fetch(`${baseUrl}/api/settings/thresholds`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      thresholds: { tempAlertMin: 5, tempWarningMax: 22, tempAlertMax: 24, humWarningMax: 65, humAlertMax: 75 },
      recalculate: true,
    }),
  });
  assert.equal(updateRes.status, 200);
  const updateBody = await updateRes.json();
  assert.equal(updateBody.updatedCount, 1);
  const updatedRecord = (updateBody.records as InspectionRecord[]).find((r) => r.id === created.id);
  assert.ok(updatedRecord);
  assert.equal(updatedRecord.estado, 'Alerta');

  // Restore default thresholds cleanly
  const restoreRes = await fetch(`${baseUrl}/api/settings/thresholds`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      thresholds: { tempAlertMin: 5, tempWarningMax: 26, tempAlertMax: 30, humWarningMax: 65, humAlertMax: 75 },
      recalculate: true,
    }),
  });
  assert.equal(restoreRes.status, 200);
  const restoreBody = await restoreRes.json();
  assert.equal(restoreBody.updatedCount, 1);
  const restoredRecord = (restoreBody.records as InspectionRecord[]).find((r) => r.id === created.id);
  assert.equal(restoredRecord?.estado, 'Normal');
});

test('Inventory domain: converts bags, pallets, direct units and adjustments to quintales using 2.2046', () => {
  // 10 bolsas de 45 kg -> 450 kg * 2.2046 = 992.07 lb -> 9.9207 qq
  const bags = computeEntryMeasurement({
    modo: 'bags',
    bolsas: 10,
    cantidad: 45,
    unidad: 'kg',
  });
  assert.equal(bags.totalKg, 450);
  assert.equal(bags.totalLb, 992.07);
  assert.equal(bags.totalQq, 9.9207);

  // 2 tarimas * 20 bolsas * 50 lb = 2000 lb -> 20 qq
  const pallets = computeEntryMeasurement({
    modo: 'pallets',
    tarimas: 2,
    bolsas: 20,
    cantidad: 50,
    unidad: 'lb',
  });
  assert.equal(pallets.totalLb, 2000);
  assert.equal(pallets.totalQq, 20);

  // Negative adjustment: -2.5 qq
  const adj = computeEntryMeasurement({
    modo: 'direct',
    cantidad: 2.5,
    unidad: 'qq',
    signo: -1,
  });
  assert.equal(adj.totalQq, -2.5);
  assert.equal(adj.totalLb, -250);

  const materials: RawMaterial[] = [
    { id: 'MP-001', codigo: 'MP-001', nombre: 'Maíz Amarillo', unidadBase: 'kg', updatedAt: '2026-12-01T00:00:00.000Z' },
  ];
  const prevPeriod: InventoryPeriod = {
    ...createEmptyPeriod('2026-11'),
    entries: [
      {
        id: 'E-PREV-1',
        codigo: 'MP-001',
        nombre: 'Maíz Amarillo',
        tipo: 'count',
        modo: 'direct',
        signo: 1,
        cantidad: 25,
        unidad: 'qq',
        totalKg: 1133.9926,
        totalLb: 2500,
        totalQq: 25,
        resumenOriginal: '25 qq',
        createdAt: '2026-11-30T10:00:00.000Z',
      },
    ],
  };
  const currentPeriod: InventoryPeriod = {
    ...createEmptyPeriod('2026-12'),
    theoreticals: { 'MP-001': 28 },
    entries: [
      {
        id: 'E-1',
        codigo: 'MP-001',
        nombre: 'Maíz Amarillo',
        tipo: 'count',
        modo: 'bags',
        signo: 1,
        bolsas: 10,
        cantidad: 45,
        unidad: 'kg',
        totalKg: bags.totalKg,
        totalLb: bags.totalLb,
        totalQq: bags.totalQq,
        resumenOriginal: bags.resumenOriginal,
        createdAt: '2026-12-29T10:00:00.000Z',
      },
      {
        id: 'E-2',
        codigo: 'MP-001',
        nombre: 'Maíz Amarillo',
        tipo: 'count',
        modo: 'pallets',
        signo: 1,
        tarimas: 2,
        bolsas: 20,
        cantidad: 50,
        unidad: 'lb',
        totalKg: pallets.totalKg,
        totalLb: pallets.totalLb,
        totalQq: pallets.totalQq,
        resumenOriginal: pallets.resumenOriginal,
        createdAt: '2026-12-29T11:00:00.000Z',
      },
      {
        id: 'E-ADJ',
        codigo: 'MP-001',
        nombre: 'Maíz Amarillo',
        tipo: 'adjustment',
        modo: 'direct',
        signo: -1,
        cantidad: 2.5,
        unidad: 'qq',
        totalKg: adj.totalKg,
        totalLb: adj.totalLb,
        totalQq: adj.totalQq,
        resumenOriginal: adj.resumenOriginal,
        motivo: 'Merma por humedad',
        createdAt: '2026-12-29T12:00:00.000Z',
      },
    ],
  };

  const [row] = buildConsolidatedRows(materials, currentPeriod, prevPeriod);
  assert.equal(row.fisicoQq, 29.9207);
  assert.equal(row.ajusteQq, -2.5);
  assert.equal(row.totalFinalQq, 27.4207);
  assert.equal(row.teoricoQq, 28);
  assert.equal(row.diffTeoricoQq, -0.5793);
  assert.equal(row.mesAnteriorQq, 25);
  assert.equal(row.varMesAntQq, 2.4207);
  assert.equal(row.adjustmentCount, 1);
});

test('Inventory API: enforces admin-only RBAC, imports catalog, compares prior month, and locks closed periods', async () => {
  const opLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'op-new-password' }),
  });
  const { token: opToken } = await opLogin.json();

  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  const { token: adminToken } = await adminLogin.json();

  // Operator can READ raw-material catalog (200) for weekly inventory,
  // but remains strictly blocked (403) from mutations, monthly periods, and cuts
  assert.equal(
    (await fetch(`${baseUrl}/api/inventory/materials`, { headers: { Authorization: `Bearer ${opToken}` } })).status,
    200
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/inventory/periods/2026-12`, { headers: { Authorization: `Bearer ${opToken}` } })).status,
    403
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/inventory/cuts`, { headers: { Authorization: `Bearer ${opToken}` } })).status,
    403
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/inventory/materials/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
        body: JSON.stringify({ materials: [{ codigo: 'MP-X', nombre: 'Bloqueada', unidadBase: 'kg' }], mode: 'upsert' }),
      })
    ).status,
    403
  );

  // Admin imports catalog
  const importRes = await fetch(`${baseUrl}/api/inventory/materials/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      mode: 'upsert',
      materials: [
        { codigo: 'MP-001', nombre: 'Maíz Amarillo', unidadBase: 'kg', pesoPorBolsa: 45 },
        { codigo: 'MP-002', nombre: 'Harina de Soya', unidadBase: 'lb', pesoPorBolsa: 100 },
      ],
    }),
  });
  assert.equal(importRes.status, 200);
  const importBody = await importRes.json();
  assert.equal(importBody.createdCount, 2);
  assert.equal(importBody.materials.length, 2);

  // Save previous month (2026-11)
  const prevRes = await fetch(`${baseUrl}/api/inventory/periods/2026-11`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      month: '2026-11',
      status: 'closed',
      theoreticals: { 'MP-001': 10 },
      entries: [
        {
          id: 'E-NOV-1',
          codigo: 'MP-001',
          nombre: 'Maíz Amarillo',
          tipo: 'count',
          modo: 'bags',
          signo: 1,
          bolsas: 10,
          cantidad: 45,
          unidad: 'kg',
          totalKg: 450,
          totalLb: 992.07,
          totalQq: 9.9207,
          resumenOriginal: '10 bolsas × 45 kg',
          createdAt: '2026-11-30T15:00:00.000Z',
        },
      ],
    }),
  });
  assert.equal(prevRes.status, 200);

  // Fetch 2026-12 returns previousPeriod = 2026-11
  const pairRes = await fetch(`${baseUrl}/api/inventory/periods/2026-12`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(pairRes.status, 200);
  const pairBody = await pairRes.json();
  assert.equal(pairBody.previousPeriod?.month, '2026-11');
  assert.equal(pairBody.previousPeriod?.status, 'closed');

  // Close 2026-12
  const closeRes = await fetch(`${baseUrl}/api/inventory/periods/2026-12`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      month: '2026-12',
      status: 'closed',
      theoreticals: { 'MP-001': 12 },
      entries: [],
    }),
  });
  assert.equal(closeRes.status, 200);

  // Editing an already closed period while leaving status=closed must be rejected with 409
  const lockedRes = await fetch(`${baseUrl}/api/inventory/periods/2026-12`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      month: '2026-12',
      status: 'closed',
      theoreticals: { 'MP-001': 99 },
      entries: [],
    }),
  });
  assert.equal(lockedRes.status, 409);

  // Reopening 2026-12 succeeds
  const reopenRes = await fetch(`${baseUrl}/api/inventory/periods/2026-12`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      month: '2026-12',
      status: 'open',
      theoreticals: { 'MP-001': 12 },
      entries: [],
    }),
  });
  assert.equal(reopenRes.status, 200);
  const reopenBody = await reopenRes.json();
  assert.equal(reopenBody.period.status, 'open');
});

test('Inventory sorting: orders numeric codes naturally (6, 7, 10) and alphabetically by name with paired code', () => {
  const mats: RawMaterial[] = [
    { id: '10', codigo: '10', nombre: 'Afrecho de Trigo', unidadBase: 'kg', updatedAt: '2026-12-01T00:00:00.000Z' },
    { id: '6', codigo: '6', nombre: 'Maíz Amarillo', unidadBase: 'kg', updatedAt: '2026-12-01T00:00:00.000Z' },
    { id: '7', codigo: '7', nombre: 'Harina de Soya', unidadBase: 'lb', updatedAt: '2026-12-01T00:00:00.000Z' },
  ];
  const period: InventoryPeriod = {
    ...createEmptyPeriod('2026-12'),
    theoreticals: { '10': 5, '6': 8, '7': 12 },
  };
  const rows = buildConsolidatedRows(mats, period, null);

  assert.deepEqual(
    sortConsolidatedRows(rows, 'code_asc').map((r) => r.codigo),
    ['6', '7', '10']
  );
  assert.deepEqual(
    sortConsolidatedRows(rows, 'code_desc').map((r) => r.codigo),
    ['10', '7', '6']
  );
  assert.deepEqual(
    sortConsolidatedRows(rows, 'name_asc').map((r) => `${r.codigo}:${r.nombre}`),
    ['10:Afrecho de Trigo', '7:Harina de Soya', '6:Maíz Amarillo']
  );
  assert.deepEqual(
    sortConsolidatedRows(rows, 'name_desc').map((r) => `${r.codigo}:${r.nombre}`),
    ['6:Maíz Amarillo', '7:Harina de Soya', '10:Afrecho de Trigo']
  );
});

test('Inventory clients: keeps IDC, KIKIRIKI and FABRICA isolated when sharing code 6 and reflects edits in ALL view', () => {
  assert.equal(normalizeInventoryClient('Fábrica'), 'FABRICA');
  assert.equal(normalizeInventoryClient('Propio'), 'FABRICA');
  assert.equal(normalizeInventoryClient('EGSA'), 'FABRICA');
  assert.equal(formatInventoryClientLabel('FABRICA'), 'Fábrica');

  const mats: RawMaterial[] = [
    { id: 'IDC-6', codigo: '6', nombre: 'Maíz IDC', cliente: 'IDC', unidadBase: 'kg', updatedAt: '2026-12-01T00:00:00.000Z' },
    { id: 'KIKIRIKI-6', codigo: '6', nombre: 'Soya Kikiriki', cliente: 'KIKIRIKI', unidadBase: 'kg', updatedAt: '2026-12-01T00:00:00.000Z' },
    { id: 'FABRICA-6', codigo: '6', nombre: 'Calcio Grueso', cliente: 'FABRICA', unidadBase: 'kg', updatedAt: '2026-12-01T00:00:00.000Z' },
  ];
  const period: InventoryPeriod = {
    ...createEmptyPeriod('2026-12'),
    theoreticals: { 'IDC:6': 10, 'KIKIRIKI:6': 20, 'FABRICA:6': 50 },
    entries: [
      {
        id: 'E-IDC',
        codigo: '6',
        nombre: 'Maíz IDC',
        cliente: 'IDC',
        tipo: 'count',
        modo: 'direct',
        signo: 1,
        cantidad: 12,
        unidad: 'qq',
        totalKg: 544.3164,
        totalLb: 1200,
        totalQq: 12,
        resumenOriginal: '12 qq',
        createdAt: '2026-12-29T10:00:00.000Z',
      },
      {
        id: 'E-KIK',
        codigo: '6',
        nombre: 'Soya Kikiriki',
        cliente: 'KIKIRIKI',
        tipo: 'count',
        modo: 'direct',
        signo: 1,
        cantidad: 18,
        unidad: 'qq',
        totalKg: 816.4746,
        totalLb: 1800,
        totalQq: 18,
        resumenOriginal: '18 qq',
        createdAt: '2026-12-29T10:05:00.000Z',
      },
      {
        id: 'E-FAB',
        codigo: '6',
        nombre: 'Calcio Grueso',
        cliente: 'FABRICA',
        tipo: 'count',
        modo: 'direct',
        signo: 1,
        cantidad: 45,
        unidad: 'qq',
        totalKg: 2041.1866,
        totalLb: 4500,
        totalQq: 45,
        resumenOriginal: '45 qq',
        createdAt: '2026-12-29T10:10:00.000Z',
      },
    ],
  };

  const idcRows = buildConsolidatedRows(mats, period, null, 'IDC');
  assert.equal(idcRows.length, 1);
  assert.equal(idcRows[0].cliente, 'IDC');
  assert.equal(idcRows[0].totalFinalQq, 12);
  assert.equal(idcRows[0].diffTeoricoQq, 2);

  const kikRows = buildConsolidatedRows(mats, period, null, 'KIKIRIKI');
  assert.equal(kikRows.length, 1);
  assert.equal(kikRows[0].cliente, 'KIKIRIKI');
  assert.equal(kikRows[0].totalFinalQq, 18);
  assert.equal(kikRows[0].diffTeoricoQq, -2);

  const fabRows = buildConsolidatedRows(mats, period, null, 'FABRICA');
  assert.equal(fabRows.length, 1);
  assert.equal(fabRows[0].cliente, 'FABRICA');
  assert.equal(fabRows[0].totalFinalQq, 45);
  assert.equal(fabRows[0].diffTeoricoQq, -5);

  const allRows = buildConsolidatedRows(mats, period, null, 'ALL');
  assert.equal(allRows.length, 3);
  assert.equal(allRows.reduce((s, r) => s + r.totalFinalQq, 0), 75);
});

test('Excel import helper: preserves all 10 rows when file starts at E7:F16 without headers', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.sheet_add_aoa(
    ws,
    [
      [63, 'AVICAL PREMIX IDC'],
      [69, 'FLORFENICOL PREMIX IDC'],
      [75, 'GUANAMINO IDC'],
      [76, 'MEATFREE IDC'],
      [77, 'ECOBIOL IDC'],
      [79, 'NUCLEO POSTURA IDC'],
      [81, 'NUCLEO POLLO ENGORDE FINAL IDC'],
      [80, 'NUCLEO POLLO CRECIMIENTO IDC'],
      [300, 'NUCLEO CRECIMIENTO POLLO (GOLD) IDC'],
      [301, 'NUCLEO FINAL POLLO IDC'],
    ],
    { origin: 'E7' }
  );
  XLSX.utils.book_append_sheet(wb, ws, 'IDC');

  const sheet = extractSheetMatrix(wb);
  assert.ok(sheet);
  assert.equal(detectHasHeaderRow(sheet.matrix), false);
  const { headers, rows } = buildSheetRecords(sheet, false);
  assert.deepEqual(headers, ['Columna E', 'Columna F']);
  assert.equal(rows.length, 10);
  assert.equal(rows[0]['Columna E'], 63);
  assert.equal(rows[0]['Columna F'], 'AVICAL PREMIX IDC');
  assert.equal(rows[9]['Columna E'], 301);

  // Also detects real header rows properly
  const wbWithHeader = XLSX.utils.book_new();
  const wsWithHeader = XLSX.utils.aoa_to_sheet([
    ['Codigo', 'Nombre'],
    [63, 'AVICAL PREMIX IDC'],
  ]);
  XLSX.utils.book_append_sheet(wbWithHeader, wsWithHeader, 'IDC');
  const headerSheet = extractSheetMatrix(wbWithHeader);
  assert.ok(headerSheet);
  assert.equal(detectHasHeaderRow(headerSheet.matrix), true);
  const builtWithHeader = buildSheetRecords(headerSheet, true);
  assert.equal(builtWithHeader.rows.length, 1);
  assert.equal(builtWithHeader.rows[0].Codigo, 63);
});

test('Inventory formatting & customizable PDF: uses dot decimals, comma thousands, and builds filtered PDFs', () => {
  assert.equal(formatQq(100.5), '100.50');
  assert.equal(formatQq(1500.5), '1,500.50');

  const legacyEntry = {
    id: 'ADJ-LEGACY',
    codigo: '18173',
    nombre: 'ENROFLOXACINA 98%',
    cliente: 'FABRICA' as const,
    tipo: 'adjustment' as const,
    modo: 'direct' as const,
    signo: -1 as const,
    cantidad: 90.45,
    unidad: 'lb' as const,
    totalKg: -41.0278,
    totalLb: -90.45,
    totalQq: -0.9045,
    resumenOriginal: '-90,45 lb',
    motivo: 'Corrección de conteo',
    createdAt: '2026-12-29T20:01:00.000Z',
  };
  assert.equal(formatEntryOriginal(legacyEntry), '-90.45 lb');

  const mats: RawMaterial[] = [
    {
      id: 'FABRICA-18173',
      codigo: '18173',
      nombre: 'ENROFLOXACINA 98%',
      cliente: 'FABRICA',
      unidadBase: 'lb',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'IDC-6',
      codigo: '6',
      nombre: 'MAIZ IDC',
      cliente: 'IDC',
      unidadBase: 'kg',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];
  const period: InventoryPeriod = {
    ...createEmptyPeriod('2026-12'),
    entries: [legacyEntry],
  };

  const rows = buildConsolidatedRows(mats, period, null, 'FABRICA');
  const filtered = filterAndSortInventoryRows(rows, { tableFilter: 'with_adjustments', sortBy: 'name_asc' });
  assert.equal(filtered.length, 1);

  const doc = buildInventoryPdfDoc(period, filtered, {
    scope: 'FABRICA',
    includeKpis: true,
    includeTable: true,
    includeClientColumn: true,
    includeTheoreticalColumns: false,
    includePrevMonthColumns: false,
    includeAdjustments: true,
    includeEntriesDetail: true,
    includeSignatures: true,
    reportTitle: 'Cierre de Prueba Fábrica',
    authorName: 'Auditoría',
  });
  const pdfBytes = doc.output('arraybuffer');
  assert.ok(pdfBytes.byteLength > 1000);
});

test('Weekly inventory & Cuts: computes difference location, flags unregistered operator materials, and enforces RBAC', async () => {
  assert.match(getIsoWeekKey(new Date('2026-12-29T12:00:00Z')), /^\d{4}-W\d{2}$/);

  const sobrante = computeCutRow({
    id: 'R1',
    codigo: '10',
    nombre: 'Maíz',
    fisicoCantidad: 120,
    fisicoUnidad: 'qq',
    teoricoCantidad: 100,
    teoricoUnidad: 'qq',
  });
  assert.equal(sobrante.diferenciaQq, 20);
  assert.equal(sobrante.ubicacionDiferencia, 'fisico');

  const faltante = computeCutRow({
    id: 'R2',
    codigo: '11',
    nombre: 'Soya',
    fisicoCantidad: 1000,
    fisicoUnidad: 'lb',
    teoricoCantidad: 12,
    teoricoUnidad: 'qq',
  });
  assert.equal(faltante.diferenciaQq, -2);
  assert.equal(faltante.ubicacionDiferencia, 'teorico');

  const cuadrado = computeCutRow({
    id: 'R3',
    codigo: '12',
    nombre: 'Sal',
    fisicoCantidad: 5,
    fisicoUnidad: 'qq',
    teoricoCantidad: 500,
    teoricoUnidad: 'lb',
  });
  assert.equal(cuadrado.diferenciaQq, 0);
  assert.equal(cuadrado.ubicacionDiferencia, 'cuadrado');

  const opLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'op-new-password' }),
  });
  const { token: opToken } = await opLogin.json();

  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  const { token: adminToken } = await adminLogin.json();

  // Operator reports a new unregistered raw material in weekly inventory
  const createRes = await fetch(`${baseUrl}/api/inventory/weekly`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
    body: JSON.stringify({
      weekKey: '2026-W53',
      codigo: 'SIN-CODIGO',
      nombre: 'Harina Nueva Operativo',
      pendienteCatalogo: true,
      modo: 'bags',
      bolsas: 10,
      cantidad: 45,
      unidad: 'kg',
      totalKg: 450,
      totalLb: 992.07,
      totalQq: 9.9207,
      resumenOriginal: '10 bolsas × 45 kg',
    }),
  });
  assert.equal(createRes.status, 201);
  const { entry } = await createRes.json();
  assert.equal(entry.pendienteCatalogo, true);
  assert.equal(entry.creadoPorRol, 'operator');

  // Operator cannot assign catalog code (admin only)
  assert.equal(
    (
      await fetch(`${baseUrl}/api/inventory/weekly/${entry.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
        body: JSON.stringify({ codigo: '999', pendienteCatalogo: false }),
      })
    ).status,
    403
  );

  // Admin assigns it to catalog
  const assignRes = await fetch(`${baseUrl}/api/inventory/weekly/${entry.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      codigo: '999',
      nombre: 'Harina Nueva Oficial',
      cliente: 'FABRICA',
      pendienteCatalogo: false,
    }),
  });
  assert.equal(assignRes.status, 200);
  const assignedBody = await assignRes.json();
  assert.equal(assignedBody.entry.pendienteCatalogo, false);
  assert.equal(assignedBody.entry.codigo, '999');
  assert.equal(assignedBody.entry.cliente, 'FABRICA');

  // Operator blocked from creating/reading cuts
  assert.equal(
    (
      await fetch(`${baseUrl}/api/inventory/cuts/CUT-TEST-1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
        body: JSON.stringify({ titulo: 'Corte Op', fecha: '2026-12-29', scope: 'ALL', rows: [] }),
      })
    ).status,
    403
  );

  // Admin saves, reads, and deletes a cut
  const cutPut = await fetch(`${baseUrl}/api/inventory/cuts/CUT-TEST-1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      titulo: 'Corte Fin de Año',
      fecha: '2026-12-29',
      scope: 'ALL',
      origen: 'manual',
      rows: [sobrante, faltante, cuadrado],
    }),
  });
  assert.equal(cutPut.status, 200);

  const cutGet = await fetch(`${baseUrl}/api/inventory/cuts`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(cutGet.status, 200);
  const cutList = await cutGet.json();
  assert.equal(cutList.cuts.length, 1);
  assert.equal(cutList.cuts[0].rows.length, 3);

  const cutDel = await fetch(`${baseUrl}/api/inventory/cuts/CUT-TEST-1`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(cutDel.status, 200);
});

test('Weekly periods: getPreviousWeekKey year rollover, weekly PDF, admin RBAC, and closed-week lock', async () => {
  assert.equal(getPreviousWeekKey('2026-W53'), '2026-W52');
  assert.equal(getPreviousWeekKey('2027-W01'), '2026-W53');
  assert.equal(getPreviousWeekKey('2026-W01'), '2025-W52');

  const pdfDoc = buildInventoryPdfDoc(
    {
      month: '2026-W53',
      status: 'open',
      entries: [
        {
          id: 'W-1',
          codigo: '6',
          nombre: 'Maíz Amarillo',
          cliente: 'IDC',
          tipo: 'count',
          modo: 'bags',
          signo: 1,
          bolsas: 10,
          cantidad: 45,
          unidad: 'kg',
          totalKg: 450,
          totalLb: 992.07,
          totalQq: 9.9207,
          resumenOriginal: '10 bolsas × 45 kg',
          createdAt: '2026-12-30T10:00:00.000Z',
        },
      ],
      theoreticals: { 'IDC:6': 10 },
      updatedAt: '2026-12-30T10:00:00.000Z',
    },
    [],
    { scope: 'IDC' }
  );
  assert.ok(pdfDoc.output('arraybuffer').byteLength > 1000);

  const opLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'operator', password: 'op-new-password' }),
  });
  const { token: opToken } = await opLogin.json();

  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin', password: 'admin-master-pass' }),
  });
  const { token: adminToken } = await adminLogin.json();

  // Operator blocked from weekly periods
  assert.equal(
    (
      await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W53`, {
        headers: { Authorization: `Bearer ${opToken}` },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W53`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
        body: JSON.stringify({ status: 'open', entries: [], theoreticals: {} }),
      })
    ).status,
    403
  );

  // Invalid week format rejected
  assert.equal(
    (
      await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-12`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).status,
    400
  );

  // Admin saves previous week and current week
  const prevPut = await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W52`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      status: 'open',
      entries: [
        {
          id: 'WADJ-PREV',
          codigo: '6',
          nombre: 'Maíz Amarillo',
          cliente: 'IDC',
          tipo: 'excel',
          modo: 'direct',
          signo: 1,
          cantidad: 500,
          unidad: 'lb',
          totalKg: 226.7985,
          totalLb: 500,
          totalQq: 5,
          resumenOriginal: '500 lb',
          createdAt: '2026-12-23T10:00:00.000Z',
        },
      ],
      theoreticals: {},
    }),
  });
  assert.equal(prevPut.status, 200);

  const curGet = await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W53`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(curGet.status, 200);
  const curBody = await curGet.json();
  assert.equal(curBody.period.weekKey, '2026-W53');
  assert.equal(curBody.previousPeriod.weekKey, '2026-W52');

  // Admin closes week
  const closeRes = await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W53`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      status: 'closed',
      entries: [],
      theoreticals: { 'IDC:6': 12.5 },
      closedAt: new Date().toISOString(),
    }),
  });
  assert.equal(closeRes.status, 200);

  // Editing while closed returns 409
  const lockedRes = await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W53`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      status: 'closed',
      entries: [],
      theoreticals: { 'IDC:6': 99 },
    }),
  });
  assert.equal(lockedRes.status, 409);

  // Reopening works
  const reopenRes = await fetch(`${baseUrl}/api/inventory/weekly-periods/2026-W53`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      status: 'open',
      entries: [],
      theoreticals: { 'IDC:6': 12.5 },
      reopenedAt: new Date().toISOString(),
    }),
  });
  assert.equal(reopenRes.status, 200);
  assert.equal((await reopenRes.json()).period.status, 'open');
});



