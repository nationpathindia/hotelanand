import React, { useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { apiRequest, getAuthToken } from '../../lib/api';

interface CsvBulkToolProps {
  title: string;
  subtitle: string;
  exportEndpoint: string;
  exportFilename: string;
  importEndpoint: string;
  sampleHint: string;
  onNotify: (msg: string) => void;
  onImported: () => void;
}

export const CsvBulkTool: React.FC<CsvBulkToolProps> = ({
  title,
  subtitle,
  exportEndpoint,
  exportFilename,
  importEndpoint,
  sampleHint,
  onNotify,
  onImported,
}) => {
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDownloadCsv = async () => {
    try {
      const token = getAuthToken();
      const resp = await fetch(exportEndpoint, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Unable to export CSV');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFilename;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`Exported ${exportFilename}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const runDryPreview = async (text: string) => {
    setBusy(true);
    try {
      const res = await apiRequest<Record<string, unknown>>(importEndpoint, {
        method: 'POST',
        body: JSON.stringify({ csv_text: text, dry_run: true }),
      });
      setPreview(res);
    } catch (err) {
      setPreview(null);
      onNotify(err instanceof Error ? err.message : 'CSV validation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setCsvText(content);
      void runDryPreview(content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const commitImport = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        created_count?: number;
        updated_count?: number;
        inserted_count?: number;
      }>(importEndpoint, {
        method: 'POST',
        body: JSON.stringify({ csv_text: csvText, dry_run: false }),
      });
      const msg =
        res.inserted_count !== undefined
          ? `Imported ${res.inserted_count} rate rows cleanly.`
          : `CSV Applied: ${res.created_count || 0} created, ${res.updated_count || 0} updated.`;
      onNotify(msg);
      setCsvText('');
      setPreview(null);
      onImported();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV import commit failed');
    } finally {
      setBusy(false);
    }
  };

  const creates = (preview?.creates as Record<string, unknown>[] | undefined) || [];
  const updates = (preview?.updates as Record<string, unknown>[] | undefined) || [];
  const validRows = (preview?.valid_rows as Record<string, unknown>[] | undefined) || [];
  const errors = (preview?.errors as { row: number; message: string }[] | undefined) || [];

  return (
    <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
            <FileSpreadsheet className="w-4 h-4 text-[#1B6BB0]" />
            {title}
          </div>
          <div className="text-[11px] text-[#525C56]">{subtitle}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadCsv()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download CSV Template
          </button>
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium hover:bg-[#124C80] cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> {busy ? 'Checking...' : 'Upload CSV'}
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
          </label>
        </div>
      </div>

      <div className="text-[11px] text-[#525C56] font-mono bg-[#FAFAF7] px-3 py-1.5 rounded border border-[#E2E0D6]">
        Columns: {sampleHint}
      </div>

      {preview && (
        <div className="p-3.5 rounded-lg bg-[#FAFAF7] border border-[#1B6BB0]/40 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[#18201B]">
              Dry-Run Preview:{' '}
              {validRows.length > 0
                ? `${validRows.length} rate row(s) ready`
                : `${creates.length} new, ${updates.length} price/info updates`}{' '}
              · {errors.length} error(s)
            </div>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setCsvText('');
              }}
              className="text-[#525C56] hover:text-[#18201B] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {updates.length > 0 && (
            <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px]">
              {updates.slice(0, 12).map((u, idx) => (
                <div key={idx} className="text-[#18201B]">
                  [Update] {String(u.name_en)}: NPR {String(u.old_price_npr)} →{' '}
                  <strong className="text-[#257521]">NPR {String(u.new_price_npr)}</strong>
                </div>
              ))}
            </div>
          )}

          {validRows.length > 0 && (
            <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px]">
              {validRows.slice(0, 12).map((r, idx) => (
                <div key={idx} className="text-[#18201B]">
                  {String(r.room_type_id)} · {String(r.start_date)} → {String(r.end_date)} · NPR {String(r.rate_npr)}
                  {r.warning ? <span className="text-amber-700 ml-1">({String(r.warning)})</span> : null}
                </div>
              ))}
            </div>
          )}

          {errors.length > 0 && (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-red-800 space-y-0.5 text-[11px]">
              {errors.slice(0, 6).map((err) => (
                <div key={err.row}>Row {err.row}: {err.message}</div>
              ))}
            </div>
          )}

          {(creates.length > 0 || updates.length > 0 || validRows.length > 0) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void commitImport()}
              className="px-4 py-2 rounded bg-[#38A333] text-white font-semibold hover:bg-[#257521] cursor-pointer"
            >
              {busy ? 'Applying CSV...' : 'Confirm & Commit CSV Changes'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
