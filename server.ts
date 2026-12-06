import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { db, initDatabase } from './server/db.ts';
import {
  BookingError,
  computePricingBreakdown,
  createBookingAtomic,
  getAvailableRoomIdsForType,
  getRoomGalleryUrls,
  mapRatePlanRow,
  mapRoomTypeRow,
  recomputeGuestLoyaltyTier,
  searchAvailability,
  validateDates,
} from './server/bookingEngine.ts';
import { registerFinalPhaseRoutes } from './server/routesFinalPhase.ts';
import { fetchR2Object, getMediaStorageStatus } from './server/mediaStorage.ts';
import { emitStaffNotification } from './server/notificationsService.ts';
import { injectSeoIntoHtml } from './server/seoService.ts';
import { registerTouchAndPortalRoutes } from './server/routesTouchAndPortal.ts';
import { registerWifiRoutes } from './server/routesWifi.ts';
import { registerFullOpsRoutes } from './server/routesFullOps.ts';
import { revokeReservationVouchersOnCheckout } from './server/wifiService.ts';
import {
  configureProviderCredentials,
  runCanonicalReconciliation,
  testProviderConnection,
  verifyWebhookSignature,
} from './server/integrations.ts';
import { buildOpenApiSpec, buildRobotsTxt, buildSitemapXml } from './server/openapi.ts';
import { registerExtendedRoutes } from './server/routesExtended.ts';
import { insertImmutableFolioEntry, registerVisualCmsAndHmsRoutes } from './server/routesVisualCmsAndHms.ts';
import {
  autoRouteQrServiceRequest,
  enqueuePostCheckoutReviewInviteForReservation,
  startAutomationScheduler,
} from './server/automationEngine.ts';
import { registerReviewsAndAutomationRoutes } from './server/routesReviewsAndAutomation.ts';
import {
  buildSyncedRoomsPayload,
  normalizeChecklist,
  registerInventoryAndMobileOpsRoutes,
} from './server/routesInventoryAndMobileOps.ts';
import {
  dispatchInquiryEmails,
  dispatchPaymentEmail,
  dispatchReservationEmailBundle,
  getEmailSystemStatus,
} from './server/emailService.ts';
import { sanitizeCmsContentObject } from './server/sanitize.ts';
import {
  generateToken,
  getRolePermissions,
  hashPassword,
  hashToken,
  hasPermission,
  rateLimit,
  verifyPassword,
  type Permission,
} from './server/security.ts';
import type { LanguageCode, StaffRole } from './src/types/hospitality.ts';

initDatabase();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '16mb' }));
const uploadsDir = path.resolve(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));

interface AuthStaff {
  id: number;
  full_name: string;
  email: string;
  role: StaffRole;
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthStaff;
    }
  }
}

function getStaffFromRequest(req: express.Request): AuthStaff | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const tokenHash = hashToken(token);
  const session = db.prepare(`
    SELECT s.id, u.id as staff_id, u.full_name, u.email, u.role, u.active, s.expires_at
    FROM staff_sessions s
    JOIN staff_users u ON u.id = s.staff_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as {
    staff_id: number;
    full_name: string;
    email: string;
    role: StaffRole;
    active: number;
    expires_at: string;
  } | undefined;

  if (!session || !session.active) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare(`DELETE FROM staff_sessions WHERE token_hash = ?`).run(tokenHash);
    return null;
  }
  return {
    id: session.staff_id,
    full_name: session.full_name,
    email: session.email,
    role: session.role,
  };
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const staff = getStaffFromRequest(req);
  if (!staff) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Staff sign-in required.' } });
  }
  req.staff = staff;
  return next();
}

function requirePermission(perm: Permission) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.staff) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Staff sign-in required.' } });
    }
    if (!hasPermission(req.staff.role, perm)) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: `Role '${req.staff.role}' lacks permission '${perm}'.` },
      });
    }
    return next();
  };
}

function logAudit(staff: AuthStaff | undefined, action: string, entityType: string, entityId: string | number, details: Record<string, unknown> = {}) {
  db.prepare(`
    INSERT INTO audit_logs (actor_id, actor_email, actor_role, action, entity_type, entity_id, details_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    staff?.id ?? null,
    staff?.email || 'system',
    staff?.role || 'system',
    action,
    entityType,
    String(entityId),
    JSON.stringify(details)
  );
}

// ==========================================
// SEO & API DOCS ROUTES
// ==========================================
app.get('/sitemap.xml', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.type('application/xml').send(buildSitemapXml(baseUrl));
});

app.get('/robots.txt', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(buildRobotsTxt(baseUrl));
});

app.get('/api/v1/openapi.json', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.json(buildOpenApiSpec(baseUrl));
});

app.get('/api/v1/google-hotels/feed.xml', (req, res) => {
  const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const hotel = db.prepare(`SELECT * FROM hotel_settings WHERE id = 1`).get() as Record<string, unknown>;
  const roomRows = db.prepare(`SELECT id, code, name_json, base_rate_npr, max_occupancy FROM room_types ORDER BY sort_order ASC`).all() as {
    id: string;
    code: string;
    name_json: string;
    base_rate_npr: number;
    max_occupancy: number;
  }[];
  const xmlEsc = (val: unknown) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const roomsXml = roomRows
    .map((r) => {
      const nm = JSON.parse(r.name_json || '{}') as { en?: string };
      return `      <room_type id="${xmlEsc(r.id)}">
        <name>${xmlEsc(nm.en || r.id)}</name>
        <base_rate currency="NPR">${Number(r.base_rate_npr || 0).toFixed(2)}</base_rate>
        <max_occupancy>${Number(r.max_occupancy || 2)}</max_occupancy>
        <booking_url>${xmlEsc(`${baseUrl}/booking?source=google_hotels&room=${encodeURIComponent(r.id)}`)}</booking_url>
      </room_type>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<listings xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <language>en</language>
  <listing>
    <id>hotel-ananda-pashupati</id>
    <name>${xmlEsc(hotel?.name || 'Hotel Ananda Pashupati')}</name>
    <address format="simple">
      <component name="addr1">${xmlEsc(hotel?.address || 'Tilganga-08, Pashupatinath Area')}</component>
      <component name="city">${xmlEsc(hotel?.city || 'Kathmandu')}</component>
      <component name="province">Bagmati</component>
      <component name="postal_code">44600</component>
    </address>
    <country>NP</country>
    <latitude>${Number(hotel?.latitude || 27.7076)}</latitude>
    <longitude>${Number(hotel?.longitude || 85.3496)}</longitude>
    <phone type="main">${xmlEsc(hotel?.phone_primary || '')}</phone>
    <category>hotel</category>
    <url>${xmlEsc(`${baseUrl}/booking?source=google_hotels&checkin={CHECKIN}&checkout={CHECKOUT}&adults={NUM_ADULTS}`)}</url>
    <room_types>
${roomsXml}
    </room_types>
  </listing>
</listings>`;

  res.type('application/xml').send(xml);
});

app.get('/api/v1/google-hotels/rates', (req, res) => {
  const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const hotel = db.prepare(`SELECT name, currency, tax_rate_percent, service_charge_percent, latitude, longitude FROM hotel_settings WHERE id = 1`).get() as Record<string, unknown>;
  const roomRows = db.prepare(`
    SELECT rt.id, rt.code, rt.name_json, rt.base_rate_npr, rt.max_occupancy,
           (SELECT COUNT(*) FROM rooms rm WHERE rm.room_type_id = rt.id AND rm.is_blocked = 0 AND rm.status NOT IN ('out_of_service', 'maintenance')) as operational_rooms
    FROM room_types rt
    ORDER BY rt.sort_order ASC
  `).all() as {
    id: string;
    code: string;
    name_json: string;
    base_rate_npr: number;
    max_occupancy: number;
    operational_rooms: number;
  }[];

  res.json({
    partner: 'Hotel Ananda Pashupati Direct Booking Engine',
    currency: String(hotel?.currency || 'NPR'),
    tax_rate_percent: Number(hotel?.tax_rate_percent || 13),
    service_charge_percent: Number(hotel?.service_charge_percent || 0),
    booking_entry_template: `${baseUrl}/booking?source=google_hotels&checkin={check_in}&checkout={check_out}&adults={adults}`,
    feed_xml_url: `${baseUrl}/api/v1/google-hotels/feed.xml`,
    geo: { latitude: Number(hotel?.latitude || 27.7076), longitude: Number(hotel?.longitude || 85.3496) },
    rooms: roomRows.map((r) => {
      const nm = JSON.parse(r.name_json || '{}') as { en?: string };
      return {
        id: r.id,
        code: r.code,
        name: nm.en || r.id,
        base_rate_npr: Number(r.base_rate_npr || 0),
        max_occupancy: Number(r.max_occupancy || 2),
        operational_rooms: Number(r.operational_rooms || 0),
        direct_booking_url: `${baseUrl}/booking?source=google_hotels&room=${encodeURIComponent(r.id)}`,
      };
    }),
  });
});

// ==========================================
// CLOUDFLARE R2 MEDIA & KYC STREAM PROXY
// ==========================================
app.get('/api/v1/r2/*', async (req, res) => {
  const objectKey = String((req.params as Record<string, string>)[0] || '').trim();
  if (!objectKey) {
    return res.status(400).json({ error: { code: 'INVALID_KEY', message: 'Asset key is required.' } });
  }
  try {
    const obj = await fetchR2Object(objectKey);
    if (!obj) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Stored asset not found.' } });
    }
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Cache-Control', obj.cacheControl);
    return res.status(200).send(obj.buffer);
  } catch {
    return res.status(502).json({ error: { code: 'STORAGE_PROXY_ERROR', message: 'Unable to fetch object from Cloudflare R2.' } });
  }
});

// ==========================================
// PUBLIC API v1 (BOOKING ENGINE, WEBSITE, QR)
// ==========================================
app.get('/api/v1/health', (_req, res) => {
  const row = db.prepare('SELECT 1 as ok').get() as { ok: number };
  res.json({
    ok: Boolean(row?.ok),
    service: 'Hotel Ananda Pashupati Platform',
    version: 'v1',
    pwa_enabled: true,
    supabase_configured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    storage: getMediaStorageStatus(),
  });
});

app.get('/api/v1/hotel', (_req, res) => {
  const settings = db.prepare(`SELECT * FROM hotel_settings WHERE id = 1`).get() as Record<string, unknown>;
  res.json({
    ...settings,
    tax_requires_confirmation: Boolean(settings.tax_requires_confirmation),
  });
});

app.get('/api/v1/room-types', (_req, res) => {
  const rows = db.prepare(`SELECT * FROM room_types ORDER BY sort_order ASC`).all() as Record<string, unknown>[];
  res.json({ data: rows.map(mapRoomTypeRow) });
});

app.get('/api/v1/rates', (_req, res) => {
  const plans = (db.prepare(`SELECT * FROM rate_plans WHERE active = 1`).all() as Record<string, unknown>[]).map(mapRatePlanRow);
  const overrides = db.prepare(`SELECT * FROM rate_overrides ORDER BY start_date ASC`).all();
  const promotions = db.prepare(`SELECT id, code, title, discount_percent, valid_from, valid_to, min_nights, active FROM promotions WHERE active = 1`).all();
  const yieldRules = db
    .prepare(`SELECT id, name, rule_type, adjustment_type, adjustment_value, min_nights, badge_text FROM yield_rules WHERE active = 1 ORDER BY priority DESC`)
    .all();
  res.json({ rate_plans: plans, overrides, promotions, yield_rules: yieldRules });
});

app.get('/api/v1/inventory', (_req, res) => {
  const summary = db.prepare(`
    SELECT rt.id as room_type_id, rt.code, rt.name_json,
           COUNT(r.id) as total_rooms,
           SUM(CASE WHEN r.is_blocked = 0 AND r.status NOT IN ('out_of_service','maintenance') THEN 1 ELSE 0 END) as operational_rooms
    FROM room_types rt
    LEFT JOIN rooms r ON r.room_type_id = rt.id
    GROUP BY rt.id
    ORDER BY rt.sort_order ASC
  `).all();
  res.json({ data: summary });
});

app.get('/api/v1/availability', (req, res) => {
  const checkIn = String(req.query.check_in || '');
  const checkOut = String(req.query.check_out || '');
  const adults = Math.max(1, Number(req.query.adults || 2));
  const children = Math.max(0, Number(req.query.children || 0));
  const rooms = Math.max(1, Number(req.query.rooms || 1));
  const roomTypeId = req.query.room_type_id ? String(req.query.room_type_id) : undefined;
  const promoCode = req.query.promo_code ? String(req.query.promo_code) : undefined;

  const result = searchAvailability({
    checkIn,
    checkOut,
    adults,
    children,
    roomsRequested: rooms,
    roomTypeId,
    promoCode,
  });

  if (!result.valid) {
    return res.status(400).json({ error: { code: 'INVALID_QUERY', message: result.error } });
  }
  return res.json({
    check_in: checkIn,
    check_out: checkOut,
    adults,
    children,
    rooms,
    data: result.results,
  });
});

app.post('/api/v1/promotions/validate', (req, res) => {
  const schema = z.object({
    code: z.string().min(2).max(40),
    nights: z.number().int().min(1).default(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid promotion payload.' } });
  }
  const today = new Date().toISOString().slice(0, 10);
  const promo = db.prepare(`
    SELECT * FROM promotions WHERE UPPER(code) = UPPER(?) AND active = 1
  `).get(parsed.data.code.trim()) as {
    code: string;
    title: string;
    discount_percent: number;
    min_nights: number;
    valid_from: string;
    valid_to: string;
    usage_limit: number | null;
    used_count: number;
  } | undefined;

  if (!promo) {
    return res.status(404).json({ valid: false, message: 'Promotion code not found.' });
  }
  if (promo.usage_limit !== null && promo.used_count >= promo.usage_limit) {
    return res.status(400).json({ valid: false, message: 'Promotion usage limit reached.' });
  }
  if (today < promo.valid_from || today > promo.valid_to) {
    return res.status(400).json({ valid: false, message: 'Promotion code is outside validity dates.' });
  }
  if (parsed.data.nights < promo.min_nights) {
    return res.status(400).json({ valid: false, message: `Requires at least ${promo.min_nights} nights.` });
  }
  return res.json({ valid: true, promo });
});

const createBookingSchema = z.object({
  room_type_id: z.string().min(1),
  rate_plan_id: z.string().min(1).default('room-only'),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20).default(0),
  rooms_count: z.number().int().min(1).max(10).default(1),
  guest_name: z.string().min(2).max(120),
  guest_email: z.string().email(),
  guest_phone: z.string().min(6).max(32),
  guest_country: z.string().min(2).max(80).default('Nepal'),
  special_requests: z.string().max(1000).optional(),
  promo_code: z.string().max(40).optional().nullable(),
  payment_method: z.enum(['pay_at_hotel', 'bank', 'cash', 'card', 'online']).default('pay_at_hotel'),
  payment_txn_ref: z.string().max(120).optional().default(''),
  booking_type: z.enum(['individual', 'family', 'group', 'corporate']).default('individual'),
  booking_source: z.enum(['direct_web', 'google_hotels', 'google_maps', 'google_search']).optional().default('direct_web'),
  lang: z.enum(['en', 'ne', 'hi']).optional().default('en'),
});

app.post('/api/v1/bookings', rateLimit(20, 60_000), (req, res) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid booking fields.' },
    });
  }

  const idempotencyKey = (req.headers['idempotency-key'] as string | undefined) || undefined;
  try {
    const out = createBookingAtomic({
      idempotencyKey,
      roomTypeId: parsed.data.room_type_id,
      ratePlanId: parsed.data.rate_plan_id,
      checkIn: parsed.data.check_in,
      checkOut: parsed.data.check_out,
      adults: parsed.data.adults,
      children: parsed.data.children,
      roomsCount: parsed.data.rooms_count,
      guestName: parsed.data.guest_name,
      guestEmail: parsed.data.guest_email,
      guestPhone: parsed.data.guest_phone,
      guestCountry: parsed.data.guest_country,
      specialRequests: parsed.data.special_requests,
      promoCode: parsed.data.promo_code,
      paymentMethod: parsed.data.payment_method,
      paymentTxnRef: parsed.data.payment_txn_ref,
      bookingSource: parsed.data.booking_source,
      bookingType: parsed.data.booking_type,
      actor: 'guest_online',
    });
    if (!out.deduplicated && (out.reservation as { id?: number })?.id) {
      const createdRes = out.reservation as { id: number; reference?: string; total_npr?: number };
      void dispatchReservationEmailBundle({
        trigger: 'booking_created',
        reservationId: Number(createdRes.id),
        lang: parsed.data.lang as LanguageCode,
      });
      emitStaffNotification({
        category: 'booking',
        severity: 'high',
        title: `New Online Booking: ${createdRes.reference || `#${createdRes.id}`}`,
        message: `${parsed.data.guest_name} (${parsed.data.rooms_count} rm, ${parsed.data.check_in} → ${parsed.data.check_out}) · NPR ${Number(createdRes.total_npr || 0).toLocaleString()}`,
        targetModule: 'reservations',
        entityType: 'reservation',
        entityId: createdRes.id,
      });
    }
    return res.status(out.deduplicated ? 200 : 201).json({
      deduplicated: out.deduplicated,
      data: out.reservation,
    });
  } catch (err) {
    if (err instanceof BookingError) {
      return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    }
    return res.status(500).json({ error: { code: 'BOOKING_FAILED', message: 'Unable to complete booking.' } });
  }
});

app.get('/api/v1/bookings/:reference', (req, res) => {
  const staff = getStaffFromRequest(req);
  const ref = String(req.params.reference || '').trim().toUpperCase();
  const emailVerify = String(req.query.email || '').trim().toLowerCase();

  const row = db.prepare(`
    SELECT r.*, g.full_name as guest_name, g.email as guest_email, g.phone as guest_phone, g.country as guest_country,
           rm.room_number as assigned_room_number, rt.name_json as room_type_name_json, rt.images_json as room_type_images_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
    WHERE UPPER(r.reference) = ?
  `).get(ref) as Record<string, unknown> | undefined;

  if (!row) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation reference not found.' } });
  }
  if (!staff && String(row.guest_email).toLowerCase() !== emailVerify) {
    return res.status(403).json({
      error: { code: 'VERIFICATION_REQUIRED', message: 'Provide the matching guest email to view this booking.' },
    });
  }
  row.room_type_images = getRoomGalleryUrls(String(row.room_type_id), String(row.room_type_images_json || '[]'));
  const history = db.prepare(`SELECT * FROM reservation_history WHERE reservation_id = ? ORDER BY id DESC`).all(row.id);
  const payments = db.prepare(`SELECT * FROM payments WHERE reservation_id = ? ORDER BY id DESC`).all(row.id);
  return res.json({ data: row, history, payments });
});

app.patch('/api/v1/bookings/:reference', (req, res) => {
  const staff = getStaffFromRequest(req);
  const ref = String(req.params.reference || '').trim().toUpperCase();
  const schema = z.object({
    email: z.string().email().optional(),
    special_requests: z.string().max(1000).optional(),
    check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid modification payload.' } });
  }

  const row = db.prepare(`
    SELECT r.*, g.email as guest_email
    FROM reservations r JOIN guests g ON g.id = r.guest_id
    WHERE UPPER(r.reference) = ?
  `).get(ref) as Record<string, unknown> | undefined;

  if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });
  if (!staff && String(row.guest_email).toLowerCase() !== (parsed.data.email || '').toLowerCase()) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Guest email verification failed.' } });
  }
  if (['cancelled', 'checked_out', 'no_show'].includes(String(row.status))) {
    return res.status(400).json({ error: { code: 'LOCKED_STATUS', message: 'Closed reservations cannot be modified.' } });
  }

  const nextCheckIn = parsed.data.check_in || String(row.check_in);
  const nextCheckOut = parsed.data.check_out || String(row.check_out);
  const dateCheck = validateDates(nextCheckIn, nextCheckOut);
  if (!dateCheck.valid) {
    return res.status(400).json({ error: { code: 'INVALID_DATES', message: dateCheck.error } });
  }

  try {
    const tx = db.transaction(() => {
      let nextSubtotal = Number(row.subtotal_npr);
      let nextTax = Number(row.tax_npr);
      let nextService = Number(row.service_charge_npr);
      let nextDiscount = Number(row.discount_npr);
      let nextTotal = Number(row.total_npr);
      let nextAssignedRoom = row.assigned_room_id as number | null;

      if (nextCheckIn !== String(row.check_in) || nextCheckOut !== String(row.check_out)) {
        const freeIds = getAvailableRoomIdsForType(String(row.room_type_id), nextCheckIn, nextCheckOut, Number(row.id));
        if (freeIds.length < Number(row.rooms_count)) {
          throw new BookingError('INSUFFICIENT_INVENTORY', 'Not enough rooms available for the updated dates.', 409);
        }
        if (nextAssignedRoom && !freeIds.includes(nextAssignedRoom)) {
          nextAssignedRoom = freeIds[0] || null;
        }
        const rt = mapRoomTypeRow(db.prepare(`SELECT * FROM room_types WHERE id = ?`).get(row.room_type_id) as Record<string, unknown>);
        const rp = mapRatePlanRow(db.prepare(`SELECT * FROM rate_plans WHERE id = ?`).get(row.rate_plan_id) as Record<string, unknown>);
        const pricing = computePricingBreakdown({
          roomType: rt,
          ratePlan: rp,
          checkIn: nextCheckIn,
          nights: dateCheck.nights,
          adults: Number(row.adults),
          children: Number(row.children),
          roomsCount: Number(row.rooms_count),
          promoCode: row.promo_code ? String(row.promo_code) : null,
        });
        nextSubtotal = pricing.subtotal_npr;
        nextDiscount = pricing.discount_npr;
        nextService = pricing.service_charge_npr;
        nextTax = pricing.tax_npr;
        nextTotal = pricing.total_npr;
      }

      db.prepare(`
        UPDATE reservations
        SET check_in = ?, check_out = ?, nights = ?, assigned_room_id = ?,
            subtotal_npr = ?, discount_npr = ?, service_charge_npr = ?, tax_npr = ?, total_npr = ?,
            special_requests = COALESCE(?, special_requests), updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        nextCheckIn,
        nextCheckOut,
        dateCheck.nights,
        nextAssignedRoom,
        nextSubtotal,
        nextDiscount,
        nextService,
        nextTax,
        nextTotal,
        parsed.data.special_requests ?? null,
        row.id
      );

      db.prepare(`
        INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
        VALUES (?, 'modified', ?, ?, ?, ?)
      `).run(row.id, String(row.status), String(row.status), `Dates ${nextCheckIn} -> ${nextCheckOut}`, staff?.email || 'guest');
    });
    tx.immediate();
    void dispatchReservationEmailBundle({ trigger: 'booking_modified', reservationId: Number(row.id) });
    const updated = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(row.id);
    return res.json({ data: updated });
  } catch (err) {
    if (err instanceof BookingError) {
      return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    }
    return res.status(500).json({ error: { code: 'MODIFY_FAILED', message: 'Failed to update reservation.' } });
  }
});

app.post('/api/v1/bookings/:reference/cancel', (req, res) => {
  const staff = getStaffFromRequest(req);
  const ref = String(req.params.reference || '').trim().toUpperCase();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const reason = String(req.body?.reason || 'Cancelled via booking portal').slice(0, 300);

  const row = db.prepare(`
    SELECT r.*, g.email as guest_email
    FROM reservations r JOIN guests g ON g.id = r.guest_id
    WHERE UPPER(r.reference) = ?
  `).get(ref) as Record<string, unknown> | undefined;

  if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });
  if (!staff && String(row.guest_email).toLowerCase() !== email) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Guest email verification failed.' } });
  }
  if (row.status === 'cancelled') {
    return res.json({ data: row, message: 'Already cancelled.' });
  }

  const tx = db.transaction(() => {
    db.prepare(`UPDATE reservations SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(row.id);
    if (row.assigned_room_id) {
      db.prepare(`UPDATE rooms SET status = 'available', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'reserved'`).run(row.assigned_room_id);
    }
    db.prepare(`
      INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
      VALUES (?, 'cancelled', ?, 'cancelled', ?, ?)
    `).run(row.id, String(row.status), reason, staff?.email || 'guest');
  });
  tx.immediate();
  void dispatchReservationEmailBundle({ trigger: 'booking_cancelled', reservationId: Number(row.id) });

  const updated = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(row.id);
  return res.json({ data: updated });
});

app.get('/api/v1/cms/sections', (req, res) => {
  const staff = getStaffFromRequest(req);
  const pageSlug = req.query.page ? String(req.query.page) : null;
  const rows = (staff
    ? pageSlug
      ? db.prepare(`SELECT * FROM cms_sections WHERE page_slug = ? ORDER BY sort_order ASC`).all(pageSlug)
      : db.prepare(`SELECT * FROM cms_sections ORDER BY page_slug ASC, sort_order ASC`).all()
    : pageSlug
      ? db.prepare(`SELECT * FROM cms_sections WHERE page_slug = ? AND visible = 1 AND status = 'published' ORDER BY sort_order ASC`).all(pageSlug)
      : db.prepare(`SELECT * FROM cms_sections WHERE visible = 1 AND status = 'published' ORDER BY page_slug ASC, sort_order ASC`).all()) as Record<string, unknown>[];

  res.json({
    data: rows.map((r) => ({
      ...r,
      visible: Boolean(r.visible),
      content: JSON.parse(String(r.content_json || '{}')),
    })),
  });
});

app.get('/api/v1/restaurant/menu', (_req, res) => {
  const rows = db.prepare(`SELECT * FROM restaurant_menu_items ORDER BY category ASC, id ASC`).all() as Record<string, unknown>[];
  res.json({
    data: rows.map((r) => ({
      id: r.id,
      category: r.category,
      name: JSON.parse(String(r.name_json)),
      description: JSON.parse(String(r.description_json)),
      price_npr: r.price_npr,
      is_pure_veg: Boolean(r.is_pure_veg),
      no_onion_garlic: Boolean(r.no_onion_garlic),
      allergens: JSON.parse(String(r.allergens_json || '[]')),
      timing: r.timing,
      available: Boolean(r.available),
      image_url: r.image_url,
    })),
  });
});

app.get('/api/v1/media', (req, res) => {
  const staff = getStaffFromRequest(req);
  const rows = (staff
    ? db.prepare(`SELECT * FROM media_library ORDER BY category ASC, is_featured DESC, sort_order ASC, id ASC`).all()
    : db.prepare(`SELECT * FROM media_library WHERE approval_status != 'rejected' ORDER BY category ASC, is_featured DESC, sort_order ASC, id ASC`).all()) as Record<string, unknown>[];
  res.json({
    data: rows.map((m) => ({
      ...m,
      is_featured: Boolean(m.is_featured),
    })),
  });
});

app.post('/api/v1/qr/requests', rateLimit(25, 60_000), (req, res) => {
  const schema = z.object({
    room_number: z.string().min(1).max(20),
    guest_name: z.string().min(1).max(100).default('In-House Guest'),
    category: z.enum(['towels', 'water', 'housekeeping', 'laundry', 'room_assistance', 'airport_transfer', 'transportation', 'wifi_issue', 'general']),
    priority: z.enum(['normal', 'high', 'urgent']).default('normal'),
    details: z.string().max(600).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid service request.' } });
  }
  const info = db.prepare(`
    INSERT INTO guest_service_requests (room_number, guest_name, category, priority, status, details, source, assigned_to)
    VALUES (?, ?, ?, ?, 'pending', ?, 'qr', ?)
  `).run(
    parsed.data.room_number.trim(),
    parsed.data.guest_name.trim(),
    parsed.data.category,
    parsed.data.priority,
    parsed.data.details.trim(),
    parsed.data.category === 'wifi_issue' ? 'Maintenance / IT' : 'Front Desk'
  );
  const created = db.prepare(`SELECT * FROM guest_service_requests WHERE id = ?`).get(info.lastInsertRowid) as {
    id: number;
    room_number: string;
    guest_name: string;
    category: string;
    priority: string;
    details: string;
  };
  const routing = autoRouteQrServiceRequest(created);
  const isWifi = created.category === 'wifi_issue';
  emitStaffNotification({
    category: isWifi ? 'wifi' : 'qr_service',
    severity: created.priority === 'urgent' ? 'critical' : 'high',
    title: isWifi
      ? `Room ${created.room_number} Wi-Fi Connectivity Issue`
      : `Room ${created.room_number} QR Request: ${created.category.replace(/_/g, ' ')}`,
    message: `${created.guest_name} — ${created.details || (isWifi ? 'Slow or disconnected floor Wi-Fi reported' : 'Immediate assistance requested')}`,
    targetModule: isWifi ? 'wifi' : 'services',
    entityType: 'guest_service_request',
    entityId: created.id,
  });
  return res.status(201).json({ data: created, routed_housekeeping_task_id: routing.routedHousekeepingTaskId ?? null });
});

app.post('/api/v1/inquiries', rateLimit(15, 60_000), (req, res) => {
  const schema = z.object({
    inquiry_type: z.enum(['banquet', 'boardroom', 'meeting', 'group_accommodation', 'corporate', 'contact']),
    contact_name: z.string().min(2).max(120),
    organization: z.string().max(120).optional().default(''),
    email: z.string().email(),
    phone: z.string().min(6).max(32),
    event_date: z.string().optional().nullable(),
    guest_count: z.number().int().min(1).max(1000).default(1),
    rooms_required: z.number().int().min(0).max(100).default(0),
    food_requirements: z.string().max(300).optional().default('100% Pure Vegetarian'),
    notes: z.string().max(1000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Please verify your inquiry details.' } });
  }
  const info = db.prepare(`
    INSERT INTO event_inquiries (
      inquiry_type, contact_name, organization, email, phone, event_date,
      guest_count, rooms_required, food_requirements, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    parsed.data.inquiry_type,
    parsed.data.contact_name.trim(),
    parsed.data.organization.trim(),
    parsed.data.email.trim().toLowerCase(),
    parsed.data.phone.trim(),
    parsed.data.event_date || null,
    parsed.data.guest_count,
    parsed.data.rooms_required,
    parsed.data.food_requirements.trim(),
    parsed.data.notes.trim()
  );
  const created = db.prepare(`SELECT * FROM event_inquiries WHERE id = ?`).get(info.lastInsertRowid) as { id: number };
  void dispatchInquiryEmails({
    inquiryId: created.id,
    inquiryType: parsed.data.inquiry_type,
    contactName: parsed.data.contact_name.trim(),
    organization: parsed.data.organization.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    phone: parsed.data.phone.trim(),
    eventDate: parsed.data.event_date,
    guestCount: parsed.data.guest_count,
    notes: parsed.data.notes.trim(),
  });
  emitStaffNotification({
    category: 'inquiry',
    severity: 'info',
    title: `New ${parsed.data.inquiry_type.replace(/_/g, ' ')} Inquiry #${created.id}`,
    message: `${parsed.data.contact_name} (${parsed.data.guest_count} guests${parsed.data.event_date ? ` on ${parsed.data.event_date}` : ''})`,
    targetModule: 'events',
    entityType: 'event_inquiry',
    entityId: created.id,
  });
  return res.status(201).json({ data: created });
});

// Webhook ingress with signature verification + replay protection
app.post('/api/v1/integrations/webhooks/:providerId', (req, res) => {
  const providerId = String(req.params.providerId);
  const sig = req.headers['x-ananda-signature'] as string | undefined;
  const eventId = String(req.headers['x-event-id'] || req.body?.event_id || '');
  const eventType = String(req.body?.event_type || 'unknown');

  if (!eventId) {
    return res.status(400).json({ error: { code: 'MISSING_EVENT_ID', message: 'x-event-id header or event_id required.' } });
  }
  const rawBody = JSON.stringify(req.body || {});
  const verified = verifyWebhookSignature(providerId, rawBody, sig);
  if (!verified) {
    db.prepare(`INSERT INTO integration_logs (provider_id, level, message) VALUES (?, 'warn', ?)`).run(
      providerId,
      `Rejected unsigned/invalid webhook event ${eventId}`
    );
    return res.status(401).json({ error: { code: 'INVALID_SIGNATURE', message: 'Webhook signature verification failed.' } });
  }

  try {
    db.prepare(`
      INSERT INTO webhook_events (provider_id, event_id, event_type, payload_json, signature_verified, status)
      VALUES (?, ?, ?, ?, 1, 'processed')
    `).run(providerId, eventId, eventType, rawBody);
    return res.json({ received: true, event_id: eventId });
  } catch {
    return res.status(200).json({ received: true, deduplicated: true, event_id: eventId });
  }
});

// ==========================================
// AUTHENTICATION & FIRST-RUN ADMIN SETUP
// ==========================================
app.get('/api/v1/auth/status', (_req, res) => {
  const adminExists = Boolean(
    db.prepare(`SELECT id FROM staff_users WHERE role IN ('super_admin', 'owner') AND active = 1 LIMIT 1`).get()
  );
  const envPasscodeActive = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  res.json({ claimed: adminExists, env_passcode_active: envPasscodeActive });
});

app.post('/api/v1/auth/bootstrap', rateLimit(10, 60_000), (req, res) => {
  const schema = z.object({
    full_name: z.string().min(2).max(100),
    email: z.string().email(),
    password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Enter a valid name, email, and password (8+ characters).' },
    });
  }

  const envPasscodeActive = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  if (envPasscodeActive) {
    return res.status(403).json({
      error: { code: 'LOCKED_BY_ENV', message: 'Admin passcode is configured in server secrets; sign in with ADMIN_PASSCODE.' },
    });
  }

  const tx = db.transaction(() => {
    const existing = db.prepare(`SELECT id FROM staff_users WHERE role IN ('super_admin', 'owner') LIMIT 1`).get();
    if (existing) {
      return null;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const passHash = hashPassword(parsed.data.password);
    const info = db.prepare(`
      INSERT INTO staff_users (full_name, email, role, password_hash, active)
      VALUES (?, ?, 'super_admin', ?, 1)
    `).run(parsed.data.full_name.trim(), email, passHash);
    const staffId = Number(info.lastInsertRowid);

    const token = generateToken();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    db.prepare(`INSERT INTO staff_sessions (staff_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
      staffId,
      hashToken(token),
      expiresAt
    );

    return {
      token,
      staff: {
        id: staffId,
        full_name: parsed.data.full_name.trim(),
        email,
        role: 'super_admin' as StaffRole,
        permissions: getRolePermissions('super_admin'),
      },
    };
  });

  const created = tx.immediate();
  if (!created) {
    return res.status(409).json({
      error: { code: 'ALREADY_CLAIMED', message: 'Admin account is already claimed. Please sign in.' },
    });
  }
  logAudit(created.staff, 'bootstrap_admin', 'staff_user', created.staff.id);
  return res.status(201).json(created);
});

app.post('/api/v1/auth/login', rateLimit(15, 60_000), (req, res) => {
  const schema = z.object({
    email: z.string().email().optional(),
    password: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Credentials required.' } });
  }

  const envPass = process.env.ADMIN_PASSCODE?.trim();
  // Server-side env passcode override for Super Admin
  if (envPass && parsed.data.password === envPass) {
    let admin = db.prepare(`SELECT * FROM staff_users WHERE role = 'super_admin' AND active = 1 LIMIT 1`).get() as {
      id: number;
      full_name: string;
      email: string;
      role: StaffRole;
    } | undefined;
    if (!admin) {
      const info = db.prepare(`
        INSERT INTO staff_users (full_name, email, role, password_hash, active)
        VALUES ('Hotel Administrator', 'admin@hotelanand.com', 'super_admin', ?, 1)
      `).run(hashPassword(envPass));
      admin = {
        id: Number(info.lastInsertRowid),
        full_name: 'Hotel Administrator',
        email: 'admin@hotelanand.com',
        role: 'super_admin',
      };
    }
    const token = generateToken();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    db.prepare(`INSERT INTO staff_sessions (staff_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
      admin.id,
      hashToken(token),
      expiresAt
    );
    logAudit(admin, 'login_env_passcode', 'staff_session', admin.id);
    return res.json({
      token,
      staff: { ...admin, permissions: getRolePermissions(admin.role) },
    });
  }

  if (!parsed.data.email) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Staff email and password required.' } });
  }

  const user = db.prepare(`SELECT * FROM staff_users WHERE LOWER(email) = ? AND active = 1`).get(parsed.data.email.trim().toLowerCase()) as {
    id: number;
    full_name: string;
    email: string;
    role: StaffRole;
    password_hash: string;
  } | undefined;

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } });
  }

  const token = generateToken();
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  db.prepare(`INSERT INTO staff_sessions (staff_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
    user.id,
    hashToken(token),
    expiresAt
  );

  const staff = { id: user.id, full_name: user.full_name, email: user.email, role: user.role };
  logAudit(staff, 'login', 'staff_session', user.id);
  return res.json({
    token,
    staff: { ...staff, permissions: getRolePermissions(user.role) },
  });
});

app.get('/api/v1/auth/me', requireAuth, (req, res) => {
  res.json({
    staff: {
      ...req.staff,
      permissions: getRolePermissions(req.staff!.role),
    },
  });
});

app.post('/api/v1/auth/logout', requireAuth, (req, res) => {
  const token = req.headers.authorization!.slice(7).trim();
  db.prepare(`DELETE FROM staff_sessions WHERE token_hash = ?`).run(hashToken(token));
  res.json({ ok: true });
});

// ==========================================
// PROTECTED INTERNAL HMS / CMS / ADMIN ROUTES
// ==========================================
app.get('/api/v1/admin/dashboard', requireAuth, requirePermission('hms:read'), (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);

  const totalRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms`).get() as { c: number }).c;
  const availableRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE status IN ('available','inspected') AND is_blocked = 0`).get() as { c: number }).c;
  const occupiedRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE status = 'occupied'`).get() as { c: number }).c;
  const maintenanceRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE status IN ('maintenance','out_of_service') OR is_blocked = 1`).get() as { c: number }).c;

  const arrivalsToday = db.prepare(`
    SELECT r.*, g.full_name as guest_name, g.phone as guest_phone, g.vip_status as guest_vip_status,
           g.preferences as guest_preferences, g.id_type as guest_id_type, g.id_number as guest_id_number,
           g.kyc_verified_at as guest_kyc_verified_at,
           (SELECT COUNT(*) FROM reservations r2 WHERE r2.guest_id = g.id AND r2.status IN ('confirmed','checked_in','checked_out')) as guest_total_stays,
           rm.room_number as assigned_room_number, rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
    WHERE r.check_in = ? AND r.status IN ('confirmed', 'pending', 'tentative')
    ORDER BY r.id ASC
  `).all(today) as Record<string, unknown>[];

  const maskedArrivals = arrivalsToday.map(row => {
    const masked = { ...row };
    if (masked.guest_id_number && typeof masked.guest_id_number === 'string' && masked.guest_id_number.length > 4) {
      const num = masked.guest_id_number;
      masked.guest_id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
    }
    return masked;
  });

  const departuresToday = db.prepare(`
    SELECT r.*, g.full_name as guest_name, g.phone as guest_phone, g.vip_status as guest_vip_status,
           rm.room_number as assigned_room_number, rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
    WHERE r.check_out = ? AND r.status = 'checked_in'
    ORDER BY r.id ASC
  `).all(today);

  const inHouseGuestsRaw = db.prepare(`
    SELECT r.*, g.full_name as guest_name, g.phone as guest_phone, g.vip_status as guest_vip_status,
           g.preferences as guest_preferences, g.id_type as guest_id_type, g.id_number as guest_id_number,
           rm.room_number as assigned_room_number, rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
    WHERE r.status = 'checked_in'
    ORDER BY rm.room_number ASC
  `).all() as Record<string, unknown>[];

  const inHouseGuests = inHouseGuestsRaw.map(row => {
    const masked = { ...row };
    if (masked.guest_id_number && typeof masked.guest_id_number === 'string' && masked.guest_id_number.length > 4) {
      const num = masked.guest_id_number;
      masked.guest_id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
    }
    return masked;
  });

  const unassignedCount = (db.prepare(`
    SELECT COUNT(*) as c FROM reservations WHERE assigned_room_id IS NULL AND status IN ('confirmed','pending','tentative')
  `).get() as { c: number }).c;

  const outstandingTotals = db.prepare(`
    SELECT COALESCE(SUM(total_npr - paid_npr), 0) as outstanding_npr,
           COALESCE(SUM(total_npr), 0) as total_booked_npr,
           COALESCE(SUM(paid_npr), 0) as total_collected_npr
    FROM reservations
    WHERE status NOT IN ('cancelled', 'no_show')
  `).get() as { outstanding_npr: number; total_booked_npr: number; total_collected_npr: number };

  const openRequests = (db.prepare(`SELECT COUNT(*) as c FROM guest_service_requests WHERE status IN ('pending', 'in_progress')`).get() as { c: number }).c;
  const openHousekeeping = (db.prepare(`SELECT COUNT(*) as c FROM housekeeping_tasks WHERE status != 'ready'`).get() as { c: number }).c;
  const openMaintenance = (db.prepare(`SELECT COUNT(*) as c FROM maintenance_tickets WHERE status NOT IN ('completed', 'verified')`).get() as { c: number }).c;

  const occupancyPercent = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;
  const revStats = db.prepare(`
    SELECT COALESCE(SUM(subtotal_npr), 0) as room_rev, COALESCE(SUM(nights * rooms_count), 0) as room_nights
    FROM reservations
    WHERE status IN ('confirmed', 'checked_in', 'checked_out')
  `).get() as { room_rev: number; room_nights: number };

  const adr = revStats.room_nights > 0 ? Math.round(revStats.room_rev / revStats.room_nights) : 0;
  const revpar = totalRooms > 0 ? Math.round(adr * (occupancyPercent / 100)) : 0;
  const pendingReservations = (db.prepare(`SELECT COUNT(*) as c FROM reservations WHERE status IN ('pending', 'tentative', 'inquiry')`).get() as { c: number }).c;
  const recentBookings = db.prepare(`
    SELECT r.id, r.reference, r.check_in, r.check_out, r.status, r.total_npr, r.payment_status, r.created_at,
           g.full_name as guest_name, rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    ORDER BY r.id DESC LIMIT 8
  `).all();
  const spaTodayCount = (db.prepare(`SELECT COUNT(*) as c FROM spa_appointments WHERE appointment_date = ? AND status != 'cancelled'`).get(today) as { c: number }).c;
  const upcomingEventsCount = (db.prepare(`SELECT COUNT(*) as c FROM event_bookings WHERE event_date >= ? AND status != 'cancelled'`).get(today) as { c: number }).c;
  const reviewMetrics = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_reviews,
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as published_reviews,
      ROUND(AVG(CASE WHEN status = 'published' THEN rating_overall END), 2) as average_rating
    FROM guest_reviews
  `).get() as { pending_reviews: number | null; published_reviews: number | null; average_rating: number | null };
  const openInquiriesCount = (db.prepare(`SELECT COUNT(*) as c FROM event_inquiries WHERE status IN ('new', 'follow_up')`).get() as { c: number }).c;
  const pendingInquiries = db.prepare(`
    SELECT id, inquiry_type, contact_name, organization, event_date, guest_count, status, created_at
    FROM event_inquiries
    WHERE status IN ('new', 'follow_up', 'quoted')
    ORDER BY id DESC LIMIT 6
  `).all();
  const autoEnabledCount = (db.prepare(`SELECT COUNT(*) as c FROM automation_rules WHERE enabled = 1`).get() as { c: number }).c;
  const lastNightAudit = db.prepare(`SELECT * FROM night_audits ORDER BY audit_date DESC LIMIT 1`).get() || null;
  const emailStatus = getEmailSystemStatus();

  res.json({
    metrics: {
      total_rooms: totalRooms,
      available_rooms: availableRooms,
      occupied_rooms: occupiedRooms,
      maintenance_rooms: maintenanceRooms,
      occupancy_percent: occupancyPercent,
      unassigned_reservations: unassignedCount,
      pending_reservations: pendingReservations,
      outstanding_npr: outstandingTotals.outstanding_npr,
      total_booked_npr: outstandingTotals.total_booked_npr,
      total_collected_npr: outstandingTotals.total_collected_npr,
      open_guest_requests: openRequests,
      open_housekeeping_tasks: openHousekeeping,
      open_maintenance_tickets: openMaintenance,
      spa_appointments_today: spaTodayCount,
      upcoming_events: upcomingEventsCount,
      pending_reviews_count: Number(reviewMetrics?.pending_reviews || 0),
      published_reviews_count: Number(reviewMetrics?.published_reviews || 0),
      average_rating: Number(reviewMetrics?.average_rating || 5.0),
      open_inquiries_count: openInquiriesCount,
      automation_enabled_count: autoEnabledCount,
      adr_npr: adr,
      revpar_npr: revpar,
    },
    email_status: emailStatus,
    last_night_audit: lastNightAudit,
    pending_inquiries: pendingInquiries,
    recent_bookings: recentBookings,
    arrivals_today: maskedArrivals,
    departures_today: departuresToday,
    in_house_guests: inHouseGuests,
  });
});

// Reservations management
app.get('/api/v1/admin/reservations', requireAuth, requirePermission('hms:read'), (req, res) => {
  const status = req.query.status ? String(req.query.status) : null;
  const search = req.query.q ? `%${String(req.query.q).trim()}%` : null;

  let sql = `
    SELECT r.*, g.full_name as guest_name, g.email as guest_email, g.phone as guest_phone, g.country as guest_country,
           g.vip_status as guest_vip_status, g.preferences as guest_preferences,
           g.id_type as guest_id_type, g.id_number as guest_id_number, g.kyc_verified_at as guest_kyc_verified_at,
           (SELECT COUNT(*) FROM reservations r2 WHERE r2.guest_id = g.id AND r2.status IN ('confirmed','checked_in','checked_out')) as guest_total_stays,
           rm.room_number as assigned_room_number, rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
    WHERE 1=1
  `;
  const params: unknown[] = [];
  if (status && status !== 'all') {
    sql += ` AND r.status = ?`;
    params.push(status);
  }
  if (search) {
    sql += ` AND (r.reference LIKE ? OR g.full_name LIKE ? OR g.email LIKE ? OR g.phone LIKE ? OR g.id_number LIKE ?)`;
    params.push(search, search, search, search, search);
  }
  sql += ` ORDER BY r.created_at DESC LIMIT 200`;

  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  const maskedRows = rows.map(row => {
    const masked = { ...row };
    if (masked.guest_id_number && typeof masked.guest_id_number === 'string' && masked.guest_id_number.length > 4) {
      const num = masked.guest_id_number;
      masked.guest_id_number = 'X'.repeat(num.length - 4) + num.slice(-4);
    }
    return masked;
  });
  res.json({ data: maskedRows });
});

app.post('/api/v1/admin/reservations', requireAuth, requirePermission('reservations:write'), (req, res) => {
  const schema = createBookingSchema.extend({
    guest_id: z.number().int().nullable().optional(),
    guest_id_type: z.string().max(40).optional().default(''),
    guest_id_number: z.string().max(80).optional().default(''),
    guest_address: z.string().max(300).optional().default(''),
    guest_preferences: z.string().max(400).optional().default(''),
    booking_source: z.string().default('front_desk'),
    booking_type: z.enum(['individual', 'family', 'group', 'corporate', 'walk_in']).default('walk_in'),
    assigned_room_id: z.number().int().nullable().optional(),
    initial_paid_npr: z.number().min(0).default(0),
    status_override: z.enum(['confirmed', 'checked_in', 'pending', 'tentative']).default('confirmed'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid reservation fields.' } });
  }
  try {
    const out = createBookingAtomic({
      roomTypeId: parsed.data.room_type_id,
      ratePlanId: parsed.data.rate_plan_id,
      checkIn: parsed.data.check_in,
      checkOut: parsed.data.check_out,
      adults: parsed.data.adults,
      children: parsed.data.children,
      roomsCount: parsed.data.rooms_count,
      guestId: parsed.data.guest_id,
      guestName: parsed.data.guest_name,
      guestEmail: parsed.data.guest_email,
      guestPhone: parsed.data.guest_phone,
      guestCountry: parsed.data.guest_country,
      guestIdType: parsed.data.guest_id_type,
      guestIdNumber: parsed.data.guest_id_number,
      guestAddress: parsed.data.guest_address,
      guestPreferences: parsed.data.guest_preferences,
      specialRequests: parsed.data.special_requests,
      promoCode: parsed.data.promo_code,
      paymentMethod: parsed.data.payment_method,
      paymentTxnRef: parsed.data.payment_txn_ref,
      bookingSource: parsed.data.booking_source,
      bookingType: parsed.data.booking_type,
      assignedRoomId: parsed.data.assigned_room_id,
      initialPaidNpr: parsed.data.initial_paid_npr,
      statusOverride: parsed.data.status_override,
      actor: req.staff!.email,
    });
    const createdRes = out.reservation as { id: number; reference?: string };
    logAudit(req.staff, 'create_manual_reservation', 'reservation', createdRes.id);
    void dispatchReservationEmailBundle({ trigger: 'booking_created', reservationId: Number(createdRes.id) });
    emitStaffNotification({
      category: 'booking',
      severity: 'info',
      title: `Front Desk Reservation: ${createdRes.reference || `#${createdRes.id}`}`,
      message: `${parsed.data.guest_name} (${parsed.data.check_in} → ${parsed.data.check_out}) by ${req.staff!.full_name}`,
      targetModule: 'reservations',
      entityType: 'reservation',
      entityId: createdRes.id,
    });
    return res.status(201).json({ data: out.reservation });
  } catch (err) {
    if (err instanceof BookingError) {
      return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    }
    return res.status(500).json({ error: { code: 'CREATE_FAILED', message: 'Failed to create reservation.' } });
  }
});

app.post('/api/v1/admin/reservations/:id/action', requireAuth, requirePermission('frontdesk:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    action: z.enum(['check_in', 'check_out', 'assign_room', 'room_move', 'no_show', 'cancel', 'confirm', 'add_extra']),
    room_id: z.number().int().optional(),
    extra_amount_npr: z.number().min(0).optional(),
    note: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid action.' } });

  const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!resRow) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

  const tx = db.transaction(() => {
    const act = parsed.data.action;
    if (act === 'assign_room' || act === 'room_move') {
      if (!parsed.data.room_id) throw new Error('Room ID required.');
      const targetRoom = db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(parsed.data.room_id) as Record<string, unknown> | undefined;
      if (!targetRoom || targetRoom.is_blocked || ['out_of_service', 'maintenance'].includes(String(targetRoom.status))) {
        throw new Error('Selected room is blocked or out of service.');
      }
      // Prevent double-assigning same physical room across overlapping active reservations
      const conflict = db.prepare(`
        SELECT r.reference, g.full_name as guest_name
        FROM reservations r JOIN guests g ON g.id = r.guest_id
        WHERE r.id != ?
          AND r.assigned_room_id = ?
          AND r.status IN ('pending', 'tentative', 'confirmed', 'checked_in')
          AND r.check_in < ?
          AND r.check_out > ?
        LIMIT 1
      `).get(id, parsed.data.room_id, String(resRow.check_out), String(resRow.check_in)) as { reference: string; guest_name: string } | undefined;
      if (conflict) {
        throw new Error(`Room ${targetRoom.room_number} overlaps with ${conflict.reference} (${conflict.guest_name}).`);
      }

      const prevRoomId = resRow.assigned_room_id ? Number(resRow.assigned_room_id) : null;
      if (prevRoomId && prevRoomId !== parsed.data.room_id) {
        if (act === 'room_move' && resRow.status === 'checked_in') {
          db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(prevRoomId);
          db.prepare(`
            INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
            VALUES (?, 'turnover', 'dirty', 'high', 'Unassigned', ?, ?)
          `).run(
            prevRoomId,
            JSON.stringify(['Strip linen & towels', 'Sanitize bathroom', 'Restock amenities', 'Final inspection']),
            `Room move turnover from ${resRow.reference}`
          );
          db.prepare(`UPDATE rooms SET status = 'occupied', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(parsed.data.room_id);
        } else {
          db.prepare(`UPDATE rooms SET status = 'available', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'reserved'`).run(prevRoomId);
        }
      }
      if (resRow.status !== 'checked_in') {
        const todayStr = new Date().toISOString().slice(0, 10);
        if (String(resRow.check_in) <= todayStr) {
          db.prepare(`UPDATE rooms SET status = 'reserved', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('available', 'inspected')`).run(
            parsed.data.room_id
          );
        }
      }
      db.prepare(`UPDATE reservations SET assigned_room_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(parsed.data.room_id, id);
    } else if (act === 'check_in') {
      const roomId = parsed.data.room_id || (resRow.assigned_room_id as number | null);
      if (!roomId) throw new Error('Assign a physical room before check-in.');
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
      `).get(id, roomId) as { reference: string } | undefined;
      if (occupiedOther || targetRoom.status === 'occupied') {
        throw new Error(`Room ${targetRoom.room_number} is currently occupied${occupiedOther ? ` by ${occupiedOther.reference}` : ''}.`);
      }
      db.prepare(`
        UPDATE reservations
        SET status = 'checked_in', assigned_room_id = ?, checked_in_at = CURRENT_TIMESTAMP, checked_in_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(roomId, req.staff!.email, id);
      db.prepare(`UPDATE rooms SET status = 'occupied', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(roomId);
      recomputeGuestLoyaltyTier(Number(resRow.guest_id));
    } else if (act === 'check_out') {
      db.prepare(`
        UPDATE reservations SET status = 'checked_out', checked_out_at = CURRENT_TIMESTAMP, checked_out_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(req.staff!.email, id);
      if (resRow.assigned_room_id) {
        db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(resRow.assigned_room_id);
        db.prepare(`
          INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
          VALUES (?, 'turnover', 'dirty', 'high', 'Unassigned', ?, 'Auto-created at guest checkout')
        `).run(resRow.assigned_room_id, JSON.stringify(['Strip linen & towels', 'Sanitize bathroom', 'Restock amenities', 'Final inspection']));
      }
      recomputeGuestLoyaltyTier(Number(resRow.guest_id));
    } else if (act === 'cancel' || act === 'no_show') {
      db.prepare(`UPDATE reservations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(act === 'cancel' ? 'cancelled' : 'no_show', id);
      if (resRow.assigned_room_id) {
        db.prepare(`UPDATE rooms SET status = 'available', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'reserved'`).run(resRow.assigned_room_id);
      }
    } else if (act === 'confirm') {
      db.prepare(`UPDATE reservations SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id);
    } else if (act === 'add_extra') {
      const extra = Number(parsed.data.extra_amount_npr || 0);
      const newExtras = Number(resRow.extras_npr) + extra;
      const newTotal = Number(resRow.total_npr) + extra;
      const paid = Number(resRow.paid_npr);
      const payStatus = paid >= newTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
        newExtras, newTotal, payStatus, id
      );
      if (extra > 0) {
        insertImmutableFolioEntry({
          reservationId: id,
          entryType: 'extra',
          description: parsed.data.note || 'Front desk extra charge',
          amountNpr: extra,
          recordedBy: req.staff!.email,
        });
      }
    }

    db.prepare(`
      INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
      VALUES (?, ?, ?, (SELECT status FROM reservations WHERE id = ?), ?, ?)
    `).run(id, act, String(resRow.status), id, parsed.data.note || act, req.staff!.email);
  });

  try {
    tx.immediate();
    if (parsed.data.action === 'check_in') {
      void dispatchReservationEmailBundle({ trigger: 'checked_in', reservationId: id });
      emitStaffNotification({
        category: 'checkin',
        severity: 'info',
        title: `Guest Checked In: ${resRow.reference}`,
        message: `Checked in by ${req.staff!.full_name}`,
        targetModule: 'frontdesk',
        entityType: 'reservation',
        entityId: id,
      });
    } else if (parsed.data.action === 'check_out') {
      revokeReservationVouchersOnCheckout(id, req.staff!.email);
      void dispatchReservationEmailBundle({ trigger: 'checked_out', reservationId: id });
      void enqueuePostCheckoutReviewInviteForReservation(id, 'event_checkout');
      emitStaffNotification({
        category: 'checkout',
        severity: 'info',
        title: `Guest Checked Out: ${resRow.reference}`,
        message: `Housekeeping turnover queued · Checked out by ${req.staff!.full_name}`,
        targetModule: 'housekeeping',
        entityType: 'reservation',
        entityId: id,
      });
    } else if (parsed.data.action === 'cancel') {
      void dispatchReservationEmailBundle({ trigger: 'booking_cancelled', reservationId: id });
    }
    logAudit(req.staff, `reservation_${parsed.data.action}`, 'reservation', id, parsed.data);
    const updated = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(id);
    return res.json({ data: updated });
  } catch (err) {
    return res.status(400).json({ error: { code: 'ACTION_FAILED', message: err instanceof Error ? err.message : 'Action failed' } });
  }
});

// Rooms & Inventory Rack (synchronized with Reservations, Housekeeping, Maintenance & QR Services)
app.get('/api/v1/admin/rooms', requireAuth, requirePermission('hms:read'), (_req, res) => {
  res.json({ data: buildSyncedRoomsPayload() });
});

app.patch('/api/v1/admin/rooms/:id', requireAuth, requirePermission('rooms:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    room_number: z.string().trim().min(1).max(20).optional(),
    room_type_id: z.string().trim().min(1).max(60).optional(),
    floor: z.number().int().min(0).max(20).optional(),
    status: z.enum(['available', 'reserved', 'occupied', 'dirty', 'cleaning', 'inspected', 'out_of_service', 'maintenance']).optional(),
    notes: z.string().max(400).optional(),
    is_blocked: z.boolean().optional(),
    block_reason: z.string().max(300).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid room payload.' } });

  const current = db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!current) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } });

  if (parsed.data.room_number && parsed.data.room_number !== String(current.room_number)) {
    const dup = db.prepare(`SELECT id FROM rooms WHERE LOWER(room_number) = LOWER(?) AND id != ?`).get(parsed.data.room_number, id);
    if (dup) return res.status(409).json({ error: { code: 'DUPLICATE_ROOM', message: `Room ${parsed.data.room_number} already exists.` } });
  }
  if (parsed.data.room_type_id) {
    const rtOk = db.prepare(`SELECT id FROM room_types WHERE id = ?`).get(parsed.data.room_type_id);
    if (!rtOk) return res.status(400).json({ error: { code: 'INVALID_ROOM_TYPE', message: 'Invalid room category.' } });
  }

  const nextStatus = parsed.data.status ?? String(current.status);
  if (nextStatus === 'available' || nextStatus === 'inspected') {
    const checkedInGuest = db.prepare(`SELECT reference FROM reservations WHERE assigned_room_id = ? AND status = 'checked_in' LIMIT 1`).get(id) as
      | { reference: string }
      | undefined;
    if (checkedInGuest) {
      return res.status(400).json({
        error: {
          code: 'ROOM_OCCUPIED',
          message: `Room ${current.room_number} is checked in under ${checkedInGuest.reference}. Check out guest first.`,
        },
      });
    }
  }

  db.prepare(`
    UPDATE rooms
    SET room_number = COALESCE(?, room_number),
        room_type_id = COALESCE(?, room_type_id),
        floor = COALESCE(?, floor),
        status = ?, notes = COALESCE(?, notes),
        is_blocked = COALESCE(?, is_blocked),
        block_reason = CASE WHEN ? IS NOT NULL THEN ? ELSE block_reason END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    parsed.data.room_number ?? null,
    parsed.data.room_type_id ?? null,
    parsed.data.floor ?? null,
    nextStatus,
    parsed.data.notes ?? null,
    parsed.data.is_blocked !== undefined ? (parsed.data.is_blocked ? 1 : 0) : null,
    parsed.data.block_reason !== undefined ? (parsed.data.block_reason ?? '') : null,
    parsed.data.block_reason !== undefined ? parsed.data.block_reason : null,
    id
  );

  // Bidirectional sync: Room Rack <-> Housekeeping Tasks
  if (nextStatus === 'dirty') {
    const openHk = db.prepare(`SELECT id FROM housekeeping_tasks WHERE room_id = ? AND status != 'ready' LIMIT 1`).get(id);
    if (!openHk) {
      db.prepare(`
        INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
        VALUES (?, 'turnover', 'dirty', 'high', 'Unassigned', ?, 'Auto-created from Room Rack status')
      `).run(id, JSON.stringify(['Strip linen & towels', 'Sanitize bathroom', 'Restock amenities', 'Final inspection']));
    }
  } else if (nextStatus === 'cleaning') {
    db.prepare(`UPDATE housekeeping_tasks SET status = 'cleaning', updated_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'dirty'`).run(id);
  } else if (nextStatus === 'inspected') {
    db.prepare(`UPDATE housekeeping_tasks SET status = 'inspection', updated_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status IN ('dirty','cleaning')`).run(id);
  } else if (nextStatus === 'available') {
    db.prepare(`UPDATE housekeeping_tasks SET status = 'ready', updated_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status != 'ready'`).run(id);
  }

  if (nextStatus !== String(current.status)) {
    db.prepare(`INSERT INTO room_status_history (room_id, from_status, to_status, reason, changed_by) VALUES (?, ?, ?, ?, ?)`).run(
      id, String(current.status), nextStatus, parsed.data.block_reason || parsed.data.notes || 'Manual HMS update', req.staff!.email
    );
  }
  logAudit(req.staff, 'update_room', 'room', id, parsed.data);
  res.json({ data: db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(id) });
});

// Rates & Promotions Management
app.patch('/api/v1/admin/room-types/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
  const id = String(req.params.id);
  const schema = z.object({
    base_rate_npr: z.number().min(100),
    extra_adult_npr: z.number().min(0).optional(),
    extra_child_npr: z.number().min(0).optional(),
    requires_confirmation: z.boolean().optional(),
    rate_verified: z.boolean().optional(),
    reason: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid rate update.' } });

  const existing = db.prepare(`SELECT base_rate_npr FROM room_types WHERE id = ?`).get(id) as { base_rate_npr: number } | undefined;
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Room type not found.' } });

  if (existing.base_rate_npr !== parsed.data.base_rate_npr) {
    db.prepare(`
      INSERT INTO rate_history (room_type_id, previous_rate_npr, new_rate_npr, reason, changed_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, existing.base_rate_npr, parsed.data.base_rate_npr, parsed.data.reason || 'Base tariff updated', req.staff!.email);
  }

  db.prepare(`
    UPDATE room_types
    SET base_rate_npr = ?,
        extra_adult_npr = COALESCE(?, extra_adult_npr),
        extra_child_npr = COALESCE(?, extra_child_npr),
        requires_confirmation = COALESCE(?, requires_confirmation),
        rate_verified = COALESCE(?, rate_verified)
    WHERE id = ?
  `).run(
    parsed.data.base_rate_npr,
    parsed.data.extra_adult_npr ?? null,
    parsed.data.extra_child_npr ?? null,
    parsed.data.requires_confirmation !== undefined ? (parsed.data.requires_confirmation ? 1 : 0) : null,
    parsed.data.rate_verified !== undefined ? (parsed.data.rate_verified ? 1 : 0) : null,
    id
  );
  logAudit(req.staff, 'update_room_rate', 'room_type', id, parsed.data);
  res.json({ ok: true });
});

app.post('/api/v1/admin/rate-overrides', requireAuth, requirePermission('rates:write'), (req, res) => {
  const schema = z.object({
    room_type_id: z.string().min(1),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    override_rate_npr: z.number().min(100),
    label: z.string().min(2).max(120),
    is_weekend_only: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid override data.' } });

  const info = db.prepare(`
    INSERT INTO rate_overrides (room_type_id, start_date, end_date, override_rate_npr, label, is_weekend_only, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    parsed.data.room_type_id,
    parsed.data.start_date,
    parsed.data.end_date,
    parsed.data.override_rate_npr,
    parsed.data.label,
    parsed.data.is_weekend_only ? 1 : 0,
    req.staff!.email
  );
  logAudit(req.staff, 'create_rate_override', 'rate_override', Number(info.lastInsertRowid), parsed.data);
  res.status(201).json({ data: db.prepare(`SELECT * FROM rate_overrides WHERE id = ?`).get(info.lastInsertRowid) });
});

app.delete('/api/v1/admin/rate-overrides/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
  db.prepare(`DELETE FROM rate_overrides WHERE id = ?`).run(Number(req.params.id));
  res.json({ ok: true });
});

// Housekeeping & Lost and Found
app.get('/api/v1/admin/housekeeping', requireAuth, requirePermission('hms:read'), (_req, res) => {
  const tasksRaw = db.prepare(`
    SELECT h.*, r.room_number, r.floor, r.status as room_status
    FROM housekeeping_tasks h
    JOIN rooms r ON r.id = h.room_id
    ORDER BY CASE WHEN h.status = 'ready' THEN 2 ELSE 1 END,
             CASE h.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
             h.id DESC
  `).all() as Record<string, unknown>[];
  const tasks = tasksRaw.map((t) => ({ ...t, checklist: normalizeChecklist(t.checklist_json) }));
  const lostAndFound = db.prepare(`SELECT * FROM lost_and_found ORDER BY id DESC`).all();
  res.json({ tasks, lost_and_found: lostAndFound });
});

app.post('/api/v1/admin/housekeeping', requireAuth, requirePermission('housekeeping:write'), (req, res) => {
  const schema = z.object({
    room_id: z.number().int(),
    task_type: z.enum(['turnover', 'stayover', 'deep_clean', 'inspection']).default('turnover'),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    assigned_to: z.string().min(1).max(80).default('Unassigned'),
    notes: z.string().max(400).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid task.' } });

  const info = db.prepare(`
    INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
    VALUES (?, ?, 'dirty', ?, ?, ?, ?)
  `).run(
    parsed.data.room_id,
    parsed.data.task_type,
    parsed.data.priority,
    parsed.data.assigned_to,
    JSON.stringify(['Change bed linen', 'Sanitize bath & fixtures', 'Replenish towels & water', 'Final supervisor inspection']),
    parsed.data.notes
  );
  if (parsed.data.task_type === 'turnover' || parsed.data.task_type === 'deep_clean') {
    db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('available', 'inspected')`).run(parsed.data.room_id);
  }
  res.status(201).json({ data: db.prepare(`SELECT * FROM housekeeping_tasks WHERE id = ?`).get(info.lastInsertRowid) });
});

app.patch('/api/v1/admin/housekeeping/:id', requireAuth, requirePermission('housekeeping:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['dirty', 'cleaning', 'inspection', 'ready']).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    assigned_to: z.string().max(80).optional(),
    claim_self: z.boolean().optional(),
    notes: z.string().max(400).optional(),
    checklist: z.array(z.object({ label: z.string().min(1).max(160), done: z.boolean() })).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });

  const task = db.prepare(`SELECT * FROM housekeeping_tasks WHERE id = ?`).get(id) as { room_id: number; status: string } | undefined;
  if (!task) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Task not found.' } });

  const nextStatus = parsed.data.status || task.status;
  const nextAssignee = parsed.data.claim_self ? req.staff!.full_name : parsed.data.assigned_to ?? null;

  db.prepare(`
    UPDATE housekeeping_tasks
    SET status = ?,
        priority = COALESCE(?, priority),
        assigned_to = COALESCE(?, assigned_to),
        notes = COALESCE(?, notes),
        checklist_json = COALESCE(?, checklist_json),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    nextStatus,
    parsed.data.priority ?? null,
    nextAssignee,
    parsed.data.notes ?? null,
    parsed.data.checklist ? JSON.stringify(parsed.data.checklist) : null,
    id
  );

  // Synchronize housekeeping workflow with live Room Rack status
  if (nextStatus === 'dirty') {
    db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status != 'occupied'`).run(task.room_id);
  } else if (nextStatus === 'cleaning') {
    db.prepare(`UPDATE rooms SET status = 'cleaning', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status != 'occupied'`).run(task.room_id);
  } else if (nextStatus === 'inspection') {
    db.prepare(`UPDATE rooms SET status = 'inspected', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status != 'occupied'`).run(task.room_id);
  } else if (nextStatus === 'ready') {
    const today = new Date().toISOString().slice(0, 10);
    const arrivalToday = db.prepare(`
      SELECT id FROM reservations
      WHERE assigned_room_id = ? AND status IN ('confirmed', 'pending', 'tentative') AND check_in <= ? AND check_out > ?
      LIMIT 1
    `).get(task.room_id, today, today);
    const targetRoomState = arrivalToday ? 'reserved' : 'available';
    db.prepare(`UPDATE rooms SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('dirty','cleaning','inspected')`).run(
      targetRoomState,
      task.room_id
    );
  }

  logAudit(req.staff, 'update_housekeeping', 'housekeeping_task', id, parsed.data);
  res.json({ ok: true });
});

app.post('/api/v1/admin/lost-and-found', requireAuth, requirePermission('housekeeping:write'), (req, res) => {
  const schema = z.object({
    room_number: z.string().min(1),
    item_description: z.string().min(2),
    found_by: z.string().min(1),
    notes: z.string().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid item.' } });
  const info = db.prepare(`INSERT INTO lost_and_found (room_number, item_description, found_by, notes) VALUES (?, ?, ?, ?)`).run(
    parsed.data.room_number, parsed.data.item_description, parsed.data.found_by, parsed.data.notes
  );
  res.status(201).json({ data: db.prepare(`SELECT * FROM lost_and_found WHERE id = ?`).get(info.lastInsertRowid) });
});

// Maintenance Management
app.get('/api/v1/admin/maintenance', requireAuth, requirePermission('hms:read'), (_req, res) => {
  const rows = db.prepare(`
    SELECT m.*, r.room_number
    FROM maintenance_tickets m
    LEFT JOIN rooms r ON r.id = m.room_id
    ORDER BY m.id DESC
  `).all();
  res.json({ data: rows });
});

app.post('/api/v1/admin/maintenance', requireAuth, requirePermission('maintenance:write'), (req, res) => {
  const schema = z.object({
    room_id: z.number().int().nullable().optional(),
    location: z.string().min(1).max(120),
    category: z.string().min(1).max(80),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    description: z.string().min(3).max(800),
    assigned_to: z.string().max(80).default('Unassigned'),
    takes_room_out_of_service: z.boolean().default(false),
    image_url: z.string().max(400).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid maintenance ticket.' } });

  const info = db.prepare(`
    INSERT INTO maintenance_tickets (room_id, location, category, priority, status, description, assigned_to, takes_room_out_of_service, image_url)
    VALUES (?, ?, ?, ?, 'reported', ?, ?, ?, ?)
  `).run(
    parsed.data.room_id ?? null,
    parsed.data.location,
    parsed.data.category,
    parsed.data.priority,
    parsed.data.description,
    parsed.data.assigned_to,
    parsed.data.takes_room_out_of_service ? 1 : 0,
    parsed.data.image_url ?? null
  );

  if (parsed.data.room_id && parsed.data.takes_room_out_of_service) {
    db.prepare(`UPDATE rooms SET status = 'maintenance', is_blocked = 1, block_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
      parsed.data.description.slice(0, 120),
      parsed.data.room_id
    );
  }
  logAudit(req.staff, 'create_maintenance', 'maintenance_ticket', Number(info.lastInsertRowid));
  res.status(201).json({ data: db.prepare(`SELECT * FROM maintenance_tickets WHERE id = ?`).get(info.lastInsertRowid) });
});

app.patch('/api/v1/admin/maintenance/:id', requireAuth, requirePermission('maintenance:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['reported', 'assigned', 'in_progress', 'completed', 'verified']).optional(),
    assigned_to: z.string().max(80).optional(),
    notes: z.string().max(400).optional(),
    resolution_notes: z.string().max(500).optional(),
    image_url: z.string().max(400).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });

  const ticket = db.prepare(`SELECT * FROM maintenance_tickets WHERE id = ?`).get(id) as { room_id: number | null; status: string } | undefined;
  if (!ticket) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ticket not found.' } });

  const nextStatus = parsed.data.status || ticket.status;
  const verifiedBy = nextStatus === 'verified' ? req.staff!.email : null;
  db.prepare(`
    UPDATE maintenance_tickets
    SET status = ?,
        assigned_to = COALESCE(?, assigned_to),
        notes = COALESCE(?, notes),
        resolution_notes = COALESCE(?, resolution_notes),
        image_url = COALESCE(?, image_url),
        verified_by = COALESCE(?, verified_by),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    nextStatus,
    parsed.data.assigned_to ?? null,
    parsed.data.notes ?? null,
    parsed.data.resolution_notes ?? null,
    parsed.data.image_url ?? null,
    verifiedBy,
    id
  );

  if (ticket.room_id && (nextStatus === 'completed' || nextStatus === 'verified')) {
    db.prepare(`UPDATE rooms SET status = 'dirty', is_blocked = 0, block_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'maintenance'`).run(ticket.room_id);
  }
  logAudit(req.staff, 'update_maintenance', 'maintenance_ticket', id, parsed.data);
  res.json({ ok: true });
});

// Guest Services Queue
app.get('/api/v1/admin/guest-services', requireAuth, requirePermission('hms:read'), (_req, res) => {
  const rows = db.prepare(`SELECT * FROM guest_service_requests ORDER BY id DESC LIMIT 200`).all();
  res.json({ data: rows });
});

app.patch('/api/v1/admin/guest-services/:id', requireAuth, requirePermission('services:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']),
    assigned_to: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid status.' } });

  db.prepare(`
    UPDATE guest_service_requests
    SET status = ?, assigned_to = COALESCE(?, assigned_to), updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(parsed.data.status, parsed.data.assigned_to ?? null, id);
  logAudit(req.staff, 'update_guest_service', 'guest_service_request', id, parsed.data);
  res.json({ ok: true });
});

// Guests CRM
app.get('/api/v1/admin/guests', requireAuth, requirePermission('guests:read'), (req, res) => {
  const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;
  const rows = q
    ? db.prepare(`
        SELECT g.*, COUNT(r.id) as total_stays, COALESCE(SUM(r.total_npr), 0) as lifetime_spend_npr
        FROM guests g LEFT JOIN reservations r ON r.guest_id = g.id AND r.status != 'cancelled'
        WHERE g.full_name LIKE ? OR g.email LIKE ? OR g.phone LIKE ?
        GROUP BY g.id ORDER BY g.id DESC
      `).all(q, q, q)
    : db.prepare(`
        SELECT g.*, COUNT(r.id) as total_stays, COALESCE(SUM(r.total_npr), 0) as lifetime_spend_npr
        FROM guests g LEFT JOIN reservations r ON r.guest_id = g.id AND r.status != 'cancelled'
        GROUP BY g.id ORDER BY g.id DESC
      `).all();
  res.json({ data: rows });
});

app.patch('/api/v1/admin/guests/:id', requireAuth, requirePermission('guests:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    vip_status: z.enum(['standard', 'vip', 'returning', 'corporate']).optional(),
    preferences: z.string().max(500).optional(),
    notes: z.string().max(800).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid guest update.' } });
  db.prepare(`
    UPDATE guests
    SET vip_status = COALESCE(?, vip_status), preferences = COALESCE(?, preferences), notes = COALESCE(?, notes)
    WHERE id = ?
  `).run(parsed.data.vip_status ?? null, parsed.data.preferences ?? null, parsed.data.notes ?? null, id);
  res.json({ ok: true });
});

// Restaurant Menu Management
app.post('/api/v1/admin/restaurant/menu', requireAuth, requirePermission('restaurant:write'), (req, res) => {
  const schema = z.object({
    category: z.string().min(2).max(60),
    name_en: z.string().min(2).max(120),
    name_ne: z.string().optional(),
    name_hi: z.string().optional(),
    description_en: z.string().max(400).default(''),
    price_npr: z.number().min(10),
    no_onion_garlic: z.boolean().default(false),
    allergens: z.array(z.string()).default([]),
    timing: z.string().default('All Day (07:00 - 22:00)'),
    image_url: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid menu item.' } });

  const info = db.prepare(`
    INSERT INTO restaurant_menu_items (category, name_json, description_json, price_npr, is_pure_veg, no_onion_garlic, allergens_json, timing, available, image_url)
    VALUES (?, ?, ?, ?, 1, ?, ?, ?, 1, ?)
  `).run(
    parsed.data.category,
    JSON.stringify({ en: parsed.data.name_en, ne: parsed.data.name_ne || parsed.data.name_en, hi: parsed.data.name_hi || parsed.data.name_en }),
    JSON.stringify({ en: parsed.data.description_en, ne: parsed.data.description_en, hi: parsed.data.description_en }),
    parsed.data.price_npr,
    parsed.data.no_onion_garlic ? 1 : 0,
    JSON.stringify(parsed.data.allergens),
    parsed.data.timing,
    parsed.data.image_url?.trim() || '/assets/hotel/parikar/parikar-1.jpg'
  );
  res.status(201).json({ id: info.lastInsertRowid });
});

app.patch('/api/v1/admin/restaurant/menu/:id', requireAuth, requirePermission('restaurant:write'), (req, res) => {
  const id = Number(req.params.id);
  const available = req.body.available !== undefined ? (req.body.available ? 1 : 0) : null;
  const price = req.body.price_npr !== undefined ? Number(req.body.price_npr) : null;
  db.prepare(`UPDATE restaurant_menu_items SET available = COALESCE(?, available), price_npr = COALESCE(?, price_npr) WHERE id = ?`).run(
    available, price, id
  );
  res.json({ ok: true });
});

// Banquet, Boardroom & Group Inquiries
app.get('/api/v1/admin/inquiries', requireAuth, requirePermission('hms:read'), (_req, res) => {
  const rows = db.prepare(`SELECT * FROM event_inquiries ORDER BY id DESC`).all();
  res.json({ data: rows });
});

app.patch('/api/v1/admin/inquiries/:id', requireAuth, requirePermission('events:write'), (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['new', 'quoted', 'follow_up', 'confirmed', 'closed']).optional(),
    quote_npr: z.number().min(0).nullable().optional(),
    notes: z.string().max(800).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
  db.prepare(`
    UPDATE event_inquiries
    SET status = COALESCE(?, status), quote_npr = COALESCE(?, quote_npr), notes = COALESCE(?, notes)
    WHERE id = ?
  `).run(parsed.data.status ?? null, parsed.data.quote_npr ?? null, parsed.data.notes ?? null, id);
  res.json({ ok: true });
});

// Finance, Payments & Reports
app.get('/api/v1/admin/finance', requireAuth, requirePermission('finance:read'), (req, res) => {
  const from = req.query.from ? String(req.query.from) : '2000-01-01';
  const to = req.query.to ? String(req.query.to) : '2099-12-31';

  const payments = db.prepare(`
    SELECT p.*, r.reference as reservation_reference, g.full_name as guest_name
    FROM payments p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN guests g ON g.id = r.guest_id
    WHERE DATE(p.created_at) >= ? AND DATE(p.created_at) <= ?
    ORDER BY p.id DESC
  `).all(from, to);

  const byMethod = db.prepare(`
    SELECT method,
           SUM(CASE WHEN payment_type = 'refund' THEN -amount_npr ELSE amount_npr END) as net_npr,
           COUNT(*) as count
    FROM payments
    GROUP BY method
  `).all();

  const bySource = db.prepare(`
    SELECT booking_source, COUNT(*) as bookings, COALESCE(SUM(total_npr), 0) as revenue_npr
    FROM reservations
    WHERE status NOT IN ('cancelled', 'no_show')
    GROUP BY booking_source
  `).all();

  const byCategory = db.prepare(`
    SELECT rt.name_json, COUNT(r.id) as bookings, COALESCE(SUM(r.total_npr), 0) as revenue_npr
    FROM room_types rt
    LEFT JOIN reservations r ON r.room_type_id = rt.id AND r.status NOT IN ('cancelled', 'no_show')
    GROUP BY rt.id
  `).all();

  res.json({ payments, by_method: byMethod, by_source: bySource, by_category: byCategory });
});

app.post('/api/v1/admin/payments', requireAuth, requirePermission('finance:write'), (req, res) => {
  const schema = z.object({
    reservation_id: z.number().int(),
    amount_npr: z.number().positive(),
    payment_type: z.enum(['payment', 'advance', 'deposit', 'refund']).default('payment'),
    method: z.enum(['cash', 'bank', 'card', 'online', 'pay_at_hotel']),
    reference_note: z.string().max(240).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payment payload.' } });
  if (parsed.data.payment_type === 'refund' && !hasPermission(req.staff!.role, 'finance:refund')) {
    return res.status(403).json({
      error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' requires 'finance:refund' permission to issue refunds.` },
    });
  }

  const tx = db.transaction(() => {
    const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(parsed.data.reservation_id) as Record<string, unknown> | undefined;
    if (!resRow) throw new Error('Reservation not found.');

    const inv = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    db.prepare(`
      INSERT INTO payments (reservation_id, invoice_number, amount_npr, payment_type, method, reference_note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      parsed.data.reservation_id,
      inv,
      parsed.data.amount_npr,
      parsed.data.payment_type,
      parsed.data.method,
      parsed.data.reference_note,
      req.staff!.email
    );

    const delta = parsed.data.payment_type === 'refund' ? -parsed.data.amount_npr : parsed.data.amount_npr;
    const nextPaid = Math.max(0, Number(resRow.paid_npr) + delta);
    const total = Number(resRow.total_npr);
    const nextStatus = parsed.data.payment_type === 'refund' && nextPaid === 0
      ? 'refunded'
      : nextPaid >= total
        ? 'paid'
        : nextPaid > 0
          ? 'partial'
          : 'unpaid';

    db.prepare(`UPDATE reservations SET paid_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
      nextPaid, nextStatus, parsed.data.reservation_id
    );
    insertImmutableFolioEntry({
      reservationId: parsed.data.reservation_id,
      entryType: parsed.data.payment_type === 'refund' ? 'refund' : 'payment',
      description: `${parsed.data.payment_type} (${parsed.data.method}) ${parsed.data.reference_note}`.trim(),
      amountNpr: delta,
      referenceId: inv,
      recordedBy: req.staff!.email,
    });
    return inv;
  });

  try {
    const invoice = tx.immediate();
    void dispatchPaymentEmail({
      reservationId: parsed.data.reservation_id,
      invoiceNumber: invoice,
      amountNpr: parsed.data.amount_npr,
      paymentType: parsed.data.payment_type,
      method: parsed.data.method,
    });
    emitStaffNotification({
      category: 'payment',
      severity: 'info',
      title: `Payment Recorded: ${invoice}`,
      message: `NPR ${parsed.data.amount_npr.toLocaleString()} (${parsed.data.method}) recorded by ${req.staff!.full_name}`,
      targetModule: 'finance',
      entityType: 'payment',
      entityId: invoice,
    });
    logAudit(req.staff, 'record_payment', 'payment', parsed.data.reservation_id, { ...parsed.data, invoice });
    res.status(201).json({ invoice_number: invoice });
  } catch (err) {
    res.status(400).json({ error: { code: 'PAYMENT_FAILED', message: err instanceof Error ? err.message : 'Payment error' } });
  }
});

// CMS, Hotel Settings & Media Library
app.patch('/api/v1/admin/settings', requireAuth, requirePermission('settings:manage'), (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    tagline: z.string().max(120).optional(),
    address: z.string().max(250).optional(),
    phone_primary: z.string().max(40).optional(),
    phone_front_desk: z.string().max(40).optional(),
    whatsapp: z.string().max(40).optional(),
    email: z.string().email().optional(),
    checkin_time: z.string().max(10).optional(),
    checkout_time: z.string().max(10).optional(),
    tax_rate_percent: z.number().min(0).max(50).optional(),
    service_charge_percent: z.number().min(0).max(30).optional(),
    tax_requires_confirmation: z.boolean().optional(),
    wifi_ssid: z.string().max(80).optional(),
    wifi_instructions: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid settings.' } });

  const d = parsed.data;
  db.prepare(`
    UPDATE hotel_settings SET
      name = COALESCE(?, name),
      tagline = COALESCE(?, tagline),
      address = COALESCE(?, address),
      phone_primary = COALESCE(?, phone_primary),
      phone_front_desk = COALESCE(?, phone_front_desk),
      whatsapp = COALESCE(?, whatsapp),
      email = COALESCE(?, email),
      checkin_time = COALESCE(?, checkin_time),
      checkout_time = COALESCE(?, checkout_time),
      tax_rate_percent = COALESCE(?, tax_rate_percent),
      service_charge_percent = COALESCE(?, service_charge_percent),
      tax_requires_confirmation = COALESCE(?, tax_requires_confirmation),
      wifi_ssid = COALESCE(?, wifi_ssid),
      wifi_instructions = COALESCE(?, wifi_instructions),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(
    d.name ?? null, d.tagline ?? null, d.address ?? null, d.phone_primary ?? null,
    d.phone_front_desk ?? null, d.whatsapp ?? null, d.email ?? null,
    d.checkin_time ?? null, d.checkout_time ?? null,
    d.tax_rate_percent ?? null, d.service_charge_percent ?? null,
    d.tax_requires_confirmation !== undefined ? (d.tax_requires_confirmation ? 1 : 0) : null,
    d.wifi_ssid ?? null, d.wifi_instructions ?? null
  );
  logAudit(req.staff, 'update_hotel_settings', 'hotel_settings', 1);
  res.json({ data: db.prepare(`SELECT * FROM hotel_settings WHERE id = 1`).get() });
});

app.get('/api/v1/admin/cms/sections', requireAuth, requirePermission('cms:write'), (req, res) => {
  const pageSlug = req.query.page ? String(req.query.page) : null;
  const rows = (pageSlug
    ? db.prepare(`SELECT * FROM cms_sections WHERE page_slug = ? ORDER BY sort_order ASC`).all(pageSlug)
    : db.prepare(`SELECT * FROM cms_sections ORDER BY page_slug ASC, sort_order ASC`).all()) as Record<string, unknown>[];
  res.json({
    data: rows.map((r) => ({
      ...r,
      visible: Boolean(r.visible),
      content: JSON.parse(String(r.content_json || '{}')),
    })),
  });
});

app.post('/api/v1/admin/cms/sections', requireAuth, requirePermission('cms:write'), (req, res) => {
  const schema = z.object({
    id: z.string().min(2).max(60).optional(),
    page_slug: z.string().min(1).max(60),
    block_type: z.string().min(2).max(40),
    sort_order: z.number().int().default(10),
    visible: z.boolean().default(true),
    status: z.enum(['draft', 'in_review', 'approved', 'published', 'scheduled']).default('draft'),
    scheduled_at: z.string().nullable().optional(),
    content: z.record(z.string(), z.unknown()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid CMS block.' } });

  const id = parsed.data.id || `sec-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const prevSection = db.prepare(`SELECT * FROM cms_sections WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (prevSection) {
    const verRow = db.prepare(`SELECT COALESCE(MAX(version_number), 0) as v FROM cms_versions WHERE entity_type = 'section' AND entity_id = ?`).get(id) as { v: number };
    db.prepare(`INSERT INTO cms_versions (entity_type, entity_id, version_number, snapshot_json, saved_by) VALUES ('section', ?, ?, ?, ?)`).run(
      id, Number(verRow?.v || 0) + 1, JSON.stringify(prevSection), req.staff!.email
    );
  }
  const cleanContent = sanitizeCmsContentObject(parsed.data.content);
  db.prepare(`
    INSERT INTO cms_sections (id, page_slug, block_type, sort_order, visible, status, scheduled_at, content_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      sort_order = excluded.sort_order,
      visible = excluded.visible,
      status = excluded.status,
      scheduled_at = excluded.scheduled_at,
      content_json = excluded.content_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    id,
    parsed.data.page_slug,
    parsed.data.block_type,
    parsed.data.sort_order,
    parsed.data.visible ? 1 : 0,
    parsed.data.status,
    parsed.data.scheduled_at ?? null,
    JSON.stringify(cleanContent)
  );
  logAudit(req.staff, 'upsert_cms_section', 'cms_section', id);
  res.json({ id });
});

app.delete('/api/v1/admin/cms/sections/:id', requireAuth, requirePermission('cms:write'), (req, res) => {
  db.prepare(`DELETE FROM cms_sections WHERE id = ?`).run(String(req.params.id));
  logAudit(req.staff, 'delete_cms_section', 'cms_section', req.params.id);
  res.json({ ok: true });
});

// Third-Party Integrations Admin
app.get('/api/v1/admin/integrations', requireAuth, requirePermission('integrations:manage'), (_req, res) => {
  const providers = (db.prepare(`SELECT * FROM integration_providers ORDER BY id ASC`).all() as Record<string, unknown>[]).map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    status: p.status,
    sync_direction: p.sync_direction,
    source_of_truth: p.source_of_truth,
    base_url: p.base_url,
    has_credentials: Boolean(p.encrypted_credentials),
    last_sync_at: p.last_sync_at,
    next_sync_at: p.next_sync_at,
    last_error: p.last_error,
  }));
  const mappings = db.prepare(`SELECT * FROM external_id_mappings ORDER BY id DESC LIMIT 100`).all();
  const jobs = db.prepare(`SELECT * FROM sync_jobs ORDER BY id DESC LIMIT 30`).all();
  const logs = db.prepare(`SELECT * FROM integration_logs ORDER BY id DESC LIMIT 50`).all();
  res.json({ providers, mappings, jobs, logs });
});

app.post('/api/v1/admin/integrations/:providerId/configure', requireAuth, requirePermission('integrations:manage'), (req, res) => {
  const schema = z.object({
    base_url: z.string().max(300).default(''),
    api_key: z.string().max(500).optional(),
    webhook_secret: z.string().max(300).optional(),
    sync_direction: z.enum(['inbound', 'outbound', 'bidirectional']).default('bidirectional'),
    source_of_truth: z.enum(['internal_hms', 'external_provider']).default('internal_hms'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid configuration.' } });

  try {
    configureProviderCredentials({
      providerId: String(req.params.providerId),
      baseUrl: parsed.data.base_url,
      apiKey: parsed.data.api_key,
      webhookSecret: parsed.data.webhook_secret,
      syncDirection: parsed.data.sync_direction,
      sourceOfTruth: parsed.data.source_of_truth,
      actor: req.staff!.email,
    });
    logAudit(req.staff, 'configure_integration', 'integration', req.params.providerId);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: { code: 'CONFIG_ERROR', message: err instanceof Error ? err.message : 'Config error' } });
  }
});

app.post('/api/v1/admin/integrations/:providerId/test', requireAuth, requirePermission('integrations:manage'), async (req, res) => {
  try {
    const result = await testProviderConnection(String(req.params.providerId), req.staff!.email);
    res.json(result);
  } catch (err) {
    res.status(400).json({ connected: false, message: err instanceof Error ? err.message : 'Test failed' });
  }
});

app.post('/api/v1/admin/integrations/:providerId/sync', requireAuth, requirePermission('integrations:manage'), (req, res) => {
  try {
    const out = runCanonicalReconciliation(String(req.params.providerId), req.staff!.email);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: { code: 'SYNC_BLOCKED', message: err instanceof Error ? err.message : 'Sync failed' } });
  }
});

app.post('/api/v1/admin/integrations/:providerId/mappings', requireAuth, requirePermission('integrations:manage'), (req, res) => {
  const schema = z.object({
    entity_type: z.enum(['property', 'room_type', 'room', 'rate_plan', 'reservation', 'guest']),
    internal_id: z.string().min(1),
    external_id: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid mapping.' } });
  db.prepare(`
    INSERT INTO external_id_mappings (provider_id, entity_type, internal_id, external_id, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(provider_id, entity_type, internal_id) DO UPDATE SET external_id = excluded.external_id, updated_at = CURRENT_TIMESTAMP
  `).run(String(req.params.providerId), parsed.data.entity_type, parsed.data.internal_id, parsed.data.external_id);
  res.status(201).json({ ok: true });
});

// Staff, RBAC, Audit Logs, API Keys & Notifications
app.get('/api/v1/admin/staff', requireAuth, requirePermission('staff:manage'), (req, res) => {
  const users = db.prepare(`SELECT id, full_name, email, role, active, created_at FROM staff_users ORDER BY id ASC`).all();
  const audits = db.prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100`).all();
  const keys =
    req.staff?.role === 'super_admin'
      ? db.prepare(`SELECT id, name, key_prefix, scopes, active, created_by, last_used_at, created_at FROM api_keys ORDER BY id DESC`).all()
      : [];
  const outbox = db.prepare(`SELECT * FROM notification_outbox ORDER BY id DESC LIMIT 50`).all();
  res.json({ users, audits, api_keys: keys, notification_outbox: outbox });
});

app.post('/api/v1/admin/staff', requireAuth, requirePermission('staff:manage'), (req, res) => {
  const schema = z.object({
    full_name: z.string().min(2).max(100),
    email: z.string().email(),
    role: z.enum([
      'super_admin', 'owner', 'manager', 'front_office_manager', 'reception', 'booking_manager',
      'housekeeping', 'maintenance', 'restaurant_manager', 'kitchen_head', 'restaurant_junior',
      'accountant', 'content_editor', 'marketing', 'viewer',
    ]),
    password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid name, email, role, and 8+ char password required.' } });

  try {
    const info = db.prepare(`
      INSERT INTO staff_users (full_name, email, role, password_hash, active)
      VALUES (?, ?, ?, ?, 1)
    `).run(parsed.data.full_name.trim(), parsed.data.email.trim().toLowerCase(), parsed.data.role, hashPassword(parsed.data.password));
    logAudit(req.staff, 'create_staff', 'staff_user', Number(info.lastInsertRowid), { role: parsed.data.role });
    res.status(201).json({ id: info.lastInsertRowid });
  } catch {
    res.status(409).json({ error: { code: 'DUPLICATE_EMAIL', message: 'Staff email already exists.' } });
  }
});

app.post('/api/v1/admin/api-keys', requireAuth, requirePermission('api_keys:manage'), (req, res) => {
  if (req.staff?.role !== 'super_admin') {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'API key generation is restricted to Super Admin.' } });
  }
  const name = String(req.body?.name || 'External Partner Key').slice(0, 80);
  const scopes = String(req.body?.scopes || 'availability:read,bookings:write').slice(0, 200);
  const rawKey = `hap_live_${crypto.randomBytes(20).toString('hex')}`;
  const prefix = rawKey.slice(0, 16);
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

  db.prepare(`INSERT INTO api_keys (name, key_prefix, key_hash, scopes, created_by) VALUES (?, ?, ?, ?, ?)`).run(
    name, prefix, keyHash, scopes, req.staff!.email
  );
  logAudit(req.staff, 'create_api_key', 'api_key', prefix, { name, scopes });
  // Returned only once at creation time
  res.status(201).json({ key: rawKey, prefix, name, scopes });
});

// Register extended CMS, Media Upload, Reports, Staff & Owner Checklist APIs
const authHelpers = {
  getStaffFromRequest,
  requireAuth,
  requirePermission,
  logAudit,
  rateLimit,
};
registerExtendedRoutes(app, authHelpers);
registerVisualCmsAndHmsRoutes(app, authHelpers);
registerReviewsAndAutomationRoutes(app, authHelpers);
registerInventoryAndMobileOpsRoutes(app, authHelpers);
registerFinalPhaseRoutes(app, authHelpers);
registerTouchAndPortalRoutes(app, authHelpers);
registerWifiRoutes(app, authHelpers);
registerFullOpsRoutes(app, authHelpers);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.' } });
});

// ==========================================
// VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD) WITH SSR SEO INJECTION
// ==========================================
async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay {}
`);
    });
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/node_modules/') &&
        !req.path.startsWith('/uploads/') &&
        !path.extname(req.path) &&
        req.accepts(['html', 'json']) === 'html'
      ) {
        try {
          const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
          const rawLang = String(req.query.lang || 'en');
          const reqLang = (['en', 'ne', 'hi'].includes(rawLang) ? rawLang : 'en') as 'en' | 'ne' | 'hi';
          const finalHtml = injectSeoIntoHtml(transformed, req.path, reqLang, baseUrl);
          return res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          return next(err);
        }
      }
      return next();
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
        const rawLang = String(req.query.lang || 'en');
        const reqLang = (['en', 'ne', 'hi'].includes(rawLang) ? rawLang : 'en') as 'en' | 'ne' | 'hi';
        const finalHtml = injectSeoIntoHtml(rawHtml, req.path, reqLang, baseUrl);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } else {
        res.status(404).send('Production build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hotel Ananda Pashupati Platform running on http://0.0.0.0:${PORT}`);
    startAutomationScheduler();
  });
}

startServer();
