import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  RefreshCw,
  Search,
  Truck,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { RestaurantOrder, RestaurantOrderItem, StaffSession } from '../../types/hospitality';

interface KitchenMonitorPanelProps {
  staff: StaffSession;
  onNotify: (msg: string) => void;
  onRefreshParent?: () => void;
}

interface StockDish {
  id: number;
  category: string;
  name: string;
  price_npr: number;
  no_onion_garlic: boolean;
  available: boolean;
}

interface RunnerUser {
  id: number;
  full_name: string;
  role: string;
}

function parseOrderItems(jsonStr: string): RestaurantOrderItem[] {
  try {
    const parsed = JSON.parse(jsonStr || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function minutesElapsed(isoDate: string): number {
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / 60000));
}

function playKitchenChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore browser autoplay restriction
  }
}

export const KitchenMonitorPanel: React.FC<KitchenMonitorPanelProps> = ({
  staff,
  onNotify,
  onRefreshParent,
}) => {
  const [activeQueue, setActiveQueue] = useState<RestaurantOrder[]>([]);
  const [deliveryQueue, setDeliveryQueue] = useState<RestaurantOrder[]>([]);
  const [completedToday, setCompletedToday] = useState<RestaurantOrder[]>([]);
  const [menuStock, setMenuStock] = useState<StockDish[]>([]);
  const [runners, setRunners] = useState<RunnerUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [tab, setTab] = useState<'kds' | 'delivery' | 'stock'>(() =>
    staff.role === 'restaurant_junior' ? 'delivery' : 'kds'
  );
  const [stockSearch, setStockSearch] = useState('');
  const [runnerDrafts, setRunnerDrafts] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [, setTick] = useState(0);

  const knownOrderIdsRef = useRef<Set<number>>(new Set());
  const firstLoadRef = useRef(true);

  const canKitchenWrite =
    staff.role === 'super_admin' ||
    staff.role === 'owner' ||
    staff.permissions.includes('kitchen:write') ||
    staff.permissions.includes('restaurant:write');
  const canDeliver =
    canKitchenWrite || staff.permissions.includes('restaurant:order');

  const loadBoard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiRequest<{
        active_queue: RestaurantOrder[];
        delivery_queue: RestaurantOrder[];
        completed_today: RestaurantOrder[];
        menu_stock: StockDish[];
        runners: RunnerUser[];
      }>('/api/v1/admin/kitchen/board');

      const nextActive = data.active_queue || [];
      if (!firstLoadRef.current) {
        const hasNew = nextActive.some((o) => !knownOrderIdsRef.current.has(o.id));
        if (hasNew && soundEnabled) {
          playKitchenChime();
        }
      }
      firstLoadRef.current = false;
      knownOrderIdsRef.current = new Set([
        ...nextActive.map((o) => o.id),
        ...(data.delivery_queue || []).map((o) => o.id),
      ]);

      setActiveQueue(nextActive);
      setDeliveryQueue(data.delivery_queue || []);
      setCompletedToday(data.completed_today || []);
      setMenuStock(data.menu_stock || []);
      setRunners(data.runners || []);
    } catch (err) {
      if (!silent) onNotify(err instanceof Error ? err.message : 'Unable to load Kitchen Display System');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onNotify, soundEnabled]);

  useEffect(() => {
    void loadBoard(false);
    const poll = window.setInterval(() => void loadBoard(true), 10000);
    const timer = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(timer);
    };
  }, [loadBoard]);

  const runStageAction = async (
    orderId: number,
    action: 'start_prep' | 'mark_ready' | 'dispatch_delivery' | 'mark_delivered' | 'recall',
    assignedRunner?: string
  ) => {
    setBusyId(orderId);
    try {
      await apiRequest(`/api/v1/admin/kitchen/orders/${orderId}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({ action, assigned_runner: assignedRunner }),
      });
      await loadBoard(true);
      onRefreshParent?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Stage update failed');
    } finally {
      setBusyId(null);
    }
  };

  const toggleDishStock = async (dish: StockDish) => {
    try {
      await apiRequest(`/api/v1/admin/kitchen/menu/${dish.id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ available: !dish.available }),
      });
      onNotify(`${dish.name} marked ${!dish.available ? 'In Stock' : 'Sold Out (86)'}.`);
      await loadBoard(true);
      onRefreshParent?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update stock');
    }
  };

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return menuStock.filter(
      (d) => !q || d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q)
    );
  }, [menuStock, stockSearch]);

  return (
    <div className="space-y-6 text-xs">
      {/* KDS Top Control Bar */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#18201B] text-white flex items-center justify-center shrink-0">
            <ChefHat className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#18201B]">Parikar Kitchen Display System (KDS) &amp; Runner Dispatch</h2>
            <p className="text-[11px] text-[#525C56]">
              Auto-syncs every 10s across Dining Tables, Room QR Ordering, Local Delivery &amp; Parikar POS
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#38A333]" /> : <VolumeX className="w-3.5 h-3.5 text-[#525C56]" />}
            {soundEnabled ? 'Chime On' : 'Muted'}
          </button>
          <button
            type="button"
            onClick={() => void loadBoard(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Board
          </button>
        </div>
      </div>

      {/* Live Queue Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'kds' as const, label: `Kitchen Tickets (${activeQueue.length})`, icon: Flame },
          { id: 'delivery' as const, label: `Pass & Delivery Queue (${deliveryQueue.length})`, icon: Truck },
          { id: 'stock' as const, label: `Dish Stock / Quick 86 (${menuStock.filter((d) => !d.available).length} out)`, icon: CheckCircle2 },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md font-medium cursor-pointer border ${
              tab === t.id
                ? 'bg-[#18201B] text-white border-[#18201B]'
                : 'bg-white text-[#525C56] border-[#E2E0D6] hover:bg-[#F3F1EA]'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: KITCHEN TICKETS BOARD */}
      {tab === 'kds' && (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-8 text-center text-[#525C56]">
              Loading Parikar Kitchen tickets...
            </div>
          ) : activeQueue.length === 0 ? (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-10 text-center space-y-1">
              <div className="text-sm font-semibold text-[#18201B]">Kitchen Queue Clear</div>
              <p className="text-[#525C56]">New orders from Table QR, Room QR, or Parikar POS will chime and appear automatically.</p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeQueue.map((order) => {
                const items = parseOrderItems(order.items_json);
                const mins = minutesElapsed(order.created_at);
                const slaBorder =
                  mins >= 20 ? 'border-red-500' : mins >= 10 ? 'border-amber-500' : 'border-[#38A333]';
                const targetLabel =
                  order.order_type === 'dine_in' && order.table_number
                    ? `Table ${order.table_number}`
                    : order.order_type === 'local_delivery'
                      ? 'Local Delivery'
                      : order.room_number;

                return (
                  <div
                    key={order.id}
                    className={`bg-white border-2 ${slaBorder} rounded-lg p-4 flex flex-col justify-between space-y-3 shadow-sm`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2 border-b border-[#E2E0D6] pb-2">
                        <div>
                          <div className="font-mono font-bold text-sm text-[#18201B]">
                            #{order.id} · {targetLabel}
                          </div>
                          <div className="text-[11px] text-[#525C56]">
                            {order.guest_name} · {order.source === 'pos' ? 'POS' : 'Guest QR'} · {order.bill_number || 'Open Tab'}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`font-mono font-bold inline-flex items-center gap-1 ${mins >= 20 ? 'text-red-700' : mins >= 10 ? 'text-amber-700' : 'text-[#257521]'}`}>
                            <Clock className="w-3 h-3" /> {mins}m
                          </div>
                          <div className="text-[10px] uppercase font-semibold text-[#1B6BB0]">{order.status}</div>
                        </div>
                      </div>

                      <div className="divide-y divide-[#E2E0D6]/70">
                        {items.map((it, idx) => (
                          <div key={idx} className="py-1.5 flex items-start justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-sm text-[#18201B] mr-1.5">{it.qty}×</span>
                              <span className="font-medium text-sm text-[#18201B]">{it.name}</span>
                              {it.no_onion_garlic && (
                                <span className="ml-1.5 text-[10px] font-semibold text-[#257521]">· SATVIK (No Onion/Garlic)</span>
                              )}
                              {it.note && <div className="text-[11px] text-amber-800 mt-0.5">Note: {it.note}</div>}
                            </div>
                          </div>
                        ))}
                      </div>

                      {order.kitchen_notes && (
                        <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-950 font-medium">
                          Chef Note: {order.kitchen_notes}
                        </div>
                      )}
                    </div>

                    {canKitchenWrite && (
                      <div className="pt-2 border-t border-[#E2E0D6] flex gap-2">
                        {order.status === 'received' && (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => void runStageAction(order.id, 'start_prep')}
                            className="flex-1 py-2 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer"
                          >
                            Start Cooking
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => void runStageAction(order.id, 'mark_ready')}
                          className="flex-1 py-2 rounded bg-[#38A333] text-white font-semibold hover:bg-[#257521] cursor-pointer"
                        >
                          Mark Ready for Pass
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RUNNER & DELIVERY DISPATCH QUEUE */}
      {tab === 'delivery' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E0D6] bg-[#FAFAF7] flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-sm text-[#18201B]">Ready at Kitchen Pass &amp; Active Deliveries</h3>
                <p className="text-[11px] text-[#525C56]">Waiters &amp; Runners claim ready orders for Table delivery, Room Service, Takeaway, or Kathmandu local dispatch.</p>
              </div>
              <span className="font-mono font-semibold text-[#1B6BB0]">{deliveryQueue.length} pending</span>
            </div>

            {deliveryQueue.length === 0 ? (
              <div className="p-8 text-center text-[#525C56]">No orders waiting at the pass right now.</div>
            ) : (
              <div className="divide-y divide-[#E2E0D6]">
                {deliveryQueue.map((order) => {
                  const items = parseOrderItems(order.items_json);
                  const runnerVal = runnerDrafts[order.id] ?? order.assigned_runner ?? staff.full_name;
                  return (
                    <div key={order.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1 max-w-xl">
                        <div className="flex flex-wrap items-center gap-2 font-mono font-bold text-[#18201B]">
                          <span>#{order.id}</span>
                          <span>·</span>
                          <span>
                            {order.order_type === 'dine_in' && order.table_number
                              ? `Table ${order.table_number}`
                              : order.order_type === 'local_delivery'
                                ? 'Local Delivery'
                                : order.room_number}
                          </span>
                          <span>·</span>
                          <span className="text-[#1B6BB0] uppercase">
                            {(order.delivery_status || 'ready_for_pickup').replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-[#18201B] font-medium">
                          {order.guest_name} — {items.map((x) => `${x.qty}× ${x.name}`).join(', ')}
                        </div>
                        {order.delivery_location && (
                          <div className="text-[11px] text-[#525C56]">
                            Address: {order.delivery_location} {order.delivery_phone ? `· Tel: ${order.delivery_phone}` : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canDeliver && (
                          <>
                            <select
                              value={runnerVal}
                              onChange={(e) => setRunnerDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))}
                              className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                            >
                              <option value={staff.full_name}>{staff.full_name} (Me)</option>
                              {runners
                                .filter((r) => r.full_name !== staff.full_name)
                                .map((r) => (
                                  <option key={r.id} value={r.full_name}>
                                    {r.full_name} ({r.role.replace(/_/g, ' ')})
                                  </option>
                                ))}
                            </select>
                            {order.delivery_status !== 'out_for_delivery' && (
                              <button
                                type="button"
                                disabled={busyId === order.id}
                                onClick={() => void runStageAction(order.id, 'dispatch_delivery', runnerVal)}
                                className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
                              >
                                Out for Delivery
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => void runStageAction(order.id, 'mark_delivered', runnerVal)}
                              className="px-3 py-1.5 rounded bg-[#38A333] text-white font-semibold cursor-pointer"
                            >
                              Mark Delivered / Served
                            </button>
                          </>
                        )}
                        {canKitchenWrite && (
                          <button
                            type="button"
                            onClick={() => void runStageAction(order.id, 'recall')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E0D6] text-[#525C56] hover:bg-[#F3F1EA] cursor-pointer"
                            title="Send back to Kitchen"
                          >
                            <Undo2 className="w-3.5 h-3.5" /> Recall
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {completedToday.length > 0 && (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-2">
              <div className="font-semibold text-[#18201B]">Recently Delivered Today ({completedToday.length})</div>
              <div className="divide-y divide-[#E2E0D6] max-h-52 overflow-y-auto text-[11px]">
                {completedToday.map((o) => (
                  <div key={o.id} className="py-1.5 flex items-center justify-between gap-2 text-[#525C56]">
                    <span>
                      <strong className="font-mono text-[#18201B]">#{o.id}</strong> · {o.table_number ? `Table ${o.table_number}` : o.room_number} · {o.guest_name}
                    </span>
                    <span className="font-mono">
                      Runner: {o.assigned_runner || o.created_by} · NPR {Number(o.total_npr).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: KITCHEN STOCK / QUICK 86 */}
      {tab === 'stock' && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-sm text-[#18201B]">Dish Availability &amp; Quick 86 (Sold Out Sync)</h3>
              <p className="text-[11px] text-[#525C56]">Marking a dish Sold Out hides it immediately from Guest Table QR, Room QR Ordering, and Parikar POS.</p>
            </div>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-[#525C56] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search dish or category..."
                className="w-full pl-8 pr-3 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredStock.map((d) => (
              <div
                key={d.id}
                className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                  d.available ? 'bg-[#FAFAF7] border-[#E2E0D6]' : 'bg-red-50 border-red-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#18201B] truncate">{d.name}</div>
                  <div className="text-[11px] text-[#525C56]">
                    {d.category} · NPR {d.price_npr.toLocaleString()}
                  </div>
                </div>
                {canKitchenWrite ? (
                  <button
                    type="button"
                    onClick={() => void toggleDishStock(d)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer shrink-0 ${
                      d.available
                        ? 'bg-[#38A333] text-white hover:bg-[#257521]'
                        : 'bg-red-700 text-white hover:bg-red-800'
                    }`}
                  >
                    {d.available ? 'In Stock' : 'Sold Out (86)'}
                  </button>
                ) : (
                  <span className="font-mono text-[11px]">{d.available ? 'In Stock' : 'Sold Out'}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
