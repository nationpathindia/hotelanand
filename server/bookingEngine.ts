import crypto from 'crypto';
import type {
  AvailabilityResult,
  LanguageCode,
  LocalizedText,
  RatePlan,
  RoomType,
  YieldMatchedRuleSummary,
} from '../src/types/hospitality.ts';
import { db } from './db.ts';
import { evaluateDynamicRateForDate } from './yieldEngine.ts';

function parseLocalized(jsonStr: string): LocalizedText {
  try {
    const parsed = JSON.parse(jsonStr);
    return {
      en: parsed.en || '',
      ne: parsed.ne || parsed.en || '',
      hi: parsed.hi || parsed.en || '',
    };
  } catch {
    return { en: '', ne: '', hi: '' };
  }
}

export function getRoomGalleryUrls(roomTypeId: string, fallbackJson: string): string[] {
  const mediaRows = db.prepare(`
    SELECT url FROM media_library
    WHERE room_type_id = ? AND approval_status != 'rejected'
    ORDER BY is_featured DESC, sort_order ASC, id ASC
  `).all(roomTypeId) as { url: string }[];
  if (mediaRows.length > 0) {
    return mediaRows.map((m) => m.url);
  }
  try {
    const parsed = JSON.parse(fallbackJson || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function mapRoomTypeRow(row: Record<string, unknown>): RoomType {
  const id = String(row.id);
  return {
    id,
    slug: String(row.slug),
    code: String(row.code),
    name: parseLocalized(String(row.name_json)),
    subtitle: parseLocalized(String(row.subtitle_json)),
    description: parseLocalized(String(row.description_json)),
    base_rate_npr: Number(row.base_rate_npr),
    extra_adult_npr: Number(row.extra_adult_npr),
    extra_child_npr: Number(row.extra_child_npr),
    max_adults: Number(row.max_adults),
    max_children: Number(row.max_children),
    max_occupancy: Number(row.max_occupancy),
    bed_configuration: String(row.bed_configuration),
    area_sqm: Number(row.area_sqm),
    area_verified: Boolean(row.area_verified),
    rate_verified: Boolean(row.rate_verified),
    confirmation_notes: String(row.confirmation_notes || ''),
    bathroom_features: String(row.bathroom_features || ''),
    seating_area: String(row.seating_area || ''),
    entertainment: String(row.entertainment || ''),
    has_ac: Boolean(row.has_ac),
    amenities: JSON.parse(String(row.amenities_json || '[]')),
    images: getRoomGalleryUrls(id, String(row.images_json || '[]')),
    featured: Boolean(row.featured),
    requires_confirmation: Boolean(row.requires_confirmation),
    sort_order: Number(row.sort_order),
  };
}

export function mapRatePlanRow(row: Record<string, unknown>): RatePlan {
  return {
    id: String(row.id),
    code: String(row.code),
    name: parseLocalized(String(row.name_json)),
    description: parseLocalized(String(row.description_json)),
    multiplier: Number(row.multiplier),
    flat_addon_npr: Number(row.flat_addon_npr),
    includes_breakfast: Boolean(row.includes_breakfast),
    refundable: Boolean(row.refundable),
    min_stay: Number(row.min_stay),
    max_stay: Number(row.max_stay),
    active: Boolean(row.active),
  };
}

export function validateDates(checkIn: string, checkOut: string): { valid: boolean; nights: number; error?: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) {
    return { valid: false, nights: 0, error: 'Dates must follow YYYY-MM-DD format.' };
  }
  const inDate = new Date(`${checkIn}T00:00:00Z`);
  const outDate = new Date(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(inDate.getTime()) || Number.isNaN(outDate.getTime())) {
    return { valid: false, nights: 0, error: 'Invalid calendar dates supplied.' };
  }
  const diffDays = Math.round((outDate.getTime() - inDate.getTime()) / 86400000);
  if (diffDays <= 0) {
    return { valid: false, nights: 0, error: 'Departure date must be at least 1 night after arrival.' };
  }
  if (diffDays > 60) {
    return { valid: false, nights: 0, error: 'Online stays are limited to 60 nights. Contact Reception for long stays.' };
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  if (checkIn < todayStr) {
    return { valid: false, nights: 0, error: 'Arrival date cannot be in the past.' };
  }
  return { valid: true, nights: diffDays };
}

function getEffectiveNightlyBaseRate(roomType: RoomType, dateStr: string): number {
  const overrides = db.prepare(`
    SELECT override_rate_npr, is_weekend_only
    FROM rate_overrides
    WHERE room_type_id = ? AND start_date <= ? AND end_date >= ?
    ORDER BY id DESC
  `).all(roomType.id, dateStr, dateStr) as { override_rate_npr: number; is_weekend_only: number }[];

  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay();
  const isWeekend = day === 5 || day === 6; // Friday / Saturday nights

  for (const ov of overrides) {
    if (!ov.is_weekend_only || isWeekend) {
      return Number(ov.override_rate_npr);
    }
  }
  return roomType.base_rate_npr;
}

export function getAvailableRoomIdsForType(
  roomTypeId: string,
  checkIn: string,
  checkOut: string,
  excludeReservationId?: number
): number[] {
  // Physical rooms not out_of_service / maintenance / blocked
  const candidateRooms = db.prepare(`
    SELECT id FROM rooms
    WHERE room_type_id = ?
      AND is_blocked = 0
      AND status NOT IN ('out_of_service', 'maintenance')
    ORDER BY room_number ASC
  `).all(roomTypeId) as { id: number }[];

  // Reservations overlapping [checkIn, checkOut) in active statuses
  const activeStatuses = `('pending', 'tentative', 'confirmed', 'checked_in')`;
  const overlapping = db.prepare(`
    SELECT assigned_room_id, rooms_count
    FROM reservations
    WHERE room_type_id = ?
      AND status IN ${activeStatuses}
      AND check_in < ?
      AND check_out > ?
      ${excludeReservationId ? 'AND id != ?' : ''}
  `).all(
    ...(excludeReservationId
      ? [roomTypeId, checkOut, checkIn, excludeReservationId]
      : [roomTypeId, checkOut, checkIn])
  ) as { assigned_room_id: number | null; rooms_count: number }[];

  const assignedSet = new Set<number>();
  let unassignedCount = 0;

  for (const r of overlapping) {
    if (r.assigned_room_id) {
      assignedSet.add(r.assigned_room_id);
      if (r.rooms_count > 1) {
        unassignedCount += r.rooms_count - 1;
      }
    } else {
      unassignedCount += r.rooms_count;
    }
  }

  const freeIds = candidateRooms.map((r) => r.id).filter((id) => !assignedSet.has(id));
  if (unassignedCount >= freeIds.length) {
    return [];
  }
  return freeIds.slice(0, freeIds.length - unassignedCount);
}

export function computePricingBreakdown(params: {
  roomType: RoomType;
  ratePlan: RatePlan;
  checkIn: string;
  nights: number;
  adults: number;
  children: number;
  roomsCount: number;
  promoCode?: string | null;
}) {
  const settings = db.prepare(`SELECT tax_rate_percent, service_charge_percent FROM hotel_settings WHERE id = 1`).get() as {
    tax_rate_percent: number;
    service_charge_percent: number;
  };

  let roomBaseTotal = 0;
  let staticBaseTotal = 0;
  let totalOccPct = 0;
  const matchedMap = new Map<number, YieldMatchedRuleSummary>();
  const badgeSet = new Set<string>();
  const startMs = new Date(`${params.checkIn}T00:00:00Z`).getTime();
  for (let i = 0; i < params.nights; i++) {
    const dayStr = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
    const dyn = evaluateDynamicRateForDate({
      roomType: params.roomType,
      dateStr: dayStr,
      stayNights: params.nights,
      checkInDateStr: params.checkIn,
    });
    const nightlyBase = dyn.effective_rate_npr;
    const planNightly = nightlyBase * params.ratePlan.multiplier + params.ratePlan.flat_addon_npr;
    const staticPlanNightly = params.roomType.base_rate_npr * params.ratePlan.multiplier + params.ratePlan.flat_addon_npr;
    roomBaseTotal += planNightly * params.roomsCount;
    staticBaseTotal += staticPlanNightly * params.roomsCount;
    totalOccPct += dyn.occupancy_percent;
    for (const r of dyn.matched_rules) matchedMap.set(r.id, r);
    for (const b of dyn.badges) badgeSet.add(b);
  }

  // Extra guests beyond 2 standard adults per room (capped by max_occupancy * roomsCount)
  const includedAdults = Math.min(params.adults, 2 * params.roomsCount);
  const extraAdults = Math.max(0, params.adults - includedAdults);
  const extraGuestNightly = extraAdults * params.roomType.extra_adult_npr + params.children * params.roomType.extra_child_npr;
  const extraGuestTotal = extraGuestNightly * params.nights;

  const subtotal = Math.round(roomBaseTotal + extraGuestTotal);

  let discountPercent = 0;
  let validPromoCode: string | null = null;
  if (params.promoCode) {
    const today = new Date().toISOString().slice(0, 10);
    const promo = db.prepare(`
      SELECT code, discount_percent, min_nights, valid_from, valid_to, usage_limit, used_count
      FROM promotions
      WHERE UPPER(code) = UPPER(?) AND active = 1
    `).get(params.promoCode.trim()) as {
      code: string;
      discount_percent: number;
      min_nights: number;
      valid_from: string;
      valid_to: string;
      usage_limit: number | null;
      used_count: number;
    } | undefined;
    const withinLimit = promo && (promo.usage_limit === null || promo.used_count < promo.usage_limit);
    if (promo && withinLimit && params.nights >= promo.min_nights && today >= promo.valid_from && today <= promo.valid_to) {
      discountPercent = promo.discount_percent;
      validPromoCode = promo.code;
    }
  }

  const discount = Math.round(subtotal * (discountPercent / 100));
  const taxable = Math.max(0, subtotal - discount);
  const serviceCharge = Math.round(taxable * (Number(settings?.service_charge_percent || 0) / 100));
  const tax = Math.round((taxable + serviceCharge) * (Number(settings?.tax_rate_percent || 0) / 100));
  const total = taxable + serviceCharge + tax;
  const effNightly = Math.round(roomBaseTotal / (params.nights * params.roomsCount));
  const baseNightly = Math.round(staticBaseTotal / (params.nights * params.roomsCount));

  return {
    nightly_rate_npr: effNightly,
    base_nightly_npr: baseNightly,
    subtotal_npr: subtotal,
    extra_guest_npr: Math.round(extraGuestTotal),
    discount_npr: discount,
    valid_promo_code: validPromoCode,
    service_charge_npr: serviceCharge,
    tax_npr: tax,
    total_npr: total,
    occupancy_percent: Math.round(totalOccPct / Math.max(1, params.nights)),
    dynamic_badges: Array.from(badgeSet),
    matched_rules: Array.from(matchedMap.values()),
  };
}

export function searchAvailability(params: {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  roomsRequested: number;
  roomTypeId?: string;
  promoCode?: string | null;
}): { valid: boolean; error?: string; results: AvailabilityResult[] } {
  const dateCheck = validateDates(params.checkIn, params.checkOut);
  if (!dateCheck.valid) {
    return { valid: false, error: dateCheck.error, results: [] };
  }

  const roomTypeRows = (params.roomTypeId
    ? db.prepare(`SELECT * FROM room_types WHERE id = ? ORDER BY sort_order ASC`).all(params.roomTypeId)
    : db.prepare(`SELECT * FROM room_types ORDER BY sort_order ASC`).all()) as Record<string, unknown>[];

  const ratePlanRows = db.prepare(`SELECT * FROM rate_plans WHERE active = 1 ORDER BY id ASC`).all() as Record<string, unknown>[];
  const ratePlans = ratePlanRows.map(mapRatePlanRow);

  const results: AvailabilityResult[] = [];

  for (const rtRow of roomTypeRows) {
    const rt = mapRoomTypeRow(rtRow);
    const totalPhysical = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE room_type_id = ?`).get(rt.id) as { c: number }).c;
    const freeIds = getAvailableRoomIdsForType(rt.id, params.checkIn, params.checkOut);

    // Check occupancy fits across requested rooms
    const totalGuests = params.adults + params.children;
    const maxCap = rt.max_occupancy * params.roomsRequested;
    const maxAdultsCap = rt.max_adults * params.roomsRequested;
    const occupancyFits = totalGuests <= maxCap && params.adults <= maxAdultsCap;

    let firstDynamicSummary: AvailabilityResult['dynamic_pricing'] | undefined;
    const plans = ratePlans.map((rp) => {
      const pricing = computePricingBreakdown({
        roomType: rt,
        ratePlan: rp,
        checkIn: params.checkIn,
        nights: dateCheck.nights,
        adults: params.adults,
        children: params.children,
        roomsCount: params.roomsRequested,
        promoCode: params.promoCode,
      });

      if (!firstDynamicSummary || rp.code === 'RO') {
        const baseN = pricing.base_nightly_npr || rt.base_rate_npr;
        firstDynamicSummary = {
          base_nightly_npr: baseN,
          effective_nightly_npr: pricing.nightly_rate_npr,
          adjustment_percent: baseN > 0 ? Math.round(((pricing.nightly_rate_npr - baseN) / baseN) * 100) : 0,
          occupancy_percent: pricing.occupancy_percent,
          badges: pricing.dynamic_badges,
          matched_rules: pricing.matched_rules,
        };
      }

      let eligible = true;
      let ineligibleReason: string | undefined;
      if (!occupancyFits) {
        eligible = false;
        ineligibleReason = `Max ${rt.max_adults} adults & ${rt.max_occupancy} guests per room`;
      } else if (freeIds.length < params.roomsRequested) {
        eligible = false;
        ineligibleReason = freeIds.length === 0 ? 'Sold out for selected dates' : `Only ${freeIds.length} room(s) available`;
      } else if (dateCheck.nights < rp.min_stay || dateCheck.nights > rp.max_stay) {
        eligible = false;
        ineligibleReason = `Requires ${rp.min_stay}–${rp.max_stay} nights`;
      }

      return {
        rate_plan: rp,
        nightly_rate_npr: pricing.nightly_rate_npr,
        base_nightly_npr: pricing.base_nightly_npr,
        subtotal_npr: pricing.subtotal_npr,
        extra_guest_npr: pricing.extra_guest_npr,
        discount_npr: pricing.discount_npr,
        service_charge_npr: pricing.service_charge_npr,
        tax_npr: pricing.tax_npr,
        total_npr: pricing.total_npr,
        eligible,
        ineligible_reason: ineligibleReason,
      };
    });

    results.push({
      room_type: rt,
      total_physical_rooms: totalPhysical,
      available_rooms: freeIds.length,
      nights: dateCheck.nights,
      dynamic_pricing: firstDynamicSummary,
      rate_plans: plans,
    });
  }

  return { valid: true, results };
}

export interface CreateBookingInput {
  idempotencyKey?: string;
  roomTypeId: string;
  ratePlanId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  roomsCount: number;
  guestId?: number | null;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  guestCountry: string;
  guestIdType?: string;
  guestIdNumber?: string;
  guestAddress?: string;
  guestPreferences?: string;
  specialRequests?: string;
  promoCode?: string | null;
  bookingSource?: string;
  bookingType?: 'individual' | 'family' | 'group' | 'corporate' | 'walk_in';
  paymentMethod?: string;
  paymentTxnRef?: string;
  initialPaidNpr?: number;
  assignedRoomId?: number | null;
  statusOverride?: 'confirmed' | 'checked_in' | 'pending' | 'tentative';
  actor?: string;
  lang?: LanguageCode;
}

export function recomputeGuestLoyaltyTier(guestId: number): {
  vip_status: string;
  total_stays: number;
  lifetime_spend_npr: number;
} {
  const guest = db
    .prepare(`SELECT id, vip_status, vip_manual_lock FROM guests WHERE id = ?`)
    .get(guestId) as { id: number; vip_status: string; vip_manual_lock: number } | undefined;
  if (!guest) {
    return { vip_status: 'standard', total_stays: 0, lifetime_spend_npr: 0 };
  }

  const stats = db
    .prepare(`
      SELECT COUNT(*) as total_stays, COALESCE(SUM(total_npr), 0) as lifetime_spend_npr
      FROM reservations
      WHERE guest_id = ? AND status IN ('confirmed', 'checked_in', 'checked_out')
    `)
    .get(guestId) as { total_stays: number; lifetime_spend_npr: number };

  const stays = Number(stats?.total_stays || 0);
  const spend = Number(stats?.lifetime_spend_npr || 0);
  let nextTier = String(guest.vip_status || 'standard');

  if (!guest.vip_manual_lock) {
    if (stays >= 4 || spend >= 50000) {
      nextTier = 'vip';
    } else if (stays >= 2 && nextTier === 'standard') {
      nextTier = 'returning';
    }
    if (nextTier !== guest.vip_status) {
      db.prepare(`UPDATE guests SET vip_status = ? WHERE id = ?`).run(nextTier, guestId);
    }
  }

  return { vip_status: nextTier, total_stays: stays, lifetime_spend_npr: spend };
}

export function createBookingAtomic(input: CreateBookingInput) {
  const dateCheck = validateDates(input.checkIn, input.checkOut);
  if (!dateCheck.valid) {
    throw new BookingError('INVALID_DATES', dateCheck.error || 'Invalid dates', 400);
  }
  if (input.adults < 1 || input.roomsCount < 1 || input.roomsCount > 10) {
    throw new BookingError('INVALID_OCCUPANCY', 'At least 1 adult and 1–10 rooms are required.', 400);
  }

  const runTx = db.transaction(() => {
    // 1. Idempotency check prevents duplicate submissions
    if (input.idempotencyKey) {
      const existing = db.prepare(`SELECT * FROM reservations WHERE idempotency_key = ?`).get(input.idempotencyKey) as Record<string, unknown> | undefined;
      if (existing) {
        return { reservation: existing, deduplicated: true };
      }
    }

    const rtRow = db.prepare(`SELECT * FROM room_types WHERE id = ?`).get(input.roomTypeId) as Record<string, unknown> | undefined;
    if (!rtRow) {
      throw new BookingError('ROOM_TYPE_NOT_FOUND', 'Selected room category does not exist.', 404);
    }
    const rt = mapRoomTypeRow(rtRow);

    const rpRow = db.prepare(`SELECT * FROM rate_plans WHERE id = ? AND active = 1`).get(input.ratePlanId) as Record<string, unknown> | undefined;
    if (!rpRow) {
      throw new BookingError('RATE_PLAN_NOT_FOUND', 'Selected rate plan is unavailable.', 404);
    }
    const rp = mapRatePlanRow(rpRow);

    if (dateCheck.nights < rp.min_stay || dateCheck.nights > rp.max_stay) {
      throw new BookingError('STAY_RULE_VIOLATION', `Rate plan requires ${rp.min_stay} to ${rp.max_stay} nights.`, 400);
    }

    const totalGuests = input.adults + input.children;
    if (totalGuests > rt.max_occupancy * input.roomsCount || input.adults > rt.max_adults * input.roomsCount) {
      throw new BookingError('OCCUPANCY_EXCEEDED', `Selected room capacity exceeded (${rt.max_occupancy} guests max per room).`, 400);
    }

    // 2. Real-time inventory lock inside SQLite IMMEDIATE transaction
    const freeRoomIds = getAvailableRoomIdsForType(rt.id, input.checkIn, input.checkOut);
    if (freeRoomIds.length < input.roomsCount) {
      throw new BookingError('INSUFFICIENT_INVENTORY', `Only ${freeRoomIds.length} room(s) remaining for ${rt.name.en} on those dates.`, 409);
    }

    let chosenRoomId: number | null = freeRoomIds[0] || null;
    if (input.assignedRoomId) {
      if (!freeRoomIds.includes(input.assignedRoomId)) {
        throw new BookingError('ROOM_CONFLICT', 'Selected physical room is already assigned or unavailable on those dates.', 409);
      }
      chosenRoomId = input.assignedRoomId;
    }

    // 3. Server-authoritative pricing
    const pricing = computePricingBreakdown({
      roomType: rt,
      ratePlan: rp,
      checkIn: input.checkIn,
      nights: dateCheck.nights,
      adults: input.adults,
      children: input.children,
      roomsCount: input.roomsCount,
      promoCode: input.promoCode,
    });

    // 4. Upsert guest in CRM (by guestId if provided, else normalized email)
    const normalizedEmail = input.guestEmail.trim().toLowerCase();
    let guest = (input.guestId
      ? db.prepare(`SELECT id FROM guests WHERE id = ?`).get(input.guestId)
      : db.prepare(`SELECT id FROM guests WHERE LOWER(email) = ?`).get(normalizedEmail)) as { id: number } | undefined;

    if (!guest) {
      const info = db.prepare(`
        INSERT INTO guests (full_name, email, phone, country, id_type, id_number, address, preferences)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.guestName.trim(),
        normalizedEmail,
        input.guestPhone.trim(),
        input.guestCountry.trim() || 'Nepal',
        (input.guestIdType || '').trim(),
        (input.guestIdNumber || '').trim(),
        (input.guestAddress || '').trim(),
        (input.guestPreferences || '').trim()
      );
      guest = { id: Number(info.lastInsertRowid) };
    } else {
      db.prepare(`
        UPDATE guests SET
          full_name = ?,
          phone = ?,
          country = ?,
          id_type = COALESCE(NULLIF(?, ''), id_type),
          id_number = COALESCE(NULLIF(?, ''), id_number),
          address = COALESCE(NULLIF(?, ''), address),
          preferences = COALESCE(NULLIF(?, ''), preferences)
        WHERE id = ?
      `).run(
        input.guestName.trim(),
        input.guestPhone.trim(),
        input.guestCountry.trim() || 'Nepal',
        (input.guestIdType || '').trim(),
        (input.guestIdNumber || '').trim(),
        (input.guestAddress || '').trim(),
        (input.guestPreferences || '').trim(),
        guest.id
      );
    }

    // 5. Generate unique reservation reference
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const reference = `HAP-${dateStamp}-${suffix}`;

    const paidAmount = Math.max(0, Number(input.initialPaidNpr || 0));
    const paymentStatus = paidAmount >= pricing.total_npr ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
    const resStatus = input.statusOverride || 'confirmed';
    const extractedTxnMatch = (input.specialRequests || '').match(/Payment Txn Ref:\s*([^\]\s]+)/i);
    const txnRef = (input.paymentTxnRef || extractedTxnMatch?.[1] || '').trim();

    const insertRes = db.prepare(`
      INSERT INTO reservations (
        reference, idempotency_key, guest_id, room_type_id, rate_plan_id, assigned_room_id,
        check_in, check_out, nights, adults, children, rooms_count,
        booking_source, booking_type, status, promo_code,
        subtotal_npr, discount_npr, extras_npr, service_charge_npr, tax_npr, total_npr,
        paid_npr, payment_status, payment_method, payment_txn_ref, special_requests,
        checked_in_at, checked_in_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      reference,
      input.idempotencyKey || null,
      guest.id,
      rt.id,
      rp.id,
      chosenRoomId,
      input.checkIn,
      input.checkOut,
      dateCheck.nights,
      input.adults,
      input.children,
      input.roomsCount,
      input.bookingSource || 'direct_web',
      input.bookingType || 'individual',
      resStatus,
      pricing.valid_promo_code,
      pricing.subtotal_npr,
      pricing.discount_npr,
      0,
      pricing.service_charge_npr,
      pricing.tax_npr,
      pricing.total_npr,
      paidAmount,
      paymentStatus,
      input.paymentMethod || 'pay_at_hotel',
      txnRef,
      (input.specialRequests || '').trim(),
      resStatus === 'checked_in' ? new Date().toISOString() : null,
      resStatus === 'checked_in' ? (input.actor || 'front_desk') : null
    );

    recomputeGuestLoyaltyTier(guest.id);

    const reservationId = Number(insertRes.lastInsertRowid);

    // Opening immutable folio ledger entries
    db.prepare(`
      INSERT INTO folio_entries (reservation_id, entry_type, description, amount_npr, reference_id, reversed_entry_id, recorded_by)
      VALUES (?, 'room_charge', ?, ?, ?, NULL, ?)
    `).run(
      reservationId,
      `Room Tariff: ${input.roomsCount}x ${rt.name.en} (${dateCheck.nights} night${dateCheck.nights > 1 ? 's' : ''}, ${rp.code})`,
      pricing.total_npr,
      reference,
      input.actor || 'booking_engine'
    );

    if (pricing.valid_promo_code) {
      db.prepare(`UPDATE promotions SET used_count = used_count + 1 WHERE UPPER(code) = UPPER(?)`).run(pricing.valid_promo_code);
    }

    // Sync physical room status if immediate check-in or today's arrival
    const todayStr = new Date().toISOString().slice(0, 10);
    if (chosenRoomId && resStatus === 'checked_in') {
      db.prepare(`UPDATE rooms SET status = 'occupied', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(chosenRoomId);
    } else if (chosenRoomId && input.checkIn === todayStr) {
      db.prepare(`UPDATE rooms SET status = 'reserved', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'available'`).run(chosenRoomId);
    }

    if (paidAmount > 0) {
      const advInv = `INV-${dateStamp}-${suffix}`;
      db.prepare(`
        INSERT INTO payments (reservation_id, invoice_number, amount_npr, payment_type, method, reference_note, recorded_by)
        VALUES (?, ?, ?, 'advance', ?, 'Initial reservation deposit', ?)
      `).run(reservationId, advInv, paidAmount, input.paymentMethod || 'pay_at_hotel', input.actor || 'booking_engine');
      db.prepare(`
        INSERT INTO folio_entries (reservation_id, entry_type, description, amount_npr, reference_id, reversed_entry_id, recorded_by)
        VALUES (?, 'payment', ?, ?, ?, NULL, ?)
      `).run(
        reservationId,
        `Advance payment (${input.paymentMethod || 'pay_at_hotel'})`,
        paidAmount,
        advInv,
        input.actor || 'booking_engine'
      );
    }

    db.prepare(`
      INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
      VALUES (?, 'created', NULL, ?, ?, ?)
    `).run(reservationId, resStatus, `Booked ${input.roomsCount}x ${rt.name.en} (${rp.code})`, input.actor || 'guest_online');

    // Queue notification outbox entry (marked honest pending unless external messaging configured)
    db.prepare(`
      INSERT INTO notification_outbox (event_key, channel, recipient, subject, body, status)
      VALUES ('booking_confirmed', 'email', ?, ?, ?, 'queued_provider_not_configured')
    `).run(
      normalizedEmail,
      `Booking Confirmed (${reference}) – Hotel Ananda Pashupati`,
      `Namaste ${input.guestName.trim()}, your reservation ${reference} (${input.checkIn} to ${input.checkOut}, Total NPR ${pricing.total_npr}) is confirmed.`
    );

    const created = db.prepare(`
      SELECT r.*, g.full_name as guest_name, g.email as guest_email, g.phone as guest_phone, g.country as guest_country,
             rm.room_number as assigned_room_number, rt.name_json as room_type_name_json, rt.images_json as room_type_images_json
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      JOIN room_types rt ON rt.id = r.room_type_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.id = ?
    `).get(reservationId) as Record<string, unknown>;

    created.room_type_images = getRoomGalleryUrls(rt.id, String(created.room_type_images_json || '[]'));

    return { reservation: created, deduplicated: false };
  });

  // SQLite immediate lock prevents race-condition overselling
  const immediateTx = db.transaction(() => runTx());
  return immediateTx.immediate();
}

export class BookingError extends Error {
  code: string;
  statusCode: number;
  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}
