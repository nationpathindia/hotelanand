import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, CheckCircle2, CreditCard, FileBadge2, QrCode, ShieldCheck, UserCheck, X, Loader2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { FolioEntry } from '../../types/hospitality';
import { LoyaltyBadge } from './GuestAutocompleteInput';
import { useKycPreview } from '../../hooks/useKycPreview';

interface ReservationDetailDrawerProps {
  reservationId: number;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onOpenCheckInKyc: (reservationId: number) => void;
  onOpenFolio: (ref: string) => void;
  onOpenModifyStay: (reservation: Record<string, unknown>) => void;
  onDoResAction: (id: number, action: string, roomId?: number) => Promise<void>;
  onRefreshParent: () => void;
}

export const ReservationDetailDrawer: React.FC<ReservationDetailDrawerProps> = ({
  reservationId,
  onClose,
  onNotify,
  onOpenCheckInKyc,
  onOpenFolio,
  onOpenModifyStay,
  onDoResAction,
  onRefreshParent,
}) => {
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<{
    reservation: Record<string, unknown>;
    history: Record<string, unknown>[];
    payments: Record<string, unknown>[];
    folio_entries: FolioEntry[];
    available_rooms: Record<string, unknown>[];
  } | null>(null);

  // Quick Nepal QR verification form
  const [qrAmount, setQrAmount] = useState(0);
  const [qrProvider, setQrProvider] = useState<'fonepay' | 'esewa' | 'khalti' | 'online'>('fonepay');
  const [qrRef, setQrRef] = useState('');
  const [verifyingQr, setVerifyingQr] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<typeof detail>(`/api/v1/admin/reservations/${reservationId}/detail`);
      setDetail(data);
      if (data?.reservation) {
        const rem = Math.max(0, Number(data.reservation.total_npr) - Number(data.reservation.paid_npr));
        setQrAmount(rem);
        const existingRef = String(data.reservation.payment_txn_ref || '');
        if (existingRef) {
          setQrRef(existingRef);
        } else {
          const m = String(data.reservation.special_requests || '').match(/\[Payment Txn Ref:\s*([^\]]+)\]/i);
          if (m?.[1]) setQrRef(m[1].trim());
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load reservation detail');
    } finally {
      setLoading(false);
    }
  }, [onNotify, reservationId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const res = detail?.reservation;
  const balance = res ? Math.max(0, Number(res.total_npr) - Number(res.paid_npr)) : 0;
  const needsQrVerify = Boolean(
    res &&
      !res.qr_verified_at &&
      balance > 0 &&
      (res.payment_method === 'online' ||
        String(res.payment_txn_ref || '') !== '' ||
        String(res.special_requests || '').includes('Payment Txn Ref'))
  );

  const roomTypeName = (() => {
    try {
      return (JSON.parse(String(res?.room_type_name_json || '{}')) as { en?: string }).en || String(res?.room_type_id || '');
    } catch {
      return String(res?.room_type_id || '');
    }
  })();

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
      <div className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-[#E2E0D6] shadow-2xl flex flex-col">
        <div className="px-6 py-4 bg-[#FAFAF7] border-b border-[#E2E0D6] flex items-center justify-between sticky top-0 z-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-base text-[#1B6BB0]">{res ? String(res.reference) : `#${reservationId}`}</span>
              {res && <LoyaltyBadge tier={String(res.guest_vip_status || 'standard')} stays={Number(res.guest_total_stays || 0)} />}
            </div>
            {res && (
              <div className="text-xs text-[#525C56]">
                {String(res.guest_name)} · {roomTypeName} · <span className="uppercase font-medium">{String(res.status).replace('_', ' ')}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading || !detail || !res ? (
          <div className="p-8 text-xs text-[#525C56]">Loading reservation cockpit...</div>
        ) : (
          <div className="p-6 space-y-5 text-xs flex-1">
            {/* Quick Operations Bar */}
            <div className="flex flex-wrap gap-2">
              {['confirmed', 'tentative', 'pending'].includes(String(res.status)) && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCheckInKyc(reservationId);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#38A333] text-white font-semibold cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Check In + Capture KYC
                </button>
              )}
              {res.status === 'checked_in' && (
                <button
                  type="button"
                  onClick={async () => {
                    await onDoResAction(reservationId, 'check_out');
                    onClose();
                  }}
                  className="px-3.5 py-2 rounded-md bg-[#1B6BB0] text-white font-semibold cursor-pointer"
                >
                  Check Out &amp; Trigger HK Turnover
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenFolio(String(res.reference))}
                className="px-3 py-2 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] font-medium cursor-pointer"
              >
                Open Full Folio / Invoice
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenModifyStay(res);
                }}
                className="px-3 py-2 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] font-medium cursor-pointer"
              >
                Modify Dates / Rate
              </button>
            </div>

            {/* Stay & Room Assignment */}
            <div className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] grid sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[#525C56]">Dates &amp; Guests</div>
                <div className="font-mono font-semibold text-[#18201B] mt-0.5">
                  {String(res.check_in)} → {String(res.check_out)} ({String(res.nights)}N)
                </div>
                <div className="text-[#525C56] mt-0.5">
                  {String(res.adults)} Adults · {String(res.children)} Children · {String(res.rooms_count)} Room(s)
                </div>
              </div>
              <div>
                <div className="text-[#525C56] mb-1 flex items-center gap-1">
                  <BedDouble className="w-3.5 h-3.5" /> Assigned Room ({String(res.assigned_room_number || 'Unassigned')})
                </div>
                <select
                  value={String(res.assigned_room_id || '')}
                  onChange={async (e) => {
                    if (!e.target.value) return;
                    await onDoResAction(reservationId, res.status === 'checked_in' ? 'room_move' : 'assign_room', Number(e.target.value));
                    await loadDetail();
                  }}
                  className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono"
                >
                  <option value="">Unassigned</option>
                  {detail.available_rooms.map((rm) => (
                    <option key={String(rm.id)} value={String(rm.id)}>
                      Rm {String(rm.room_number)} ({String(rm.status)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Nepal QR Pending Verification Box */}
            {needsQrVerify && (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-amber-950 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4" />
                    Nepal QR Payment Verification Required
                  </div>
                  <span className="font-mono text-amber-900">Submitted Ref: {qrRef || 'Provided at checkout'}</span>
                </div>
                <div className="grid sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={qrAmount}
                    onChange={(e) => setQrAmount(Number(e.target.value))}
                    className="px-2.5 py-1.5 border border-amber-300 rounded bg-white font-mono"
                    placeholder="NPR"
                  />
                  <select
                    value={qrProvider}
                    onChange={(e) => setQrProvider(e.target.value as typeof qrProvider)}
                    className="px-2 py-1.5 border border-amber-300 rounded bg-white"
                  >
                    <option value="fonepay">Fonepay QR</option>
                    <option value="esewa">eSewa</option>
                    <option value="khalti">Khalti</option>
                    <option value="online">Other QR</option>
                  </select>
                  <input
                    type="text"
                    value={qrRef}
                    onChange={(e) => setQrRef(e.target.value)}
                    placeholder="Txn Reference #"
                    className="px-2.5 py-1.5 border border-amber-300 rounded bg-white font-mono"
                  />
                  <button
                    type="button"
                    disabled={verifyingQr || !qrRef.trim() || qrAmount <= 0}
                    onClick={async () => {
                      setVerifyingQr(true);
                      try {
                        await apiRequest(`/api/v1/admin/reservations/${reservationId}/verify-qr-payment`, {
                          method: 'POST',
                          body: JSON.stringify({
                            amount_npr: qrAmount,
                            provider: qrProvider,
                            txn_ref: qrRef.trim(),
                          }),
                        });
                        onNotify(`Verified Nepal QR payment (${qrRef}) for ${String(res.reference)}.`);
                        await loadDetail();
                        onRefreshParent();
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'QR verification failed');
                      } finally {
                        setVerifyingQr(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded bg-[#38A333] text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {verifyingQr ? 'Posting...' : 'Verify & Post'}
                  </button>
                </div>
              </div>
            )}

            {/* Guest KYC Profile & ID Documents */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#38A333]" />
                  Guest KYC &amp; Contact Record
                </h4>
                {res.guest_kyc_verified_at ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EEF7EE] text-[#257521] font-medium">
                    <CheckCircle2 className="w-3 h-3" /> Verified ID
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCheckInKyc(reservationId);
                    }}
                    className="text-[#1B6BB0] font-medium hover:underline cursor-pointer"
                  >
                    + Capture ID &amp; KYC
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[#18201B]">
                <div><span className="text-[#525C56]">Phone:</span> {String(res.guest_phone)}</div>
                <div><span className="text-[#525C56]">Email:</span> {String(res.guest_email)}</div>
                <div><span className="text-[#525C56]">Country:</span> {String(res.guest_country)}</div>
                <div><span className="text-[#525C56]">ID Document:</span> {res.guest_id_number ? `${String(res.guest_id_type).toUpperCase()} · ${String(res.guest_id_number)}` : 'Pending at Check-In'}</div>
                <div className="col-span-2"><span className="text-[#525C56]">Address:</span> {String(res.guest_address || '—')}</div>
                {Boolean(res.guest_preferences) && <div className="col-span-2"><span className="text-[#525C56]">Preferences:</span> {String(res.guest_preferences)}</div>}
              </div>

              {(Boolean(res.guest_id_front_image) || Boolean(res.guest_id_back_image)) && (
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E2E0D6]">
                  {Boolean(res.guest_id_front_image) && (
                    <KycImagePreview guestId={Number(res.guest_id)} side="front" />
                  )}
                  {Boolean(res.guest_id_back_image) && (
                    <KycImagePreview guestId={Number(res.guest_id)} side="back" />
                  )}
                </div>
              )}
            </div>

            {/* Financial Summary & Folio Entries */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#1B6BB0]" />
                  Folio Summary ({detail.folio_entries.length} Entries)
                </h4>
                <span className="font-mono font-bold text-[#18201B]">
                  Total NPR {Number(res.total_npr).toLocaleString()} · Bal NPR {balance.toLocaleString()}
                </span>
              </div>
              {detail.folio_entries.length === 0 ? (
                <p className="text-[#525C56]">No folio entries recorded yet.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-[#E2E0D6] font-mono text-[11px]">
                  {detail.folio_entries.map((fe) => {
                    const bucket = fe.folio_bucket || (['restaurant', 'spa', 'extra'].includes(fe.entry_type) ? 'B' : 'A');
                    return (
                      <div key={fe.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const nextBucket = bucket === 'A' ? 'B' : 'A';
                              try {
                                await apiRequest(`/api/v1/admin/folio/entries/${fe.id}/bucket`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ folio_bucket: nextBucket }),
                                });
                                onNotify(`Moved entry #${fe.id} to Folio ${nextBucket}.`);
                                await loadDetail();
                              } catch (err) {
                                onNotify(err instanceof Error ? err.message : 'Unable to switch folio bucket');
                              }
                            }}
                            title="Switch between Folio A (Company/Room) and Folio B (Extras)"
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 cursor-pointer ${
                              bucket === 'A'
                                ? 'bg-[#EDF4FA] text-[#1B6BB0] border border-[#1B6BB0]/30'
                                : 'bg-amber-50 text-amber-800 border border-amber-300'
                            }`}
                          >
                            Folio {bucket}
                          </button>
                          <span className="truncate">[{fe.entry_type}] {fe.description}</span>
                        </div>
                        <span className="shrink-0">NPR {fe.amount_npr.toLocaleString()}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Reservation Timeline */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-2">
              <h4 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                <FileBadge2 className="w-4 h-4 text-[#525C56]" />
                Audit &amp; Activity History
              </h4>
              <div className="divide-y divide-[#E2E0D6] text-[11px]">
                {detail.history.map((h) => (
                  <div key={String(h.id)} className="py-1.5 flex justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#1B6BB0]">{String(h.action)}</span> · {String(h.note || '')}
                    </div>
                    <span className="font-mono text-[#525C56] shrink-0">{String(h.created_at).slice(0, 16)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface KycImagePreviewProps {
  guestId: number;
  side: 'front' | 'back';
}

const KycImagePreview: React.FC<KycImagePreviewProps> = ({ guestId, side }) => {
  const { previewUrl, loading, error } = useKycPreview(guestId, side);

  if (loading) {
    return (
      <div className="block border border-[#E2E0D6] rounded p-1.5 bg-[#FAFAF7] flex items-center justify-center h-24">
        <Loader2 className="w-5 h-5 animate-spin text-[#38A333]" />
        <span className="text-[10px] font-mono text-[#525C56] ml-2">Loading...</span>
      </div>
    );
  }

  if (error || !previewUrl) {
    return (
      <div className="block border border-[#E2E0D6] rounded p-1.5 bg-[#FAFAF7] flex items-center justify-center h-24 text-[10px] text-[#525C56]">
        Preview unavailable
      </div>
    );
  }

  return (
    <div className="block border border-[#E2E0D6] rounded p-1.5 bg-[#FAFAF7]">
      <div className="text-[10px] font-mono text-[#525C56] mb-1">ID {side === 'front' ? 'Front' : 'Back'} Scan</div>
      <img src={previewUrl} alt={`ID ${side === 'front' ? 'Front' : 'Back'}`} className="h-24 w-full object-contain" />
    </div>
  );
};

export default ReservationDetailDrawer;
