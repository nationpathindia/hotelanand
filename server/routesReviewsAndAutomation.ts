import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { db } from './db.ts';
import { enqueueAndDispatchEmail, getEmailSystemStatus } from './emailService.ts';
import {
  computeAndSaveNightAudit,
  enqueuePostCheckoutReviewInviteForReservation,
  runAllEnabledAutomations,
  runAutomationRule,
  verifyReviewToken,
} from './automationEngine.ts';
import type { Permission } from './security.ts';

interface RouteHelpers {
  requireAuth: (req: Request, res: Response, next: NextFunction) => unknown;
  requirePermission: (perm: Permission) => (req: Request, res: Response, next: NextFunction) => unknown;
  logAudit: (staff: Request['staff'], action: string, entityType: string, entityId: string | number, details?: Record<string, unknown>) => void;
  rateLimit: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => unknown;
}

function mapReviewRow(r: Record<string, unknown>, includeEmail = false) {
  let roomTypeName = '';
  try {
    if (r.room_type_name_json) {
      roomTypeName = (JSON.parse(String(r.room_type_name_json)) as Record<string, string>).en || '';
    }
  } catch {
    roomTypeName = '';
  }
  const base: Record<string, unknown> = {
    id: r.id,
    reservation_id: r.reservation_id ?? null,
    booking_reference: r.booking_reference || '',
    room_type_id: r.room_type_id || '',
    room_type_name: roomTypeName,
    guest_name: r.guest_name,
    origin: r.origin || 'Kathmandu, Nepal',
    rating_overall: Number(r.rating_overall || 5),
    rating_cleanliness: Number(r.rating_cleanliness || 5),
    rating_staff: Number(r.rating_staff || 5),
    rating_dining: Number(r.rating_dining || 5),
    rating_location: Number(r.rating_location || 5),
    title: r.title || '',
    comment: r.comment || '',
    source: r.source || 'website',
    verified_stay: Boolean(r.verified_stay),
    featured: Boolean(r.featured),
    status: r.status || 'pending',
    staff_reply: r.staff_reply || '',
    replied_by: r.replied_by || null,
    replied_at: r.replied_at || null,
    lang: r.lang || 'en',
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
  if (includeEmail) {
    base.guest_email = r.guest_email || '';
  }
  return base;
}

export function buildReviewSummary() {
  const counts = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as total_published,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as total_pending,
      SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END) as total_hidden,
      SUM(CASE WHEN status = 'published' AND verified_stay = 1 THEN 1 ELSE 0 END) as verified_count,
      ROUND(AVG(CASE WHEN status = 'published' THEN rating_overall END), 2) as avg_overall,
      ROUND(AVG(CASE WHEN status = 'published' THEN rating_cleanliness END), 2) as avg_cleanliness,
      ROUND(AVG(CASE WHEN status = 'published' THEN rating_staff END), 2) as avg_staff,
      ROUND(AVG(CASE WHEN status = 'published' THEN rating_dining END), 2) as avg_dining,
      ROUND(AVG(CASE WHEN status = 'published' THEN rating_location END), 2) as avg_location
    FROM guest_reviews
  `).get() as Record<string, number | null>;

  const distRows = db.prepare(`
    SELECT rating_overall as stars, COUNT(*) as c
    FROM guest_reviews
    WHERE status = 'published'
    GROUP BY rating_overall
  `).all() as { stars: number; c: number }[];
  const distribution: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const d of distRows) {
    if (d.stars >= 1 && d.stars <= 5) distribution[d.stars] = d.c;
  }

  return {
    total_published: Number(counts.total_published || 0),
    total_pending: Number(counts.total_pending || 0),
    total_hidden: Number(counts.total_hidden || 0),
    verified_count: Number(counts.verified_count || 0),
    average_rating: Number(counts.avg_overall || 5.0),
    category_averages: {
      cleanliness: Number(counts.avg_cleanliness || 5.0),
      staff: Number(counts.avg_staff || 5.0),
      dining: Number(counts.avg_dining || 5.0),
      location: Number(counts.avg_location || 5.0),
    },
    distribution,
  };
}

export function registerReviewsAndAutomationRoutes(app: Express, h: RouteHelpers) {
  // ==========================================
  // PUBLIC GUEST REVIEWS API
  // ==========================================
  app.get('/api/v1/reviews', (req, res) => {
    const roomTypeId = req.query.room_type_id ? String(req.query.room_type_id) : null;
    const featuredOnly = req.query.featured === '1' || req.query.featured === 'true';
    const minRating = req.query.min_rating ? Number(req.query.min_rating) : null;

    let sql = `
      SELECT gr.*, rt.name_json as room_type_name_json
      FROM guest_reviews gr
      LEFT JOIN room_types rt ON rt.id = gr.room_type_id
      WHERE gr.status = 'published'
    `;
    const params: unknown[] = [];
    if (roomTypeId && roomTypeId !== 'all') {
      sql += ` AND gr.room_type_id = ?`;
      params.push(roomTypeId);
    }
    if (featuredOnly) {
      sql += ` AND gr.featured = 1`;
    }
    if (minRating && minRating >= 1 && minRating <= 5) {
      sql += ` AND gr.rating_overall >= ?`;
      params.push(minRating);
    }
    sql += ` ORDER BY gr.featured DESC, gr.verified_stay DESC, gr.id DESC LIMIT 120`;

    const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];

    let inviteContext: Record<string, unknown> | null = null;
    const refParam = req.query.ref ? String(req.query.ref).trim().toUpperCase() : '';
    const tokenParam = req.query.token ? String(req.query.token).trim() : '';
    if (refParam && tokenParam) {
      const resRow = db.prepare(`
        SELECT r.id, r.reference, r.room_type_id, r.check_in, r.check_out, g.full_name as guest_name, g.email as guest_email, g.country as guest_country
        FROM reservations r JOIN guests g ON g.id = r.guest_id
        WHERE UPPER(r.reference) = ?
      `).get(refParam) as Record<string, unknown> | undefined;
      if (resRow && verifyReviewToken(refParam, String(resRow.guest_email), tokenParam)) {
        const already = db.prepare(`
          SELECT id FROM guest_reviews WHERE reservation_id = ? OR UPPER(booking_reference) = ? LIMIT 1
        `).get(resRow.id, refParam);
        inviteContext = {
          valid: true,
          already_submitted: Boolean(already),
          booking_reference: refParam,
          guest_name: resRow.guest_name,
          origin: resRow.guest_country || 'Verified Stay',
          room_type_id: resRow.room_type_id,
          check_in: resRow.check_in,
          check_out: resRow.check_out,
        };
      }
    }

    res.json({
      data: rows.map((r) => mapReviewRow(r, false)),
      summary: buildReviewSummary(),
      invite_context: inviteContext,
    });
  });

  app.post('/api/v1/reviews', h.rateLimit(8, 60_000), (req, res) => {
    const schema = z.object({
      guest_name: z.string().trim().min(2).max(100),
      guest_email: z.string().trim().email().optional().or(z.literal('')),
      origin: z.string().trim().max(100).optional().default('Kathmandu, Nepal'),
      booking_reference: z.string().trim().max(40).optional().default(''),
      review_token: z.string().trim().max(80).optional().default(''),
      room_type_id: z.string().trim().max(60).optional().default(''),
      rating_overall: z.number().int().min(1).max(5),
      rating_cleanliness: z.number().int().min(1).max(5).optional(),
      rating_staff: z.number().int().min(1).max(5).optional(),
      rating_dining: z.number().int().min(1).max(5).optional(),
      rating_location: z.number().int().min(1).max(5).optional(),
      title: z.string().trim().max(140).optional().default(''),
      comment: z.string().trim().min(10).max(1600),
      source: z.enum(['website', 'post_checkout_invite', 'qr_hub']).optional().default('website'),
      lang: z.enum(['en', 'ne', 'hi']).optional().default('en'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Please complete your name, rating, and review.' } });
    }
    const d = parsed.data;
    const ref = d.booking_reference.toUpperCase();
    let reservationId: number | null = null;
    let verifiedStay = false;
    let roomTypeId = d.room_type_id;
    let resolvedSource = d.source;

    if (ref) {
      const resRow = db.prepare(`
        SELECT r.id, r.room_type_id, r.status, g.email as guest_email
        FROM reservations r JOIN guests g ON g.id = r.guest_id
        WHERE UPPER(r.reference) = ?
      `).get(ref) as { id: number; room_type_id: string; status: string; guest_email: string } | undefined;

      if (resRow) {
        const emailMatch = d.guest_email && d.guest_email.toLowerCase() === resRow.guest_email.toLowerCase();
        const tokenMatch = d.review_token ? verifyReviewToken(ref, resRow.guest_email, d.review_token) : false;
        if ((emailMatch || tokenMatch) && ['checked_in', 'checked_out'].includes(resRow.status)) {
          verifiedStay = true;
          reservationId = resRow.id;
          if (!roomTypeId) roomTypeId = resRow.room_type_id;
          if (tokenMatch) resolvedSource = 'post_checkout_invite';
        }
      }
    }

    // Check automation rule setting for auto-publishing verified high ratings
    let status: 'pending' | 'published' = 'pending';
    try {
      const rule = db.prepare(`SELECT enabled, config_json FROM automation_rules WHERE rule_key = 'post_checkout_review_invite'`).get() as
        | { enabled: number; config_json: string }
        | undefined;
      if (rule && rule.enabled) {
        const cfg = JSON.parse(rule.config_json || '{}') as { auto_publish_verified?: boolean; min_auto_publish_rating?: number };
        const minAuto = Number(cfg.min_auto_publish_rating ?? 4);
        if (verifiedStay && cfg.auto_publish_verified && d.rating_overall >= minAuto) {
          status = 'published';
        }
      }
    } catch {
      status = 'pending';
    }

    const info = db.prepare(`
      INSERT INTO guest_reviews (
        reservation_id, booking_reference, room_type_id, guest_name, guest_email, origin,
        rating_overall, rating_cleanliness, rating_staff, rating_dining, rating_location,
        title, comment, source, verified_stay, featured, status, lang
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      reservationId,
      ref,
      roomTypeId,
      d.guest_name,
      d.guest_email ? d.guest_email.toLowerCase() : '',
      d.origin || 'Kathmandu, Nepal',
      d.rating_overall,
      d.rating_cleanliness ?? d.rating_overall,
      d.rating_staff ?? d.rating_overall,
      d.rating_dining ?? d.rating_overall,
      d.rating_location ?? d.rating_overall,
      d.title || `${d.rating_overall}/5 Guest Stay Review`,
      d.comment,
      resolvedSource,
      verifiedStay ? 1 : 0,
      status,
      d.lang
    );

    const newId = Number(info.lastInsertRowid);

    // Automated low-rating escalation alert (<= 3 stars)
    if (d.rating_overall <= 3) {
      const emailCfg = getEmailSystemStatus();
      void enqueueAndDispatchEmail({
        eventKey: 'low_rating_alert',
        category: 'admin_alert',
        recipientEmail: emailCfg.hotel_notification_email,
        recipientName: 'Hotel Duty Manager',
        vars: {
          rating: d.rating_overall,
          guest_name: d.guest_name,
          origin: d.origin || 'Guest',
          booking_reference: ref || 'Walk-in / Public',
          comment: d.comment,
        },
        fallbackSubject: `[Duty Manager Alert] ${d.rating_overall}/5 Guest Review from ${d.guest_name}`,
        fallbackTitle: `Low-Rating Guest Feedback Alert (${d.rating_overall}/5)`,
        fallbackSubtitle: 'Guest Experience Escalation',
        fallbackParagraphs: [
          `Guest ${d.guest_name} (${d.origin}) submitted a ${d.rating_overall}/5 review (${ref || 'unlinked stay'}):`,
          `"${d.comment}"`,
        ],
        idempotencyKey: `low-rating:${newId}`,
      });
    }

    const created = db.prepare(`
      SELECT gr.*, rt.name_json as room_type_name_json
      FROM guest_reviews gr LEFT JOIN room_types rt ON rt.id = gr.room_type_id
      WHERE gr.id = ?
    `).get(newId) as Record<string, unknown>;

    return res.status(201).json({
      data: mapReviewRow(created, false),
      auto_published: status === 'published',
      verified_stay: verifiedStay,
      message:
        status === 'published'
          ? 'Thank you! Your verified stay review is now published.'
          : 'Thank you! Your review has been received and sent to Hotel Management for moderation.',
    });
  });

  // ==========================================
  // ADMIN GUEST REVIEWS MODERATION & INVITES
  // ==========================================
  app.get('/api/v1/admin/reviews', h.requireAuth, h.requirePermission('hms:read'), (req, res) => {
    const status = req.query.status ? String(req.query.status) : 'all';
    let sql = `
      SELECT gr.*, rt.name_json as room_type_name_json
      FROM guest_reviews gr
      LEFT JOIN room_types rt ON rt.id = gr.room_type_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (status && status !== 'all') {
      sql += ` AND gr.status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY CASE WHEN gr.status = 'pending' THEN 0 ELSE 1 END, gr.id DESC LIMIT 250`;

    const rows = (db.prepare(sql).all(...params) as Record<string, unknown>[]).map((r) => mapReviewRow(r, true));

    const eligibleCheckouts = db.prepare(`
      SELECT r.id, r.reference, r.check_in, r.check_out, g.full_name as guest_name, g.email as guest_email,
             rt.name_json as room_type_name_json,
             EXISTS(SELECT 1 FROM notification_outbox o WHERE o.idempotency_key = 'review-invite:' || r.reference) as invite_sent
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      JOIN room_types rt ON rt.id = r.room_type_id
      WHERE r.status = 'checked_out'
        AND NOT EXISTS (
          SELECT 1 FROM guest_reviews gr
          WHERE gr.reservation_id = r.id OR (gr.booking_reference != '' AND UPPER(gr.booking_reference) = UPPER(r.reference))
        )
      ORDER BY r.id DESC
      LIMIT 30
    `).all() as Record<string, unknown>[];

    res.json({
      data: rows,
      summary: buildReviewSummary(),
      eligible_checkouts: eligibleCheckouts.map((c) => ({
        ...c,
        invite_sent: Boolean(c.invite_sent),
      })),
    });
  });

  app.post('/api/v1/admin/reviews', h.requireAuth, h.requirePermission('reviews:write'), (req, res) => {
    const schema = z.object({
      guest_name: z.string().trim().min(2).max(100),
      origin: z.string().trim().max(100).default('Guestbook / Direct'),
      room_type_id: z.string().trim().max(60).default(''),
      rating_overall: z.number().int().min(1).max(5),
      title: z.string().trim().max(140).default(''),
      comment: z.string().trim().min(5).max(1600),
      featured: z.boolean().default(false),
      verified_stay: z.boolean().default(true),
      status: z.enum(['pending', 'published', 'hidden']).default('published'),
      staff_reply: z.string().trim().max(1000).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid review details required.' } });
    const d = parsed.data;

    const info = db.prepare(`
      INSERT INTO guest_reviews (
        room_type_id, guest_name, origin, rating_overall, rating_cleanliness, rating_staff, rating_dining, rating_location,
        title, comment, source, verified_stay, featured, status, staff_reply, replied_by, replied_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'staff_entry', ?, ?, ?, ?, ?, CASE WHEN ? != '' THEN CURRENT_TIMESTAMP ELSE NULL END)
    `).run(
      d.room_type_id, d.guest_name, d.origin, d.rating_overall,
      d.rating_overall, d.rating_overall, d.rating_overall, d.rating_overall,
      d.title || `${d.rating_overall}/5 Verified Review`, d.comment,
      d.verified_stay ? 1 : 0, d.featured ? 1 : 0, d.status,
      d.staff_reply, d.staff_reply ? req.staff!.email : null, d.staff_reply
    );
    h.logAudit(req.staff, 'create_staff_review', 'guest_review', Number(info.lastInsertRowid));
    res.status(201).json({ id: info.lastInsertRowid });
  });

  app.patch('/api/v1/admin/reviews/:id', h.requireAuth, h.requirePermission('reviews:write'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM guest_reviews WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Review not found.' } });

    const schema = z.object({
      status: z.enum(['pending', 'published', 'hidden']).optional(),
      featured: z.boolean().optional(),
      verified_stay: z.boolean().optional(),
      staff_reply: z.string().max(1000).optional(),
      notify_guest: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid review update.' } });
    const d = parsed.data;

    const replyChanged = d.staff_reply !== undefined && d.staff_reply.trim() !== String(existing.staff_reply || '').trim();
    db.prepare(`
      UPDATE guest_reviews SET
        status = COALESCE(?, status),
        featured = COALESCE(?, featured),
        verified_stay = COALESCE(?, verified_stay),
        staff_reply = COALESCE(?, staff_reply),
        replied_by = CASE WHEN ? THEN ? ELSE replied_by END,
        replied_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE replied_at END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      d.status ?? null,
      d.featured !== undefined ? (d.featured ? 1 : 0) : null,
      d.verified_stay !== undefined ? (d.verified_stay ? 1 : 0) : null,
      d.staff_reply !== undefined ? d.staff_reply.trim() : null,
      replyChanged ? 1 : 0,
      req.staff!.full_name,
      replyChanged ? 1 : 0,
      id
    );

    if (replyChanged && d.staff_reply?.trim() && d.notify_guest && existing.guest_email && String(existing.guest_email).includes('@')) {
      void enqueueAndDispatchEmail({
        eventKey: 'review_reply_notification',
        category: 'guest_review',
        recipientEmail: String(existing.guest_email),
        recipientName: String(existing.guest_name),
        vars: {
          guest_name: String(existing.guest_name),
          rating: Number(existing.rating_overall),
          staff_reply: d.staff_reply.trim(),
        },
        fallbackSubject: `Response to Your Stay Review – Hotel Ananda Pashupati`,
        fallbackTitle: `Namaste ${existing.guest_name}, Thank You for Your Review`,
        fallbackSubtitle: 'Official Management Response',
        fallbackParagraphs: [
          `Thank you for sharing your ${existing.rating_overall}/5 review with Hotel Ananda Pashupati.`,
          `Management Reply (${req.staff!.full_name}): "${d.staff_reply.trim()}"`,
        ],
        idempotencyKey: `review-reply:${id}:${Date.now()}`,
      });
    }

    h.logAudit(req.staff, 'moderate_review', 'guest_review', id, d);
    res.json({ ok: true });
  });

  app.delete('/api/v1/admin/reviews/:id', h.requireAuth, h.requirePermission('reviews:write'), (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM guest_reviews WHERE id = ?`).run(id);
    h.logAudit(req.staff, 'delete_review', 'guest_review', id);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/reviews/invite/:reservationId', h.requireAuth, h.requirePermission('reviews:write'), async (req, res) => {
    const reservationId = Number(req.params.reservationId);
    const out = await enqueuePostCheckoutReviewInviteForReservation(reservationId, req.staff!.email);
    h.logAudit(req.staff, 'send_review_invite', 'reservation', reservationId, out);
    res.json(out);
  });

  // ==========================================
  // ADMIN AUTOMATION ENGINE & NIGHT AUDIT
  // ==========================================
  app.get('/api/v1/admin/automation', h.requireAuth, h.requirePermission('hms:read'), (_req, res) => {
    const rules = (db.prepare(`SELECT * FROM automation_rules ORDER BY category ASC, rule_key ASC`).all() as Record<string, unknown>[]).map((r) => {
      let config: Record<string, unknown> = {};
      try {
        config = JSON.parse(String(r.config_json || '{}'));
      } catch {
        config = {};
      }
      return {
        ...r,
        enabled: Boolean(r.enabled),
        config,
      };
    });
    const logs = db.prepare(`SELECT * FROM automation_logs ORDER BY id DESC LIMIT 80`).all();
    const audits = db.prepare(`SELECT * FROM night_audits ORDER BY audit_date DESC LIMIT 30`).all();
    res.json({ rules, logs, audits });
  });

  app.patch('/api/v1/admin/automation/rules/:ruleKey', h.requireAuth, h.requirePermission('settings:manage'), (req, res) => {
    const ruleKey = String(req.params.ruleKey);
    const existing = db.prepare(`SELECT * FROM automation_rules WHERE rule_key = ?`).get(ruleKey) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Automation rule not found.' } });

    const schema = z.object({
      enabled: z.boolean().optional(),
      schedule_minutes: z.number().int().min(1).max(1440).optional(),
      config: z.record(z.string(), z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid rule configuration.' } });

    const nextConfigJson = parsed.data.config !== undefined ? JSON.stringify(parsed.data.config) : String(existing.config_json || '{}');
    db.prepare(`
      UPDATE automation_rules
      SET enabled = COALESCE(?, enabled),
          schedule_minutes = COALESCE(?, schedule_minutes),
          config_json = ?,
          updated_by = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE rule_key = ?
    `).run(
      parsed.data.enabled !== undefined ? (parsed.data.enabled ? 1 : 0) : null,
      parsed.data.schedule_minutes ?? null,
      nextConfigJson,
      req.staff!.email,
      ruleKey
    );
    h.logAudit(req.staff, 'update_automation_rule', 'automation_rule', ruleKey, parsed.data);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/automation/rules/:ruleKey/run', h.requireAuth, h.requirePermission('frontdesk:write'), async (req, res) => {
    const ruleKey = String(req.params.ruleKey);
    if (ruleKey === 'all') {
      const out = await runAllEnabledAutomations(req.staff!.email);
      h.logAudit(req.staff, 'run_all_automations', 'automation_rule', 'all', { executed: out.executed });
      return res.json(out);
    }
    const out = await runAutomationRule(ruleKey, { triggerType: 'manual', executedBy: req.staff!.email });
    h.logAudit(req.staff, 'run_automation_rule', 'automation_rule', ruleKey, out);
    return res.json(out);
  });

  app.post('/api/v1/admin/night-audit/run', h.requireAuth, h.requirePermission('finance:read'), (req, res) => {
    const auditDate = req.body?.audit_date ? String(req.body.audit_date).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const notes = req.body?.notes ? String(req.body.notes).slice(0, 400) : '';
    const snapshot = computeAndSaveNightAudit(auditDate, req.staff!.email, notes);
    db.prepare(`
      INSERT INTO automation_logs (rule_key, trigger_type, status, affected_count, summary, details_json, executed_by)
      VALUES ('night_audit_snapshot', 'manual', 'success', 1, ?, ?, ?)
    `).run(`Night Audit closed for ${auditDate}`, JSON.stringify(snapshot), req.staff!.email);
    h.logAudit(req.staff, 'run_night_audit', 'night_audit', auditDate);
    res.json({ snapshot });
  });
}
