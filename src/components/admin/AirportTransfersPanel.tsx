import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Car, Plane, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AirportTransfer } from '../../types/hospitality';

interface AirportTransfersPanelProps {
  reservations: Record<string, unknown>[];
  onNotify: (msg: string) => void;
  onRefreshParent: () => void;
}

export const AirportTransfersPanel: React.FC<AirportTransfersPanelProps> = ({
  reservations,
  onNotify,
  onRefreshParent,
}) => {
  const [transfers, setTransfers] = useState<AirportTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [resId, setResId] = useState('');
  const [direction, setDirection] = useState<'pickup' | 'drop' | 'darshan_shuttle'>('pickup');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [flightNumber, setFlightNumber] = useState('');
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [transferTime, setTransferTime] = useState('12:00');
  const [vehicleType, setVehicleType] = useState('Private Sedan');
  const [driverName, setDriverName] = useState('');
  const [feeNpr, setFeeNpr] = useState(800);
  const [postToFolio, setPostToFolio] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeBookings = useMemo(
    () => reservations.filter((r) => ['confirmed', 'checked_in', 'pending'].includes(String(r.status))),
    [reservations]
  );

  const loadTransfers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: AirportTransfer[] }>('/api/v1/admin/transfers');
      setTransfers(res.data || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load Airport & Darshan transfers');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadTransfers();
  }, [loadTransfers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/v1/admin/transfers', {
        method: 'POST',
        body: JSON.stringify({
          reservation_id: resId ? Number(resId) : null,
          direction,
          guest_name: guestName.trim(),
          guest_phone: guestPhone.trim(),
          flight_number: flightNumber.trim(),
          transfer_date: transferDate,
          transfer_time: transferTime,
          vehicle_type: vehicleType,
          driver_name: driverName.trim(),
          fee_npr: feeNpr,
          post_to_folio: Boolean(postToFolio && resId && feeNpr > 0),
          notes: notes.trim(),
        }),
      });
      setGuestName('');
      setGuestPhone('');
      setFlightNumber('');
      setDriverName('');
      setNotes('');
      onNotify('Airport / Darshan transfer scheduled.');
      await loadTransfers();
      onRefreshParent();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to schedule transfer');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6 text-xs">
      {/* Schedule Transfer Form */}
      <form onSubmit={handleCreate} className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit">
        <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
          <Plane className="w-4 h-4 text-[#1B6BB0]" />
          <span>Schedule TIA Pickup / Drop / Shuttle</span>
        </div>

        <label className="block">
          <span className="block text-[10px] text-[#525C56] mb-1">Link Guest Reservation (Optional)</span>
          <select
            value={resId}
            onChange={(e) => {
              setResId(e.target.value);
              const hit = activeBookings.find((r) => String(r.id) === e.target.value);
              if (hit) {
                setGuestName(String(hit.guest_name || ''));
                setGuestPhone(String(hit.guest_phone || ''));
                setPostToFolio(true);
              }
            }}
            className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded bg-white"
          >
            <option value="">Walk-in / Standalone Transfer</option>
            {activeBookings.map((r) => (
              <option key={String(r.id)} value={String(r.id)}>
                {String(r.reference)} · {String(r.guest_name)} (Rm {String(r.assigned_room_number || 'TBD')})
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: 'pickup', label: 'TIA Pickup' },
            { id: 'drop', label: 'TIA Drop' },
            { id: 'darshan_shuttle', label: 'Darshan Ride' },
          ].map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDirection(d.id as typeof direction)}
              className={`py-1.5 rounded border font-medium cursor-pointer ${
                direction === d.id ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'border-[#E2E0D6] bg-[#FAFAF7]'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <input
          required
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          placeholder="Guest Full Name *"
          className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
        />

        <div className="grid grid-cols-2 gap-2">
          <input
            value={guestPhone}
            onChange={(e) => setGuestPhone(e.target.value)}
            placeholder="Phone / WhatsApp"
            className="px-2.5 py-2 border border-[#E2E0D6] rounded"
          />
          <input
            value={flightNumber}
            onChange={(e) => setFlightNumber(e.target.value)}
            placeholder="Flight # (e.g. RA-206)"
            className="px-2.5 py-2 border border-[#E2E0D6] rounded font-mono"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="date"
            required
            value={transferDate}
            onChange={(e) => setTransferDate(e.target.value)}
            className="px-2.5 py-2 border border-[#E2E0D6] rounded"
          />
          <input
            type="time"
            required
            value={transferTime}
            onChange={(e) => setTransferTime(e.target.value)}
            className="px-2.5 py-2 border border-[#E2E0D6] rounded font-mono"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} className="px-2.5 py-2 border border-[#E2E0D6] rounded bg-white">
            <option value="Private Sedan">Private Sedan</option>
            <option value="SUV Scorpio">SUV / Scorpio</option>
            <option value="HiAce Pilgrim Van">HiAce Pilgrim Van</option>
            <option value="EV Shuttle">EV Shuttle (Tilganga)</option>
          </select>
          <input
            value={driverName}
            onChange={(e) => setDriverName(e.target.value)}
            placeholder="Driver Name"
            className="px-2.5 py-2 border border-[#E2E0D6] rounded"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 items-center">
          <label className="block">
            <span className="block text-[10px] text-[#525C56] mb-0.5">Transfer Fee (NPR)</span>
            <input
              type="number"
              min={0}
              value={feeNpr}
              onChange={(e) => setFeeNpr(Number(e.target.value))}
              className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded font-mono"
            />
          </label>
          <label className="flex items-center gap-1.5 pt-3 cursor-pointer">
            <input
              type="checkbox"
              disabled={!resId || feeNpr <= 0}
              checked={Boolean(postToFolio && resId && feeNpr > 0)}
              onChange={(e) => setPostToFolio(e.target.checked)}
            />
            <span>Post to Folio B</span>
          </label>
        </div>

        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (placard text, luggage, temple gate)..."
          className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
        />

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 rounded bg-[#38A333] text-white font-semibold hover:bg-[#257521] disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Scheduling...' : '+ Schedule Transfer'}
        </button>
      </form>

      {/* Transfer Dispatch Board */}
      <div className="lg:col-span-8 bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E0D6] bg-[#FAFAF7] flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
              <Car className="w-4 h-4 text-[#38A333]" />
              Tribhuvan Airport (TIA) &amp; Pashupatinath Shuttle Dispatch ({transfers.length})
            </h3>
            <p className="text-[11px] text-[#525C56]">5 minutes from Tribhuvan International Airport &amp; 300m from Pashupatinath Gate.</p>
          </div>
          <button
            type="button"
            onClick={() => void loadTransfers()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-[#525C56]">Loading airport transfers...</div>
        ) : transfers.length === 0 ? (
          <div className="p-8 text-center text-[#525C56]">No transfers scheduled yet. Add an airport pickup, drop, or temple shuttle on the left.</div>
        ) : (
          <div className="divide-y divide-[#E2E0D6]">
            {transfers.map((tr) => (
              <div key={tr.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#EDF4FA] text-[#1B6BB0] font-semibold uppercase text-[10px]">
                      {tr.direction.replace('_', ' ')}
                    </span>
                    <span className="font-mono font-bold text-[#18201B]">
                      {tr.transfer_date} @ {tr.transfer_time}
                    </span>
                    {tr.flight_number && (
                      <span className="font-mono px-1.5 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] text-[10px]">
                        Flight {tr.flight_number}
                      </span>
                    )}
                    {tr.reservation_reference && (
                      <span className="font-mono text-[#1B6BB0] text-[11px]">{tr.reservation_reference}</span>
                    )}
                  </div>
                  <div className="font-semibold text-[#18201B]">
                    {tr.guest_name} {tr.guest_phone ? `· ${tr.guest_phone}` : ''} · {tr.vehicle_type}
                  </div>
                  <div className="text-[#525C56]">
                    Driver: <strong>{tr.driver_name || 'Unassigned'}</strong> · Fee: <strong className="font-mono">NPR {tr.fee_npr.toLocaleString()}</strong>
                    {tr.posted_to_folio ? ' (Posted to Folio)' : ''}
                    {tr.notes ? ` · ${tr.notes}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    defaultValue={tr.driver_name}
                    onBlur={async (e) => {
                      const val = e.target.value.trim();
                      if (val === tr.driver_name) return;
                      await apiRequest(`/api/v1/admin/transfers/${tr.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ driver_name: val, status: val ? 'driver_assigned' : tr.status }),
                      });
                      onNotify(`Assigned driver ${val || 'Unassigned'} to ${tr.guest_name}.`);
                      void loadTransfers();
                    }}
                    placeholder="Driver name..."
                    className="w-32 px-2 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                  />
                  <select
                    value={tr.status}
                    onChange={async (e) => {
                      await apiRequest(`/api/v1/admin/transfers/${tr.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: e.target.value }),
                      });
                      onNotify(`Transfer #${tr.id} status: ${e.target.value}.`);
                      void loadTransfers();
                    }}
                    className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="driver_assigned">Driver Assigned</option>
                    <option value="en_route">En Route</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
