import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ConsolidatedInventoryRow,
  InventoryClientFilter,
  InventoryEntry,
  InventoryPeriod,
  InventorySortOption,
  formatEntryOriginal,
  formatInventoryClientLabel,
  formatNumber,
  formatPeriodLabel,
  formatQq,
  formatSignedQq,
  getPreviousPeriodKey,
  isWeekKey,
  sortConsolidatedRows,
} from '../types/rawMaterialInventory';

export type InventoryReportTableFilter =
  | 'all'
  | 'with_movements'
  | 'with_diff'
  | 'with_adjustments'
  | 'no_theoretical';

export interface InventoryReportOptions {
  scope?: InventoryClientFilter;
  sortBy?: InventorySortOption;
  tableFilter?: InventoryReportTableFilter;
  search?: string;
  showHeaderSubtitle?: boolean;
  headerSubtitle?: string;
  reportTitle?: string;
  authorName?: string;
  reportNotes?: string;
  includeKpis?: boolean;
  includeTable?: boolean;
  includeClientColumn?: boolean;
  includeTheoreticalColumns?: boolean;
  includePrevMonthColumns?: boolean;
  includeAdjustments?: boolean;
  includeEntriesDetail?: boolean;
  includeSignatures?: boolean;
}

export function filterAndSortInventoryRows(
  rows: ConsolidatedInventoryRow[],
  options: Pick<InventoryReportOptions, 'sortBy' | 'tableFilter' | 'search'> = {}
): ConsolidatedInventoryRow[] {
  const filter = options.tableFilter ?? 'all';
  const q = (options.search ?? '').trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (q) {
      const hay = `${r.codigo} ${r.nombre} ${r.categoria || ''} ${formatInventoryClientLabel(r.cliente)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filter === 'with_movements') return r.entryCount > 0;
    if (filter === 'with_diff') return r.diffTeoricoQq !== null && Math.abs(r.diffTeoricoQq) > 0.005;
    if (filter === 'with_adjustments') return r.adjustmentCount > 0;
    if (filter === 'no_theoretical') return r.teoricoQq === null;
    return true;
  });
  return sortConsolidatedRows(filtered, options.sortBy ?? 'code_asc');
}

export function downloadCatalogTemplateExcel(): void {
  const sampleRows = [
    {
      Cliente: 'IDC',
      Codigo: '6',
      Nombre: 'Maíz Amarillo',
      Unidad_Base: 'kg',
      Peso_Bolsa: 45,
      Categoria: 'Energía',
    },
    {
      Cliente: 'IDC',
      Codigo: '7',
      Nombre: 'Harina de Soya',
      Unidad_Base: 'kg',
      Peso_Bolsa: 50,
      Categoria: 'Proteína',
    },
    {
      Cliente: 'KIKIRIKI',
      Codigo: '6',
      Nombre: 'Afrecho de Trigo',
      Unidad_Base: 'lb',
      Peso_Bolsa: 100,
      Categoria: 'Fibra',
    },
    {
      Cliente: 'FABRICA',
      Codigo: '1',
      Nombre: 'Maíz Amarillo Planta',
      Unidad_Base: 'kg',
      Peso_Bolsa: 45,
      Categoria: 'Energía',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Catalogo_MP');
  XLSX.writeFile(wb, 'plantilla_catalogo_materias_primas.xlsx');
}

export function downloadCountsTemplateExcel(): void {
  const sampleRows = [
    {
      Cliente: 'IDC',
      Codigo: '6',
      Bolsas: 10,
      Peso: 45,
      Unidad: 'kg',
      Teorico_QQ: 10.0,
      Notas: 'Ejemplo: 10 bolsas x 45 kg',
    },
    {
      Cliente: 'KIKIRIKI',
      Codigo: '6',
      Bolsas: '',
      Peso: 1200,
      Unidad: 'lb',
      Teorico_QQ: 12.0,
      Notas: 'Ejemplo: peso directo en libras',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 30 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Conteos_MP');
  XLSX.writeFile(wb, 'plantilla_conteos_inventario.xlsx');
}

export function exportInventoryExcelWorkbook(
  period: InventoryPeriod,
  rows: ConsolidatedInventoryRow[],
  scope: InventoryClientFilter = 'ALL'
): void {
  const isWeekly = isWeekKey(period.month);
  const prevLabel = formatPeriodLabel(getPreviousPeriodKey(period.month));
  const summaryRows = rows.map((r) => ({
    Cliente: formatInventoryClientLabel(r.cliente),
    Codigo: r.codigo,
    Materia_Prima: r.nombre,
    Categoria: r.categoria || '',
    Fisico_QQ: Number(r.fisicoQq.toFixed(4)),
    Ajustes_QQ: Number(r.ajusteQq.toFixed(4)),
    Total_Final_QQ: Number(r.totalFinalQq.toFixed(4)),
    Teorico_QQ: r.teoricoQq !== null ? Number(r.teoricoQq.toFixed(4)) : '',
    Dif_Teorico_QQ: r.diffTeoricoQq !== null ? Number(r.diffTeoricoQq.toFixed(4)) : '',
    Dif_Teorico_Pct: r.diffTeoricoPct !== null ? `${r.diffTeoricoPct.toFixed(2)}%` : '',
    [`${isWeekly ? 'Sem_Ant' : 'Mes_Ant'}_${prevLabel}_QQ`]:
      r.mesAnteriorQq !== null ? Number(r.mesAnteriorQq.toFixed(4)) : '',
    [isWeekly ? 'Var_Sem_Ant_QQ' : 'Var_Mes_Ant_QQ']:
      r.varMesAntQq !== null ? Number(r.varMesAntQq.toFixed(4)) : '',
    [isWeekly ? 'Var_Sem_Ant_Pct' : 'Var_Mes_Ant_Pct']:
      r.varMesAntPct !== null ? `${r.varMesAntPct.toFixed(2)}%` : '',
    Movimientos: r.entryCount,
  }));

  const detailEntries = period.entries
    .filter((e) => scope === 'ALL' || e.cliente === scope)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((e) => ({
      Fecha_Hora: e.createdAt.slice(0, 16).replace('T', ' '),
      Cliente: formatInventoryClientLabel(e.cliente),
      Tipo: e.tipo === 'adjustment' ? 'Ajuste' : e.tipo === 'excel' ? 'Excel' : 'Conteo',
      Codigo: e.codigo,
      Materia_Prima: e.nombre,
      Registro_Original: formatEntryOriginal(e),
      Kg: Number(e.totalKg.toFixed(4)),
      Lb: Number(e.totalLb.toFixed(4)),
      Quintales_QQ: Number(e.totalQq.toFixed(4)),
      Motivo_Notas: e.motivo || '',
    }));

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 11 },
    { wch: 12 },
    { wch: 28 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen_Cierre');

  const wsDetail = XLSX.utils.json_to_sheet(detailEntries);
  wsDetail['!cols'] = [
    { wch: 18 },
    { wch: 11 },
    { wch: 10 },
    { wch: 12 },
    { wch: 28 },
    { wch: 28 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 32 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Detalle_Ingresos');

  const suffix = scope === 'ALL' ? '' : `_${scope}`;
  const prefix = isWeekly ? 'inventario_semanal' : 'cierre_inventario';
  XLSX.writeFile(wb, `${prefix}_${period.month}${suffix}.xlsx`);
}

function normalizeOptions(
  optionsOrScope: InventoryReportOptions | InventoryClientFilter = 'ALL'
): Required<InventoryReportOptions> {
  const raw: InventoryReportOptions =
    typeof optionsOrScope === 'string' ? { scope: optionsOrScope } : optionsOrScope;
  return {
    scope: raw.scope ?? 'ALL',
    sortBy: raw.sortBy ?? 'code_asc',
    tableFilter: raw.tableFilter ?? 'all',
    search: raw.search ?? '',
    showHeaderSubtitle: raw.showHeaderSubtitle ?? false,
    headerSubtitle: raw.headerSubtitle ?? '',
    reportTitle: raw.reportTitle ?? 'Cierre Mensual de Materias Primas',
    authorName: raw.authorName ?? 'Administrador / Auditoría de Cierre',
    reportNotes: raw.reportNotes ?? '',
    includeKpis: raw.includeKpis ?? true,
    includeTable: raw.includeTable ?? true,
    includeClientColumn: raw.includeClientColumn ?? true,
    includeTheoreticalColumns: raw.includeTheoreticalColumns ?? true,
    includePrevMonthColumns: raw.includePrevMonthColumns ?? true,
    includeAdjustments: raw.includeAdjustments ?? true,
    includeEntriesDetail: raw.includeEntriesDetail ?? false,
    includeSignatures: raw.includeSignatures ?? true,
  };
}

function collectScopedEntries(
  rows: ConsolidatedInventoryRow[],
  typeFilter?: 'adjustment'
): InventoryEntry[] {
  const seen = new Set<string>();
  const list: InventoryEntry[] = [];
  for (const r of rows) {
    for (const e of r.entries) {
      if (typeFilter && e.tipo !== typeFilter) continue;
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      list.push(e);
    }
  }
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildInventoryPdfDoc(
  period: InventoryPeriod,
  rows: ConsolidatedInventoryRow[],
  optionsOrScope: InventoryReportOptions | InventoryClientFilter = 'ALL'
): jsPDF {
  const opts = normalizeOptions(optionsOrScope);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;
  const isWeekly = isWeekKey(period.month);
  const periodLabel = formatPeriodLabel(period.month);
  const prevLabel = formatPeriodLabel(getPreviousPeriodKey(period.month));
  const scopeText =
    opts.scope === 'ALL'
      ? 'Todos (IDC + KIKIRIKI + Fábrica)'
      : formatInventoryClientLabel(opts.scope);

  // Header band
  const hasSubtitle = opts.showHeaderSubtitle && opts.headerSubtitle.trim().length > 0;
  const headerHeight = hasSubtitle ? 78 : 68;
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');

  let titleY = 30;
  if (hasSubtitle) {
    doc.setTextColor(245, 158, 11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(opts.headerSubtitle.trim().slice(0, 80), margin, 22);
    titleY = 40;
  }

  const defaultTitle = isWeekly
    ? 'Cierre Semanal de Materias Primas'
    : 'Cierre Mensual de Materias Primas';
  const titleText =
    opts.reportTitle.trim() && !(isWeekly && opts.reportTitle === 'Cierre Mensual de Materias Primas')
      ? opts.reportTitle.trim()
      : defaultTitle;
  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(titleText, margin, titleY, { maxWidth: contentWidth - 190 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(148, 163, 184);
  const metaLine = `Periodo: ${periodLabel}  |  Cliente: ${scopeText}  |  Estado: ${period.status === 'closed' ? 'Cerrado' : 'Abierto'}  |  Factor kg -> lb: 2.2046`;
  doc.text(metaLine, margin, titleY + 19, { maxWidth: contentWidth - 190 });

  // Right-aligned issue date / author
  const now = new Date();
  const issuedStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Emitido: ${issuedStr}`, pageWidth - margin, 30, { align: 'right' });
  if (opts.authorName.trim()) {
    doc.text(`Emisor: ${opts.authorName.trim().slice(0, 42)}`, pageWidth - margin, 44, {
      align: 'right',
    });
  }

  let cursorY = headerHeight + 14;

  // Optional executive note
  if (opts.reportNotes.trim()) {
    const noteLines = doc.splitTextToSize(`Nota: ${opts.reportNotes.trim()}`, contentWidth - 20);
    const noteH = Math.max(24, noteLines.length * 12 + 10);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, cursorY, contentWidth, noteH, 4, 4, 'FD');
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(noteLines, margin + 10, cursorY + 15);
    cursorY += noteH + 12;
  }

  // Optional KPI cards
  if (opts.includeKpis) {
    const totalFisico = rows.reduce((s, r) => s + r.fisicoQq, 0);
    const totalAjuste = rows.reduce((s, r) => s + r.ajusteQq, 0);
    const totalFinal = rows.reduce((s, r) => s + r.totalFinalQq, 0);
    const totalTeorico = rows.reduce((s, r) => s + (r.teoricoQq ?? 0), 0);
    const hasTeorico = rows.some((r) => r.teoricoQq !== null);
    const totalDiffTeorico = hasTeorico ? totalFinal - totalTeorico : null;

    const kpis: Array<[string, string]> = [
      ['Materias Primas', formatNumber(rows.length, 0)],
      ['Físico (qq)', `${formatQq(totalFisico)} qq`],
      ['Ajustes (qq)', formatSignedQq(totalAjuste)],
      ['Total Final (qq)', `${formatQq(totalFinal)} qq`],
    ];
    if (opts.includeTheoreticalColumns) {
      kpis.push([
        'Dif. vs Teórico',
        totalDiffTeorico !== null ? formatSignedQq(totalDiffTeorico) : 'Sin teóricos',
      ]);
    }

    const boxGap = 10;
    const boxWidth = (contentWidth - boxGap * (kpis.length - 1)) / kpis.length;
    let kpiX = margin;
    for (const [label, value] of kpis) {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(kpiX, cursorY, boxWidth, 42, 4, 4, 'FD');
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(label, kpiX + 10, cursorY + 15);
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(value, kpiX + 10, cursorY + 32);
      kpiX += boxWidth + boxGap;
    }
    cursorY += 56;
  }

  let sectionNum = 1;

  // Main Consolidated Table
  if (opts.includeTable) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sectionNum}. Consolidado de Materias Primas (${rows.length})`, margin, cursorY + 2);
    sectionNum++;

    const headCols: string[] = [];
    const colAlign: Record<number, { halign?: 'left' | 'right' | 'center'; fontStyle?: 'normal' | 'bold' }> = {};
    let idx = 0;

    if (opts.includeClientColumn) {
      headCols.push('Cliente');
      idx++;
    }
    headCols.push('Código');
    idx++;
    headCols.push('Materia Prima');
    idx++;
    headCols.push('Físico (qq)');
    colAlign[idx++] = { halign: 'right' };
    headCols.push('Ajustes (qq)');
    colAlign[idx++] = { halign: 'right' };
    headCols.push('Total Final (qq)');
    colAlign[idx++] = { halign: 'right', fontStyle: 'bold' };

    if (opts.includeTheoreticalColumns) {
      headCols.push('Teórico (qq)');
      colAlign[idx++] = { halign: 'right' };
      headCols.push('Dif. Teórico');
      colAlign[idx++] = { halign: 'right' };
    }
    if (opts.includePrevMonthColumns) {
      headCols.push(`${isWeekly ? 'Sem. Ant.' : 'Mes Ant.'} (${prevLabel})`);
      colAlign[idx++] = { halign: 'right' };
      headCols.push(isWeekly ? 'Var. Sem. Ant.' : 'Var. Mes Ant.');
      colAlign[idx++] = { halign: 'right' };
    }

    const bodyRows = rows.map((r) => {
      const cols: string[] = [];
      if (opts.includeClientColumn) cols.push(formatInventoryClientLabel(r.cliente));
      cols.push(r.codigo);
      cols.push(r.nombre);
      cols.push(formatQq(r.fisicoQq));
      cols.push(r.ajusteQq === 0 ? '-' : formatSignedQq(r.ajusteQq));
      cols.push(formatQq(r.totalFinalQq));
      if (opts.includeTheoreticalColumns) {
        cols.push(r.teoricoQq !== null ? formatQq(r.teoricoQq) : '-');
        cols.push(
          r.diffTeoricoQq !== null
            ? `${formatSignedQq(r.diffTeoricoQq)}${r.diffTeoricoPct !== null ? ` (${r.diffTeoricoPct > 0 ? '+' : ''}${formatNumber(r.diffTeoricoPct, 1)}%)` : ''}`
            : '-'
        );
      }
      if (opts.includePrevMonthColumns) {
        cols.push(r.mesAnteriorQq !== null ? formatQq(r.mesAnteriorQq) : '-');
        cols.push(
          r.varMesAntQq !== null
            ? `${formatSignedQq(r.varMesAntQq)}${r.varMesAntPct !== null ? ` (${r.varMesAntPct > 0 ? '+' : ''}${formatNumber(r.varMesAntPct, 1)}%)` : ''}`
            : '-'
        );
      }
      return cols;
    });

    autoTable(doc, {
      startY: cursorY + 10,
      margin: { left: margin, right: margin },
      head: [headCols],
      body: bodyRows,
      headStyles: { fillColor: [15, 23, 42], textColor: [248, 250, 252], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: colAlign,
    });
    cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 40) + 18;
  }

  // Optional Adjustments detail
  if (opts.includeAdjustments) {
    const adjustments = collectScopedEntries(rows, 'adjustment');
    if (adjustments.length > 0) {
      if (cursorY > pageHeight - 160) {
        doc.addPage();
        cursorY = 42;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`${sectionNum}. Detalle de Ajustes Registrados (${adjustments.length})`, margin, cursorY);
      sectionNum++;

      autoTable(doc, {
        startY: cursorY + 8,
        margin: { left: margin, right: margin },
        head: [['Fecha', 'Cliente', 'Código', 'Materia Prima', 'Ajuste Original', 'Quintales (qq)', 'Motivo']],
        body: adjustments.map((e) => [
          e.createdAt.slice(0, 16).replace('T', ' '),
          formatInventoryClientLabel(e.cliente),
          e.codigo,
          e.nombre,
          formatEntryOriginal(e),
          formatSignedQq(e.totalQq),
          e.motivo || '-',
        ]),
        headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontSize: 7.5 },
        bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
        columnStyles: {
          0: { cellWidth: 88 },
          1: { cellWidth: 56 },
          2: { cellWidth: 48 },
          3: { cellWidth: 165 },
          4: { cellWidth: 110 },
          5: { cellWidth: 82, halign: 'right' },
        },
      });
      cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 60) + 18;
    }
  }

  // Optional All Entries detail
  if (opts.includeEntriesDetail) {
    const allEntries = collectScopedEntries(rows);
    if (allEntries.length > 0) {
      if (cursorY > pageHeight - 160) {
        doc.addPage();
        cursorY = 42;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`${sectionNum}. Detalle de Movimientos e Ingresos (${allEntries.length})`, margin, cursorY);

      autoTable(doc, {
        startY: cursorY + 8,
        margin: { left: margin, right: margin },
        head: [['Fecha', 'Tipo', 'Cliente', 'Código', 'Materia Prima', 'Original', 'Kg', 'Lb', 'Total (qq)', 'Notas']],
        body: allEntries.map((e) => [
          e.createdAt.slice(0, 16).replace('T', ' '),
          e.tipo === 'adjustment' ? 'Ajuste' : e.tipo === 'excel' ? 'Excel' : 'Conteo',
          formatInventoryClientLabel(e.cliente),
          e.codigo,
          e.nombre,
          formatEntryOriginal(e),
          formatNumber(e.totalKg),
          formatNumber(e.totalLb),
          e.tipo === 'adjustment' ? formatSignedQq(e.totalQq) : `${formatQq(e.totalQq)} qq`,
          e.motivo || '-',
        ]),
        headStyles: { fillColor: [30, 41, 59], textColor: [248, 250, 252], fontSize: 7 },
        bodyStyles: { fontSize: 7, textColor: [15, 23, 42] },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          6: { halign: 'right' },
          7: { halign: 'right' },
          8: { halign: 'right', fontStyle: 'bold' },
        },
      });
      cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 60) + 18;
    }
  }

  // Signatures
  if (opts.includeSignatures) {
    let finalSigY = Math.min(Math.max(cursorY + 46, pageHeight - 78), pageHeight - 52);
    if (cursorY > pageHeight - 86) {
      doc.addPage();
      finalSigY = 110;
    }
    doc.setDrawColor(148, 163, 184);
    doc.line(margin + 40, finalSigY, margin + 270, finalSigY);
    doc.line(pageWidth - margin - 270, finalSigY, pageWidth - margin - 40, finalSigY);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Responsable de Bodega / Inventario', margin + 155, finalSigY + 14, {
      align: 'center',
    });
    doc.text(
      opts.authorName.trim() || 'Administrador / Auditoría de Cierre',
      pageWidth - margin - 155,
      finalSigY + 14,
      { align: 'center' }
    );
  }

  return doc;
}

export function exportInventoryPdfReport(
  period: InventoryPeriod,
  rows: ConsolidatedInventoryRow[],
  optionsOrScope: InventoryReportOptions | InventoryClientFilter = 'ALL'
): void {
  const opts = normalizeOptions(optionsOrScope);
  const doc = buildInventoryPdfDoc(period, rows, opts);
  const suffix = opts.scope === 'ALL' ? '' : `_${opts.scope}`;
  const prefix = isWeekKey(period.month) ? 'inventario_semanal' : 'cierre_inventario';
  doc.save(`${prefix}_${period.month}${suffix}.pdf`);
}
