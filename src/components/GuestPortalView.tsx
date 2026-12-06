import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Utensils,
  Wifi,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { GuestPortalResponse, LanguageCode, RoomWifiPayload } from '../types/hospitality';
import { SafeHotelImage } from './LightboxGallery';

export interface RebookGuestPayload {
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  guestCountry: string;
  specialRequests?: string;
  roomTypeId?: string;
}

interface GuestPortalViewProps {
  lang: LanguageCode;
  initialRef?: string;
  onRebook: (payload: RebookGuestPayload) => void;
  onNavigate: (route: string) => void;
}

const PORTAL_COPY = {
  en: {
    kicker: 'Regular & Returning Guest Sanctuary',
    title: 'My Stays, Folios & Loyalty Portal',
    subtitle: 'View upcoming and past stays, download itemized folios, update Satvik preferences, check Parikar table bookings, and rebook in one click.',
    emailLabel: 'Registered Email Address *',
    modeRef: 'Verify with Booking Reference',
    modePhone: 'Verify with Registered Phone',
    refLabel: 'Booking Reference (e.g. ANP-...)',
    phoneLabel: 'Registered Phone / WhatsApp Number',
    signInBtn: 'Access My Stays Dashboard',
    signingIn: 'Verifying guest record...',
    signOut: 'Switch Guest Account',
    tierLabel: 'Loyalty Sanctuary Status',
    staysUnit: 'Stays',
    nightsUnit: 'Nights',
    spendLabel: 'Lifetime Stay Spend',
    prefsTitle: 'Stay & 100% Pure-Veg Preferences',
    prefsPlaceholder: 'e.g. No onion/garlic Satvik meals, extra pillow, quiet upper floor',
    arrivingLabel: 'Usual Origin / City',
    savePrefsBtn: 'Save Preferences',
    prefsSaved: 'Preferences updated for your future stays.',
    staysHeading: 'Your Reservations & Folios',
    diningHeading: 'Parikar Dining Table Reservations',
    noDining: 'No online table reservations recorded under this email yet.',
    rebookBtn: '1-Click Rebook This Room',
    viewFolio: 'View Folio & Payments',
    hideFolio: 'Hide Folio',
    roomAssigned: 'Room',
  },
  ne: {
    kicker: 'नियमित तथा दोहोरिने अतिथि पोर्टल',
    title: 'मेरो बसाइ, बिल र लोयल्टी ड्यासबोर्ड',
    subtitle: 'आगामी र पुराना बसाइ हेर्नुहोस्, बिल विवरण जाँच्नुहोस्, सात्विक प्राथमिकता अपडेट गर्नुहोस् र एक क्लिकमा पुनः बुक गर्नुहोस्।',
    emailLabel: 'दर्ता गरिएको इमेल ठेगाना *',
    modeRef: 'बुकिङ रिफरेन्सबाट प्रमाणित गर्नुहोस्',
    modePhone: 'दर्ता गरिएको फोनबाट प्रमाणित गर्नुहोस्',
    refLabel: 'बुकिङ रिफरेन्स (उदा. ANP-...)',
    phoneLabel: 'दर्ता गरिएको फोन / ह्वाट्सएप नम्बर',
    signInBtn: 'मेरो बसाइ पोर्टल खोल्नुहोस्',
    signingIn: 'प्रमाणीकरण हुँदैछ...',
    signOut: 'अतिथि खाता परिवर्तन गर्नुहोस्',
    tierLabel: 'लोयल्टी श्रेणी',
    staysUnit: 'बसाइ',
    nightsUnit: 'रात',
    spendLabel: 'कुल खर्च',
    prefsTitle: 'बसाइ र शुद्ध शाकाहारी प्राथमिकता',
    prefsPlaceholder: 'उदा. बिना प्याज-लसुन सात्विक भोजन, शान्त कोठा',
    arrivingLabel: 'सामान्य आउने शहर',
    savePrefsBtn: 'प्राथमिकता सुरक्षित गर्नुहोस्',
    prefsSaved: 'तपाईंको प्राथमिकता अपडेट भयो।',
    staysHeading: 'तपाईंको बुकिङ र बिल विवरण',
    diningHeading: 'परिकर रेस्टुरेन्ट टेबल बुकिङ',
    noDining: 'यस इमेलमा कुनै टेबल बुकिङ भेटिएन।',
    rebookBtn: '१-क्लिकमा पुनः बुक गर्नुहोस्',
    viewFolio: 'बिल र भुक्तानी हेर्नुहोस्',
    hideFolio: 'बिल लुकाउनुहोस्',
    roomAssigned: 'कोठा',
  },
  hi: {
    kicker: 'नियमित एवं पुनरावर्ती अतिथि पोर्टल',
    title: 'मेरे प्रवास, फोलियो और लॉयल्टी डैशबोर्ड',
    subtitle: 'अपने आगामी और पिछले प्रवास देखें, विस्तृत बिल जांचें, सात्विक भोजन प्राथमिकताएं सहेजें और एक क्लिक में पुनः बुक करें।',
    emailLabel: 'पंजीकृत ईमेल पता *',
    modeRef: 'बुकिंग संदर्भ से सत्यापित करें',
    modePhone: 'पंजीकृत फोन नंबर से सत्यापित करें',
    refLabel: 'बुकिंग संदर्भ (जैसे ANP-...)',
    phoneLabel: 'पंजीकृत फोन / व्हाट्सएप नंबर',
    signInBtn: 'मेरा प्रवास डैशबोर्ड खोलें',
    signingIn: 'सत्यापन हो रहा है...',
    signOut: 'अतिथि खाता बदलें',
    tierLabel: 'लॉयल्टी श्रेणी',
    staysUnit: 'प्रवास',
    nightsUnit: 'रातें',
    spendLabel: 'कुल खर्च',
    prefsTitle: 'प्रवास और 100% शुद्ध शाकाहारी प्राथमिकताएं',
    prefsPlaceholder: 'जैसे बिना प्याज-लहसुन सात्विक भोजन, शांत कमरा',
    arrivingLabel: 'सामान्य शहर / आगमन स्थान',
    savePrefsBtn: 'प्राथमिकताएं सहेजें',
    prefsSaved: 'आपकी प्राथमिकताएं अपडेट कर दी गईं।',
    staysHeading: 'आपके आरक्षण एवं बिल विवरण',
    diningHeading: 'परिकर रेस्तरां टेबल बुकिंग',
    noDining: 'इस ईमेल से कोई टेबल बुकिंग नहीं मिली।',
    rebookBtn: '1-क्लिक में पुनः बुक करें',
    viewFolio: 'बिल और भुगतान देखें',
    hideFolio: 'बिल छुपाएं',
    roomAssigned: 'कमरा',
  },
};

export const ActiveStayWifiCard: React.FC<{ wifi: RoomWifiPayload }> = ({ wifi }) => {
  const [qrUrl, setQrUrl] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!wifi.qr_payload) return;
    QRCode.toDataURL(wifi.qr_payload, {
      width: 140,
      margin: 1,
      color: { dark: '#18201B', light: '#FFFFFF' },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [wifi.qr_payload]);

  return (
    <div className="p-3.5 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 flex flex-wrap items-center justify-between gap-4 text-xs">
      <div className="space-y-1">
        <div className="font-semibold text-[#18201B] flex items-center gap-1.5">
          <Wifi className="w-4 h-4 text-[#1B6BB0]" />
          Room {wifi.room_number} Wi-Fi Access · {wifi.zone_name}
        </div>
        <div className="font-mono text-[#18201B] flex flex-wrap items-center gap-3">
          <span>
            SSID: <strong>{wifi.ssid}</strong>
          </span>
          {wifi.password && (
            <span className="inline-flex items-center gap-1.5">
              Pass: <strong>{showPass ? wifi.password : '••••••••'}</strong>
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="px-1.5 py-0.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
                title={showPass ? 'Hide Password' : 'Reveal Password'}
              >
                {showPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(wifi.password);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </span>
          )}
        </div>
        <div className="text-[11px] text-[#525C56]">
          {wifi.band} · {wifi.security_type}
          {wifi.public_zones.length > 0 && (
            <> · Lobby &amp; Parikar: {wifi.public_zones.slice(0, 2).map((pz) => `${pz.ssid} (${pz.password})`).join(' · ')}</>
          )}
        </div>
      </div>
      {qrUrl && (
        <div className="text-center shrink-0">
          <img src={qrUrl} alt="Scan to Join Floor Wi-Fi" className="w-16 h-16 rounded border border-[#E2E0D6] bg-white p-0.5" />
          <div className="text-[9px] font-mono text-[#525C56] mt-0.5">Scan to Connect</div>
        </div>
      )}
    </div>
  );
};

export const GuestPortalView: React.FC<GuestPortalViewProps> = ({
  lang,
  initialRef = '',
  onRebook,
  onNavigate,
}) => {
  const c = PORTAL_COPY[lang];
  const [verifyMode, setVerifyMode] = useState<'ref' | 'phone'>(initialRef ? 'ref' : 'phone');
  const [email, setEmail] = useState('');
  const [reference, setReference] = useState(initialRef);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [portal, setPortal] = useState<GuestPortalResponse | null>(null);
  const [expandedResId, setExpandedResId] = useState<number | null>(null);

  const [prefsInput, setPrefsInput] = useState('');
  const [arrivingInput, setArrivingInput] = useState('');
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (initialRef) {
      setReference(initialRef);
      setVerifyMode('ref');
    }
  }, [initialRef]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setPrefsMsg(null);
    try {
      const res = await apiRequest<GuestPortalResponse>('/api/v1/guest-portal/lookup', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          reference: verifyMode === 'ref' ? reference.trim() : '',
          phone: verifyMode === 'phone' ? phone.trim() : '',
        }),
      });
      setPortal(res);
      setPrefsInput(res.guest.preferences || '');
      setArrivingInput(res.guest.arriving_from || '');
      if (res.reservations[0]) {
        setExpandedResId(res.reservations[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify guest stays.');
    } finally {
      setLoading(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portal) return;
    setSavingPrefs(true);
    setPrefsMsg(null);
    try {
      await apiRequest('/api/v1/guest-portal/preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          email: portal.guest.email,
          reference: verifyMode === 'ref' ? reference.trim() : '',
          phone: verifyMode === 'phone' ? phone.trim() : portal.guest.phone,
          preferences: prefsInput,
          arriving_from: arrivingInput,
        }),
      });
      setPrefsMsg(c.prefsSaved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  if (!portal) {
    return (
      <div className="bg-[#FAFAF7] py-12 px-4 sm:px-6">
        <div className="max-w-xl mx-auto bg-white border border-[#E2E0D6] rounded-xl shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-[#E2E0D6] pb-4">
            <p className="text-xs font-semibold text-[#38A333] uppercase tracking-wider">{c.kicker}</p>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#18201B]">{c.title}</h1>
            <p className="text-xs sm:text-sm text-[#525C56] leading-relaxed">{c.subtitle}</p>
          </div>

          <div className="grid grid-cols-2 gap-2 p-1 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setVerifyMode('phone')}
              className={`py-2 px-3 rounded-md font-medium cursor-pointer ${
                verifyMode === 'phone' ? 'bg-[#38A333] text-white' : 'text-[#525C56] hover:text-[#18201B]'
              }`}
            >
              {c.modePhone}
            </button>
            <button
              type="button"
              onClick={() => setVerifyMode('ref')}
              className={`py-2 px-3 rounded-md font-medium cursor-pointer ${
                verifyMode === 'ref' ? 'bg-[#1B6BB0] text-white' : 'text-[#525C56] hover:text-[#18201B]'
              }`}
            >
              {c.modeRef}
            </button>
          </div>

          {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}

          <form onSubmit={handleLookup} className="space-y-4 text-xs sm:text-sm">
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">{c.emailLabel}</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guest@example.com"
                className="w-full px-3.5 py-2.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
              />
            </div>

            {verifyMode === 'ref' ? (
              <div>
                <label className="block text-xs font-medium text-[#525C56] mb-1">{c.refLabel}</label>
                <input
                  required
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value.toUpperCase())}
                  placeholder="ANP-..."
                  className="w-full px-3.5 py-2.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded-md font-mono uppercase"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[#525C56] mb-1">{c.phoneLabel}</label>
                <input
                  required
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+977-98..."
                  className="w-full px-3.5 py-2.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded-md font-mono"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-md bg-[#38A333] hover:bg-[#257521] text-white text-sm font-semibold cursor-pointer flex items-center justify-center gap-2"
            >
              <UserCheck className="w-4 h-4" />
              {loading ? c.signingIn : c.signInBtn}
            </button>
          </form>

          <div className="pt-3 border-t border-[#E2E0D6] flex flex-wrap items-center justify-between gap-2 text-xs text-[#525C56]">
            <span>New to Hotel Ananda Pashupati?</span>
            <button type="button" onClick={() => onNavigate('booking')} className="text-[#38A333] font-semibold hover:underline cursor-pointer">
              Book Your First Stay →
            </button>
          </div>
        </div>
      </div>
    );
  }

  const tierColors: Record<string, string> = {
    vip: 'bg-amber-50 border-amber-300 text-amber-900',
    returning: 'bg-[#EEF7EE] border-[#38A333]/40 text-[#257521]',
    corporate: 'bg-[#EDF4FA] border-[#1B6BB0]/40 text-[#1B6BB0]',
    standard: 'bg-[#FAFAF7] border-[#E2E0D6] text-[#18201B]',
  };

  return (
    <div className="bg-[#FAFAF7] py-10 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Top Guest Profile & Loyalty Header */}
        <div className="bg-white border border-[#E2E0D6] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold text-[#18201B]">Namaste, {portal.guest.full_name}</h1>
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded border text-xs font-semibold uppercase ${tierColors[portal.loyalty.tier] || tierColors.standard}`}>
                <Award className="w-3.5 h-3.5" />
                {portal.loyalty.tier === 'returning' ? 'Repeat Guest' : portal.loyalty.tier} Tier
              </span>
              {portal.guest.kyc_verified_at && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EEF7EE] text-[#257521] text-[11px] font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" /> Express Check-In Ready
                </span>
              )}
            </div>
            <p className="text-xs font-mono text-[#525C56]">
              {portal.guest.email} · {portal.guest.phone} · {portal.guest.country}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setPortal(null);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#E2E0D6] text-xs font-medium text-[#525C56] hover:bg-[#F3F1EA] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> {c.signOut}
          </button>
        </div>

        {/* Loyalty KPIs & Next Tier Progress */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-1">
            <div className="text-xs text-[#525C56]">{c.tierLabel}</div>
            <div className="text-2xl font-semibold text-[#18201B] capitalize">
              {portal.loyalty.tier === 'returning' ? 'Repeat Guest' : portal.loyalty.tier}
            </div>
            <div className="text-[11px] text-[#38A333] font-medium">{portal.loyalty.label}</div>
          </div>
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-1">
            <div className="text-xs text-[#525C56]">Completed / Active {c.staysUnit}</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-[#18201B]">{portal.loyalty.total_stays}</div>
            <div className="text-[11px] text-[#525C56]">
              {portal.loyalty.stays_needed > 0
                ? `${portal.loyalty.stays_needed} more stay(s) to ${portal.loyalty.next_tier?.toUpperCase()}`
                : 'Priority VIP Darshan & Early Check-In'}
            </div>
          </div>
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-1">
            <div className="text-xs text-[#525C56]">Total {c.nightsUnit} Hosted</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-[#18201B]">{portal.loyalty.total_nights}</div>
            <div className="text-[11px] text-[#525C56]">100% Pure-Veg Sanctuary Stays</div>
          </div>
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-1">
            <div className="text-xs text-[#525C56]">{c.spendLabel}</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-[#18201B]">
              NPR {portal.loyalty.lifetime_spend_npr.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#525C56]">Direct &amp; Dining Folio Cumulative</div>
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Reservations & Folio Ledger */}
          <div className="lg:col-span-8 space-y-4">
            <h2 className="text-lg font-semibold text-[#18201B] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#38A333]" /> {c.staysHeading}
            </h2>

            {portal.reservations.map((r) => {
              const isOpen = expandedResId === r.id;
              const balanceDue = Math.max(0, Number(r.total_npr) - Number(r.paid_npr));
              return (
                <div key={r.id} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
                  <div className="p-5 flex flex-col sm:flex-row gap-4 justify-between">
                    <div className="flex gap-4">
                      <div className="w-24 h-20 rounded-md overflow-hidden border border-[#E2E0D6] shrink-0">
                        <SafeHotelImage src={r.room_image} alt={r.room_type_name} />
                      </div>
                      <div className="space-y-1 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-[#18201B] text-sm">{r.reference}</span>
                          <span className="px-2 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] uppercase font-medium">
                            {r.status.replace('_', ' ')}
                          </span>
                          {r.assigned_room_number && (
                            <span className="px-2 py-0.5 rounded bg-[#EEF7EE] text-[#257521] font-mono font-semibold">
                              {c.roomAssigned} {r.assigned_room_number}
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-sm text-[#18201B]">{r.room_type_name}</div>
                        <div className="text-[#525C56] font-mono">
                          {r.check_in} → {r.check_out} ({r.nights}N · {r.rooms_count} Room)
                        </div>
                        <div className="text-[#525C56]">
                          Total: <strong className="font-mono text-[#18201B]">NPR {Number(r.total_npr).toLocaleString()}</strong> · Paid:{' '}
                          <strong className="font-mono text-[#257521]">NPR {Number(r.paid_npr).toLocaleString()}</strong>
                          {balanceDue > 0 && (
                            <span className="text-amber-700 font-mono"> · Due NPR {balanceDue.toLocaleString()}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex sm:flex-col justify-end gap-2 shrink-0 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          onRebook({
                            guestName: portal.guest.full_name,
                            guestEmail: portal.guest.email,
                            guestPhone: portal.guest.phone,
                            guestCountry: portal.guest.country,
                            specialRequests: portal.guest.preferences || r.special_requests || '',
                            roomTypeId: r.room_type_id,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#38A333] hover:bg-[#257521] text-white font-semibold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> {c.rebookBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedResId(isOpen ? null : r.id)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] font-medium cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> {isOpen ? c.hideFolio : c.viewFolio}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-[#E2E0D6] bg-[#FAFAF7] p-4 space-y-3 text-xs">
                      {r.wifi_access ? (
                        <ActiveStayWifiCard wifi={r.wifi_access} />
                      ) : r.status === 'checked_out' ? (
                        <div className="px-3 py-2 rounded border border-[#E2E0D6] bg-white text-[11px] text-[#525C56] flex items-center gap-1.5">
                          <Wifi className="w-3.5 h-3.5 text-[#525C56]" />
                          Floor Wi-Fi access closed after check-out for guest network security.
                        </div>
                      ) : !['cancelled', 'no_show'].includes(r.status) ? (
                        <div className="px-3 py-2 rounded border border-[#E2E0D6] bg-white text-[11px] text-[#525C56] flex items-center gap-1.5">
                          <Wifi className="w-3.5 h-3.5 text-[#1B6BB0]" />
                          Your floor-matched Wi-Fi password &amp; scan-to-connect QR unlock here automatically at check-in.
                        </div>
                      ) : null}

                      <div className="font-semibold text-[#18201B]">Itemized Folio &amp; Settlements</div>
                      {r.folio_entries.length === 0 ? (
                        <div className="text-[#525C56]">
                          Room stay tariff: NPR {Number(r.total_npr).toLocaleString()} ({r.payment_status}).
                        </div>
                      ) : (
                        <div className="bg-white border border-[#E2E0D6] rounded divide-y divide-[#E2E0D6]">
                          {r.folio_entries.map((f) => (
                            <div key={f.id} className="px-3 py-2 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-mono uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] mr-2">
                                  {f.entry_type}
                                </span>
                                <span>{f.description}</span>
                              </div>
                              <span
                                className={`font-mono font-semibold ${
                                  f.entry_type === 'payment' ? 'text-[#257521]' : 'text-[#18201B]'
                                }`}
                              >
                                {f.entry_type === 'payment' ? '-' : ''}NPR {Number(f.amount_npr).toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {r.status === 'checked_out' && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => onNavigate('reviews')}
                            className="inline-flex items-center gap-1 text-[#1B6BB0] font-medium hover:underline cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5" /> Share Verified Stay Review →
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right Sidebar: Preferences & Parikar Table Bookings */}
          <div className="lg:col-span-4 space-y-6">
            <form onSubmit={handleSavePreferences} className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
              <h3 className="font-semibold text-sm text-[#18201B]">{c.prefsTitle}</h3>
              {prefsMsg && (
                <div className="p-2.5 rounded bg-[#EEF7EE] border border-[#38A333]/30 text-[#257521] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {prefsMsg}
                </div>
              )}
              <div>
                <label className="block text-[#525C56] mb-1">Room &amp; Dietary Notes</label>
                <textarea
                  rows={3}
                  value={prefsInput}
                  onChange={(e) => setPrefsInput(e.target.value)}
                  placeholder={c.prefsPlaceholder}
                  className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">{c.arrivingLabel}</label>
                <input
                  type="text"
                  value={arrivingInput}
                  onChange={(e) => setArrivingInput(e.target.value)}
                  placeholder="e.g. Varanasi / Delhi / Pokhara"
                  className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded"
                />
              </div>
              <button
                type="submit"
                disabled={savingPrefs}
                className="w-full py-2.5 rounded-md bg-[#1B6BB0] hover:bg-[#124C80] text-white font-semibold cursor-pointer"
              >
                {savingPrefs ? 'Saving...' : c.savePrefsBtn}
              </button>
            </form>

            <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <Utensils className="w-4 h-4 text-[#38A333]" /> {c.diningHeading}
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('restaurant-parikar')}
                  className="text-[#38A333] font-semibold hover:underline cursor-pointer"
                >
                  + Book Table
                </button>
              </div>
              {portal.table_bookings.length === 0 ? (
                <p className="text-[#525C56]">{c.noDining}</p>
              ) : (
                <div className="divide-y divide-[#E2E0D6]">
                  {portal.table_bookings.map((tb) => (
                    <div key={tb.id} className="py-2.5 space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#18201B]">{tb.booking_ref}</span>
                        <span className="px-2 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] uppercase text-[10px] font-medium">
                          {tb.status}
                        </span>
                      </div>
                      <div className="text-[#525C56]">
                        {tb.reservation_date} @ {tb.time_slot} · {tb.party_size} guests
                        {tb.table_number ? ` · Table ${tb.table_number}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
