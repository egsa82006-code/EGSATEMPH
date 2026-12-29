import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ConsolidatedInventoryRow,
  InventoryClientFilter,
  InventoryPeriod,
  formatInventoryClientLabel,
  formatMonthLabel,
  formatNumber,
  formatQq,
  formatSignedQq,
  getPreviousMonthKey,
} from '../types/rawMaterialInventory';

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
      Notas: 'Ejemplo: 10 bolsas × 45 kg',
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
  const prevLabel = formatMonthLabel(getPreviousMonthKey(period.month));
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
    [`Mes_Ant_${prevLabel}_QQ`]: r.mesAnteriorQq !== null ? Number(r.mesAnteriorQq.toFixed(4)) : '',
    Var_Mes_Ant_QQ: r.varMesAntQq !== null ? Number(r.varMesAntQq.toFixed(4)) : '',
    Var_Mes_Ant_Pct: r.varMesAntPct !== null ? `${r.varMesAntPct.toFixed(2)}%` : '',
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
      Registro_Original: e.resumenOriginal,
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
  XLSX.writeFile(wb, `cierre_inventario_${period.month}${suffix}.xlsx`);
}

export function exportInventoryPdfReport(
  period: InventoryPeriod,
  rows: ConsolidatedInventoryRow[],
  scope: InventoryClientFilter = 'ALL'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 36;
  const monthLabel = formatMonthLabel(period.month);
  const prevLabel = formatMonthLabel(getPreviousMonthKey(period.month));
  const scopeText =
    scope === 'ALL' ? 'Todos (IDC + KIKIRIKI + Fábrica)' : formatInventoryClientLabel(scope);

  // Header
  doc.setFillColor(11, 17, 32);
  doc.rect(0, 0, pageWidth, 68, 'F');
  doc.setTextColor(241, 245, 249);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TermoPuerto — Cierre Mensual de Materias Primas', margin, 32);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Periodo: ${monthLabel}  ·  Cliente: ${scopeText}  ·  Estado: ${period.status === 'closed' ? 'Cerrado' : 'Abierto'}  ·  Factor kg→lb: 2.2046`,
    margin,
    50
  );

  // KPI strip
  const totalFisico = rows.reduce((s, r) => s + r.fisicoQq, 0);
  const totalAjuste = rows.reduce((s, r) => s + r.ajusteQq, 0);
  const totalFinal = rows.reduce((s, r) => s + r.totalFinalQq, 0);
  const totalTeorico = rows.reduce((s, r) => s + (r.teoricoQq ?? 0), 0);
  const hasTeorico = rows.some((r) => r.teoricoQq !== null);
  const totalDiffTeorico = hasTeorico ? totalFinal - totalTeorico : null;

  const kpis = [
    ['Materias Primas', String(rows.length)],
    ['Físico (qq)', `${formatQq(totalFisico)} qq`],
    ['Ajustes (qq)', formatSignedQq(totalAjuste)],
    ['Total Final (qq)', `${formatQq(totalFinal)} qq`],
    ['Dif. vs Teórico', totalDiffTeorico !== null ? formatSignedQq(totalDiffTeorico) : 'Sin teóricos'],
  ];

  const boxGap = 10;
  const boxWidth = (pageWidth - margin * 2 - boxGap * (kpis.length - 1)) / kpis.length;
  let kpiX = margin;
  for (const [label, value] of kpis) {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(kpiX, 82, boxWidth, 42, 4, 4, 'FD');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(label, kpiX + 10, 97);
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(value, kpiX + 10, 114);
    kpiX += boxWidth + boxGap;
  }

  // Main Table
  autoTable(doc, {
    startY: 138,
    margin: { left: margin, right: margin },
    head: [
      [
        'Cliente',
        'Código',
        'Materia Prima',
        'Físico (qq)',
        'Ajustes (qq)',
        'Total Final (qq)',
        'Teórico (qq)',
        'Dif. Teórico',
        `Mes Ant. (${prevLabel})`,
        'Var. Mes Ant.',
      ],
    ],
    body: rows.map((r) => [
      formatInventoryClientLabel(r.cliente),
      r.codigo,
      r.nombre,
      formatQq(r.fisicoQq),
      r.ajusteQq === 0 ? '—' : formatSignedQq(r.ajusteQq),
      formatQq(r.totalFinalQq),
      r.teoricoQq !== null ? formatQq(r.teoricoQq) : '—',
      r.diffTeoricoQq !== null
        ? `${formatSignedQq(r.diffTeoricoQq)}${r.diffTeoricoPct !== null ? ` (${r.diffTeoricoPct > 0 ? '+' : ''}${formatNumber(r.diffTeoricoPct, 1)}%)` : ''}`
        : '—',
      r.mesAnteriorQq !== null ? formatQq(r.mesAnteriorQq) : '—',
      r.varMesAntQq !== null
        ? `${formatSignedQq(r.varMesAntQq)}${r.varMesAntPct !== null ? ` (${r.varMesAntPct > 0 ? '+' : ''}${formatNumber(r.varMesAntPct, 1)}%)` : ''}`
        : '—',
    ]),
    headStyles: { fillColor: [15, 23, 42], textColor: [248, 250, 252], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
    },
  });

  // Adjustments appendix if any
  const adjustments = period.entries.filter(
    (e) => e.tipo === 'adjustment' && (scope === 'ALL' || e.cliente === scope)
  );
  let cursorY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220;

  if (adjustments.length > 0) {
    if (cursorY > doc.internal.pageSize.getHeight() - 180) {
      doc.addPage();
      cursorY = 42;
    } else {
      cursorY += 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`Detalle de Ajustes Registrados (${adjustments.length})`, margin, cursorY);

    autoTable(doc, {
      startY: cursorY + 8,
      margin: { left: margin, right: margin },
      head: [['Fecha', 'Cliente', 'Código', 'Materia Prima', 'Ajuste Original', 'Quintales (qq)', 'Motivo']],
      body: adjustments.map((e) => [
        e.createdAt.slice(0, 16).replace('T', ' '),
        formatInventoryClientLabel(e.cliente),
        e.codigo,
        e.nombre,
        e.resumenOriginal,
        formatSignedQq(e.totalQq),
        e.motivo || '—',
      ]),
      headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: { 5: { halign: 'right' } },
    });
    cursorY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 60;
  }

  // Signature block
  const sigY = Math.min(
    Math.max(cursorY + 56, doc.internal.pageSize.getHeight() - 78),
    doc.internal.pageSize.getHeight() - 56
  );
  if (cursorY > doc.internal.pageSize.getHeight() - 88) {
    doc.addPage();
  }
  const finalSigY = cursorY > doc.internal.pageSize.getHeight() - 88 ? 110 : sigY;

  doc.setDrawColor(148, 163, 184);
  doc.line(margin + 40, finalSigY, margin + 270, finalSigY);
  doc.line(pageWidth - margin - 270, finalSigY, pageWidth - margin - 40, finalSigY);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Responsable de Bodega / Inventario', margin + 155, finalSigY + 14, { align: 'center' });
  doc.text('Administrador / Auditoría de Cierre', pageWidth - margin - 155, finalSigY + 14, {
    align: 'center',
  });

  const suffix = scope === 'ALL' ? '' : `_${scope}`;
  doc.save(`cierre_inventario_${period.month}${suffix}.pdf`);
}
