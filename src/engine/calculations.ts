import type {
  AlertRecord,
  BatchExpiryAnalysis,
  ExpiryStatus,
  Facility,
  FacilityMedicineDemand,
  InventoryBatch,
  MedicineCatalogItem,
  PlatformSettings,
  ProcurementRecommendation,
  RedistributionRecommendation,
  RiskLevel,
  StockoutPrediction,
  StockStatus,
  Supplier,
  SupplyChainDatabase,
} from '../types/supply';

const MS_PER_DAY = 86_400_000;

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * MS_PER_DAY);
}

export function diffDays(targetIso: string, referenceDate: Date): number {
  const target = new Date(`${targetIso}T00:00:00Z`).getTime();
  const ref = new Date(`${toIsoDate(referenceDate)}T00:00:00Z`).getTime();
  return Math.ceil((target - ref) / MS_PER_DAY);
}

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function computeStockoutPredictions(
  db: SupplyChainDatabase,
  referenceDate: Date = new Date(),
): StockoutPrediction[] {
  const facilityMap = new Map<string, Facility>(
    db.facilities.map((f) => [f.id, f]),
  );
  const medicineMap = new Map<string, MedicineCatalogItem>(
    db.medicines.map((m) => [m.id, m]),
  );
  const supplierMap = new Map<string, Supplier>(
    db.suppliers.map((s) => [s.id, s]),
  );
  const settings: PlatformSettings = db.settings;

  const predictions: StockoutPrediction[] = [];

  for (const demand of db.demands) {
    const facility = facilityMap.get(demand.facilityId);
    const medicine = medicineMap.get(demand.medicineId);
    if (!facility || !medicine) continue;

    const matchingBatches = db.batches.filter(
      (b) =>
        b.facilityId === demand.facilityId && b.medicineId === demand.medicineId,
    );

    let currentAvailableStock = 0;
    let expiredStockExcluded = 0;
    const supplierCounts = new Map<string, number>();

    for (const batch of matchingBatches) {
      const daysLeft = diffDays(batch.expiryDate, referenceDate);
      if (daysLeft <= 0) {
        expiredStockExcluded += batch.quantityAvailable;
      } else {
        currentAvailableStock += batch.quantityAvailable;
        supplierCounts.set(
          batch.supplierId,
          (supplierCounts.get(batch.supplierId) ?? 0) + batch.quantityAvailable,
        );
      }
    }

    let primarySupplierId = db.suppliers[0]?.id ?? 'sup-1';
    let maxSupQty = -1;
    for (const [supId, qty] of supplierCounts.entries()) {
      if (qty > maxSupQty) {
        maxSupQty = qty;
        primarySupplierId = supId;
      }
    }
    const supplier = supplierMap.get(primarySupplierId) ?? db.suppliers[0];
    const supplierLeadTimeDays = supplier?.averageLeadTimeDays ?? 7;

    const effectiveDailyDemand = Number(
      (demand.averageDailyConsumption * demand.seasonalFactor).toFixed(2),
    );

    const daysOfStockRemaining =
      effectiveDailyDemand > 0
        ? Number((currentAvailableStock / effectiveDailyDemand).toFixed(1))
        : null;

    const predictedStockoutDate =
      daysOfStockRemaining !== null
        ? toIsoDate(addDays(referenceDate, Math.floor(daysOfStockRemaining)))
        : null;

    const reorderPoint = Math.ceil(
      effectiveDailyDemand * supplierLeadTimeDays + demand.safetyStock,
    );

    const pendingPOs = db.purchaseOrders.filter(
      (po) =>
        po.facilityId === demand.facilityId &&
        po.medicineId === demand.medicineId &&
        (po.status === 'Approved' || po.status === 'In Transit'),
    );

    const pendingProcurementQty = pendingPOs.reduce(
      (sum, po) => sum + po.quantityOrdered,
      0,
    );

    const effectiveDaysWithIncoming =
      effectiveDailyDemand > 0
        ? Number(
            (
              (currentAvailableStock + pendingProcurementQty) /
              effectiveDailyDemand
            ).toFixed(1),
          )
        : null;

    let shortageSeverity: RiskLevel = 'Low';
    if (
      currentAvailableStock <= 0 ||
      (daysOfStockRemaining !== null &&
        daysOfStockRemaining <= settings.criticalStockoutDays)
    ) {
      shortageSeverity = 'Critical';
    } else if (
      (daysOfStockRemaining !== null &&
        daysOfStockRemaining <= settings.highStockoutDays) ||
      currentAvailableStock <= demand.safetyStock
    ) {
      shortageSeverity = 'High';
    } else if (
      (daysOfStockRemaining !== null &&
        daysOfStockRemaining <= settings.mediumStockoutDays) ||
      currentAvailableStock <= reorderPoint
    ) {
      shortageSeverity = 'Medium';
    }

    let stockStatus: StockStatus = 'Healthy';
    if (currentAvailableStock <= 0) {
      stockStatus = 'Out of Stock';
    } else if (shortageSeverity === 'Critical') {
      stockStatus = 'Critical';
    } else if (
      shortageSeverity === 'High' ||
      currentAvailableStock <= reorderPoint
    ) {
      stockStatus = 'Low';
    }

    const targetStockLevel = Math.ceil(
      effectiveDailyDemand * (supplierLeadTimeDays + 30) + demand.safetyStock,
    );
    const rawReorderNeed = Math.max(
      0,
      targetStockLevel - (currentAvailableStock + pendingProcurementQty),
    );
    const recommendedReorderQty =
      rawReorderNeed > 0 ? Math.ceil(rawReorderNeed / 10) * 10 : 0;

    const suggestedPriority: StockoutPrediction['suggestedPriority'] =
      shortageSeverity === 'Critical'
        ? 'Immediate'
        : shortageSeverity === 'High'
          ? 'High'
          : shortageSeverity === 'Medium'
            ? 'Planned'
            : 'Monitor';

    const reason =
      currentAvailableStock <= 0
        ? `Out of active stock${expiredStockExcluded > 0 ? ` (${expiredStockExcluded} expired units excluded)` : ''}; immediate replenishment required against ${effectiveDailyDemand}/day demand.`
        : currentAvailableStock <= reorderPoint
          ? `On-hand stock (${currentAvailableStock.toLocaleString()} ${medicine.unit}, ${daysOfStockRemaining}d runway) has fallen below Reorder Point (${reorderPoint.toLocaleString()} ${medicine.unit}) with ${supplierLeadTimeDays}d supplier lead time.`
          : `Healthy buffer: ${daysOfStockRemaining} days remaining above ${reorderPoint.toLocaleString()} ${medicine.unit} reorder point.`;

    const assumptions = [
      `Available non-expired stock: ${currentAvailableStock.toLocaleString()} ${medicine.unit}${
        expiredStockExcluded > 0
          ? ` (${expiredStockExcluded.toLocaleString()} expired units excluded)`
          : ''
      }`,
      `Effective daily demand: ${effectiveDailyDemand} ${medicine.unit}/day (base ${demand.averageDailyConsumption} × seasonal factor ${demand.seasonalFactor.toFixed(2)})`,
      `Reorder Point: (${effectiveDailyDemand} × ${supplierLeadTimeDays}d lead time) + ${demand.safetyStock} safety stock = ${reorderPoint.toLocaleString()} ${medicine.unit}`,
      pendingProcurementQty > 0
        ? `Pending inbound POs: +${pendingProcurementQty.toLocaleString()} ${medicine.unit} (extends runway to ${effectiveDaysWithIncoming} days)`
        : 'No active inbound purchase orders in transit',
    ];

    const horizon = Math.max(7, settings.forecastHorizonDays);
    const poArrivalByOffset = new Map<number, number>();
    for (const po of pendingPOs) {
      const offset = Math.max(0, diffDays(po.expectedDeliveryDate, referenceDate));
      if (offset <= horizon) {
        poArrivalByOffset.set(
          offset,
          (poArrivalByOffset.get(offset) ?? 0) + po.quantityOrdered,
        );
      }
    }

    const projectedCurve: Array<{
      dayOffset: number;
      date: string;
      projectedStock: number;
    }> = [];
    let runningStock = currentAvailableStock;
    for (let d = 0; d <= horizon; d++) {
      if (d > 0) {
        runningStock = Math.max(0, runningStock - effectiveDailyDemand);
      }
      const arrival = poArrivalByOffset.get(d) ?? 0;
      runningStock += arrival;
      projectedCurve.push({
        dayOffset: d,
        date: toIsoDate(addDays(referenceDate, d)),
        projectedStock: Math.round(runningStock),
      });
    }

    predictions.push({
      key: `${demand.facilityId}::${demand.medicineId}`,
      facilityId: demand.facilityId,
      facilityName: facility.name,
      medicineId: demand.medicineId,
      medicineName: medicine.name,
      medicineCode: medicine.code,
      category: medicine.category,
      unit: medicine.unit,
      currentAvailableStock,
      expiredStockExcluded,
      averageDailyConsumption: demand.averageDailyConsumption,
      seasonalFactor: demand.seasonalFactor,
      effectiveDailyDemand,
      daysOfStockRemaining,
      predictedStockoutDate,
      reorderPoint,
      recommendedReorderQty,
      safetyStock: demand.safetyStock,
      minimumStockLevel: demand.minimumStockLevel,
      supplierLeadTimeDays,
      primarySupplierId,
      primarySupplierName: supplier?.name ?? 'Unassigned Supplier',
      pendingProcurementQty,
      effectiveDaysWithIncoming,
      shortageSeverity,
      stockStatus,
      suggestedPriority,
      reason,
      assumptions,
      projectedCurve,
    });
  }

  const severityRank: Record<RiskLevel, number> = {
    Critical: 0,
    High: 1,
    Medium: 2,
    Low: 3,
  };
  return predictions.sort((a, b) => {
    const rankDiff =
      severityRank[a.shortageSeverity] - severityRank[b.shortageSeverity];
    if (rankDiff !== 0) return rankDiff;
    return (a.daysOfStockRemaining ?? 9999) - (b.daysOfStockRemaining ?? 9999);
  });
}

export function computeExpiryAnalysis(
  db: SupplyChainDatabase,
  referenceDate: Date = new Date(),
): BatchExpiryAnalysis[] {
  const facilityMap = new Map<string, Facility>(
    db.facilities.map((f) => [f.id, f]),
  );
  const medicineMap = new Map<string, MedicineCatalogItem>(
    db.medicines.map((m) => [m.id, m]),
  );
  const demandMap = new Map<string, FacilityMedicineDemand>(
    db.demands.map((d) => [`${d.facilityId}::${d.medicineId}`, d]),
  );

  const groups = new Map<string, InventoryBatch[]>();
  for (const batch of db.batches) {
    const key = `${batch.facilityId}::${batch.medicineId}`;
    const list = groups.get(key) ?? [];
    list.push(batch);
    groups.set(key, list);
  }

  const results: BatchExpiryAnalysis[] = [];

  for (const [key, batchList] of groups.entries()) {
    const demand = demandMap.get(key);
    const effectiveDailyDemand = demand
      ? demand.averageDailyConsumption * demand.seasonalFactor
      : 0;

    const sorted = [...batchList].sort((a, b) =>
      a.expiryDate.localeCompare(b.expiryDate),
    );

    let cumulativeDaysConsumed = 0;
    let activeFefoRank = 0;

    for (const batch of sorted) {
      const facility = facilityMap.get(batch.facilityId);
      const medicine = medicineMap.get(batch.medicineId);
      if (!facility || !medicine) continue;

      const daysUntilExpiry = diffDays(batch.expiryDate, referenceDate);

      if (daysUntilExpiry <= 0) {
        results.push({
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          medicineId: batch.medicineId,
          medicineName: medicine.name,
          medicineCode: medicine.code,
          facilityId: batch.facilityId,
          facilityName: facility.name,
          quantityAvailable: batch.quantityAvailable,
          unit: batch.unit,
          manufacturingDate: batch.manufacturingDate,
          expiryDate: batch.expiryDate,
          daysUntilExpiry,
          storageCondition: batch.storageCondition,
          coldChainCompliant: batch.coldChainCompliant,
          fefoRank: 0,
          expectedConsumptionBeforeExpiry: 0,
          estimatedUnusedQty: batch.quantityAvailable,
          estimatedWastageValueUsd: Number(
            (batch.quantityAvailable * medicine.unitCostUsd).toFixed(2),
          ),
          expiryStatus: 'Confirmed Expired',
          recommendedAction: 'Quarantine & Dispose per Policy',
          redistributionEligible: false,
          explanation: `Batch expired ${Math.abs(daysUntilExpiry)} day(s) ago on ${batch.expiryDate}. Quarantine and exclude from active dispensing.`,
        });
        continue;
      }

      activeFefoRank += 1;

      const availableConsumptionDays = Math.max(
        0,
        daysUntilExpiry - cumulativeDaysConsumed,
      );
      const maxConsumableBeforeExpiry = Math.floor(
        availableConsumptionDays * effectiveDailyDemand,
      );
      const expectedConsumptionBeforeExpiry = Math.min(
        batch.quantityAvailable,
        maxConsumableBeforeExpiry,
      );
      const estimatedUnusedQty = Math.max(
        0,
        batch.quantityAvailable - expectedConsumptionBeforeExpiry,
      );

      if (effectiveDailyDemand > 0) {
        cumulativeDaysConsumed +=
          expectedConsumptionBeforeExpiry / effectiveDailyDemand;
      }

      let expiryStatus: ExpiryStatus = 'Nominal';
      let recommendedAction = 'Dispense per standard FEFO queue';
      if (estimatedUnusedQty > 0 && daysUntilExpiry <= 30) {
        expiryStatus = 'Critical Expiry Risk';
        recommendedAction = 'Urgent Inter-Facility Transfer / FEFO Priority #1';
      } else if (estimatedUnusedQty > 0) {
        expiryStatus = 'Projected Expiry Risk';
        recommendedAction = 'Schedule Redistribution Before Expiry';
      } else if (daysUntilExpiry <= db.settings.expiryWarningDays) {
        expiryStatus = 'Expiring Soon (Will Consume)';
        recommendedAction = 'Prioritize FEFO Dispensing (Full Consumption Expected)';
      }

      const redistributionEligible =
        estimatedUnusedQty > 0 && daysUntilExpiry >= 14 && batch.coldChainCompliant;

      let explanation = '';
      if (estimatedUnusedQty > 0) {
        explanation = `Under FEFO priority #${activeFefoRank}, only ${expectedConsumptionBeforeExpiry.toLocaleString()} of ${batch.quantityAvailable.toLocaleString()} ${batch.unit} can be consumed before ${batch.expiryDate} at ${effectiveDailyDemand.toFixed(1)}/day. Projected ${estimatedUnusedQty.toLocaleString()} ${batch.unit} unused.`;
      } else if (daysUntilExpiry <= db.settings.expiryWarningDays) {
        explanation = `Expires in ${daysUntilExpiry} days (${batch.expiryDate}), but FEFO consumption (${effectiveDailyDemand.toFixed(1)}/day) is projected to deplete all ${batch.quantityAvailable.toLocaleString()} ${batch.unit} in time.`;
      } else {
        explanation = `FEFO #${activeFefoRank}: ${daysUntilExpiry} days remaining until ${batch.expiryDate}; expected to be fully consumed before expiry.`;
      }

      results.push({
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        medicineId: batch.medicineId,
        medicineName: medicine.name,
        medicineCode: medicine.code,
        facilityId: batch.facilityId,
        facilityName: facility.name,
        quantityAvailable: batch.quantityAvailable,
        unit: batch.unit,
        manufacturingDate: batch.manufacturingDate,
        expiryDate: batch.expiryDate,
        daysUntilExpiry,
        storageCondition: batch.storageCondition,
        coldChainCompliant: batch.coldChainCompliant,
        fefoRank: activeFefoRank,
        expectedConsumptionBeforeExpiry,
        estimatedUnusedQty,
        estimatedWastageValueUsd: Number(
          (estimatedUnusedQty * medicine.unitCostUsd).toFixed(2),
        ),
        expiryStatus,
        recommendedAction,
        redistributionEligible,
        explanation,
      });
    }
  }

  const order: Record<ExpiryStatus, number> = {
    'Confirmed Expired': 0,
    'Critical Expiry Risk': 1,
    'Projected Expiry Risk': 2,
    'Expiring Soon (Will Consume)': 3,
    Nominal: 4,
  };
  return results.sort((a, b) => {
    const diff = order[a.expiryStatus] - order[b.expiryStatus];
    if (diff !== 0) return diff;
    return a.daysUntilExpiry - b.daysUntilExpiry;
  });
}

export function computeRedistributionRecommendations(
  db: SupplyChainDatabase,
  referenceDate: Date = new Date(),
): RedistributionRecommendation[] {
  const predictions = computeStockoutPredictions(db, referenceDate);
  const expiryAnalysis = computeExpiryAnalysis(db, referenceDate);
  const facilityMap = new Map<string, Facility>(
    db.facilities.map((f) => [f.id, f]),
  );
  const medicineMap = new Map<string, MedicineCatalogItem>(
    db.medicines.map((m) => [m.id, m]),
  );

  const activeTransferBatches = new Set(
    db.transfers
      .filter(
        (t) =>
          t.status === 'Pending Approval' ||
          t.status === 'Approved' ||
          t.status === 'In Transit',
      )
      .map((t) => `${t.donorFacilityId}::${t.recipientFacilityId}::${t.batchId}`),
  );

  const recipients = predictions.filter(
    (p) =>
      p.shortageSeverity === 'Critical' || p.shortageSeverity === 'High',
  );

  const recommendations: RedistributionRecommendation[] = [];

  for (const recipient of recipients) {
    const recipientFacility = facilityMap.get(recipient.facilityId);
    const medicine = medicineMap.get(recipient.medicineId);
    if (!recipientFacility || !medicine) continue;

    const targetRecipientQty = Math.ceil(
      recipient.effectiveDailyDemand * 21 + recipient.safetyStock,
    );
    let remainingRecipientNeed = Math.max(
      0,
      targetRecipientQty -
        recipient.currentAvailableStock -
        recipient.pendingProcurementQty,
    );

    if (remainingRecipientNeed <= 0) continue;

    const candidateDonors = predictions.filter(
      (p) =>
        p.medicineId === recipient.medicineId &&
        p.facilityId !== recipient.facilityId &&
        p.shortageSeverity === 'Low',
    );

    for (const donor of candidateDonors) {
      if (remainingRecipientNeed <= 0) break;

      const donorFacility = facilityMap.get(donor.facilityId);
      if (!donorFacility) continue;

      const donorRequiredReserve = Math.ceil(
        donor.safetyStock +
          donor.effectiveDailyDemand *
            (donor.supplierLeadTimeDays + 14) *
            db.settings.donorBufferMultiplier,
      );

      const safeSurplus = Math.max(
        0,
        donor.currentAvailableStock - donorRequiredReserve,
      );
      if (safeSurplus < 5) continue;

      const donorBatches = expiryAnalysis
        .filter(
          (b) =>
            b.facilityId === donor.facilityId &&
            b.medicineId === donor.medicineId &&
            b.daysUntilExpiry >= 14 &&
            b.quantityAvailable > 0 &&
            (!medicine.coldChainRequired || b.coldChainCompliant),
        )
        .sort((a, b) => {
          if (b.estimatedUnusedQty !== a.estimatedUnusedQty) {
            return b.estimatedUnusedQty - a.estimatedUnusedQty;
          }
          return a.daysUntilExpiry - b.daysUntilExpiry;
        });

      const distanceKm = Math.round(
        haversineKm(
          donorFacility.latitude,
          donorFacility.longitude,
          recipientFacility.latitude,
          recipientFacility.longitude,
        ),
      );
      const estimatedTransitHours = Math.max(
        2,
        Math.round(distanceKm / 55 + (medicine.coldChainRequired ? 2 : 1)),
      );

      let remainingDonorSurplus = safeSurplus;

      for (const batch of donorBatches) {
        if (remainingRecipientNeed <= 0 || remainingDonorSurplus <= 0) break;

        const dupKey = `${donor.facilityId}::${recipient.facilityId}::${batch.batchId}`;
        if (activeTransferBatches.has(dupKey)) continue;

        const suggestedQuantity = Math.min(
          remainingDonorSurplus,
          remainingRecipientNeed,
          batch.quantityAvailable,
        );
        if (suggestedQuantity < 5) continue;

        const shortageReductionDays =
          recipient.effectiveDailyDemand > 0
            ? Number(
                (suggestedQuantity / recipient.effectiveDailyDemand).toFixed(1),
              )
            : 0;

        const coldChainVerified =
          !medicine.coldChainRequired ||
          (batch.coldChainCompliant &&
            recipientFacility.coldChainCapacityLiters > 0);

        const expiryNote =
          batch.estimatedUnusedQty > 0
            ? `Prevents projected expiry wastage of ${Math.min(suggestedQuantity, batch.estimatedUnusedQty).toLocaleString()} ${medicine.unit} (expires ${batch.expiryDate}).`
            : `Batch expires ${batch.expiryDate} (${batch.daysUntilExpiry}d remaining, well above transit window).`;

        recommendations.push({
          recommendationId: `rec-tr-${donor.facilityId}-${recipient.facilityId}-${batch.batchId}`,
          donorFacilityId: donor.facilityId,
          donorFacilityName: donor.facilityName,
          recipientFacilityId: recipient.facilityId,
          recipientFacilityName: recipient.facilityName,
          medicineId: medicine.id,
          medicineName: medicine.name,
          medicineCode: medicine.code,
          batchId: batch.batchId,
          batchNumber: batch.batchNumber,
          unit: medicine.unit,
          suggestedQuantity,
          donorCurrentStock: donor.currentAvailableStock,
          donorRequiredReserve,
          donorPostTransferStock:
            donor.currentAvailableStock - suggestedQuantity,
          recipientCurrentStock: recipient.currentAvailableStock,
          recipientDaysRemaining: recipient.daysOfStockRemaining,
          shortageReductionDays,
          expiryDate: batch.expiryDate,
          daysUntilExpiry: batch.daysUntilExpiry,
          estimatedTransitHours,
          distanceKm,
          storageRequirement: medicine.storageRequirement,
          coldChainRequired: medicine.coldChainRequired,
          coldChainVerified,
          reason: `${recipient.facilityName} has ${
            recipient.daysOfStockRemaining ?? 0
          } days of ${medicine.name} remaining (${recipient.shortageSeverity} shortage). ${donor.facilityName} holds ${safeSurplus.toLocaleString()} ${medicine.unit} safe surplus above its ${donorRequiredReserve.toLocaleString()} ${medicine.unit} protected reserve. ${expiryNote}`,
        });

        remainingRecipientNeed -= suggestedQuantity;
        remainingDonorSurplus -= suggestedQuantity;
      }
    }
  }

  return recommendations.sort(
    (a, b) => b.shortageReductionDays - a.shortageReductionDays,
  );
}

export function computeProcurementRecommendations(
  db: SupplyChainDatabase,
  referenceDate: Date = new Date(),
): ProcurementRecommendation[] {
  const predictions = computeStockoutPredictions(db, referenceDate);
  const facilityMap = new Map<string, Facility>(
    db.facilities.map((f) => [f.id, f]),
  );
  const medicineMap = new Map<string, MedicineCatalogItem>(
    db.medicines.map((m) => [m.id, m]),
  );

  const inboundTransferMap = new Map<string, number>();
  for (const t of db.transfers) {
    if (t.status === 'Approved' || t.status === 'In Transit') {
      const k = `${t.recipientFacilityId}::${t.medicineId}`;
      inboundTransferMap.set(k, (inboundTransferMap.get(k) ?? 0) + t.quantity);
    }
  }

  const recommendations: ProcurementRecommendation[] = [];

  for (const pred of predictions) {
    const medicine = medicineMap.get(pred.medicineId);
    const facility = facilityMap.get(pred.facilityId);
    if (!medicine || !facility) continue;

    const inboundRedistributionQty = inboundTransferMap.get(pred.key) ?? 0;
    const effectivePosition =
      pred.currentAvailableStock +
      pred.pendingProcurementQty +
      inboundRedistributionQty;

    if (effectivePosition > pred.reorderPoint) {
      continue;
    }

    const targetLevel = Math.ceil(
      pred.effectiveDailyDemand * (pred.supplierLeadTimeDays + 30) +
        pred.safetyStock,
    );
    const recommendedOrderQty = Math.max(
      0,
      Math.ceil((targetLevel - effectivePosition) / 10) * 10,
    );

    if (recommendedOrderQty <= 0) continue;

    let priority: 'Urgent' | 'High' | 'Standard' = 'Standard';
    if (
      pred.shortageSeverity === 'Critical' ||
      pred.currentAvailableStock <= pred.safetyStock
    ) {
      priority = 'Urgent';
    } else if (pred.shortageSeverity === 'High') {
      priority = 'High';
    }

    const daysUntilReorderPoint =
      pred.effectiveDailyDemand > 0
        ? Math.max(
            0,
            Math.floor(
              (effectivePosition - pred.reorderPoint) / pred.effectiveDailyDemand,
            ),
          )
        : 0;
    const suggestedReorderDate = toIsoDate(
      addDays(referenceDate, daysUntilReorderPoint),
    );

    const estimatedDeliveryDate = toIsoDate(
      addDays(referenceDate, pred.supplierLeadTimeDays),
    );
    const estimatedCostUsd = Number(
      (recommendedOrderQty * medicine.unitCostUsd).toFixed(2),
    );
    const withinBudget = estimatedCostUsd <= facility.monthlyBudgetUsd;

    const explanation = `Effective stock position (${pred.currentAvailableStock.toLocaleString()} on-hand + ${pred.pendingProcurementQty.toLocaleString()} pending PO + ${inboundRedistributionQty.toLocaleString()} inbound transfer = ${effectivePosition.toLocaleString()} ${pred.unit}) is below Reorder Point (${pred.reorderPoint.toLocaleString()} ${pred.unit}). Ordering ${recommendedOrderQty.toLocaleString()} ${pred.unit} restores a 30-day cycle buffer plus ${pred.safetyStock.toLocaleString()} safety stock.`;

    recommendations.push({
      recommendationId: `rec-po-${pred.facilityId}-${pred.medicineId}`,
      facilityId: pred.facilityId,
      facilityName: pred.facilityName,
      medicineId: pred.medicineId,
      medicineName: pred.medicineName,
      medicineCode: pred.medicineCode,
      unit: pred.unit,
      currentAvailableStock: pred.currentAvailableStock,
      pendingProcurementQty: pred.pendingProcurementQty,
      inboundRedistributionQty,
      reorderPoint: pred.reorderPoint,
      safetyStock: pred.safetyStock,
      effectiveDailyDemand: pred.effectiveDailyDemand,
      recommendedOrderQty,
      suggestedReorderDate,
      supplierId: pred.primarySupplierId,
      supplierName: pred.primarySupplierName,
      supplierLeadTimeDays: pred.supplierLeadTimeDays,
      estimatedDeliveryDate,
      unitCostUsd: medicine.unitCostUsd,
      estimatedCostUsd,
      facilityMonthlyBudgetUsd: facility.monthlyBudgetUsd,
      withinBudget,
      priority,
      explanation,
    });
  }

  const pRank = { Urgent: 0, High: 1, Standard: 2 };
  return recommendations.sort((a, b) => pRank[a.priority] - pRank[b.priority]);
}

export function computeAlerts(
  db: SupplyChainDatabase,
  referenceDate: Date = new Date(),
): AlertRecord[] {
  const preds = computeStockoutPredictions(db, referenceDate);
  const exp = computeExpiryAnalysis(db, referenceDate);
  const nowIso = referenceDate.toISOString();
  const alerts: AlertRecord[] = [];

  for (const p of preds) {
    if (p.shortageSeverity === 'Critical' || p.shortageSeverity === 'High') {
      alerts.push({
        id: `al-st-${p.facilityId}-${p.medicineId}`,
        alertType: 'Stockout',
        severity: p.shortageSeverity,
        facilityId: p.facilityId,
        facilityName: p.facilityName,
        medicineId: p.medicineId,
        medicineName: p.medicineName,
        title: `${p.shortageSeverity} Stockout Risk: ${p.medicineName}`,
        message: `${p.facilityName} has ${p.currentAvailableStock.toLocaleString()} ${p.unit} (${p.daysOfStockRemaining ?? 0}d left). Reorder point is ${p.reorderPoint.toLocaleString()}.`,
        createdAt: nowIso,
      });
    }
  }

  for (const e of exp) {
    if (
      e.expiryStatus === 'Confirmed Expired' ||
      e.expiryStatus === 'Critical Expiry Risk' ||
      e.expiryStatus === 'Projected Expiry Risk'
    ) {
      alerts.push({
        id: `al-exp-${e.batchId}`,
        alertType: 'Expiry',
        severity:
          e.expiryStatus === 'Confirmed Expired' ||
          e.expiryStatus === 'Critical Expiry Risk'
            ? 'Critical'
            : 'High',
        facilityId: e.facilityId,
        facilityName: e.facilityName,
        medicineId: e.medicineId,
        medicineName: e.medicineName,
        title: `${e.expiryStatus}: Batch ${e.batchNumber}`,
        message: `${e.estimatedUnusedQty.toLocaleString()} ${e.unit} of ${e.medicineName} at ${e.facilityName} ($${e.estimatedWastageValueUsd.toLocaleString()} exposure).`,
        createdAt: nowIso,
      });
    }
  }

  return alerts;
}
