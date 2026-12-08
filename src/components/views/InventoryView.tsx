import { ArrowUpDown, Edit3, Eye, Plus, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  BatchExpiryAnalysis,
  InventoryBatch,
  MeasurementUnit,
  MedicineCategory,
  StockoutPrediction,
  StorageRequirement,
  SupplyChainDatabase,
} from '../../types/supply';
import { DualLineForecastChart } from '../charts/SupplyCharts';
import { ErrorBanner, StatusLabel, severityToTone } from '../ui/StatusBadge';
import { IntegrationsView } from './AiIntegrationsReportsSettingsViews';

interface InventoryViewProps {
  db: SupplyChainDatabase;
  predictions: StockoutPrediction[];
  expiryAnalysis: BatchExpiryAnalysis[];
  selectedFacilityId: string;
  globalSearch: string;
  onAddBatch: (
    payload: Partial<InventoryBatch> & {
      newMedicine?: {
        name: string;
        genericName?: string;
        code?: string;
        category?: MedicineCategory;
        unit?: MeasurementUnit;
        storageRequirement?: StorageRequirement;
        unitCostUsd?: number;
      };
    },
  ) => Promise<void>;
  onUpdateBatch: (id: string, payload: Partial<InventoryBatch>) => Promise<void>;
  onSyncIntegration: (
    id: string,
    credentials?: Record<string, string>,
  ) => Promise<{ syncMessage?: string; syncSuccess?: boolean }>;
  onCommitImport: (payload: {
    fileName: string;
    format: 'CSV' | 'JSON';
    batches: InventoryBatch[];
    totalRows: number;
    rejectedRows: number;
  }) => Promise<void>;
}

type SortKey = 'medicine' | 'facility' | 'quantity' | 'expiryDate' | 'status';

export function InventoryView({
  db,
  predictions,
  expiryAnalysis,
  selectedFacilityId,
  globalSearch,
  onAddBatch,
  onUpdateBatch,
  onSyncIntegration,
  onCommitImport,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<'ledger' | 'sources'>('ledger');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('expiryDate');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<'existing' | 'new-medicine'>('existing');
  const [editingBatch, setEditingBatch] = useState<InventoryBatch | null>(null);
  const [inspectBatchId, setInspectBatchId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form states for Add Batch / New Medicine
  const [newMedId, setNewMedId] = useState(db.medicines[0]?.id ?? '');
  const [newMedName, setNewMedName] = useState('');
  const [newMedCode, setNewMedCode] = useState('');
  const [newMedCategory, setNewMedCategory] = useState<MedicineCategory>('Critical Care');
  const [newMedUnit, setNewMedUnit] = useState<MeasurementUnit>('vials');
  const [newMedCost, setNewMedCost] = useState('18.50');

  const [newFacId, setNewFacId] = useState(db.facilities[0]?.id ?? '');
  const [newSupId, setNewSupId] = useState(db.suppliers[0]?.id ?? '');
  const [newBatchNo, setNewBatchNo] = useState('');
  const [newQty, setNewQty] = useState('250');
  const [newMfgDate, setNewMfgDate] = useState(new Date().toISOString().slice(0, 10));
  const [newExpDate, setNewExpDate] = useState(
    new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10),
  );
  const [newStorage, setNewStorage] = useState<StorageRequirement>('Controlled Room (15-25°C)');

  // Form states for Edit Batch
  const [editQty, setEditQty] = useState('0');
  const [editExpDate, setEditExpDate] = useState('');
  const [editColdChain, setEditColdChain] = useState(true);

  const medMap = useMemo(() => new Map(db.medicines.map((m) => [m.id, m])), [db.medicines]);
  const facMap = useMemo(() => new Map(db.facilities.map((f) => [f.id, f])), [db.facilities]);
  const supMap = useMemo(() => new Map(db.suppliers.map((s) => [s.id, s])), [db.suppliers]);
  const predMap = useMemo(() => new Map(predictions.map((p) => [p.key, p])), [predictions]);
  const expMap = useMemo(() => new Map(expiryAnalysis.map((e) => [e.batchId, e])), [expiryAnalysis]);

  const categories = useMemo(() => {
    const set = new Set<MedicineCategory>(db.medicines.map((m) => m.category));
    return Array.from(set);
  }, [db.medicines]);

  const rows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return db.batches
      .filter((b) => {
        if (selectedFacilityId !== 'all' && b.facilityId !== selectedFacilityId) return false;
        const med = medMap.get(b.medicineId);
        const fac = facMap.get(b.facilityId);
        if (!med || !fac) return false;
        if (categoryFilter !== 'all' && med.category !== categoryFilter) return false;
        if (originFilter !== 'all' && b.dataOrigin !== originFilter) return false;
        if (q) {
          const hay = `${med.name} ${med.code} ${b.batchNumber} ${fac.name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((b) => ({
        batch: b,
        med: medMap.get(b.medicineId)!,
        fac: facMap.get(b.facilityId)!,
        sup: supMap.get(b.supplierId),
        pred: predMap.get(`${b.facilityId}::${b.medicineId}`),
        exp: expMap.get(b.id),
      }))
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'medicine') cmp = a.med.name.localeCompare(b.med.name);
        else if (sortKey === 'facility') cmp = a.fac.name.localeCompare(b.fac.name);
        else if (sortKey === 'quantity') cmp = a.batch.quantityAvailable - b.batch.quantityAvailable;
        else if (sortKey === 'expiryDate') cmp = a.batch.expiryDate.localeCompare(b.batch.expiryDate);
        else if (sortKey === 'status') {
          cmp = (a.pred?.stockStatus ?? 'Healthy').localeCompare(b.pred?.stockStatus ?? 'Healthy');
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [db.batches, selectedFacilityId, categoryFilter, originFilter, globalSearch, medMap, facMap, supMap, predMap, expMap, sortKey, sortAsc]);

  const inspectedRow = useMemo(
    () => rows.find((r) => r.batch.id === inspectBatchId) ?? null,
    [rows, inspectBatchId],
  );

  const inspectedDemand = useMemo(() => {
    if (!inspectedRow) return null;
    return (
      db.demands.find(
        (d) =>
          d.facilityId === inspectedRow.batch.facilityId &&
          d.medicineId === inspectedRow.batch.medicineId,
      ) ?? null
    );
  }, [db.demands, inspectedRow]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onAddBatch({
        medicineId: addMode === 'existing' ? newMedId : undefined,
        newMedicine:
          addMode === 'new-medicine'
            ? {
                name: newMedName,
                code: newMedCode || undefined,
                category: newMedCategory,
                unit: newMedUnit,
                storageRequirement: newStorage,
                unitCostUsd: Number(newMedCost),
              }
            : undefined,
        facilityId: newFacId,
        supplierId: newSupId,
        batchNumber: newBatchNo,
        quantityAvailable: Number(newQty),
        manufacturingDate: newMfgDate,
        expiryDate: newExpDate,
        storageCondition: newStorage,
      });
      setShowAddModal(false);
      setNewBatchNo('');
      setNewMedName('');
      setNewMedCode('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add inventory record.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBatch) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onUpdateBatch(editingBatch.id, {
        quantityAvailable: Number(editQty),
        expiryDate: editExpDate,
        coldChainCompliant: editColdChain,
      });
      setEditingBatch(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update batch.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'ledger'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Batch Inventory Ledger ({db.batches.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sources')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'sources'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Data Sources & CSV/JSON Import
          </button>
        </div>
      </div>

      {activeTab === 'sources' ? (
        <IntegrationsView
          db={db}
          onSyncIntegration={onSyncIntegration}
          onCommitImport={onCommitImport}
        />
      ) : (
        <>
          {errorMsg && <ErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}

          {/* Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="h-9 px-3 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value)}
                aria-label="Filter by data origin"
                className="h-9 px-3 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
              >
                <option value="all">All Data Origins</option>
                <option value="DEMO DATA">DEMO DATA</option>
                <option value="CSV Import">CSV Import</option>
                <option value="JSON Import">JSON Import</option>
                <option value="Manual Entry">Manual Entry</option>
              </select>

              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {rows.length} batch record(s) · {db.medicines.length} medicines
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                const firstMed = db.medicines[0];
                if (firstMed) setNewStorage(firstMed.storageRequirement);
                setShowAddModal(true);
              }}
              className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Medicine / Batch</span>
            </button>
          </div>

          {/* Inventory Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('medicine')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Medicine & ID</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-4">Batch No.</th>
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('facility')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Facility</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('quantity')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Available Qty</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-4 text-right">Avg Daily / Min</th>
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('expiryDate')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Expiry Date</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-4">Supplier & Origin</th>
                    <th className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Status</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        No inventory batches match your active search or filters.
                      </td>
                    </tr>
                  )}
                  {rows.map(({ batch, med, fac, sup, pred, exp }) => (
                    <tr key={batch.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{med.name}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono">{med.code}</span> · {med.category}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-slate-800">
                        <div>{batch.batchNumber}</div>
                        <div className="text-[11px] text-slate-400 font-sans">
                          {batch.storageCondition}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{fac.name}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {batch.quantityAvailable.toLocaleString()} {batch.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {pred
                          ? `${pred.effectiveDailyDemand}/d · ${pred.minimumStockLevel} min`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-800">
                        <div>{batch.expiryDate}</div>
                        {exp && (
                          <div className="text-[11px] font-sans text-slate-500">
                            {exp.daysUntilExpiry <= 0
                              ? `Expired ${Math.abs(exp.daysUntilExpiry)}d ago`
                              : `${exp.daysUntilExpiry}d left · FEFO #${exp.fefoRank}`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <div className="truncate max-w-[160px]">{sup?.name ?? '—'}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {batch.dataOrigin}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel
                          label={
                            exp?.expiryStatus === 'Confirmed Expired'
                              ? 'Expired Batch'
                              : pred?.stockStatus ?? 'Healthy'
                          }
                          tone={severityToTone(
                            exp?.expiryStatus === 'Confirmed Expired'
                              ? 'Expired'
                              : pred?.stockStatus ?? 'Healthy',
                          )}
                        />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectBatchId(batch.id)}
                            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                            title="Inspect batch details & consumption history"
                            aria-label={`Inspect ${batch.batchNumber}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBatch(batch);
                              setEditQty(String(batch.quantityAvailable));
                              setEditExpDate(batch.expiryDate);
                              setEditColdChain(batch.coldChainCompliant);
                            }}
                            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                            title="Update stock quantity or batch metadata"
                            aria-label={`Edit ${batch.batchNumber}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Batch Detail Drawer */}
          {inspectedRow && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Batch {inspectedRow.batch.batchNumber} · {inspectedRow.med.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {inspectedRow.fac.name} · Origin: {inspectedRow.batch.dataOrigin} · Synced{' '}
                    {new Date(inspectedRow.batch.sourceTimestamp).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectBatchId(null)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                  aria-label="Close batch details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-slate-500">RxCUI / OpenFDA NDC</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">
                    {inspectedRow.med.rxNormCui ?? '—'} / {inspectedRow.med.openFdaNdc ?? '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Manufactured / Received</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">
                    {inspectedRow.batch.manufacturingDate} / {inspectedRow.batch.receivedDate}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Cold-Chain Status</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {inspectedRow.batch.coldChainCompliant ? 'Verified Compliant' : 'Excursion Flagged'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Batch Valuation</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    $
                    {(
                      inspectedRow.batch.quantityAvailable * inspectedRow.med.unitCostUsd
                    ).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>

              {inspectedRow.exp && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">FEFO Analysis: </span>
                  {inspectedRow.exp.explanation}
                </div>
              )}

              {inspectedDemand && (
                <div>
                  <h4 className="font-display text-xs font-semibold text-slate-800 mb-2">
                    30-Day Historical Daily Consumption ({inspectedRow.med.unit}/day)
                  </h4>
                  <DualLineForecastChart
                    historical={inspectedDemand.historicalDailySeries.map((pt) => ({
                      date: pt.date,
                      value: pt.units,
                    }))}
                    forecast={[]}
                    unit={inspectedRow.med.unit}
                    height={180}
                  />
                </div>
              )}
            </div>
          )}

          {/* Add Medicine or Batch Modal */}
          {showAddModal && (
            <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Add Inventory Record
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="p-1 text-slate-400 hover:text-slate-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setAddMode('existing')}
                    className={`flex-1 py-1.5 font-medium rounded-md transition-colors ${
                      addMode === 'existing' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Existing Medicine Batch
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddMode('new-medicine')}
                    className={`flex-1 py-1.5 font-medium rounded-md transition-colors ${
                      addMode === 'new-medicine' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Register New Medicine + Batch
                  </button>
                </div>

                <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {addMode === 'existing' ? (
                      <label className="space-y-1 sm:col-span-2">
                        <span className="font-medium text-slate-700 block">Medicine</span>
                        <select
                          value={newMedId}
                          onChange={(e) => {
                            setNewMedId(e.target.value);
                            const med = medMap.get(e.target.value);
                            if (med) setNewStorage(med.storageRequirement);
                          }}
                          className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {db.medicines.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.unit})
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <>
                        <label className="space-y-1 sm:col-span-2">
                          <span className="font-medium text-slate-700 block">New Medicine Name</span>
                          <input
                            type="text"
                            required
                            value={newMedName}
                            onChange={(e) => setNewMedName(e.target.value)}
                            placeholder="e.g. Piperacillin / Tazobactam 4.5g IV"
                            className="w-full h-9 px-2.5 border border-slate-200 rounded-lg"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-slate-700 block">Catalog Code</span>
                          <input
                            type="text"
                            value={newMedCode}
                            onChange={(e) => setNewMedCode(e.target.value)}
                            placeholder="e.g. MED-PIP-450"
                            className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-slate-700 block">Category</span>
                          <select
                            value={newMedCategory}
                            onChange={(e) => setNewMedCategory(e.target.value as MedicineCategory)}
                            className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                          >
                            <option value="Critical Care">Critical Care</option>
                            <option value="Antibiotics">Antibiotics</option>
                            <option value="Biologics & Endocrine">Biologics & Endocrine</option>
                            <option value="Cardiovascular">Cardiovascular</option>
                            <option value="Vaccines">Vaccines</option>
                            <option value="Analgesics & Emergency">Analgesics & Emergency</option>
                            <option value="IV Fluids">IV Fluids</option>
                            <option value="Respiratory">Respiratory</option>
                            <option value="Oncology & Hematology">Oncology & Hematology</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-slate-700 block">Unit</span>
                          <select
                            value={newMedUnit}
                            onChange={(e) => setNewMedUnit(e.target.value as MeasurementUnit)}
                            className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                          >
                            <option value="vials">vials</option>
                            <option value="tablets">tablets</option>
                            <option value="ampoules">ampoules</option>
                            <option value="bags">bags</option>
                            <option value="syringes">syringes</option>
                            <option value="inhalers">inhalers</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-slate-700 block">Unit Cost (USD)</span>
                          <input
                            type="number"
                            min={0.5}
                            step="0.05"
                            required
                            value={newMedCost}
                            onChange={(e) => setNewMedCost(e.target.value)}
                            className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                          />
                        </label>
                      </>
                    )}

                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 block">Facility</span>
                      <select
                        value={newFacId}
                        onChange={(e) => setNewFacId(e.target.value)}
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                      >
                        {db.facilities.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 block">Batch Number</span>
                      <input
                        type="text"
                        required
                        value={newBatchNo}
                        onChange={(e) => setNewBatchNo(e.target.value)}
                        placeholder="e.g. INS-2606-A9"
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 block">Quantity Available</span>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={newQty}
                        onChange={(e) => setNewQty(e.target.value)}
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 block">Manufacturing Date</span>
                      <input
                        type="date"
                        required
                        value={newMfgDate}
                        onChange={(e) => setNewMfgDate(e.target.value)}
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 block">Expiry Date</span>
                      <input
                        type="date"
                        required
                        value={newExpDate}
                        onChange={(e) => setNewExpDate(e.target.value)}
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 block">Supplier</span>
                      <select
                        value={newSupId}
                        onChange={(e) => setNewSupId(e.target.value)}
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                      >
                        {db.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="font-medium text-slate-700 block">Storage Condition</span>
                      <select
                        value={newStorage}
                        onChange={(e) => setNewStorage(e.target.value as StorageRequirement)}
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="Cold-Chain (2-8°C)">Cold-Chain (2-8°C)</option>
                        <option value="Controlled Room (15-25°C)">Controlled Room (15-25°C)</option>
                        <option value="Frozen (-20°C)">Frozen (-20°C)</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setShowAddModal(false)}
                      className="h-9 px-4 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="h-9 px-4 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 disabled:opacity-50"
                    >
                      {submitting ? 'Saving...' : 'Save to SQLite'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Edit Batch Modal */}
          {editingBatch && (
            <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Update Batch {editingBatch.batchNumber}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingBatch(null)}
                    className="p-1 text-slate-400 hover:text-slate-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleEditSubmit} className="space-y-3 text-xs">
                  <label className="space-y-1 block">
                    <span className="font-medium text-slate-700 block">
                      Available Quantity ({editingBatch.unit})
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      required
                      value={editQty}
                      onChange={(e) => setEditQty(e.target.value)}
                      className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="font-medium text-slate-700 block">Expiry Date</span>
                    <input
                      type="date"
                      required
                      value={editExpDate}
                      onChange={(e) => setEditExpDate(e.target.value)}
                      className="w-full h-9 px-2.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </label>
                  <label className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      checked={editColdChain}
                      onChange={(e) => setEditColdChain(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span className="text-slate-700 font-medium">
                      Storage & cold-chain integrity verified
                    </span>
                  </label>
                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setEditingBatch(null)}
                      className="h-9 px-4 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="h-9 px-4 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
                    >
                      {submitting ? 'Updating...' : 'Apply & Recalculate'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
