import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AssignedLocation,
  InspectionRecord,
  LOCATION_POINTS,
  RecordStatus,
  getLocalDateString,
  getLocalTimeString,
  isRecordUnassigned,
  toCelsius,
} from '../types/inventory';

export type ReportTimePreset = 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';

export interface ReportFilterConfig {
  preset: ReportTimePreset;
  dateFrom: string;
  timeFrom: string;
  dateTo: string;
  timeTo: string;
  vessel: string;
  locations: AssignedLocation[];
  statuses: RecordStatus[];
  includeDashboard: boolean;
  includeSummaryByGroup: boolean;
  includeTable: boolean;
  includeSignatures: boolean;
  showHeaderSubtitle: boolean;
  headerSubtitle: string;
  reportTitle: string;
  reportNotes: string;
  authorName: string;
}

export interface LocationSummaryRow {
  location: AssignedLocation;
  count: number;
  avgTempC: number;
  avgHum: number;
  alertCount: number;
}

export interface VesselGroupSummaryRow {
  barco: string;
  ubicacion: AssignedLocation;
  count: number;
  avgTempC: number;
  minTempC: number;
  maxTempC: number;
  avgHum: number;
  alertCount: number;
  warningCount: number;
}

export interface ReportAnalytics {
  total: number;
  avgTempC: number | null;
  minTempC: number | null;
  maxTempC: number | null;
  avgHum: number | null;
  minHum: number | null;
  maxHum: number | null;
  normalCount: number;
  warningCount: number;
  alertCount: number;
  compliancePct: number;
  vesselCount: number;
  unassignedCount: number;
  byLocation: LocationSummaryRow[];
  byVesselAndLocation: VesselGroupSummaryRow[];
  chronological: InspectionRecord[];
}

export function getPresetDateRange(preset: ReportTimePreset, now = new Date()): { dateFrom: string; dateTo: string } {
  const today = getLocalDateString(now);
  if (preset === 'today') {
    return { dateFrom: today, dateTo: today };
  }
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { dateFrom: getLocalDateString(start), dateTo: today };
  }
  if (preset === '30d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { dateFrom: getLocalDateString(start), dateTo: today };
  }
  if (preset === 'month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    return { dateFrom: getLocalDateString(firstDay), dateTo: today };
  }
  return { dateFrom: '', dateTo: '' };
}

export function filterRecordsForReport(
  records: InspectionRecord[],
  config: ReportFilterConfig
): InspectionRecord[] {
  const startDate = config.dateFrom.trim();
  const endDate = config.dateTo.trim();
  const startTime = config.timeFrom.trim() || '00:00';
  const endTime = config.timeTo.trim() || '23:59';

  return records
    .filter((r) => {
      const recordMoment = `${r.fecha} ${r.hora}`;
      if (startDate && recordMoment < `${startDate} ${startTime}`) return false;
      if (endDate && recordMoment > `${endDate} ${endTime}`) return false;
      if (config.vessel !== 'Todos' && r.barco !== config.vessel) return false;
      if (config.locations.length > 0 && !config.locations.includes(r.ubicacion)) return false;
      if (config.statuses.length > 0 && !config.statuses.includes(r.estado)) return false;
      return true;
    })
    .sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`));
}

export function computeReportAnalytics(filteredRecords: InspectionRecord[]): ReportAnalytics {
  const total = filteredRecords.length;
  if (total === 0) {
    return {
      total: 0,
      avgTempC: null,
      minTempC: null,
      maxTempC: null,
      avgHum: null,
      minHum: null,
      maxHum: null,
      normalCount: 0,
      warningCount: 0,
      alertCount: 0,
      compliancePct: 0,
      vesselCount: 0,
      unassignedCount: 0,
      byLocation: LOCATION_POINTS.map((loc) => ({
        location: loc,
        count: 0,
        avgTempC: 0,
        avgHum: 0,
        alertCount: 0,
      })),
      byVesselAndLocation: [],
      chronological: [],
    };
  }

  const tempsC = filteredRecords.map((r) => toCelsius(r.temperatura, r.unidadTemp));
  const hums = filteredRecords.map((r) => r.humedad);
  const avgTempC = Number((tempsC.reduce((a, b) => a + b, 0) / total).toFixed(1));
  const minTempC = Number(Math.min(...tempsC).toFixed(1));
  const maxTempC = Number(Math.max(...tempsC).toFixed(1));
  const avgHum = Number((hums.reduce((a, b) => a + b, 0) / total).toFixed(1));
  const minHum = Number(Math.min(...hums).toFixed(1));
  const maxHum = Number(Math.max(...hums).toFixed(1));

  const normalCount = filteredRecords.filter((r) => r.estado === 'Normal').length;
  const warningCount = filteredRecords.filter((r) => r.estado === 'Advertencia').length;
  const alertCount = filteredRecords.filter((r) => r.estado === 'Alerta').length;
  const compliancePct = Math.round((normalCount / total) * 100);

  const vesselSet = new Set(
    filteredRecords.map((r) => r.barco).filter((b) => b && b !== 'Sin asignar')
  );
  const unassignedCount = filteredRecords.filter((r) => isRecordUnassigned(r)).length;

  const locList: AssignedLocation[] = [...LOCATION_POINTS];
  if (filteredRecords.some((r) => r.ubicacion === 'Sin asignar')) {
    locList.push('Sin asignar');
  }

  const byLocation: LocationSummaryRow[] = locList.map((loc) => {
    const subset = filteredRecords.filter((r) => r.ubicacion === loc);
    if (subset.length === 0) {
      return { location: loc, count: 0, avgTempC: 0, avgHum: 0, alertCount: 0 };
    }
    const tAvg =
      subset.reduce((acc, r) => acc + toCelsius(r.temperatura, r.unidadTemp), 0) / subset.length;
    const hAvg = subset.reduce((acc, r) => acc + r.humedad, 0) / subset.length;
    return {
      location: loc,
      count: subset.length,
      avgTempC: Number(tAvg.toFixed(1)),
      avgHum: Number(hAvg.toFixed(1)),
      alertCount: subset.filter((r) => r.estado === 'Alerta').length,
    };
  });

  const groupMap = new Map<string, InspectionRecord[]>();
  for (const r of filteredRecords) {
    const key = `${r.barco}|||${r.ubicacion}`;
    const list = groupMap.get(key) ?? [];
    list.push(r);
    groupMap.set(key, list);
  }

  const byVesselAndLocation: VesselGroupSummaryRow[] = Array.from(groupMap.values())
    .map((items) => {
      const tVals = items.map((r) => toCelsius(r.temperatura, r.unidadTemp));
      const hVals = items.map((r) => r.humedad);
      return {
        barco: items[0].barco,
        ubicacion: items[0].ubicacion,
        count: items.length,
        avgTempC: Number((tVals.reduce((a, b) => a + b, 0) / items.length).toFixed(1)),
        minTempC: Number(Math.min(...tVals).toFixed(1)),
        maxTempC: Number(Math.max(...tVals).toFixed(1)),
        avgHum: Number((hVals.reduce((a, b) => a + b, 0) / items.length).toFixed(1)),
        alertCount: items.filter((r) => r.estado === 'Alerta').length,
        warningCount: items.filter((r) => r.estado === 'Advertencia').length,
      };
    })
    .sort((a, b) => b.count - a.count || a.barco.localeCompare(b.barco));

  const chronological = [...filteredRecords]
    .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`))
    .slice(-24);

  return {
    total,
    avgTempC,
    minTempC,
    maxTempC,
    avgHum,
    minHum,
    maxHum,
    normalCount,
    warningCount,
    alertCount,
    compliancePct,
    vesselCount: vesselSet.size,
    unassignedCount,
    byLocation,
    byVesselAndLocation,
    chronological,
  };
}

export function formatPeriodLabel(config: ReportFilterConfig): string {
  const tFrom = config.timeFrom || '00:00';
  const tTo = config.timeTo || '23:59';
  if (!config.dateFrom && !config.dateTo) {
    return 'Todo el historial registrado';
  }
  if (config.dateFrom && config.dateTo && config.dateFrom === config.dateTo) {
    return `${config.dateFrom} (${tFrom} a ${tTo})`;
  }
  const fromPart = config.dateFrom ? `${config.dateFrom} ${tFrom}` : 'Inicio';
  const toPart = config.dateTo ? `${config.dateTo} ${tTo}` : 'Actualidad';
  return `${fromPart} hasta ${toPart}`;
}

export function buildReportPdfDoc(
  filteredRecords: InspectionRecord[],
  config: ReportFilterConfig
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
  });

  const analytics = computeReportAnalytics(filteredRecords);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const nowDate = getLocalDateString();
  const nowTime = getLocalTimeString();

  // Header Banner
  const subtitleText = config.showHeaderSubtitle ? config.headerSubtitle.trim().slice(0, 75) : '';
  const hasSubtitle = subtitleText.length > 0;

  doc.setFillColor(28, 27, 24); // #1C1B18
  doc.rect(0, 0, pageWidth, 26, 'F');

  if (hasSubtitle) {
    doc.setTextColor(212, 163, 115); // #D4A373
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(subtitleText, margin, 9);
  }

  doc.setTextColor(246, 245, 242); // #F6F5F2
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleText = config.reportTitle.trim() || 'Reporte Operativo de Trazabilidad';
  doc.text(titleText.slice(0, 68), margin, hasSubtitle ? 17 : 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(213, 210, 202);
  doc.text(`Emitido: ${nowDate} ${nowTime}`, pageWidth - margin, 9, { align: 'right' });
  if (config.authorName.trim()) {
    doc.text(`Responsable: ${config.authorName.trim().slice(0, 36)}`, pageWidth - margin, 17, {
      align: 'right',
    });
  }

  let cursorY = 32;

  // Filter Summary Metadata Box
  doc.setFillColor(246, 245, 242);
  doc.setDrawColor(229, 226, 220);
  const hasNotes = Boolean(config.reportNotes.trim());
  const metaHeight = hasNotes ? 18 : 13;
  doc.roundedRect(margin, cursorY, contentWidth, metaHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(28, 27, 24);
  doc.text(`Periodo: ${formatPeriodLabel(config)}`, margin + 3, cursorY + 5);

  const locLabel = config.locations.length > 0 ? config.locations.join(', ') : 'Todas';
  const statusLabel = config.statuses.length > 0 ? config.statuses.join(', ') : 'Todos';
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 97, 90);
  doc.text(
    `Barco: ${config.vessel}   |   Ubicaciones: ${locLabel}   |   Estados: ${statusLabel}   |   Registros: ${analytics.total}`,
    margin + 3,
    cursorY + 10
  );

  if (hasNotes) {
    doc.text(`Observación: ${config.reportNotes.trim().slice(0, 110)}`, margin + 3, cursorY + 15);
  }

  cursorY += metaHeight + 5;

  // Section 1: Dashboard KPIs + Vector Charts
  if (config.includeDashboard) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(28, 27, 24);
    doc.text('1. Dashboard Ejecutivo e Indicadores Clave', margin, cursorY);
    cursorY += 4;

    const cardGap = 3;
    const cardW = (contentWidth - cardGap * 3) / 4;
    const cardH = 20;

    const cards = [
      {
        label: 'Temp. Promedio',
        value: analytics.avgTempC !== null ? `${analytics.avgTempC} °C` : '—',
        sub:
          analytics.minTempC !== null
            ? `Mín ${analytics.minTempC}° · Máx ${analytics.maxTempC}°`
            : 'Sin datos',
      },
      {
        label: 'Humedad Promedio',
        value: analytics.avgHum !== null ? `${analytics.avgHum} %` : '—',
        sub:
          analytics.minHum !== null
            ? `Mín ${analytics.minHum}% · Máx ${analytics.maxHum}%`
            : 'Sin datos',
      },
      {
        label: 'Mediciones',
        value: String(analytics.total),
        sub: `${analytics.vesselCount} barco(s) · ${analytics.unassignedCount} pend.`,
      },
      {
        label: 'Cumplimiento Normal',
        value: analytics.total > 0 ? `${analytics.compliancePct}%` : '—',
        sub: `${analytics.alertCount} alerta(s) · ${analytics.warningCount} adv.`,
      },
    ];

    cards.forEach((c, idx) => {
      const x = margin + idx * (cardW + cardGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(229, 226, 220);
      doc.roundedRect(x, cursorY, cardW, cardH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 97, 90);
      doc.text(c.label, x + 3, cursorY + 5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(28, 27, 24);
      doc.text(c.value, x + 3, cursorY + 12.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 97, 90);
      doc.text(c.sub, x + 3, cursorY + 17.5);
    });

    cursorY += cardH + 5;

    // Two Vector Dashboard Charts side-by-side
    const leftChartW = contentWidth * 0.57;
    const rightChartW = contentWidth - leftChartW - 4;
    const chartBoxH = 48;

    // Left Chart: Dual Trend (Temp & Humidity)
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(229, 226, 220);
    doc.roundedRect(margin, cursorY, leftChartW, chartBoxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(28, 27, 24);
    doc.text('Evolución Térmica (°C) y Humedad (%)', margin + 3, cursorY + 5.5);

    // Legend
    doc.setDrawColor(224, 122, 95);
    doc.setLineWidth(0.7);
    doc.line(margin + leftChartW - 38, cursorY + 4.5, margin + leftChartW - 34, cursorY + 4.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 97, 90);
    doc.text('Temp', margin + leftChartW - 33, cursorY + 5.5);

    doc.setDrawColor(156, 179, 128);
    doc.line(margin + leftChartW - 21, cursorY + 4.5, margin + leftChartW - 17, cursorY + 4.5);
    doc.text('Hum', margin + leftChartW - 16, cursorY + 5.5);

    const plotX = margin + 9;
    const plotY = cursorY + 10;
    const plotW = leftChartW - 18;
    const plotH = 29;

    // Gridlines
    doc.setDrawColor(235, 232, 226);
    doc.setLineWidth(0.2);
    for (let g = 0; g <= 3; g++) {
      const gy = plotY + (g / 3) * plotH;
      doc.line(plotX, gy, plotX + plotW, gy);
    }

    const series = analytics.chronological;
    if (series.length > 0) {
      const tVals = series.map((r) => toCelsius(r.temperatura, r.unidadTemp));
      const tMin = Math.floor(Math.min(...tVals, 15) - 2);
      const tMax = Math.ceil(Math.max(...tVals, 32) + 2);
      const hMin = 10;
      const hMax = 95;

      doc.setFontSize(6);
      doc.setTextColor(120, 117, 110);
      doc.text(`${tMax}°`, margin + 2, plotY + 2);
      doc.text(`${tMin}°`, margin + 2, plotY + plotH);
      doc.text(`${hMax}%`, plotX + plotW + 1.5, plotY + 2);
      doc.text(`${hMin}%`, plotX + plotW + 1.5, plotY + plotH);

      const getX = (i: number) =>
        series.length <= 1 ? plotX + plotW / 2 : plotX + (i / (series.length - 1)) * plotW;
      const getTY = (v: number) =>
        plotY + plotH - Math.max(0, Math.min(1, (v - tMin) / Math.max(1, tMax - tMin))) * plotH;
      const getHY = (v: number) =>
        plotY + plotH - Math.max(0, Math.min(1, (v - hMin) / Math.max(1, hMax - hMin))) * plotH;

      // Humidity line
      doc.setDrawColor(156, 179, 128);
      doc.setLineWidth(0.55);
      for (let i = 1; i < series.length; i++) {
        doc.line(getX(i - 1), getHY(series[i - 1].humedad), getX(i), getHY(series[i].humedad));
      }
      // Temp line
      doc.setDrawColor(224, 122, 95);
      for (let i = 1; i < series.length; i++) {
        doc.line(getX(i - 1), getTY(tVals[i - 1]), getX(i), getTY(tVals[i]));
      }

      // Dots
      for (let i = 0; i < series.length; i++) {
        const px = getX(i);
        doc.setFillColor(156, 179, 128);
        doc.circle(px, getHY(series[i].humedad), 0.7, 'F');
        doc.setFillColor(224, 122, 95);
        doc.circle(px, getTY(tVals[i]), 0.7, 'F');
      }

      // First & Last date labels
      doc.setFontSize(6);
      doc.setTextColor(100, 97, 90);
      doc.text(`${series[0].fecha.slice(5)} ${series[0].hora}`, plotX, plotY + plotH + 4.5);
      if (series.length > 1) {
        const last = series[series.length - 1];
        doc.text(`${last.fecha.slice(5)} ${last.hora}`, plotX + plotW, plotY + plotH + 4.5, {
          align: 'right',
        });
      }
    } else {
      doc.setFontSize(7.5);
      doc.setTextColor(120, 117, 110);
      doc.text('Sin mediciones en el periodo', margin + leftChartW / 2, cursorY + 26, { align: 'center' });
    }

    // Right Chart: Location Comparison Bars
    const rightX = margin + leftChartW + 4;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(229, 226, 220);
    doc.roundedRect(rightX, cursorY, rightChartW, chartBoxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(28, 27, 24);
    doc.text('Comparativa por Silo / Bodega', rightX + 3, cursorY + 5.5);

    const locRows = analytics.byLocation.slice(0, 4);
    const barTrackW = rightChartW - 8;
    locRows.forEach((loc, idx) => {
      const ly = cursorY + 11 + idx * 9;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(28, 27, 24);
      doc.text(loc.location, rightX + 4, ly);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 97, 90);
      const valTxt = loc.count > 0 ? `${loc.avgTempC}°C · ${loc.avgHum}% (${loc.count})` : 'Sin datos';
      doc.text(valTxt, rightX + rightChartW - 4, ly, { align: 'right' });

      // Temp bar
      doc.setFillColor(240, 238, 232);
      doc.rect(rightX + 4, ly + 1.4, barTrackW, 1.8, 'F');
      if (loc.count > 0) {
        doc.setFillColor(212, 163, 115);
        doc.rect(rightX + 4, ly + 1.4, Math.min(barTrackW, (loc.avgTempC / 45) * barTrackW), 1.8, 'F');
      }

      // Hum bar
      doc.setFillColor(240, 238, 232);
      doc.rect(rightX + 4, ly + 3.7, barTrackW, 1.8, 'F');
      if (loc.count > 0) {
        doc.setFillColor(156, 179, 128);
        doc.rect(rightX + 4, ly + 3.7, Math.min(barTrackW, (loc.avgHum / 100) * barTrackW), 1.8, 'F');
      }
    });

    cursorY += chartBoxH + 6;
  }

  // Section 2: Solid Summary by Vessel & Location
  if (config.includeSummaryByGroup && analytics.byVesselAndLocation.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(28, 27, 24);
    doc.text(
      `${config.includeDashboard ? '2' : '1'}. Consolidado por Embarcación y Ubicación`,
      margin,
      cursorY
    );
    cursorY += 2.5;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      styles: {
        fontSize: 7.5,
        cellPadding: 2,
        textColor: [28, 27, 24],
        lineColor: [229, 226, 220],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [246, 245, 242],
        textColor: [28, 27, 24],
        fontStyle: 'bold',
      },
      head: [['Embarcación', 'Ubicación', 'Lecturas', 'Temp Prom', 'Mín / Máx', 'Hum Prom', 'Alertas']],
      body: analytics.byVesselAndLocation.map((row) => [
        row.barco,
        row.ubicacion,
        String(row.count),
        `${row.avgTempC} °C`,
        `${row.minTempC}° / ${row.maxTempC}°`,
        `${row.avgHum}%`,
        row.alertCount > 0 ? `${row.alertCount} alerta(s)` : '0',
      ]),
    });

    const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    cursorY = (lastAutoTable?.finalY ?? cursorY) + 6;
  }

  // Section 3: Detailed Measurements Table
  if (config.includeTable) {
    if (cursorY > pageHeight - 40) {
      doc.addPage();
      cursorY = 16;
    }

    const secNum =
      1 + (config.includeDashboard ? 1 : 0) + (config.includeSummaryByGroup && analytics.byVesselAndLocation.length > 0 ? 1 : 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(28, 27, 24);
    doc.text(`${secNum}. Detalle de Mediciones Auditadas`, margin, cursorY);
    cursorY += 2.5;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      styles: {
        fontSize: 7,
        cellPadding: 1.8,
        textColor: [28, 27, 24],
        lineColor: [229, 226, 220],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [28, 27, 24],
        textColor: [246, 245, 242],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [250, 249, 246],
      },
      head: [['ID', 'Fecha', 'Hora', 'Barco', 'Ubicación', 'Temp', 'Hum %', 'Observaciones', 'Estado']],
      body: filteredRecords.map((r) => [
        r.id,
        r.fecha,
        r.hora,
        r.barco,
        r.ubicacion,
        `${r.temperatura.toFixed(1)} ${r.unidadTemp}`,
        `${r.humedad.toFixed(1)}%`,
        r.observaciones || '—',
        r.estado,
      ]),
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 8) {
          const val = String(data.cell.raw);
          if (val === 'Alerta') {
            data.cell.styles.textColor = [156, 59, 34];
            data.cell.styles.fontStyle = 'bold';
          } else if (val === 'Advertencia') {
            data.cell.styles.textColor = [140, 97, 52];
            data.cell.styles.fontStyle = 'bold';
          } else {
            data.cell.styles.textColor = [46, 70, 24];
          }
        }
      },
    });

    const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    cursorY = (lastAutoTable?.finalY ?? cursorY) + 8;
  }

  // Section 4: Signatures
  if (config.includeSignatures) {
    if (cursorY > pageHeight - 34) {
      doc.addPage();
      cursorY = 20;
    }
    const sigW = (contentWidth - 16) / 2;
    doc.setDrawColor(163, 161, 153);
    doc.setLineWidth(0.3);
    doc.line(margin, cursorY + 12, margin + sigW, cursorY + 12);
    doc.line(margin + sigW + 16, cursorY + 12, margin + contentWidth, cursorY + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 97, 90);
    doc.text('Inspector / Control de Calidad', margin + sigW / 2, cursorY + 16.5, {
      align: 'center',
    });
    doc.text('Supervisor / Administrador de Terminal', margin + sigW + 16 + sigW / 2, cursorY + 16.5, {
      align: 'center',
    });
  }

  // Page numbers on every page
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 117, 110);
    doc.text(
      subtitleText || 'Reporte de Trazabilidad Térmica y Humedad',
      margin,
      pageHeight - 8
    );
    doc.text(`Página ${p} de ${pageCount}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  return doc;
}

export function downloadReportPdf(
  filteredRecords: InspectionRecord[],
  config: ReportFilterConfig
): void {
  const doc = buildReportPdfDoc(filteredRecords, config);
  const stamp = config.dateTo || getLocalDateString();
  doc.save(`TermoPuerto_Reporte_${stamp}.pdf`);
}
