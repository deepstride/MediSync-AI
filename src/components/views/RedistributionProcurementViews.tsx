import { Check, Plus, Save, ShieldCheck, Truck, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  ProcurementRecommendation,
  PurchaseOrderStatus,
  RedistributionRecommendation,
  SupplyChainDatabase,
} from '../../types/supply';
import {
  HorizontalBarChart,
  RedistributionNetworkGraph,
} from '../charts/SupplyCharts';
import { ErrorBanner, StatusLabel, severityToTone } from '../ui/StatusBadge';

export function RedistributionView({
  db,
  recommendations,
  selectedFacilityId,
  onRequestTransfer,
  onDirectApprove,
  onDirectReject,
  onAuthorizeTransfer,
}: {
  db: SupplyChainDatabase;
  recommendations: RedistributionRecommendation[];
  selectedFacilityId: string;
  onRequestTransfer: (rec: RedistributionRecommendation) => Promise<void>;
  onDirectApprove: (rec: RedistributionRecommendation) => Promise<void>;
  onDirectReject: (rec: RedistributionRecommendation) => Promise<void>;
  onAuthorizeTransfer: (
    transferId: string,
    decision: 'approve' | 'reject' | 'complete',
  ) => Promise<void>;
}) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const facMap = useMemo(() => new Map(db.facilities.map((f) => [f.id, f])), [db.facilities]);
  const medMap = useMemo(() => new Map(db.medicines.map((m) => [m.id, m])), [db.medicines]);

  const scopedRecs = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? recommendations
        : recommendations.filter(
            (r) =>
              r.donorFacilityId === selectedFacilityId ||
              r.recipientFacilityId === selectedFacilityId,
          ),
    [recommendations, selectedFacilityId],
  );

  const scopedTransfers = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? db.transfers
        : db.transfers.filter(
            (t) =>
              t.donorFacilityId === selectedFacilityId ||
              t.recipientFacilityId === selectedFacilityId,
          ),
    [db.transfers, selectedFacilityId],
  );

  const runAction = async (id: string, fn: () => Promise<void>) => {
    setErrorMsg(null);
    setBusyId(id);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transfer action failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Inter-Facility Redistribution Network
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Donor reserves are strictly protected ({db.settings.donorBufferMultiplier.toFixed(2)}× lead-time + safety stock). Expired or incompatible batches are excluded.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800">
            <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <span>Donor Reserve Guard Active</span>
          </div>
        </div>
        <RedistributionNetworkGraph
          facilities={db.facilities}
          recommendations={scopedRecs}
          transfers={scopedTransfers}
        />
      </div>

      {/* Recommendations */}
      <div className="space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-900">
          Recommended Safe Transfers ({scopedRecs.length})
        </h3>

        {scopedRecs.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-500">
            No additional redistribution transfers are currently eligible without compromising donor reserves.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {scopedRecs.map((rec) => (
            <div
              key={rec.recommendationId}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-display text-sm font-semibold text-slate-900">
                    {rec.medicineName} · Batch {rec.batchNumber}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {rec.donorFacilityName} → {rec.recipientFacilityName}
                  </div>
                </div>
                <span className="font-mono text-sm font-semibold text-teal-700 tabular-nums shrink-0">
                  {rec.suggestedQuantity.toLocaleString()} {rec.unit}
                </span>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">{rec.reason}</p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-[11px]">
                <div>
                  <span className="text-slate-400 block">Donor Post-Transfer</span>
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    {rec.donorPostTransferStock.toLocaleString()} (min {rec.donorRequiredReserve.toLocaleString()})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Shortage Relief</span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    +{rec.shortageReductionDays} days
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Transit & Distance</span>
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    ~{rec.estimatedTransitHours}h · {rec.distanceKm} km
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Cold-Chain & Expiry</span>
                  <span className="font-semibold text-slate-800">
                    {rec.coldChainVerified ? 'Verified' : 'Check Req.'} · {rec.expiryDate}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busyId === rec.recommendationId}
                  onClick={() => runAction(rec.recommendationId, () => onDirectReject(rec))}
                  className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={busyId === rec.recommendationId}
                  onClick={() => runAction(rec.recommendationId, () => onRequestTransfer(rec))}
                  className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  Queue for Review
                </button>
                <button
                  type="button"
                  disabled={busyId === rec.recommendationId}
                  onClick={() => runAction(rec.recommendationId, () => onDirectApprove(rec))}
                  className="h-8 px-3.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50"
                >
                  {busyId === rec.recommendationId ? 'Processing...' : 'Approve Transfer'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Authorization Queue & Audit History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Transfer Authorization Queue & Audit Trail
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Approved transfers persist in SQLite, deduct donor stock, credit the recipient facility, and recalculate forecasts.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Transfer ID</th>
                <th className="py-3 px-4">Route</th>
                <th className="py-3 px-4">Medicine & Batch</th>
                <th className="py-3 px-4 text-right">Qty</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Audit Trail</th>
                <th className="py-3 px-4 text-right">Workflow Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {scopedTransfers.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No redistribution transfers recorded yet.
                  </td>
                </tr>
              )}
              {scopedTransfers.map((tr) => {
                const donor = facMap.get(tr.donorFacilityId);
                const recip = facMap.get(tr.recipientFacilityId);
                const med = medMap.get(tr.medicineId);
                return (
                  <tr key={tr.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      {tr.transferCode}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{donor?.name ?? tr.donorFacilityId}</div>
                      <div className="text-[11px] text-slate-500">
                        → {recip?.name ?? tr.recipientFacilityId}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{med?.name ?? tr.medicineId}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {tr.batchNumber} · Exp {tr.expiryDate}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {tr.quantity.toLocaleString()} {tr.unit}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel label={tr.status} tone={severityToTone(tr.status)} />
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-500">
                      {tr.authorizedBy
                        ? `${tr.authorizedBy} · ${tr.authorizedAt?.slice(0, 10)}`
                        : `Requested ${tr.requestedAt.slice(0, 10)}`}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {tr.status === 'Pending Approval' && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === tr.id}
                            onClick={() =>
                              runAction(tr.id, () => onAuthorizeTransfer(tr.id, 'approve'))
                            }
                            className="h-8 px-2.5 inline-flex items-center gap-1 rounded bg-teal-700 text-white font-semibold hover:bg-teal-800 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === tr.id}
                            onClick={() =>
                              runAction(tr.id, () => onAuthorizeTransfer(tr.id, 'reject'))
                            }
                            className="h-8 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}
                      {tr.status === 'Approved' && (
                        <button
                          type="button"
                          disabled={busyId === tr.id}
                          onClick={() =>
                            runAction(tr.id, () => onAuthorizeTransfer(tr.id, 'complete'))
                          }
                          className="h-8 px-3 inline-flex items-center gap-1 rounded border border-slate-200 text-slate-800 font-medium hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mark Delivered</span>
                        </button>
                      )}
                      {(tr.status === 'Completed' || tr.status === 'Rejected') && (
                        <span className="text-slate-400">Archived</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ProcurementView({
  db,
  recommendations,
  selectedFacilityId,
  onCreatePo,
  onGeneratePlan,
  onUpdatePoStatus,
}: {
  db: SupplyChainDatabase;
  recommendations: ProcurementRecommendation[];
  selectedFacilityId: string;
  onCreatePo: (payload: {
    facilityId: string;
    medicineId: string;
    supplierId: string;
    quantityOrdered: number;
    recommendedByEngine: boolean;
    rationale: string;
    approveImmediately?: boolean;
  }) => Promise<void>;
  onGeneratePlan: (
    items: Array<{
      facilityId: string;
      medicineId: string;
      supplierId: string;
      quantityOrdered: number;
      rationale?: string;
    }>,
  ) => Promise<void>;
  onUpdatePoStatus: (poId: string, status: PurchaseOrderStatus) => Promise<void>;
}) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [planMessage, setPlanMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCustomModal, setShowCustomModal] = useState(false);

  // Editable quantities & selected items for batch procurement plan generation
  const [editedQtyMap, setEditedQtyMap] = useState<Record<string, number>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const [customFacId, setCustomFacId] = useState(db.facilities[0]?.id ?? '');
  const [customMedId, setCustomMedId] = useState(db.medicines[0]?.id ?? '');
  const [customSupId, setCustomSupId] = useState(db.suppliers[0]?.id ?? '');
  const [customQty, setCustomQty] = useState('300');
  const [customRationale, setCustomRationale] = useState('Manual replenishment plan item');

  const facMap = useMemo(() => new Map(db.facilities.map((f) => [f.id, f])), [db.facilities]);
  const medMap = useMemo(() => new Map(db.medicines.map((m) => [m.id, m])), [db.medicines]);
  const supMap = useMemo(() => new Map(db.suppliers.map((s) => [s.id, s])), [db.suppliers]);

  const scopedRecs = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? recommendations
        : recommendations.filter((r) => r.facilityId === selectedFacilityId),
    [recommendations, selectedFacilityId],
  );

  const scopedPos = useMemo(
    () =>
      selectedFacilityId === 'all'
        ? db.purchaseOrders
        : db.purchaseOrders.filter((p) => p.facilityId === selectedFacilityId),
    [db.purchaseOrders, selectedFacilityId],
  );

  const supplierLeadBars = db.suppliers.map((s) => ({
    label: s.name,
    sublabel: `${s.reliabilityScore}% on-time`,
    value: s.averageLeadTimeDays,
    color: s.coldChainCertified ? '#0d9488' : '#0f172a',
    unit: 'days',
  }));

  const getQtyForRec = (rec: ProcurementRecommendation) =>
    editedQtyMap[rec.recommendationId] ?? rec.recommendedOrderQty;

  const isSelectedForPlan = (rec: ProcurementRecommendation) =>
    selectedIds[rec.recommendationId] ?? true;

  const selectedPlanItems = scopedRecs.filter(isSelectedForPlan);
  const totalSelectedPlanCost = selectedPlanItems.reduce(
    (sum, rec) => sum + getQtyForRec(rec) * rec.unitCostUsd,
    0,
  );

  const handleSaveBatchPlan = async () => {
    if (selectedPlanItems.length === 0) return;
    setErrorMsg(null);
    setPlanMessage(null);
    setBusyId('batch-plan');
    try {
      await onGeneratePlan(
        selectedPlanItems.map((rec) => ({
          facilityId: rec.facilityId,
          medicineId: rec.medicineId,
          supplierId: rec.supplierId,
          quantityOrdered: getQtyForRec(rec),
          rationale: rec.explanation,
        })),
      );
      setPlanMessage(
        `Saved ${selectedPlanItems.length} item(s) ($${totalSelectedPlanCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}) as Saved Plan records in SQLite. No external orders were placed automatically.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save procurement plan.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (poId: string, status: PurchaseOrderStatus) => {
    setErrorMsg(null);
    setBusyId(poId);
    try {
      await onUpdatePoStatus(poId, status);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update purchase order.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusyId('custom');
    try {
      await onCreatePo({
        facilityId: customFacId,
        medicineId: customMedId,
        supplierId: customSupId,
        quantityOrdered: Number(customQty),
        recommendedByEngine: false,
        rationale: customRationale,
        approveImmediately: false,
      });
      setShowCustomModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create purchase order.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
      {planMessage && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900">
          {planMessage}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Editable Procurement Plan Builder ({scopedRecs.length} flagged)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust recommended quantities, review facility budgets, and save plan to SQLite (never auto-places external orders)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCustomModal(true)}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Custom Item</span>
              </button>
              <button
                type="button"
                disabled={busyId === 'batch-plan' || selectedPlanItems.length === 0}
                onClick={handleSaveBatchPlan}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {busyId === 'batch-plan'
                    ? 'Saving Plan...'
                    : `Save Plan (${selectedPlanItems.length} · $${Math.round(totalSelectedPlanCost).toLocaleString()})`}
                </span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {scopedRecs.length === 0 && (
              <div className="p-6 text-xs text-slate-500">
                All monitored facility-medicine pairs are currently covered above their reorder points.
              </div>
            )}
            {scopedRecs.map((rec) => {
              const qtyVal = getQtyForRec(rec);
              const lineCost = qtyVal * rec.unitCostUsd;
              const checked = isSelectedForPlan(rec);
              return (
                <div key={rec.recommendationId} className="p-4 sm:px-5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({
                            ...prev,
                            [rec.recommendationId]: e.target.checked,
                          }))
                        }
                        className="mt-1 rounded border-slate-300 text-teal-700"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-display text-sm font-semibold text-slate-900">
                            {rec.medicineName}
                          </span>
                          <StatusLabel label={rec.priority} tone={severityToTone(rec.priority)} />
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {rec.facilityName} · Reorder by{' '}
                          <span className="font-mono">{rec.suggestedReorderDate}</span> ·{' '}
                          {rec.supplierName} ({rec.supplierLeadTimeDays}d lead, ETA{' '}
                          {rec.estimatedDeliveryDate})
                        </div>
                      </div>
                    </label>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <label className="text-[11px] text-slate-500 block">
                          Plan Qty ({rec.unit})
                        </label>
                        <input
                          type="number"
                          min={10}
                          step={10}
                          value={qtyVal}
                          onChange={(e) =>
                            setEditedQtyMap((prev) => ({
                              ...prev,
                              [rec.recommendationId]: Math.max(1, Number(e.target.value)),
                            }))
                          }
                          aria-label={`Order quantity for ${rec.medicineName} at ${rec.facilityName}`}
                          className="w-24 h-8 px-2 text-right font-mono text-xs font-semibold border border-slate-200 rounded-md"
                        />
                      </div>
                      <div className="text-right min-w-[90px]">
                        <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          ${lineCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {lineCost <= rec.facilityMonthlyBudgetUsd ? 'Within budget' : 'Exceeds budget'}
                        </div>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 pl-6">{rec.explanation}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Supplier Lead-Time Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Supplier Lead-Time Analysis
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Average fulfillment days and delivery reliability across contracted suppliers
            </p>
          </div>
          <HorizontalBarChart data={supplierLeadBars} />
        </div>
      </div>

      {/* Saved Plans & Purchase Orders Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Saved Procurement Plans & Purchase Orders
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Plans remain internal until explicitly approved. Marking Delivered creates a received batch in SQLite.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4">Facility</th>
                <th className="py-3 px-4">Medicine</th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4 text-right">Quantity</th>
                <th className="py-3 px-4 text-right">Total Cost</th>
                <th className="py-3 px-4">ETA</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Workflow</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {scopedPos.map((po) => {
                const fac = facMap.get(po.facilityId);
                const med = medMap.get(po.medicineId);
                const sup = supMap.get(po.supplierId);
                return (
                  <tr key={po.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      {po.poNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{fac?.name ?? po.facilityId}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {med?.name ?? po.medicineId}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{sup?.name ?? po.supplierId}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {po.quantityOrdered.toLocaleString()} {po.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      ${po.totalCostUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {po.expectedDeliveryDate}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel label={po.status} tone={severityToTone(po.status)} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {(po.status === 'Saved Plan' || po.status === 'Pending Approval' || po.status === 'Draft') && (
                          <button
                            type="button"
                            disabled={busyId === po.id}
                            onClick={() => handleStatusChange(po.id, 'Approved')}
                            className="h-8 px-2.5 rounded bg-slate-900 text-white font-semibold hover:bg-slate-800"
                          >
                            Approve
                          </button>
                        )}
                        {po.status === 'Approved' && (
                          <button
                            type="button"
                            disabled={busyId === po.id}
                            onClick={() => handleStatusChange(po.id, 'In Transit')}
                            className="h-8 px-2.5 rounded border border-slate-200 text-slate-800 font-medium hover:bg-slate-50"
                          >
                            In Transit
                          </button>
                        )}
                        {(po.status === 'Approved' || po.status === 'In Transit') && (
                          <button
                            type="button"
                            disabled={busyId === po.id}
                            onClick={() => handleStatusChange(po.id, 'Delivered')}
                            className="h-8 px-2.5 rounded bg-teal-700 text-white font-semibold hover:bg-teal-800"
                          >
                            Receive Stock
                          </button>
                        )}
                        {(po.status === 'Saved Plan' || po.status === 'Pending Approval' || po.status === 'Draft') && (
                          <button
                            type="button"
                            disabled={busyId === po.id}
                            onClick={() => handleStatusChange(po.id, 'Cancelled')}
                            className="h-8 px-2.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom PO Modal */}
      {showCustomModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Add Custom Procurement Item
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCustomSubmit} className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Facility</span>
                <select
                  value={customFacId}
                  onChange={(e) => setCustomFacId(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                >
                  {db.facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Medicine</span>
                <select
                  value={customMedId}
                  onChange={(e) => setCustomMedId(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                >
                  {db.medicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.unit})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Supplier</span>
                <select
                  value={customSupId}
                  onChange={(e) => setCustomSupId(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                >
                  {db.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.averageLeadTimeDays}d lead)
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Quantity</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={customQty}
                  onChange={(e) => setCustomQty(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Rationale</span>
                <input
                  type="text"
                  required
                  value={customRationale}
                  onChange={(e) => setCustomRationale(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg"
                />
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCustomModal(false)}
                  className="h-9 px-4 rounded-lg border border-slate-200 text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'custom'}
                  className="h-9 px-4 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800"
                >
                  Save to Plan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
