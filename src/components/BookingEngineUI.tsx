import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Calendar,
  Check,
  Columns,
  Expand,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { pickLocalized, UI_COPY } from '../lib/i18n';
import type {
  AvailabilityResult,
  HotelSettings,
  LanguageCode,
  RoomType,
} from '../types/hospitality';
import { LightboxGallery, SafeHotelImage } from './LightboxGallery';
import { RoomComparisonModal } from './RoomComparisonModal';
import type { RebookGuestPayload } from './GuestPortalView';

interface BookingEngineUIProps {
  lang: LanguageCode;
  hotel: HotelSettings | null;
  initialCheckIn?: string;
  initialCheckOut?: string;
  initialRoomTypeId?: string;
  initialPromoCode?: string;
  initialGuestInfo?: RebookGuestPayload | null;
  initialAdults?: number;
  initialChildren?: number;
  initialRooms?: number;
  bookingSource?: 'direct_web' | 'google_hotels' | 'google_maps' | 'google_search' | string;
  mode?: 'book' | 'lookup' | 'confirmation';
  onLeaveReview?: (reference: string) => void;
}

function defaultDates() {
  const now = new Date();
  const inDate = new Date(now.getTime() + 86400000);
  const outDate = new Date(now.getTime() + 3 * 86400000);
  return {
    inStr: inDate.toISOString().slice(0, 10),
    outStr: outDate.toISOString().slice(0, 10),
  };
}

export const BookingEngineUI: React.FC<BookingEngineUIProps> = ({
  lang,
  hotel,
  initialCheckIn,
  initialCheckOut,
  initialRoomTypeId,
  initialPromoCode,
  initialGuestInfo,
  initialAdults = 2,
  initialChildren = 0,
  initialRooms = 1,
  bookingSource = 'direct_web',
  mode = 'book',
  onLeaveReview,
}) => {
  const defs = defaultDates();
  const [activeTab, setActiveTab] = useState<'book' | 'lookup'>(mode === 'lookup' ? 'lookup' : 'book');
  const [checkIn, setCheckIn] = useState(initialCheckIn || defs.inStr);
  const [checkOut, setCheckOut] = useState(initialCheckOut || defs.outStr);
  const [adults, setAdults] = useState(initialAdults);
  const [children, setChildren] = useState(initialChildren);
  const [roomsCount, setRoomsCount] = useState(initialRooms);
  const [promoCode, setPromoCode] = useState(initialPromoCode || '');
  const [promoMessage, setPromoMessage] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<AvailabilityResult[]>([]);

  const [compareOpen, setCompareOpen] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    images: { url: string; title?: string; caption?: string }[];
    index: number;
  } | null>(null);

  const openLightbox = (images: { url: string; title?: string; caption?: string }[], index = 0) => {
    setLightboxState({ images, index });
  };

  // Selection & Guest Checkout State
  const [selectedRoomType, setSelectedRoomType] = useState<RoomType | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<AvailabilityResult['rate_plans'][number] | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestCountry, setGuestCountry] = useState('Nepal');
  const [bookingType, setBookingType] = useState<'individual' | 'family' | 'group' | 'corporate'>('individual');
  const [paymentMethod, setPaymentMethod] = useState<'pay_at_hotel' | 'online' | 'bank' | 'card'>('pay_at_hotel');
  const [qrTxnRef, setQrTxnRef] = useState('');
  const [payQrUrl, setPayQrUrl] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<Record<string, unknown> | null>(null);
  const [voucherQrUrl, setVoucherQrUrl] = useState('');

  // Lookup / Manage Booking State
  const [lookupRef, setLookupRef] = useState('');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupResult, setLookupResult] = useState<Record<string, unknown> | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupStatusMsg, setLookupStatusMsg] = useState<string | null>(null);
  const [modRequests, setModRequests] = useState('');
  const [lookupQrUrl, setLookupQrUrl] = useState('');

  const t = UI_COPY[lang];

  const runSearch = async (targetRoomTypeId?: string, overridePromo?: string) => {
    setLoading(true);
    setError(null);
    setConfirmedBooking(null);
    try {
      const effectivePromo = (overridePromo !== undefined ? overridePromo : promoCode).trim();
      const qs = new URLSearchParams({
        check_in: checkIn,
        check_out: checkOut,
        adults: String(adults),
        children: String(children),
        rooms: String(roomsCount),
      });
      if (effectivePromo) qs.set('promo_code', effectivePromo);
      const res = await apiRequest<{ data: AvailabilityResult[] }>(`/api/v1/availability?${qs.toString()}`);
      setResults(res.data);

      if (targetRoomTypeId) {
        const match = res.data.find((r) => r.room_type.id === targetRoomTypeId);
        if (match) {
          const eligiblePlan = match.rate_plans.find((p) => p.eligible);
          if (eligiblePlan) {
            setSelectedRoomType(match.room_type);
            setSelectedPlan(eligiblePlan);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check availability');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialPromoCode) {
      setPromoCode(initialPromoCode);
      setPromoMessage(`${initialPromoCode}`);
    }
    if (activeTab === 'book') {
      runSearch(initialRoomTypeId, initialPromoCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, initialPromoCode]);

  useEffect(() => {
    if (!initialGuestInfo) return;
    if (initialGuestInfo.guestName) setGuestName(initialGuestInfo.guestName);
    if (initialGuestInfo.guestEmail) setGuestEmail(initialGuestInfo.guestEmail);
    if (initialGuestInfo.guestPhone) setGuestPhone(initialGuestInfo.guestPhone);
    if (initialGuestInfo.guestCountry) setGuestCountry(initialGuestInfo.guestCountry);
    if (initialGuestInfo.specialRequests) setSpecialRequests(initialGuestInfo.specialRequests);
  }, [initialGuestInfo]);

  // Generate Nepal Fonepay/eSewa/Khalti Payment QR when 'online' or 'bank' is selected
  useEffect(() => {
    if ((paymentMethod !== 'online' && paymentMethod !== 'bank') || !selectedPlan) {
      setPayQrUrl('');
      return;
    }
    const payload = JSON.stringify({
      merchant: 'HOTEL ANANDA PASHUPATI',
      account: hotel?.phone_primary || '+977-9802321916',
      currency: 'NPR',
      amount: selectedPlan.total_npr,
      dates: `${checkIn}..${checkOut}`,
      purpose: 'Direct Stay Deposit',
    });
    QRCode.toDataURL(payload, { width: 180, margin: 1, color: { dark: '#18201B', light: '#FFFFFF' } })
      .then(setPayQrUrl)
      .catch(() => setPayQrUrl(''));
  }, [paymentMethod, selectedPlan, hotel?.phone_primary, checkIn, checkOut]);

  // Generate Check-In QR for Confirmed Voucher
  useEffect(() => {
    if (!confirmedBooking?.reference) {
      setVoucherQrUrl('');
      return;
    }
    const voucherPayload = `${window.location.origin}/lookup?ref=${encodeURIComponent(String(confirmedBooking.reference))}`;
    QRCode.toDataURL(voucherPayload, { width: 160, margin: 1, color: { dark: '#18201B', light: '#FFFFFF' } })
      .then(setVoucherQrUrl)
      .catch(() => setVoucherQrUrl(''));
  }, [confirmedBooking]);

  // Generate Check-In QR for Lookup Result
  useEffect(() => {
    if (!lookupResult?.reference) {
      setLookupQrUrl('');
      return;
    }
    const voucherPayload = `${window.location.origin}/lookup?ref=${encodeURIComponent(String(lookupResult.reference))}`;
    QRCode.toDataURL(voucherPayload, { width: 150, margin: 1, color: { dark: '#18201B', light: '#FFFFFF' } })
      .then(setLookupQrUrl)
      .catch(() => setLookupQrUrl(''));
  }, [lookupResult]);

  const validatePromo = async () => {
    setPromoMessage(null);
    if (!promoCode.trim()) return;
    const nights = Math.max(
      1,
      Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000)
    );
    try {
      const res = await apiRequest<{ valid: boolean; promo?: { code: string; title: string; discount_percent: number } }>(
        '/api/v1/promotions/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code: promoCode.trim(), nights }),
        }
      );
      if (res.valid && res.promo) {
        setPromoMessage(`${res.promo.code}: ${res.promo.discount_percent}% (${res.promo.title})`);
        await runSearch(selectedRoomType?.id);
      }
    } catch (err) {
      setPromoMessage(err instanceof Error ? err.message : 'Promo code invalid');
    }
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomType || !selectedPlan) return;
    setSubmitting(true);
    setError(null);
    const idempKey = `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const combinedRequests = [
      specialRequests.trim(),
      qrTxnRef.trim() ? `[Payment Txn Ref: ${qrTxnRef.trim()}]` : '',
    ]
      .filter(Boolean)
      .join(' ');

    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>('/api/v1/bookings', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempKey },
        body: JSON.stringify({
          room_type_id: selectedRoomType.id,
          rate_plan_id: selectedPlan.rate_plan.id,
          check_in: checkIn,
          check_out: checkOut,
          adults,
          children,
          rooms_count: roomsCount,
          guest_name: guestName,
          guest_email: guestEmail,
          guest_phone: guestPhone,
          guest_country: guestCountry,
          special_requests: combinedRequests,
          promo_code: promoCode.trim() || null,
          payment_method: paymentMethod,
          payment_txn_ref: qrTxnRef.trim(),
          booking_type: bookingType,
          booking_source: ['google_hotels', 'google_maps', 'google_search'].includes(bookingSource)
            ? bookingSource
            : 'direct_web',
          lang,
        }),
      });
      setConfirmedBooking(res.data);
      setSelectedRoomType(null);
      setSelectedPlan(null);
      setQrTxnRef('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reservation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setLookupStatusMsg(null);
    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>(
        `/api/v1/bookings/${encodeURIComponent(lookupRef.trim())}?email=${encodeURIComponent(lookupEmail.trim())}`
      );
      setLookupResult(res.data);
      setModRequests(String(res.data.special_requests || ''));
    } catch (err) {
      setLookupResult(null);
      setLookupError(err instanceof Error ? err.message : 'Reservation not found');
    }
  };

  const handleModifyRequests = async () => {
    if (!lookupResult) return;
    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>(
        `/api/v1/bookings/${encodeURIComponent(String(lookupResult.reference))}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ email: lookupEmail.trim(), special_requests: modRequests }),
        }
      );
      setLookupResult((prev) => ({ ...(prev || {}), ...res.data }));
      setLookupStatusMsg(lang === 'ne' ? 'विशेष अनुरोध अद्यावधिक भयो।' : lang === 'hi' ? 'विशेष अनुरोध अपडेट हो गए।' : 'Special requests updated.');
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Modification failed');
    }
  };

  const handleCancelBooking = async () => {
    if (!lookupResult) return;
    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>(
        `/api/v1/bookings/${encodeURIComponent(String(lookupResult.reference))}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ email: lookupEmail.trim(), reason: 'Cancelled by guest online' }),
        }
      );
      setLookupResult((prev) => ({ ...(prev || {}), ...res.data }));
      setLookupStatusMsg(lang === 'ne' ? 'बुकिङ रद्द गरियो।' : lang === 'hi' ? 'आरक्षण रद्द कर दिया गया।' : 'Reservation cancelled and inventory released.');
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Cancellation failed');
    }
  };

  const currentStep = confirmedBooking ? 7 : selectedPlan ? 4 : results.length > 0 ? 2 : 1;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {lightboxState && (
        <LightboxGallery
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
        />
      )}
      {compareOpen && (
        <RoomComparisonModal
          roomTypes={results.map((r) => r.room_type)}
          lang={lang}
          onClose={() => setCompareOpen(false)}
          onSelectRoom={(id) => {
            setCompareOpen(false);
            const match = results.find((x) => x.room_type.id === id);
            const plan = match?.rate_plans.find((p) => p.eligible);
            if (match && plan) {
              setSelectedRoomType(match.room_type);
              setSelectedPlan(plan);
            }
          }}
        />
      )}

      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E0D6] pb-6 print:hidden">
        <div>
          <p className="text-xs font-medium text-[#1B6BB0]">{t.bookingKicker}</p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[#18201B] mt-1">
            {activeTab === 'book' ? t.reserveSanctuaryTitle : t.manageReservationTitle}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F3F1EA] rounded-lg border border-[#E2E0D6]">
            <button
              type="button"
              onClick={() => setActiveTab('book')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'book' ? 'bg-white text-[#18201B] shadow-sm' : 'text-[#525C56] hover:text-[#18201B]'
              }`}
            >
              {t.searchAndBookTab}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('lookup')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                activeTab === 'lookup' ? 'bg-[#EA580C] text-white shadow-sm' : 'text-[#EA580C] hover:bg-white'
              }`}
            >
              {t.bookingLookup}
            </button>
          </div>
        </div>
      </div>

      {/* Google Direct Booking Origin Banner */}
      {activeTab === 'book' && bookingSource.startsWith('google') && (
        <div className="rounded-lg border border-[#38A333]/35 bg-[#EEF7EE] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1E5E1A] print:hidden">
          <div className="flex items-center gap-2 font-medium">
            <ShieldCheck className="w-4 h-4 text-[#38A333] shrink-0" />
            <span>
              Official Direct Hotel Booking via{' '}
              {bookingSource === 'google_maps'
                ? 'Google Maps'
                : bookingSource === 'google_hotels'
                  ? 'Google Hotels'
                  : 'Google Search'}{' '}
              — Best Direct Rate Guaranteed (Zero OTA Commission)
            </span>
          </div>
          <span className="font-mono text-[11px] bg-white px-2 py-0.5 rounded border border-[#38A333]/30">
            Source: {bookingSource}
          </span>
        </div>
      )}

      {/* 7-Step Visual Booking Progress Bar */}
      {activeTab === 'book' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px] print:hidden">
          {[
            t.step1Label,
            t.step2Label,
            t.step3Label,
            t.step4Label,
            t.step5Label,
            t.step6Label,
            t.step7Label,
          ].map((label, idx) => {
            const stepNum = idx + 1;
            const active = currentStep >= stepNum;
            return (
              <div
                key={label}
                className={`px-2.5 py-2 rounded border text-center font-medium ${
                  active ? 'bg-[#EEF7EE] border-[#38A333]/40 text-[#257521]' : 'bg-white border-[#E2E0D6] text-[#525C56]'
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'book' ? (
        <>
          {/* Step 7: Official Printable Booking Voucher & VAT Summary */}
          {confirmedBooking && (
            <div className="bg-white border border-[#E2E0D6] rounded-xl overflow-hidden print:border print:shadow-none">
              <div className="bg-[#EEF7EE] border-b border-[#38A333]/25 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#38A333] text-white flex items-center justify-center">
                    <Check className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#257521]">{t.reservationConfirmedBadge}</p>
                    <h2 className="text-2xl font-semibold text-[#18201B]">
                      {t.referenceHeading} <span className="font-mono">{String(confirmedBooking.reference)}</span>
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-md bg-white border border-[#E2E0D6] text-xs font-medium text-[#18201B] hover:bg-[#F3F1EA] flex items-center gap-1.5 cursor-pointer print:hidden"
                >
                  <Printer className="w-3.5 h-3.5" /> {t.printConfirmation}
                </button>
              </div>

              <div className="p-6 grid lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <div className="h-48 rounded-lg overflow-hidden border border-[#E2E0D6] print:hidden">
                    <SafeHotelImage
                      src={
                        Array.isArray(confirmedBooking.room_type_images) && confirmedBooking.room_type_images[0]
                          ? String(confirmedBooking.room_type_images[0])
                          : '/assets/hotel/exterior/hero-facade-1.png'
                      }
                      alt="Confirmed Room Category"
                    />
                  </div>
                  <div className="flex items-center gap-4 p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6]">
                    {voucherQrUrl ? (
                      <img src={voucherQrUrl} alt="Check-in QR" className="w-24 h-24 rounded border border-[#E2E0D6] bg-white p-1 shrink-0" />
                    ) : (
                      <div className="w-24 h-24 flex items-center justify-center bg-white rounded border border-[#E2E0D6]">
                        <QrCode className="w-7 h-7 text-[#525C56]" />
                      </div>
                    )}
                    <div className="text-xs space-y-1">
                      <div className="font-semibold text-[#18201B]">{t.officialVoucherTitle}</div>
                      <p className="text-[#525C56]">{t.scanCheckInQr}</p>
                      <div className="font-mono text-[#1B6BB0] font-semibold">{String(confirmedBooking.reference)}</div>
                    </div>
                  </div>
                  <div className="text-xs text-[#525C56]">
                    <strong className="text-[#18201B]">{hotel?.name || 'Hotel Ananda Pashupati'}</strong>
                    <div>{hotel?.address || 'Tilganga-08, Pashupatinath Area, Kathmandu'}</div>
                    <div className="font-mono mt-1">
                      {t.frontDeskLabel}: {hotel?.phone_front_desk || '+977-9802311758'} · {hotel?.email || 'info@hotelanand.com'}
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 space-y-5">
                  <div className="grid sm:grid-cols-3 gap-4 text-sm bg-[#FAFAF7] p-4 rounded-lg border border-[#E2E0D6]">
                    <div>
                      <div className="text-xs text-[#525C56]">{t.guestNameLabel}</div>
                      <div className="font-medium text-[#18201B]">{String(confirmedBooking.guest_name)}</div>
                      <div className="text-xs text-[#525C56] font-mono">{String(confirmedBooking.guest_email)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#525C56]">{t.arrivalDepartureLabel}</div>
                      <div className="font-medium font-mono tabular-nums text-[#18201B]">
                        {String(confirmedBooking.check_in)} → {String(confirmedBooking.check_out)}
                      </div>
                      <div className="text-xs text-[#525C56] tabular-nums">
                        {String(confirmedBooking.nights)} night(s) · {String(confirmedBooking.adults)}A / {String(confirmedBooking.children)}C
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[#525C56]">{t.totalPaymentStatusLabel}</div>
                      <div className="text-lg font-semibold font-mono tabular-nums text-[#18201B]">
                        NPR {Number(confirmedBooking.total_npr).toLocaleString()}
                      </div>
                      <div className="text-xs text-[#1B6BB0] capitalize">
                        {String(confirmedBooking.payment_status)} · {String(confirmedBooking.payment_method).replace(/_/g, ' ')}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-lg border border-[#E2E0D6] text-xs space-y-1.5">
                    <div className="font-semibold text-[#18201B]">{t.taxesLabel} &amp; Folio Summary</div>
                    <div className="flex justify-between text-[#525C56]">
                      <span>{t.roomSubtotalLabel}</span>
                      <span className="font-mono tabular-nums">NPR {Number(confirmedBooking.subtotal_npr || 0).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-[#525C56]">
                      <span>{t.taxesLabel} ({hotel?.tax_rate_percent ?? 13}%)</span>
                      <span className="font-mono tabular-nums">NPR {Number(confirmedBooking.tax_npr || 0).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-[#18201B] border-t border-[#E2E0D6] pt-1.5">
                      <span>{t.estimatedTotalLabel}</span>
                      <span className="font-mono tabular-nums">NPR {Number(confirmedBooking.total_npr).toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs print:hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setLookupRef(String(confirmedBooking.reference));
                        setLookupEmail(String(confirmedBooking.guest_email));
                        setActiveTab('lookup');
                      }}
                      className="px-4 py-2 rounded-md bg-[#EA580C] text-white font-semibold hover:bg-[#C2410C] cursor-pointer"
                    >
                      {t.manageCancelBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmedBooking(null);
                        runSearch();
                      }}
                      className="px-4 py-2 rounded-md border border-[#E2E0D6] bg-white text-[#18201B] hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      {t.bookAnotherRoomBtn}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 1: Visual Search Strip */}
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 grid grid-cols-1 md:grid-cols-6 gap-4 items-end print:hidden">
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.checkIn}</label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-[#525C56] absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.checkOut}</label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-[#525C56] absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.adults} / {t.children}</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={adults}
                  onChange={(e) => setAdults(Math.max(1, Number(e.target.value)))}
                  aria-label={t.adults}
                  className="w-1/2 px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={children}
                  onChange={(e) => setChildren(Math.max(0, Number(e.target.value)))}
                  aria-label={t.children}
                  className="w-1/2 px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.roomsCount}</label>
              <input
                type="number"
                min={1}
                max={10}
                value={roomsCount}
                onChange={(e) => setRoomsCount(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.promoCode}</label>
              <div className="flex gap-1">
                <input
                  type="text"
                  placeholder="ANANDA10"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={validatePromo}
                  className="px-2.5 py-2 text-xs font-medium bg-[#EDF4FA] text-[#1B6BB0] border border-[#1B6BB0]/20 rounded-md hover:bg-[#1B6BB0] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t.applyBtn}
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => runSearch()}
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-md bg-[#38A333] text-white text-sm font-medium hover:bg-[#257521] transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              {loading ? t.checkingBtn : t.searchAvailability}
            </button>
          </div>

          {promoMessage && <p className="text-xs text-[#1B6BB0] font-medium">{promoMessage}</p>}
          {error && <div className="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">{error}</div>}

          {/* Steps 2 & 3 OR Step 4-6 Checkout */}
          {selectedRoomType && selectedPlan ? (
            <form onSubmit={handleConfirmBooking} className="grid lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-4">
                  <h2 className="text-2xl font-semibold text-[#18201B]">{t.step4Heading}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRoomType(null);
                      setSelectedPlan(null);
                    }}
                    className="text-xs text-[#1B6BB0] hover:underline cursor-pointer"
                  >
                    {t.changeRoomBtn}
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#525C56] mb-1">{t.fullNameReq}</label>
                    <input required value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="e.g. Sita Sharma" className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525C56] mb-1">{t.emailLabel} *</label>
                    <input required type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="guest@example.com" className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525C56] mb-1">{t.phoneWhatsappLabel} *</label>
                    <input required value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="+977-98..." className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525C56] mb-1">{t.cityCountryLabel}</label>
                    <input value={guestCountry} onChange={(e) => setGuestCountry(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525C56] mb-1">{t.stayCategoryLabel}</label>
                    <select value={bookingType} onChange={(e) => setBookingType(e.target.value as typeof bookingType)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md">
                      <option value="individual">Individual / Pilgrim</option>
                      <option value="family">Family Stay</option>
                      <option value="group">Pilgrimage / Group</option>
                      <option value="corporate">Corporate / Business</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525C56] mb-1">{t.paymentOptionLabel}</label>
                    <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md">
                      <option value="pay_at_hotel">{t.payAtHotelOpt}</option>
                      <option value="online">{t.onlineQrOpt}</option>
                      <option value="bank">{t.bankOpt}</option>
                      <option value="card">{t.cardOpt}</option>
                    </select>
                  </div>
                </div>

                {/* Live Nepal Digital QR Payment Box (eSewa / Khalti / Fonepay / Bank) */}
                {(paymentMethod === 'online' || paymentMethod === 'bank') && (
                  <div className="p-4 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 flex flex-wrap items-center gap-4">
                    {payQrUrl && (
                      <img
                        src={payQrUrl}
                        alt="Nepal Fonepay / eSewa / Khalti QR"
                        className="w-28 h-28 rounded-md bg-white p-1.5 border border-[#E2E0D6] shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-[200px] space-y-2 text-xs">
                      <div className="font-semibold text-[#124C80]">{t.qrPayTitle}</div>
                      <p className="text-[#525C56]">{t.qrPaySubtitle}</p>
                      <div className="font-mono font-semibold text-[#18201B]">
                        NPR {selectedPlan.total_npr.toLocaleString()} · {hotel?.phone_primary || '+977-9802321916'}
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#525C56] mb-1">{t.qrTxnRefLabel}</label>
                        <input
                          value={qrTxnRef}
                          onChange={(e) => setQrTxnRef(e.target.value)}
                          placeholder="e.g. ESEWA-9841... / FONEPAY-..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E0D6] rounded font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.specialRequestsLabel}</label>
                  <textarea rows={3} value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-5 rounded-md bg-[#38A333] text-white text-sm font-semibold hover:bg-[#257521] transition-colors cursor-pointer"
                >
                  {submitting ? t.securingInventoryBtn : t.confirmReservationBtn}
                </button>
              </div>

              {/* Step 5: Pricing & Policy Review */}
              <aside className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
                <div className="h-44 overflow-hidden bg-[#F3F1EA]">
                  <SafeHotelImage src={selectedRoomType.images[0]} alt={pickLocalized(selectedRoomType.name, lang)} />
                </div>
                <div className="p-6 space-y-4">
                  <div>
                    <div className="text-xs text-[#1B6BB0] font-medium">{t.step5Heading}</div>
                    <h3 className="text-xl font-semibold text-[#18201B] mt-0.5">{pickLocalized(selectedRoomType.name, lang)}</h3>
                    <p className="text-xs text-[#525C56]">{pickLocalized(selectedPlan.rate_plan.name, lang)}</p>
                  </div>

                  <div className="border-t border-[#E2E0D6] pt-3 space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[#525C56]">{t.datesLabel}</span>
                      <span className="font-mono tabular-nums text-[#18201B]">{checkIn} → {checkOut}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#525C56]">{t.roomsGuestsLabel}</span>
                      <span className="tabular-nums text-[#18201B]">{roomsCount} · {adults}A / {children}C</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#525C56]">{t.roomSubtotalLabel}</span>
                      <span className="font-mono tabular-nums">NPR {selectedPlan.subtotal_npr.toLocaleString()}</span>
                    </div>
                    {selectedPlan.discount_npr > 0 && (
                      <div className="flex justify-between text-[#257521]">
                        <span>{t.promoDiscountLabel}</span>
                        <span className="font-mono tabular-nums">- NPR {selectedPlan.discount_npr.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-[#525C56]">
                        {t.taxesLabel} ({hotel?.tax_rate_percent ?? 13}%)
                      </span>
                      <span className="font-mono tabular-nums">NPR {selectedPlan.tax_npr.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between border-t border-[#E2E0D6] pt-2 text-base font-semibold text-[#18201B]">
                      <span>{t.estimatedTotalLabel}</span>
                      <span className="font-mono tabular-nums">NPR {selectedPlan.total_npr.toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-md text-xs text-[#525C56] space-y-1.5">
                    <div className="flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#38A333] shrink-0 mt-0.5" />
                      <span>
                        {selectedPlan.rate_plan.refundable ? t.flexiblePolicyText : t.nonRefundablePolicyText}
                      </span>
                    </div>
                    <div>{t.standardTariffFootnote}</div>
                  </div>
                </div>
              </aside>
            </form>
          ) : (
            <div className="space-y-6">
              {results.length > 0 && (
                <div className="flex items-center justify-between">
                  <div className="text-xs text-[#525C56]">
                    {t.showingCatsPrefix} {results.length} {t.roomCatsSuffix}
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompareOpen(true)}
                    className="px-3.5 py-1.5 rounded-md border border-[#E2E0D6] bg-white text-xs font-medium text-[#18201B] hover:bg-[#F3F1EA] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Columns className="w-3.5 h-3.5" /> {t.compareRooms}
                  </button>
                </div>
              )}

              {results.map((item) => (
                <div key={item.room_type.id} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden grid lg:grid-cols-12">
                  <div className="lg:col-span-4 bg-[#F3F1EA] flex flex-col">
                    <div
                      onClick={() =>
                        openLightbox(
                          item.room_type.images.map((url, idx) => ({
                            url,
                            title: `${pickLocalized(item.room_type.name, lang)} · ${idx + 1}`,
                          })),
                          0
                        )
                      }
                      className="h-56 lg:flex-1 relative cursor-pointer group overflow-hidden"
                    >
                      <SafeHotelImage
                        src={item.room_type.images[0]}
                        alt={pickLocalized(item.room_type.name, lang)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded bg-black/70 text-white text-[11px] flex items-center gap-1">
                        <Expand className="w-3 h-3" /> {item.room_type.images.length} {t.photosCount}
                      </span>
                    </div>
                    {item.room_type.images.length > 1 && (
                      <div className="grid grid-cols-4 gap-1 p-1 bg-white border-t border-[#E2E0D6]">
                        {item.room_type.images.slice(0, 4).map((url, idx) => (
                          <button
                            key={`${url}-${idx}`}
                            type="button"
                            onClick={() =>
                              openLightbox(
                                item.room_type.images.map((u, k) => ({ url: u, title: `${pickLocalized(item.room_type.name, lang)} · ${k + 1}` })),
                                idx
                              )
                            }
                            className="h-12 overflow-hidden rounded border border-[#E2E0D6] cursor-pointer"
                          >
                            <SafeHotelImage src={url} alt="" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-8 p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E0D6] pb-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-[#525C56]">
                          <Users className="w-3.5 h-3.5" />
                          <span className="tabular-nums">{t.maxGuestsLabel} {item.room_type.max_occupancy} {t.guestsUnit}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.room_type.bed_configuration}</span>
                        </div>
                        <h3 className="text-2xl font-semibold text-[#18201B] mt-1">{pickLocalized(item.room_type.name, lang)}</h3>
                        <p className="text-xs text-[#525C56] mt-1">{pickLocalized(item.room_type.description, lang)}</p>
                      </div>
                      <div className="text-right space-y-1">
                        <span className={`block text-xs font-medium tabular-nums ${item.available_rooms > 0 ? 'text-[#257521]' : 'text-red-700'}`}>
                          {item.available_rooms > 0 ? `${item.available_rooms} ${t.availableRooms}` : t.soldOut}
                        </span>
                        {item.dynamic_pricing && item.dynamic_pricing.badges.length > 0 && (
                          <div className="text-[11px] font-medium text-[#1B6BB0]">
                            {item.dynamic_pricing.badges.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-[#E2E0D6]">
                      {item.rate_plans.map((rp) => (
                        <div key={rp.rate_plan.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                          <div>
                            <div className="font-medium text-sm text-[#18201B]">{pickLocalized(rp.rate_plan.name, lang)}</div>
                            <div className="text-xs text-[#525C56]">{pickLocalized(rp.rate_plan.description, lang)}</div>
                            {!rp.eligible && rp.ineligible_reason && (
                              <div className="text-xs text-red-700 mt-0.5">{rp.ineligible_reason}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <div className="text-lg font-semibold font-mono tabular-nums text-[#18201B]">
                                NPR {rp.total_npr.toLocaleString()}
                              </div>
                              <div className="text-[11px] text-[#525C56] tabular-nums">
                                {rp.base_nightly_npr && rp.base_nightly_npr !== rp.nightly_rate_npr ? (
                                  <>
                                    <span className="line-through mr-1">NPR {rp.base_nightly_npr.toLocaleString()}</span>
                                    <span className="text-[#18201B] font-mono">NPR {rp.nightly_rate_npr.toLocaleString()}/night</span>
                                    {' · '}
                                  </>
                                ) : null}
                                {item.nights} {t.nightsTaxIncl}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!rp.eligible}
                              onClick={() => {
                                setSelectedRoomType(item.room_type);
                                setSelectedPlan(rp);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`px-4 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                rp.eligible
                                  ? 'bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer'
                                  : 'bg-[#E2E0D6] text-[#525C56] cursor-not-allowed'
                              }`}
                            >
                              {rp.eligible ? t.selectRate : t.unavailableBtn}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Lookup / Manage Booking View + Printable Check-In Voucher */
        <div className="max-w-3xl space-y-6">
          <form onSubmit={handleLookup} className="bg-white border border-[#E2E0D6] rounded-lg p-6 grid sm:grid-cols-3 gap-4 items-end print:hidden">
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.bookingRefInputLabel}</label>
              <input required placeholder="HAP-2026-1001" value={lookupRef} onChange={(e) => setLookupRef(e.target.value.toUpperCase())} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md font-mono uppercase" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.guestEmailInputLabel}</label>
              <input required type="email" placeholder="guest@example.com" value={lookupEmail} onChange={(e) => setLookupEmail(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
            </div>
            <button type="submit" className="py-2.5 px-4 rounded-md bg-[#EA580C] text-white text-sm font-semibold hover:bg-[#C2410C] cursor-pointer">
              {t.retrieveBookingBtn}
            </button>
          </form>

          {lookupError && <div className="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">{lookupError}</div>}
          {lookupStatusMsg && <div className="p-4 bg-[#EEF7EE] border border-[#38A333]/30 rounded-md text-sm text-[#257521]">{lookupStatusMsg}</div>}

          {lookupResult && (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-5 print:border">
              <div className="flex flex-wrap justify-between items-start gap-4 border-b border-[#E2E0D6] pb-4">
                <div>
                  <div className="text-xs text-[#525C56]">{t.referenceHeading} {String(lookupResult.reference)}</div>
                  <h2 className="text-2xl font-semibold text-[#18201B]">{String(lookupResult.guest_name)}</h2>
                  <div className="text-xs font-mono text-[#525C56] mt-1 tabular-nums">
                    {String(lookupResult.check_in)} → {String(lookupResult.check_out)} ({String(lookupResult.nights)} nights)
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <div className="text-xs font-semibold uppercase text-[#1B6BB0]">{String(lookupResult.status)}</div>
                  <div className="text-lg font-semibold font-mono tabular-nums text-[#18201B]">
                    NPR {Number(lookupResult.total_npr).toLocaleString()}
                  </div>
                  <div className="text-xs text-[#525C56]">
                    Paid: NPR {Number(lookupResult.paid_npr).toLocaleString()} ({String(lookupResult.payment_status)})
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6]">
                <div className="flex items-center gap-3">
                  {lookupQrUrl && (
                    <img src={lookupQrUrl} alt="Reservation QR" className="w-20 h-20 rounded bg-white p-1 border border-[#E2E0D6]" />
                  )}
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-[#18201B]">{t.officialVoucherTitle}</div>
                    <div className="text-[#525C56]">{hotel?.name || 'Hotel Ananda Pashupati'} · {hotel?.phone_front_desk || '+977-9802311758'}</div>
                    <div className="font-mono text-[#1B6BB0]">{String(lookupResult.reference)}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 rounded-md bg-white border border-[#E2E0D6] text-xs font-medium text-[#18201B] hover:bg-[#F3F1EA] flex items-center gap-1.5 cursor-pointer print:hidden"
                >
                  <Printer className="w-3.5 h-3.5" /> {t.printConfirmation}
                </button>
              </div>

              {String(lookupResult.status) === 'checked_out' && onLeaveReview && (
                <div className="p-4 rounded-md bg-[#EEF7EE] border border-[#38A333]/30 flex flex-wrap items-center justify-between gap-3 print:hidden">
                  <div>
                    <div className="text-sm font-semibold text-[#18201B]">{t.thankYouStayTitle}</div>
                    <p className="text-xs text-[#525C56]">{t.thankYouStaySub}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLeaveReview(String(lookupResult.reference))}
                    className="px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] cursor-pointer"
                  >
                    {t.leaveVerifiedReviewBtn} →
                  </button>
                </div>
              )}

              {!['cancelled', 'checked_out', 'no_show'].includes(String(lookupResult.status)) && (
                <div className="space-y-3 print:hidden">
                  <label className="block text-xs font-medium text-[#525C56]">{t.updateRequestsLabel}</label>
                  <textarea rows={2} value={modRequests} onChange={(e) => setModRequests(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                  <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={handleModifyRequests} className="px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] cursor-pointer">
                      {t.saveChangesBtn}
                    </button>
                    <button type="button" onClick={handleCancelBooking} className="px-4 py-2 rounded-md border border-red-300 text-red-700 text-xs font-medium hover:bg-red-50 cursor-pointer">
                      {t.cancelReservationBtn}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
