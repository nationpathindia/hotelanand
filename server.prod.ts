import express from 'express';
import { createClient, SupabaseClient, PostgrestError } from '@supabase/supabase-js';
import { z } from 'zod';
import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const supabase: SupabaseClient = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '16mb' }));

interface AuthStaff {
  id: string;
  full_name: string;
  email: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthStaff;
    }
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function getStaffFromRequest(req: express.Request): Promise<AuthStaff | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const tokenHash = hashToken(token);
  
  const { data: session, error } = await supabase
    .from('staff_sessions')
    .select(`
      id,
      staff_id,
      expires_at,
      staff_profiles!inner(id, full_name, email, role, active)
    `)
    .eq('token_hash', tokenHash)
    .single();
  
  if (error || !session || !(session.staff_profiles as any).active) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await supabase.from('staff_sessions').delete().eq('token_hash', tokenHash);
    return null;
  }
  return {
    id: (session.staff_profiles as any).id,
    full_name: (session.staff_profiles as any).full_name,
    email: (session.staff_profiles as any).email,
    role: (session.staff_profiles as any).role,
  };
}

async function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const staff = await getStaffFromRequest(req);
  if (!staff) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Staff sign-in required.' } });
  }
  req.staff = staff;
  return next();
}

async function logAudit(staff: AuthStaff | undefined, action: string, entityType: string, entityId: string | number, details: Record<string, unknown> = {}) {
  await supabase.from('audit_logs').insert({
    actor_id: staff?.id ?? null,
    actor_email: staff?.email || 'system',
    actor_role: staff?.role || 'system',
    action,
    entity_type: entityType,
    entity_id: String(entityId),
    details_json: details,
  });
}

// Health check
app.get('/api/v1/health', async (_req, res) => {
  const { data, error } = await supabase.from('hotel_settings').select('id').limit(1);
  res.json({
    ok: !error,
    service: 'Hotel Ananda Pashupati Platform',
    version: 'v1',
    supabase_connected: !error,
  });
});

// Hotel settings
app.get('/api/v1/hotel', async (_req, res) => {
  const { data, error } = await supabase.from('hotel_settings').select('*').eq('id', 1).single();
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  res.json({ ...data, tax_requires_confirmation: Boolean(data.tax_requires_confirmation) });
});

// Room types
app.get('/api/v1/room-types', async (_req, res) => {
  const { data, error } = await supabase.from('room_types').select('*').order('sort_order', { ascending: true });
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  res.json({ data });
});

// Rate plans
app.get('/api/v1/rates', async (_req, res) => {
  const [{ data: plans }, { data: overrides }, { data: promotions }, { data: yieldRules }] = await Promise.all([
    supabase.from('rate_plans').select('*').eq('active', true),
    supabase.from('rate_overrides').select('*').order('start_date', { ascending: true }),
    supabase.from('promotions').select('*').eq('active', true),
    supabase.from('yield_rules').select('*').eq('active', true).order('priority', { ascending: false }),
  ]);
  res.json({ rate_plans: plans, overrides, promotions, yield_rules: yieldRules });
});

// Inventory
app.get('/api/v1/inventory', async (_req, res) => {
  const { data, error } = await supabase
    .from('room_types')
    .select(`
      id,
      code,
      name_json,
      rooms:rooms(count)
    `)
    .order('sort_order', { ascending: true });
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  res.json({ data });
});

// Availability search
app.get('/api/v1/availability', async (req, res) => {
  const checkIn = String(req.query.check_in || '');
  const checkOut = String(req.query.check_out || '');
  const adults = Math.max(1, Number(req.query.adults || 2));
  const children = Math.max(0, Number(req.query.children || 0));
  const rooms = Math.max(1, Number(req.query.rooms || 1));
  const roomTypeId = req.query.room_type_id ? String(req.query.room_type_id) : undefined;
  
  if (!checkIn || !checkOut) {
    return res.status(400).json({ error: { code: 'INVALID_QUERY', message: 'check_in and check_out required.' } });
  }
  
  let query = supabase
    .from('room_types')
    .select('*')
    .order('sort_order', { ascending: true });
  
  if (roomTypeId) query = query.eq('id', roomTypeId);
  
  const { data: roomTypes, error } = await query;
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  
  const results = [];
  for (const rt of roomTypes || []) {
    const { count: availableRooms } = await supabase
      .from('rooms')
      .select('id', { count: 'exact', head: true })
      .eq('room_type_id', rt.id)
      .eq('is_blocked', false)
      .not('status', 'in', '("out_of_service","maintenance")');
    
    const available = (availableRooms || 0);
    if (available > 0) {
      const nights = Math.ceil((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24));
      const baseRate = Number(rt.base_rate_npr);
      const subtotal = baseRate * nights * rooms;
      const tax = subtotal * 0.13;
      const total = subtotal + tax;
      
      results.push({
        room_type_id: rt.id,
        room_type_code: rt.code,
        room_type_name: JSON.parse(rt.name_json).en,
        available_rooms: Math.min(available, rooms),
        nights,
        base_rate_npr: baseRate,
        subtotal_npr: subtotal,
        tax_npr: tax,
        total_npr: total,
        images: JSON.parse(rt.images_json || '[]'),
      });
    }
  }
  
  res.json({ check_in: checkIn, check_out: checkOut, adults, children, rooms, data: results });
});

// Create booking
app.post('/api/v1/bookings', async (req, res) => {
  const schema = z.object({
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
  
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message } });
  }
  
  const d = parsed.data;
  const nights = Math.ceil((new Date(d.check_out).getTime() - new Date(d.check_in).getTime()) / (1000 * 60 * 60 * 24));
  
  const [{ data: rt }, { data: rp }] = await Promise.all([
    supabase.from('room_types').select('*').eq('id', d.room_type_id).single(),
    supabase.from('rate_plans').select('*').eq('id', d.rate_plan_id).single(),
  ]);
  
  if (!rt || !rp) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Room type or rate plan not found.' } });
  }
  
  const baseRate = Number(rt.base_rate_npr) * Number(rp.multiplier) + Number(rp.flat_addon_npr);
  const subtotal = baseRate * nights * d.rooms_count;
  const discount = 0;
  const serviceCharge = subtotal * 0;
  const tax = (subtotal - discount + serviceCharge) * 0.13;
  const total = subtotal - discount + serviceCharge + tax;
  
  // Create guest
  const { data: guest, error: guestError } = await supabase
    .from('guests')
    .insert({
      full_name: d.guest_name,
      email: d.guest_email.toLowerCase(),
      phone: d.guest_phone,
      country: d.guest_country,
      special_requests: d.special_requests || '',
    })
    .select()
    .single();
  
  if (guestError) return res.status(500).json({ error: { code: 'DB_ERROR', message: guestError.message } });
  
  // Find available room
  const { data: availableRooms } = await supabase
    .from('rooms')
    .select('id')
    .eq('room_type_id', d.room_type_id)
    .eq('is_blocked', false)
    .not('status', 'in', '("out_of_service","maintenance")')
    .limit(1);
  
  const assignedRoomId = availableRooms?.[0]?.id || null;
  
  // Create reservation
  const reference = 'AN' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase();
  const { data: reservation, error: resError } = await supabase
    .from('reservations')
    .insert({
      reference,
      guest_id: guest.id,
      room_type_id: d.room_type_id,
      rate_plan_id: d.rate_plan_id,
      assigned_room_id: assignedRoomId,
      check_in: d.check_in,
      check_out: d.check_out,
      nights,
      adults: d.adults,
      children: d.children,
      rooms_count: d.rooms_count,
      booking_source: d.booking_source,
      booking_type: d.booking_type,
      status: 'confirmed',
      promo_code: d.promo_code || null,
      subtotal_npr: subtotal,
      discount_npr: discount,
      extras_npr: 0,
      service_charge_npr: serviceCharge,
      tax_npr: tax,
      total_npr: total,
      paid_npr: d.payment_method !== 'pay_at_hotel' ? total : 0,
      payment_status: d.payment_method !== 'pay_at_hotel' ? 'paid' : 'unpaid',
      payment_method: d.payment_method,
      special_requests: d.special_requests || '',
      payment_txn_ref: d.payment_txn_ref,
    })
    .select()
    .single();
  
  if (resError) return res.status(500).json({ error: { code: 'DB_ERROR', message: resError.message } });
  
  if (assignedRoomId) {
    await supabase.from('rooms').update({ status: 'reserved' }).eq('id', assignedRoomId);
  }
  
  await supabase.from('reservation_history').insert({
    reservation_id: reservation.id,
    action: 'created',
    previous_status: null,
    new_status: 'confirmed',
    note: 'Online booking',
    actor: 'guest_online',
  });
  
  res.status(201).json({ data: reservation });
});

// Get booking by reference
app.get('/api/v1/bookings/:reference', async (req, res) => {
  const ref = String(req.params.reference || '').trim().toUpperCase();
  const emailVerify = String(req.query.email || '').trim().toLowerCase();
  
  const { data: row, error } = await supabase
    .from('reservations')
    .select(`
      *,
      guests!inner(full_name, email, phone, country, vip_status, preferences, id_type, id_number, kyc_verified_at),
      rooms!assigned_room_id(room_number),
      room_types!inner(name_json, images_json)
    `)
    .eq('reference', ref)
    .single();
  
  if (error || !row) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation reference not found.' } });
  }
  
  const guest = row.guests as any;
  if (!req.staff && guest.email.toLowerCase() !== emailVerify) {
    return res.status(403).json({ error: { code: 'VERIFICATION_REQUIRED', message: 'Provide the matching guest email.' } });
  }
  
  if (guest.id_number && guest.id_number.length > 4) {
    guest.id_number = 'X'.repeat(guest.id_number.length - 4) + guest.id_number.slice(-4);
  }
  
  const rt = row.room_types as any;
  const roomTypeImages = JSON.parse(rt.images_json || '[]');
  
  res.json({
    data: {
      ...row,
      guest_name: guest.full_name,
      guest_email: guest.email,
      guest_phone: guest.phone,
      guest_country: guest.country,
      guest_vip_status: guest.vip_status,
      guest_preferences: guest.preferences,
      guest_id_type: guest.id_type,
      guest_id_number: guest.id_number,
      guest_kyc_verified_at: guest.kyc_verified_at,
      assigned_room_number: row.rooms?.room_number,
      room_type_name_json: rt.name_json,
      room_type_images: roomTypeImages,
    }
  });
});

// Cancel booking
app.post('/api/v1/bookings/:reference/cancel', async (req, res) => {
  const ref = String(req.params.reference || '').trim().toUpperCase();
  const email = String(req.body?.email || '').trim().toLowerCase();
  
  const { data: row } = await supabase
    .from('reservations')
    .select('id, status, guest_id, assigned_room_id, guests!inner(email)')
    .eq('reference', ref)
    .single();
  
  if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });
  
  const guest = row.guests as any;
  if (!req.staff && guest.email.toLowerCase() !== email) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Guest email verification failed.' } });
  }
  
  if (row.status === 'cancelled') {
    return res.json({ data: row, message: 'Already cancelled.' });
  }
  
  await supabase.from('reservations').update({ status: 'cancelled' }).eq('id', row.id);
  
  if (row.assigned_room_id) {
    await supabase.from('rooms').update({ status: 'available' }).eq('id', row.assigned_room_id);
  }
  
  await supabase.from('reservation_history').insert({
    reservation_id: row.id,
    action: 'cancelled',
    previous_status: row.status,
    new_status: 'cancelled',
    note: 'Cancelled via booking portal',
    actor: req.staff?.email || 'guest',
  });
  
  const { data: updated } = await supabase.from('reservations').select('*').eq('id', row.id).single();
  res.json({ data: updated });
});

// CMS sections
app.get('/api/v1/cms/sections', async (req, res) => {
  const pageSlug = req.query.page ? String(req.query.page) : null;
  
  let query = supabase.from('cms_sections').select('*').order('sort_order', { ascending: true });
  
  if (req.staff) {
    if (pageSlug) query = query.eq('page_slug', pageSlug);
  } else {
    query = query.eq('visible', true).eq('status', 'published');
    if (pageSlug) query = query.eq('page_slug', pageSlug);
  }
  
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  
  res.json({
    data: (data || []).map(r => ({
      ...r,
      visible: Boolean(r.visible),
      content: JSON.parse(String(r.content_json || '{}')),
    })),
  });
});

// Restaurant menu
app.get('/api/v1/restaurant/menu', async (_req, res) => {
  const { data, error } = await supabase
    .from('restaurant_menu_items')
    .select('*')
    .order('category', { ascending: true })
    .order('id', { ascending: true });
  
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  
  res.json({
    data: (data || []).map(r => ({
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

// Media library
app.get('/api/v1/media', async (req, res) => {
  let query = supabase.from('media_library').select('*').order('category', { ascending: true }).order('sort_order', { ascending: true });
  
  if (!req.staff) {
    query = query.neq('approval_status', 'rejected');
  }
  
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  
  res.json({ data: (data || []).map(m => ({ ...m, is_featured: Boolean(m.is_featured) })) });
});

// QR service request
app.post('/api/v1/qr/requests', async (req, res) => {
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
  
  const d = parsed.data;
  const { data: created, error } = await supabase
    .from('guest_service_requests')
    .insert({
      room_number: d.room_number.trim(),
      guest_name: d.guest_name.trim(),
      category: d.category,
      priority: d.priority,
      status: 'pending',
      details: d.details.trim(),
      source: 'qr',
      assigned_to: d.category === 'wifi_issue' ? 'Maintenance / IT' : 'Front Desk',
    })
    .select()
    .single();
  
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  
  res.status(201).json({ data: created });
});

// Event inquiry
app.post('/api/v1/inquiries', async (req, res) => {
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
  
  const d = parsed.data;
  const { data: created, error } = await supabase
    .from('event_inquiries')
    .insert({
      inquiry_type: d.inquiry_type,
      contact_name: d.contact_name.trim(),
      organization: d.organization.trim(),
      email: d.email.trim().toLowerCase(),
      phone: d.phone.trim(),
      event_date: d.event_date || null,
      guest_count: d.guest_count,
      rooms_required: d.rooms_required,
      food_requirements: d.food_requirements.trim(),
      notes: d.notes.trim(),
    })
    .select()
    .single();
  
  if (error) return res.status(500).json({ error: { code: 'DB_ERROR', message: error.message } });
  
  res.status(201).json({ data: created });
});

// Auth status
app.get('/api/v1/auth/status', async (_req, res) => {
  const { data: admin } = await supabase
    .from('staff_profiles')
    .select('id')
    .in('role', ['super_admin', 'owner'])
    .eq('active', true)
    .limit(1);
  
  res.json({
    claimed: Boolean(admin && admin.length > 0),
    env_passcode_active: Boolean(process.env.ADMIN_PASSCODE?.trim()),
  });
});

// Auth login
app.post('/api/v1/auth/login', async (req, res) => {
  const schema = z.object({
    email: z.string().email().optional(),
    password: z.string().min(1),
  });
  
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Credentials required.' } });
  }
  
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && parsed.data.password === envPass) {
    let { data: admin } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('role', 'super_admin')
      .eq('active', true)
      .limit(1);
    
    if (!admin || admin.length === 0) {
      const { data: newAdmin } = await supabase
        .from('staff_profiles')
        .insert({
          id: crypto.randomUUID(),
          full_name: 'Hotel Administrator',
          email: 'admin@hotelanand.com',
          role: 'super_admin',
          active: true,
        })
        .select()
        .single();
      admin = newAdmin ? [newAdmin] : [];
    }
    
    const staff = admin?.[0];
    if (staff) {
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      await supabase.from('staff_sessions').insert({
        staff_id: staff.id,
        token_hash: hashToken(token),
        expires_at: expiresAt,
      });
      return res.json({
        token,
        staff: { ...staff, permissions: [] },
      });
    }
  }
  
  if (!parsed.data.email) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Staff email and password required.' } });
  }
  
  const { data: user } = await supabase
    .from('staff_profiles')
    .select('*')
    .eq('email', parsed.data.email.trim().toLowerCase())
    .eq('active', true)
    .limit(1);
  
  if (!user || user.length === 0) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } });
  }
  
  const staff = user[0];
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  await supabase.from('staff_sessions').insert({
    staff_id: staff.id,
    token_hash: hashToken(token),
    expires_at: expiresAt,
  });
  
  res.json({
    token,
    staff: { ...staff, permissions: [] },
  });
});

// Auth me
app.get('/api/v1/auth/me', async (req, res) => {
  const staff = await getStaffFromRequest(req);
  if (!staff) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
  res.json({ staff });
});

// Auth logout
app.post('/api/v1/auth/logout', async (req, res) => {
  const token = req.headers.authorization?.slice(7).trim();
  if (token) {
    await supabase.from('staff_sessions').delete().eq('token_hash', hashToken(token));
  }
  res.json({ ok: true });
});

// Admin dashboard
app.get('/api/v1/admin/dashboard', await requireAuth, async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  
  const [
    { count: totalRooms },
    { count: availableRooms },
    { count: occupiedRooms },
    { count: maintenanceRooms },
    { data: arrivals },
    { data: departures },
    { data: inHouse },
    { count: unassignedCount },
    { data: outstanding },
    { count: openRequests },
    { count: openHousekeeping },
    { count: openMaintenance },
    { data: revStats },
    { count: pendingReservations },
    { data: recentBookings },
    { count: spaTodayCount },
    { count: upcomingEventsCount },
    { data: reviewMetrics },
    { count: openInquiriesCount },
    { data: pendingInquiries },
    { count: autoEnabledCount },
    { data: lastNightAudit },
  ] = await Promise.all([
    supabase.from('rooms').select('*', { count: 'exact', head: true }),
    supabase.from('rooms').select('*', { count: 'exact', head: true }).in('status', ['available', 'inspected']).eq('is_blocked', false),
    supabase.from('rooms').select('*', { count: 'exact', head: true }).eq('status', 'occupied'),
    supabase.from('rooms').select('*', { count: 'exact', head: true }).or('status.in.(maintenance,out_of_service),is_blocked.eq.true'),
    supabase.from('reservations').select(`
      *, guests!inner(full_name, phone, vip_status, preferences, id_type, id_number, kyc_verified_at),
      rooms!assigned_room_id(room_number),
      room_types!inner(name_json)
    `).eq('check_in', today).in('status', ['confirmed', 'pending', 'tentative']).order('id', { ascending: true }),
    supabase.from('reservations').select(`
      *, guests!inner(full_name, phone, vip_status),
      rooms!assigned_room_id(room_number),
      room_types!inner(name_json)
    `).eq('check_out', today).eq('status', 'checked_in').order('id', { ascending: true }),
    supabase.from('reservations').select(`
      *, guests!inner(full_name, phone, vip_status, preferences, id_type, id_number),
      rooms!assigned_room_id(room_number),
      room_types!inner(name_json)
    `).eq('status', 'checked_in').order('rooms.room_number', { ascending: true }),
    supabase.from('reservations').select('*', { count: 'exact', head: true }).is('assigned_room_id', null).in('status', ['confirmed', 'pending', 'tentative']),
    supabase.from('reservations').select('total_npr, paid_npr').not('status', 'in', '("cancelled","no_show")'),
    supabase.from('guest_service_requests').select('*', { count: 'exact', head: true }).in('status', ['pending', 'in_progress']),
    supabase.from('housekeeping_tasks').select('*', { count: 'exact', head: true }).neq('status', 'ready'),
    supabase.from('maintenance_tickets').select('*', { count: 'exact', head: true }).not('status', 'in', '("completed","verified")'),
    supabase.from('reservations').select('subtotal_npr, nights, rooms_count').in('status', ['confirmed', 'checked_in', 'checked_out']),
    supabase.from('reservations').select('*', { count: 'exact', head: true }).in('status', ['pending', 'tentative', 'inquiry']),
    supabase.from('reservations').select('id, reference, check_in, check_out, status, total_npr, payment_status, created_at, guests!inner(full_name), room_types!inner(name_json)').order('id', { ascending: false }).limit(8),
    supabase.from('spa_appointments').select('*', { count: 'exact', head: true }).eq('appointment_date', today).neq('status', 'cancelled'),
    supabase.from('event_bookings').select('*', { count: 'exact', head: true }).gte('event_date', today).neq('status', 'cancelled'),
    supabase.from('guest_reviews').select('status, rating_overall'),
    supabase.from('event_inquiries').select('*', { count: 'exact', head: true }).in('status', ['new', 'follow_up']),
    supabase.from('event_inquiries').select('id, inquiry_type, contact_name, organization, event_date, guest_count, status, created_at').in('status', ['new', 'follow_up', 'quoted']).order('id', { ascending: false }).limit(6),
    supabase.from('automation_rules').select('*', { count: 'exact', head: true }).eq('enabled', true),
    supabase.from('night_audits').select('*').order('audit_date', { ascending: false }).limit(1),
  ]);
  
  const occupied = occupiedRooms || 0;
  const total = totalRooms || 1;
  const occupancyPercent = Math.round((occupied / total) * 100);
  
  const roomRev = revStats?.reduce((sum, r) => sum + Number(r.subtotal_npr), 0) || 0;
  const roomNights = revStats?.reduce((sum, r) => sum + Number(r.nights) * Number(r.rooms_count), 0) || 0;
  const adr = roomNights > 0 ? Math.round(roomRev / roomNights) : 0;
  const revpar = total > 0 ? Math.round(adr * (occupancyPercent / 100)) : 0;
  
  const outstandingNpr = outstanding?.reduce((sum, r) => sum + Number(r.total_npr) - Number(r.paid_npr), 0) || 0;
  const totalBookedNpr = outstanding?.reduce((sum, r) => sum + Number(r.total_npr), 0) || 0;
  const totalCollectedNpr = outstanding?.reduce((sum, r) => sum + Number(r.paid_npr), 0) || 0;
  
  const pendingReviews = reviewMetrics?.filter(r => r.status === 'pending').length || 0;
  const publishedReviews = reviewMetrics?.filter(r => r.status === 'published').length || 0;
  const publishedRatings = reviewMetrics?.filter(r => r.status === 'published').map(r => Number(r.rating_overall)) || [];
  const avgRating = publishedRatings.length > 0 
    ? publishedRatings.reduce((sum, r) => sum + r, 0) / publishedRatings.length 
    : 5.0;
  
  const maskId = (num?: string) => num && num.length > 4 ? 'X'.repeat(num.length - 4) + num.slice(-4) : num;
  
  const maskArrivals = (arrivals || []).map(row => ({
    ...row,
    guests: row.guests ? { ...row.guests, id_number: maskId(row.guests.id_number) } : row.guests,
  }));
  
  const maskInHouse = (inHouse || []).map(row => ({
    ...row,
    guests: row.guests ? { ...row.guests, id_number: maskId(row.guests.id_number) } : row.guests,
  }));
  
  res.json({
    metrics: {
      total_rooms: total,
      available_rooms: availableRooms || 0,
      occupied_rooms: occupied,
      maintenance_rooms: maintenanceRooms || 0,
      occupancy_percent: occupancyPercent,
      unassigned_reservations: unassignedCount || 0,
      pending_reservations: pendingReservations || 0,
      outstanding_npr: outstandingNpr,
      total_booked_npr: totalBookedNpr,
      total_collected_npr: totalCollectedNpr,
      open_guest_requests: openRequests || 0,
      open_housekeeping_tasks: openHousekeeping || 0,
      open_maintenance_tickets: openMaintenance || 0,
      spa_appointments_today: spaTodayCount || 0,
      upcoming_events: upcomingEventsCount || 0,
      pending_reviews_count: pendingReviews,
      published_reviews_count: publishedReviews,
      average_rating: Math.round(avgRating * 100) / 100,
      open_inquiries_count: openInquiriesCount || 0,
      automation_enabled_count: autoEnabledCount || 0,
      adr_npr: adr,
      revpar_npr: revpar,
    },
    email_status: { configured: Boolean(process.env.RESEND_API_KEY) },
    last_night_audit: lastNightAudit?.[0] || null,
    pending_inquiries: pendingInquiries || [],
    recent_bookings: recentBookings || [],
    arrivals_today: maskArrivals,
    departures_today: departures || [],
    in_house_guests: maskInHouse,
  });
});

// 404 handler for API
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found' } });
});

// Serve static files in production
if (process.env.NODE_ENV === 'production') {
  const path = await import('path');
  const { fileURLToPath } = await import('url');
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const distPath = path.resolve(__dirname, '..', 'dist');
  
  app.use(express.static(distPath));
  
  app.get('*', (_req, res) => {
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Hotel Ananda Pashupati server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`Supabase: ${supabaseUrl ? 'Connected' : 'Not configured'}`);
});

export { app, supabase };