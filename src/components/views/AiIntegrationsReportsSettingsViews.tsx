import {
  AlertCircle,
  BrainCircuit,
  Download,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  autoGuessBatchMapping,
  buildCsvExport,
  parseCsvText,
  parseJsonText,
  validateMappedBatchRows,
  type BatchFieldMapping,
  type ParsedTabularDataset,
} from '../../engine/csvParser';
import type {
  AssistantQueryResponse,
  BatchExpiryAnalysis,
  InventoryBatch,
  PlatformSettings,
  ProcurementRecommendation,
  RedistributionRecommendation,
  StockoutPrediction,
  SupplyChainDatabase,
} from '../../types/supply';
import { ErrorBanner, StatusLabel, severityToTone } from '../ui/StatusBadge';

const SAMPLE_CSV_TEMPLATE = `medicine,facility,batch_number,quantity,expiry_date,manufacturing_date,storage_condition,supplier
MED-INS-100,FAC-MGH-01,INS-2607-IMP1,180,${new Date(Date.now() + 210 * 86_400_000).toISOString().slice(0, 10)},${new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)},Cold-Chain (2-8°C),SUP-MRD
MED-NS-1000,FAC-SMC-05,NS-2607-IMP2,320,${new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10)},${new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10)},Controlled Room (15-25°C),SUP-VRT
UNKNOWN-DRUG,FAC-MGH-01,BAD-ROW-1,50,2026-12-31,2026-01-01,Room,SUP-VRT`;

interface AiExchange {
  id: string;
  question: string;
  response?: AssistantQueryResponse;
  error?: string;
}

export function AiInsightsView({
  aiConfigured,
  selectedFacilityId,
  facilities,
  onAskAi,
}: {
  aiConfigured: boolean;
  selectedFacilityId: string;
  facilities: SupplyChainDatabase['facilities'];
  onAskAi: (question: string, facilityId: string) => Promise<AssistantQueryResponse>;
}) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [exchanges, setExchanges] = useState<AiExchange[]>([]);

  const suggestedQuestions = [
    'Which medicines are at high risk of stockout?',
    'Which facilities have excess inventory?',
    'Which medicines are likely to expire within 30 days?',
    'How much medicine should Metro General Hospital reorder?',
    'Which facility can supply Insulin Glargine to Metro General Hospital?',
    'What is the estimated financial value of potential wastage?',
    'Show the top five medicines requiring immediate attention.',
    'Explain why Epinephrine at Harbor Community Clinic has been marked high risk.',
    'Generate a procurement recommendation for Sierra Foothills Clinic.',
    'Summarize the overall medicine supply situation.',
  ];

  const activeFacilityLabel =
    selectedFacilityId === 'all'
      ? 'All Network Facilities'
      : facilities.find((f) => f.id === selectedFacilityId)?.name ?? selectedFacilityId;

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setQuestion('');
    try {
      const res = await onAskAi(trimmed, selectedFacilityId);
      setExchanges((prev) => [
        {
          id: `ai-${Date.now()}`,
          question: trimmed,
          response: res,
        },
        ...prev,
      ]);
    } catch (err) {
      setExchanges((prev) => [
        {
          id: `ai-${Date.now()}`,
          question: trimmed,
          error: err instanceof Error ? err.message : 'Unable to reach assistant endpoint.',
        },
        ...prev,
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {!aiConfigured && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-semibold">Deterministic Intelligence Engine Active: </span>
            <span className="font-mono">GEMINI_API_KEY</span> is not configured, so the assistant runs using MediSync&apos;s deterministic backend intent &amp; calculation engine. Configure <span className="font-mono">GEMINI_API_KEY</span> in Settings &gt; Secrets to enable Gemini structured synthesis.
          </div>
        </div>
      )}

      {/* Query Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <BrainCircuit className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <span>AI Supply Intelligence Assistant</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Scope: {activeFacilityLabel} · Answers are computed from live SQLite inventory &amp; forecasts
            </p>
          </div>
          <StatusLabel
            label={aiConfigured ? 'Gemini Structured + Engine' : 'Deterministic Engine Active'}
            tone={aiConfigured ? 'healthy' : 'info'}
          />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about stockouts, excess inventory, 30-day expiry, wastage value, or procurement..."
            aria-label="Ask MediSync AI Assistant"
            className="flex-1 h-10 px-3.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
          />
          <button
            type="submit"
            disabled={loading || question.trim().length < 2}
            className="h-10 px-5 inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{loading ? 'Analyzing...' : 'Ask Assistant'}</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {suggestedQuestions.map((sq) => (
            <button
              key={sq}
              type="button"
              disabled={loading}
              onClick={() => submitQuestion(sq)}
              className="px-2.5 py-1.5 text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-md transition-colors text-left"
            >
              {sq}
            </button>
          ))}
        </div>
      </div>

      {/* Responses */}
      <div className="space-y-4">
        {exchanges.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            Ask any operational question above. Every answer queries the SQLite database and runs MediSync&apos;s stockout, expiry, redistribution, and procurement engines.
          </div>
        )}
        {exchanges.map((ex) => (
          <div key={ex.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <div className="text-[11px] font-mono text-slate-400">
                  Query: {ex.question}
                </div>
                {ex.response && (
                  <h3 className="font-display text-sm font-semibold text-slate-900 mt-1">
                    {ex.response.headline}
                  </h3>
                )}
              </div>
              {ex.response && (
                <div className="text-right text-[11px] font-mono text-slate-500 shrink-0">
                  <div>
                    Intent: {ex.response.intent} ·{' '}
                    {ex.response.engineMode === 'gemini-structured'
                      ? 'Gemini Structured'
                      : 'Deterministic Engine'}
                  </div>
                  <div>{new Date(ex.response.generatedAt).toLocaleTimeString()}</div>
                </div>
              )}
            </div>

            {ex.error ? (
              <ErrorBanner message={ex.error} />
            ) : ex.response ? (
              <div className="space-y-4 text-xs">
                <p className="text-slate-800 leading-relaxed">{ex.response.summary}</p>

                {ex.response.keyFindings.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {ex.response.keyFindings.map((kf, idx) => (
                      <div
                        key={`${kf.label}-${idx}`}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-slate-900">{kf.label}</span>
                          <span className="font-mono font-semibold text-teal-700 tabular-nums shrink-0">
                            {kf.value}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">{kf.detail}</div>
                      </div>
                    ))}
                  </div>
                )}

                {ex.response.recommendedActions.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-900">Recommended Operational Actions</div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {ex.response.recommendedActions.map((act, idx) => (
                        <li key={idx}>{act}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-col gap-1 text-[11px] text-slate-500">
                  {ex.response.dataRecordsUsed.length > 0 && (
                    <div>
                      <span className="font-semibold text-slate-700">Records analyzed: </span>
                      {ex.response.dataRecordsUsed.join(' · ')}
                    </div>
                  )}
                  {ex.response.uncertaintyOrMissingData && (
                    <div>
                      <span className="font-semibold text-slate-700">Assumptions / Notes: </span>
                      {ex.response.uncertaintyOrMissingData}
                    </div>
                  )}
                  <div className="inline-flex items-center gap-1.5 text-slate-500 pt-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>{ex.response.safetyNotice}</span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

export function IntegrationsView({
  db,
  onSyncIntegration,
  onCommitImport,
}: {
  db: SupplyChainDatabase;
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
}) {
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [credModalId, setCredModalId] = useState<string | null>(null);
  const [credInputs, setCredInputs] = useState<Record<string, string>>({});

  // Import state
  const [fileName, setFileName] = useState<string>('');
  const [fileFormat, setFileFormat] = useState<'CSV' | 'JSON'>('CSV');
  const [parsedDataset, setParsedDataset] = useState<ParsedTabularDataset | null>(null);
  const [mapping, setMapping] = useState<BatchFieldMapping | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);

  const activeCredInt = db.integrations.find((i) => i.id === credModalId) ?? null;

  const handleSync = async (id: string) => {
    setSyncNotice(null);
    setSyncingId(id);
    try {
      const res = await onSyncIntegration(id);
      if (res.syncMessage) {
        setSyncNotice({ text: res.syncMessage, ok: Boolean(res.syncSuccess) });
      }
    } catch (err) {
      setSyncNotice({
        text: err instanceof Error ? err.message : 'Synchronization failed.',
        ok: false,
      });
    } finally {
      setSyncingId(null);
    }
  };

  const handleCredSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCredInt) return;
    setSyncingId(activeCredInt.id);
    try {
      const res = await onSyncIntegration(activeCredInt.id, credInputs);
      setSyncNotice({
        text: res.syncMessage ?? 'Adapter check completed.',
        ok: Boolean(res.syncSuccess),
      });
      setCredModalId(null);
    } catch (err) {
      setSyncNotice({
        text: err instanceof Error ? err.message : 'Credential validation failed.',
        ok: false,
      });
    } finally {
      setSyncingId(null);
    }
  };

  const loadRawDataset = (name: string, text: string, fmt: 'CSV' | 'JSON') => {
    setParseError(null);
    try {
      const parsed = fmt === 'CSV' ? parseCsvText(text) : parseJsonText(text);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setParseError('File contains no data rows.');
        return;
      }
      setFileName(name);
      setFileFormat(fmt);
      setParsedDataset(parsed);
      setMapping(autoGuessBatchMapping(parsed.headers));
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse file.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const fmt = file.name.toLowerCase().endsWith('.json') ? 'JSON' : 'CSV';
    loadRawDataset(file.name, text, fmt);
  };

  const validation = useMemo(() => {
    if (!parsedDataset || !mapping) return null;
    return validateMappedBatchRows(parsedDataset.rows, mapping, db, fileFormat === 'JSON' ? 'JSON Import' : 'CSV Import');
  }, [parsedDataset, mapping, db, fileFormat]);

  const handleCommit = async () => {
    if (!validation || validation.validBatches.length === 0) return;
    setCommitting(true);
    setParseError(null);
    try {
      await onCommitImport({
        fileName,
        format: fileFormat,
        batches: validation.validBatches,
        totalRows: validation.totalRows,
        rejectedRows: validation.issues.length,
      });
      setParsedDataset(null);
      setMapping(null);
      setSyncNotice({
        text: `Imported ${validation.validBatches.length} validated batch record(s) from ${fileName}. Predictions recalculated.`,
        ok: true,
      });
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Import commit failed.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {syncNotice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            syncNotice.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {syncNotice.text}
        </div>
      )}

      {/* Modular Data Sources */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            External APIs & Institutional Integration Adapters
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Genuine integration status only. Public regulatory APIs execute live queries; institutional hospital systems require authorized credentials.
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          {db.integrations.map((intg) => (
            <div
              key={intg.id}
              className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-display text-sm font-semibold text-slate-900">
                    {intg.name}
                  </span>
                  <StatusLabel label={intg.status} tone={severityToTone(intg.status)} />
                </div>
                <p className="text-xs text-slate-600">{intg.description}</p>
                <div className="text-[11px] text-slate-500 font-mono">
                  {intg.providerType} · {intg.endpointOrAdapter} ·{' '}
                  {intg.lastSyncAt
                    ? `Last synced ${new Date(intg.lastSyncAt).toLocaleString()}`
                    : 'Not yet synchronized'}
                </div>
                {intg.lastMessage && (
                  <div className="text-[11px] text-slate-700 pt-0.5">{intg.lastMessage}</div>
                )}
              </div>

              <div className="shrink-0">
                {intg.requiresCredentials ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCredInputs({});
                      setCredModalId(intg.id);
                    }}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Configure Adapter</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={syncingId === intg.id}
                    onClick={() => handleSync(intg.id)}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${syncingId === intg.id ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{syncingId === intg.id ? 'Syncing...' : 'Sync Now'}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* CSV & JSON Importer */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              CSV & JSON Batch Inventory Importer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload structured inventory datasets, map incoming columns, inspect validation errors, and commit verified records.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadRawDataset('sample_facility_batches.csv', SAMPLE_CSV_TEMPLATE, 'CSV')}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Load Sample CSV</span>
            </button>
            <label className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload CSV / JSON</span>
              <input
                type="file"
                accept=".csv,.json"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {parseError && <ErrorBanner message={parseError} onDismiss={() => setParseError(null)} />}

        {parsedDataset && mapping && validation && (
          <div className="space-y-4 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">
                Mapping Preview: {fileName} ({parsedDataset.rows.length} rows)
              </span>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className="text-emerald-700 font-semibold">
                  {validation.validBatches.length} valid
                </span>
                <span className="text-red-700 font-semibold">
                  {validation.issues.length} rejected
                </span>
              </div>
            </div>

            {/* Field Mapping Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
              {(
                [
                  { key: 'medicineCodeOrName', label: 'Medicine *' },
                  { key: 'facilityCodeOrName', label: 'Facility *' },
                  { key: 'batchNumber', label: 'Batch No. *' },
                  { key: 'quantityAvailable', label: 'Quantity *' },
                  { key: 'expiryDate', label: 'Expiry Date *' },
                ] as const
              ).map((field) => (
                <label key={field.key} className="space-y-1">
                  <span className="font-medium text-slate-700 block">{field.label}</span>
                  <select
                    value={mapping[field.key]}
                    onChange={(e) =>
                      setMapping((prev) =>
                        prev ? { ...prev, [field.key]: e.target.value } : prev,
                      )
                    }
                    className="w-full h-8 px-2 border border-slate-200 rounded bg-white text-xs"
                  >
                    <option value="">-- Select column --</option>
                    {parsedDataset.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>

            {/* Validation Issues */}
            {validation.issues.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-1 text-xs text-amber-900">
                <div className="font-semibold">Validation Issues ({validation.issues.length} row(s) excluded):</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {validation.issues.slice(0, 8).map((iss, i) => (
                    <li key={`${iss.rowIndex}-${i}`}>
                      Row {iss.rowIndex} ({iss.field}): {iss.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Preview Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                    {parsedDataset.headers.map((h) => (
                      <th key={h} className="py-2 px-3 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedDataset.rows.slice(0, 6).map((row, idx) => (
                    <tr key={idx}>
                      {parsedDataset.headers.map((h) => (
                        <td key={h} className="py-2 px-3 font-mono text-slate-700">
                          {row[h]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setParsedDataset(null);
                  setMapping(null);
                }}
                className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={committing || validation.validBatches.length === 0}
                onClick={handleCommit}
                className="h-9 px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50"
              >
                {committing
                  ? 'Committing...'
                  : `Confirm Import (${validation.validBatches.length} valid records)`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Import History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Dataset Import History
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">File</th>
                <th className="py-2.5 px-4">Format</th>
                <th className="py-2.5 px-4 text-right">Valid / Total</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {db.importHistory.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    No CSV or JSON imports committed in this workspace yet.
                  </td>
                </tr>
              )}
              {db.importHistory.map((imp) => (
                <tr key={imp.id}>
                  <td className="py-2.5 px-4 font-mono text-slate-600">
                    {new Date(imp.importedAt).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{imp.fileName}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-700">{imp.format}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {imp.validRows} / {imp.totalRows}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusLabel label={imp.status} tone={severityToTone(imp.status)} />
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{imp.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Institutional Credentials Modal */}
      {activeCredInt && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Configure {activeCredInt.name}
            </h3>
            <p className="text-xs text-slate-600">{activeCredInt.description}</p>
            <form onSubmit={handleCredSubmit} className="space-y-3 text-xs">
              {(activeCredInt.credentialFields ?? []).map((field) => (
                <label key={field} className="block space-y-1">
                  <span className="font-medium text-slate-700">{field}</span>
                  <input
                    type={field.toLowerCase().includes('token') || field.toLowerCase().includes('key') ? 'password' : 'text'}
                    required
                    value={credInputs[field] ?? ''}
                    onChange={(e) =>
                      setCredInputs((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    placeholder={field.toLowerCase().includes('url') ? 'https://fhir.hospital.org/r4' : 'Required'}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
                  />
                </label>
              ))}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCredModalId(null)}
                  className="h-9 px-4 rounded-lg border border-slate-200 text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800"
                >
                  Validate Schema
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

type ReportType =
  | 'stock'
  | 'predictions'
  | 'expiry'
  | 'redistribution'
  | 'procurement'
  | 'facility';

export function ReportsView({
  db,
  predictions,
  expiryAnalysis,
  redistributions,
  procurements,
  selectedFacilityId,
}: {
  db: SupplyChainDatabase;
  predictions: StockoutPrediction[];
  expiryAnalysis: BatchExpiryAnalysis[];
  redistributions: RedistributionRecommendation[];
  procurements: ProcurementRecommendation[];
  selectedFacilityId: string;
}) {
  const [reportType, setReportType] = useState<ReportType>('stock');

  const facMap = useMemo(() => new Map(db.facilities.map((f) => [f.id, f])), [db.facilities]);
  const medMap = useMemo(() => new Map(db.medicines.map((m) => [m.id, m])), [db.medicines]);

  const reportData = useMemo(() => {
    const facFilter = (fid: string) => selectedFacilityId === 'all' || fid === selectedFacilityId;

    if (reportType === 'stock') {
      const headers = ['Medicine Code', 'Medicine', 'Facility', 'Batch', 'Available Qty', 'Unit', 'Expiry Date', 'Origin'];
      const rows = db.batches
        .filter((b) => facFilter(b.facilityId))
        .map((b) => {
          const med = medMap.get(b.medicineId);
          const fac = facMap.get(b.facilityId);
          return [
            med?.code ?? b.medicineId,
            med?.name ?? b.medicineId,
            fac?.name ?? b.facilityId,
            b.batchNumber,
            b.quantityAvailable,
            b.unit,
            b.expiryDate,
            b.dataOrigin,
          ];
        });
      return { title: 'Medicine Stock Report', headers, rows };
    }

    if (reportType === 'predictions') {
      const headers = ['Facility', 'Medicine', 'Available', 'Unit', 'Daily Demand', 'Days Left', 'Stockout Date', 'Reorder Point', 'Severity'];
      const rows = predictions
        .filter((p) => facFilter(p.facilityId))
        .map((p) => [
          p.facilityName,
          p.medicineName,
          p.currentAvailableStock,
          p.unit,
          p.effectiveDailyDemand,
          p.daysOfStockRemaining ?? 'N/A',
          p.predictedStockoutDate ?? 'N/A',
          p.reorderPoint,
          p.shortageSeverity,
        ]);
      return { title: 'Stockout Prediction Report', headers, rows };
    }

    if (reportType === 'expiry') {
      const headers = ['Batch', 'Medicine', 'Facility', 'Expiry Date', 'Days Left', 'FEFO Rank', 'Est. Unused', 'Exposure (USD)', 'Status'];
      const rows = expiryAnalysis
        .filter((e) => facFilter(e.facilityId))
        .map((e) => [
          e.batchNumber,
          e.medicineName,
          e.facilityName,
          e.expiryDate,
          e.daysUntilExpiry,
          e.fefoRank,
          e.estimatedUnusedQty,
          e.estimatedWastageValueUsd.toFixed(2),
          e.expiryStatus,
        ]);
      return { title: 'Expiry & Wastage Intelligence Report', headers, rows };
    }

    if (reportType === 'redistribution') {
      const headers = ['Type', 'Donor Facility', 'Recipient Facility', 'Medicine', 'Batch', 'Quantity', 'Unit', 'Status'];
      const recRows = redistributions
        .filter((r) => facFilter(r.donorFacilityId) || facFilter(r.recipientFacilityId))
        .map((r) => [
          'Recommended',
          r.donorFacilityName,
          r.recipientFacilityName,
          r.medicineName,
          r.batchNumber,
          r.suggestedQuantity,
          r.unit,
          'Pending Submission',
        ]);
      const trRows = db.transfers
        .filter((t) => facFilter(t.donorFacilityId) || facFilter(t.recipientFacilityId))
        .map((t) => [
          t.transferCode,
          facMap.get(t.donorFacilityId)?.name ?? t.donorFacilityId,
          facMap.get(t.recipientFacilityId)?.name ?? t.recipientFacilityId,
          medMap.get(t.medicineId)?.name ?? t.medicineId,
          t.batchNumber,
          t.quantity,
          t.unit,
          t.status,
        ]);
      return { title: 'Redistribution & Transfer Audit Report', headers, rows: [...trRows, ...recRows] };
    }

    if (reportType === 'procurement') {
      const headers = ['Facility', 'Medicine', 'Current Stock', 'Pending PO', 'Reorder Point', 'Recommended Order', 'Est. Cost (USD)', 'Priority'];
      const rows = procurements
        .filter((pr) => facFilter(pr.facilityId))
        .map((pr) => [
          pr.facilityName,
          pr.medicineName,
          pr.currentAvailableStock,
          pr.pendingProcurementQty,
          pr.reorderPoint,
          pr.recommendedOrderQty,
          pr.estimatedCostUsd.toFixed(2),
          pr.priority,
        ]);
      return { title: 'Procurement Action Report', headers, rows };
    }

    // Facility-wise summary
    const headers = ['Facility Code', 'Facility Name', 'Type', 'Active Batches', 'Critical Risks', 'Total Inventory Value (USD)'];
    const rows = db.facilities
      .filter((f) => facFilter(f.id))
      .map((f) => {
        const facBatches = db.batches.filter((b) => b.facilityId === f.id);
        const val = facBatches.reduce((sum, b) => {
          const med = medMap.get(b.medicineId);
          return sum + b.quantityAvailable * (med?.unitCostUsd ?? 0);
        }, 0);
        const crits = predictions.filter(
          (p) => p.facilityId === f.id && p.shortageSeverity === 'Critical',
        ).length;
        return [f.code, f.name, f.type, facBatches.length, crits, val.toFixed(2)];
      });
    return { title: 'Facility-Wise Inventory Summary Report', headers, rows };
  }, [reportType, selectedFacilityId, db, predictions, expiryAnalysis, redistributions, procurements, facMap, medMap]);

  const handleDownloadCsv = () => {
    const csv = buildCsvExport(reportData.headers, reportData.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medisync_${reportType}_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'stock', label: 'Medicine Stock' },
              { id: 'predictions', label: 'Stockout Predictions' },
              { id: 'expiry', label: 'Expiry & Wastage' },
              { id: 'redistribution', label: 'Redistribution' },
              { id: 'procurement', label: 'Procurement' },
              { id: 'facility', label: 'Facility Summary' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setReportType(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                reportType === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {reportData.title}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generated directly from active supply-chain state · {reportData.rows.length} rows
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                {reportData.headers.map((h) => (
                  <th key={h} className="py-3 px-4">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/80">
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`py-2.5 px-4 ${
                        typeof cell === 'number' ? 'font-mono tabular-nums text-slate-900' : 'text-slate-700'
                      }`}
                    >
                      {typeof cell === 'number' ? cell.toLocaleString() : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SettingsView({
  settings,
  onSaveSettings,
  onResetBaseline,
}: {
  settings: PlatformSettings;
  onSaveSettings: (next: Partial<PlatformSettings>) => Promise<void>;
  onResetBaseline: () => Promise<void>;
}) {
  const [form, setForm] = useState<PlatformSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await onSaveSettings(form);
      setMessage('Forecasting thresholds and operator profile saved.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900">
          {message}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Forecasting & Safety Thresholds
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Changes immediately recalculate stockout severities, expiry warning windows, and donor safety reserves.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">Forecast Horizon (days)</span>
            <input
              type="number"
              min={7}
              max={90}
              value={form.forecastHorizonDays}
              onChange={(e) =>
                setForm({ ...form, forecastHorizonDays: Number(e.target.value) })
              }
              className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">Expiry Warning Window (days)</span>
            <input
              type="number"
              min={14}
              max={180}
              value={form.expiryWarningDays}
              onChange={(e) =>
                setForm({ ...form, expiryWarningDays: Number(e.target.value) })
              }
              className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">Critical Stockout Threshold (days)</span>
            <input
              type="number"
              min={1}
              max={14}
              value={form.criticalStockoutDays}
              onChange={(e) =>
                setForm({ ...form, criticalStockoutDays: Number(e.target.value) })
              }
              className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">High Stockout Threshold (days)</span>
            <input
              type="number"
              min={5}
              max={30}
              value={form.highStockoutDays}
              onChange={(e) =>
                setForm({ ...form, highStockoutDays: Number(e.target.value) })
              }
              className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">Donor Safety Buffer Multiplier</span>
            <input
              type="number"
              min={1.0}
              max={2.5}
              step="0.05"
              value={form.donorBufferMultiplier}
              onChange={(e) =>
                setForm({ ...form, donorBufferMultiplier: Number(e.target.value) })
              }
              className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono"
            />
          </label>
          <div />
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">Authorized Operator Name</span>
            <input
              type="text"
              value={form.activeUserName}
              onChange={(e) => setForm({ ...form, activeUserName: e.target.value })}
              className="w-full h-9 px-3 border border-slate-200 rounded-lg"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700 block">Operator Role</span>
            <input
              type="text"
              value={form.activeUserRole}
              onChange={(e) => setForm({ ...form, activeUserRole: e.target.value })}
              className="w-full h-9 px-3 border border-slate-200 rounded-lg"
            />
          </label>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>

      {/* Baseline Reset */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Restore Seeded Baseline Dataset
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Resets batches, transfers, purchase orders, and thresholds back to the initial baseline records.
          </p>
        </div>
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Baseline</span>
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="h-9 px-3 rounded-lg border border-slate-200 text-xs text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                await onResetBaseline();
                setConfirmReset(false);
                setMessage('Workspace restored to initial seeded baseline.');
              }}
              className="h-9 px-4 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800"
            >
              Confirm Reset
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
