import React, { useMemo, useState } from 'react';
import { InspectionRecord, LOCATION_POINTS, toCelsius } from '../types/inventory';

interface AdminChartsProps {
  records: InspectionRecord[];
}

export const ThermalTrendChart: React.FC<AdminChartsProps> = ({ records }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const chronological = useMemo(() => {
    return [...records]
      .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`))
      .slice(-18);
  }, [records]);

  const chartWidth = 720;
  const chartHeight = 230;
  const padLeft = 42;
  const padRight = 42;
  const padTop = 16;
  const padBottom = 34;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;

  const tempValues = chronological.map((r) => toCelsius(r.temperatura, r.unidadTemp));
  const minTemp = tempValues.length ? Math.floor(Math.min(...tempValues, 15) - 2) : 15;
  const maxTemp = tempValues.length ? Math.ceil(Math.max(...tempValues, 34) + 2) : 36;

  const minHum = 0;
  const maxHum = 100;

  const getX = (idx: number, total: number) => {
    if (total <= 1) return padLeft + innerW / 2;
    return padLeft + (idx / (total - 1)) * innerW;
  };

  const getTempY = (val: number) => {
    const ratio = (val - minTemp) / Math.max(1, maxTemp - minTemp);
    return padTop + innerH - Math.max(0, Math.min(1, ratio)) * innerH;
  };

  const getHumY = (val: number) => {
    const ratio = (val - minHum) / Math.max(1, maxHum - minHum);
    return padTop + innerH - Math.max(0, Math.min(1, ratio)) * innerH;
  };

  const tempLine = chronological
    .map((r, i) => {
      const x = getX(i, chronological.length);
      const y = getTempY(toCelsius(r.temperatura, r.unidadTemp));
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const humLine = chronological
    .map((r, i) => {
      const x = getX(i, chronological.length);
      const y = getHumY(r.humedad);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const baseLineY = padTop + innerH;
  const tempArea =
    chronological.length > 1
      ? `${tempLine} L ${getX(chronological.length - 1, chronological.length).toFixed(1)} ${baseLineY.toFixed(1)} L ${getX(0, chronological.length).toFixed(1)} ${baseLineY.toFixed(1)} Z`
      : '';

  const humArea =
    chronological.length > 1
      ? `${humLine} L ${getX(chronological.length - 1, chronological.length).toFixed(1)} ${baseLineY.toFixed(1)} L ${getX(0, chronological.length).toFixed(1)} ${baseLineY.toFixed(1)} Z`
      : '';

  const hoveredRecord = hoveredIndex !== null ? chronological[hoveredIndex] : null;

  return (
    <section className="flex h-full flex-col rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Tendencia Térmica y Humedad
          </h3>
          <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Últimas {chronological.length} lecturas según filtros activos
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-[#3B82F6]" />
            <span>Temp (°C)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-[#22C55E]" />
            <span>Humedad (%)</span>
          </span>
        </div>
      </div>

      {chronological.length === 0 ? (
        <div className="flex flex-1 min-h-[220px] items-center justify-center text-sm text-[#64748B] dark:text-[#94A3B8]">
          No hay mediciones suficientes para graficar con los filtros actuales.
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col justify-between">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className="h-56 w-full overflow-visible"
            role="img"
            aria-label="Gráfico de líneas y área de temperatura y humedad"
          >
            <defs>
              <linearGradient id="tpTempFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="tpHumFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22C55E" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#22C55E" stopOpacity="0" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
              const y = padTop + t * innerH;
              const tempTick = Math.round(maxTemp - t * (maxTemp - minTemp));
              const humTick = Math.round(maxHum - t * (maxHum - minHum));
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartWidth - padRight}
                    y2={y}
                    className="stroke-[#E2E8F0] dark:stroke-[#1F2937]"
                    strokeWidth="1"
                    strokeDasharray={idx === 4 ? undefined : '3 3'}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[#64748B] font-mono text-[10px] dark:fill-[#94A3B8]"
                  >
                    {tempTick}°
                  </text>
                  <text
                    x={chartWidth - padRight + 8}
                    y={y + 3}
                    textAnchor="start"
                    className="fill-[#64748B] font-mono text-[10px] dark:fill-[#94A3B8]"
                  >
                    {humTick}%
                  </text>
                </g>
              );
            })}

            {chronological.length > 1 && (
              <>
                <path d={humArea} fill="url(#tpHumFill)" />
                <path d={tempArea} fill="url(#tpTempFill)" />
                <path
                  d={humLine}
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={tempLine}
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}

            {chronological.map((r, i) => {
              const x = getX(i, chronological.length);
              const yTemp = getTempY(toCelsius(r.temperatura, r.unidadTemp));
              const yHum = getHumY(r.humedad);
              const isHovered = hoveredIndex === i;

              const showXLabel =
                chronological.length <= 6 ||
                i === 0 ||
                i === chronological.length - 1 ||
                i % Math.ceil(chronological.length / 5) === 0;

              return (
                <g key={r.id}>
                  {isHovered && (
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={padTop + innerH}
                      className="stroke-[#3B82F6]/60"
                      strokeWidth="1"
                    />
                  )}
                  <circle
                    cx={x}
                    cy={yHum}
                    r={isHovered ? 4.5 : 2.5}
                    fill="#22C55E"
                    className="stroke-white dark:stroke-[#111827]"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={x}
                    cy={yTemp}
                    r={isHovered ? 4.5 : 3}
                    fill="#3B82F6"
                    className="stroke-white dark:stroke-[#111827]"
                    strokeWidth="1.5"
                  />
                  {showXLabel && (
                    <text
                      x={x}
                      y={chartHeight - 10}
                      textAnchor="middle"
                      className="fill-[#64748B] font-mono text-[10px] dark:fill-[#94A3B8]"
                    >
                      {r.fecha.slice(5)} {r.hora}
                    </text>
                  )}
                  <rect
                    x={x - 14}
                    y={padTop}
                    width={28}
                    height={innerH}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIndex(i)}
                    onMouseLeave={() => setHoveredIndex(null)}
                  />
                </g>
              );
            })}
          </svg>

          <div className="mt-2 min-h-[20px] border-t border-[#E2E8F0] pt-2 text-xs text-[#64748B] dark:border-[#1F2937] dark:text-[#94A3B8]">
            {hoveredRecord ? (
              <span className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                {hoveredRecord.fecha} {hoveredRecord.hora} · {hoveredRecord.barco} (
                {hoveredRecord.ubicacion}) — {hoveredRecord.temperatura}
                {hoveredRecord.unidadTemp} · {hoveredRecord.humedad}% HR
              </span>
            ) : (
              <span>Pase el cursor sobre un punto para inspeccionar el detalle de la lectura.</span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export const AdminCharts: React.FC<AdminChartsProps> = ({ records }) => {
  const locationStats = useMemo(() => {
    return LOCATION_POINTS.map((loc) => {
      const subset = records.filter((r) => r.ubicacion === loc);
      if (subset.length === 0) {
        return { location: loc, count: 0, avgTemp: 0, avgHum: 0 };
      }
      const avgTemp =
        subset.reduce((acc, r) => acc + toCelsius(r.temperatura, r.unidadTemp), 0) / subset.length;
      const avgHum = subset.reduce((acc, r) => acc + r.humedad, 0) / subset.length;
      return {
        location: loc,
        count: subset.length,
        avgTemp: Number(avgTemp.toFixed(1)),
        avgHum: Number(avgHum.toFixed(1)),
      };
    });
  }, [records]);

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="lg:col-span-8">
        <ThermalTrendChart records={records} />
      </div>

      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1F2937] dark:bg-[#111827] lg:col-span-4">
        <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
          Comparativa por Silo y Bodega
        </h3>
        <div className="mt-4 space-y-4">
          {locationStats.map((item) => {
            const tempWidth = Math.min(100, Math.round((item.avgTemp / 45) * 100));
            const humWidth = Math.min(100, Math.round(item.avgHum));
            return (
              <div key={item.location} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                    {item.location}
                  </span>
                  <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                    {item.count > 0
                      ? `${item.avgTemp}°C · ${item.avgHum}% (${item.count})`
                      : 'Sin datos'}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#0B1120]">
                    <div
                      className="h-full rounded-full bg-[#3B82F6] transition-all duration-300"
                      style={{ width: `${tempWidth}%` }}
                    />
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#0B1120]">
                    <div
                      className="h-full rounded-full bg-[#22C55E] transition-all duration-300"
                      style={{ width: `${humWidth}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
