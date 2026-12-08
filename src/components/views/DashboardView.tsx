import { ArrowRight } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  AlertRecord,
  BatchExpiryAnalysis,
  ProcurementRecommendation,
  RedistributionRecommendation,
  StockoutPrediction,
  SupplyChainDatabase,
} from '../../types/supply';
import {
  DonutChart,
  DualLineForecastChart,
  HorizontalBarChart,
} from '../charts/SupplyCharts';
import type { NavSectionId } from '../layout/AppShell';
import { StatusLabel, severityToTone } from '../ui/StatusBadge';

interface DashboardViewProps {
  db: SupplyChainDatabase;
  predictions: StockoutPrediction[];
  expiryAnalysis: BatchExpiryAnalysis[];
  redistributions: RedistributionRecommendation[];
  procurements: ProcurementRecommendation[];
  alerts: AlertRecord[];
  selectedFacilityId: string;
  onNavigate: (section: NavSectionId) => void;
}

export function DashboardView({
  db,
  predictions,
  expiryAnalysis,
  redistributions,
  procurements,
  alerts,
  selectedFacilityId,
  onNavigate,
}: DashboardViewProps) {
  const scopedPredictions = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? predictions
        : predictions.filter((p) => p.facilityId === selectedFacilityId),
    [predictions, selectedFacilityId],
  );

  const scopedExpiry = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? expiryAnalysis
        : expiryAnalysis.filter((e) => e.facilityId === selectedFacilityId),
    [expiryAnalysis, selectedFacilityId],
  );

  const scopedRedist = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? redistributions
        : redistributions.filter(
            (r) =>
              r.donorFacilityId === selectedFacilityId ||
              r.recipientFacilityId === selectedFacilityId,
          ),
    [redistributions, selectedFacilityId],
  );

  const scopedAlerts = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? alerts
        : alerts.filter((a) => a.facilityId === selectedFacilityId),
    [alerts, selectedFacilityId],
  );

  const [selectedPredKey, setSelectedPredKey] = useState<string>('');
  const activePred =
    scopedPredictions.find((p) => p.key === selectedPredKey) ??
    scopedPredictions[0] ??
    null;

  const activeDemandRecord = useMemo(() => {
    if (!activePred) return null;
    return (
      db.demands.find(
        (d) =>
          d.facilityId === activePred.facilityId &&
          d.medicineId === activePred.medicineId,
      ) ?? null
    );
  }, [db.demands, activePred]);

  const statusCounts = useMemo(() => {
    const counts = { Healthy: 0, Low: 0, Critical: 0, 'Out of Stock': 0 };
    for (const p of scopedPredictions) {
      counts[p.stockStatus] += 1;
    }
    return [
      { label: 'Healthy', value: counts.Healthy, color: '#0d9488' },
      { label: 'Low Stock', value: counts.Low, color: '#d97706' },
      { label: 'Critical', value: counts.Critical, color: '#dc2626' },
      { label: 'Out of Stock', value: counts['Out of Stock'], color: '#7f1d1d' },
    ];
  }, [scopedPredictions]);

  const facilityValueSegments = useMemo(() => {
    const medMap = new Map(db.medicines.map((m) => [m.id, m]));
    const colors = ['#0f172a', '#0d9488', '#0284c7', '#475569', '#0f766e'];
    return db.facilities.map((fac, idx) => {
      const totalUsd = db.batches
        .filter((b) => b.facilityId === fac.id)
        .reduce((sum, b) => {
          const med = medMap.get(b.medicineId);
          return sum + b.quantityAvailable * (med?.unitCostUsd ?? 0);
        }, 0);
      return {
        label: fac.name,
        value: Math.round(totalUsd),
        color: colors[idx % colors.length],
      };
    });
  }, [db.batches, db.facilities, db.medicines]);

  const medicineFacilityBars = useMemo(() => {
    if (!activePred) return [];
    return predictions
      .filter((p) => p.medicineId === activePred.medicineId)
      .map((p) => ({
        label: p.facilityName,
        sublabel: `${p.daysOfStockRemaining ?? 0}d runway`,
        value: p.currentAvailableStock,
        secondaryValue: p.reorderPoint,
        color:
          p.shortageSeverity === 'Critical'
            ? '#dc2626'
            : p.shortageSeverity === 'High'
              ? '#d97706'
              : '#0d9488',
        unit: p.unit,
      }));
  }, [predictions, activePred]);

  const criticalAlertsCount = scopedAlerts.filter((a) => a.severity === 'Critical').length;
  const predictedStockoutRiskCount = scopedPredictions.filter(
    (p) => p.shortageSeverity === 'Critical' || p.shortageSeverity === 'High',
  ).length;
  const approachingExpiryCount = scopedExpiry.filter(
    (e) => e.daysUntilExpiry <= db.settings.expiryWarningDays,
  ).length;
  const potentialWastageUsd = scopedExpiry
    .filter((e) => e.estimatedUnusedQty > 0)
    .reduce((sum, e) => sum + e.estimatedWastageValueUsd, 0);
  const totalRecommendedPoUsd = procurements.reduce(
    (sum, pr) => sum + pr.estimatedCostUsd,
    0,
  );

  const historicalStockCurve = useMemo(() => {
    if (!activePred || !activeDemandRecord) return [];
    const series = activeDemandRecord.historicalDailySeries;
    let running = activePred.currentAvailableStock;
    const reversed: Array<{ date: string; value: number }> = [];
    for (let i = series.length - 1; i >= 0; i--) {
      reversed.push({ date: series[i].date, value: Math.round(running) });
      running += series[i].units;
    }
    return reversed.reverse();
  }, [activePred, activeDemandRecord]);

  const forecastStockCurve = useMemo(() => {
    if (!activePred) return [];
    return activePred.projectedCurve
      .filter((pt) => pt.dayOffset > 0)
      .map((pt) => ({ date: pt.date, value: pt.projectedStock }));
  }, [activePred]);

  return (
    <div className="space-y-6">
      {/* 7-Metric Executive KPI Matrix */}
      <section aria-label="Key Supply Indicators" className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="bg-white border border-slate-200 rounded-xl p-5 text-left hover:border-slate-300 transition-colors"
          >
            <div className="text-xs font-medium text-slate-500">Total Medicines Tracked</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {db.medicines.length}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {db.batches.length} batches
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              Across {db.facilities.length} healthcare facilities
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('predictions')}
            className="bg-white border border-slate-200 rounded-xl p-5 text-left hover:border-slate-300 transition-colors"
          >
            <div className="text-xs font-medium text-slate-500">Critical Stock Alerts</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="font-mono text-2xl font-semibold text-red-700 tabular-nums">
                {criticalAlertsCount}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {predictedStockoutRiskCount} stockout risks
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              Threshold: ≤ {db.settings.criticalStockoutDays}d critical runway
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('expiry')}
            className="bg-white border border-slate-200 rounded-xl p-5 text-left hover:border-slate-300 transition-colors"
          >
            <div className="text-xs font-medium text-slate-500">Approaching Expiry & Wastage</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="font-mono text-2xl font-semibold text-amber-700 tabular-nums">
                ${Math.round(potentialWastageUsd).toLocaleString()}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {approachingExpiryCount} batches ≤ {db.settings.expiryWarningDays}d
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              FEFO-adjusted unused stock exposure
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('redistribution')}
            className="bg-white border border-slate-200 rounded-xl p-5 text-left hover:border-slate-300 transition-colors"
          >
            <div className="text-xs font-medium text-slate-500">Pending Redistributions</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="font-mono text-2xl font-semibold text-teal-700 tabular-nums">
                {scopedRedist.length}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                ${Math.round(totalRecommendedPoUsd).toLocaleString()} est. PO
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              {procurements.length} procurement item(s) flagged
            </div>
          </button>
        </div>
      </section>

      {/* Distribution Donut Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Stockout Risk Distribution
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Facility-medicine pairs classified against reorder point and lead-time risk
            </p>
          </div>
          <DonutChart
            segments={statusCounts}
            centerLabel="Monitored Pairs"
            unitLabel="monitored stock pairs"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Inventory Valuation by Facility (USD)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Normalized stock distribution across {db.facilities.length} healthcare facilities
            </p>
          </div>
          <DonutChart
            segments={facilityValueSegments}
            centerLabel="Total USD"
            unitLabel="facility inventory records"
          />
        </div>
      </section>

      {/* Interactive Trajectory + Facility Comparison */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Consumption Trend & Projected Stock Runway
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                30-day observed baseline vs. {db.settings.forecastHorizonDays}-day projected depletion
              </p>
            </div>
            <select
              value={activePred?.key ?? ''}
              onChange={(e) => setSelectedPredKey(e.target.value)}
              aria-label="Select facility and medicine trajectory"
              className="h-9 px-3 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600 max-w-xs"
            >
              {scopedPredictions.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.medicineName} — {p.facilityName}
                </option>
              ))}
            </select>
          </div>

          {activePred && (
            <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 pb-2 border-b border-slate-100">
                <StatusLabel
                  label={activePred.shortageSeverity + ' Risk'}
                  tone={severityToTone(activePred.shortageSeverity)}
                />
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Available: {activePred.currentAvailableStock.toLocaleString()} {activePred.unit}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Demand: {activePred.effectiveDailyDemand}/d
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  ROP: {activePred.reorderPoint.toLocaleString()} {activePred.unit}
                </span>
              </div>

              <DualLineForecastChart
                historical={historicalStockCurve}
                forecast={forecastStockCurve}
                unit={activePred.unit}
                thresholdValue={activePred.reorderPoint}
                thresholdLabel={`Reorder Point (${activePred.reorderPoint.toLocaleString()} ${activePred.unit})`}
              />
            </>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Facility-Level Inventory Comparison
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {activePred
                ? `${activePred.medicineName} (${activePred.unit}) vs. Reorder Point`
                : 'Select a medicine to compare'}
            </p>
          </div>
          <HorizontalBarChart data={medicineFacilityBars} />
        </div>
      </section>

      {/* Priority Action Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Immediate Supply Risk Queue
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Calculated from active SQLite batch inventory and facility demand rates (Initial baseline labeled DEMO DATA)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('predictions')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
          >
            <span>Open Stockout Intelligence</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 px-4">Medicine</th>
                <th className="py-2.5 px-4">Facility</th>
                <th className="py-2.5 px-4 text-right">Available</th>
                <th className="py-2.5 px-4 text-right">Daily Demand</th>
                <th className="py-2.5 px-4 text-right">Days Left</th>
                <th className="py-2.5 px-4 text-right">Rec. Reorder</th>
                <th className="py-2.5 px-4">Severity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {scopedPredictions.slice(0, 8).map((p) => (
                <tr key={p.key} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-slate-900">
                    <div>{p.medicineName}</div>
                    <div className="font-mono text-[11px] text-slate-400">{p.medicineCode}</div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">{p.facilityName}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {p.currentAvailableStock.toLocaleString()} {p.unit}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {p.effectiveDailyDemand}/d
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {p.daysOfStockRemaining !== null ? `${p.daysOfStockRemaining}d` : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    {p.recommendedReorderQty > 0
                      ? `${p.recommendedReorderQty.toLocaleString()} ${p.unit}`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusLabel
                      label={p.shortageSeverity}
                      tone={severityToTone(p.shortageSeverity)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
