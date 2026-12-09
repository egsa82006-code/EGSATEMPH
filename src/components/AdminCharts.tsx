import React, { useMemo, useState } from 'react';
import {
  InspectionRecord,
  LOCATION_POINTS,
  toCelsius,
} from '../types/inventory';

interface AdminChartsProps {
  records: InspectionRecord[];
}

export const AdminCharts: React.FC<AdminChartsProps> = ({ records }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Chronological order (oldest -> newest) for line chart
  const chronological = useMemo(() => {
    return [...records]
      .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`))
      .slice(-16);
  }, [records]);

  // Comparative averages by LocationPoint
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

  // SVG coordinate calculations for Dual Line Chart
  const chartWidth = 640;
  const chartHeight = 230;
  const padLeft = 44;
  const padRight = 44;
  const padTop = 20;
  const padBottom = 38;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;

  const tempValues = chronological.map((r) => toCelsius(r.temperatura, r.unidadTemp));
  const minTemp = tempValues.length ? Math.floor(Math.min(...tempValues, 15) - 2) : 15;
  const maxTemp = tempValues.length ? Math.ceil(Math.max(...tempValues, 32) + 2) : 35;

  const minHum = 30;
  const maxHum = 90;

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

  const tempPath = chronological
    .map((r, i) => {
      const x = getX(i, chronological.length);
      const y = getTempY(toCelsius(r.temperatura, r.unidadTemp));
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const humPath = chronological
    .map((r, i) => {
      const x = getX(i, chronological.length);
      const y = getHumY(r.humedad);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const hoveredRecord = hoveredIndex !== null ? chronological[hoveredIndex] : null;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Dual Line Chart */}
      <section className="rounded-xl border border-[#E5E2DC] bg-white p-6 dark:border-[#32322E] dark:bg-[#20201E] lg:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
              Evolución Térmica y Humedad
            </h3>
            <p className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
              Serie cronológica normalizada (°C y % HR) según filtros activos
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#1C1B18] dark:text-[#F4F4F0]">
              <span className="inline-block h-0.5 w-4 bg-[#E07A5F]" />
              <span>Temperatura (°C)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#1C1B18] dark:text-[#F4F4F0]">
              <span className="inline-block h-0.5 w-4 bg-[#9CB380]" />
              <span>Humedad (%)</span>
            </span>
          </div>
        </div>

        {chronological.length === 0 ? (
          <div className="flex h-56 items-center justify-center text-sm text-[#64615A] dark:text-[#A3A199]">
            No hay mediciones suficientes para graficar con los filtros actuales.
          </div>
        ) : (
          <div className="mt-4">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="h-56 w-full overflow-visible"
              role="img"
              aria-label="Gráfico de líneas dual de temperatura y humedad"
            >
              {/* Horizontal Gridlines */}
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
                      className="stroke-[#E5E2DC] dark:stroke-[#32322E]"
                      strokeWidth="1"
                      strokeDasharray={idx === 4 ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-[#64615A] font-mono text-[10px] dark:fill-[#A3A199]"
                    >
                      {tempTick}°
                    </text>
                    <text
                      x={chartWidth - padRight + 8}
                      y={y + 3}
                      textAnchor="start"
                      className="fill-[#64615A] font-mono text-[10px] dark:fill-[#A3A199]"
                    >
                      {humTick}%
                    </text>
                  </g>
                );
              })}

              {/* Lines */}
              {chronological.length > 1 && (
                <>
                  <path
                    d={humPath}
                    fill="none"
                    stroke="#9CB380"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={tempPath}
                    fill="none"
                    stroke="#E07A5F"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {/* Data Points + Hover Targets */}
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
                        className="stroke-[#D4A373]"
                        strokeWidth="1"
                      />
                    )}
                    <circle
                      cx={x}
                      cy={yHum}
                      r={isHovered ? 5 : 3.5}
                      fill="#9CB380"
                      className="stroke-white dark:stroke-[#20201E]"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx={x}
                      cy={yTemp}
                      r={isHovered ? 5 : 3.5}
                      fill="#E07A5F"
                      className="stroke-white dark:stroke-[#20201E]"
                      strokeWidth="1.5"
                    />
                    {showXLabel && (
                      <text
                        x={x}
                        y={chartHeight - 10}
                        textAnchor="middle"
                        className="fill-[#64615A] font-mono text-[10px] dark:fill-[#A3A199]"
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

            <div className="mt-2 min-h-[20px] text-xs text-[#64615A] dark:text-[#A3A199]">
              {hoveredRecord ? (
                <span className="font-mono text-[#1C1B18] dark:text-[#F4F4F0]">
                  {hoveredRecord.fecha} {hoveredRecord.hora} · {hoveredRecord.barco} ({hoveredRecord.ubicacion}) —{' '}
                  {hoveredRecord.temperatura}
                  {hoveredRecord.unidadTemp} · {hoveredRecord.humedad}% HR
                </span>
              ) : (
                <span>Pase el cursor sobre un punto para inspeccionar el detalle de la medición.</span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Comparative Bar Chart */}
      <section className="rounded-xl border border-[#E5E2DC] bg-white p-6 dark:border-[#32322E] dark:bg-[#20201E] lg:col-span-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
              Comparativa por Silo y Bodega
            </h3>
            <p className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
              Promedio térmico (°C) y humedad relativa (%) por ubicación
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#D4A373]" />
              <span>Temp °C</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#9CB380]" />
              <span>Hum %</span>
            </span>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {locationStats.map((item) => {
            const tempWidth = Math.min(100, Math.round((item.avgTemp / 45) * 100));
            const humWidth = Math.min(100, Math.round(item.avgHum));
            return (
              <div key={item.location} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1C1B18] dark:text-[#F4F4F0]">
                    {item.location}
                  </span>
                  <span className="font-mono text-[#64615A] dark:text-[#A3A199]">
                    {item.count > 0
                      ? `${item.avgTemp}°C · ${item.avgHum}% (${item.count})`
                      : 'Sin datos'}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F6F5F2] dark:bg-[#141413]">
                    <div
                      className="h-full rounded-full bg-[#D4A373] transition-all duration-300"
                      style={{ width: `${tempWidth}%` }}
                    />
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F6F5F2] dark:bg-[#141413]">
                    <div
                      className="h-full rounded-full bg-[#9CB380] transition-all duration-300"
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
