import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  Bell,
  Check,
  CheckSquare,
  ClipboardList,
  LogIn,
  LogOut,
  MessageSquarePlus,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  HousekeepingChecklistItem,
  MobileOpsPayload,
  RoomStatus,
  StaffNotificationItem,
  StaffSession,
  SyncedRoomRecord,
} from '../../types/hospitality';

interface StaffMobileOpsProps {
  staff: StaffSession;
  onNotify: (msg: string) => void;
  onOpenFolio: (ref: string) => void;
  onOpenWalkIn: () => void;
  onOpenCheckInKyc?: (resId: number) => void;
  onDoResAction: (resId: number, action: string, roomId?: number) => Promise<void>;
  onRefreshParent: () => void;
}

type MobileTab = 'shift' | 'frontdesk' | 'hk' | 'maint' | 'rooms';

function defaultTabForRole(role: string): MobileTab {
  if (role === 'housekeeping') return 'hk';
  if (role === 'maintenance') return 'maint';
  if (role === 'reception' || role === 'front_office_manager' || role === 'booking_manager') return 'frontdesk';
  return 'shift';
}

export const StaffMobileOps: React.FC<StaffMobileOpsProps> = ({
  staff,
  onNotify,
  onOpenFolio,
  onOpenWalkIn,
  onOpenCheckInKyc,
  onDoResAction,
  onRefreshParent,
}) => {
  const [data, setData] = useState<MobileOpsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<MobileTab>(() => defaultTabForRole(staff.role));

  // Shift Handoff form
  const [noteDept, setNoteDept] = useState<'all' | 'frontdesk' | 'housekeeping' | 'maintenance' | 'restaurant'>('all');
  const [notePrio, setNotePrio] = useState<'normal' | 'urgent'>('normal');
  const [noteMsg, setNoteMsg] = useState('');
  const [notePinned, setNotePinned] = useState(false);

  // Housekeeping filters & Lost/Found form
  const [hkFilter, setHkFilter] = useState<'open' | 'mine' | 'turnover' | 'ready'>('open');
  const [expandedChecklistId, setExpandedChecklistId] = useState<number | null>(null);
  const [lfRoom, setLfRoom] = useState('101');
  const [lfItem, setLfItem] = useState('');

  // Maintenance Quick Report
  const [mRoomId, setMRoomId] = useState('');
  const [mCat, setMCat] = useState('Electrical');
  const [mDesc, setMDesc] = useState('');
  const [mOos, setMOos] = useState(false);
  const [ticketNotes, setTicketNotes] = useState<Record<number, string>>({});

  // Room Quick Rack
  const [floorFilter, setFloorFilter] = useState('all');
  const [roomQuery, setRoomQuery] = useState('');
  const [selectedRoom, setSelectedRoom] = useState<SyncedRoomRecord | null>(null);
  const [liveAlerts, setLiveAlerts] = useState<StaffNotificationItem[]>([]);

  const isPrivileged = staff.role === 'super_admin' || staff.role === 'owner';
  const canWalkIn = isPrivileged || staff.permissions.includes('reservations:write') || staff.permissions.includes('frontdesk:write');
  const canFrontDesk = isPrivileged || staff.permissions.includes('frontdesk:write') || staff.permissions.includes('reservations:write');
  const canHk = isPrivileged || staff.permissions.includes('housekeeping:write');
  const canMaint = isPrivileged || staff.permissions.includes('maintenance:write') || staff.permissions.includes('services:write');
  const canRooms = isPrivileged || staff.permissions.includes('rooms:write') || canHk || canFrontDesk;

  const allowedTabs = useMemo(() => {
    const out: MobileTab[] = ['shift'];
    if (canFrontDesk) out.push('frontdesk');
    if (canHk) out.push('hk');
    if (canMaint) out.push('maint');
    if (canRooms) out.push('rooms');
    return out;
  }, [canFrontDesk, canHk, canMaint, canRooms]);

  useEffect(() => {
    if (!allowedTabs.includes(tab) && allowedTabs[0]) {
      setTab(allowedTabs[0]);
    }
  }, [allowedTabs, tab]);

  const loadMobileData = useCallback(async () => {
    setLoading(true);
    try {
      const [payload, notifRes] = await Promise.all([
        apiRequest<MobileOpsPayload>('/api/v1/admin/mobile-ops'),
        apiRequest<{ data: StaffNotificationItem[] }>('/api/v1/admin/notifications?limit=15').catch(() => ({ data: [] })),
      ]);
      setData(payload);
      setLiveAlerts(notifRes.data || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load Mobile Ops');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadMobileData();
    const timer = window.setInterval(() => {
      void apiRequest<{ data: StaffNotificationItem[] }>('/api/v1/admin/notifications?limit=15')
        .then((res) => setLiveAlerts(res.data || []))
        .catch(() => {});
    }, 20000);
    return () => window.clearInterval(timer);
  }, [loadMobileData]);

  const refreshAll = async () => {
    await loadMobileData();
    onRefreshParent();
  };

  const rooms = data?.rooms || [];
  const floors = useMemo(
    () => Array.from(new Set(rooms.map((r) => String(r.floor)))).sort((a, b) => Number(a) - Number(b)),
    [rooms]
  );

  const filteredRooms = useMemo(() => {
    const q = roomQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (floorFilter !== 'all' && String(r.floor) !== floorFilter) return false;
      if (q) {
        const hay = `${r.room_number} ${r.room_type_code} ${r.current_stay?.guest_name || ''} ${r.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rooms, floorFilter, roomQuery]);

  const filteredHkTasks = useMemo(() => {
    const all = data?.housekeeping_tasks || [];
    if (hkFilter === 'mine') {
      return all.filter(
        (t) =>
          String(t.status) !== 'ready' &&
          (String(t.assigned_to).toLowerCase() === staff.full_name.toLowerCase() || String(t.assigned_to) === 'Unassigned')
      );
    }
    if (hkFilter === 'turnover') return all.filter((t) => String(t.status) !== 'ready' && String(t.task_type) === 'turnover');
    if (hkFilter === 'ready') return all.filter((t) => String(t.status) === 'ready');
    return all.filter((t) => String(t.status) !== 'ready');
  }, [data, hkFilter, staff.full_name]);

  const dirtyBlockingArrivals = useMemo(() => {
    if (!data) return [];
    return data.arrivals.filter((a) => {
      if (!a.assigned_room_id) return false;
      const rm = rooms.find((r) => r.id === Number(a.assigned_room_id));
      return rm && ['dirty', 'cleaning', 'maintenance', 'out_of_service'].includes(rm.status);
    });
  }, [data, rooms]);

  if (loading && !data) {
    return (
      <div className="max-w-6xl mx-auto bg-white border border-[#E2E0D6] rounded-xl p-6 text-xs text-[#525C56]">
        Loading Staff Mobile Operations workspace...
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto pb-24 lg:pb-6 space-y-5">
      {/* Staff Shift Header & Desktop Tab Switcher */}
      <div className="bg-white border border-[#E2E0D6] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-base font-semibold text-[#18201B]">{staff.full_name} · Shift Operations</div>
          <div className="text-xs text-[#525C56] font-mono tabular-nums">
            {staff.role.replace(/_/g, ' ')} · {data?.server_date} · {data?.summary.dirty_rooms_count ?? 0} dirty · {data?.summary.open_qr_count ?? 0} QR open
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden lg:flex items-center gap-1 p-1 bg-[#F3F1EA] rounded-lg">
            {[
              { id: 'shift' as MobileTab, label: 'My Shift' },
              { id: 'frontdesk' as MobileTab, label: `Front Desk (${(data?.summary.arrivals_count ?? 0) + (data?.summary.departures_count ?? 0)})` },
              { id: 'hk' as MobileTab, label: `Housekeeping (${data?.summary.open_hk_count ?? 0})` },
              { id: 'maint' as MobileTab, label: `Maint & QR (${(data?.summary.open_maint_count ?? 0) + (data?.summary.open_qr_count ?? 0)})` },
              { id: 'rooms' as MobileTab, label: `Room Rack (${rooms.length})` },
            ]
              .filter((item) => allowedTabs.includes(item.id))
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === item.id ? 'bg-white text-[#18201B] shadow-xs' : 'text-[#525C56] hover:text-[#18201B]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
          </div>

          {canWalkIn && (
            <button
              type="button"
              onClick={onOpenWalkIn}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#38A333] text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Walk-In
            </button>
          )}
          <button
            type="button"
            onClick={refreshAll}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E0D6] text-xs font-medium hover:bg-[#F3F1EA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Sync
          </button>
        </div>
      </div>

      {/* Live Unread Alerts Strip */}
      {liveAlerts.filter((a) => !a.is_read).length > 0 && (
        <div className="bg-[#FFFBEB] border border-amber-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-[#EA580C] shrink-0" />
            <div className="truncate font-medium text-[#18201B]">
              {liveAlerts.find((a) => !a.is_read)?.title} —{' '}
              <span className="font-normal text-[#525C56]">{liveAlerts.find((a) => !a.is_read)?.message}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              const first = liveAlerts.find((a) => !a.is_read);
              if (!first) return;
              const res = await apiRequest<{ data: StaffNotificationItem[] }>('/api/v1/admin/notifications/read', {
                method: 'POST',
                body: JSON.stringify({ id: first.id }),
              });
              setLiveAlerts(res.data || []);
            }}
            className="min-h-[34px] px-2.5 py-1 rounded bg-white border border-amber-300 text-amber-950 font-medium shrink-0 cursor-pointer"
          >
            Acknowledge ({liveAlerts.filter((a) => !a.is_read).length})
          </button>
        </div>
      )}

      {/* TAB 1: MY SHIFT & PERSISTENT HANDOFF NOTES */}
      {tab === 'shift' && data && (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Arrivals Today', val: data.summary.arrivals_count, sub: `${data.summary.departures_count} departures`, target: 'frontdesk' as MobileTab },
                { label: 'In-House Guests', val: data.summary.in_house_count, sub: 'Active occupied stays', target: 'frontdesk' as MobileTab },
                { label: 'Open Housekeeping', val: data.summary.open_hk_count, sub: `${data.summary.dirty_rooms_count} dirty/cleaning`, target: 'hk' as MobileTab },
                { label: 'Maint & QR Alerts', val: data.summary.open_qr_count + data.summary.open_maint_count, sub: `${data.summary.open_qr_count} QR · ${data.summary.open_maint_count} Eng`, target: 'maint' as MobileTab },
              ].map((card) => (
                <button
                  key={card.label}
                  type="button"
                  onClick={() => setTab(card.target)}
                  className="min-h-[92px] text-left bg-white border border-[#E2E0D6] rounded-xl p-4 hover:border-[#1B6BB0] transition-colors cursor-pointer"
                >
                  <div className="text-xs text-[#525C56]">{card.label}</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#18201B] mt-1">{card.val}</div>
                  <div className="text-[11px] text-[#525C56] mt-0.5">{card.sub}</div>
                </button>
              ))}
            </div>

            {dirtyBlockingArrivals.length > 0 && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2 text-xs">
                <div className="font-semibold text-amber-950">
                  Priority Turnovers Needed ({dirtyBlockingArrivals.length})
                </div>
                {dirtyBlockingArrivals.map((a) => (
                  <div key={String(a.id)} className="flex items-center justify-between gap-2 pt-1 border-t border-amber-200">
                    <span>
                      Rm <strong>{String(a.assigned_room_number)}</strong> · {String(a.guest_name)} arriving today
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('hk')}
                      className="min-h-[36px] px-2.5 py-1 rounded bg-amber-900 text-white font-medium cursor-pointer"
                    >
                      Open HK
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Urgent QR Concierge Preview */}
            <div className="bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm text-[#18201B]">Live QR Concierge Requests</h3>
                <button type="button" onClick={() => setTab('maint')} className="text-[#1B6BB0] hover:underline cursor-pointer">
                  All ({data.summary.open_qr_count}) →
                </button>
              </div>
              {data.guest_services.filter((g) => g.status !== 'completed' && g.status !== 'cancelled').slice(0, 4).length === 0 ? (
                <p className="text-[#525C56]">All in-room guest QR requests are resolved.</p>
              ) : (
                data.guest_services
                  .filter((g) => g.status !== 'completed' && g.status !== 'cancelled')
                  .slice(0, 4)
                  .map((gs) => (
                    <div key={gs.id} className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold font-mono text-[#18201B]">
                          Rm {gs.room_number} · {gs.category.replace(/_/g, ' ')} {gs.priority === 'urgent' ? '· URGENT' : ''}
                        </div>
                        <div className="text-[#525C56]">{gs.details}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/guest-services/${gs.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'completed', assigned_to: staff.full_name }),
                          });
                          onNotify(`QR request for Room ${gs.room_number} completed.`);
                          await refreshAll();
                        }}
                        className="min-h-[44px] px-3.5 rounded-lg bg-[#1B6BB0] text-white font-medium shrink-0 cursor-pointer"
                      >
                        Done
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>

          {/* Shift Handoff Log */}
          <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-[#1B6BB0]" />
                Cross-Department Shift Handoff Notes
              </h3>
              <span className="font-mono text-[#525C56]">{data.shift_notes.filter((n) => !n.resolved).length} active</span>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!noteMsg.trim()) return;
                await apiRequest('/api/v1/admin/mobile-ops/shift-notes', {
                  method: 'POST',
                  body: JSON.stringify({
                    department: noteDept,
                    priority: notePrio,
                    message: noteMsg.trim(),
                    pinned: notePinned,
                  }),
                });
                setNoteMsg('');
                setNotePinned(false);
                onNotify('Shift handoff note posted.');
                await loadMobileData();
              }}
              className="p-3.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg space-y-2.5"
            >
              <div className="flex flex-wrap gap-2">
                <select value={noteDept} onChange={(e) => setNoteDept(e.target.value as typeof noteDept)} className="min-h-[40px] px-2.5 border border-[#E2E0D6] rounded bg-white">
                  <option value="all">All Departments</option>
                  <option value="frontdesk">Front Desk</option>
                  <option value="housekeeping">Housekeeping</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="restaurant">Parikar Dining</option>
                </select>
                <select value={notePrio} onChange={(e) => setNotePrio(e.target.value as typeof notePrio)} className="min-h-[40px] px-2.5 border border-[#E2E0D6] rounded bg-white">
                  <option value="normal">Normal Priority</option>
                  <option value="urgent">Urgent Alert</option>
                </select>
                <label className="min-h-[40px] inline-flex items-center gap-1.5 px-2 text-[#525C56] cursor-pointer">
                  <input type="checkbox" checked={notePinned} onChange={(e) => setNotePinned(e.target.checked)} />
                  Pin to top
                </label>
              </div>
              <div className="flex gap-2">
                <input
                  required
                  type="text"
                  value={noteMsg}
                  onChange={(e) => setNoteMsg(e.target.value)}
                  placeholder="Leave note for next shift (e.g. Room 302 early airport transfer at 5:30 AM)..."
                  className="flex-1 min-h-[44px] px-3 border border-[#E2E0D6] rounded bg-white"
                />
                <button type="submit" className="min-h-[44px] px-4 rounded bg-[#18201B] text-white font-medium shrink-0 cursor-pointer">
                  Post
                </button>
              </div>
            </form>

            <div className="divide-y divide-[#E2E0D6]">
              {data.shift_notes.length === 0 ? (
                <p className="py-4 text-[#525C56]">No shift handoff notes recorded yet.</p>
              ) : (
                data.shift_notes.map((n) => (
                  <div key={n.id} className={`py-3 flex items-start justify-between gap-3 ${n.resolved ? 'opacity-60' : ''}`}>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#525C56]">
                        <span className="uppercase font-semibold text-[#1B6BB0]">{n.department}</span>
                        {n.priority === 'urgent' && <span className="text-red-700 font-semibold">· URGENT</span>}
                        {n.pinned && <span className="text-amber-800 font-semibold">· PINNED</span>}
                        <span>· {n.author_name}</span>
                        <span>· {n.created_at.slice(0, 16)}</span>
                      </div>
                      <p className={`text-[#18201B] ${n.resolved ? 'line-through' : ''}`}>{n.message}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/mobile-ops/shift-notes/${n.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ pinned: !n.pinned }),
                          });
                          await loadMobileData();
                        }}
                        className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded border cursor-pointer ${
                          n.pinned ? 'bg-amber-100 border-amber-300 text-amber-900' : 'border-[#E2E0D6] text-[#525C56]'
                        }`}
                        title="Toggle Pin"
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/mobile-ops/shift-notes/${n.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ resolved: !n.resolved }),
                          });
                          await loadMobileData();
                        }}
                        className="min-h-[40px] px-3 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                      >
                        {n.resolved ? 'Reopen' : 'Resolve'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FRONT DESK TOUCH OPS */}
      {tab === 'frontdesk' && data && (
        <div className="grid lg:grid-cols-3 gap-5">
          {/* Arrivals */}
          <div className="bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <LogIn className="w-4 h-4 text-[#38A333]" />
              Arrivals ({data.arrivals.length})
            </h3>
            {data.arrivals.length === 0 ? (
              <p className="text-[#525C56]">No pending arrivals due today.</p>
            ) : (
              data.arrivals.map((a) => {
                const cleanCandidates = rooms.filter(
                  (rm) => !rm.is_blocked && ['available', 'inspected'].includes(rm.status) && rm.room_type_id === String(a.room_type_id)
                );
                return (
                  <div key={String(a.id)} className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#18201B] text-sm">{String(a.guest_name)}</div>
                        <div className="font-mono text-[#525C56]">
                          {String(a.reference)} · Rm {String(a.assigned_room_number || 'Unassigned')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenFolio(String(a.reference))}
                        className="min-h-[40px] px-2.5 rounded border border-[#E2E0D6] bg-white cursor-pointer"
                      >
                        Folio
                      </button>
                    </div>
                    {!a.assigned_room_id && (
                      <select
                        defaultValue=""
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          await onDoResAction(Number(a.id), 'assign_room', Number(e.target.value));
                          await refreshAll();
                        }}
                        className="w-full min-h-[44px] px-2.5 bg-white border border-[#E2E0D6] rounded font-mono"
                      >
                        <option value="">Assign clean room...</option>
                        {cleanCandidates.map((rm) => (
                          <option key={rm.id} value={String(rm.id)}>
                            Rm {rm.room_number} ({rm.status})
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={!a.assigned_room_id && !onOpenCheckInKyc}
                      onClick={async () => {
                        if (onOpenCheckInKyc) {
                          onOpenCheckInKyc(Number(a.id));
                          return;
                        }
                        await onDoResAction(Number(a.id), 'check_in');
                        await refreshAll();
                      }}
                      className="w-full min-h-[44px] rounded-lg bg-[#38A333] text-white font-medium disabled:bg-[#E2E0D6] disabled:text-[#525C56] cursor-pointer"
                    >
                      Check In + KYC
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Departures */}
          <div className="bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <LogOut className="w-4 h-4 text-[#1B6BB0]" />
              Departures ({data.departures.length})
            </h3>
            {data.departures.length === 0 ? (
              <p className="text-[#525C56]">No departures due today.</p>
            ) : (
              data.departures.map((d) => {
                const balance = Math.max(0, Number(d.total_npr || 0) - Number(d.paid_npr || 0));
                return (
                  <div key={String(d.id)} className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg space-y-2.5">
                    <div>
                      <div className="font-semibold text-[#18201B] text-sm">{String(d.guest_name)}</div>
                      <div className="font-mono text-[#525C56]">
                        Rm {String(d.assigned_room_number)} · {String(d.reference)}
                      </div>
                      <div className={`font-mono mt-0.5 ${balance > 0 ? 'text-amber-800 font-semibold' : 'text-[#257521]'}`}>
                        Balance: NPR {balance.toLocaleString()}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenFolio(String(d.reference))}
                        className="min-h-[44px] rounded-lg border border-[#E2E0D6] bg-white font-medium cursor-pointer"
                      >
                        Folio / Pay
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDoResAction(Number(d.id), 'check_out');
                          await refreshAll();
                        }}
                        className="min-h-[44px] rounded-lg bg-[#1B6BB0] text-white font-medium cursor-pointer"
                      >
                        Check Out
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* In-House */}
          <div className="bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-[#18201B]">In-House Stays ({data.in_house.length})</h3>
            {data.in_house.length === 0 ? (
              <p className="text-[#525C56]">No rooms currently occupied.</p>
            ) : (
              data.in_house.map((g) => (
                <div key={String(g.id)} className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#18201B]">Rm {String(g.assigned_room_number)} · {String(g.guest_name)}</div>
                    <div className="font-mono text-[#525C56]">Out {String(g.check_out)} · {String(g.payment_status)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenFolio(String(g.reference))}
                    className="min-h-[44px] px-3 rounded-lg border border-[#E2E0D6] bg-white font-medium cursor-pointer"
                  >
                    Folio
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: HOUSEKEEPING TOUCH OPS + CHECKLISTS + LOST & FOUND */}
      {tab === 'hk' && data && (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white border border-[#E2E0D6] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-1 p-1 bg-[#F3F1EA] rounded-lg">
                {[
                  { id: 'open', label: `Open (${data.summary.open_hk_count})` },
                  { id: 'mine', label: 'My Queue' },
                  { id: 'turnover', label: 'Turnovers' },
                  { id: 'ready', label: 'Completed' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHkFilter(f.id as typeof hkFilter)}
                    className={`min-h-[38px] px-3 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                      hkFilter === f.id ? 'bg-white text-[#18201B] shadow-xs' : 'text-[#525C56]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiRequest<{ created_count: number }>('/api/v1/admin/housekeeping/sync-dirty', { method: 'POST' });
                  onNotify(res.created_count > 0 ? `Synced ${res.created_count} dirty room(s).` : 'All dirty rooms already tracked.');
                  await refreshAll();
                }}
                className="min-h-[40px] px-3 rounded-lg border border-[#E2E0D6] hover:bg-[#F3F1EA] font-medium cursor-pointer"
              >
                Sync Dirty Rooms
              </button>
            </div>

            {filteredHkTasks.length === 0 ? (
              <div className="bg-white border border-[#E2E0D6] rounded-xl p-8 text-center text-xs text-[#525C56]">
                No housekeeping tasks in this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredHkTasks.map((t) => {
                  const taskId = Number(t.id);
                  const checklist = (t.checklist || []) as HousekeepingChecklistItem[];
                  const doneCount = checklist.filter((c) => c.done).length;
                  const isExpanded = expandedChecklistId === taskId;
                  return (
                    <div key={taskId} className="bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-base font-semibold font-mono text-[#18201B]">
                            Room {String(t.room_number)} · <span className="capitalize">{String(t.task_type).replace(/_/g, ' ')}</span>
                          </div>
                          <div className="text-[#525C56]">
                            Floor {String(t.floor || 1)} · Priority: <strong className="uppercase">{String(t.priority)}</strong> · Assigned: <strong>{String(t.assigned_to)}</strong>
                          </div>
                          {Boolean(t.notes) && <div className="text-[#525C56] mt-0.5">{String(t.notes)}</div>}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/v1/admin/housekeeping/${taskId}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ claim_self: true }),
                              });
                              onNotify(`Room ${t.room_number} assigned to ${staff.full_name}.`);
                              await refreshAll();
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1 px-3 rounded-lg border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            Claim
                          </button>
                          <select
                            aria-label={`Assign Room ${t.room_number} task`}
                            value={String(t.assigned_to)}
                            onChange={async (e) => {
                              await apiRequest(`/api/v1/admin/housekeeping/${taskId}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ assigned_to: e.target.value }),
                              });
                              onNotify(`Task reassigned to ${e.target.value}.`);
                              await refreshAll();
                            }}
                            className="min-h-[40px] px-2.5 border border-[#E2E0D6] rounded-lg bg-[#FAFAF7]"
                          >
                            <option value="Unassigned">Unassigned</option>
                            {data.staff_roster.map((st) => (
                              <option key={st.id} value={st.full_name}>{st.full_name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Interactive Checklist Accordion */}
                      {checklist.length > 0 && (
                        <div className="border-t border-[#E2E0D6] pt-2">
                          <button
                            type="button"
                            onClick={() => setExpandedChecklistId(isExpanded ? null : taskId)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 font-medium text-[#1B6BB0] cursor-pointer"
                          >
                            <CheckSquare className="w-4 h-4" />
                            Room Checklist ({doneCount}/{checklist.length} done) {isExpanded ? '▲' : '▼'}
                          </button>
                          {isExpanded && (
                            <div className="mt-2 grid sm:grid-cols-2 gap-1.5">
                              {checklist.map((item, idx) => (
                                <label
                                  key={item.label}
                                  className="min-h-[42px] px-3 py-2 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={item.done}
                                    onChange={async () => {
                                      const nextList = checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
                                      await apiRequest(`/api/v1/admin/housekeeping/${taskId}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ checklist: nextList }),
                                      });
                                      await loadMobileData();
                                    }}
                                    className="w-4 h-4"
                                  />
                                  <span className={item.done ? 'line-through text-[#525C56]' : 'text-[#18201B]'}>{item.label}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Stage Touch Buttons (Synced to Room Rack) */}
                      <div className="grid grid-cols-4 gap-2 pt-1">
                        {(['dirty', 'cleaning', 'inspection', 'ready'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/v1/admin/housekeeping/${taskId}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: st }),
                              });
                              onNotify(`Room ${t.room_number} marked ${st}. Room Rack synced.`);
                              await refreshAll();
                            }}
                            className={`min-h-[44px] rounded-lg border font-medium capitalize cursor-pointer ${
                              String(t.status) === st
                                ? 'bg-[#38A333] text-white border-[#38A333]'
                                : 'bg-[#FAFAF7] border-[#E2E0D6] text-[#18201B]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Mobile Lost & Found Logger */}
          <div className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-3 h-fit text-xs">
            <h3 className="text-sm font-semibold text-[#18201B]">Lost &amp; Found Log</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!lfItem.trim()) return;
                await apiRequest('/api/v1/admin/lost-and-found', {
                  method: 'POST',
                  body: JSON.stringify({ room_number: lfRoom, item_description: lfItem.trim(), found_by: staff.full_name }),
                });
                setLfItem('');
                onNotify('Lost & Found logged.');
                await refreshAll();
              }}
              className="space-y-2 pb-3 border-b border-[#E2E0D6]"
            >
              <input
                required
                type="text"
                value={lfRoom}
                onChange={(e) => setLfRoom(e.target.value)}
                placeholder="Room / Area (e.g. 204)"
                className="w-full min-h-[42px] px-3 border border-[#E2E0D6] rounded-lg"
              />
              <input
                required
                type="text"
                value={lfItem}
                onChange={(e) => setLfItem(e.target.value)}
                placeholder="Item found (e.g. Charger, Shawl)..."
                className="w-full min-h-[42px] px-3 border border-[#E2E0D6] rounded-lg"
              />
              <button type="submit" className="w-full min-h-[44px] rounded-lg bg-[#1B6BB0] text-white font-medium cursor-pointer">
                + Log Found Item
              </button>
            </form>
            <div className="space-y-2">
              {data.lost_and_found.slice(0, 8).map((l) => (
                <div key={String(l.id)} className="p-2.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-[#18201B]">Rm {String(l.room_number)}: {String(l.item_description)}</div>
                    <div className="text-[11px] text-[#525C56]">By {String(l.found_by)}</div>
                  </div>
                  <select
                    aria-label="Lost and found status"
                    value={String(l.status)}
                    onChange={async (e) => {
                      await apiRequest(`/api/v1/admin/lost-and-found/${l.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: e.target.value }),
                      });
                      await loadMobileData();
                    }}
                    className="min-h-[38px] px-2 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="found">Found</option>
                    <option value="held">Held</option>
                    <option value="claimed">Claimed</option>
                    <option value="disposed">Disposed</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MAINTENANCE & QR CONCIERGE */}
      {tab === 'maint' && data && (
        <div className="grid lg:grid-cols-12 gap-5 text-xs">
          {/* QR Queue */}
          <div className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-3 h-fit">
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[#1B6BB0]" />
              QR Guest Concierge Queue ({data.summary.open_qr_count} open)
            </h3>
            {data.guest_services.slice(0, 12).map((gs) => (
              <div key={gs.id} className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-[#18201B]">
                      Rm {gs.room_number} · {gs.category.replace(/_/g, ' ')} {gs.priority === 'urgent' ? '· URGENT' : ''}
                    </div>
                    <div className="text-[#525C56]">{gs.details}</div>
                  </div>
                  <span className="font-mono capitalize text-[#1B6BB0]">{gs.status.replace('_', ' ')}</span>
                </div>
                {gs.status !== 'completed' && gs.status !== 'cancelled' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/guest-services/${gs.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'in_progress', assigned_to: staff.full_name }),
                        });
                        onNotify(`QR #${gs.id} acknowledged by ${staff.full_name}.`);
                        await refreshAll();
                      }}
                      className="min-h-[42px] rounded-lg border border-[#E2E0D6] bg-white font-medium cursor-pointer"
                    >
                      In Progress
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/guest-services/${gs.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'completed', assigned_to: staff.full_name }),
                        });
                        onNotify(`QR #${gs.id} completed.`);
                        await refreshAll();
                      }}
                      className="min-h-[42px] rounded-lg bg-[#38A333] text-white font-medium cursor-pointer"
                    >
                      Complete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Maintenance Tickets & Quick Report */}
          <div className="lg:col-span-7 space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!mDesc.trim()) return;
                const selectedRm = rooms.find((r) => String(r.id) === mRoomId);
                await apiRequest('/api/v1/admin/maintenance', {
                  method: 'POST',
                  body: JSON.stringify({
                    room_id: mRoomId ? Number(mRoomId) : null,
                    location: selectedRm ? `Room ${selectedRm.room_number}` : 'Common Area',
                    category: mCat,
                    priority: mOos ? 'high' : 'normal',
                    description: mDesc.trim(),
                    assigned_to: staff.full_name,
                    takes_room_out_of_service: mOos,
                  }),
                });
                setMDesc('');
                onNotify('Engineering ticket logged.');
                await refreshAll();
              }}
              className="bg-white border border-[#E2E0D6] rounded-xl p-4 space-y-2.5"
            >
              <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-[#1B6BB0]" />
                Quick Report Engineering / Maintenance Issue
              </h3>
              <div className="grid sm:grid-cols-2 gap-2">
                <select value={mRoomId} onChange={(e) => setMRoomId(e.target.value)} className="min-h-[42px] px-2.5 border border-[#E2E0D6] rounded-lg bg-white">
                  <option value="">Common Area / Lobby</option>
                  {rooms.map((rm) => (
                    <option key={rm.id} value={String(rm.id)}>Room {rm.room_number} (Fl {rm.floor})</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={mCat}
                  onChange={(e) => setMCat(e.target.value)}
                  placeholder="Category (Electrical, Plumbing, AC)"
                  className="min-h-[42px] px-2.5 border border-[#E2E0D6] rounded-lg"
                />
              </div>
              <textarea
                required
                rows={2}
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Describe technical fault..."
                className="w-full p-2.5 border border-[#E2E0D6] rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[#525C56] cursor-pointer">
                  <input type="checkbox" checked={mOos} onChange={(e) => setMOos(e.target.checked)} />
                  Take room Out of Service immediately
                </label>
                <button type="submit" className="min-h-[44px] px-4 rounded-lg bg-[#1B6BB0] text-white font-medium cursor-pointer">
                  Submit Ticket
                </button>
              </div>
            </form>

            <div className="bg-white border border-[#E2E0D6] rounded-xl divide-y divide-[#E2E0D6]">
              {data.maintenance_tickets.map((tk) => (
                <div key={tk.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#18201B] text-sm">
                        {tk.location} · {tk.category}
                      </div>
                      <p className="text-[#525C56] mt-0.5">{tk.description}</p>
                    </div>
                    <select
                      value={tk.status}
                      onChange={async (e) => {
                        await apiRequest(`/api/v1/admin/maintenance/${tk.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            status: e.target.value,
                            assigned_to: staff.full_name,
                            resolution_notes: ticketNotes[tk.id] || undefined,
                          }),
                        });
                        onNotify(`Ticket #${tk.id} updated to ${e.target.value}.`);
                        await refreshAll();
                      }}
                      className="min-h-[42px] px-2.5 border border-[#E2E0D6] rounded-lg bg-[#FAFAF7] font-medium"
                    >
                      {['reported', 'assigned', 'in_progress', 'completed', 'verified'].map((st) => (
                        <option key={st} value={st}>{st.replace('_', ' ')}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={ticketNotes[tk.id] ?? tk.resolution_notes ?? ''}
                      onChange={(e) => setTicketNotes((p) => ({ ...p, [tk.id]: e.target.value }))}
                      placeholder="Repair / resolution notes..."
                      className="flex-1 min-h-[40px] px-2.5 border border-[#E2E0D6] rounded-lg bg-[#FAFAF7]"
                    />
                    {tk.status !== 'completed' && tk.status !== 'verified' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/maintenance/${tk.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              status: 'completed',
                              assigned_to: staff.full_name,
                              resolution_notes: ticketNotes[tk.id] || 'Resolved in Mobile Ops',
                            }),
                          });
                          onNotify('Maintenance resolved & room released to dirty turnover.');
                          await refreshAll();
                        }}
                        className="min-h-[40px] inline-flex items-center gap-1 px-3 rounded-lg bg-[#38A333] text-white font-medium cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Fix
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: QUICK TOUCH ROOM RACK */}
      {tab === 'rooms' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white border border-[#E2E0D6] rounded-xl p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-[#525C56] absolute left-3 top-3" />
              <input
                type="text"
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
                placeholder="Search room #, guest, state..."
                className="w-full min-h-[42px] pl-9 pr-3 border border-[#E2E0D6] rounded-lg bg-[#FAFAF7]"
              />
            </div>
            <div className="flex flex-wrap gap-1 p-1 bg-[#F3F1EA] rounded-lg">
              <button
                type="button"
                onClick={() => setFloorFilter('all')}
                className={`min-h-[38px] px-3 rounded-md font-medium cursor-pointer ${floorFilter === 'all' ? 'bg-white text-[#18201B]' : 'text-[#525C56]'}`}
              >
                All Floors
              </button>
              {floors.map((fl) => (
                <button
                  key={fl}
                  type="button"
                  onClick={() => setFloorFilter(fl)}
                  className={`min-h-[38px] px-3 rounded-md font-medium cursor-pointer ${floorFilter === fl ? 'bg-white text-[#18201B]' : 'text-[#525C56]'}`}
                >
                  Fl {fl}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {filteredRooms.map((rm) => (
              <button
                key={rm.id}
                type="button"
                onClick={() => setSelectedRoom(rm)}
                className={`min-h-[96px] text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  rm.is_blocked || rm.status === 'maintenance'
                    ? 'bg-red-50/70 border-red-200'
                    : rm.status === 'occupied'
                      ? 'bg-[#EEF7EE] border-[#38A333]/40'
                      : rm.status === 'dirty' || rm.status === 'cleaning'
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-white border-[#E2E0D6] hover:border-[#1B6BB0]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-base font-bold text-[#18201B]">Rm {rm.room_number}</span>
                  <span className="font-mono text-[11px] text-[#525C56]">{rm.room_type_code}</span>
                </div>
                <div className="capitalize font-medium mt-1 text-[#18201B]">{rm.status.replace(/_/g, ' ')}</div>
                <div className="text-[11px] text-[#525C56] truncate mt-0.5">
                  {rm.current_stay ? rm.current_stay.guest_name : rm.next_arrival ? `In: ${rm.next_arrival.guest_name}` : rm.open_housekeeping ? `HK: ${rm.open_housekeeping.status}` : 'Vacant'}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Touch Action Bottom Sheet for Selected Room */}
      {selectedRoom && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end lg:items-center justify-center p-0 lg:p-4">
          <div className="w-full max-w-md bg-white rounded-t-3xl lg:rounded-2xl p-5 space-y-4 text-xs">
            <div className="w-10 h-1.5 bg-[#E2E0D6] rounded-full mx-auto lg:hidden" />
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-[#18201B]">
                  Room {selectedRoom.room_number} · {selectedRoom.room_type_name}
                </h3>
                <div className="font-mono text-[#525C56]">
                  Floor {selectedRoom.floor} · Status: <strong className="uppercase">{selectedRoom.status.replace(/_/g, ' ')}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRoom(null)}
                className="min-h-[40px] px-3 rounded-lg border border-[#E2E0D6] cursor-pointer"
              >
                Close
              </button>
            </div>

            {selectedRoom.current_stay && (
              <div className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded-xl flex items-center justify-between">
                <div>
                  <div className="font-semibold">{selectedRoom.current_stay.guest_name}</div>
                  <div className="font-mono text-[#525C56]">{selectedRoom.current_stay.reference}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const ref = selectedRoom.current_stay!.reference;
                    setSelectedRoom(null);
                    onOpenFolio(ref);
                  }}
                  className="min-h-[40px] px-3 rounded-lg bg-[#1B6BB0] text-white font-medium cursor-pointer"
                >
                  Open Folio
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {(['available', 'dirty', 'cleaning', 'inspected'] as RoomStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/v1/admin/rooms/${selectedRoom.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: st }),
                      });
                      onNotify(`Room ${selectedRoom.room_number} marked ${st}.`);
                      setSelectedRoom(null);
                      await refreshAll();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Unable to update room');
                    }
                  }}
                  className="min-h-[44px] rounded-xl border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] font-medium capitalize cursor-pointer"
                >
                  Set {st}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={async () => {
                await apiRequest('/api/v1/admin/housekeeping', {
                  method: 'POST',
                  body: JSON.stringify({
                    room_id: selectedRoom.id,
                    task_type: 'turnover',
                    priority: 'high',
                    assigned_to: staff.full_name,
                    notes: 'Dispatched from Staff Mobile Ops',
                  }),
                });
                onNotify(`Turnover task created for Room ${selectedRoom.room_number}.`);
                setSelectedRoom(null);
                await refreshAll();
              }}
              className="w-full min-h-[44px] rounded-xl bg-[#38A333] text-white font-medium cursor-pointer"
            >
              + Create &amp; Claim Housekeeping Task
            </button>
          </div>
        </div>
      )}

      {/* MOBILE THUMB-ZONE BOTTOM NAVIGATION BAR (< lg, compact <= 64px) */}
      <nav
        aria-label="Staff Mobile Operations Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E2E0D6] flex h-16"
      >
        {[
          { id: 'shift' as MobileTab, label: 'Shift', icon: <Sparkles className="w-5 h-5" /> },
          { id: 'frontdesk' as MobileTab, label: 'Desk', icon: <LogIn className="w-5 h-5" /> },
          { id: 'hk' as MobileTab, label: 'HK', icon: <ClipboardList className="w-5 h-5" /> },
          { id: 'maint' as MobileTab, label: 'Maint', icon: <Wrench className="w-5 h-5" /> },
          { id: 'rooms' as MobileTab, label: 'Rooms', icon: <BedDouble className="w-5 h-5" /> },
        ]
          .filter((item) => allowedTabs.includes(item.id))
          .map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex-1 flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium cursor-pointer ${
                tab === item.id ? 'text-[#1B6BB0] font-semibold' : 'text-[#525C56]'
              }`}
            >
              {item.icon}
              <span className="mt-0.5">{item.label}</span>
            </button>
          ))}
      </nav>
    </div>
  );
};
