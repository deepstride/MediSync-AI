import type {
  InventoryBatch,
  MeasurementUnit,
  StorageRequirement,
  SupplyChainDatabase,
} from '../types/supply';

export interface ParsedTabularDataset {
  headers: string[];
  rows: Array<Record<string, string>>;
}

export interface BatchFieldMapping {
  medicineCodeOrName: string;
  facilityCodeOrName: string;
  batchNumber: string;
  quantityAvailable: string;
  expiryDate: string;
  manufacturingDate?: string;
  storageCondition?: string;
  supplierCodeOrName?: string;
}

export interface ValidationIssue {
  rowIndex: number;
  field: string;
  message: string;
}

export interface ValidatedBatchImport {
  validBatches: InventoryBatch[];
  issues: ValidationIssue[];
  duplicatesSkipped: number;
  totalRows: number;
}

// RFC-4180 compliant CSV parser handling quoted fields, commas, and CRLF/LF
export function parseCsvText(csvText: string): ParsedTabularDataset {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '').trim();
  if (!text) return { headers: [], rows: [] };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentField.trim());
        currentField = '';
      } else if (char === '\r' && next === '\n') {
        currentRow.push(currentField.trim());
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentField.trim());
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }

  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim()).filter(Boolean);
  const dataRows = rows.slice(1).filter((r) => r.some((cell) => cell !== ''));

  const mappedRows = dataRows.map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      record[h] = cells[idx] ?? '';
    });
    return record;
  });

  return { headers, rows: mappedRows };
}

export function parseJsonText(jsonText: string): ParsedTabularDataset {
  const parsed: unknown = JSON.parse(jsonText);
  const arrayData = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        'records' in parsed &&
        Array.isArray((parsed as { records: unknown }).records)
      ? (parsed as { records: unknown[] }).records
      : null;

  if (!arrayData) {
    throw new Error('JSON must be an array of objects or { "records": [...] }.');
  }

  const headerSet = new Set<string>();
  const normalizedRows: Array<Record<string, string>> = [];

  for (const item of arrayData) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const row: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      headerSet.add(k);
      row[k] = v === null || v === undefined ? '' : String(v).trim();
    }
    normalizedRows.push(row);
  }

  return { headers: Array.from(headerSet), rows: normalizedRows };
}

export function autoGuessBatchMapping(headers: string[]): BatchFieldMapping {
  const findHeader = (candidates: string[]) =>
    headers.find((h) =>
      candidates.some((c) => h.toLowerCase().replace(/[^a-z0-9]/g, '').includes(c)),
    ) ?? '';

  return {
    medicineCodeOrName: findHeader(['medicine', 'drug', 'medcode', 'medid', 'product']),
    facilityCodeOrName: findHeader(['facility', 'hospital', 'clinic', 'site']),
    batchNumber: findHeader(['batch', 'lot']),
    quantityAvailable: findHeader(['quantity', 'qty', 'stock', 'units', 'count']),
    expiryDate: findHeader(['expiry', 'expiration', 'expdate']),
    manufacturingDate: findHeader(['manufacturing', 'mfg', 'proddate']),
    storageCondition: findHeader(['storage', 'temp', 'coldchain']),
    supplierCodeOrName: findHeader(['supplier', 'vendor', 'distributor']),
  };
}

function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime());
}

export function validateMappedBatchRows(
  rows: Array<Record<string, string>>,
  mapping: BatchFieldMapping,
  db: SupplyChainDatabase,
  origin: 'CSV Import' | 'JSON Import',
): ValidatedBatchImport {
  const validBatches: InventoryBatch[] = [];
  const issues: ValidationIssue[] = [];
  let duplicatesSkipped = 0;

  const existingBatchKeys = new Set(
    db.batches.map(
      (b) => `${b.facilityId}::${b.medicineId}::${b.batchNumber.toUpperCase()}`,
    ),
  );
  const seenInUpload = new Set<string>();
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);

  rows.forEach((row, idx) => {
    const rowNum = idx + 1;
    const medRaw = (row[mapping.medicineCodeOrName] ?? '').trim();
    const facRaw = (row[mapping.facilityCodeOrName] ?? '').trim();
    const batchRaw = (row[mapping.batchNumber] ?? '').trim();
    const qtyRaw = (row[mapping.quantityAvailable] ?? '').trim();
    const expRaw = (row[mapping.expiryDate] ?? '').trim();

    if (!medRaw) {
      issues.push({ rowIndex: rowNum, field: 'medicine', message: 'Missing medicine identifier or name.' });
      return;
    }
    if (!facRaw) {
      issues.push({ rowIndex: rowNum, field: 'facility', message: 'Missing facility identifier or name.' });
      return;
    }
    if (!batchRaw) {
      issues.push({ rowIndex: rowNum, field: 'batchNumber', message: 'Missing batch / lot number.' });
      return;
    }

    const medicine = db.medicines.find(
      (m) =>
        m.id.toLowerCase() === medRaw.toLowerCase() ||
        m.code.toLowerCase() === medRaw.toLowerCase() ||
        m.name.toLowerCase() === medRaw.toLowerCase() ||
        m.genericName.toLowerCase() === medRaw.toLowerCase(),
    );
    if (!medicine) {
      issues.push({
        rowIndex: rowNum,
        field: 'medicine',
        message: `Unrecognized medicine "${medRaw}". Match catalog code or name.`,
      });
      return;
    }

    const facility = db.facilities.find(
      (f) =>
        f.id.toLowerCase() === facRaw.toLowerCase() ||
        f.code.toLowerCase() === facRaw.toLowerCase() ||
        f.name.toLowerCase() === facRaw.toLowerCase(),
    );
    if (!facility) {
      issues.push({
        rowIndex: rowNum,
        field: 'facility',
        message: `Unrecognized facility "${facRaw}".`,
      });
      return;
    }

    const qty = Number(qtyRaw);
    if (!Number.isFinite(qty) || qty < 0 || !Number.isInteger(qty)) {
      issues.push({
        rowIndex: rowNum,
        field: 'quantityAvailable',
        message: `Invalid quantity "${qtyRaw}" (must be a non-negative integer).`,
      });
      return;
    }

    if (!isValidIsoDate(expRaw)) {
      issues.push({
        rowIndex: rowNum,
        field: 'expiryDate',
        message: `Invalid expiry date "${expRaw}" (expected YYYY-MM-DD).`,
      });
      return;
    }

    const mfgRaw = mapping.manufacturingDate ? (row[mapping.manufacturingDate] ?? '').trim() : '';
    const manufacturingDate = mfgRaw && isValidIsoDate(mfgRaw) ? mfgRaw : todayIso;
    if (manufacturingDate > expRaw) {
      issues.push({
        rowIndex: rowNum,
        field: 'expiryDate',
        message: `Expiry date (${expRaw}) precedes manufacturing date (${manufacturingDate}).`,
      });
      return;
    }

    const dupKey = `${facility.id}::${medicine.id}::${batchRaw.toUpperCase()}`;
    if (existingBatchKeys.has(dupKey) || seenInUpload.has(dupKey)) {
      duplicatesSkipped += 1;
      issues.push({
        rowIndex: rowNum,
        field: 'batchNumber',
        message: `Duplicate batch "${batchRaw}" at ${facility.name} skipped.`,
      });
      return;
    }
    seenInUpload.add(dupKey);

    const supRaw = mapping.supplierCodeOrName ? (row[mapping.supplierCodeOrName] ?? '').trim() : '';
    const supplier =
      db.suppliers.find(
        (s) =>
          s.id.toLowerCase() === supRaw.toLowerCase() ||
          s.code.toLowerCase() === supRaw.toLowerCase() ||
          s.name.toLowerCase() === supRaw.toLowerCase(),
      ) ?? db.suppliers[0];

    const storageRaw = mapping.storageCondition ? (row[mapping.storageCondition] ?? '').trim() : '';
    let storageCondition: StorageRequirement = medicine.storageRequirement;
    if (storageRaw.toLowerCase().includes('cold') || storageRaw.includes('2-8')) {
      storageCondition = 'Cold-Chain (2-8°C)';
    } else if (storageRaw.toLowerCase().includes('frozen') || storageRaw.includes('-20')) {
      storageCondition = 'Frozen (-20°C)';
    } else if (storageRaw.toLowerCase().includes('room')) {
      storageCondition = 'Controlled Room (15-25°C)';
    }

    const unit: MeasurementUnit = medicine.unit;

    validBatches.push({
      id: `bat-imp-${Date.now()}-${rowNum}`,
      medicineId: medicine.id,
      facilityId: facility.id,
      batchNumber: batchRaw,
      quantityAvailable: qty,
      unit,
      manufacturingDate,
      expiryDate: expRaw,
      storageCondition,
      coldChainCompliant: !medicine.coldChainRequired || storageCondition === 'Cold-Chain (2-8°C)',
      supplierId: supplier.id,
      receivedDate: todayIso,
      dataOrigin: origin,
      sourceTimestamp: nowIso,
    });
  });

  return {
    validBatches,
    issues,
    duplicatesSkipped,
    totalRows: rows.length,
  };
}

export function buildCsvExport(headers: string[], rows: Array<Array<string | number>>): string {
  const escapeCell = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');
}
