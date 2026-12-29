import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { AlertCircle, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  InventoryClient,
  InventoryEntry,
  RawMaterial,
  WeightUnit,
  buildInventoryKey,
  computeEntryMeasurement,
  formatQq,
  normalizeInventoryClient,
} from '../types/rawMaterialInventory';
import { downloadCountsTemplateExcel } from '../utils/inventoryExport';
import {
  ExcelSheetMatrix,
  buildSheetRecords,
  detectHasHeaderRow,
  extractSheetMatrix,
} from '../utils/excelSheet';

interface InventoryCountsImportModalProps {
  open: boolean;
  materials: RawMaterial[];
  activeClient?: InventoryClient;
  onClose: () => void;
  onConfirmImport: (
    entries: InventoryEntry[],
    theoreticalUpdates: Record<string, number>
  ) => Promise<void>;
}

function guessColumn(headers: string[], patterns: RegExp[]): string {
  for (const pat of patterns) {
    const found = headers.find((h) => pat.test(h.trim()));
    if (found) return found;
  }
  return '';
}

function normalizeUnit(val: unknown): WeightUnit {
  const s = String(val ?? '')
    .trim()
    .toLowerCase();
  if (s === 'lb' || s === 'lbs' || s.includes('libra')) return 'lb';
  if (s === 'qq' || s.includes('quintal')) return 'qq';
  return 'kg';
}

function parseNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export const InventoryCountsImportModal: React.FC<InventoryCountsImportModalProps> = ({
  open,
  materials,
  activeClient,
  onClose,
  onConfirmImport,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [sheetMatrix, setSheetMatrix] = useState<ExcelSheetMatrix | null>(null);
  const [hasHeaderRow, setHasHeaderRow] = useState(true);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);

  const [colCodigo, setColCodigo] = useState('');
  const [colNombre, setColNombre] = useState('');
  const [colCliente, setColCliente] = useState('');
  const [colTarimas, setColTarimas] = useState('');
  const [colBolsas, setColBolsas] = useState('');
  const [colPeso, setColPeso] = useState('');
  const [colUnidad, setColUnidad] = useState('');
  const [colTeorico, setColTeorico] = useState('');
  const [colNotas, setColNotas] = useState('');

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const materialsByKey = useMemo(() => {
    const map = new Map<string, RawMaterial>();
    for (const m of materials) {
      map.set(buildInventoryKey(m.codigo, m.cliente), m);
    }
    return map;
  }, [materials]);

  const applySheetMapping = (sheet: ExcelSheetMatrix, useHeader: boolean) => {
    const built = buildSheetRecords(sheet, useHeader);
    setHasHeaderRow(useHeader);
    setHeaders(built.headers);
    setRawRows(built.rows);
    setColCodigo(
      guessColumn(built.headers, [/cod/i, /sku/i, /id/i, /clave/i]) || built.headers[0] || ''
    );
    setColNombre(guessColumn(built.headers, [/nombre/i, /desc/i, /materia/i]));
    setColCliente(guessColumn(built.headers, [/cliente/i, /client/i, /empresa/i]));
    setColTarimas(guessColumn(built.headers, [/tarima/i, /pallet/i]));
    setColBolsas(guessColumn(built.headers, [/bolsa/i, /saco/i, /cant/i]));
    setColPeso(guessColumn(built.headers, [/peso/i, /total/i, /valor/i, /fisico/i]));
    setColUnidad(guessColumn(built.headers, [/unidad/i, /unit/i, /uom/i]));
    setColTeorico(guessColumn(built.headers, [/teor/i, /sistema/i, /saldo/i]));
    setColNotas(guessColumn(built.headers, [/nota/i, /obs/i, /motivo/i, /coment/i]));
  };

  const handleFile = async (file: File) => {
    setError('');
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = extractSheetMatrix(wb);
      if (!sheet) {
        setError('La hoja de Excel está vacía.');
        return;
      }
      const detectedHeader = detectHasHeaderRow(sheet.matrix);
      setFileName(file.name);
      setSheetMatrix(sheet);
      applySheetMapping(sheet, detectedHeader);
    } catch {
      setError('No se pudo leer el archivo Excel. Verifique que sea .xlsx, .xls o .csv válido.');
    }
  };

  const parsed = useMemo(() => {
    const entries: InventoryEntry[] = [];
    const theoreticalUpdates: Record<string, number> = {};
    const nowIso = new Date().toISOString();
    if (!colCodigo) return { entries, theoreticalUpdates };

    rawRows.forEach((row, idx) => {
      const rawCode = String(row[colCodigo] ?? '').trim().slice(0, 40);
      if (!rawCode) return;
      const codeKey = rawCode.toUpperCase();
      const rowClient = activeClient ?? (colCliente ? normalizeInventoryClient(row[colCliente]) : undefined);
      const lookupKey = buildInventoryKey(codeKey, rowClient);
      const mat =
        materialsByKey.get(lookupKey) ??
        (!rowClient ? materials.find((m) => m.codigo.trim().toUpperCase() === codeKey) : undefined);
      const cliente = mat?.cliente ?? rowClient;
      const finalKey = buildInventoryKey(mat?.codigo || rawCode, cliente);
      const codigo = mat?.codigo || rawCode;
      const nombre = mat?.nombre || (colNombre ? String(row[colNombre] ?? '').trim() : '') || codigo;

      if (colTeorico) {
        const theoRaw = row[colTeorico];
        if (theoRaw !== '' && theoRaw !== null && theoRaw !== undefined) {
          const theoNum = parseNum(theoRaw);
          if (theoNum >= 0) {
            theoreticalUpdates[finalKey] = theoNum;
          }
        }
      }

      if (!colPeso) return;
      const peso = parseNum(row[colPeso]);
      if (peso <= 0) return;

      const tarimas = colTarimas ? parseNum(row[colTarimas]) : 0;
      const bolsas = colBolsas ? parseNum(row[colBolsas]) : 0;
      const unidad = colUnidad ? normalizeUnit(row[colUnidad]) : mat?.unidadBase || 'kg';

      const modo = tarimas > 0 && bolsas > 0 ? 'pallets' : bolsas > 0 ? 'bags' : 'direct';
      const calc = computeEntryMeasurement({
        modo,
        cantidad: peso,
        bolsas: bolsas > 0 ? bolsas : undefined,
        tarimas: tarimas > 0 ? tarimas : undefined,
        unidad,
        signo: 1,
      });

      const motivo = colNotas ? String(row[colNotas] ?? '').trim().slice(0, 240) : '';
      entries.push({
        id: `XLS-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
        codigo,
        nombre,
        ...(cliente ? { cliente } : {}),
        tipo: 'excel',
        modo,
        signo: 1,
        ...(tarimas > 0 ? { tarimas } : {}),
        ...(bolsas > 0 ? { bolsas } : {}),
        cantidad: peso,
        unidad,
        totalKg: calc.totalKg,
        totalLb: calc.totalLb,
        totalQq: calc.totalQq,
        resumenOriginal: calc.resumenOriginal,
        ...(motivo ? { motivo } : {}),
        createdAt: nowIso,
      });
    });

    return { entries, theoreticalUpdates };
  }, [
    rawRows,
    colCodigo,
    colNombre,
    colTarimas,
    colBolsas,
    colPeso,
    colUnidad,
    colTeorico,
    colNotas,
    colCliente,
    activeClient,
    materials,
    materialsByKey,
  ]);

  if (!open) return null;

  const theoCount = Object.keys(parsed.theoreticalUpdates).length;

  const handleConfirm = async () => {
    if (parsed.entries.length === 0 && theoCount === 0) {
      setError('No se encontraron conteos ni saldos teóricos válidos para importar.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirmImport(parsed.entries, parsed.theoreticalUpdates);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al importar conteos.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-counts-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xl dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1F2937]">
          <div>
            <h2
              id="import-counts-title"
              className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              Importar Conteos y Saldos Teóricos desde Excel
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Convierte automáticamente lb y kg a quintales (factor 2.2046) y carga teóricos opcionales
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = '';
            }}
          />

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-6 py-6 text-center dark:border-[#334155] dark:bg-[#0B1120]"
          >
            {fileName ? (
              <>
                <FileSpreadsheet className="h-7 w-7 text-[#22C55E]" />
                <p className="mt-2 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  {fileName}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {parsed.entries.length} conteo(s) · {theoCount} saldo(s) teórico(s) detectados
                </p>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="mt-3 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
                >
                  Cambiar archivo
                </button>
              </>
            ) : (
              <>
                <Upload className="h-7 w-7 text-[#64748B] dark:text-[#94A3B8]" />
                <p className="mt-2 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  Sube tu hoja Excel de conteo físico del mes
                </p>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Columnas sugeridas: Codigo, Bolsas, Peso, Unidad, Teorico_QQ, Notas
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                  >
                    Seleccionar Excel
                  </button>
                  <button
                    type="button"
                    onClick={downloadCountsTemplateExcel}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Descargar plantilla</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {headers.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-xs dark:border-[#1F2937] dark:bg-[#0B1120]">
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                  <input
                    type="checkbox"
                    checked={hasHeaderRow}
                    onChange={(e) => {
                      if (sheetMatrix) applySheetMapping(sheetMatrix, e.target.checked);
                    }}
                    className="h-3.5 w-3.5 rounded accent-[#2563EB]"
                  />
                  <span>La primera fila contiene encabezados (títulos de columna)</span>
                </label>
                {!hasHeaderRow && (
                  <span className="text-[11px] font-medium text-[#15803D] dark:text-[#4ADE80]">
                    Incluyendo la primera fila como conteo
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: 'Código *', value: colCodigo, setter: setColCodigo, optional: false },
                  { label: 'Nombre (si falta en cat.)', value: colNombre, setter: setColNombre, optional: true },
                  { label: 'Tarimas (opc.)', value: colTarimas, setter: setColTarimas, optional: true },
                  { label: 'Bolsas (opc.)', value: colBolsas, setter: setColBolsas, optional: true },
                  { label: 'Peso / Cantidad', value: colPeso, setter: setColPeso, optional: true },
                  { label: 'Unidad (lb/kg/qq)', value: colUnidad, setter: setColUnidad, optional: true },
                  { label: 'Teórico (qq)', value: colTeorico, setter: setColTeorico, optional: true },
                  { label: 'Notas (opc.)', value: colNotas, setter: setColNotas, optional: true },
                ].map((col) => (
                  <div key={col.label}>
                    <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      {col.label}
                    </label>
                    <select
                      value={col.value}
                      onChange={(e) => col.setter(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                    >
                      {col.optional && <option value="">— No usar —</option>}
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {parsed.entries.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                    Vista previa de conteos convertidos ({Math.min(6, parsed.entries.length)} de{' '}
                    {parsed.entries.length})
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] dark:border-[#1F2937]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                          <th className="px-3 py-2">Código</th>
                          <th className="px-3 py-2">Materia Prima</th>
                          <th className="px-3 py-2">Original</th>
                          <th className="px-3 py-2 text-right">Quintales (qq)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                        {parsed.entries.slice(0, 6).map((item) => (
                          <tr key={item.id}>
                            <td className="px-3 py-2 font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                              {item.codigo}
                            </td>
                            <td className="px-3 py-2 text-[#0F172A] dark:text-[#E2E8F0]">
                              {item.nombre}
                            </td>
                            <td className="px-3 py-2 font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {item.resumenOriginal}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                              {formatQq(item.totalQq)} qq
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3.5 dark:border-[#1F2937]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy || (parsed.entries.length === 0 && theoCount === 0)}
            className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-40 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
          >
            {busy
              ? 'Importando...'
              : `Importar (${parsed.entries.length} conteos · ${theoCount} teóricos)`}
          </button>
        </div>
      </div>
    </div>
  );
};
