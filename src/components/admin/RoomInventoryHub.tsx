import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  Calendar,
  Check,
  ClipboardList,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  RoomInventoryOverview,
  RoomStatus,
  RoomType,
  SyncedRoomRecord,
} from '../../types/hospitality';

interface RoomInventoryHubProps {
  roomTypes: RoomType[];
  onNotify: (msg: string) => void;
  onOpenFolio: (ref: string) => void;
  onDoResAction: (resId: number, action: string, roomId?: number) => Promise<void>;
  onRefreshParent: () => void;
}

const ROOM_STATUS_OPTIONS: RoomStatus[] = [
  'available',
  'reserved',
  'occupied',
  'dirty',
  'cleaning',
  'inspected',
  'out_of_service',
  'maintenance',
];

function statusBadgeStyle(status: RoomStatus, isBlocked: boolean) {
  if (isBlocked || status === 'maintenance' || status === 'out_of_service') {
    return { cls: 'text-red-800 bg-red-50 border-red-200', label: isBlocked && status !== 'maintenance' ? 'Blocked' : status.replace(/_/g, ' ') };
  }
  if (status === 'occupied') return { cls: 'text-[#257521] bg-[#EEF7EE] border-[#38A333]/30', label: 'Occupied' };
  if (status === 'reserved') return { cls: 'text-[#1B6BB0] bg-[#EDF4FA] border-[#1B6BB0]/30', label: 'Reserved' };
  if (status === 'dirty') return { cls: 'text-amber-900 bg-amber-50 border-amber-300', label: 'Dirty' };
  if (status === 'cleaning') return { cls: 'text-amber-800 bg-amber-50/70 border-amber-200', label: 'Cleaning' };
  if (status === 'inspected') return { cls: 'text-teal-800 bg-teal-50 border-teal-200', label: 'Inspected' };
  return { cls: 'text-[#18201B] bg-[#F3F1EA] border-[#E2E0D6]', label: 'Available' };
}

export const RoomInventoryHub: React.FC<RoomInventoryHubProps> = ({
  roomTypes,
  onNotify,
  onOpenFolio,
  onDoResAction,
  onRefreshParent,
}) => {
  const [overview, setOverview] = useState<RoomInventoryOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'rack' | 'categories' | 'tape' | 'manage'>('rack');

  // Filters
  const [floorFilter, setFloorFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Room Inspector Drawer
  const [inspectedRoomId, setInspectedRoomId] = useState<number | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [moveTargetId, setMoveTargetId] = useState('');
  const [hkDispatchType, setHkDispatchType] = useState<'turnover' | 'stayover' | 'deep_clean' | 'inspection'>('turnover');
  const [hkDispatchAssignee, setHkDispatchAssignee] = useState('Unassigned');
  const [maintCategory, setMaintCategory] = useState('Electrical');
  const [maintDesc, setMaintDesc] = useState('');
  const [maintOos, setMaintOos] = useState(true);

  // Add Physical Room Form
  const [newRoomNum, setNewRoomNum] = useState('');
  const [newRoomType, setNewRoomType] = useState(roomTypes[0]?.id || 'namah-deluxe');
  const [newRoomFloor, setNewRoomFloor] = useState(2);
  const [newRoomNotes, setNewRoomNotes] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<RoomInventoryOverview>('/api/v1/admin/inventory-overview');
      setOverview(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load room inventory');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!newRoomType && roomTypes[0]) {
      setNewRoomType(roomTypes[0].id);
    }
  }, [roomTypes, newRoomType]);

  const rooms = overview?.rooms || [];
  const inspectedRoom: SyncedRoomRecord | null = useMemo(
    () => rooms.find((r) => r.id === inspectedRoomId) || null,
    [rooms, inspectedRoomId]
  );

  useEffect(() => {
    if (inspectedRoom) {
      setEditNotes(inspectedRoom.notes || '');
      setBlockReason(inspectedRoom.block_reason || '');
      setMoveTargetId('');
    }
  }, [inspectedRoom]);

  const floors = useMemo(
    () => Array.from(new Set(rooms.map((r) => String(r.floor)))).sort((a, b) => Number(a) - Number(b)),
    [rooms]
  );

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((rm) => {
      if (floorFilter !== 'all' && String(rm.floor) !== floorFilter) return false;
      if (typeFilter !== 'all' && rm.room_type_id !== typeFilter) return false;
      if (statusFilter === 'blocked_maint') {
        if (!rm.is_blocked && !['maintenance', 'out_of_service'].includes(rm.status)) return false;
      } else if (statusFilter === 'dirty_clean') {
        if (!['dirty', 'cleaning'].includes(rm.status)) return false;
      } else if (statusFilter === 'ready') {
        if (rm.is_blocked || !['available', 'inspected'].includes(rm.status)) return false;
      } else if (statusFilter !== 'all' && rm.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${rm.room_number} ${rm.room_type_name} ${rm.room_type_code} ${rm.current_stay?.guest_name || ''} ${rm.current_stay?.reference || ''} ${rm.next_arrival?.guest_name || ''} ${rm.next_arrival?.reference || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rooms, floorFilter, typeFilter, statusFilter, searchQuery]);

  const totals = useMemo(() => {
    const cats = overview?.category_summary || [];
    return {
      physical: cats.reduce((s, c) => s + c.total_physical, 0),
      sellable: cats.reduce((s, c) => s + c.sellable_today, 0),
      occupied: cats.reduce((s, c) => s + c.occupied, 0),
      reserved: cats.reduce((s, c) => s + c.reserved, 0),
      dirtyCleaning: cats.reduce((s, c) => s + c.dirty_cleaning, 0),
      maintBlocked: cats.reduce((s, c) => s + c.maintenance_blocked, 0),
    };
  }, [overview]);

  const calDates = useMemo(() => {
    if (!overview?.calendar) return [];
    const arr: string[] = [];
    const start = new Date(`${overview.calendar.from}T00:00:00Z`).getTime();
    for (let i = 0; i < 14; i++) {
      arr.push(new Date(start + i * 86400000).toISOString().slice(0, 10));
    }
    return arr;
  }, [overview]);

  const refreshAll = async () => {
    await loadOverview();
    onRefreshParent();
  };

  const handleRoomPatch = async (roomId: number, payload: Record<string, unknown>, msg: string) => {
    try {
      await apiRequest(`/api/v1/admin/rooms/${roomId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onNotify(msg);
      await refreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update room');
    }
  };

  const handleSyncDirtyToHk = async () => {
    try {
      const res = await apiRequest<{ created_count: number }>('/api/v1/admin/housekeeping/sync-dirty', {
        method: 'POST',
      });
      onNotify(
        res.created_count > 0
          ? `Synced ${res.created_count} dirty room(s) into Housekeeping Tasks.`
          : 'All dirty rooms already have active Housekeeping Tasks.'
      );
      await refreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Sync failed');
    }
  };

  if (loading && !overview) {
    return (
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 text-xs text-[#525C56]">
        Loading synchronized Room Inventory, Tape Chart, and Housekeeping alignment...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Live Reconciliation Bar */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          { label: 'Physical Inventory', val: totals.physical, sub: `${roomTypes.length} room categories` },
          { label: 'Booking Engine Sellable', val: totals.sellable, sub: 'Live available tonight' },
          { label: 'In-House Occupied', val: totals.occupied, sub: 'Checked-in stays' },
          { label: 'Assigned Arrivals', val: totals.reserved, sub: 'Holding clean/reserved' },
          { label: 'Dirty / Cleaning', val: totals.dirtyCleaning, sub: 'Linked to Housekeeping' },
          { label: 'Maint / Blocked', val: totals.maintBlocked, sub: 'Excluded from online sale' },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-[#E2E0D6] rounded-lg p-3.5">
            <div className="text-[11px] text-[#525C56]">{item.label}</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-[#18201B] mt-0.5">{item.val}</div>
            <div className="text-[11px] text-[#525C56] mt-0.5">{item.sub}</div>
          </div>
        ))}
      </div>

      {/* Sub-Navigation & Global Sync Toolbar */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F1EA] rounded-md">
          {[
            { id: 'rack', label: 'Live Room Rack', icon: <BedDouble className="w-3.5 h-3.5" /> },
            { id: 'categories', label: 'Category & 7-Day Availability', icon: <Layers className="w-3.5 h-3.5" /> },
            { id: 'tape', label: '14-Day Tape Chart', icon: <Calendar className="w-3.5 h-3.5" /> },
            { id: 'manage', label: 'Manage Physical Rooms', icon: <Plus className="w-3.5 h-3.5" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as typeof subTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                subTab === tab.id ? 'bg-white text-[#18201B] shadow-xs' : 'text-[#525C56] hover:text-[#18201B]'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncDirtyToHk}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] text-[#18201B] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardList className="w-3.5 h-3.5 text-[#38A333]" />
            Sync Dirty Rooms → HK
          </button>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] text-[#18201B] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Sync
          </button>
        </div>
      </div>

      {/* TAB 1: LIVE ROOM RACK */}
      {subTab === 'rack' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#525C56] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search room #, guest, reference..."
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#E2E0D6] rounded"
              />
            </div>
            <select value={floorFilter} onChange={(e) => setFloorFilter(e.target.value)} className="px-3 py-1.5 bg-white border border-[#E2E0D6] rounded">
              <option value="all">All Floors</option>
              {floors.map((fl) => <option key={fl} value={fl}>Floor {fl}</option>)}
            </select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-1.5 bg-white border border-[#E2E0D6] rounded">
              <option value="all">All Room Categories</option>
              {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name.en}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-1.5 bg-white border border-[#E2E0D6] rounded">
              <option value="all">All States</option>
              <option value="ready">Ready / Sellable</option>
              <option value="occupied">Occupied</option>
              <option value="reserved">Reserved</option>
              <option value="dirty_clean">Dirty / Cleaning</option>
              <option value="blocked_maint">Maint / Blocked</option>
            </select>
          </div>

          {filteredRooms.length === 0 ? (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-8 text-center text-xs text-[#525C56]">
              No rooms match your active filter. Clear filters or add a new room in Manage Physical Rooms.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {filteredRooms.map((rm) => {
                const badge = statusBadgeStyle(rm.status, rm.is_blocked);
                return (
                  <div
                    key={rm.id}
                    className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-col justify-between gap-3 hover:border-[#1B6BB0] transition-colors"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono text-base font-semibold text-[#18201B] tabular-nums">
                            Room {rm.room_number}
                          </div>
                          <div className="text-[11px] text-[#525C56]">
                            {rm.room_type_code} · Floor {rm.floor}
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 text-[11px] font-medium border rounded capitalize whitespace-nowrap ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      {/* Linked Reservation Truth */}
                      <div className="pt-2 border-t border-[#E2E0D6]/70 text-xs min-h-[44px]">
                        {rm.current_stay ? (
                          <div className="space-y-0.5">
                            <div className="font-medium text-[#18201B] truncate">{rm.current_stay.guest_name}</div>
                            <div className="font-mono text-[11px] text-[#525C56] tabular-nums">
                              {rm.current_stay.reference} · Out {rm.current_stay.check_out}
                            </div>
                            {rm.current_stay.balance_npr > 0 && (
                              <div className="font-mono text-[11px] text-amber-800 tabular-nums">
                                Due: NPR {rm.current_stay.balance_npr.toLocaleString()}
                              </div>
                            )}
                          </div>
                        ) : rm.next_arrival ? (
                          <div className="space-y-0.5">
                            <div className="font-medium text-[#1B6BB0] truncate">Next: {rm.next_arrival.guest_name}</div>
                            <div className="font-mono text-[11px] text-[#525C56] tabular-nums">
                              {rm.next_arrival.reference} · In {rm.next_arrival.check_in}
                            </div>
                          </div>
                        ) : rm.is_blocked ? (
                          <div className="text-red-700 text-[11px] truncate">Hold: {rm.block_reason || 'Blocked by staff'}</div>
                        ) : (
                          <div className="text-[11px] text-[#525C56] truncate">{rm.notes || 'Vacant · Ready for allocation'}</div>
                        )}
                      </div>

                      {/* Linked Housekeeping / Maintenance / QR Line */}
                      {(rm.open_housekeeping || rm.open_maintenance || rm.open_qr_count > 0) && (
                        <div className="text-[11px] text-[#525C56] flex flex-wrap gap-x-2 gap-y-0.5 pt-1">
                          {rm.open_housekeeping && (
                            <span className="text-amber-800 font-medium">
                              HK: {rm.open_housekeeping.status} ({rm.open_housekeeping.assigned_to})
                            </span>
                          )}
                          {rm.open_maintenance && (
                            <span className="text-red-700 font-medium">
                              Maint: {rm.open_maintenance.category}
                            </span>
                          )}
                          {rm.open_qr_count > 0 && (
                            <span className="text-[#1B6BB0] font-medium">
                              {rm.open_qr_count} QR open
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[#E2E0D6]/70">
                      <select
                        aria-label={`Status for Room ${rm.room_number}`}
                        value={rm.status}
                        onChange={(e) =>
                          handleRoomPatch(rm.id, { status: e.target.value }, `Room ${rm.room_number} marked ${e.target.value.replace(/_/g, ' ')}.`)
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-[#FAFAF7] border border-[#E2E0D6] rounded"
                      >
                        {ROOM_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st.replace(/_/g, ' ').toUpperCase()}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectedRoomId(rm.id)}
                          className="flex-1 py-1.5 text-xs font-medium rounded bg-[#18201B] text-white hover:bg-black whitespace-nowrap cursor-pointer"
                        >
                          Inspect / Sync
                        </button>
                        {rm.current_stay && (
                          <button
                            type="button"
                            onClick={() => onOpenFolio(rm.current_stay!.reference)}
                            className="px-2.5 py-1.5 text-xs font-medium rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] whitespace-nowrap cursor-pointer"
                          >
                            Folio
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CATEGORY INVENTORY & 7-DAY AVAILABILITY FORECAST */}
      {subTab === 'categories' && overview && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E2E0D6] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#18201B]">Real-Time Category Reconciliation (HMS Rack vs Booking Engine)</h3>
              <span className="text-xs text-[#525C56] font-mono">Date: {overview.server_date}</span>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56]">
                <tr>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Base Rate (NPR)</th>
                  <th className="py-2.5 px-3 text-right">Physical</th>
                  <th className="py-2.5 px-3 text-right">Ready</th>
                  <th className="py-2.5 px-3 text-right">Occupied</th>
                  <th className="py-2.5 px-3 text-right">Reserved</th>
                  <th className="py-2.5 px-3 text-right">Dirty / Clean</th>
                  <th className="py-2.5 px-3 text-right">Maint / Blk</th>
                  <th className="py-2.5 px-3 text-right">Unassigned Holds</th>
                  <th className="py-2.5 px-3 text-right">Sellable Online Today</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0D6] font-mono tabular-nums">
                {overview.category_summary.map((c) => (
                  <tr key={c.room_type_id} className="hover:bg-[#FAFAF7]">
                    <td className="py-2.5 px-3 font-sans">
                      <div className="font-semibold text-[#18201B]">{c.name}</div>
                      <div className="text-[11px] font-mono text-[#525C56]">{c.code}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right">{c.base_rate_npr.toLocaleString()}</td>
                    <td className="py-2.5 px-3 text-right font-semibold">{c.total_physical}</td>
                    <td className="py-2.5 px-3 text-right text-[#257521]">{c.ready_available}</td>
                    <td className="py-2.5 px-3 text-right text-[#1B6BB0]">{c.occupied}</td>
                    <td className="py-2.5 px-3 text-right">{c.reserved}</td>
                    <td className="py-2.5 px-3 text-right text-amber-800">{c.dirty_cleaning}</td>
                    <td className="py-2.5 px-3 text-right text-red-700">{c.maintenance_blocked}</td>
                    <td className="py-2.5 px-3 text-right">{c.unassigned_active}</td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[#257521]">{c.sellable_today}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E2E0D6]">
              <h3 className="text-sm font-semibold text-[#18201B]">7-Day Live Category Availability Forecast (Sellable / Physical)</h3>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56] font-mono">
                <tr>
                  <th className="py-2.5 px-3 font-sans">Category</th>
                  {overview.date_forecast.map((d) => (
                    <th key={d.date} className="py-2.5 px-3 text-center">{d.date.slice(5)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0D6] font-mono tabular-nums">
                {overview.category_summary.map((c) => (
                  <tr key={c.room_type_id}>
                    <td className="py-2.5 px-3 font-sans font-medium text-[#18201B] whitespace-nowrap">{c.name}</td>
                    {overview.date_forecast.map((d) => {
                      const slot = d.categories[c.room_type_id];
                      const sell = slot?.sellable ?? 0;
                      const phys = slot?.total_physical ?? 0;
                      return (
                        <td
                          key={d.date}
                          className={`py-2.5 px-3 text-center ${
                            sell === 0 ? 'text-red-700 bg-red-50/50 font-semibold' : sell <= 1 ? 'text-amber-800 bg-amber-50/40' : 'text-[#257521]'
                          }`}
                        >
                          {sell} / {phys}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: 14-DAY TAPE CHART */}
      {subTab === 'tape' && overview && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
          <div className="px-4 py-3 border-b border-[#E2E0D6] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#18201B] text-sm">14-Day Physical Room Allocation Tape Chart</span>
            <div className="flex items-center gap-4 text-[#525C56]">
              <span>Checked-In (Green)</span>
              <span>·</span>
              <span>Confirmed / Hold (Blue)</span>
              <span>·</span>
              <span>BLK = Maintenance / Hold</span>
            </div>
          </div>
          <table className="w-full text-[11px] text-left">
            <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56] font-mono">
              <tr>
                <th className="py-2 px-3 sticky left-0 bg-[#F3F1EA]">Room</th>
                {calDates.map((d) => (
                  <th key={d} className="py-2 px-2 text-center tabular-nums">{d.slice(5)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E0D6] font-mono tabular-nums">
              {overview.calendar.rooms.map((rm) => (
                <tr key={rm.id}>
                  <td className="py-2 px-3 font-semibold sticky left-0 bg-white border-r border-[#E2E0D6] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setInspectedRoomId(rm.id)}
                      className="text-left hover:text-[#1B6BB0] cursor-pointer"
                    >
                      Rm {rm.room_number} ({rm.room_type_code})
                    </button>
                  </td>
                  {calDates.map((day) => {
                    const hit = overview.calendar.reservations.find(
                      (res) =>
                        Number(res.assigned_room_id) === Number(rm.id) &&
                        res.check_in <= day &&
                        res.check_out > day
                    );
                    return (
                      <td
                        key={day}
                        title={hit ? `${hit.guest_name} (${hit.reference})` : 'Available'}
                        className={`py-2 px-1 text-center border-r border-[#E2E0D6]/50 ${
                          rm.is_blocked || rm.status === 'maintenance' || rm.status === 'out_of_service'
                            ? 'bg-red-50 text-red-700'
                            : hit
                              ? hit.status === 'checked_in'
                                ? 'bg-[#EEF7EE] text-[#257521] font-semibold'
                                : 'bg-[#EDF4FA] text-[#1B6BB0]'
                              : ''
                        }`}
                      >
                        {rm.is_blocked || rm.status === 'maintenance' ? (
                          'BLK'
                        ) : hit ? (
                          <button
                            type="button"
                            onClick={() => onOpenFolio(hit.reference)}
                            className="hover:underline cursor-pointer"
                          >
                            {hit.guest_name.split(' ')[0].slice(0, 6)}
                          </button>
                        ) : (
                          '·'
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: MANAGE PHYSICAL ROOMS (ADD / REASSIGN CATEGORY / RETIRE) */}
      {subTab === 'manage' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiRequest('/api/v1/admin/rooms', {
                  method: 'POST',
                  body: JSON.stringify({
                    room_number: newRoomNum.trim(),
                    room_type_id: newRoomType,
                    floor: Number(newRoomFloor),
                    status: 'available',
                    notes: newRoomNotes.trim(),
                  }),
                });
                setNewRoomNum('');
                setNewRoomNotes('');
                onNotify(`Room ${newRoomNum.trim()} added to physical HMS inventory.`);
                await refreshAll();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Unable to create room');
              }
            }}
            className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit text-xs"
          >
            <h3 className="text-sm font-semibold text-[#18201B]">Add Physical Room Unit</h3>
            <p className="text-[#525C56]">Adding a room unit immediately updates Booking Engine capacity and Housekeeping queues.</p>
            <div>
              <label className="block text-[#525C56] mb-1">Room Number *</label>
              <input
                required
                type="text"
                value={newRoomNum}
                onChange={(e) => setNewRoomNum(e.target.value)}
                placeholder="e.g. 405"
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Room Category *</label>
              <select value={newRoomType} onChange={(e) => setNewRoomType(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded">
                {roomTypes.map((rt) => (
                  <option key={rt.id} value={rt.id}>{rt.name.en} (NPR {rt.base_rate_npr.toLocaleString()})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Floor *</label>
              <input
                type="number"
                min={0}
                max={20}
                value={newRoomFloor}
                onChange={(e) => setNewRoomFloor(Number(e.target.value))}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Inventory Notes</label>
              <input
                type="text"
                value={newRoomNotes}
                onChange={(e) => setNewRoomNotes(e.target.value)}
                placeholder="e.g. Corner window facing Bagmati side"
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer">
              + Add Room to Inventory
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56]">
                <tr>
                  <th className="py-2.5 px-3">Room #</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Floor</th>
                  <th className="py-2.5 px-3">Current State</th>
                  <th className="py-2.5 px-3">Notes</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0D6] tabular-nums">
                {rooms.map((rm) => (
                  <tr key={rm.id} className="hover:bg-[#FAFAF7]">
                    <td className="py-2 px-3 font-mono font-semibold text-[#18201B]">{rm.room_number}</td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`Category for Room ${rm.room_number}`}
                        value={rm.room_type_id}
                        onChange={(e) =>
                          handleRoomPatch(rm.id, { room_type_id: e.target.value }, `Room ${rm.room_number} reassigned to ${e.target.value}.`)
                        }
                        className="px-2 py-1 border border-[#E2E0D6] rounded bg-white"
                      >
                        {roomTypes.map((rt) => (
                          <option key={rt.id} value={rt.id}>{rt.name.en}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3 font-mono">
                      <select
                        aria-label={`Floor for Room ${rm.room_number}`}
                        value={rm.floor}
                        onChange={(e) =>
                          handleRoomPatch(rm.id, { floor: Number(e.target.value) }, `Room ${rm.room_number} floor updated.`)
                        }
                        className="px-2 py-1 border border-[#E2E0D6] rounded bg-white"
                      >
                        {[1, 2, 3, 4, 5, 6].map((fl) => (
                          <option key={fl} value={fl}>Fl {fl}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3 capitalize">{rm.status.replace(/_/g, ' ')}</td>
                    <td className="py-2 px-3 text-[#525C56] max-w-[180px] truncate">{rm.notes || '—'}</td>
                    <td className="py-2 px-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => setInspectedRoomId(rm.id)}
                        className="text-[#1B6BB0] hover:underline cursor-pointer"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/v1/admin/rooms/${rm.id}`, { method: 'DELETE' });
                            onNotify(`Room ${rm.room_number} removed from inventory.`);
                            await refreshAll();
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : 'Cannot delete room');
                          }
                        }}
                        className="inline-flex items-center text-red-700 hover:underline cursor-pointer"
                        title="Remove unused physical room"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SLIDE-OVER ROOM INSPECTOR DRAWER */}
      {inspectedRoom && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-[#E2E0D6] p-6 space-y-5 text-xs">
            <div className="flex items-start justify-between border-b border-[#E2E0D6] pb-4">
              <div>
                <h3 className="text-xl font-semibold text-[#18201B]">
                  Room {inspectedRoom.room_number} · {inspectedRoom.room_type_name}
                </h3>
                <div className="text-[#525C56] font-mono mt-0.5">
                  Floor {inspectedRoom.floor} · {inspectedRoom.room_type_code} · Current State: <strong className="uppercase text-[#18201B]">{inspectedRoom.status.replace(/_/g, ' ')}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedRoomId(null)}
                className="p-2 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                aria-label="Close room inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Guest Stay & Front Desk Actions */}
            <div className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-3">
              <div className="font-semibold text-sm text-[#18201B]">Front Desk &amp; Reservation Sync</div>
              {inspectedRoom.current_stay ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#18201B]">{inspectedRoom.current_stay.guest_name}</div>
                      <div className="font-mono text-[#525C56]">
                        {inspectedRoom.current_stay.reference} · {inspectedRoom.current_stay.check_in} → {inspectedRoom.current_stay.check_out}
                      </div>
                      <div className="font-mono text-[#525C56]">
                        Total NPR {inspectedRoom.current_stay.total_npr.toLocaleString()} · Balance NPR {inspectedRoom.current_stay.balance_npr.toLocaleString()}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenFolio(inspectedRoom.current_stay!.reference)}
                        className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-white font-medium cursor-pointer"
                      >
                        Folio
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDoResAction(inspectedRoom.current_stay!.reservation_id, 'check_out');
                          await refreshAll();
                        }}
                        className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
                      >
                        Check Out
                      </button>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[#E2E0D6] flex flex-wrap gap-2 items-center">
                    <select
                      value={moveTargetId}
                      onChange={(e) => setMoveTargetId(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono"
                    >
                      <option value="">Move guest to another clean room...</option>
                      {rooms
                        .filter(
                          (r) =>
                            r.id !== inspectedRoom.id &&
                            !r.is_blocked &&
                            ['available', 'inspected'].includes(r.status)
                        )
                        .map((r) => (
                          <option key={r.id} value={String(r.id)}>
                            Rm {r.room_number} ({r.room_type_code} · {r.status})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!moveTargetId}
                      onClick={async () => {
                        if (!moveTargetId) return;
                        await onDoResAction(inspectedRoom.current_stay!.reservation_id, 'room_move', Number(moveTargetId));
                        await refreshAll();
                      }}
                      className="px-3 py-1.5 rounded bg-[#18201B] text-white disabled:opacity-40 cursor-pointer"
                    >
                      Execute Room Move
                    </button>
                  </div>
                </div>
              ) : inspectedRoom.next_arrival ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#1B6BB0]">Assigned Next Arrival: {inspectedRoom.next_arrival.guest_name}</div>
                    <div className="font-mono text-[#525C56]">
                      {inspectedRoom.next_arrival.reference} · {inspectedRoom.next_arrival.check_in} → {inspectedRoom.next_arrival.check_out}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenFolio(inspectedRoom.next_arrival!.reference)}
                      className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-white cursor-pointer"
                    >
                      Folio
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDoResAction(inspectedRoom.next_arrival!.reservation_id, 'check_in', inspectedRoom.id);
                        await refreshAll();
                      }}
                      className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                    >
                      Check In Now
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-[#525C56]">No in-house guest or upcoming assigned arrival on Room {inspectedRoom.room_number}.</div>
              )}
            </div>

            {/* Room State, Block & Notes */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-3">
              <div className="font-semibold text-sm text-[#18201B]">Room Status, Block Hold &amp; Notes</div>
              <div className="grid sm:grid-cols-2 gap-2">
                <select
                  value={inspectedRoom.status}
                  onChange={(e) =>
                    handleRoomPatch(inspectedRoom.id, { status: e.target.value }, `Room ${inspectedRoom.room_number} updated.`)
                  }
                  className="px-2.5 py-2 border border-[#E2E0D6] rounded bg-[#FAFAF7] font-medium"
                >
                  {ROOM_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st.replace(/_/g, ' ').toUpperCase()}</option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    placeholder="Hold / block reason..."
                    className="flex-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleRoomPatch(
                        inspectedRoom.id,
                        {
                          is_blocked: !inspectedRoom.is_blocked,
                          block_reason: !inspectedRoom.is_blocked ? blockReason || 'Front desk hold' : null,
                          status: !inspectedRoom.is_blocked ? 'out_of_service' : 'available',
                        },
                        inspectedRoom.is_blocked ? `Room ${inspectedRoom.room_number} unblocked.` : `Room ${inspectedRoom.room_number} blocked.`
                      )
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded font-medium cursor-pointer ${
                      inspectedRoom.is_blocked ? 'bg-[#38A333] text-white' : 'bg-red-700 text-white'
                    }`}
                  >
                    {inspectedRoom.is_blocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    {inspectedRoom.is_blocked ? 'Unblock' : 'Block'}
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Permanent room inventory notes..."
                  className="flex-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                />
                <button
                  type="button"
                  onClick={() => handleRoomPatch(inspectedRoom.id, { notes: editNotes }, 'Room notes saved.')}
                  className="px-3 py-1.5 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                >
                  Save Notes
                </button>
              </div>
            </div>

            {/* Housekeeping Sync */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-3">
              <div className="font-semibold text-sm text-[#18201B]">Housekeeping Sync</div>
              {inspectedRoom.open_housekeeping ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono">
                      Active Task: <strong>{inspectedRoom.open_housekeeping.task_type}</strong> · Assigned: {inspectedRoom.open_housekeeping.assigned_to}
                    </span>
                    <select
                      value={inspectedRoom.open_housekeeping.assigned_to}
                      onChange={async (e) => {
                        await apiRequest(`/api/v1/admin/housekeeping/${inspectedRoom.open_housekeeping!.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ assigned_to: e.target.value }),
                        });
                        onNotify('Housekeeping assignee updated.');
                        await refreshAll();
                      }}
                      className="px-2 py-1 border border-[#E2E0D6] rounded bg-white"
                    >
                      <option value="Unassigned">Unassigned</option>
                      {(overview?.staff_roster || []).map((st) => (
                        <option key={st.id} value={st.full_name}>{st.full_name} ({st.role})</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['dirty', 'cleaning', 'inspection', 'ready'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/housekeeping/${inspectedRoom.open_housekeeping!.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: st }),
                          });
                          onNotify(`Room ${inspectedRoom.room_number} housekeeping: ${st}`);
                          await refreshAll();
                        }}
                        className={`px-3 py-1.5 rounded border capitalize cursor-pointer ${
                          inspectedRoom.open_housekeeping!.status === st
                            ? 'bg-[#38A333] text-white border-[#38A333]'
                            : 'border-[#E2E0D6] hover:bg-[#F3F1EA]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  {inspectedRoom.open_housekeeping.checklist.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {inspectedRoom.open_housekeeping.checklist.map((c, idx) => (
                        <label key={c.label} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={c.done}
                            onChange={async () => {
                              const next = inspectedRoom.open_housekeeping!.checklist.map((item, i) =>
                                i === idx ? { ...item, done: !item.done } : item
                              );
                              await apiRequest(`/api/v1/admin/housekeeping/${inspectedRoom.open_housekeeping!.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ checklist: next }),
                              });
                              await refreshAll();
                            }}
                          />
                          <span className={c.done ? 'line-through text-[#525C56]' : ''}>{c.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={hkDispatchType}
                    onChange={(e) => setHkDispatchType(e.target.value as typeof hkDispatchType)}
                    className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="turnover">Turnover Clean</option>
                    <option value="stayover">Stayover Refresh</option>
                    <option value="deep_clean">Deep Clean</option>
                    <option value="inspection">Supervisor Inspection</option>
                  </select>
                  <select
                    value={hkDispatchAssignee}
                    onChange={(e) => setHkDispatchAssignee(e.target.value)}
                    className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="Unassigned">Unassigned</option>
                    {(overview?.staff_roster || []).map((st) => (
                      <option key={st.id} value={st.full_name}>{st.full_name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest('/api/v1/admin/housekeeping', {
                        method: 'POST',
                        body: JSON.stringify({
                          room_id: inspectedRoom.id,
                          task_type: hkDispatchType,
                          priority: 'high',
                          assigned_to: hkDispatchAssignee,
                          notes: 'Dispatched from Room Inventory Inspector',
                        }),
                      });
                      onNotify(`Housekeeping ${hkDispatchType} dispatched for Room ${inspectedRoom.room_number}.`);
                      await refreshAll();
                    }}
                    className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                  >
                    + Dispatch HK Task
                  </button>
                </div>
              )}
            </div>

            {/* Maintenance Sync */}
            <div className="p-4 rounded-lg border border-[#E2E0D6] space-y-3">
              <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-[#1B6BB0]" />
                Engineering &amp; Maintenance
              </div>
              {inspectedRoom.open_maintenance ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded space-y-2">
                  <div className="font-semibold text-amber-950">
                    Open Ticket #{inspectedRoom.open_maintenance.id}: {inspectedRoom.open_maintenance.category} ({inspectedRoom.open_maintenance.status})
                  </div>
                  <p className="text-amber-900">{inspectedRoom.open_maintenance.description}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/maintenance/${inspectedRoom.open_maintenance!.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'completed', resolution_notes: 'Completed via Room Inspector' }),
                        });
                        onNotify('Maintenance ticket completed & room released to dirty turnover.');
                        await refreshAll();
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark Fixed &amp; Release Room
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!maintDesc.trim()) return;
                    await apiRequest('/api/v1/admin/maintenance', {
                      method: 'POST',
                      body: JSON.stringify({
                        room_id: inspectedRoom.id,
                        location: `Room ${inspectedRoom.room_number}`,
                        category: maintCategory,
                        priority: maintOos ? 'high' : 'normal',
                        description: maintDesc.trim(),
                        takes_room_out_of_service: maintOos,
                      }),
                    });
                    setMaintDesc('');
                    onNotify(`Maintenance ticket logged for Room ${inspectedRoom.room_number}.`);
                    await refreshAll();
                  }}
                  className="space-y-2"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={maintCategory}
                      onChange={(e) => setMaintCategory(e.target.value)}
                      placeholder="Category"
                      className="px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                    />
                    <label className="flex items-center gap-1.5 text-[#525C56]">
                      <input type="checkbox" checked={maintOos} onChange={(e) => setMaintOos(e.target.checked)} />
                      Put Out of Service
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={maintDesc}
                      onChange={(e) => setMaintDesc(e.target.value)}
                      placeholder="Describe repair needed..."
                      className="flex-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
                      Report
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Room Status Audit History */}
            <div className="space-y-2">
              <div className="font-semibold text-sm text-[#18201B]">Recent Room Audit History</div>
              {inspectedRoom.recent_history.length === 0 ? (
                <p className="text-[#525C56]">No status changes recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#E2E0D6] border border-[#E2E0D6] rounded">
                  {inspectedRoom.recent_history.map((h) => (
                    <div key={h.id} className="p-2.5 flex justify-between gap-2 font-mono text-[11px]">
                      <div>
                        <span className="text-[#525C56]">{h.from_status}</span> → <strong className="text-[#18201B]">{h.to_status}</strong>
                        {h.reason && <span className="text-[#525C56]"> · {h.reason}</span>}
                      </div>
                      <span className="text-[#525C56] shrink-0">{h.changed_by}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
