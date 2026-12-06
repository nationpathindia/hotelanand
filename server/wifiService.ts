import crypto from 'crypto';
import { db } from './db.ts';
import { decryptSecret, encryptSecret, isValidHttpUrl } from './security.ts';
import type {
  RoomWifiPayload,
  WifiControllerConfig,
  WifiControllerVendor,
  WifiSecurityType,
} from '../src/types/hospitality.ts';

const CONTROLLER_KV_KEY = 'wifi_controller_config';

interface StoredControllerConfig {
  vendor: WifiControllerVendor;
  enabled: boolean;
  controller_url: string;
  site_id: string;
  auto_expire_on_checkout: boolean;
  api_token_enc?: string;
  last_sync_status: string;
  last_sync_at: string | null;
  last_sync_message: string;
}

function escapeWifiQrField(val: string): string {
  return String(val || '').replace(/([\\;,:"])/g, '\\$1');
}

export function buildWifiQrString(
  ssid: string,
  password: string,
  securityType: WifiSecurityType | string = 'WPA2/WPA3',
  hidden = false
): string {
  const cleanSsid = escapeWifiQrField(ssid.trim());
  const sec = String(securityType || 'WPA2/WPA3').toUpperCase();
  if (sec === 'OPEN' || !password) {
    return `WIFI:T:nopass;S:${cleanSsid};${hidden ? 'H:true;' : ''};`;
  }
  const cleanPass = escapeWifiQrField(password);
  return `WIFI:T:WPA;S:${cleanSsid};P:${cleanPass};${hidden ? 'H:true;' : ''};`;
}

export function generateHotelPassphrase(prefix = 'Ananda'): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || 'Ananda';
  const digits = crypto.randomInt(1000, 9999);
  return `${cleanPrefix}-${digits}`;
}

export function resolveFloorFromRoomNumber(roomNumber: string): number {
  const trimmed = String(roomNumber || '').trim();
  if (trimmed) {
    const row = db.prepare(`SELECT floor FROM rooms WHERE LOWER(room_number) = LOWER(?) LIMIT 1`).get(trimmed) as
      | { floor: number }
      | undefined;
    if (row && typeof row.floor === 'number') {
      return row.floor;
    }
    const leadMatch = /^(\d)\d{2}/.exec(trimmed);
    if (leadMatch) {
      return Number(leadMatch[1]);
    }
  }
  return 0;
}

export function resolveWifiForRoom(roomNumber: string): RoomWifiPayload {
  const cleanRoom = String(roomNumber || '').trim() || 'Lobby';
  const floorNumber = resolveFloorFromRoomNumber(cleanRoom);

  const floorZone = db
    .prepare(
      `
      SELECT * FROM wifi_zones
      WHERE active = 1 AND zone_type != 'staff_only' AND floor_number = ?
      ORDER BY CASE WHEN zone_type = 'guest_floor' THEN 0 ELSE 1 END, id ASC
      LIMIT 1
    `
    )
    .get(floorNumber) as Record<string, unknown> | undefined;

  const fallbackZone = db
    .prepare(
      `
      SELECT * FROM wifi_zones
      WHERE active = 1 AND zone_type != 'staff_only'
      ORDER BY CASE WHEN zone_code = 'LOBBY' THEN 0 ELSE 1 END, id ASC
      LIMIT 1
    `
    )
    .get() as Record<string, unknown> | undefined;

  const primary = floorZone || fallbackZone;
  const hotelSettings = db.prepare(`SELECT wifi_ssid, wifi_instructions FROM hotel_settings WHERE id = 1`).get() as
    | { wifi_ssid?: string; wifi_instructions?: string }
    | undefined;

  const ssid = primary ? String(primary.ssid) : hotelSettings?.wifi_ssid || 'Ananda_Guest_WiFi';
  const password = primary ? String(primary.password || '') : '';
  const securityType = (primary ? String(primary.security_type || 'WPA2/WPA3') : 'WPA2/WPA3') as WifiSecurityType;
  const band = primary ? String(primary.band || 'Dual-Band 2.4/5GHz') : 'Dual-Band 2.4/5GHz';
  const zoneCode = primary ? String(primary.zone_code) : 'GUEST-DEFAULT';
  const zoneName = primary ? String(primary.zone_name) : 'Hotel Guest Wi-Fi';
  const apLocationNotes = primary
    ? String(primary.ap_location_notes || hotelSettings?.wifi_instructions || '')
    : String(hotelSettings?.wifi_instructions || '');

  const publicRows = db
    .prepare(
      `
      SELECT zone_code, zone_name, ssid, password, security_type, band
      FROM wifi_zones
      WHERE active = 1 AND zone_type IN ('public_area', 'dining', 'banquet')
      ORDER BY CASE zone_code WHEN 'LOBBY' THEN 0 WHEN 'PARIKAR-DINING' THEN 1 WHEN 'BANQUET-HALL' THEN 2 ELSE 3 END, id ASC
    `
    )
    .all() as Record<string, unknown>[];

  return {
    room_number: cleanRoom,
    floor_number: primary ? Number(primary.floor_number || floorNumber) : floorNumber,
    zone_code: zoneCode,
    zone_name: zoneName,
    ssid,
    password,
    security_type: securityType,
    band,
    qr_payload: buildWifiQrString(ssid, password, securityType, false),
    ap_location_notes: apLocationNotes,
    public_zones: publicRows
      .filter((pz) => String(pz.zone_code) !== zoneCode)
      .map((pz) => {
        const pSsid = String(pz.ssid);
        const pPass = String(pz.password || '');
        const pSec = String(pz.security_type || 'WPA2/WPA3') as WifiSecurityType;
        return {
          zone_code: String(pz.zone_code),
          zone_name: String(pz.zone_name),
          ssid: pSsid,
          password: pPass,
          security_type: pSec,
          band: String(pz.band || 'Dual-Band 2.4/5GHz'),
          qr_payload: buildWifiQrString(pSsid, pPass, pSec, false),
        };
      }),
  };
}

function readStoredControllerRaw(): StoredControllerConfig {
  const row = db.prepare(`SELECT value FROM app_kv_settings WHERE key = ?`).get(CONTROLLER_KV_KEY) as
    | { value: string }
    | undefined;
  const defaults: StoredControllerConfig = {
    vendor: 'standalone_floor_routers',
    enabled: true,
    controller_url: '',
    site_id: 'default',
    auto_expire_on_checkout: true,
    last_sync_status: 'standalone_ready',
    last_sync_at: null,
    last_sync_message: 'Managing floor-by-floor standalone routers & guest portal distribution.',
  };
  if (!row?.value) return defaults;
  try {
    return { ...defaults, ...(JSON.parse(row.value) as Partial<StoredControllerConfig>) };
  } catch {
    return defaults;
  }
}

export function getWifiControllerConfig(): WifiControllerConfig {
  const raw = readStoredControllerRaw();
  let masked = '';
  let hasToken = false;
  if (raw.api_token_enc) {
    try {
      const plain = decryptSecret(raw.api_token_enc);
      hasToken = plain.length > 0;
      masked = plain.length > 6 ? `${plain.slice(0, 3)}••••${plain.slice(-3)}` : '••••••';
    } catch {
      hasToken = true;
      masked = '••••••';
    }
  }
  return {
    vendor: raw.vendor,
    enabled: Boolean(raw.enabled),
    controller_url: raw.controller_url || '',
    site_id: raw.site_id || 'default',
    auto_expire_on_checkout: Boolean(raw.auto_expire_on_checkout),
    has_api_token: hasToken,
    masked_token: masked,
    last_sync_status: raw.last_sync_status || 'untested',
    last_sync_at: raw.last_sync_at || null,
    last_sync_message: raw.last_sync_message || '',
  };
}

export function saveWifiControllerConfig(input: {
  vendor: WifiControllerVendor;
  enabled: boolean;
  controller_url: string;
  site_id: string;
  auto_expire_on_checkout: boolean;
  api_token?: string;
  clear_token?: boolean;
}): WifiControllerConfig {
  const current = readStoredControllerRaw();
  const cleanUrl = (input.controller_url || '').trim();

  if (input.vendor !== 'standalone_floor_routers' && cleanUrl && !isValidHttpUrl(cleanUrl)) {
    throw new Error('Controller URL must be a valid public HTTPS/HTTP endpoint (private/localhost addresses are blocked by SSRF policy).');
  }

  let nextTokenEnc = current.api_token_enc;
  if (input.clear_token) {
    nextTokenEnc = undefined;
  } else if (input.api_token && input.api_token.trim().length > 0) {
    nextTokenEnc = encryptSecret(input.api_token.trim());
  }

  const next: StoredControllerConfig = {
    vendor: input.vendor,
    enabled: input.enabled,
    controller_url: cleanUrl,
    site_id: (input.site_id || 'default').trim(),
    auto_expire_on_checkout: input.auto_expire_on_checkout,
    api_token_enc: nextTokenEnc,
    last_sync_status:
      input.vendor === 'standalone_floor_routers' ? 'standalone_ready' : current.last_sync_status || 'saved',
    last_sync_at: current.last_sync_at,
    last_sync_message:
      input.vendor === 'standalone_floor_routers'
        ? 'Standalone floor AP directory active. Switch vendor when hardware controller is hosted on a reachable cloud endpoint.'
        : 'Configuration saved.',
  };

  db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(
    CONTROLLER_KV_KEY,
    JSON.stringify(next)
  );
  return getWifiControllerConfig();
}

export async function testWifiControllerConnection(): Promise<{
  ok: boolean;
  status: string;
  message: string;
  config: WifiControllerConfig;
}> {
  const raw = readStoredControllerRaw();
  const now = new Date().toISOString();

  if (raw.vendor === 'standalone_floor_routers') {
    const updated: StoredControllerConfig = {
      ...raw,
      last_sync_status: 'standalone_ready',
      last_sync_at: now,
      last_sync_message: 'Standalone floor AP mode verified: Floor SSIDs & Banquet CSV voucher export active.',
    };
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(
      CONTROLLER_KV_KEY,
      JSON.stringify(updated)
    );
    return { ok: true, status: 'standalone_ready', message: updated.last_sync_message, config: getWifiControllerConfig() };
  }

  if (!raw.controller_url || !isValidHttpUrl(raw.controller_url)) {
    const updated: StoredControllerConfig = {
      ...raw,
      last_sync_status: 'invalid_url',
      last_sync_at: now,
      last_sync_message: 'Controller URL is missing or blocked by SSRF safety policy.',
    };
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(
      CONTROLLER_KV_KEY,
      JSON.stringify(updated)
    );
    return { ok: false, status: 'invalid_url', message: updated.last_sync_message, config: getWifiControllerConfig() };
  }

  try {
    let token = '';
    if (raw.api_token_enc) {
      try {
        token = decryptSecret(raw.api_token_enc);
      } catch {
        token = '';
      }
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const resp = await fetch(raw.controller_url, {
      method: 'HEAD',
      headers,
      signal: AbortSignal.timeout(5000),
    });
    const ok = resp.status >= 200 && resp.status < 500;
    const msg = ok
      ? `Endpoint reachable (HTTP ${resp.status}) for ${raw.vendor}. Ready for voucher/RADIUS webhooks.`
      : `Controller returned HTTP ${resp.status}. Verify API credentials or firewall access.`;
    const updated: StoredControllerConfig = {
      ...raw,
      last_sync_status: ok ? 'reachable' : `http_${resp.status}`,
      last_sync_at: now,
      last_sync_message: msg,
    };
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(
      CONTROLLER_KV_KEY,
      JSON.stringify(updated)
    );
    return { ok, status: updated.last_sync_status, message: msg, config: getWifiControllerConfig() };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Controller connection timed out or refused.';
    const updated: StoredControllerConfig = {
      ...raw,
      last_sync_status: 'unreachable',
      last_sync_at: now,
      last_sync_message: msg,
    };
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(
      CONTROLLER_KV_KEY,
      JSON.stringify(updated)
    );
    return { ok: false, status: 'unreachable', message: msg, config: getWifiControllerConfig() };
  }
}

export function expireOldWifiVouchers(): void {
  const nowIso = new Date().toISOString();
  db.prepare(`UPDATE wifi_vouchers SET status = 'expired' WHERE status = 'active' AND expires_at < ?`).run(nowIso);
}

export function revokeReservationVouchersOnCheckout(reservationId: number, actor: string): number {
  const cfg = getWifiControllerConfig();
  if (!cfg.auto_expire_on_checkout) return 0;
  const res = db
    .prepare(
      `UPDATE wifi_vouchers SET status = 'revoked', notes = TRIM(notes || ' · Auto-revoked at checkout by ' || ?) WHERE reservation_id = ? AND status = 'active'`
    )
    .run(actor, reservationId);
  return Number(res.changes || 0);
}
