import * as XLSX from 'xlsx';
import { InspectionRecord } from '../types/inventory';

export function buildExportRows(records: InspectionRecord[]) {
  return records.map((r) => ({
    ID_Registro: r.id,
    Fecha: r.fecha,
    Hora: r.hora,
    Barco: r.barco,
    'Ubicación (Silo/Bodega)': r.ubicacion,
    Temperatura: r.temperatura,
    Unidad_Temp: r.unidadTemp,
    'Humedad_%': r.humedad,
    Observaciones: r.observaciones || '',
    Estado: r.estado,
  }));
}

export function downloadExcelWorkbook(records: InspectionRecord[], filenamePrefix = 'TermoPuerto_Bitacora'): void {
  const rows = buildExportRows(records);
  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [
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
    ],
  });

  worksheet['!cols'] = [
    { wch: 18 }, // ID_Registro
    { wch: 12 }, // Fecha
    { wch: 8 },  // Hora
    { wch: 22 }, // Barco
    { wch: 24 }, // Ubicación
    { wch: 13 }, // Temperatura
    { wch: 12 }, // Unidad_Temp
    { wch: 12 }, // Humedad_%
    { wch: 38 }, // Observaciones
    { wch: 14 }, // Estado
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Control_Termico');

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filenamePrefix}_${today}.xlsx`);
}

export function buildCsvContent(records: InspectionRecord[]): string {
  const headers = [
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
  ];

  const escapeCsv = (val: string | number): string => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.join(','),
    ...records.map((r) =>
      [
        r.id,
        r.fecha,
        r.hora,
        r.barco,
        r.ubicacion,
        r.temperatura,
        r.unidadTemp,
        r.humedad,
        r.observaciones || '',
        r.estado,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  return '\uFEFF' + lines.join('\n');
}

export function downloadCsvFile(records: InspectionRecord[], filenamePrefix = 'TermoPuerto_Bitacora'): void {
  const blob = new Blob([buildCsvContent(records)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `${filenamePrefix}_${today}.csv`);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}
