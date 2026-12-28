import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Droplets,
  RotateCcw,
  Save,
  Thermometer,
} from 'lucide-react';
import {
  AlertThresholds,
  DEFAULT_ALERT_THRESHOLDS,
  InspectionRecord,
  computeRecordStatus,
  validateAlertThresholds,
} from '../types/inventory';

interface SettingsViewProps {
  thresholds: AlertThresholds;
  records: InspectionRecord[];
  isFirestoreActive: boolean;
  onSaveThresholds: (
    next: AlertThresholds,
    recalculate: boolean
  ) => Promise<{ updatedCount: number }>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  thresholds,
  records,
  isFirestoreActive,
  onSaveThresholds,
}) => {
  const [tempAlertMin, setTempAlertMin] = useState(String(thresholds.tempAlertMin));
  const [tempWarningMax, setTempWarningMax] = useState(String(thresholds.tempWarningMax));
  const [tempAlertMax, setTempAlertMax] = useState(String(thresholds.tempAlertMax));
  const [humWarningMax, setHumWarningMax] = useState(String(thresholds.humWarningMax));
  const [humAlertMax, setHumAlertMax] = useState(String(thresholds.humAlertMax));
  const [recalculate, setRecalculate] = useState(true);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const validation = useMemo(() => {
    return validateAlertThresholds({
      tempAlertMin,
      tempWarningMax,
      tempAlertMax,
      humWarningMax,
      humAlertMax,
    });
  }, [tempAlertMin, tempWarningMax, tempAlertMax, humWarningMax, humAlertMax]);

  const impactPreview = useMemo(() => {
    if (!validation.valid) return null;
    let changed = 0;
    let normalCount = 0;
    let warningCount = 0;
    let alertCount = 0;
    for (const r of records) {
      const next = computeRecordStatus(r.temperatura, r.unidadTemp, r.humedad, validation.thresholds);
      if (next !== r.estado) changed++;
      if (next === 'Normal') normalCount++;
      else if (next === 'Advertencia') warningCount++;
      else alertCount++;
    }
    return { changed, normalCount, warningCount, alertCount };
  }, [records, validation]);

  const handleRestoreDefaults = () => {
    setTempAlertMin(String(DEFAULT_ALERT_THRESHOLDS.tempAlertMin));
    setTempWarningMax(String(DEFAULT_ALERT_THRESHOLDS.tempWarningMax));
    setTempAlertMax(String(DEFAULT_ALERT_THRESHOLDS.tempAlertMax));
    setHumWarningMax(String(DEFAULT_ALERT_THRESHOLDS.humWarningMax));
    setHumAlertMax(String(DEFAULT_ALERT_THRESHOLDS.humAlertMax));
    setError('');
    setSuccess('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    setSaving(true);
    try {
      const { updatedCount } = await onSaveThresholds(validation.thresholds, recalculate);
      setSuccess(
        recalculate
          ? `Configuración guardada en ${isFirestoreActive ? 'Firestore' : 'almacenamiento local'}. Se recalcularon ${updatedCount} medición(es) anterior(es).`
          : `Configuración guardada en ${isFirestoreActive ? 'Firestore' : 'almacenamiento local'}. Se aplicará a las nuevas mediciones.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-4 dark:border-[#1F2937]">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Configuraciones
          </h1>
          <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Define los umbrales de alerta y advertencia para temperatura y humedad en{' '}
            {isFirestoreActive ? 'la nube (Firestore)' : 'almacenamiento local'}.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRestoreDefaults}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Restaurar por defecto</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Temperatura */}
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3 dark:border-[#1F2937]">
              <Thermometer className="h-4 w-4 text-[#3B82F6]" />
              <h2 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Umbrales de Temperatura (°C)
              </h2>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cfg-temp-min"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Mínima Alerta (°C)
                </label>
                <input
                  id="cfg-temp-min"
                  type="number"
                  step="0.5"
                  required
                  value={tempAlertMin}
                  onChange={(e) => setTempAlertMin(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
                <p className="mt-1 text-[11px] text-[#B91C1C] dark:text-[#F87171]">
                  Menor a {tempAlertMin || '—'} °C → Alerta
                </p>
              </div>

              <div>
                <label
                  htmlFor="cfg-temp-warn"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Advertencia desde (°C)
                </label>
                <input
                  id="cfg-temp-warn"
                  type="number"
                  step="0.5"
                  required
                  value={tempWarningMax}
                  onChange={(e) => setTempWarningMax(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
                <p className="mt-1 text-[11px] text-[#B45309] dark:text-[#FBBF24]">
                  Mayor a {tempWarningMax || '—'} °C → Advertencia
                </p>
              </div>

              <div>
                <label
                  htmlFor="cfg-temp-alert"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Máxima Alerta (°C)
                </label>
                <input
                  id="cfg-temp-alert"
                  type="number"
                  step="0.5"
                  required
                  value={tempAlertMax}
                  onChange={(e) => setTempAlertMax(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
                <p className="mt-1 text-[11px] text-[#B91C1C] dark:text-[#F87171]">
                  Mayor a {tempAlertMax || '—'} °C → Alerta
                </p>
              </div>
            </div>

            {validation.valid && (
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-xs dark:border-[#1F2937] dark:bg-[#0B1120]">
                <span className="text-[#15803D] dark:text-[#4ADE80]">
                  Normal: {validation.thresholds.tempAlertMin}–{validation.thresholds.tempWarningMax} °C
                </span>
                <span className="text-[#B45309] dark:text-[#FBBF24]">
                  Advertencia: &gt;{validation.thresholds.tempWarningMax}–{validation.thresholds.tempAlertMax} °C
                </span>
                <span className="text-[#B91C1C] dark:text-[#F87171]">
                  Alerta: &lt;{validation.thresholds.tempAlertMin} °C o &gt;{validation.thresholds.tempAlertMax} °C
                </span>
              </div>
            )}
          </section>

          {/* Humedad */}
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3 dark:border-[#1F2937]">
              <Droplets className="h-4 w-4 text-[#22C55E]" />
              <h2 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Umbrales de Humedad (%)
              </h2>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="cfg-hum-warn"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Advertencia desde (%)
                </label>
                <input
                  id="cfg-hum-warn"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  required
                  value={humWarningMax}
                  onChange={(e) => setHumWarningMax(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
                <p className="mt-1 text-[11px] text-[#B45309] dark:text-[#FBBF24]">
                  Mayor a {humWarningMax || '—'}% → Advertencia
                </p>
              </div>

              <div>
                <label
                  htmlFor="cfg-hum-alert"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Alerta desde (%)
                </label>
                <input
                  id="cfg-hum-alert"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  required
                  value={humAlertMax}
                  onChange={(e) => setHumAlertMax(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
                <p className="mt-1 text-[11px] text-[#B91C1C] dark:text-[#F87171]">
                  Mayor a {humAlertMax || '—'}% → Alerta
                </p>
              </div>
            </div>

            {validation.valid && (
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-xs dark:border-[#1F2937] dark:bg-[#0B1120]">
                <span className="text-[#15803D] dark:text-[#4ADE80]">
                  Normal: ≤ {validation.thresholds.humWarningMax}%
                </span>
                <span className="text-[#B45309] dark:text-[#FBBF24]">
                  Advertencia: &gt;{validation.thresholds.humWarningMax}%–{validation.thresholds.humAlertMax}%
                </span>
                <span className="text-[#B91C1C] dark:text-[#F87171]">
                  Alerta: &gt;{validation.thresholds.humAlertMax}%
                </span>
              </div>
            )}
          </section>
        </div>

        {/* Vista previa de impacto sobre mediciones anteriores */}
        <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Aplicación a mediciones anteriores
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Las mediciones en °F se convierten automáticamente a °C antes de evaluar el estado.
              </p>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#E2E8F0]">
              <input
                type="checkbox"
                checked={recalculate}
                onChange={(e) => setRecalculate(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
              />
              <span>Recalcular todas las mediciones anteriores al guardar</span>
            </label>
          </div>

          {impactPreview && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 dark:border-[#1F2937] dark:bg-[#0B1120]">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Cambiarán de estado
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                  {impactPreview.changed}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 dark:border-[#1F2937] dark:bg-[#0B1120]">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Normal</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                  {impactPreview.normalCount}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 dark:border-[#1F2937] dark:bg-[#0B1120]">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Advertencia</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                  {impactPreview.warningCount}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 dark:border-[#1F2937] dark:bg-[#0B1120]">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Alerta</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                  {impactPreview.alertCount}
                </div>
              </div>
            </div>
          )}

          {!validation.valid && (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{validation.error}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-3.5 py-2.5 text-xs text-[#15803D] dark:text-[#4ADE80]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={saving || !validation.valid}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              <Save className="h-4 w-4" />
              <span>
                {saving
                  ? 'Guardando y recalculando...'
                  : recalculate && impactPreview && impactPreview.changed > 0
                  ? `Guardar y recalcular (${impactPreview.changed})`
                  : 'Guardar configuración'}
              </span>
            </button>
          </div>
        </section>
      </form>
    </div>
  );
};
