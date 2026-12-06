import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, CheckCircle2, Search, ShieldCheck, Upload, UserPlus, X, Loader2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { GuestAutocompleteMatch, GuestIdType } from '../../types/hospitality';
import { LoyaltyBadge, resizeImageToBase64 } from './GuestAutocompleteInput';
import { useKycPreview } from '../../hooks/useKycPreview';

interface GuestCrmPanelProps {
  onNotify: (msg: string) => void;
  onBookForGuest: (guest: GuestAutocompleteMatch) => void;
  onOpenFolio: (ref: string) => void;
}

export const GuestCrmPanel: React.FC<GuestCrmPanelProps> = ({ onNotify, onBookForGuest, onOpenFolio }) => {
  const [query, setQuery] = useState('');
  const [vipFilter, setVipFilter] = useState<'all' | 'vip' | 'returning' | 'corporate' | 'standard'>('all');
  const [kycOnly, setKycOnly] = useState(false);
  const [guests, setGuests] = useState<GuestAutocompleteMatch[]>([]);
  const [loading, setLoading] = useState(true);

  // New Guest Form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCountry, setNewCountry] = useState('Nepal');
  const [newVip, setNewVip] = useState<'standard' | 'returning' | 'vip' | 'corporate'>('standard');
  const [newPref, setNewPref] = useState('');

  // Guest History & KYC Drawer
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [historyData, setHistoryData] = useState<{
    guest: GuestAutocompleteMatch;
    summary: { total_stays: number; lifetime_spend_npr: number; total_nights: number };
    stays: Record<string, unknown>[];
    reviews: Record<string, unknown>[];
  } | null>(null);

  // Editable KYC inside drawer
  const [kycIdType, setKycIdType] = useState<GuestIdType>('citizenship');
  const [kycIdNum, setKycIdNum] = useState('');
  const [kycAddress, setKycAddress] = useState('');
  const [kycCompany, setKycCompany] = useState('');
  const [kycVatPan, setKycVatPan] = useState('');
  const [kycPrefs, setKycPrefs] = useState('');
  const [kycNotes, setKycNotes] = useState('');
  const [kycVip, setKycVip] = useState<'standard' | 'returning' | 'vip' | 'corporate'>('standard');
  const [frontB64, setFrontB64] = useState('');
  const [backB64, setBackB64] = useState('');

  const loadGuests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: GuestAutocompleteMatch[] }>(
        `/api/v1/admin/guests/search?q=${encodeURIComponent(query)}&vip=${encodeURIComponent(vipFilter)}`
      );
      setGuests(res.data || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load guest CRM');
    } finally {
      setLoading(false);
    }
  }, [onNotify, query, vipFilter]);

  useEffect(() => {
    const t = setTimeout(() => void loadGuests(), 180);
    return () => clearTimeout(t);
  }, [loadGuests]);

  const openGuestDetail = async (id: number) => {
    setSelectedId(id);
    setFrontB64('');
    setBackB64('');
    try {
      const data = await apiRequest<typeof historyData>(`/api/v1/admin/guests/${id}/history`);
      setHistoryData(data);
      if (data?.guest) {
        setKycIdType((data.guest.id_type as GuestIdType) || 'citizenship');
        setKycIdNum(String(data.guest.id_number || ''));
        setKycAddress(String(data.guest.address || ''));
        setKycCompany(String(data.guest.company_name || ''));
        setKycVatPan(String(data.guest.company_vat_pan || ''));
        setKycPrefs(String(data.guest.preferences || ''));
        setKycNotes(String(data.guest.notes || ''));
        setKycVip(data.guest.vip_status);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to open guest history');
    }
  };

  const displayedGuests = kycOnly ? guests.filter((g) => g.has_kyc) : guests;
  const vipCount = guests.filter((g) => g.vip_status === 'vip').length;
  const returningCount = guests.filter((g) => g.vip_status === 'returning' || g.total_stays >= 2).length;
  const kycVerifiedCount = guests.filter((g) => g.has_kyc).length;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Matching Guests', val: displayedGuests.length, sub: 'Unified Guest CRM' },
          { label: 'VIP Tier', val: vipCount, sub: '4+ stays or NPR 50k+' },
          { label: 'Repeat Guests', val: returningCount, sub: 'Auto-promoted on 2+ stays' },
          { label: 'ID / KYC Verified', val: kycVerifiedCount, sub: 'Citizenship / Passport on file' },
        ].map((card) => (
          <div key={card.label} className="bg-white border border-[#E2E0D6] rounded-lg p-4">
            <div className="text-xs text-[#525C56]">{card.label}</div>
            <div className="text-2xl font-semibold font-mono text-[#18201B] mt-1">{card.val}</div>
            <div className="text-[11px] text-[#525C56] mt-0.5">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Add Guest Form */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await apiRequest('/api/v1/admin/guests', {
              method: 'POST',
              body: JSON.stringify({
                full_name: newName,
                email: newEmail,
                phone: newPhone,
                country: newCountry,
                vip_status: newVip,
                preferences: newPref,
              }),
            });
            setNewName('');
            setNewEmail('');
            setNewPhone('');
            setNewPref('');
            onNotify('Guest profile saved to CRM.');
            void loadGuests();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Unable to save guest');
          }
        }}
        className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3"
      >
        <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
          <UserPlus className="w-4 h-4 text-[#38A333]" />
          Create Guest Profile
        </div>
        <div className="grid sm:grid-cols-6 gap-2.5 text-xs">
          <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full Name *" className="px-3 py-2 border border-[#E2E0D6] rounded" />
          <input required type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Email *" className="px-3 py-2 border border-[#E2E0D6] rounded" />
          <input required value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Phone *" className="px-3 py-2 border border-[#E2E0D6] rounded" />
          <input value={newCountry} onChange={(e) => setNewCountry(e.target.value)} placeholder="Country" className="px-3 py-2 border border-[#E2E0D6] rounded" />
          <select value={newVip} onChange={(e) => setNewVip(e.target.value as typeof newVip)} className="px-2.5 py-2 border border-[#E2E0D6] rounded bg-white">
            <option value="standard">Standard</option>
            <option value="returning">Repeat Guest</option>
            <option value="vip">VIP Guest</option>
            <option value="corporate">Corporate</option>
          </select>
          <button type="submit" className="py-2 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer">
            + Add Guest
          </button>
        </div>
        <input
          value={newPref}
          onChange={(e) => setNewPref(e.target.value)}
          placeholder="Preferences (optional — e.g. Satvik no onion/garlic, high floor room, early morning darshan)"
          className="w-full px-3 py-2 border border-[#E2E0D6] rounded text-xs"
        />
      </form>

      {/* Search & Filters */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-[#525C56] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by guest name, phone, email, or citizenship / passport number..."
            className="w-full pl-9 pr-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'vip', 'returning', 'corporate', 'standard'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setVipFilter(tier)}
              className={`px-3 py-1.5 rounded-md font-medium capitalize cursor-pointer ${
                vipFilter === tier ? 'bg-[#18201B] text-white' : 'bg-[#F3F1EA] text-[#525C56] hover:text-[#18201B]'
              }`}
            >
              {tier === 'returning' ? 'Repeat' : tier}
            </button>
          ))}
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#E2E0D6] rounded-md cursor-pointer">
            <input type="checkbox" checked={kycOnly} onChange={(e) => setKycOnly(e.target.checked)} />
            KYC Verified Only
          </label>
        </div>
      </div>

      {/* CRM Table */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56]">
            <tr>
              <th className="py-2.5 px-3">Guest &amp; Loyalty</th>
              <th className="py-2.5 px-3">Contact</th>
              <th className="py-2.5 px-3">ID / KYC Status</th>
              <th className="py-2.5 px-3">Preferences &amp; Notes</th>
              <th className="py-2.5 px-3 text-right">Stays / Spend</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E0D6] tabular-nums">
            {loading && displayedGuests.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#525C56]">Searching guest CRM...</td>
              </tr>
            ) : displayedGuests.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#525C56]">No matching guests found.</td>
              </tr>
            ) : (
              displayedGuests.map((g) => (
                <tr key={g.id} className="hover:bg-[#FAFAF7]">
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-[#18201B]">{g.full_name}</div>
                    <div className="mt-1">
                      <LoyaltyBadge tier={g.vip_status} stays={g.total_stays} />
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-mono">{g.phone}</div>
                    <div className="text-[#525C56]">{g.email} · {g.country}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    {g.has_kyc ? (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 text-[#257521] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                        </span>
                        <div className="font-mono text-[11px] text-[#525C56]">
                          {(g.id_type || '').toUpperCase()} · {g.id_number}
                        </div>
                      </div>
                    ) : (
                      <span className="text-[#525C56]">Not uploaded yet</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 max-w-xs">
                    <div className="truncate text-[#18201B]">{g.preferences || '—'}</div>
                    {g.last_stay_date && (
                      <div className="text-[11px] font-mono text-[#525C56]">Last stay: {g.last_stay_date}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    <div className="font-semibold">{g.total_stays} stays</div>
                    <div className="text-[#525C56]">NPR {Number(g.lifetime_spend_npr || 0).toLocaleString()}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void openGuestDetail(g.id)}
                      className="px-2.5 py-1 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] font-medium cursor-pointer"
                    >
                      KYC &amp; History
                    </button>
                    <button
                      type="button"
                      onClick={() => onBookForGuest(g)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                    >
                      <CalendarPlus className="w-3 h-3" />
                      Book Stay
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Guest Profile, KYC & Stay History Drawer */}
      {selectedId && historyData && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-[#E2E0D6] shadow-2xl p-6 space-y-5 text-xs">
            <div className="flex items-start justify-between border-b border-[#E2E0D6] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold text-[#18201B]">{historyData.guest.full_name}</h3>
                  <LoyaltyBadge tier={historyData.guest.vip_status} stays={historyData.summary.total_stays} />
                </div>
                <div className="font-mono text-[#525C56] mt-0.5">
                  {historyData.guest.phone} · {historyData.guest.email} · {historyData.guest.country}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setHistoryData(null);
                }}
                className="p-1.5 rounded border border-[#E2E0D6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg p-3 font-mono">
              <div><div className="text-[#525C56] font-sans">Completed/Confirmed Stays</div><strong className="text-base">{historyData.summary.total_stays}</strong></div>
              <div><div className="text-[#525C56] font-sans">Total Room Nights</div><strong className="text-base">{historyData.summary.total_nights}</strong></div>
              <div><div className="text-[#525C56] font-sans">Lifetime Spend</div><strong className="text-base text-[#257521]">NPR {Number(historyData.summary.lifetime_spend_npr || 0).toLocaleString()}</strong></div>
            </div>

            {/* Editable KYC + Photo Uploader */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest(`/api/v1/admin/guests/${historyData.guest.id}/kyc`, {
                    method: 'POST',
                    body: JSON.stringify({
                      id_type: kycIdType,
                      id_number: kycIdNum,
                      address: kycAddress,
                      company_name: kycCompany,
                      company_vat_pan: kycVatPan,
                      preferences: kycPrefs,
                      notes: kycNotes,
                      vip_status: kycVip,
                      id_front_base64: frontB64 || undefined,
                      id_back_base64: backB64 || undefined,
                    }),
                  });
                  onNotify('Guest KYC & profile updated.');
                  await openGuestDetail(historyData.guest.id);
                  void loadGuests();
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Unable to save KYC');
                }
              }}
              className="p-4 rounded-lg border border-[#E2E0D6] space-y-3"
            >
              <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#38A333]" />
                KYC Identity &amp; Loyalty Profile
              </div>
              <div className="grid sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[#525C56] mb-0.5">ID Type</label>
                  <select value={kycIdType} onChange={(e) => setKycIdType(e.target.value as GuestIdType)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white">
                    <option value="citizenship">Citizenship</option>
                    <option value="passport">Passport</option>
                    <option value="national_id">National ID / Aadhaar</option>
                    <option value="driving_license">Driving License</option>
                    <option value="voter_id">Voter ID</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-0.5">ID Number</label>
                  <input value={kycIdNum} onChange={(e) => setKycIdNum(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-0.5">Loyalty Tier</label>
                  <select value={kycVip} onChange={(e) => setKycVip(e.target.value as typeof kycVip)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white">
                    <option value="standard">Standard</option>
                    <option value="returning">Repeat Guest</option>
                    <option value="vip">VIP Guest</option>
                    <option value="corporate">Corporate</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[#525C56] mb-0.5">Address</label>
                  <input value={kycAddress} onChange={(e) => setKycAddress(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[#525C56] mb-0.5">Company Name</label>
                  <input value={kycCompany} onChange={(e) => setKycCompany(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-0.5">VAT / PAN</label>
                  <input value={kycVatPan} onChange={(e) => setKycVatPan(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[#525C56] mb-0.5">Dietary / Room Preferences</label>
                  <input value={kycPrefs} onChange={(e) => setKycPrefs(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[#525C56] mb-0.5">Staff Notes</label>
                  <input value={kycNotes} onChange={(e) => setKycNotes(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <KycImagePreview guestId={historyData.guest.id} side="front" />
                <KycImagePreview guestId={historyData.guest.id} side="back" />
              </div>

              <button type="submit" className="px-4 py-2 rounded bg-[#38A333] text-white font-medium cursor-pointer">
                Save KYC &amp; Profile
              </button>
            </form>

            {/* Stay History */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-2.5">
              <div className="font-semibold text-sm text-[#18201B]">Reservation &amp; Stay History ({historyData.stays.length})</div>
              <div className="divide-y divide-[#E2E0D6]">
                {historyData.stays.map((st) => (
                  <div key={String(st.id)} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-semibold text-[#1B6BB0]">
                        {String(st.reference)} · Rm {String(st.assigned_room_number || 'TBD')}
                      </div>
                      <div className="font-mono text-[#525C56]">
                        {String(st.check_in)} → {String(st.check_out)} ({String(st.status).replace('_', ' ')})
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div>NPR {Number(st.total_npr).toLocaleString()}</div>
                      <button
                        type="button"
                        onClick={() => onOpenFolio(String(st.reference))}
                        className="text-[#1B6BB0] hover:underline cursor-pointer"
                      >
                        Folio
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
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
      <div className="p-2.5 rounded border border-dashed border-[#C7C4B6] bg-[#FAFAF7] flex items-center justify-center h-24">
        <Loader2 className="w-5 h-5 animate-spin text-[#38A333]" />
        <span className="text-[10px] font-mono text-[#525C56] ml-2">Loading...</span>
      </div>
    );
  }

  if (error || !previewUrl) {
    return (
      <div className="p-2.5 rounded border border-dashed border-[#C7C4B6] bg-[#FAFAF7] flex items-center justify-center h-24 text-[10px] text-[#525C56]">
        Preview unavailable
      </div>
    );
  }

  return (
    <div className="p-2.5 rounded border border-dashed border-[#C7C4B6] bg-[#FAFAF7]">
      <div className="text-[10px] font-mono text-[#525C56] mb-1">ID {side === 'front' ? 'Front' : 'Back'} Scan</div>
      <img src={previewUrl} alt={`ID ${side === 'front' ? 'Front' : 'Back'}`} className="h-24 w-full object-contain bg-white rounded" />
    </div>
  );
};

export default GuestCrmPanel;
