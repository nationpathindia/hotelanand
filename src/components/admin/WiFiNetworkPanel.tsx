import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Router,
  ShieldCheck,
  Ticket,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../../lib/api';
import type {
  GuestServiceRequest,
  WifiControllerConfig,
  WifiControllerVendor,
  WifiRotationLog,
  WifiSecurityType,
  WifiVoucher,
  WifiZone,
  WifiZoneType,
} from '../../types/hospitality';

interface WifiOverviewResponse {
  zones: WifiZone[];
  vouchers: WifiVoucher[];
  rotation_logs: WifiRotationLog[];
  wifi_issues: GuestServiceRequest[];
  rooms_by_floor: { id: number; room_number: string; room_type_id: string; floor: number; status: string }[];
  in_house_reservations: { id: number; reference: string; check_out: string; guest_name: string; room_number: string | null }[];
  active_events: { id: number; title: string; event_date: string; venue_id: string; guest_count: number; status: string }[];
  controller: WifiControllerConfig;
}

interface WiFiNetworkPanelProps {
  onNotify: (msg: string) => void;
  canManageWifi: boolean;
  canIssueVouchers: boolean;
}

type WifiTab = 'zones' | 'vouchers' | 'issues_audit' | 'controller';

function escapeWifiQr(val: string): string {
  return String(val || '').replace(/([\\;,:"])/g, '\\$1');
}

function buildClientWifiQr(ssid: string, password: string, sec: string, hidden = false): string {
  if (sec === 'OPEN' || !password) {
    return `WIFI:T:nopass;S:${escapeWifiQr(ssid)};${hidden ? 'H:true;' : ''};`;
  }
  return `WIFI:T:WPA;S:${escapeWifiQr(ssid)};P:${escapeWifiQr(password)};${hidden ? 'H:true;' : ''};`;
}

export const WiFiNetworkPanel: React.FC<WiFiNetworkPanelProps> = ({
  onNotify,
  canManageWifi,
  canIssueVouchers,
}) => {
  const [tab, setTab] = useState<WifiTab>('zones');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<WifiOverviewResponse | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'all' | 'guest_floor' | 'common' | 'staff_only'>('all');
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rotatingId, setRotatingId] = useState<number | null>(null);

  // Zone Create/Edit Modal
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [editingZone, setEditingZone] = useState<WifiZone | null>(null);
  const [zCode, setZCode] = useState('');
  const [zName, setZName] = useState('');
  const [zType, setZType] = useState<WifiZoneType>('guest_floor');
  const [zFloor, setZFloor] = useState(1);
  const [zRange, setZRange] = useState('');
  const [zSsid, setZSsid] = useState('');
  const [zPass, setZPass] = useState('');
  const [zSec, setZSec] = useState<WifiSecurityType>('WPA2/WPA3');
  const [zBand, setZBand] = useState('Wi-Fi 6 Dual-Band');
  const [zVlan, setZVlan] = useState('');
  const [zModel, setZModel] = useState('');
  const [zLocation, setZLocation] = useState('');
  const [zIp, setZIp] = useState('');
  const [zCap, setZCap] = useState('');
  const [zHidden, setZHidden] = useState(false);
  const [zNotes, setZNotes] = useState('');
  const [savingZone, setSavingZone] = useState(false);

  // Printable QR Signcard / Event Tent Preview
  const [printCard, setPrintCard] = useState<{
    heading: string;
    sub: string;
    ssid: string;
    password: string;
    code?: string;
    validity?: string;
    qrDataUrl: string;
  } | null>(null);

  // Voucher Creation Form
  const [vName, setVName] = useState('');
  const [vType, setVType] = useState<'banquet_event' | 'vip_guest' | 'day_pass' | 'conference'>('banquet_event');
  const [vZoneCode, setVZoneCode] = useState('BANQUET-HALL');
  const [vResId, setVResId] = useState<string>('');
  const [vEvtId, setVEvtId] = useState<string>('');
  const [vHours, setVHours] = useState(24);
  const [vMaxDevices, setVMaxDevices] = useState(25);
  const [vCapMbps, setVCapMbps] = useState<string>('50');
  const [vCustomPass, setVCustomPass] = useState('');
  const [issuingVoucher, setIssuingVoucher] = useState(false);

  // Hardware Controller Form
  const [cVendor, setCVendor] = useState<WifiControllerVendor>('standalone_floor_routers');
  const [cEnabled, setCEnabled] = useState(true);
  const [cUrl, setCUrl] = useState('');
  const [cSiteId, setCSiteId] = useState('default');
  const [cAutoExpire, setCAutoExpire] = useState(true);
  const [cToken, setCToken] = useState('');
  const [savingController, setSavingController] = useState(false);
  const [testingController, setTestingController] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await apiRequest<WifiOverviewResponse>('/api/v1/admin/wifi/overview');
      setData(resp);
      setCVendor(resp.controller.vendor);
      setCEnabled(resp.controller.enabled);
      setCUrl(resp.controller.controller_url);
      setCSiteId(resp.controller.site_id);
      setCAutoExpire(resp.controller.auto_expire_on_checkout);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load Wi-Fi directory.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const copyText = (key: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  const openQrSigncard = async (opts: {
    heading: string;
    sub: string;
    ssid: string;
    password: string;
    sec: string;
    hidden?: boolean;
    code?: string;
    validity?: string;
  }) => {
    const payload = buildClientWifiQr(opts.ssid, opts.password, opts.sec, opts.hidden);
    const qrDataUrl = await QRCode.toDataURL(payload, {
      width: 240,
      margin: 2,
      color: { dark: '#18201B', light: '#FFFFFF' },
    });
    setPrintCard({
      heading: opts.heading,
      sub: opts.sub,
      ssid: opts.ssid,
      password: opts.password,
      code: opts.code,
      validity: opts.validity,
      qrDataUrl,
    });
  };

  const openZoneModal = (zone: WifiZone | null) => {
    setEditingZone(zone);
    if (zone) {
      setZCode(zone.zone_code);
      setZName(zone.zone_name);
      setZType(zone.zone_type);
      setZFloor(zone.floor_number);
      setZRange(zone.room_range);
      setZSsid(zone.ssid);
      setZPass(zone.password_redacted ? '' : zone.password);
      setZSec(zone.security_type);
      setZBand(zone.band);
      setZVlan(zone.vlan_id ? String(zone.vlan_id) : '');
      setZModel(zone.ap_hardware_model);
      setZLocation(zone.ap_location_notes);
      setZIp(zone.ap_mac_or_ip);
      setZCap(zone.bandwidth_cap_mbps ? String(zone.bandwidth_cap_mbps) : '');
      setZHidden(Boolean(zone.hidden));
      setZNotes(zone.notes);
    } else {
      setZCode('');
      setZName('');
      setZType('guest_floor');
      setZFloor(1);
      setZRange('');
      setZSsid('');
      setZPass('');
      setZSec('WPA2/WPA3');
      setZBand('Wi-Fi 6 Dual-Band');
      setZVlan('');
      setZModel('Ceiling Mesh AP');
      setZLocation('');
      setZIp('');
      setZCap('75');
      setZHidden(false);
      setZNotes('');
    }
    setZoneModalOpen(true);
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingZone(true);
    try {
      const payload = {
        zone_code: zCode.trim(),
        zone_name: zName.trim(),
        zone_type: zType,
        floor_number: Number(zFloor) || 0,
        room_range: zRange.trim(),
        ssid: zSsid.trim(),
        password: zPass.trim(),
        security_type: zSec,
        band: zBand.trim(),
        vlan_id: zVlan.trim() ? Number(zVlan) : null,
        ap_hardware_model: zModel.trim(),
        ap_location_notes: zLocation.trim(),
        ap_mac_or_ip: zIp.trim(),
        bandwidth_cap_mbps: zCap.trim() ? Number(zCap) : null,
        hidden: zHidden,
        notes: zNotes.trim(),
      };
      if (editingZone) {
        const patchBody: Record<string, unknown> = { ...payload };
        if (!zPass.trim()) delete patchBody.password;
        delete patchBody.zone_code;
        await apiRequest(`/api/v1/admin/wifi/zones/${editingZone.id}`, {
          method: 'PATCH',
          body: JSON.stringify(patchBody),
        });
        onNotify(`Updated Wi-Fi zone ${editingZone.zone_code}.`);
      } else {
        await apiRequest('/api/v1/admin/wifi/zones', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify(`Added Wi-Fi zone ${zCode.toUpperCase()}.`);
      }
      setZoneModalOpen(false);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save Wi-Fi zone.');
    } finally {
      setSavingZone(false);
    }
  };

  const handleRotatePassword = async (zone: WifiZone) => {
    setRotatingId(zone.id);
    try {
      const res = await apiRequest<{ data: WifiZone }>(`/api/v1/admin/wifi/zones/${zone.id}/rotate`, {
        method: 'POST',
        body: JSON.stringify({ note: '1-click rotation from HMS Wi-Fi Console' }),
      });
      setRevealedIds((p) => ({ ...p, [zone.id]: true }));
      onNotify(`Rotated password for ${zone.ssid} → ${res.data.password}. Check-in emails & Room QR Hubs updated.`);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to rotate password.');
    } finally {
      setRotatingId(null);
    }
  };

  const handleIssueVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssuingVoucher(true);
    try {
      await apiRequest('/api/v1/admin/wifi/vouchers', {
        method: 'POST',
        body: JSON.stringify({
          guest_or_event_name: vName.trim(),
          voucher_type: vType,
          zone_code: vZoneCode,
          reservation_id: vResId ? Number(vResId) : null,
          event_booking_id: vEvtId ? Number(vEvtId) : null,
          hours_valid: Number(vHours) || 24,
          max_devices: Number(vMaxDevices) || 10,
          bandwidth_cap_mbps: vCapMbps ? Number(vCapMbps) : null,
          custom_passphrase: vCustomPass.trim() || undefined,
        }),
      });
      setVName('');
      setVCustomPass('');
      setVResId('');
      setVEvtId('');
      onNotify('Wi-Fi Event / VIP Pass issued successfully.');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to issue voucher.');
    } finally {
      setIssuingVoucher(false);
    }
  };

  const handleDownloadCsv = async () => {
    const token = getAuthToken();
    const resp = await fetch('/api/v1/admin/wifi/vouchers/export', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!resp.ok) {
      onNotify('Export failed — verify Wi-Fi Admin permissions.');
      return;
    }
    const text = await resp.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ananda-wifi-vouchers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveController = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingController(true);
    try {
      await apiRequest('/api/v1/admin/wifi/controller', {
        method: 'PUT',
        body: JSON.stringify({
          vendor: cVendor,
          enabled: cEnabled,
          controller_url: cUrl.trim(),
          site_id: cSiteId.trim() || 'default',
          auto_expire_on_checkout: cAutoExpire,
          api_token: cToken.trim() || undefined,
        }),
      });
      setCToken('');
      onNotify('Wi-Fi hardware controller settings saved.');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save controller configuration.');
    } finally {
      setSavingController(false);
    }
  };

  const handleTestController = async () => {
    setTestingController(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/v1/admin/wifi/controller/test', {
        method: 'POST',
      });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Controller probe failed.');
    } finally {
      setTestingController(false);
    }
  };

  if (loading && !data) {
    return <div className="p-8 text-xs text-[#525C56]">Loading Floor-by-Floor Wi-Fi &amp; Network Operations...</div>;
  }

  const zones = data?.zones || [];
  const vouchers = data?.vouchers || [];
  const logs = data?.rotation_logs || [];
  const issues = data?.wifi_issues || [];
  const rooms = data?.rooms_by_floor || [];
  const openIssuesCount = issues.filter((i) => i.status === 'pending' || i.status === 'in_progress').length;

  const filteredZones = zones.filter((z) => {
    if (zoneFilter === 'guest_floor') return z.zone_type === 'guest_floor';
    if (zoneFilter === 'common') return ['public_area', 'dining', 'banquet'].includes(z.zone_type);
    if (zoneFilter === 'staff_only') return z.zone_type === 'staff_only';
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#18201B] flex items-center gap-2">
            <Wifi className="w-5 h-5 text-[#1B6BB0]" />
            Floor-by-Floor Wi-Fi &amp; Network Operations
          </h2>
          <p className="text-xs text-[#525C56] mt-0.5">
            Centralized hotel SSID &amp; password directory for Floors 1–5, Dining &amp; Banquet passes, Room QR sync, and future-proof controller hooks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] text-xs font-medium cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {canManageWifi && (
            <button
              type="button"
              onClick={() => openZoneModal(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A333] hover:bg-[#257521] text-white text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Floor / Zone SSID
            </button>
          )}
        </div>
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Active Guest &amp; Public SSIDs</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#18201B] mt-1">
            {zones.filter((z) => z.active && z.zone_type !== 'staff_only').length}
          </div>
          <div className="text-[11px] text-[#525C56] mt-0.5">Floors 1–5, Lobby, Parikar &amp; Banquet</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Rooms Mapped to Floor SSIDs</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#18201B] mt-1">
            {rooms.length}
          </div>
          <div className="text-[11px] text-[#38A333] mt-0.5">Auto-synced on Check-In Emails &amp; QR</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Active Banquet / VIP Passes</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#18201B] mt-1">
            {vouchers.filter((v) => v.status === 'active').length}
          </div>
          <div className="text-[11px] text-[#525C56] mt-0.5">Printable QR Tent Cards Ready</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Open Guest Wi-Fi Reports</div>
          <div className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${openIssuesCount > 0 ? 'text-amber-700' : 'text-[#18201B]'}`}>
            {openIssuesCount}
          </div>
          <div className="text-[11px] text-[#525C56] mt-0.5">Reported from Room QR Hubs</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E2E0D6] pb-3 text-xs">
        {[
          { id: 'zones' as WifiTab, label: `Floor & Zone Directory (${zones.length})`, icon: <Wifi className="w-3.5 h-3.5" /> },
          { id: 'vouchers' as WifiTab, label: `Banquet & VIP Passes (${vouchers.length})`, icon: <Ticket className="w-3.5 h-3.5" /> },
          { id: 'issues_audit' as WifiTab, label: `Guest Alerts (${openIssuesCount}) & Audit Log`, icon: <History className="w-3.5 h-3.5" /> },
          { id: 'controller' as WifiTab, label: 'Controller & Auto-Expiry Sync', icon: <Router className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-medium cursor-pointer border ${
              tab === t.id
                ? 'bg-[#18201B] text-white border-[#18201B]'
                : 'bg-white text-[#525C56] border-[#E2E0D6] hover:bg-[#F3F1EA]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FLOOR & ZONE MATRIX */}
      {tab === 'zones' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all' as const, label: 'All Zones' },
                { id: 'guest_floor' as const, label: 'Guest Floors (1–5)' },
                { id: 'common' as const, label: 'Lobby, Dining, Banquet & Spa' },
                { id: 'staff_only' as const, label: 'Staff / POS VLAN' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setZoneFilter(f.id)}
                  className={`px-3 py-1.5 rounded border cursor-pointer ${
                    zoneFilter === f.id
                      ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]'
                      : 'bg-white text-[#525C56] border-[#E2E0D6] hover:bg-[#F3F1EA]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {!canManageWifi && (
              <span className="text-[11px] text-[#525C56]">
                Read-only view for Front Desk · Password rotation restricted to Manager / IT.
              </span>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {filteredZones.map((z) => {
              const isRevealed = Boolean(revealedIds[z.id]);
              const isStaffSecretLocked = z.password_redacted || (z.zone_type === 'staff_only' && !canManageWifi);
              const floorRooms = rooms.filter((r) => z.zone_type === 'guest_floor' && r.floor === z.floor_number);
              return (
                <div
                  key={z.id}
                  className={`bg-white border rounded-lg p-5 space-y-3 text-xs ${
                    z.zone_type === 'staff_only' ? 'border-[#1B6BB0]/40 bg-[#FAFAF7]' : 'border-[#E2E0D6]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] font-semibold">
                          {z.zone_code}
                        </span>
                        {z.floor_number > 0 && (
                          <span className="font-mono text-[11px] text-[#1B6BB0]">Floor {z.floor_number}</span>
                        )}
                        {!z.active && (
                          <span className="text-[11px] font-mono text-red-700">DISABLED</span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#18201B] mt-1">{z.zone_name}</h3>
                      <div className="text-[11px] text-[#525C56]">
                        {z.room_range || (floorRooms.length > 0 ? `Rooms ${floorRooms.map((r) => r.room_number).join(', ')}` : 'Common Zone')}
                        {z.vlan_id ? ` · VLAN ${z.vlan_id}` : ''}
                      </div>
                    </div>

                    {!isStaffSecretLocked && (
                      <button
                        type="button"
                        onClick={() =>
                          void openQrSigncard({
                            heading: z.zone_name,
                            sub: z.room_range || `Floor ${z.floor_number}`,
                            ssid: z.ssid,
                            password: z.password,
                            sec: z.security_type,
                            hidden: z.hidden,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] text-[11px] font-medium cursor-pointer shrink-0"
                        title="Print Corridor / Desk QR Card"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#1B6BB0]" /> QR Card
                      </button>
                    )}
                  </div>

                  {/* SSID & Password Box */}
                  <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#525C56]">SSID:</span>
                      <div className="flex items-center gap-1.5">
                        <strong className="font-mono text-[#18201B]">{z.ssid}</strong>
                        <button
                          type="button"
                          onClick={() => copyText(`ssid-${z.id}`, z.ssid)}
                          className="p-1 rounded hover:bg-[#E2E0D6]/50 cursor-pointer"
                          title="Copy SSID"
                        >
                          {copiedId === `ssid-${z.id}` ? <Check className="w-3 h-3 text-[#257521]" /> : <Copy className="w-3 h-3 text-[#525C56]" />}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#525C56]">Password:</span>
                      {isStaffSecretLocked ? (
                        <span className="font-mono text-[#525C56]">Restricted (Manager / IT Only)</span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <strong className="font-mono text-[#18201B]">
                            {isRevealed ? z.password : '••••••••••••'}
                          </strong>
                          <button
                            type="button"
                            onClick={() => setRevealedIds((p) => ({ ...p, [z.id]: !p[z.id] }))}
                            className="p-1 rounded hover:bg-[#E2E0D6]/50 cursor-pointer"
                            title={isRevealed ? 'Hide Password' : 'Reveal Password'}
                          >
                            {isRevealed ? <EyeOff className="w-3 h-3 text-[#525C56]" /> : <Eye className="w-3 h-3 text-[#525C56]" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(`pass-${z.id}`, z.password)}
                            className="p-1 rounded hover:bg-[#E2E0D6]/50 cursor-pointer"
                            title="Copy Password"
                          >
                            {copiedId === `pass-${z.id}` ? <Check className="w-3 h-3 text-[#257521]" /> : <Copy className="w-3 h-3 text-[#525C56]" />}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Hardware & Security Specs */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525C56]">
                    <span>
                      {z.security_type} · {z.band}
                      {z.bandwidth_cap_mbps ? ` · Cap ${z.bandwidth_cap_mbps} Mbps` : ''}
                    </span>
                    <span>
                      {z.ap_hardware_model || 'AP'}{z.ap_location_notes ? ` (${z.ap_location_notes})` : ''}
                    </span>
                  </div>

                  {canManageWifi && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E0D6]">
                      <div className="text-[11px] font-mono text-[#525C56]">
                        {z.last_rotated_at ? `Rotated ${String(z.last_rotated_at).slice(0, 10)}` : `Seeded (${z.rotated_by || 'system'})`}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openZoneModal(z)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={rotatingId === z.id}
                          onClick={() => void handleRotatePassword(z)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B6BB0] hover:bg-[#124C80] text-white cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          {rotatingId === z.id ? 'Rotating...' : 'Rotate Password'}
                        </button>
                        {!['LOBBY', 'STAFF-CORP'].includes(z.zone_code) && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/v1/admin/wifi/zones/${z.id}`, { method: 'DELETE' });
                              onNotify(`Deleted zone ${z.zone_code}.`);
                              await loadOverview();
                            }}
                            className="p-1.5 rounded border border-[#E2E0D6] text-red-700 hover:bg-red-50 cursor-pointer"
                            title="Delete Zone"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: BANQUET, CONFERENCE & VIP VOUCHERS */}
      {tab === 'vouchers' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {canIssueVouchers && (
            <form onSubmit={handleIssueVoucher} className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
              <h3 className="font-semibold text-sm text-[#18201B]">Issue Banquet / VIP Wi-Fi Pass</h3>
              <p className="text-[11px] text-[#525C56]">
                Create time-bound Wi-Fi credentials for conferences, satsang banquets, or VIP stays with printable QR table tents.
              </p>
              <div>
                <label className="block text-[#525C56] mb-1">Guest or Event Name *</label>
                <input
                  required
                  type="text"
                  value={vName}
                  onChange={(e) => setVName(e.target.value)}
                  placeholder="e.g. Pashupati Spiritual Summit / VIP Mr. Sharma"
                  className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#525C56] mb-1">Pass Type</label>
                  <select
                    value={vType}
                    onChange={(e) => setVType(e.target.value as typeof vType)}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="banquet_event">Banquet Event</option>
                    <option value="conference">Conference / Boardroom</option>
                    <option value="vip_guest">VIP In-House Guest</option>
                    <option value="day_pass">Visitor Day Pass</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Zone / Floor</label>
                  <select
                    value={vZoneCode}
                    onChange={(e) => setVZoneCode(e.target.value)}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    {zones
                      .filter((z) => z.zone_type !== 'staff_only')
                      .map((z) => (
                        <option key={z.zone_code} value={z.zone_code}>
                          {z.zone_code} ({z.ssid})
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[#525C56] mb-1">Valid Hours</label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={vHours}
                    onChange={(e) => setVHours(Number(e.target.value))}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Max Devices</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={vMaxDevices}
                    onChange={(e) => setVMaxDevices(Number(e.target.value))}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Cap (Mbps)</label>
                  <input
                    type="number"
                    min={1}
                    value={vCapMbps}
                    onChange={(e) => setVCapMbps(e.target.value)}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
              </div>

              {(data?.in_house_reservations || []).length > 0 && (
                <div>
                  <label className="block text-[#525C56] mb-1">Link Room Stay (Auto-Revoke at Checkout)</label>
                  <select
                    value={vResId}
                    onChange={(e) => setVResId(e.target.value)}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="">None (standalone pass)</option>
                    {(data?.in_house_reservations || []).map((r) => (
                      <option key={r.id} value={String(r.id)}>
                        {r.reference} · {r.guest_name} {r.room_number ? `(Rm ${r.room_number})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(data?.active_events || []).length > 0 && (
                <div>
                  <label className="block text-[#525C56] mb-1">Link Banquet / Event Order (Optional)</label>
                  <select
                    value={vEvtId}
                    onChange={(e) => setVEvtId(e.target.value)}
                    className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded bg-white"
                  >
                    <option value="">None</option>
                    {(data?.active_events || []).map((ev) => (
                      <option key={ev.id} value={String(ev.id)}>
                        {ev.title} ({ev.event_date})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[#525C56] mb-1">Custom Passphrase (Optional)</label>
                <input
                  type="text"
                  value={vCustomPass}
                  onChange={(e) => setVCustomPass(e.target.value)}
                  placeholder="Leave blank to auto-generate"
                  className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={issuingVoucher}
                className="w-full py-2 rounded-md bg-[#38A333] hover:bg-[#257521] text-white font-semibold cursor-pointer"
              >
                {issuingVoucher ? 'Issuing Pass...' : 'Issue Wi-Fi Pass'}
              </button>
            </form>
          )}

          <div className={`${canIssueVouchers ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-xs`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-sm text-[#18201B]">Issued Wi-Fi Vouchers &amp; Event Passes</h3>
              {canManageWifi && (
                <button
                  type="button"
                  onClick={() => void handleDownloadCsv()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#1B6BB0]" /> Export MikroTik / RADIUS CSV
                </button>
              )}
            </div>

            {vouchers.length === 0 ? (
              <p className="text-[#525C56]">No Banquet or VIP Wi-Fi passes issued yet. Create one using the form.</p>
            ) : (
              <div className="divide-y divide-[#E2E0D6]">
                {vouchers.map((v) => (
                  <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#18201B]">{v.code}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono uppercase text-[10px] ${
                            v.status === 'active'
                              ? 'bg-[#EEF7EE] text-[#257521]'
                              : v.status === 'revoked'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-[#F3F1EA] text-[#525C56]'
                          }`}
                        >
                          {v.status}
                        </span>
                        <span className="text-[#18201B] font-medium">{v.guest_or_event_name}</span>
                      </div>
                      <div className="font-mono text-[11px] text-[#525C56]">
                        SSID: <strong className="text-[#18201B]">{v.ssid}</strong> · Pass:{' '}
                        <strong className="text-[#18201B]">{v.passphrase}</strong> · {v.max_devices} devices
                        {v.bandwidth_cap_mbps ? ` @ ${v.bandwidth_cap_mbps}Mbps` : ''} · Expires{' '}
                        {new Date(v.expires_at).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void openQrSigncard({
                            heading: v.guest_or_event_name,
                            sub: `Complimentary ${v.voucher_type.replace(/_/g, ' ').toUpperCase()} Wi-Fi Pass`,
                            ssid: v.ssid,
                            password: v.passphrase,
                            sec: 'WPA2/WPA3',
                            code: v.code,
                            validity: `Valid until ${new Date(v.expires_at).toLocaleString()} · Max ${v.max_devices} devices`,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                      >
                        <Printer className="w-3 h-3 text-[#1B6BB0]" /> Print Tent Card
                      </button>
                      {canIssueVouchers && (
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = v.status === 'active' ? 'revoked' : 'active';
                            await apiRequest(`/api/v1/admin/wifi/vouchers/${v.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: nextStatus }),
                            });
                            onNotify(`Voucher ${v.code} marked ${nextStatus}.`);
                            await loadOverview();
                          }}
                          className="px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                        >
                          {v.status === 'active' ? 'Revoke' : 'Reactivate'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GUEST WI-FI ALERTS & ROTATION LOG */}
      {tab === 'issues_audit' && (
        <div className="grid lg:grid-cols-2 gap-6 items-start text-xs">
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
            <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Guest Wi-Fi Connectivity Alerts (Room QR Hub)
            </h3>
            {issues.length === 0 ? (
              <p className="text-[#525C56]">No guest Wi-Fi issues reported from rooms.</p>
            ) : (
              <div className="divide-y divide-[#E2E0D6]">
                {issues.map((item) => (
                  <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[#18201B]">
                        Room {item.room_number} · {item.guest_name}
                        <span className="ml-2 font-mono uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#FAFAF7] border border-[#E2E0D6]">
                          {item.status}
                        </span>
                      </div>
                      <div className="text-[#525C56]">{item.details || 'Slow or disconnected floor Wi-Fi'}</div>
                      <div className="text-[11px] font-mono text-[#525C56]">{item.created_at}</div>
                    </div>
                    {item.status !== 'completed' && (
                      <div className="flex items-center gap-1.5">
                        {item.status === 'pending' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/v1/admin/wifi/issues/${item.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'in_progress' }),
                              });
                              onNotify(`Ticket #${item.id} marked In Progress.`);
                              await loadOverview();
                            }}
                            className="px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                          >
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/v1/admin/wifi/issues/${item.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: 'completed' }),
                            });
                            onNotify(`Room ${item.room_number} Wi-Fi issue resolved.`);
                            await loadOverview();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Resolve
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
            <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1B6BB0]" />
              Password Rotation &amp; Network Audit Log
            </h3>
            {logs.length === 0 ? (
              <p className="text-[#525C56]">No password rotations recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#E2E0D6]">
                {logs.map((lg) => (
                  <div key={lg.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-medium text-[#18201B]">
                        {lg.zone_code} · {lg.ssid} ({lg.action})
                      </div>
                      <div className="text-[#525C56]">
                        {lg.actor_email} — {lg.note}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[#525C56] shrink-0">{lg.created_at}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: HARDWARE CONTROLLER SYNC */}
      {tab === 'controller' && (
        <form onSubmit={handleSaveController} className="bg-white border border-[#E2E0D6] rounded-lg p-6 max-w-3xl space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E0D6] pb-3">
            <div>
              <h3 className="font-semibold text-sm text-[#18201B]">Future-Proof Hardware Controller &amp; Captive Portal Bridge</h3>
              <p className="text-[11px] text-[#525C56] mt-0.5">
                Start immediately in Standalone Floor AP mode, then connect Ubiquiti UniFi, TP-Link Omada, MikroTik RouterOS, or RADIUS when hardware controllers are linked.
              </p>
            </div>
            <span className="px-2 py-1 rounded bg-[#FAFAF7] border border-[#E2E0D6] font-mono text-[11px]">
              Status: {data?.controller.last_sync_status || 'ready'}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[#525C56] mb-1">Controller / Deployment Mode</label>
              <select
                disabled={!canManageWifi}
                value={cVendor}
                onChange={(e) => setCVendor(e.target.value as WifiControllerVendor)}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-white"
              >
                <option value="standalone_floor_routers">Standalone Floor Routers / APs (Default)</option>
                <option value="unifi_controller">Ubiquiti UniFi Network Controller</option>
                <option value="tplink_omada">TP-Link Omada SDN Controller</option>
                <option value="mikrotik_routeros">MikroTik RouterOS / Hotspot</option>
                <option value="radius_webhook">Generic RADIUS / Captive Portal Webhook</option>
              </select>
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Site ID / Router Group</label>
              <input
                disabled={!canManageWifi}
                type="text"
                value={cSiteId}
                onChange={(e) => setCSiteId(e.target.value)}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Cloud Controller Endpoint URL (HTTPS)</label>
              <input
                disabled={!canManageWifi || cVendor === 'standalone_floor_routers'}
                type="url"
                value={cUrl}
                onChange={(e) => setCUrl(e.target.value)}
                placeholder={cVendor === 'standalone_floor_routers' ? 'Not required in standalone mode' : 'https://wifi-controller.hotelanand.com'}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono disabled:bg-[#FAFAF7]"
              />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">
                API Token / Secret {data?.controller.has_api_token ? `(Stored: ${data.controller.masked_token})` : ''}
              </label>
              <input
                disabled={!canManageWifi || cVendor === 'standalone_floor_routers'}
                type="password"
                value={cToken}
                onChange={(e) => setCToken(e.target.value)}
                placeholder={data?.controller.has_api_token ? 'Leave blank to keep encrypted token' : 'Enter controller API key'}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono disabled:bg-[#FAFAF7]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                disabled={!canManageWifi}
                type="checkbox"
                checked={cAutoExpire}
                onChange={(e) => setCAutoExpire(e.target.checked)}
              />
              <span>Automatically revoke room-linked VIP Wi-Fi vouchers when Front Desk completes Check-Out</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                disabled={!canManageWifi}
                type="checkbox"
                checked={cEnabled}
                onChange={(e) => setCEnabled(e.target.checked)}
              />
              <span>Enable automated Floor Wi-Fi distribution in Check-In Welcome Emails &amp; Guest Portal</span>
            </label>
          </div>

          {data?.controller.last_sync_message && (
            <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] text-[#525C56]">
              <strong>Last Check:</strong> {data.controller.last_sync_message}
              {data.controller.last_sync_at ? ` (${new Date(data.controller.last_sync_at).toLocaleString()})` : ''}
            </div>
          )}

          {canManageWifi && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={savingController}
                className="px-4 py-2 rounded-md bg-[#38A333] hover:bg-[#257521] text-white font-semibold cursor-pointer"
              >
                {savingController ? 'Saving...' : 'Save Controller Config'}
              </button>
              <button
                type="button"
                disabled={testingController}
                onClick={() => void handleTestController()}
                className="px-4 py-2 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] font-medium cursor-pointer"
              >
                {testingController ? 'Testing Connection...' : 'Test Controller Connectivity'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* ZONE CREATE / EDIT MODAL */}
      {zoneModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveZone} className="w-full max-w-2xl bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
              <h3 className="text-base font-semibold text-[#18201B]">
                {editingZone ? `Edit Wi-Fi Zone: ${editingZone.zone_code}` : 'Add Floor / Area Wi-Fi Zone'}
              </h3>
              <button type="button" onClick={() => setZoneModalOpen(false)} className="p-1 rounded hover:bg-[#F3F1EA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#525C56] mb-1">Zone Code *</label>
                <input
                  required
                  disabled={Boolean(editingZone)}
                  type="text"
                  value={zCode}
                  onChange={(e) => setZCode(e.target.value.toUpperCase())}
                  placeholder="FLOOR-6"
                  className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono disabled:bg-[#FAFAF7]"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Zone Name *</label>
                <input
                  required
                  type="text"
                  value={zName}
                  onChange={(e) => setZName(e.target.value)}
                  placeholder="3rd Floor Guest Wing"
                  className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Zone Type</label>
                <select value={zType} onChange={(e) => setZType(e.target.value as WifiZoneType)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                  <option value="guest_floor">Guest Floor</option>
                  <option value="public_area">Lobby / Public Area</option>
                  <option value="dining">Parikar Dining</option>
                  <option value="banquet">Banquet / Boardroom</option>
                  <option value="staff_only">Staff Only VLAN</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#525C56] mb-1">Floor #</label>
                  <input type="number" min={0} max={20} value={zFloor} onChange={(e) => setZFloor(Number(e.target.value))} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Room Range</label>
                  <input type="text" value={zRange} onChange={(e) => setZRange(e.target.value)} placeholder="301–306" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
              </div>

              <div>
                <label className="block text-[#525C56] mb-1">Network SSID *</label>
                <input required type="text" value={zSsid} onChange={(e) => setZSsid(e.target.value)} className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Password {editingZone ? '(Blank to keep current)' : '*'}</label>
                <input
                  required={!editingZone && zSec !== 'OPEN'}
                  minLength={zSec === 'OPEN' ? 0 : 8}
                  type="text"
                  value={zPass}
                  onChange={(e) => setZPass(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono"
                />
              </div>

              <div>
                <label className="block text-[#525C56] mb-1">Security &amp; Band</label>
                <div className="grid grid-cols-2 gap-2">
                  <select value={zSec} onChange={(e) => setZSec(e.target.value as WifiSecurityType)} className="px-2 py-1.5 border border-[#E2E0D6] rounded bg-white">
                    <option value="WPA2/WPA3">WPA2/WPA3</option>
                    <option value="WPA3">WPA3</option>
                    <option value="WPA2">WPA2</option>
                    <option value="OPEN">OPEN</option>
                  </select>
                  <input type="text" value={zBand} onChange={(e) => setZBand(e.target.value)} className="px-2 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#525C56] mb-1">VLAN ID</label>
                  <input type="number" value={zVlan} onChange={(e) => setZVlan(e.target.value)} placeholder="103" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Bandwidth Cap (Mbps)</label>
                  <input type="number" value={zCap} onChange={(e) => setZCap(e.target.value)} placeholder="75" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
              </div>

              <div>
                <label className="block text-[#525C56] mb-1">Router / AP Model</label>
                <input type="text" value={zModel} onChange={(e) => setZModel(e.target.value)} className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">AP Location &amp; IP/MAC</label>
                <div className="grid grid-cols-2 gap-2">
                  <input type="text" value={zLocation} onChange={(e) => setZLocation(e.target.value)} placeholder="Corridor" className="px-2 py-1.5 border border-[#E2E0D6] rounded" />
                  <input type="text" value={zIp} onChange={(e) => setZIp(e.target.value)} placeholder="10.0.3.10" className="px-2 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={zHidden} onChange={(e) => setZHidden(e.target.checked)} />
              <span>Hidden SSID (Recommended only for Staff / Internal POS networks)</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E0D6]">
              <button type="button" onClick={() => setZoneModalOpen(false)} className="px-4 py-2 rounded border border-[#E2E0D6] cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingZone} className="px-4 py-2 rounded bg-[#38A333] text-white font-semibold cursor-pointer">
                {savingZone ? 'Saving...' : 'Save Wi-Fi Zone'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PRINTABLE QR SIGNCARD / BANQUET TENT MODAL */}
      {printCard && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-center shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
              <div className="text-left">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#38A333]">Hotel Ananda Pashupati</div>
                <h3 className="text-base font-semibold text-[#18201B]">Guest Wi-Fi Access Card</h3>
              </div>
              <button type="button" onClick={() => setPrintCard(null)} className="p-1 rounded hover:bg-[#F3F1EA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#18201B]">{printCard.heading}</div>
              <div className="text-xs text-[#525C56]">{printCard.sub}</div>
            </div>

            <img src={printCard.qrDataUrl} alt="Scan to Join Wi-Fi" className="w-48 h-48 mx-auto border border-[#E2E0D6] rounded-lg p-2 bg-white" />

            <div className="p-3.5 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] text-xs space-y-1">
              <div>Network (SSID): <strong className="font-mono text-[#18201B]">{printCard.ssid}</strong></div>
              <div>Password: <strong className="font-mono text-[#18201B]">{printCard.password || 'Open Network'}</strong></div>
              {printCard.code && <div>Pass Code: <strong className="font-mono text-[#1B6BB0]">{printCard.code}</strong></div>}
              {printCard.validity && <div className="text-[11px] text-[#525C56] pt-1">{printCard.validity}</div>}
            </div>

            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1B6BB0] text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Table Tent / Floor Card
              </button>
              <button
                type="button"
                onClick={() => setPrintCard(null)}
                className="px-4 py-2 rounded-md border border-[#E2E0D6] text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
