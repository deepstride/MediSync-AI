import React, { useCallback, useEffect, useState } from 'react';
import { AppShell, type NavSectionId } from './components/layout/AppShell';
import { ErrorBanner } from './components/ui/StatusBadge';
import {
  AiInsightsView,
  ReportsView,
  SettingsView,
} from './components/views/AiIntegrationsReportsSettingsViews';
import { DashboardView } from './components/views/DashboardView';
import { InventoryView } from './components/views/InventoryView';
import {
  ExpiryIntelligenceView,
  StockPredictionsView,
} from './components/views/PredictionsExpiryViews';
import {
  ProcurementView,
  RedistributionView,
} from './components/views/RedistributionProcurementViews';
import type {
  AlertRecord,
  AssistantQueryResponse,
  BatchExpiryAnalysis,
  InventoryBatch,
  MeasurementUnit,
  MedicineCategory,
  PlatformSettings,
  ProcurementRecommendation,
  PurchaseOrderStatus,
  RedistributionRecommendation,
  StockoutPrediction,
  StorageRequirement,
  SupplyChainDatabase,
} from './types/supply';

interface ApiSnapshot {
  database: SupplyChainDatabase;
  computed: {
    stockoutPredictions: StockoutPrediction[];
    expiryAnalysis: BatchExpiryAnalysis[];
    redistributionRecommendations: RedistributionRecommendation[];
    procurementRecommendations: ProcurementRecommendation[];
    alerts: AlertRecord[];
    aiConfigured: boolean;
    computedAt: string;
  };
  syncMessage?: string;
  syncSuccess?: boolean;
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<ApiSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('all');
  const [globalSearch, setGlobalSearch] = useState<string>('');

  const fetchState = useCallback(async (isRefresh = false) => {
    if (isRefresh) setSyncing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const data = await apiRequest<ApiSnapshot>('/api/state');
      setSnapshot(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to MediSync server.');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    fetchState(false);
  }, [fetchState]);

  if (loading && !snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="h-4 w-40 bg-slate-200 rounded animate-pulse" />
          <div className="h-3 w-full bg-slate-100 rounded animate-pulse" />
          <div className="h-3 w-3/4 bg-slate-100 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError && !snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full space-y-4">
          <ErrorBanner message={loadError} />
          <button
            type="button"
            onClick={() => fetchState(false)}
            className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!snapshot) return null;

  const { database: db, computed } = snapshot;

  const criticalPredictions = computed.stockoutPredictions.filter(
    (p) => p.shortageSeverity === 'Critical' || p.stockStatus === 'Out of Stock',
  );
  const expiryAlerts = computed.expiryAnalysis.filter(
    (e) =>
      e.expiryStatus === 'Confirmed Expired' ||
      e.expiryStatus === 'Critical Expiry Risk' ||
      e.expiryStatus === 'Projected Expiry Risk',
  );

  const handleAddBatch = async (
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
  ) => {
    const next = await apiRequest<ApiSnapshot>('/api/inventory/add', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSnapshot(next);
  };

  const handleUpdateBatch = async (id: string, payload: Partial<InventoryBatch>) => {
    const next = await apiRequest<ApiSnapshot>(`/api/inventory/batches/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    setSnapshot(next);
  };

  const handleUpdateDemand = async (
    demandId: string,
    payload: {
      averageDailyConsumption?: number;
      safetyStock?: number;
      seasonalFactor?: number;
    },
  ) => {
    const next = await apiRequest<ApiSnapshot>(`/api/demands/${demandId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    setSnapshot(next);
  };

  const handleRequestTransfer = async (rec: RedistributionRecommendation) => {
    const next = await apiRequest<ApiSnapshot>('/api/transfers', {
      method: 'POST',
      body: JSON.stringify({
        donorFacilityId: rec.donorFacilityId,
        recipientFacilityId: rec.recipientFacilityId,
        medicineId: rec.medicineId,
        batchId: rec.batchId,
        quantity: rec.suggestedQuantity,
        estimatedTransitHours: rec.estimatedTransitHours,
        reason: rec.reason,
        shortageReductionDays: rec.shortageReductionDays,
      }),
    });
    setSnapshot(next);
  };

  const handleDirectApproveTransfer = async (rec: RedistributionRecommendation) => {
    const next = await apiRequest<ApiSnapshot>('/api/redistribution/approve', {
      method: 'POST',
      body: JSON.stringify({
        donorFacilityId: rec.donorFacilityId,
        recipientFacilityId: rec.recipientFacilityId,
        medicineId: rec.medicineId,
        batchId: rec.batchId,
        quantity: rec.suggestedQuantity,
        estimatedTransitHours: rec.estimatedTransitHours,
        reason: rec.reason,
        shortageReductionDays: rec.shortageReductionDays,
      }),
    });
    setSnapshot(next);
  };

  const handleDirectRejectTransfer = async (rec: RedistributionRecommendation) => {
    const next = await apiRequest<ApiSnapshot>('/api/redistribution/reject', {
      method: 'POST',
      body: JSON.stringify({
        donorFacilityId: rec.donorFacilityId,
        recipientFacilityId: rec.recipientFacilityId,
        medicineId: rec.medicineId,
        batchId: rec.batchId,
        quantity: rec.suggestedQuantity,
        reason: `Rejected recommendation: ${rec.reason}`,
      }),
    });
    setSnapshot(next);
  };

  const handleAuthorizeTransfer = async (
    transferId: string,
    decision: 'approve' | 'reject' | 'complete',
  ) => {
    const next = await apiRequest<ApiSnapshot>(`/api/transfers/${transferId}/authorize`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    setSnapshot(next);
  };

  const handleCreatePo = async (payload: {
    facilityId: string;
    medicineId: string;
    supplierId: string;
    quantityOrdered: number;
    recommendedByEngine: boolean;
    rationale: string;
    approveImmediately?: boolean;
  }) => {
    const next = await apiRequest<ApiSnapshot>('/api/purchase-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSnapshot(next);
  };

  const handleGenerateProcurementPlan = async (
    items: Array<{
      facilityId: string;
      medicineId: string;
      supplierId: string;
      quantityOrdered: number;
      rationale?: string;
    }>,
  ) => {
    const next = await apiRequest<ApiSnapshot>('/api/procurement/generate', {
      method: 'POST',
      body: JSON.stringify({ items, status: 'Saved Plan' }),
    });
    setSnapshot(next);
  };

  const handleUpdatePoStatus = async (poId: string, status: PurchaseOrderStatus) => {
    const next = await apiRequest<ApiSnapshot>(`/api/purchase-orders/${poId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setSnapshot(next);
  };

  const handleSyncIntegration = async (
    id: string,
    credentials?: Record<string, string>,
  ) => {
    const next = await apiRequest<ApiSnapshot>(`/api/integrations/${id}/sync`, {
      method: 'POST',
      body: JSON.stringify({ credentials }),
    });
    setSnapshot(next);
    return { syncMessage: next.syncMessage, syncSuccess: next.syncSuccess };
  };

  const handleCommitImport = async (payload: {
    fileName: string;
    format: 'CSV' | 'JSON';
    batches: InventoryBatch[];
    totalRows: number;
    rejectedRows: number;
  }) => {
    const next = await apiRequest<ApiSnapshot>('/api/imports/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSnapshot(next);
  };

  const handleAskAi = async (
    question: string,
    facilityId: string,
  ): Promise<AssistantQueryResponse> => {
    return apiRequest<AssistantQueryResponse>('/api/assistant/query', {
      method: 'POST',
      body: JSON.stringify({ question, facilityId }),
    });
  };

  const handleSaveSettings = async (nextSettings: Partial<PlatformSettings>) => {
    const next = await apiRequest<ApiSnapshot>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(nextSettings),
    });
    setSnapshot(next);
  };

  const handleResetBaseline = async () => {
    const next = await apiRequest<ApiSnapshot>('/api/settings/reset-baseline', {
      method: 'POST',
    });
    setSnapshot(next);
  };

  return (
    <AppShell
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      facilities={db.facilities}
      selectedFacilityId={selectedFacilityId}
      onSelectFacilityId={setSelectedFacilityId}
      globalSearch={globalSearch}
      onGlobalSearchChange={setGlobalSearch}
      lastSyncedAt={computed.computedAt}
      isSyncing={syncing}
      onRefreshState={() => fetchState(true)}
      criticalPredictions={criticalPredictions}
      expiryAlerts={expiryAlerts}
      settings={db.settings}
    >
      {loadError && (
        <div className="mb-4">
          <ErrorBanner message={loadError} onDismiss={() => setLoadError(null)} />
        </div>
      )}

      {activeSection === 'dashboard' && (
        <DashboardView
          db={db}
          predictions={computed.stockoutPredictions}
          expiryAnalysis={computed.expiryAnalysis}
          redistributions={computed.redistributionRecommendations}
          procurements={computed.procurementRecommendations}
          alerts={computed.alerts ?? []}
          selectedFacilityId={selectedFacilityId}
          onNavigate={setActiveSection}
        />
      )}

      {activeSection === 'inventory' && (
        <InventoryView
          db={db}
          predictions={computed.stockoutPredictions}
          expiryAnalysis={computed.expiryAnalysis}
          selectedFacilityId={selectedFacilityId}
          globalSearch={globalSearch}
          onAddBatch={handleAddBatch}
          onUpdateBatch={handleUpdateBatch}
          onSyncIntegration={handleSyncIntegration}
          onCommitImport={handleCommitImport}
        />
      )}

      {activeSection === 'predictions' && (
        <StockPredictionsView
          db={db}
          predictions={computed.stockoutPredictions}
          selectedFacilityId={selectedFacilityId}
          globalSearch={globalSearch}
          onUpdateDemand={handleUpdateDemand}
        />
      )}

      {activeSection === 'expiry' && (
        <ExpiryIntelligenceView
          expiryAnalysis={computed.expiryAnalysis}
          selectedFacilityId={selectedFacilityId}
          globalSearch={globalSearch}
          onNavigate={setActiveSection}
        />
      )}

      {activeSection === 'redistribution' && (
        <RedistributionView
          db={db}
          recommendations={computed.redistributionRecommendations}
          selectedFacilityId={selectedFacilityId}
          onRequestTransfer={handleRequestTransfer}
          onDirectApprove={handleDirectApproveTransfer}
          onDirectReject={handleDirectRejectTransfer}
          onAuthorizeTransfer={handleAuthorizeTransfer}
        />
      )}

      {activeSection === 'procurement' && (
        <ProcurementView
          db={db}
          recommendations={computed.procurementRecommendations}
          selectedFacilityId={selectedFacilityId}
          onCreatePo={handleCreatePo}
          onGeneratePlan={handleGenerateProcurementPlan}
          onUpdatePoStatus={handleUpdatePoStatus}
        />
      )}

      {activeSection === 'ai-insights' && (
        <AiInsightsView
          aiConfigured={computed.aiConfigured}
          selectedFacilityId={selectedFacilityId}
          facilities={db.facilities}
          onAskAi={handleAskAi}
        />
      )}

      {activeSection === 'reports' && (
        <ReportsView
          db={db}
          predictions={computed.stockoutPredictions}
          expiryAnalysis={computed.expiryAnalysis}
          redistributions={computed.redistributionRecommendations}
          procurements={computed.procurementRecommendations}
          selectedFacilityId={selectedFacilityId}
        />
      )}

      {activeSection === 'settings' && (
        <SettingsView
          settings={db.settings}
          onSaveSettings={handleSaveSettings}
          onResetBaseline={handleResetBaseline}
        />
      )}
    </AppShell>
  );
}
