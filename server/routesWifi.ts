import crypto from 'crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { db } from './db.ts';
import { emitStaffNotification } from './notificationsService.ts';
import type { AuthHelpers } from './routesExtended.ts';
import { hasPermission } from './security.ts';
import {
  expireOldWifiVouchers,
  generateHotelPassphrase,
  getWifiControllerConfig,
  resolveWifiForRoom,
  saveWifiControllerConfig,
  testWifiControllerConnection,
} from './wifiService.ts';

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function registerWifiRoutes(app: Express, helpers: AuthHelpers): void {
  const { requireAuth, requirePermission, logAudit, rateLimit } = helpers;

  // Public guest room Wi-Fi lookup (never exposes staff_only zones or hardware tokens)
  app.get('/api/v1/public/wifi-for-room', rateLimit(60, 60_000), (req, res) => {
    const room = String(req.query.room || 'Lobby').trim().slice(0, 24);
    const payload = resolveWifiForRoom(room);
    res.json({ data: payload });
  });

  // Admin overview for Wi-Fi & Network Operations panel
  app.get('/api/v1/admin/wifi/overview', requireAuth, requirePermission('hms:read'), (req, res) => {
    expireOldWifiVouchers();
    const staff = req.staff!;
    const canSeeStaffSecret =
      hasPermission(staff.role, 'wifi:manage') || hasPermission(staff.role, 'staff:manage');

    const rawZones = db
      .prepare(
        `
        SELECT * FROM wifi_zones
        ORDER BY
          CASE zone_type
            WHEN 'guest_floor' THEN 0
            WHEN 'public_area' THEN 1
            WHEN 'dining' THEN 2
            WHEN 'banquet' THEN 3
            ELSE 4
          END,
          floor_number ASC,
          id ASC
      `
      )
      .all() as Record<string, unknown>[];

    const zones = rawZones.map((z) => {
      const isStaff = String(z.zone_type) === 'staff_only';
      const redact = isStaff && !canSeeStaffSecret;
      return {
        ...z,
        hidden: Boolean(z.hidden),
        active: Boolean(z.active),
        password: redact ? '••••••••' : String(z.password || ''),
        password_redacted: redact,
      };
    });

    const vouchers = db.prepare(`SELECT * FROM wifi_vouchers ORDER BY id DESC LIMIT 120`).all();
    const rotationLogs = db.prepare(`SELECT * FROM wifi_rotation_logs ORDER BY id DESC LIMIT 60`).all();
    const wifiIssues = db
      .prepare(
        `
        SELECT * FROM guest_service_requests
        WHERE category = 'wifi_issue'
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, id DESC
        LIMIT 50
      `
      )
      .all();

    const roomsByFloor = db
      .prepare(`SELECT id, room_number, room_type_id, floor, status FROM rooms ORDER BY floor ASC, room_number ASC`)
      .all();

    const inHouseReservations = db
      .prepare(
        `
        SELECT r.id, r.reference, r.check_out, g.full_name as guest_name, rm.room_number
        FROM reservations r
        JOIN guests g ON g.id = r.guest_id
        LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
        WHERE r.status IN ('checked_in', 'confirmed')
        ORDER BY r.status = 'checked_in' DESC, r.check_in ASC
        LIMIT 50
      `
      )
      .all();

    const activeEvents = db
      .prepare(
        `
        SELECT id, event_title as title, event_date, venue_id, guest_count, status
        FROM event_bookings
        WHERE status != 'cancelled'
        ORDER BY event_date DESC, id DESC
        LIMIT 30
      `
      )
      .all();

    res.json({
      zones,
      vouchers,
      rotation_logs: rotationLogs,
      wifi_issues: wifiIssues,
      rooms_by_floor: roomsByFloor,
      in_house_reservations: inHouseReservations,
      active_events: activeEvents,
      controller: getWifiControllerConfig(),
    });
  });

  // Create new Wi-Fi Zone / Floor SSID
  app.post('/api/v1/admin/wifi/zones', requireAuth, requirePermission('wifi:manage'), (req, res) => {
    const schema = z.object({
      zone_code: z.string().min(2).max(40),
      zone_name: z.string().min(2).max(120),
      zone_type: z.enum(['guest_floor', 'public_area', 'banquet', 'dining', 'staff_only']).default('guest_floor'),
      floor_number: z.number().int().min(0).max(30).default(0),
      room_range: z.string().max(120).optional().default(''),
      ssid: z.string().min(2).max(32),
      password: z.string().max(63).optional().default(''),
      security_type: z.enum(['WPA2', 'WPA3', 'WPA2/WPA3', 'OPEN']).default('WPA2/WPA3'),
      band: z.string().max(60).optional().default('Dual-Band 2.4/5GHz'),
      vlan_id: z.number().int().min(1).max(4094).nullable().optional(),
      ap_hardware_model: z.string().max(80).optional().default(''),
      ap_location_notes: z.string().max(160).optional().default(''),
      ap_mac_or_ip: z.string().max(80).optional().default(''),
      bandwidth_cap_mbps: z.number().int().min(1).max(10000).nullable().optional(),
      hidden: z.boolean().optional().default(false),
      notes: z.string().max(400).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid Wi-Fi zone payload.' } });
    }
    const d = parsed.data;
    if (d.security_type !== 'OPEN' && d.password.trim().length < 8) {
      return res.status(400).json({ error: { code: 'WEAK_PASSWORD', message: 'WPA2/WPA3 Wi-Fi passwords must be at least 8 characters.' } });
    }

    const code = d.zone_code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    try {
      const info = db
        .prepare(
          `
          INSERT INTO wifi_zones (
            zone_code, zone_name, zone_type, floor_number, room_range, ssid, password,
            security_type, band, vlan_id, ap_hardware_model, ap_location_notes, ap_mac_or_ip,
            bandwidth_cap_mbps, hidden, active, last_rotated_at, rotated_by, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP, ?, ?)
        `
        )
        .run(
          code,
          d.zone_name.trim(),
          d.zone_type,
          d.floor_number,
          d.room_range.trim(),
          d.ssid.trim(),
          d.password.trim(),
          d.security_type,
          d.band.trim(),
          d.vlan_id ?? null,
          d.ap_hardware_model.trim(),
          d.ap_location_notes.trim(),
          d.ap_mac_or_ip.trim(),
          d.bandwidth_cap_mbps ?? null,
          d.hidden ? 1 : 0,
          req.staff!.email,
          d.notes.trim()
        );
      const id = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO wifi_rotation_logs (zone_id, zone_code, ssid, action, actor_email, note) VALUES (?, ?, ?, 'create_zone', ?, ?)`
      ).run(id, code, d.ssid.trim(), req.staff!.email, `Created ${d.zone_name.trim()}`);
      logAudit(req.staff, 'create_wifi_zone', 'wifi_zone', id, { zone_code: code, ssid: d.ssid.trim() });
      const created = db.prepare(`SELECT * FROM wifi_zones WHERE id = ?`).get(id);
      return res.status(201).json({ data: created });
    } catch {
      return res.status(409).json({ error: { code: 'DUPLICATE_ZONE', message: `Zone code ${code} already exists.` } });
    }
  });

  // Update Wi-Fi zone SSID, password, VLAN, AP details, or active status
  app.patch('/api/v1/admin/wifi/zones/:id', requireAuth, requirePermission('wifi:manage'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM wifi_zones WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Wi-Fi zone not found.' } });

    const schema = z.object({
      zone_name: z.string().min(2).max(120).optional(),
      zone_type: z.enum(['guest_floor', 'public_area', 'banquet', 'dining', 'staff_only']).optional(),
      floor_number: z.number().int().min(0).max(30).optional(),
      room_range: z.string().max(120).optional(),
      ssid: z.string().min(2).max(32).optional(),
      password: z.string().max(63).optional(),
      security_type: z.enum(['WPA2', 'WPA3', 'WPA2/WPA3', 'OPEN']).optional(),
      band: z.string().max(60).optional(),
      vlan_id: z.number().int().min(1).max(4094).nullable().optional(),
      ap_hardware_model: z.string().max(80).optional(),
      ap_location_notes: z.string().max(160).optional(),
      ap_mac_or_ip: z.string().max(80).optional(),
      bandwidth_cap_mbps: z.number().int().min(1).max(10000).nullable().optional(),
      hidden: z.boolean().optional(),
      active: z.boolean().optional(),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid update fields.' } });
    }
    const d = parsed.data;
    const nextSec = d.security_type ?? String(existing.security_type);
    const nextPass = d.password !== undefined ? d.password.trim() : String(existing.password);
    if (nextSec !== 'OPEN' && nextPass.length < 8) {
      return res.status(400).json({ error: { code: 'WEAK_PASSWORD', message: 'WPA2/WPA3 Wi-Fi passwords must be at least 8 characters.' } });
    }

    const passwordChanged = d.password !== undefined && d.password.trim() !== String(existing.password);

    db.prepare(
      `
      UPDATE wifi_zones SET
        zone_name = COALESCE(?, zone_name),
        zone_type = COALESCE(?, zone_type),
        floor_number = COALESCE(?, floor_number),
        room_range = COALESCE(?, room_range),
        ssid = COALESCE(?, ssid),
        password = ?,
        security_type = ?,
        band = COALESCE(?, band),
        vlan_id = ?,
        ap_hardware_model = COALESCE(?, ap_hardware_model),
        ap_location_notes = COALESCE(?, ap_location_notes),
        ap_mac_or_ip = COALESCE(?, ap_mac_or_ip),
        bandwidth_cap_mbps = ?,
        hidden = COALESCE(?, hidden),
        active = COALESCE(?, active),
        last_rotated_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE last_rotated_at END,
        rotated_by = CASE WHEN ? THEN ? ELSE rotated_by END,
        notes = COALESCE(?, notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `
    ).run(
      d.zone_name !== undefined ? d.zone_name.trim() : null,
      d.zone_type ?? null,
      d.floor_number ?? null,
      d.room_range !== undefined ? d.room_range.trim() : null,
      d.ssid !== undefined ? d.ssid.trim() : null,
      nextPass,
      nextSec,
      d.band !== undefined ? d.band.trim() : null,
      d.vlan_id !== undefined ? d.vlan_id : existing.vlan_id,
      d.ap_hardware_model !== undefined ? d.ap_hardware_model.trim() : null,
      d.ap_location_notes !== undefined ? d.ap_location_notes.trim() : null,
      d.ap_mac_or_ip !== undefined ? d.ap_mac_or_ip.trim() : null,
      d.bandwidth_cap_mbps !== undefined ? d.bandwidth_cap_mbps : existing.bandwidth_cap_mbps,
      d.hidden !== undefined ? (d.hidden ? 1 : 0) : null,
      d.active !== undefined ? (d.active ? 1 : 0) : null,
      passwordChanged ? 1 : 0,
      passwordChanged ? 1 : 0,
      req.staff!.email,
      d.notes !== undefined ? d.notes.trim() : null,
      id
    );

    const updated = db.prepare(`SELECT * FROM wifi_zones WHERE id = ?`).get(id) as Record<string, unknown>;
    if (passwordChanged) {
      db.prepare(
        `INSERT INTO wifi_rotation_logs (zone_id, zone_code, ssid, action, actor_email, note) VALUES (?, ?, ?, 'manual_password_update', ?, ?)`
      ).run(id, String(updated.zone_code), String(updated.ssid), req.staff!.email, 'Password updated in Wi-Fi directory');
      emitStaffNotification({
        category: 'wifi',
        severity: 'high',
        title: `Wi-Fi Password Updated: ${String(updated.zone_name)}`,
        message: `SSID "${String(updated.ssid)}" updated by ${req.staff!.full_name}. Update floor router / AP if standalone.`,
        targetModule: 'wifi',
        entityType: 'wifi_zone',
        entityId: id,
      });
    }
    logAudit(req.staff, 'update_wifi_zone', 'wifi_zone', id, { zone_code: updated.zone_code, passwordChanged });
    res.json({ data: { ...updated, hidden: Boolean(updated.hidden), active: Boolean(updated.active) } });
  });

  // 1-Click Rotate Zone Password
  app.post('/api/v1/admin/wifi/zones/:id/rotate', requireAuth, requirePermission('wifi:manage'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM wifi_zones WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Wi-Fi zone not found.' } });

    const schema = z.object({
      new_password: z.string().min(8).max(63).optional(),
      note: z.string().max(240).optional().default('Routine security password rotation'),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'New password must be 8–63 characters.' } });
    }

    const prefix =
      Number(existing.floor_number) > 0
        ? `AnandaF${Number(existing.floor_number)}`
        : String(existing.zone_code).replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'Ananda';
    const nextPass = parsed.data.new_password?.trim() || generateHotelPassphrase(prefix);

    db.prepare(
      `UPDATE wifi_zones SET password = ?, last_rotated_at = CURRENT_TIMESTAMP, rotated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).run(nextPass, req.staff!.email, id);

    db.prepare(
      `INSERT INTO wifi_rotation_logs (zone_id, zone_code, ssid, action, actor_email, note) VALUES (?, ?, ?, 'one_click_rotate', ?, ?)`
    ).run(id, String(existing.zone_code), String(existing.ssid), req.staff!.email, parsed.data.note);

    emitStaffNotification({
      category: 'wifi',
      severity: 'high',
      title: `Wi-Fi Password Rotated: ${String(existing.zone_code)}`,
      message: `${String(existing.ssid)} rotated by ${req.staff!.full_name}. QR Hubs & check-in emails updated automatically.`,
      targetModule: 'wifi',
      entityType: 'wifi_zone',
      entityId: id,
    });
    logAudit(req.staff, 'rotate_wifi_password', 'wifi_zone', id, { zone_code: existing.zone_code });

    const updated = db.prepare(`SELECT * FROM wifi_zones WHERE id = ?`).get(id) as Record<string, unknown>;
    res.json({ data: { ...updated, hidden: Boolean(updated.hidden), active: Boolean(updated.active) } });
  });

  app.delete('/api/v1/admin/wifi/zones/:id', requireAuth, requirePermission('wifi:manage'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM wifi_zones WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Wi-Fi zone not found.' } });
    if (['LOBBY', 'STAFF-CORP'].includes(String(existing.zone_code))) {
      return res.status(400).json({ error: { code: 'PROTECTED_ZONE', message: 'Core LOBBY and STAFF-CORP zones cannot be deleted (disable instead).' } });
    }
    db.prepare(`DELETE FROM wifi_zones WHERE id = ?`).run(id);
    logAudit(req.staff, 'delete_wifi_zone', 'wifi_zone', id, { zone_code: existing.zone_code });
    res.json({ ok: true });
  });

  // Banquet, Conference & VIP Event Passes (Reception / Events / Wi-Fi Admin)
  app.post('/api/v1/admin/wifi/vouchers', requireAuth, (req, res) => {
    const role = req.staff!.role;
    const allowed =
      hasPermission(role, 'wifi:manage') ||
      hasPermission(role, 'frontdesk:write') ||
      hasPermission(role, 'events:write');
    if (!allowed) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient role privileges to issue Wi-Fi vouchers.' } });
    }

    const schema = z.object({
      guest_or_event_name: z.string().min(2).max(140),
      voucher_type: z.enum(['banquet_event', 'vip_guest', 'day_pass', 'conference']).default('banquet_event'),
      zone_code: z.string().max(40).default('BANQUET-HALL'),
      reservation_id: z.number().int().nullable().optional(),
      event_booking_id: z.number().int().nullable().optional(),
      max_devices: z.number().int().min(1).max(500).default(5),
      bandwidth_cap_mbps: z.number().int().min(1).max(10000).nullable().optional(),
      hours_valid: z.number().int().min(1).max(24 * 60).default(24),
      custom_passphrase: z.string().min(6).max(63).optional(),
      notes: z.string().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid voucher payload.' } });
    }
    const d = parsed.data;
    const zoneRow = db.prepare(`SELECT ssid, zone_code FROM wifi_zones WHERE zone_code = ? LIMIT 1`).get(d.zone_code) as
      | { ssid: string; zone_code: string }
      | undefined;
    const ssid = zoneRow?.ssid || 'Ananda_Banquet_Event';
    const zoneCode = zoneRow?.zone_code || d.zone_code;

    const code = `ANP-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomInt(100, 999)}`;
    const passphrase = d.custom_passphrase?.trim() || generateHotelPassphrase('AnandaPass');
    const validFrom = new Date().toISOString();
    const expiresAt = new Date(Date.now() + d.hours_valid * 3600 * 1000).toISOString();

    const info = db
      .prepare(
        `
        INSERT INTO wifi_vouchers (
          code, passphrase, ssid, zone_code, guest_or_event_name, voucher_type,
          reservation_id, event_booking_id, max_devices, bandwidth_cap_mbps,
          valid_from, expires_at, status, issued_by, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `
      )
      .run(
        code,
        passphrase,
        ssid,
        zoneCode,
        d.guest_or_event_name.trim(),
        d.voucher_type,
        d.reservation_id ?? null,
        d.event_booking_id ?? null,
        d.max_devices,
        d.bandwidth_cap_mbps ?? null,
        validFrom,
        expiresAt,
        req.staff!.email,
        d.notes.trim()
      );
    const created = db.prepare(`SELECT * FROM wifi_vouchers WHERE id = ?`).get(Number(info.lastInsertRowid));
    logAudit(req.staff, 'issue_wifi_voucher', 'wifi_voucher', code, {
      guest_or_event_name: d.guest_or_event_name,
      zone_code: zoneCode,
      hours_valid: d.hours_valid,
    });
    res.status(201).json({ data: created });
  });

  app.patch('/api/v1/admin/wifi/vouchers/:id', requireAuth, (req, res) => {
    const role = req.staff!.role;
    const allowed =
      hasPermission(role, 'wifi:manage') ||
      hasPermission(role, 'frontdesk:write') ||
      hasPermission(role, 'events:write');
    if (!allowed) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient role privileges to update vouchers.' } });
    }
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM wifi_vouchers WHERE id = ?`).get(id);
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Voucher not found.' } });

    const schema = z.object({
      status: z.enum(['active', 'revoked', 'expired']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid voucher status.' } });

    db.prepare(`UPDATE wifi_vouchers SET status = ? WHERE id = ?`).run(parsed.data.status, id);
    logAudit(req.staff, 'update_wifi_voucher', 'wifi_voucher', id, { status: parsed.data.status });
    res.json({ data: db.prepare(`SELECT * FROM wifi_vouchers WHERE id = ?`).get(id) });
  });

  // Batch CSV export for MikroTik / TP-Link Omada / FreeRADIUS import
  app.get('/api/v1/admin/wifi/vouchers/export', requireAuth, requirePermission('wifi:manage'), (_req, res) => {
    expireOldWifiVouchers();
    const rows = db.prepare(`SELECT * FROM wifi_vouchers ORDER BY id DESC`).all() as Record<string, unknown>[];
    const header = [
      'code',
      'passphrase',
      'ssid',
      'zone_code',
      'guest_or_event_name',
      'voucher_type',
      'max_devices',
      'bandwidth_cap_mbps',
      'valid_from',
      'expires_at',
      'status',
      'issued_by',
    ].join(',');
    const lines = rows.map((r) =>
      [
        r.code,
        r.passphrase,
        r.ssid,
        r.zone_code,
        r.guest_or_event_name,
        r.voucher_type,
        r.max_devices,
        r.bandwidth_cap_mbps ?? '',
        r.valid_from,
        r.expires_at,
        r.status,
        r.issued_by,
      ]
        .map(csvCell)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ananda-wifi-vouchers.csv"');
    res.send([header, ...lines].join('\n'));
  });

  // Hardware Controller Sync Config & Test
  app.put('/api/v1/admin/wifi/controller', requireAuth, requirePermission('wifi:manage'), (req, res) => {
    const schema = z.object({
      vendor: z.enum([
        'standalone_floor_routers',
        'unifi_controller',
        'tplink_omada',
        'mikrotik_routeros',
        'radius_webhook',
      ]),
      enabled: z.boolean().default(true),
      controller_url: z.string().max(300).default(''),
      site_id: z.string().max(80).default('default'),
      auto_expire_on_checkout: z.boolean().default(true),
      api_token: z.string().max(500).optional(),
      clear_token: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid controller settings.' } });
    }
    try {
      const saved = saveWifiControllerConfig(parsed.data);
      logAudit(req.staff, 'update_wifi_controller', 'wifi_controller', parsed.data.vendor, {
        vendor: parsed.data.vendor,
        enabled: parsed.data.enabled,
        auto_expire_on_checkout: parsed.data.auto_expire_on_checkout,
      });
      res.json({ data: saved });
    } catch (err) {
      res.status(400).json({
        error: { code: 'CONTROLLER_CONFIG_ERROR', message: err instanceof Error ? err.message : 'Unable to save controller settings.' },
      });
    }
  });

  app.post('/api/v1/admin/wifi/controller/test', requireAuth, requirePermission('wifi:manage'), async (req, res) => {
    const result = await testWifiControllerConnection();
    logAudit(req.staff, 'test_wifi_controller', 'wifi_controller', result.config.vendor, {
      ok: result.ok,
      status: result.status,
    });
    res.json(result);
  });

  // Resolve or acknowledge Room QR Wi-Fi connectivity issues
  app.patch('/api/v1/admin/wifi/issues/:id', requireAuth, (req, res) => {
    const role = req.staff!.role;
    const allowed =
      hasPermission(role, 'wifi:manage') ||
      hasPermission(role, 'maintenance:write') ||
      hasPermission(role, 'services:write');
    if (!allowed) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient role privileges to update Wi-Fi tickets.' } });
    }
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid ticket status.' } });

    const existing = db.prepare(`SELECT id FROM guest_service_requests WHERE id = ? AND category = 'wifi_issue'`).get(id);
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Wi-Fi ticket not found.' } });

    db.prepare(`
      UPDATE guest_service_requests
      SET status = ?, assigned_to = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(parsed.data.status, req.staff!.full_name, id);
    logAudit(req.staff, 'update_wifi_issue', 'guest_service_request', id, { status: parsed.data.status });
    res.json({ ok: true });
  });
}
