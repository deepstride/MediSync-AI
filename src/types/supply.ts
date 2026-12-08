export type FacilityType =
  | 'Tertiary Hospital'
  | 'Regional Medical Center'
  | 'Community Clinic'
  | 'Cold-Chain Hub';

export type MedicineCategory =
  | 'Biologics & Endocrine'
  | 'Antibiotics'
  | 'Critical Care'
  | 'Cardiovascular'
  | 'Vaccines'
  | 'Analgesics & Emergency'
  | 'IV Fluids'
  | 'Respiratory'
  | 'Oncology & Hematology';

export type MeasurementUnit =
  | 'vials'
  | 'tablets'
  | 'ampoules'
  | 'bags'
  | 'syringes'
  | 'inhalers';

export type StorageRequirement =
  | 'Cold-Chain (2-8°C)'
  | 'Controlled Room (15-25°C)'
  | 'Frozen (-20°C)';

export type DataOrigin =
  | 'DEMO DATA'
  | 'CSV Import'
  | 'JSON Import'
  | 'OpenFDA Enriched'
  | 'Manual Entry';

export type RiskLevel = 'Critical' | 'High' | 'Medium' | 'Low';
export type StockStatus = 'Out of Stock' | 'Critical' | 'Low' | 'Healthy';

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Saved Plan'
  | 'Pending Approval'
  | 'Approved'
  | 'In Transit'
  | 'Delivered'
  | 'Cancelled';

export type TransferStatus =
  | 'Pending Approval'
  | 'Approved'
  | 'In Transit'
  | 'Completed'
  | 'Rejected';

export type ExpiryStatus =
  | 'Confirmed Expired'
  | 'Critical Expiry Risk'
  | 'Projected Expiry Risk'
  | 'Expiring Soon (Will Consume)'
  | 'Nominal';

export interface Facility {
  id: string;
  code: string;
  name: string;
  region: string;
  type: FacilityType;
  latitude: number;
  longitude: number;
  coldChainCapacityLiters: number;
  hasBackupGenerator: boolean;
  monthlyBudgetUsd: number;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  region: string;
  averageLeadTimeDays: number;
  reliabilityScore: number;
  coldChainCertified: boolean;
  contactEmail: string;
}

export interface MedicineCatalogItem {
  id: string;
  code: string;
  name: string;
  genericName: string;
  category: MedicineCategory;
  unit: MeasurementUnit;
  storageRequirement: StorageRequirement;
  coldChainRequired: boolean;
  criticalityTier: 'Essential' | 'High' | 'Standard';
  unitCostUsd: number;
  rxNormCui?: string;
  openFdaNdc?: string;
  manufacturer?: string;
  isDemoData?: boolean;
}

export interface InventoryBatch {
  id: string;
  medicineId: string;
  facilityId: string;
  batchNumber: string;
  quantityAvailable: number;
  unit: MeasurementUnit;
  manufacturingDate: string;
  expiryDate: string;
  storageCondition: StorageRequirement;
  coldChainCompliant: boolean;
  supplierId: string;
  receivedDate: string;
  dataOrigin: DataOrigin;
  sourceTimestamp: string;
}

export interface HistoricalDailyPoint {
  date: string;
  units: number;
}

export interface FacilityMedicineDemand {
  id: string;
  facilityId: string;
  medicineId: string;
  averageDailyConsumption: number;
  safetyStock: number;
  minimumStockLevel: number;
  seasonalFactor: number;
  historicalDailySeries: HistoricalDailyPoint[];
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  facilityId: string;
  medicineId: string;
  supplierId: string;
  quantityOrdered: number;
  unit: MeasurementUnit;
  unitCostUsd: number;
  totalCostUsd: number;
  orderDate: string;
  expectedDeliveryDate: string;
  status: PurchaseOrderStatus;
  recommendedByEngine: boolean;
  rationale: string;
  approvedBy?: string;
  approvedAt?: string;
}

export interface RedistributionTransfer {
  id: string;
  transferCode: string;
  donorFacilityId: string;
  recipientFacilityId: string;
  medicineId: string;
  batchId: string;
  batchNumber: string;
  quantity: number;
  unit: MeasurementUnit;
  estimatedTransitHours: number;
  coldChainVerified: boolean;
  status: TransferStatus;
  reason: string;
  expiryDate: string;
  shortageReductionDays: number;
  requestedAt: string;
  authorizedBy?: string;
  authorizedAt?: string;
}

export interface AlertRecord {
  id: string;
  alertType: 'Stockout' | 'Expiry' | 'Overstock';
  severity: RiskLevel;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  title: string;
  message: string;
  createdAt: string;
}

export interface DataSourceIntegration {
  id: string;
  name: string;
  providerType:
    | 'Public Pharmaceutical API'
    | 'Hospital ERP Adapter'
    | 'Logistics Telemetry'
    | 'Local Dataset';
  status: 'Connected' | 'Requires Credentials' | 'Local Seed Active' | 'Error';
  endpointOrAdapter: string;
  lastSyncAt: string | null;
  recordCount: number;
  requiresCredentials: boolean;
  credentialFields?: string[];
  isConfigured: boolean;
  description: string;
  lastMessage?: string;
}

export interface ImportHistoryEntry {
  id: string;
  fileName: string;
  format: 'CSV' | 'JSON';
  targetEntity: 'inventory_batches' | 'consumption_demand';
  importedAt: string;
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  status: 'Completed' | 'Partial' | 'Failed';
  summary: string;
}

export interface PlatformSettings {
  forecastHorizonDays: number;
  expiryWarningDays: number;
  criticalStockoutDays: number;
  highStockoutDays: number;
  mediumStockoutDays: number;
  donorBufferMultiplier: number;
  activeUserName: string;
  activeUserRole: string;
}

export interface SupplyChainDatabase {
  facilities: Facility[];
  suppliers: Supplier[];
  medicines: MedicineCatalogItem[];
  batches: InventoryBatch[];
  demands: FacilityMedicineDemand[];
  purchaseOrders: PurchaseOrder[];
  transfers: RedistributionTransfer[];
  integrations: DataSourceIntegration[];
  importHistory: ImportHistoryEntry[];
  settings: PlatformSettings;
  lastUpdatedAt: string;
}

// Computed analytical outputs
export interface StockoutPrediction {
  key: string;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  category: MedicineCategory;
  unit: MeasurementUnit;
  currentAvailableStock: number;
  expiredStockExcluded: number;
  averageDailyConsumption: number;
  seasonalFactor: number;
  effectiveDailyDemand: number;
  daysOfStockRemaining: number | null;
  predictedStockoutDate: string | null;
  reorderPoint: number;
  recommendedReorderQty: number;
  safetyStock: number;
  minimumStockLevel: number;
  supplierLeadTimeDays: number;
  primarySupplierId: string;
  primarySupplierName: string;
  pendingProcurementQty: number;
  effectiveDaysWithIncoming: number | null;
  shortageSeverity: RiskLevel;
  stockStatus: StockStatus;
  suggestedPriority: 'Immediate' | 'High' | 'Planned' | 'Monitor';
  reason: string;
  assumptions: string[];
  projectedCurve: Array<{ dayOffset: number; date: string; projectedStock: number }>;
}

export interface BatchExpiryAnalysis {
  batchId: string;
  batchNumber: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  facilityId: string;
  facilityName: string;
  quantityAvailable: number;
  unit: MeasurementUnit;
  manufacturingDate: string;
  expiryDate: string;
  daysUntilExpiry: number;
  storageCondition: StorageRequirement;
  coldChainCompliant: boolean;
  fefoRank: number;
  expectedConsumptionBeforeExpiry: number;
  estimatedUnusedQty: number;
  estimatedWastageValueUsd: number;
  expiryStatus: ExpiryStatus;
  recommendedAction: string;
  redistributionEligible: boolean;
  explanation: string;
}

export interface RedistributionRecommendation {
  recommendationId: string;
  donorFacilityId: string;
  donorFacilityName: string;
  recipientFacilityId: string;
  recipientFacilityName: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  batchId: string;
  batchNumber: string;
  unit: MeasurementUnit;
  suggestedQuantity: number;
  donorCurrentStock: number;
  donorRequiredReserve: number;
  donorPostTransferStock: number;
  recipientCurrentStock: number;
  recipientDaysRemaining: number | null;
  shortageReductionDays: number;
  expiryDate: string;
  daysUntilExpiry: number;
  estimatedTransitHours: number;
  distanceKm: number;
  storageRequirement: StorageRequirement;
  coldChainRequired: boolean;
  coldChainVerified: boolean;
  reason: string;
}

export interface ProcurementRecommendation {
  recommendationId: string;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  unit: MeasurementUnit;
  currentAvailableStock: number;
  pendingProcurementQty: number;
  inboundRedistributionQty: number;
  reorderPoint: number;
  safetyStock: number;
  effectiveDailyDemand: number;
  recommendedOrderQty: number;
  suggestedReorderDate: string;
  supplierId: string;
  supplierName: string;
  supplierLeadTimeDays: number;
  estimatedDeliveryDate: string;
  unitCostUsd: number;
  estimatedCostUsd: number;
  facilityMonthlyBudgetUsd: number;
  withinBudget: boolean;
  priority: 'Urgent' | 'High' | 'Standard';
  explanation: string;
}

export interface AssistantQueryResponse {
  intent: string;
  headline: string;
  summary: string;
  keyFindings: Array<{ label: string; value: string; detail: string }>;
  recommendedActions: string[];
  dataRecordsUsed: string[];
  uncertaintyOrMissingData: string | null;
  safetyNotice: string;
  engineMode: 'gemini-structured' | 'deterministic-fallback';
  model?: string;
  generatedAt: string;
}
