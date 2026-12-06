import crypto from 'crypto';
import { db } from './db.ts';
import { getAvailableRoomIdsForType } from './bookingEngine.ts';
import { enqueueAndDispatchEmail, getEmailSystemStatus, retryOutboxEmail } from './emailService.ts';
import { runDynamicYieldSweep } from './yieldEngine.ts';

function getOrCreateReviewHmacSecret(): string {
  try {
    const row = db.prepare(`SELECT value FROM app_kv_settings WHERE key = 'review_hmac_secret'`).get() as { value: string } | undefined;
    if (row?.value && row.value.length >= 32) return row.value;
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare(`
      INSERT INTO app_kv_settings (key, value, updated_at) VALUES ('review_hmac_secret', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO NOTHING
    `).run(generated);
    const saved = db.prepare(`SELECT value FROM app_kv_settings WHERE key = 'review_hmac_secret'`).get() as { value: string } | undefined;
    return saved?.value || generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

export function signReviewToken(reference: string, email: string): string {
  const secret = getOrCreateReviewHmacSecret();
  return crypto
    .createHmac('sha256', secret)
    .update(`${reference.trim().toUpperCase()}:${email.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyReviewToken(reference: string, email: string, token: string): boolean {
  if (!token || !reference || !email) return false;
  const expected = signReviewToken(reference, email);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(token.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getAutomationRule(ruleKey: string): {
  rule_key: string;
  enabled: boolean;
  schedule_minutes: number;
  config: Record<string, unknown>;
} | null {
  const row = db.prepare(`SELECT * FROM automation_rules WHERE rule_key = ?`).get(ruleKey) as Record<string, unknown> | undefined;
  if (!row) return null;
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(String(row.config_json || '{}'));
  } catch {
    config = {};
  }
  return {
    rule_key: String(row.rule_key),
    enabled: Boolean(row.enabled),
    schedule_minutes: Number(row.schedule_minutes || 15),
    config,
  };
}

function recordAutomationExecution(opts: {
  ruleKey: string;
  triggerType: 'scheduled' | 'manual' | 'event';
  status: 'success' | 'skipped' | 'error';
  affectedCount: number;
  summary: string;
  details?: Record<string, unknown>;
  executedBy: string;
}): void {
  db.prepare(`
    UPDATE automation_rules
    SET last_run_at = CURRENT_TIMESTAMP,
        last_status = ?,
        last_summary = ?,
        total_runs = total_runs + 1,
        updated_at = CURRENT_TIMESTAMP
    WHERE rule_key = ?
  `).run(opts.status, opts.summary, opts.ruleKey);

  db.prepare(`
    INSERT INTO automation_logs (rule_key, trigger_type, status, affected_count, summary, details_json, executed_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    opts.ruleKey,
    opts.triggerType,
    opts.status,
    opts.affectedCount,
    opts.summary,
    JSON.stringify(opts.details || {}),
    opts.executedBy
  );
}

export async function enqueuePostCheckoutReviewInviteForReservation(
  reservationId: number,
  executedBy = 'event_checkout'
): Promise<{ sent: boolean; deduplicated?: boolean; reason?: string }> {
  const rule = getAutomationRule('post_checkout_review_invite');
  if (rule && !rule.enabled && executedBy === 'event_checkout') {
    return { sent: false, reason: 'Automation disabled' };
  }
  const row = db.prepare(`
    SELECT r.id, r.reference, r.check_in, r.check_out, r.status, r.room_type_id,
           g.full_name as guest_name, g.email as guest_email,
           rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    WHERE r.id = ?
  `).get(reservationId) as Record<string, unknown> | undefined;

  if (!row || !row.guest_email || !String(row.guest_email).includes('@')) {
    return { sent: false, reason: 'Missing guest email' };
  }

  const alreadyReviewed = db.prepare(`
    SELECT id FROM guest_reviews WHERE reservation_id = ? OR (booking_reference != '' AND UPPER(booking_reference) = UPPER(?)) LIMIT 1
  `).get(reservationId, String(row.reference));
  if (alreadyReviewed) {
    return { sent: false, reason: 'Guest already submitted review' };
  }

  const emailStatus = getEmailSystemStatus();
  const ref = String(row.reference);
  const email = String(row.guest_email).trim().toLowerCase();
  const token = signReviewToken(ref, email);
  const reviewUrl = `${emailStatus.public_site_url}/reviews?ref=${encodeURIComponent(ref)}&token=${encodeURIComponent(token)}`;
  const roomName = (JSON.parse(String(row.room_type_name_json || '{}')) as Record<string, string>).en || String(row.room_type_id);

  const out = await enqueueAndDispatchEmail({
    eventKey: 'guest_review_invite',
    category: 'guest_review',
    recipientEmail: email,
    recipientName: String(row.guest_name),
    vars: {
      guest_name: String(row.guest_name),
      reference: ref,
      check_in: String(row.check_in),
      check_out: String(row.check_out),
      room_type: roomName,
    },
    fallbackSubject: `Share Your Stay Experience (${ref}) – Hotel Ananda Pashupati`,
    fallbackTitle: `Dhanyabad ${row.guest_name} — How Was Your Stay?`,
    fallbackSubtitle: 'Verified Guest Feedback Invitation',
    fallbackParagraphs: [
      `Thank you for staying with us at Hotel Ananda Pashupati (${row.check_in} – ${row.check_out}) in our ${roomName}.`,
      `Your candid feedback helps us nurture peaceful Satvik hospitality near Pashupatinath Temple.`,
    ],
    detailsRows: [
      { label: 'Booking Reference', value: ref },
      { label: 'Room Category', value: roomName },
      { label: 'Stay Dates', value: `${row.check_in} → ${row.check_out}` },
    ],
    ctaLabel: 'Leave Verified Stay Review',
    ctaUrl: reviewUrl,
    footerNote: 'This personalized link automatically verifies your completed stay.',
    idempotencyKey: `review-invite:${ref}`,
  });

  if (executedBy === 'event_checkout' && !out.deduplicated) {
    recordAutomationExecution({
      ruleKey: 'post_checkout_review_invite',
      triggerType: 'event',
      status: 'success',
      affectedCount: 1,
      summary: `Queued verified review invite for ${ref} (${row.guest_name})`,
      details: { reservation_id: reservationId, reference: ref, email_status: out.status },
      executedBy,
    });
  }

  return { sent: !out.deduplicated, deduplicated: out.deduplicated };
}

export function autoRouteQrServiceRequest(reqRow: {
  id: number;
  room_number: string;
  guest_name: string;
  category: string;
  priority: string;
  details: string;
}): { routedHousekeepingTaskId?: number } {
  const hkCategories = new Set(['towels', 'housekeeping', 'laundry']);
  const hkRule = getAutomationRule('daily_stayover_housekeeping');
  const routeEnabled = hkRule ? hkRule.enabled && hkRule.config.auto_route_qr_hk !== false : true;

  if (!routeEnabled || !hkCategories.has(reqRow.category)) {
    return {};
  }

  const roomRow = db.prepare(`SELECT id FROM rooms WHERE room_number = ? LIMIT 1`).get(reqRow.room_number) as { id: number } | undefined;
  if (!roomRow) return {};

  const prio = reqRow.priority === 'urgent' ? 'urgent' : reqRow.priority === 'high' ? 'high' : 'normal';
  const checklist =
    reqRow.category === 'towels'
      ? ['Deliver fresh bath & hand towels', 'Verify bathroom supplies']
      : reqRow.category === 'laundry'
        ? ['Collect guest laundry bag', 'Issue laundry receipt slip']
        : ['Room refresh / housekeeping check', 'Replenish drinking water & amenities'];

  const info = db.prepare(`
    INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
    VALUES (?, 'stayover', 'dirty', ?, 'Unassigned', ?, ?)
  `).run(
    roomRow.id,
    prio,
    JSON.stringify(checklist),
    `Auto-routed from QR Request #${reqRow.id} (${reqRow.category}): ${reqRow.details || reqRow.guest_name}`
  );

  const taskId = Number(info.lastInsertRowid);
  recordAutomationExecution({
    ruleKey: 'daily_stayover_housekeeping',
    triggerType: 'event',
    status: 'success',
    affectedCount: 1,
    summary: `Auto-routed QR #${reqRow.id} (${reqRow.category}) for Room ${reqRow.room_number} → Housekeeping Task #${taskId}`,
    details: { qr_request_id: reqRow.id, housekeeping_task_id: taskId, room_number: reqRow.room_number },
    executedBy: 'qr_event_router',
  });

  return { routedHousekeepingTaskId: taskId };
}

export function computeAndSaveNightAudit(auditDate: string, runBy: string, notes = ''): Record<string, unknown> {
  const totalRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE is_blocked = 0`).get() as { c: number }).c;
  const occupiedRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE status = 'occupied'`).get() as { c: number }).c;
  const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 1000) / 10 : 0;

  const resTotals = db.prepare(`
    SELECT COALESCE(SUM(subtotal_npr), 0) as room_rev,
           COALESCE(SUM(nights * rooms_count), 0) as room_nights,
           COALESCE(SUM(paid_npr), 0) as collected_npr,
           COALESCE(SUM(MAX(0, total_npr - paid_npr)), 0) as outstanding_npr
    FROM reservations
    WHERE status IN ('confirmed', 'checked_in', 'checked_out')
  `).get() as { room_rev: number; room_nights: number; collected_npr: number; outstanding_npr: number };

  const diningRev = (db.prepare(`
    SELECT COALESCE(SUM(total_npr), 0) as c FROM restaurant_orders WHERE status != 'cancelled' AND DATE(created_at) = ?
  `).get(auditDate) as { c: number }).c;
  const spaRev = (db.prepare(`
    SELECT COALESCE(SUM(price_npr), 0) as c FROM spa_appointments WHERE status != 'cancelled' AND appointment_date = ?
  `).get(auditDate) as { c: number }).c;
  const eventRev = (db.prepare(`
    SELECT COALESCE(SUM(total_npr), 0) as c FROM event_bookings WHERE status != 'cancelled' AND event_date = ?
  `).get(auditDate) as { c: number }).c;

  const arrivalsCount = (db.prepare(`
    SELECT COUNT(*) as c FROM reservations WHERE check_in = ? AND status NOT IN ('cancelled', 'no_show')
  `).get(auditDate) as { c: number }).c;
  const departuresCount = (db.prepare(`
    SELECT COUNT(*) as c FROM reservations WHERE check_out = ? AND status IN ('checked_in', 'checked_out')
  `).get(auditDate) as { c: number }).c;
  const openHk = (db.prepare(`SELECT COUNT(*) as c FROM housekeeping_tasks WHERE status != 'ready'`).get() as { c: number }).c;
  const openMaint = (db.prepare(`SELECT COUNT(*) as c FROM maintenance_tickets WHERE status NOT IN ('completed', 'verified')`).get() as { c: number }).c;

  const adr = resTotals.room_nights > 0 ? Math.round(resTotals.room_rev / resTotals.room_nights) : 0;
  const revpar = totalRooms > 0 ? Math.round(adr * (occupancyPct / 100)) : 0;

  db.prepare(`
    INSERT INTO night_audits (
      audit_date, total_rooms, occupied_rooms, occupancy_percent,
      room_revenue_npr, dining_revenue_npr, spa_revenue_npr, event_revenue_npr,
      collected_npr, outstanding_npr, adr_npr, revpar_npr,
      arrivals_count, departures_count, open_housekeeping, open_maintenance, notes, run_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(audit_date) DO UPDATE SET
      total_rooms = excluded.total_rooms,
      occupied_rooms = excluded.occupied_rooms,
      occupancy_percent = excluded.occupancy_percent,
      room_revenue_npr = excluded.room_revenue_npr,
      dining_revenue_npr = excluded.dining_revenue_npr,
      spa_revenue_npr = excluded.spa_revenue_npr,
      event_revenue_npr = excluded.event_revenue_npr,
      collected_npr = excluded.collected_npr,
      outstanding_npr = excluded.outstanding_npr,
      adr_npr = excluded.adr_npr,
      revpar_npr = excluded.revpar_npr,
      arrivals_count = excluded.arrivals_count,
      departures_count = excluded.departures_count,
      open_housekeeping = excluded.open_housekeeping,
      open_maintenance = excluded.open_maintenance,
      notes = CASE WHEN excluded.notes != '' THEN excluded.notes ELSE night_audits.notes END,
      run_by = excluded.run_by,
      created_at = CURRENT_TIMESTAMP
  `).run(
    auditDate, totalRooms, occupiedRooms, occupancyPct,
    resTotals.room_rev, diningRev, spaRev, eventRev,
    resTotals.collected_npr, resTotals.outstanding_npr, adr, revpar,
    arrivalsCount, departuresCount, openHk, openMaint, notes, runBy
  );

  return db.prepare(`SELECT * FROM night_audits WHERE audit_date = ?`).get(auditDate) as Record<string, unknown>;
}

export async function runAutomationRule(
  ruleKey: string,
  opts: { triggerType?: 'scheduled' | 'manual' | 'event'; executedBy?: string } = {}
): Promise<{ ok: boolean; affected_count: number; summary: string; details?: Record<string, unknown> }> {
  const triggerType = opts.triggerType || 'manual';
  const executedBy = opts.executedBy || 'scheduler';
  const rule = getAutomationRule(ruleKey);
  if (!rule) {
    return { ok: false, affected_count: 0, summary: `Unknown automation rule: ${ruleKey}` };
  }

  try {
    const today = new Date().toISOString().slice(0, 10);

    if (ruleKey === 'post_checkout_review_invite') {
      const checkedOutRows = db.prepare(`
        SELECT r.id, r.reference
        FROM reservations r
        WHERE r.status = 'checked_out'
          AND NOT EXISTS (
            SELECT 1 FROM guest_reviews gr
            WHERE gr.reservation_id = r.id OR (gr.booking_reference != '' AND UPPER(gr.booking_reference) = UPPER(r.reference))
          )
        LIMIT 30
      `).all() as { id: number; reference: string }[];

      let sentCount = 0;
      for (const row of checkedOutRows) {
        const res = await enqueuePostCheckoutReviewInviteForReservation(row.id, executedBy);
        if (res.sent) sentCount += 1;
      }
      const summary = sentCount > 0
        ? `Sent/queued ${sentCount} post-checkout review invitation(s).`
        : 'All checked-out stays already invited or reviewed.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: sentCount, summary, executedBy });
      return { ok: true, affected_count: sentCount, summary };
    }

    if (ruleKey === 'pre_arrival_reminder') {
      const daysAhead = Number(rule.config.days_ahead ?? 1);
      const maxDate = new Date(Date.now() + daysAhead * 86400000).toISOString().slice(0, 10);
      const arrivals = db.prepare(`
        SELECT r.id, r.reference, r.check_in, r.check_out, r.room_type_id,
               g.full_name as guest_name, g.email as guest_email,
               rt.name_json as room_type_name_json
        FROM reservations r
        JOIN guests g ON g.id = r.guest_id
        JOIN room_types rt ON rt.id = r.room_type_id
        WHERE r.status = 'confirmed' AND r.check_in >= ? AND r.check_in <= ?
      `).all(today, maxDate) as Record<string, unknown>[];

      const cfg = getEmailSystemStatus();
      let queuedCount = 0;
      for (const arr of arrivals) {
        const ref = String(arr.reference);
        const roomName = (JSON.parse(String(arr.room_type_name_json || '{}')) as Record<string, string>).en || String(arr.room_type_id);
        const out = await enqueueAndDispatchEmail({
          eventKey: 'pre_arrival_reminder',
          category: 'reservation',
          recipientEmail: String(arr.guest_email),
          recipientName: String(arr.guest_name),
          vars: {
            guest_name: String(arr.guest_name),
            reference: ref,
            check_in: String(arr.check_in),
            check_out: String(arr.check_out),
            room_type: roomName,
          },
          fallbackSubject: `Pre-Arrival Welcome (${ref}) – Hotel Ananda Pashupati`,
          fallbackTitle: `We Look Forward to Welcoming You, ${arr.guest_name}`,
          fallbackSubtitle: 'Pre-Arrival & Check-In Guide',
          fallbackParagraphs: [
            `Namaste ${arr.guest_name}, your stay (${ref}) begins on ${arr.check_in} at Hotel Ananda Pashupati, Tilganga-08 (beside Tilganga Eye Hospital, 450m from Pashupatinath Temple).`,
            `Check-in starts at 14:00. Need airport pickup or Satvik meal preparation? Reply or use our QR Guest Hub anytime.`,
          ],
          detailsRows: [
            { label: 'Reference', value: ref },
            { label: 'Room Category', value: roomName },
            { label: 'Dates', value: `${arr.check_in} → ${arr.check_out}` },
          ],
          ctaLabel: 'Manage Booking',
          ctaUrl: `${cfg.public_site_url}/lookup`,
          idempotencyKey: `pre-arrival:${ref}:${arr.check_in}`,
        });
        if (!out.deduplicated && out.status !== 'skipped_invalid_recipient') queuedCount += 1;
      }
      const summary = queuedCount > 0
        ? `Sent/queued ${queuedCount} pre-arrival welcome reminder(s).`
        : 'No new upcoming arrivals needing reminders.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: queuedCount, summary, executedBy });
      return { ok: true, affected_count: queuedCount, summary };
    }

    if (ruleKey === 'auto_assign_arrivals') {
      const daysAhead = Number(rule.config.days_ahead ?? 2);
      const maxDate = new Date(Date.now() + daysAhead * 86400000).toISOString().slice(0, 10);
      const unassigned = db.prepare(`
        SELECT id, reference, room_type_id, check_in, check_out
        FROM reservations
        WHERE assigned_room_id IS NULL
          AND status = 'confirmed'
          AND check_in <= ?
        ORDER BY check_in ASC
      `).all(maxDate) as { id: number; reference: string; room_type_id: string; check_in: string; check_out: string }[];

      let assignedCount = 0;
      const assignments: string[] = [];
      for (const resv of unassigned) {
        const freeRoomIds = getAvailableRoomIdsForType(resv.room_type_id, resv.check_in, resv.check_out, resv.id);
        if (freeRoomIds.length === 0) continue;

        const cleanCandidates = db.prepare(`
          SELECT id, room_number, status FROM rooms
          WHERE id IN (${freeRoomIds.map(() => '?').join(',')})
            AND is_blocked = 0
            AND status IN ('available', 'inspected')
          ORDER BY CASE WHEN status = 'inspected' THEN 0 ELSE 1 END, room_number ASC
          LIMIT 1
        `).get(...freeRoomIds) as { id: number; room_number: string } | undefined;

        if (cleanCandidates) {
          db.prepare(`UPDATE reservations SET assigned_room_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(cleanCandidates.id, resv.id);
          if (resv.check_in <= today) {
            db.prepare(`UPDATE rooms SET status = 'reserved', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('available', 'inspected')`).run(
              cleanCandidates.id
            );
          }
          db.prepare(`
            INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
            VALUES (?, 'auto_assign_room', 'confirmed', 'confirmed', ?, ?)
          `).run(resv.id, `Auto-assigned clean Room ${cleanCandidates.room_number}`, executedBy);
          assignedCount += 1;
          assignments.push(`${resv.reference}->${cleanCandidates.room_number}`);
        }
      }

      const summary = assignedCount > 0
        ? `Auto-assigned clean rooms to ${assignedCount} arrival(s): ${assignments.join(', ')}`
        : 'No unassigned arrivals within window needing room assignment.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: assignedCount, summary, details: { assignments }, executedBy });
      return { ok: true, affected_count: assignedCount, summary, details: { assignments } };
    }

    if (ruleKey === 'daily_stayover_housekeeping') {
      const occupiedRooms = db.prepare(`
        SELECT rm.id, rm.room_number
        FROM rooms rm
        WHERE rm.status = 'occupied'
          AND NOT EXISTS (
            SELECT 1 FROM housekeeping_tasks ht
            WHERE ht.room_id = rm.id AND ht.task_type = 'stayover' AND DATE(ht.updated_at) = ?
          )
      `).all(today) as { id: number; room_number: string }[];

      let createdCount = 0;
      const ins = db.prepare(`
        INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
        VALUES (?, 'stayover', 'dirty', 'normal', 'Unassigned', ?, 'Auto-generated daily stayover service')
      `);
      const checklist = JSON.stringify(['Refresh bed linen', 'Replenish water & Satvik tea/coffee', 'Sanitize bathroom & empty bins']);
      for (const rm of occupiedRooms) {
        ins.run(rm.id, checklist);
        createdCount += 1;
      }

      const summary = createdCount > 0
        ? `Created ${createdCount} daily stayover housekeeping task(s) for occupied rooms.`
        : 'All occupied rooms already have stayover housekeeping tasks today.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: createdCount, summary, executedBy });
      return { ok: true, affected_count: createdCount, summary };
    }

    if (ruleKey === 'qr_sla_escalation') {
      const slaMinutes = Number(rule.config.sla_minutes ?? 30);
      const overdue = db.prepare(`
        SELECT id, room_number, guest_name, category, priority,
               CAST((julianday('now') - julianday(created_at)) * 1440 AS INTEGER) as minutes_open
        FROM guest_service_requests
        WHERE status IN ('pending', 'in_progress')
          AND priority != 'urgent'
          AND datetime(created_at, '+' || ? || ' minutes') <= datetime('now')
      `).all(slaMinutes) as { id: number; room_number: string; guest_name: string; category: string; minutes_open: number }[];

      const cfg = getEmailSystemStatus();
      let escalated = 0;
      for (const reqItem of overdue) {
        db.prepare(`UPDATE guest_service_requests SET priority = 'urgent', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(reqItem.id);
        await enqueueAndDispatchEmail({
          eventKey: 'qr_sla_alert',
          category: 'admin_alert',
          recipientEmail: cfg.hotel_notification_email,
          recipientName: 'Front Desk Duty Manager',
          vars: {
            request_id: reqItem.id,
            room_number: reqItem.room_number,
            category: reqItem.category,
            minutes_open: reqItem.minutes_open,
          },
          fallbackSubject: `[QR SLA Escalation] Room ${reqItem.room_number} Request #${reqItem.id} Urgent`,
          fallbackTitle: `Overdue QR Concierge Request Escalated (#${reqItem.id})`,
          fallbackSubtitle: 'Guest Services SLA Monitor',
          fallbackParagraphs: [
            `QR Request #${reqItem.id} from Room ${reqItem.room_number} (${reqItem.category}) remained open for ${reqItem.minutes_open} minutes and was escalated to URGENT.`,
          ],
          idempotencyKey: `qr-sla:${reqItem.id}`,
        });
        escalated += 1;
      }

      const summary = escalated > 0
        ? `Escalated ${escalated} overdue QR guest service request(s) past ${slaMinutes}m SLA.`
        : `All open QR requests within ${slaMinutes}m SLA.`;
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: escalated, summary, executedBy });
      return { ok: true, affected_count: escalated, summary };
    }

    if (ruleKey === 'cms_scheduled_publisher') {
      const dueSections = db.prepare(`
        SELECT id, page_slug, scheduled_at FROM cms_sections
        WHERE status = 'scheduled'
          AND scheduled_at IS NOT NULL
          AND datetime(scheduled_at) <= datetime('now')
      `).all() as { id: string; page_slug: string; scheduled_at: string }[];

      if (dueSections.length > 0) {
        db.prepare(`
          UPDATE cms_sections
          SET status = 'published', visible = 1, updated_at = CURRENT_TIMESTAMP
          WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND datetime(scheduled_at) <= datetime('now')
        `).run();
      }
      const summary = dueSections.length > 0
        ? `Published ${dueSections.length} scheduled CMS section(s): ${dueSections.map((s) => s.id).join(', ')}`
        : 'No scheduled CMS sections due for publishing.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: dueSections.length, summary, executedBy });
      return { ok: true, affected_count: dueSections.length, summary };
    }

    if (ruleKey === 'unpaid_departure_followup') {
      const unpaidDepartures = db.prepare(`
        SELECT reference, guest_id, (total_npr - paid_npr) as bal
        FROM reservations
        WHERE status = 'checked_in' AND check_out <= ? AND total_npr > paid_npr
      `).all(today) as { reference: string; bal: number }[];

      const staleHours = Number(rule.config.inquiry_overdue_hours ?? 24);
      const staleInquiries = db.prepare(`
        SELECT id, inquiry_type, contact_name
        FROM event_inquiries
        WHERE status = 'new' AND datetime(created_at, '+' || ? || ' hours') <= datetime('now')
      `).all(staleHours) as { id: number; inquiry_type: string; contact_name: string }[];

      const totalIssues = unpaidDepartures.length + staleInquiries.length;
      if (totalIssues > 0) {
        const cfg = getEmailSystemStatus();
        const summaryText = `${unpaidDepartures.length} unpaid departure(s) today; ${staleInquiries.length} unanswered event/contact inquiry(ies) >${staleHours}h.`;
        await enqueueAndDispatchEmail({
          eventKey: 'daily_ops_digest',
          category: 'admin_alert',
          recipientEmail: cfg.hotel_notification_email,
          recipientName: 'Hotel Management & Accounts',
          vars: { audit_date: today, summary_text: summaryText },
          fallbackSubject: `[HMS Alert] ${totalIssues} Follow-Up Item(s) – ${today}`,
          fallbackTitle: 'Departures & Lead Follow-Up Digest',
          fallbackSubtitle: 'Revenue & Inquiry Guard',
          fallbackParagraphs: [summaryText],
          detailsRows: [
            { label: 'Unpaid Departures Today', value: unpaidDepartures.map((u) => `${u.reference} (NPR ${u.bal})`).join(', ') || 'None' },
            { label: 'Overdue Inquiries', value: staleInquiries.map((i) => `#${i.id} ${i.contact_name}`).join(', ') || 'None' },
          ],
          idempotencyKey: `ops-digest:${today}:${unpaidDepartures.length}:${staleInquiries.length}`,
        });
      }

      const summary = totalIssues > 0
        ? `Flagged ${unpaidDepartures.length} unpaid departure(s) and ${staleInquiries.length} overdue inquiry(ies).`
        : 'All today’s departures settled & inquiries responsive.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: totalIssues, summary, executedBy });
      return { ok: true, affected_count: totalIssues, summary };
    }

    if (ruleKey === 'outbox_auto_retry') {
      const cfg = getEmailSystemStatus();
      if (!cfg.configured) {
        const summary = 'Skipped auto-retry (Resend credentials not configured yet).';
        recordAutomationExecution({ ruleKey, triggerType, status: 'skipped', affectedCount: 0, summary, executedBy });
        return { ok: true, affected_count: 0, summary };
      }

      const maxAttempts = Number(rule.config.max_attempts ?? 3);
      const batchSize = Number(rule.config.batch_size ?? 20);
      const pendingRows = db.prepare(`
        SELECT id FROM notification_outbox
        WHERE channel = 'email' AND status IN ('awaiting_credentials', 'queued', 'failed') AND attempts < ?
        ORDER BY id ASC LIMIT ?
      `).all(maxAttempts, batchSize) as { id: number }[];

      let sent = 0;
      for (const r of pendingRows) {
        const out = await retryOutboxEmail(r.id);
        if (out.status === 'sent') sent += 1;
      }
      const summary = pendingRows.length > 0
        ? `Retried ${pendingRows.length} outbox email(s); ${sent} delivered.`
        : 'No pending or retryable outbox emails.';
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: sent, summary, executedBy });
      return { ok: true, affected_count: sent, summary };
    }

    if (ruleKey === 'night_audit_snapshot') {
      const snapshot = computeAndSaveNightAudit(today, executedBy);
      const summary = `Saved Night Audit snapshot for ${today} (Occ ${snapshot.occupancy_percent}%, ADR NPR ${snapshot.adr_npr}).`;
      recordAutomationExecution({ ruleKey, triggerType, status: 'success', affectedCount: 1, summary, details: snapshot, executedBy });
      return { ok: true, affected_count: 1, summary, details: snapshot };
    }

    if (ruleKey === 'dynamic_yield_pricing') {
      const lookaheadDays = Number(rule.config.lookahead_days ?? 14);
      const reqApproval = rule.config.require_approval_above_threshold !== false;
      const out = runDynamicYieldSweep({
        lookaheadDays,
        executedBy,
        requireApprovalAboveThreshold: reqApproval,
      });
      recordAutomationExecution({
        ruleKey,
        triggerType,
        status: 'success',
        affectedCount: out.adjusted_count,
        summary: out.summary,
        details: out,
        executedBy,
      });
      return { ok: true, affected_count: out.adjusted_count, summary: out.summary, details: out };
    }

    return { ok: false, affected_count: 0, summary: `No handler registered for ${ruleKey}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Automation execution failed';
    recordAutomationExecution({ ruleKey, triggerType, status: 'error', affectedCount: 0, summary: msg, executedBy });
    return { ok: false, affected_count: 0, summary: msg };
  }
}

export async function runAllEnabledAutomations(executedBy: string): Promise<{ executed: number; results: Record<string, unknown>[] }> {
  const rules = db.prepare(`SELECT rule_key FROM automation_rules WHERE enabled = 1 ORDER BY rule_key ASC`).all() as { rule_key: string }[];
  const results: Record<string, unknown>[] = [];
  for (const r of rules) {
    const out = await runAutomationRule(r.rule_key, { triggerType: 'manual', executedBy });
    results.push({ rule_key: r.rule_key, ...out });
  }
  return { executed: results.length, results };
}

export async function runDueAutomations(): Promise<{ executed: number; results: Record<string, unknown>[] }> {
  const rules = db.prepare(`
    SELECT rule_key, schedule_minutes, last_run_at
    FROM automation_rules
    WHERE enabled = 1
      AND (
        last_run_at IS NULL
        OR datetime(last_run_at, '+' || schedule_minutes || ' minutes') <= datetime('now')
      )
  `).all() as { rule_key: string }[];

  const results: Record<string, unknown>[] = [];
  for (const r of rules) {
    const out = await runAutomationRule(r.rule_key, { triggerType: 'scheduled', executedBy: 'scheduler' });
    results.push({ rule_key: r.rule_key, ...out });
  }
  return { executed: results.length, results };
}

let schedulerStarted = false;
let schedulerBusy = false;

export function startAutomationScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const sweep = async () => {
    if (schedulerBusy) return;
    schedulerBusy = true;
    try {
      await runDueAutomations();
    } catch {
      // background scheduler errors already recorded per-rule
    } finally {
      schedulerBusy = false;
    }
  };

  setTimeout(() => {
    void sweep();
  }, 8000);

  const timer = setInterval(() => {
    void sweep();
  }, 60_000);
  timer.unref?.();
}
