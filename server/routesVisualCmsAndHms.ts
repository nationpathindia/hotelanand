import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express } from 'express';
import { z } from 'zod';
import { db, DEFAULT_SITE_CHROME_CONFIG } from './db.ts';
import {
  dispatchInquiryEmails,
  dispatchReservationEmailBundle,
  enqueueAndDispatchEmail,
  getEmailSystemStatus,
  retryOutboxEmail,
  setHotelEmailRecipientSettings,
} from './emailService.ts';
import { enqueuePostCheckoutReviewInviteForReservation } from './automationEngine.ts';
import { storeSvgBuffer } from './mediaStorage.ts';
import { emitStaffNotification } from './notificationsService.ts';
import type { AuthHelpers } from './routesExtended.ts';
import { sanitizeCmsContentObject, sanitizeSvgUpload } from './sanitize.ts';
import {
  ALL_PERMISSIONS,
  getAllRolePermissionsMap,
  setDynamicRolePermissions,
  type Permission,
} from './security.ts';
import type { SiteChromeConfig, StaffRole } from '../src/types/hospitality.ts';

function nextVersionNumber(entityType: string, entityId: string): number {
  const row = db
    .prepare(`SELECT COALESCE(MAX(version_number), 0) as v FROM cms_versions WHERE entity_type = ? AND entity_id = ?`)
    .get(entityType, entityId) as { v: number };
  return Number(row?.v || 0) + 1;
}

export function insertImmutableFolioEntry(params: {
  reservationId: number;
  entryType:
    | 'room_charge'
    | 'restaurant'
    | 'spa'
    | 'event'
    | 'extra'
    | 'adjustment'
    | 'reversal'
    | 'payment'
    | 'refund';
  description: string;
  amountNpr: number;
  referenceId?: string;
  reversedEntryId?: number | null;
  folioBucket?: 'A' | 'B';
  recordedBy: string;
}): number {
  const bucket = params.folioBucket || (['restaurant', 'spa', 'extra'].includes(params.entryType) ? 'B' : 'A');
  const info = db.prepare(`
    INSERT INTO folio_entries (reservation_id, entry_type, description, amount_npr, reference_id, reversed_entry_id, folio_bucket, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.reservationId,
    params.entryType,
    params.description,
    params.amountNpr,
    params.referenceId || '',
    params.reversedEntryId ?? null,
    bucket,
    params.recordedBy
  );
  return Number(info.lastInsertRowid);
}

export function findMediaAssetReferences(url: string): { type: string; id: string; label: string }[] {
  const refs: { type: string; id: string; label: string }[] = [];
  if (!url) return refs;

  const sections = db
    .prepare(`SELECT id, page_slug, block_type, status, content_json FROM cms_sections WHERE status = 'published'`)
    .all() as { id: string; page_slug: string; block_type: string; content_json: string }[];
  for (const s of sections) {
    if (s.content_json.includes(url)) {
      refs.push({ type: 'cms_section', id: s.id, label: `Published block '${s.block_type}' on /${s.page_slug}` });
    }
  }

  const rooms = db.prepare(`SELECT id, code, images_json FROM room_types`).all() as {
    id: string;
    code: string;
    images_json: string;
  }[];
  for (const r of rooms) {
    if (r.images_json.includes(url)) {
      refs.push({ type: 'room_type', id: r.id, label: `Room gallery '${r.id}'` });
    }
  }

  const chrome = db.prepare(`SELECT config_json FROM site_chrome_config WHERE id = 1`).get() as { config_json: string } | undefined;
  if (chrome && chrome.config_json.includes(url)) {
    refs.push({ type: 'site_chrome', id: 'header_footer', label: 'Header / Footer branding logo' });
  }

  return refs;
}

export function registerVisualCmsAndHmsRoutes(app: Express, helpers: AuthHelpers): void {
  const { requireAuth, requirePermission, logAudit, rateLimit } = helpers;

  // ==========================================
  // PUBLIC CHROME, SPA SERVICES & BANQUET VENUES
  // ==========================================
  app.get('/api/v1/cms/chrome', (_req, res) => {
    const row = db.prepare(`SELECT config_json, updated_at FROM site_chrome_config WHERE id = 1`).get() as
      | { config_json: string; updated_at: string }
      | undefined;
    const config = row ? (JSON.parse(row.config_json) as SiteChromeConfig) : DEFAULT_SITE_CHROME_CONFIG;
    res.json({ data: config, updated_at: row?.updated_at || null });
  });

  app.get('/api/v1/spa/services', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM spa_services WHERE active = 1 ORDER BY id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((r) => ({
        id: Number(r.id),
        category: String(r.category),
        name: JSON.parse(String(r.name_json || '{}')),
        description: JSON.parse(String(r.description_json || '{}')),
        duration_minutes: Number(r.duration_minutes),
        price_npr: Number(r.price_npr),
        requires_confirmation: Boolean(r.requires_confirmation),
        active: Boolean(r.active),
      })),
    });
  });

  app.get('/api/v1/venues', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM banquet_venues WHERE active = 1 ORDER BY id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((r) => ({
        id: String(r.id),
        name: JSON.parse(String(r.name_json || '{}')),
        venue_type: String(r.venue_type),
        capacity_theater: Number(r.capacity_theater),
        capacity_banquet: Number(r.capacity_banquet),
        capacity_boardroom: Number(r.capacity_boardroom),
        base_rate_half_day_npr: Number(r.base_rate_half_day_npr),
        base_rate_full_day_npr: Number(r.base_rate_full_day_npr),
        equipment_json: JSON.parse(String(r.equipment_json || '[]')),
        image_url: String(r.image_url),
        requires_confirmation: Boolean(r.requires_confirmation),
        active: Boolean(r.active),
      })),
    });
  });

  // ==========================================
  // VISUAL CMS PAGES, REORDER, HEADER/FOOTER & TEMPLATES
  // ==========================================
  app.post('/api/v1/admin/cms/pages', requireAuth, requirePermission('cms:write'), (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(64).regex(/^[a-z0-9-]+$/),
      title: z.record(z.string(), z.string()),
      seo_title: z.record(z.string(), z.string()).optional(),
      seo_description: z.record(z.string(), z.string()).optional(),
      status: z.enum(['draft', 'published']).default('draft'),
      requires_confirmation: z.boolean().default(false),
      nav_visible: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Use lowercase alphanumeric slug and valid localized title.' } });
    }
    const existing = db.prepare(`SELECT slug FROM cms_pages WHERE slug = ?`).get(parsed.data.slug);
    if (existing) {
      return res.status(409).json({ error: { code: 'DUPLICATE_SLUG', message: 'A page with this URL slug already exists.' } });
    }

    const titleEn = parsed.data.title.en || parsed.data.slug;
    const seoTitle = parsed.data.seo_title || {
      en: `${titleEn} | Hotel Ananda Pashupati`,
      ne: `${parsed.data.title.ne || titleEn} | होटल आनन्द पशुपति`,
      hi: `${parsed.data.title.hi || titleEn} | होटल आनंद पशुपति`,
    };
    const seoDesc = parsed.data.seo_description || {
      en: `${titleEn} at Hotel Ananda Pashupati, Kathmandu.`,
      ne: `${parsed.data.title.ne || titleEn} — होटल आनन्द पशुपति।`,
      hi: `${parsed.data.title.hi || titleEn} — होटल आनंद पशुपति।`,
    };

    db.prepare(`
      INSERT INTO cms_pages (slug, title_json, seo_title_json, seo_description_json, status, requires_confirmation, nav_visible)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      parsed.data.slug,
      JSON.stringify(parsed.data.title),
      JSON.stringify(seoTitle),
      JSON.stringify(seoDesc),
      parsed.data.status,
      parsed.data.requires_confirmation ? 1 : 0,
      parsed.data.nav_visible ? 1 : 0
    );

    logAudit(req.staff, 'create_cms_page', 'cms_page', parsed.data.slug);
    res.status(201).json({ slug: parsed.data.slug });
  });

  app.delete('/api/v1/admin/cms/pages/:slug', requireAuth, requirePermission('cms:write'), (req, res) => {
    const slug = String(req.params.slug);
    if (['home', 'booking', 'accommodation', 'contact'].includes(slug)) {
      return res.status(400).json({ error: { code: 'PROTECTED_PAGE', message: `Core route '/${slug}' cannot be deleted.` } });
    }
    db.prepare(`DELETE FROM cms_sections WHERE page_slug = ?`).run(slug);
    const info = db.prepare(`DELETE FROM cms_pages WHERE slug = ?`).run(slug);
    if (info.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Page not found.' } });
    logAudit(req.staff, 'delete_cms_page', 'cms_page', slug);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/cms/sections/reorder', requireAuth, requirePermission('cms:write'), (req, res) => {
    const schema = z.object({
      page_slug: z.string().min(1).max(64),
      section_ids: z.array(z.string().min(1)).min(1).optional(),
      ordered_ids: z.array(z.string().min(1)).min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    const ids = parsed.success ? (parsed.data.section_ids || parsed.data.ordered_ids) : undefined;
    if (!parsed.success || !ids || ids.length === 0) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid reorder payload.' } });
    }

    const tx = db.transaction(() => {
      const upd = db.prepare(`UPDATE cms_sections SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND page_slug = ?`);
      ids.forEach((secId, idx) => {
        upd.run(idx + 1, secId, parsed.data.page_slug);
      });
    });
    tx.immediate();
    logAudit(req.staff, 'reorder_cms_sections', 'cms_page', parsed.data.page_slug, { count: ids.length });
    res.json({ ok: true });
  });

  app.put('/api/v1/admin/cms/chrome', requireAuth, requirePermission('cms:write'), (req, res) => {
    const body = req.body as { config?: SiteChromeConfig };
    if (!body?.config || !body.config.header || !body.config.footer) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Header and footer config required.' } });
    }
    const prev = db.prepare(`SELECT config_json FROM site_chrome_config WHERE id = 1`).get() as { config_json: string } | undefined;
    if (prev) {
      db.prepare(`INSERT INTO cms_versions (entity_type, entity_id, version_number, snapshot_json, saved_by) VALUES ('chrome', 'site-chrome', ?, ?, ?)`).run(
        nextVersionNumber('chrome', 'site-chrome'),
        prev.config_json,
        req.staff!.email
      );
    }
    const cleanConfig = sanitizeCmsContentObject(body.config);
    db.prepare(`
      INSERT INTO site_chrome_config (id, config_json, updated_by, updated_at)
      VALUES (1, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP
    `).run(JSON.stringify(cleanConfig), req.staff!.email);

    logAudit(req.staff, 'update_site_chrome', 'site_chrome_config', 1);
    res.json({ data: cleanConfig });
  });

  // Reusable Templates CRUD
  app.get('/api/v1/admin/cms/templates', requireAuth, requirePermission('cms:write'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM cms_templates ORDER BY is_shared DESC, id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((t) => ({
        id: String(t.id),
        name: String(t.name),
        scope: String(t.scope),
        category: String(t.category),
        block_type: String(t.block_type),
        is_shared: Boolean(t.is_shared),
        template_json: JSON.parse(String(t.template_json || '{}')),
        created_by: String(t.created_by),
        created_at: String(t.created_at),
      })),
    });
  });

  app.post('/api/v1/admin/cms/templates', requireAuth, requirePermission('cms:write'), (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(100),
      scope: z.enum(['section', 'page']).default('section'),
      category: z.string().min(2).max(60).default('Custom'),
      block_type: z.string().min(2).max(40),
      is_shared: z.boolean().default(false),
      template_json: z.record(z.string(), z.unknown()),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid template payload.' } });
    const id = `tpl-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const cleaned = sanitizeCmsContentObject(parsed.data.template_json);
    db.prepare(`
      INSERT INTO cms_templates (id, name, scope, category, block_type, is_shared, template_json, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.name.trim(),
      parsed.data.scope,
      parsed.data.category,
      parsed.data.block_type,
      parsed.data.is_shared ? 1 : 0,
      JSON.stringify(cleaned),
      req.staff!.email
    );
    logAudit(req.staff, 'create_cms_template', 'cms_template', id);
    res.status(201).json({ id });
  });

  app.delete('/api/v1/admin/cms/templates/:id', requireAuth, requirePermission('cms:write'), (req, res) => {
    db.prepare(`DELETE FROM cms_templates WHERE id = ?`).run(String(req.params.id));
    res.json({ ok: true });
  });

  // Safe Sanitized SVG Upload + Crop/Focal Point Update + Media Usage Guard
  app.post('/api/v1/admin/media/upload-svg', requireAuth, requirePermission('cms:write'), async (req, res) => {
    const schema = z.object({
      filename: z.string().min(1).max(160),
      svg_text: z.string().min(10).max(512_000),
      title: z.string().min(2).max(160),
      category: z.string().min(2).max(80).default('T. Other hotel facilities'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid SVG payload required.' } });

    try {
      const cleanBuf = sanitizeSvgUpload(Buffer.from(parsed.data.svg_text, 'utf8'));
      const saved = await storeSvgBuffer(cleanBuf, parsed.data.filename);
      const info = db.prepare(`
        INSERT INTO media_library (
          asset_code, original_filename, title, category, url, alt_text, caption,
          source, verification_status, approval_status, is_featured, sort_order, file_size
        ) VALUES (?, ?, ?, ?, ?, ?, 'Sanitized vector upload', 'owner_uploaded', 'owner_uploaded', 'approved', 0, 1, ?)
      `).run(
        `SVG-${Date.now().toString().slice(-4)}`,
        parsed.data.filename,
        parsed.data.title,
        parsed.data.category,
        saved.url,
        parsed.data.title,
        cleanBuf.length
      );
      res.status(201).json({ data: db.prepare(`SELECT * FROM media_library WHERE id = ?`).get(info.lastInsertRowid) });
    } catch (err) {
      res.status(400).json({ error: { code: 'UNSAFE_SVG_REJECTED', message: err instanceof Error ? err.message : 'SVG rejected' } });
    }
  });

  app.patch('/api/v1/admin/media/:id/crop', requireAuth, requirePermission('cms:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      focal_point: z.string().regex(/^\d{1,3}%\s+\d{1,3}%$/).optional(),
      crop: z.record(z.string(), z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid focal point or crop data.' } });
    db.prepare(`
      UPDATE media_library SET focal_point = COALESCE(?, focal_point), crop_json = COALESCE(?, crop_json) WHERE id = ?
    `).run(parsed.data.focal_point ?? null, parsed.data.crop ? JSON.stringify(parsed.data.crop) : null, id);
    res.json({ ok: true });
  });

  app.get('/api/v1/admin/media/:id/usage', requireAuth, requirePermission('cms:write'), (req, res) => {
    const asset = db.prepare(`SELECT url FROM media_library WHERE id = ?`).get(Number(req.params.id)) as { url: string } | undefined;
    if (!asset) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Asset not found.' } });
    res.json({ references: findMediaAssetReferences(asset.url) });
  });

  // ==========================================
  // RESEND EMAIL AUTOMATION ADMIN ROUTES
  // ==========================================
  app.get('/api/v1/admin/emails/status', requireAuth, requirePermission('hms:read'), (_req, res) => {
    res.json({ data: getEmailSystemStatus() });
  });

  app.get('/api/v1/admin/emails/outbox', requireAuth, requirePermission('hms:read'), (req, res) => {
    const status = req.query.status ? String(req.query.status) : null;
    const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;
    let sql = `SELECT * FROM notification_outbox WHERE 1=1`;
    const params: unknown[] = [];
    if (status && status !== 'all') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (q) {
      sql += ` AND (recipient LIKE ? OR subject LIKE ? OR event_key LIKE ?)`;
      params.push(q, q, q);
    }
    sql += ` ORDER BY id DESC LIMIT 150`;
    res.json({ data: db.prepare(sql).all(...params) });
  });

  app.post('/api/v1/admin/emails/:id/retry', requireAuth, requirePermission('settings:manage'), async (req, res) => {
    try {
      const result = await retryOutboxEmail(Number(req.params.id));
      logAudit(req.staff, 'retry_email', 'notification_outbox', req.params.id, result);
      res.json({ data: result });
    } catch (err) {
      res.status(404).json({ error: { code: 'RETRY_FAILED', message: err instanceof Error ? err.message : 'Retry failed' } });
    }
  });

  app.post('/api/v1/admin/emails/test', requireAuth, requirePermission('settings:manage'), rateLimit(10, 60_000), async (req, res) => {
    const schema = z.object({
      recipient_email: z.string().email(),
      lang: z.enum(['en', 'ne', 'hi']).default('en'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid email address required.' } });
    const out = await enqueueAndDispatchEmail({
      eventKey: 'staff_notification',
      category: 'test',
      recipientEmail: parsed.data.recipient_email,
      recipientName: req.staff!.full_name,
      lang: parsed.data.lang,
      fallbackSubject: 'Hotel Ananda Pashupati – Resend Email Configuration Test',
      fallbackTitle: 'Resend Transactional Email Verification',
      fallbackSubtitle: 'System Configuration Check',
      fallbackParagraphs: [
        `This verification message was triggered by ${req.staff!.full_name} (${req.staff!.email}) from Hotel Ananda Pashupati HMS.`,
      ],
      detailsRows: [
        { label: 'Sender', value: getEmailSystemStatus().email_from },
        { label: 'Environment Status', value: getEmailSystemStatus().status_label },
      ],
    });
    logAudit(req.staff, 'send_test_email', 'notification_outbox', out.id, out);
    res.json({ data: out });
  });

  app.patch('/api/v1/admin/emails/config', requireAuth, requirePermission('settings:manage'), (req, res) => {
    const schema = z.object({
      hotel_notification_email: z.string().email().optional(),
      hotel_reservation_email: z.string().email().optional(),
      hotel_contact_email: z.string().email().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid email addresses required.' } });
    const updates: Record<string, string> = {};
    if (parsed.data.hotel_notification_email) updates.hotel_notification_email = parsed.data.hotel_notification_email;
    if (parsed.data.hotel_reservation_email) updates.hotel_reservation_email = parsed.data.hotel_reservation_email;
    if (parsed.data.hotel_contact_email) updates.hotel_contact_email = parsed.data.hotel_contact_email;
    setHotelEmailRecipientSettings(updates);
    logAudit(req.staff, 'update_email_recipients', 'app_kv_settings', 'email', updates);
    res.json({ data: getEmailSystemStatus() });
  });

  // ==========================================
  // PARIKAR SPA, YOGA & MEDITATION HMS MODULE
  // ==========================================
  app.get('/api/v1/admin/spa/services', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM spa_services ORDER BY id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((r) => ({
        id: Number(r.id),
        category: String(r.category),
        name: JSON.parse(String(r.name_json || '{}')),
        description: JSON.parse(String(r.description_json || '{}')),
        duration_minutes: Number(r.duration_minutes),
        price_npr: Number(r.price_npr),
        requires_confirmation: Boolean(r.requires_confirmation),
        active: Boolean(r.active),
      })),
    });
  });

  app.post('/api/v1/admin/spa/services', requireAuth, requirePermission('services:write'), (req, res) => {
    const schema = z.object({
      category: z.enum(['spa', 'yoga', 'meditation', 'sauna_steam']),
      name_en: z.string().min(2).max(120),
      description_en: z.string().max(400).default(''),
      duration_minutes: z.number().int().min(10).max(240).default(60),
      price_npr: z.number().min(0).default(0),
      requires_confirmation: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid wellness service.' } });
    const info = db.prepare(`
      INSERT INTO spa_services (category, name_json, description_json, duration_minutes, price_npr, requires_confirmation, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(
      parsed.data.category,
      JSON.stringify({ en: parsed.data.name_en, ne: parsed.data.name_en, hi: parsed.data.name_en }),
      JSON.stringify({ en: parsed.data.description_en, ne: parsed.data.description_en, hi: parsed.data.description_en }),
      parsed.data.duration_minutes,
      parsed.data.price_npr,
      parsed.data.requires_confirmation ? 1 : 0
    );
    res.status(201).json({ id: info.lastInsertRowid });
  });

  app.patch('/api/v1/admin/spa/services/:id', requireAuth, requirePermission('services:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      price_npr: z.number().min(0).optional(),
      duration_minutes: z.number().int().min(10).max(240).optional(),
      requires_confirmation: z.boolean().optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
    db.prepare(`
      UPDATE spa_services
      SET price_npr = COALESCE(?, price_npr),
          duration_minutes = COALESCE(?, duration_minutes),
          requires_confirmation = COALESCE(?, requires_confirmation),
          active = COALESCE(?, active)
      WHERE id = ?
    `).run(
      parsed.data.price_npr ?? null,
      parsed.data.duration_minutes ?? null,
      parsed.data.requires_confirmation !== undefined ? (parsed.data.requires_confirmation ? 1 : 0) : null,
      parsed.data.active !== undefined ? (parsed.data.active ? 1 : 0) : null,
      id
    );
    res.json({ ok: true });
  });

  app.get('/api/v1/admin/spa/appointments', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`
      SELECT a.*, s.name_json as service_name_json
      FROM spa_appointments a JOIN spa_services s ON s.id = a.service_id
      ORDER BY a.appointment_date DESC, a.id DESC LIMIT 120
    `).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((a) => ({
        ...a,
        service_name: (JSON.parse(String(a.service_name_json || '{}')) as { en?: string }).en || 'Wellness Session',
        charge_to_room: Boolean(a.charge_to_room),
      })),
    });
  });

  app.post('/api/v1/admin/spa/appointments', requireAuth, requirePermission('services:write'), (req, res) => {
    const schema = z.object({
      service_id: z.number().int(),
      reservation_id: z.number().int().nullable().optional(),
      guest_name: z.string().min(2).max(120),
      guest_phone: z.string().max(40).default(''),
      room_number: z.string().max(30).default('Walk-in'),
      appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      appointment_time: z.string().max(10).default('10:00'),
      therapist_name: z.string().max(80).default('Assigned by Wellness Desk'),
      price_npr: z.number().min(0).default(0),
      charge_to_room: z.boolean().default(false),
      notes: z.string().max(400).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid appointment details.' } });

    const service = db.prepare(`SELECT * FROM spa_services WHERE id = ?`).get(parsed.data.service_id) as { name_json: string } | undefined;
    if (!service) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Spa service not found.' } });

    const tx = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO spa_appointments (
          service_id, reservation_id, guest_name, guest_phone, room_number,
          appointment_date, appointment_time, therapist_name, status, price_npr, charge_to_room, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)
      `).run(
        parsed.data.service_id,
        parsed.data.reservation_id ?? null,
        parsed.data.guest_name.trim(),
        parsed.data.guest_phone.trim(),
        parsed.data.room_number.trim(),
        parsed.data.appointment_date,
        parsed.data.appointment_time,
        parsed.data.therapist_name.trim(),
        parsed.data.price_npr,
        parsed.data.charge_to_room ? 1 : 0,
        parsed.data.notes.trim()
      );
      const appId = Number(info.lastInsertRowid);

      if (parsed.data.charge_to_room && parsed.data.reservation_id && parsed.data.price_npr > 0) {
        const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(parsed.data.reservation_id) as Record<string, unknown> | undefined;
        if (!resRow) throw new Error('Referenced reservation not found.');
        const newExtras = Number(resRow.extras_npr) + parsed.data.price_npr;
        const newTotal = Number(resRow.total_npr) + parsed.data.price_npr;
        const paid = Number(resRow.paid_npr);
        const payStatus = paid >= newTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          newExtras, newTotal, payStatus, parsed.data.reservation_id
        );
        const sName = (JSON.parse(service.name_json) as { en?: string }).en || 'Spa/Yoga Session';
        insertImmutableFolioEntry({
          reservationId: parsed.data.reservation_id,
          entryType: 'spa',
          description: `Parikar Wellness: ${sName} (${parsed.data.appointment_date})`,
          amountNpr: parsed.data.price_npr,
          referenceId: `SPA-${appId}`,
          recordedBy: req.staff!.email,
        });
        db.prepare(`
          INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
          VALUES (?, 'spa_charge', ?, ?, ?, ?)
        `).run(parsed.data.reservation_id, String(resRow.status), String(resRow.status), `Spa/Yoga charge NPR ${parsed.data.price_npr}`, req.staff!.email);
      }
      return appId;
    });

    try {
      const id = tx.immediate();
      logAudit(req.staff, 'create_spa_appointment', 'spa_appointment', id, parsed.data);
      res.status(201).json({ id });
    } catch (err) {
      res.status(400).json({ error: { code: 'SPA_BOOK_FAILED', message: err instanceof Error ? err.message : 'Unable to book.' } });
    }
  });

  app.patch('/api/v1/admin/spa/appointments/:id', requireAuth, requirePermission('services:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['scheduled', 'in_session', 'completed', 'cancelled']).optional(),
      therapist_name: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
    db.prepare(`UPDATE spa_appointments SET status = COALESCE(?, status), therapist_name = COALESCE(?, therapist_name) WHERE id = ?`).run(
      parsed.data.status ?? null, parsed.data.therapist_name ?? null, id
    );
    res.json({ ok: true });
  });

  // ==========================================
  // BANQUET VENUES, EVENT BOOKINGS & GROUP CHECK-IN
  // ==========================================
  app.get('/api/v1/admin/events/venues', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM banquet_venues ORDER BY id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((r) => ({
        ...r,
        name: JSON.parse(String(r.name_json || '{}')),
        equipment_json: JSON.parse(String(r.equipment_json || '[]')),
        requires_confirmation: Boolean(r.requires_confirmation),
        active: Boolean(r.active),
      })),
    });
  });

  app.patch('/api/v1/admin/events/venues/:id', requireAuth, requirePermission('events:write'), (req, res) => {
    const id = String(req.params.id);
    const schema = z.object({
      capacity_theater: z.number().int().min(0).optional(),
      capacity_banquet: z.number().int().min(0).optional(),
      capacity_boardroom: z.number().int().min(0).optional(),
      base_rate_half_day_npr: z.number().min(0).optional(),
      base_rate_full_day_npr: z.number().min(0).optional(),
      requires_confirmation: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid venue update.' } });
    db.prepare(`
      UPDATE banquet_venues
      SET capacity_theater = COALESCE(?, capacity_theater),
          capacity_banquet = COALESCE(?, capacity_banquet),
          capacity_boardroom = COALESCE(?, capacity_boardroom),
          base_rate_half_day_npr = COALESCE(?, base_rate_half_day_npr),
          base_rate_full_day_npr = COALESCE(?, base_rate_full_day_npr),
          requires_confirmation = COALESCE(?, requires_confirmation)
      WHERE id = ?
    `).run(
      parsed.data.capacity_theater ?? null,
      parsed.data.capacity_banquet ?? null,
      parsed.data.capacity_boardroom ?? null,
      parsed.data.base_rate_half_day_npr ?? null,
      parsed.data.base_rate_full_day_npr ?? null,
      parsed.data.requires_confirmation !== undefined ? (parsed.data.requires_confirmation ? 1 : 0) : null,
      id
    );
    res.json({ ok: true });
  });

  app.get('/api/v1/admin/events/bookings', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`
      SELECT e.*, v.name_json as venue_name_json
      FROM event_bookings e JOIN banquet_venues v ON v.id = e.venue_id
      ORDER BY e.event_date DESC, e.id DESC LIMIT 120
    `).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((r) => ({
        ...r,
        venue_name: (JSON.parse(String(r.venue_name_json || '{}')) as { en?: string }).en || String(r.venue_id),
        charge_to_folio: Boolean(r.charge_to_folio),
      })),
    });
  });

  app.post('/api/v1/admin/events/bookings', requireAuth, requirePermission('events:write'), (req, res) => {
    const schema = z.object({
      venue_id: z.string().min(1),
      reservation_id: z.number().int().nullable().optional(),
      event_title: z.string().min(2).max(160),
      organizer_name: z.string().min(2).max(120),
      organizer_email: z.string().email().optional().or(z.literal('')).default(''),
      organizer_phone: z.string().max(40).default(''),
      event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      start_time: z.string().max(10).default('09:00'),
      end_time: z.string().max(10).default('17:00'),
      guest_count: z.number().int().min(1).default(20),
      seating_style: z.enum(['theater', 'banquet', 'boardroom', 'u_shape', 'classroom', 'reception']).default('banquet'),
      package_name: z.string().max(120).default('100% Pure Vegetarian Banquet'),
      catering_package_name: z.string().max(120).default('Satvik Veg Executive Buffet'),
      per_plate_npr: z.number().min(0).default(0),
      hall_charge_npr: z.number().min(0).default(0),
      equipment_requested: z.string().max(300).default(''),
      menu_notes: z.string().max(500).default(''),
      total_npr: z.number().min(0).default(0),
      advance_paid_npr: z.number().min(0).default(0),
      payment_method: z.enum(['cash', 'card', 'bank', 'nepal_qr']).default('bank'),
      payment_txn_ref: z.string().max(120).default(''),
      charge_to_folio: z.boolean().default(false),
      status: z.enum(['tentative', 'confirmed']).default('confirmed'),
      notes: z.string().max(500).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid event booking payload.' } });

    if (parsed.data.start_time >= parsed.data.end_time) {
      return res.status(400).json({ error: { code: 'INVALID_TIME', message: 'Event end time must be after start time.' } });
    }

    const conflict = db.prepare(`
      SELECT id, event_title, start_time, end_time
      FROM event_bookings
      WHERE venue_id = ? AND event_date = ? AND status != 'cancelled'
        AND start_time < ? AND end_time > ?
      LIMIT 1
    `).get(parsed.data.venue_id, parsed.data.event_date, parsed.data.end_time, parsed.data.start_time) as
      | { id: number; event_title: string; start_time: string; end_time: string }
      | undefined;

    if (conflict) {
      return res.status(409).json({
        error: {
          code: 'EVENT_CONFLICT',
          message: `Double-booking blocked: '${conflict.event_title}' already occupies this venue from ${conflict.start_time} to ${conflict.end_time} on ${parsed.data.event_date}.`,
        },
      });
    }

    const beoNumber = `BEO-${parsed.data.event_date.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const payStatus =
      parsed.data.advance_paid_npr >= parsed.data.total_npr && parsed.data.total_npr > 0
        ? 'paid'
        : parsed.data.advance_paid_npr > 0
          ? 'partial'
          : 'unpaid';

    const tx = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO event_bookings (
          venue_id, reservation_id, event_title, organizer_name, organizer_email, organizer_phone,
          event_date, start_time, end_time, guest_count, seating_style, package_name, catering_package_name,
          per_plate_npr, hall_charge_npr, equipment_requested, menu_notes, beo_number,
          total_npr, advance_paid_npr, payment_status, payment_method, payment_txn_ref,
          charge_to_folio, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        parsed.data.venue_id,
        parsed.data.reservation_id ?? null,
        parsed.data.event_title.trim(),
        parsed.data.organizer_name.trim(),
        parsed.data.organizer_email.trim(),
        parsed.data.organizer_phone.trim(),
        parsed.data.event_date,
        parsed.data.start_time,
        parsed.data.end_time,
        parsed.data.guest_count,
        parsed.data.seating_style,
        parsed.data.package_name.trim(),
        parsed.data.catering_package_name.trim(),
        parsed.data.per_plate_npr,
        parsed.data.hall_charge_npr,
        parsed.data.equipment_requested.trim(),
        parsed.data.menu_notes.trim(),
        beoNumber,
        parsed.data.total_npr,
        parsed.data.advance_paid_npr,
        payStatus,
        parsed.data.payment_method,
        parsed.data.payment_txn_ref.trim(),
        parsed.data.charge_to_folio ? 1 : 0,
        parsed.data.status,
        parsed.data.notes.trim()
      );
      const evtId = Number(info.lastInsertRowid);

      if (parsed.data.advance_paid_npr > 0) {
        const receipt = `EVT-RCPT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        db.prepare(`
          INSERT INTO event_payments (event_booking_id, amount_npr, method, reference_note, receipt_number, recorded_by)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          evtId,
          parsed.data.advance_paid_npr,
          parsed.data.payment_method,
          parsed.data.payment_txn_ref.trim() || 'Initial booking advance',
          receipt,
          req.staff!.email
        );
      }

      if (parsed.data.charge_to_folio && parsed.data.reservation_id && parsed.data.total_npr > 0) {
        const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(parsed.data.reservation_id) as Record<string, unknown> | undefined;
        if (!resRow) throw new Error('Referenced reservation not found.');
        const newExtras = Number(resRow.extras_npr) + parsed.data.total_npr;
        const newTotal = Number(resRow.total_npr) + parsed.data.total_npr;
        const paid = Number(resRow.paid_npr);
        const resPayStatus = paid >= newTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          newExtras, newTotal, resPayStatus, parsed.data.reservation_id
        );
        insertImmutableFolioEntry({
          reservationId: parsed.data.reservation_id,
          entryType: 'event',
          description: `Event/Banquet ${beoNumber}: ${parsed.data.event_title} (${parsed.data.event_date})`,
          amountNpr: parsed.data.total_npr,
          referenceId: beoNumber,
          recordedBy: req.staff!.email,
        });
      }
      return evtId;
    });

    try {
      const id = tx.immediate();
      emitStaffNotification({
        category: 'event',
        severity: 'high',
        title: `Event Booked: ${parsed.data.event_title} (${beoNumber})`,
        message: `${parsed.data.organizer_name} · ${parsed.data.guest_count} guests on ${parsed.data.event_date}`,
        targetModule: 'events',
        entityType: 'event_booking',
        entityId: id,
      });
      logAudit(req.staff, 'create_event_booking', 'event_booking', id, parsed.data);
      if (parsed.data.organizer_email) {
        void enqueueAndDispatchEmail({
          eventKey: 'banquet_booking_confirmation',
          category: 'event',
          recipientEmail: parsed.data.organizer_email,
          recipientName: parsed.data.organizer_name,
          fallbackSubject: `Event Booking ${parsed.data.status === 'confirmed' ? 'Confirmed' : 'Tentative'}: ${parsed.data.event_title}`,
          fallbackTitle: `Event Venue ${parsed.data.status === 'confirmed' ? 'Confirmed' : 'Held'} (${beoNumber})`,
          fallbackSubtitle: 'Banquet & Meetings Desk',
          fallbackParagraphs: [
            `Namaste ${parsed.data.organizer_name}, your booking for '${parsed.data.event_title}' on ${parsed.data.event_date} (${parsed.data.start_time}–${parsed.data.end_time}, ${parsed.data.seating_style} setup) is recorded.`,
          ],
          detailsRows: [
            { label: 'BEO Reference', value: beoNumber },
            { label: 'Event Title', value: parsed.data.event_title },
            { label: 'Date & Time', value: `${parsed.data.event_date} · ${parsed.data.start_time}–${parsed.data.end_time}` },
            { label: 'Expected Guests & Catering', value: `${parsed.data.guest_count} pax · ${parsed.data.catering_package_name}` },
            { label: 'Total / Advance (NPR)', value: `${parsed.data.total_npr.toLocaleString()} / ${parsed.data.advance_paid_npr.toLocaleString()}` },
          ],
          idempotencyKey: `evt-book:${id}`,
        });
      }
      res.status(201).json({ id, beo_number: beoNumber });
    } catch (err) {
      res.status(400).json({ error: { code: 'EVENT_BOOK_FAILED', message: err instanceof Error ? err.message : 'Unable to save event booking' } });
    }
  });

  app.patch('/api/v1/admin/events/bookings/:id', requireAuth, requirePermission('events:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['tentative', 'confirmed', 'in_progress', 'completed', 'cancelled']).optional(),
      advance_paid_npr: z.number().min(0).optional(),
      notes: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
    db.prepare(`
      UPDATE event_bookings
      SET status = COALESCE(?, status), advance_paid_npr = COALESCE(?, advance_paid_npr), notes = COALESCE(?, notes)
      WHERE id = ?
    `).run(parsed.data.status ?? null, parsed.data.advance_paid_npr ?? null, parsed.data.notes ?? null, id);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/reservations/:id/group-checkin', requireAuth, requirePermission('frontdesk:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      action: z.enum(['check_in', 'check_out']),
      room_ids: z.array(z.number().int()).optional(),
      coordinator_note: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid group action.' } });

    const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!resRow) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

    const tx = db.transaction(() => {
      const roomIds = parsed.data.room_ids && parsed.data.room_ids.length > 0
        ? parsed.data.room_ids
        : resRow.assigned_room_id
          ? [Number(resRow.assigned_room_id)]
          : [];
      if (parsed.data.action === 'check_in') {
        if (roomIds.length === 0) throw new Error('Assign at least one room before group check-in.');
        for (const rId of roomIds) {
          db.prepare(`UPDATE rooms SET status = 'occupied', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(rId);
        }
        db.prepare(`UPDATE reservations SET status = 'checked_in', assigned_room_id = COALESCE(assigned_room_id, ?), internal_notes = TRIM(internal_notes || ' ' || ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          roomIds[0],
          parsed.data.coordinator_note ? `[Group Check-In: ${parsed.data.coordinator_note}]` : `[Group Checked-In: ${roomIds.length} rooms]`,
          id
        );
      } else {
        for (const rId of roomIds) {
          db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(rId);
          db.prepare(`
            INSERT INTO housekeeping_tasks (room_id, task_type, status, priority, assigned_to, checklist_json, notes)
            VALUES (?, 'turnover', 'dirty', 'high', 'Unassigned', ?, 'Auto-created at group checkout')
          `).run(rId, JSON.stringify(['Strip linen & towels', 'Sanitize bathroom', 'Restock amenities', 'Final inspection']));
        }
        db.prepare(`UPDATE reservations SET status = 'checked_out', internal_notes = TRIM(internal_notes || ' ' || ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          parsed.data.coordinator_note ? `[Group Check-Out: ${parsed.data.coordinator_note}]` : `[Group Checked-Out]`,
          id
        );
      }
      db.prepare(`INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor) VALUES (?, ?, ?, ?, ?, ?)`).run(
        id,
        `group_${parsed.data.action}`,
        String(resRow.status),
        parsed.data.action === 'check_in' ? 'checked_in' : 'checked_out',
        `Rooms [${roomIds.join(', ')}] ${parsed.data.coordinator_note || ''}`,
        req.staff!.email
      );
    });

    try {
      tx.immediate();
      void dispatchReservationEmailBundle({
        trigger: parsed.data.action === 'check_in' ? 'checked_in' : 'checked_out',
        reservationId: id,
      });
      if (parsed.data.action === 'check_out') {
        void enqueuePostCheckoutReviewInviteForReservation(id, 'event_checkout');
      }
      res.json({ data: db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(id) });
    } catch (err) {
      res.status(400).json({ error: { code: 'GROUP_OP_FAILED', message: err instanceof Error ? err.message : 'Group operation failed' } });
    }
  });

  // ==========================================
  // IMMUTABLE FOLIO LEDGER & ADJUSTMENTS / REVERSALS
  // ==========================================
  app.get('/api/v1/admin/folio/:reservationId', requireAuth, requirePermission('finance:read'), (req, res) => {
    const resId = Number(req.params.reservationId);
    const reservation = db.prepare(`
      SELECT r.*, g.full_name as guest_name, g.email as guest_email, g.phone as guest_phone, rt.name_json as room_type_name_json
      FROM reservations r
      JOIN guests g ON g.id = r.guest_id
      JOIN room_types rt ON rt.id = r.room_type_id
      WHERE r.id = ?
    `).get(resId) as Record<string, unknown> | undefined;
    if (!reservation) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

    const entries = db.prepare(`SELECT * FROM folio_entries WHERE reservation_id = ? ORDER BY id ASC`).all(resId);
    const payments = db.prepare(`SELECT * FROM payments WHERE reservation_id = ? ORDER BY id ASC`).all(resId);
    const restaurantOrders = db.prepare(`SELECT * FROM restaurant_orders WHERE reservation_id = ? ORDER BY id ASC`).all(resId);
    const spaAppointments = db.prepare(`
      SELECT a.*, s.name_json as service_name_json
      FROM spa_appointments a JOIN spa_services s ON s.id = a.service_id
      WHERE a.reservation_id = ? ORDER BY a.id ASC
    `).all(resId);
    const events = db.prepare(`SELECT * FROM event_bookings WHERE reservation_id = ? ORDER BY id ASC`).all(resId);

    res.json({ reservation, entries, payments, restaurant_orders: restaurantOrders, spa_appointments: spaAppointments, events });
  });

  app.post('/api/v1/admin/folio/:reservationId/adjust', requireAuth, requirePermission('finance:write'), (req, res) => {
    const resId = Number(req.params.reservationId);
    const schema = z.object({
      entry_type: z.enum(['extra', 'adjustment', 'reversal']),
      description: z.string().min(3).max(300),
      amount_npr: z.number(),
      reversed_entry_id: z.number().int().nullable().optional(),
      folio_bucket: z.enum(['A', 'B']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid folio adjustment payload required.' } });
    if (
      (parsed.data.entry_type === 'adjustment' || parsed.data.entry_type === 'reversal') &&
      !getAllRolePermissionsMap()[req.staff!.role]?.includes('finance:refund')
    ) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' requires 'finance:refund' permission for adjustments or reversals.` },
      });
    }

    const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(resId) as Record<string, unknown> | undefined;
    if (!resRow) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

    const tx = db.transaction(() => {
      const amt = Math.round(parsed.data.amount_npr);
      const entryId = insertImmutableFolioEntry({
        reservationId: resId,
        entryType: parsed.data.entry_type,
        description: parsed.data.description.trim(),
        amountNpr: amt,
        reversedEntryId: parsed.data.reversed_entry_id ?? null,
        folioBucket: parsed.data.folio_bucket,
        recordedBy: req.staff!.email,
      });

      const nextExtras = Math.max(0, Number(resRow.extras_npr) + amt);
      const nextTotal = Math.max(0, Number(resRow.total_npr) + amt);
      const paid = Number(resRow.paid_npr);
      const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
        nextExtras, nextTotal, payStatus, resId
      );
      db.prepare(`
        INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(resId, `folio_${parsed.data.entry_type}`, String(resRow.status), String(resRow.status), `${parsed.data.description} (${amt >= 0 ? '+' : ''}${amt} NPR)`, req.staff!.email);
      return entryId;
    });

    const entryId = tx.immediate();
    logAudit(req.staff, 'folio_adjust', 'folio_entry', entryId, parsed.data);
    res.status(201).json({ id: entryId });
  });

  // ==========================================
  // CONFIGURABLE RBAC ROLE PERMISSIONS
  // ==========================================
  app.get('/api/v1/admin/rbac/permissions', requireAuth, requirePermission('staff:manage'), (_req, res) => {
    res.json({ all_permissions: ALL_PERMISSIONS, roles: getAllRolePermissionsMap() });
  });

  app.put('/api/v1/admin/rbac/permissions/:role', requireAuth, requirePermission('staff:manage'), (req, res) => {
    const role = String(req.params.role) as StaffRole;
    if (role === 'super_admin' || role === 'owner') {
      return res.status(400).json({ error: { code: 'LOCKED_ROLE', message: 'Super Admin and Owner always retain full system permissions.' } });
    }
    const schema = z.object({ permissions: z.array(z.string()) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid permissions array.' } });

    const validPerms = parsed.data.permissions.filter((p): p is Permission => ALL_PERMISSIONS.includes(p as Permission));
    db.prepare(`
      INSERT INTO role_permissions (role, permissions_json, updated_by, updated_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(role) DO UPDATE SET permissions_json = excluded.permissions_json, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP
    `).run(role, JSON.stringify(validPerms), req.staff!.email);
    setDynamicRolePermissions(role, validPerms);
    logAudit(req.staff, 'update_role_permissions', 'role_permissions', role, { permissions: validPerms });
    res.json({ role, permissions: validPerms });
  });

  // Keep reference clean if inquiry route calls dispatch elsewhere
  void dispatchInquiryEmails;
}
