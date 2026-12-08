import type { MedicineCatalogItem } from '../src/types/supply.ts';

export interface ExternalSyncResult {
  success: boolean;
  message: string;
  updatedMedicines: MedicineCatalogItem[];
  recordsChecked: number;
}

export async function syncOpenFdaNdc(
  medicines: MedicineCatalogItem[],
): Promise<ExternalSyncResult> {
  const updated = medicines.map((m) => ({ ...m }));
  let enrichedCount = 0;

  // Query official OpenFDA Drug NDC Directory for catalog items with NDC or generic name
  for (const med of updated) {
    try {
      const query = med.openFdaNdc
        ? `product_ndc:"${med.openFdaNdc.split('-').slice(0, 2).join('-')}"`
        : `generic_name:"${med.genericName}"`;
      const url = `https://api.fda.gov/drug/ndc.json?search=${encodeURIComponent(query)}&limit=1`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (resp.ok) {
        const json = (await resp.json()) as {
          results?: Array<{
            product_ndc?: string;
            labeler_name?: string;
            generic_name?: string;
          }>;
        };
        const hit = json.results?.[0];
        if (hit) {
          if (hit.labeler_name) med.manufacturer = hit.labeler_name;
          if (hit.product_ndc && !med.openFdaNdc) med.openFdaNdc = hit.product_ndc;
          enrichedCount += 1;
        }
      }
    } catch {
      // Individual lookup timeout/network error handled gracefully below
    }
  }

  if (enrichedCount === 0) {
    return {
      success: false,
      message:
        'OpenFDA API request timed out or returned no matching NDC records in this network environment.',
      updatedMedicines: medicines,
      recordsChecked: medicines.length,
    };
  }

  return {
    success: true,
    message: `Verified and synchronized ${enrichedCount} of ${medicines.length} catalog records against OpenFDA Drug NDC Directory.`,
    updatedMedicines: updated,
    recordsChecked: medicines.length,
  };
}

export async function syncRxNormCodes(
  medicines: MedicineCatalogItem[],
): Promise<ExternalSyncResult> {
  const updated = medicines.map((m) => ({ ...m }));
  let verifiedCount = 0;

  for (const med of updated) {
    try {
      const url = `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(med.genericName)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (resp.ok) {
        const json = (await resp.json()) as {
          idGroup?: { rxnormId?: string[] };
        };
        const cui = json.idGroup?.rxnormId?.[0];
        if (cui) {
          med.rxNormCui = cui;
          verifiedCount += 1;
        }
      }
    } catch {
      // Graceful fallback
    }
  }

  if (verifiedCount === 0) {
    return {
      success: false,
      message:
        'NIH RxNorm API did not return verified RxCUI matches or is unreachable from this sandbox.',
      updatedMedicines: medicines,
      recordsChecked: medicines.length,
    };
  }

  return {
    success: true,
    message: `Verified ${verifiedCount} of ${medicines.length} standardized RxCUI identifiers via NIH NLM RxNorm.`,
    updatedMedicines: updated,
    recordsChecked: medicines.length,
  };
}
