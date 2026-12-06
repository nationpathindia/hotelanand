import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { getAvailableRoomIdsForType } from './bookingEngine.ts';
import { db } from './db.ts';
import type { Permission } from './security.ts';

interface RouteHelpers {
  requireAuth: (req: Request, res: Response, next: NextFunction) => unknown;
  requirePermission: (perm: Permission) => (req: Request, res: Response, next: NextFunction) => unknown;
  logAudit: (staff: Request['staff'], action: string, entityType: string, entityId: string | number, details?: Record<string, unknown>) => void;
  rateLimit: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => unknown;
}

export function normalizeChecklist(raw: unknown): { label: string; done: boolean }[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }
  return arr
    .map((item) => {
      if (typeof item === 'string') return { label: item, done: false };
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        return { label: String(obj.label || '').trim(), done: Boolean(obj.done) };
      }
      return null;
    })
    .filter((x): x is { label: string; done: boolean } => Boolean(x && x.label));
}

export function buildSyncedRoomsPayload() {
  const today = new Date().toISOString().slice(0, 10);

  const roomRows = db.prepare(`
    SELECT r.*, rt.name_json as room_type_name_json, rt.code as room_type_code
    FROM rooms r
    JOIN room_types rt ON rt.id = r.room_type_id
    ORDER BY r.floor ASC, r.room_number ASC
  `).all() as Record<string, unknown>[];

  const activeStays = db.prepare(`
    SELECT res.id as reservation_id, res.reference, res.assigned_room_id, res.check_in, res.check_out,
           res.total_npr, res.paid_npr, res.payment_status, g.full_name as guest_name, g.phone as guest_phone
    FROM reservations res
    JOIN guests g ON g.id = res.guest_id
    WHERE res.status = 'checked_in' AND res.assigned_room_id IS NOT NULL
  `).all() as Record<string, unknown>[];

  const upcomingArrivals = db.prepare(`
    SELECT res.id as reservation_id, res.reference, res.assigned_room_id, res.check_in, res.check_out,
           res.status, g.full_name as guest_name
    FROM reservations res
    JOIN guests g ON g.id = res.guest_id
    WHERE res.status IN ('confirmed', 'pending', 'tentative')
      AND res.assigned_room_id IS NOT NULL
      AND res.check_out >= ?
    ORDER BY res.check_in ASC
  `).all(today) as Record<string, unknown>[];

  const openHkTasks = db.prepare(`
    SELECT * FROM housekeeping_tasks
    WHERE status != 'ready'
    ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, id DESC
  `).all() as Record<string, unknown>[];

  const openMaintTickets = db.prepare(`
    SELECT * FROM maintenance_tickets
    WHERE room_id IS NOT NULL AND status NOT IN ('completed', 'verified')
    ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, id DESC
  `).all() as Record<string, unknown>[];

  const qrCountsRaw = db.prepare(`
    SELECT room_number, COUNT(*) as c
    FROM guest_service_requests
    WHERE status IN ('pending', 'in_progress')
    GROUP BY room_number
  `).all() as { room_number: string; c: number }[];

  const historyRows = db.prepare(`
    SELECT * FROM room_status_history
    ORDER BY id DESC
    LIMIT 250
  `).all() as Record<string, unknown>[];

  const stayByRoom = new Map<number, Record<string, unknown>>();
  for (const s of activeStays) {
    const rid = Number(s.assigned_room_id);
    if (!stayByRoom.has(rid)) stayByRoom.set(rid, s);
  }

  const arrivalByRoom = new Map<number, Record<string, unknown>>();
  for (const a of upcomingArrivals) {
    const rid = Number(a.assigned_room_id);
    if (!arrivalByRoom.has(rid)) arrivalByRoom.set(rid, a);
  }

  const hkByRoom = new Map<number, Record<string, unknown>>();
  for (const h of openHkTasks) {
    const rid = Number(h.room_id);
    if (!hkByRoom.has(rid)) hkByRoom.set(rid, h);
  }

  const maintByRoom = new Map<number, Record<string, unknown>>();
  for (const m of openMaintTickets) {
    const rid = Number(m.room_id);
    if (!maintByRoom.has(rid)) maintByRoom.set(rid, m);
  }

  const qrCountByRoom = new Map<string, number>();
  for (const q of qrCountsRaw) {
    qrCountByRoom.set(String(q.room_number), Number(q.c || 0));
  }

  const histByRoom = new Map<number, Record<string, unknown>[]>();
  for (const h of historyRows) {
    const rid = Number(h.room_id);
    const bucket = histByRoom.get(rid) || [];
    if (bucket.length < 5) {
      bucket.push(h);
      histByRoom.set(rid, bucket);
    }
  }

  return roomRows.map((rm) => {
    const id = Number(rm.id);
    let roomTypeName = String(rm.room_type_id);
    try {
      const parsed = JSON.parse(String(rm.room_type_name_json || '{}')) as Record<string, string>;
      roomTypeName = parsed.en || roomTypeName;
    } catch {
      // keep fallback
    }

    const stay = stayByRoom.get(id);
    const arr = arrivalByRoom.get(id);
    const hk = hkByRoom.get(id);
    const maint = maintByRoom.get(id);

    return {
      id,
      room_number: String(rm.room_number),
      room_type_id: String(rm.room_type_id),
      room_type_code: String(rm.room_type_code || ''),
      room_type_name: roomTypeName,
      floor: Number(rm.floor || 1),
      status: String(rm.status),
      notes: String(rm.notes || ''),
      is_blocked: Boolean(rm.is_blocked),
      block_reason: rm.block_reason ? String(rm.block_reason) : null,
      updated_at: String(rm.updated_at || ''),
      current_stay: stay
        ? {
            reservation_id: Number(stay.reservation_id),
            reference: String(stay.reference),
            guest_name: String(stay.guest_name),
            guest_phone: String(stay.guest_phone || ''),
            check_in: String(stay.check_in),
            check_out: String(stay.check_out),
            total_npr: Number(stay.total_npr || 0),
            paid_npr: Number(stay.paid_npr || 0),
            balance_npr: Math.max(0, Number(stay.total_npr || 0) - Number(stay.paid_npr || 0)),
            payment_status: String(stay.payment_status || 'unpaid'),
          }
        : null,
      next_arrival: arr
        ? {
            reservation_id: Number(arr.reservation_id),
            reference: String(arr.reference),
            guest_name: String(arr.guest_name),
            check_in: String(arr.check_in),
            check_out: String(arr.check_out),
            status: String(arr.status),
          }
        : null,
      open_housekeeping: hk
        ? {
            id: Number(hk.id),
            task_type: String(hk.task_type || 'turnover'),
            status: String(hk.status || 'dirty'),
            priority: String(hk.priority || 'normal'),
            assigned_to: String(hk.assigned_to || 'Unassigned'),
            notes: String(hk.notes || ''),
            checklist: normalizeChecklist(hk.checklist_json),
          }
        : null,
      open_maintenance: maint
        ? {
            id: Number(maint.id),
            category: String(maint.category || ''),
            priority: String(maint.priority || 'normal'),
            status: String(maint.status || 'reported'),
            description: String(maint.description || ''),
            assigned_to: String(maint.assigned_to || 'Unassigned'),
            takes_room_out_of_service: Boolean(maint.takes_room_out_of_service),
          }
        : null,
      open_qr_count: qrCountByRoom.get(String(rm.room_number)) || 0,
      recent_history: (histByRoom.get(id) || []).map((h) => ({
        id: Number(h.id),
        from_status: String(h.from_status),
        to_status: String(h.to_status),
        reason: String(h.reason || ''),
        changed_by: String(h.changed_by || 'system'),
        created_at: String(h.created_at || ''),
      })),
    };
  });
}

export function registerInventoryAndMobileOpsRoutes(app: Express, h: RouteHelpers) {
  // 1. Unified Room Inventory Overview + Category Forecast + 14-Day Tape Chart
  app.get('/api/v1/admin/inventory-overview', h.requireAuth, h.requirePermission('hms:read'), (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const from = String(req.query.from || today);
    const to = String(req.query.to || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));

    const rooms = buildSyncedRoomsPayload();
    const roomTypes = db.prepare(`SELECT * FROM room_types ORDER BY sort_order ASC`).all() as Record<string, unknown>[];

    const categorySummary = roomTypes.map((rt) => {
      const rtId = String(rt.id);
      let nameEn = rtId;
      try {
        nameEn = (JSON.parse(String(rt.name_json || '{}')) as Record<string, string>).en || rtId;
      } catch {
        // fallback
      }
      const catRooms = rooms.filter((r) => r.room_type_id === rtId);
      const sellableIds = getAvailableRoomIdsForType(rtId, today, tomorrow);
      const unassignedActive = (
        db.prepare(`
          SELECT COALESCE(SUM(CASE WHEN assigned_room_id IS NULL THEN rooms_count ELSE MAX(0, rooms_count - 1) END), 0) as c
          FROM reservations
          WHERE room_type_id = ? AND status IN ('pending', 'tentative', 'confirmed')
            AND check_in < ? AND check_out > ?
        `).get(rtId, tomorrow, today) as { c: number }
      ).c;

      return {
        room_type_id: rtId,
        code: String(rt.code || ''),
        name: nameEn,
        base_rate_npr: Number(rt.base_rate_npr || 0),
        total_physical: catRooms.length,
        ready_available: catRooms.filter((r) => !r.is_blocked && ['available', 'inspected'].includes(r.status)).length,
        occupied: catRooms.filter((r) => r.status === 'occupied').length,
        reserved: catRooms.filter((r) => r.status === 'reserved').length,
        dirty_cleaning: catRooms.filter((r) => ['dirty', 'cleaning'].includes(r.status)).length,
        maintenance_blocked: catRooms.filter((r) => r.is_blocked || ['maintenance', 'out_of_service'].includes(r.status)).length,
        sellable_today: sellableIds.length,
        unassigned_active: Number(unassignedActive || 0),
      };
    });

    const dateForecast: { date: string; categories: Record<string, { sellable: number; booked: number; blocked: number; total_physical: number }> }[] = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
      const nextDay = new Date(Date.now() + (i + 1) * 86400000).toISOString().slice(0, 10);
      const cats: Record<string, { sellable: number; booked: number; blocked: number; total_physical: number }> = {};
      for (const rt of roomTypes) {
        const rtId = String(rt.id);
        const catRooms = rooms.filter((r) => r.room_type_id === rtId);
        const blockedCount = catRooms.filter((r) => r.is_blocked || ['maintenance', 'out_of_service'].includes(r.status)).length;
        const sellableCount = getAvailableRoomIdsForType(rtId, day, nextDay).length;
        const bookedRow = db.prepare(`
          SELECT COALESCE(SUM(rooms_count), 0) as c
          FROM reservations
          WHERE room_type_id = ? AND status IN ('pending', 'tentative', 'confirmed', 'checked_in')
            AND check_in < ? AND check_out > ?
        `).get(rtId, nextDay, day) as { c: number };
        cats[rtId] = {
          sellable: sellableCount,
          booked: Number(bookedRow.c || 0),
          blocked: blockedCount,
          total_physical: catRooms.length,
        };
      }
      dateForecast.push({ date: day, categories: cats });
    }

    const calRooms = db.prepare(`
      SELECT r.id, r.room_number, r.room_type_id, r.floor, r.status, r.is_blocked, rt.code as room_type_code
      FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id
      ORDER BY r.floor ASC, r.room_number ASC
    `).all();
    const calReservations = db.prepare(`
      SELECT res.id, res.reference, res.assigned_room_id, res.room_type_id, res.check_in, res.check_out, res.status,
             res.nights, res.total_npr, g.full_name as guest_name
      FROM reservations res
      JOIN guests g ON g.id = res.guest_id
      WHERE res.status NOT IN ('cancelled', 'no_show')
        AND res.check_in < ? AND res.check_out > ?
      ORDER BY res.check_in ASC
    `).all(to, from);

    const staffRoster = db.prepare(`SELECT id, full_name, role FROM staff_users WHERE active = 1 ORDER BY full_name ASC`).all();

    res.json({
      server_date: today,
      rooms,
      category_summary: categorySummary,
      date_forecast: dateForecast,
      calendar: {
        from,
        to,
        rooms: calRooms,
        reservations: calReservations,
      },
      staff_roster: staffRoster,
    });
  });

  // 2. Physical Room CRUD (Create & Delete to complement upgraded PATCH in server.ts)
  app.post('/api/v1/admin/rooms', h.requireAuth, h.requirePermission('rooms:write'), (req, res) => {
    const schema = z.object({
      room_number: z.string().trim().min(1).max(20),
      room_type_id: z.string().trim().min(1).max(60),
      floor: z.number().int().min(0).max(20).default(1),
      status: z.enum(['available', 'reserved', 'occupied', 'dirty', 'cleaning', 'inspected', 'out_of_service', 'maintenance']).default('available'),
      notes: z.string().trim().max(400).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid room details.' } });
    }
    const d = parsed.data;
    const rtExists = db.prepare(`SELECT id FROM room_types WHERE id = ?`).get(d.room_type_id);
    if (!rtExists) {
      return res.status(400).json({ error: { code: 'INVALID_ROOM_TYPE', message: 'Selected room category does not exist.' } });
    }
    const dup = db.prepare(`SELECT id FROM rooms WHERE LOWER(room_number) = LOWER(?)`).get(d.room_number);
    if (dup) {
      return res.status(409).json({ error: { code: 'DUPLICATE_ROOM', message: `Room ${d.room_number} already exists.` } });
    }

    const info = db.prepare(`
      INSERT INTO rooms (room_number, room_type_id, floor, status, notes, is_blocked, block_reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      d.room_number,
      d.room_type_id,
      d.floor,
      d.status,
      d.notes,
      ['maintenance', 'out_of_service'].includes(d.status) ? 1 : 0,
      ['maintenance', 'out_of_service'].includes(d.status) ? 'Initial maintenance hold' : null
    );
    const roomId = Number(info.lastInsertRowid);
    db.prepare(`INSERT INTO room_status_history (room_id, from_status, to_status, reason, changed_by) VALUES (?, 'new', ?, ?, ?)`).run(
      roomId, d.status, 'Physical room added to inventory', req.staff!.email
    );
    if (d.status === 'dirty') {
      db.prepare(`
        INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
        VALUES (?, 'turnover', 'dirty', 'normal', 'Unassigned', ?, 'Auto-created on room addition')
      `).run(roomId, JSON.stringify(['Inspect linen & setup', 'Sanitize bathroom', 'Restock amenities', 'Final inspection']));
    }
    h.logAudit(req.staff, 'create_room', 'room', roomId, d as unknown as Record<string, unknown>);
    res.status(201).json({ data: db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(roomId) });
  });

  app.delete('/api/v1/admin/rooms/:id', h.requireAuth, h.requirePermission('rooms:write'), (req, res) => {
    const id = Number(req.params.id);
    const room = db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!room) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } });
    if (room.status === 'occupied') {
      return res.status(400).json({ error: { code: 'ROOM_OCCUPIED', message: 'Cannot remove an occupied room. Check out the guest first.' } });
    }
    const activeRef = db.prepare(`
      SELECT reference FROM reservations
      WHERE assigned_room_id = ? AND status IN ('pending', 'tentative', 'confirmed', 'checked_in')
      LIMIT 1
    `).get(id) as { reference: string } | undefined;
    if (activeRef) {
      return res.status(400).json({
        error: {
          code: 'ROOM_HAS_RESERVATION',
          message: `Room ${room.room_number} is assigned to active reservation ${activeRef.reference}. Reassign or cancel that booking first.`,
        },
      });
    }
    db.prepare(`DELETE FROM rooms WHERE id = ?`).run(id);
    h.logAudit(req.staff, 'delete_room', 'room', id, { room_number: room.room_number });
    res.json({ ok: true });
  });

  // 3. Sync Dirty/Cleaning Rooms directly into Housekeeping Tasks
  app.post('/api/v1/admin/housekeeping/sync-dirty', h.requireAuth, h.requirePermission('housekeeping:write'), (req, res) => {
    const dirtyRooms = db.prepare(`
      SELECT r.id, r.room_number, r.status
      FROM rooms r
      WHERE r.status IN ('dirty', 'cleaning')
        AND NOT EXISTS (SELECT 1 FROM housekeeping_tasks ht WHERE ht.room_id = r.id AND ht.status != 'ready')
    `).all() as { id: number; room_number: string; status: string }[];

    const checklist = JSON.stringify([
      { label: 'Strip linen & fresh bed make-up', done: false },
      { label: 'Sanitize bathroom & fixtures', done: false },
      { label: 'Restock Satvik water & amenities', done: false },
      { label: 'Supervisor final inspection', done: false },
    ]);
    const ins = db.prepare(`
      INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
      VALUES (?, 'turnover', ?, 'high', 'Unassigned', ?, 'Auto-synced from Room Rack status')
    `);
    for (const rm of dirtyRooms) {
      ins.run(rm.id, rm.status === 'cleaning' ? 'cleaning' : 'dirty', checklist);
    }
    h.logAudit(req.staff, 'sync_dirty_housekeeping', 'housekeeping_task', 'batch', { created: dirtyRooms.length });
    res.json({ ok: true, created_count: dirtyRooms.length });
  });

  // 4. Unified Staff Mobile Ops Workspace Feed & Shift Handoff Notes
  app.get('/api/v1/admin/mobile-ops', h.requireAuth, h.requirePermission('hms:read'), (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const rooms = buildSyncedRoomsPayload();

    const arrivals = db.prepare(`
      SELECT r.*, g.full_name as guest_name, g.phone as guest_phone, rt.name_json as room_type_name_json, rm.room_number as assigned_room_number
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      JOIN room_types rt ON rt.id = r.room_type_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.status IN ('confirmed', 'pending', 'tentative') AND r.check_in <= ?
      ORDER BY r.check_in ASC, r.id ASC
    `).all(today) as Record<string, unknown>[];

    const departures = db.prepare(`
      SELECT r.*, g.full_name as guest_name, g.phone as guest_phone, rm.room_number as assigned_room_number
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.status = 'checked_in' AND r.check_out <= ?
      ORDER BY r.check_out ASC
    `).all(today) as Record<string, unknown>[];

    const inHouse = db.prepare(`
      SELECT r.*, g.full_name as guest_name, g.phone as guest_phone, rm.room_number as assigned_room_number
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.status = 'checked_in'
      ORDER BY rm.room_number ASC
    `).all() as Record<string, unknown>[];

    const hkRaw = db.prepare(`
      SELECT h.*, r.room_number, r.floor, r.status as room_status, r.room_type_id
      FROM housekeeping_tasks h
      JOIN rooms r ON r.id = h.room_id
      ORDER BY CASE h.status WHEN 'dirty' THEN 1 WHEN 'cleaning' THEN 2 WHEN 'inspection' THEN 3 ELSE 4 END,
               CASE h.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
               h.id DESC
      LIMIT 120
    `).all() as Record<string, unknown>[];

    const housekeepingTasks = hkRaw.map((t) => ({
      ...t,
      checklist: normalizeChecklist(t.checklist_json),
    }));

    const maintenanceTickets = db.prepare(`
      SELECT m.*, r.room_number
      FROM maintenance_tickets m
      LEFT JOIN rooms r ON r.id = m.room_id
      ORDER BY CASE WHEN m.status IN ('completed','verified') THEN 2 ELSE 1 END,
               CASE m.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
               m.id DESC
      LIMIT 100
    `).all();

    const guestServices = db.prepare(`
      SELECT * FROM guest_service_requests
      ORDER BY CASE WHEN status IN ('completed','cancelled') THEN 2 ELSE 1 END,
               CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,
               id DESC
      LIMIT 120
    `).all() as Record<string, unknown>[];

    const lostAndFound = db.prepare(`SELECT * FROM lost_and_found ORDER BY id DESC LIMIT 40`).all();

    const shiftNotesRaw = db.prepare(`
      SELECT * FROM staff_shift_notes
      ORDER BY resolved ASC, pinned DESC, CASE priority WHEN 'urgent' THEN 1 ELSE 2 END, id DESC
      LIMIT 50
    `).all() as Record<string, unknown>[];

    const shiftNotes = shiftNotesRaw.map((n) => ({
      id: Number(n.id),
      department: String(n.department || 'all'),
      priority: String(n.priority || 'normal'),
      message: String(n.message || ''),
      author_name: String(n.author_name || 'Staff'),
      author_role: String(n.author_role || ''),
      pinned: Boolean(n.pinned),
      resolved: Boolean(n.resolved),
      resolved_by: n.resolved_by ? String(n.resolved_by) : null,
      created_at: String(n.created_at || ''),
    }));

    const staffRoster = db.prepare(`SELECT id, full_name, role FROM staff_users WHERE active = 1 ORDER BY full_name ASC`).all();

    const openHkCount = housekeepingTasks.filter((t) => String((t as Record<string, unknown>).status) !== 'ready').length;
    const dirtyRoomsCount = rooms.filter((r) => ['dirty', 'cleaning'].includes(r.status)).length;
    const openMaintCount = (maintenanceTickets as Record<string, unknown>[]).filter((m) => !['completed', 'verified'].includes(String(m.status))).length;
    const openQrCount = guestServices.filter((g) => !['completed', 'cancelled'].includes(String(g.status))).length;
    const pinnedNotesCount = shiftNotes.filter((n) => !n.resolved && (n.pinned || n.priority === 'urgent')).length;

    res.json({
      server_date: today,
      staff_roster: staffRoster,
      rooms,
      arrivals,
      departures,
      in_house: inHouse,
      housekeeping_tasks: housekeepingTasks,
      maintenance_tickets: maintenanceTickets,
      guest_services: guestServices,
      lost_and_found: lostAndFound,
      shift_notes: shiftNotes,
      summary: {
        arrivals_count: arrivals.length,
        departures_count: departures.length,
        in_house_count: inHouse.length,
        open_hk_count: openHkCount,
        dirty_rooms_count: dirtyRoomsCount,
        open_maint_count: openMaintCount,
        open_qr_count: openQrCount,
        pinned_notes_count: pinnedNotesCount,
      },
    });
  });

  app.post('/api/v1/admin/mobile-ops/shift-notes', h.requireAuth, h.requirePermission('hms:read'), (req, res) => {
    const schema = z.object({
      department: z.enum(['all', 'frontdesk', 'housekeeping', 'maintenance', 'restaurant']).default('all'),
      priority: z.enum(['normal', 'urgent']).default('normal'),
      message: z.string().trim().min(2).max(500),
      pinned: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid shift handoff note.' } });
    }
    const d = parsed.data;
    const info = db.prepare(`
      INSERT INTO staff_shift_notes (department, priority, message, author_name, author_role, pinned)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(d.department, d.priority, d.message, req.staff!.full_name, req.staff!.role, d.pinned ? 1 : 0);
    const created = db.prepare(`SELECT * FROM staff_shift_notes WHERE id = ?`).get(info.lastInsertRowid) as Record<string, unknown>;
    res.status(201).json({
      data: {
        ...created,
        pinned: Boolean(created.pinned),
        resolved: Boolean(created.resolved),
      },
    });
  });

  app.patch('/api/v1/admin/mobile-ops/shift-notes/:id', h.requireAuth, h.requirePermission('hms:read'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      pinned: z.boolean().optional(),
      resolved: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid shift note update.' } });
    const existing = db.prepare(`SELECT * FROM staff_shift_notes WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Note not found.' } });

    const nextPinned = parsed.data.pinned !== undefined ? (parsed.data.pinned ? 1 : 0) : Number(existing.pinned);
    const nextResolved = parsed.data.resolved !== undefined ? (parsed.data.resolved ? 1 : 0) : Number(existing.resolved);
    const resolvedBy = parsed.data.resolved === true ? req.staff!.full_name : parsed.data.resolved === false ? null : (existing.resolved_by as string | null);

    db.prepare(`UPDATE staff_shift_notes SET pinned = ?, resolved = ?, resolved_by = ? WHERE id = ?`).run(
      nextPinned, nextResolved, resolvedBy, id
    );
    res.json({ ok: true });
  });
}
