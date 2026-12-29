import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  INVENTORY_CLIENTS,
  InventoryClient,
  InventoryClientFilter,
  InventoryEntryMode,
  KG_TO_LB_FACTOR,
  RawMaterial,
  WeeklyInventoryEntry,
  WeightUnit,
  computeEntryMeasurement,
  formatInventoryClientLabel,
  formatNumber,
  formatQq,
  formatWeekLabel,
  getIsoWeekKey,
  getWeekDateOptions,
  round4,
  sortRawMaterials,
} from '../types/rawMaterialInventory';

export interface CreateWeeklyEntryPayload {
  id: string;
  weekKey: string;
  codigo: string;
  nombre: string;
  cliente?: InventoryClient;
  pendienteCatalogo: boolean;
  modo: InventoryEntryMode;
  tarimas?: number;
  bolsas?: number;
  cantidad: number;
  unidad: WeightUnit;
  totalKg: number;
  totalLb: number;
  totalQq: number;
  resumenOriginal: string;
  motivo?: string;
  creadoPorRol: 'operator' | 'admin';
}

interface WeeklyInventoryOperatorViewProps {
  materials: RawMaterial[];
  entries: WeeklyInventoryEntry[];
  loading: boolean;
  onCreateEntry: (entry: CreateWeeklyEntryPayload) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
}

const MODE_LABELS: Record<InventoryEntryMode, string> = {
  bags: 'Bolsas',
  pallets: 'Tarimas',
  direct: 'Directo',
};

function makeWeeklyId(): string {
  return `WKL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export const WeeklyInventoryOperatorView: React.FC<WeeklyInventoryOperatorViewProps> = ({
  materials,
  entries,
  loading,
  onCreateEntry,
  onDeleteEntry,
}) => {
  const weekOptions = useMemo(() => getWeekDateOptions(12), []);
  const [selectedWeek, setSelectedWeek] = useState<string>(() => getIsoWeekKey());
  const [clientFilter, setClientFilter] = useState<InventoryClientFilter>('ALL');
  const [inputSource, setInputSource] = useState<'catalog' | 'new'>('catalog');

  // Catalog selection state
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>('');

  // New material (unregistered) state
  const [newName, setNewName] = useState<string>('');
  const [newClient, setNewClient] = useState<InventoryClient | ''>('');

  // Measurement state
  const [mode, setMode] = useState<InventoryEntryMode>('bags');
  const [pallets, setPallets] = useState<string>('1');
  const [bags, setBags] = useState<string>('10');
  const [amount, setAmount] = useState<string>('45');
  const [unit, setUnit] = useState<WeightUnit>('kg');
  const [note, setNote] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  const sortedCatalog = useMemo(() => {
    const filteredByClient =
      clientFilter === 'ALL'
        ? materials
        : materials.filter((m) => m.cliente === clientFilter);
    return sortRawMaterials(filteredByClient, 'code_asc');
  }, [materials, clientFilter]);

  const filteredCatalog = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sortedCatalog;
    return sortedCatalog.filter(
      (m) =>
        m.codigo.toLowerCase().includes(q) ||
        m.nombre.toLowerCase().includes(q) ||
        (m.cliente && formatInventoryClientLabel(m.cliente).toLowerCase().includes(q))
    );
  }, [sortedCatalog, searchTerm]);

  const selectedMaterial = useMemo(
    () => materials.find((m) => m.id === selectedMaterialId) ?? null,
    [materials, selectedMaterialId]
  );

  const clientCounts = useMemo(() => {
    const counts: Record<InventoryClientFilter, number> = {
      ALL: materials.length,
      IDC: 0,
      KIKIRIKI: 0,
      FABRICA: 0,
    };
    for (const m of materials) {
      if (m.cliente && m.cliente in counts) counts[m.cliente]++;
    }
    return counts;
  }, [materials]);

  const preview = useMemo(() => {
    const cantNum = parseFloat(amount) || 0;
    const bagsNum = parseFloat(bags) || 0;
    const palletsNum = parseFloat(pallets) || 0;
    return computeEntryMeasurement({
      modo: mode,
      cantidad: cantNum,
      bolsas: mode === 'direct' ? undefined : bagsNum,
      tarimas: mode === 'pallets' ? palletsNum : undefined,
      unidad: unit,
      signo: 1,
    });
  }, [mode, amount, bags, pallets, unit]);

  const weekEntries = useMemo(() => {
    return entries
      .filter((e) => e.weekKey === selectedWeek)
      .filter((e) => clientFilter === 'ALL' || e.cliente === clientFilter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [entries, selectedWeek, clientFilter]);

  const weekTotalQq = useMemo(
    () => round4(weekEntries.reduce((sum, e) => sum + e.totalQq, 0)),
    [weekEntries]
  );

  const pendingInWeek = useMemo(
    () => weekEntries.filter((e) => e.pendienteCatalogo).length,
    [weekEntries]
  );

  const handleSelectMaterial = (mat: RawMaterial) => {
    setSelectedMaterialId(mat.id);
    setSearchTerm(`${mat.codigo} — ${mat.nombre}`);
    if (mat.unidadBase) setUnit(mat.unidadBase);
    if (mat.pesoPorBolsa && mat.pesoPorBolsa > 0) {
      setAmount(String(mat.pesoPorBolsa));
    }
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cantNum = parseFloat(amount);
    const bagsNum = parseFloat(bags);
    const palletsNum = parseFloat(pallets);

    if (!Number.isFinite(cantNum) || cantNum <= 0) {
      setErrorMsg('Ingresa una cantidad o peso mayor a cero.');
      return;
    }
    if ((mode === 'bags' || mode === 'pallets') && (!Number.isFinite(bagsNum) || bagsNum <= 0)) {
      setErrorMsg('Ingresa una cantidad válida de bolsas.');
      return;
    }
    if (mode === 'pallets' && (!Number.isFinite(palletsNum) || palletsNum <= 0)) {
      setErrorMsg('Ingresa una cantidad válida de tarimas.');
      return;
    }

    let codigo = 'SIN-CODIGO';
    let nombre = '';
    let cliente: InventoryClient | undefined;
    let pendienteCatalogo = false;

    if (inputSource === 'catalog') {
      if (!selectedMaterial) {
        setErrorMsg('Selecciona una materia prima del catálogo o cambia a "Nueva materia prima".');
        return;
      }
      codigo = selectedMaterial.codigo;
      nombre = selectedMaterial.nombre;
      cliente = selectedMaterial.cliente;
      pendienteCatalogo = false;
    } else {
      const cleanName = newName.trim();
      if (!cleanName) {
        setErrorMsg('Escribe el nombre de la nueva materia prima.');
        return;
      }
      codigo = 'SIN-CODIGO';
      nombre = cleanName;
      cliente = newClient || undefined;
      pendienteCatalogo = true;
    }

    setSaving(true);
    try {
      await onCreateEntry({
        id: makeWeeklyId(),
        weekKey: selectedWeek,
        codigo,
        nombre,
        ...(cliente ? { cliente } : {}),
        pendienteCatalogo,
        modo: mode,
        ...(mode === 'pallets' ? { tarimas: palletsNum } : {}),
        ...(mode === 'bags' || mode === 'pallets' ? { bolsas: bagsNum } : {}),
        cantidad: cantNum,
        unidad: unit,
        totalKg: preview.totalKg,
        totalLb: preview.totalLb,
        totalQq: preview.totalQq,
        resumenOriginal: preview.resumenOriginal,
        ...(note.trim() ? { motivo: note.trim().slice(0, 240) } : {}),
        creadoPorRol: 'operator',
      });

      setSuccessMsg(
        pendienteCatalogo
          ? `Registrado "${nombre}" (${formatQq(preview.totalQq)} qq). Se envió aviso al administrador para asignarla al catálogo.`
          : `Registrado ${codigo} — ${nombre} (${formatQq(preview.totalQq)} qq).`
      );
      setNote('');
      if (inputSource === 'new') {
        setNewName('');
        setNewClient('');
      } else {
        setSelectedMaterialId('');
        setSearchTerm('');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el registro semanal.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setErrorMsg('');
    try {
      await onDeleteEntry(id);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el registro.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Week / Client Selector */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Inventario Semanal de Materias Primas
            </h1>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Registra lo que hay en planta usando el catálogo del administrador o reporta una materia prima nueva.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="sr-only" htmlFor="op-week-select">
              Semana de inventario
            </label>
            <select
              id="op-week-select"
              value={selectedWeek}
              onChange={(e) => setSelectedWeek(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              {weekOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Client Filter Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#E2E8F0] pt-3 dark:border-[#1F2937]">
          {(['ALL', ...INVENTORY_CLIENTS] as InventoryClientFilter[]).map((filter) => {
            const label =
              filter === 'ALL' ? 'Todos' : formatInventoryClientLabel(filter);
            const active = clientFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => {
                  setClientFilter(filter);
                  setSelectedMaterialId('');
                  setSearchTerm('');
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white dark:bg-[#3B82F6]'
                    : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-[#334155]'
                }`}
              >
                {label} ({clientCounts[filter]})
              </button>
            );
          })}
          <span className="ml-auto font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
            Factor: 1 kg = {KG_TO_LB_FACTOR} lb · 1 qq = 100 lb
          </span>
        </div>
      </section>

      {/* Capture Form */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
        {/* Source Switch: Del catálogo vs Nueva materia prima */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#273549] dark:bg-[#0B1120]">
            <button
              type="button"
              onClick={() => {
                setInputSource('catalog');
                setErrorMsg('');
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                inputSource === 'catalog'
                  ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                  : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
              }`}
            >
              Del catálogo ({sortedCatalog.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setInputSource('new');
                setErrorMsg('');
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                inputSource === 'new'
                  ? 'bg-[#D97706] text-white shadow-xs dark:bg-[#B45309]'
                  : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
              }`}
            >
              + Nueva materia prima
            </button>
          </div>
          {inputSource === 'new' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#B45309] dark:text-[#FBBF24]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Se avisará al administrador para registrarla en el catálogo.
            </span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {inputSource === 'catalog' ? (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Selecciona la materia prima del catálogo
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    if (selectedMaterialId) setSelectedMaterialId('');
                  }}
                  placeholder="Buscar por código o nombre..."
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white py-2.5 pr-3 pl-9 text-sm text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>

              {loading && materials.length === 0 ? (
                <p className="py-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Cargando catálogo...
                </p>
              ) : filteredCatalog.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs text-[#64748B] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  {materials.length === 0
                    ? 'Aún no hay materias primas en el catálogo del administrador. Usa la pestaña "Nueva materia prima" para reportar lo que tienes.'
                    : 'No se encontraron materias primas con ese filtro.'}
                </div>
              ) : !selectedMaterial ? (
                <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E2E8F0] divide-y divide-[#E2E8F0] dark:border-[#273549] dark:divide-[#1F2937]">
                  {filteredCatalog.slice(0, 60).map((mat) => (
                    <button
                      key={mat.id}
                      type="button"
                      onClick={() => handleSelectMaterial(mat)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="font-mono font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                          {mat.codigo}
                        </span>
                        <span className="truncate font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {mat.nombre}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {formatInventoryClientLabel(mat.cliente)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-lg border border-[#2563EB]/40 bg-[#2563EB]/5 px-3 py-2 text-xs dark:border-[#3B82F6]/40 dark:bg-[#3B82F6]/10">
                  <span>
                    <strong className="font-mono text-[#1D4ED8] dark:text-[#60A5FA]">
                      {selectedMaterial.codigo}
                    </strong>{' '}
                    · <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{selectedMaterial.nombre}</span>{' '}
                    <span className="text-[#64748B] dark:text-[#94A3B8]">
                      ({formatInventoryClientLabel(selectedMaterial.cliente)})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMaterialId('');
                      setSearchTerm('');
                    }}
                    className="font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                  >
                    Cambiar
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Nombre de la nueva materia prima *
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Harina de Pescado Especial"
                  maxLength={120}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0F172A] outline-none focus:border-[#D97706] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Cliente / Origen (opcional)
                </label>
                <select
                  value={newClient}
                  onChange={(e) => setNewClient(e.target.value as InventoryClient | '')}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0F172A] outline-none focus:border-[#D97706] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                >
                  <option value="">Sin asignar</option>
                  {INVENTORY_CLIENTS.map((c) => (
                    <option key={c} value={c}>
                      {formatInventoryClientLabel(c)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Quantity Controls */}
          <div className="grid gap-3 md:grid-cols-12">
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Forma de ingreso
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#273549] dark:bg-[#0B1120]">
                {(['bags', 'pallets', 'direct'] as InventoryEntryMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                      mode === m
                        ? 'bg-[#2563EB] text-white dark:bg-[#3B82F6]'
                        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            {mode === 'pallets' && (
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Tarimas
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={pallets}
                  onChange={(e) => setPallets(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>
            )}

            {(mode === 'bags' || mode === 'pallets') && (
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  {mode === 'pallets' ? 'Bolsas / tarima' : 'Bolsas'}
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={bags}
                  onChange={(e) => setBags(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>
            )}

            <div className={mode === 'pallets' ? 'md:col-span-2' : mode === 'bags' ? 'md:col-span-4' : 'md:col-span-5'}>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                {mode === 'direct' ? 'Peso total' : 'Peso / bolsa'}
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
              />
            </div>

            <div className={mode === 'direct' ? 'md:col-span-3' : 'md:col-span-2'}>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Unidad
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#273549] dark:bg-[#0B1120]">
                {(['lb', 'kg', 'qq'] as WeightUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnit(u)}
                    className={`rounded-md py-1.5 font-mono text-xs font-semibold transition-colors ${
                      unit === u
                        ? 'bg-[#0F172A] text-white dark:bg-[#F1F5F9] dark:text-[#0F172A]'
                        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Nota opcional (ej. Bodega 2, tarima norte...)"
              maxLength={240}
              className="min-w-[220px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />

            <div className="rounded-lg border border-[#16A34A]/30 bg-[#16A34A]/10 px-3 py-2 font-mono text-xs font-semibold text-[#15803D] dark:border-[#22C55E]/30 dark:text-[#4ADE80]">
              {formatNumber(preview.totalKg)} kg -&gt; {formatNumber(preview.totalLb)} lb -&gt;{' '}
              {formatQq(preview.totalQq)} qq
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? 'Guardando...' : 'Agregar'}</span>
            </button>
          </div>
        </form>

        {errorMsg && (
          <div className="mt-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#B91C1C] dark:text-[#F87171]">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/10 px-3 py-2 text-xs text-[#15803D] dark:text-[#4ADE80]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </section>

      {/* Summary & List for Selected Week */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3 dark:border-[#1F2937]">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Registros de {formatWeekLabel(selectedWeek)}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {weekEntries.length} movimiento(s) · Total: {formatQq(weekTotalQq)} qq
              {pendingInWeek > 0 ? ` · ${pendingInWeek} pendiente(s) de catálogo` : ''}
            </p>
          </div>
        </div>

        {weekEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <Package className="mb-2 h-7 w-7 text-[#94A3B8]" />
            <p className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Aún no hay conteos semanales registrados en esta semana.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  <th className="px-4 py-2.5">Código</th>
                  <th className="px-4 py-2.5">Materia Prima</th>
                  <th className="px-4 py-2.5">Cliente</th>
                  <th className="px-4 py-2.5">Ingreso Original</th>
                  <th className="px-4 py-2.5 text-right">Quintales (qq)</th>
                  <th className="px-4 py-2.5">Estado</th>
                  <th className="px-4 py-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                {weekEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50"
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {entry.pendienteCatalogo ? 'SIN-COD' : entry.codigo}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                        {entry.nombre}
                      </div>
                      {entry.motivo && (
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {entry.motivo}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[#475569] dark:text-[#CBD5E1]">
                      {entry.cliente ? formatInventoryClientLabel(entry.cliente) : 'Sin asignar'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#475569] dark:text-[#CBD5E1]">
                      {entry.resumenOriginal}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {formatQq(entry.totalQq)} qq
                    </td>
                    <td className="px-4 py-2.5">
                      {entry.pendienteCatalogo ? (
                        <span className="inline-flex items-center gap-1 rounded bg-[#D97706]/15 px-2 py-0.5 text-[11px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                          <AlertTriangle className="h-3 w-3" />
                          Pendiente de catálogo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] dark:text-[#4ADE80]">
                          <CheckCircle2 className="h-3 w-3" />
                          En catálogo
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={deletingId === entry.id}
                        onClick={() => handleDelete(entry.id)}
                        className="inline-flex items-center justify-center rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-[#EF4444]/10 hover:text-[#DC2626] disabled:opacity-50 dark:text-[#94A3B8] dark:hover:text-[#F87171]"
                        aria-label="Eliminar registro"
                        title="Eliminar registro"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
