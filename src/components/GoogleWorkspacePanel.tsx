import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Calendar,
  ExternalLink,
  FileSpreadsheet,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  initWorkspaceAuth,
  signInWithGoogleWorkspace,
  signOutWorkspace,
  getWorkspaceAccessToken,
} from '../lib/firebaseAuth';
import {
  SheetSyncResult,
  createAndPopulateSheet,
  createInspectionRoundEvent,
  deleteInspectionRoundEvent,
  listInspectionCalendarEvents,
  syncRecordsToExistingSheet,
} from '../services/googleWorkspace';
import {
  CalendarInspectionEvent,
  InspectionRecord,
  LOCATION_POINTS,
  LocationPoint,
  getLocalDateString,
  getLocalTimeString,
} from '../types/inventory';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ConfirmDialog } from './ConfirmDialog';

interface GoogleWorkspacePanelProps {
  records: InspectionRecord[];
  knownVessels: string[];
}

export const GoogleWorkspacePanel: React.FC<GoogleWorkspacePanelProps> = ({
  records,
  knownVessels,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Sheets state
  const [existingSheetInput, setExistingSheetInput] = useState('');
  const [sheetResult, setSheetResult] = useState<SheetSyncResult | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState('');

  // Calendar state
  const [events, setEvents] = useState<CalendarInspectionEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [calendarError, setCalendarError] = useState('');

  const [roundBarco, setRoundBarco] = useState(knownVessels[0] || 'MV Orion Leader');
  const [roundUbicacion, setRoundUbicacion] = useState<LocationPoint>('Silo 1');
  const [roundFecha, setRoundFecha] = useState(() => getLocalDateString());
  const [roundHora, setRoundHora] = useState(() => getLocalTimeString());
  const [roundDuracion, setRoundDuracion] = useState(30);
  const [roundNotas, setRoundNotas] = useState('');

  // Confirmation modal state
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    destructive?: boolean;
    action: (() => Promise<void>) | null;
  }>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirmar',
    action: null,
  });
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => {
    const unsubscribe = initWorkspaceAuth(
      (signedUser, token) => {
        setUser(signedUser);
        setAccessToken(token);
      },
      () => {
        setAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const loadCalendarEvents = async (token: string) => {
    setEventsLoading(true);
    setCalendarError('');
    try {
      const items = await listInspectionCalendarEvents(token);
      setEvents(items);
    } catch (err: unknown) {
      setCalendarError(err instanceof Error ? err.message : 'Error al consultar Google Calendar.');
    } finally {
      setEventsLoading(false);
    }
  };

  useEffect(() => {
    if (accessToken) {
      loadCalendarEvents(accessToken);
    }
  }, [accessToken]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      const result = await signInWithGoogleWorkspace();
      setUser(result.user);
      setAccessToken(result.accessToken);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la autenticación con Google.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutWorkspace();
    setUser(null);
    setAccessToken(null);
    setEvents([]);
    setSheetResult(null);
  };

  const runConfirmedAction = async () => {
    if (!confirmState.action) return;
    setConfirmLoading(true);
    try {
      await confirmState.action();
      setConfirmState((prev) => ({ ...prev, open: false, action: null }));
    } finally {
      setConfirmLoading(false);
    }
  };

  const requestCreateSheet = () => {
    if (!accessToken) return;
    setConfirmState({
      open: true,
      title: 'Crear y exportar a Google Sheets',
      description:
        'Se creará una nueva hoja de cálculo en su cuenta de Google Sheets con la tabla consolidada actual.',
      details: [
        `Registros a exportar: ${records.length}`,
        'Columnas: ID_Registro | Fecha | Hora | Barco | Ubicación | Temp | Unidad | Humedad_% | Observaciones | Estado',
      ],
      confirmLabel: 'Crear y Sincronizar',
      action: async () => {
        setSheetLoading(true);
        setSheetError('');
        try {
          const res = await createAndPopulateSheet(accessToken, records);
          setSheetResult(res);
          setExistingSheetInput(res.spreadsheetId);
        } catch (err: unknown) {
          setSheetError(err instanceof Error ? err.message : 'Error al sincronizar Google Sheets.');
        } finally {
          setSheetLoading(false);
        }
      },
    });
  };

  const requestUpdateExistingSheet = () => {
    if (!accessToken || !existingSheetInput.trim()) return;
    setConfirmState({
      open: true,
      title: 'Sobrescribir hoja en Google Sheets',
      description:
        'Esta acción limpiará y actualizará las filas de la primera pestaña de la hoja de cálculo seleccionada con los registros actuales.',
      details: [
        `Hoja destino: ${existingSheetInput.trim()}`,
        `Total de filas a escribir: ${records.length + 1} (incluyendo encabezados)`,
      ],
      confirmLabel: 'Sobrescribir Hoja',
      destructive: true,
      action: async () => {
        setSheetLoading(true);
        setSheetError('');
        try {
          const res = await syncRecordsToExistingSheet(accessToken, existingSheetInput, records);
          setSheetResult(res);
        } catch (err: unknown) {
          setSheetError(err instanceof Error ? err.message : 'Error al actualizar Google Sheets.');
        } finally {
          setSheetLoading(false);
        }
      },
    });
  };

  const requestScheduleRound = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !roundBarco.trim()) return;

    setConfirmState({
      open: true,
      title: 'Programar Ronda en Google Calendar',
      description: 'Se creará un evento de inspección en su calendario principal de Google.',
      details: [
        `Título: Inspección Térmica: ${roundBarco.trim()} · ${roundUbicacion}`,
        `Fecha y hora: ${roundFecha} ${roundHora} (${roundDuracion} min)`,
      ],
      confirmLabel: 'Agendar Ronda',
      action: async () => {
        setCalendarError('');
        try {
          await createInspectionRoundEvent(accessToken, {
            barco: roundBarco.trim(),
            ubicacion: roundUbicacion,
            fecha: roundFecha,
            hora: roundHora,
            duracionMinutos: roundDuracion,
            notas: roundNotas.trim(),
          });
          setRoundNotas('');
          await loadCalendarEvents(accessToken);
        } catch (err: unknown) {
          setCalendarError(err instanceof Error ? err.message : 'Error al agendar evento.');
        }
      },
    });
  };

  const requestDeleteEvent = (ev: CalendarInspectionEvent) => {
    if (!accessToken) return;
    setConfirmState({
      open: true,
      title: 'Eliminar ronda de Google Calendar',
      description: '¿Desea eliminar permanentemente este evento de su calendario?',
      details: [ev.summary || 'Evento sin título'],
      confirmLabel: 'Eliminar Evento',
      destructive: true,
      action: async () => {
        setCalendarError('');
        try {
          await deleteInspectionRoundEvent(accessToken, ev.id);
          await loadCalendarEvents(accessToken);
        } catch (err: unknown) {
          setCalendarError(err instanceof Error ? err.message : 'Error al eliminar evento.');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Connection Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Integración con Google Sheets y Google Calendar
          </h2>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
            {accessToken && user
              ? `Conectado como ${user.displayName || user.email} · Permisos activos para hojas de cálculo y calendario.`
              : 'Inicie sesión con su cuenta de Google para sincronizar la bitácora consolidada y programar rondas de inspección.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!accessToken ? (
            <GoogleSignInButton
              onClick={handleGoogleSignIn}
              disabled={authLoading}
              label={authLoading ? 'Conectando...' : 'Sign in with Google'}
            />
          ) : (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <LogOut className="h-4 w-4" />
              <span>Desconectar Cuenta</span>
            </button>
          )}
        </div>
      </section>

      {authError && (
        <div
          className="flex items-start gap-2 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#B91C1C] dark:text-[#F87171]"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{authError}</span>
        </div>
      )}

      {accessToken && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Google Sheets Sync */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827] lg:col-span-5">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="h-5 w-5 text-[#22C55E]" />
              <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Sincronización con Google Sheets
              </h3>
            </div>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Exporta las 10 columnas exactas de auditoría ({records.length} registros visibles).
            </p>

            <div className="mt-5 space-y-4">
              <button
                type="button"
                onClick={requestCreateSheet}
                disabled={sheetLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:opacity-50 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
              >
                <Plus className="h-4 w-4" />
                <span>{sheetLoading ? 'Sincronizando...' : 'Crear Nueva Hoja en Google Sheets'}</span>
              </button>

              <div className="border-t border-[#E2E8F0] pt-4 dark:border-[#1F2937]">
                <label
                  htmlFor="sheet-id-input"
                  className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  O actualizar una hoja existente (ID o URL de Google Sheets)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="sheet-id-input"
                    type="text"
                    value={existingSheetInput}
                    onChange={(e) => setExistingSheetInput(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    onClick={requestUpdateExistingSheet}
                    disabled={sheetLoading || !existingSheetInput.trim()}
                    className="shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                  >
                    Actualizar
                  </button>
                </div>
              </div>

              {sheetError && (
                <p className="text-xs font-medium text-[#B91C1C] dark:text-[#EF4444]" role="alert">
                  {sheetError}
                </p>
              )}

              {sheetResult && (
                <div className="rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/15 p-4 text-xs dark:border-[#22C55E]/30 dark:bg-[#22C55E]/10">
                  <div className="flex items-center gap-2 font-semibold text-[#15803D] dark:text-[#4ADE80]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Hoja sincronizada ({sheetResult.rowCount} registros)</span>
                  </div>
                  <p className="mt-1 font-mono text-[#334155] dark:text-[#CBD5E1]">
                    Pestaña: {sheetResult.sheetTitle}
                  </p>
                  <a
                    href={sheetResult.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 font-medium text-[#0F172A] underline underline-offset-2 dark:text-[#F1F5F9]"
                  >
                    <span>Abrir en Google Sheets</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
            </div>
          </section>

          {/* Google Calendar Inspection Rounds */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827] lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Calendar className="h-5 w-5 text-[#F59E0B]" />
                <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Rondas de Inspección en Google Calendar
                </h3>
              </div>
              <button
                type="button"
                onClick={() => loadCalendarEvents(accessToken)}
                disabled={eventsLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${eventsLoading ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>
            </div>

            <form onSubmit={requestScheduleRound} className="mt-5 grid gap-3 border-b border-[#E2E8F0] pb-5 dark:border-[#1F2937] sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Barco
                </label>
                <input
                  type="text"
                  required
                  value={roundBarco}
                  onChange={(e) => setRoundBarco(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Ubicación
                </label>
                <select
                  value={roundUbicacion}
                  onChange={(e) => setRoundUbicacion(e.target.value as LocationPoint)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                >
                  {LOCATION_POINTS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Fecha
                </label>
                <input
                  type="date"
                  required
                  value={roundFecha}
                  onChange={(e) => setRoundFecha(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Hora
                  </label>
                  <input
                    type="time"
                    required
                    value={roundHora}
                    onChange={(e) => setRoundHora(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Duración (min)
                  </label>
                  <select
                    value={roundDuracion}
                    onChange={(e) => setRoundDuracion(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 font-mono text-sm text-[#0F172A] outline-none dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
              </div>
              <div className="sm:col-span-2 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={roundNotas}
                  onChange={(e) => setRoundNotas(e.target.value)}
                  placeholder="Nota breve para el inspector (opcional)"
                  className="flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
                >
                  Programar Ronda
                </button>
              </div>
            </form>

            {calendarError && (
              <p className="mt-3 text-xs font-medium text-[#B91C1C] dark:text-[#EF4444]" role="alert">
                {calendarError}
              </p>
            )}

            <div className="mt-4 space-y-2">
              <h4 className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Próximas inspecciones y eventos en calendario
              </h4>
              {eventsLoading ? (
                <p className="py-4 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Cargando eventos de Google Calendar...
                </p>
              ) : events.length === 0 ? (
                <p className="py-4 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  No hay rondas programadas en los próximos días.
                </p>
              ) : (
                <ul className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                  {events.slice(0, 6).map((ev) => {
                    const startStr = ev.start?.dateTime
                      ? new Date(ev.start.dateTime).toLocaleString('es-CL', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : ev.start?.date || '';
                    return (
                      <li
                        key={ev.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {ev.summary || '(Sin título)'}
                          </p>
                          <p className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                            {startStr}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {ev.htmlLink && (
                            <a
                              href={ev.htmlLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
                              aria-label="Abrir evento en Google Calendar"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => requestDeleteEvent(ev)}
                            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#EF4444]/15 hover:text-[#B91C1C] dark:text-[#94A3B8] dark:hover:text-[#EF4444]"
                            aria-label="Eliminar evento"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        details={confirmState.details}
        confirmLabel={confirmState.confirmLabel}
        destructive={confirmState.destructive}
        loading={confirmLoading}
        onConfirm={runConfirmedAction}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false, action: null }))}
      />
    </div>
  );
};
