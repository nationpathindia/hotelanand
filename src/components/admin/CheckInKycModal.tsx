import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Camera, CheckCircle2, CreditCard, FileBadge2, Loader2, Printer, ShieldCheck, Sparkles, Upload, UserCheck, Wifi, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { GuestIdType, HotelSettings, KycScanResult, RoomWifiPayload } from '../../types/hospitality';
import { LoyaltyBadge, resizeImageToBase64 } from './GuestAutocompleteInput';
import { useKycPreview } from '../../hooks/useKycPreview';

interface CheckInKycModalProps {
  reservationId: number;
  hotelSettings: HotelSettings | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onCheckedIn: () => void;
}

export const CheckInKycModal: React.FC<CheckInKycModalProps> = ({
  reservationId,
  hotelSettings,
  onClose,
  onNotify,
  onCheckedIn,
}) => {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [scanningId, setScanningId] = useState(false);
  const [scanNotes, setScanNotes] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState(false);

  const [res, setRes] = useState<Record<string, unknown> | null>(null);
  const [availRooms, setAvailRooms] = useState<Record<string, unknown>[]>([]);

  // Form fields
  const [roomId, setRoomId] = useState<number>(0);
  const [showAllCategoryRooms, setShowAllCategoryRooms] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Nepal');
  const [dob, setDob] = useState('');
  const [address, setAddress] = useState('');

  const [idType, setIdType] = useState<GuestIdType>('citizenship');
  const [idNumber, setIdNumber] = useState('');
  const [idCountry, setIdCountry] = useState('Nepal');
  const [idExpiry, setIdExpiry] = useState('');
  const [idFrontUrl, setIdFrontUrl] = useState('');
  const [idBackUrl, setIdBackUrl] = useState('');
  const [idFrontBase64, setIdFrontBase64] = useState('');
  const [idBackBase64, setIdBackBase64] = useState('');

  const [purposeOfVisit, setPurposeOfVisit] = useState('Pilgrimage / Pashupatinath Darshan');
  const [arrivingFrom, setArrivingFrom] = useState('');
  const [nextDestination, setNextDestination] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyVatPan, setCompanyVatPan] = useState('');
  const [preferences, setPreferences] = useState('');
  const [vipOverride, setVipOverride] = useState<string>('');
  const [internalNotes, setInternalNotes] = useState('');

  // Check-in Payment Collection
  const [collectNpr, setCollectNpr] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'online' | 'bank'>('cash');
  const [payTxnRef, setPayTxnRef] = useState('');

  // Floor Wi-Fi Welcome Card & QR
  const [roomWifi, setRoomWifi] = useState<RoomWifiPayload | null>(null);
  const [wifiQrUrl, setWifiQrUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const d = await apiRequest<{
          reservation: Record<string, unknown>;
          available_rooms: Record<string, unknown>[];
        }>(`/api/v1/admin/reservations/${reservationId}/detail`);
        if (!active) return;
        const r = d.reservation;
        setRes(r);
        setAvailRooms(d.available_rooms || []);

        const currentRoomId = Number(r.assigned_room_id || 0);
        if (currentRoomId) {
          setRoomId(currentRoomId);
        } else {
          const cleanMatch = (d.available_rooms || []).find(
            (rm) => rm.room_type_id === r.room_type_id && ['available', 'inspected'].includes(String(rm.status))
          );
          if (cleanMatch) setRoomId(Number(cleanMatch.id));
        }

        setFullName(String(r.guest_name || ''));
        setPhone(String(r.guest_phone || ''));
        setCountry(String(r.guest_country || 'Nepal'));
        setDob(String(r.guest_dob || ''));
        setAddress(String(r.guest_address || ''));
        setIdType((String(r.guest_id_type || '') as GuestIdType) || 'citizenship');
        setIdNumber(String(r.guest_id_number || ''));
        setIdCountry(String(r.guest_id_issuing_country || r.guest_country || 'Nepal'));
        setIdExpiry(String(r.guest_id_expiry || ''));
        setIdFrontUrl(String(r.guest_id_front_image || ''));
        setIdBackUrl(String(r.guest_id_back_image || ''));
        setPurposeOfVisit(String(r.guest_purpose_of_visit || 'Pilgrimage / Pashupatinath Darshan'));
        setArrivingFrom(String(r.guest_arriving_from || ''));
        setNextDestination(String(r.guest_next_destination || ''));
        setCompanyName(String(r.guest_company_name || ''));
        setCompanyVatPan(String(r.guest_company_vat_pan || ''));
        setPreferences(String(r.guest_preferences || ''));
        setInternalNotes(String(r.internal_notes || ''));
        setPayTxnRef(String(r.payment_txn_ref || ''));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load reservation details');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [reservationId]);

  const handleFileUpload = async (side: 'front' | 'back', file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageToBase64(file, 1100, 0.82);
      if (side === 'front') {
        setIdFrontBase64(dataUrl);
        setIdFrontUrl(dataUrl);
      } else {
        setIdBackBase64(dataUrl);
        setIdBackUrl(dataUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process ID image.');
    }
  };

  const handleAiScanId = async (file?: File) => {
    setError(null);
    setScanNotes(null);
    setScanningId(true);
    try {
      let imagePayload = idFrontBase64;
      if (file) {
        const resized = await resizeImageToBase64(file, 1400, 0.86);
        imagePayload = resized;
        setIdFrontBase64(resized);
        setIdFrontUrl(resized);
      }
      if (!imagePayload) {
        setError('Take or upload an ID card / passport photo first to run AI auto-fill.');
        return;
      }
      const resScan = await apiRequest<{ data: KycScanResult }>('/api/v1/admin/kyc/scan-id', {
        method: 'POST',
        body: JSON.stringify({ image_base64: imagePayload }),
      });
      const d = resScan.data;
      if (d.full_name) setFullName(d.full_name);
      if (d.id_type) setIdType(d.id_type);
      if (d.id_number) setIdNumber(d.id_number);
      if (d.id_issuing_country) setIdCountry(d.id_issuing_country);
      if (d.id_expiry) setIdExpiry(d.id_expiry);
      if (d.dob) setDob(d.dob);
      if (d.country) setCountry(d.country);
      if (d.address) setAddress(d.address);
      setScanNotes(d.confidence_notes || 'Fields auto-filled from ID photo. Verify before saving.');
      onNotify('ID card scanned and Registration Card fields auto-filled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI ID scan failed. Please verify or fill fields manually.');
    } finally {
      setScanningId(false);
    }
  };

  const handleCompleteCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId) {
      setError('Please assign a clean/inspected physical room before completing check-in.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/admin/reservations/${reservationId}/check-in-kyc`, {
        method: 'POST',
        body: JSON.stringify({
          room_id: roomId,
          full_name: fullName.trim(),
          phone: phone.trim(),
          country: country.trim(),
          dob: dob.trim(),
          address: address.trim(),
          id_type: idType,
          id_number: idNumber.trim(),
          id_issuing_country: idCountry.trim(),
          id_expiry: idExpiry.trim(),
          id_front_base64: idFrontBase64 || undefined,
          id_back_base64: idBackBase64 || undefined,
          company_name: companyName.trim(),
          company_vat_pan: companyVatPan.trim(),
          purpose_of_visit: purposeOfVisit.trim(),
          arriving_from: arrivingFrom.trim(),
          next_destination: nextDestination.trim(),
          preferences: preferences.trim(),
          vip_status: vipOverride || undefined,
          internal_notes: internalNotes.trim(),
          collect_payment_npr: Math.max(0, Number(collectNpr) || 0),
          payment_method: payMethod,
          payment_txn_ref: payTxnRef.trim(),
        }),
      });
      onNotify(`Checked in ${fullName} with verified KYC & guest record.`);
      onCheckedIn();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const balanceDue = Math.max(0, Number(res?.total_npr || 0) - Number(res?.paid_npr || 0));
  const candidateRooms = availRooms.filter((rm) =>
    showAllCategoryRooms ? true : String(rm.room_type_id) === String(res?.room_type_id)
  );
  const selectedRoomObj = availRooms.find((rm) => Number(rm.id) === roomId);
  const effectiveRoomNum = String(selectedRoomObj?.room_number || res?.assigned_room_number || '').trim();
  const roomNameObj = (() => {
    try {
      return JSON.parse(String(res?.room_type_name_json || '{}')) as { en?: string };
    } catch {
      return {};
    }
  })();

  useEffect(() => {
    if (!effectiveRoomNum) {
      setRoomWifi(null);
      setWifiQrUrl('');
      return;
    }
    let active = true;
    apiRequest<{ data: RoomWifiPayload }>(`/api/v1/public/wifi-for-room?room=${encodeURIComponent(effectiveRoomNum)}`)
      .then(async (resp) => {
        if (!active) return;
        setRoomWifi(resp.data);
        if (resp.data?.qr_payload) {
          const qr = await QRCode.toDataURL(resp.data.qr_payload, {
            width: 140,
            margin: 1,
            color: { dark: '#18201B', light: '#FFFFFF' },
          });
          if (active) setWifiQrUrl(qr);
        }
      })
      .catch(() => {
        if (active) {
          setRoomWifi(null);
          setWifiQrUrl('');
        }
      });
    return () => {
      active = false;
    };
  }, [effectiveRoomNum]);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-4xl bg-white border border-[#E2E0D6] rounded-xl shadow-2xl overflow-hidden my-4">
        {/* Top Modal Header */}
        <div className="px-6 py-4 bg-[#FAFAF7] border-b border-[#E2E0D6] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#EEF7EE] text-[#257521] flex items-center justify-center">
              <FileBadge2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-[#18201B]">
                  Front Desk Check-In &amp; KYC Registration
                </h3>
                {res && (
                  <LoyaltyBadge
                    tier={String(res.guest_vip_status || 'standard')}
                    stays={Number(res.guest_total_stays || 0)}
                  />
                )}
              </div>
              {res && (
                <div className="text-xs font-mono text-[#525C56]">
                  Ref {String(res.reference)} · {roomNameObj.en || String(res.room_type_id)} · {String(res.check_in)} → {String(res.check_out)} ({String(res.nights)} nights)
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {res && (
              <button
                type="button"
                onClick={() => setPrintMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                  printMode ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'border-[#E2E0D6] bg-white hover:bg-[#F3F1EA]'
                }`}
              >
                <Printer className="w-3.5 h-3.5" />
                {printMode ? 'Back to Check-In Form' : 'Print Guest Registration Card (GRC)'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-[#525C56]">Loading guest KYC &amp; room allocation details...</div>
        ) : !res ? (
          <div className="p-6 text-xs text-red-700">{error || 'Unable to load reservation.'}</div>
        ) : printMode ? (
          /* PRINTABLE GUEST REGISTRATION CARD (GRC) */
          <div className="p-6 space-y-5 text-xs bg-white">
            <div className="flex items-center justify-between border-b-2 border-[#18201B] pb-4">
              <div className="flex items-center gap-3">
                <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-11 w-auto" />
                <div>
                  <h2 className="text-lg font-bold text-[#18201B]">{hotelSettings?.name || 'Hotel Ananda Pashupati'}</h2>
                  <div className="text-[#525C56]">
                    {hotelSettings?.address || 'Tilganga-08, Pashupatinath Area, Kathmandu'} · Tel: {hotelSettings?.phone_front_desk || '+977-9802311758'}
                  </div>
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-sm font-bold text-[#18201B]">GUEST REGISTRATION CARD</div>
                <div>Booking Ref: {String(res.reference)}</div>
                <div>Date: {new Date().toISOString().slice(0, 10)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border border-[#E2E0D6] rounded p-4 bg-[#FAFAF7]">
              <div><span className="text-[#525C56]">Guest Name:</span> <strong>{fullName}</strong></div>
              <div><span className="text-[#525C56]">Assigned Room:</span> <strong>Room {String(selectedRoomObj?.room_number || res.assigned_room_number || 'TBD')}</strong> ({roomNameObj.en || String(res.room_type_id)})</div>
              <div><span className="text-[#525C56]">Phone / Mobile:</span> {phone}</div>
              <div><span className="text-[#525C56]">Email:</span> {String(res.guest_email)}</div>
              <div><span className="text-[#525C56]">Nationality / Country:</span> {country}</div>
              <div><span className="text-[#525C56]">Date of Birth:</span> {dob || '—'}</div>
              <div className="col-span-2"><span className="text-[#525C56]">Permanent Address:</span> {address || '—'}</div>
              <div><span className="text-[#525C56]">ID Document Type:</span> <strong className="uppercase">{idType || '—'}</strong></div>
              <div><span className="text-[#525C56]">ID / Passport Number:</span> <strong className="font-mono">{idNumber || '—'}</strong> ({idCountry}{idExpiry ? ` · Exp ${idExpiry}` : ''})</div>
              <div><span className="text-[#525C56]">Arriving From:</span> {arrivingFrom || '—'}</div>
              <div><span className="text-[#525C56]">Next Destination:</span> {nextDestination || '—'}</div>
              <div><span className="text-[#525C56]">Purpose of Visit:</span> {purposeOfVisit}</div>
              <div><span className="text-[#525C56]">Company / VAT-PAN:</span> {companyName ? `${companyName} (${companyVatPan || 'No VAT'})` : 'Individual Stay'}</div>
            </div>

            <div className="grid grid-cols-4 gap-3 border border-[#E2E0D6] rounded p-4 font-mono">
              <div><div className="text-[#525C56] font-sans">Check-In</div><strong>{String(res.check_in)}</strong></div>
              <div><div className="text-[#525C56] font-sans">Check-Out</div><strong>{String(res.check_out)}</strong> ({String(res.nights)}N)</div>
              <div><div className="text-[#525C56] font-sans">Total Tariff</div><strong>NPR {Number(res.total_npr).toLocaleString()}</strong></div>
              <div><div className="text-[#525C56] font-sans">Paid / Balance</div><strong>NPR {(Number(res.paid_npr) + collectNpr).toLocaleString()}</strong></div>
            </div>

            {roomWifi && (
              <div className="border border-[#1B6BB0]/40 bg-[#EDF4FA] rounded p-3.5 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-semibold text-[#18201B] flex items-center gap-1.5">
                    <Wifi className="w-4 h-4 text-[#1B6BB0]" />
                    Welcome Floor Wi-Fi Access ({roomWifi.zone_name})
                  </div>
                  <div className="font-mono text-xs text-[#18201B]">
                    Network (SSID): <strong>{roomWifi.ssid}</strong> · Password: <strong>{roomWifi.password || 'Open'}</strong>
                  </div>
                  <div className="text-[11px] text-[#525C56]">
                    Common Dining &amp; Lobby: {roomWifi.public_zones.map((pz) => `${pz.ssid} (${pz.password})`).join(' · ')}
                  </div>
                </div>
                {wifiQrUrl && (
                  <div className="text-center shrink-0">
                    <img src={wifiQrUrl} alt="Scan to Join Floor Wi-Fi" className="w-16 h-16 border border-[#E2E0D6] rounded bg-white p-0.5" />
                    <div className="text-[9px] font-mono text-[#525C56] mt-0.5">Scan to Join Wi-Fi</div>
                  </div>
                )}
              </div>
            )}

            {(idFrontUrl || idBackUrl) && (
              <div className="grid grid-cols-2 gap-4">
                <KycImagePreview guestId={res?.guest_id as number} side="front" />
                <KycImagePreview guestId={res?.guest_id as number} side="back" />
              </div>
            )}

            <div className="text-[11px] text-[#525C56] leading-relaxed border-t border-[#E2E0D6] pt-3">
              Hotel Policy Notice: Hotel Ananda Pashupati operates a strictly 100% Pure Vegetarian &amp; Alcohol-Free sacred hospitality sanctuary near Pashupatinath Temple. Standard check-out is 12:00 PM. By signing below, I confirm the accuracy of my identification records as required by Nepal Tourism &amp; Police Registration regulations.
            </div>

            <div className="grid grid-cols-2 gap-12 pt-8">
              <div className="border-t border-[#18201B] pt-1.5 text-center font-medium">Guest Signature</div>
              <div className="border-t border-[#18201B] pt-1.5 text-center font-medium">Front Desk Receptionist Signature</div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1B6BB0] text-white font-medium cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Registration Card Now
              </button>
            </div>
          </div>
        ) : (
          /* CHECK-IN & KYC FORM */
          <form onSubmit={handleCompleteCheckIn} className="p-6 space-y-5 text-xs max-h-[82vh] overflow-y-auto">
            {error && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-red-700 font-medium">{error}</div>
            )}

            {/* Repeat / VIP & Existing KYC Notice */}
            {Number(res.guest_total_stays || 0) > 1 && (
              <div className="p-3 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 flex flex-wrap items-center justify-between gap-2 text-[#18201B]">
                <div>
                  <strong>Welcome Back!</strong> This guest has completed <strong>{Number(res.guest_total_stays)}</strong> stays at Hotel Ananda Pashupati.
                  {res.guest_preferences ? ` Saved preferences: ${String(res.guest_preferences)}` : ''}
                </div>
                {Boolean(res.guest_kyc_verified_at) && (
                  <span className="inline-flex items-center gap-1 text-[#257521] font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> KYC Previously Verified
                  </span>
                )}
              </div>
            )}

            {/* 1. Room Assignment & Payment Collection */}
            <div className="grid md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-[#18201B]">1. Physical Room Allocation</span>
                  <label className="inline-flex items-center gap-1 text-[11px] text-[#525C56] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAllCategoryRooms}
                      onChange={(e) => setShowAllCategoryRooms(e.target.checked)}
                    />
                    Show all room types
                  </label>
                </div>
                <select
                  required
                  value={roomId || ''}
                  onChange={(e) => setRoomId(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-white font-mono text-xs"
                >
                  <option value="">Select clean / inspected room...</option>
                  {candidateRooms.map((rm) => {
                    const isClean = ['available', 'inspected', 'reserved'].includes(String(rm.status)) || Number(rm.id) === Number(res.assigned_room_id);
                    return (
                      <option key={String(rm.id)} value={String(rm.id)} disabled={!isClean}>
                        Rm {String(rm.room_number)} (Floor {String(rm.floor)} · {String(rm.status).toUpperCase()})
                      </option>
                    );
                  })}
                </select>
                {Boolean(res.special_requests) && (
                  <div className="p-2 rounded bg-amber-50 border border-amber-200 text-amber-900">
                    <strong>Special Requests:</strong> {String(res.special_requests)}
                  </div>
                )}
                {roomWifi && (
                  <div className="p-2.5 rounded bg-[#EDF4FA] border border-[#1B6BB0]/30 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#18201B] flex items-center gap-1">
                        <Wifi className="w-3.5 h-3.5 text-[#1B6BB0]" />
                        {roomWifi.zone_name}
                      </div>
                      <div className="font-mono text-[11px] text-[#18201B]">
                        SSID: <strong>{roomWifi.ssid}</strong> · Pass: <strong>{roomWifi.password}</strong>
                      </div>
                    </div>
                    {wifiQrUrl && (
                      <img src={wifiQrUrl} alt="Floor Wi-Fi QR" className="w-11 h-11 rounded border border-[#E2E0D6] bg-white shrink-0" />
                    )}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-[#1B6BB0]" />
                    2. Check-In Deposit / Balance
                  </span>
                  <span className="font-mono font-semibold text-amber-800">
                    Balance: NPR {balanceDue.toLocaleString()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#525C56] mb-0.5">Collect Now (NPR)</label>
                    <input
                      type="number"
                      min={0}
                      value={collectNpr}
                      onChange={(e) => setCollectNpr(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#525C56] mb-0.5">Method</label>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                      className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                    >
                      <option value="cash">Cash</option>
                      <option value="card">Card / POS</option>
                      <option value="online">Nepal QR</option>
                      <option value="bank">Bank Transfer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#525C56] mb-0.5">Txn Ref (optional)</label>
                    <input
                      type="text"
                      value={payTxnRef}
                      onChange={(e) => setPayTxnRef(e.target.value)}
                      placeholder="QR / Receipt #"
                      className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono"
                    />
                  </div>
                </div>
                {balanceDue > 0 && collectNpr === 0 && (
                  <button
                    type="button"
                    onClick={() => setCollectNpr(balanceDue)}
                    className="text-[11px] text-[#1B6BB0] font-medium hover:underline cursor-pointer"
                  >
                    + Fill full remaining balance (NPR {balanceDue.toLocaleString()})
                  </button>
                )}
              </div>
            </div>

            {/* 2. Guest Identity & KYC Details */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#38A333]" />
                  3. Guest Identification &amp; Police Registration (KYC)
                </h4>
                <div className="flex items-center gap-2">
                  <span className="text-[#525C56]">Loyalty Tier Override:</span>
                  <select
                    value={vipOverride}
                    onChange={(e) => setVipOverride(e.target.value)}
                    className="px-2 py-1 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="">Auto ({String(res.guest_vip_status || 'standard')})</option>
                    <option value="standard">Standard</option>
                    <option value="returning">Repeat Guest</option>
                    <option value="vip">VIP Guest</option>
                    <option value="corporate">Corporate</option>
                  </select>
                </div>
              </div>

              {/* iPad / Tablet / Mobile AI ID Card OCR Scanner Bar */}
              <div className="p-3.5 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 max-w-lg">
                  <div className="font-semibold text-[#18201B] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#1B6BB0]" />
                    Instant ID Card Scan &amp; Auto-Fill GRC (iPad / Tablet / Desktop)
                  </div>
                  <p className="text-[11px] text-[#525C56]">
                    Capture Passport, Nepal Citizenship, Aadhaar, or Driving License to auto-fill Name, ID Number, DOB, Address &amp; Country.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#1B6BB0] hover:bg-[#124C80] text-white font-semibold cursor-pointer shadow-sm">
                    {scanningId ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                    <span>{scanningId ? 'Scanning ID...' : 'Scan ID with Camera / Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={scanningId}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleAiScanId(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {idFrontBase64 && (
                    <button
                      type="button"
                      disabled={scanningId}
                      onClick={() => void handleAiScanId()}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#1B6BB0] bg-white text-[#1B6BB0] font-medium hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Re-Extract Front Scan
                    </button>
                  )}
                </div>
              </div>

              {scanNotes && (
                <div className="p-2.5 rounded bg-[#EEF7EE] border border-[#38A333]/30 text-[#257521] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span><strong>AI OCR Note:</strong> {scanNotes}</span>
                </div>
              )}

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[#525C56] mb-1">Full Name (as per ID) *</label>
                  <input required type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Mobile / Phone *</label>
                  <input required type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Nationality / Country *</label>
                  <input required type="text" value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>

                <div>
                  <label className="block text-[#525C56] mb-1">ID Document Type *</label>
                  <select
                    value={idType}
                    onChange={(e) => setIdType(e.target.value as GuestIdType)}
                    className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="citizenship">Nepal Citizenship (Nagarikta)</option>
                    <option value="passport">Passport (International / Indian)</option>
                    <option value="national_id">National ID / Aadhaar Card</option>
                    <option value="driving_license">Driving License</option>
                    <option value="voter_id">Voter ID</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">ID / Passport Number *</label>
                  <input
                    required
                    type="text"
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    placeholder="e.g. 27-01-75-12345 or PA849201"
                    className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Issuing Country &amp; Expiry</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input type="text" value={idCountry} onChange={(e) => setIdCountry(e.target.value)} placeholder="Country" className="px-2 py-1.5 border border-[#E2E0D6] rounded" />
                    <input type="date" value={idExpiry} onChange={(e) => setIdExpiry(e.target.value)} title="Expiry Date" className="px-1.5 py-1.5 border border-[#E2E0D6] rounded" />
                  </div>
                </div>

                <div>
                  <label className="block text-[#525C56] mb-1">Date of Birth</label>
                  <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[#525C56] mb-1">Permanent Home Address</label>
                  <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, City, State/District" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>

                <div>
                  <label className="block text-[#525C56] mb-1">Purpose of Visit</label>
                  <select value={purposeOfVisit} onChange={(e) => setPurposeOfVisit(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                    <option value="Pilgrimage / Pashupatinath Darshan">Pilgrimage / Pashupatinath Darshan</option>
                    <option value="Leisure / Family Visit">Leisure / Family Visit</option>
                    <option value="Business / Corporate">Business / Corporate</option>
                    <option value="Spiritual / Yoga Retreat">Spiritual / Yoga Retreat</option>
                    <option value="Banquet / Event">Banquet / Event</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Arriving From</label>
                  <input type="text" value={arrivingFrom} onChange={(e) => setArrivingFrom(e.target.value)} placeholder="City / Airport" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Next Destination</label>
                  <input type="text" value={nextDestination} onChange={(e) => setNextDestination(e.target.value)} placeholder="e.g. Pokhara / Janakpur / Home" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>

                <div>
                  <label className="block text-[#525C56] mb-1">Company / Organization (Optional)</label>
                  <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Corporate billing name" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Company VAT / PAN Number</label>
                  <input type="text" value={companyVatPan} onChange={(e) => setCompanyVatPan(e.target.value)} placeholder="Nepal PAN / VAT #" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Guest Preferences (Room / Food)</label>
                  <input type="text" value={preferences} onChange={(e) => setPreferences(e.target.value)} placeholder="e.g. No onion/garlic, high floor" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
              </div>

              {/* ID Photo Capture / Upload */}
              <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E0D6]">
                <div className="p-3 rounded-lg bg-[#FAFAF7] border border-dashed border-[#C7C4B6] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#18201B]">ID Card / Passport Front Photo</span>
                    <label className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#1B6BB0]" />
                      <span>Upload / Capture</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => void handleFileUpload('front', e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <KycImagePreview guestId={res?.guest_id as number} side="front" fallbackUrl={idFrontUrl} />
                </div>

                <div className="p-3 rounded-lg bg-[#FAFAF7] border border-dashed border-[#C7C4B6] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#18201B]">ID Card Back / Visa Stamp Photo</span>
                    <label className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#1B6BB0]" />
                      <span>Upload / Capture</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => void handleFileUpload('back', e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <KycImagePreview guestId={res?.guest_id as number} side="back" fallbackUrl={idBackUrl} />
                </div>
              </div>

              <div>
                <label className="block text-[#525C56] mb-1">Front Desk Check-In Notes</label>
                <input
                  type="text"
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder="Key card issued, welcome tea served, late checkout noted..."
                  className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E0D6]">
              <div className="text-[#525C56]">
                Completing check-in marks Room <strong>{String(selectedRoomObj?.room_number || 'selected')}</strong> as <strong>Occupied</strong> &amp; saves verified Guest KYC.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-md border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-md bg-[#38A333] text-white font-semibold hover:bg-[#257521] cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" />
                  {submitting ? 'Completing Check-In...' : 'Complete Check-In & Save KYC'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

interface KycImagePreviewProps {
  guestId: number;
  side: 'front' | 'back';
  fallbackUrl?: string | null;
}

const KycImagePreview: React.FC<KycImagePreviewProps> = ({ guestId, side, fallbackUrl }) => {
  const { previewUrl, loading, error } = useKycPreview(guestId, side, fallbackUrl);

  if (loading) {
    return (
      <div className="h-32 w-full flex items-center justify-center border border-dashed border-[#C7C4B6] bg-[#FAFAF7]">
        <Loader2 className="w-5 h-5 animate-spin text-[#38A333]" />
        <span className="text-[10px] font-mono text-[#525C56] ml-2">Loading...</span>
      </div>
    );
  }

  if (error || !previewUrl) {
    return (
      <div className="h-20 flex items-center justify-center border border-dashed border-[#C7C4B6] bg-[#FAFAF7] text-[10px] text-[#525C56]">
        No scan uploaded
      </div>
    );
  }

  return (
    <img src={previewUrl} alt={`ID ${side === 'front' ? 'Front' : 'Back'}`} className="h-32 w-full object-contain rounded border border-[#E2E0D6] bg-white" />
  );
};

export default CheckInKycModal;
