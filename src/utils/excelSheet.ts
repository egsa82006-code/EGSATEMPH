import * as XLSX from 'xlsx';

export interface ExcelSheetMatrix {
  sheetName: string;
  matrix: unknown[][];
  colLabels: string[];
}

const HEADER_KEYWORD_RE =
  /^(cod|código|codigo|sku|id|clave|nombre|desc|descripción|descripcion|materia|producto|articulo|artículo|unidad|unit|uom|medida|peso|bolsa|saco|presenta|cat|categoría|categoria|tipo|grupo|familia|cliente|client|empresa|dueno|dueño|tarima|pallet|cant|cantidad|total|valor|fisico|físico|teor|teórico|teorico|sistema|saldo|nota|notas|obs|motivo|coment)/i;

function isCellNonEmpty(val: unknown): boolean {
  return val !== null && val !== undefined && String(val).trim() !== '';
}

function isNumericLike(val: unknown): boolean {
  if (typeof val === 'number') return Number.isFinite(val);
  const s = String(val ?? '').trim();
  return s !== '' && /^-?\d+(?:[.,]\d+)?$/.test(s);
}

/**
 * Extracts a clean 2D matrix from the first non-empty worksheet, trimming
 * leading/trailing empty rows and empty columns while preserving original Excel column letters.
 */
export function extractSheetMatrix(wb: XLSX.WorkBook): ExcelSheetMatrix | null {
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return null;
  const ws = wb.Sheets[firstSheet];
  if (!ws || !ws['!ref']) return null;

  const range = XLSX.utils.decode_range(ws['!ref']);
  const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (raw.length === 0) return null;

  let maxCols = 0;
  for (const row of raw) {
    if (Array.isArray(row) && row.length > maxCols) maxCols = row.length;
  }

  // Keep only column indices that have at least one non-empty cell
  const activeColIndices: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    if (raw.some((row) => isCellNonEmpty(row[c]))) {
      activeColIndices.push(c);
    }
  }
  if (activeColIndices.length === 0) return null;

  const matrix = raw
    .map((row) => activeColIndices.map((c) => row[c] ?? ''))
    .filter((row) => row.some(isCellNonEmpty));

  if (matrix.length === 0) return null;

  const colLabels = activeColIndices.map((c) => {
    const absCol = range.s.c + c;
    return `Columna ${XLSX.utils.encode_col(absCol)}`;
  });

  return { sheetName: firstSheet, matrix, colLabels };
}

/**
 * Smart detection: returns false when the first row looks like actual data
 * (e.g. "63 | AVICAL PREMIX IDC") instead of column headers (e.g. "Codigo | Nombre").
 */
export function detectHasHeaderRow(matrix: unknown[][]): boolean {
  if (matrix.length === 0) return false;
  const firstRow = matrix[0].map((v) => String(v ?? '').trim()).filter(Boolean);
  if (firstRow.length === 0) return false;

  // If the first non-empty cell is a pure number (like material code 63), it's a data row.
  if (isNumericLike(firstRow[0])) return false;

  // Only treat as header if at least one cell matches a known column keyword.
  return firstRow.some((cell) => HEADER_KEYWORD_RE.test(cell));
}

export function buildSheetRecords(
  sheet: ExcelSheetMatrix,
  hasHeader: boolean
): { headers: string[]; rows: Array<Record<string, unknown>> } {
  const { matrix, colLabels } = sheet;
  if (matrix.length === 0) return { headers: [], rows: [] };

  const headers = hasHeader
    ? colLabels.map((fallback, idx) => {
        const raw = String(matrix[0][idx] ?? '').trim();
        return raw || fallback;
      })
    : colLabels;

  // Ensure unique header names
  const used = new Map<string, number>();
  const uniqueHeaders = headers.map((h) => {
    const count = used.get(h) ?? 0;
    used.set(h, count + 1);
    return count === 0 ? h : `${h} (${count + 1})`;
  });

  const startIdx = hasHeader ? 1 : 0;
  const rows: Array<Record<string, unknown>> = [];
  for (let r = startIdx; r < matrix.length; r++) {
    const obj: Record<string, unknown> = {};
    uniqueHeaders.forEach((h, c) => {
      obj[h] = matrix[r][c] ?? '';
    });
    rows.push(obj);
  }

  return { headers: uniqueHeaders, rows };
}
