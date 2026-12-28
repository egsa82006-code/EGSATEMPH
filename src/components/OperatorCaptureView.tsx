import React, { useRef, useState } from 'react';
import {
  Camera,
  Upload,
  CheckCircle2,
  Thermometer,
  Droplets,
  Clock,
  Ship,
  RefreshCw,
  ImageIcon,
  AlertCircle,
} from 'lucide-react';
import {
  AlertThresholds,
  DEFAULT_ALERT_THRESHOLDS,
  ImageAnalysisResult,
  InspectionRecord,
  LOCATION_POINTS,
  LocationPoint,
  TempUnit,
  computeRecordStatus,
  getLocalDateString,
  getLocalTimeString,
} from '../types/inventory';
import { StatusLabel } from './StatusIndicator';
import type { CreateRecordInput } from '../services/firestoreRecords';
import { apiFetch } from '../lib/appSession';

interface OperatorCaptureViewProps {
  onRecordSaved: (record: InspectionRecord) => void;
  onCreateRecord?: (input: CreateRecordInput) => Promise<InspectionRecord>;
  knownVessels: string[];
  roleLabel: string;
  allowAssignment?: boolean;
  thresholds?: AlertThresholds;
}

const SAMPLE_INSTRUMENT_PATH = '/src/assets/images/sample_thermohygrometer_1796663372242.jpg';

const DEFAULT_VESSELS = [
  'MV Orion Leader',
  'MV Nordic Star',
  'MV Southern Cross',
  'MV Pacific Grain',
];

export const OperatorCaptureView: React.FC<OperatorCaptureViewProps> = ({
  onRecordSaved,
  onCreateRecord,
  knownVessels,
  roleLabel,
  allowAssignment = false,
  thresholds = DEFAULT_ALERT_THRESHOLDS,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [lastCompressed, setLastCompressed] = useState<{ base64: string; mimeType: string } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisInfo, setAnalysisInfo] = useState<ImageAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string>('');

  const [temperatura, setTemperatura] = useState<string>('');
  const [unidadTemp, setUnidadTemp] = useState<TempUnit>('°C');
  const [humedad, setHumedad] = useState<string>('');
  const [fecha, setFecha] = useState<string>(() => getLocalDateString());
  const [hora, setHora] = useState<string>(() => getLocalTimeString());

  const [barco, setBarco] = useState<string>('');
  const [ubicacion, setUbicacion] = useState<LocationPoint | ''>('');
  const [observaciones, setObservaciones] = useState<string>('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>('');
  const [lastSaved, setLastSaved] = useState<InspectionRecord | null>(null);

  const vesselSuggestions = Array.from(
    new Set([...knownVessels.filter((v) => v !== 'Sin asignar'), ...DEFAULT_VESSELS])
  ).slice(0, 6);

  const compressImageBlob = (blob: Blob): Promise<{ dataUrl: string; base64: string; mimeType: string }> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(blob);
      img.onload = () => {
        try {
          const maxDim = 800;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('No se pudo inicializar el procesador de imagen.');
          }
          ctx.drawImage(img, 0, 0, width, height);

          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.72);
          const base64Part = compressedDataUrl.split(',')[1] || '';
          URL.revokeObjectURL(objectUrl);
          resolve({
            dataUrl: compressedDataUrl,
            base64: base64Part,
            mimeType: 'image/jpeg',
          });
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('No se pudo leer el archivo de imagen seleccionado.'));
      };
      img.src = objectUrl;
    });
  };

  const analyzeBase64Image = async (base64Data: string, mimeType: string) => {
    setAnalyzing(true);
    setAnalysisError('');
    setLastCompressed({ base64: base64Data, mimeType });
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 16000);
    try {
      const res = await apiFetch('/api/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType,
        }),
      });
      const rawText = await res.text();
      let data: { error?: string; analysis?: ImageAnalysisResult } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          res.status === 413
            ? 'La imagen supera el límite permitido por la red. Intente con una foto más liviana.'
            : res.status === 504
            ? 'El servidor tardó demasiado en responder (HTTP 504).'
            : `El servidor devolvió una respuesta no válida (HTTP ${res.status}).`
        );
      }
      if (!res.ok || !data?.analysis) {
        throw new Error(data?.error || 'Error al analizar la imagen.');
      }

      const result = data.analysis;
      setAnalysisInfo(result);

      if (result.temperatura !== null && !Number.isNaN(result.temperatura)) {
        setTemperatura(String(result.temperatura));
      }
      if (result.unidadTemp === '°C' || result.unidadTemp === '°F') {
        setUnidadTemp(result.unidadTemp);
      }
      if (result.humedad !== null && !Number.isNaN(result.humedad)) {
        setHumedad(String(result.humedad));
      }
      setFecha(
        result.fechaDetectada && /^\d{4}-\d{2}-\d{2}$/.test(result.fechaDetectada)
          ? result.fechaDetectada
          : getLocalDateString()
      );
      setHora(
        result.horaDetectada && /^\d{2}:\d{2}$/.test(result.horaDetectada)
          ? result.horaDetectada
          : getLocalTimeString()
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setAnalysisError('La lectura automática excedió el tiempo de espera.');
      } else {
        const msg = err instanceof Error ? err.message : 'No se pudo extraer la lectura automáticamente.';
        setAnalysisError(msg);
      }
    } finally {
      window.clearTimeout(timeoutId);
      setAnalyzing(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setSaveError('');
    setLastSaved(null);
    setAnalysisError('');
    try {
      const compressed = await compressImageBlob(file);
      setPreviewUrl(compressed.dataUrl);
      await analyzeBase64Image(compressed.base64, compressed.mimeType);
    } catch (err: unknown) {
      setAnalysisError(err instanceof Error ? err.message : 'Error al procesar la fotografía.');
    }
  };

  const handleUseSamplePhoto = async () => {
    setSaveError('');
    setLastSaved(null);
    setAnalyzing(true);
    setAnalysisError('');
    try {
      const res = await fetch(SAMPLE_INSTRUMENT_PATH);
      const blob = await res.blob();
      const compressed = await compressImageBlob(blob);
      setPreviewUrl(compressed.dataUrl);
      await analyzeBase64Image(compressed.base64, compressed.mimeType);
    } catch {
      setAnalyzing(false);
      setAnalysisError('No se pudo cargar la imagen de muestra.');
    }
  };

  const handleSyncSystemClock = () => {
    const now = new Date();
    setFecha(getLocalDateString(now));
    setHora(getLocalTimeString(now));
  };

  const handleResetForm = () => {
    setPreviewUrl('');
    setLastCompressed(null);
    setAnalysisInfo(null);
    setAnalysisError('');
    setTemperatura('');
    setUnidadTemp('°C');
    setHumedad('');
    setFecha(getLocalDateString());
    setHora(getLocalTimeString());
    setBarco('');
    setUbicacion('');
    setObservaciones('');
    setSaveError('');
  };

  const parsedTemp = Number(temperatura);
  const parsedHum = Number(humedad);
  const hasValidReadings =
    temperatura.trim() !== '' &&
    humedad.trim() !== '' &&
    !Number.isNaN(parsedTemp) &&
    !Number.isNaN(parsedHum) &&
    parsedHum >= 0 &&
    parsedHum <= 100;

  const isFormComplete = hasValidReadings;

  const previewStatus = hasValidReadings
    ? computeRecordStatus(parsedTemp, unidadTemp, parsedHum, thresholds)
    : null;

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormComplete) {
      setSaveError('Complete los valores de temperatura y humedad relativa (0% a 100%).');
      return;
    }

    setSaving(true);
    setSaveError('');
    try {
      const payload: CreateRecordInput = {
        fecha,
        hora,
        barco: allowAssignment && barco.trim() ? barco.trim() : 'Sin asignar',
        ubicacion: ubicacion || 'Sin asignar',
        temperatura: parsedTemp,
        unidadTemp,
        humedad: parsedHum,
        observaciones: allowAssignment ? observaciones.trim() : '',
        capturadoPor: roleLabel,
        tipoInstrumento: analysisInfo?.tipoInstrumento,
      };

      let saved: InspectionRecord;
      if (onCreateRecord) {
        saved = await onCreateRecord(payload);
      } else {
        const res = await apiFetch('/api/records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Error al guardar el registro.');
        }
        saved = data.record as InspectionRecord;
      }

      setLastSaved(saved);
      onRecordSaved(saved);
      handleResetForm();
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'No se pudo guardar el registro.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header Intro */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5 dark:border-[#1F2937]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Captura de Medición en Campo
          </h1>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
            {allowAssignment
              ? 'Fotografíe el instrumento para extraer temperatura y humedad automáticamente y asigne opcionalmente el barco y ubicación.'
              : 'Fotografíe el instrumento para extraer temperatura y humedad automáticamente e indique opcionalmente el silo o bodega para el administrador.'}
          </p>
        </div>
        <div className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
          {fecha} · {hora}
        </div>
      </div>

      {/* Confirmation Banner after save */}
      {lastSaved && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/15 px-5 py-4 text-sm dark:border-[#22C55E]/30 dark:bg-[#22C55E]/10"
          role="status"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
            <div>
              <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Medición guardada correctamente · <span className="font-mono">{lastSaved.id}</span>
              </p>
              <p className="mt-0.5 text-xs text-[#334155] dark:text-[#CBD5E1]">
                {lastSaved.temperatura}
                {lastSaved.unidadTemp} · {lastSaved.humedad}% HR · {lastSaved.fecha} {lastSaved.hora} ·{' '}
                {lastSaved.barco === 'Sin asignar'
                  ? lastSaved.ubicacion !== 'Sin asignar'
                    ? `${lastSaved.ubicacion} · Pendiente de asignar barco`
                    : 'Pendiente de asignación por Administrador'
                  : `${lastSaved.barco} (${lastSaved.ubicacion})`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLastSaved(null)}
            className="text-xs font-medium text-[#15803D] underline-offset-2 hover:underline dark:text-[#4ADE80]"
          >
            Ocultar aviso
          </button>
        </div>
      )}

      <form onSubmit={handleSaveRecord} className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Step 1 & Step 2 */}
        <div className="space-y-6 lg:col-span-7">
          {/* Paso 1: Evidencia Fotográfica */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  01. Evidencia Fotográfica del Instrumento
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Pantalla LCD, dial analógico o bitácora manuscrita
                </p>
              </div>
              <button
                type="button"
                onClick={handleUseSamplePhoto}
                disabled={analyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-50 dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Probar con foto de muestra</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelected(file);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelected(file);
                e.target.value = '';
              }}
            />

            {!previewUrl ? (
              <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-6 py-10 text-center dark:border-[#334155] dark:bg-[#0B1120]">
                <Camera className="h-8 w-8 text-[#64748B] dark:text-[#94A3B8]" />
                <p className="mt-3 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  Suba o tome una fotografía del termohigrómetro
                </p>
                <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  La lectura se extraerá automáticamente al cargar la imagen
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
                  >
                    <Camera className="h-4 w-4" />
                    <span>Tomar Foto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Subir Imagen</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#0B1120] dark:border-[#1F2937]">
                  <img
                    src={previewUrl}
                    alt="Evidencia fotográfica del instrumento de medición"
                    referrerPolicy="no-referrer"
                    className="max-h-72 w-full object-contain"
                  />
                  {analyzing && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 text-white backdrop-blur-[1px]">
                      <RefreshCw className="h-6 w-6 animate-spin" />
                      <span className="mt-2 text-sm font-medium">
                        Analizando pantalla e identificando unidades...
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">
                    {analysisInfo
                      ? `${analysisInfo.tipoInstrumento} · Confianza ${analysisInfo.confianza}${
                          analysisInfo.notasLectura ? ` · ${analysisInfo.notasLectura}` : ''
                        }`
                      : 'Imagen cargada lista para verificación'}
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-medium text-[#0F172A] underline underline-offset-2 dark:text-[#F1F5F9]"
                  >
                    Cambiar foto
                  </button>
                </div>
              </div>
            )}

            {analysisError && (
              <div
                className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#B91C1C] dark:text-[#F87171]"
                role="alert"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{analysisError} Puede ingresar o corregir los valores manualmente abajo.</span>
                </div>
                {lastCompressed && !analyzing && (
                  <button
                    type="button"
                    onClick={() => analyzeBase64Image(lastCompressed.base64, lastCompressed.mimeType)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#EF4444]/50 bg-white px-2.5 py-1 font-semibold text-[#B91C1C] transition-colors hover:bg-[#F8FAFC] dark:bg-[#111827] dark:text-[#F87171]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Reintentar OCR</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Paso 2: Extracción Automática (IA) y Verificación */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  02. Lectura Extraída y Marca Temporal
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Verifique o ajuste los valores detectados antes de confirmar
                </p>
              </div>
              <button
                type="button"
                onClick={handleSyncSystemClock}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Usar fecha/hora actual</span>
              </button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="temp-input"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  <Thermometer className="h-3.5 w-3.5" />
                  <span>Temperatura</span>
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="temp-input"
                    type="number"
                    step="0.1"
                    required
                    value={temperatura}
                    onChange={(e) => setTemperatura(e.target.value)}
                    placeholder="24.8"
                    className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-base font-medium text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                  />
                  <div className="flex shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#1F2937] dark:bg-[#0B1120]">
                    {(['°C', '°F'] as TempUnit[]).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => setUnidadTemp(unit)}
                        className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                          unidadTemp === unit
                            ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                            : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="hum-input"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  <Droplets className="h-3.5 w-3.5" />
                  <span>Humedad Relativa (%)</span>
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="hum-input"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    required
                    value={humedad}
                    onChange={(e) => setHumedad(e.target.value)}
                    placeholder="61.4"
                    className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 pr-12 font-mono text-base font-medium text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                    % HR
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="fecha-input"
                  className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Fecha de Lectura
                </label>
                <input
                  id="fecha-input"
                  type="date"
                  required
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                />
              </div>

              <div>
                <label
                  htmlFor="hora-input"
                  className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                >
                  Hora de Lectura
                </label>
                <input
                  id="hora-input"
                  type="time"
                  required
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Silo/Location + Confirmation */}
        <div className="space-y-6 lg:col-span-5">
          {allowAssignment ? (
            <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
              <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                03. Asignación Operativa (Opcional)
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Puede asignar el barco ahora o dejarlo pendiente en la bandeja de asignaciones
              </p>

              <div className="mt-5 space-y-5">
                <div>
                  <label
                    htmlFor="barco-input"
                    className="flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                  >
                    <Ship className="h-3.5 w-3.5" />
                    <span>Barco / Embarcación</span>
                  </label>
                  <input
                    id="barco-input"
                    type="text"
                    value={barco}
                    onChange={(e) => setBarco(e.target.value)}
                    placeholder="Dejar vacío para asignar después"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {vesselSuggestions.map((vessel) => (
                      <button
                        key={vessel}
                        type="button"
                        onClick={() => setBarco(barco === vessel ? '' : vessel)}
                        className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                          barco === vessel
                            ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                        }`}
                      >
                        {vessel}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Ubicación / Punto de Extracción
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2.5">
                    {LOCATION_POINTS.map((point) => {
                      const active = ubicacion === point;
                      return (
                        <button
                          key={point}
                          type="button"
                          onClick={() => setUbicacion(active ? '' : point)}
                          className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                            active
                              ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]'
                          }`}
                        >
                          {point}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="obs-input"
                    className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                  >
                    Observación de la extracción (Opcional)
                  </label>
                  <textarea
                    id="obs-input"
                    rows={2}
                    maxLength={240}
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                    placeholder="Ej. Sin presencia de condensación en tapa de escotilla..."
                    className="mt-1.5 w-full resize-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                  />
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
              <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                03. Silo o Bodega de la Medición
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Seleccione de qué silo o bodega proviene la lectura que enviará al administrador
              </p>

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {LOCATION_POINTS.map((point) => {
                  const active = ubicacion === point;
                  return (
                    <button
                      key={point}
                      type="button"
                      onClick={() => setUbicacion(active ? '' : point)}
                      className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#F1F5F9] dark:text-[#0B1120]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {point}
                    </button>
                  );
                })}
              </div>
              {ubicacion && (
                <button
                  type="button"
                  onClick={() => setUbicacion('')}
                  className="mt-2.5 text-xs font-medium text-[#64748B] underline underline-offset-2 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
                >
                  Dejar sin asignar ubicación
                </button>
              )}
            </section>
          )}

          {/* Resumen de Confirmación */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                04. Resumen de Confirmación
              </h2>
              {previewStatus && <StatusLabel status={previewStatus} />}
            </div>

            <dl className="mt-4 divide-y divide-[#E2E8F0] text-sm dark:divide-[#1F2937]">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#64748B] dark:text-[#94A3B8]">Lectura Térmica</dt>
                <dd className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {hasValidReadings ? `${parsedTemp.toFixed(1)} ${unidadTemp}` : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#64748B] dark:text-[#94A3B8]">Humedad Relativa</dt>
                <dd className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {hasValidReadings ? `${parsedHum.toFixed(1)} %` : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#64748B] dark:text-[#94A3B8]">Fecha y Hora</dt>
                <dd className="font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9]">
                  {fecha} · {hora}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#64748B] dark:text-[#94A3B8]">Barco</dt>
                <dd className={allowAssignment ? 'font-medium text-[#0F172A] dark:text-[#F1F5F9]' : 'text-xs font-medium text-[#64748B] dark:text-[#94A3B8]'}>
                  {allowAssignment ? barco.trim() || 'Por asignar' : 'A cargo de Administración'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#64748B] dark:text-[#94A3B8]">Silo / Ubicación</dt>
                <dd className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  {ubicacion || 'Por asignar'}
                </dd>
              </div>
            </dl>

            {saveError && (
              <p className="mt-3 text-xs font-medium text-[#B91C1C] dark:text-[#EF4444]" role="alert">
                {saveError}
              </p>
            )}

            <div className="mt-5 flex items-center gap-3">
              <button
                type="submit"
                disabled={saving || !isFormComplete}
                className="flex-1 rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
              >
                {saving ? 'Guardando...' : 'Guardar Registro'}
              </button>
              <button
                type="button"
                onClick={handleResetForm}
                disabled={saving}
                className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm font-medium text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
              >
                Limpiar
              </button>
            </div>
          </section>
        </div>
      </form>
    </div>
  );
};
