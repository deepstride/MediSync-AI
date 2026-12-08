import React, { useState } from 'react';
import type {
  BatchExpiryAnalysis,
  Facility,
  RedistributionRecommendation,
  RedistributionTransfer,
} from '../../types/supply';

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  segments,
  centerLabel,
  unitLabel = 'records',
}: {
  segments: DonutSegment[];
  centerLabel: string;
  unitLabel?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const radius = 56;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;

  let cumulativeFraction = 0;
  const arcs = segments.map((seg, idx) => {
    const fraction = total > 0 ? seg.value / total : 0;
    const dashLength = fraction * circumference;
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      ...seg,
      idx,
      fraction,
      pct: total > 0 ? ((seg.value / total) * 100).toFixed(1) : '0.0',
      dashLength,
      dashOffset,
    };
  });

  const activeSeg = hoveredIdx !== null ? arcs[hoveredIdx] : null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-40 h-40 shrink-0">
        <svg viewBox="0 0 148 148" className="w-full h-full -rotate-90" role="img" aria-label={centerLabel}>
          <circle
            cx="74"
            cy="74"
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeWidth}
          />
          {total > 0 &&
            arcs.map((arc) =>
              arc.value > 0 ? (
                <circle
                  key={arc.label}
                  cx="74"
                  cy="74"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={hoveredIdx === arc.idx ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${arc.dashLength} ${circumference}`}
                  strokeDashoffset={arc.dashOffset}
                  className="transition-all duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(arc.idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              ) : null,
            )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
          <span className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {activeSeg ? activeSeg.value.toLocaleString() : total.toLocaleString()}
          </span>
          <span className="text-[11px] text-slate-500 leading-tight max-w-[90px] truncate">
            {activeSeg ? activeSeg.label : centerLabel}
          </span>
          {activeSeg && (
            <span className="font-mono text-[11px] font-medium text-teal-700 tabular-nums">
              {activeSeg.pct}%
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {arcs.map((arc) => (
          <div
            key={arc.label}
            onMouseEnter={() => setHoveredIdx(arc.idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className={`flex items-center justify-between gap-3 px-2 py-1 rounded transition-colors cursor-default ${
              hoveredIdx === arc.idx ? 'bg-slate-100' : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: arc.color }}
                aria-hidden="true"
              />
              <span className="text-xs font-medium text-slate-700 truncate">{arc.label}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 font-mono text-xs tabular-nums">
              <span className="font-semibold text-slate-900">
                {arc.value.toLocaleString()}
              </span>
              <span className="text-slate-400 text-[11px] w-11 text-right">
                {arc.pct}%
              </span>
            </div>
          </div>
        ))}
        {total === 0 && (
          <p className="text-xs text-slate-400">No {unitLabel} in current scope.</p>
        )}
      </div>
    </div>
  );
}

export interface LineSeriesPoint {
  date: string;
  value: number;
  kind: 'historical' | 'forecast';
}

export function DualLineForecastChart({
  historical,
  forecast,
  unit,
  thresholdValue,
  thresholdLabel,
  height = 220,
}: {
  historical: Array<{ date: string; value: number }>;
  forecast: Array<{ date: string; value: number }>;
  unit: string;
  thresholdValue?: number;
  thresholdLabel?: string;
  height?: number;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const combined: LineSeriesPoint[] = [
    ...historical.map((h) => ({ ...h, kind: 'historical' as const })),
    ...forecast.map((f) => ({ ...f, kind: 'forecast' as const })),
  ];

  if (combined.length === 0) {
    return (
      <div className="flex items-center justify-center h-44 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
        No time-series observations available for this selection.
      </div>
    );
  }

  const width = 680;
  const padLeft = 52;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allVals = combined.map((p) => p.value);
  if (thresholdValue !== undefined) allVals.push(thresholdValue);
  const maxVal = Math.max(10, ...allVals) * 1.12;

  const xAt = (idx: number) =>
    combined.length <= 1
      ? padLeft
      : padLeft + (idx / (combined.length - 1)) * plotW;
  const yAt = (val: number) => padTop + plotH - (val / maxVal) * plotH;

  const histPoints = combined
    .map((p, i) => (p.kind === 'historical' ? `${xAt(i)},${yAt(p.value)}` : null))
    .filter(Boolean) as string[];

  const splitIdx = historical.length - 1;
  const forecastStartPoints =
    splitIdx >= 0 && forecast.length > 0
      ? [
          `${xAt(splitIdx)},${yAt(combined[splitIdx].value)}`,
          ...forecast.map((f, j) => `${xAt(historical.length + j)},${yAt(f.value)}`),
        ]
      : forecast.map((f, j) => `${xAt(j)},${yAt(f.value)}`);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));
  const hovered = hoverIndex !== null ? combined[hoverIndex] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-slate-900 inline-block" aria-hidden="true" />
            <span>Historical observation ({unit})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-teal-600 inline-block" aria-hidden="true" />
            <span>Projected trajectory ({unit})</span>
          </span>
          {thresholdValue !== undefined && thresholdLabel && (
            <span className="inline-flex items-center gap-1.5 text-amber-700">
              <span className="w-3 h-0.5 border-t border-dotted border-amber-600 inline-block" aria-hidden="true" />
              <span>{thresholdLabel}</span>
            </span>
          )}
        </div>
        {hovered && (
          <div className="font-mono text-xs text-slate-900 tabular-nums">
            {hovered.date} · {hovered.value.toLocaleString()} {unit} ({hovered.kind === 'historical' ? 'Observed' : 'Forecast'})
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label="Historical and projected stock or demand chart"
      >
        {/* Horizontal grid lines */}
        {yTicks.map((tick) => {
          const y = yAt(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {tick.toLocaleString()}
              </text>
            </g>
          );
        })}

        {/* Threshold line */}
        {thresholdValue !== undefined && (
          <g>
            <line
              x1={padLeft}
              y1={yAt(thresholdValue)}
              x2={width - padRight}
              y2={yAt(thresholdValue)}
              stroke="#d97706"
              strokeWidth="1.25"
              strokeDasharray="3 3"
            />
          </g>
        )}

        {/* Today boundary */}
        {splitIdx >= 0 && forecast.length > 0 && (
          <g>
            <line
              x1={xAt(splitIdx)}
              y1={padTop}
              x2={xAt(splitIdx)}
              y2={padTop + plotH}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <text
              x={xAt(splitIdx)}
              y={padTop - 4}
              textAnchor="middle"
              className="fill-slate-500 text-[10px] font-medium"
            >
              Today
            </text>
          </g>
        )}

        {/* Historical curve */}
        {histPoints.length > 1 && (
          <polyline
            fill="none"
            stroke="#0f172a"
            strokeWidth="2.2"
            strokeLinejoin="round"
            points={histPoints.join(' ')}
          />
        )}

        {/* Forecast curve */}
        {forecastStartPoints.length > 1 && (
          <polyline
            fill="none"
            stroke="#0d9488"
            strokeWidth="2.2"
            strokeDasharray="6 4"
            strokeLinejoin="round"
            points={forecastStartPoints.join(' ')}
          />
        )}

        {/* Interactive points */}
        {combined.map((pt, i) => {
          const cx = xAt(i);
          const cy = yAt(pt.value);
          const isHovered = hoverIndex === i;
          return (
            <g key={`${pt.date}-${i}`}>
              <circle
                cx={cx}
                cy={cy}
                r={isHovered ? 5 : 2.5}
                fill={pt.kind === 'historical' ? '#0f172a' : '#0d9488'}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <rect
                x={cx - plotW / (combined.length * 2)}
                y={padTop}
                width={Math.max(8, plotW / combined.length)}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIndex(i)}
                onMouseLeave={() => setHoverIndex(null)}
              />
            </g>
          );
        })}

        {/* X-axis sparse labels */}
        {combined
          .map((pt, i) => ({ pt, i }))
          .filter(
            ({ i }) =>
              i === 0 ||
              i === combined.length - 1 ||
              i % Math.max(1, Math.floor(combined.length / 5)) === 0,
          )
          .map(({ pt, i }) => (
            <text
              key={`lbl-${i}`}
              x={xAt(i)}
              y={height - 8}
              textAnchor="middle"
              className="fill-slate-500 text-[10px] font-mono"
            >
              {pt.date.slice(5)}
            </text>
          ))}
      </svg>
    </div>
  );
}

export interface BarDatum {
  label: string;
  sublabel?: string;
  value: number;
  secondaryValue?: number;
  color: string;
  secondaryColor?: string;
  unit: string;
}

export function HorizontalBarChart({
  data,
  emptyMessage = 'No records match the current filter.',
}: {
  data: BarDatum[];
  emptyMessage?: string;
}) {
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-36 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
        {emptyMessage}
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0)),
  );

  return (
    <div className="space-y-3">
      {data.map((item) => {
        const pct = Math.min(100, (item.value / maxVal) * 100);
        const secPct =
          item.secondaryValue !== undefined
            ? Math.min(100, (item.secondaryValue / maxVal) * 100)
            : null;
        return (
          <div key={`${item.label}-${item.sublabel ?? ''}`} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <div className="min-w-0 truncate">
                <span className="font-medium text-slate-800">{item.label}</span>
                {item.sublabel && (
                  <span className="text-slate-400 ml-1.5">· {item.sublabel}</span>
                )}
              </div>
              <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                {item.value.toLocaleString()} {item.unit}
                {item.secondaryValue !== undefined
                  ? ` / ${item.secondaryValue.toLocaleString()} ROP`
                  : ''}
              </span>
            </div>
            <div className="relative h-2.5 w-full rounded-sm bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-sm transition-all duration-200"
                style={{ width: `${pct}%`, backgroundColor: item.color }}
              />
              {secPct !== null && (
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                  style={{ left: `${secPct}%` }}
                  title={`Reorder point: ${item.secondaryValue?.toLocaleString()}`}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function BatchExpiryTimeline({
  batches,
}: {
  batches: BatchExpiryAnalysis[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const topBatches = batches.slice(0, 10);

  if (topBatches.length === 0) {
    return (
      <div className="flex items-center justify-center h-36 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
        No batches available for expiry timeline analysis.
      </div>
    );
  }

  const maxDays = Math.max(90, ...topBatches.map((b) => Math.max(0, b.daysUntilExpiry)));

  return (
    <div className="space-y-2.5">
      {topBatches.map((b) => {
        const clampedDays = Math.max(0, Math.min(maxDays, b.daysUntilExpiry));
        const widthPct = b.daysUntilExpiry <= 0 ? 4 : Math.max(6, (clampedDays / maxDays) * 100);
        const barColor =
          b.expiryStatus === 'Confirmed Expired'
            ? '#b91c1c'
            : b.expiryStatus === 'Critical Expiry Risk'
              ? '#dc2626'
              : b.expiryStatus === 'Projected Expiry Risk'
                ? '#d97706'
                : b.expiryStatus === 'Expiring Soon (Will Consume)'
                  ? '#0284c7'
                  : '#0d9488';

        return (
          <button
            key={b.batchId}
            type="button"
            onClick={() => setSelectedId(selectedId === b.batchId ? null : b.batchId)}
            className="w-full text-left rounded-md p-2 hover:bg-slate-50 transition-colors border border-transparent hover:border-slate-200"
          >
            <div className="flex items-center justify-between gap-2 text-xs mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-semibold text-slate-900 shrink-0">
                  {b.batchNumber}
                </span>
                <span className="text-slate-600 truncate">
                  {b.medicineName} · {b.facilityName}
                </span>
              </div>
              <span className="font-mono text-slate-700 tabular-nums shrink-0">
                {b.daysUntilExpiry <= 0
                  ? `Expired ${Math.abs(b.daysUntilExpiry)}d ago`
                  : `${b.daysUntilExpiry}d left (${b.expiryDate})`}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
              <div
                className="h-full rounded-sm transition-all duration-200"
                style={{ width: `${widthPct}%`, backgroundColor: barColor }}
              />
            </div>
            {selectedId === b.batchId && (
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                {b.explanation}
              </p>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function RedistributionNetworkGraph({
  facilities,
  recommendations,
  transfers,
}: {
  facilities: Facility[];
  recommendations: RedistributionRecommendation[];
  transfers: RedistributionTransfer[];
}) {
  const [activeFacilityId, setActiveFacilityId] = useState<string | null>(null);

  // Arrange facilities cleanly on a 640x280 spatial canvas preserving relative geography
  const lats = facilities.map((f) => f.latitude);
  const lons = facilities.map((f) => f.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);

  const width = 640;
  const height = 280;
  const padX = 90;
  const padY = 48;

  const nodePositions = new Map<string, { x: number; y: number }>();
  facilities.forEach((f) => {
    const nx =
      maxLon === minLon ? 0.5 : (f.longitude - minLon) / (maxLon - minLon);
    const ny =
      maxLat === minLat ? 0.5 : 1 - (f.latitude - minLat) / (maxLat - minLat);
    nodePositions.set(f.id, {
      x: padX + nx * (width - padX * 2),
      y: padY + ny * (height - padY * 2),
    });
  });

  const activeTransfers = transfers.filter(
    (t) => t.status === 'Approved' || t.status === 'In Transit' || t.status === 'Completed',
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-teal-600 inline-block" aria-hidden="true" />
            <span>Recommended transfer route</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-slate-900 inline-block" aria-hidden="true" />
            <span>Authorized / completed transfer</span>
          </span>
        </div>
        <span className="text-slate-500">Click a facility node to filter routes</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto bg-slate-50 rounded-lg border border-slate-200"
        role="img"
        aria-label="Facility redistribution network diagram"
      >
        <defs>
          <marker
            id="arrow-rec"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,1 L7,4 L0,7 Z" fill="#0d9488" />
          </marker>
          <marker
            id="arrow-auth"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,1 L7,4 L0,7 Z" fill="#0f172a" />
          </marker>
        </defs>

        {/* Recommended arcs */}
        {recommendations
          .filter(
            (r) =>
              !activeFacilityId ||
              r.donorFacilityId === activeFacilityId ||
              r.recipientFacilityId === activeFacilityId,
          )
          .map((rec, idx) => {
            const p1 = nodePositions.get(rec.donorFacilityId);
            const p2 = nodePositions.get(rec.recipientFacilityId);
            if (!p1 || !p2) return null;
            const mx = (p1.x + p2.x) / 2;
            const my = (p1.y + p2.y) / 2 - 22 - (idx % 3) * 10;
            return (
              <g key={rec.recommendationId}>
                <path
                  d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                  fill="none"
                  stroke="#0d9488"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  markerEnd="url(#arrow-rec)"
                />
                <text
                  x={mx}
                  y={my + 6}
                  textAnchor="middle"
                  className="fill-teal-800 text-[10px] font-mono font-semibold"
                >
                  {rec.suggestedQuantity} {rec.unit}
                </text>
              </g>
            );
          })}

        {/* Authorized / completed arcs */}
        {activeTransfers
          .filter(
            (t) =>
              !activeFacilityId ||
              t.donorFacilityId === activeFacilityId ||
              t.recipientFacilityId === activeFacilityId,
          )
          .map((tr) => {
            const p1 = nodePositions.get(tr.donorFacilityId);
            const p2 = nodePositions.get(tr.recipientFacilityId);
            if (!p1 || !p2) return null;
            const mx = (p1.x + p2.x) / 2;
            const my = (p1.y + p2.y) / 2 + 24;
            return (
              <path
                key={tr.id}
                d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                fill="none"
                stroke="#0f172a"
                strokeWidth="2"
                markerEnd="url(#arrow-auth)"
              />
            );
          })}

        {/* Facility nodes */}
        {facilities.map((fac) => {
          const pos = nodePositions.get(fac.id);
          if (!pos) return null;
          const isDonor = recommendations.some((r) => r.donorFacilityId === fac.id);
          const isRecip = recommendations.some((r) => r.recipientFacilityId === fac.id);
          const selected = activeFacilityId === fac.id;
          const fill = isRecip ? '#b91c1c' : isDonor ? '#0d9488' : '#0f172a';

          return (
            <g
              key={fac.id}
              onClick={() => setActiveFacilityId(selected ? null : fac.id)}
              className="cursor-pointer"
            >
              <circle
                cx={pos.x}
                cy={pos.y}
                r={selected ? 16 : 12}
                fill={fill}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <text
                x={pos.x}
                y={pos.y + 26}
                textAnchor="middle"
                className="fill-slate-900 text-[11px] font-semibold"
              >
                {fac.name}
              </text>
              <text
                x={pos.x}
                y={pos.y + 39}
                textAnchor="middle"
                className="fill-slate-500 text-[9px] font-mono"
              >
                {fac.code}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
