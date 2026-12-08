import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createBaselineSeedData } from '../src/data/seedData.ts';
import {
  computeAlerts,
  computeExpiryAnalysis,
  computeStockoutPredictions,
} from '../src/engine/calculations.ts';
import type {
  DataSourceIntegration,
  Facility,
  FacilityMedicineDemand,
  ImportHistoryEntry,
  InventoryBatch,
  MedicineCatalogItem,
  PlatformSettings,
  PurchaseOrder,
  RedistributionTransfer,
  Supplier,
  SupplyChainDatabase,
} from '../src/types/supply.ts';

const DATA_DIR = path.resolve(process.cwd(), '.medisync-data');
const SQLITE_FILE = path.resolve(DATA_DIR, 'medisync.sqlite');

if (!SQLITE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('SQLite path escapes confined data directory.');
}

let sqliteInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (sqliteInstance) return sqliteInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(SQLITE_FILE);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      region TEXT NOT NULL,
      type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      cold_chain_capacity_liters INTEGER NOT NULL,
      has_backup_generator INTEGER NOT NULL,
      monthly_budget_usd REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      region TEXT NOT NULL,
      average_lead_time_days INTEGER NOT NULL,
      reliability_score REAL NOT NULL,
      cold_chain_certified INTEGER NOT NULL,
      contact_email TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      generic_name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      storage_requirement TEXT NOT NULL,
      cold_chain_required INTEGER NOT NULL,
      criticality_tier TEXT NOT NULL,
      unit_cost_usd REAL NOT NULL,
      rx_norm_cui TEXT,
      open_fda_ndc TEXT,
      manufacturer TEXT,
      is_demo_data INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS inventory_batches (
      id TEXT PRIMARY KEY,
      medicine_id TEXT NOT NULL,
      facility_id TEXT NOT NULL,
      batch_number TEXT NOT NULL,
      quantity_available INTEGER NOT NULL,
      unit TEXT NOT NULL,
      manufacturing_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      storage_condition TEXT NOT NULL,
      cold_chain_compliant INTEGER NOT NULL,
      supplier_id TEXT NOT NULL,
      received_date TEXT NOT NULL,
      data_origin TEXT NOT NULL,
      source_timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS facility_medicine_demands (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      average_daily_consumption REAL NOT NULL,
      safety_stock INTEGER NOT NULL,
      minimum_stock_level INTEGER NOT NULL,
      seasonal_factor REAL NOT NULL,
      historical_series_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      po_number TEXT NOT NULL,
      facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      quantity_ordered INTEGER NOT NULL,
      unit TEXT NOT NULL,
      unit_cost_usd REAL NOT NULL,
      total_cost_usd REAL NOT NULL,
      order_date TEXT NOT NULL,
      expected_delivery_date TEXT NOT NULL,
      status TEXT NOT NULL,
      recommended_by_engine INTEGER NOT NULL,
      rationale TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS redistribution_transfers (
      id TEXT PRIMARY KEY,
      transfer_code TEXT NOT NULL,
      donor_facility_id TEXT NOT NULL,
      recipient_facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      batch_number TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit TEXT NOT NULL,
      estimated_transit_hours REAL NOT NULL,
      cold_chain_verified INTEGER NOT NULL,
      status TEXT NOT NULL,
      reason TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      shortage_reduction_days REAL NOT NULL,
      requested_at TEXT NOT NULL,
      authorized_by TEXT,
      authorized_at TEXT
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      alert_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      facility_id TEXT NOT NULL,
      facility_name TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      medicine_name TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS forecasts (
      key TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      available_stock INTEGER NOT NULL,
      days_remaining REAL,
      reorder_point INTEGER NOT NULL,
      shortage_severity TEXT NOT NULL,
      predicted_stockout_date TEXT,
      computed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider_type TEXT NOT NULL,
      status TEXT NOT NULL,
      endpoint_or_adapter TEXT NOT NULL,
      last_sync_at TEXT,
      record_count INTEGER NOT NULL,
      requires_credentials INTEGER NOT NULL,
      credential_fields_json TEXT,
      is_configured INTEGER NOT NULL,
      description TEXT NOT NULL,
      last_message TEXT
    );

    CREATE TABLE IF NOT EXISTS import_history (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      format TEXT NOT NULL,
      target_entity TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      total_rows INTEGER NOT NULL,
      valid_rows INTEGER NOT NULL,
      rejected_rows INTEGER NOT NULL,
      status TEXT NOT NULL,
      summary TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      forecast_horizon_days INTEGER NOT NULL,
      expiry_warning_days INTEGER NOT NULL,
      critical_stockout_days INTEGER NOT NULL,
      high_stockout_days INTEGER NOT NULL,
      medium_stockout_days INTEGER NOT NULL,
      donor_buffer_multiplier REAL NOT NULL,
      active_user_name TEXT NOT NULL,
      active_user_role TEXT NOT NULL,
      last_updated_at TEXT NOT NULL
    );
  `);

  sqliteInstance = db;

  const medCountRow = db.prepare('SELECT COUNT(*) as cnt FROM medicines').get() as {
    cnt: number;
  };
  if (medCountRow.cnt === 0) {
    const seed = createBaselineSeedData(new Date());
    writeFullDatabaseToSqlite(db, seed);
  }
  return db;
}

function writeFullDatabaseToSqlite(db: DatabaseSync, data: SupplyChainDatabase): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      DELETE FROM facilities;
      DELETE FROM suppliers;
      DELETE FROM medicines;
      DELETE FROM inventory_batches;
      DELETE FROM facility_medicine_demands;
      DELETE FROM purchase_orders;
      DELETE FROM redistribution_transfers;
      DELETE FROM integrations;
      DELETE FROM import_history;
      DELETE FROM settings;
      DELETE FROM alerts;
      DELETE FROM forecasts;
    `);

    const insFac = db.prepare(
      'INSERT INTO facilities (id, code, name, region, type, latitude, longitude, cold_chain_capacity_liters, has_backup_generator, monthly_budget_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const f of data.facilities) {
      insFac.run(
        f.id,
        f.code,
        f.name,
        f.region,
        f.type,
        f.latitude,
        f.longitude,
        f.coldChainCapacityLiters,
        f.hasBackupGenerator ? 1 : 0,
        f.monthlyBudgetUsd,
      );
    }

    const insSup = db.prepare(
      'INSERT INTO suppliers (id, code, name, region, average_lead_time_days, reliability_score, cold_chain_certified, contact_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const s of data.suppliers) {
      insSup.run(
        s.id,
        s.code,
        s.name,
        s.region,
        s.averageLeadTimeDays,
        s.reliabilityScore,
        s.coldChainCertified ? 1 : 0,
        s.contactEmail,
      );
    }

    const insMed = db.prepare(
      'INSERT INTO medicines (id, code, name, generic_name, category, unit, storage_requirement, cold_chain_required, criticality_tier, unit_cost_usd, rx_norm_cui, open_fda_ndc, manufacturer, is_demo_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const m of data.medicines) {
      insMed.run(
        m.id,
        m.code,
        m.name,
        m.genericName,
        m.category,
        m.unit,
        m.storageRequirement,
        m.coldChainRequired ? 1 : 0,
        m.criticalityTier,
        m.unitCostUsd,
        m.rxNormCui ?? null,
        m.openFdaNdc ?? null,
        m.manufacturer ?? null,
        m.isDemoData === false ? 0 : 1,
      );
    }

    const insBatch = db.prepare(
      'INSERT INTO inventory_batches (id, medicine_id, facility_id, batch_number, quantity_available, unit, manufacturing_date, expiry_date, storage_condition, cold_chain_compliant, supplier_id, received_date, data_origin, source_timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const b of data.batches) {
      insBatch.run(
        b.id,
        b.medicineId,
        b.facilityId,
        b.batchNumber,
        b.quantityAvailable,
        b.unit,
        b.manufacturingDate,
        b.expiryDate,
        b.storageCondition,
        b.coldChainCompliant ? 1 : 0,
        b.supplierId,
        b.receivedDate,
        b.dataOrigin,
        b.sourceTimestamp,
      );
    }

    const insDem = db.prepare(
      'INSERT INTO facility_medicine_demands (id, facility_id, medicine_id, average_daily_consumption, safety_stock, minimum_stock_level, seasonal_factor, historical_series_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const d of data.demands) {
      insDem.run(
        d.id,
        d.facilityId,
        d.medicineId,
        d.averageDailyConsumption,
        d.safetyStock,
        d.minimumStockLevel,
        d.seasonalFactor,
        JSON.stringify(d.historicalDailySeries),
      );
    }

    const insPo = db.prepare(
      'INSERT INTO purchase_orders (id, po_number, facility_id, medicine_id, supplier_id, quantity_ordered, unit, unit_cost_usd, total_cost_usd, order_date, expected_delivery_date, status, recommended_by_engine, rationale, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const po of data.purchaseOrders) {
      insPo.run(
        po.id,
        po.poNumber,
        po.facilityId,
        po.medicineId,
        po.supplierId,
        po.quantityOrdered,
        po.unit,
        po.unitCostUsd,
        po.totalCostUsd,
        po.orderDate,
        po.expectedDeliveryDate,
        po.status,
        po.recommendedByEngine ? 1 : 0,
        po.rationale,
        po.approvedBy ?? null,
        po.approvedAt ?? null,
      );
    }

    const insTr = db.prepare(
      'INSERT INTO redistribution_transfers (id, transfer_code, donor_facility_id, recipient_facility_id, medicine_id, batch_id, batch_number, quantity, unit, estimated_transit_hours, cold_chain_verified, status, reason, expiry_date, shortage_reduction_days, requested_at, authorized_by, authorized_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const t of data.transfers) {
      insTr.run(
        t.id,
        t.transferCode,
        t.donorFacilityId,
        t.recipientFacilityId,
        t.medicineId,
        t.batchId,
        t.batchNumber,
        t.quantity,
        t.unit,
        t.estimatedTransitHours,
        t.coldChainVerified ? 1 : 0,
        t.status,
        t.reason,
        t.expiryDate,
        t.shortageReductionDays,
        t.requestedAt,
        t.authorizedBy ?? null,
        t.authorizedAt ?? null,
      );
    }

    const insInt = db.prepare(
      'INSERT INTO integrations (id, name, provider_type, status, endpoint_or_adapter, last_sync_at, record_count, requires_credentials, credential_fields_json, is_configured, description, last_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const i of data.integrations) {
      insInt.run(
        i.id,
        i.name,
        i.providerType,
        i.status,
        i.endpointOrAdapter,
        i.lastSyncAt ?? null,
        i.recordCount,
        i.requiresCredentials ? 1 : 0,
        i.credentialFields ? JSON.stringify(i.credentialFields) : null,
        i.isConfigured ? 1 : 0,
        i.description,
        i.lastMessage ?? null,
      );
    }

    const insImp = db.prepare(
      'INSERT INTO import_history (id, file_name, format, target_entity, imported_at, total_rows, valid_rows, rejected_rows, status, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const h of data.importHistory) {
      insImp.run(
        h.id,
        h.fileName,
        h.format,
        h.targetEntity,
        h.importedAt,
        h.totalRows,
        h.validRows,
        h.rejectedRows,
        h.status,
        h.summary,
      );
    }

    db.prepare(
      'INSERT INTO settings (id, forecast_horizon_days, expiry_warning_days, critical_stockout_days, high_stockout_days, medium_stockout_days, donor_buffer_multiplier, active_user_name, active_user_role, last_updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      data.settings.forecastHorizonDays,
      data.settings.expiryWarningDays,
      data.settings.criticalStockoutDays,
      data.settings.highStockoutDays,
      data.settings.mediumStockoutDays,
      data.settings.donorBufferMultiplier,
      data.settings.activeUserName,
      data.settings.activeUserRole,
      data.lastUpdatedAt,
    );

    // Materialize live alerts & forecasts snapshots into SQLite tables
    const now = new Date();
    const nowIso = now.toISOString();
    const preds = computeStockoutPredictions(data, now);
    const insFc = db.prepare(
      'INSERT INTO forecasts (key, facility_id, medicine_id, available_stock, days_remaining, reorder_point, shortage_severity, predicted_stockout_date, computed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const p of preds) {
      insFc.run(
        p.key,
        p.facilityId,
        p.medicineId,
        p.currentAvailableStock,
        p.daysOfStockRemaining,
        p.reorderPoint,
        p.shortageSeverity,
        p.predictedStockoutDate,
        nowIso,
      );
    }

    // Also include expiry analysis alerts
    computeExpiryAnalysis(data, now);
    const alerts = computeAlerts(data, now);
    const insAl = db.prepare(
      'INSERT INTO alerts (id, alert_type, severity, facility_id, facility_name, medicine_id, medicine_name, title, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const a of alerts) {
      insAl.run(
        a.id,
        a.alertType,
        a.severity,
        a.facilityId,
        a.facilityName,
        a.medicineId,
        a.medicineName,
        a.title,
        a.message,
        a.createdAt,
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function loadDatabase(): SupplyChainDatabase {
  const db = getDb();

  const facilities = (
    db.prepare('SELECT * FROM facilities ORDER BY id').all() as Array<Record<string, unknown>>
  ).map(
    (r): Facility => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      region: String(r.region),
      type: r.type as Facility['type'],
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      coldChainCapacityLiters: Number(r.cold_chain_capacity_liters),
      hasBackupGenerator: Boolean(r.has_backup_generator),
      monthlyBudgetUsd: Number(r.monthly_budget_usd),
    }),
  );

  const suppliers = (
    db.prepare('SELECT * FROM suppliers ORDER BY id').all() as Array<Record<string, unknown>>
  ).map(
    (r): Supplier => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      region: String(r.region),
      averageLeadTimeDays: Number(r.average_lead_time_days),
      reliabilityScore: Number(r.reliability_score),
      coldChainCertified: Boolean(r.cold_chain_certified),
      contactEmail: String(r.contact_email),
    }),
  );

  const medicines = (
    db.prepare('SELECT * FROM medicines ORDER BY name').all() as Array<Record<string, unknown>>
  ).map(
    (r): MedicineCatalogItem => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      genericName: String(r.generic_name),
      category: r.category as MedicineCatalogItem['category'],
      unit: r.unit as MedicineCatalogItem['unit'],
      storageRequirement: r.storage_requirement as MedicineCatalogItem['storageRequirement'],
      coldChainRequired: Boolean(r.cold_chain_required),
      criticalityTier: r.criticality_tier as MedicineCatalogItem['criticalityTier'],
      unitCostUsd: Number(r.unit_cost_usd),
      rxNormCui: r.rx_norm_cui ? String(r.rx_norm_cui) : undefined,
      openFdaNdc: r.open_fda_ndc ? String(r.open_fda_ndc) : undefined,
      manufacturer: r.manufacturer ? String(r.manufacturer) : undefined,
      isDemoData: Boolean(r.is_demo_data),
    }),
  );

  const batches = (
    db.prepare('SELECT * FROM inventory_batches ORDER BY expiry_date').all() as Array<
      Record<string, unknown>
    >
  ).map(
    (r): InventoryBatch => ({
      id: String(r.id),
      medicineId: String(r.medicine_id),
      facilityId: String(r.facility_id),
      batchNumber: String(r.batch_number),
      quantityAvailable: Number(r.quantity_available),
      unit: r.unit as InventoryBatch['unit'],
      manufacturingDate: String(r.manufacturing_date),
      expiryDate: String(r.expiry_date),
      storageCondition: r.storage_condition as InventoryBatch['storageCondition'],
      coldChainCompliant: Boolean(r.cold_chain_compliant),
      supplierId: String(r.supplier_id),
      receivedDate: String(r.received_date),
      dataOrigin: r.data_origin as InventoryBatch['dataOrigin'],
      sourceTimestamp: String(r.source_timestamp),
    }),
  );

  const demands = (
    db.prepare('SELECT * FROM facility_medicine_demands').all() as Array<
      Record<string, unknown>
    >
  ).map(
    (r): FacilityMedicineDemand => ({
      id: String(r.id),
      facilityId: String(r.facility_id),
      medicineId: String(r.medicine_id),
      averageDailyConsumption: Number(r.average_daily_consumption),
      safetyStock: Number(r.safety_stock),
      minimumStockLevel: Number(r.minimum_stock_level),
      seasonalFactor: Number(r.seasonal_factor),
      historicalDailySeries: JSON.parse(String(r.historical_series_json)),
    }),
  );

  const purchaseOrders = (
    db.prepare('SELECT * FROM purchase_orders ORDER BY order_date DESC').all() as Array<
      Record<string, unknown>
    >
  ).map(
    (r): PurchaseOrder => ({
      id: String(r.id),
      poNumber: String(r.po_number),
      facilityId: String(r.facility_id),
      medicineId: String(r.medicine_id),
      supplierId: String(r.supplier_id),
      quantityOrdered: Number(r.quantity_ordered),
      unit: r.unit as PurchaseOrder['unit'],
      unitCostUsd: Number(r.unit_cost_usd),
      totalCostUsd: Number(r.total_cost_usd),
      orderDate: String(r.order_date),
      expectedDeliveryDate: String(r.expected_delivery_date),
      status: r.status as PurchaseOrder['status'],
      recommendedByEngine: Boolean(r.recommended_by_engine),
      rationale: String(r.rationale),
      approvedBy: r.approved_by ? String(r.approved_by) : undefined,
      approvedAt: r.approved_at ? String(r.approved_at) : undefined,
    }),
  );

  const transfers = (
    db
      .prepare('SELECT * FROM redistribution_transfers ORDER BY requested_at DESC')
      .all() as Array<Record<string, unknown>>
  ).map(
    (r): RedistributionTransfer => ({
      id: String(r.id),
      transferCode: String(r.transfer_code),
      donorFacilityId: String(r.donor_facility_id),
      recipientFacilityId: String(r.recipient_facility_id),
      medicineId: String(r.medicine_id),
      batchId: String(r.batch_id),
      batchNumber: String(r.batch_number),
      quantity: Number(r.quantity),
      unit: r.unit as RedistributionTransfer['unit'],
      estimatedTransitHours: Number(r.estimated_transit_hours),
      coldChainVerified: Boolean(r.cold_chain_verified),
      status: r.status as RedistributionTransfer['status'],
      reason: String(r.reason),
      expiryDate: String(r.expiry_date),
      shortageReductionDays: Number(r.shortage_reduction_days),
      requestedAt: String(r.requested_at),
      authorizedBy: r.authorized_by ? String(r.authorized_by) : undefined,
      authorizedAt: r.authorized_at ? String(r.authorized_at) : undefined,
    }),
  );

  const integrations = (
    db.prepare('SELECT * FROM integrations').all() as Array<Record<string, unknown>>
  ).map(
    (r): DataSourceIntegration => ({
      id: String(r.id),
      name: String(r.name),
      providerType: r.provider_type as DataSourceIntegration['providerType'],
      status: r.status as DataSourceIntegration['status'],
      endpointOrAdapter: String(r.endpoint_or_adapter),
      lastSyncAt: r.last_sync_at ? String(r.last_sync_at) : null,
      recordCount: Number(r.record_count),
      requiresCredentials: Boolean(r.requires_credentials),
      credentialFields: r.credential_fields_json
        ? JSON.parse(String(r.credential_fields_json))
        : undefined,
      isConfigured: Boolean(r.is_configured),
      description: String(r.description),
      lastMessage: r.last_message ? String(r.last_message) : undefined,
    }),
  );

  const importHistory = (
    db.prepare('SELECT * FROM import_history ORDER BY imported_at DESC').all() as Array<
      Record<string, unknown>
    >
  ).map(
    (r): ImportHistoryEntry => ({
      id: String(r.id),
      fileName: String(r.file_name),
      format: r.format as ImportHistoryEntry['format'],
      targetEntity: r.target_entity as ImportHistoryEntry['targetEntity'],
      importedAt: String(r.imported_at),
      totalRows: Number(r.total_rows),
      validRows: Number(r.valid_rows),
      rejectedRows: Number(r.rejected_rows),
      status: r.status as ImportHistoryEntry['status'],
      summary: String(r.summary),
    }),
  );

  const sRow = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<
    string,
    unknown
  >;
  const settings: PlatformSettings = {
    forecastHorizonDays: Number(sRow.forecast_horizon_days),
    expiryWarningDays: Number(sRow.expiry_warning_days),
    criticalStockoutDays: Number(sRow.critical_stockout_days),
    highStockoutDays: Number(sRow.high_stockout_days),
    mediumStockoutDays: Number(sRow.medium_stockout_days),
    donorBufferMultiplier: Number(sRow.donor_buffer_multiplier),
    activeUserName: String(sRow.active_user_name),
    activeUserRole: String(sRow.active_user_role),
  };

  return {
    facilities,
    suppliers,
    medicines,
    batches,
    demands,
    purchaseOrders,
    transfers,
    integrations,
    importHistory,
    settings,
    lastUpdatedAt: String(sRow.last_updated_at),
  };
}

export function saveDatabase(data: SupplyChainDatabase): void {
  const db = getDb();
  data.lastUpdatedAt = new Date().toISOString();
  writeFullDatabaseToSqlite(db, data);
}

export function resetDatabaseToSeed(): SupplyChainDatabase {
  const seed = createBaselineSeedData(new Date());
  saveDatabase(seed);
  return seed;
}
