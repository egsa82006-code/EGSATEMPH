import { CalendarInspectionEvent, InspectionRecord, LocationPoint } from '../types/inventory';

const SHEET_HEADERS = [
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

function recordToRow(r: InspectionRecord): (string | number)[] {
  return [
    r.id,
    r.fecha,
    r.hora,
    r.barco,
    r.ubicacion,
    r.temperatura,
    r.unidadTemp,
    r.humedad,
    r.observaciones || '—',
    r.estado,
  ];
}

export interface SheetSyncResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  rowCount: number;
}

export async function createAndPopulateSheet(
  accessToken: string,
  records: InspectionRecord[],
  title = `TermoPuerto - Bitácora Térmica (${new Date().toISOString().slice(0, 10)})`
): Promise<SheetSyncResult> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title,
      },
      sheets: [
        {
          properties: {
            title: 'Registros',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  if (!createRes.ok) {
    const errData = await createRes.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'No se pudo crear la hoja de cálculo en Google Sheets.');
  }

  const created = await createRes.json();
  const spreadsheetId = created.spreadsheetId as string;
  const spreadsheetUrl = created.spreadsheetUrl as string;
  const firstSheetTitle = created.sheets?.[0]?.properties?.title || 'Registros';

  await writeRowsToSheet(accessToken, spreadsheetId, firstSheetTitle, records);

  return {
    spreadsheetId,
    spreadsheetUrl,
    sheetTitle: firstSheetTitle,
    rowCount: records.length,
  };
}

export async function syncRecordsToExistingSheet(
  accessToken: string,
  spreadsheetIdInput: string,
  records: InspectionRecord[]
): Promise<SheetSyncResult> {
  const cleanId = extractSpreadsheetId(spreadsheetIdInput);

  // Fetch spreadsheet metadata first to identify actual tab name
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!metaRes.ok) {
    const errData = await metaRes.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'No se pudo leer la hoja de cálculo indicada.');
  }

  const meta = await metaRes.json();
  const sheetTitle = meta.sheets?.[0]?.properties?.title;
  if (!sheetTitle) {
    throw new Error('La hoja de cálculo no contiene pestañas válidas.');
  }

  await writeRowsToSheet(accessToken, cleanId, sheetTitle, records);

  return {
    spreadsheetId: cleanId,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${cleanId}`,
    sheetTitle,
    rowCount: records.length,
  };
}

async function writeRowsToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  records: InspectionRecord[]
): Promise<void> {
  const clearRange = `'${sheetTitle.replace(/'/g, "''")}'!A1:J5000`;
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    }
  );

  if (!clearRes.ok) {
    const errData = await clearRes.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'No se pudo limpiar el rango previo de Google Sheets.');
  }

  const values = [SHEET_HEADERS, ...records.map(recordToRow)];
  const updateRange = `'${sheetTitle.replace(/'/g, "''")}'!A1`;

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(updateRange)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: updateRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  if (!updateRes.ok) {
    const errData = await updateRes.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'Error al escribir registros en Google Sheets.');
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

export async function listInspectionCalendarEvents(
  accessToken: string
): Promise<CalendarInspectionEvent[]> {
  const now = new Date();
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 3);

  const params = new URLSearchParams({
    timeMin: weekAgo.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '20',
  });

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'No se pudieron obtener los eventos de Google Calendar.');
  }

  const data = await res.json();
  return Array.isArray(data.items) ? data.items : [];
}

export async function createInspectionRoundEvent(
  accessToken: string,
  input: {
    barco: string;
    ubicacion: LocationPoint;
    fecha: string;
    hora: string;
    duracionMinutos: number;
    notas: string;
  }
): Promise<CalendarInspectionEvent> {
  const startDate = new Date(`${input.fecha}T${input.hora}:00`);
  const endDate = new Date(startDate.getTime() + input.duracionMinutos * 60 * 1000);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const body = {
    summary: `Inspección Térmica: ${input.barco} · ${input.ubicacion}`,
    location: `${input.ubicacion} — Terminal Portuaria`,
    description:
      `Ronda programada de control de temperatura y humedad.\n` +
      `Barco: ${input.barco}\n` +
      `Ubicación: ${input.ubicacion}\n` +
      (input.notas ? `Notas: ${input.notas}` : ''),
    start: {
      dateTime: startDate.toISOString(),
      timeZone,
    },
    end: {
      dateTime: endDate.toISOString(),
      timeZone,
    },
  };

  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'No se pudo programar la ronda en Google Calendar.');
  }

  return await res.json();
}

export async function deleteInspectionRoundEvent(
  accessToken: string,
  eventId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok && res.status !== 204) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'No se pudo eliminar el evento de Google Calendar.');
  }
}
