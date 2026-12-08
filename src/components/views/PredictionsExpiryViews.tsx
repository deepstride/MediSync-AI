import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  BatchExpiryAnalysis,
  RiskLevel,
  StockoutPrediction,
  SupplyChainDatabase,
} from '../../types/supply';
import {
  BatchExpiryTimeline,
  DualLineForecastChart,
  HorizontalBarChart,
} from '../charts/SupplyCharts';
import type { NavSectionId } from '../layout/AppShell';
import { ErrorBanner, StatusLabel, severityToTone } from '../ui/StatusBadge';

export function StockPredictionsView({
  db,
  predictions,
  selectedFacilityId,
  globalSearch,
  onUpdateDemand,
}: {
  db: SupplyChainDatabase;
  predictions: StockoutPrediction[];
  selectedFacilityId: string;
  globalSearch: string;
  onUpdateDemand: (
    demandId: string,
    payload: {
      averageDailyConsumption?: number;
      safetyStock?: number;
      seasonalFactor?: number;
    },
  ) => Promise<void>;
}) {
  const [severityFilter, setSeverityFilter] = useState<'all' | RiskLevel>('all');
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingDemand, setSavingDemand] = useState(false);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return predictions.filter((p) => {
      if (selectedFacilityId !== 'all' && p.facilityId !== selectedFacilityId) return false;
      if (severityFilter !== 'all' && p.shortageSeverity !== severityFilter) return false;
      if (q) {
        const hay = `${p.medicineName} ${p.medicineCode} ${p.facilityName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [predictions, selectedFacilityId, severityFilter, globalSearch]);

  const activePred =
    filtered.find((p) => p.key === selectedKey) ?? filtered[0] ?? null;

  const activeDemand = useMemo(() => {
    if (!activePred) return null;
    return (
      db.demands.find(
        (d) =>
          d.facilityId === activePred.facilityId &&
          d.medicineId === activePred.medicineId,
      ) ?? null
    );
  }, [db.demands, activePred]);

  const [editDaily, setEditDaily] = useState<string>('');
  const [editSafety, setEditSafety] = useState<string>('');
  const [editSeasonal, setEditSeasonal] = useState<string>('');

  const handleLoadEditor = () => {
    if (!activeDemand) return;
    setEditDaily(String(activeDemand.averageDailyConsumption));
    setEditSafety(String(activeDemand.safetyStock));
    setEditSeasonal(String(activeDemand.seasonalFactor));
  };

  const handleSaveDemand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDemand) return;
    setErrorMsg(null);
    setSavingDemand(true);
    try {
      await onUpdateDemand(activeDemand.id, {
        averageDailyConsumption: Number(editDaily),
        safetyStock: Number(editSafety),
        seasonalFactor: Number(editSeasonal),
      });
      setEditDaily('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update demand parameters.');
    } finally {
      setSavingDemand(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}

      {/* Transparent Formula Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Deterministic Stockout & Reorder Forecasting Model
          </h2>
          <p className="text-xs text-slate-600 font-mono">
            Days Remaining = Available Stock / (Base Daily Consumption × Seasonal Factor) · Reorder Point = (Effective Demand × Lead Time) + Safety Stock
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          {(['all', 'Critical', 'High', 'Medium', 'Low'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setSeverityFilter(lvl)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                severityFilter === lvl
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lvl === 'all' ? 'All Levels' : lvl}
            </button>
          ))}
        </div>
      </div>

      {/* Main Predictions Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Medicine</th>
                <th className="py-3 px-4">Facility</th>
                <th className="py-3 px-4 text-right">Active Stock</th>
                <th className="py-3 px-4 text-right">Eff. Demand</th>
                <th className="py-3 px-4 text-right">Lead Time</th>
                <th className="py-3 px-4 text-right">Reorder Point</th>
                <th className="py-3 px-4 text-right">Days Left</th>
                <th className="py-3 px-4">Predicted Stockout</th>
                <th className="py-3 px-4">Risk Level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No stockout predictions match the selected filters.
                  </td>
                </tr>
              )}
              {filtered.map((p) => {
                const isSelected = activePred?.key === p.key;
                return (
                  <tr
                    key={p.key}
                    onClick={() => {
                      setSelectedKey(p.key);
                      setEditDaily('');
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{p.medicineName}</div>
                      <div className="font-mono text-[11px] text-slate-400">{p.medicineCode}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{p.facilityName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {p.currentAvailableStock.toLocaleString()} {p.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {p.effectiveDailyDemand}/d
                      <span className="text-slate-400 ml-1">({p.seasonalFactor.toFixed(2)}×)</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {p.supplierLeadTimeDays}d
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {p.reorderPoint.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {p.daysOfStockRemaining !== null ? `${p.daysOfStockRemaining}d` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {p.predictedStockoutDate ?? '—'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel
                        label={p.shortageSeverity}
                        tone={severityToTone(p.shortageSeverity)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Prediction Deep-Dive & Parameter Adjustment */}
      {activePred && activeDemand && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  {activePred.medicineName} — {activePred.facilityName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Projected depletion & scheduled PO arrival trajectory ({db.settings.forecastHorizonDays}-day horizon)
                </p>
              </div>
              <StatusLabel
                label={`${activePred.shortageSeverity} Risk`}
                tone={severityToTone(activePred.shortageSeverity)}
              />
            </div>

            <DualLineForecastChart
              historical={activeDemand.historicalDailySeries
                .slice(-14)
                .map((h) => ({ date: h.date, value: activePred.currentAvailableStock }))}
              forecast={activePred.projectedCurve.map((pt) => ({
                date: pt.date,
                value: pt.projectedStock,
              }))}
              unit={activePred.unit}
              thresholdValue={activePred.reorderPoint}
              thresholdLabel={`Reorder Point (${activePred.reorderPoint.toLocaleString()} ${activePred.unit})`}
            />

            <div className="border-t border-slate-100 pt-3 space-y-1.5">
              <div className="text-xs font-semibold text-slate-800">
                Calculation Transparency & Assumptions
              </div>
              <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                {activePred.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span>Adjust Demand & Safety Parameters</span>
              </h3>
              {!editDaily && (
                <button
                  type="button"
                  onClick={handleLoadEditor}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-900"
                >
                  Edit Parameters
                </button>
              )}
            </div>

            {!editDaily ? (
              <div className="space-y-3 text-xs">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Base Daily Consumption</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {activeDemand.averageDailyConsumption} {activePred.unit}/day
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Seasonal Surge Multiplier</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {activeDemand.seasonalFactor.toFixed(2)}×
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Safety Stock Buffer</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {activeDemand.safetyStock.toLocaleString()} {activePred.unit}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-500">Primary Supplier Lead Time</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {activePred.supplierLeadTimeDays} days
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 pt-2">
                  Estimates assume constant daily consumption scaled by seasonal demand factor and exclude expired lots.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSaveDemand} className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">
                    Average Daily Consumption ({activePred.unit}/day)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    required
                    value={editDaily}
                    onChange={(e) => setEditDaily(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">
                    Safety Stock ({activePred.unit})
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={editSafety}
                    onChange={(e) => setEditSafety(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">
                    Seasonal Factor (0.20 – 4.00)
                  </span>
                  <input
                    type="number"
                    min={0.2}
                    max={4.0}
                    step="0.05"
                    required
                    value={editSeasonal}
                    onChange={(e) => setEditSeasonal(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditDaily('')}
                    className="h-9 px-3 rounded-lg border border-slate-200 text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDemand}
                    className="h-9 px-4 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 disabled:opacity-50"
                  >
                    {savingDemand ? 'Recalculating...' : 'Save & Recalculate'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ExpiryIntelligenceView({
  expiryAnalysis,
  selectedFacilityId,
  globalSearch,
  onNavigate,
}: {
  expiryAnalysis: BatchExpiryAnalysis[];
  selectedFacilityId: string;
  globalSearch: string;
  onNavigate: (section: NavSectionId) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'risk-only' | 'expired-only'>('all');

  const scoped = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return expiryAnalysis.filter((e) => {
      if (selectedFacilityId !== 'all' && e.facilityId !== selectedFacilityId) return false;
      if (statusFilter === 'risk-only' && e.estimatedUnusedQty <= 0) return false;
      if (statusFilter === 'expired-only' && e.expiryStatus !== 'Confirmed Expired') return false;
      if (q) {
        const hay = `${e.medicineName} ${e.batchNumber} ${e.facilityName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expiryAnalysis, selectedFacilityId, statusFilter, globalSearch]);

  const confirmedExpired = scoped.filter((e) => e.expiryStatus === 'Confirmed Expired');
  const projectedRisk = scoped.filter(
    (e) =>
      e.expiryStatus === 'Critical Expiry Risk' ||
      e.expiryStatus === 'Projected Expiry Risk',
  );
  const totalRiskUsd = scoped
    .filter((e) => e.estimatedUnusedQty > 0)
    .reduce((sum, e) => sum + e.estimatedWastageValueUsd, 0);

  const wastageBarData = projectedRisk.concat(confirmedExpired).map((e) => ({
    label: `${e.batchNumber} (${e.medicineName})`,
    sublabel: e.facilityName,
    value: e.estimatedUnusedQty,
    color: e.expiryStatus === 'Confirmed Expired' ? '#b91c1c' : '#d97706',
    unit: e.unit,
  }));

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Confirmed Expired Stock</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {confirmedExpired.length} batch(es)
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Quarantined and excluded from active stockout runway
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Projected Expiry Risk (FEFO)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {projectedRisk.length} batch(es)
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Active batches projected to expire before consumption
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Preventable & Expired Value</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            ${totalRiskUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Valuation of estimated unused & expired quantities
          </p>
        </div>
      </div>

      {/* Filter Bar + Timeline & Wastage Bars */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Batch Expiry Timeline (FEFO Sequence)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any batch bar to inspect First Expiry, First Out consumption logic
              </p>
            </div>
          </div>
          <BatchExpiryTimeline batches={scoped} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Expiry-Risk & Expired Quantities
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Units projected unused prior to batch expiration
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('redistribution')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              <span>Redistribute Surplus</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <HorizontalBarChart
            data={wastageBarData}
            emptyMessage="No expiry wastage projected in current facility scope."
          />
        </div>
      </div>

      {/* FEFO Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Batch-Level Expiry & FEFO Priority Ledger
          </h3>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'All Batches' },
              { id: 'risk-only', label: 'At Expiry Risk' },
              { id: 'expired-only', label: 'Confirmed Expired' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Batch & FEFO</th>
                <th className="py-3 px-4">Medicine</th>
                <th className="py-3 px-4">Facility</th>
                <th className="py-3 px-4">Expiry Date</th>
                <th className="py-3 px-4 text-right">Available</th>
                <th className="py-3 px-4 text-right">Est. Consumed</th>
                <th className="py-3 px-4 text-right">Est. Unused</th>
                <th className="py-3 px-4 text-right">Exposure ($)</th>
                <th className="py-3 px-4">Classification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {scoped.map((e) => (
                <tr key={e.batchId} className="hover:bg-slate-50/80">
                  <td className="py-3 px-4 font-mono">
                    <div className="font-semibold text-slate-900">{e.batchNumber}</div>
                    <div className="text-[11px] text-slate-500">
                      {e.fefoRank > 0 ? `FEFO #${e.fefoRank}` : 'Quarantine'}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{e.medicineName}</div>
                    <div className="text-[11px] text-slate-500">{e.storageCondition}</div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{e.facilityName}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-800">
                    <div>{e.expiryDate}</div>
                    <div className="text-[11px] text-slate-500 font-sans">
                      {e.daysUntilExpiry <= 0
                        ? `Expired ${Math.abs(e.daysUntilExpiry)}d ago`
                        : `${e.daysUntilExpiry} days left`}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {e.quantityAvailable.toLocaleString()} {e.unit}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                    {e.expectedConsumptionBeforeExpiry.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {e.estimatedUnusedQty.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                    ${e.estimatedWastageValueUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-3 px-4">
                    <StatusLabel
                      label={e.expiryStatus}
                      tone={severityToTone(e.expiryStatus)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
