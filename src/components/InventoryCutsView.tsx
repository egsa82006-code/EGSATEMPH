import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FolderOpen,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  INVENTORY_CLIENTS,
  InventoryClient,
  InventoryClientFilter,
  InventoryCut,
  InventoryCutRow,
  InventoryPeriod,
  RawMaterial,
  WeeklyInventoryEntry,
  WeightUnit,
  buildConsolidatedRows,
  compareByCode,
  computeCutRow,
  formatInventoryClientLabel,
  formatQq,
  formatSignedQq,
  getIsoWeekKey,
  round4,
  sortRawMaterials,
} from '../types/rawMaterialInventory';

interface InventoryCutsViewProps {
  materials: RawMaterial[];
  monthlyPeriod: InventoryPeriod;
  weeklyEntries: WeeklyInventoryEntry[];
  cuts: InventoryCut[];
  loading: boolean;
  onSaveCut: (
    cut: Omit<InventoryCut, 'createdAt' | 'updatedAt'> & { createdAt?: string }
  ) => Promise<void>;
  onDeleteCut: (id: string) => Promise<void>;
}

function makeCutId(): string {
  return `CUT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

function makeRowId(): string {
  return `ROW-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const InventoryCutsView: React.FC<InventoryCutsViewProps> = ({
  materials,
  monthlyPeriod,
  weeklyEntries,
  cuts,
  loading,
  onSaveCut,
  onDeleteCut,
}) => {
  const [cutId, setCutId] = useState<string>(() => makeCutId());
  const [titulo, setTitulo] = useState<string>(() => `Corte ${new Date().toISOString().slice(0, 10)}`);
  const [fecha, setFecha] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [scope, setScope] = useState<InventoryClientFilter>('ALL');
  const [origen, setOrigen] = useState<'manual' | 'mensual' | 'semanal'>('manual');
  const [nota, setNota] = useState<string>('');
  const [rows, setRows] = useState<InventoryCutRow[]>([]);
  const [activeCreatedAt, setActiveCreatedAt] = useState<string | undefined>(undefined);

  // Add row form
  const [selectedMatId, setSelectedMatId] = useState<string>('');
  const [customCode, setCustomCode] = useState<string>('');
  const [customName, setCustomName] = useState<string>('');
  const [customClient, setCustomClient] = useState<InventoryClient>('FABRICA');
  const [fisicoQty, setFisicoQty] = useState<string>('');
  const [fisicoUnit, setFisicoUnit] = useState<WeightUnit>('qq');
  const [teoricoQty, setTeoricoQty] = useState<string>('');
  const [teoricoUnit, setTeoricoUnit] = useState<WeightUnit>('qq');
  const [rowNote, setRowNote] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [deletingCutId, setDeletingCutId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const sortedMaterials = useMemo(() => {
    const filtered =
      scope === 'ALL' ? materials : materials.filter((m) => m.cliente === scope);
    return sortRawMaterials(filtered, 'code_asc');
  }, [materials, scope]);

  const sortedRows = useMemo(() => {
    return [...rows].sort(
      (a, b) =>
        compareByCode(a.codigo, b.codigo) || a.nombre.localeCompare(b.nombre, 'es')
    );
  }, [rows]);

  const summary = useMemo(() => {
    let totalFisico = 0;
    let totalTeorico = 0;
    let countFisico = 0;
    let countTeorico = 0;
    let countCuadrado = 0;
    let sumSobrante = 0;
    let sumFaltante = 0;
    for (const r of rows) {
      totalFisico += r.fisicoQq;
      totalTeorico += r.teoricoQq;
      if (r.ubicacionDiferencia === 'fisico') {
        countFisico++;
        sumSobrante += r.diferenciaQq;
      } else if (r.ubicacionDiferencia === 'teorico') {
        countTeorico++;
        sumFaltante += r.diferenciaQq;
      } else {
        countCuadrado++;
      }
    }
    const diferenciaNeta = round4(totalFisico - totalTeorico);
    return {
      totalFisico: round4(totalFisico),
      totalTeorico: round4(totalTeorico),
      diferenciaNeta,
      countFisico,
      countTeorico,
      countCuadrado,
      sumSobrante: round4(sumSobrante),
      sumFaltante: round4(sumFaltante),
    };
  }, [rows]);

  const handleLoadFromMonthly = () => {
    setErrorMsg('');
    const consolidated = buildConsolidatedRows(materials, monthlyPeriod, null, scope);
    if (consolidated.length === 0) {
      setErrorMsg('No hay movimientos en el Inventario Mensual actual para cargar.');
      return;
    }
    const nextRows = consolidated.map((r) =>
      computeCutRow({
        id: makeRowId(),
        codigo: r.codigo,
        nombre: r.nombre,
        cliente: r.cliente,
        fisicoCantidad: round4(r.totalFinalQq),
        fisicoUnidad: 'qq',
        teoricoCantidad: r.teoricoQq !== null ? round4(r.teoricoQq) : 0,
        teoricoUnidad: 'qq',
      })
    );
    setRows(nextRows);
    setOrigen('mensual');
    setNotice(`Se cargaron ${nextRows.length} línea(s) desde Inventario Mensual (${monthlyPeriod.month}).`);
  };

  const handleLoadFromWeekly = () => {
    setErrorMsg('');
    const currentWeek = getIsoWeekKey();
    const scoped = weeklyEntries.filter(
      (e) => e.weekKey === currentWeek && (scope === 'ALL' || e.cliente === scope)
    );
    const source =
      scoped.length > 0
        ? scoped
        : weeklyEntries.filter((e) => scope === 'ALL' || e.cliente === scope);
    if (source.length === 0) {
      setErrorMsg('No hay registros de Inventario Semanal para cargar.');
      return;
    }
    const map = new Map<
      string,
      { codigo: string; nombre: string; cliente?: InventoryClient; totalQq: number }
    >();
    for (const e of source) {
      const key = `${e.cliente ?? ''}|${e.codigo}|${e.nombre}`;
      const existing = map.get(key);
      if (existing) {
        existing.totalQq = round4(existing.totalQq + e.totalQq);
      } else {
        map.set(key, {
          codigo: e.codigo,
          nombre: e.nombre,
          cliente: e.cliente,
          totalQq: round4(e.totalQq),
        });
      }
    }
    const nextRows = Array.from(map.values()).map((item) =>
      computeCutRow({
        id: makeRowId(),
        codigo: item.codigo,
        nombre: item.nombre,
        cliente: item.cliente,
        fisicoCantidad: item.totalQq,
        fisicoUnidad: 'qq',
        teoricoCantidad: 0,
        teoricoUnidad: 'qq',
      })
    );
    setRows(nextRows);
    setOrigen('semanal');
    setNotice(`Se cargaron ${nextRows.length} línea(s) desde Inventario Semanal. Ahora ingresa el Teórico.`);
  };

  const handleAddRow = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const mat = materials.find((m) => m.id === selectedMatId);
    const codigo = mat ? mat.codigo : customCode.trim();
    const nombre = mat ? mat.nombre : customName.trim();
    const cliente = mat ? mat.cliente : customClient;
    if (!nombre) {
      setErrorMsg('Selecciona una materia prima o escribe el nombre.');
      return;
    }
    const fVal = parseFloat(fisicoQty || '0');
    const tVal = parseFloat(teoricoQty || '0');
    if (!Number.isFinite(fVal) || fVal < 0 || !Number.isFinite(tVal) || tVal < 0) {
      setErrorMsg('Los valores de Físico y Teórico deben ser números válidos (>= 0).');
      return;
    }

    const row = computeCutRow({
      id: makeRowId(),
      codigo: codigo || 'S/C',
      nombre,
      cliente,
      fisicoCantidad: fVal,
      fisicoUnidad: fisicoUnit,
      teoricoCantidad: tVal,
      teoricoUnidad: teoricoUnit,
      nota: rowNote,
    });
    setRows((prev) => [...prev, row]);
    setSelectedMatId('');
    setCustomCode('');
    setCustomName('');
    setFisicoQty('');
    setTeoricoQty('');
    setRowNote('');
  };

  const handleInlineUpdate = (
    rowId: string,
    patch: Partial<{
      fisicoCantidad: number;
      fisicoUnidad: WeightUnit;
      teoricoCantidad: number;
      teoricoUnidad: WeightUnit;
    }>
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        return computeCutRow({
          id: r.id,
          codigo: r.codigo,
          nombre: r.nombre,
          cliente: r.cliente,
          fisicoCantidad: patch.fisicoCantidad ?? r.fisicoCantidad,
          fisicoUnidad: patch.fisicoUnidad ?? r.fisicoUnidad,
          teoricoCantidad: patch.teoricoCantidad ?? r.teoricoCantidad,
          teoricoUnidad: patch.teoricoUnidad ?? r.teoricoUnidad,
          nota: r.nota,
        });
      })
    );
  };

  const handleNewCut = () => {
    setCutId(makeCutId());
    setTitulo(`Corte ${new Date().toISOString().slice(0, 10)}`);
    setFecha(new Date().toISOString().slice(0, 10));
    setOrigen('manual');
    setNota('');
    setRows([]);
    setActiveCreatedAt(undefined);
    setNotice('');
    setErrorMsg('');
  };

  const handleLoadSavedCut = (cut: InventoryCut) => {
    setCutId(cut.id);
    setTitulo(cut.titulo);
    setFecha(cut.fecha);
    setScope(cut.scope);
    setOrigen(cut.origen ?? 'manual');
    setNota(cut.nota ?? '');
    setRows(cut.rows);
    setActiveCreatedAt(cut.createdAt);
    setNotice(`Corte "${cut.titulo}" cargado.`);
    setErrorMsg('');
  };

  const handleSave = async () => {
    setErrorMsg('');
    setNotice('');
    if (!titulo.trim()) {
      setErrorMsg('Escribe un título para guardar el corte.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      setErrorMsg('La fecha debe tener formato YYYY-MM-DD.');
      return;
    }
    if (rows.length === 0) {
      setErrorMsg('Agrega al menos una línea antes de guardar el corte.');
      return;
    }

    setSaving(true);
    try {
      await onSaveCut({
        id: cutId,
        titulo: titulo.trim(),
        fecha,
        scope,
        origen,
        ...(nota.trim() ? { nota: nota.trim() } : {}),
        rows,
        ...(activeCreatedAt ? { createdAt: activeCreatedAt } : {}),
      });
      setNotice(`Corte "${titulo.trim()}" guardado correctamente.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el corte.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSavedCut = async (id: string) => {
    setDeletingCutId(id);
    setErrorMsg('');
    try {
      await onDeleteCut(id);
      if (id === cutId) handleNewCut();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el corte.');
    } finally {
      setDeletingCutId(null);
    }
  };

  const handleExportExcel = () => {
    const data = sortedRows.map((r) => ({
      Cliente: r.cliente ? formatInventoryClientLabel(r.cliente) : 'General',
      Código: r.codigo,
      'Materia Prima': r.nombre,
      'Físico Original': `${r.fisicoCantidad} ${r.fisicoUnidad}`,
      'Físico (qq)': Number(r.fisicoQq.toFixed(2)),
      'Teórico Original': `${r.teoricoCantidad} ${r.teoricoUnidad}`,
      'Teórico (qq)': Number(r.teoricoQq.toFixed(2)),
      'Diferencia (qq)': Number(r.diferenciaQq.toFixed(2)),
      'Diferencia (%)': r.diferenciaPct !== null ? Number(r.diferenciaPct.toFixed(2)) : '',
      'Dónde está la diferencia':
        r.ubicacionDiferencia === 'fisico'
          ? 'Sobrante en Físico'
          : r.ubicacionDiferencia === 'teorico'
          ? 'Mayor en Teórico (Faltante en Físico)'
          : 'Cuadrado',
      Nota: r.nota ?? '',
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, 'Corte');
    XLSX.writeFile(wb, `Corte_Inventario_${fecha}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Título del corte
            </label>
            <input
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              maxLength={120}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Fecha
            </label>
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Alcance (Cliente / Origen)
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as InventoryClientFilter)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#2563EB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <option value="ALL">Todos (IDC + KIKIRIKI + Fábrica)</option>
              {INVENTORY_CLIENTS.map((c) => (
                <option key={c} value={c}>
                  {formatInventoryClientLabel(c)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 dark:border-[#1F2937]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadFromMonthly}
              className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
            >
              Cargar de Mensual
            </button>
            <button
              type="button"
              onClick={handleLoadFromWeekly}
              className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
            >
              Cargar de Semanal
            </button>
            <button
              type="button"
              onClick={handleNewCut}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]"
            >
              Nuevo corte
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 dark:bg-[#3B82F6]"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Guardando...' : 'Guardar corte'}</span>
            </button>
          </div>
        </div>
      </section>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/10 px-4 py-2.5 text-xs text-[#15803D] dark:text-[#4ADE80]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="hover:underline">
            Cerrar
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]">
          {errorMsg}
        </div>
      )}

      {/* KPI Summary Strip */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            Total Físico
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {formatQq(summary.totalFisico)} <span className="text-sm font-normal text-[#64748B]">qq</span>
          </div>
          <div className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            {rows.length} línea(s) comparadas
          </div>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            Total Teórico
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {formatQq(summary.totalTeorico)} <span className="text-sm font-normal text-[#64748B]">qq</span>
          </div>
          <div className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            {summary.countCuadrado} cuadrado(s)
          </div>
        </div>
        <div className="rounded-lg border border-[#16A34A]/30 bg-[#16A34A]/5 p-4 dark:border-[#22C55E]/30">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#15803D] dark:text-[#4ADE80]">
            Diferencia en Físico (Sobrante)
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#15803D] dark:text-[#4ADE80]">
            {formatSignedQq(summary.sumSobrante)}
          </div>
          <div className="mt-0.5 text-xs text-[#15803D]/80 dark:text-[#4ADE80]/80">
            {summary.countFisico} materia(s) con más físico
          </div>
        </div>
        <div className="rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/5 p-4 dark:border-[#EF4444]/30">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[#B91C1C] dark:text-[#F87171]">
            Mayor en Teórico (Faltante)
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#B91C1C] dark:text-[#F87171]">
            {formatSignedQq(summary.sumFaltante)}
          </div>
          <div className="mt-0.5 text-xs text-[#B91C1C]/80 dark:text-[#F87171]/80">
            {summary.countTeorico} materia(s) con más teórico
          </div>
        </div>
      </section>

      {/* Add Row Form */}
      <form
        onSubmit={handleAddRow}
        className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1F2937] dark:bg-[#111827]"
      >
        <div className="mb-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
          Agregar línea de comparación (Físico vs Teórico)
        </div>
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Materia prima del catálogo
            </label>
            <select
              value={selectedMatId}
              onChange={(e) => setSelectedMatId(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <option value="">-- O escribir manual --</option>
              {sortedMaterials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.codigo} — {m.nombre} ({formatInventoryClientLabel(m.cliente)})
                </option>
              ))}
            </select>
          </div>

          {!selectedMatId && (
            <>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Código
                </label>
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  placeholder="Ej. 17"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                />
              </div>
              <div className="md:col-span-4">
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Nombre *
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Nombre de materia prima"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Cliente
                </label>
                <select
                  value={customClient}
                  onChange={(e) => setCustomClient(e.target.value as InventoryClient)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                >
                  {INVENTORY_CLIENTS.map((c) => (
                    <option key={c} value={c}>
                      {formatInventoryClientLabel(c)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Inventario Físico
            </label>
            <div className="flex gap-1">
              <input
                type="number"
                min="0"
                step="any"
                value={fisicoQty}
                onChange={(e) => setFisicoQty(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              />
              <select
                value={fisicoUnit}
                onChange={(e) => setFisicoUnit(e.target.value as WeightUnit)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              >
                <option value="qq">qq</option>
                <option value="lb">lb</option>
                <option value="kg">kg</option>
              </select>
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Inventario Teórico
            </label>
            <div className="flex gap-1">
              <input
                type="number"
                min="0"
                step="any"
                value={teoricoQty}
                onChange={(e) => setTeoricoQty(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              />
              <select
                value={teoricoUnit}
                onChange={(e) => setTeoricoUnit(e.target.value as WeightUnit)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-2 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
              >
                <option value="qq">qq</option>
                <option value="lb">lb</option>
                <option value="kg">kg</option>
              </select>
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Observación (opcional)
            </label>
            <input
              type="text"
              value={rowNote}
              onChange={(e) => setRowNote(e.target.value)}
              placeholder="Ej. Pendiente ingreso en sistema"
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs dark:border-[#334155] dark:bg-[#0F172A]"
            />
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:bg-[#3B82F6]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Agregar</span>
            </button>
          </div>
        </div>
      </form>

      {/* Comparison Table */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3 dark:border-[#1F2937]">
          <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Comparación Físico vs Teórico
          </h2>
          <span className="font-mono text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
            Diferencia Neta: {formatSignedQq(summary.diferenciaNeta)}
          </span>
        </div>

        {sortedRows.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
            Agrega materias primas arriba o carga los saldos desde Inventario Mensual o Semanal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Código</th>
                  <th className="px-3 py-2.5">Materia Prima</th>
                  <th className="px-3 py-2.5">Físico (editable)</th>
                  <th className="px-3 py-2.5">Teórico (editable)</th>
                  <th className="px-3 py-2.5 text-right">Dif. (qq)</th>
                  <th className="px-3 py-2.5">Dónde está la diferencia</th>
                  <th className="px-3 py-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                {sortedRows.map((r) => (
                  <tr
                    key={r.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40"
                  >
                    <td className="px-3 py-2 text-[#475569] dark:text-[#CBD5E1]">
                      {r.cliente ? formatInventoryClientLabel(r.cliente) : 'General'}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {r.codigo}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                        {r.nombre}
                      </div>
                      {r.nota && (
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {r.nota}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={r.fisicoCantidad}
                          onChange={(e) =>
                            handleInlineUpdate(r.id, {
                              fisicoCantidad: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="w-20 rounded border border-[#CBD5E1] bg-white px-2 py-1 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                        />
                        <select
                          value={r.fisicoUnidad}
                          onChange={(e) =>
                            handleInlineUpdate(r.id, {
                              fisicoUnidad: e.target.value as WeightUnit,
                            })
                          }
                          className="rounded border border-[#CBD5E1] bg-white px-1.5 py-1 font-mono text-[11px] dark:border-[#334155] dark:bg-[#0F172A]"
                        >
                          <option value="qq">qq</option>
                          <option value="lb">lb</option>
                          <option value="kg">kg</option>
                        </select>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                        = {formatQq(r.fisicoQq)} qq
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={r.teoricoCantidad}
                          onChange={(e) =>
                            handleInlineUpdate(r.id, {
                              teoricoCantidad: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="w-20 rounded border border-[#CBD5E1] bg-white px-2 py-1 font-mono text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                        />
                        <select
                          value={r.teoricoUnidad}
                          onChange={(e) =>
                            handleInlineUpdate(r.id, {
                              teoricoUnidad: e.target.value as WeightUnit,
                            })
                          }
                          className="rounded border border-[#CBD5E1] bg-white px-1.5 py-1 font-mono text-[11px] dark:border-[#334155] dark:bg-[#0F172A]"
                        >
                          <option value="qq">qq</option>
                          <option value="lb">lb</option>
                          <option value="kg">kg</option>
                        </select>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                        = {formatQq(r.teoricoQq)} qq
                      </div>
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold ${
                        r.ubicacionDiferencia === 'fisico'
                          ? 'text-[#15803D] dark:text-[#4ADE80]'
                          : r.ubicacionDiferencia === 'teorico'
                          ? 'text-[#B91C1C] dark:text-[#F87171]'
                          : 'text-[#64748B] dark:text-[#94A3B8]'
                      }`}
                    >
                      {formatSignedQq(r.diferenciaQq)}
                      {r.diferenciaPct !== null && (
                        <div className="text-[10px] font-normal">
                          ({r.diferenciaPct > 0 ? '+' : ''}
                          {r.diferenciaPct.toFixed(2)}%)
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {r.ubicacionDiferencia === 'fisico' ? (
                        <span className="inline-flex items-center gap-1 rounded bg-[#16A34A]/15 px-2 py-0.5 text-[11px] font-semibold text-[#15803D] dark:text-[#4ADE80]">
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          Sobrante en Físico ({formatSignedQq(r.diferenciaQq)})
                        </span>
                      ) : r.ubicacionDiferencia === 'teorico' ? (
                        <span className="inline-flex items-center gap-1 rounded bg-[#EF4444]/15 px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C] dark:text-[#F87171]">
                          <ArrowDownRight className="h-3.5 w-3.5" />
                          Mayor en Teórico / Faltante en Físico ({formatSignedQq(r.diferenciaQq)})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Cuadrado (0.00 qq)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((item) => item.id !== r.id))}
                        className="rounded p-1.5 text-[#64748B] hover:bg-[#EF4444]/10 hover:text-[#DC2626] dark:text-[#94A3B8]"
                        aria-label="Quitar fila"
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

      {/* Saved Cuts History */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="border-b border-[#E2E8F0] px-4 py-3 dark:border-[#1F2937]">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Historial de Cortes Guardados ({cuts.length})
          </h3>
        </div>
        {loading && cuts.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
            Cargando cortes guardados...
          </div>
        ) : cuts.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
            Aún no hay cortes guardados.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
            {cuts.map((cut) => {
              const totFis = round4(cut.rows.reduce((s, r) => s + r.fisicoQq, 0));
              const totTeo = round4(cut.rows.reduce((s, r) => s + r.teoricoQq, 0));
              const netDiff = round4(totFis - totTeo);
              return (
                <div
                  key={cut.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40"
                >
                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {cut.titulo}{' '}
                      <span className="font-mono text-[11px] font-normal text-[#64748B] dark:text-[#94A3B8]">
                        · {cut.fecha}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      Físico {formatQq(totFis)} qq · Teórico {formatQq(totTeo)} qq · Dif.{' '}
                      <span
                        className={
                          netDiff > 0.005
                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                            : netDiff < -0.005
                            ? 'text-[#B91C1C] dark:text-[#F87171]'
                            : ''
                        }
                      >
                        {formatSignedQq(netDiff)}
                      </span>{' '}
                      · {cut.rows.length} línea(s)
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleLoadSavedCut(cut)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#E2E8F0] dark:border-[#334155] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Abrir</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingCutId === cut.id}
                      onClick={() => handleDeleteSavedCut(cut.id)}
                      className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#EF4444]/10 hover:text-[#DC2626] dark:text-[#94A3B8]"
                      aria-label="Eliminar corte"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
