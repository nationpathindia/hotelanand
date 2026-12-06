import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CreditCard,
  FileText,
  Plus,
  Printer,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  BanquetVenue,
  EventBooking,
  EventInquiry,
  EventPayment,
  HotelSettings,
  RoomType,
  SpaAppointment,
  SpaService,
} from '../../types/hospitality';

interface SpaEventsPanelProps {
  reservations: Record<string, unknown>[];
  roomTypes?: RoomType[];
  hotelSettings?: HotelSettings | null;
  onNotify: (msg: string) => void;
  onRefreshParent?: () => void;
}

const CATERING_PACKAGES = [
  { id: 'none', name: 'Venue Hall Only (No Catering)', perPlate: 0 },
  { id: 'satvik_thali', name: 'Satvik Pure-Veg Thali Banquet (No Onion/Garlic)', perPlate: 1100 },
  { id: 'pashupati_feast', name: 'Maharaja Pashupati Pure-Veg Feast', perPlate: 1650 },
  { id: 'corp_lunch', name: 'Corporate Tea, Snacks & Working Veg Lunch', perPlate: 750 },
  { id: 'darshan_breakfast', name: 'Morning Darshan Satvik Breakfast', perPlate: 550 },
];

const AV_EQUIPMENT_OPTIONS = [
  'Projector & HD Screen',
  'PA Sound & Wireless Mics',
  'Speaker Podium',
  'Conference High-Speed Wi-Fi',
  'Sacred Lamp & Floral Stage',
  'Whiteboard & Flipchart',
];

export const SpaEventsPanel: React.FC<SpaEventsPanelProps> = ({
  reservations,
  roomTypes = [],
  hotelSettings = null,
  onNotify,
  onRefreshParent,
}) => {
  const [subTab, setSubTab] = useState<'spa' | 'venues' | 'inquiries'>('venues');
  const [services, setServices] = useState<SpaService[]>([]);
  const [appointments, setAppointments] = useState<SpaAppointment[]>([]);
  const [venues, setVenues] = useState<BanquetVenue[]>([]);
  const [eventBookings, setEventBookings] = useState<EventBooking[]>([]);
  const [inquiries, setInquiries] = useState<EventInquiry[]>([]);

  // New Spa Service
  const [svcCat, setSvcCat] = useState<'spa' | 'yoga' | 'meditation' | 'sauna_steam'>('spa');
  const [svcName, setSvcName] = useState('');
  const [svcDur, setSvcDur] = useState(60);
  const [svcPrice, setSvcPrice] = useState(2500);

  // New Spa Appointment
  const [apptServiceId, setApptServiceId] = useState<number>(0);
  const [apptResId, setApptResId] = useState<string>('');
  const [apptGuest, setApptGuest] = useState('');
  const [apptRoomNo, setApptRoomNo] = useState('');
  const [apptDate, setApptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [apptTime, setApptTime] = useState('10:00');
  const [apptChargeRoom, setApptChargeRoom] = useState(false);

  // New Banquet / Boardroom Booking Form
  const [evVenueId, setEvVenueId] = useState('banquet-hall');
  const [evTitle, setEvTitle] = useState('');
  const [evOrgName, setEvOrgName] = useState('');
  const [evOrgEmail, setEvOrgEmail] = useState('');
  const [evOrgPhone, setEvOrgPhone] = useState('');
  const [evDate, setEvDate] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [evStart, setEvStart] = useState('10:00');
  const [evEnd, setEvEnd] = useState('17:00');
  const [evGuests, setEvGuests] = useState(60);
  const [evSeating, setEvSeating] = useState<'theater' | 'banquet' | 'boardroom' | 'u_shape' | 'classroom' | 'reception'>('banquet');
  const [evCateringPkg, setEvCateringPkg] = useState(CATERING_PACKAGES[1].name);
  const [evPerPlate, setEvPerPlate] = useState(1100);
  const [evHallCharge, setEvHallCharge] = useState(15000);
  const [evTotalOverride, setEvTotalOverride] = useState<number | null>(null);
  const [evEquipment, setEvEquipment] = useState<string[]>(['Projector & HD Screen', 'PA Sound & Wireless Mics']);
  const [evMenuNotes, setEvMenuNotes] = useState('100% Pure Vegetarian · Alcohol-Free');
  const [evAdvance, setEvAdvance] = useState(10000);
  const [evPayMethod, setEvPayMethod] = useState<'cash' | 'card' | 'bank' | 'nepal_qr'>('bank');
  const [evTxnRef, setEvTxnRef] = useState('');
  const [evResId, setEvResId] = useState('');
  const [evChargeFolio, setEvChargeFolio] = useState(false);

  // Event Payment Ledger Modal & Printable BEO Modal
  const [beoModal, setBeoModal] = useState<{ booking: EventBooking; payments: EventPayment[] } | null>(null);
  const [payModalEvent, setPayModalEvent] = useState<EventBooking | null>(null);
  const [evNewPayAmt, setEvNewPayAmt] = useState(10000);
  const [evNewPayMethod, setEvNewPayMethod] = useState<'cash' | 'card' | 'bank' | 'nepal_qr'>('nepal_qr');
  const [evNewPayNote, setEvNewPayNote] = useState('');

  // Inquiry Conversion Modal
  const [convertInq, setConvertInq] = useState<EventInquiry | null>(null);
  const [convMode, setConvMode] = useState<'group_rooms' | 'banquet_event' | 'both'>('both');
  const [convRoomType, setConvRoomType] = useState('namah-deluxe');
  const [convCheckIn, setConvCheckIn] = useState('');
  const [convCheckOut, setConvCheckOut] = useState('');
  const [convRoomsCount, setConvRoomsCount] = useState(2);
  const [convVenueId, setConvVenueId] = useState('banquet-hall');
  const [convStart, setConvStart] = useState('10:00');
  const [convEnd, setConvEnd] = useState('17:00');
  const [convTotal, setConvTotal] = useState(35000);
  const [convAdvance, setConvAdvance] = useState(10000);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, aRes, vRes, ebRes, inqRes] = await Promise.all([
        apiRequest<{ data: SpaService[] }>('/api/v1/admin/spa/services'),
        apiRequest<{ data: SpaAppointment[] }>('/api/v1/admin/spa/appointments'),
        apiRequest<{ data: BanquetVenue[] }>('/api/v1/admin/events/venues'),
        apiRequest<{ data: EventBooking[] }>('/api/v1/admin/events/bookings'),
        apiRequest<{ data: EventInquiry[] }>('/api/v1/admin/inquiries'),
      ]);
      setServices(sRes.data || []);
      setAppointments(aRes.data || []);
      setVenues(vRes.data || []);
      setEventBookings(ebRes.data || []);
      setInquiries(inqRes.data || []);
      if (sRes.data?.[0] && !apptServiceId) setApptServiceId(sRes.data[0].id);
      if (vRes.data?.[0] && !evVenueId) setEvVenueId(vRes.data[0].id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load Spa & Events');
    }
  }, [apptServiceId, evVenueId, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const computedTotal = evGuests * evPerPlate + evHallCharge;
  const effectiveTotal = evTotalOverride !== null ? evTotalOverride : computedTotal;

  // Client-side overlap detector for live preview
  const liveConflict = eventBookings.find(
    (eb) =>
      eb.status !== 'cancelled' &&
      eb.venue_id === evVenueId &&
      eb.event_date === evDate &&
      evStart < eb.end_time &&
      evEnd > eb.start_time
  );

  const selectedVenue = venues.find((v) => v.id === evVenueId);

  const openBeo = async (id: number) => {
    try {
      const data = await apiRequest<{ booking: EventBooking; payments: EventPayment[] }>(
        `/api/v1/admin/events/bookings/${id}/beo`
      );
      setBeoModal(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load BEO');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-3 flex flex-wrap gap-2">
        {[
          { id: 'venues', label: `Banquet & Boardroom Suite (${eventBookings.length})`, icon: Building2 },
          { id: 'inquiries', label: `Proposal Inquiries & Group Conversion (${inquiries.length})`, icon: Users },
          { id: 'spa', label: `Parikar Spa & Yoga (${appointments.length})`, icon: Sparkles },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${
              subTab === t.id ? 'bg-[#38A333] text-white' : 'text-[#525C56] hover:bg-[#F3F1EA]'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. BANQUET & BOARDROOM FULL OPERATIONS SUITE */}
      {subTab === 'venues' && (
        <div className="grid lg:grid-cols-12 gap-6 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiRequest<{ beo_number: string }>('/api/v1/admin/events/bookings', {
                  method: 'POST',
                  body: JSON.stringify({
                    venue_id: evVenueId,
                    reservation_id: evResId ? Number(evResId) : null,
                    event_title: evTitle,
                    organizer_name: evOrgName,
                    organizer_email: evOrgEmail,
                    organizer_phone: evOrgPhone,
                    event_date: evDate,
                    start_time: evStart,
                    end_time: evEnd,
                    guest_count: evGuests,
                    seating_style: evSeating,
                    catering_package_name: evCateringPkg,
                    per_plate_npr: evPerPlate,
                    hall_charge_npr: evHallCharge,
                    equipment_requested: evEquipment.join(', '),
                    menu_notes: evMenuNotes,
                    total_npr: effectiveTotal,
                    advance_paid_npr: evAdvance,
                    payment_method: evPayMethod,
                    payment_txn_ref: evTxnRef,
                    charge_to_folio: evChargeFolio && Boolean(evResId),
                    status: 'confirmed',
                  }),
                });
                setEvTitle('');
                setEvOrgName('');
                setEvTxnRef('');
                setEvTotalOverride(null);
                onNotify(`Banquet Event confirmed (${res.beo_number}).`);
                await loadAll();
                onRefreshParent?.();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Unable to book venue');
              }
            }}
            className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#38A333]" /> Book Banquet / Boardroom Event (BEO)
            </h3>

            <div>
              <label className="block text-[#525C56] mb-1">Select Venue</label>
              <select
                value={evVenueId}
                onChange={(e) => {
                  const vid = e.target.value;
                  setEvVenueId(vid);
                  const hit = venues.find((v) => v.id === vid);
                  if (hit) setEvHallCharge(hit.base_rate_full_day_npr);
                }}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white"
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name.en} (Max Theater {v.capacity_theater} / Banquet {v.capacity_banquet})
                  </option>
                ))}
              </select>
            </div>

            {liveConflict && (
              <div className="p-2.5 rounded bg-red-50 border border-red-300 text-red-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Slot Overlap Warning:</strong> Already booked for <strong>{liveConflict.event_title}</strong> ({liveConflict.start_time}–{liveConflict.end_time}). Change time or venue to avoid conflict.
                </div>
              </div>
            )}

            <input required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="Event / Retreat / Conference Title *" className="w-full px-3 py-2 border border-[#E2E0D6] rounded" />
            <div className="grid grid-cols-2 gap-2">
              <input required value={evOrgName} onChange={(e) => setEvOrgName(e.target.value)} placeholder="Organizer Name *" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              <input required value={evOrgPhone} onChange={(e) => setEvOrgPhone(e.target.value)} placeholder="Phone *" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              <input type="email" value={evOrgEmail} onChange={(e) => setEvOrgEmail(e.target.value)} placeholder="Organizer Email" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              <input type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              <div>
                <label className="block text-[10px] text-[#525C56]">Start Time</label>
                <input type="time" required value={evStart} onChange={(e) => setEvStart(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
              <div>
                <label className="block text-[10px] text-[#525C56]">End Time</label>
                <input type="time" required value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#525C56]">Seating Style</label>
                <select value={evSeating} onChange={(e) => setEvSeating(e.target.value as typeof evSeating)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                  <option value="banquet">Banquet Rounds ({selectedVenue?.capacity_banquet ?? 80} max)</option>
                  <option value="theater">Theater Rows ({selectedVenue?.capacity_theater ?? 120} max)</option>
                  <option value="boardroom">Boardroom Table ({selectedVenue?.capacity_boardroom ?? 24} max)</option>
                  <option value="u_shape">U-Shape Workshop</option>
                  <option value="classroom">Classroom Desks</option>
                  <option value="reception">Standing Reception</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[#525C56]">Expected Guests (Pax)</label>
                <input type="number" min={1} value={evGuests} onChange={(e) => setEvGuests(Number(e.target.value))} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
            </div>

            {/* Satvik Pure Veg Catering Calculator */}
            <div className="p-3 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-2">
              <div className="font-semibold text-[#18201B]">Satvik Pure-Veg Catering &amp; Hall Quote</div>
              <select
                value={evCateringPkg}
                onChange={(e) => {
                  const chosen = CATERING_PACKAGES.find((p) => p.name === e.target.value);
                  setEvCateringPkg(e.target.value);
                  if (chosen) setEvPerPlate(chosen.perPlate);
                  setEvTotalOverride(null);
                }}
                className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
              >
                {CATERING_PACKAGES.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name} (NPR {p.perPlate}/plate)
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-[#525C56]">Per Plate NPR</label>
                  <input type="number" min={0} value={evPerPlate} onChange={(e) => { setEvPerPlate(Number(e.target.value)); setEvTotalOverride(null); }} className="w-full px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-[#525C56]">Hall Rent NPR</label>
                  <input type="number" min={0} value={evHallCharge} onChange={(e) => { setEvHallCharge(Number(e.target.value)); setEvTotalOverride(null); }} className="w-full px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-[#525C56]">Final Quote NPR</label>
                  <input
                    type="number"
                    min={0}
                    value={effectiveTotal}
                    onChange={(e) => setEvTotalOverride(Number(e.target.value))}
                    className="w-full px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono font-bold text-[#257521]"
                  />
                </div>
              </div>
              <input value={evMenuNotes} onChange={(e) => setEvMenuNotes(e.target.value)} placeholder="Menu / Jain / Prasad instructions" className="w-full px-2 py-1 border border-[#E2E0D6] rounded bg-white" />
            </div>

            {/* AV Equipment Checklist */}
            <div className="space-y-1.5">
              <div className="font-medium text-[#525C56]">AV &amp; Stage Equipment Checklist</div>
              <div className="grid grid-cols-2 gap-1.5">
                {AV_EQUIPMENT_OPTIONS.map((eq) => {
                  const checked = evEquipment.includes(eq);
                  return (
                    <label key={eq} className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setEvEquipment((prev) =>
                            e.target.checked ? [...prev, eq] : prev.filter((x) => x !== eq)
                          )
                        }
                      />
                      <span>{eq}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Advance Payment & Folio Link */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-[#525C56]">Advance Paid</label>
                <input type="number" min={0} value={evAdvance} onChange={(e) => setEvAdvance(Number(e.target.value))} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
              <div>
                <label className="block text-[10px] text-[#525C56]">Method</label>
                <select value={evPayMethod} onChange={(e) => setEvPayMethod(e.target.value as typeof evPayMethod)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white">
                  <option value="bank">Bank Transfer</option>
                  <option value="nepal_qr">Nepal QR</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[#525C56]">Ref / Cheque #</label>
                <input value={evTxnRef} onChange={(e) => setEvTxnRef(e.target.value)} placeholder="Optional" className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
            </div>

            <select value={evResId} onChange={(e) => setEvResId(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
              <option value="">Standalone Event Billing</option>
              {reservations.filter((r) => r.status !== 'cancelled').map((r) => (
                <option key={String(r.id)} value={String(r.id)}>{String(r.reference)} — {String(r.guest_name)}</option>
              ))}
            </select>
            {evResId && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={evChargeFolio} onChange={(e) => setEvChargeFolio(e.target.checked)} />
                Post venue charge directly to linked reservation folio
              </label>
            )}

            <button
              type="submit"
              disabled={Boolean(liveConflict)}
              className="w-full py-2.5 rounded bg-[#38A333] text-white font-semibold hover:bg-[#257521] disabled:opacity-50 cursor-pointer"
            >
              <Plus className="inline w-3.5 h-3.5 mr-1" /> Confirm Banquet Booking &amp; Generate BEO
            </button>
          </form>

          {/* Right: Visual Schedule + Event Bookings + Venue Specs */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
              <div className="p-4 flex items-center justify-between">
                <span className="font-semibold text-sm text-[#18201B]">Banquet &amp; Boardroom Calendar ({eventBookings.length})</span>
                <span className="font-mono text-[#525C56]">Double-booking overlap protection active</span>
              </div>
              {eventBookings.length === 0 ? (
                <p className="p-5 text-[#525C56]">No event bookings scheduled yet.</p>
              ) : (
                eventBookings.map((eb) => {
                  const balance = Math.max(0, eb.total_npr - eb.advance_paid_npr);
                  return (
                    <div key={eb.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-[#18201B]">{eb.event_title}</span>
                            {eb.beo_number && (
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#F3F1EA] text-[#1B6BB0]">
                                {eb.beo_number}
                              </span>
                            )}
                          </div>
                          <div className="text-[#525C56] font-mono mt-0.5">
                            {eb.venue_name} · {eb.event_date} ({eb.start_time}–{eb.end_time}) · {eb.guest_count} pax · {String(eb.seating_style || 'banquet')}
                          </div>
                          <div className="text-[#525C56] mt-0.5">
                            Organizer: {eb.organizer_name} ({eb.organizer_phone}) · {eb.catering_package_name || eb.package_name || 'Hall Booking'}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-bold text-[#18201B]">NPR {eb.total_npr.toLocaleString()}</div>
                          <div className={balance > 0 ? 'text-amber-800' : 'text-[#257521]'}>
                            Paid: {eb.advance_paid_npr.toLocaleString()} · Bal: {balance.toLocaleString()}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E2E0D6]/70">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void openBeo(eb.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] font-medium cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#1B6BB0]" />
                            BEO &amp; Invoice
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPayModalEvent(eb);
                              setEvNewPayAmt(balance > 0 ? balance : 5000);
                              setEvNewPayNote('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#EEF7EE] text-[#257521] border border-[#38A333]/30 font-medium cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Collect Payment
                          </button>
                        </div>
                        <select
                          value={eb.status}
                          onChange={async (e) => {
                            await apiRequest(`/api/v1/admin/events/bookings/${eb.id}/full`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: e.target.value }),
                            });
                            void loadAll();
                          }}
                          className="px-2.5 py-1 border border-[#E2E0D6] rounded bg-white"
                        >
                          <option value="tentative">Tentative</option>
                          <option value="confirmed">Confirmed</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
              <div className="p-4 font-semibold text-sm text-[#18201B]">Venue Capacities &amp; Base Hall Rates</div>
              {venues.map((v) => (
                <div key={v.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#18201B]">{v.name.en}</div>
                    <div className="text-[#525C56]">Equipment: {v.equipment_json.join(', ')}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[#525C56]">Theater Cap:</span>
                    <input
                      type="number"
                      defaultValue={v.capacity_theater}
                      onBlur={async (e) => {
                        await apiRequest(`/api/v1/admin/events/venues/${v.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ capacity_theater: Number(e.target.value), requires_confirmation: false }),
                        });
                        onNotify(`Updated ${v.name.en} capacity.`);
                      }}
                      className="w-20 px-2 py-1 border border-[#E2E0D6] rounded font-mono"
                    />
                    <span className="text-[#525C56]">Full Day NPR:</span>
                    <input
                      type="number"
                      defaultValue={v.base_rate_full_day_npr}
                      onBlur={async (e) => {
                        await apiRequest(`/api/v1/admin/events/venues/${v.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ base_rate_full_day_npr: Number(e.target.value), requires_confirmation: false }),
                        });
                        onNotify(`Updated ${v.name.en} full-day rate.`);
                      }}
                      className="w-24 px-2 py-1 border border-[#E2E0D6] rounded font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. INQUIRIES CONVERSION & GROUP MULTI-ROOM OPS */}
      {subTab === 'inquiries' && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6] text-xs">
          {inquiries.length === 0 ? (
            <p className="p-6 text-[#525C56]">No inquiries recorded yet.</p>
          ) : (
            inquiries.map((inq) => (
              <div key={inq.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-[#18201B] capitalize">
                    {inq.inquiry_type.replace(/_/g, ' ')} · {inq.contact_name} ({inq.organization || 'Individual'})
                  </div>
                  <div className="text-[#525C56] mt-0.5 font-mono">
                    {inq.email} · {inq.phone} · {inq.guest_count} guests · {inq.rooms_required} rooms · Date: {inq.event_date || 'Flexible'}
                  </div>
                  {inq.notes && <p className="text-[#525C56] mt-1">{inq.notes}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ci = inq.event_date && /^\d{4}-\d{2}-\d{2}$/.test(inq.event_date)
                        ? inq.event_date
                        : new Date(Date.now() + 86400000).toISOString().slice(0, 10);
                      const co = new Date(new Date(`${ci}T00:00:00Z`).getTime() + 2 * 86400000).toISOString().slice(0, 10);
                      setConvertInq(inq);
                      setConvMode(
                        inq.inquiry_type === 'group_accommodation'
                          ? 'group_rooms'
                          : inq.rooms_required > 0
                            ? 'both'
                            : 'banquet_event'
                      );
                      setConvCheckIn(ci);
                      setConvCheckOut(co);
                      setConvRoomsCount(Math.max(1, inq.rooms_required || 1));
                      setConvVenueId(inq.inquiry_type === 'boardroom' ? 'boardroom' : 'banquet-hall');
                      setConvTotal(inq.quote_npr || Math.max(15000, (inq.guest_count || 30) * 950));
                    }}
                    className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                  >
                    Convert Inquiry →
                  </button>
                  <select
                    value={inq.status}
                    onChange={async (e) => {
                      await apiRequest(`/api/v1/admin/inquiries/${inq.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: e.target.value }),
                      });
                      onNotify('Inquiry status updated.');
                      void loadAll();
                    }}
                    className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="new">New</option>
                    <option value="quoted">Quoted</option>
                    <option value="follow_up">Follow Up</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 3. SPA & YOGA CATALOG + APPOINTMENTS */}
      {subTab === 'spa' && (
        <div className="grid lg:grid-cols-12 gap-6 text-xs">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const svc = services.find((s) => s.id === apptServiceId);
                await apiRequest('/api/v1/admin/spa/appointments', {
                  method: 'POST',
                  body: JSON.stringify({
                    service_id: apptServiceId,
                    reservation_id: apptResId ? Number(apptResId) : null,
                    guest_name: apptGuest,
                    room_number: apptRoomNo || 'Walk-in',
                    appointment_date: apptDate,
                    appointment_time: apptTime,
                    price_npr: svc?.price_npr ?? 0,
                    charge_to_room: apptChargeRoom && Boolean(apptResId),
                  }),
                });
                setApptGuest('');
                onNotify(apptChargeRoom && apptResId ? 'Spa appointment booked & charged to room folio.' : 'Spa/Yoga session scheduled.');
                void loadAll();
                onRefreshParent?.();
              }}
              className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3"
            >
              <h3 className="font-semibold text-sm text-[#18201B]">Schedule Spa / Yoga Session</h3>
              <select value={apptServiceId} onChange={(e) => setApptServiceId(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E0D6] rounded">
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{s.name.en} ({s.duration_minutes}m · NPR {s.price_npr})</option>
                ))}
              </select>
              <select
                value={apptResId}
                onChange={(e) => {
                  setApptResId(e.target.value);
                  const hit = reservations.find((r) => String(r.id) === e.target.value);
                  if (hit) {
                    setApptGuest(String(hit.guest_name));
                    setApptRoomNo(String(hit.assigned_room_number || ''));
                    setApptChargeRoom(true);
                  }
                }}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
              >
                <option value="">Walk-in / External Guest</option>
                {reservations.filter((r) => ['confirmed', 'checked_in'].includes(String(r.status))).map((r) => (
                  <option key={String(r.id)} value={String(r.id)}>
                    {String(r.reference)} — {String(r.guest_name)} (Rm {String(r.assigned_room_number || 'TBD')})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required value={apptGuest} onChange={(e) => setApptGuest(e.target.value)} placeholder="Guest Name" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                <input value={apptRoomNo} onChange={(e) => setApptRoomNo(e.target.value)} placeholder="Room #" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                <input type="date" value={apptDate} onChange={(e) => setApptDate(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                <input type="time" value={apptTime} onChange={(e) => setApptTime(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={apptChargeRoom} onChange={(e) => setApptChargeRoom(e.target.checked)} disabled={!apptResId} />
                Post session fee to Guest Room Folio
              </label>
              <button type="submit" className="w-full py-2 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
                Book Wellness Session
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/v1/admin/spa/services', {
                  method: 'POST',
                  body: JSON.stringify({
                    category: svcCat,
                    name_en: svcName,
                    description_en: `${svcDur}-minute treatment/session`,
                    duration_minutes: svcDur,
                    price_npr: svcPrice,
                    requires_confirmation: false,
                  }),
                });
                setSvcName('');
                onNotify('Wellness treatment added to catalog.');
                void loadAll();
              }}
              className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3"
            >
              <h4 className="font-semibold text-sm text-[#18201B]">Add Spa / Yoga Service</h4>
              <div className="grid grid-cols-2 gap-2">
                <select value={svcCat} onChange={(e) => setSvcCat(e.target.value as typeof svcCat)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded">
                  <option value="spa">Spa Treatment</option>
                  <option value="yoga">Yoga Class</option>
                  <option value="meditation">Meditation</option>
                  <option value="sauna_steam">Sauna &amp; Steam</option>
                </select>
                <input required value={svcName} onChange={(e) => setSvcName(e.target.value)} placeholder="Service Name" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                <input type="number" min={15} value={svcDur} onChange={(e) => setSvcDur(Number(e.target.value))} placeholder="Minutes" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                <input type="number" min={0} value={svcPrice} onChange={(e) => setSvcPrice(Number(e.target.value))} placeholder="Price NPR" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
              <button type="submit" className="w-full py-2 rounded bg-[#38A333] text-white font-medium cursor-pointer">+ Add to Catalog</button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
              <div className="p-4 font-semibold text-sm text-[#18201B]">Scheduled Spa &amp; Yoga Appointments</div>
              {appointments.length === 0 ? (
                <p className="p-4 text-[#525C56]">No appointments scheduled yet.</p>
              ) : (
                appointments.map((a) => (
                  <div key={a.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#18201B]">{a.guest_name} · {a.service_name}</div>
                      <div className="text-[#525C56] font-mono">
                        {a.appointment_date} {a.appointment_time} {a.room_number ? `· Rm ${a.room_number}` : ''} · NPR {a.price_npr.toLocaleString()} {a.charge_to_room ? '· Folio' : ''}
                      </div>
                    </div>
                    <select
                      value={a.status}
                      onChange={async (e) => {
                        await apiRequest(`/api/v1/admin/spa/appointments/${a.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: e.target.value }),
                        });
                        void loadAll();
                      }}
                      className="px-2.5 py-1 border border-[#E2E0D6] rounded"
                    >
                      <option value="scheduled">Scheduled</option>
                      <option value="in_session">In Session</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                ))
              )}
            </div>

            <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
              <div className="p-4 font-semibold text-sm text-[#18201B]">Wellness Catalog ({services.length})</div>
              {services.map((s) => (
                <div key={s.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">{s.name.en} <span className="font-mono text-[#1B6BB0]">({s.category})</span></div>
                    <div className="text-[#525C56]">{s.duration_minutes} mins · NPR {s.price_npr.toLocaleString()}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/spa/services/${s.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ active: !s.active, requires_confirmation: false }),
                      });
                      void loadAll();
                    }}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${s.active ? 'border-[#38A333] text-[#257521]' : 'border-[#E2E0D6]'}`}
                  >
                    {s.active ? 'Active' : 'Paused'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* EVENT PAYMENT COLLECTION MODAL */}
      {payModalEvent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiRequest<{ receipt_number: string }>(`/api/v1/admin/events/bookings/${payModalEvent.id}/payments`, {
                  method: 'POST',
                  body: JSON.stringify({
                    amount_npr: evNewPayAmt,
                    method: evNewPayMethod,
                    reference_note: evNewPayNote,
                  }),
                });
                onNotify(`Event receipt ${res.receipt_number} recorded.`);
                setPayModalEvent(null);
                await loadAll();
                onRefreshParent?.();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Payment failed');
              }
            }}
            className="w-full max-w-md bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#18201B]">Collect Banquet Event Payment</h3>
                <div className="font-mono text-[#525C56]">{payModalEvent.event_title} ({payModalEvent.beo_number || `#${payModalEvent.id}`})</div>
              </div>
              <button type="button" onClick={() => setPayModalEvent(null)} className="p-1 border border-[#E2E0D6] rounded cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Amount Collected (NPR)</label>
              <input type="number" min={1} required value={evNewPayAmt} onChange={(e) => setEvNewPayAmt(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Payment Method</label>
              <select value={evNewPayMethod} onChange={(e) => setEvNewPayMethod(e.target.value as typeof evNewPayMethod)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white">
                <option value="nepal_qr">Nepal QR (Fonepay / eSewa / Khalti)</option>
                <option value="bank">Bank Transfer / Cheque</option>
                <option value="cash">Cash</option>
                <option value="card">Card POS</option>
              </select>
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Transaction Reference / Note</label>
              <input value={evNewPayNote} onChange={(e) => setEvNewPayNote(e.target.value)} placeholder="Txn ref / UTR / Receipt note" className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded bg-[#38A333] text-white font-semibold cursor-pointer">
              Record Payment &amp; Issue Receipt
            </button>
          </form>
        </div>
      )}

      {/* PRINTABLE BANQUET EVENT ORDER (BEO) & TAX INVOICE */}
      {beoModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-xs my-4">
            <div className="flex items-center justify-between border-b-2 border-[#18201B] pb-3">
              <div className="flex items-center gap-3">
                <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-10 w-auto" />
                <div>
                  <h3 className="text-base font-bold text-[#18201B]">BANQUET EVENT ORDER (BEO) &amp; INVOICE</h3>
                  <div className="text-[#525C56]">{hotelSettings?.name || 'Hotel Ananda Pashupati'} · Tilganga-08, Kathmandu</div>
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="font-bold text-[#1B6BB0]">{beoModal.booking.beo_number || `BEO-${beoModal.booking.id}`}</div>
                <div>{beoModal.booking.event_date}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-[#FAFAF7] p-4 rounded border border-[#E2E0D6]">
              <div><span className="text-[#525C56]">Event Title:</span> <strong>{beoModal.booking.event_title}</strong></div>
              <div><span className="text-[#525C56]">Venue:</span> <strong>{beoModal.booking.venue_name}</strong></div>
              <div><span className="text-[#525C56]">Timing:</span> <strong className="font-mono">{beoModal.booking.start_time} – {beoModal.booking.end_time}</strong></div>
              <div><span className="text-[#525C56]">Seating &amp; Pax:</span> <strong>{beoModal.booking.guest_count} Guests · {String(beoModal.booking.seating_style || 'Banquet')}</strong></div>
              <div><span className="text-[#525C56]">Organizer:</span> {beoModal.booking.organizer_name}</div>
              <div><span className="text-[#525C56]">Contact:</span> {beoModal.booking.organizer_phone} · {beoModal.booking.organizer_email}</div>
              <div className="col-span-2"><span className="text-[#525C56]">Catering Package:</span> <strong>{beoModal.booking.catering_package_name || beoModal.booking.package_name || 'Standard Pure-Veg Package'}</strong></div>
              <div className="col-span-2"><span className="text-[#525C56]">AV &amp; Stage Equipment:</span> {beoModal.booking.equipment_requested || 'Standard venue AV'}</div>
              {beoModal.booking.menu_notes && <div className="col-span-2"><span className="text-[#525C56]">Kitchen / Menu Notes:</span> {beoModal.booking.menu_notes}</div>}
            </div>

            <div className="border border-[#E2E0D6] rounded p-4 space-y-1.5 font-mono">
              {Number(beoModal.booking.hall_charge_npr || 0) > 0 && (
                <div className="flex justify-between"><span>Venue Hall Charge</span><span>NPR {Number(beoModal.booking.hall_charge_npr).toLocaleString()}</span></div>
              )}
              {Number(beoModal.booking.per_plate_npr || 0) > 0 && (
                <div className="flex justify-between">
                  <span>Pure-Veg Catering ({beoModal.booking.guest_count} × NPR {beoModal.booking.per_plate_npr})</span>
                  <span>NPR {(beoModal.booking.guest_count * Number(beoModal.booking.per_plate_npr)).toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-sm border-t border-[#E2E0D6] pt-2">
                <span>Total Contract Amount</span><span>NPR {beoModal.booking.total_npr.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#257521]">
                <span>Advance / Payments Received</span><span>NPR {beoModal.booking.advance_paid_npr.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-bold text-amber-900">
                <span>Balance Due</span><span>NPR {Math.max(0, beoModal.booking.total_npr - beoModal.booking.advance_paid_npr).toLocaleString()}</span>
              </div>
            </div>

            {beoModal.payments.length > 0 && (
              <div className="border-t border-[#E2E0D6] pt-2 space-y-1 font-mono text-[11px]">
                <div className="font-semibold font-sans text-xs">Payment Receipts</div>
                {beoModal.payments.map((p) => (
                  <div key={p.id} className="flex justify-between text-[#525C56]">
                    <span>{p.receipt_number} ({p.method}) {p.reference_note ? `· ${p.reference_note}` : ''}</span>
                    <span>NPR {p.amount_npr.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBeoModal(null)} className="px-3 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">Close</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> Print BEO &amp; Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INQUIRY CONVERSION MODAL */}
      {convertInq && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await apiRequest<{ data: { reference: string } | null; event_id: number | null }>(
                  `/api/v1/admin/inquiries/${convertInq.id}/convert`,
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      convert_mode: convMode,
                      room_type_id: convRoomType,
                      check_in: convCheckIn,
                      check_out: convCheckOut,
                      rooms_count: convRoomsCount,
                      venue_id: convVenueId,
                      event_date: convCheckIn,
                      start_time: convStart,
                      end_time: convEnd,
                      event_total_npr: convTotal,
                      event_advance_npr: convAdvance,
                    }),
                  }
                );
                onNotify(
                  `Converted inquiry #${convertInq.id}${res.data ? ` -> Booking ${res.data.reference}` : ''}${res.event_id ? ` -> Banquet #${res.event_id}` : ''}.`
                );
                setConvertInq(null);
                await loadAll();
                onRefreshParent?.();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Conversion failed');
              }
            }}
            className="w-full max-w-lg bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#18201B]">Convert Inquiry — {convertInq.contact_name}</h3>
                <div className="text-[#525C56]">{convertInq.organization || convertInq.inquiry_type} · {convertInq.guest_count} guests</div>
              </div>
              <button type="button" onClick={() => setConvertInq(null)} className="p-1 border border-[#E2E0D6] rounded cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div>
              <label className="block text-[#525C56] mb-1">Conversion Scope</label>
              <select value={convMode} onChange={(e) => setConvMode(e.target.value as typeof convMode)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white">
                <option value="both">Both: Group Room Block + Banquet/Boardroom Event</option>
                <option value="group_rooms">Group Room Block Only</option>
                <option value="banquet_event">Banquet / Boardroom Event Only</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#525C56] mb-1">Event / Check-In Date</label>
                <input type="date" required value={convCheckIn} onChange={(e) => setConvCheckIn(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              </div>
              {convMode !== 'banquet_event' && (
                <div>
                  <label className="block text-[#525C56] mb-1">Room Check-Out Date</label>
                  <input type="date" required value={convCheckOut} onChange={(e) => setConvCheckOut(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
              )}
            </div>

            {convMode !== 'banquet_event' && (
              <div className="grid grid-cols-2 gap-3 p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6]">
                <div>
                  <label className="block text-[#525C56] mb-1">Room Category</label>
                  <select value={convRoomType} onChange={(e) => setConvRoomType(e.target.value)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white">
                    {roomTypes.length > 0
                      ? roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name.en}</option>)
                      : <option value="namah-deluxe">Namah AC Deluxe Room</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Rooms Required</label>
                  <input type="number" min={1} max={10} value={convRoomsCount} onChange={(e) => setConvRoomsCount(Number(e.target.value))} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono bg-white" />
                </div>
              </div>
            )}

            {convMode !== 'group_rooms' && (
              <div className="grid grid-cols-2 gap-3 p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6]">
                <div className="col-span-2">
                  <label className="block text-[#525C56] mb-1">Banquet / Boardroom Venue</label>
                  <select value={convVenueId} onChange={(e) => setConvVenueId(e.target.value)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white">
                    {venues.map((v) => <option key={v.id} value={v.id}>{v.name.en}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Start Time</label>
                  <input type="time" value={convStart} onChange={(e) => setConvStart(e.target.value)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">End Time</label>
                  <input type="time" value={convEnd} onChange={(e) => setConvEnd(e.target.value)} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Event Total NPR</label>
                  <input type="number" min={0} value={convTotal} onChange={(e) => setConvTotal(Number(e.target.value))} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Advance NPR</label>
                  <input type="number" min={0} value={convAdvance} onChange={(e) => setConvAdvance(Number(e.target.value))} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono" />
                </div>
              </div>
            )}

            <button type="submit" className="w-full py-2.5 rounded bg-[#38A333] text-white font-semibold cursor-pointer">
              Confirm Conversion
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
