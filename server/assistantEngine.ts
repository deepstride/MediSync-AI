import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  computeAlerts,
  computeExpiryAnalysis,
  computeProcurementRecommendations,
  computeRedistributionRecommendations,
  computeStockoutPredictions,
} from '../src/engine/calculations.ts';
import type {
  AssistantQueryResponse,
  Facility,
  MedicineCatalogItem,
  SupplyChainDatabase,
} from '../src/types/supply.ts';

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  return key.length > 0 && key !== 'MY_GEMINI_API_KEY';
}

type DetectedIntent =
  | 'out_of_scope_clinical'
  | 'out_of_scope_general'
  | 'risk_explanation'
  | 'redistribution_match'
  | 'expiry_wastage'
  | 'excess_surplus'
  | 'procurement_plan'
  | 'stockout_risks'
  | 'overall_summary';

function detectIntent(qLower: string): DetectedIntent {
  // Healthcare safety boundary check first
  const clinicalPatterns = [
    'diagnos',
    'prescrib',
    'dosage for',
    'dose for',
    'patient symptom',
    'should a patient',
    'what medicine should i take',
    'treat my',
    'clinical treatment',
  ];
  if (clinicalPatterns.some((p) => qLower.includes(p))) {
    return 'out_of_scope_clinical';
  }

  // Intent matching with synonym coverage
  if (
    qLower.includes('why ') ||
    qLower.includes('marked high risk') ||
    qLower.includes('marked critical') ||
    qLower.includes('explain why') ||
    qLower.includes('reason for')
  ) {
    return 'risk_explanation';
  }

  if (
    qLower.includes('redistribut') ||
    qLower.includes('transfer') ||
    qLower.includes('which facility can supply') ||
    qLower.includes('supply ') && qLower.includes(' to ') ||
    qLower.includes('donor')
  ) {
    return 'redistribution_match';
  }

  if (
    qLower.includes('expir') ||
    qLower.includes('wastage') ||
    qLower.includes('waste') ||
    qLower.includes('financial value') ||
    qLower.includes('financial loss') ||
    qLower.includes('shelf life')
  ) {
    return 'expiry_wastage';
  }

  if (
    qLower.includes('excess') ||
    qLower.includes('surplus') ||
    qLower.includes('overstock')
  ) {
    return 'excess_surplus';
  }

  if (
    qLower.includes('reorder') ||
    qLower.includes('procure') ||
    qLower.includes('purchase') ||
    qLower.includes('how much') && qLower.includes('order')
  ) {
    return 'procurement_plan';
  }

  if (
    qLower.includes('stockout') ||
    qLower.includes('running low') ||
    qLower.includes('run out') ||
    qLower.includes('urgent replenishment') ||
    qLower.includes('shortage') ||
    qLower.includes('critical risk') ||
    qLower.includes('high risk') ||
    qLower.includes('top five') ||
    qLower.includes('top 5') ||
    qLower.includes('immediate attention')
  ) {
    return 'stockout_risks';
  }

  if (
    qLower.includes('summar') ||
    qLower.includes('overview') ||
    qLower.includes('overall') ||
    qLower.includes('situation') ||
    qLower.includes('status') ||
    qLower.includes('report')
  ) {
    return 'overall_summary';
  }

  // Check if the query mentions any known facility or medicine -> treat as supply summary/explanation
  return 'out_of_scope_general';
}

function matchFacilityFromText(
  qLower: string,
  facilities: Facility[],
): Facility | null {
  for (const f of facilities) {
    const tokens = f.name.toLowerCase().split(/\s+/);
    if (
      qLower.includes(f.name.toLowerCase()) ||
      qLower.includes(f.code.toLowerCase()) ||
      (tokens[0] && tokens[0].length > 3 && qLower.includes(tokens[0]))
    ) {
      return f;
    }
  }
  return null;
}

function matchMedicineFromText(
  qLower: string,
  medicines: MedicineCatalogItem[],
): MedicineCatalogItem | null {
  for (const m of medicines) {
    if (
      qLower.includes(m.name.toLowerCase()) ||
      qLower.includes(m.genericName.toLowerCase()) ||
      qLower.includes(m.code.toLowerCase())
    ) {
      return m;
    }
  }
  return null;
}

const SAFETY_NOTICE =
  'MediSync AI provides supply-chain, inventory, and procurement intelligence only — never clinical diagnosis, prescribing, or patient-specific medical advice.';

export async function runSupplyAssistantQuery(
  question: string,
  db: SupplyChainDatabase,
  scopeFacilityId?: string,
): Promise<AssistantQueryResponse> {
  const now = new Date();
  const nowIso = now.toISOString();
  const qLower = question.trim().toLowerCase();

  const mentionedFacility = matchFacilityFromText(qLower, db.facilities);
  const mentionedMedicine = matchMedicineFromText(qLower, db.medicines);
  let intent = detectIntent(qLower);

  // If general words matched nothing specific, but a medicine or facility was named, treat as risk_explanation/summary
  if (intent === 'out_of_scope_general' && (mentionedFacility || mentionedMedicine)) {
    intent = 'risk_explanation';
  }

  // Check for supply keywords if still out_of_scope_general
  const supplyKeywords = [
    'medicine',
    'drug',
    'inventory',
    'stock',
    'batch',
    'facility',
    'facilities',
    'hospital',
    'clinic',
    'supplier',
    'alert',
  ];
  if (
    intent === 'out_of_scope_general' &&
    supplyKeywords.some((kw) => qLower.includes(kw))
  ) {
    intent = 'overall_summary';
  }

  if (intent === 'out_of_scope_clinical') {
    return {
      intent: 'out_of_scope_clinical',
      headline: 'Outside Scope — Clinical & Patient Guidance Restricted',
      summary:
        'MediSync AI is strictly a pharmacy inventory and supply-chain intelligence platform. It cannot diagnose patients, prescribe medications, or recommend clinical dosages. Consult a licensed clinician for patient care decisions.',
      keyFindings: [],
      recommendedActions: [
        'Ask about medicine stock levels, stockout predictions, expiry risk, inter-facility redistribution, or procurement planning.',
      ],
      dataRecordsUsed: [],
      uncertaintyOrMissingData: null,
      safetyNotice: SAFETY_NOTICE,
      engineMode: 'deterministic-fallback',
      generatedAt: nowIso,
    };
  }

  if (intent === 'out_of_scope_general') {
    return {
      intent: 'out_of_scope_general',
      headline: 'Query Outside MediSync Supply-Chain Scope',
      summary:
        'This question does not reference medicine inventory, stockout predictions, batch expiry, facility redistribution, or procurement planning. Please ask an operational supply-chain question using your tracked medicines or facilities.',
      keyFindings: [
        {
          label: 'Supported Topics',
          value: '5 Core Modules',
          detail: 'Stockout detection, FEFO expiry & wastage, redistribution, procurement planning, and inventory alerts.',
        },
      ],
      recommendedActions: [
        'Try asking: "Which medicines are at critical stockout risk?" or "What is the estimated financial value of potential wastage?"',
      ],
      dataRecordsUsed: [],
      uncertaintyOrMissingData: null,
      safetyNotice: SAFETY_NOTICE,
      engineMode: 'deterministic-fallback',
      generatedAt: nowIso,
    };
  }

  // Run deterministic engines against live SQLite database
  const allPredictions = computeStockoutPredictions(db, now);
  const allExpiries = computeExpiryAnalysis(db, now);
  const allRedistributions = computeRedistributionRecommendations(db, now);
  const allProcurements = computeProcurementRecommendations(db, now);
  const allAlerts = computeAlerts(db, now);

  const effectiveFacilityId =
    mentionedFacility?.id ??
    (scopeFacilityId && scopeFacilityId !== 'all' ? scopeFacilityId : undefined);

  const preds = effectiveFacilityId
    ? allPredictions.filter((p) => p.facilityId === effectiveFacilityId)
    : allPredictions;
  const medFilteredPreds = mentionedMedicine
    ? preds.filter((p) => p.medicineId === mentionedMedicine.id)
    : preds;

  const expiries = effectiveFacilityId
    ? allExpiries.filter((e) => e.facilityId === effectiveFacilityId)
    : allExpiries;
  const medFilteredExpiries = mentionedMedicine
    ? expiries.filter((e) => e.medicineId === mentionedMedicine.id)
    : expiries;

  const procurements = effectiveFacilityId
    ? allProcurements.filter((pr) => pr.facilityId === effectiveFacilityId)
    : allProcurements;

  const rawRedists = mentionedMedicine
    ? allRedistributions.filter((r) => r.medicineId === mentionedMedicine.id)
    : allRedistributions;
  const redists = effectiveFacilityId
    ? rawRedists.filter(
        (r) =>
          r.recipientFacilityId === effectiveFacilityId ||
          r.donorFacilityId === effectiveFacilityId,
      )
    : rawRedists;

  // Build deterministic baseline payload tailored to the identified intent
  let headline = 'MediSync Supply-Chain Intelligence Summary';
  let summary = '';
  let keyFindings: Array<{ label: string; value: string; detail: string }> = [];
  let recommendedActions: string[] = [];
  let dataRecordsUsed: string[] = [];
  let uncertaintyOrMissingData: string | null = null;
  let structuredRetrievalPayload: Record<string, unknown> = {};

  if (intent === 'stockout_risks') {
    const topRisks = medFilteredPreds
      .filter((p) => p.shortageSeverity === 'Critical' || p.shortageSeverity === 'High')
      .slice(0, 5);
    const critCount = medFilteredPreds.filter((p) => p.shortageSeverity === 'Critical').length;
    const highCount = medFilteredPreds.filter((p) => p.shortageSeverity === 'High').length;

    headline = `Top ${topRisks.length} Medicines Requiring Immediate Stockout Attention`;
    summary =
      topRisks.length === 0
        ? 'No critical or high stockout risks were detected in the selected scope.'
        : `Detected ${critCount} Critical and ${highCount} High stockout risk pairs across ${
            mentionedFacility ? mentionedFacility.name : 'the network'
          }. The most urgent shortage is ${topRisks[0].medicineName} at ${
            topRisks[0].facilityName
          } (${topRisks[0].currentAvailableStock} ${topRisks[0].unit}, ${
            topRisks[0].daysOfStockRemaining ?? 0
          } days remaining).`;

    keyFindings = topRisks.map((p) => ({
      label: `${p.medicineName} · ${p.facilityName}`,
      value: `${p.daysOfStockRemaining ?? 0}d left (${p.shortageSeverity})`,
      detail: `Available: ${p.currentAvailableStock} ${p.unit} · Demand: ${p.effectiveDailyDemand}/d · ROP: ${p.reorderPoint} · Rec Order: ${p.recommendedReorderQty} ${p.unit}`,
    }));

    recommendedActions = topRisks.slice(0, 3).map((p) => {
      const hasTransfer = allRedistributions.find(
        (r) => r.recipientFacilityId === p.facilityId && r.medicineId === p.medicineId,
      );
      return hasTransfer
        ? `Transfer ${hasTransfer.suggestedQuantity} ${hasTransfer.unit} of ${p.medicineName} from ${hasTransfer.donorFacilityName} to ${p.facilityName} (+${hasTransfer.shortageReductionDays}d runway).`
        : `Generate purchase order for ${p.recommendedReorderQty} ${p.unit} of ${p.medicineName} for ${p.facilityName} (${p.primarySupplierName}, ${p.supplierLeadTimeDays}d lead).`;
    });

    dataRecordsUsed = topRisks.map((p) => `${p.facilityName} / ${p.medicineCode}`);
    uncertaintyOrMissingData =
      'Forecasts assume steady daily demand adjusted by seasonal multipliers and exclude confirmed expired lots.';
    structuredRetrievalPayload = { topRisks, critCount, highCount };
  } else if (intent === 'excess_surplus') {
    const surplusPairs = allPredictions
      .filter((p) => {
        const reserve = Math.ceil(
          p.safetyStock +
            p.effectiveDailyDemand *
              (p.supplierLeadTimeDays + 14) *
              db.settings.donorBufferMultiplier,
        );
        return p.currentAvailableStock > reserve && (!mentionedMedicine || p.medicineId === mentionedMedicine.id);
      })
      .map((p) => {
        const reserve = Math.ceil(
          p.safetyStock +
            p.effectiveDailyDemand *
              (p.supplierLeadTimeDays + 14) *
              db.settings.donorBufferMultiplier,
        );
        return { pred: p, reserve, surplus: p.currentAvailableStock - reserve };
      })
      .sort((a, b) => b.surplus - a.surplus);

    headline = `Facilities Holding Safe Transferable Surplus (${surplusPairs.length} pairs)`;
    summary =
      surplusPairs.length === 0
        ? 'No facilities currently exceed their protected donor safety reserve.'
        : `${surplusPairs.length} facility-medicine pairs hold stock above their protected safety reserve (${db.settings.donorBufferMultiplier}× lead-time + 14d buffer). Top surplus: ${surplusPairs[0].pred.facilityName} holds ${surplusPairs[0].surplus.toLocaleString()} transferable ${surplusPairs[0].pred.unit} of ${surplusPairs[0].pred.medicineName}.`;

    keyFindings = surplusPairs.slice(0, 6).map(({ pred, reserve, surplus }) => ({
      label: `${pred.facilityName} · ${pred.medicineName}`,
      value: `+${surplus.toLocaleString()} ${pred.unit} surplus`,
      detail: `On-hand: ${pred.currentAvailableStock.toLocaleString()} · Protected reserve: ${reserve.toLocaleString()} · Runway: ${pred.daysOfStockRemaining ?? 0}d`,
    }));

    recommendedActions = redists.slice(0, 3).map(
      (r) =>
        `Authorize transfer of ${r.suggestedQuantity} ${r.unit} of ${r.medicineName} from ${r.donorFacilityName} to ${r.recipientFacilityName}.`,
    );
    dataRecordsUsed = surplusPairs.slice(0, 6).map((s) => `${s.pred.facilityName} / ${s.pred.medicineCode}`);
    structuredRetrievalPayload = { surplusCount: surplusPairs.length, topSurplus: keyFindings };
  } else if (intent === 'expiry_wastage') {
    const within30 = medFilteredExpiries.filter(
      (e) => e.daysUntilExpiry <= 30 && e.daysUntilExpiry > 0,
    );
    const atRisk = medFilteredExpiries.filter((e) => e.estimatedUnusedQty > 0);
    const totalWastageUsd = atRisk.reduce((s, e) => s + e.estimatedWastageValueUsd, 0);
    const expiredCount = atRisk.filter((e) => e.expiryStatus === 'Confirmed Expired').length;

    headline = 'FEFO Batch Expiry & Projected Wastage Valuation';
    summary = `${atRisk.length} batch(es) carry confirmed or projected wastage exposure totaling $${totalWastageUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} (${expiredCount} confirmed expired, ${within30.length} active batch(es) expiring within 30 days). Note that batches projected to be fully consumed under FEFO before expiration are not counted as waste.`;

    keyFindings = atRisk.slice(0, 6).map((e) => ({
      label: `Batch ${e.batchNumber} · ${e.medicineName} (${e.facilityName})`,
      value: `${e.estimatedUnusedQty.toLocaleString()} ${e.unit} · $${e.estimatedWastageValueUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      detail: `${e.expiryStatus} (${e.expiryDate}, ${e.daysUntilExpiry}d) · ${e.recommendedAction}`,
    }));

    recommendedActions = [
      ...atRisk
        .filter((e) => e.redistributionEligible)
        .slice(0, 2)
        .map(
          (e) =>
            `Redistribute up to ${e.estimatedUnusedQty} ${e.unit} from Batch ${e.batchNumber} (${e.facilityName}) before ${e.expiryDate}.`,
        ),
      ...atRisk
        .filter((e) => e.expiryStatus === 'Confirmed Expired')
        .slice(0, 2)
        .map(
          (e) =>
            `Quarantine confirmed expired Batch ${e.batchNumber} (${e.quantityAvailable} ${e.unit}) at ${e.facilityName}.`,
        ),
    ];

    dataRecordsUsed = atRisk.map((e) => `Batch ${e.batchNumber} (${e.facilityName})`);
    structuredRetrievalPayload = {
      atRiskBatchCount: atRisk.length,
      within30DaysCount: within30.length,
      totalEstimatedWastageUsd: Number(totalWastageUsd.toFixed(2)),
      batches: keyFindings,
    };
  } else if (intent === 'redistribution_match') {
    headline = `Eligible Inter-Facility Redistribution Matches (${redists.length})`;
    summary =
      redists.length === 0
        ? `No compatible, non-expired donor batches can safely supply ${
            mentionedMedicine?.name ?? 'the requested medicine'
          } without breaching donor safety reserves.`
        : `Identified ${redists.length} validated redistribution route(s) protecting donor safety buffers and verifying cold-chain & shelf-life compatibility. Top match: ${redists[0].donorFacilityName} can supply ${redists[0].suggestedQuantity} ${redists[0].unit} of ${redists[0].medicineName} (Batch ${redists[0].batchNumber}) to ${redists[0].recipientFacilityName}.`;

    keyFindings = redists.slice(0, 6).map((r) => ({
      label: `${r.donorFacilityName} → ${r.recipientFacilityName}`,
      value: `${r.suggestedQuantity.toLocaleString()} ${r.unit} of ${r.medicineName}`,
      detail: `Batch ${r.batchNumber} (Exp ${r.expiryDate}) · Relief: +${r.shortageReductionDays}d · Donor post-transfer: ${r.donorPostTransferStock} (min ${r.donorRequiredReserve})`,
    }));

    recommendedActions = redists.slice(0, 3).map(
      (r) =>
        `Submit & authorize ${r.suggestedQuantity} ${r.unit} transfer of ${r.medicineName} (${r.donorFacilityName} → ${r.recipientFacilityName}, ~${r.estimatedTransitHours}h transit).`,
    );
    dataRecordsUsed = redists.slice(0, 6).map((r) => `Batch ${r.batchNumber}`);
    structuredRetrievalPayload = { recommendations: keyFindings };
  } else if (intent === 'procurement_plan') {
    const totalCost = procurements.reduce((s, p) => s + p.estimatedCostUsd, 0);
    headline = `Procurement Recommendations (${procurements.length} order(s) · $${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })})`;
    summary =
      procurements.length === 0
        ? `All monitored medicines${
            mentionedFacility ? ` at ${mentionedFacility.name}` : ''
          } are above reorder points when factoring in active POs and inbound transfers.`
        : `${procurements.length} medicine(s) require procurement${
            mentionedFacility ? ` at ${mentionedFacility.name}` : ''
          } with an estimated total spend of $${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}, calculated net of active purchase orders and approved inbound transfers.`;

    keyFindings = procurements.slice(0, 6).map((pr) => ({
      label: `${pr.medicineName} · ${pr.facilityName}`,
      value: `Order ${pr.recommendedOrderQty.toLocaleString()} ${pr.unit} ($${pr.estimatedCostUsd.toLocaleString()})`,
      detail: `On-hand: ${pr.currentAvailableStock} · ROP: ${pr.reorderPoint} · Supplier: ${pr.supplierName} (${pr.supplierLeadTimeDays}d lead, ETA ${pr.estimatedDeliveryDate})`,
    }));

    recommendedActions = procurements.slice(0, 3).map(
      (pr) =>
        `Add ${pr.recommendedOrderQty} ${pr.unit} of ${pr.medicineName} for ${pr.facilityName} to the Procurement Plan (suggested reorder date: ${pr.suggestedReorderDate}).`,
    );
    dataRecordsUsed = procurements.slice(0, 6).map((pr) => `${pr.facilityName} / ${pr.medicineCode}`);
    structuredRetrievalPayload = { totalCost, procurements: keyFindings };
  } else if (intent === 'risk_explanation') {
    const targetPred = medFilteredPreds[0];
    if (!targetPred) {
      return {
        intent,
        headline: 'No Matching Facility-Medicine Record Found',
        summary:
          'No demand or inventory record matched that specific medicine and facility combination in the database.',
        keyFindings: [],
        recommendedActions: ['Verify the facility and medicine names in Medicine Inventory.'],
        dataRecordsUsed: [],
        uncertaintyOrMissingData: 'Missing facility-medicine pairing in demand table.',
        safetyNotice: SAFETY_NOTICE,
        engineMode: 'deterministic-fallback',
        generatedAt: nowIso,
      };
    }

    headline = `Risk Diagnostic: ${targetPred.medicineName} at ${targetPred.facilityName}`;
    summary = `${targetPred.medicineName} (${targetPred.medicineCode}) at ${targetPred.facilityName} is classified as ${targetPred.shortageSeverity} risk (${targetPred.stockStatus}). ${targetPred.reason}`;
    keyFindings = [
      {
        label: 'Available Non-Expired Stock',
        value: `${targetPred.currentAvailableStock.toLocaleString()} ${targetPred.unit}`,
        detail:
          targetPred.expiredStockExcluded > 0
            ? `${targetPred.expiredStockExcluded} expired units excluded from active stock.`
            : 'All active batches within shelf life.',
      },
      {
        label: 'Effective Daily Consumption',
        value: `${targetPred.effectiveDailyDemand} ${targetPred.unit}/day`,
        detail: `Base ${targetPred.averageDailyConsumption}/day × seasonal multiplier ${targetPred.seasonalFactor.toFixed(2)}`,
      },
      {
        label: 'Days Remaining & Stockout Date',
        value: `${targetPred.daysOfStockRemaining ?? 0} days`,
        detail: `Predicted stockout date: ${targetPred.predictedStockoutDate ?? 'N/A'}`,
      },
      {
        label: 'Reorder Point vs. Safety Stock',
        value: `${targetPred.reorderPoint.toLocaleString()} / ${targetPred.safetyStock.toLocaleString()} ${targetPred.unit}`,
        detail: `Lead time: ${targetPred.supplierLeadTimeDays}d (${targetPred.primarySupplierName}) · Pending POs: ${targetPred.pendingProcurementQty}`,
      },
    ];
    recommendedActions = [
      targetPred.recommendedReorderQty > 0
        ? `Initiate procurement for ${targetPred.recommendedReorderQty.toLocaleString()} ${targetPred.unit} or check redistribution options.`
        : 'Continue routine FEFO monitoring.',
    ];
    dataRecordsUsed = [`${targetPred.facilityName} / ${targetPred.medicineCode}`];
    structuredRetrievalPayload = { targetPred };
  } else {
    // overall_summary
    const critCount = preds.filter((p) => p.shortageSeverity === 'Critical').length;
    const highCount = preds.filter((p) => p.shortageSeverity === 'High').length;
    const wastageUsd = expiries
      .filter((e) => e.estimatedUnusedQty > 0)
      .reduce((s, e) => s + e.estimatedWastageValueUsd, 0);
    const procTotal = procurements.reduce((s, p) => s + p.estimatedCostUsd, 0);

    headline = 'Overall Medicine Supply-Chain Situation Summary';
    summary = `Tracking ${db.medicines.length} medicines across ${db.facilities.length} healthcare facilities (${db.batches.length} active & quarantined batches). Currently ${critCount} pair(s) are at Critical stockout risk and ${highCount} are at High risk, with $${wastageUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} in expiry wastage exposure, ${redists.length} safe redistribution route(s), and ${procurements.length} recommended procurement order(s) totaling $${procTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`;

    keyFindings = [
      {
        label: 'Critical & High Stockout Alerts',
        value: `${critCount} Critical · ${highCount} High`,
        detail: `${allAlerts.length} total active supply alerts across network`,
      },
      {
        label: 'Expiry & Wastage Exposure',
        value: `$${wastageUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
        detail: `${expiries.filter((e) => e.estimatedUnusedQty > 0).length} batch(es) with projected unused or expired stock`,
      },
      {
        label: 'Redistribution & Procurement',
        value: `${redists.length} transfers · ${procurements.length} orders`,
        detail: `Recommended procurement value: $${procTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      },
    ];
    recommendedActions = [
      ...(redists[0]
        ? [
            `Approve urgent transfer of ${redists[0].suggestedQuantity} ${redists[0].unit} of ${redists[0].medicineName} to ${redists[0].recipientFacilityName}.`,
          ]
        : []),
      ...(procurements[0]
        ? [
            `Review ${procurements[0].priority} procurement for ${procurements[0].medicineName} at ${procurements[0].facilityName}.`,
          ]
        : []),
    ];
    dataRecordsUsed = [`${db.medicines.length} medicines`, `${db.facilities.length} facilities`, `${db.batches.length} batches`];
    structuredRetrievalPayload = { critCount, highCount, wastageUsd, procTotal };
  }

  // Try Gemini Structured Output when GEMINI_API_KEY is available, with deterministic fallback
  if (!isGeminiConfigured()) {
    return {
      intent,
      headline,
      summary,
      keyFindings,
      recommendedActions,
      dataRecordsUsed,
      uncertaintyOrMissingData:
        uncertaintyOrMissingData ??
        'Gemini API key not configured; response generated directly by MediSync deterministic intelligence engine.',
      safetyNotice: SAFETY_NOTICE,
      engineMode: 'deterministic-fallback',
      generatedAt: nowIso,
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `User Question: ${question}\n\nDetected Intent: ${intent}\n\nDeterministic Engine Facts (JSON):\n${JSON.stringify({
        headline,
        baselineSummary: summary,
        keyFindings,
        recommendedActions,
        dataRecordsUsed,
        structuredRetrievalPayload,
      })}`,
      config: {
        systemInstruction: `You are MediSync AI's supply-chain analyst.
Explain and summarize ONLY the verified deterministic engine facts provided.
NEVER invent quantities, dates, batch numbers, facilities, or financial values.
NEVER offer clinical diagnosis, prescribing, or patient medical treatment advice.
Return valid JSON matching the schema.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            summary: { type: Type.STRING },
            recommendedActions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            uncertaintyOrMissingData: { type: Type.STRING },
          },
          required: ['headline', 'summary', 'recommendedActions'],
        },
        abortSignal: controller.signal,
      },
    });
    clearTimeout(timer);

    const rawJson = (response.text ?? '').trim();
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as {
        headline?: string;
        summary?: string;
        recommendedActions?: string[];
        uncertaintyOrMissingData?: string;
      };
      return {
        intent,
        headline: parsed.headline || headline,
        summary: parsed.summary || summary,
        keyFindings,
        recommendedActions:
          Array.isArray(parsed.recommendedActions) && parsed.recommendedActions.length > 0
            ? parsed.recommendedActions
            : recommendedActions,
        dataRecordsUsed,
        uncertaintyOrMissingData:
          parsed.uncertaintyOrMissingData || uncertaintyOrMissingData,
        safetyNotice: SAFETY_NOTICE,
        engineMode: 'gemini-structured',
        model: 'gemini-4-hydrogen',
        generatedAt: nowIso,
      };
    }
  } catch {
    // Graceful deterministic fallback if Gemini API times out or errors
  }

  return {
    intent,
    headline,
    summary,
    keyFindings,
    recommendedActions,
    dataRecordsUsed,
    uncertaintyOrMissingData:
      uncertaintyOrMissingData ??
      'Returned deterministic calculation engine output (Gemini synthesis unavailable or timed out).',
    safetyNotice: SAFETY_NOTICE,
    engineMode: 'deterministic-fallback',
    generatedAt: nowIso,
  };
}
