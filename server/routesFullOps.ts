import type { Express } from 'express';
import { z } from 'zod';
import { computeAndSaveNightAudit } from './automationEngine.ts';
import { db } from './db.ts';
import { emitStaffNotification } from './notificationsService.ts';
import type { AuthHelpers } from './routesExtended.ts';
import { insertImmutableFolioEntry } from './routesVisualCmsAndHms.ts';
import { hasPermission } from './security.ts';

function csvSafeCell(value: unknown): string {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCsvRows(raw: string): string[][] {
  const input = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          curField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        curField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      curRow.push(curField);
      curField = '';
    } else if (ch === '\n') {
      curRow.push(curField);
      if (curRow.some((c) => c.trim() !== '')) rows.push(curRow);
      curRow = [];
      curField = '';
    } else {
      curField += ch;
    }
  }
  if (curField.length > 0 || curRow.length > 0) {
    curRow.push(curField);
    if (curRow.some((c) => c.trim() !== '')) rows.push(curRow);
  }
  return rows;
}

function toBoolCsv(val: string | undefined, fallback = true): boolean {
  if (!val || !val.trim()) return fallback;
  const v = val.trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'active', 'available'].includes(v);
}

export function registerFullOpsRoutes(app: Express, helpers: AuthHelpers) {
  const { requireAuth, requirePermission, logAudit, rateLimit } = helpers;

  // ==========================================
  // 1. PUBLIC GUEST QR SELF-ORDERING & LIVE TRACKER
  // ==========================================
  app.post('/api/v1/public/restaurant/orders', rateLimit(25, 60_000), (req, res) => {
    const schema = z.object({
      order_type: z.enum(['dine_in', 'room_service', 'takeaway', 'local_delivery']).default('dine_in'),
      table_number: z.string().max(24).optional().default(''),
      room_number: z.string().max(30).optional().default(''),
      booking_reference: z.string().max(40).optional().default(''),
      guest_name: z.string().trim().min(1).max(120),
      guest_phone: z.string().trim().max(40).optional().default(''),
      delivery_location: z.string().trim().max(240).optional().default(''),
      kitchen_notes: z.string().trim().max(300).optional().default(''),
      charge_to_room: z.boolean().optional().default(false),
      items: z
        .array(
          z.object({
            menu_item_id: z.number().int().positive(),
            qty: z.number().int().min(1).max(30),
            note: z.string().max(120).optional().default(''),
          })
        )
        .min(1)
        .max(40),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Please select valid menu items and guest details.' } });
    }
    const d = parsed.data;

    if (d.order_type === 'dine_in' && !d.table_number.trim()) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Select a dining table number (e.g. T1).' } });
    }
    if (d.order_type === 'room_service' && !d.room_number.trim()) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Room number is required for Room Service.' } });
    }
    if (d.order_type === 'local_delivery' && (!d.delivery_location.trim() || !d.guest_phone.trim())) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Delivery address and phone are required for local delivery.' } });
    }

    // Resolve and price items strictly from server DB
    const verifiedItems: { menu_item_id: number; name: string; qty: number; price_npr: number; note: string; no_onion_garlic: boolean }[] = [];
    for (const item of d.items) {
      const row = db.prepare(`SELECT id, name_json, price_npr, no_onion_garlic, available FROM restaurant_menu_items WHERE id = ?`).get(item.menu_item_id) as
        | { id: number; name_json: string; price_npr: number; no_onion_garlic: number; available: number }
        | undefined;
      if (!row) {
        return res.status(400).json({ error: { code: 'INVALID_MENU_ITEM', message: `Menu item #${item.menu_item_id} was not found.` } });
      }
      if (!row.available) {
        let nm = `#${row.id}`;
        try {
          nm = (JSON.parse(row.name_json) as { en?: string }).en || nm;
        } catch {
          // ignore
        }
        return res.status(400).json({ error: { code: 'ITEM_SOLD_OUT', message: `${nm} is currently sold out.` } });
      }
      let dishName = `Dish #${row.id}`;
      try {
        dishName = (JSON.parse(row.name_json) as { en?: string }).en || dishName;
      } catch {
        // ignore
      }
      verifiedItems.push({
        menu_item_id: row.id,
        name: dishName,
        qty: item.qty,
        price_npr: Number(row.price_npr),
        note: item.note || '',
        no_onion_garlic: Boolean(row.no_onion_garlic),
      });
    }

    // Verify checked-in reservation if guest requests posting to room folio
    let matchedReservationId: number | null = null;
    if (d.charge_to_room) {
      if (!d.booking_reference.trim() || !d.room_number.trim()) {
        return res.status(400).json({
          error: { code: 'FOLIO_VERIFY_REQUIRED', message: 'Provide both Room Number and Booking Reference (e.g. ANP-...) to post directly to Room Folio.' },
        });
      }
      const resRow = db.prepare(`
        SELECT r.id, r.status, rm.room_number as assigned_room_number
        FROM reservations r
        LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
        WHERE UPPER(r.reference) = UPPER(?)
      `).get(d.booking_reference.trim()) as { id: number; status: string; assigned_room_number: string | null } | undefined;

      if (!resRow || resRow.status !== 'checked_in') {
        return res.status(400).json({
          error: { code: 'FOLIO_VERIFY_FAILED', message: 'Checked-in reservation not found for that booking reference.' },
        });
      }
      if (resRow.assigned_room_number && resRow.assigned_room_number.trim() !== d.room_number.trim()) {
        return res.status(400).json({
          error: { code: 'ROOM_MISMATCH', message: 'Room number does not match the checked-in reservation.' },
        });
      }
      matchedReservationId = resRow.id;
    }

    const subtotalNpr = Math.round(verifiedItems.reduce((s, it) => s + it.qty * it.price_npr, 0));
    const deliveryFeeNpr = d.order_type === 'local_delivery' ? 100 : 0;
    const totalNpr = subtotalNpr + deliveryFeeNpr;
    const source = d.order_type === 'dine_in' ? 'qr_table' : 'qr_room';
    const roomLabel = d.order_type === 'room_service' ? d.room_number.trim() : d.order_type === 'local_delivery' ? 'Local Delivery' : d.order_type === 'takeaway' ? 'Takeaway' : 'Dine-In';
    const isFolioPosted = Boolean(matchedReservationId);

    const tx = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO restaurant_orders (
          reservation_id, room_number, table_number, order_type, source, guest_name, items_json, kitchen_notes,
          subtotal_npr, tax_npr, delivery_fee_npr, delivery_location, delivery_phone, total_npr, charge_to_room,
          payment_status, payment_method, status, delivery_status, created_by, settled_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, 'received', 'pending', 'guest_qr', ?)
      `).run(
        matchedReservationId,
        roomLabel,
        d.order_type === 'dine_in' ? d.table_number.trim().toUpperCase() : '',
        d.order_type,
        source,
        d.guest_name,
        JSON.stringify(verifiedItems),
        d.kitchen_notes,
        subtotalNpr,
        deliveryFeeNpr,
        d.delivery_location,
        d.guest_phone,
        totalNpr,
        isFolioPosted ? 1 : 0,
        isFolioPosted ? 'billed_to_room' : 'open',
        isFolioPosted ? 'room_folio' : 'unpaid',
        isFolioPosted ? new Date().toISOString() : null
      );
      const orderId = Number(info.lastInsertRowid);
      const billNumber = `PAR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(orderId).padStart(4, '0')}`;
      db.prepare(`UPDATE restaurant_orders SET bill_number = ? WHERE id = ?`).run(billNumber, orderId);

      if (isFolioPosted && matchedReservationId) {
        const rRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(matchedReservationId) as Record<string, unknown>;
        const nextExtras = Number(rRow.extras_npr) + totalNpr;
        const nextTotal = Number(rRow.total_npr) + totalNpr;
        const paid = Number(rRow.paid_npr);
        const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          nextExtras, nextTotal, payStatus, matchedReservationId
        );
        insertImmutableFolioEntry({
          reservationId: matchedReservationId,
          entryType: 'restaurant',
          description: `Guest QR Dining ${billNumber} (${verifiedItems.map((x) => `${x.qty}x ${x.name}`).join(', ')})`,
          amountNpr: totalNpr,
          referenceId: billNumber,
          folioBucket: 'B',
          recordedBy: `guest_qr:${d.room_number.trim()}`,
        });
      }
      return { orderId, billNumber };
    });

    const out = tx.immediate();
    emitStaffNotification({
      category: 'restaurant',
      severity: 'high',
      title: `QR Order #${out.orderId} · ${d.order_type === 'dine_in' ? `Table ${d.table_number.toUpperCase()}` : roomLabel}`,
      message: `${d.guest_name} (${verifiedItems.length} item types) · NPR ${totalNpr.toLocaleString()}`,
      targetModule: 'kitchen',
      entityType: 'restaurant_order',
      entityId: out.orderId,
    });

    res.status(201).json({
      data: {
        id: out.orderId,
        bill_number: out.billNumber,
        status: 'received',
        delivery_status: 'pending',
        total_npr: totalNpr,
        delivery_fee_npr: deliveryFeeNpr,
        charge_to_room: isFolioPosted,
        items: verifiedItems,
      },
    });
  });

  app.get('/api/v1/public/restaurant/orders/:id', rateLimit(60, 60_000), (req, res) => {
    const id = Number(req.params.id);
    const verifier = String(req.query.verifier || '').trim().toUpperCase();
    if (!verifier) {
      return res.status(400).json({ error: { code: 'VERIFIER_REQUIRED', message: 'Bill number or location verifier required.' } });
    }
    const row = db.prepare(`SELECT * FROM restaurant_orders WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Order not found.' } });

    const matches =
      String(row.bill_number || '').toUpperCase() === verifier ||
      String(row.room_number || '').toUpperCase() === verifier ||
      String(row.table_number || '').toUpperCase() === verifier;
    if (!matches) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Order tracker verifier mismatch.' } });
    }

    res.json({
      data: {
        id: Number(row.id),
        bill_number: String(row.bill_number || ''),
        order_type: String(row.order_type || 'dine_in'),
        room_number: String(row.room_number || ''),
        table_number: String(row.table_number || ''),
        status: String(row.status),
        delivery_status: String(row.delivery_status || 'pending'),
        assigned_runner: String(row.assigned_runner || ''),
        total_npr: Number(row.total_npr || 0),
        charge_to_room: Boolean(row.charge_to_room),
        items: JSON.parse(String(row.items_json || '[]')),
        created_at: String(row.created_at),
        prep_started_at: row.prep_started_at || null,
        ready_at: row.ready_at || null,
        delivered_at: row.delivered_at || null,
      },
    });
  });

  // ==========================================
  // 2. KITCHEN DISPLAY SYSTEM (KDS) & DELIVERY DISPATCH
  // ==========================================
  app.get('/api/v1/admin/kitchen/board', requireAuth, requirePermission('hms:read'), (req, res) => {
    const allowed =
      hasPermission(req.staff!.role, 'kitchen:read') ||
      hasPermission(req.staff!.role, 'restaurant:order') ||
      hasPermission(req.staff!.role, 'restaurant:write');
    if (!allowed) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Kitchen monitor access restricted.' } });
    }

    const today = new Date().toISOString().slice(0, 10);
    const orders = db.prepare(`
      SELECT * FROM restaurant_orders
      WHERE status != 'cancelled' AND (status != 'served' OR delivery_status != 'delivered' OR DATE(created_at) = ?)
      ORDER BY id ASC
      LIMIT 150
    `).all(today) as Record<string, unknown>[];

    const mapped: Array<Record<string, unknown> & { status?: string; delivery_status?: string; charge_to_room: boolean }> =
      orders.map((o) => ({
        ...o,
        status: String(o.status || ''),
        delivery_status: String(o.delivery_status || 'pending'),
        charge_to_room: Boolean(o.charge_to_room),
      }));

    const activeQueue = mapped.filter((o) => o.status === 'received' || o.status === 'preparing');
    const deliveryQueue = mapped.filter(
      (o) =>
        o.status === 'ready' ||
        (o.status === 'served' && o.delivery_status !== 'delivered') ||
        o.delivery_status === 'ready_for_pickup' ||
        o.delivery_status === 'out_for_delivery'
    );
    const completedToday = mapped.filter((o) => o.status === 'served' && o.delivery_status === 'delivered').reverse().slice(0, 20);

    const menuStock = db
      .prepare(`SELECT id, category, name_json, price_npr, no_onion_garlic, available FROM restaurant_menu_items ORDER BY category ASC, id ASC`)
      .all() as { id: number; category: string; name_json: string; price_npr: number; no_onion_garlic: number; available: number }[];

    const runners = db
      .prepare(`
        SELECT id, full_name, role FROM staff_users
        WHERE active = 1 AND role IN ('restaurant_junior', 'restaurant_manager', 'kitchen_head', 'reception', 'front_office_manager', 'manager', 'housekeeping')
        ORDER BY full_name ASC
      `)
      .all();

    res.json({
      active_queue: activeQueue,
      delivery_queue: deliveryQueue,
      completed_today: completedToday,
      menu_stock: menuStock.map((m) => ({
        id: m.id,
        category: m.category,
        name: (() => {
          try {
            return (JSON.parse(m.name_json) as { en?: string }).en || `#${m.id}`;
          } catch {
            return `#${m.id}`;
          }
        })(),
        price_npr: m.price_npr,
        no_onion_garlic: Boolean(m.no_onion_garlic),
        available: Boolean(m.available),
      })),
      runners,
    });
  });

  app.patch('/api/v1/admin/kitchen/orders/:id/stage', requireAuth, requirePermission('hms:read'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      action: z.enum(['start_prep', 'mark_ready', 'dispatch_delivery', 'mark_delivered', 'recall']),
      assigned_runner: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid kitchen stage action.' } });

    const { action, assigned_runner } = parsed.data;
    const isKitchenStage = action === 'start_prep' || action === 'mark_ready' || action === 'recall';
    const hasKitchenPerm = hasPermission(req.staff!.role, 'kitchen:write') || hasPermission(req.staff!.role, 'restaurant:write');
    const hasRunnerPerm = hasPermission(req.staff!.role, 'restaurant:order') || hasKitchenPerm;

    if (isKitchenStage && !hasKitchenPerm) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' requires 'kitchen:write' permission.` } });
    }
    if (!isKitchenStage && !hasRunnerPerm) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' cannot dispatch or deliver orders.` } });
    }

    const existing = db.prepare(`SELECT * FROM restaurant_orders WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Order not found.' } });

    const now = new Date().toISOString();
    if (action === 'start_prep') {
      db.prepare(`UPDATE restaurant_orders SET status = 'preparing', prep_started_at = COALESCE(prep_started_at, ?) WHERE id = ?`).run(now, id);
    } else if (action === 'mark_ready') {
      db.prepare(`UPDATE restaurant_orders SET status = 'ready', delivery_status = 'ready_for_pickup', ready_at = ? WHERE id = ?`).run(now, id);
      emitStaffNotification({
        category: 'restaurant',
        severity: 'high',
        title: `Dish Ready #${id} · ${existing.table_number ? `Table ${existing.table_number}` : String(existing.room_number)}`,
        message: `${String(existing.guest_name)} — ready at Kitchen Pass for pickup/delivery`,
        targetModule: 'restaurant',
        entityType: 'restaurant_order',
        entityId: id,
      });
    } else if (action === 'dispatch_delivery') {
      const runner = (assigned_runner || req.staff!.full_name).trim();
      db.prepare(`UPDATE restaurant_orders SET status = 'ready', delivery_status = 'out_for_delivery', assigned_runner = ? WHERE id = ?`).run(runner, id);
    } else if (action === 'mark_delivered') {
      const runner = (assigned_runner || String(existing.assigned_runner || '') || req.staff!.full_name).trim();
      db.prepare(`UPDATE restaurant_orders SET status = 'served', delivery_status = 'delivered', assigned_runner = ?, delivered_at = ? WHERE id = ?`).run(runner, now, id);
    } else if (action === 'recall') {
      db.prepare(`UPDATE restaurant_orders SET status = 'preparing', delivery_status = 'pending' WHERE id = ?`).run(id);
    }

    logAudit(req.staff, `kitchen_${action}`, 'restaurant_order', id, { assigned_runner });
    res.json({ ok: true });
  });

  app.patch('/api/v1/admin/kitchen/menu/:id/stock', requireAuth, requirePermission('hms:read'), (req, res) => {
    if (!hasPermission(req.staff!.role, 'kitchen:write') && !hasPermission(req.staff!.role, 'restaurant:write')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only Kitchen Head, Restaurant Manager, or Management can toggle dish stock.' } });
    }
    const id = Number(req.params.id);
    const available = Boolean(req.body?.available);
    db.prepare(`UPDATE restaurant_menu_items SET available = ? WHERE id = ?`).run(available ? 1 : 0, id);
    logAudit(req.staff, 'toggle_dish_stock', 'restaurant_menu_item', id, { available });
    res.json({ ok: true, available });
  });

  // ==========================================
  // 3. MENU & ROOM RATES CSV BULK EXPORT / IMPORT
  // ==========================================
  app.get('/api/v1/admin/restaurant/menu/csv', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const items = db.prepare(`SELECT * FROM restaurant_menu_items ORDER BY id ASC`).all() as Record<string, unknown>[];
    const header = ['id', 'category', 'name_en', 'name_ne', 'name_hi', 'description_en', 'price_npr', 'no_onion_garlic', 'timing', 'available'];
    const lines = [header.join(',')];
    for (const item of items) {
      let nm: Record<string, string> = {};
      let desc: Record<string, string> = {};
      try { nm = JSON.parse(String(item.name_json || '{}')); } catch { /* ignore */ }
      try { desc = JSON.parse(String(item.description_json || '{}')); } catch { /* ignore */ }
      lines.push(
        [
          item.id,
          item.category,
          nm.en || '',
          nm.ne || '',
          nm.hi || '',
          desc.en || '',
          item.price_npr,
          Boolean(item.no_onion_garlic) ? 'true' : 'false',
          item.timing || 'All Day (07:00 - 22:00)',
          Boolean(item.available) ? 'true' : 'false',
        ]
          .map(csvSafeCell)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="parikar-menu-rates.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  });

  app.post('/api/v1/admin/restaurant/menu/csv-import', requireAuth, requirePermission('hms:read'), (req, res) => {
    if (!hasPermission(req.staff!.role, 'rates:bulk_csv') && !hasPermission(req.staff!.role, 'restaurant:write')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Bulk menu CSV import requires Restaurant Manager or bulk CSV permission.' } });
    }
    const schema = z.object({
      csv_text: z.string().min(5).max(500_000),
      dry_run: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide valid CSV file text.' } });

    const rawRows = parseCsvRows(parsed.data.csv_text);
    if (rawRows.length < 2) {
      return res.status(400).json({ error: { code: 'EMPTY_CSV', message: 'CSV must contain a header row and at least one dish row.' } });
    }

    const headers = rawRows[0].map((h) => h.trim().toLowerCase());
    const idx = (col: string) => headers.indexOf(col);
    if (idx('name_en') === -1 || idx('price_npr') === -1) {
      return res.status(400).json({ error: { code: 'INVALID_HEADER', message: 'CSV requires at least name_en and price_npr columns.' } });
    }

    const existingById = new Map<number, Record<string, unknown>>();
    const existingByName = new Map<string, Record<string, unknown>>();
    for (const r of db.prepare(`SELECT * FROM restaurant_menu_items`).all() as Record<string, unknown>[]) {
      existingById.set(Number(r.id), r);
      try {
        const nm = (JSON.parse(String(r.name_json || '{}')) as { en?: string }).en || '';
        if (nm) existingByName.set(nm.trim().toLowerCase(), r);
      } catch {
        // ignore
      }
    }

    const creates: { row: number; category: string; name_en: string; price_npr: number }[] = [];
    const updates: { row: number; id: number; name_en: string; old_price_npr: number; new_price_npr: number }[] = [];
    const errors: { row: number; message: string }[] = [];
    const preparedOps: {
      mode: 'create' | 'update';
      id?: number;
      category: string;
      name_json: string;
      description_json: string;
      price_npr: number;
      no_onion_garlic: number;
      timing: string;
      available: number;
    }[] = [];

    for (let i = 1; i < rawRows.length; i++) {
      const cells = rawRows[i];
      const get = (c: string) => {
        const colIdx = idx(c);
        return colIdx >= 0 ? (cells[colIdx] || '').trim() : '';
      };
      const rowNum = i + 1;
      const rawId = Number(get('id') || 0);
      const nameEn = get('name_en');
      const category = get('category') || 'Nepalese Specialties';
      const priceNpr = Number(get('price_npr'));
      if (!nameEn || nameEn.length < 2) {
        errors.push({ row: rowNum, message: 'Missing dish name (name_en).' });
        continue;
      }
      if (!Number.isFinite(priceNpr) || priceNpr < 10 || priceNpr > 50000) {
        errors.push({ row: rowNum, message: `Invalid price_npr '${get('price_npr')}' for ${nameEn}.` });
        continue;
      }
      const noOnionGarlic = toBoolCsv(get('no_onion_garlic'), false) ? 1 : 0;
      const available = toBoolCsv(get('available'), true) ? 1 : 0;
      const timing = get('timing') || 'All Day (07:00 - 22:00)';
      const descEn = get('description_en') || 'Prepared fresh in Parikar 100% Pure Veg Kitchen.';
      const nameJson = JSON.stringify({
        en: nameEn,
        ne: get('name_ne') || nameEn,
        hi: get('name_hi') || nameEn,
      });
      const descJson = JSON.stringify({ en: descEn, ne: descEn, hi: descEn });

      const match = (rawId > 0 && existingById.get(rawId)) || existingByName.get(nameEn.toLowerCase());
      if (match) {
        const oldPrice = Number(match.price_npr);
        updates.push({ row: rowNum, id: Number(match.id), name_en: nameEn, old_price_npr: oldPrice, new_price_npr: priceNpr });
        preparedOps.push({
          mode: 'update',
          id: Number(match.id),
          category,
          name_json: nameJson,
          description_json: descJson,
          price_npr: priceNpr,
          no_onion_garlic: noOnionGarlic,
          timing,
          available,
        });
      } else {
        creates.push({ row: rowNum, category, name_en: nameEn, price_npr: priceNpr });
        preparedOps.push({
          mode: 'create',
          category,
          name_json: nameJson,
          description_json: descJson,
          price_npr: priceNpr,
          no_onion_garlic: noOnionGarlic,
          timing,
          available,
        });
      }
    }

    if (parsed.data.dry_run) {
      return res.json({ dry_run: true, total_rows: rawRows.length - 1, creates, updates, errors });
    }
    if (errors.length > 0 && preparedOps.length === 0) {
      return res.status(400).json({ error: { code: 'CSV_VALIDATION_FAILED', message: errors[0].message } });
    }

    const tx = db.transaction(() => {
      const ins = db.prepare(`
        INSERT INTO restaurant_menu_items (category, name_json, description_json, price_npr, is_pure_veg, no_onion_garlic, allergens_json, timing, available, image_url)
        VALUES (?, ?, ?, ?, 1, ?, '[]', ?, ?, '/assets/hotel/parikar/parikar-1.jpg')
      `);
      const upd = db.prepare(`
        UPDATE restaurant_menu_items SET category = ?, name_json = ?, description_json = ?, price_npr = ?, no_onion_garlic = ?, timing = ?, available = ?
        WHERE id = ?
      `);
      for (const op of preparedOps) {
        if (op.mode === 'update' && op.id) {
          upd.run(op.category, op.name_json, op.description_json, op.price_npr, op.no_onion_garlic, op.timing, op.available, op.id);
        } else {
          ins.run(op.category, op.name_json, op.description_json, op.price_npr, op.no_onion_garlic, op.timing, op.available);
        }
      }
    });
    tx.immediate();
    logAudit(req.staff, 'menu_csv_import', 'restaurant_menu_items', 'bulk', { created: creates.length, updated: updates.length, errors: errors.length });
    res.json({ ok: true, created_count: creates.length, updated_count: updates.length, error_count: errors.length, errors });
  });

  app.get('/api/v1/admin/rates/overrides/csv', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`SELECT room_type_id, start_date, end_date, rate_npr, label FROM rate_overrides ORDER BY start_date ASC`).all() as Record<string, unknown>[];
    const header = ['room_type_id', 'start_date', 'end_date', 'rate_npr', 'label'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push([r.room_type_id, r.start_date, r.end_date, r.rate_npr, r.label].map(csvSafeCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ananda-seasonal-rates.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  });

  app.post('/api/v1/admin/rates/overrides/csv-import', requireAuth, requirePermission('rates:write'), (req, res) => {
    if (!hasPermission(req.staff!.role, 'rates:bulk_csv')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' requires 'rates:bulk_csv' permission.` } });
    }
    const schema = z.object({
      csv_text: z.string().min(5).max(500_000),
      dry_run: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide valid CSV file text.' } });

    const rawRows = parseCsvRows(parsed.data.csv_text);
    if (rawRows.length < 2) {
      return res.status(400).json({ error: { code: 'EMPTY_CSV', message: 'CSV must contain a header row and at least one rate override row.' } });
    }
    const headers = rawRows[0].map((h) => h.trim().toLowerCase());
    const idx = (col: string) => headers.indexOf(col);
    if (idx('room_type_id') === -1 || idx('start_date') === -1 || idx('end_date') === -1 || idx('rate_npr') === -1) {
      return res.status(400).json({ error: { code: 'INVALID_HEADER', message: 'Required CSV columns: room_type_id, start_date, end_date, rate_npr, label.' } });
    }

    const validRoomIds = new Set(
      (db.prepare(`SELECT id FROM room_types`).all() as { id: string }[]).map((r) => r.id)
    );
    const guardrails = new Map<string, { min_rate_npr: number; max_rate_npr: number }>();
    for (const g of db.prepare(`SELECT room_type_id, min_rate_npr, max_rate_npr FROM yield_guardrails`).all() as { room_type_id: string; min_rate_npr: number; max_rate_npr: number }[]) {
      guardrails.set(g.room_type_id, g);
    }

    const preview: { row: number; room_type_id: string; start_date: string; end_date: string; rate_npr: number; label: string; warning?: string }[] = [];
    const errors: { row: number; message: string }[] = [];

    for (let i = 1; i < rawRows.length; i++) {
      const cells = rawRows[i];
      const get = (c: string) => {
        const colIdx = idx(c);
        return colIdx >= 0 ? (cells[colIdx] || '').trim() : '';
      };
      const rowNum = i + 1;
      const roomTypeId = get('room_type_id');
      const startDate = get('start_date');
      const endDate = get('end_date');
      const rateNpr = Number(get('rate_npr'));
      const label = get('label') || 'CSV Seasonal Tariff';

      if (!validRoomIds.has(roomTypeId)) {
        errors.push({ row: rowNum, message: `Unknown room_type_id '${roomTypeId}'.` });
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
        errors.push({ row: rowNum, message: `Invalid date range '${startDate}' → '${endDate}'.` });
        continue;
      }
      if (!Number.isFinite(rateNpr) || rateNpr < 300 || rateNpr > 200000) {
        errors.push({ row: rowNum, message: `Invalid rate_npr '${get('rate_npr')}'.` });
        continue;
      }
      const gr = guardrails.get(roomTypeId);
      let warning: string | undefined;
      if (gr && (rateNpr < gr.min_rate_npr || rateNpr > gr.max_rate_npr)) {
        warning = `Outside yield guardrail (${gr.min_rate_npr}–${gr.max_rate_npr})`;
      }
      preview.push({ row: rowNum, room_type_id: roomTypeId, start_date: startDate, end_date: endDate, rate_npr: rateNpr, label, warning });
    }

    if (parsed.data.dry_run) {
      return res.json({ dry_run: true, valid_rows: preview, errors });
    }
    if (preview.length === 0) {
      return res.status(400).json({ error: { code: 'CSV_VALIDATION_FAILED', message: errors[0]?.message || 'No valid rate rows.' } });
    }

    const tx = db.transaction(() => {
      const ins = db.prepare(`INSERT INTO rate_overrides (room_type_id, start_date, end_date, rate_npr, label) VALUES (?, ?, ?, ?, ?)`);
      for (const r of preview) {
        ins.run(r.room_type_id, r.start_date, r.end_date, r.rate_npr, r.label);
      }
    });
    tx.immediate();
    logAudit(req.staff, 'rates_csv_import', 'rate_overrides', 'bulk', { inserted: preview.length });
    res.json({ ok: true, inserted_count: preview.length, errors });
  });

  // ==========================================
  // 4. NIGHT AUDIT ROOM POSTING, SPLIT FOLIO & AIRPORT TRANSFERS
  // ==========================================
  app.post('/api/v1/admin/night-audit/post-room-charges', requireAuth, requirePermission('finance:write'), (req, res) => {
    const auditDate = typeof req.body?.audit_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.audit_date)
      ? req.body.audit_date
      : new Date().toISOString().slice(0, 10);

    const checkedIn = db.prepare(`
      SELECT r.id, r.reference, r.subtotal_npr, r.tax_npr, r.nights, rm.room_number
      FROM reservations r
      LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
      WHERE r.status = 'checked_in' AND r.check_in <= ? AND r.check_out > ?
    `).all(auditDate, auditDate) as {
      id: number;
      reference: string;
      subtotal_npr: number;
      tax_npr: number;
      nights: number;
      room_number: string | null;
    }[];

    let postedCount = 0;
    let totalPostedNpr = 0;

    const tx = db.transaction(() => {
      for (const r of checkedIn) {
        const refId = `NIGHT-POST-${auditDate}-${r.id}`;
        const exists = db.prepare(`SELECT id FROM folio_entries WHERE reservation_id = ? AND reference_id = ?`).get(r.id, refId);
        if (exists) continue;
        const nightlyRoom = Math.round((Number(r.subtotal_npr) + Number(r.tax_npr)) / Math.max(1, Number(r.nights)));
        insertImmutableFolioEntry({
          reservationId: r.id,
          entryType: 'room_charge',
          description: `Night Audit Room Tariff (${auditDate} · Rm ${r.room_number || r.reference})`,
          amountNpr: nightlyRoom,
          referenceId: refId,
          folioBucket: 'A',
          recordedBy: req.staff!.email,
        });
        postedCount += 1;
        totalPostedNpr += nightlyRoom;
      }
    });
    tx.immediate();

    const snapshot = computeAndSaveNightAudit(
      auditDate,
      req.staff!.email,
      `Business day closed (${postedCount} room night posting${postedCount === 1 ? '' : 's'} verified).`
    );
    db.prepare(`UPDATE night_audits SET status = 'closed' WHERE audit_date = ?`).run(auditDate);
    logAudit(req.staff, 'night_audit_close', 'night_audit', auditDate, { postedCount, totalPostedNpr });

    res.json({ ok: true, audit_date: auditDate, rooms_posted: postedCount, posted_amount_npr: totalPostedNpr, snapshot });
  });

  app.patch('/api/v1/admin/folio/entries/:entryId/bucket', requireAuth, requirePermission('finance:write'), (req, res) => {
    const entryId = Number(req.params.entryId);
    const bucket = String(req.body?.folio_bucket || '').toUpperCase();
    if (bucket !== 'A' && bucket !== 'B') {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Folio bucket must be A (Room/Company) or B (Extras/Guest).' } });
    }
    const existing = db.prepare(`SELECT id, reservation_id FROM folio_entries WHERE id = ?`).get(entryId) as { id: number; reservation_id: number } | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Folio entry not found.' } });

    db.prepare(`UPDATE folio_entries SET folio_bucket = ? WHERE id = ?`).run(bucket, entryId);
    logAudit(req.staff, 'split_folio_bucket', 'folio_entry', entryId, { folio_bucket: bucket });
    res.json({ ok: true, id: entryId, folio_bucket: bucket });
  });

  app.get('/api/v1/admin/transfers', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`
      SELECT t.*, r.reference as reservation_reference
      FROM airport_transfers t
      LEFT JOIN reservations r ON r.id = t.reservation_id
      ORDER BY t.transfer_date DESC, t.transfer_time ASC, t.id DESC
      LIMIT 100
    `).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((r) => ({ ...r, posted_to_folio: Boolean(r.posted_to_folio) })),
    });
  });

  app.post('/api/v1/admin/transfers', requireAuth, requirePermission('hms:read'), (req, res) => {
    if (!hasPermission(req.staff!.role, 'frontdesk:write') && !hasPermission(req.staff!.role, 'services:write') && !hasPermission(req.staff!.role, 'reservations:write')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Front Desk or Guest Services permission required.' } });
    }
    const schema = z.object({
      reservation_id: z.number().int().nullable().optional(),
      direction: z.enum(['pickup', 'drop', 'darshan_shuttle']).default('pickup'),
      guest_name: z.string().trim().min(2).max(120),
      guest_phone: z.string().trim().max(40).optional().default(''),
      flight_number: z.string().trim().max(40).optional().default(''),
      transfer_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      transfer_time: z.string().trim().max(16).default('12:00'),
      vehicle_type: z.string().trim().max(60).default('Private Sedan'),
      driver_name: z.string().trim().max(80).optional().default(''),
      fee_npr: z.number().min(0).max(50000).default(0),
      post_to_folio: z.boolean().default(false),
      notes: z.string().trim().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide valid transfer details.' } });
    const d = parsed.data;

    const tx = db.transaction(() => {
      const shouldPost = Boolean(d.post_to_folio && d.reservation_id && d.fee_npr > 0);
      const info = db.prepare(`
        INSERT INTO airport_transfers (
          reservation_id, direction, guest_name, guest_phone, flight_number, transfer_date, transfer_time,
          vehicle_type, driver_name, fee_npr, posted_to_folio, status, notes, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        d.reservation_id ?? null,
        d.direction,
        d.guest_name,
        d.guest_phone,
        d.flight_number,
        d.transfer_date,
        d.transfer_time,
        d.vehicle_type,
        d.driver_name,
        Math.round(d.fee_npr),
        shouldPost ? 1 : 0,
        d.driver_name ? 'driver_assigned' : 'scheduled',
        d.notes,
        req.staff!.email
      );
      const transferId = Number(info.lastInsertRowid);
      if (shouldPost && d.reservation_id) {
        const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(d.reservation_id) as Record<string, unknown> | undefined;
        if (!resRow) throw new Error('Reservation not found for folio posting.');
        const amt = Math.round(d.fee_npr);
        const nextExtras = Number(resRow.extras_npr) + amt;
        const nextTotal = Number(resRow.total_npr) + amt;
        const paid = Number(resRow.paid_npr);
        const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          nextExtras, nextTotal, payStatus, d.reservation_id
        );
        insertImmutableFolioEntry({
          reservationId: d.reservation_id,
          entryType: 'extra',
          description: `Transfer (${d.direction.replace('_', ' ')}${d.flight_number ? ` · ${d.flight_number}` : ''})`,
          amountNpr: amt,
          referenceId: `TRF-${transferId}`,
          folioBucket: 'B',
          recordedBy: req.staff!.email,
        });
      }
      return transferId;
    });

    const id = tx.immediate();
    logAudit(req.staff, 'create_transfer', 'airport_transfer', id, { direction: d.direction, fee_npr: d.fee_npr });
    res.status(201).json({ id });
  });

  app.patch('/api/v1/admin/transfers/:id', requireAuth, requirePermission('hms:read'), (req, res) => {
    if (!hasPermission(req.staff!.role, 'frontdesk:write') && !hasPermission(req.staff!.role, 'services:write')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Front Desk or Guest Services permission required.' } });
    }
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['scheduled', 'driver_assigned', 'en_route', 'completed', 'cancelled']).optional(),
      driver_name: z.string().max(80).optional(),
      notes: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid transfer update.' } });

    db.prepare(`
      UPDATE airport_transfers SET
        status = COALESCE(?, status),
        driver_name = COALESCE(?, driver_name),
        notes = COALESCE(?, notes),
        updated_by = ?
      WHERE id = ?
    `).run(parsed.data.status ?? null, parsed.data.driver_name ?? null, parsed.data.notes ?? null, req.staff!.email, id);
    logAudit(req.staff, 'update_transfer', 'airport_transfer', id, parsed.data);
    res.json({ ok: true });
  });
}
