import React, { useCallback, useEffect, useState } from 'react';
import { Calculator, CheckCircle2, Moon, Printer, QrCode, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { NightAuditRecord } from '../../types/hospitality';

interface QrPendingRow {
  id: number;
  reference: string;
  guest_name: string;
  guest_phone: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  total_npr: number;
  paid_npr: number;
  payment_method: string;
  payment_txn_ref: string;
  special_requests: string;
  created_at: string;
}

interface ShiftSummaryData {
  date: string;
  cash_drawer_npr: number;
  qr_digital_npr: number;
  card_bank_npr: number;
  grand_collected_npr: number;
  room_payments: { method: string; tx_count: number; collected_npr: number; refunded_npr: number }[];
  restaurant_direct: { method: string; orders_count: number; total_npr: number }[];
  restaurant_room_folio: { orders_count: number; total_npr: number };
  event_payments: { method: string; tx_count: number; total_npr: number }[];
}

interface FinanceShiftAndQrPanelProps {
  onNotify: (msg: string) => void;
  onOpenDetail: (resId: number) => void;
  onRefreshParent: () => void;
}

function extractRef(row: QrPendingRow): string {
  if (row.payment_txn_ref) return row.payment_txn_ref;
  const m = String(row.special_requests || '').match(/\[Payment Txn Ref:\s*([^\]]+)\]/i);
  return m?.[1]?.trim() || '';
}

export const FinanceShiftAndQrPanel: React.FC<FinanceShiftAndQrPanelProps> = ({
  onNotify,
  onOpenDetail,
  onRefreshParent,
}) => {
  const [shiftDate, setShiftDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [qrRows, setQrRows] = useState<QrPendingRow[]>([]);
  const [shift, setShift] = useState<ShiftSummaryData | null>(null);
  const [qrInputs, setQrInputs] = useState<Record<number, { amount: number; provider: 'fonepay' | 'esewa' | 'khalti' | 'online'; ref: string }>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [runningNightAudit, setRunningNightAudit] = useState(false);
  const [nightAuditResult, setNightAuditResult] = useState<{
    rooms_posted: number;
    posted_amount_npr: number;
    snapshot: NightAuditRecord;
  } | null>(null);

  const loadFinanceWidgets = useCallback(async () => {
    try {
      const [qrRes, shiftRes] = await Promise.all([
        apiRequest<{ data: QrPendingRow[] }>('/api/v1/admin/finance/qr-pending'),
        apiRequest<ShiftSummaryData>(`/api/v1/admin/finance/shift-summary?date=${encodeURIComponent(shiftDate)}`),
      ]);
      const rows = qrRes.data || [];
      setQrRows(rows);
      setShift(shiftRes);
      setQrInputs((prev) => {
        const next = { ...prev };
        for (const r of rows) {
          if (!next[r.id]) {
            next[r.id] = {
              amount: Math.max(1, r.total_npr - r.paid_npr),
              provider: 'fonepay',
              ref: extractRef(r),
            };
          }
        }
        return next;
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load shift summary / QR queue');
    }
  }, [onNotify, shiftDate]);

  useEffect(() => {
    void loadFinanceWidgets();
  }, [loadFinanceWidgets]);

  return (
    <div className="space-y-6">
      {/* 1. Shift Close Cash Drawer / QR / Card Reconciliation */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E0D6] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-[#1B6BB0]" />
              Daily Shift Close Reconciliation (Rooms + Parikar POS + Banquet)
            </h3>
            <div className="text-[#525C56]">Reconcile Cash Drawer, Nepal QR (Fonepay/eSewa/Khalti) &amp; Card/Bank totals</div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={shiftDate}
              onChange={(e) => setShiftDate(e.target.value)}
              className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] font-mono"
            />
            <button
              type="button"
              onClick={() => void loadFinanceWidgets()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#18201B] text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print Z-Report
            </button>
          </div>
        </div>

        {shift && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono">
              <div className="p-3 rounded-lg bg-[#EEF7EE] border border-[#38A333]/30">
                <div className="text-[11px] font-sans text-[#525C56]">Cash Drawer Net</div>
                <div className="text-lg font-bold text-[#257521] mt-0.5">NPR {shift.cash_drawer_npr.toLocaleString()}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30">
                <div className="text-[11px] font-sans text-[#525C56]">Nepal QR Digital</div>
                <div className="text-lg font-bold text-[#1B6BB0] mt-0.5">NPR {shift.qr_digital_npr.toLocaleString()}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6]">
                <div className="text-[11px] font-sans text-[#525C56]">Card / Bank Transfer</div>
                <div className="text-lg font-bold text-[#18201B] mt-0.5">NPR {shift.card_bank_npr.toLocaleString()}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#18201B] text-white">
                <div className="text-[11px] font-sans text-white/75">Grand Shift Collection</div>
                <div className="text-lg font-bold mt-0.5">NPR {shift.grand_collected_npr.toLocaleString()}</div>
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-4 pt-1">
              <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-1">
                <div className="font-semibold text-[#18201B]">Room Folio Payments</div>
                {shift.room_payments.length === 0 ? (
                  <div className="text-[#525C56]">No room payments on {shift.date}</div>
                ) : (
                  shift.room_payments.map((rp) => (
                    <div key={rp.method} className="flex justify-between font-mono text-[11px]">
                      <span className="uppercase">{rp.method} ({rp.tx_count})</span>
                      <span>NPR {rp.collected_npr.toLocaleString()}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-1">
                <div className="font-semibold text-[#18201B]">Parikar Restaurant POS</div>
                {shift.restaurant_direct.map((rd) => (
                  <div key={rd.method} className="flex justify-between font-mono text-[11px]">
                    <span className="uppercase">{rd.method} ({rd.orders_count})</span>
                    <span>NPR {rd.total_npr.toLocaleString()}</span>
                  </div>
                ))}
                <div className="flex justify-between font-mono text-[11px] text-[#1B6BB0] pt-1 border-t border-[#E2E0D6]">
                  <span>Room Folio ({shift.restaurant_room_folio.orders_count})</span>
                  <span>NPR {shift.restaurant_room_folio.total_npr.toLocaleString()}</span>
                </div>
              </div>

              <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-1">
                <div className="font-semibold text-[#18201B]">Banquet &amp; Event Receipts</div>
                {shift.event_payments.length === 0 ? (
                  <div className="text-[#525C56]">No event receipts on {shift.date}</div>
                ) : (
                  shift.event_payments.map((ep) => (
                    <div key={ep.method} className="flex justify-between font-mono text-[11px]">
                      <span className="uppercase">{ep.method} ({ep.tx_count})</span>
                      <span>NPR {ep.total_npr.toLocaleString()}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* 1B. Night Audit Room Charge Posting & Business Day Close */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <Moon className="w-4 h-4 text-[#18201B]" />
              Night Audit &amp; End-of-Day Room Posting ({shiftDate})
            </h3>
            <p className="text-[#525C56]">
              Idempotently posts tonight&apos;s room tariff to checked-in guest folios (Folio A), calculates ADR &amp; RevPAR, and locks the business-day audit snapshot.
            </p>
          </div>
          <button
            type="button"
            disabled={runningNightAudit}
            onClick={async () => {
              setRunningNightAudit(true);
              try {
                const res = await apiRequest<{
                  rooms_posted: number;
                  posted_amount_npr: number;
                  snapshot: NightAuditRecord;
                }>('/api/v1/admin/night-audit/post-room-charges', {
                  method: 'POST',
                  body: JSON.stringify({ audit_date: shiftDate }),
                });
                setNightAuditResult(res);
                onNotify(
                  `Night Audit closed for ${shiftDate}: ${res.rooms_posted} room(s) posted (NPR ${res.posted_amount_npr.toLocaleString()}).`
                );
                await loadFinanceWidgets();
                onRefreshParent();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Night Audit failed');
              } finally {
                setRunningNightAudit(false);
              }
            }}
            className="px-4 py-2 rounded-md bg-[#18201B] text-white font-semibold hover:bg-black disabled:opacity-50 cursor-pointer"
          >
            {runningNightAudit ? 'Closing Business Day...' : 'Post Room Charges & Close Business Day'}
          </button>
        </div>

        {nightAuditResult && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-[#E2E0D6] font-mono">
            <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6]">
              <div className="text-[11px] font-sans text-[#525C56]">Rooms Posted</div>
              <div className="text-base font-bold text-[#18201B]">
                {nightAuditResult.rooms_posted} · NPR {nightAuditResult.posted_amount_npr.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6]">
              <div className="text-[11px] font-sans text-[#525C56]">Occupancy / ADR</div>
              <div className="text-base font-bold text-[#1B6BB0]">
                {nightAuditResult.snapshot.occupancy_percent}% · NPR {Number(nightAuditResult.snapshot.adr_npr).toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6]">
              <div className="text-[11px] font-sans text-[#525C56]">RevPAR / Collected</div>
              <div className="text-base font-bold text-[#257521]">
                NPR {Number(nightAuditResult.snapshot.revpar_npr).toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded bg-[#EEF7EE] border border-[#38A333]/30">
              <div className="text-[11px] font-sans text-[#525C56]">Audit Status</div>
              <div className="text-base font-bold text-[#257521] uppercase">CLOSED · {nightAuditResult.snapshot.audit_date}</div>
            </div>
          </div>
        )}
      </div>

      {/* 2. 1-Click Nepal QR Verification Queue */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-[#C2410C]" />
              Nepal QR Verification Queue ({qrRows.length})
            </h3>
            <div className="text-[#525C56]">Match guest-submitted Fonepay / eSewa / Khalti references and post verified receipts to folio.</div>
          </div>
        </div>

        {qrRows.length === 0 ? (
          <div className="p-4 rounded bg-[#FAFAF7] border border-[#E2E0D6] text-[#525C56] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#38A333]" /> All online Nepal QR payments are verified and reconciled.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E0D6]">
            {qrRows.map((row) => {
              const inp = qrInputs[row.id] || { amount: row.total_npr - row.paid_npr, provider: 'fonepay' as const, ref: extractRef(row) };
              return (
                <div key={row.id} className="py-3 grid lg:grid-cols-12 gap-3 items-center">
                  <div className="lg:col-span-5 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(row.id)}
                        className="font-mono font-bold text-[#1B6BB0] hover:underline cursor-pointer"
                      >
                        {row.reference}
                      </button>
                      <span className="font-semibold text-[#18201B]">{row.guest_name}</span>
                    </div>
                    <div className="font-mono text-[#525C56]">
                      {row.check_in} → {row.check_out} · Bal NPR {(row.total_npr - row.paid_npr).toLocaleString()}
                    </div>
                  </div>

                  <div className="lg:col-span-5 grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      min={1}
                      value={inp.amount}
                      onChange={(e) =>
                        setQrInputs((p) => ({ ...p, [row.id]: { ...inp, amount: Number(e.target.value) } }))
                      }
                      className="px-2 py-1.5 border border-[#E2E0D6] rounded font-mono"
                    />
                    <select
                      value={inp.provider}
                      onChange={(e) =>
                        setQrInputs((p) => ({ ...p, [row.id]: { ...inp, provider: e.target.value as typeof inp.provider } }))
                      }
                      className="px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                    >
                      <option value="fonepay">Fonepay</option>
                      <option value="esewa">eSewa</option>
                      <option value="khalti">Khalti</option>
                      <option value="online">Online QR</option>
                    </select>
                    <input
                      type="text"
                      value={inp.ref}
                      onChange={(e) =>
                        setQrInputs((p) => ({ ...p, [row.id]: { ...inp, ref: e.target.value } }))
                      }
                      placeholder="Txn Ref #"
                      className="px-2 py-1.5 border border-[#E2E0D6] rounded font-mono"
                    />
                  </div>

                  <div className="lg:col-span-2 text-right">
                    <button
                      type="button"
                      disabled={busyId === row.id || !inp.ref.trim() || inp.amount <= 0}
                      onClick={async () => {
                        setBusyId(row.id);
                        try {
                          await apiRequest(`/api/v1/admin/reservations/${row.id}/verify-qr-payment`, {
                            method: 'POST',
                            body: JSON.stringify({
                              amount_npr: inp.amount,
                              provider: inp.provider,
                              txn_ref: inp.ref.trim(),
                            }),
                          });
                          onNotify(`Verified Nepal QR (${inp.ref}) for ${row.reference}.`);
                          await loadFinanceWidgets();
                          onRefreshParent();
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : 'Verification failed');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="w-full py-1.5 px-3 rounded bg-[#38A333] text-white font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {busyId === row.id ? 'Verifying...' : 'Verify QR'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
