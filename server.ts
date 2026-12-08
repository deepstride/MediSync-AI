import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeAlerts,
  computeExpiryAnalysis,
  computeProcurementRecommendations,
  computeRedistributionRecommendations,
  computeStockoutPredictions,
  diffDays,
} from './src/engine/calculations.ts';
import type {
  InventoryBatch,
  MedicineCatalogItem,
  PurchaseOrder,
  PurchaseOrderStatus,
  RedistributionTransfer,
  SupplyChainDatabase,
} from './src/types/supply.ts';
import { syncOpenFdaNdc, syncRxNormCodes } from './server/adapters.ts';
import { isGeminiConfigured, runSupplyAssistantQuery } from './server/assistantEngine.ts';
import { loadDatabase, resetDatabaseToSeed, saveDatabase } from './server/sqliteStore.ts';

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

function buildFullSnapshot() {
  const db = loadDatabase();
  const now = new Date();
  return {
    database: db,
    computed: {
      stockoutPredictions: computeStockoutPredictions(db, now),
      expiryAnalysis: computeExpiryAnalysis(db, now),
      redistributionRecommendations: computeRedistributionRecommendations(db, now),
      procurementRecommendations: computeProcurementRecommendations(db, now),
      alerts: computeAlerts(db, now),
      aiConfigured: isGeminiConfigured(),
      computedAt: now.toISOString(),
    },
  };
}

function isIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function approveTransferInDb(
  db: SupplyChainDatabase,
  transfer: RedistributionTransfer,
): { ok: true } | { ok: false; status: number; error: string } {
  const nowIso = new Date().toISOString();
  const donorBatch = db.batches.find((b) => b.id === transfer.batchId);
  if (!donorBatch || donorBatch.quantityAvailable < transfer.quantity) {
    return {
      ok: false,
      status: 409,
      error: 'Insufficient stock remaining in donor batch to authorize transfer.',
    };
  }

  const predictions = computeStockoutPredictions(db, new Date());
  const donorPred = predictions.find(
    (p) =>
      p.facilityId === transfer.donorFacilityId &&
      p.medicineId === transfer.medicineId,
  );
  if (donorPred) {
    const requiredReserve = Math.ceil(
      donorPred.safetyStock +
        donorPred.effectiveDailyDemand *
          (donorPred.supplierLeadTimeDays + 14) *
          db.settings.donorBufferMultiplier,
    );
    if (donorPred.currentAvailableStock - transfer.quantity < requiredReserve) {
      return {
        ok: false,
        status: 409,
        error: `Authorization blocked: transferring ${transfer.quantity} would reduce donor below protected reserve (${requiredReserve} ${transfer.unit}).`,
      };
    }
  }

  donorBatch.quantityAvailable -= transfer.quantity;
  donorBatch.sourceTimestamp = nowIso;

  const existingRecipientBatch = db.batches.find(
    (b) =>
      b.facilityId === transfer.recipientFacilityId &&
      b.medicineId === transfer.medicineId &&
      b.batchNumber === donorBatch.batchNumber,
  );
  if (existingRecipientBatch) {
    existingRecipientBatch.quantityAvailable += transfer.quantity;
    existingRecipientBatch.sourceTimestamp = nowIso;
  } else {
    db.batches.push({
      id: `bat-tr-${Date.now()}`,
      medicineId: donorBatch.medicineId,
      facilityId: transfer.recipientFacilityId,
      batchNumber: donorBatch.batchNumber,
      quantityAvailable: transfer.quantity,
      unit: donorBatch.unit,
      manufacturingDate: donorBatch.manufacturingDate,
      expiryDate: donorBatch.expiryDate,
      storageCondition: donorBatch.storageCondition,
      coldChainCompliant: donorBatch.coldChainCompliant,
      supplierId: donorBatch.supplierId,
      receivedDate: nowIso.slice(0, 10),
      dataOrigin: donorBatch.dataOrigin,
      sourceTimestamp: nowIso,
    });
  }

  const hasDemand = db.demands.some(
    (d) =>
      d.facilityId === transfer.recipientFacilityId &&
      d.medicineId === transfer.medicineId,
  );
  if (!hasDemand) {
    db.demands.push({
      id: `dem-${Date.now()}`,
      facilityId: transfer.recipientFacilityId,
      medicineId: transfer.medicineId,
      averageDailyConsumption: 8,
      safetyStock: 40,
      minimumStockLevel: 25,
      seasonalFactor: 1.0,
      historicalDailySeries: Array.from({ length: 30 }, (_, idx) => {
        const d = new Date(Date.now() - (29 - idx) * 86_400_000);
        return { date: d.toISOString().slice(0, 10), units: 8 };
      }),
    });
  }

  transfer.status = 'Approved';
  transfer.authorizedBy = db.settings.activeUserName;
  transfer.authorizedAt = nowIso;
  return { ok: true };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Initialize SQLite database at startup
  loadDatabase();

  // 1. Health Check
  app.get('/api/health', (_req, res) => {
    try {
      const db = loadDatabase();
      res.json({
        status: 'ok',
        database: 'sqlite',
        medicinesCount: db.medicines.length,
        facilitiesCount: db.facilities.length,
        batchesCount: db.batches.length,
        aiConfigured: isGeminiConfigured(),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ status: 'error', error: err instanceof Error ? err.message : 'Health check failed' });
    }
  });

  // 2. Full state snapshot (used by SPA)
  app.get('/api/state', (_req, res) => {
    try {
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load state' });
    }
  });

  // 3. Dashboard Overview
  app.get('/api/dashboard/overview', (req, res) => {
    try {
      const facilityId = typeof req.query.facilityId === 'string' ? req.query.facilityId : 'all';
      const db = loadDatabase();
      const now = new Date();
      const preds = computeStockoutPredictions(db, now).filter(
        (p) => facilityId === 'all' || p.facilityId === facilityId,
      );
      const expiries = computeExpiryAnalysis(db, now).filter(
        (e) => facilityId === 'all' || e.facilityId === facilityId,
      );
      const redists = computeRedistributionRecommendations(db, now).filter(
        (r) =>
          facilityId === 'all' ||
          r.donorFacilityId === facilityId ||
          r.recipientFacilityId === facilityId,
      );
      const procs = computeProcurementRecommendations(db, now).filter(
        (pr) => facilityId === 'all' || pr.facilityId === facilityId,
      );
      const alerts = computeAlerts(db, now).filter(
        (a) => facilityId === 'all' || a.facilityId === facilityId,
      );

      res.json({
        totalMedicinesTracked: db.medicines.length,
        totalHealthcareFacilities: db.facilities.length,
        criticalStockAlerts: preds.filter(
          (p) => p.shortageSeverity === 'Critical' || p.stockStatus === 'Out of Stock',
        ).length,
        medicinesApproachingExpiry: expiries.filter(
          (e) => e.daysUntilExpiry <= db.settings.expiryWarningDays,
        ).length,
        predictedStockoutRisks: preds.filter(
          (p) => p.shortageSeverity === 'Critical' || p.shortageSeverity === 'High',
        ).length,
        potentialWastageValueUsd: Number(
          expiries
            .filter((e) => e.estimatedUnusedQty > 0)
            .reduce((s, e) => s + e.estimatedWastageValueUsd, 0)
            .toFixed(2),
        ),
        pendingRedistributionRecommendations: redists.length,
        recommendedProcurementSpendUsd: Number(
          procs.reduce((s, p) => s + p.estimatedCostUsd, 0).toFixed(2),
        ),
        activeAlertsCount: alerts.length,
        computedAt: now.toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Overview error' });
    }
  });

  // 4. Reference Catalogs
  app.get('/api/medicines', (_req, res) => {
    const db = loadDatabase();
    res.json({ medicines: db.medicines, total: db.medicines.length });
  });

  app.get('/api/facilities', (_req, res) => {
    const db = loadDatabase();
    res.json({ facilities: db.facilities, total: db.facilities.length });
  });

  app.get('/api/inventory', (req, res) => {
    const facilityId = typeof req.query.facilityId === 'string' ? req.query.facilityId : 'all';
    const db = loadDatabase();
    const batches = db.batches.filter(
      (b) => facilityId === 'all' || b.facilityId === facilityId,
    );
    res.json({ batches, total: batches.length });
  });

  // 5. Forecasts & Intelligence Endpoints
  app.get('/api/forecasts/stockout', (req, res) => {
    const facilityId = typeof req.query.facilityId === 'string' ? req.query.facilityId : 'all';
    const medicineId = typeof req.query.medicineId === 'string' ? req.query.medicineId : 'all';
    const db = loadDatabase();
    const predictions = computeStockoutPredictions(db, new Date()).filter(
      (p) =>
        (facilityId === 'all' || p.facilityId === facilityId) &&
        (medicineId === 'all' || p.medicineId === medicineId),
    );
    res.json({ predictions, total: predictions.length });
  });

  app.get('/api/forecasts/expiry', (req, res) => {
    const facilityId = typeof req.query.facilityId === 'string' ? req.query.facilityId : 'all';
    const db = loadDatabase();
    const batches = computeExpiryAnalysis(db, new Date()).filter(
      (e) => facilityId === 'all' || e.facilityId === facilityId,
    );
    res.json({ batches, total: batches.length });
  });

  app.get('/api/redistribution/recommendations', (_req, res) => {
    const db = loadDatabase();
    const recommendations = computeRedistributionRecommendations(db, new Date());
    res.json({ recommendations, transfers: db.transfers });
  });

  app.get('/api/procurement/recommendations', (_req, res) => {
    const db = loadDatabase();
    const recommendations = computeProcurementRecommendations(db, new Date());
    res.json({ recommendations, purchaseOrders: db.purchaseOrders });
  });

  app.get('/api/alerts', (req, res) => {
    const facilityId = typeof req.query.facilityId === 'string' ? req.query.facilityId : 'all';
    const db = loadDatabase();
    const alerts = computeAlerts(db, new Date()).filter(
      (a) => facilityId === 'all' || a.facilityId === facilityId,
    );
    res.json({ alerts, total: alerts.length });
  });

  // 6. Inventory Add & Update Endpoints (both /api/inventory/add & /api/inventory/batches)
  const handleAddBatchOrMedicine = (req: express.Request, res: express.Response) => {
    try {
      const db = loadDatabase();
      const body = req.body as Partial<InventoryBatch> & {
        newMedicine?: {
          name: string;
          genericName?: string;
          code?: string;
          category?: MedicineCatalogItem['category'];
          unit?: MedicineCatalogItem['unit'];
          storageRequirement?: MedicineCatalogItem['storageRequirement'];
          unitCostUsd?: number;
        };
      };

      let medicine = db.medicines.find((m) => m.id === body.medicineId);
      if (!medicine && body.newMedicine && typeof body.newMedicine.name === 'string') {
        const medName = body.newMedicine.name.trim();
        if (medName.length < 2) {
          return res.status(400).json({ error: 'New medicine name must be at least 2 characters.' });
        }
        const storage = body.newMedicine.storageRequirement ?? 'Controlled Room (15-25°C)';
        medicine = {
          id: `med-${Date.now()}`,
          code:
            body.newMedicine.code?.trim() ||
            `MED-${medName.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`,
          name: medName,
          genericName: body.newMedicine.genericName?.trim() || medName,
          category: body.newMedicine.category ?? 'Critical Care',
          unit: body.newMedicine.unit ?? 'vials',
          storageRequirement: storage,
          coldChainRequired: storage === 'Cold-Chain (2-8°C)' || storage === 'Frozen (-20°C)',
          criticalityTier: 'High',
          unitCostUsd: Math.max(0.5, Number(body.newMedicine.unitCostUsd ?? 15)),
          isDemoData: false,
        };
        db.medicines.push(medicine);
      }

      const facility = db.facilities.find((f) => f.id === body.facilityId);
      const supplier = db.suppliers.find((s) => s.id === body.supplierId) ?? db.suppliers[0];

      if (!medicine) return res.status(400).json({ error: 'Invalid medicineId or newMedicine payload.' });
      if (!facility) return res.status(400).json({ error: 'Invalid facilityId.' });
      if (typeof body.batchNumber !== 'string' || body.batchNumber.trim().length < 2) {
        return res.status(400).json({ error: 'Batch number is required (min 2 chars).' });
      }
      const qty = Number(body.quantityAvailable);
      if (!Number.isInteger(qty) || qty < 0) {
        return res.status(400).json({ error: 'Quantity must be a non-negative integer.' });
      }
      if (!isIsoDate(body.expiryDate)) {
        return res.status(400).json({ error: 'Valid expiryDate (YYYY-MM-DD) is required.' });
      }
      const mfgDate = isIsoDate(body.manufacturingDate)
        ? body.manufacturingDate
        : new Date().toISOString().slice(0, 10);
      if (mfgDate > body.expiryDate) {
        return res.status(400).json({ error: 'Expiry date must be after manufacturing date.' });
      }

      const duplicate = db.batches.find(
        (b) =>
          b.facilityId === facility.id &&
          b.medicineId === medicine!.id &&
          b.batchNumber.toLowerCase() === body.batchNumber!.trim().toLowerCase(),
      );
      if (duplicate) {
        return res.status(409).json({
          error: `Batch ${body.batchNumber} already exists at ${facility.name}.`,
        });
      }

      const nowIso = new Date().toISOString();
      const storage = body.storageCondition ?? medicine.storageRequirement;
      db.batches.push({
        id: `bat-${Date.now()}`,
        medicineId: medicine.id,
        facilityId: facility.id,
        batchNumber: body.batchNumber.trim(),
        quantityAvailable: qty,
        unit: medicine.unit,
        manufacturingDate: mfgDate,
        expiryDate: body.expiryDate,
        storageCondition: storage,
        coldChainCompliant:
          typeof body.coldChainCompliant === 'boolean'
            ? body.coldChainCompliant
            : !medicine.coldChainRequired || storage === 'Cold-Chain (2-8°C)',
        supplierId: supplier.id,
        receivedDate: nowIso.slice(0, 10),
        dataOrigin: 'Manual Entry',
        sourceTimestamp: nowIso,
      });

      if (!db.demands.some((d) => d.facilityId === facility.id && d.medicineId === medicine!.id)) {
        db.demands.push({
          id: `dem-${Date.now()}`,
          facilityId: facility.id,
          medicineId: medicine.id,
          averageDailyConsumption: 10,
          safetyStock: 50,
          minimumStockLevel: 35,
          seasonalFactor: 1.0,
          historicalDailySeries: Array.from({ length: 30 }, (_, idx) => {
            const d = new Date(Date.now() - (29 - idx) * 86_400_000);
            return { date: d.toISOString().slice(0, 10), units: 10 };
          }),
        });
      }

      saveDatabase(db);
      res.status(201).json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create inventory record' });
    }
  };

  app.post('/api/inventory/batches', handleAddBatchOrMedicine);
  app.post('/api/inventory/add', handleAddBatchOrMedicine);

  const handleUpdateBatch = (req: express.Request, res: express.Response) => {
    try {
      const db = loadDatabase();
      const batchId = req.params.id ?? (req.body as { id?: string; batchId?: string }).id ?? (req.body as { batchId?: string }).batchId;
      const batch = db.batches.find((b) => b.id === batchId);
      if (!batch) return res.status(404).json({ error: 'Batch not found.' });

      const body = req.body as Partial<InventoryBatch>;
      if (body.quantityAvailable !== undefined) {
        const qty = Number(body.quantityAvailable);
        if (!Number.isInteger(qty) || qty < 0) {
          return res.status(400).json({ error: 'Quantity must be a non-negative integer.' });
        }
        batch.quantityAvailable = qty;
      }
      if (body.expiryDate !== undefined) {
        if (!isIsoDate(body.expiryDate)) {
          return res.status(400).json({ error: 'Invalid expiryDate format.' });
        }
        batch.expiryDate = body.expiryDate;
      }
      if (body.coldChainCompliant !== undefined) {
        batch.coldChainCompliant = Boolean(body.coldChainCompliant);
      }
      if (body.storageCondition !== undefined) {
        batch.storageCondition = body.storageCondition;
      }
      batch.sourceTimestamp = new Date().toISOString();

      saveDatabase(db);
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update batch' });
    }
  };

  app.patch('/api/inventory/batches/:id', handleUpdateBatch);
  app.post('/api/inventory/update', handleUpdateBatch);

  // Update demand parameters
  app.patch('/api/demands/:id', (req, res) => {
    try {
      const db = loadDatabase();
      const demand = db.demands.find((d) => d.id === req.params.id);
      if (!demand) return res.status(404).json({ error: 'Demand record not found.' });

      const body = req.body as {
        averageDailyConsumption?: number;
        safetyStock?: number;
        minimumStockLevel?: number;
        seasonalFactor?: number;
      };

      if (body.averageDailyConsumption !== undefined) {
        const v = Number(body.averageDailyConsumption);
        if (!Number.isFinite(v) || v < 0) {
          return res.status(400).json({ error: 'Invalid averageDailyConsumption.' });
        }
        demand.averageDailyConsumption = v;
      }
      if (body.safetyStock !== undefined) {
        const v = Number(body.safetyStock);
        if (!Number.isFinite(v) || v < 0) {
          return res.status(400).json({ error: 'Invalid safetyStock.' });
        }
        demand.safetyStock = Math.round(v);
      }
      if (body.minimumStockLevel !== undefined) {
        const v = Number(body.minimumStockLevel);
        if (!Number.isFinite(v) || v < 0) {
          return res.status(400).json({ error: 'Invalid minimumStockLevel.' });
        }
        demand.minimumStockLevel = Math.round(v);
      }
      if (body.seasonalFactor !== undefined) {
        const v = Number(body.seasonalFactor);
        if (!Number.isFinite(v) || v < 0.2 || v > 4.0) {
          return res.status(400).json({ error: 'Seasonal factor must be between 0.2 and 4.0.' });
        }
        demand.seasonalFactor = Number(v.toFixed(2));
      }

      saveDatabase(db);
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update demand' });
    }
  });

  // 7. Redistribution Workflows
  app.post('/api/transfers', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as {
        donorFacilityId: string;
        recipientFacilityId: string;
        medicineId: string;
        batchId: string;
        quantity: number;
        estimatedTransitHours?: number;
        reason?: string;
        shortageReductionDays?: number;
      };

      if (body.donorFacilityId === body.recipientFacilityId) {
        return res.status(400).json({ error: 'Donor and recipient facility must differ.' });
      }

      const batch = db.batches.find(
        (b) =>
          b.id === body.batchId &&
          b.facilityId === body.donorFacilityId &&
          b.medicineId === body.medicineId,
      );
      if (!batch) return res.status(404).json({ error: 'Donor batch not found.' });

      const qty = Number(body.quantity);
      if (!Number.isInteger(qty) || qty <= 0 || qty > batch.quantityAvailable) {
        return res.status(400).json({
          error: `Requested transfer quantity (${qty}) exceeds available donor batch stock (${batch.quantityAvailable}).`,
        });
      }

      if (diffDays(batch.expiryDate, new Date()) <= 0) {
        return res.status(400).json({ error: 'Cannot transfer an expired batch.' });
      }

      const medicine = db.medicines.find((m) => m.id === body.medicineId);
      const recipient = db.facilities.find((f) => f.id === body.recipientFacilityId);
      if (!medicine || !recipient) {
        return res.status(400).json({ error: 'Invalid medicine or recipient facility.' });
      }

      const transfer: RedistributionTransfer = {
        id: `tr-${Date.now()}`,
        transferCode: `TRF-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
        donorFacilityId: body.donorFacilityId,
        recipientFacilityId: body.recipientFacilityId,
        medicineId: body.medicineId,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        quantity: qty,
        unit: medicine.unit,
        estimatedTransitHours: Number(body.estimatedTransitHours ?? 4),
        coldChainVerified:
          !medicine.coldChainRequired ||
          (batch.coldChainCompliant && recipient.coldChainCapacityLiters > 0),
        status: 'Pending Approval',
        reason:
          body.reason?.trim() || 'Redistribution request awaiting supply director authorization.',
        expiryDate: batch.expiryDate,
        shortageReductionDays: Number(body.shortageReductionDays ?? 0),
        requestedAt: new Date().toISOString(),
      };

      db.transfers.unshift(transfer);
      saveDatabase(db);
      res.status(201).json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create transfer' });
    }
  });

  app.post('/api/transfers/:id/authorize', (req, res) => {
    try {
      const db = loadDatabase();
      const transfer = db.transfers.find((t) => t.id === req.params.id);
      if (!transfer) return res.status(404).json({ error: 'Transfer not found.' });

      const { decision } = req.body as { decision: 'approve' | 'reject' | 'complete' };
      const nowIso = new Date().toISOString();

      if (decision === 'reject') {
        if (transfer.status !== 'Pending Approval') {
          return res.status(400).json({ error: 'Only pending transfers can be rejected.' });
        }
        transfer.status = 'Rejected';
        transfer.authorizedBy = db.settings.activeUserName;
        transfer.authorizedAt = nowIso;
        saveDatabase(db);
        return res.json(buildFullSnapshot());
      }

      if (decision === 'approve') {
        if (transfer.status !== 'Pending Approval') {
          return res.status(400).json({ error: 'Transfer is not pending approval.' });
        }
        const result = approveTransferInDb(db, transfer);
        if (!result.ok) {
          return res.status(result.status).json({ error: result.error });
        }
        saveDatabase(db);
        return res.json(buildFullSnapshot());
      }

      if (decision === 'complete') {
        if (transfer.status !== 'Approved' && transfer.status !== 'In Transit') {
          return res.status(400).json({ error: 'Transfer must be approved first.' });
        }
        transfer.status = 'Completed';
        saveDatabase(db);
        return res.json(buildFullSnapshot());
      }

      return res.status(400).json({ error: 'Invalid decision.' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Authorization failed' });
    }
  });

  // Direct /api/redistribution/approve and /reject endpoints
  app.post('/api/redistribution/approve', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as {
        transferId?: string;
        donorFacilityId?: string;
        recipientFacilityId?: string;
        medicineId?: string;
        batchId?: string;
        quantity?: number;
        estimatedTransitHours?: number;
        shortageReductionDays?: number;
        reason?: string;
      };

      let transfer: RedistributionTransfer | undefined;
      if (body.transferId) {
        transfer = db.transfers.find((t) => t.id === body.transferId);
        if (!transfer) return res.status(404).json({ error: 'Transfer not found.' });
        if (transfer.status !== 'Pending Approval') {
          return res.status(400).json({ error: 'Transfer is not pending approval.' });
        }
      } else {
        const batch = db.batches.find(
          (b) =>
            b.id === body.batchId &&
            b.facilityId === body.donorFacilityId &&
            b.medicineId === body.medicineId,
        );
        const medicine = db.medicines.find((m) => m.id === body.medicineId);
        const recipient = db.facilities.find((f) => f.id === body.recipientFacilityId);
        const qty = Number(body.quantity);
        if (!batch || !medicine || !recipient || !Number.isInteger(qty) || qty <= 0) {
          return res.status(400).json({ error: 'Invalid redistribution approval payload.' });
        }
        if (diffDays(batch.expiryDate, new Date()) <= 0) {
          return res.status(400).json({ error: 'Cannot approve transfer of expired batch.' });
        }
        transfer = {
          id: `tr-${Date.now()}`,
          transferCode: `TRF-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
          donorFacilityId: batch.facilityId,
          recipientFacilityId: recipient.id,
          medicineId: medicine.id,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          quantity: qty,
          unit: medicine.unit,
          estimatedTransitHours: Number(body.estimatedTransitHours ?? 4),
          coldChainVerified: !medicine.coldChainRequired || batch.coldChainCompliant,
          status: 'Pending Approval',
          reason: body.reason?.trim() || 'Direct authorized redistribution.',
          expiryDate: batch.expiryDate,
          shortageReductionDays: Number(body.shortageReductionDays ?? 0),
          requestedAt: new Date().toISOString(),
        };
        db.transfers.unshift(transfer);
      }

      const result = approveTransferInDb(db, transfer);
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      saveDatabase(db);
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Approval error' });
    }
  });

  app.post('/api/redistribution/reject', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as {
        transferId?: string;
        donorFacilityId?: string;
        recipientFacilityId?: string;
        medicineId?: string;
        batchId?: string;
        quantity?: number;
        reason?: string;
      };
      const nowIso = new Date().toISOString();

      if (body.transferId) {
        const transfer = db.transfers.find((t) => t.id === body.transferId);
        if (!transfer) return res.status(404).json({ error: 'Transfer not found.' });
        transfer.status = 'Rejected';
        transfer.authorizedBy = db.settings.activeUserName;
        transfer.authorizedAt = nowIso;
      } else {
        const batch = db.batches.find((b) => b.id === body.batchId);
        const medicine = db.medicines.find((m) => m.id === body.medicineId);
        if (!batch || !medicine || !body.recipientFacilityId) {
          return res.status(400).json({ error: 'Invalid rejection payload.' });
        }
        db.transfers.unshift({
          id: `tr-rej-${Date.now()}`,
          transferCode: `TRF-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
          donorFacilityId: batch.facilityId,
          recipientFacilityId: body.recipientFacilityId,
          medicineId: medicine.id,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          quantity: Number(body.quantity ?? 0),
          unit: medicine.unit,
          estimatedTransitHours: 0,
          coldChainVerified: batch.coldChainCompliant,
          status: 'Rejected',
          reason: body.reason?.trim() || 'Rejected by supply director.',
          expiryDate: batch.expiryDate,
          shortageReductionDays: 0,
          requestedAt: nowIso,
          authorizedBy: db.settings.activeUserName,
          authorizedAt: nowIso,
        });
      }

      saveDatabase(db);
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Rejection error' });
    }
  });

  // 8. Procurement Workflows (Saved Plans + POs, never auto-placing external orders)
  app.post('/api/procurement/generate', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as {
        items?: Array<{
          facilityId: string;
          medicineId: string;
          supplierId: string;
          quantityOrdered: number;
          rationale?: string;
        }>;
        status?: PurchaseOrderStatus;
      };

      if (!Array.isArray(body.items) || body.items.length === 0) {
        return res.status(400).json({ error: 'Procurement plan requires at least one line item.' });
      }

      const now = new Date();
      const created: PurchaseOrder[] = [];
      const planStatus: PurchaseOrderStatus = body.status ?? 'Saved Plan';

      for (const item of body.items) {
        const facility = db.facilities.find((f) => f.id === item.facilityId);
        const medicine = db.medicines.find((m) => m.id === item.medicineId);
        const supplier = db.suppliers.find((s) => s.id === item.supplierId) ?? db.suppliers[0];
        const qty = Number(item.quantityOrdered);

        if (!facility || !medicine || !supplier || !Number.isInteger(qty) || qty <= 0) {
          return res.status(400).json({
            error: 'Each procurement item must have valid facilityId, medicineId, supplierId, and positive integer quantityOrdered.',
          });
        }

        const expectedDelivery = new Date(
          now.getTime() + supplier.averageLeadTimeDays * 86_400_000,
        )
          .toISOString()
          .slice(0, 10);

        const po: PurchaseOrder = {
          id: `po-${Date.now()}-${created.length}`,
          poNumber: `PLAN-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
          facilityId: facility.id,
          medicineId: medicine.id,
          supplierId: supplier.id,
          quantityOrdered: qty,
          unit: medicine.unit,
          unitCostUsd: medicine.unitCostUsd,
          totalCostUsd: Number((qty * medicine.unitCostUsd).toFixed(2)),
          orderDate: now.toISOString().slice(0, 10),
          expectedDeliveryDate: expectedDelivery,
          status: planStatus,
          recommendedByEngine: true,
          rationale: item.rationale?.trim() || 'Saved in MediSync Procurement Plan (pending external placement).',
        };
        db.purchaseOrders.unshift(po);
        created.push(po);
      }

      saveDatabase(db);
      res.status(201).json({ ...buildFullSnapshot(), createdPlans: created });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate procurement plan' });
    }
  });

  app.post('/api/purchase-orders', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as {
        facilityId: string;
        medicineId: string;
        supplierId: string;
        quantityOrdered: number;
        recommendedByEngine?: boolean;
        rationale?: string;
        approveImmediately?: boolean;
      };

      const facility = db.facilities.find((f) => f.id === body.facilityId);
      const medicine = db.medicines.find((m) => m.id === body.medicineId);
      const supplier = db.suppliers.find((s) => s.id === body.supplierId);
      if (!facility || !medicine || !supplier) {
        return res.status(400).json({ error: 'Invalid facility, medicine, or supplier.' });
      }

      const qty = Number(body.quantityOrdered);
      if (!Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ error: 'Order quantity must be a positive integer.' });
      }

      const now = new Date();
      const expectedDelivery = new Date(
        now.getTime() + supplier.averageLeadTimeDays * 86_400_000,
      )
        .toISOString()
        .slice(0, 10);

      const po: PurchaseOrder = {
        id: `po-${Date.now()}`,
        poNumber: `PO-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        facilityId: facility.id,
        medicineId: medicine.id,
        supplierId: supplier.id,
        quantityOrdered: qty,
        unit: medicine.unit,
        unitCostUsd: medicine.unitCostUsd,
        totalCostUsd: Number((qty * medicine.unitCostUsd).toFixed(2)),
        orderDate: now.toISOString().slice(0, 10),
        expectedDeliveryDate: expectedDelivery,
        status: body.approveImmediately ? 'Approved' : 'Pending Approval',
        recommendedByEngine: Boolean(body.recommendedByEngine),
        rationale: body.rationale?.trim() || 'Procurement order created via MediSync AI.',
        approvedBy: body.approveImmediately ? db.settings.activeUserName : undefined,
        approvedAt: body.approveImmediately ? now.toISOString().slice(0, 10) : undefined,
      };

      db.purchaseOrders.unshift(po);
      saveDatabase(db);
      res.status(201).json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create PO' });
    }
  });

  app.patch('/api/purchase-orders/:id/status', (req, res) => {
    try {
      const db = loadDatabase();
      const po = db.purchaseOrders.find((p) => p.id === req.params.id);
      if (!po) return res.status(404).json({ error: 'Purchase order not found.' });

      const { status } = req.body as { status: PurchaseOrderStatus };
      const allowed: PurchaseOrderStatus[] = [
        'Draft',
        'Saved Plan',
        'Pending Approval',
        'Approved',
        'In Transit',
        'Delivered',
        'Cancelled',
      ];
      if (!allowed.includes(status)) {
        return res.status(400).json({ error: 'Invalid purchase order status.' });
      }

      const previousStatus = po.status;
      po.status = status;
      const nowIso = new Date().toISOString();

      if (status === 'Approved' && !po.approvedBy) {
        po.approvedBy = db.settings.activeUserName;
        po.approvedAt = nowIso.slice(0, 10);
      }

      if (status === 'Delivered' && previousStatus !== 'Delivered') {
        const medicine = db.medicines.find((m) => m.id === po.medicineId);
        if (medicine) {
          const expDate = new Date(Date.now() + 270 * 86_400_000)
            .toISOString()
            .slice(0, 10);
          db.batches.push({
            id: `bat-po-${Date.now()}`,
            medicineId: po.medicineId,
            facilityId: po.facilityId,
            batchNumber: `${medicine.code.split('-')[1] ?? 'LOT'}-${po.poNumber.slice(-4)}`,
            quantityAvailable: po.quantityOrdered,
            unit: po.unit,
            manufacturingDate: nowIso.slice(0, 10),
            expiryDate: expDate,
            storageCondition: medicine.storageRequirement,
            coldChainCompliant: true,
            supplierId: po.supplierId,
            receivedDate: nowIso.slice(0, 10),
            dataOrigin: 'Manual Entry',
            sourceTimestamp: nowIso,
          });
        }
      }

      saveDatabase(db);
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update PO' });
    }
  });

  // 9. CSV/JSON Import & External API Sync
  app.post('/api/imports/commit', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as {
        fileName: string;
        format: 'CSV' | 'JSON';
        batches: InventoryBatch[];
        totalRows: number;
        rejectedRows: number;
      };

      if (!Array.isArray(body.batches) || body.batches.length === 0) {
        return res.status(400).json({ error: 'No valid batches supplied for import.' });
      }

      const nowIso = new Date().toISOString();
      let addedCount = 0;

      for (const incoming of body.batches) {
        const med = db.medicines.find((m) => m.id === incoming.medicineId);
        const fac = db.facilities.find((f) => f.id === incoming.facilityId);
        if (!med || !fac) continue;

        const duplicate = db.batches.some(
          (b) =>
            b.facilityId === fac.id &&
            b.medicineId === med.id &&
            b.batchNumber.toLowerCase() === incoming.batchNumber.toLowerCase(),
        );
        if (duplicate) continue;

        db.batches.push({
          ...incoming,
          id: `bat-imp-${Date.now()}-${addedCount}`,
          dataOrigin: body.format === 'CSV' ? 'CSV Import' : 'JSON Import',
          sourceTimestamp: nowIso,
        });
        addedCount += 1;

        if (!db.demands.some((d) => d.facilityId === fac.id && d.medicineId === med.id)) {
          db.demands.push({
            id: `dem-imp-${Date.now()}-${addedCount}`,
            facilityId: fac.id,
            medicineId: med.id,
            averageDailyConsumption: 12,
            safetyStock: 60,
            minimumStockLevel: 40,
            seasonalFactor: 1.0,
            historicalDailySeries: Array.from({ length: 30 }, (_, idx) => {
              const d = new Date(Date.now() - (29 - idx) * 86_400_000);
              return { date: d.toISOString().slice(0, 10), units: 12 };
            }),
          });
        }
      }

      db.importHistory.unshift({
        id: `imp-${Date.now()}`,
        fileName: String(body.fileName || 'dataset'),
        format: body.format === 'JSON' ? 'JSON' : 'CSV',
        targetEntity: 'inventory_batches',
        importedAt: nowIso,
        totalRows: Number(body.totalRows ?? body.batches.length),
        validRows: addedCount,
        rejectedRows: Number(body.rejectedRows ?? 0),
        status: Number(body.rejectedRows ?? 0) > 0 ? 'Partial' : 'Completed',
        summary: `Imported ${addedCount} batch record(s) from ${body.format} dataset.`,
      });

      const localInt = db.integrations.find((i) => i.id === 'int-local-seed');
      if (localInt) {
        localInt.lastSyncAt = nowIso;
        localInt.recordCount = db.batches.length;
      }

      saveDatabase(db);
      res.status(201).json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Import failed' });
    }
  });

  app.post('/api/integrations/:id/sync', async (req, res) => {
    try {
      const db = loadDatabase();
      const integration = db.integrations.find((i) => i.id === req.params.id);
      if (!integration) return res.status(404).json({ error: 'Integration not found.' });

      const nowIso = new Date().toISOString();

      if (integration.id === 'int-openfda') {
        const result = await syncOpenFdaNdc(db.medicines);
        db.medicines = result.updatedMedicines;
        integration.lastSyncAt = nowIso;
        integration.recordCount = result.recordsChecked;
        integration.status = result.success ? 'Connected' : 'Error';
        integration.lastMessage = result.message;
        saveDatabase(db);
        return res.json({
          ...buildFullSnapshot(),
          syncMessage: result.message,
          syncSuccess: result.success,
        });
      }

      if (integration.id === 'int-rxnorm') {
        const result = await syncRxNormCodes(db.medicines);
        db.medicines = result.updatedMedicines;
        integration.lastSyncAt = nowIso;
        integration.recordCount = result.recordsChecked;
        integration.status = result.success ? 'Connected' : 'Error';
        integration.lastMessage = result.message;
        saveDatabase(db);
        return res.json({
          ...buildFullSnapshot(),
          syncMessage: result.message,
          syncSuccess: result.success,
        });
      }

      if (integration.requiresCredentials) {
        const creds = req.body as { credentials?: Record<string, string> };
        const values = creds?.credentials ?? {};
        const missing = (integration.credentialFields ?? []).filter(
          (f) => !values[f] || values[f].trim().length === 0,
        );
        if (missing.length > 0) {
          return res.status(400).json({
            error: `Institutional credentials required: missing ${missing.join(', ')}.`,
          });
        }
        const urlField = Object.values(values).find((v) => v.startsWith('http'));
        if (urlField) {
          try {
            const parsedUrl = new URL(urlField);
            if (parsedUrl.protocol !== 'https:') {
              return res.status(400).json({ error: 'Institutional adapter endpoint must use HTTPS.' });
            }
          } catch {
            return res.status(400).json({ error: 'Invalid institutional endpoint URL format.' });
          }
        }
        integration.isConfigured = true;
        integration.status = 'Requires Credentials';
        integration.lastMessage =
          'Credential schema validated locally. Live institutional synchronization requires an authorized hospital network VPN / mTLS gateway.';
        saveDatabase(db);
        return res.json({
          ...buildFullSnapshot(),
          syncMessage: integration.lastMessage,
          syncSuccess: false,
        });
      }

      integration.lastSyncAt = nowIso;
      integration.recordCount = db.batches.length;
      saveDatabase(db);
      res.json({
        ...buildFullSnapshot(),
        syncMessage: 'SQLite dataset and imported records refreshed.',
        syncSuccess: true,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sync failed' });
    }
  });

  // 10. Settings & Reset
  app.patch('/api/settings', (req, res) => {
    try {
      const db = loadDatabase();
      const body = req.body as Partial<typeof db.settings>;
      db.settings = {
        ...db.settings,
        forecastHorizonDays: Math.max(
          7,
          Math.min(90, Number(body.forecastHorizonDays ?? db.settings.forecastHorizonDays)),
        ),
        expiryWarningDays: Math.max(
          14,
          Math.min(180, Number(body.expiryWarningDays ?? db.settings.expiryWarningDays)),
        ),
        criticalStockoutDays: Math.max(
          1,
          Math.min(14, Number(body.criticalStockoutDays ?? db.settings.criticalStockoutDays)),
        ),
        highStockoutDays: Math.max(
          5,
          Math.min(30, Number(body.highStockoutDays ?? db.settings.highStockoutDays)),
        ),
        mediumStockoutDays: Math.max(
          10,
          Math.min(45, Number(body.mediumStockoutDays ?? db.settings.mediumStockoutDays)),
        ),
        donorBufferMultiplier: Math.max(
          1.0,
          Math.min(2.5, Number(body.donorBufferMultiplier ?? db.settings.donorBufferMultiplier)),
        ),
        activeUserName:
          typeof body.activeUserName === 'string' && body.activeUserName.trim()
            ? body.activeUserName.trim()
            : db.settings.activeUserName,
        activeUserRole:
          typeof body.activeUserRole === 'string' && body.activeUserRole.trim()
            ? body.activeUserRole.trim()
            : db.settings.activeUserRole,
      };
      saveDatabase(db);
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update settings' });
    }
  });

  app.post('/api/settings/reset-baseline', (_req, res) => {
    try {
      resetDatabaseToSeed();
      res.json(buildFullSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Reset failed' });
    }
  });

  // 11. AI Supply Intelligence Assistant (/api/assistant/query)
  app.post('/api/assistant/query', async (req, res) => {
    try {
      const { question, facilityId } = req.body as {
        question?: string;
        facilityId?: string;
      };
      if (typeof question !== 'string' || question.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter a valid supply-chain question.' });
      }
      const db = loadDatabase();
      const result = await runSupplyAssistantQuery(question.trim(), db, facilityId);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Assistant query failed',
      });
    }
  });

  // Mount Vite middleware in dev, or static dist in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediSync AI server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
