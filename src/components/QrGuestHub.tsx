import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, Check, CheckCircle2, ChefHat, Clock, Copy, Eye, EyeOff, Minus, Phone, Plus, QrCode, ShoppingBag, Star, Truck, Utensils, Wifi } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { pickLocalized, UI_COPY } from '../lib/i18n';
import type { HotelSettings, LanguageCode, RestaurantMenuItem, RoomWifiPayload } from '../types/hospitality';

interface QrGuestHubProps {
  lang: LanguageCode;
  hotel: HotelSettings | null;
  menu: RestaurantMenuItem[];
  initialRoom?: string;
  initialTable?: string;
  onReviewSubmitted?: () => void;
}

const SERVICE_CATEGORIES: Record<LanguageCode, { id: string; label: string }[]> = {
  en: [
    { id: 'towels', label: 'Fresh Towels & Linen' },
    { id: 'water', label: 'Drinking Water Bottles' },
    { id: 'housekeeping', label: 'Room Cleaning / Housekeeping' },
    { id: 'laundry', label: 'Laundry Pickup' },
    { id: 'airport_transfer', label: 'Tribhuvan Airport Transfer' },
    { id: 'room_assistance', label: 'Room / Electrical Assistance' },
    { id: 'wifi_issue', label: 'Wi-Fi Slow / Connectivity Issue' },
    { id: 'transportation', label: 'Local Sightseeing / Taxi' },
    { id: 'general', label: 'General Reception Inquiry' },
  ],
  ne: [
    { id: 'towels', label: 'सफा तौलिया र तन्ना' },
    { id: 'water', label: 'पिउने पानी बोतल' },
    { id: 'housekeeping', label: 'कोठा सरसफाइ / हाउसकिपिङ' },
    { id: 'laundry', label: 'लन्ड्री पिकअप' },
    { id: 'airport_transfer', label: 'त्रिभुवन विमानस्थल यातायात' },
    { id: 'room_assistance', label: 'कोठा / बिजुली सहायता' },
    { id: 'wifi_issue', label: 'Wi-Fi ढिलो / जडान समस्या' },
    { id: 'transportation', label: 'स्थानीय भ्रमण / ट्याक्सी' },
    { id: 'general', label: 'रिसेप्सन सामान्य सोधपुछ' },
  ],
  hi: [
    { id: 'towels', label: 'ताज़ा तौलिए व लिनेन' },
    { id: 'water', label: 'पीने के पानी की बोतलें' },
    { id: 'housekeeping', label: 'रूम सफाई / हाउसकीपिंग' },
    { id: 'laundry', label: 'लॉन्ड्री पिकअप' },
    { id: 'airport_transfer', label: 'त्रिभुवन एयरपोर्ट ट्रांसफर' },
    { id: 'room_assistance', label: 'रूम / इलेक्ट्रिकल सहायता' },
    { id: 'wifi_issue', label: 'Wi-Fi धीमा / कनेक्शन समस्या' },
    { id: 'transportation', label: 'स्थानीय दर्शन / टैक्सी' },
    { id: 'general', label: 'सामान्य रिसेप्शन सहायता' },
  ],
};

export const QrGuestHub: React.FC<QrGuestHubProps> = ({ lang, hotel, menu, initialRoom = '303', initialTable = '', onReviewSubmitted }) => {
  const t = UI_COPY[lang];
  const categories = SERVICE_CATEGORIES[lang] || SERVICE_CATEGORIES.en;

  const [roomNumber, setRoomNumber] = useState(initialRoom);
  const [guestName, setGuestName] = useState('');
  const [category, setCategory] = useState('water');
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [roomWifi, setRoomWifi] = useState<RoomWifiPayload | null>(null);
  const [wifiQrUrl, setWifiQrUrl] = useState<string>('');
  const [showPass, setShowPass] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);
  const [reportingWifi, setReportingWifi] = useState(false);

  const [revName, setRevName] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revComment, setRevComment] = useState('');
  const [revSaving, setRevSaving] = useState(false);
  const [revDoneMsg, setRevDoneMsg] = useState<string | null>(null);

  // Guest Food Self-Order & Live Tracker State
  const [foodOrderType, setFoodOrderType] = useState<'dine_in' | 'room_service' | 'takeaway' | 'local_delivery'>(
    initialTable ? 'dine_in' : 'room_service'
  );
  const [tableNo, setTableNo] = useState(initialTable || 'T1');
  const [foodCat, setFoodCat] = useState('all');
  const [foodSatvikOnly, setFoodSatvikOnly] = useState(false);
  const [foodCart, setFoodCart] = useState<{ item: RestaurantMenuItem; qty: number }[]>([]);
  const [foodNotes, setFoodNotes] = useState('');
  const [foodGuestName, setFoodGuestName] = useState('');
  const [foodPhone, setFoodPhone] = useState('');
  const [foodAddress, setFoodAddress] = useState('');
  const [postFolio, setPostFolio] = useState(false);
  const [bookingRefInput, setBookingRefInput] = useState('');
  const [placingFood, setPlacingFood] = useState(false);
  const [foodError, setFoodError] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<{
    id: number;
    bill_number: string;
    verifier: string;
    status: string;
    delivery_status: string;
    assigned_runner: string;
    total_npr: number;
    charge_to_room: boolean;
  } | null>(null);

  useEffect(() => {
    const targetUrl =
      foodOrderType === 'dine_in'
        ? `${window.location.origin}/?view=qr&table=${encodeURIComponent(tableNo)}`
        : `${window.location.origin}/?view=qr&room=${encodeURIComponent(roomNumber)}`;
    QRCode.toDataURL(targetUrl, {
      width: 200,
      margin: 2,
      color: { dark: '#18201B', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [roomNumber, tableNo, foodOrderType]);

  // Live poll guest order status while active
  useEffect(() => {
    if (!trackedOrder || (trackedOrder.status === 'served' && trackedOrder.delivery_status === 'delivered')) return;
    const poll = window.setInterval(() => {
      void apiRequest<{ data: typeof trackedOrder }>(
        `/api/v1/public/restaurant/orders/${trackedOrder.id}?verifier=${encodeURIComponent(trackedOrder.verifier)}`
      )
        .then((res) => {
          if (res.data) {
            setTrackedOrder((prev) => (prev ? { ...prev, ...res.data } : res.data));
          }
        })
        .catch(() => {});
    }, 8000);
    return () => window.clearInterval(poll);
  }, [trackedOrder]);

  useEffect(() => {
    let active = true;
    apiRequest<{ data: RoomWifiPayload }>(`/api/v1/public/wifi-for-room?room=${encodeURIComponent(roomNumber)}`)
      .then(async (resp) => {
        if (!active) return;
        setRoomWifi(resp.data);
        if (resp.data?.qr_payload) {
          const wqr = await QRCode.toDataURL(resp.data.qr_payload, {
            width: 180,
            margin: 1,
            color: { dark: '#18201B', light: '#FFFFFF' },
          });
          if (active) setWifiQrUrl(wqr);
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
  }, [roomNumber]);

  const handleOneTapWifiIssue = async () => {
    setReportingWifi(true);
    setError(null);
    setSubmittedId(null);
    try {
      const res = await apiRequest<{ data: { id: number } }>('/api/v1/qr/requests', {
        method: 'POST',
        body: JSON.stringify({
          room_number: roomNumber,
          guest_name: guestName.trim() || `Room ${roomNumber} Guest`,
          category: 'wifi_issue',
          priority: 'high',
          details: `Slow or disconnected Wi-Fi reported on ${roomWifi?.zone_name || `Room ${roomNumber}`} (${roomWifi?.ssid || 'Hotel Wi-Fi'}).`,
        }),
      });
      setSubmittedId(res.data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send Wi-Fi alert');
    } finally {
      setReportingWifi(false);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSubmittedId(null);
    try {
      const res = await apiRequest<{ data: { id: number } }>('/api/v1/qr/requests', {
        method: 'POST',
        body: JSON.stringify({
          room_number: roomNumber,
          guest_name: guestName.trim() || 'In-House Guest',
          category,
          priority,
          details,
        }),
      });
      setSubmittedId(res.data.id);
      setDetails('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQrFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setRevSaving(true);
    setRevDoneMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/reviews', {
        method: 'POST',
        body: JSON.stringify({
          guest_name: revName.trim() || `Room ${roomNumber} Guest`,
          origin: `Room ${roomNumber}`,
          rating_overall: revRating,
          title: `Stay Feedback · Room ${roomNumber}`,
          comment: revComment,
          source: 'qr_hub',
          lang,
        }),
      });
      setRevDoneMsg(res.message);
      setRevComment('');
      onReviewSubmitted?.();
    } catch (err) {
      setRevDoneMsg(err instanceof Error ? err.message : 'Unable to submit feedback');
    } finally {
      setRevSaving(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      <div className="border-b border-[#E2E0D6] pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#1B6BB0]">{t.qrHubKicker}</p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[#18201B] mt-1">{t.qrHubTitle}</h1>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-[#525C56]">{t.roomNoLabel}</label>
          <select
            value={roomNumber}
            onChange={(e) => setRoomNumber(e.target.value)}
            className="px-3 py-2 text-sm font-mono bg-white border border-[#E2E0D6] rounded-md"
          >
            {['101', '102', '103', '104', '201', '202', '203', '204', '205', '301', '302', '303', '304', '305', '306', '401', '402', '403', '501', '502'].map((rm) => (
              <option key={rm} value={rm}>{rm}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-8">
        <form onSubmit={handleSubmitRequest} className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4">
          <h2 className="text-2xl font-semibold text-[#18201B]">{t.requestServiceTitle}</h2>
          <p className="text-sm text-[#525C56]">{t.requestServiceSub}</p>

          {submittedId && (
            <div className="p-3.5 rounded-md bg-[#EEF7EE] border border-[#38A333]/30 text-sm text-[#257521] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              #{submittedId} · Room {roomNumber}
            </div>
          )}
          {error && <p className="text-xs text-red-700">{error}</p>}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.serviceTypeLabel}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{t.priorityLabel}</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
                className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
              >
                <option value="normal">{t.priorityStandard}</option>
                <option value="high">{t.priorityHigh}</option>
                <option value="urgent">{t.priorityUrgent}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#525C56] mb-1">{t.guestNameOptional}</label>
            <input
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#525C56] mb-1">{t.notesQtyTiming}</label>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 text-sm font-medium rounded-md bg-[#38A333] text-white hover:bg-[#257521] transition-colors cursor-pointer"
          >
            {submitting ? t.sendingRequestBtn : t.sendRequestBtn}
          </button>
        </form>

        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex items-center gap-5">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt={`Room ${roomNumber} QR Code`} className="w-28 h-28 border border-[#E2E0D6] rounded" />
            ) : (
              <div className="w-28 h-28 flex items-center justify-center bg-[#F3F1EA] rounded">
                <QrCode className="w-8 h-8 text-[#525C56]" />
              </div>
            )}
            <div className="space-y-1">
              <div className="text-xs font-medium text-[#1B6BB0]">{t.printableQrTitle}</div>
              <div className="text-lg font-semibold font-mono text-[#18201B]">
                {t.roomNoLabel} {roomNumber}
              </div>
              <p className="text-xs text-[#525C56] leading-relaxed">{t.scanPhoneNote}</p>
            </div>
          </div>

          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-sm">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Wifi className="w-4 h-4 text-[#1B6BB0] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-medium text-[#1B6BB0]">
                      {roomWifi?.zone_name || t.wifiTitle}
                    </div>
                    <div className="font-semibold text-[#18201B] font-mono text-sm">
                      {roomWifi?.ssid || hotel?.wifi_ssid || 'Ananda_Guest_WiFi'}
                    </div>
                    <div className="text-[11px] text-[#525C56]">
                      {roomWifi?.band || 'Dual-Band 2.4/5GHz'} · {roomWifi?.security_type || 'WPA2/WPA3'}
                    </div>
                  </div>
                </div>
                {wifiQrUrl && (
                  <div className="text-center shrink-0">
                    <img src={wifiQrUrl} alt="Scan to Join Wi-Fi" className="w-16 h-16 border border-[#E2E0D6] rounded bg-white p-0.5" />
                    <div className="text-[10px] font-mono text-[#525C56] mt-0.5">Scan to Join</div>
                  </div>
                )}
              </div>

              {roomWifi?.password && (
                <div className="p-2.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-[#525C56]">Password: </span>
                    <strong className="font-mono text-[#18201B]">{showPass ? roomWifi.password : '••••••••••'}</strong>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      {showPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      {showPass ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(roomWifi.password);
                        setCopiedPass(true);
                        setTimeout(() => setCopiedPass(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] cursor-pointer"
                    >
                      {copiedPass ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedPass ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              {roomWifi && roomWifi.public_zones.length > 0 && (
                <div className="text-[11px] text-[#525C56] space-y-1">
                  <div className="font-medium text-[#18201B]">Lobby, Dining &amp; Banquet Networks:</div>
                  <div className="grid grid-cols-1 gap-1">
                    {roomWifi.public_zones.map((pz) => (
                      <div key={pz.zone_code} className="flex items-center justify-between bg-[#FAFAF7] px-2.5 py-1 rounded border border-[#E2E0D6]/70">
                        <span className="truncate mr-2">{pz.zone_name}</span>
                        <span className="font-mono text-[#18201B] shrink-0">
                          {pz.ssid} / {pz.password}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={reportingWifi}
                onClick={() => void handleOneTapWifiIssue()}
                className="w-full py-2 px-3 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {reportingWifi ? 'Notifying IT & Front Desk...' : 'Report Slow / Disconnected Floor Wi-Fi'}
              </button>
            </div>
            <div className="flex items-start gap-3 pt-3 border-t border-[#E2E0D6]">
              <Clock className="w-4 h-4 text-[#38A333] mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-[#18201B]">{t.checkoutBreakfastTitle}</div>
                <p className="text-xs text-[#525C56] mt-0.5 tabular-nums">
                  {t.checkoutTimePrefix}: {hotel?.checkout_time || '12:00'} · {t.dailyDiningHours}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 pt-3 border-t border-[#E2E0D6]">
              <Phone className="w-4 h-4 text-[#1B6BB0] mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-[#18201B]">{t.frontDeskWhatsappTitle}</div>
                <p className="text-xs text-[#525C56] mt-0.5 font-mono tabular-nums">
                  {hotel?.phone_front_desk || '+977-9802311758'} · {hotel?.phone_primary || '+977-9802321916'}
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleQrFeedback} className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#18201B]">{t.rateCurrentStayTitle}</h3>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRevRating(star)}
                    className="p-0.5 cursor-pointer"
                    aria-label={`${star} stars`}
                  >
                    <Star className={`w-4 h-4 ${star <= revRating ? 'fill-amber-500 text-amber-500' : 'text-gray-300'}`} />
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              value={revName}
              onChange={(e) => setRevName(e.target.value)}
              placeholder={t.guestNameOptional}
              className="w-full px-3 py-1.5 text-xs bg-[#FAFAF7] border border-[#E2E0D6] rounded"
            />
            <textarea
              required
              minLength={10}
              rows={2}
              value={revComment}
              onChange={(e) => setRevComment(e.target.value)}
              placeholder={t.yourReviewReq}
              className="w-full px-3 py-1.5 text-xs bg-[#FAFAF7] border border-[#E2E0D6] rounded"
            />
            {revDoneMsg && <p className="text-xs text-[#257521]">{revDoneMsg}</p>}
            <button
              type="submit"
              disabled={revSaving}
              className="w-full py-2 text-xs font-medium rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] cursor-pointer"
            >
              {revSaving ? t.sendingFeedbackBtn : t.submitStayFeedbackBtn}
            </button>
          </form>
        </div>
      </div>

      {/* Interactive Table QR / Room Service / Delivery Self-Order Hub */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E2E0D6]">
          <div>
            <div className="flex items-center gap-2">
              <Utensils className="w-4 h-4 text-[#38A333]" />
              <h2 className="text-2xl font-semibold text-[#18201B]">{t.parikarMenuTitle}</h2>
            </div>
            <p className="text-xs text-[#525C56] mt-0.5">
              Order directly to your dining table, guest room, takeaway counter, or local Pashupati/Kathmandu address.
            </p>
          </div>
          <span className="text-xs text-[#257521] font-medium">{t.satvikAvailableBadge}</span>
        </div>

        {/* Live Order Tracker Card */}
        {trackedOrder && (
          <div className="p-4 rounded-lg bg-[#EEF7EE] border border-[#38A333]/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#18201B]">
                <ChefHat className="w-4 h-4 text-[#257521]" />
                Order #{trackedOrder.id} ({trackedOrder.bill_number}) · NPR {trackedOrder.total_npr.toLocaleString()}
              </div>
              <div className="text-xs font-mono text-[#257521]">
                {trackedOrder.charge_to_room ? 'Posted to Room Folio' : 'Pay on Delivery / Counter'}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 text-[11px] text-center">
              {[
                { key: 'received', label: '1. Received' },
                { key: 'preparing', label: '2. Cooking' },
                { key: 'ready', label: '3. Kitchen Ready' },
                { key: 'delivered', label: '4. Served / Delivered' },
              ].map((st, idx) => {
                const done =
                  (st.key === 'received') ||
                  (st.key === 'preparing' && ['preparing', 'ready', 'served'].includes(trackedOrder.status)) ||
                  (st.key === 'ready' && (['ready', 'served'].includes(trackedOrder.status) || trackedOrder.delivery_status === 'out_for_delivery')) ||
                  (st.key === 'delivered' && trackedOrder.status === 'served' && trackedOrder.delivery_status === 'delivered');
                return (
                  <div
                    key={st.key}
                    className={`py-2 px-2 rounded border font-medium ${
                      done ? 'bg-[#38A333] text-white border-[#38A333]' : 'bg-white text-[#525C56] border-[#E2E0D6]'
                    }`}
                  >
                    {idx === 2 && trackedOrder.delivery_status === 'out_for_delivery' ? 'Out for Delivery' : st.label}
                  </div>
                );
              })}
            </div>
            {trackedOrder.assigned_runner && (
              <div className="text-xs text-[#18201B] flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-[#1B6BB0]" />
                Assigned Runner: <strong>{trackedOrder.assigned_runner}</strong>
              </div>
            )}
          </div>
        )}

        {/* Order Mode + Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                ['dine_in', 'Table QR Order'],
                ['room_service', `In-Room (Rm ${roomNumber})`],
                ['takeaway', 'Counter Takeaway'],
                ['local_delivery', 'Local Kathmandu Delivery'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFoodOrderType(k)}
                className={`px-3 py-1.5 rounded-md border font-medium cursor-pointer ${
                  foodOrderType === k
                    ? 'bg-[#18201B] text-white border-[#18201B]'
                    : 'bg-[#FAFAF7] text-[#525C56] border-[#E2E0D6]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={foodCat}
              onChange={(e) => setFoodCat(e.target.value)}
              className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
            >
              <option value="all">All Categories</option>
              {Array.from(new Set(menu.map((m) => m.category))).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] cursor-pointer">
              <input type="checkbox" checked={foodSatvikOnly} onChange={(e) => setFoodSatvikOnly(e.target.checked)} />
              Satvik / No Onion-Garlic
            </label>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Dish List */}
          <div className="lg:col-span-7 divide-y divide-[#E2E0D6]">
            {menu
              .filter((m) => m.available)
              .filter((m) => foodCat === 'all' || m.category === foodCat)
              .filter((m) => !foodSatvikOnly || m.no_onion_garlic)
              .map((item) => {
                const inCart = foodCart.find((c) => c.item.id === item.id);
                return (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#18201B]">
                        {pickLocalized(item.name, lang)}
                        {item.no_onion_garlic && (
                          <span className="ml-2 text-xs text-[#257521]">· {t.noOnionGarlicTag}</span>
                        )}
                      </div>
                      <p className="text-xs text-[#525C56] mt-0.5">{pickLocalized(item.description, lang)}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#18201B]">
                        NPR {item.price_npr.toLocaleString()}
                      </span>
                      {inCart ? (
                        <div className="flex items-center gap-1.5 border border-[#38A333] rounded-md px-1.5 py-1 bg-[#EEF7EE]">
                          <button
                            type="button"
                            onClick={() =>
                              setFoodCart((prev) =>
                                prev
                                  .map((c) => (c.item.id === item.id ? { ...c, qty: c.qty - 1 } : c))
                                  .filter((c) => c.qty > 0)
                              )
                            }
                            className="p-0.5 text-[#18201B] cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono text-xs font-bold w-4 text-center">{inCart.qty}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setFoodCart((prev) =>
                                prev.map((c) => (c.item.id === item.id ? { ...c, qty: c.qty + 1 } : c))
                              )
                            }
                            className="p-0.5 text-[#18201B] cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setFoodCart((prev) => [...prev, { item, qty: 1 }])}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Checkout / Send to Kitchen Form */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (foodCart.length === 0) return;
              setPlacingFood(true);
              setFoodError(null);
              try {
                const res = await apiRequest<{
                  data: {
                    id: number;
                    bill_number: string;
                    status: string;
                    delivery_status: string;
                    total_npr: number;
                    charge_to_room: boolean;
                  };
                }>('/api/v1/public/restaurant/orders', {
                  method: 'POST',
                  body: JSON.stringify({
                    order_type: foodOrderType,
                    table_number: foodOrderType === 'dine_in' ? tableNo : '',
                    room_number: foodOrderType === 'room_service' ? roomNumber : '',
                    booking_reference: postFolio ? bookingRefInput.trim() : '',
                    guest_name: foodGuestName.trim() || guestName.trim() || (foodOrderType === 'dine_in' ? `Table ${tableNo}` : `Room ${roomNumber}`),
                    guest_phone: foodPhone.trim(),
                    delivery_location: foodAddress.trim(),
                    kitchen_notes: foodNotes.trim(),
                    charge_to_room: foodOrderType === 'room_service' && postFolio,
                    items: foodCart.map((c) => ({ menu_item_id: c.item.id, qty: c.qty })),
                  }),
                });
                setTrackedOrder({
                  id: res.data.id,
                  bill_number: res.data.bill_number,
                  verifier: res.data.bill_number,
                  status: res.data.status,
                  delivery_status: res.data.delivery_status,
                  assigned_runner: '',
                  total_npr: res.data.total_npr,
                  charge_to_room: res.data.charge_to_room,
                });
                setFoodCart([]);
                setFoodNotes('');
              } catch (err) {
                setFoodError(err instanceof Error ? err.message : 'Unable to send food order');
              } finally {
                setPlacingFood(false);
              }
            }}
            className="lg:col-span-5 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-2">
              <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                <ShoppingBag className="w-4 h-4 text-[#38A333]" />
                Your Kitchen Order ({foodCart.reduce((s, c) => s + c.qty, 0)})
              </div>
              {foodOrderType === 'dine_in' && (
                <select
                  value={tableNo}
                  onChange={(e) => setTableNo(e.target.value)}
                  className="px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono"
                >
                  {['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'B1', 'TR1'].map((tb) => (
                    <option key={tb} value={tb}>Table {tb}</option>
                  ))}
                </select>
              )}
            </div>

            {foodCart.length === 0 ? (
              <p className="text-[#525C56] py-3">Select dishes from the menu to send an instant order to Parikar Kitchen.</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {foodCart.map((c) => (
                  <div key={c.item.id} className="flex items-center justify-between gap-2 py-1 border-b border-[#E2E0D6]/60">
                    <span>{c.qty} × {pickLocalized(c.item.name, lang)}</span>
                    <span className="font-mono font-semibold">NPR {(c.qty * c.item.price_npr).toLocaleString()}</span>
                  </div>
                ))}
                {foodOrderType === 'local_delivery' && (
                  <div className="flex items-center justify-between text-[#525C56]">
                    <span>Local Kathmandu Delivery Fee</span>
                    <span className="font-mono">NPR 100</span>
                  </div>
                )}
                <div className="flex items-center justify-between font-bold text-sm text-[#18201B] pt-1">
                  <span>Estimated Total</span>
                  <span className="font-mono">
                    NPR {(foodCart.reduce((s, c) => s + c.qty * c.item.price_npr, 0) + (foodOrderType === 'local_delivery' ? 100 : 0)).toLocaleString()}
                  </span>
                </div>
              </div>
            )}

            <input
              type="text"
              value={foodGuestName}
              onChange={(e) => setFoodGuestName(e.target.value)}
              placeholder={foodOrderType === 'dine_in' ? `Guest Name (Optional · Table ${tableNo})` : `Guest Name (Room ${roomNumber})`}
              className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white"
            />

            {foodOrderType === 'local_delivery' && (
              <>
                <input
                  required
                  type="tel"
                  value={foodPhone}
                  onChange={(e) => setFoodPhone(e.target.value)}
                  placeholder="Mobile / WhatsApp Number (+977-...)"
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white"
                />
                <input
                  required
                  type="text"
                  value={foodAddress}
                  onChange={(e) => setFoodAddress(e.target.value)}
                  placeholder="Delivery Address (Pashupati / Gaushala / Chabahil / Sinamangal)"
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white"
                />
              </>
            )}

            {foodOrderType === 'room_service' && (
              <div className="space-y-2 p-2.5 rounded border border-[#E2E0D6] bg-white">
                <label className="flex items-center gap-2 font-medium text-[#18201B] cursor-pointer">
                  <input type="checkbox" checked={postFolio} onChange={(e) => setPostFolio(e.target.checked)} />
                  Charge directly to Room {roomNumber} Folio
                </label>
                {postFolio && (
                  <input
                    required
                    type="text"
                    value={bookingRefInput}
                    onChange={(e) => setBookingRefInput(e.target.value.toUpperCase())}
                    placeholder="Enter Booking Reference (e.g. ANP-...) to verify"
                    className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono bg-[#FAFAF7]"
                  />
                )}
              </div>
            )}

            <textarea
              rows={2}
              value={foodNotes}
              onChange={(e) => setFoodNotes(e.target.value)}
              placeholder="Kitchen notes (e.g. strictly no onion/garlic, less spicy, extra butter)..."
              className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white"
            />

            {foodError && <p className="text-red-700 font-medium">{foodError}</p>}

            <button
              type="submit"
              disabled={placingFood || foodCart.length === 0}
              className="w-full py-2.5 rounded-md bg-[#38A333] text-white font-semibold hover:bg-[#257521] disabled:opacity-50 cursor-pointer"
            >
              {placingFood ? 'Sending to Parikar Kitchen...' : 'Send Order to Kitchen'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
