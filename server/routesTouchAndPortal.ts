import crypto from 'crypto';
import type { Express } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { recomputeGuestLoyaltyTier } from './bookingEngine.ts';
import { db } from './db.ts';
import { dispatchTableBookingEmail } from './emailService.ts';
import { emitStaffNotification, listStaffNotifications } from './notificationsService.ts';
import type { AuthHelpers } from './routesExtended.ts';
import { getSeoConfig, runSeoAudit, saveSeoConfig } from './seoService.ts';
import { resolveWifiForRoom } from './wifiService.ts';
import type { KycScanResult, LanguageCode } from '../src/types/hospitality.ts';

const DINING_TABLE_SPECS = [
  { id: 'T1', seats: 2 },
  { id: 'T2', seats: 2 },
  { id: 'T3', seats: 4 },
  { id: 'T4', seats: 4 },
  { id: 'T5', seats: 6 },
  { id: 'T6', seats: 6 },
  { id: 'T7', seats: 4 },
  { id: 'T8', seats: 4 },
  { id: 'T9', seats: 4 },
  { id: 'T10', seats: 6 },
  { id: 'T11', seats: 8 },
  { id: 'T12', seats: 8 },
];

function normalizePhoneDigits(p: string): string {
  return String(p || '').replace(/\D+/g, '');
}

function parseBase64DataUrl(input: string): { mimeType: string; data: string } {
  const trimmed = input.trim();
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i.exec(trimmed);
  if (match) {
    const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    return { mimeType: mime, data: match[2].replace(/\s+/g, '') };
  }
  const clean = trimmed.replace(/\s+/g, '');
  const buf = Buffer.from(clean, 'base64');
  if (buf.length < 16) throw new Error('Invalid ID image payload.');
  let mimeType = 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) mimeType = 'image/png';
  else if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    mimeType = 'image/webp';
  }
  return { mimeType, data: clean };
}

function sanitizeIdType(raw: string): KycScanResult['id_type'] {
  const val = String(raw || '').toLowerCase();
  if (val.includes('pass')) return 'passport';
  if (val.includes('citizen') || val.includes('nagarikta')) return 'citizenship';
  if (val.includes('licen') || val.includes('dl')) return 'driving_license';
  if (val.includes('voter')) return 'voter_id';
  if (val.includes('national') || val.includes('aadhaar') || val.includes('nid')) {
    return 'national_id';
  }
  return 'national_id';
}

export function registerTouchAndPortalRoutes(app: Express, helpers: AuthHelpers): void {
  const { requireAuth, requirePermission, logAudit, rateLimit } = helpers;

  // ==========================================
  // 1. AI ID CARD / PASSPORT OCR FOR IPAD & DESKTOP CHECK-IN
  // ==========================================
  app.post('/api/v1/admin/kyc/scan-id', requireAuth, requirePermission('frontdesk:write'), async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(503).json({
        error: {
          code: 'GEMINI_NOT_CONFIGURED',
          message: 'GEMINI_API_KEY is not configured on the server. Enter guest KYC fields manually or add GEMINI_API_KEY to server environment secrets.',
        },
      });
    }

    const schema = z.object({
      image_base64: z.string().min(40),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid ID document photo required.' } });
    }

    let img: { mimeType: string; data: string };
    try {
      img = parseBase64DataUrl(parsed.data.image_base64);
      const byteSize = Buffer.byteLength(img.data, 'base64');
      if (byteSize > 6 * 1024 * 1024) {
        return res.status(400).json({ error: { code: 'IMAGE_TOO_LARGE', message: 'ID image must be under 6 MB.' } });
      }
    } catch (err) {
      return res.status(400).json({
        error: { code: 'INVALID_IMAGE', message: err instanceof Error ? err.message : 'Invalid ID image.' },
      });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: img.mimeType,
                  data: img.data,
                },
              },
              {
                text: 'Extract hotel guest check-in registration details from this official identity document (Passport, Nepal Citizenship, Aadhaar, National ID, or Driving License). Use ISO YYYY-MM-DD format for dates when clear, empty string if illegible or missing. Never invent unreadable digits; describe any blur or glare in confidence_notes.',
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              full_name: { type: Type.STRING, description: 'Full legal name printed on ID' },
              id_type: {
                type: Type.STRING,
                description: 'One of: passport, citizenship, national_id, driving_license, other',
              },
              id_number: { type: Type.STRING, description: 'Document / ID / Passport number' },
              id_issuing_country: { type: Type.STRING, description: 'Country or authority issuing document' },
              id_expiry: { type: Type.STRING, description: 'Expiry date in YYYY-MM-DD if printed, else empty string' },
              dob: { type: Type.STRING, description: 'Date of birth in YYYY-MM-DD if printed, else empty string' },
              country: { type: Type.STRING, description: 'Nationality / country of residence' },
              address: { type: Type.STRING, description: 'Permanent address if printed on card, else empty string' },
              confidence_notes: { type: Type.STRING, description: 'Short note on extraction clarity or fields to double-check' },
            },
            required: ['full_name', 'id_type', 'id_number', 'id_issuing_country', 'country', 'confidence_notes'],
          },
        },
      });

      const rawText = (response.text || '').trim();
      const extracted = JSON.parse(rawText) as Partial<KycScanResult>;
      const result: KycScanResult = {
        full_name: String(extracted.full_name || '').trim(),
        id_type: sanitizeIdType(String(extracted.id_type || 'other')),
        id_number: String(extracted.id_number || '').trim(),
        id_issuing_country: String(extracted.id_issuing_country || extracted.country || '').trim(),
        id_expiry: String(extracted.id_expiry || '').trim(),
        dob: String(extracted.dob || '').trim(),
        country: String(extracted.country || extracted.id_issuing_country || '').trim(),
        address: String(extracted.address || '').trim(),
        confidence_notes: String(extracted.confidence_notes || 'Extracted via Gemini OCR. Please verify details with physical ID.').trim(),
      };

      logAudit(req.staff, 'kyc_scan_id_ocr', 'kyc', 'scan', { id_type: result.id_type, has_number: Boolean(result.id_number) });
      return res.json({ data: result });
    } catch (err) {
      return res.status(502).json({
        error: {
          code: 'OCR_FAILED',
          message: err instanceof Error ? err.message : 'Unable to extract fields from ID image. Please fill manually.',
        },
      });
    }
  });

  // ==========================================
  // 2. LIVE STAFF NOTIFICATIONS CENTER
  // ==========================================
  app.get('/api/v1/admin/notifications', requireAuth, requirePermission('hms:read'), (req, res) => {
    const limit = Math.min(100, Math.max(10, Number(req.query.limit || 40)));
    res.json(listStaffNotifications(limit));
  });

  app.post('/api/v1/admin/notifications/read', requireAuth, requirePermission('hms:read'), (req, res) => {
    const schema = z.object({
      id: z.number().int().optional(),
      mark_all: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid notification read request.' } });

    if (parsed.data.mark_all) {
      db.prepare(`UPDATE staff_notifications SET is_read = 1, read_by = ?, read_at = CURRENT_TIMESTAMP WHERE is_read = 0`).run(
        req.staff!.email
      );
    } else if (parsed.data.id) {
      db.prepare(`UPDATE staff_notifications SET is_read = 1, read_by = ?, read_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
        req.staff!.email,
        parsed.data.id
      );
    }
    res.json(listStaffNotifications(40));
  });

  // ==========================================
  // 3. SEO & RANK COCKPIT APIs
  // ==========================================
  app.get('/api/v1/admin/seo/audit', requireAuth, requirePermission('cms:write'), (req, res) => {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    res.json(runSeoAudit(baseUrl));
  });

  app.post('/api/v1/admin/seo/settings', requireAuth, requirePermission('cms:write'), (req, res) => {
    const schema = z.object({
      site_url: z.string().max(240).optional(),
      default_og_image: z.string().max(300).optional(),
      google_site_verification: z.string().max(160).optional(),
      bing_site_verification: z.string().max(160).optional(),
      ga4_measurement_id: z.string().max(60).optional(),
      facebook_page_url: z.string().max(240).optional(),
      instagram_url: z.string().max(240).optional(),
      price_range: z.string().max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid SEO settings payload.' } });
    }
    const updated = saveSeoConfig({
      ...getSeoConfig(),
      ...parsed.data,
    });
    logAudit(req.staff, 'update_seo_settings', 'seo_config', 'global', parsed.data);
    res.json({ data: updated });
  });

  app.post('/api/v1/admin/seo/auto-fix-alt', requireAuth, requirePermission('cms:write'), (req, res) => {
    const rows = db.prepare(`SELECT id, category, original_filename, alt_text FROM media_library WHERE TRIM(COALESCE(alt_text, '')) = ''`).all() as {
      id: number;
      category: string;
      original_filename: string;
      alt_text: string;
    }[];
    const upd = db.prepare(`UPDATE media_library SET alt_text = ? WHERE id = ?`);
    const tx = db.transaction(() => {
      for (const r of rows) {
        const cleanCat = String(r.category || 'Hotel View').replace(/^[A-T]\.\s*/, '');
        const cleanFile = String(r.original_filename || '')
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim();
        const generatedAlt = cleanFile
          ? `${cleanCat} — ${cleanFile} at Hotel Ananda Pashupati, Kathmandu`
          : `${cleanCat} at Hotel Ananda Pashupati near Pashupatinath Temple, Kathmandu`;
        upd.run(generatedAlt.slice(0, 180), r.id);
      }
      return rows.length;
    });
    const fixedCount = tx.immediate();
    logAudit(req.staff, 'seo_auto_fix_alt', 'media_library', 'batch', { fixedCount });
    res.json({ ok: true, fixed_count: fixedCount });
  });

  // ==========================================
  // 4. PARIKAR TABLE RESERVATIONS (PUBLIC + ADMIN POS)
  // ==========================================
  app.post('/api/v1/restaurant/table-bookings', rateLimit(20, 60_000), (req, res) => {
    const schema = z.object({
      guest_name: z.string().min(2).max(120),
      guest_email: z.string().email().optional().or(z.literal('')).default(''),
      guest_phone: z.string().min(6).max(32),
      party_size: z.number().int().min(1).max(24).default(2),
      reservation_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      time_slot: z.string().min(3).max(20),
      dietary_preference: z.enum(['pure_veg', 'no_onion_garlic', 'jain_satvik', 'vegan']).default('pure_veg'),
      special_notes: z.string().max(400).optional().default(''),
      lang: z.enum(['en', 'ne', 'hi']).optional().default('en'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Please check your dining booking fields.' } });
    }
    const d = parsed.data;
    const today = new Date().toISOString().slice(0, 10);
    if (d.reservation_date < today) {
      return res.status(400).json({ error: { code: 'INVALID_DATE', message: 'Please pick today or a future date for your Parikar table.' } });
    }

    // Pick best matching free dining table for requested slot & party size
    const bookedTables = db.prepare(`
      SELECT table_number FROM table_reservations
      WHERE reservation_date = ? AND time_slot = ? AND status IN ('pending', 'confirmed', 'seated') AND table_number != ''
    `).all(d.reservation_date, d.time_slot) as { table_number: string }[];
    const taken = new Set(bookedTables.map((t) => t.table_number.toUpperCase()));
    const bestTable =
      DINING_TABLE_SPECS.find((t) => !taken.has(t.id) && t.seats >= d.party_size) ||
      DINING_TABLE_SPECS.find((t) => !taken.has(t.id)) ||
      null;

    const bookingRef = `TBL-${d.reservation_date.replace(/-/g, '').slice(2)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const info = db.prepare(`
      INSERT INTO table_reservations (
        booking_ref, guest_name, guest_email, guest_phone, party_size,
        reservation_date, time_slot, table_number, dietary_preference, special_notes,
        status, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'online')
    `).run(
      bookingRef,
      d.guest_name.trim(),
      d.guest_email.trim().toLowerCase(),
      d.guest_phone.trim(),
      d.party_size,
      d.reservation_date,
      d.time_slot,
      bestTable ? bestTable.id : '',
      d.dietary_preference,
      d.special_notes.trim()
    );

    const createdId = Number(info.lastInsertRowid);
    const created = db.prepare(`SELECT * FROM table_reservations WHERE id = ?`).get(createdId);

    emitStaffNotification({
      category: 'restaurant',
      severity: 'high',
      title: `New Parikar Table Booking: ${bookingRef}`,
      message: `${d.guest_name.trim()} (${d.party_size} pax) for ${d.reservation_date} @ ${d.time_slot}${bestTable ? ` · Suggested ${bestTable.id}` : ''}`,
      targetModule: 'restaurant',
      entityType: 'table_reservation',
      entityId: createdId,
    });

    void dispatchTableBookingEmail({
      tableBookingId: createdId,
      trigger: 'created',
      lang: d.lang as LanguageCode,
    });

    return res.status(201).json({ data: created });
  });

  app.get('/api/v1/admin/restaurant/table-bookings', requireAuth, requirePermission('hms:read'), (req, res) => {
    const status = req.query.status ? String(req.query.status) : null;
    let sql = `SELECT * FROM table_reservations WHERE 1=1`;
    const params: unknown[] = [];
    if (status && status !== 'all') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY reservation_date ASC, time_slot ASC, id DESC LIMIT 200`;
    res.json({ data: db.prepare(sql).all(...params) });
  });

  app.patch('/api/v1/admin/restaurant/table-bookings/:id', requireAuth, requirePermission('restaurant:write'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM table_reservations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Table reservation not found.' } });

    const schema = z.object({
      status: z.enum(['pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show']).optional(),
      table_number: z.string().max(20).optional(),
      special_notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid table booking update.' } });

    const nextStatus = parsed.data.status ?? String(existing.status);
    db.prepare(`
      UPDATE table_reservations
      SET status = ?,
          table_number = COALESCE(?, table_number),
          special_notes = COALESCE(?, special_notes),
          assigned_by = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      nextStatus,
      parsed.data.table_number !== undefined ? parsed.data.table_number.trim() : null,
      parsed.data.special_notes !== undefined ? parsed.data.special_notes.trim() : null,
      req.staff!.email,
      id
    );

    logAudit(req.staff, 'update_table_reservation', 'table_reservation', id, parsed.data);
    if (nextStatus === 'confirmed' && existing.status !== 'confirmed') {
      void dispatchTableBookingEmail({ tableBookingId: id, trigger: 'confirmed' });
    } else if (nextStatus === 'cancelled' && existing.status !== 'cancelled') {
      void dispatchTableBookingEmail({ tableBookingId: id, trigger: 'cancelled' });
    }
    res.json({ data: db.prepare(`SELECT * FROM table_reservations WHERE id = ?`).get(id) });
  });

  // ==========================================
  // 5. REGULAR GUEST LOYALTY & STAYS PORTAL
  // ==========================================
  function verifyGuestAccess(email: string, reference?: string, phone?: string): Record<string, unknown> | null {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return null;

    if (reference && reference.trim()) {
      const ref = reference.trim().toUpperCase();
      const matchByRef = db.prepare(`
        SELECT g.*
        FROM reservations r
        JOIN guests g ON g.id = r.guest_id
        WHERE UPPER(r.reference) = ? AND LOWER(g.email) = ?
        LIMIT 1
      `).get(ref, cleanEmail) as Record<string, unknown> | undefined;
      return matchByRef || null;
    }

    if (phone && normalizePhoneDigits(phone).length >= 6) {
      const targetDigits = normalizePhoneDigits(phone).slice(-8);
      const candidates = db.prepare(`SELECT * FROM guests WHERE LOWER(email) = ?`).all(cleanEmail) as Record<string, unknown>[];
      for (const c of candidates) {
        const storedDigits = normalizePhoneDigits(String(c.phone || ''));
        if (storedDigits && (storedDigits.endsWith(targetDigits) || targetDigits.endsWith(storedDigits.slice(-8)))) {
          return c;
        }
      }
      // Also check direct reservation/table guest match if guest profile phone differed slightly
      const guestByEmail = candidates[0];
      if (guestByEmail) {
        const tblMatch = db.prepare(`SELECT guest_phone FROM table_reservations WHERE LOWER(guest_email) = ?`).all(cleanEmail) as {
          guest_phone: string;
        }[];
        if (tblMatch.some((t) => normalizePhoneDigits(t.guest_phone).endsWith(targetDigits))) {
          return guestByEmail;
        }
      }
    }
    return null;
  }

  app.post('/api/v1/guest-portal/lookup', rateLimit(25, 60_000), (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      reference: z.string().max(40).optional().default(''),
      phone: z.string().max(32).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid email address and Booking Reference or Phone Number.' } });
    }
    if (!parsed.data.reference.trim() && normalizePhoneDigits(parsed.data.phone).length < 6) {
      return res.status(400).json({ error: { code: 'VERIFICATION_REQUIRED', message: 'Enter either a Booking Reference (e.g. ANP-...) or your registered Phone Number.' } });
    }

    const guest = verifyGuestAccess(parsed.data.email, parsed.data.reference, parsed.data.phone);
    if (!guest) {
      return res.status(404).json({
        error: {
          code: 'GUEST_NOT_FOUND',
          message: 'No matching guest stays found for that email and reference/phone combination.',
        },
      });
    }

    const guestId = Number(guest.id);
    if (!guest.vip_manual_lock) {
      recomputeGuestLoyaltyTier(guestId);
    }
    const freshGuest = db.prepare(`SELECT * FROM guests WHERE id = ?`).get(guestId) as Record<string, unknown>;

    const reservationsRaw = db.prepare(`
      SELECT r.*, rt.name_json as room_type_name_json, rt.images_json as room_type_images_json,
             rm.room_number as assigned_room_number
      FROM reservations r
      JOIN room_types rt ON rt.id = r.room_type_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.guest_id = ?
      ORDER BY r.check_in DESC, r.id DESC
    `).all(guestId) as Record<string, unknown>[];

    const reservations = reservationsRaw.map((r) => {
      const nameObj = JSON.parse(String(r.room_type_name_json || '{}')) as { en?: string };
      const imgs = JSON.parse(String(r.room_type_images_json || '[]')) as string[];
      const folioEntries = db.prepare(`SELECT * FROM folio_entries WHERE reservation_id = ? ORDER BY id ASC`).all(r.id);
      const payments = db.prepare(`SELECT * FROM payments WHERE reservation_id = ? ORDER BY id DESC`).all(r.id);
      const st = String(r.status || 'confirmed');
      const wifiAccess =
        st === 'checked_in' && r.assigned_room_number ? resolveWifiForRoom(String(r.assigned_room_number)) : null;
      return {
        ...r,
        status: st,
        nights: Number(r.nights || 1),
        total_npr: Number(r.total_npr || 0),
        room_type_name: nameObj.en || String(r.room_type_id),
        room_image: imgs[0] || '/assets/gallery-exterior.jpg',
        folio_entries: folioEntries,
        payments,
        wifi_access: wifiAccess,
      };
    });

    const activeStays = reservations.filter((r) => !['cancelled', 'no_show'].includes(r.status));
    const totalStays = activeStays.length;
    const totalNights = activeStays.reduce((s, r) => s + r.nights, 0);
    const lifetimeSpend = activeStays.reduce((s, r) => s + r.total_npr, 0);
    const currentTier = String(freshGuest.vip_status || 'standard') as 'standard' | 'returning' | 'vip' | 'corporate';

    const nextTierTarget =
      currentTier === 'vip' || currentTier === 'corporate'
        ? { next_tier: null, stays_needed: 0, spend_needed_npr: 0, label: 'Highest Sanctuary Loyalty Tier Unlocked' }
        : currentTier === 'returning'
          ? {
              next_tier: 'vip',
              stays_needed: Math.max(0, 4 - totalStays),
              spend_needed_npr: Math.max(0, 35000 - lifetimeSpend),
              label: 'VIP Pilgrim Sanctuary Tier (4+ stays or NPR 35,000+)',
            }
          : {
              next_tier: 'returning',
              stays_needed: Math.max(0, 2 - totalStays),
              spend_needed_npr: Math.max(0, 15000 - lifetimeSpend),
              label: 'Returning Guest Tier (2+ stays)',
            };

    const tableBookings = db.prepare(`
      SELECT * FROM table_reservations
      WHERE LOWER(guest_email) = ?
      ORDER BY reservation_date DESC, id DESC LIMIT 20
    `).all(String(freshGuest.email).toLowerCase());

    return res.json({
      guest: {
        id: guestId,
        full_name: String(freshGuest.full_name),
        email: String(freshGuest.email),
        phone: String(freshGuest.phone),
        country: String(freshGuest.country),
        vip_status: currentTier,
        preferences: String(freshGuest.preferences || ''),
        arriving_from: String(freshGuest.arriving_from || ''),
        kyc_verified_at: freshGuest.kyc_verified_at ? String(freshGuest.kyc_verified_at) : null,
      },
      loyalty: {
        tier: currentTier,
        total_stays: totalStays,
        total_nights: totalNights,
        lifetime_spend_npr: lifetimeSpend,
        ...nextTierTarget,
      },
      reservations,
      table_bookings: tableBookings,
    });
  });

  app.patch('/api/v1/guest-portal/preferences', rateLimit(20, 60_000), (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      reference: z.string().max(40).optional().default(''),
      phone: z.string().max(32).optional().default(''),
      new_phone: z.string().min(6).max(32).optional(),
      preferences: z.string().max(500),
      arriving_from: z.string().max(120).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid preferences update.' } });

    const guest = verifyGuestAccess(parsed.data.email, parsed.data.reference, parsed.data.phone);
    if (!guest) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Guest verification failed.' } });
    }

    db.prepare(`
      UPDATE guests
      SET preferences = ?,
          arriving_from = COALESCE(NULLIF(?, ''), arriving_from),
          phone = COALESCE(?, phone)
      WHERE id = ?
    `).run(
      parsed.data.preferences.trim(),
      parsed.data.arriving_from.trim(),
      parsed.data.new_phone ? parsed.data.new_phone.trim() : null,
      Number(guest.id)
    );
    res.json({ ok: true, preferences: parsed.data.preferences.trim() });
  });
}
