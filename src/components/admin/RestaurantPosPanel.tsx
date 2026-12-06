import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  Edit3,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  Utensils,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { HotelSettings, RestaurantMenuItem, RestaurantOrder, RestaurantOrderItem, TableReservation } from '../../types/hospitality';
import { CsvBulkTool } from './CsvBulkTool';

interface TableSlot {
  id: string;
  label: string;
  seats: number;
  occupied: boolean;
  active_order: RestaurantOrder | null;
}

interface RestaurantPosPanelProps {
  menuItems: RestaurantMenuItem[];
  reservations: Record<string, unknown>[];
  hotelSettings: HotelSettings | null;
  onNotify: (msg: string) => void;
  onRefreshParent: () => void;
}

function parseItems(itemsJson: string): RestaurantOrderItem[] {
  try {
    const parsed = JSON.parse(itemsJson || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const RestaurantPosPanel: React.FC<RestaurantPosPanelProps> = ({
  menuItems,
  reservations,
  hotelSettings,
  onNotify,
  onRefreshParent,
}) => {
  const [subTab, setSubTab] = useState<'pos' | 'table_bookings' | 'orders' | 'menu'>('pos');
  const [tables, setTables] = useState<TableSlot[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [tableBookings, setTableBookings] = useState<TableReservation[]>([]);
  const [summary, setSummary] = useState<{
    total_orders: number;
    direct_settled_npr: number;
    room_posted_npr: number;
    open_tabs_npr: number;
  }>({ total_orders: 0, direct_settled_npr: 0, room_posted_npr: 0, open_tabs_npr: 0 });

  // POS Cart & Order Form
  const [orderType, setOrderType] = useState<'dine_in' | 'room_service' | 'takeaway' | 'local_delivery'>('dine_in');
  const [tableNo, setTableNo] = useState('T1');
  const [roomNo, setRoomNo] = useState('Dine-In');
  const [resId, setResId] = useState('');
  const [guestName, setGuestName] = useState('Walk-In Diner');
  const [kitchenNotes, setKitchenNotes] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [deliveryFeeNpr, setDeliveryFeeNpr] = useState(100);
  const [cart, setCart] = useState<RestaurantOrderItem[]>([]);
  const [menuSearch, setMenuSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [satvikOnly, setSatvikOnly] = useState(false);

  // Settlement option for new order
  const [settleMode, setSettleMode] = useState<'open_tab' | 'room_folio' | 'cash' | 'card' | 'nepal_qr'>('open_tab');
  const [txnRef, setTxnRef] = useState('');
  const [applyVat, setApplyVat] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Active Tab Drawer (for Adding Items / Settling / Printing KOT or Receipt)
  const [activeOrderModal, setActiveOrderModal] = useState<RestaurantOrder | null>(null);
  const [tabPayMethod, setTabPayMethod] = useState<'cash' | 'card' | 'nepal_qr' | 'room_folio'>('cash');
  const [tabResId, setTabResId] = useState('');
  const [tabTxnRef, setTabTxnRef] = useState('');
  const [tabApplyVat, setTabApplyVat] = useState(false);

  // Printable Receipt / KOT Preview
  const [printPreview, setPrintPreview] = useState<{ type: 'kot' | 'receipt'; order: RestaurantOrder } | null>(null);

  // Menu & Rate Editor State
  const [dishName, setDishName] = useState('');
  const [dishNameNe, setDishNameNe] = useState('');
  const [dishNameHi, setDishNameHi] = useState('');
  const [dishCat, setDishCat] = useState('Nepalese Specialties');
  const [dishDesc, setDishDesc] = useState('');
  const [dishPrice, setDishPrice] = useState(350);
  const [dishTiming, setDishTiming] = useState('All Day (07:00 - 22:00)');
  const [dishImageUrl, setDishImageUrl] = useState('/assets/hotel/parikar/parikar-1.jpg');
  const [dishSatvik, setDishSatvik] = useState(true);
  const [editingItem, setEditingItem] = useState<RestaurantMenuItem | null>(null);
  const [menuMgrSearch, setMenuMgrSearch] = useState('');
  const [menuMgrCat, setMenuMgrCat] = useState('all');
  const [quickPriceDrafts, setQuickPriceDrafts] = useState<Record<number, number>>({});

  const loadPosState = useCallback(async () => {
    try {
      const [data, tbRes] = await Promise.all([
        apiRequest<{
          tables: TableSlot[];
          orders: RestaurantOrder[];
          today_summary: typeof summary;
        }>('/api/v1/admin/restaurant/pos-state'),
        apiRequest<{ data: TableReservation[] }>('/api/v1/admin/restaurant/table-bookings').catch(() => ({ data: [] })),
      ]);
      setTables(data.tables || []);
      setOrders(data.orders || []);
      setTableBookings(tbRes.data || []);
      if (data.today_summary) setSummary(data.today_summary);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load Parikar POS state');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadPosState();
  }, [loadPosState]);

  const categories = useMemo(
    () => ['all', ...Array.from(new Set(menuItems.map((m) => m.category)))],
    [menuItems]
  );

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((m) => {
      if (!m.available) return false;
      if (catFilter !== 'all' && m.category !== catFilter) return false;
      if (satvikOnly && !m.no_onion_garlic) return false;
      if (q && !m.name.en.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuItems, catFilter, satvikOnly, menuSearch]);

  const addToCart = (item: RestaurantMenuItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menu_item_id === item.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [
        ...prev,
        {
          menu_item_id: item.id,
          name: item.name.en,
          qty: 1,
          price_npr: item.price_npr,
          no_onion_garlic: item.no_onion_garlic,
          note: '',
        },
      ];
    });
  };

  const cartSubtotal = cart.reduce((s, c) => s + c.qty * c.price_npr, 0);
  const cartVat = applyVat ? Math.round(cartSubtotal * 0.13) : 0;
  const activeDeliveryFee = orderType === 'local_delivery' ? Math.max(0, Number(deliveryFeeNpr || 0)) : 0;
  const cartTotal = cartSubtotal + cartVat + activeDeliveryFee;

  const activeInHouse = useMemo(
    () => reservations.filter((r) => r.status === 'checked_in' || r.status === 'confirmed'),
    [reservations]
  );

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      onNotify('Add at least one dish to the order cart.');
      return;
    }
    if (settleMode === 'room_folio' && !resId) {
      onNotify('Select an in-house guest reservation to post to Room Folio.');
      return;
    }
    setSubmitting(true);
    try {
      if (orderType === 'local_delivery' && (!deliveryLocation.trim() || !deliveryPhone.trim())) {
        onNotify('Enter Kathmandu delivery address and phone for Local Delivery orders.');
        setSubmitting(false);
        return;
      }
      const isRoomFolio = settleMode === 'room_folio';
      const isImmediatePaid = ['cash', 'card', 'nepal_qr'].includes(settleMode);
      const out = await apiRequest<{ id: number; total_npr: number; bill_number: string }>('/api/v1/admin/restaurant/orders', {
        method: 'POST',
        body: JSON.stringify({
          reservation_id: resId ? Number(resId) : null,
          room_number:
            orderType === 'room_service'
              ? roomNo
              : orderType === 'local_delivery'
                ? 'Local Delivery'
                : orderType === 'takeaway'
                  ? 'Takeaway'
                  : 'Dine-In',
          table_number: orderType === 'dine_in' ? tableNo : '',
          order_type: orderType,
          guest_name: guestName.trim() || 'Guest',
          items: cart,
          kitchen_notes: kitchenNotes.trim(),
          delivery_location: orderType === 'local_delivery' ? deliveryLocation.trim() : '',
          delivery_phone: orderType === 'local_delivery' ? deliveryPhone.trim() : '',
          delivery_fee_npr: activeDeliveryFee,
          charge_to_room: isRoomFolio,
          settle_now: isImmediatePaid,
          payment_method: isRoomFolio ? 'room_folio' : isImmediatePaid ? settleMode : 'unpaid',
          payment_txn_ref: txnRef.trim(),
          apply_vat_13: applyVat,
        }),
      });
      setCart([]);
      setKitchenNotes('');
      setDeliveryLocation('');
      setDeliveryPhone('');
      setTxnRef('');
      onNotify(
        isRoomFolio
          ? `Order #${out.id} (${out.bill_number}) posted to Room Folio · NPR ${out.total_npr.toLocaleString()}.`
          : isImmediatePaid
            ? `Order #${out.id} (${out.bill_number}) settled · NPR ${out.total_npr.toLocaleString()}.`
            : `Order #${out.id} opened on ${orderType === 'dine_in' ? tableNo : orderType} & sent to Kitchen.`
      );
      await loadPosState();
      onRefreshParent();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to place dining order');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintKot = async (order: RestaurantOrder) => {
    try {
      await apiRequest(`/api/v1/admin/restaurant/orders/${order.id}/kot`, { method: 'POST' });
      setPrintPreview({ type: 'kot', order });
      void loadPosState();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to trigger KOT');
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Today’s Parikar Orders</div>
          <div className="text-2xl font-semibold font-mono text-[#18201B] mt-1">{summary.total_orders}</div>
          <div className="text-[11px] text-[#525C56]">100% Pure Veg Kitchen</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Direct POS Settled</div>
          <div className="text-2xl font-semibold font-mono text-[#257521] mt-1">
            NPR {Number(summary.direct_settled_npr || 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525C56]">Cash / Card / Nepal QR</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Posted to Room Folios</div>
          <div className="text-2xl font-semibold font-mono text-[#1B6BB0] mt-1">
            NPR {Number(summary.room_posted_npr || 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525C56]">Synced to Stay Folios</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Open Running Tabs</div>
          <div className="text-2xl font-semibold font-mono text-amber-800 mt-1">
            NPR {Number(summary.open_tabs_npr || 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#525C56]">{tables.filter((t) => t.occupied).length} active table(s)</div>
        </div>
      </div>

      {/* Sub-Navigation */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-2.5 flex flex-wrap gap-2 text-xs">
        {[
          { id: 'pos', label: 'POS & Floor Table Map', icon: Utensils },
          {
            id: 'table_bookings',
            label: `Table Bookings (${tableBookings.filter((tb) => tb.status === 'pending').length} pending / ${tableBookings.length})`,
            icon: Calendar,
          },
          { id: 'orders', label: `Kitchen Queue & Bills (${orders.length})`, icon: Receipt },
          { id: 'menu', label: `Pure-Veg Menu Catalog (${menuItems.length})`, icon: Edit3 },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-medium cursor-pointer ${
              subTab === t.id ? 'bg-[#38A333] text-white' : 'text-[#525C56] hover:bg-[#F3F1EA]'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1B: ONLINE PARIKAR TABLE RESERVATIONS */}
      {subTab === 'table_bookings' && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden text-xs">
          <div className="px-5 py-3.5 border-b border-[#E2E0D6] flex flex-wrap items-center justify-between gap-2 bg-[#FAFAF7]">
            <div>
              <h3 className="font-semibold text-sm text-[#18201B]">Parikar Pure-Veg Dining Table Reservations</h3>
              <p className="text-[11px] text-[#525C56]">
                Confirm online requests, assign dining floor tables (T1–T12), and mark guests seated.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadPosState()}
              className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
            >
              Refresh Queue
            </button>
          </div>
          {tableBookings.length === 0 ? (
            <div className="p-8 text-center text-[#525C56]">No table reservations yet. Guests can reserve directly from the Parikar Dining page.</div>
          ) : (
            <div className="divide-y divide-[#E2E0D6]">
              {tableBookings.map((tb) => (
                <div key={tb.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#18201B]">{tb.booking_ref}</span>
                      <span
                        className={`px-2 py-0.5 rounded uppercase text-[10px] font-semibold ${
                          tb.status === 'confirmed'
                            ? 'bg-[#EEF7EE] text-[#257521]'
                            : tb.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : tb.status === 'seated'
                                ? 'bg-[#EDF4FA] text-[#1B6BB0]'
                                : 'bg-[#FAFAF7] text-[#525C56]'
                        }`}
                      >
                        {tb.status}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] text-[10px] uppercase">
                        {tb.dietary_preference.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="font-medium text-[#18201B]">
                      {tb.guest_name} · <span className="font-mono">{tb.guest_phone}</span>
                      {tb.guest_email ? ` · ${tb.guest_email}` : ''}
                    </div>
                    <div className="text-[#525C56]">
                      <strong>{tb.reservation_date}</strong> @ <strong>{tb.time_slot}</strong> · Party of <strong>{tb.party_size}</strong>
                      {tb.special_notes ? ` · "${tb.special_notes}"` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={tb.table_number}
                      onChange={async (e) => {
                        await apiRequest(`/api/v1/admin/restaurant/table-bookings/${tb.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ table_number: e.target.value }),
                        });
                        onNotify(`Assigned ${e.target.value || 'Unassigned'} to ${tb.booking_ref}.`);
                        void loadPosState();
                      }}
                      className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] font-mono"
                    >
                      <option value="">Assign Table</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.id} ({t.seats} pax)
                        </option>
                      ))}
                    </select>

                    {tb.status === 'pending' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/restaurant/table-bookings/${tb.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'confirmed' }),
                          });
                          onNotify(`Confirmed table reservation ${tb.booking_ref}.`);
                          void loadPosState();
                        }}
                        className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                      >
                        Confirm
                      </button>
                    )}

                    {(tb.status === 'pending' || tb.status === 'confirmed') && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/restaurant/table-bookings/${tb.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'seated' }),
                          });
                          if (tb.table_number) setTableNo(tb.table_number);
                          setGuestName(tb.guest_name);
                          setOrderType('dine_in');
                          setSubTab('pos');
                          onNotify(`${tb.guest_name} seated at ${tb.table_number || 'Parikar'} — POS ready.`);
                          void loadPosState();
                        }}
                        className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
                      >
                        Seat &amp; Open POS
                      </button>
                    )}

                    {tb.status === 'seated' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/restaurant/table-bookings/${tb.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'completed' }),
                          });
                          void loadPosState();
                        }}
                        className="px-3 py-1.5 rounded border border-[#38A333] text-[#257521] font-medium cursor-pointer"
                      >
                        Complete
                      </button>
                    )}

                    {tb.status !== 'cancelled' && tb.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/restaurant/table-bookings/${tb.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'cancelled' }),
                          });
                          onNotify(`Cancelled ${tb.booking_ref}.`);
                          void loadPosState();
                        }}
                        className="px-2.5 py-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: TABLE MAP + MULTI-ITEM POS */}
      {subTab === 'pos' && (
        <div className="space-y-6">
          {/* 12-Table Floor Map */}
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-sm text-[#18201B]">Parikar Dining Hall — Live Table Floor Map (Click Table)</h3>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#38A333]" /> Available</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Occupied / Running Tab</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
              {tables.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (t.occupied && t.active_order) {
                      setActiveOrderModal(t.active_order);
                      setTabResId(String(t.active_order.reservation_id || ''));
                      setTabPayMethod(t.active_order.reservation_id ? 'room_folio' : 'cash');
                      setTabTxnRef('');
                      setTabApplyVat(false);
                    } else {
                      setOrderType('dine_in');
                      setTableNo(t.id);
                      setRoomNo('Dine-In');
                      onNotify(`Selected ${t.label} for new POS order.`);
                    }
                  }}
                  className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                    t.occupied
                      ? 'bg-amber-50 border-amber-400 hover:border-amber-600'
                      : tableNo === t.id && orderType === 'dine_in'
                        ? 'bg-[#EEF7EE] border-[#38A333] ring-1 ring-[#38A333]'
                        : 'bg-[#FAFAF7] border-[#E2E0D6] hover:border-[#38A333]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#18201B]">{t.id}</span>
                    <span className="text-[10px] font-mono text-[#525C56]">{t.seats} Seats</span>
                  </div>
                  <div className="text-[11px] text-[#525C56] truncate mt-0.5">{t.label.replace(/^Table \d+ /, '')}</div>
                  {t.occupied && t.active_order ? (
                    <div className="mt-2 pt-1.5 border-t border-amber-200 font-mono">
                      <div className="text-[11px] font-semibold text-amber-950 truncate">{t.active_order.guest_name}</div>
                      <div className="text-[11px] font-bold text-[#18201B]">NPR {t.active_order.total_npr.toLocaleString()}</div>
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] font-medium text-[#257521]">Available</div>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Menu Grid + POS Cart */}
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Left: Menu Selector */}
            <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-[#525C56] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Search pure-veg dishes..."
                    className="w-full pl-8 pr-3 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#E2E0D6] rounded cursor-pointer bg-[#FAFAF7]">
                  <input type="checkbox" checked={satvikOnly} onChange={(e) => setSatvikOnly(e.target.checked)} />
                  Satvik Only (No Onion/Garlic)
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCatFilter(c)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      catFilter === c ? 'bg-[#18201B] text-white' : 'bg-[#F3F1EA] text-[#525C56]'
                    }`}
                  >
                    {c === 'all' ? 'All Categories' : c}
                  </button>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5 max-h-[480px] overflow-y-auto pr-1">
                {filteredMenu.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addToCart(item)}
                    className="p-3 rounded-lg border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#EEF7EE] hover:border-[#38A333] text-left transition-colors flex items-start justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#18201B] truncate">{item.name.en}</div>
                      <div className="text-[11px] text-[#525C56] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span>{item.category}</span>
                        {item.no_onion_garlic && (
                          <span className="px-1.5 py-0.2 rounded bg-[#EEF7EE] text-[#257521] font-medium text-[10px]">Satvik</span>
                        )}
                      </div>
                    </div>
                    <div className="font-mono font-bold text-[#18201B] shrink-0">NPR {item.price_npr}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Right: POS Ticket Builder */}
            <form onSubmit={handlePlaceOrder} className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3.5 text-xs h-fit">
              <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-2.5">
                <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-[#38A333]" />
                  Current POS Ticket ({cart.reduce((s, c) => s + c.qty, 0)} items)
                </h3>
                {cart.length > 0 && (
                  <button type="button" onClick={() => setCart([])} className="text-red-700 hover:underline cursor-pointer">
                    Clear Cart
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(['dine_in', 'room_service', 'takeaway', 'local_delivery'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setOrderType(mode);
                      if (mode === 'takeaway') setRoomNo('Takeaway');
                      if (mode === 'dine_in') setRoomNo('Dine-In');
                      if (mode === 'local_delivery') setRoomNo('Local Delivery');
                    }}
                    className={`py-1.5 px-1 rounded border font-medium capitalize text-[11px] cursor-pointer ${
                      orderType === mode ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'border-[#E2E0D6] bg-[#FAFAF7]'
                    }`}
                  >
                    {mode === 'local_delivery' ? (
                      <span className="inline-flex items-center gap-1 justify-center"><Truck className="w-3 h-3" /> Delivery</span>
                    ) : (
                      mode.replace('_', ' ')
                    )}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {orderType === 'dine_in' ? (
                  <div>
                    <label className="block text-[#525C56] mb-0.5">Table #</label>
                    <select value={tableNo} onChange={(e) => setTableNo(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono">
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.id} {t.occupied ? '(Occupied)' : '(Free)'}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[#525C56] mb-0.5">
                      {orderType === 'room_service' ? 'Room #' : orderType === 'local_delivery' ? 'Dispatch Label' : 'Pickup Label'}
                    </label>
                    <input value={roomNo} onChange={(e) => setRoomNo(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                  </div>
                )}

                <div>
                  <label className="block text-[#525C56] mb-0.5">Link Resident Folio</label>
                  <select
                    value={resId}
                    onChange={(e) => {
                      setResId(e.target.value);
                      const hit = activeInHouse.find((r) => String(r.id) === e.target.value);
                      if (hit) {
                        setGuestName(String(hit.guest_name));
                        if (orderType === 'room_service') setRoomNo(String(hit.assigned_room_number || 'In-House'));
                        setSettleMode('room_folio');
                      }
                    }}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="">Non-resident / Table</option>
                    {activeInHouse.map((r) => (
                      <option key={String(r.id)} value={String(r.id)}>
                        Rm {String(r.assigned_room_number || 'TBD')} · {String(r.guest_name)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {orderType === 'local_delivery' && (
                <div className="p-2.5 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={deliveryPhone}
                      onChange={(e) => setDeliveryPhone(e.target.value)}
                      placeholder="Recipient Phone *"
                      className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono"
                    />
                    <label className="flex items-center gap-1.5 bg-white border border-[#E2E0D6] rounded px-2">
                      <span className="text-[10px] text-[#525C56]">Fee NPR</span>
                      <input
                        type="number"
                        min={0}
                        value={deliveryFeeNpr}
                        onChange={(e) => setDeliveryFeeNpr(Number(e.target.value))}
                        className="w-full py-1 font-mono bg-transparent focus:outline-none"
                      />
                    </label>
                  </div>
                  <input
                    required
                    value={deliveryLocation}
                    onChange={(e) => setDeliveryLocation(e.target.value)}
                    placeholder="Kathmandu Delivery Address / Landmark *"
                    className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Guest / Diner Name"
                  className="px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                />
                <input
                  value={kitchenNotes}
                  onChange={(e) => setKitchenNotes(e.target.value)}
                  placeholder="Kitchen Note (e.g. No Onion/Garlic, mild)"
                  className="px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                />
              </div>

              {/* Cart Items */}
              <div className="border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6] max-h-56 overflow-y-auto bg-[#FAFAF7]">
                {cart.length === 0 ? (
                  <p className="p-4 text-center text-[#525C56]">Click any dish on the left to add to cart.</p>
                ) : (
                  cart.map((c, idx) => (
                    <div key={`${c.name}-${idx}`} className="p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-[#18201B] truncate">
                          {c.name} {c.no_onion_garlic ? '· Satvik' : ''}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((p) =>
                                p
                                  .map((item, i) => (i === idx ? { ...item, qty: item.qty - 1 } : item))
                                  .filter((item) => item.qty > 0)
                              )
                            }
                            className="w-6 h-6 rounded border border-[#E2E0D6] bg-white flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono w-5 text-center">{c.qty}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((p) => p.map((item, i) => (i === idx ? { ...item, qty: item.qty + 1 } : item)))
                            }
                            className="w-6 h-6 rounded border border-[#E2E0D6] bg-white flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <span className="font-mono font-semibold w-16 text-right">
                            NPR {(c.qty * c.price_npr).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={c.note || ''}
                        onChange={(e) =>
                          setCart((p) => p.map((item, i) => (i === idx ? { ...item, note: e.target.value } : item)))
                        }
                        placeholder="Item prep note (e.g. extra ghee, Jain)"
                        className="w-full px-2 py-1 text-[11px] bg-white border border-[#E2E0D6] rounded"
                      />
                    </div>
                  ))
                )}
              </div>

              {/* Settlement Mode */}
              <div className="p-3 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Settlement Mode</span>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={applyVat} onChange={(e) => setApplyVat(e.target.checked)} />
                    Add 13% VAT
                  </label>
                </div>
                <select
                  value={settleMode}
                  onChange={(e) => setSettleMode(e.target.value as typeof settleMode)}
                  className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
                >
                  <option value="open_tab">Open Running Tab / Send to Kitchen (Pay Later)</option>
                  <option value="room_folio" disabled={!resId}>Post Directly to Guest Room Folio</option>
                  <option value="cash">Settle Now — Cash</option>
                  <option value="card">Settle Now — Card POS</option>
                  <option value="nepal_qr">Settle Now — Nepal QR (Fonepay / eSewa / Khalti)</option>
                </select>
                {settleMode === 'nepal_qr' && (
                  <input
                    value={txnRef}
                    onChange={(e) => setTxnRef(e.target.value)}
                    placeholder="Nepal QR Transaction Reference #"
                    className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono"
                  />
                )}
              </div>

              <div className="space-y-1 font-mono border-t border-[#E2E0D6] pt-2">
                <div className="flex justify-between text-[#525C56]"><span>Subtotal</span><span>NPR {cartSubtotal.toLocaleString()}</span></div>
                {activeDeliveryFee > 0 && <div className="flex justify-between text-[#525C56]"><span>Local Delivery Fee</span><span>NPR {activeDeliveryFee.toLocaleString()}</span></div>}
                {applyVat && <div className="flex justify-between text-[#525C56]"><span>13% VAT</span><span>NPR {cartVat.toLocaleString()}</span></div>}
                <div className="flex justify-between font-bold text-sm text-[#18201B]"><span>Total</span><span>NPR {cartTotal.toLocaleString()}</span></div>
              </div>

              <button
                type="submit"
                disabled={submitting || cart.length === 0}
                className="w-full py-2.5 rounded-md bg-[#38A333] text-white font-semibold hover:bg-[#257521] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Sending Order...' : settleMode === 'open_tab' ? 'Open Table Tab & Send to Kitchen' : 'Confirm Order & Settle'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: ORDERS & KITCHEN KOT QUEUE */}
      {subTab === 'orders' && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6] text-xs">
          <div className="p-4 font-semibold text-sm text-[#18201B]">Parikar Kitchen Orders &amp; Settlement Ledger ({orders.length})</div>
          {orders.length === 0 ? (
            <p className="p-6 text-[#525C56]">No orders today yet.</p>
          ) : (
            orders.map((o) => {
              const items = parseItems(o.items_json);
              return (
                <div key={o.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#1B6BB0]">#{o.id}</span>
                      <span className="font-semibold text-[#18201B]">{o.guest_name}</span>
                      <span className="font-mono text-[#525C56]">
                        {o.table_number ? `Table ${o.table_number}` : o.room_number} · {String(o.order_type || 'dine_in').replace('_', ' ')}
                      </span>
                      {o.bill_number && <span className="font-mono text-[11px] px-1.5 py-0.5 bg-[#F3F1EA] rounded">{o.bill_number}</span>}
                      <span
                        className={`px-2 py-0.5 rounded font-medium text-[11px] ${
                          o.payment_status === 'paid'
                            ? 'bg-[#EEF7EE] text-[#257521]'
                            : o.payment_status === 'billed_to_room'
                              ? 'bg-[#EDF4FA] text-[#1B6BB0]'
                              : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {o.payment_status === 'paid'
                          ? `Paid (${String(o.payment_method).replace('_', ' ')})`
                          : o.payment_status === 'billed_to_room'
                            ? 'Room Folio'
                            : 'Open Tab'}
                      </span>
                    </div>
                    <div className="text-[#525C56]">
                      {items.map((it) => `${it.qty}x ${it.name}`).join(', ')}
                      {o.kitchen_notes ? ` · Note: ${o.kitchen_notes}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#18201B]">NPR {o.total_npr.toLocaleString()}</span>
                    <select
                      value={o.status}
                      onChange={async (e) => {
                        await apiRequest(`/api/v1/admin/restaurant/orders/${o.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: e.target.value }),
                        });
                        void loadPosState();
                      }}
                      className="px-2 py-1 border border-[#E2E0D6] rounded bg-white"
                    >
                      <option value="received">Received</option>
                      <option value="preparing">Preparing</option>
                      <option value="served">Served</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void handlePrintKot(o)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> KOT ({o.kot_printed_count || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintPreview({ type: 'receipt', order: o })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" /> Bill
                    </button>
                    {o.payment_status !== 'paid' && o.payment_status !== 'billed_to_room' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveOrderModal(o);
                          setTabResId(String(o.reservation_id || ''));
                          setTabPayMethod(o.reservation_id ? 'room_folio' : 'cash');
                        }}
                        className="px-2.5 py-1 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                      >
                        Manage / Settle
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: FULL PURE-VEG MENU & RATE MANAGER */}
      {subTab === 'menu' && (
        <div className="grid lg:grid-cols-12 gap-6 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                if (editingItem) {
                  await apiRequest(`/api/v1/admin/restaurant/menu/${editingItem.id}/full`, {
                    method: 'PATCH',
                    body: JSON.stringify({
                      category: dishCat.trim(),
                      name_en: dishName.trim(),
                      name_ne: dishNameNe.trim() || dishName.trim(),
                      name_hi: dishNameHi.trim() || dishName.trim(),
                      description_en: dishDesc.trim(),
                      price_npr: dishPrice,
                      no_onion_garlic: dishSatvik,
                      timing: dishTiming.trim() || 'All Day (07:00 - 22:00)',
                      image_url: dishImageUrl.trim() || '/assets/hotel/parikar/parikar-1.jpg',
                    }),
                  });
                  setEditingItem(null);
                  onNotify(`Updated ${dishName} (NPR ${dishPrice}).`);
                } else {
                  await apiRequest('/api/v1/admin/restaurant/menu', {
                    method: 'POST',
                    body: JSON.stringify({
                      category: dishCat.trim(),
                      name_en: dishName.trim(),
                      name_ne: dishNameNe.trim() || dishName.trim(),
                      name_hi: dishNameHi.trim() || dishName.trim(),
                      description_en: dishDesc.trim(),
                      price_npr: dishPrice,
                      no_onion_garlic: dishSatvik,
                      timing: dishTiming.trim() || 'All Day (07:00 - 22:00)',
                      image_url: dishImageUrl.trim() || '/assets/hotel/parikar/parikar-1.jpg',
                    }),
                  });
                  onNotify(`Added ${dishName} (NPR ${dishPrice}) to Parikar Menu.`);
                }
                setDishName('');
                setDishNameNe('');
                setDishNameHi('');
                setDishDesc('');
                onRefreshParent();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Unable to save dish');
              }
            }}
            className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[#18201B]">
                {editingItem ? `Edit Dish #${editingItem.id}` : 'Add Pure-Veg Dish & Rate'}
              </h3>
              {editingItem && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setDishName('');
                    setDishNameNe('');
                    setDishNameHi('');
                    setDishDesc('');
                  }}
                  className="text-[#1B6BB0] hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <input required value={dishName} onChange={(e) => setDishName(e.target.value)} placeholder="Dish Name (English) *" className="w-full px-3 py-2 border border-[#E2E0D6] rounded" />
            <div className="grid grid-cols-2 gap-2">
              <input value={dishNameNe} onChange={(e) => setDishNameNe(e.target.value)} placeholder="नेपाली नाम (Optional)" className="px-2.5 py-2 border border-[#E2E0D6] rounded" />
              <input value={dishNameHi} onChange={(e) => setDishNameHi(e.target.value)} placeholder="हिन्दी नाम (Optional)" className="px-2.5 py-2 border border-[#E2E0D6] rounded" />
            </div>
            <div>
              <label className="block text-[10px] text-[#525C56] mb-1">Menu Category</label>
              <input
                required
                list="parikar-categories-list"
                value={dishCat}
                onChange={(e) => setDishCat(e.target.value)}
                placeholder="Category *"
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
              />
              <datalist id="parikar-categories-list">
                <option value="Breakfast" />
                <option value="Signature Thali" />
                <option value="Satvik Special" />
                <option value="Nepalese Specialties" />
                <option value="Indian Main Course" />
                <option value="Beverages" />
                <option value="Desserts" />
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="block text-[10px] text-[#525C56] mb-0.5">Price (NPR) *</span>
                <input type="number" min={10} required value={dishPrice} onChange={(e) => setDishPrice(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
              </label>
              <label className="block">
                <span className="block text-[10px] text-[#525C56] mb-0.5">Serving Timing</span>
                <input
                  list="parikar-timings-list"
                  value={dishTiming}
                  onChange={(e) => setDishTiming(e.target.value)}
                  placeholder="Timing"
                  className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded"
                />
                <datalist id="parikar-timings-list">
                  <option value="Breakfast (07:00 - 10:00)" />
                  <option value="Lunch & Dinner (11:30 - 22:00)" />
                  <option value="All Day (07:00 - 22:00)" />
                </datalist>
              </label>
            </div>
            <div>
              <label className="block text-[10px] text-[#525C56] mb-1">Dish Image (Parikar Gallery or URL)</label>
              <select
                value={['/assets/hotel/parikar/parikar-1.jpg', '/assets/hotel/parikar/parikar-2.jpg', '/assets/hotel/parikar/parikar-3.jpg', '/assets/hotel/parikar/parikar-4.jpg'].includes(dishImageUrl) ? dishImageUrl : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setDishImageUrl(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] mb-1.5"
              >
                <option value="/assets/hotel/parikar/parikar-1.jpg">Parikar Dining &amp; Thali Photo 1</option>
                <option value="/assets/hotel/parikar/parikar-2.jpg">Parikar Satvik Hall Photo 2</option>
                <option value="/assets/hotel/parikar/parikar-3.jpg">Parikar Buffet &amp; Specialties Photo 3</option>
                <option value="/assets/hotel/parikar/parikar-4.jpg">Parikar Platter &amp; Mains Photo 4</option>
                <option value="custom">Custom Uploaded / R2 Image URL</option>
              </select>
              <input value={dishImageUrl} onChange={(e) => setDishImageUrl(e.target.value)} placeholder="/assets/hotel/parikar/parikar-1.jpg" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono text-[11px]" />
            </div>
            <textarea rows={2} value={dishDesc} onChange={(e) => setDishDesc(e.target.value)} placeholder="Ingredients / pure-veg description..." className="w-full px-3 py-2 border border-[#E2E0D6] rounded" />
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={dishSatvik} onChange={(e) => setDishSatvik(e.target.checked)} />
              Satvik Option (No Onion / No Garlic)
            </label>
            <button type="submit" className="w-full py-2.5 rounded bg-[#38A333] text-white font-semibold hover:bg-[#257521] cursor-pointer">
              {editingItem ? 'Save Dish & Rate Changes' : '+ Add Dish to Parikar Menu'}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <CsvBulkTool
              title="Parikar Menu & Dish Rates CSV Bulk Manager"
              subtitle="Export all Parikar pure-veg dishes & rates, update prices or add dishes in bulk via Excel/CSV, preview diffs, and commit."
              exportEndpoint="/api/v1/admin/restaurant/menu/csv"
              exportFilename="parikar-menu-rates.csv"
              importEndpoint="/api/v1/admin/restaurant/menu/csv-import"
              sampleHint="id, category, name_en, name_ne, name_hi, description_en, price_npr, no_onion_garlic, timing, available"
              onNotify={onNotify}
              onImported={onRefreshParent}
            />

            <div className="bg-white border border-[#E2E0D6] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-[#525C56] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={menuMgrSearch}
                  onChange={(e) => setMenuMgrSearch(e.target.value)}
                  placeholder="Filter dishes by name or category..."
                  className="w-full pl-8 pr-3 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setMenuMgrCat(c)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      menuMgrCat === c ? 'bg-[#18201B] text-white' : 'bg-[#F3F1EA] text-[#525C56]'
                    }`}
                  >
                    {c === 'all' ? `All (${menuItems.length})` : c}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
              {menuItems
                .filter((m) => {
                  if (menuMgrCat !== 'all' && m.category !== menuMgrCat) return false;
                  const q = menuMgrSearch.trim().toLowerCase();
                  if (q && !m.name.en.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) return false;
                  return true;
                })
                .map((m) => {
                  const quickPrice = quickPriceDrafts[m.id] ?? m.price_npr;
                  const dirtyPrice = quickPrice !== m.price_npr;
                  return (
                    <div key={m.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={m.image_url || '/assets/hotel/parikar/parikar-1.jpg'}
                          alt={m.name.en}
                          className="w-12 h-12 rounded-md object-cover border border-[#E2E0D6] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#18201B] truncate">
                            {m.name.en}{' '}
                            {m.no_onion_garlic && (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-[#EEF7EE] text-[#257521] text-[10px]">Satvik</span>
                            )}
                          </div>
                          <div className="text-[#525C56]">
                            {m.category} · {m.timing || 'All Day (07:00 - 22:00)'}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-1 bg-[#FAFAF7] border border-[#E2E0D6] rounded px-2 py-1">
                          <span className="text-[10px] text-[#525C56] font-mono">NPR</span>
                          <input
                            type="number"
                            min={10}
                            value={quickPrice}
                            onChange={(e) =>
                              setQuickPriceDrafts((p) => ({ ...p, [m.id]: Number(e.target.value) }))
                            }
                            className="w-16 bg-transparent font-mono font-semibold text-[#18201B] focus:outline-none"
                          />
                          {dirtyPrice && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/v1/admin/restaurant/menu/${m.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ price_npr: quickPrice }),
                                });
                                onNotify(`Updated ${m.name.en} price to NPR ${quickPrice}.`);
                                onRefreshParent();
                              }}
                              className="px-2 py-0.5 rounded bg-[#38A333] text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Save
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItem(m);
                            setDishName(m.name.en);
                            setDishNameNe(m.name.ne || '');
                            setDishNameHi(m.name.hi || '');
                            setDishCat(m.category);
                            setDishDesc(m.description?.en || '');
                            setDishPrice(m.price_npr);
                            setDishTiming(m.timing || 'All Day (07:00 - 22:00)');
                            setDishImageUrl(m.image_url || '/assets/hotel/parikar/parikar-1.jpg');
                            setDishSatvik(m.no_onion_garlic);
                          }}
                          className="px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                        >
                          Edit Full
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/v1/admin/restaurant/menu/${m.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ available: !m.available }),
                            });
                            onRefreshParent();
                          }}
                          className={`px-2.5 py-1 rounded border cursor-pointer ${
                            m.available ? 'border-[#38A333] text-[#257521]' : 'border-[#E2E0D6] text-[#525C56]'
                          }`}
                        >
                          {m.available ? 'Available' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/v1/admin/restaurant/menu/${m.id}`, { method: 'DELETE' });
                            onNotify(`Removed ${m.name.en} from catalog.`);
                            onRefreshParent();
                          }}
                          className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                          title="Delete item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* OPEN TABLE / ORDER SETTLEMENT & ADD-ITEMS MODAL */}
      {activeOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#18201B]">
                  {activeOrderModal.table_number ? `Table ${activeOrderModal.table_number}` : activeOrderModal.room_number} · Order #{activeOrderModal.id}
                </h3>
                <div className="text-[#525C56] font-mono">
                  {activeOrderModal.guest_name} · Total NPR {activeOrderModal.total_npr.toLocaleString()}
                </div>
              </div>
              <button type="button" onClick={() => setActiveOrderModal(null)} className="p-1.5 border border-[#E2E0D6] rounded cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6] bg-[#FAFAF7]">
              {parseItems(activeOrderModal.items_json).map((it, i) => (
                <div key={i} className="px-3 py-2 flex justify-between">
                  <span>{it.qty}x {it.name} {it.note ? `(${it.note})` : ''}</span>
                  <span className="font-mono font-semibold">NPR {(it.qty * it.price_npr).toLocaleString()}</span>
                </div>
              ))}
            </div>

            {cart.length > 0 && (
              <div className="p-3 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 space-y-2">
                <div className="font-semibold text-[#1B6BB0]">
                  {cart.reduce((s, c) => s + c.qty, 0)} item(s) waiting in POS cart (+NPR {cartSubtotal.toLocaleString()})
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/v1/admin/restaurant/orders/${activeOrderModal.id}/add-items`, {
                      method: 'POST',
                      body: JSON.stringify({ items: cart }),
                    });
                    setCart([]);
                    onNotify(`Added dishes to Order #${activeOrderModal.id}.`);
                    await loadPosState();
                    setActiveOrderModal(null);
                  }}
                  className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
                >
                  Append POS Cart Items to This Tab
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handlePrintKot(activeOrderModal)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Kitchen KOT
              </button>
              <button
                type="button"
                onClick={() => setPrintPreview({ type: 'receipt', order: activeOrderModal })}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> Preview / Print Bill
              </button>
            </div>

            {activeOrderModal.payment_status !== 'paid' && activeOrderModal.payment_status !== 'billed_to_room' && (
              <div className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-3">
                <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#38A333]" />
                  Settle &amp; Close Dining Bill
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={tabPayMethod}
                    onChange={(e) => setTabPayMethod(e.target.value as typeof tabPayMethod)}
                    className="px-2.5 py-2 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="cash">Cash Settlement</option>
                    <option value="card">Card / POS Machine</option>
                    <option value="nepal_qr">Nepal QR (Fonepay / eSewa / Khalti)</option>
                    <option value="room_folio">Post to Guest Room Folio</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-2 border border-[#E2E0D6] rounded bg-white cursor-pointer">
                    <input type="checkbox" checked={tabApplyVat} onChange={(e) => setTabApplyVat(e.target.checked)} />
                    Include 13% VAT
                  </label>
                </div>
                {tabPayMethod === 'room_folio' && (
                  <select value={tabResId} onChange={(e) => setTabResId(e.target.value)} className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded bg-white">
                    <option value="">Select in-house guest reservation...</option>
                    {activeInHouse.map((r) => (
                      <option key={String(r.id)} value={String(r.id)}>
                        {String(r.reference)} · Rm {String(r.assigned_room_number || 'TBD')} · {String(r.guest_name)}
                      </option>
                    ))}
                  </select>
                )}
                {tabPayMethod === 'nepal_qr' && (
                  <input
                    value={tabTxnRef}
                    onChange={(e) => setTabTxnRef(e.target.value)}
                    placeholder="Nepal QR Transaction Ref #"
                    className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded bg-white font-mono"
                  />
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const out = await apiRequest<{ bill_number: string; total_npr: number }>(
                        `/api/v1/admin/restaurant/orders/${activeOrderModal.id}/settle`,
                        {
                          method: 'POST',
                          body: JSON.stringify({
                            payment_method: tabPayMethod,
                            reservation_id: tabResId ? Number(tabResId) : null,
                            payment_txn_ref: tabTxnRef.trim(),
                            apply_vat_13: tabApplyVat,
                          }),
                        }
                      );
                      onNotify(`Settled ${out.bill_number} · NPR ${out.total_npr.toLocaleString()}.`);
                      setActiveOrderModal(null);
                      await loadPosState();
                      onRefreshParent();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Settlement failed');
                    }
                  }}
                  className="w-full py-2.5 rounded bg-[#38A333] text-white font-semibold hover:bg-[#257521] cursor-pointer"
                >
                  <CheckCircle2 className="inline w-4 h-4 mr-1" /> Settle &amp; Generate Parikar Bill
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRINTABLE KOT OR TAX RECEIPT MODAL */}
      {printPreview && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-xs font-mono">
            <div className="text-center border-b border-dashed border-[#525C56] pb-3">
              <div className="text-sm font-bold text-[#18201B]">
                {printPreview.type === 'kot' ? 'KITCHEN ORDER TICKET (KOT)' : 'PARIKAR PURE-VEG RESTAURANT BILL'}
              </div>
              <div>{hotelSettings?.name || 'Hotel Ananda Pashupati'}</div>
              <div>100% Pure Vegetarian &amp; Alcohol-Free Kitchen</div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between"><span>Order #:</span><strong>#{printPreview.order.id}</strong></div>
              {printPreview.order.bill_number && <div className="flex justify-between"><span>Bill #:</span><strong>{printPreview.order.bill_number}</strong></div>}
              <div className="flex justify-between"><span>Table / Room:</span><span>{printPreview.order.table_number || printPreview.order.room_number}</span></div>
              <div className="flex justify-between"><span>Guest:</span><span>{printPreview.order.guest_name}</span></div>
              <div className="flex justify-between"><span>Time:</span><span>{printPreview.order.created_at.slice(0, 16)}</span></div>
            </div>

            <div className="border-y border-dashed border-[#525C56] py-2 space-y-1.5">
              {parseItems(printPreview.order.items_json).map((it, idx) => (
                <div key={idx}>
                  <div className="flex justify-between">
                    <span>{it.qty}x {it.name}</span>
                    {printPreview.type === 'receipt' && <span>NPR {(it.qty * it.price_npr).toLocaleString()}</span>}
                  </div>
                  {(it.note || it.no_onion_garlic) && (
                    <div className="text-[10px] text-[#525C56] pl-3">
                      {it.no_onion_garlic ? '[SATVIK - NO ONION/GARLIC] ' : ''}{it.note}
                    </div>
                  )}
                </div>
              ))}
              {printPreview.order.kitchen_notes && (
                <div className="pt-1 font-bold text-amber-900">NOTE: {printPreview.order.kitchen_notes}</div>
              )}
            </div>

            {printPreview.type === 'receipt' && (
              <div className="space-y-1">
                {Number(printPreview.order.tax_npr || 0) > 0 && (
                  <>
                    <div className="flex justify-between"><span>Subtotal:</span><span>NPR {Number(printPreview.order.subtotal_npr || 0).toLocaleString()}</span></div>
                    <div className="flex justify-between"><span>VAT (13%):</span><span>NPR {Number(printPreview.order.tax_npr || 0).toLocaleString()}</span></div>
                  </>
                )}
                <div className="flex justify-between text-sm font-bold text-[#18201B]">
                  <span>TOTAL:</span><span>NPR {printPreview.order.total_npr.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-[#525C56]">
                  <span>Status:</span>
                  <span>{String(printPreview.order.payment_status || 'open').toUpperCase()}</span>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 font-sans">
              <button type="button" onClick={() => setPrintPreview(null)} className="px-3 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-4 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
