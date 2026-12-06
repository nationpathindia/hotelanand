import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  BookingError,
  computePricingBreakdown,
  createBookingAtomic,
  getAvailableRoomIdsForType,
  getRoomGalleryUrls,
  mapRatePlanRow,
  mapRoomTypeRow,
  validateDates,
} from './bookingEngine.ts';
import { db } from './db.ts';
import { getEmailSystemStatus } from './emailService.ts';
import { deleteStoredAsset, storeImageBase64 } from './mediaStorage.ts';
import { emitStaffNotification } from './notificationsService.ts';
import { findMediaAssetReferences, insertImmutableFolioEntry } from './routesVisualCmsAndHms.ts';
import { hashPassword, hasPermission, type Permission } from './security.ts';
import {
  mapYieldGuardrailRow,
  mapYieldRuleRow,
  mapYieldSnapshotRow,
  runDynamicYieldSweep,
  simulateDynamicPricing,
} from './yieldEngine.ts';
import type { MediaAssetCategory, StaffRole } from '../src/types/hospitality.ts';

export const ALL_MEDIA_CATEGORIES: MediaAssetCategory[] = [
  'A. Hotel exterior',
  'B. Main entrance',
  'C. Reception and lobby',
  'D. Pashupati Suite',
  'E. Kutumba Family Room',
  'F. Namah AC Deluxe',
  'G. OM Non-AC Room',
  'H. Ashram Dormitory',
  'I. Bathrooms',
  'J. Restaurant and dining',
  'K. Food photography',
  'L. Spa',
  'M. Yoga',
  'N. Banquet',
  'O. Boardroom',
  'P. Meeting facilities',
  'Q. Rooftop and views',
  'R. Corridors and common areas',
  'S. Spiritual and local experiences',
  'T. Other hotel facilities',
];

function syncRoomTypeImagesFromMedia(roomTypeId: string) {
  const urls = getRoomGalleryUrls(roomTypeId, '[]');
  if (urls.length > 0) {
    db.prepare(`UPDATE room_types SET images_json = ? WHERE id = ?`).run(JSON.stringify(urls), roomTypeId);
  }
}

export interface AuthHelpers {
  getStaffFromRequest: (req: Request) => { id: number; full_name: string; email: string; role: StaffRole } | null;
  requireAuth: (req: Request, res: Response, next: NextFunction) => unknown;
  requirePermission: (perm: Permission) => (req: Request, res: Response, next: NextFunction) => unknown;
  logAudit: (staff: { id: number; full_name: string; email: string; role: StaffRole } | undefined, action: string, entityType: string, entityId: string | number, details?: Record<string, unknown>) => void;
  rateLimit: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => unknown;
}

export function registerExtendedRoutes(app: Express, helpers: AuthHelpers) {
  const { getStaffFromRequest, requireAuth, requirePermission, logAudit, rateLimit } = helpers;

  // ==========================================
  // EXTENDED PUBLIC ROUTES
  // ==========================================
  app.get('/api/v1/pages', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM cms_pages ORDER BY slug ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((p) => ({
        slug: String(p.slug),
        title: JSON.parse(String(p.title_json || '{}')),
        seo_title: JSON.parse(String(p.seo_title_json || '{}')),
        seo_description: JSON.parse(String(p.seo_description_json || '{}')),
        status: String(p.status),
        requires_confirmation: Boolean(p.requires_confirmation),
        updated_at: String(p.updated_at),
      })),
    });
  });

  app.get('/api/v1/announcements', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const rows = db.prepare(`
      SELECT * FROM announcements
      WHERE active = 1
        AND (starts_at IS NULL OR starts_at = '' OR starts_at <= ?)
        AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)
      ORDER BY id DESC
    `).all(today, today) as Record<string, unknown>[];
    res.json({
      data: rows.map((a) => ({
        id: Number(a.id),
        title: JSON.parse(String(a.title_json || '{}')),
        body: JSON.parse(String(a.body_json || '{}')),
        cta_route: String(a.cta_route || 'offers'),
        active: Boolean(a.active),
        starts_at: a.starts_at ? String(a.starts_at) : null,
        ends_at: a.ends_at ? String(a.ends_at) : null,
      })),
    });
  });

  app.post('/api/v1/newsletter', rateLimit(15, 60_000), (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      lang: z.enum(['en', 'ne', 'hi']).default('en'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid email address required.' } });
    }
    const email = parsed.data.email.trim().toLowerCase();
    db.prepare(`
      INSERT INTO newsletter_subscribers (email, lang) VALUES (?, ?)
      ON CONFLICT(email) DO UPDATE SET lang = excluded.lang
    `).run(email, parsed.data.lang);
    return res.status(201).json({ ok: true, email });
  });

  app.post('/api/v1/guests', rateLimit(20, 60_000), (req, res) => {
    const schema = z.object({
      full_name: z.string().min(2).max(120),
      email: z.string().email(),
      phone: z.string().min(6).max(32),
      country: z.string().min(2).max(80).default('Nepal'),
      preferences: z.string().max(400).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Valid guest details required.' } });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const existing = db.prepare(`SELECT id FROM guests WHERE LOWER(email) = ?`).get(email) as { id: number } | undefined;
    if (existing) {
      db.prepare(`UPDATE guests SET full_name = ?, phone = ?, country = ?, preferences = COALESCE(NULLIF(?, ''), preferences) WHERE id = ?`).run(
        parsed.data.full_name.trim(),
        parsed.data.phone.trim(),
        parsed.data.country.trim(),
        parsed.data.preferences.trim(),
        existing.id
      );
      return res.json({ data: db.prepare(`SELECT * FROM guests WHERE id = ?`).get(existing.id) });
    }
    const info = db.prepare(`INSERT INTO guests (full_name, email, phone, country, preferences) VALUES (?, ?, ?, ?, ?)`).run(
      parsed.data.full_name.trim(),
      email,
      parsed.data.phone.trim(),
      parsed.data.country.trim(),
      parsed.data.preferences.trim()
    );
    return res.status(201).json({ data: db.prepare(`SELECT * FROM guests WHERE id = ?`).get(info.lastInsertRowid) });
  });

  // ==========================================
  // CMS PAGES, VERSIONS, ROOM EDITOR & MEDIA LIBRARY
  // ==========================================
  app.get('/api/v1/admin/cms/pages', requireAuth, requirePermission('cms:write'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM cms_pages ORDER BY slug ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((p) => ({
        slug: String(p.slug),
        title: JSON.parse(String(p.title_json || '{}')),
        seo_title: JSON.parse(String(p.seo_title_json || '{}')),
        seo_description: JSON.parse(String(p.seo_description_json || '{}')),
        status: String(p.status),
        requires_confirmation: Boolean(p.requires_confirmation),
        updated_at: String(p.updated_at),
      })),
    });
  });

  app.patch('/api/v1/admin/cms/pages/:slug', requireAuth, requirePermission('cms:write'), (req, res) => {
    const slug = String(req.params.slug);
    const schema = z.object({
      title: z.record(z.string(), z.string()).optional(),
      seo_title: z.record(z.string(), z.string()).optional(),
      seo_description: z.record(z.string(), z.string()).optional(),
      status: z.enum(['draft', 'published']).optional(),
      requires_confirmation: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid page update.' } });

    const current = db.prepare(`SELECT * FROM cms_pages WHERE slug = ?`).get(slug) as Record<string, unknown> | undefined;
    if (!current) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Page not found.' } });

    const verRow = db.prepare(`SELECT COALESCE(MAX(version_number), 0) as v FROM cms_versions WHERE entity_type = 'page' AND entity_id = ?`).get(slug) as { v: number };
    db.prepare(`INSERT INTO cms_versions (entity_type, entity_id, version_number, snapshot_json, saved_by) VALUES ('page', ?, ?, ?, ?)`).run(
      slug,
      Number(verRow?.v || 0) + 1,
      JSON.stringify(current),
      req.staff!.email
    );

    db.prepare(`
      UPDATE cms_pages
      SET title_json = COALESCE(?, title_json),
          seo_title_json = COALESCE(?, seo_title_json),
          seo_description_json = COALESCE(?, seo_description_json),
          status = COALESCE(?, status),
          requires_confirmation = COALESCE(?, requires_confirmation),
          updated_at = CURRENT_TIMESTAMP
      WHERE slug = ?
    `).run(
      parsed.data.title ? JSON.stringify(parsed.data.title) : null,
      parsed.data.seo_title ? JSON.stringify(parsed.data.seo_title) : null,
      parsed.data.seo_description ? JSON.stringify(parsed.data.seo_description) : null,
      parsed.data.status ?? null,
      parsed.data.requires_confirmation !== undefined ? (parsed.data.requires_confirmation ? 1 : 0) : null,
      slug
    );
    logAudit(req.staff, 'update_cms_page', 'cms_page', slug);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/cms/sections/:id/duplicate', requireAuth, requirePermission('cms:write'), (req, res) => {
    const existing = db.prepare(`SELECT * FROM cms_sections WHERE id = ?`).get(String(req.params.id)) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Section not found.' } });

    const newId = `sec-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    db.prepare(`
      INSERT INTO cms_sections (id, page_slug, block_type, sort_order, visible, status, scheduled_at, content_json)
      VALUES (?, ?, ?, ?, ?, 'draft', NULL, ?)
    `).run(newId, existing.page_slug, existing.block_type, Number(existing.sort_order) + 1, existing.visible, existing.content_json);
    logAudit(req.staff, 'duplicate_cms_section', 'cms_section', newId);
    res.status(201).json({ id: newId });
  });

  app.get('/api/v1/admin/cms/versions/:entityId', requireAuth, requirePermission('cms:write'), (req, res) => {
    const rows = db.prepare(`SELECT *, saved_by as created_by FROM cms_versions WHERE entity_id = ? ORDER BY id DESC LIMIT 25`).all(String(req.params.entityId));
    res.json({ data: rows });
  });

  app.post('/api/v1/admin/cms/versions/:versionId/restore', requireAuth, requirePermission('cms:write'), (req, res) => {
    const version = db.prepare(`SELECT * FROM cms_versions WHERE id = ?`).get(Number(req.params.versionId)) as {
      entity_type: string;
      entity_id: string;
      snapshot_json: string;
    } | undefined;
    if (!version) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Version not found.' } });

    const snap = JSON.parse(version.snapshot_json) as Record<string, unknown>;
    if (version.entity_type === 'section') {
      db.prepare(`
        UPDATE cms_sections SET sort_order = ?, visible = ?, status = ?, scheduled_at = ?, content_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(snap.sort_order, snap.visible, snap.status, snap.scheduled_at ?? null, snap.content_json, version.entity_id);
    } else if (version.entity_type === 'page') {
      db.prepare(`
        UPDATE cms_pages SET title_json = ?, seo_title_json = ?, seo_description_json = ?, status = ?, requires_confirmation = ?, updated_at = CURRENT_TIMESTAMP
        WHERE slug = ?
      `).run(snap.title_json, snap.seo_title_json, snap.seo_description_json, snap.status, snap.requires_confirmation, version.entity_id);
    }
    logAudit(req.staff, 'restore_cms_version', version.entity_type, version.entity_id, { version_id: req.params.versionId });
    res.json({ ok: true });
  });

  // Announcements CRUD
  app.get('/api/v1/admin/announcements', requireAuth, requirePermission('cms:write'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM announcements ORDER BY id DESC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((a) => ({
        id: Number(a.id),
        title: JSON.parse(String(a.title_json || '{}')),
        body: JSON.parse(String(a.body_json || '{}')),
        cta_route: String(a.cta_route || 'offers'),
        active: Boolean(a.active),
        starts_at: a.starts_at ? String(a.starts_at) : null,
        ends_at: a.ends_at ? String(a.ends_at) : null,
      })),
    });
  });

  app.post('/api/v1/admin/announcements', requireAuth, requirePermission('cms:write'), (req, res) => {
    const schema = z.object({
      title: z.record(z.string(), z.string()),
      body: z.record(z.string(), z.string()),
      cta_route: z.string().max(60).default('offers'),
      active: z.boolean().default(true),
      starts_at: z.string().nullable().optional(),
      ends_at: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid announcement.' } });

    const info = db.prepare(`
      INSERT INTO announcements (title_json, body_json, cta_route, active, starts_at, ends_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      JSON.stringify(parsed.data.title),
      JSON.stringify(parsed.data.body),
      parsed.data.cta_route,
      parsed.data.active ? 1 : 0,
      parsed.data.starts_at || null,
      parsed.data.ends_at || null
    );
    res.status(201).json({ id: info.lastInsertRowid });
  });

  app.patch('/api/v1/admin/announcements/:id', requireAuth, requirePermission('cms:write'), (req, res) => {
    const id = Number(req.params.id);
    const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : null;
    db.prepare(`UPDATE announcements SET active = COALESCE(?, active) WHERE id = ?`).run(active, id);
    res.json({ ok: true });
  });

  app.delete('/api/v1/admin/announcements/:id', requireAuth, requirePermission('cms:write'), (req, res) => {
    db.prepare(`DELETE FROM announcements WHERE id = ?`).run(Number(req.params.id));
    res.json({ ok: true });
  });

  // Full Room Type Specs & Multilingual CMS Editor + Price History logging
  app.patch('/api/v1/admin/room-types/:id/full', requireAuth, requirePermission('cms:write'), (req, res) => {
    const id = String(req.params.id);
    const existing = db.prepare(`SELECT * FROM room_types WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Room type not found.' } });

    const schema = z.object({
      name: z.record(z.string(), z.string()).optional(),
      subtitle: z.record(z.string(), z.string()).optional(),
      description: z.record(z.string(), z.string()).optional(),
      base_rate_npr: z.number().min(100).optional(),
      extra_adult_npr: z.number().min(0).optional(),
      extra_child_npr: z.number().min(0).optional(),
      max_adults: z.number().int().min(1).optional(),
      max_children: z.number().int().min(0).optional(),
      max_occupancy: z.number().int().min(1).optional(),
      bed_configuration: z.string().max(240).optional(),
      area_sqm: z.number().min(0).optional(),
      area_verified: z.boolean().optional(),
      rate_verified: z.boolean().optional(),
      has_ac: z.boolean().optional(),
      bathroom_features: z.string().max(300).optional(),
      seating_area: z.string().max(300).optional(),
      entertainment: z.string().max(300).optional(),
      confirmation_notes: z.string().max(500).optional(),
      amenities: z.array(z.string()).optional(),
      requires_confirmation: z.boolean().optional(),
      reason: z.string().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid room type update.' } });
    const d = parsed.data;

    if (d.base_rate_npr !== undefined && d.base_rate_npr !== Number(existing.base_rate_npr)) {
      db.prepare(`
        INSERT INTO rate_history (room_type_id, previous_rate_npr, new_rate_npr, reason, changed_by)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, Number(existing.base_rate_npr), d.base_rate_npr, d.reason || 'CMS / Revenue rate update', req.staff!.email);
    }

    db.prepare(`
      UPDATE room_types SET
        name_json = COALESCE(?, name_json),
        subtitle_json = COALESCE(?, subtitle_json),
        description_json = COALESCE(?, description_json),
        base_rate_npr = COALESCE(?, base_rate_npr),
        extra_adult_npr = COALESCE(?, extra_adult_npr),
        extra_child_npr = COALESCE(?, extra_child_npr),
        max_adults = COALESCE(?, max_adults),
        max_children = COALESCE(?, max_children),
        max_occupancy = COALESCE(?, max_occupancy),
        bed_configuration = COALESCE(?, bed_configuration),
        area_sqm = COALESCE(?, area_sqm),
        area_verified = COALESCE(?, area_verified),
        rate_verified = COALESCE(?, rate_verified),
        has_ac = COALESCE(?, has_ac),
        bathroom_features = COALESCE(?, bathroom_features),
        seating_area = COALESCE(?, seating_area),
        entertainment = COALESCE(?, entertainment),
        confirmation_notes = COALESCE(?, confirmation_notes),
        amenities_json = COALESCE(?, amenities_json),
        requires_confirmation = COALESCE(?, requires_confirmation)
      WHERE id = ?
    `).run(
      d.name ? JSON.stringify(d.name) : null,
      d.subtitle ? JSON.stringify(d.subtitle) : null,
      d.description ? JSON.stringify(d.description) : null,
      d.base_rate_npr ?? null,
      d.extra_adult_npr ?? null,
      d.extra_child_npr ?? null,
      d.max_adults ?? null,
      d.max_children ?? null,
      d.max_occupancy ?? null,
      d.bed_configuration ?? null,
      d.area_sqm ?? null,
      d.area_verified !== undefined ? (d.area_verified ? 1 : 0) : null,
      d.rate_verified !== undefined ? (d.rate_verified ? 1 : 0) : null,
      d.has_ac !== undefined ? (d.has_ac ? 1 : 0) : null,
      d.bathroom_features ?? null,
      d.seating_area ?? null,
      d.entertainment ?? null,
      d.confirmation_notes ?? null,
      d.amenities ? JSON.stringify(d.amenities) : null,
      d.requires_confirmation !== undefined ? (d.requires_confirmation ? 1 : 0) : null,
      id
    );

    logAudit(req.staff, 'update_room_type_full', 'room_type', id);
    res.json({ data: mapRoomTypeRow(db.prepare(`SELECT * FROM room_types WHERE id = ?`).get(id) as Record<string, unknown>) });
  });

  // Media Library Full CRUD & Missing Asset Report
  app.get('/api/v1/admin/media', requireAuth, requirePermission('cms:write'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM media_library ORDER BY category ASC, sort_order ASC, id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((m) => ({
        ...m,
        is_featured: Boolean(m.is_featured),
      })),
    });
  });

  app.get('/api/v1/admin/media/missing-report', requireAuth, requirePermission('cms:write'), (_req, res) => {
    const counts = db.prepare(`
      SELECT category,
             COUNT(*) as total_count,
             SUM(CASE WHEN source = 'official_website' THEN 1 ELSE 0 END) as official_count,
             SUM(CASE WHEN source = 'owner_uploaded' THEN 1 ELSE 0 END) as owner_uploaded_count,
             SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END) as approved_count
      FROM media_library
      WHERE approval_status != 'rejected'
      GROUP BY category
    `).all() as { category: string; total_count: number; official_count: number; owner_uploaded_count: number; approved_count: number }[];

    const map = new Map(counts.map((c) => [c.category, c]));
    const report = ALL_MEDIA_CATEGORIES.map((category) => {
      const c = map.get(category);
      const total = c?.total_count || 0;
      return {
        category,
        total_count: total,
        official_count: c?.official_count || 0,
        owner_uploaded_count: c?.owner_uploaded_count || 0,
        approved_count: c?.approved_count || 0,
        missing: total === 0,
        status: total === 0 ? 'Missing — Owner Upload Needed' : c?.approved_count === total ? 'Approved' : 'Official — Pending Owner Review',
      };
    });
    res.json({ categories: report });
  });

  app.post('/api/v1/admin/media/upload', requireAuth, requirePermission('cms:write'), async (req, res) => {
    const itemSchema = z.object({
      filename: z.string().min(1).max(160),
      base64_data: z.string().min(20),
      title: z.string().min(2).max(160),
      category: z.string().min(2).max(80),
      alt_text: z.string().max(240).default(''),
      caption: z.string().max(300).default(''),
      room_type_id: z.string().nullable().optional(),
      is_featured: z.boolean().default(false),
    });
    const schema = z.object({
      files: z.array(itemSchema).min(1).max(15),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid media upload batch.' } });
    }

    const inserted: unknown[] = [];
    const affectedRooms = new Set<string>();
    try {
      for (const f of parsed.data.files) {
        const saved = await storeImageBase64(f.base64_data, f.filename, { folder: 'media', isPrivate: false });
        const code = `OWN-${Date.now().toString().slice(-4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        if (f.is_featured && f.room_type_id) {
          db.prepare(`UPDATE media_library SET is_featured = 0 WHERE room_type_id = ?`).run(f.room_type_id);
        }
        const info = db.prepare(`
          INSERT INTO media_library (
            asset_code, original_filename, title, category, url, alt_text, caption,
            room_type_id, source, verification_status, approval_status, is_featured, sort_order,
            width, height, file_size
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'owner_uploaded', 'owner_uploaded', 'approved', ?, 1, ?, ?, ?)
        `).run(
          code,
          f.filename,
          f.title,
          f.category,
          saved.url,
          f.alt_text || f.title,
          f.caption,
          f.room_type_id || null,
          f.is_featured ? 1 : 0,
          saved.width,
          saved.height,
          saved.fileSize
        );
        inserted.push(db.prepare(`SELECT * FROM media_library WHERE id = ?`).get(info.lastInsertRowid));
        if (f.room_type_id) affectedRooms.add(f.room_type_id);
      }
      for (const rtId of affectedRooms) {
        syncRoomTypeImagesFromMedia(rtId);
      }
      logAudit(req.staff, 'upload_media_batch', 'media_library', inserted.length, { categories: parsed.data.files.map((x) => x.category) });
      return res.status(201).json({ data: inserted });
    } catch (err) {
      return res.status(400).json({ error: { code: 'UPLOAD_FAILED', message: err instanceof Error ? err.message : 'Upload failed.' } });
    }
  });

  app.patch('/api/v1/admin/media/:id', requireAuth, requirePermission('cms:write'), async (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM media_library WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Media asset not found.' } });

    const schema = z.object({
      title: z.string().min(2).max(160).optional(),
      category: z.string().min(2).max(80).optional(),
      alt_text: z.string().max(240).optional(),
      caption: z.string().max(300).optional(),
      room_type_id: z.string().nullable().optional(),
      approval_status: z.enum(['approved', 'pending_owner_review', 'rejected']).optional(),
      is_featured: z.boolean().optional(),
      sort_order: z.number().int().optional(),
      replacement_base64: z.string().optional(),
      replacement_filename: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid media update.' } });
    const d = parsed.data;

    let nextUrl = String(existing.url);
    let nextOrig = String(existing.original_filename || '');
    let nextSource = String(existing.source);
    let nextWidth = Number(existing.width || 0);
    let nextHeight = Number(existing.height || 0);
    let nextSize = Number(existing.file_size || 0);
    if (d.replacement_base64) {
      try {
        const saved = await storeImageBase64(d.replacement_base64, d.replacement_filename || 'replaced-image.jpg', {
          folder: 'media',
          isPrivate: false,
        });
        nextUrl = saved.url;
        nextOrig = d.replacement_filename || saved.filename;
        nextSource = 'owner_uploaded';
        nextWidth = saved.width;
        nextHeight = saved.height;
        nextSize = saved.fileSize;
      } catch (err) {
        return res.status(400).json({ error: { code: 'UPLOAD_FAILED', message: err instanceof Error ? err.message : 'Replacement upload failed.' } });
      }
    }

    const targetRoomId = d.room_type_id !== undefined ? d.room_type_id : (existing.room_type_id ? String(existing.room_type_id) : null);
    if (d.is_featured && targetRoomId) {
      db.prepare(`UPDATE media_library SET is_featured = 0 WHERE room_type_id = ?`).run(targetRoomId);
    }

    db.prepare(`
      UPDATE media_library SET
        title = COALESCE(?, title),
        category = COALESCE(?, category),
        alt_text = COALESCE(?, alt_text),
        caption = COALESCE(?, caption),
        room_type_id = ?,
        approval_status = COALESCE(?, approval_status),
        is_featured = COALESCE(?, is_featured),
        sort_order = COALESCE(?, sort_order),
        url = ?,
        original_filename = ?,
        source = ?,
        width = ?,
        height = ?,
        file_size = ?
      WHERE id = ?
    `).run(
      d.title ?? null,
      d.category ?? null,
      d.alt_text ?? null,
      d.caption ?? null,
      targetRoomId,
      d.approval_status ?? null,
      d.is_featured !== undefined ? (d.is_featured ? 1 : 0) : null,
      d.sort_order ?? null,
      nextUrl,
      nextOrig,
      nextSource,
      nextWidth,
      nextHeight,
      nextSize,
      id
    );

    if (existing.room_type_id) syncRoomTypeImagesFromMedia(String(existing.room_type_id));
    if (targetRoomId) syncRoomTypeImagesFromMedia(targetRoomId);

    logAudit(req.staff, 'update_media_asset', 'media_library', id);
    res.json({ data: db.prepare(`SELECT * FROM media_library WHERE id = ?`).get(id) });
  });

  app.delete('/api/v1/admin/media/:id', requireAuth, requirePermission('cms:write'), async (req, res) => {
    const id = Number(req.params.id);
    const force = req.query.force === 'true';
    const existing = db.prepare(`SELECT * FROM media_library WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Media asset not found.' } });

    const url = String(existing.url || '');
    const refs = findMediaAssetReferences(url);
    if (refs.length > 0 && !force) {
      return res.status(409).json({
        error: {
          code: 'ASSET_IN_USE',
          message: `Cannot delete media asset: currently referenced by ${refs.map((r) => r.label).join('; ')}. Pass ?force=true to force remove.`,
          references: refs,
        },
      });
    }

    await deleteStoredAsset(url);
    db.prepare(`DELETE FROM media_library WHERE id = ?`).run(id);
    if (existing.room_type_id) syncRoomTypeImagesFromMedia(String(existing.room_type_id));
    logAudit(req.staff, 'delete_media_asset', 'media_library', id, { forced: force });
    res.json({ ok: true });
  });

  // ==========================================
  // EXTENDED RESERVATIONS, CALENDAR, RATES & PROMOS
  // ==========================================
  app.get('/api/v1/admin/reservations/calendar', requireAuth, requirePermission('hms:read'), (req, res) => {
    const from = String(req.query.from || new Date().toISOString().slice(0, 10));
    const to = String(req.query.to || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
    const rooms = db.prepare(`
      SELECT r.id, r.room_number, r.room_type_id, r.floor, r.status, r.is_blocked, rt.code as room_type_code
      FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id
      ORDER BY r.room_number ASC
    `).all();
    const reservations = db.prepare(`
      SELECT res.id, res.reference, res.assigned_room_id, res.room_type_id, res.check_in, res.check_out, res.status,
             res.nights, res.total_npr, g.full_name as guest_name
      FROM reservations res
      JOIN guests g ON g.id = res.guest_id
      WHERE res.status NOT IN ('cancelled', 'no_show')
        AND res.check_in < ? AND res.check_out > ?
      ORDER BY res.check_in ASC
    `).all(to, from);
    res.json({ from, to, rooms, reservations });
  });

  app.post('/api/v1/admin/reservations/:id/modify-stay', requireAuth, requirePermission('frontdesk:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      action: z.enum(['extend_stay', 'shorten_stay', 'early_check_in', 'late_check_out', 'adjust_rate', 'update_notes']),
      new_check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      fee_npr: z.number().min(0).optional(),
      custom_total_npr: z.number().min(0).optional(),
      internal_notes: z.string().max(1000).optional(),
      note: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid modification payload.' } });

    const row = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reservation not found.' } });

    try {
      const tx = db.transaction(() => {
        const act = parsed.data.action;
        if (act === 'update_notes') {
          db.prepare(`UPDATE reservations SET internal_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
            parsed.data.internal_notes || '', id
          );
        } else if (act === 'early_check_in' || act === 'late_check_out') {
          const fee = Number(parsed.data.fee_npr || 0);
          const nextExtras = Number(row.extras_npr) + fee;
          const nextTotal = Number(row.total_npr) + fee;
          const paid = Number(row.paid_npr);
          const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          const tag = `[${act === 'early_check_in' ? 'Early Check-In' : 'Late Check-Out'}${fee > 0 ? ` NPR ${fee}` : ''}]`;
          db.prepare(`
            UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?,
              internal_notes = TRIM(internal_notes || ' ' || ?), updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(nextExtras, nextTotal, payStatus, tag, id);
          if (fee > 0) {
            insertImmutableFolioEntry({
              reservationId: id,
              entryType: 'extra',
              description: act === 'early_check_in' ? 'Early check-in fee' : 'Late check-out fee',
              amountNpr: fee,
              recordedBy: req.staff!.email,
            });
          }
        } else if (act === 'adjust_rate' && parsed.data.custom_total_npr !== undefined) {
          const nextTotal = Math.round(parsed.data.custom_total_npr);
          const delta = nextTotal - Number(row.total_npr);
          const paid = Number(row.paid_npr);
          const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          db.prepare(`UPDATE reservations SET total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
            nextTotal, payStatus, id
          );
          if (delta !== 0) {
            insertImmutableFolioEntry({
              reservationId: id,
              entryType: 'adjustment',
              description: parsed.data.note || 'Manual stay rate adjustment',
              amountNpr: delta,
              recordedBy: req.staff!.email,
            });
          }
        } else if ((act === 'extend_stay' || act === 'shorten_stay') && parsed.data.new_check_out) {
          const checkIn = String(row.check_in);
          const newOut = parsed.data.new_check_out;
          const inMs = new Date(`${checkIn}T00:00:00Z`).getTime();
          const outMs = new Date(`${newOut}T00:00:00Z`).getTime();
          const nights = Math.round((outMs - inMs) / 86400000);
          if (nights <= 0 || nights > 60) {
            throw new BookingError('INVALID_DATES', 'Stay must be 1 to 60 nights.', 400);
          }
          const freeIds = getAvailableRoomIdsForType(String(row.room_type_id), checkIn, newOut, id);
          if (freeIds.length < Number(row.rooms_count)) {
            throw new BookingError('INSUFFICIENT_INVENTORY', 'Room category is unavailable for extended dates.', 409);
          }
          const rt = mapRoomTypeRow(db.prepare(`SELECT * FROM room_types WHERE id = ?`).get(row.room_type_id) as Record<string, unknown>);
          const rp = mapRatePlanRow(db.prepare(`SELECT * FROM rate_plans WHERE id = ?`).get(row.rate_plan_id) as Record<string, unknown>);
          const pricing = computePricingBreakdown({
            roomType: rt,
            ratePlan: rp,
            checkIn,
            nights,
            adults: Number(row.adults),
            children: Number(row.children),
            roomsCount: Number(row.rooms_count),
            promoCode: row.promo_code ? String(row.promo_code) : null,
          });
          const nextTotal = pricing.total_npr + Number(row.extras_npr);
          const delta = nextTotal - Number(row.total_npr);
          const paid = Number(row.paid_npr);
          const payStatus = paid >= nextTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          db.prepare(`
            UPDATE reservations
            SET check_out = ?, nights = ?, subtotal_npr = ?, discount_npr = ?, service_charge_npr = ?, tax_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(newOut, nights, pricing.subtotal_npr, pricing.discount_npr, pricing.service_charge_npr, pricing.tax_npr, nextTotal, payStatus, id);
          if (delta !== 0) {
            insertImmutableFolioEntry({
              reservationId: id,
              entryType: 'adjustment',
              description: `${act === 'extend_stay' ? 'Stay extended' : 'Stay shortened'} to ${newOut} (${nights} nights)`,
              amountNpr: delta,
              recordedBy: req.staff!.email,
            });
          }
        }

        db.prepare(`
          INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, act, String(row.status), String(row.status), parsed.data.note || act, req.staff!.email);
      });
      tx.immediate();
      logAudit(req.staff, `reservation_${parsed.data.action}`, 'reservation', id, parsed.data);
      return res.json({ data: db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(id) });
    } catch (err) {
      if (err instanceof BookingError) {
        return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
      }
      return res.status(400).json({ error: { code: 'MOD_FAILED', message: err instanceof Error ? err.message : 'Unable to update reservation' } });
    }
  });

  app.get('/api/v1/admin/rates/full', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const ratePlans = (db.prepare(`SELECT * FROM rate_plans ORDER BY id ASC`).all() as Record<string, unknown>[]).map(mapRatePlanRow);
    const overrides = db.prepare(`SELECT * FROM rate_overrides ORDER BY start_date ASC`).all();
    const promotions = (db.prepare(`SELECT * FROM promotions ORDER BY id DESC`).all() as Record<string, unknown>[]).map((p) => ({
      ...p,
      requires_confirmation: Boolean(p.requires_confirmation),
      active: Boolean(p.active),
    }));
    const history = db.prepare(`SELECT * FROM rate_history ORDER BY id DESC LIMIT 100`).all();
    res.json({ rate_plans: ratePlans, overrides, promotions, history });
  });

  app.post('/api/v1/admin/promotions', requireAuth, requirePermission('rates:write'), (req, res) => {
    const schema = z.object({
      code: z.string().min(3).max(32),
      title: z.string().min(3).max(160),
      discount_percent: z.number().min(1).max(90),
      valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      valid_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      min_nights: z.number().int().min(1).default(1),
      usage_limit: z.number().int().min(1).nullable().optional(),
      requires_confirmation: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid promotion.' } });
    try {
      const info = db.prepare(`
        INSERT INTO promotions (code, title, discount_percent, valid_from, valid_to, min_nights, usage_limit, requires_confirmation, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        parsed.data.code.trim().toUpperCase(),
        parsed.data.title.trim(),
        parsed.data.discount_percent,
        parsed.data.valid_from,
        parsed.data.valid_to,
        parsed.data.min_nights,
        parsed.data.usage_limit ?? null,
        parsed.data.requires_confirmation ? 1 : 0
      );
      logAudit(req.staff, 'create_promotion', 'promotion', parsed.data.code.toUpperCase());
      res.status(201).json({ id: info.lastInsertRowid });
    } catch {
      res.status(409).json({ error: { code: 'DUPLICATE_CODE', message: 'Promotion code already exists.' } });
    }
  });

  app.patch('/api/v1/admin/rate-plans/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
    const id = String(req.params.id);
    const existing = db.prepare(`SELECT * FROM rate_plans WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rate plan not found.' } });

    const schema = z.object({
      name_en: z.string().min(2).max(120).optional(),
      description_en: z.string().max(400).optional(),
      multiplier: z.number().min(0.2).max(5).optional(),
      flat_addon_npr: z.number().min(0).max(50000).optional(),
      includes_breakfast: z.boolean().optional(),
      refundable: z.boolean().optional(),
      min_stay: z.number().int().min(1).max(60).optional(),
      max_stay: z.number().int().min(1).max(365).optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid rate plan update.' } });
    }
    const d = parsed.data;
    const oldName = JSON.parse(String(existing.name_json || '{}')) as Record<string, string>;
    const oldDesc = JSON.parse(String(existing.description_json || '{}')) as Record<string, string>;
    const nextName = d.name_en ? { ...oldName, en: d.name_en } : oldName;
    const nextDesc = d.description_en !== undefined ? { ...oldDesc, en: d.description_en } : oldDesc;

    db.prepare(`
      UPDATE rate_plans SET
        name_json = ?,
        description_json = ?,
        multiplier = COALESCE(?, multiplier),
        flat_addon_npr = COALESCE(?, flat_addon_npr),
        includes_breakfast = COALESCE(?, includes_breakfast),
        refundable = COALESCE(?, refundable),
        min_stay = COALESCE(?, min_stay),
        max_stay = COALESCE(?, max_stay),
        active = COALESCE(?, active)
      WHERE id = ?
    `).run(
      JSON.stringify(nextName),
      JSON.stringify(nextDesc),
      d.multiplier ?? null,
      d.flat_addon_npr ?? null,
      d.includes_breakfast !== undefined ? (d.includes_breakfast ? 1 : 0) : null,
      d.refundable !== undefined ? (d.refundable ? 1 : 0) : null,
      d.min_stay ?? null,
      d.max_stay ?? null,
      d.active !== undefined ? (d.active ? 1 : 0) : null,
      id
    );
    logAudit(req.staff, 'update_rate_plan', 'rate_plan', id, d);
    res.json({ ok: true });
  });

  app.patch('/api/v1/admin/promotions/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      title: z.string().min(2).max(160).optional(),
      discount_percent: z.number().min(1).max(90).optional(),
      min_nights: z.number().int().min(1).max(60).optional(),
      valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      valid_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      usage_limit: z.number().int().min(1).nullable().optional(),
      active: z.boolean().optional(),
      requires_confirmation: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid promotion update.' } });
    const d = parsed.data;
    db.prepare(`
      UPDATE promotions SET
        title = COALESCE(?, title),
        discount_percent = COALESCE(?, discount_percent),
        min_nights = COALESCE(?, min_nights),
        valid_from = COALESCE(?, valid_from),
        valid_to = COALESCE(?, valid_to),
        usage_limit = CASE WHEN ? THEN ? ELSE usage_limit END,
        active = COALESCE(?, active),
        requires_confirmation = COALESCE(?, requires_confirmation)
      WHERE id = ?
    `).run(
      d.title ?? null,
      d.discount_percent ?? null,
      d.min_nights ?? null,
      d.valid_from ?? null,
      d.valid_to ?? null,
      d.usage_limit !== undefined ? 1 : 0,
      d.usage_limit ?? null,
      d.active !== undefined ? (d.active ? 1 : 0) : null,
      d.requires_confirmation !== undefined ? (d.requires_confirmation ? 1 : 0) : null,
      id
    );
    logAudit(req.staff, 'update_promotion', 'promotion', id, d);
    res.json({ ok: true });
  });

  app.delete('/api/v1/admin/promotions/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
    db.prepare(`DELETE FROM promotions WHERE id = ?`).run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ==========================================
  // DYNAMIC YIELD & RATE FLUCTUATION ENGINE
  // ==========================================
  app.get('/api/v1/admin/yield', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rules = (db.prepare(`SELECT * FROM yield_rules ORDER BY priority DESC, id ASC`).all() as Record<string, unknown>[]).map(mapYieldRuleRow);
    const guardrails = (
      db.prepare(`
        SELECT g.*, rt.base_rate_npr, rt.name_json
        FROM yield_guardrails g
        JOIN room_types rt ON rt.id = g.room_type_id
        ORDER BY rt.sort_order ASC
      `).all() as Record<string, unknown>[]
    ).map((r) => {
      let roomName = String(r.room_type_id);
      try {
        roomName = (JSON.parse(String(r.name_json || '{}')) as Record<string, string>).en || roomName;
      } catch {
        // keep id
      }
      return mapYieldGuardrailRow({ ...r, room_type_name: roomName });
    });

    const snapshots = (
      db.prepare(`
        SELECT s.*, rt.name_json
        FROM yield_rate_snapshots s
        JOIN room_types rt ON rt.id = s.room_type_id
        ORDER BY s.id DESC LIMIT 60
      `).all() as Record<string, unknown>[]
    ).map((r) => {
      let roomName = String(r.room_type_id);
      try {
        roomName = (JSON.parse(String(r.name_json || '{}')) as Record<string, string>).en || roomName;
      } catch {
        // keep id
      }
      return mapYieldSnapshotRow({ ...r, room_type_name: roomName });
    });

    const automationRule = db.prepare(`SELECT * FROM automation_rules WHERE rule_key = 'dynamic_yield_pricing'`).get() as Record<string, unknown> | undefined;
    res.json({
      rules,
      guardrails,
      snapshots,
      automation_rule: automationRule
        ? {
            rule_key: String(automationRule.rule_key),
            enabled: Boolean(automationRule.enabled),
            schedule_minutes: Number(automationRule.schedule_minutes || 60),
            last_run_at: automationRule.last_run_at || null,
            last_status: String(automationRule.last_status || 'never'),
            last_summary: String(automationRule.last_summary || ''),
          }
        : null,
    });
  });

  app.post('/api/v1/admin/yield/rules', requireAuth, requirePermission('rates:write'), (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(160),
      rule_type: z.enum(['occupancy', 'weekend', 'festival', 'lead_time', 'length_of_stay']),
      room_type_id: z.string().nullable().optional(),
      adjustment_type: z.enum(['percent', 'flat_npr']).default('percent'),
      adjustment_value: z.number().min(-80).max(50000),
      min_occupancy_pct: z.number().int().min(0).max(100).nullable().optional(),
      max_occupancy_pct: z.number().int().min(0).max(100).nullable().optional(),
      min_lead_days: z.number().int().min(0).max(730).nullable().optional(),
      max_lead_days: z.number().int().min(0).max(730).nullable().optional(),
      min_nights: z.number().int().min(1).max(60).nullable().optional(),
      days_of_week: z.string().max(40).default(''),
      start_date: z.string().max(10).default(''),
      end_date: z.string().max(10).default(''),
      stack_mode: z.enum(['stack', 'highest_priority', 'exclusive']).default('stack'),
      priority: z.number().int().min(1).max(100).default(25),
      requires_approval: z.boolean().default(false),
      badge_text: z.string().max(60).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid yield rule payload.' } });
    }
    const d = parsed.data;
    const info = db.prepare(`
      INSERT INTO yield_rules (
        name, rule_type, room_type_id, adjustment_type, adjustment_value,
        min_occupancy_pct, max_occupancy_pct, min_lead_days, max_lead_days,
        min_nights, days_of_week, start_date, end_date, stack_mode, priority,
        requires_approval, active, badge_text, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      d.name.trim(),
      d.rule_type,
      d.room_type_id || null,
      d.adjustment_type,
      d.adjustment_value,
      d.min_occupancy_pct ?? null,
      d.max_occupancy_pct ?? null,
      d.min_lead_days ?? null,
      d.max_lead_days ?? null,
      d.min_nights ?? null,
      d.days_of_week.trim(),
      d.start_date.trim(),
      d.end_date.trim(),
      d.stack_mode,
      d.priority,
      d.requires_approval ? 1 : 0,
      d.badge_text.trim(),
      req.staff!.email
    );
    logAudit(req.staff, 'create_yield_rule', 'yield_rule', Number(info.lastInsertRowid), d);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/v1/admin/yield/rules/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(160).optional(),
      adjustment_value: z.number().min(-80).max(50000).optional(),
      adjustment_type: z.enum(['percent', 'flat_npr']).optional(),
      min_occupancy_pct: z.number().int().min(0).max(100).nullable().optional(),
      max_occupancy_pct: z.number().int().min(0).max(100).nullable().optional(),
      min_lead_days: z.number().int().min(0).max(730).nullable().optional(),
      max_lead_days: z.number().int().min(0).max(730).nullable().optional(),
      min_nights: z.number().int().min(1).max(60).nullable().optional(),
      days_of_week: z.string().max(40).optional(),
      start_date: z.string().max(10).optional(),
      end_date: z.string().max(10).optional(),
      priority: z.number().int().min(1).max(100).optional(),
      requires_approval: z.boolean().optional(),
      active: z.boolean().optional(),
      badge_text: z.string().max(60).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid yield rule update.' } });
    const d = parsed.data;
    db.prepare(`
      UPDATE yield_rules SET
        name = COALESCE(?, name),
        adjustment_type = COALESCE(?, adjustment_type),
        adjustment_value = COALESCE(?, adjustment_value),
        min_occupancy_pct = CASE WHEN ? THEN ? ELSE min_occupancy_pct END,
        max_occupancy_pct = CASE WHEN ? THEN ? ELSE max_occupancy_pct END,
        min_lead_days = CASE WHEN ? THEN ? ELSE min_lead_days END,
        max_lead_days = CASE WHEN ? THEN ? ELSE max_lead_days END,
        min_nights = CASE WHEN ? THEN ? ELSE min_nights END,
        days_of_week = COALESCE(?, days_of_week),
        start_date = COALESCE(?, start_date),
        end_date = COALESCE(?, end_date),
        priority = COALESCE(?, priority),
        requires_approval = COALESCE(?, requires_approval),
        active = COALESCE(?, active),
        badge_text = COALESCE(?, badge_text),
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      d.name ?? null,
      d.adjustment_type ?? null,
      d.adjustment_value ?? null,
      d.min_occupancy_pct !== undefined ? 1 : 0,
      d.min_occupancy_pct ?? null,
      d.max_occupancy_pct !== undefined ? 1 : 0,
      d.max_occupancy_pct ?? null,
      d.min_lead_days !== undefined ? 1 : 0,
      d.min_lead_days ?? null,
      d.max_lead_days !== undefined ? 1 : 0,
      d.max_lead_days ?? null,
      d.min_nights !== undefined ? 1 : 0,
      d.min_nights ?? null,
      d.days_of_week ?? null,
      d.start_date ?? null,
      d.end_date ?? null,
      d.priority ?? null,
      d.requires_approval !== undefined ? (d.requires_approval ? 1 : 0) : null,
      d.active !== undefined ? (d.active ? 1 : 0) : null,
      d.badge_text ?? null,
      req.staff!.email,
      id
    );
    logAudit(req.staff, 'update_yield_rule', 'yield_rule', id, d);
    res.json({ ok: true });
  });

  app.delete('/api/v1/admin/yield/rules/:id', requireAuth, requirePermission('rates:write'), (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM yield_rules WHERE id = ?`).run(id);
    logAudit(req.staff, 'delete_yield_rule', 'yield_rule', id);
    res.json({ ok: true });
  });

  app.patch('/api/v1/admin/yield/guardrails/:roomTypeId', requireAuth, requirePermission('rates:write'), (req, res) => {
    const roomTypeId = String(req.params.roomTypeId);
    const schema = z.object({
      dynamic_pricing_enabled: z.boolean().optional(),
      min_rate_npr: z.number().min(300).max(500000).optional(),
      max_rate_npr: z.number().min(300).max(500000).optional(),
      max_discount_percent: z.number().min(0).max(75).optional(),
      max_surge_percent: z.number().min(0).max(150).optional(),
      auto_apply_threshold_percent: z.number().min(0).max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid guardrail payload.' } });
    const d = parsed.data;
    db.prepare(`
      UPDATE yield_guardrails SET
        dynamic_pricing_enabled = COALESCE(?, dynamic_pricing_enabled),
        min_rate_npr = COALESCE(?, min_rate_npr),
        max_rate_npr = COALESCE(?, max_rate_npr),
        max_discount_percent = COALESCE(?, max_discount_percent),
        max_surge_percent = COALESCE(?, max_surge_percent),
        auto_apply_threshold_percent = COALESCE(?, auto_apply_threshold_percent),
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE room_type_id = ?
    `).run(
      d.dynamic_pricing_enabled !== undefined ? (d.dynamic_pricing_enabled ? 1 : 0) : null,
      d.min_rate_npr ?? null,
      d.max_rate_npr ?? null,
      d.max_discount_percent ?? null,
      d.max_surge_percent ?? null,
      d.auto_apply_threshold_percent ?? null,
      req.staff!.email,
      roomTypeId
    );
    logAudit(req.staff, 'update_yield_guardrail', 'yield_guardrail', roomTypeId, d);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/yield/simulate', requireAuth, requirePermission('hms:read'), (req, res) => {
    const schema = z.object({
      room_type_id: z.string().min(1),
      check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      nights: z.number().int().min(1).max(30).default(3),
      simulated_occupancy_pct: z.number().min(0).max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid simulation parameters.' } });
    const sim = simulateDynamicPricing({
      roomTypeId: parsed.data.room_type_id,
      checkIn: parsed.data.check_in,
      nights: parsed.data.nights,
      simulatedOccupancyPct: parsed.data.simulated_occupancy_pct,
    });
    if (!sim) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Room type not found.' } });
    res.json({ data: sim });
  });

  app.post('/api/v1/admin/yield/sweep', requireAuth, requirePermission('rates:write'), (req, res) => {
    const lookaheadDays = Math.max(1, Math.min(30, Number(req.body?.lookahead_days || 14)));
    const out = runDynamicYieldSweep({ lookaheadDays, executedBy: req.staff!.email });
    logAudit(req.staff, 'run_yield_sweep', 'yield_engine', lookaheadDays, out);
    res.json({ data: out });
  });

  app.post('/api/v1/admin/yield/snapshots/:id/decision', requireAuth, requirePermission('rates:write'), (req, res) => {
    const id = Number(req.params.id);
    const decision = req.body?.decision === 'reject' ? 'rejected' : 'approved';
    const snap = db.prepare(`SELECT * FROM yield_rate_snapshots WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!snap) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Yield snapshot not found.' } });

    const tx = db.transaction(() => {
      db.prepare(`UPDATE yield_rate_snapshots SET status = ?, acted_by = ? WHERE id = ?`).run(decision, req.staff!.email, id);
      if (decision === 'approved') {
        db.prepare(`
          INSERT INTO rate_overrides (room_type_id, start_date, end_date, override_rate_npr, label, is_weekend_only, created_by)
          VALUES (?, ?, ?, ?, ?, 0, ?)
        `).run(
          String(snap.room_type_id),
          String(snap.target_date),
          String(snap.target_date),
          Number(snap.computed_rate_npr),
          `Yield Approved (${snap.occupancy_percent}% Occ)`,
          req.staff!.email
        );
        db.prepare(`
          INSERT INTO rate_history (room_type_id, previous_rate_npr, new_rate_npr, changed_by, reason)
          VALUES (?, ?, ?, ?, ?)
        `).run(
          String(snap.room_type_id),
          Number(snap.base_rate_npr),
          Number(snap.computed_rate_npr),
          req.staff!.email,
          `Approved Dynamic Yield for ${snap.target_date}`
        );
      }
    });
    tx.immediate();
    logAudit(req.staff, `yield_snapshot_${decision}`, 'yield_snapshot', id);
    res.json({ ok: true, status: decision });
  });

  // ==========================================
  // HOUSEKEEPING LOST/FOUND, GUESTS, RESTAURANT ORDERS, INQUIRIES
  // ==========================================
  app.patch('/api/v1/admin/lost-and-found/:id', requireAuth, requirePermission('housekeeping:write'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['found', 'held', 'claimed', 'disposed']),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid status.' } });
    db.prepare(`UPDATE lost_and_found SET status = ?, notes = COALESCE(?, notes) WHERE id = ?`).run(
      parsed.data.status, parsed.data.notes ?? null, id
    );
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/guests', requireAuth, requirePermission('guests:write'), (req, res) => {
    const schema = z.object({
      full_name: z.string().min(2).max(120),
      email: z.string().email(),
      phone: z.string().min(5).max(32),
      country: z.string().min(2).max(80).default('Nepal'),
      vip_status: z.enum(['standard', 'vip', 'returning', 'corporate']).default('standard'),
      preferences: z.string().max(500).default(''),
      notes: z.string().max(800).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid guest payload.' } });
    try {
      const info = db.prepare(`
        INSERT INTO guests (full_name, email, phone, country, vip_status, preferences, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        parsed.data.full_name.trim(),
        parsed.data.email.trim().toLowerCase(),
        parsed.data.phone.trim(),
        parsed.data.country.trim(),
        parsed.data.vip_status,
        parsed.data.preferences.trim(),
        parsed.data.notes.trim()
      );
      res.status(201).json({ data: db.prepare(`SELECT * FROM guests WHERE id = ?`).get(info.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: { code: 'DUPLICATE_EMAIL', message: 'Guest email already exists.' } });
    }
  });

  // Restaurant Orders & Room Charge Integration
  app.get('/api/v1/admin/restaurant/orders', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM restaurant_orders ORDER BY id DESC LIMIT 100`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((o) => ({
        ...o,
        charge_to_room: Boolean(o.charge_to_room),
      })),
    });
  });

  app.post('/api/v1/admin/restaurant/orders', requireAuth, requirePermission('hms:read'), (req, res) => {
    const canOrder = hasPermission(req.staff!.role, 'restaurant:order') || hasPermission(req.staff!.role, 'restaurant:write');
    if (!canOrder) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' cannot create restaurant orders.` } });
    }
    const schema = z.object({
      reservation_id: z.number().int().nullable().optional(),
      room_number: z.string().max(30).default('Dine-In'),
      table_number: z.string().max(20).optional().default(''),
      order_type: z.enum(['dine_in', 'room_service', 'takeaway', 'local_delivery']).default('dine_in'),
      guest_name: z.string().min(1).max(120),
      items: z.array(z.object({
        menu_item_id: z.number().int().optional(),
        name: z.string(),
        qty: z.number().int().min(1),
        price_npr: z.number().min(0),
        note: z.string().max(160).optional(),
        no_onion_garlic: z.boolean().optional(),
      })).min(1),
      kitchen_notes: z.string().max(300).optional().default(''),
      delivery_location: z.string().max(240).optional().default(''),
      delivery_phone: z.string().max(40).optional().default(''),
      delivery_fee_npr: z.number().min(0).max(5000).optional().default(0),
      charge_to_room: z.boolean().default(false),
      settle_now: z.boolean().optional().default(false),
      payment_method: z.enum(['unpaid', 'cash', 'card', 'nepal_qr', 'room_folio']).optional(),
      payment_txn_ref: z.string().max(120).optional().default(''),
      apply_vat_13: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid restaurant order.' } });

    const subtotalNpr = Math.round(parsed.data.items.reduce((s, it) => s + it.qty * it.price_npr, 0));
    const vatNpr = parsed.data.apply_vat_13 ? Math.round(subtotalNpr * 0.13) : 0;
    const deliveryFeeNpr = parsed.data.order_type === 'local_delivery' ? Math.round(parsed.data.delivery_fee_npr || 0) : 0;
    const totalNpr = subtotalNpr + vatNpr + deliveryFeeNpr;
    const isRoomCharge = parsed.data.charge_to_room && Boolean(parsed.data.reservation_id);
    const isSettledNow = !isRoomCharge && Boolean(parsed.data.settle_now) && parsed.data.payment_method && parsed.data.payment_method !== 'unpaid';
    if ((isSettledNow || isRoomCharge) && !hasPermission(req.staff!.role, 'restaurant:write')) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' can open kitchen tabs/KOTs but cannot settle bills directly.` },
      });
    }
    const paymentStatus = isRoomCharge ? 'billed_to_room' : isSettledNow ? 'paid' : 'open';
    const paymentMethod = isRoomCharge ? 'room_folio' : isSettledNow ? (parsed.data.payment_method || 'cash') : 'unpaid';

    const tx = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO restaurant_orders (
          reservation_id, room_number, table_number, order_type, source, guest_name, items_json, kitchen_notes,
          subtotal_npr, tax_npr, delivery_fee_npr, delivery_location, delivery_phone, total_npr, charge_to_room,
          payment_status, payment_method, payment_txn_ref, status, delivery_status, created_by, settled_at
        ) VALUES (?, ?, ?, ?, 'pos', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', 'pending', ?, ?)
      `).run(
        parsed.data.reservation_id ?? null,
        parsed.data.room_number.trim(),
        parsed.data.table_number.trim(),
        parsed.data.order_type,
        parsed.data.guest_name.trim(),
        JSON.stringify(parsed.data.items),
        parsed.data.kitchen_notes.trim(),
        subtotalNpr,
        vatNpr,
        deliveryFeeNpr,
        parsed.data.delivery_location.trim(),
        parsed.data.delivery_phone.trim(),
        totalNpr,
        isRoomCharge ? 1 : 0,
        paymentStatus,
        paymentMethod,
        parsed.data.payment_txn_ref.trim(),
        req.staff!.email,
        isSettledNow || isRoomCharge ? new Date().toISOString() : null
      );
      const orderId = Number(info.lastInsertRowid);
      const billNumber = `PAR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(orderId).padStart(4, '0')}`;
      if (isSettledNow || isRoomCharge) {
        db.prepare(`UPDATE restaurant_orders SET bill_number = ? WHERE id = ?`).run(billNumber, orderId);
      }

      if (isRoomCharge && parsed.data.reservation_id) {
        const resRow = db.prepare(`SELECT * FROM reservations WHERE id = ?`).get(parsed.data.reservation_id) as Record<string, unknown> | undefined;
        if (!resRow) throw new Error('Referenced reservation not found.');
        const newExtras = Number(resRow.extras_npr) + totalNpr;
        const newTotal = Number(resRow.total_npr) + totalNpr;
        const paid = Number(resRow.paid_npr);
        const payStatus = paid >= newTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        db.prepare(`UPDATE reservations SET extras_npr = ?, total_npr = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          newExtras, newTotal, payStatus, parsed.data.reservation_id
        );
        insertImmutableFolioEntry({
          reservationId: parsed.data.reservation_id,
          entryType: 'restaurant',
          description: `Parikar Restaurant Bill ${billNumber} (${parsed.data.items.map((x) => `${x.qty}x ${x.name}`).join(', ')})`,
          amountNpr: totalNpr,
          referenceId: billNumber,
          recordedBy: req.staff!.email,
        });
        db.prepare(`
          INSERT INTO reservation_history (reservation_id, action, previous_status, new_status, note, actor)
          VALUES (?, 'restaurant_charge', ?, ?, ?, ?)
        `).run(parsed.data.reservation_id, String(resRow.status), String(resRow.status), `Parikar dining room charge NPR ${totalNpr}`, req.staff!.email);
      }
      return { orderId, billNumber };
    });

    try {
      const out = tx.immediate();
      emitStaffNotification({
        category: 'restaurant',
        severity: 'info',
        title: `New Parikar Order #${out.orderId}${parsed.data.table_number ? ` (${parsed.data.table_number})` : ''}`,
        message: `${parsed.data.guest_name} · NPR ${totalNpr.toLocaleString()}${isRoomCharge ? ' (Posted to Room Folio)' : ''}`,
        targetModule: 'kitchen',
        entityType: 'restaurant_order',
        entityId: out.orderId,
      });
      logAudit(req.staff, 'create_restaurant_order', 'restaurant_order', out.orderId, { total_npr: totalNpr, charge_to_room: isRoomCharge });
      res.status(201).json({ id: out.orderId, total_npr: totalNpr, bill_number: out.billNumber });
    } catch (err) {
      res.status(400).json({ error: { code: 'ORDER_FAILED', message: err instanceof Error ? err.message : 'Order failed.' } });
    }
  });

  app.patch('/api/v1/admin/restaurant/orders/:id', requireAuth, requirePermission('hms:read'), (req, res) => {
    const schema = z.object({ status: z.enum(['received', 'preparing', 'ready', 'served', 'cancelled']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid status.' } });
    if (parsed.data.status === 'cancelled' && !hasPermission(req.staff!.role, 'restaurant:void')) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' requires 'restaurant:void' to cancel orders.` } });
    }
    const canKitchen = hasPermission(req.staff!.role, 'kitchen:write') || hasPermission(req.staff!.role, 'restaurant:write') || hasPermission(req.staff!.role, 'restaurant:order');
    if (!canKitchen) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role '${req.staff!.role}' cannot update kitchen/order state.` } });
    }
    db.prepare(`UPDATE restaurant_orders SET status = ? WHERE id = ?`).run(parsed.data.status, Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/inquiries/:id/convert', requireAuth, requirePermission('events:write'), (req, res) => {
    const id = Number(req.params.id);
    const inq = db.prepare(`SELECT * FROM event_inquiries WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!inq) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Inquiry not found.' } });

    const schema = z.object({
      convert_mode: z.enum(['group_rooms', 'banquet_event', 'both']).default('group_rooms'),
      room_type_id: z.string().optional().default('namah-deluxe'),
      rate_plan_id: z.string().optional().default('bed-breakfast'),
      check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      rooms_count: z.number().int().min(1).max(10).default(1),
      venue_id: z.string().optional(),
      event_title: z.string().optional(),
      event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      start_time: z.string().optional().default('10:00'),
      end_time: z.string().optional().default('17:00'),
      seating_style: z.enum(['theater', 'banquet', 'boardroom', 'u_shape', 'classroom', 'reception']).optional().default('banquet'),
      catering_package_name: z.string().optional().default('100% Pure Vegetarian Banquet'),
      event_total_npr: z.number().min(0).optional().default(0),
      event_advance_npr: z.number().min(0).optional().default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide valid conversion parameters.' } });
    const d = parsed.data;

    try {
      let createdReservation: Record<string, unknown> | null = null;
      let createdEventId: number | null = null;

      if (d.convert_mode === 'group_rooms' || d.convert_mode === 'both') {
        if (!d.check_in || !d.check_out) {
          return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Check-in and check-out dates are required for room conversion.' } });
        }
        const out = createBookingAtomic({
          roomTypeId: d.room_type_id,
          ratePlanId: d.rate_plan_id,
          checkIn: d.check_in,
          checkOut: d.check_out,
          adults: Math.max(1, Math.min(20, Number(inq.guest_count) || 2)),
          children: 0,
          roomsCount: d.rooms_count,
          guestName: String(inq.contact_name),
          guestEmail: String(inq.email),
          guestPhone: String(inq.phone),
          guestCountry: 'Nepal',
          specialRequests: `Converted from ${String(inq.inquiry_type)} inquiry #${id} (${String(inq.organization || '')})`,
          bookingSource: 'group_inquiry',
          bookingType: 'group',
          statusOverride: 'confirmed',
          actor: req.staff!.email,
        });
        createdReservation = out.reservation as Record<string, unknown>;
      }

      if (d.convert_mode === 'banquet_event' || d.convert_mode === 'both') {
        const venueId = d.venue_id || (inq.inquiry_type === 'boardroom' ? 'boardroom' : 'banquet-hall');
        const evtDate = d.event_date || (inq.event_date && /^\d{4}-\d{2}-\d{2}$/.test(String(inq.event_date)) ? String(inq.event_date) : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
        const conflict = db.prepare(`
          SELECT event_title, start_time, end_time FROM event_bookings
          WHERE venue_id = ? AND event_date = ? AND status != 'cancelled' AND start_time < ? AND end_time > ? LIMIT 1
        `).get(venueId, evtDate, d.end_time, d.start_time) as { event_title: string; start_time: string; end_time: string } | undefined;
        if (conflict) {
          return res.status(409).json({
            error: { code: 'EVENT_CONFLICT', message: `Venue already booked on ${evtDate} (${conflict.start_time}–${conflict.end_time}: ${conflict.event_title}).` },
          });
        }
        const beo = `BEO-${evtDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const payStatus = d.event_advance_npr >= d.event_total_npr && d.event_total_npr > 0 ? 'paid' : d.event_advance_npr > 0 ? 'partial' : 'unpaid';
        const info = db.prepare(`
          INSERT INTO event_bookings (
            venue_id, reservation_id, event_title, organizer_name, organizer_email, organizer_phone,
            event_date, start_time, end_time, guest_count, seating_style, package_name, catering_package_name,
            beo_number, total_npr, advance_paid_npr, payment_status, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
        `).run(
          venueId,
          createdReservation ? Number(createdReservation.id) : null,
          (d.event_title || `${String(inq.organization || inq.contact_name)} ${String(inq.inquiry_type)}`).slice(0, 140),
          String(inq.contact_name),
          String(inq.email),
          String(inq.phone),
          evtDate,
          d.start_time,
          d.end_time,
          Math.max(1, Number(inq.guest_count) || 20),
          d.seating_style,
          d.catering_package_name,
          d.catering_package_name,
          beo,
          d.event_total_npr,
          d.event_advance_npr,
          payStatus,
          `Converted from inquiry #${id}: ${String(inq.notes || '')}`
        );
        createdEventId = Number(info.lastInsertRowid);
      }

      db.prepare(`UPDATE event_inquiries SET status = 'confirmed' WHERE id = ?`).run(id);
      logAudit(req.staff, 'convert_inquiry', 'event_inquiry', id, {
        mode: d.convert_mode,
        reservation_id: createdReservation?.id ?? null,
        event_id: createdEventId,
      });
      res.status(201).json({ data: createdReservation, event_id: createdEventId });
    } catch (err) {
      if (err instanceof BookingError) {
        return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
      }
      res.status(400).json({ error: { code: 'CONVERT_FAILED', message: err instanceof Error ? err.message : 'Unable to convert inquiry.' } });
    }
  });

  // ==========================================
  // REPORTS & ANALYTICS ENGINE
  // ==========================================
  app.get('/api/v1/admin/reports', requireAuth, requirePermission('hms:read'), (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const from = req.query.from ? String(req.query.from) : thirtyDaysAgo;
    const to = req.query.to ? String(req.query.to) : today;

    const totalRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms`).get() as { c: number }).c;
    const occupiedRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms WHERE status = 'occupied'`).get() as { c: number }).c;
    const occupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

    const dailyRevenue = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN payment_type = 'refund' THEN -amount_npr ELSE amount_npr END), 0) as amount_npr
      FROM payments WHERE DATE(created_at) = ?
    `).get(today) as { amount_npr: number };

    const periodPayments = db.prepare(`
      SELECT DATE(created_at) as day,
             COALESCE(SUM(CASE WHEN payment_type = 'refund' THEN -amount_npr ELSE amount_npr END), 0) as collected_npr
      FROM payments
      WHERE DATE(created_at) >= ? AND DATE(created_at) <= ?
      GROUP BY DATE(created_at)
      ORDER BY day ASC
    `).all(from, to);

    const periodBookingSummary = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN subtotal_npr ELSE 0 END), 0) as room_revenue_npr,
        COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN extras_npr ELSE 0 END), 0) as extras_revenue_npr,
        COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN total_npr ELSE 0 END), 0) as total_booked_npr,
        COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN nights * rooms_count ELSE 0 END), 0) as room_nights,
        COALESCE(SUM(CASE WHEN status IN ('confirmed','checked_in','checked_out') THEN total_npr - paid_npr ELSE 0 END), 0) as outstanding_npr,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancellations_count,
        SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) as no_shows_count
      FROM reservations
      WHERE check_in >= ? AND check_in <= ?
    `).get(from, to) as Record<string, number>;

    const diningSummary = db.prepare(`
      SELECT COUNT(*) as orders_count, COALESCE(SUM(total_npr), 0) as dining_revenue_npr
      FROM restaurant_orders
      WHERE status != 'cancelled' AND DATE(created_at) >= ? AND DATE(created_at) <= ?
    `).get(from, to) as { orders_count: number; dining_revenue_npr: number };

    const adr = periodBookingSummary.room_nights > 0
      ? Math.round(periodBookingSummary.room_revenue_npr / periodBookingSummary.room_nights)
      : 0;
    const revpar = totalRooms > 0 ? Math.round(adr * (occupancyRate / 100)) : 0;

    const arrivalsPeriod = db.prepare(`
      SELECT COUNT(*) as c FROM reservations WHERE check_in >= ? AND check_in <= ? AND status NOT IN ('cancelled', 'no_show')
    `).get(from, to) as { c: number };
    const departuresPeriod = db.prepare(`
      SELECT COUNT(*) as c FROM reservations WHERE check_out >= ? AND check_out <= ? AND status IN ('checked_in', 'checked_out')
    `).get(from, to) as { c: number };

    const bySource = db.prepare(`
      SELECT booking_source, COUNT(*) as bookings, COALESCE(SUM(total_npr), 0) as revenue_npr
      FROM reservations
      WHERE check_in >= ? AND check_in <= ? AND status NOT IN ('cancelled', 'no_show')
      GROUP BY booking_source
    `).all(from, to);

    const byCategory = db.prepare(`
      SELECT rt.id, rt.code, rt.name_json, COUNT(r.id) as bookings,
             COALESCE(SUM(r.nights * r.rooms_count), 0) as nights_sold,
             COALESCE(SUM(r.total_npr), 0) as revenue_npr
      FROM room_types rt
      LEFT JOIN reservations r ON r.room_type_id = rt.id AND r.status NOT IN ('cancelled', 'no_show') AND r.check_in >= ? AND r.check_in <= ?
      GROUP BY rt.id ORDER BY rt.sort_order ASC
    `).all(from, to);

    const housekeepingPerf = db.prepare(`
      SELECT assigned_to,
             COUNT(*) as total_tasks,
             SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) as completed_tasks,
             SUM(CASE WHEN status != 'ready' THEN 1 ELSE 0 END) as open_tasks
      FROM housekeeping_tasks
      GROUP BY assigned_to
    `).all();

    const maintenancePerf = db.prepare(`
      SELECT category,
             COUNT(*) as total_tickets,
             SUM(CASE WHEN status IN ('completed', 'verified') THEN 1 ELSE 0 END) as resolved_tickets,
             SUM(CASE WHEN status NOT IN ('completed', 'verified') THEN 1 ELSE 0 END) as open_tickets
      FROM maintenance_tickets
      GROUP BY category
    `).all();

    const spaSummary = db.prepare(`
      SELECT COUNT(*) as appointments_count, COALESCE(SUM(price_npr), 0) as spa_revenue_npr
      FROM spa_appointments
      WHERE status != 'cancelled' AND appointment_date >= ? AND appointment_date <= ?
    `).get(from, to) as { appointments_count: number; spa_revenue_npr: number };

    const eventSummary = db.prepare(`
      SELECT COUNT(*) as bookings_count, COALESCE(SUM(total_npr), 0) as event_revenue_npr
      FROM event_bookings
      WHERE status != 'cancelled' AND event_date >= ? AND event_date <= ?
    `).get(from, to) as { bookings_count: number; event_revenue_npr: number };

    const emailStatus = getEmailSystemStatus();

    res.json({
      range: { from, to },
      kpis: {
        daily_revenue_npr: dailyRevenue.amount_npr,
        room_revenue_npr: periodBookingSummary.room_revenue_npr,
        extras_revenue_npr: periodBookingSummary.extras_revenue_npr,
        dining_revenue_npr: diningSummary.dining_revenue_npr,
        dining_orders_count: diningSummary.orders_count,
        spa_revenue_npr: spaSummary.spa_revenue_npr,
        spa_appointments_count: spaSummary.appointments_count,
        event_revenue_npr: eventSummary.event_revenue_npr,
        event_bookings_count: eventSummary.bookings_count,
        total_booked_npr: periodBookingSummary.total_booked_npr,
        outstanding_payments_npr: periodBookingSummary.outstanding_npr,
        occupancy_rate_percent: occupancyRate,
        adr_npr: adr,
        revpar_npr: revpar,
        arrivals_count: arrivalsPeriod.c,
        departures_count: departuresPeriod.c,
        cancellations_count: periodBookingSummary.cancellations_count,
        no_shows_count: periodBookingSummary.no_shows_count,
      },
      email_summary: emailStatus.summary,
      daily_series: periodPayments,
      by_source: bySource,
      by_category: byCategory,
      housekeeping_performance: housekeepingPerf,
      maintenance_performance: maintenancePerf,
    });
  });

  // ==========================================
  // STAFF CONTROL, SESSIONS, TEMPLATES & OWNER VISUAL CHECKLIST
  // ==========================================
  app.patch('/api/v1/admin/staff/:id', requireAuth, requirePermission('staff:manage'), (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      active: z.boolean().optional(),
      role: z.enum([
        'super_admin', 'owner', 'manager', 'front_office_manager', 'reception', 'booking_manager',
        'housekeeping', 'maintenance', 'restaurant_manager', 'kitchen_head', 'restaurant_junior',
        'accountant', 'content_editor', 'marketing', 'viewer',
      ]).optional(),
      new_password: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid staff update.' } });

    if (id === req.staff!.id && parsed.data.active === false) {
      return res.status(400).json({ error: { code: 'SELF_DISABLE_BLOCKED', message: 'Cannot deactivate your own active session user.' } });
    }

    db.prepare(`
      UPDATE staff_users SET
        active = COALESCE(?, active),
        role = COALESCE(?, role),
        password_hash = COALESCE(?, password_hash)
      WHERE id = ?
    `).run(
      parsed.data.active !== undefined ? (parsed.data.active ? 1 : 0) : null,
      parsed.data.role ?? null,
      parsed.data.new_password ? hashPassword(parsed.data.new_password) : null,
      id
    );
    if (parsed.data.active === false) {
      db.prepare(`DELETE FROM staff_sessions WHERE staff_id = ?`).run(id);
    }
    logAudit(req.staff, 'update_staff_account', 'staff_user', id);
    res.json({ ok: true });
  });

  app.get('/api/v1/admin/sessions', requireAuth, requirePermission('staff:manage'), (_req, res) => {
    const rows = db.prepare(`
      SELECT s.id, s.staff_id, u.full_name, u.email, u.role, s.expires_at, s.created_at
      FROM staff_sessions s JOIN staff_users u ON u.id = s.staff_id
      ORDER BY s.id DESC
    `).all();
    res.json({ data: rows });
  });

  app.delete('/api/v1/admin/sessions/:id', requireAuth, requirePermission('staff:manage'), (req, res) => {
    db.prepare(`DELETE FROM staff_sessions WHERE id = ?`).run(Number(req.params.id));
    logAudit(req.staff, 'revoke_staff_session', 'staff_session', req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/v1/admin/notifications/templates', requireAuth, requirePermission('hms:read'), (_req, res) => {
    const rows = db.prepare(`SELECT * FROM notification_templates ORDER BY id ASC`).all() as Record<string, unknown>[];
    res.json({
      data: rows.map((t) => ({
        id: String(t.id),
        event_key: String(t.event_key),
        channel: String(t.channel),
        subject: JSON.parse(String(t.subject_json || '{}')),
        body: JSON.parse(String(t.body_json || '{}')),
        active: Boolean(t.active),
      })),
    });
  });

  app.patch('/api/v1/admin/notifications/templates/:id', requireAuth, requirePermission('cms:write'), (req, res) => {
    const schema = z.object({
      subject: z.record(z.string(), z.string()).optional(),
      body: z.record(z.string(), z.string()).optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid template payload.' } });
    db.prepare(`
      UPDATE notification_templates SET
        subject_json = COALESCE(?, subject_json),
        body_json = COALESCE(?, body_json),
        active = COALESCE(?, active)
      WHERE id = ?
    `).run(
      parsed.data.subject ? JSON.stringify(parsed.data.subject) : null,
      parsed.data.body ? JSON.stringify(parsed.data.body) : null,
      parsed.data.active !== undefined ? (parsed.data.active ? 1 : 0) : null,
      String(req.params.id)
    );
    res.json({ ok: true });
  });

  app.get('/api/v1/admin/owner-review', requireAuth, requirePermission('api_keys:manage'), (req, res) => {
    if (req.staff?.role !== 'super_admin') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'API & Owner Review is restricted to Super Admin.' } });
    }
    const rows = db.prepare(`SELECT * FROM owner_review_checklist ORDER BY screen_key ASC`).all();
    res.json({ data: rows });
  });

  app.patch('/api/v1/admin/owner-review/:screenKey', requireAuth, requirePermission('api_keys:manage'), (req, res) => {
    if (req.staff?.role !== 'super_admin') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'API & Owner Review is restricted to Super Admin.' } });
    }
    const schema = z.object({
      owner_status: z.enum(['Owner Review Required', 'Changes Requested', 'Approved']),
      owner_notes: z.string().max(600).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid owner review update.' } });
    db.prepare(`
      UPDATE owner_review_checklist
      SET owner_status = ?, owner_notes = COALESCE(?, owner_notes), updated_at = CURRENT_TIMESTAMP
      WHERE screen_key = ?
    `).run(parsed.data.owner_status, parsed.data.owner_notes ?? null, String(req.params.screenKey));
    logAudit(req.staff, 'owner_review_update', 'owner_review_checklist', req.params.screenKey, parsed.data);
    res.json({ ok: true });
  });

  // Update public GET /api/v1/bookings/:reference helper fallback is in server.ts,
  // also expose getStaffFromRequest use cleanly (silences unused lint if needed)
  void getStaffFromRequest;
}
