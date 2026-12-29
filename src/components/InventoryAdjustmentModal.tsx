import React, { useMemo, useState } from 'react';
import { AlertCircle, SlidersHorizontal, X } from 'lucide-react';
import {
  InventoryClient,
  InventoryEntry,
  InventoryEntryMode,
  WeightUnit,
  computeEntryMeasurement,
  formatInventoryClientLabel,
  formatNumber,
  formatQq,
  formatSignedQq,
} from '../types/rawMaterialInventory';

interface InventoryAdjustmentModalProps {
  open: boolean;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  defaultUnit: WeightUnit;
  defaultBagWeight?: number;
  currentTotalQq: number;
  onClose: () => void;
  onConfirm: (entry: InventoryEntry) => Promise<void>;
}

const REASON_PRESETS = [
  'Corrección de conteo',
  'Merma por humedad',
  'Sacos dañados',
  'Reconteo de bodega',
];

export const InventoryAdjustmentModal: React.FC<InventoryAdjustmentModalProps> = ({
  open,
  codigo,
  nombre,
  cliente,
  defaultUnit,
  defaultBagWeight,
  currentTotalQq,
  onClose,
  onConfirm,
}) => {
  const [signo, setSigno] = useState<1 | -1>(1);
  const [modo, setModo] = useState<InventoryEntryMode>('direct');
  const [tarimas, setTarimas] = useState('1');
  const [bolsas, setBolsas] = useState('1');
  const [cantidad, setCantidad] = useState(defaultBagWeight ? String(defaultBagWeight) : '');
  const [unidad, setUnidad] = useState<WeightUnit>(defaultUnit);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const preview = useMemo(() => {
    const qtyNum = Number(cantidad);
    const bagsNum = Number(bolsas);
    const palletsNum = Number(tarimas);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) return null;
    if (modo === 'bags' && (!Number.isFinite(bagsNum) || bagsNum <= 0)) return null;
    if (modo === 'pallets' && (!Number.isFinite(palletsNum) || palletsNum <= 0 || !Number.isFinite(bagsNum) || bagsNum <= 0)) {
      return null;
    }
    return computeEntryMeasurement({
      modo,
      cantidad: qtyNum,
      bolsas: modo === 'direct' ? undefined : bagsNum,
      tarimas: modo === 'pallets' ? palletsNum : undefined,
      unidad,
      signo,
    });
  }, [cantidad, bolsas, tarimas, modo, unidad, signo]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!preview) {
      setError('Ingrese valores numéricos mayores que cero.');
      return;
    }
    if (!motivo.trim()) {
      setError('Indique el motivo del ajuste para mantener trazabilidad en el cierre.');
      return;
    }
    setBusy(true);
    try {
      const entry: InventoryEntry = {
        id: `ADJ-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        codigo,
        nombre,
        ...(cliente ? { cliente } : {}),
        tipo: 'adjustment',
        modo,
        signo,
        ...(modo === 'pallets' ? { tarimas: Number(tarimas) } : {}),
        ...(modo !== 'direct' ? { bolsas: Number(bolsas) } : {}),
        cantidad: Number(cantidad),
        unidad,
        totalKg: preview.totalKg,
        totalLb: preview.totalLb,
        totalQq: preview.totalQq,
        resumenOriginal: preview.resumenOriginal,
        motivo: motivo.trim().slice(0, 240),
        createdAt: new Date().toISOString(),
      };
      await onConfirm(entry);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el ajuste.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-inventory-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-xl border border-[#E2E8F0] bg-white shadow-xl dark:border-[#1F2937] dark:bg-[#111827]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1F2937]">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24]" />
            <div>
              <h2
                id="adjust-inventory-title"
                className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                Registrar Ajuste — {cliente ? `${formatInventoryClientLabel(cliente)} · ` : ''}
                {codigo}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                {nombre} · Actual: <span className="font-mono">{formatQq(currentTotalQq)} qq</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Tipo de ajuste (+ / -) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSigno(1)}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                signo === 1
                  ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#15803D] dark:text-[#4ADE80]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]'
              }`}
            >
              + Sumar (Sobrante / Ingreso)
            </button>
            <button
              type="button"
              onClick={() => setSigno(-1)}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                signo === -1
                  ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#B91C1C] dark:text-[#F87171]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]'
              }`}
            >
              − Restar (Merma / Corrección)
            </button>
          </div>

          {/* Modo de captura */}
          <div className="flex gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#1F2937] dark:bg-[#0B1120]">
            {(
              [
                ['direct', 'Peso directo'],
                ['bags', 'Por bolsas'],
                ['pallets', 'Por tarimas'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setModo(val)}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  modo === val
                    ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {modo === 'pallets' && (
              <div>
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Tarimas
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={tarimas}
                  onChange={(e) => setTarimas(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
            )}
            {modo !== 'direct' && (
              <div>
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  {modo === 'pallets' ? 'Bolsas / tarima' : 'Bolsas'}
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={bolsas}
                  onChange={(e) => setBolsas(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
                />
              </div>
            )}
            <div className={modo === 'direct' ? 'sm:col-span-2' : ''}>
              <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                {modo === 'direct' ? 'Cantidad a ajustar' : 'Peso por bolsa'}
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                required
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                placeholder="Ej. 45"
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Unidad
              </label>
              <div className="mt-1 flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-[#1F2937] dark:bg-[#0B1120]">
                {(['lb', 'kg', 'qq'] as WeightUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnidad(u)}
                    className={`flex-1 rounded-md py-1.5 font-mono text-xs font-semibold transition-colors ${
                      unidad === u
                        ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                        : 'text-[#64748B] dark:text-[#94A3B8]'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {preview && (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs dark:border-[#1F2937] dark:bg-[#0B1120]">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="text-[#64748B] dark:text-[#94A3B8]">
                  {formatNumber(Math.abs(preview.totalKg))} kg → {formatNumber(Math.abs(preview.totalLb))} lb
                </span>
                <span
                  className={`font-semibold ${
                    signo === 1
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : 'text-[#B91C1C] dark:text-[#F87171]'
                  }`}
                >
                  Ajuste: {formatSignedQq(preview.totalQq)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Nuevo total proyectado:{' '}
                <strong className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                  {formatQq(currentTotalQq + preview.totalQq)} qq
                </strong>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="adj-reason"
              className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
            >
              Motivo del ajuste *
            </label>
            <input
              id="adj-reason"
              type="text"
              required
              maxLength={240}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej. Reconteo físico de bodega sur..."
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#3B82F6] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9]"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMotivo(preset)}
                  className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[11px] text-[#64748B] hover:text-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#B91C1C] dark:text-[#F87171]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3.5 dark:border-[#1F2937]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !preview}
            className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-40 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
          >
            {busy ? 'Guardando...' : 'Aplicar ajuste'}
          </button>
        </div>
      </form>
    </div>
  );
};
