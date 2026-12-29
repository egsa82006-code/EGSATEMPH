import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { AlertCircle, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  INVENTORY_CLIENTS,
  InventoryClient,
  WeightUnit,
  formatInventoryClientLabel,
  normalizeInventoryClient,
} from '../types/rawMaterialInventory';
import { downloadCatalogTemplateExcel } from '../utils/inventoryExport';
import {
  ExcelSheetMatrix,
  buildSheetRecords,
  detectHasHeaderRow,
  extractSheetMatrix,
} from '../utils/excelSheet';

export interface ParsedMaterialImportRow {
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  unidadBase: WeightUnit;
  pesoPorBolsa?: number;
  categoria?: string;
}

interface InventoryCatalogImportModalProps {
  open: boolean;
  fixedClient?: InventoryClient;
  defaultClient?: InventoryClient;
  onClose: () => void;
  onConfirmImport: (
    materials: ParsedMaterialImportRow[],
    mode: 'upsert' | 'skip_existing'
  ) => Promise<{ createdCount: number; updatedCount: number; skippedCount: number }>;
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

export const InventoryCatalogImportModal: React.FC<InventoryCatalogImportModalProps> = ({
  open,
  fixedClient,
  defaultClient = 'FABRICA',
  onClose,
  onConfirmImport,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [sheetMatrix, setSheetMatrix] = useState<ExcelSheetMatrix | null>(null);
  const [hasHeaderRow, setHasHeaderRow] = useState(true);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);

  const [selectedClient, setSelectedClient] = useState<InventoryClient>(
    fixedClient ?? defaultClient
  );
  const [colCodigo, setColCodigo] = useState('');
  const [colNombre, setColNombre] = useState('');
  const [colCliente, setColCliente] = useState('');
  const [colUnidad, setColUnidad] = useState('');
  const [colPesoBolsa, setColPesoBolsa] = useState('');
  const [colCategoria, setColCategoria] = useState('');
  const [mode, setMode] = useState<'upsert' | 'skip_existing'>('upsert');

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const effectiveClient = fixedClient ?? selectedClient;

  const applySheetMapping = (sheet: ExcelSheetMatrix, useHeader: boolean) => {
    const built = buildSheetRecords(sheet, useHeader);
    setHasHeaderRow(useHeader);
    setHeaders(built.headers);
    setRawRows(built.rows);
    setColCodigo(
      guessColumn(built.headers, [/cod/i, /sku/i, /id/i, /clave/i]) || built.headers[0] || ''
    );
    setColNombre(
      guessColumn(built.headers, [/nombre/i, /desc/i, /materia/i, /producto/i, /articulo/i]) ||
        built.headers[1] ||
        ''
    );
    setColCliente(guessColumn(built.headers, [/cliente/i, /client/i, /empresa/i, /dueno/i]));
    setColUnidad(guessColumn(built.headers, [/unidad/i, /unit/i, /uom/i, /medida/i]));
    setColPesoBolsa(guessColumn(built.headers, [/peso/i, /bolsa/i, /saco/i, /presenta/i]));
    setColCategoria(guessColumn(built.headers, [/cat/i, /tipo/i, /grupo/i, /familia/i]));
  };

  const handleFile = async (file: File) => {
    setError('');
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = extractSheetMatrix(wb);
      if (!sheet) {
        setError('La primera hoja del archivo Excel está vacía.');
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

  const parsedRows = useMemo<ParsedMaterialImportRow[]>(() => {
    if (!colCodigo || !colNombre) return [];
    const seen = new Set<string>();
    const list: ParsedMaterialImportRow[] = [];
    for (const row of rawRows) {
      const codigo = String(row[colCodigo] ?? '').trim().slice(0, 40);
      const nombre = String(row[colNombre] ?? '').trim().slice(0, 120);
      if (!codigo || !nombre) continue;
      const rowClient = fixedClient
        ? fixedClient
        : (colCliente ? normalizeInventoryClient(row[colCliente]) : undefined) ?? effectiveClient;
      const key = `${rowClient}:${codigo.toUpperCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const unidadBase = colUnidad ? normalizeUnit(row[colUnidad]) : 'kg';
      const item: ParsedMaterialImportRow = {
        codigo,
        nombre,
        cliente: rowClient,
        unidadBase,
      };

      if (colPesoBolsa) {
        const rawWeight = String(row[colPesoBolsa] ?? '').replace(',', '.');
        const num = Number.parseFloat(rawWeight);
        if (Number.isFinite(num) && num > 0 && num <= 100000) {
          item.pesoPorBolsa = num;
        }
      }
      if (colCategoria) {
        const cat = String(row[colCategoria] ?? '').trim().slice(0, 60);
        if (cat) item.categoria = cat;
      }
      list.push(item);
    }
    return list;
  }, [rawRows, colCodigo, colNombre, colCliente, colUnidad, colPesoBolsa, colCategoria, fixedClient, effectiveClient]);

  if (!open) return null;

  const handleConfirm = async () => {
    if (parsedRows.length === 0) {
      setError('No se detectaron filas válidas con código y nombre.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirmImport(parsedRows, mode);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo importar el catálogo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-catalog-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xl dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1F2937]">
          <div>
            <h2
              id="import-catalog-title"
              className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {fixedClient
                ? `Importar Catálogo — ${formatInventoryClientLabel(fixedClient)}`
                : 'Importar Catálogo desde Excel'}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Carga las materias primas y sus códigos desde un archivo .xlsx, .xls o .csv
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
          {!fixedClient && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 dark:border-[#1F2937] dark:bg-[#0B1120]">
              <span className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Destino (si el Excel no trae columna Cliente):
              </span>
              <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 dark:border-[#1F2937] dark:bg-[#111827]">
                {INVENTORY_CLIENTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSelectedClient(c)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                      selectedClient === c
                        ? c === 'FABRICA'
                          ? 'bg-[#0F766E] text-white dark:bg-[#14B8A6] dark:text-[#042F2E]'
                          : 'bg-[#2563EB] text-white dark:bg-[#3B82F6]'
                        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {formatInventoryClientLabel(c)}
                  </button>
                ))}
              </div>
            </div>
          )}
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
            className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-6 py-7 text-center dark:border-[#334155] dark:bg-[#0B1120]"
          >
            {fileName ? (
              <>
                <FileSpreadsheet className="h-8 w-8 text-[#22C55E]" />
                <p className="mt-2 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  {fileName}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {rawRows.length} fila(s) detectadas · {parsedRows.length} materia(s) prima(s) válida(s)
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
                  >
                    Cambiar archivo
                  </button>
                </div>
              </>
            ) : (
              <>
                <Upload className="h-8 w-8 text-[#64748B] dark:text-[#94A3B8]" />
                <p className="mt-2 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  Arrastra tu archivo Excel aquí o selecciónalo
                </p>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Columnas recomendadas: Codigo, Nombre, Unidad_Base, Peso_Bolsa, Categoria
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
                    onClick={downloadCatalogTemplateExcel}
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
                    Incluyendo la primera fila como materia prima
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                {[
                  { label: 'Columna Código *', value: colCodigo, setter: setColCodigo, optional: false },
                  { label: 'Columna Nombre *', value: colNombre, setter: setColNombre, optional: false },
                  ...(!fixedClient
                    ? [{ label: 'Columna Cliente', value: colCliente, setter: setColCliente, optional: true }]
                    : []),
                  { label: 'Unidad Base', value: colUnidad, setter: setColUnidad, optional: true },
                  { label: 'Peso por Bolsa', value: colPesoBolsa, setter: setColPesoBolsa, optional: true },
                  { label: 'Categoría', value: colCategoria, setter: setColCategoria, optional: true },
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

              <div>
                <div className="mb-2 text-xs font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                  Vista previa ({Math.min(100, parsedRows.length)} de {parsedRows.length})
                </div>
                <div className="max-h-56 overflow-auto rounded-lg border border-[#E2E8F0] dark:border-[#1F2937]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0">
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                        <th className="px-3 py-2">Cliente</th>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Materia Prima</th>
                        <th className="px-3 py-2">Categoría</th>
                        <th className="px-3 py-2">Unidad</th>
                        <th className="px-3 py-2 text-right">Peso ref.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                      {parsedRows.slice(0, 100).map((item) => (
                        <tr key={`${item.cliente || 'GEN'}-${item.codigo}`}>
                          <td
                            className={`px-3 py-2 font-mono font-semibold ${
                              item.cliente === 'FABRICA'
                                ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                                : 'text-[#2563EB] dark:text-[#60A5FA]'
                            }`}
                          >
                            {item.cliente ? formatInventoryClientLabel(item.cliente) : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {item.codigo}
                          </td>
                          <td className="px-3 py-2 text-[#0F172A] dark:text-[#E2E8F0]">{item.nombre}</td>
                          <td className="px-3 py-2 text-[#64748B] dark:text-[#94A3B8]">
                            {item.categoria || '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-[#64748B] dark:text-[#94A3B8]">
                            {item.unidadBase}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                            {item.pesoPorBolsa ? `${item.pesoPorBolsa} ${item.unidadBase}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-5 py-3.5 dark:border-[#1F2937]">
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="catalog-import-mode"
                checked={mode === 'upsert'}
                onChange={() => setMode('upsert')}
                className="accent-[#2563EB]"
              />
              <span>Actualizar existentes y agregar nuevos</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="catalog-import-mode"
                checked={mode === 'skip_existing'}
                onChange={() => setMode('skip_existing')}
                className="accent-[#2563EB]"
              />
              <span>Solo agregar nuevos</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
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
              disabled={busy || parsedRows.length === 0}
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-40 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              {busy ? 'Importando...' : `Importar ${parsedRows.length} materia(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
