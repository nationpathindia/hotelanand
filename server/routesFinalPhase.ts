import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express } from 'express';
import { z } from 'zod';
import { recomputeGuestLoyaltyTier } from './bookingEngine.ts';
import { db } from './db.ts';
import { dispatchPaymentEmail, dispatchReservationEmailBundle } from './emailService.ts';
import { storeImageBase64, createKycSignedUrl, fetchKycObject, getSupabaseClient } from './mediaStorage.ts';
import { emitStaffNotification } from './notificationsService.ts';
import type { AuthHelpers } from './routesExtended.ts';
import { insertImmutableFolioEntry } from './routesVisualCmsAndHms.ts';
import { hasPermission } from './security.ts';

function maskGuestIdentity(guest: Record<string, unknown>): Record<string, unknown> {
  const masked = { ...guest };
  if (masked.id_number && typeof masked.id_number === 'string' && masked.id_number.length > 4) {
    const num = masked.id_number;
    masked.id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
  }
  return masked;
}

async function saveKycBase64Image(base64Data: string, prefix: string): Promise<string> {
  const stored = await storeImageBase64(base64Data, prefix, { folder: 'kyc', isPrivate: true });
  return stored.url;
}

export function checkEventVenueConflict(params: {
  venueId: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  excludeBookingId?: number;
}): { conflict: boolean; existing?: { id: number; event_title: string; start_time: string; end_time: string } } {
  const rows = db.prepare(`
    SELECT id, event_title, start_time, end_time
    FROM event_bookings
    WHERE venue_id = ?
      AND event_date = ?
      AND status != 'cancelled'
      ${params.excludeBookingId ? 'AND id != ?' : ''}
  `).all(
    ...(params.excludeBookingId
      ? [params.venueId, params.eventDate, params.excludeBookingId]
      : [params.venueId, params.eventDate])
  ) as { id: number; event_title: string; start_time: string; end_time: string }[];

  for (const r of rows) {
    if (params.startTime < r.end_time && params.endTime > r.start_time) {
      return { conflict: true, existing: r };
    }
  }
  return { conflict: false };
}

const DINING_TABLES = [
  { id: 'T1', label: 'Table 1 (Window)', seats: 2 },
  { id: 'T2', label: 'Table 2 (Window)', seats: 2 },
  { id: 'T3', label: 'Table 3 (Center)', seats: 4 },
  { id: 'T4', label: 'Table 4 (Center)', seats: 4 },
  { id: 'T5', label: 'Table 5 (Family)', seats: 6 },
  { id: 'T6', label: 'Table 6 (Family)', seats: 6 },
  { id: 'T7', label: 'Table 7 (Satvik Corner)', seats: 4 },
  { id: 'T8', label: 'Table 8 (Satvik Corner)', seats: 4 },
  { id: 'T9', label: 'Table 9 (Courtyard)', seats: 4 },
  { id: 'T10', label: 'Table 10 (Courtyard)', seats: 6 },
  { id: 'T11', label: 'Table 11 (Group)', seats: 8 },
  { id: 'T12', label: 'Table 12 (Private)', seats: 8 },
];

export function registerFinalPhaseRoutes(app: Express, helpers: AuthHelpers): void {
  const { requireAuth, requirePermission, logAudit } = helpers;

  // ==========================================
  // 1. LIVE GUEST AUTO-SEARCH, KYC & STAY HISTORY
  // ==========================================
  app.get('/api/v1/admin/guests/search', requireAuth, requirePermission('hms:read'), (req, res) => {
    const rawQ = String(req.query.q || '').trim();
    const vipFilter = String(req.query.vip || 'all');
    const like = `%${rawQ}%`;

    let sql = `
      SELECT g.*,
             COUNT(CASE WHEN r.status IN ('confirmed','checked_in','checked_out') THEN 1 END) as total_stays,
             COALESCE(SUM(CASE WHEN r.status IN ('confirmed','checked_in','checked_out') THEN r.total_npr ELSE 0 END), 0) as lifetime_spend_npr,
             (SELECT r2.room_type_id FROM reservations r2 WHERE r2.guest_id = g.id AND r2.status != 'cancelled' ORDER BY r2.id DESC LIMIT 1) as last_room_type,
             (SELECT rm.room_number FROM reservations r2 LEFT JOIN rooms rm ON rm.id = r2.assigned_room_id WHERE r2.guest_id = g.id AND r2.status != 'cancelled' ORDER BY r2.id DESC LIMIT 1) as last_room_number,
             (SELECT r2.check_in FROM reservations r2 WHERE r2.guest_id = g.id AND r2.status != 'cancelled' ORDER BY r2.id DESC LIMIT 1) as last_stay_date
      FROM guests g
      LEFT JOIN reservations r ON r.guest_id = g.id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (rawQ) {
      sql += ` AND (g.full_name LIKE ? OR g.phone LIKE ? OR g.email LIKE ? OR g.id_number LIKE ?)`;
      params.push(like, like, like, like);
    }
    if (vipFilter !== 'all' && ['standard', 'returning', 'vip', 'corporate'].includes(vipFilter)) {
      sql += ` AND g.vip_status = ?`;
      params.push(vipFilter);
    }
    sql += ` GROUP BY g.id ORDER BY total_stays DESC, g.id DESC LIMIT 25`;

    const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
    res.json({
      data: rows.map((g) => {
        const masked = { ...g };
        if (masked.id_number && typeof masked.id_number === 'string' && masked.id_number.length > 4) {
          const num = masked.id_number;
          masked.id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
        }
        return {
          ...masked,
          vip_manual_lock: Boolean(g.vip_manual_lock),
          has_kyc: Boolean(g.id_type && g.id_number),
        };
      }),
    });
  });

  app.get('/api/v1/admin/guests/:id/history', requireAuth, requirePermission('guests:read'), (req, res) => {
    const guestId = Number(req.params.id);
    const guest = db.prepare(`SELECT * FROM guests WHERE id = ?`).get(guestId) as Record<string, unknown> | undefined;
    if (!guest) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Guest not found.' } });

    const maskedGuest = { ...guest };
    if (maskedGuest.id_number && typeof maskedGuest.id_number === 'string' && maskedGuest.id_number.length > 4) {
      const num = maskedGuest.id_number;
      maskedGuest.id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
    }

    const stays = db.prepare(`
      SELECT r.*, rt.name_json as room_type_name_json, rm.room_number as assigned_room_number
      FROM reservations r
      JOIN room_types rt ON rt.id = r.room_type_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.guest_id = ?
      ORDER BY r.check_in DESC, r.id DESC
    `).all(guestId) as Record<string, unknown>[];

    const reviews = db.prepare(`
      SELECT * FROM guest_reviews
      WHERE LOWER(guest_email) = LOWER(?) OR guest_name = ?
      ORDER BY id DESC LIMIT 10
    `).all(String(guest.email), String(guest.full_name));

    const summary = db.prepare(`
      SELECT COUNT(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN 1 END) as total_stays,
             COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN total_npr ELSE 0 END), 0) as lifetime_spend_npr,
             COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN nights ELSE 0 END), 0) as total_nights
      FROM reservations WHERE guest_id = ?
    `).get(guestId);

    res.json({
      guest: { ...maskedGuest, vip_manual_lock: Boolean(guest.vip_manual_lock), has_kyc: Boolean(guest.id_type && guest.id_number) },
      summary,
      stays,
      reviews,
    });
  });

  const kycSchema = z.object({
    full_name: z.string().min(2).max(120).optional(),
    phone: z.string().min(5).max(32).optional(),
    country: z.string().min(2).max(80).optional(),
    id_type: z.enum(['citizenship', 'passport', 'national_id', 'driving_license', 'voter_id', '']).optional(),
    id_number: z.string().max(80).optional(),
    id_issuing_country: z.string().max(80).optional(),
    id_expiry: z.string().max(20).optional(),
    id_front_base64: z.string().optional(),
    id_back_base64: z.string().optional(),
    dob: z.string().max(20).optional(),
    address: z.string().max(300).optional(),
    company_name: z.string().max(120).optional(),
    company_vat_pan: z.string().max(40).optional(),
    purpose_of_visit: z.string().max(120).optional(),
    arriving_from: z.string().max(120).optional(),
    next_destination: z.string().max(120).optional(),
    preferences: z.string().max(500).optional(),
    notes: z.string().max(800).optional(),
    vip_status: z.enum(['standard', 'returning', 'vip', 'corporate']).optional(),
  });

  app.post('/api/v1/admin/guests/:id/kyc', requireAuth, requirePermission('frontdesk:write'), async (req, res) => {
    const guestId = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM guests WHERE id = ?`).get(guestId) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Guest not found.' } });

    const parsed = kycSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid KYC payload.' } });
    const d = parsed.data;

    try {
      const frontUrl = d.id_front_base64 ? await saveKycBase64Image(d.id_front_base64, `kyc-${guestId}-front`) : null;
      const backUrl = d.id_back_base64 ? await saveKycBase64Image(d.id_back_base64, `kyc-${guestId}-back`) : null;
      const verified = Boolean((d.id_type ?? existing.id_type) && (d.id_number ?? existing.id_number));

      db.prepare(`
        UPDATE guests SET
          full_name = COALESCE(?, full_name),
          phone = COALESCE(?, phone),
          country = COALESCE(?, country),
          id_type = COALESCE(?, id_type),
          id_number = COALESCE(?, id_number),
          id_issuing_country = COALESCE(?, id_issuing_country),
          id_expiry = COALESCE(?, id_expiry),
          id_front_image = COALESCE(?, id_front_image),
          id_back_image = COALESCE(?, id_back_image),
          dob = COALESCE(?, dob),
          address = COALESCE(?, address),
          company_name = COALESCE(?, company_name),
          company_vat_pan = COALESCE(?, company_vat_pan),
          purpose_of_visit = COALESCE(?, purpose_of_visit),
          arriving_from = COALESCE(?, arriving_from),
          next_destination = COALESCE(?, next_destination),
          preferences = COALESCE(?, preferences),
          notes = COALESCE(?, notes),
          vip_status = COALESCE(?, vip_status),
          vip_manual_lock = CASE WHEN ? IS NOT NULL THEN 1 ELSE vip_manual_lock END,
          kyc_verified_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE kyc_verified_at END,
          kyc_verified_by = CASE WHEN ? THEN ? ELSE kyc_verified_by END
        WHERE id = ?
      `).run(
        d.full_name ?? null,
        d.phone ?? null,
        d.country ?? null,
        d.id_type ?? null,
        d.id_number ?? null,
        d.id_issuing_country ?? null,
        d.id_expiry ?? null,
        frontUrl,
        backUrl,
        d.dob ?? null,
        d.address ?? null,
        d.company_name ?? null,
        d.company_vat_pan ?? null,
        d.purpose_of_visit ?? null,
        d.arriving_from ?? null,
        d.next_destination ?? null,
        d.preferences ?? null,
        d.notes ?? null,
        d.vip_status ?? null,
        d.vip_status ?? null,
        verified ? 1 : 0,
        verified ? 1 : 0,
        req.staff!.email,
        guestId
      );

      if (!d.vip_status) recomputeGuestLoyaltyTier(guestId);
      logAudit(req.staff, 'update_guest_kyc', 'guest', guestId, { id_type: d.id_type, verified });
      const updatedGuest = db.prepare(`SELECT * FROM guests WHERE id = ?`).get(guestId) as Record<string, unknown>;
      const maskedGuest = maskGuestIdentity(updatedGuest);
      res.json({ data: maskedGuest });
    } catch (err) {
      res.status(400).json({ error: { code: 'KYC_FAILED', message: err instanceof Error ? err.message : 'Unable to save KYC.' } });
    }
  });

  // ==========================================
  // KYC DOCUMENT SECURE RETRIEVAL (AUTHENTICATED)
  // ==========================================
  app.get('/api/v1/admin/guests/:id/kyc-image/:side', requireAuth, requirePermission('guests:read'), async (req, res) => {
    const guestId = Number(req.params.id);
    const side = String(req.params.side).toLowerCase();
    if (!['front', 'back'].includes(side)) {
      return res.status(400).json({ error: { code: 'INVALID_PARAM', message: 'Side must be "front" or "back".' } });
    }

    const guest = db.prepare(`SELECT id_front_image, id_back_image FROM guests WHERE id = ?`).get(guestId) as
      | { id_front_image: string; id_back_image: string }
      | undefined;

    if (!guest) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Guest not found.' } });
    }

    const objectKey = side === 'front' ? guest.id_front_image : guest.id_back_image;
    if (!objectKey) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'KYC image not found.' } });
    }

    const supabase = getSupabaseClient();
    if (supabase && objectKey.includes('supabase.co/storage/v1/object')) {
      try {
        const url = new URL(objectKey);
        const pathParts = url.pathname.split('/');
        const bucketIndex = pathParts.indexOf('guest-kyc');
        if (bucketIndex !== -1 && bucketIndex + 1 < pathParts.length) {
          const storageKey = pathParts.slice(bucketIndex + 1).join('/').split('?')[0];
          const signedUrl = await createKycSignedUrl(storageKey, 300);
          if (signedUrl) {
            return res.json({ signedUrl, expiresIn: 300 });
          }
        }
      } catch {
        // Fall through to proxy
      }
    }

    if (objectKey.startsWith('/api/v1/r2/') || (supabase === null && objectKey.startsWith('kyc/'))) {
      const cleanKey = objectKey.startsWith('/api/v1/r2/') ? objectKey.slice('/api/v1/r2/'.length) : objectKey;
      const obj = await fetchKycObject(cleanKey);
      if (!obj) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'KYC image not found in storage.' } });
      }
      res.setHeader('Content-Type', obj.contentType);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(200).send(obj.buffer);
    }

    return res.status(400).json({ error: { code: 'INVALID_STORAGE', message: 'KYC image storage not configured for secure retrieval.' } });
  });

  app.get('/api/v1/admin/guests/:id/kyc-preview/:side', requireAuth, requirePermission('guests:read'), async (req, res) => {
    const guestId = Number(req.params.id);
    const side = String(req.params.side).toLowerCase();
    if (!['front', 'back'].includes(side)) {
      return res.status(400).json({ error: { code: 'INVALID_PARAM', message: 'Side must be "front" or "back".' } });
    }

    const guest = db.prepare(`SELECT id_front_image, id_back_image FROM guests WHERE id = ?`).get(guestId) as
      | { id_front_image: string; id_back_image: string }
      | undefined;

    if (!guest) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Guest not found.' } });
    }

    const objectKey = side === 'front' ? guest.id_front_image : guest.id_back_image;
    if (!objectKey) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'KYC image not found.' } });
    }

    const supabase = getSupabaseClient();
    if (supabase && objectKey.includes('supabase.co/storage/v1/object')) {
      try {
        const url = new URL(objectKey);
        const pathParts = url.pathname.split('/');
        const bucketIndex = pathParts.indexOf('guest-kyc');
        if (bucketIndex !== -1 && bucketIndex + 1 < pathParts.length) {
          const storageKey = pathParts.slice(bucketIndex + 1).join('/').split('?')[0];
          const signedUrl = await createKycSignedUrl(storageKey, 300);
          if (signedUrl) {
            return res.json({ previewUrl: signedUrl, expiresIn: 300 });
          }
        }
      } catch {
        // Fall through
      }
    }

    if (objectKey.startsWith('/api/v1/r2/') || (supabase === null && objectKey.startsWith('kyc/'))) {
      const cleanKey = objectKey.startsWith('/api/v1/r2/') ? objectKey.slice('/api/v1/r2/'.length) : objectKey;
      const obj = await fetchKycObject(cleanKey);
      if (!obj) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'KYC image not found in storage.' } });
      }
      const base64 = obj.buffer.toString('base64');
      const dataUri = `data:${obj.contentType};base64,${base64}`;
      return res.json({ previewUrl: dataUri, expiresIn: 300 });
    }

    return res.status(400).json({ error: { code: 'INVALID_STORAGE', message: 'KYC image storage not configured for preview.' } });
  });

  // ==========================================
  // 2. CHECK-IN WITH KYC + OPTIONAL PAYMENT + AUTO LOYALTY
  // ==========================================
  app.post('/api/v1/admin/reservations/:id/check-in-kyc', requireAuth, requirePermission('frontdesk:write'), async (req, res) => {
    const resId = Number(req.params.id);
    const schema = kycSchema.extend({
      room_id: z.number().int().optional(),
      collect_payment_npr: z.number().min(0).optional().default(0),
      payment_method: z.enum(['cash', 'card', 'bank', 'online']).optional().default('cash'),
      payment_txn_ref: z.string().max(120).optional().default(''),
      internal_notes: z.string().max(600).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid check-in payload.' } });
    }
    const d = parsed.data;

    const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(resId) as Record<string, unknown> | undefined;
    if (!resRow) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

    const guestId = Number(resRow.guest_id);
    const guestRow = db.prepare(`SELECT * FROM guests WHERE id = ?`).get(guestId) as Record<string, unknown>;

    let frontUrl: string | null = null;
    let backUrl: string | null = null;
    try {
      if (d.id_front_base64) frontUrl = await saveKycBase64Image(d.id_front_base64, `kyc-${guestId}-front`);
      if (d.id_back_base64) backUrl = await saveKycBase64Image(d.id_back_base64, `kyc-${guestId}-back`);
    } catch (err) {
      return res.status(400).json({ error: { code: 'KYC_IMAGE_INVALID', message: err instanceof Error ? err.message : 'Invalid ID image.' } });
    }

    const tx = db.transaction(() => {
      const roomId = d.room_id || (resRow.assigned_room_id ? Number(resRow.assigned_room_id) : null);
      if (!roomId) throw new Error('Assign a physical room before completing check-in.');

      const targetRoom = db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(roomId) as Record<string, unknown> | undefined;
      if (!targetRoom) throw new Error('Assigned room not found.');
      if (targetRoom.is_blocked || ['out_of_service', 'maintenance'].includes(String(targetRoom.status))) {
        throw new Error(`Room ${targetRoom.room_number} is currently ${String(targetRoom.status).replace(/_/g, ' ')} or blocked.`);
      }
      if (['dirty', 'cleaning'].includes(String(targetRoom.status))) {
        throw new Error(`Room ${targetRoom.room_number} is currently ${targetRoom.status}. Mark Ready in Housekeeping or pick a clean room.`);
      }
      const occupiedOther = db.prepare(`
        SELECT reference FROM reservations WHERE id != ? AND assigned_room_id = ? AND status = 'checked_in' LIMIT 1
      `).get(resId, roomId) as { reference: string } | undefined;
      if (occupiedOther || (targetRoom.status === 'occupied' && Number(resRow.assigned_room_id) !== roomId)) {
        throw new Error(`Room ${targetRoom.room_number} is currently occupied${occupiedOther ? ` by ${occupiedOther.reference}` : ''}.`);
      }

      // Save Guest KYC
      const effectiveIdType = (d.id_type ?? String(guestRow.id_type || '')).trim();
      const effectiveIdNum = (d.id_number ?? String(guestRow.id_number || '')).trim();
      const verified = Boolean(effectiveIdType && effectiveIdNum);

      db.prepare(`
        UPDATE guests SET
          full_name = COALESCE(?, full_name),
          phone = COALESCE(?, phone),
          country = COALESCE(?, country),
          id_type = COALESCE(?, id_type),
          id_number = COALESCE(?, id_number),
          id_issuing_country = COALESCE(?, id_issuing_country),
          id_expiry = COALESCE(?, id_expiry),
          id_front_image = COALESCE(?, id_front_image),
          id_back_image = COALESCE(?, id_back_image),
          dob = COALESCE(?, dob),
          address = COALESCE(?, address),
          company_name = COALESCE(?, company_name),
          company_vat_pan = COALESCE(?, company_vat_pan),
          purpose_of_visit = COALESCE(?, purpose_of_visit),
          arriving_from = COALESCE(?, arriving_from),
          next_destination = COALESCE(?, next_destination),
          preferences = COALESCE(?, preferences),
          notes = COALESCE(?, notes),
          vip_status = COALESCE(?, vip_status),
          vip_manual_lock = CASE WHEN ? IS NOT NULL THEN 1 ELSE vip_manual_lock END,
          kyc_verified_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE kyc_verified_at END,
          kyc_verified_by = CASE WHEN ? THEN ? ELSE kyc_verified_by END
        WHERE id = ?
      `).run(
        d.full_name ?? null,
        d.phone ?? null,
        d.country ?? null,
        d.id_type ?? null,
        d.id_number ?? null,
        d.id_issuing_country ?? null,
        d.id_expiry ?? null,
        frontUrl,
        backUrl,
        d.dob ?? null,
        d.address ?? null,
        d.company_name ?? null,
        d.company_vat_pan ?? null,
        d.purpose_of_visit ?? null,
        d.arriving_from ?? null,
        d.next_destination ?? null,
        d.preferences ?? null,
        d.notes ?? null,
        d.vip_status ?? null,
        d.vip_status ?? null,
        verified ? 1 : 0,
        verified ? 1 : 0,
        req.staff!.email,
        guestId
      );

      // Optional payment collection at check-in
      let nextPaid = Number(resRow.paid_npr);
      const total = Number(resRow.total_npr);
      if (d.collect_payment_npr && d.collect_payment_npr > 0) {
        const inv = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        db.prepare(`
          INSERT INTO payments (reservation_id, invoice_number, amount_npr, payment_type, method, reference_note, recorded_by)
          VALUES (?, ?, ?, 'advance', ?, ?, ?)
        `).run(
          resId,
          inv,
          d.collect_payment_npr,
          d.payment_method,
          d.payment_txn_ref ? `Check-in collection · Ref ${d.payment_txn_ref}` : 'Collected at Check-In',
          req.staff!.email
        );
        nextPaid += d.collect_payment_npr;
        insertImmutableFolioEntry({
          reservationId: resId,
          entryType: 'payment',
          description: `Check-In Collection (${d.payment_method})${d.payment_txn_ref ? ` · ${d.payment_txn_ref}` : ''}`,
          amountNpr: d.collect_payment_npr,
          referenceId: inv,
          recordedBy: req.staff!.email,
        });
      }

      const nextPayStatus = nextPaid >= total ? 'paid' : nextPaid > 0 ? 'partial' : String(resRow.payment_status);

      db.prepare(`
        UPDATE reservations SET
          status = 'checked_in',
          assigned_room_id = ?,
          paid_npr = ?,
          payment_status = ?,
          internal_notes = COALESCE(?, internal_notes),
          checked_in_at = CURRENT_TIMESTAMP,
          checked_in_by = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(roomId, nextPaid, nextPayStatus, d.internal_notes ?? null, req.staff!.email, resId);

      db.prepare(`UPDATE rooms SET status = 'occupied', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(roomId);

      db.prepare(`
        INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
        VALUES (?, 'check_in_kyc', ?, 'checked_in', ?, ?)
      `).run(
        resId,
        String(resRow.status),
        `Checked into Rm ${targetRoom.room_number}${verified ? ` · KYC ${effectiveIdType.toUpperCase()} ${effectiveIdNum}` : ''}`,
        req.staff!.email
      );

      if (!d.vip_status) recomputeGuestLoyaltyTier(guestId);
      return { roomNumber: String(targetRoom.room_number) };
    });

    try {
      const out = tx.immediate();
      void dispatchReservationEmailBundle({ trigger: 'checked_in', reservationId: resId });
      emitStaffNotification({
        category: 'checkin',
        severity: 'info',
        title: `KYC Check-In Completed: Room ${out.roomNumber}`,
        message: `${String(d.full_name || guestRow.full_name)} (${String(resRow.reference)}) checked into Rm ${out.roomNumber} by ${req.staff!.full_name}`,
        targetModule: 'frontdesk',
        entityType: 'reservation',
        entityId: resId,
      });
      logAudit(req.staff, 'reservation_check_in_kyc', 'reservation', resId, { room: out.roomNumber, id_type: d.id_type });
      const updated = db.prepare(`
        SELECT r.*, g.full_name as guest_name, g.vip_status as guest_vip_status, g.id_type as guest_id_type, g.id_number as guest_id_number
        FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE r.id = ?
      `).get(resId) as Record<string, unknown>;
      const maskedUpdated = { ...updated };
      if (maskedUpdated.guest_id_number && typeof maskedUpdated.guest_id_number === 'string' && maskedUpdated.guest_id_number.length > 4) {
        const num = maskedUpdated.guest_id_number;
        maskedUpdated.guest_id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
      }
      res.json({ data: maskedUpdated });
    } catch (err) {
      res.status(400).json({ error: { code: 'CHECKIN_FAILED', message: err instanceof Error ? err.message : 'Check-in failed.' } });
    }
  });

  // ==========================================
  // 3. UNIFIED RESERVATION DETAIL & NEPAL QR VERIFICATION + SHIFT CLOSE
  // ==========================================
  app.get('/api/v1/admin/reservations/:id/detail', requireAuth, requirePermission('hms:read'), (req, res) => {
    const resId = Number(req.params.id);
    const reservation = db.prepare(`
      SELECT r.*, rt.name_json as room_type_name_json, rt.code as room_type_code,
             rm.room_number as assigned_room_number,
             g.id as guest_id, g.full_name as guest_name, g.email as guest_email, g.phone as guest_phone, g.country as guest_country,
             g.vip_status as guest_vip_status, g.preferences as guest_preferences, g.notes as guest_notes,
             g.id_type as guest_id_type, g.id_number as guest_id_number, g.id_issuing_country as guest_id_issuing_country,
             g.id_expiry as guest_id_expiry, g.id_front_image as guest_id_front_image, g.id_back_image as guest_id_back_image,
             g.dob as guest_dob, g.address as guest_address, g.company_name as guest_company_name, g.company_vat_pan as guest_company_vat_pan,
             g.purpose_of_visit as guest_purpose_of_visit, g.arriving_from as guest_arriving_from, g.next_destination as guest_next_destination,
             g.kyc_verified_at as guest_kyc_verified_at,
             (SELECT COUNT(*) FROM reservations r2 WHERE r2.guest_id = g.id AND r2.status IN ('confirmed','checked_in','checked_out')) as guest_total_stays
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      JOIN room_types rt ON rt.id = r.room_type_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.id = ?
    `).get(resId) as Record<string, unknown> | undefined;
    if (!reservation) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

    const maskedReservation = { ...reservation };
    if (maskedReservation.guest_id_number && typeof maskedReservation.guest_id_number === 'string' && maskedReservation.guest_id_number.length > 4) {
      const num = maskedReservation.guest_id_number;
      maskedReservation.guest_id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
    }

    const history = db.prepare(`SELECT * FROM reservation_history WHERE reservation_id = ? ORDER BY id DESC`).all(resId);
    const payments = db.prepare(`SELECT * FROM payments WHERE reservation_id = ? ORDER BY id DESC`).all(resId);
    const folioEntries = db.prepare(`SELECT * FROM folio_entries WHERE reservation_id = ? ORDER BY id ASC`).all(resId);
    const availableRooms = db.prepare(`
      SELECT r.*, rt.name_json as room_type_name_json
      FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id
      WHERE r.is_blocked = 0 AND r.status NOT IN ('out_of_service', 'maintenance')
      ORDER BY CASE WHEN r.room_type_id = ? THEN 0 ELSE 1 END, r.room_number ASC
    `).all(String(reservation.room_type_id));

    res.json({ reservation: maskedReservation, history, payments, folio_entries: folioEntries, available_rooms: availableRooms });
  });

  app.get('/api/v1/admin/finance/qr-pending', requireAuth, requirePermission('finance:read'), (_req, res) => {
    const pending = db.prepare(`
      SELECT r.id, r.reference, r.check_in, r.check_out, r.total_npr, r.paid_npr, r.payment_status,
             r.payment_method, r.payment_txn_ref, r.special_requests, r.qr_verified_at, r.created_at,
             g.full_name as guest_name, g.phone as guest_phone, g.email as guest_email
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      WHERE r.status NOT IN ('cancelled', 'no_show')
        AND r.qr_verified_at IS NULL
        AND (r.payment_method = 'online' OR r.payment_txn_ref != '' OR r.special_requests LIKE '%Payment Txn Ref%')
        AND r.paid_npr < r.total_npr
      ORDER BY r.id DESC
    `).all();
    res.json({ data: pending });
  });

  app.post('/api/v1/admin/reservations/:id/verify-qr-payment', requireAuth, requirePermission('finance:write'), (req, res) => {
    const resId = Number(req.params.id);
    const schema = z.object({
      amount_npr: z.number().positive(),
      txn_ref: z.string().min(2).max(120),
      provider: z.enum(['esewa', 'khalti', 'fonepay', 'online']).default('fonepay'),
      note: z.string().max(240).default('Verified via Nepal QR Merchant Portal'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide valid NPR amount and QR transaction reference.' } });

    const tx = db.transaction(() => {
      const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(resId) as Record<string, unknown> | undefined;
      if (!resRow) throw new Error('Reservation not found.');

      const inv = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      db.prepare(`
        INSERT INTO payments (reservation_id, invoice_number, amount_npr, payment_type, method, reference_note, recorded_by)
        VALUES (?, ?, ?, 'payment', 'online', ?, ?)
      `).run(resId, inv, parsed.data.amount_npr, `${parsed.data.provider.toUpperCase()} QR Ref: ${parsed.data.txn_ref} · ${parsed.data.note}`, req.staff!.email);

      const nextPaid = Number(resRow.paid_npr) + parsed.data.amount_npr;
      const total = Number(resRow.total_npr);
      const nextStatus = nextPaid >= total ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid';

      db.prepare(`
        UPDATE reservations
        SET paid_npr = ?, payment_status = ?, payment_txn_ref = ?, qr_verified_at = CURRENT_TIMESTAMP, qr_verified_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(nextPaid, nextStatus, parsed.data.txn_ref.trim(), req.staff!.email, resId);

      insertImmutableFolioEntry({
        reservationId: resId,
        entryType: 'payment',
        description: `Verified Nepal QR (${parsed.data.provider.toUpperCase()}) Ref: ${parsed.data.txn_ref}`,
        amountNpr: parsed.data.amount_npr,
        referenceId: inv,
        recordedBy: req.staff!.email,
      });

      db.prepare(`
        INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
        VALUES (?, 'verify_qr_payment', ?, ?, ?, ?)
      `).run(resId, String(resRow.status), String(resRow.status), `Verified ${parsed.data.provider} QR NPR ${parsed.data.amount_npr} (${parsed.data.txn_ref})`, req.staff!.email);

      return inv;
    });

    try {
      const invoice = tx.immediate();
      void dispatchPaymentEmail({
        reservationId: resId,
        invoiceNumber: invoice,
        amountNpr: parsed.data.amount_npr,
        paymentType: 'payment',
        method: 'online',
      });
      emitStaffNotification({
        category: 'payment',
        severity: 'info',
        title: `Nepal QR Verified: ${invoice}`,
        message: `NPR ${parsed.data.amount_npr.toLocaleString()} (${parsed.data.provider.toUpperCase()} Ref: ${parsed.data.txn_ref})`,
        targetModule: 'finance',
        entityType: 'payment',
        entityId: invoice,
      });
      logAudit(req.staff, 'verify_nepal_qr_payment', 'reservation', resId, { ...parsed.data, invoice });
      res.json({ ok: true, invoice_number: invoice });
    } catch (err) {
      res.status(400).json({ error: { code: 'QR_VERIFY_FAILED', message: err instanceof Error ? err.message : 'Unable to verify QR payment.' } });
    }
  });

  app.get('/api/v1/admin/finance/shift-summary', requireAuth, requirePermission('finance:read'), (req, res) => {
    const targetDate = String(req.query.date || new Date().toISOString().slice(0, 10));

    const roomPaymentsByMethod = db.prepare(`
      SELECT method,
             COUNT(*) as tx_count,
             COALESCE(SUM(CASE WHEN payment_type = 'refund' THEN 0 ELSE amount_npr END), 0) as collected_npr,
             COALESCE(SUM(CASE WHEN payment_type = 'refund' THEN amount_npr ELSE 0 END), 0) as refunded_npr
      FROM payments
      WHERE DATE(created_at) = ?
      GROUP BY method
    `).all(targetDate) as { method: string; tx_count: number; collected_npr: number; refunded_npr: number }[];

    const restaurantDirect = db.prepare(`
      SELECT payment_method as method, COUNT(*) as orders_count, COALESCE(SUM(total_npr), 0) as total_npr
      FROM restaurant_orders
      WHERE payment_status = 'paid' AND DATE(COALESCE(settled_at, created_at)) = ?
      GROUP BY payment_method
    `).all(targetDate) as { method: string; orders_count: number; total_npr: number }[];

    const restaurantFolio = db.prepare(`
      SELECT COUNT(*) as orders_count, COALESCE(SUM(total_npr), 0) as total_npr
      FROM restaurant_orders
      WHERE charge_to_room = 1 AND status != 'cancelled' AND DATE(created_at) = ?
    `).get(targetDate) as { orders_count: number; total_npr: number };

    const eventPayments = db.prepare(`
      SELECT method, COUNT(*) as tx_count, COALESCE(SUM(amount_npr), 0) as total_npr
      FROM event_payments
      WHERE DATE(created_at) = ?
      GROUP BY method
    `).all(targetDate) as { method: string; tx_count: number; total_npr: number }[];

    const cashDrawerTotal =
      (roomPaymentsByMethod.find((r) => r.method === 'cash')?.collected_npr || 0) -
      (roomPaymentsByMethod.find((r) => r.method === 'cash')?.refunded_npr || 0) +
      (restaurantDirect.find((r) => r.method === 'cash')?.total_npr || 0) +
      (eventPayments.find((r) => r.method === 'cash')?.total_npr || 0);

    const qrDigitalTotal =
      (roomPaymentsByMethod.find((r) => r.method === 'online')?.collected_npr || 0) +
      (restaurantDirect.find((r) => r.method === 'nepal_qr')?.total_npr || 0) +
      (eventPayments.find((r) => r.method === 'nepal_qr')?.total_npr || 0);

    const cardBankTotal =
      (roomPaymentsByMethod.filter((r) => r.method === 'card' || r.method === 'bank').reduce((s, r) => s + r.collected_npr, 0)) +
      (restaurantDirect.filter((r) => r.method === 'card').reduce((s, r) => s + r.total_npr, 0)) +
      (eventPayments.filter((r) => r.method === 'card' || r.method === 'bank').reduce((s, r) => s + r.total_npr, 0));

    res.json({
      date: targetDate,
      cash_drawer_npr: cashDrawerTotal,
      qr_digital_npr: qrDigitalTotal,
      card_bank_npr: cardBankTotal,
      grand_collected_npr: cashDrawerTotal + qrDigitalTotal + cardBankTotal,
      room_payments: roomPaymentsByMethod,
      restaurant_direct: restaurantDirect,
      restaurant_room_folio: restaurantFolio,
      event_payments: eventPayments,
    });
  });

  // ==========================================
  // 4. PARIKAR RESTAURANT FULL POS & MENU EDITOR
  // ==========================================
  app.get('/api/v1/admin/restaurant/pos-state', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const activeOrders = db.prepare(`
      SELECT * FROM restaurant_orders
      WHERE status != 'cancelled' AND (payment_status = 'open' OR DATE(created_at) = ?)
      ORDER BY id DESC
    `).all(today) as Record<string, unknown>[];

    const tables = DINING_TABLES.map((t) => {
      const openTab = activeOrders.find(
        (o) => String(o.table_number).toUpperCase() === t.id && String(o.payment_status) === 'open'
      );
      return {
        ...t,
        occupied: Boolean(openTab),
        active_order: openTab
          ? { ...openTab, charge_to_room: Boolean(openTab.charge_to_room) }
          : null,
      };
    });

    const summary = db.prepare(`
      SELECT COUNT(*) as total_orders,
             COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_npr ELSE 0 END), 0) as direct_settled_npr,
             COALESCE(SUM(CASE WHEN charge_to_room = 1 THEN total_npr ELSE 0 END), 0) as room_posted_npr,
             COALESCE(SUM(CASE WHEN payment_status = 'open' THEN total_npr ELSE 0 END), 0) as open_tabs_npr
      FROM restaurant_orders
      WHERE status != 'cancelled' AND DATE(created_at) = ?
    `).get(today);

    res.json({
      tables,
      orders: activeOrders.map((o) => ({ ...o, charge_to_room: Boolean(o.charge_to_room) })),
      today_summary: summary,
    });
  });

  app.post('/api/v1/admin/restaurant/orders/:id/add-items', requireAuth, requirePermission('hms:read'), (req, res) => {
    if (!hasPermission(req.staff!.role, 'restaurant:order') && !hasPermission(req.staff!.role, 'restaurant:write')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' cannot add items to orders.` } });
    }
    const orderId = Number(req.params.id);
    const schema = z.object({
      items: z.array(z.object({
        menu_item_id: z.number().int().optional(),
        name: z.string().min(1),
        qty: z.number().int().min(1),
        price_npr: z.number().min(0),
        note: z.string().max(160).optional(),
        no_onion_garlic: z.boolean().optional(),
      })).min(1),
      kitchen_notes: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Add at least 1 dish.' } });

    const existing = db.prepare(`SELECT * FROM restaurant_orders WHERE id = ?`).get(orderId) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Order not found.' } });
    if (String(existing.payment_status) === 'paid') {
      return res.status(400).json({ error: { code: 'ALREADY_SETTLED', message: 'Cannot add items to a settled bill.' } });
    }

    const oldItems = JSON.parse(String(existing.items_json || '[]')) as { name: string; qty: number; price_npr: number; note?: string; no_onion_garlic?: boolean }[];
    const mergedItems = [...oldItems, ...parsed.data.items];
    const addedSubtotal = Math.round(parsed.data.items.reduce((s, it) => s + it.qty * it.price_npr, 0));
    const newSubtotal = Math.round(mergedItems.reduce((s, it) => s + it.qty * it.price_npr, 0));
    const newTotal = newSubtotal + Number(existing.service_charge_npr || 0) + Number(existing.tax_npr || 0);
    const nextNotes = [String(existing.kitchen_notes || ''), parsed.data.kitchen_notes || ''].filter(Boolean).join(' · ');

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE restaurant_orders
        SET items_json = ?, subtotal_npr = ?, total_npr = ?, kitchen_notes = ?, status = 'received'
        WHERE id = ?
      `).run(JSON.stringify(mergedItems), newSubtotal, newTotal, nextNotes, orderId);

      if (Boolean(existing.charge_to_room) && existing.reservation_id && addedSubtotal > 0) {
        const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(existing.reservation_id) as Record<string, unknown> | undefined;
        if (resRow) {
          const nextExtras = Number(resRow.extras_npr) + addedSubtotal;
          const nextResTotal = Number(resRow.total_npr) + addedSubtotal;
          const paid = Number(resRow.paid_npr);
          const payStatus = paid >= nextResTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
            nextExtras, nextResTotal, payStatus, existing.reservation_id
          );
          insertImmutableFolioEntry({
            reservationId: Number(existing.reservation_id),
            entryType: 'restaurant',
            description: `Parikar Add-on Ord #${orderId} (${parsed.data.items.map((x) => `${x.qty}x ${x.name}`).join(', ')})`,
            amountNpr: addedSubtotal,
            referenceId: `ORD-${orderId}-ADD`,
            recordedBy: req.staff!.email,
          });
        }
      }
    });

    tx.immediate();
    logAudit(req.staff, 'restaurant_add_items', 'restaurant_order', orderId, { addedSubtotal });
    res.json({ ok: true, total_npr: newTotal });
  });

  app.post('/api/v1/admin/restaurant/orders/:id/settle', requireAuth, requirePermission('restaurant:write'), (req, res) => {
    const orderId = Number(req.params.id);
    const schema = z.object({
      payment_method: z.enum(['cash', 'card', 'nepal_qr', 'room_folio']),
      reservation_id: z.number().int().nullable().optional(),
      payment_txn_ref: z.string().max(120).optional().default(''),
      apply_vat_13: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid settlement payload.' } });

    const existing = db.prepare(`SELECT * FROM restaurant_orders WHERE id = ?`).get(orderId) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Order not found.' } });

    const items = JSON.parse(String(existing.items_json || '[]')) as { name: string; qty: number; price_npr: number }[];
    const subtotal = Math.round(items.reduce((s, it) => s + it.qty * it.price_npr, 0));
    const vat = parsed.data.apply_vat_13 ? Math.round(subtotal * 0.13) : 0;
    const finalTotal = subtotal + vat;
    const billNumber = String(existing.bill_number || '') || `PAR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(orderId).padStart(4, '0')}`;

    const tx = db.transaction(() => {
      if (parsed.data.payment_method === 'room_folio') {
        const resId = parsed.data.reservation_id || (existing.reservation_id ? Number(existing.reservation_id) : null);
        if (!resId) throw new Error('Select a checked-in guest reservation to post to Room Folio.');
        const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(resId) as Record<string, unknown> | undefined;
        if (!resRow) throw new Error('Reservation not found.');

        if (!existing.charge_to_room) {
          const nextExtras = Number(resRow.extras_npr) + finalTotal;
          const nextResTotal = Number(resRow.total_npr) + finalTotal;
          const paid = Number(resRow.paid_npr);
          const payStatus = paid >= nextResTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
            nextExtras, nextResTotal, payStatus, resId
          );
          insertImmutableFolioEntry({
            reservationId: resId,
            entryType: 'restaurant',
            description: `Parikar Dining Bill ${billNumber} (${items.map((x) => `${x.qty}x ${x.name}`).join(', ')})`,
            amountNpr: finalTotal,
            referenceId: billNumber,
            recordedBy: req.staff!.email,
          });
        }
        db.prepare(`
          UPDATE restaurant_orders
          SET reservation_id = ?, subtotal_npr = ?, tax_npr = ?, total_npr = ?,
              charge_to_room = 1, payment_status = 'billed_to_room', payment_method = 'room_folio',
              bill_number = ?, status = 'served', settled_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(resId, subtotal, vat, finalTotal, billNumber, orderId);
      } else {
        db.prepare(`
          UPDATE restaurant_orders
          SET subtotal_npr = ?, tax_npr = ?, total_npr = ?,
              payment_status = 'paid', payment_method = ?, payment_txn_ref = ?,
              bill_number = ?, status = 'served', settled_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(subtotal, vat, finalTotal, parsed.data.payment_method, parsed.data.payment_txn_ref.trim(), billNumber, orderId);
      }
    });

    try {
      tx.immediate();
      emitStaffNotification({
        category: 'restaurant',
        severity: 'info',
        title: `Parikar Order Settled: ${billNumber}`,
        message: `NPR ${finalTotal.toLocaleString()} via ${parsed.data.payment_method.replace(/_/g, ' ')}`,
        targetModule: 'restaurant',
        entityType: 'restaurant_order',
        entityId: orderId,
      });
      logAudit(req.staff, 'settle_restaurant_order', 'restaurant_order', orderId, { method: parsed.data.payment_method, billNumber, finalTotal });
      res.json({ ok: true, bill_number: billNumber, total_npr: finalTotal });
    } catch (err) {
      res.status(400).json({ error: { code: 'SETTLE_FAILED', message: err instanceof Error ? err.message : 'Settlement failed.' } });
    }
  });

  app.post('/api/v1/admin/restaurant/orders/:id/kot', requireAuth, requirePermission('hms:read'), (req, res) => {
    if (
      !hasPermission(req.staff!.role, 'restaurant:order') &&
      !hasPermission(req.staff!.role, 'restaurant:write') &&
      !hasPermission(req.staff!.role, 'kitchen:write')
    ) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' cannot print KOTs.` } });
    }
    const id = Number(req.params.id);
    db.prepare(`UPDATE restaurant_orders SET kot_printed_count = kot_printed_count + 1 WHERE id = ?`).run(id);
    logAudit(req.staff, 'print_kot', 'restaurant_order', id);
    res.json({ ok: true });
  });

  app.patch('/api/v1/admin/restaurant/menu/:id/full', requireAuth, requirePermission('restaurant:write'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM restaurant_menu_items WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Menu item not found.' } });

    const schema = z.object({
      category: z.string().min(2).max(80).optional(),
      name_en: z.string().min(1).max(120).optional(),
      name_ne: z.string().max(120).optional(),
      name_hi: z.string().max(120).optional(),
      description_en: z.string().max(400).optional(),
      price_npr: z.number().min(10).optional(),
      no_onion_garlic: z.boolean().optional(),
      timing: z.string().max(80).optional(),
      image_url: z.string().max(400).optional(),
      available: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid menu item update.' } });
    const d = parsed.data;

    const oldName = JSON.parse(String(existing.name_json || '{}')) as Record<string, string>;
    const nextName = {
      en: d.name_en ?? oldName.en ?? '',
      ne: d.name_ne ?? oldName.ne ?? d.name_en ?? '',
      hi: d.name_hi ?? oldName.hi ?? d.name_en ?? '',
    };
    const oldDesc = JSON.parse(String(existing.description_json || '{}')) as Record<string, string>;
    const nextDesc = d.description_en !== undefined
      ? { en: d.description_en, ne: d.description_en, hi: d.description_en }
      : oldDesc;

    db.prepare(`
      UPDATE restaurant_menu_items SET
        category = COALESCE(?, category),
        name_json = ?,
        description_json = ?,
        price_npr = COALESCE(?, price_npr),
        no_onion_garlic = COALESCE(?, no_onion_garlic),
        timing = COALESCE(?, timing),
        image_url = COALESCE(?, image_url),
        available = COALESCE(?, available)
      WHERE id = ?
    `).run(
      d.category ?? null,
      JSON.stringify(nextName),
      JSON.stringify(nextDesc),
      d.price_npr ?? null,
      d.no_onion_garlic !== undefined ? (d.no_onion_garlic ? 1 : 0) : null,
      d.timing ?? null,
      d.image_url?.trim() || null,
      d.available !== undefined ? (d.available ? 1 : 0) : null,
      id
    );
    res.json({ ok: true });
  });

  app.delete('/api/v1/admin/restaurant/menu/:id', requireAuth, requirePermission('restaurant:write'), (req, res) => {
    db.prepare(`DELETE FROM restaurant_menu_items WHERE id = ?`).run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ==========================================
  // 5. BANQUET BEO, EVENT PAYMENTS & FULL EDIT WITH CONFLICT GUARD
  // ==========================================
  app.get('/api/v1/admin/events/bookings/:id/beo', requireAuth, requirePermission('hms:read'), (req, res) => {
    const id = Number(req.params.id);
    const booking = db.prepare(`
      SELECT e.*, v.name_json as venue_name_json, v.venue_type, v.equipment_json as venue_equipment_json
      FROM event_bookings e
      JOIN banquet_venues v ON v.id = e.venue_id
      WHERE e.id = ?
    `).get(id) as Record<string, unknown> | undefined;
    if (!booking) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Event booking not found.' } });

    const payments = db.prepare(`SELECT * FROM event_payments WHERE event_booking_id = ? ORDER BY id ASC`).all(id);
    res.json({
      booking: {
        ...booking,
        venue_name: (JSON.parse(String(booking.venue_name_json || '{}')) as { en?: string }).en || String(booking.venue_id),
        charge_to_folio: Boolean(booking.charge_to_folio),
      },
      payments,
    });
  });

  app.post('/api/v1/admin/events/bookings/:id/payments', requireAuth, requirePermission('events:write'), (req, res) => {
    const eventId = Number(req.params.id);
    const schema = z.object({
      amount_npr: z.number().positive(),
      method: z.enum(['cash', 'card', 'bank', 'nepal_qr']),
      reference_note: z.string().max(240).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid payment amount required.' } });

    const evt = db.prepare(`SELECT * FROM event_bookings WHERE id = ?`).get(eventId) as Record<string, unknown> | undefined;
    if (!evt) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Event booking not found.' } });

    const receipt = `EVT-RCPT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const nextPaid = Number(evt.advance_paid_npr || 0) + parsed.data.amount_npr;
    const total = Number(evt.total_npr || 0);
    const payStatus = nextPaid >= total ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid';

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO event_payments (event_booking_id, amount_npr, method, reference_note, receipt_number, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(eventId, parsed.data.amount_npr, parsed.data.method, parsed.data.reference_note, receipt, req.staff!.email);

      db.prepare(`
        UPDATE event_bookings
        SET advance_paid_npr = ?, payment_status = ?, payment_method = ?, payment_txn_ref = COALESCE(NULLIF(?, ''), payment_txn_ref)
        WHERE id = ?
      `).run(nextPaid, payStatus, parsed.data.method, parsed.data.reference_note, eventId);
    });
    tx.immediate();
    logAudit(req.staff, 'record_event_payment', 'event_booking', eventId, { amount_npr: parsed.data.amount_npr, receipt });
    res.status(201).json({ receipt_number: receipt, advance_paid_npr: nextPaid, payment_status: payStatus });
  });

  app.patch('/api/v1/admin/events/bookings/:id/full', requireAuth, requirePermission('events:write'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM event_bookings WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Event booking not found.' } });

    const schema = z.object({
      venue_id: z.string().min(1).optional(),
      event_title: z.string().min(2).max(160).optional(),
      event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      start_time: z.string().max(10).optional(),
      end_time: z.string().max(10).optional(),
      guest_count: z.number().int().min(1).optional(),
      seating_style: z.enum(['theater', 'banquet', 'boardroom', 'u_shape', 'classroom', 'reception']).optional(),
      catering_package_name: z.string().max(120).optional(),
      per_plate_npr: z.number().min(0).optional(),
      hall_charge_npr: z.number().min(0).optional(),
      equipment_requested: z.string().max(300).optional(),
      menu_notes: z.string().max(500).optional(),
      total_npr: z.number().min(0).optional(),
      status: z.enum(['tentative', 'confirmed', 'in_progress', 'completed', 'cancelled']).optional(),
      notes: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid event update.' } });
    const d = parsed.data;

    const venueId = d.venue_id ?? String(existing.venue_id);
    const eventDate = d.event_date ?? String(existing.event_date);
    const startTime = d.start_time ?? String(existing.start_time);
    const endTime = d.end_time ?? String(existing.end_time);
    const nextStatus = d.status ?? String(existing.status);

    if (nextStatus !== 'cancelled') {
      if (startTime >= endTime) {
        return res.status(400).json({ error: { code: 'INVALID_TIME', message: 'Event end time must be after start time.' } });
      }
      const overlap = checkEventVenueConflict({ venueId, eventDate, startTime, endTime, excludeBookingId: id });
      if (overlap.conflict && overlap.existing) {
        return res.status(409).json({
          error: {
            code: 'EVENT_CONFLICT',
            message: `Venue already booked on ${eventDate} (${overlap.existing.start_time}–${overlap.existing.end_time}: ${overlap.existing.event_title}).`,
          },
        });
      }
    }

    const nextTotal = d.total_npr ?? Number(existing.total_npr);
    const paid = Number(existing.advance_paid_npr || 0);
    const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

    db.prepare(`
      UPDATE event_bookings SET
        venue_id = ?,
        event_title = COALESCE(?, event_title),
        event_date = ?,
        start_time = ?,
        end_time = ?,
        guest_count = COALESCE(?, guest_count),
        seating_style = COALESCE(?, seating_style),
        catering_package_name = COALESCE(?, catering_package_name),
        per_plate_npr = COALESCE(?, per_plate_npr),
        hall_charge_npr = COALESCE(?, hall_charge_npr),
        equipment_requested = COALESCE(?, equipment_requested),
        menu_notes = COALESCE(?, menu_notes),
        total_npr = ?,
        payment_status = ?,
        status = ?,
        notes = COALESCE(?, notes)
      WHERE id = ?
    `).run(
      venueId,
      d.event_title ?? null,
      eventDate,
      startTime,
      endTime,
      d.guest_count ?? null,
      d.seating_style ?? null,
      d.catering_package_name ?? null,
      d.per_plate_npr ?? null,
      d.hall_charge_npr ?? null,
      d.equipment_requested ?? null,
      d.menu_notes ?? null,
      nextTotal,
      payStatus,
      nextStatus,
      d.notes ?? null,
      id
    );
    logAudit(req.staff, 'update_event_booking_full', 'event_booking', id);
    res.json({ ok: true });
  });
}
