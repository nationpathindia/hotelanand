import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { inspectImageDimensions } from './sanitize.ts';
import { DEFAULT_ROLE_PERMISSIONS, hashPassword, setDynamicRolePermissions, type Permission } from './security.ts';
import type { SiteChromeConfig, StaffRole } from '../src/types/hospitality.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'ananda.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hotel_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      phone_primary TEXT NOT NULL,
      phone_secondary TEXT NOT NULL,
      phone_front_desk TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      email TEXT NOT NULL,
      website TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'Asia/Kathmandu',
      currency TEXT NOT NULL DEFAULT 'NPR',
      checkin_time TEXT NOT NULL DEFAULT '14:00',
      checkout_time TEXT NOT NULL DEFAULT '12:00',
      tax_rate_percent REAL NOT NULL DEFAULT 13.0,
      service_charge_percent REAL NOT NULL DEFAULT 0.0,
      tax_requires_confirmation INTEGER NOT NULL DEFAULT 1,
      wifi_ssid TEXT NOT NULL DEFAULT 'Ananda_Guest_WiFi',
      wifi_instructions TEXT NOT NULL,
      latitude REAL NOT NULL DEFAULT 27.7073,
      longitude REAL NOT NULL DEFAULT 85.3497,
      pashupatinath_distance_m INTEGER NOT NULL DEFAULT 450,
      airport_distance_km REAL NOT NULL DEFAULT 1.0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS staff_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS room_types (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      name_json TEXT NOT NULL,
      subtitle_json TEXT NOT NULL,
      description_json TEXT NOT NULL,
      base_rate_npr REAL NOT NULL,
      extra_adult_npr REAL NOT NULL DEFAULT 600,
      extra_child_npr REAL NOT NULL DEFAULT 350,
      max_adults INTEGER NOT NULL,
      max_children INTEGER NOT NULL,
      max_occupancy INTEGER NOT NULL,
      bed_configuration TEXT NOT NULL,
      area_sqm INTEGER NOT NULL DEFAULT 0,
      area_verified INTEGER NOT NULL DEFAULT 0,
      rate_verified INTEGER NOT NULL DEFAULT 0,
      confirmation_notes TEXT NOT NULL DEFAULT '',
      bathroom_features TEXT NOT NULL DEFAULT '',
      seating_area TEXT NOT NULL DEFAULT '',
      entertainment TEXT NOT NULL DEFAULT '',
      has_ac INTEGER NOT NULL DEFAULT 1,
      amenities_json TEXT NOT NULL,
      images_json TEXT NOT NULL,
      featured INTEGER NOT NULL DEFAULT 0,
      requires_confirmation INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_number TEXT NOT NULL UNIQUE,
      room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
      floor INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'available',
      notes TEXT NOT NULL DEFAULT '',
      is_blocked INTEGER NOT NULL DEFAULT 0,
      block_reason TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS room_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      changed_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS rate_plans (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name_json TEXT NOT NULL,
      description_json TEXT NOT NULL,
      multiplier REAL NOT NULL DEFAULT 1.0,
      flat_addon_npr REAL NOT NULL DEFAULT 0.0,
      includes_breakfast INTEGER NOT NULL DEFAULT 0,
      refundable INTEGER NOT NULL DEFAULT 1,
      min_stay INTEGER NOT NULL DEFAULT 1,
      max_stay INTEGER NOT NULL DEFAULT 30,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS rate_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      override_rate_npr REAL NOT NULL,
      label TEXT NOT NULL,
      is_weekend_only INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS rate_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
      previous_rate_npr REAL NOT NULL,
      new_rate_npr REAL NOT NULL,
      changed_by TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS yield_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      rule_type TEXT NOT NULL,
      room_type_id TEXT REFERENCES room_types(id) ON DELETE CASCADE,
      adjustment_type TEXT NOT NULL DEFAULT 'percent',
      adjustment_value REAL NOT NULL DEFAULT 0,
      min_occupancy_pct INTEGER,
      max_occupancy_pct INTEGER,
      min_lead_days INTEGER,
      max_lead_days INTEGER,
      min_nights INTEGER,
      days_of_week TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL DEFAULT '',
      end_date TEXT NOT NULL DEFAULT '',
      stack_mode TEXT NOT NULL DEFAULT 'stack',
      priority INTEGER NOT NULL DEFAULT 10,
      requires_approval INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      badge_text TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS yield_guardrails (
      room_type_id TEXT PRIMARY KEY REFERENCES room_types(id) ON DELETE CASCADE,
      dynamic_pricing_enabled INTEGER NOT NULL DEFAULT 1,
      min_rate_npr REAL NOT NULL,
      max_rate_npr REAL NOT NULL,
      max_discount_percent REAL NOT NULL DEFAULT 25,
      max_surge_percent REAL NOT NULL DEFAULT 40,
      auto_apply_threshold_percent REAL NOT NULL DEFAULT 20,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS yield_rate_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
      target_date TEXT NOT NULL,
      base_rate_npr REAL NOT NULL,
      computed_rate_npr REAL NOT NULL,
      occupancy_percent REAL NOT NULL,
      applied_rules_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'applied',
      acted_by TEXT NOT NULL DEFAULT 'yield_engine',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_yield_snapshots_date ON yield_rate_snapshots(target_date, room_type_id, status);

    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      discount_percent REAL NOT NULL,
      valid_from TEXT NOT NULL,
      valid_to TEXT NOT NULL,
      min_nights INTEGER NOT NULL DEFAULT 1,
      usage_limit INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0,
      requires_confirmation INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS guests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'Nepal',
      vip_status TEXT NOT NULL DEFAULT 'standard',
      preferences TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      guest_id INTEGER NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
      room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
      rate_plan_id TEXT NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
      assigned_room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      nights INTEGER NOT NULL,
      adults INTEGER NOT NULL,
      children INTEGER NOT NULL DEFAULT 0,
      rooms_count INTEGER NOT NULL DEFAULT 1,
      booking_source TEXT NOT NULL DEFAULT 'direct_web',
      booking_type TEXT NOT NULL DEFAULT 'individual',
      status TEXT NOT NULL DEFAULT 'confirmed',
      promo_code TEXT,
      subtotal_npr REAL NOT NULL,
      discount_npr REAL NOT NULL DEFAULT 0,
      extras_npr REAL NOT NULL DEFAULT 0,
      service_charge_npr REAL NOT NULL DEFAULT 0,
      tax_npr REAL NOT NULL DEFAULT 0,
      total_npr REAL NOT NULL,
      paid_npr REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      payment_method TEXT NOT NULL DEFAULT 'pay_at_hotel',
      special_requests TEXT NOT NULL DEFAULT '',
      internal_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_res_dates ON reservations(check_in, check_out, status);
    CREATE INDEX IF NOT EXISTS idx_res_room_type ON reservations(room_type_id);
    CREATE INDEX IF NOT EXISTS idx_res_assigned_room ON reservations(assigned_room_id);

    CREATE TABLE IF NOT EXISTS reservation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT,
      note TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
      invoice_number TEXT NOT NULL,
      amount_npr REAL NOT NULL,
      payment_type TEXT NOT NULL DEFAULT 'payment',
      method TEXT NOT NULL,
      reference_note TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS housekeeping_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      task_type TEXT NOT NULL DEFAULT 'turnover',
      status TEXT NOT NULL DEFAULT 'dirty',
      priority TEXT NOT NULL DEFAULT 'normal',
      assigned_to TEXT NOT NULL DEFAULT 'Unassigned',
      checklist_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS lost_and_found (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_number TEXT NOT NULL,
      item_description TEXT NOT NULL,
      found_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'held',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS maintenance_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
      location TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'reported',
      description TEXT NOT NULL,
      assigned_to TEXT NOT NULL DEFAULT 'Unassigned',
      takes_room_out_of_service INTEGER NOT NULL DEFAULT 0,
      image_url TEXT,
      resolution_notes TEXT NOT NULL DEFAULT '',
      verified_by TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS guest_service_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_number TEXT NOT NULL,
      guest_name TEXT NOT NULL DEFAULT 'In-House Guest',
      category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'pending',
      details TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'qr',
      assigned_to TEXT NOT NULL DEFAULT 'Front Desk',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS restaurant_menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      name_json TEXT NOT NULL,
      description_json TEXT NOT NULL,
      price_npr REAL NOT NULL,
      is_pure_veg INTEGER NOT NULL DEFAULT 1,
      no_onion_garlic INTEGER NOT NULL DEFAULT 0,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      timing TEXT NOT NULL DEFAULT 'All Day (07:00 - 22:00)',
      available INTEGER NOT NULL DEFAULT 1,
      image_url TEXT NOT NULL DEFAULT '/assets/hotel/parikar/parikar-1.jpg'
    );

    CREATE TABLE IF NOT EXISTS restaurant_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL,
      room_number TEXT NOT NULL DEFAULT 'Walk-in',
      guest_name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_npr REAL NOT NULL,
      charge_to_room INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'received',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS event_inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inquiry_type TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      organization TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      event_date TEXT,
      guest_count INTEGER NOT NULL DEFAULT 1,
      rooms_required INTEGER NOT NULL DEFAULT 0,
      food_requirements TEXT NOT NULL DEFAULT '100% Pure Vegetarian',
      quote_npr REAL,
      status TEXT NOT NULL DEFAULT 'new',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cms_pages (
      slug TEXT PRIMARY KEY,
      title_json TEXT NOT NULL,
      seo_title_json TEXT NOT NULL,
      seo_description_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      requires_confirmation INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cms_sections (
      id TEXT PRIMARY KEY,
      page_slug TEXT NOT NULL,
      block_type TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      visible INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'published',
      scheduled_at TEXT,
      content_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cms_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      saved_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cms_navigation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location TEXT NOT NULL,
      route_key TEXT NOT NULL,
      label_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      visible INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_json TEXT NOT NULL,
      body_json TEXT NOT NULL,
      cta_route TEXT NOT NULL DEFAULT 'offers',
      active INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT,
      ends_at TEXT
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      lang TEXT NOT NULL DEFAULT 'en',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS media_library (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_code TEXT NOT NULL DEFAULT '',
      original_filename TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      url TEXT NOT NULL,
      alt_text TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      room_type_id TEXT,
      source TEXT NOT NULL DEFAULT 'official_website',
      verification_status TEXT NOT NULL DEFAULT 'verified_official',
      approval_status TEXT NOT NULL DEFAULT 'pending_owner_review',
      is_featured INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS integration_providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'not_configured',
      sync_direction TEXT NOT NULL DEFAULT 'bidirectional',
      source_of_truth TEXT NOT NULL DEFAULT 'internal_hms',
      base_url TEXT NOT NULL DEFAULT '',
      encrypted_credentials TEXT,
      webhook_secret_hash TEXT,
      last_sync_at TEXT,
      next_sync_at TEXT,
      last_error TEXT
    );

    CREATE TABLE IF NOT EXISTS external_id_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
      entity_type TEXT NOT NULL,
      internal_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, entity_type, internal_id)
    );

    CREATE TABLE IF NOT EXISTS sync_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
      direction TEXT NOT NULL,
      status TEXT NOT NULL,
      records_processed INTEGER NOT NULL DEFAULT 0,
      conflicts_detected INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
      event_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      signature_verified INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'received',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, event_id)
    );

    CREATE TABLE IF NOT EXISTS integration_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes TEXT NOT NULL DEFAULT 'availability:read,bookings:write',
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      last_used_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notification_templates (
      id TEXT PRIMARY KEY,
      event_key TEXT NOT NULL,
      channel TEXT NOT NULL,
      subject_json TEXT NOT NULL,
      body_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS notification_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL,
      channel TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued_provider_not_configured',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS owner_review_checklist (
      screen_key TEXT PRIMARY KEY,
      screen_name TEXT NOT NULL,
      module_group TEXT NOT NULL,
      dev_status TEXT NOT NULL DEFAULT 'Completed',
      test_status TEXT NOT NULL DEFAULT 'Tested',
      owner_status TEXT NOT NULL DEFAULT 'Owner Review Required',
      owner_notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS app_kv_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS site_chrome_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cms_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'section',
      category TEXT NOT NULL DEFAULT 'Marketing',
      block_type TEXT NOT NULL,
      is_shared INTEGER NOT NULL DEFAULT 0,
      template_json TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS spa_services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT 'spa',
      name_json TEXT NOT NULL,
      description_json TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 60,
      price_npr REAL NOT NULL DEFAULT 0,
      requires_confirmation INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS spa_appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_id INTEGER NOT NULL REFERENCES spa_services(id) ON DELETE RESTRICT,
      reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL,
      guest_name TEXT NOT NULL,
      guest_phone TEXT NOT NULL DEFAULT '',
      room_number TEXT NOT NULL DEFAULT 'Walk-in',
      appointment_date TEXT NOT NULL,
      appointment_time TEXT NOT NULL DEFAULT '10:00',
      therapist_name TEXT NOT NULL DEFAULT 'Assigned on arrival',
      status TEXT NOT NULL DEFAULT 'scheduled',
      price_npr REAL NOT NULL DEFAULT 0,
      charge_to_room INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS banquet_venues (
      id TEXT PRIMARY KEY,
      name_json TEXT NOT NULL,
      venue_type TEXT NOT NULL,
      capacity_theater INTEGER NOT NULL DEFAULT 0,
      capacity_banquet INTEGER NOT NULL DEFAULT 0,
      capacity_boardroom INTEGER NOT NULL DEFAULT 0,
      base_rate_half_day_npr REAL NOT NULL DEFAULT 0,
      base_rate_full_day_npr REAL NOT NULL DEFAULT 0,
      equipment_json TEXT NOT NULL DEFAULT '[]',
      image_url TEXT NOT NULL DEFAULT '/assets/hotel/banquet/banquet-1.jpeg',
      requires_confirmation INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS event_bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id TEXT NOT NULL REFERENCES banquet_venues(id) ON DELETE RESTRICT,
      reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL,
      event_title TEXT NOT NULL,
      organizer_name TEXT NOT NULL,
      organizer_email TEXT NOT NULL DEFAULT '',
      organizer_phone TEXT NOT NULL DEFAULT '',
      event_date TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '17:00',
      guest_count INTEGER NOT NULL DEFAULT 20,
      package_name TEXT NOT NULL DEFAULT 'Custom Vegetarian Package',
      equipment_requested TEXT NOT NULL DEFAULT '',
      total_npr REAL NOT NULL DEFAULT 0,
      advance_paid_npr REAL NOT NULL DEFAULT 0,
      charge_to_folio INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'tentative',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS folio_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
      entry_type TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_npr REAL NOT NULL,
      reference_id TEXT NOT NULL DEFAULT '',
      reversed_entry_id INTEGER REFERENCES folio_entries(id),
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_folio_res ON folio_entries(reservation_id);

    CREATE TABLE IF NOT EXISTS role_permissions (
      role TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS guest_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL,
      booking_reference TEXT NOT NULL DEFAULT '',
      room_type_id TEXT NOT NULL DEFAULT '',
      guest_name TEXT NOT NULL,
      guest_email TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'Kathmandu, Nepal',
      rating_overall INTEGER NOT NULL CHECK (rating_overall BETWEEN 1 AND 5),
      rating_cleanliness INTEGER NOT NULL DEFAULT 5 CHECK (rating_cleanliness BETWEEN 1 AND 5),
      rating_staff INTEGER NOT NULL DEFAULT 5 CHECK (rating_staff BETWEEN 1 AND 5),
      rating_dining INTEGER NOT NULL DEFAULT 5 CHECK (rating_dining BETWEEN 1 AND 5),
      rating_location INTEGER NOT NULL DEFAULT 5 CHECK (rating_location BETWEEN 1 AND 5),
      title TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'website',
      verified_stay INTEGER NOT NULL DEFAULT 0,
      featured INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      staff_reply TEXT NOT NULL DEFAULT '',
      replied_by TEXT,
      replied_at TEXT,
      lang TEXT NOT NULL DEFAULT 'en',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_reviews_status ON guest_reviews(status, featured, created_at);

    CREATE TABLE IF NOT EXISTS automation_rules (
      rule_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      schedule_minutes INTEGER NOT NULL DEFAULT 15,
      config_json TEXT NOT NULL DEFAULT '{}',
      last_run_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'never',
      last_summary TEXT NOT NULL DEFAULT '',
      total_runs INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS automation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_key TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'scheduled',
      status TEXT NOT NULL DEFAULT 'success',
      affected_count INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      executed_by TEXT NOT NULL DEFAULT 'scheduler',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_automation_logs_created ON automation_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS night_audits (
      audit_date TEXT PRIMARY KEY,
      total_rooms INTEGER NOT NULL DEFAULT 0,
      occupied_rooms INTEGER NOT NULL DEFAULT 0,
      occupancy_percent REAL NOT NULL DEFAULT 0,
      room_revenue_npr REAL NOT NULL DEFAULT 0,
      dining_revenue_npr REAL NOT NULL DEFAULT 0,
      spa_revenue_npr REAL NOT NULL DEFAULT 0,
      event_revenue_npr REAL NOT NULL DEFAULT 0,
      collected_npr REAL NOT NULL DEFAULT 0,
      outstanding_npr REAL NOT NULL DEFAULT 0,
      adr_npr REAL NOT NULL DEFAULT 0,
      revpar_npr REAL NOT NULL DEFAULT 0,
      arrivals_count INTEGER NOT NULL DEFAULT 0,
      departures_count INTEGER NOT NULL DEFAULT 0,
      open_housekeeping INTEGER NOT NULL DEFAULT 0,
      open_maintenance INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      run_by TEXT NOT NULL DEFAULT 'scheduler',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS staff_shift_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department TEXT NOT NULL DEFAULT 'all',
      priority TEXT NOT NULL DEFAULT 'normal',
      message TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      resolved INTEGER NOT NULL DEFAULT 0,
      resolved_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS airport_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL,
      direction TEXT NOT NULL DEFAULT 'pickup',
      guest_name TEXT NOT NULL,
      guest_phone TEXT NOT NULL DEFAULT '',
      flight_number TEXT NOT NULL DEFAULT '',
      transfer_date TEXT NOT NULL,
      transfer_time TEXT NOT NULL DEFAULT '12:00',
      vehicle_type TEXT NOT NULL DEFAULT 'Private Car',
      driver_name TEXT NOT NULL DEFAULT '',
      fee_npr REAL NOT NULL DEFAULT 0,
      posted_to_folio INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled',
      notes TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Safe schema evolution for pre-existing ./data/ananda.db instances
  ensureColumn('room_types', 'area_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('room_types', 'rate_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('room_types', 'confirmation_notes', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('room_types', 'bathroom_features', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('room_types', 'seating_area', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('room_types', 'entertainment', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('promotions', 'usage_limit', 'INTEGER');
  ensureColumn('promotions', 'used_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('promotions', 'requires_confirmation', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn('maintenance_tickets', 'image_url', 'TEXT');
  ensureColumn('maintenance_tickets', 'resolution_notes', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('maintenance_tickets', 'verified_by', 'TEXT');

  ensureColumn('media_library', 'asset_code', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('media_library', 'original_filename', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('media_library', 'source', "TEXT NOT NULL DEFAULT 'official_website'");
  ensureColumn('media_library', 'verification_status', "TEXT NOT NULL DEFAULT 'verified_official'");
  ensureColumn('media_library', 'approval_status', "TEXT NOT NULL DEFAULT 'pending_owner_review'");
  ensureColumn('media_library', 'is_featured', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('media_library', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('media_library', 'width', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('media_library', 'height', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('media_library', 'file_size', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('media_library', 'focal_point', "TEXT NOT NULL DEFAULT '50% 50%'");
  ensureColumn('media_library', 'crop_json', "TEXT NOT NULL DEFAULT '{}'");

  ensureColumn('cms_pages', 'nav_visible', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cms_pages', 'featured_image', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('cms_pages', 'canonical_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('cms_pages', 'og_image', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('restaurant_orders', 'table_number', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('notification_outbox', 'idempotency_key', 'TEXT');
  ensureColumn('notification_outbox', 'category', "TEXT NOT NULL DEFAULT 'general'");
  ensureColumn('notification_outbox', 'recipient_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('notification_outbox', 'html_body', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('notification_outbox', 'text_body', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('notification_outbox', 'provider_message_id', 'TEXT');
  ensureColumn('notification_outbox', 'provider_response', 'TEXT');
  ensureColumn('notification_outbox', 'attempts', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('notification_outbox', 'last_error', 'TEXT');
  ensureColumn('notification_outbox', 'sent_at', 'TEXT');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idemp ON notification_outbox(idempotency_key) WHERE idempotency_key IS NOT NULL`);

  // Final Phase Operational Tables & Columns
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_booking_id INTEGER NOT NULL REFERENCES event_bookings(id) ON DELETE CASCADE,
      amount_npr REAL NOT NULL,
      method TEXT NOT NULL,
      reference_note TEXT NOT NULL DEFAULT '',
      receipt_number TEXT NOT NULL,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_event_payments_evt ON event_payments(event_booking_id);

    CREATE TABLE IF NOT EXISTS table_reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_ref TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      guest_email TEXT NOT NULL DEFAULT '',
      guest_phone TEXT NOT NULL,
      party_size INTEGER NOT NULL DEFAULT 2,
      reservation_date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      table_number TEXT NOT NULL DEFAULT '',
      dietary_preference TEXT NOT NULL DEFAULT 'pure_veg',
      special_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      source TEXT NOT NULL DEFAULT 'online',
      assigned_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_table_res_date_status ON table_reservations(reservation_date, status);
    CREATE INDEX IF NOT EXISTS idx_table_res_email ON table_reservations(guest_email);

    CREATE TABLE IF NOT EXISTS staff_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      target_module TEXT NOT NULL DEFAULT 'overview',
      entity_type TEXT NOT NULL DEFAULT '',
      entity_id TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      read_by TEXT NOT NULL DEFAULT '',
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_staff_notif_unread ON staff_notifications(is_read, id DESC);

    CREATE TABLE IF NOT EXISTS wifi_zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone_code TEXT NOT NULL UNIQUE,
      zone_name TEXT NOT NULL,
      zone_type TEXT NOT NULL DEFAULT 'guest_floor',
      floor_number INTEGER NOT NULL DEFAULT 0,
      room_range TEXT NOT NULL DEFAULT '',
      ssid TEXT NOT NULL,
      password TEXT NOT NULL DEFAULT '',
      security_type TEXT NOT NULL DEFAULT 'WPA2/WPA3',
      band TEXT NOT NULL DEFAULT 'Dual-Band 2.4/5GHz',
      vlan_id INTEGER,
      ap_hardware_model TEXT NOT NULL DEFAULT '',
      ap_location_notes TEXT NOT NULL DEFAULT '',
      ap_mac_or_ip TEXT NOT NULL DEFAULT '',
      bandwidth_cap_mbps INTEGER,
      hidden INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      last_rotated_at TEXT,
      rotated_by TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_wifi_zones_floor ON wifi_zones(floor_number, zone_type, active);

    CREATE TABLE IF NOT EXISTS wifi_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      passphrase TEXT NOT NULL DEFAULT '',
      ssid TEXT NOT NULL DEFAULT 'Ananda_Banquet_Event',
      zone_code TEXT NOT NULL DEFAULT 'BANQUET-HALL',
      guest_or_event_name TEXT NOT NULL,
      voucher_type TEXT NOT NULL DEFAULT 'banquet_event',
      reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL,
      event_booking_id INTEGER REFERENCES event_bookings(id) ON DELETE SET NULL,
      max_devices INTEGER NOT NULL DEFAULT 5,
      bandwidth_cap_mbps INTEGER,
      valid_from TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      issued_by TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_wifi_vouchers_status ON wifi_vouchers(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_wifi_vouchers_res ON wifi_vouchers(reservation_id);

    CREATE TABLE IF NOT EXISTS wifi_rotation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone_id INTEGER NOT NULL REFERENCES wifi_zones(id) ON DELETE CASCADE,
      zone_code TEXT NOT NULL,
      ssid TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'rotate_password',
      actor_email TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_wifi_rot_zone ON wifi_rotation_logs(zone_id, id DESC);
  `);

  // Guest KYC & Loyalty columns
  ensureColumn('guests', 'id_type', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'id_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'id_issuing_country', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'id_expiry', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'id_front_image', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'id_back_image', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'dob', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'address', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'company_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'company_vat_pan', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'purpose_of_visit', "TEXT NOT NULL DEFAULT 'Pilgrimage / Tourism'");
  ensureColumn('guests', 'arriving_from', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'next_destination', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guests', 'kyc_verified_at', 'TEXT');
  ensureColumn('guests', 'kyc_verified_by', 'TEXT');
  ensureColumn('guests', 'vip_manual_lock', 'INTEGER NOT NULL DEFAULT 0');

  // Reservations check-in / Nepal QR verification columns
  ensureColumn('reservations', 'payment_txn_ref', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('reservations', 'qr_verified_at', 'TEXT');
  ensureColumn('reservations', 'qr_verified_by', 'TEXT');
  ensureColumn('reservations', 'checked_in_at', 'TEXT');
  ensureColumn('reservations', 'checked_in_by', 'TEXT');
  ensureColumn('reservations', 'checked_out_at', 'TEXT');
  ensureColumn('reservations', 'checked_out_by', 'TEXT');

  // Parikar Restaurant POS columns
  ensureColumn('restaurant_orders', 'order_type', "TEXT NOT NULL DEFAULT 'dine_in'");
  ensureColumn('restaurant_orders', 'kitchen_notes', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('restaurant_orders', 'payment_status', "TEXT NOT NULL DEFAULT 'open'");
  ensureColumn('restaurant_orders', 'payment_method', "TEXT NOT NULL DEFAULT 'unpaid'");
  ensureColumn('restaurant_orders', 'payment_txn_ref', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('restaurant_orders', 'subtotal_npr', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('restaurant_orders', 'service_charge_npr', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('restaurant_orders', 'tax_npr', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('restaurant_orders', 'settled_at', 'TEXT');
  ensureColumn('restaurant_orders', 'kot_printed_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('restaurant_orders', 'bill_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('restaurant_orders', 'source', "TEXT NOT NULL DEFAULT 'pos'");
  ensureColumn('restaurant_orders', 'delivery_status', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn('restaurant_orders', 'assigned_runner', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('restaurant_orders', 'delivery_location', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('restaurant_orders', 'delivery_phone', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('restaurant_orders', 'delivery_fee_npr', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('restaurant_orders', 'prep_started_at', 'TEXT');
  ensureColumn('restaurant_orders', 'ready_at', 'TEXT');
  ensureColumn('restaurant_orders', 'delivered_at', 'TEXT');
  ensureColumn('folio_entries', 'folio_bucket', "TEXT NOT NULL DEFAULT 'A'");
  ensureColumn('night_audits', 'status', "TEXT NOT NULL DEFAULT 'closed'");

  // Banquet Event Orders & Payment Ledger columns
  ensureColumn('event_bookings', 'seating_style', "TEXT NOT NULL DEFAULT 'banquet'");
  ensureColumn('event_bookings', 'catering_package_name', "TEXT NOT NULL DEFAULT '100% Pure Vegetarian Banquet'");
  ensureColumn('event_bookings', 'per_plate_npr', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('event_bookings', 'hall_charge_npr', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('event_bookings', 'payment_status', "TEXT NOT NULL DEFAULT 'unpaid'");
  ensureColumn('event_bookings', 'payment_method', "TEXT NOT NULL DEFAULT 'bank'");
  ensureColumn('event_bookings', 'payment_txn_ref', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('event_bookings', 'beo_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('event_bookings', 'menu_notes', "TEXT NOT NULL DEFAULT ''");

  seedInitialData();
  migrateDemoAssetsToOfficialHotelPhotos();
  auditMediaFileMetadata();
  seedVisualBuilderAndHmsExtensions();
}

const OFFICIAL_ROOM_GALLERIES: Record<string, string[]> = {
  'pashupati-suite': [
    '/assets/hotel/pashupati-suite/suite-1.jpg',
    '/assets/hotel/pashupati-suite/suite-2.jpg',
    '/assets/hotel/pashupati-suite/suite-3.jpg',
    '/assets/hotel/pashupati-suite/suite-4.jpg',
    '/assets/hotel/pashupati-suite/suite-5.jpg',
    '/assets/hotel/pashupati-suite/suite-6.jpg',
    '/assets/hotel/pashupati-suite/suite-7.jpg',
  ],
  'kutumba-family': [
    '/assets/hotel/kutumba-family/kutumba-1.jpg',
    '/assets/hotel/kutumba-family/kutumba-2.jpg',
    '/assets/hotel/kutumba-family/kutumba-3.jpg',
    '/assets/hotel/kutumba-family/kutumba-4.jpg',
  ],
  'namah-deluxe': [
    '/assets/hotel/namah-deluxe/namah-1.jpg',
    '/assets/hotel/namah-deluxe/namah-2.jpg',
    '/assets/hotel/namah-deluxe/namah-3.jpg',
    '/assets/hotel/namah-deluxe/namah-4.jpg',
    '/assets/hotel/namah-deluxe/namah-5.jpg',
    '/assets/hotel/namah-deluxe/namah-6.jpg',
  ],
  'om-non-ac': [
    '/assets/hotel/om-non-ac/om-1.png',
  ],
  'ashram-dorm': [
    '/assets/hotel/ashram-dorm/ashram-1.jpg',
    '/assets/hotel/ashram-dorm/ashram-2.jpg',
    '/assets/hotel/ashram-dorm/ashram-3.jpg',
    '/assets/hotel/ashram-dorm/ashram-4.jpg',
  ],
};

function migrateDemoAssetsToOfficialHotelPhotos(): void {
  // Replace AI demo images in existing DB records with verified official hotelanand.com photography
  const pashupatiExists = fs.existsSync(path.resolve(process.cwd(), 'public/assets/hotel/pashupati-suite/suite-1.jpg'));
  if (!pashupatiExists) return;

  for (const [rtId, imgs] of Object.entries(OFFICIAL_ROOM_GALLERIES)) {
    const row = db.prepare('SELECT images_json, requires_confirmation FROM room_types WHERE id = ?').get(rtId) as
      | { images_json: string; requires_confirmation: number }
      | undefined;
    if (row && row.images_json.includes('/src/assets/images/')) {
      db.prepare(`
        UPDATE room_types
        SET images_json = ?, area_verified = 0, rate_verified = 0, requires_confirmation = 1
        WHERE id = ?
      `).run(JSON.stringify(imgs), rtId);
    }
  }

  // Upgrade restaurant menu item demo thumbnails
  db.prepare(`
    UPDATE restaurant_menu_items
    SET image_url = '/assets/hotel/parikar/parikar-1.jpg'
    WHERE image_url LIKE '/src/assets/images/%'
  `).run();

  // Upgrade CMS home-hero and home-about demo images if they still point to AI placeholders
  const hero = db.prepare(`SELECT content_json FROM cms_sections WHERE id = 'home-hero'`).get() as { content_json: string } | undefined;
  if (hero && hero.content_json.includes('/src/assets/images/')) {
    const parsed = JSON.parse(hero.content_json) as Record<string, Record<string, string>>;
    for (const l of ['en', 'ne', 'hi']) {
      if (parsed[l]) parsed[l].image = '/assets/hotel/exterior/hero-facade-1.png';
    }
    db.prepare(`UPDATE cms_sections SET content_json = ? WHERE id = 'home-hero'`).run(JSON.stringify(parsed));
  }

  const about = db.prepare(`SELECT content_json FROM cms_sections WHERE id = 'home-about'`).get() as { content_json: string } | undefined;
  if (about && about.content_json.includes('/src/assets/images/')) {
    const parsed = JSON.parse(about.content_json) as Record<string, Record<string, string>>;
    for (const l of ['en', 'ne', 'hi']) {
      if (parsed[l]) parsed[l].image = '/assets/hotel/exterior/exterior-building-2.jpg';
    }
    db.prepare(`UPDATE cms_sections SET content_json = ? WHERE id = 'home-about'`).run(JSON.stringify(parsed));
  }

  // Upgrade legacy invented testimonials if present in existing DB
  const testi = db.prepare(`SELECT content_json FROM cms_sections WHERE id = 'home-testimonials'`).get() as { content_json: string } | undefined;
  if (testi && testi.content_json.includes('Ramesh Sharma')) {
    const verifiedTestimonials = {
      en: {
        items: [
          { author: 'Sapupudasain', origin: 'Verified Guest (hotelanand.com)', quote: 'Wonderful hospitality with beautiful and peaceful atmosphere. Staffs are well presented and helpful specially front desk. Being a vegetarian hotel food is fantastic.' },
          { author: 'Lionel M', origin: 'Verified Guest (hotelanand.com)', quote: 'One of the best hotel near Pashupatinath temple with lovely ambience, delicious vegetarian food, huge spaces inside and out plus great rooftop view.' },
          { author: 'Bindi K', origin: 'Verified Guest (hotelanand.com)', quote: 'Amazing hotel, with lovely friendly staff. Food is amazing and is very much satvic. Ambiance is amazing and very close to Pashupati Temple. Airport is just 5 min distance.' },
          { author: 'Sudhir kumar P', origin: 'Verified Guest (hotelanand.com)', quote: 'The best hotel near Pashupati nath temple, relaxing environment, the most important thing this hotel is pure veg and all staff are so polite.' },
        ],
      },
      ne: {
        items: [
          { author: 'Sapupudasain', origin: 'प्रमाणित अतिथि (hotelanand.com)', quote: 'शान्त वातावरण, सहयोगी फ्रन्ट डेस्क कर्मचारी र उत्कृष्ट शुद्ध शाकाहारी भोजन।' },
          { author: 'Bindi K', origin: 'प्रमाणित अतिथि (hotelanand.com)', quote: 'पशुपतिनाथ मन्दिर नजिकै सात्विक भोजन र विमानस्थलबाट मात्र ५ मिनेटको दूरी।' },
        ],
      },
      hi: {
        items: [
          { author: 'Sapupudasain', origin: 'सत्यापित अतिथि (hotelanand.com)', quote: 'सुंदर और शांत वातावरण के साथ उत्कृष्ट आतिथ्य और शानदार शुद्ध शाकाहारी भोजन।' },
          { author: 'Bindi K', origin: 'सत्यापित अतिथि (hotelanand.com)', quote: 'पशुपतिनाथ मंदिर के बहुत करीब अद्भुत सात्विक भोजन और मिलनसार स्टाफ।' },
        ],
      },
    };
    db.prepare(`UPDATE cms_sections SET content_json = ? WHERE id = 'home-testimonials'`).run(JSON.stringify(verifiedTestimonials));
  }

  // Remove any leftover internal CMS draft confirmation notes from public-facing room rows
  db.prepare(`
    UPDATE room_types
    SET confirmation_notes = ''
    WHERE confirmation_notes LIKE '%CMS%' OR confirmation_notes LIKE '%Confirm exact%'
  `).run();

  // Sanitize any existing home-about note that mentions CMS editing
  const aboutCur = db.prepare(`SELECT content_json FROM cms_sections WHERE id = 'home-about'`).get() as { content_json: string } | undefined;
  if (aboutCur?.content_json && aboutCur.content_json.includes('CMS')) {
    try {
      const parsed = JSON.parse(aboutCur.content_json);
      if (parsed.en) parsed.en.note = '';
      if (parsed.ne) parsed.ne.note = '';
      if (parsed.hi) parsed.hi.note = '';
      db.prepare(`UPDATE cms_sections SET content_json = ? WHERE id = 'home-about'`).run(JSON.stringify(parsed));
    } catch {
      // ignore malformed JSON
    }
  }

  // Remove old AI placeholder rows in media_library and seed full 20-category official inventory if missing
  const hasAiMedia = db.prepare(`SELECT COUNT(*) as c FROM media_library WHERE url LIKE '/src/assets/images/%'`).get() as { c: number };
  if (hasAiMedia.c > 0) {
    db.prepare(`DELETE FROM media_library WHERE url LIKE '/src/assets/images/%'`).run();
  }
  const officialMediaCount = (db.prepare(`SELECT COUNT(*) as c FROM media_library WHERE source = 'official_website'`).get() as { c: number }).c;
  if (officialMediaCount === 0) {
    seedOfficialMediaInventory();
  }
}

function seedOfficialMediaInventory(): void {
  const insM = db.prepare(`
    INSERT INTO media_library (
      asset_code, original_filename, title, category, url, alt_text, caption,
      room_type_id, source, verification_status, approval_status, is_featured, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'official_website', 'verified_official', 'pending_owner_review', ?, ?)
  `);

  const assets: [string, string, string, string, string, string, string, string | null, number, number][] = [
    ['HAP-A-01', '1705521322.P1.png', 'Hotel Ananda Pashupati Main Facade', 'A. Hotel exterior', '/assets/hotel/exterior/hero-facade-1.png', 'Hotel Ananda Pashupati exterior facade in Tilganga Kathmandu', 'Official hotel exterior photograph from hotelanand.com', null, 1, 1],
    ['HAP-A-02', '1613896651.AboutUs1.jpg', 'Hotel Ananda Pashupati Building View', 'A. Hotel exterior', '/assets/hotel/exterior/exterior-building-2.jpg', 'Hotel Ananda Pashupati property elevation', 'Beside Tilganga Eye Hospital, Kathmandu', null, 0, 2],
    ['HAP-A-03', '1614059079.About Us 1.jpg', 'Property Exterior View 1', 'A. Hotel exterior', '/assets/hotel/exterior/exterior-about-1.jpg', 'Hotel Ananda Pashupati exterior courtyard', 'Official hotel property gallery', null, 0, 3],
    ['HAP-A-04', '1614059039.About Us 2.jpg', 'Property Exterior View 2', 'A. Hotel exterior', '/assets/hotel/exterior/exterior-about-2.jpg', 'Hotel Ananda Pashupati architecture view', 'Official hotel property gallery', null, 0, 4],

    ['HAP-C-01', '1705521912.jpg', 'Grand Reception & Lobby', 'C. Reception and lobby', '/assets/hotel/lobby/lobby-main-1.jpg', 'Hotel Ananda Pashupati main reception lobby', '24-hour front desk & welcome lounge', null, 1, 1],
    ['HAP-C-02', '1705521790.About Us 5.jpg', 'Reception Seating Area', 'C. Reception and lobby', '/assets/hotel/lobby/lobby-reception-2.jpg', 'Reception seating area at Hotel Ananda Pashupati', 'Guest arrival lounge', null, 0, 2],
    ['HAP-C-03', '1705521823.About Us 4.jpg', 'Lobby Lounge', 'C. Reception and lobby', '/assets/hotel/lobby/lobby-lounge-3.jpg', 'Lobby interior at Hotel Ananda Pashupati', 'Official lobby gallery', null, 0, 3],

    ['HAP-D-01', '1705524840.jpg', 'Pashupati Suite Featured View', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-1.jpg', 'Pashupati Suite main bedroom and living space', 'Pashupati Suite — official room gallery', 'pashupati-suite', 1, 1],
    ['HAP-D-02', '1705524658.jpg', 'Pashupati Suite Living Area', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-2.jpg', 'Pashupati Suite spacious living arrangement', 'Separate living & private zones', 'pashupati-suite', 0, 2],
    ['HAP-D-03', '1705524694.jpg', 'Pashupati Suite Dining Setup', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-3.jpg', 'Pashupati Suite dining and lounge view', 'Private dining & official seating', 'pashupati-suite', 0, 3],
    ['HAP-D-04', '1705524709.jpg', 'Pashupati Suite Bedroom', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-4.jpg', 'Pashupati Suite luxury bedding and decor', 'Bespoke suite artwork and finishes', 'pashupati-suite', 0, 4],
    ['HAP-D-05', '1705524725.jpg', 'Pashupati Suite Angle 5', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-5.jpg', 'Pashupati Suite interior detail', 'Official Pashupati Suite gallery', 'pashupati-suite', 0, 5],
    ['HAP-D-06', '1705524742.jpg', 'Pashupati Suite Angle 6', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-6.jpg', 'Pashupati Suite seating corner', 'Official Pashupati Suite gallery', 'pashupati-suite', 0, 6],
    ['HAP-D-07', '1705524758.jpg', 'Pashupati Suite Angle 7', 'D. Pashupati Suite', '/assets/hotel/pashupati-suite/suite-7.jpg', 'Pashupati Suite full room view', 'Official Pashupati Suite gallery', 'pashupati-suite', 0, 7],

    ['HAP-E-01', '1614060987.jpg', 'Kutumba Family Room Primary', 'E. Kutumba Family Room', '/assets/hotel/kutumba-family/kutumba-1.jpg', 'Kutumba Family Room interior', 'Kutumba Family Room with living & balcony area', 'kutumba-family', 1, 1],
    ['HAP-E-02', '1614061062.jpg', 'Kutumba Family Room Lounge', 'E. Kutumba Family Room', '/assets/hotel/kutumba-family/kutumba-2.jpg', 'Kutumba Family Room seating & beds', 'Official Kutumba Family Room gallery', 'kutumba-family', 0, 2],
    ['HAP-E-03', '1614061073.jpg', 'Kutumba Family Room Dining', 'E. Kutumba Family Room', '/assets/hotel/kutumba-family/kutumba-3.jpg', 'Kutumba Family Room dining and balcony', 'Official Kutumba Family Room gallery', 'kutumba-family', 0, 3],
    ['HAP-E-04', '1617619487.jpg', 'Kutumba Family Room View 4', 'E. Kutumba Family Room', '/assets/hotel/kutumba-family/kutumba-4.jpg', 'Kutumba Family Room bedding', 'Official Kutumba Family Room gallery', 'kutumba-family', 0, 4],

    ['HAP-F-01', '1615876898.jpg', 'Namah AC Deluxe Room Primary', 'F. Namah AC Deluxe', '/assets/hotel/namah-deluxe/namah-1.jpg', 'Namah AC Deluxe room with cushioned headboard', 'One of 58 Namah AC Deluxe rooms', 'namah-deluxe', 1, 1],
    ['HAP-F-02', '1614060550.jpg', 'Namah AC Deluxe Twin/Double', 'F. Namah AC Deluxe', '/assets/hotel/namah-deluxe/namah-2.jpg', 'Namah AC Deluxe room configuration', 'Double or 2 Twin Beds with sofa & desk', 'namah-deluxe', 0, 2],
    ['HAP-F-03', '1614060563.jpg', 'Namah AC Deluxe Seating', 'F. Namah AC Deluxe', '/assets/hotel/namah-deluxe/namah-3.jpg', 'Namah AC Deluxe interior seating', 'Official Namah AC Deluxe gallery', 'namah-deluxe', 0, 3],
    ['HAP-F-04', '1614060580.jpg', 'Namah AC Deluxe Desk & TV', 'F. Namah AC Deluxe', '/assets/hotel/namah-deluxe/namah-4.jpg', 'Namah AC Deluxe LED TV and desk', 'Official Namah AC Deluxe gallery', 'namah-deluxe', 0, 4],
    ['HAP-F-05', '1614060628.jpg', 'Namah AC Deluxe Interior 5', 'F. Namah AC Deluxe', '/assets/hotel/namah-deluxe/namah-5.jpg', 'Namah AC Deluxe guest room', 'Official Namah AC Deluxe gallery', 'namah-deluxe', 0, 5],
    ['HAP-F-06', '1617619000.jpg', 'Namah AC Deluxe Interior 6', 'F. Namah AC Deluxe', '/assets/hotel/namah-deluxe/namah-6.jpg', 'Namah AC Deluxe overview', 'Official Namah AC Deluxe gallery', 'namah-deluxe', 0, 6],

    ['HAP-G-01', '1775802748.png', 'OM Non-AC Room Primary', 'G. OM Non-AC Room', '/assets/hotel/om-non-ac/om-1.png', 'OM Non-AC Room at Hotel Ananda Pashupati', '6 second-floor OM Non-AC rooms', 'om-non-ac', 1, 1],

    ['HAP-H-01', '1614150877.jpg', 'Ashram Dormitory Primary', 'H. Ashram Dormitory', '/assets/hotel/ashram-dorm/ashram-1.jpg', 'Ashram Dormitory shared pilgrim beds', '22-bed shared sanctuary dormitory', 'ashram-dorm', 1, 1],
    ['HAP-H-02', '1614150933.jpg', 'Ashram Dormitory Beds 2', 'H. Ashram Dormitory', '/assets/hotel/ashram-dorm/ashram-2.jpg', 'Ashram Dormitory clean bedding row', 'Official Ashram Dormitory gallery', 'ashram-dorm', 0, 2],
    ['HAP-H-03', '1614150957.jpg', 'Ashram Dormitory Room 3', 'H. Ashram Dormitory', '/assets/hotel/ashram-dorm/ashram-3.jpg', 'Ashram Dormitory shared space', 'Official Ashram Dormitory gallery', 'ashram-dorm', 0, 3],
    ['HAP-H-04', '1617619552.jpg', 'Ashram Dormitory View 4', 'H. Ashram Dormitory', '/assets/hotel/ashram-dorm/ashram-4.jpg', 'Ashram Dormitory overview', 'Official Ashram Dormitory gallery', 'ashram-dorm', 0, 4],

    ['HAP-J-01', '1614151803.jpg', 'Parikar Pure Vegetarian Restaurant', 'J. Restaurant and dining', '/assets/hotel/parikar/parikar-1.jpg', 'Parikar 100% Pure Vegetarian Restaurant dining hall', 'Parikar Pure Vegetarian dining', null, 1, 1],
    ['HAP-J-02', '1614151813.jpg', 'Parikar Dining Hall 2', 'J. Restaurant and dining', '/assets/hotel/parikar/parikar-2.jpg', 'Parikar Restaurant interior seating', 'Family and group dining', null, 0, 2],
    ['HAP-J-03', '1614151824.jpg', 'Parikar Buffet & Service', 'J. Restaurant and dining', '/assets/hotel/parikar/parikar-3.jpg', 'Parikar Restaurant buffet setup', 'Satvik & vegetarian meals', null, 0, 3],
    ['HAP-J-04', '1614151835.jpg', 'Parikar Dining View 4', 'J. Restaurant and dining', '/assets/hotel/parikar/parikar-4.jpg', 'Parikar Restaurant tables', '100% pure vegetarian kitchen', null, 0, 4],

    ['HAP-L-01', '1681465214.jpeg', 'Parikar Wellness & Spa Center', 'L. Spa', '/assets/hotel/spa/spa-1.jpeg', 'Parikar Wellness Center & Spa interior', 'Spa, sauna, steam & restorative therapies', null, 1, 1],
    ['HAP-L-02', '1681465256.jpeg', 'Spa Treatment Room', 'L. Spa', '/assets/hotel/spa/spa-2.jpeg', 'Parikar Spa treatment suite', 'Official Wellness Center gallery', null, 0, 2],
    ['HAP-L-03', '1681465270.jpeg', 'Spa Relaxation Facility', 'L. Spa', '/assets/hotel/spa/spa-3.jpeg', 'Parikar Spa relaxation lounge', 'Official Wellness Center gallery', null, 0, 3],
    ['HAP-L-04', '1681465470.jpeg', 'Spa Hydro & Steam Suite', 'L. Spa', '/assets/hotel/spa/spa-4.jpeg', 'Parikar Spa hydro wellness', 'Official Wellness Center gallery', null, 0, 4],

    ['HAP-M-01', '1705518219.jpeg', 'Yoga & Meditation Center', 'M. Yoga', '/assets/hotel/yoga/yoga-1.jpeg', 'Dedicated Yoga and Meditation studio', 'Yoga & mindfulness sessions', null, 1, 1],
    ['HAP-M-02', '1705518235.jpeg', 'Yoga Session Hall', 'M. Yoga', '/assets/hotel/yoga/yoga-2.jpeg', 'Yoga practice room at Hotel Ananda Pashupati', 'Morning & retreat yoga', null, 0, 2],
    ['HAP-M-03', '1614154291.jpg', 'Meditation Hall View 1', 'M. Yoga', '/assets/hotel/yoga/meditation-1.jpg', 'Meditation Hall for spiritual & Reiki sessions', 'Meditation & spiritual stillness', null, 0, 3],
    ['HAP-M-04', '1614154300.jpg', 'Meditation Hall View 2', 'M. Yoga', '/assets/hotel/yoga/meditation-2.jpg', 'Quiet meditation sanctuary', 'Official Meditation Hall gallery', null, 0, 4],

    ['HAP-N-01', '1681127037.jpeg', 'Grand Banquet Hall Setup', 'N. Banquet', '/assets/hotel/banquet/banquet-1.jpeg', 'Hotel Ananda Pashupati Banquet Hall', 'Weddings, receptions, conferences & spiritual gatherings', null, 1, 1],
    ['HAP-N-02', '1681127058.jpeg', 'Banquet Hall Seating', 'N. Banquet', '/assets/hotel/banquet/banquet-2.jpeg', 'Banquet Hall celebratory setup', 'Official Banquet Hall gallery', null, 0, 2],
    ['HAP-N-03', '1614152023.jpg', 'Banquet Event Space', 'N. Banquet', '/assets/hotel/banquet/banquet-3.jpg', 'Banquet celebration setup', 'Official Banquet Hall gallery', null, 0, 3],
    ['HAP-N-04', '1614152069.jpg', 'Banquet Catering Hall', 'N. Banquet', '/assets/hotel/banquet/banquet-4.jpg', 'Banquet event dining arrangement', '100% Pure Veg catering', null, 0, 4],

    ['HAP-O-01', '1614154417.jpg', 'Executive Boardroom Primary', 'O. Boardroom', '/assets/hotel/boardroom/boardroom-1.jpg', 'Executive Boardroom at Hotel Ananda Pashupati', 'Confidential meetings & corporate briefings', null, 1, 1],
    ['HAP-O-02', '1614154427.jpg', 'Executive Boardroom Table', 'O. Boardroom', '/assets/hotel/boardroom/boardroom-2.jpg', 'Boardroom conference seating', 'Official Boardroom gallery', null, 0, 2],
    ['HAP-O-03', '1614154438.jpg', 'Executive Boardroom View 3', 'O. Boardroom', '/assets/hotel/boardroom/boardroom-3.jpg', 'Boardroom presentation arrangement', 'Official Boardroom gallery', null, 0, 3],
    ['HAP-O-04', '1659845276.jpeg', 'Boardroom Gallery View 4', 'O. Boardroom', '/assets/hotel/boardroom/boardroom-4.jpeg', 'Boardroom interior gallery', 'Official Boardroom gallery', null, 0, 4],

    ['HAP-Q-01', '1659845106.jpg', 'Rooftop View Panorama', 'Q. Rooftop and views', '/assets/hotel/rooftop/rooftop-1.jpg', 'Hotel Ananda Pashupati rooftop terrace view', 'Panoramic views over Pashupati area', null, 1, 1],
    ['HAP-Q-02', '1659845642.jpeg', 'Rooftop Terrace 2', 'Q. Rooftop and views', '/assets/hotel/rooftop/rooftop-2.jpeg', 'Rooftop dining and open sky terrace', 'Official Rooftop gallery', null, 0, 2],
    ['HAP-Q-03', '1659845683.jpeg', 'Rooftop Terrace 3', 'Q. Rooftop and views', '/assets/hotel/rooftop/rooftop-3.jpeg', 'Evening view from hotel rooftop', 'Official Rooftop gallery', null, 0, 3],

    ['HAP-S-01', '1705519097.png', 'Sacred Pashupatinath Temple', 'S. Spiritual and local experiences', '/assets/hotel/spiritual/pashupati-1.png', 'Pashupatinath Temple complex near Hotel Ananda Pashupati', 'Approx. 450m walk from hotel', null, 1, 1],
    ['HAP-S-02', '1705519360.jpeg', 'Pashupatinath Evening Aarati & Temple', 'S. Spiritual and local experiences', '/assets/hotel/spiritual/pashupati-2.jpeg', 'Pashupatinath Temple heritage architecture', 'Daily Darshan & Bagmati Aarati', null, 0, 2],
    ['HAP-S-03', '1618134286.jpeg', 'Tirtha Yatra Pilgrimage Tours', 'S. Spiritual and local experiences', '/assets/hotel/spiritual/tirtha-1.jpeg', 'Tirtha Yatra pilgrimage tour assistance', 'Guided sacred circuits across Nepal', null, 0, 3],
    ['HAP-S-04', '1618133889.jpeg', 'Travel & Airport Transfers', 'S. Spiritual and local experiences', '/assets/hotel/spiritual/travel-1.jpeg', 'Hotel Ananda Pashupati Travel & Tours desk', 'Domestic/international ticketing & transfers', null, 0, 4],
  ];

  for (const a of assets) {
    insM.run(...a);
  }
}

function seedInitialData(): void {
  const existingHotel = db.prepare('SELECT id FROM hotel_settings WHERE id = 1').get();
  if (!existingHotel) {
    db.prepare(`
      INSERT INTO hotel_settings (
        id, name, tagline, address, city, country,
        phone_primary, phone_secondary, phone_front_desk, whatsapp, email, website,
        timezone, currency, checkin_time, checkout_time,
        tax_rate_percent, service_charge_percent, tax_requires_confirmation,
        wifi_ssid, wifi_instructions, latitude, longitude,
        pashupatinath_distance_m, airport_distance_km
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      1,
      'Hotel Ananda Pashupati',
      '100% Pure Vegetarian Hospitality Near Pashupatinath',
      'Tilganga-08, Pashupatinath Area (Beside Tilganga Eye Hospital)',
      'Kathmandu',
      'Nepal',
      '+977-9802321916',
      '+977-9802311738',
      '+977-9802311758',
      '+9779802321916',
      'info@hotelanand.com',
      'https://hotelanand.com',
      'Asia/Kathmandu',
      'NPR',
      '12:00',
      '12:00',
      13.0,
      0.0,
      0,
      'Ananda_Guest_WiFi',
      'Connect to Ananda_Guest_WiFi and request your room Wi-Fi passcode at Reception (+977-9802311758).',
      27.7073,
      85.3497,
      450,
      1.0
    );
  }

  const roomTypeCount = (db.prepare('SELECT COUNT(*) as c FROM room_types').get() as { c: number }).c;
  if (roomTypeCount === 0) {
    const insertRT = db.prepare(`
      INSERT INTO room_types (
        id, slug, code, name_json, subtitle_json, description_json,
        base_rate_npr, extra_adult_npr, extra_child_npr,
        max_adults, max_children, max_occupancy, bed_configuration,
        area_sqm, area_verified, rate_verified, confirmation_notes,
        bathroom_features, seating_area, entertainment,
        has_ac, amenities_json, images_json, featured, requires_confirmation, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertRT.run(
      'pashupati-suite', 'pashupati-suite', 'PS',
      JSON.stringify({ en: 'Pashupati Suite', ne: 'पशुपति सुइट', hi: 'पशुपति सुइट' }),
      JSON.stringify({ en: 'Flagship Suite with Separate Living, Dining & Private Zones', ne: 'छुट्टै बैठक र भोजन कक्ष सहितको प्रमुख सुइट', hi: 'अलग लिविंग और डाइनिंग क्षेत्र के साथ प्रमुख सुइट' }),
      JSON.stringify({
        en: 'Our Pashupati Suite is designed for guests and dignitaries seeking expansive comfort beside sacred Pashupatinath. Uniquely appointed with Nepalese art and artifacts, offering a spacious living area, dining arrangement, and separate zones for official and private use.',
        ne: 'पवित्र पशुपतिनाथको सान्निध्यमा फराकिलो बैठक, भोजन व्यवस्था र निजी तथा औपचारिक क्षेत्र सहितको प्रमुख पशुपति सुइट।',
        hi: 'पावन पशुपतिनाथ के समीप कलाकृतियों, विशाल लिविंग एरिया, डाइनिंग और निजी एवं आधिकारिक क्षेत्रों के साथ हमारा प्रमुख पशुपति सुइट।',
      }),
      12000, 1800, 900, 3, 2, 4, 'Suite King Bed + Separate Living & Dining Lounge',
      48, 1, 1, '',
      'Private Bathroom & Toilet', 'Separate Living & Dining Arrangement', 'LED TV · High-Speed Wi-Fi',
      1,
      JSON.stringify(['Air Conditioning', 'Separate Living & Dining', 'Free Wi-Fi', 'LED TV', 'Private Bathroom', 'Toilet', 'Seating Area']),
      JSON.stringify(OFFICIAL_ROOM_GALLERIES['pashupati-suite']),
      1, 0, 1
    );

    insertRT.run(
      'kutumba-family', 'kutumba-family', 'KF',
      JSON.stringify({ en: 'Kutumba (Family Room)', ne: 'कुटुम्ब (पारिवारिक कोठा)', hi: 'कुटुंब (फैमिली रूम)' }),
      JSON.stringify({ en: 'Spacious Family Room with Living Area & Private Balcony', ne: 'निजी बाल्कोनी र बैठक क्षेत्र सहितको पारिवारिक कोठा', hi: 'निजी बालकनी और लिविंग एरिया वाला विशाल पारिवारिक कमरा' }),
      JSON.stringify({
        en: 'Our Kutumba Family Room combines generous space for families and dignitaries with a spacious living area, private balcony, dining arrangement, and separate areas for official and private comfort.',
        ne: 'परिवार र समूहहरूका लागि निजी बाल्कोनी, बैठक कक्ष र भोजन व्यवस्था सहितको फराकिलो कुटुम्ब पारिवारिक कोठा।',
        hi: 'परिवारों और अतिथियों के लिए विशाल लिविंग एरिया, निजी बालकनी और डाइनिंग व्यवस्था के साथ कुटुंब फैमिली रूम।',
      }),
      5500, 1100, 600, 4, 2, 5, '1 King Bed + Family Twin Setup & Private Balcony',
      38, 1, 1, '',
      'Private Modern Bathroom', 'Living Area, Dining & Private Balcony', 'LED TV · Free Wi-Fi · In-room Safe',
      1,
      JSON.stringify(['Air Conditioning', 'Private Balcony', 'Seating & Dining Area', 'LED TV', 'Free Wi-Fi', 'In-Room Safe', 'Private Bathroom']),
      JSON.stringify(OFFICIAL_ROOM_GALLERIES['kutumba-family']),
      1, 0, 2
    );

    insertRT.run(
      'namah-deluxe', 'namah-deluxe', 'ND',
      JSON.stringify({ en: 'Namah (AC Deluxe)', ne: 'नमः (एसी डिलक्स)', hi: 'नमः (एसी डीलक्स)' }),
      JSON.stringify({ en: '58 Air-Conditioned Deluxe Rooms · Double or 2 Twin Beds', ne: '५८ वातानुकूलित डिलक्स कोठा · डबल वा ट्विन बेड', hi: '58 वातानुकूलित डीलक्स कमरे · डबल या 2 ट्विन बेड' }),
      JSON.stringify({
        en: 'Our 58 Namah AC Deluxe rooms blend contemporary comfort with our peaceful spiritual setting. Each room features upholstered headboards, Double Bed or 2 Twin Beds, table and sofa, desk and chair, LED TV, Wi-Fi connectivity, and a modern bathroom.',
        ne: 'आधुनिक सुविधा र शान्त वातावरण भएको हाम्रा ५८ नमः एसी डिलक्स कोठामा डबल वा २ ट्विन बेड, सोफा, टेबल, एलईडी टिभी र वाइफाइ उपलब्ध छ।',
        hi: 'हमारे 58 नमः एसी डीलक्स कमरों में डबल या 2 ट्विन बेड, सोफा, टेबल, डेस्क, एलईडी टीवी, वाई-फाई और आधुनिक बाथरूम की सुविधा है।',
      }),
      4480, 950, 500, 2, 1, 3, '1 Double Bed or 2 Twin Beds',
      26, 1, 1, '',
      'Modern Private Bathroom', 'Table, Sofa, Desk & Chair', 'LED TV · Free Wi-Fi · In-room Safe',
      1,
      JSON.stringify(['Air Conditioning', '1 Double or 2 Twin Beds', 'Table & Sofa', 'LED TV', 'Free Wi-Fi', 'In-Room Safe', 'Private Bathroom']),
      JSON.stringify(OFFICIAL_ROOM_GALLERIES['namah-deluxe']),
      1, 0, 3
    );

    insertRT.run(
      'om-non-ac', 'om-non-ac', 'OM',
      JSON.stringify({ en: 'ॐ (OM - Non-AC Room)', ne: 'ॐ (नन-एसी कोठा)', hi: 'ॐ (नॉन-एसी रूम)' }),
      JSON.stringify({ en: '6 Peaceful Second-Floor Non-AC Rooms with Ceiling Fan', ne: 'दोस्रो तलाका ६ शान्त नन-एसी कोठा', hi: 'दूसरी मंजिल पर स्थित 6 शांत नॉन-एसी कमरे' }),
      JSON.stringify({
        en: 'Our 6 OM (Non-AC) rooms are located on the second floor—simple, clean, naturally ventilated sanctuary rooms equipped with ceiling fan, private bathroom, and complimentary Wi-Fi.',
        ne: 'दोस्रो तलामा अवस्थित ६ वटा ॐ नन-एसी कोठामा सिलिङ फ्यान, निजी बाथरूम र नि:शुल्क वाइफाइ सुविधा छ।',
        hi: 'दूसरी मंजिल पर स्थित हमारे 6 ॐ (नॉन-एसी) कमरे पंखे, निजी बाथरूम और मुफ्त वाई-फाई के साथ शांत प्रवास प्रदान करते हैं।',
      }),
      2700, 700, 400, 2, 1, 2, '1 Double Bed or 2 Twin Beds (2nd Floor Non-AC)',
      20, 1, 1, '',
      'Private Bathroom', 'Quiet Second-Floor Setting', 'Free Wi-Fi',
      0,
      JSON.stringify(['Ceiling Fan (Non-AC)', 'Private Bathroom', 'Free Wi-Fi', '2nd Floor Location']),
      JSON.stringify(OFFICIAL_ROOM_GALLERIES['om-non-ac']),
      0, 0, 4
    );

    insertRT.run(
      'ashram-dorm', 'ashram-dorm', 'AS',
      JSON.stringify({ en: 'Ashram (Dormitory Beds)', ne: 'आश्रम (डर्मिटरी बेड)', hi: 'आश्रम (डॉर्मिटरी बेड)' }),
      JSON.stringify({ en: '22 Shared Pilgrim & Group Sanctuary Beds', ne: 'तीर्थयात्री र समूहका लागि २२ साझा बेड', hi: 'तीर्थयात्रियों और समूहों के लिए 22 साझा बेड' }),
      JSON.stringify({
        en: 'With 22 beds, our Ashram Dormitory is planned for pilgrimage groups, volunteers, and budget travelers spending the day at Pashupatinath and around Kathmandu. Equipped with ceiling fans, Wi-Fi, seating area, and clean sanitized toilets.',
        ne: 'पशुपतिनाथ दर्शन र समूह यात्राका लागि २२ बेड क्षमताको आश्रम डर्मिटरी — शान्त र सुरक्षित साझा आवास।',
        hi: '22 बेड वाला आश्रम डॉर्मिटरी तीर्थयात्रियों और समूहों के लिए शांत एवं सुरक्षित साझा आवास प्रदान करता है।',
      }),
      950, 0, 0, 1, 0, 1, 'Single Bed (22 Dormitory Beds Total)',
      12, 1, 1, '',
      'Clean Sanitized Shared Toilets', 'Shared Seating Area', 'Free Wi-Fi · Ceiling Fans',
      0,
      JSON.stringify(['Ceiling Fans', 'Free Wi-Fi', 'Sanitized Toilets', 'Seating Area', 'Single Occupancy Per Bed']),
      JSON.stringify(OFFICIAL_ROOM_GALLERIES['ashram-dorm']),
      0, 0, 5
    );
  }

  const roomCount = (db.prepare('SELECT COUNT(*) as c FROM rooms').get() as { c: number }).c;
  if (roomCount === 0) {
    const insertRoom = db.prepare(`INSERT INTO rooms (room_number, room_type_id, floor, status, notes) VALUES (?, ?, ?, ?, ?)`);
    const inventory: [string, string, number, string, string][] = [
      ['101', 'ashram-dorm', 1, 'available', 'Ashram Bed Wing 1'],
      ['102', 'ashram-dorm', 1, 'available', 'Ashram Bed Wing 2'],
      ['103', 'ashram-dorm', 1, 'available', 'Ashram Bed Wing 3'],
      ['104', 'ashram-dorm', 1, 'available', 'Ashram Bed Wing 4'],
      ['201', 'om-non-ac', 2, 'available', 'Second floor non-AC'],
      ['202', 'om-non-ac', 2, 'available', 'Second floor non-AC'],
      ['203', 'om-non-ac', 2, 'available', 'Second floor non-AC'],
      ['204', 'om-non-ac', 2, 'available', 'Second floor non-AC'],
      ['205', 'om-non-ac', 2, 'available', 'Second floor non-AC'],
      ['301', 'namah-deluxe', 3, 'available', 'Double configuration'],
      ['302', 'namah-deluxe', 3, 'available', 'Double configuration'],
      ['303', 'namah-deluxe', 3, 'available', '2 Twin beds'],
      ['304', 'namah-deluxe', 3, 'available', 'Double configuration'],
      ['305', 'namah-deluxe', 3, 'available', '2 Twin beds'],
      ['306', 'namah-deluxe', 3, 'available', 'Double configuration'],
      ['401', 'kutumba-family', 4, 'available', 'Corner family room with balcony'],
      ['402', 'kutumba-family', 4, 'available', 'Family balcony wing'],
      ['403', 'kutumba-family', 4, 'available', 'Family balcony wing'],
      ['501', 'pashupati-suite', 5, 'available', 'Pashupati Suite'],
      ['502', 'pashupati-suite', 5, 'available', 'Pashupati Suite'],
    ];
    for (const r of inventory) insertRoom.run(...r);
  }

  const rpCount = (db.prepare('SELECT COUNT(*) as c FROM rate_plans').get() as { c: number }).c;
  if (rpCount === 0) {
    const insertRP = db.prepare(`
      INSERT INTO rate_plans (id, code, name_json, description_json, multiplier, flat_addon_npr, includes_breakfast, refundable, min_stay, max_stay, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertRP.run(
      'room-only', 'RO',
      JSON.stringify({ en: 'Standard Room Rate', ne: 'सामान्य कोठा दर', hi: 'स्टैंडर्ड रूम रेट' }),
      JSON.stringify({ en: 'Accommodation only with complimentary high-speed Wi-Fi and 24-hour reception.', ne: 'नि:शुल्क वाइफाइ र २४ घण्टा रिसेप्सन सहितको कोठा आवास।', hi: 'मुफ्त वाई-फाई और 24 घंटे रिसेप्शन सहायता सहित कमरे का आवास।' }),
      1.0, 0, 0, 1, 1, 30, 1
    );
    insertRP.run(
      'bed-breakfast', 'BB',
      JSON.stringify({ en: 'With Parikar Pure Veg Breakfast', ne: 'परिकर शुद्ध शाकाहारी नास्ता सहित', hi: 'परिकर शुद्ध शाकाहारी नाश्ते सहित' }),
      JSON.stringify({ en: 'Includes morning 100% pure vegetarian Satvik buffet/à la carte breakfast at Parikar Restaurant (07:00–10:00).', ne: 'परिकर रेस्टुरेन्टमा बिहानी १००% शुद्ध शाकाहारी सात्विक नास्ता (०७:००–१०:००) समावेश।', hi: 'परिकर रेस्तरां में सुबह का 100% शुद्ध शाकाहारी सात्विक नाश्ता (07:00–10:00) शामिल।' }),
      1.0, 500, 1, 1, 1, 30, 1
    );
    insertRP.run(
      'non-refundable', 'NRF',
      JSON.stringify({ en: 'Advance Saver (Non-Refundable)', ne: 'अग्रिम सेभर (गैर-फिर्ता योग्य)', hi: 'एडवांस सेवर (नॉन-रिफंडेबल)' }),
      JSON.stringify({ en: '10% direct-booking savings for confirmed non-refundable reservations.', ne: 'पुष्टि गरिएको गैर-फिर्ता योग्य बुकिङमा १०% प्रत्यक्ष छुट।', hi: 'पुष्ट नॉन-रिफंडेबल बुकिंग पर 10% की सीधी बचत।' }),
      0.9, 0, 0, 0, 1, 30, 1
    );
  }

  const promoCount = (db.prepare('SELECT COUNT(*) as c FROM promotions').get() as { c: number }).c;
  if (promoCount === 0) {
    db.prepare(`INSERT INTO promotions (code, title, discount_percent, valid_from, valid_to, min_nights, usage_limit, requires_confirmation, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      'ANANDA10', 'Direct Website Welcome Benefit', 10, '2025-01-01', '2028-12-31', 1, 500, 0, 1
    );
    db.prepare(`INSERT INTO promotions (code, title, discount_percent, valid_from, valid_to, min_nights, usage_limit, requires_confirmation, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      'PILGRIM15', 'Extended Pilgrimage Stay (3+ Nights)', 15, '2025-01-01', '2028-12-31', 3, 250, 0, 1
    );
  }

  const menuCount = (db.prepare('SELECT COUNT(*) as c FROM restaurant_menu_items').get() as { c: number }).c;
  if (menuCount === 0) {
    const insertMenu = db.prepare(`
      INSERT INTO restaurant_menu_items (category, name_json, description_json, price_npr, is_pure_veg, no_onion_garlic, allergens_json, timing, available, image_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const parikarItems: [string, Record<'en' | 'ne' | 'hi', string>, Record<'en' | 'ne' | 'hi', string>, number, number, string[], string, string][] = [
      [
        'Breakfast',
        { en: 'Parikar Satvik Morning Nashta Platter', ne: 'परिकर सात्विक बिहानी नास्ता', hi: 'परिकर सात्विक मॉर्निंग नाश्ता प्लैटर' },
        { en: 'Hot poori-bhaji, seasonal fruit bowl, roasted poha, and masala chai prepared without onion or garlic.', ne: 'तातो पुरी-भाजी, फलफूल, पोहा र मसला चिया (प्याज-लसुन रहित)।', hi: 'ताज़ा पूरी-भाजी, मौसमी फल, पोहा और मसाला चाय (बिना प्याज-लहसुन)।' },
        450, 1, ['Gluten', 'Dairy'], 'Breakfast (07:00 - 10:00)', '/assets/hotel/parikar/parikar-1.jpg',
      ],
      [
        'Breakfast',
        { en: 'Aloo Paratha & Homemade Curd', ne: 'आलु पराठा र दही', hi: 'आलू पराठा और ताज़ा दही' },
        { en: 'Two whole-wheat griddle parathas stuffed with spiced potato, served with fresh dahi and mango pickle.', ne: 'दुई वटा तातो आलु पराठा, ताजा दही र अचार।', hi: 'दो गर्म आलू पराठे, घर का ताज़ा दही और अचार।' },
        320, 1, ['Gluten', 'Dairy'], 'Breakfast (07:00 - 10:00)', '/assets/hotel/parikar/parikar-2.jpg',
      ],
      [
        'Signature Thali',
        { en: 'Parikar Royal Paneer Thali (No Onion / No Garlic)', ne: 'परिकर रोयल पनिर थाली (सात्विक)', hi: 'परिकर रॉयल पनीर थाली (बिना प्याज-लहसुन)' },
        { en: 'Paneer Makhani, Dal Tadka, seasonal sabzi, jeera rice, 2 tandoori rotis, raita, papad & sweet.', ne: 'पनिर मखनी, दाल तड्का, मौसमी तरकारी, जिरा राइस, २ रोटी, रायता, पापड र मिठाई।', hi: 'पनीर मखनी, दाल तड़का, मौसमी सब्जी, जीरा राइस, 2 रोटी, रायता, पापड़ और मिठाई।' },
        680, 1, ['Dairy', 'Gluten'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-1.jpg',
      ],
      [
        'Signature Thali',
        { en: 'Pashupati Executive Pure-Veg Thali', ne: 'पशुपति कार्यकारी शुद्ध शाकाहारी थाली', hi: 'पशुपति एग्जीक्यूटिव शुद्ध शाकाहारी थाली' },
        { en: 'Balanced Nepalese and North Indian vegetarian thali with dal, two curries, pulao, roti, salad & dessert.', ne: 'दाल, दुई तरकारी, पुलाउ, रोटी, सलाद र मिठाई सहितको पूर्ण शाकाहारी थाली।', hi: 'दाल, दो सब्जियां, पुलाव, रोटी, सलाद और मिठाई के साथ संपूर्ण शाकाहारी थाली।' },
        590, 0, ['Dairy', 'Gluten'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-3.jpg',
      ],
      [
        'Satvik Special',
        { en: 'Satvik Lunch Platter (No Onion / No Garlic)', ne: 'सात्विक लन्च थाली (प्याज-लसुन रहित)', hi: 'सात्विक लंच प्लैटर (बिना प्याज-लहसुन)' },
        { en: 'Temple-grade pure vegetarian meal prepared strictly without onion and garlic in dedicated Satvik cookware.', ne: 'प्याज र लसुन बिना शुद्ध सात्विक भाँडामा पकाइएको मन्दिर-स्तरीय भोजन।', hi: 'बिना प्याज और लहसुन के अलग सात्विक बर्तनों में तैयार शुद्ध भोजन।' },
        420, 1, ['Dairy', 'Gluten'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-2.jpg',
      ],
      [
        'Satvik Special',
        { en: 'Ghee Khichdi, Gujarati Kadhi & Papad', ne: 'घ्यू खिचडी, कढी र पापड', hi: 'देसी घी खिचड़ी, कढ़ी और पापड़' },
        { en: 'Comforting moong-dal rice khichdi tempered with pure cow ghee and cumin alongside soothing spiced kadhi.', ne: 'शुद्ध गाईको घ्यूमा पकाइएको मुग दाल खिचडी र कढी।', hi: 'शुद्ध देसी घी में बनी मूंग दाल खिचड़ी और स्वादिष्ट कढ़ी।' },
        360, 1, ['Dairy'], 'All Day (07:00 - 22:00)', '/assets/hotel/parikar/parikar-4.jpg',
      ],
      [
        'Nepalese Specialties',
        { en: 'Parikar Vegetable MO:MO (10 pcs)', ne: 'परिकर भेज म:म: (१० पिस)', hi: 'परिकर वेज मोमो (10 पीस)' },
        { en: 'Steamed Himalayan vegetable & paneer dumplings served with roasted tomato-sesame achar.', ne: 'ताजा भेज र पनिर म:म: गोलभेडा-तिलको अचार सहित।', hi: 'ताज़ी सब्जियों और पनीर से बने भाप वाले मोमो, टमाटर-तिल की चटनी के साथ।' },
        320, 0, ['Gluten'], 'All Day (07:00 - 22:00)', '/assets/hotel/parikar/parikar-3.jpg',
      ],
      [
        'Nepalese Specialties',
        { en: 'Traditional Nepali Veg Dal-Bhat-Tarkari', ne: 'परम्परागत नेपाली शाकाहारी दाल-भात-तरकारी', hi: 'पारंपरिक नेपाली शाकाहारी दाल-भात-तरकारी' },
        { en: 'Steamed Basmati rice, jimbu-tempered black lentil dal, saag, aloo-tarkari, gundruk achar & ghee.', ne: 'बासमती चामल, जिम्बु झानेको दाल, साग, तरकारी, गुन्द्रुक र घ्यू।', hi: 'बासमती चावल, जिम्बू तड़का दाल, साग, सब्जी, अचार और देसी घी।' },
        480, 1, ['Dairy'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-2.jpg',
      ],
      [
        'Indian Main Course',
        { en: 'Daal Makhani & Vegetarian Biryani', ne: 'दाल मखनी र भेज बिरयानी', hi: 'दाल मखनी और वेज बिरयानी' },
        { en: 'Slow-cooked black lentils finished with cream alongside fragrant saffron vegetable biryani and raita.', ne: 'धीमा आँचमा पकाइएको दाल मखनी, केसरिया भेज बिरयानी र रायता।', hi: 'धीमी आंच पर पकी दाल मखनी, केसर वेज बिरयानी और रायता।' },
        540, 0, ['Dairy'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-4.jpg',
      ],
      [
        'Indian Main Course',
        { en: 'Paneer Butter Masala & 2 Butter Naan', ne: 'पनिर बटर मसला र २ बटर नान', hi: 'पनीर बटर मसाला और 2 बटर नान' },
        { en: 'Cottage cheese simmered in creamy tomato-cashew gravy served with freshly baked clay-oven butter naan.', ne: 'टमाटर-काजुको ग्रेभीमा पकाइएको पनिर बटर मसला र तन्दुरी बटर नान।', hi: 'टमाटर-काजू की मखमली ग्रेवी में पनीर बटर मसाला और तंदूरी बटर नान।' },
        580, 0, ['Dairy', 'Gluten', 'Nuts'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-1.jpg',
      ],
      [
        'Beverages',
        { en: 'Nepali Masala Tea & Tulsi Herbal Infusion', ne: 'नेपाली मसला चिया र तुलसी हर्बल टी', hi: 'नेपाली मसाला चाय और तुलसी हर्बल चाय' },
        { en: 'Aromatic cardamom, ginger and Himalayan herb infusion brewed fresh to order.', ne: 'अदुवा, सुकमेल र तुलसी सहितको ताजा नेपाली मसला चिया।', hi: 'अदरक, इलायची और तुलसी की ताज़ी सुगंधित चाय।' },
        180, 1, ['Dairy'], 'All Day (07:00 - 22:00)', '/assets/hotel/parikar/parikar-1.jpg',
      ],
      [
        'Desserts',
        { en: 'Hot Gulab Jamun (2 pcs) / Kesar Kheer', ne: 'तातो गुलाब जामुन / केसर खिर', hi: 'गर्म गुलाब जामुन / केसर खीर' },
        { en: 'Classic Satvik Indian milk-solid dumplings in cardamom rose syrup or saffron rice pudding.', ne: 'इलाइची र गुलाब जलमा भिजाइएको तातो गुलाब जामुन वा केसरिया खिर।', hi: 'इलायची और गुलाब जल की चाशनी में गर्म गुलाब जामुन या केसर खीर।' },
        240, 1, ['Dairy', 'Nuts'], 'All Day (07:00 - 22:00)', '/assets/hotel/parikar/parikar-3.jpg',
      ],
    ];
    for (const [cat, nm, desc, price, satvik, allergens, timing, imgUrl] of parikarItems) {
      insertMenu.run(cat, JSON.stringify(nm), JSON.stringify(desc), price, 1, satvik, JSON.stringify(allergens), timing, 1, imgUrl);
    }
  }

  const cmsCount = (db.prepare('SELECT COUNT(*) as c FROM cms_sections').get() as { c: number }).c;
  if (cmsCount === 0) {
    const insertCms = db.prepare(`
      INSERT INTO cms_sections (id, page_slug, block_type, sort_order, visible, status, content_json)
      VALUES (?, ?, ?, ?, 1, 'published', ?)
    `);
    insertCms.run(
      'home-hero', 'home', 'hero', 1,
      JSON.stringify({
        en: {
          kicker: 'Tilganga-08, Pashupatinath Area · Beside Tilganga Eye Hospital · Kathmandu, Nepal',
          title: 'Nepal’s First 100% Pure Vegetarian Hotel Beside Sacred Pashupatinath',
          subtitle: 'Spacious rooms, Parikar 100% pure vegetarian restaurant, wellness spa, meditation & yoga center, banquet hall and boardroom—steps from Pashupatinath Temple and Tribhuvan International Airport.',
          ctaLabel: 'Check Availability & Book',
          image: '/assets/hotel/exterior/hero-facade-1.png',
        },
        ne: {
          kicker: 'तिलगङ्गा-०८, पशुपतिनाथ क्षेत्र · तिलगङ्गा आँखा अस्पताल नजिक · काठमाडौं, नेपाल',
          title: 'पवित्र पशुपतिनाथ नजिक नेपालको पहिलो १००% शुद्ध शाकाहारी होटल',
          subtitle: 'आरामदायी कोठा, परिकर १००% शुद्ध शाकाहारी रेस्टुरेन्ट, वेलनेस सेन्टर, योग र ध्यान हल, ब्याङ्क्वेट र बोर्डरुम सुविधा।',
          ctaLabel: 'कोठा उपलब्धता हेर्नुहोस्',
          image: '/assets/hotel/exterior/hero-facade-1.png',
        },
        hi: {
          kicker: 'तिलगंगा-08, पशुपतिनाथ क्षेत्र · तिलगंगा नेत्र अस्पताल के पास · काठमांडू, नेपाल',
          title: 'पावन पशुपतिनाथ के समीप नेपाल का पहला 100% शुद्ध शाकाहारी होटल',
          subtitle: 'विशाल कमरे, परिकर 100% शुद्ध शाकाहारी रेस्तरां, वेलनेस सेंटर, योग व ध्यान हॉल, बैंक्वेट हॉल और बोर्डरूम।',
          ctaLabel: 'उपलब्धता देखें और बुक करें',
          image: '/assets/hotel/exterior/hero-facade-1.png',
        },
      })
    );
    insertCms.run(
      'home-about', 'home', 'image_text', 2,
      JSON.stringify({
        en: {
          heading: 'Peaceful Pure Vegetarian Hospitality Steps from Pashupatinath & Airport',
          body: 'Hotel Ananda Pashupati welcomes pilgrims, families, corporate guests, and international travelers to Tilganga-08, Kathmandu—within walking distance of Pashupatinath Temple and minutes from Tribhuvan International Airport.',
          note: '',
          image: '/assets/hotel/exterior/exterior-building-2.jpg',
        },
        ne: {
          heading: 'पशुपतिनाथ र विमानस्थल नजिक शान्त शुद्ध शाकाहारी आतिथ्य',
          body: 'तिलगङ्गा-०८, काठमाडौंमा अवस्थित होटल आनन्द पशुपतिमा तीर्थयात्री, परिवार र यात्रुहरूका लागि शान्त बसाइ र शुद्ध शाकाहारी भोजन उपलब्ध छ।',
          note: '',
          image: '/assets/hotel/exterior/exterior-building-2.jpg',
        },
        hi: {
          heading: 'पशुपतिनाथ और एयरपोर्ट के पास शांत शुद्ध शाकाहारी आतिथ्य',
          body: 'तिलगंगा-08, काठमांडू स्थित होटल आनंद पशुपति तीर्थयात्रियों, परिवारों और यात्रियों को शांत आवास और शुद्ध शाकाहारी भोजन प्रदान करता है।',
          note: '',
          image: '/assets/hotel/exterior/exterior-building-2.jpg',
        },
      })
    );
    insertCms.run(
      'home-testimonials', 'home', 'testimonials', 3,
      JSON.stringify({
        en: {
          items: [
            { author: 'Sapupudasain', origin: 'Verified Guest (hotelanand.com)', quote: 'Wonderful hospitality with beautiful and peaceful atmosphere. Staffs are well presented and helpful specially front desk. Being a vegetarian hotel food is fantastic.' },
            { author: 'Lionel M', origin: 'Verified Guest (hotelanand.com)', quote: 'One of the best hotel near Pashupatinath temple with lovely ambience, delicious vegetarian food, huge spaces inside and out plus great rooftop view.' },
            { author: 'Bindi K', origin: 'Verified Guest (hotelanand.com)', quote: 'Amazing hotel, with lovely friendly staff. Food is amazing and is very much satvic. Ambiance is amazing and very close to Pashupati Temple. Airport is just 5 min distance.' },
            { author: 'Sudhir kumar P', origin: 'Verified Guest (hotelanand.com)', quote: 'The best hotel near Pashupati nath temple, relaxing environment, the most important thing this hotel is pure veg and all staff are so polite.' },
          ],
        },
        ne: {
          items: [
            { author: 'Sapupudasain', origin: 'प्रमाणित अतिथि (hotelanand.com)', quote: 'शान्त वातावरण, सहयोगी फ्रन्ट डेस्क कर्मचारी र उत्कृष्ट शुद्ध शाकाहारी भोजन।' },
            { author: 'Lionel M', origin: 'प्रमाणित अतिथि (hotelanand.com)', quote: 'पशुपतिनाथ मन्दिर नजिकैको उत्कृष्ट होटल, मीठो शाकाहारी खाना र आकर्षक रूफटप दृश्य।' },
            { author: 'Bindi K', origin: 'प्रमाणित अतिथि (hotelanand.com)', quote: 'पशुपतिनाथ मन्दिर नजिकै सात्विक भोजन र विमानस्थलबाट मात्र ५ मिनेटको दूरी।' },
            { author: 'Sudhir kumar P', origin: 'प्रमाणित अतिथि (hotelanand.com)', quote: 'शान्त वातावरण, पूर्णतः शुद्ध शाकाहारी र अति विनम्र कर्मचारीहरू।' },
          ],
        },
        hi: {
          items: [
            { author: 'Sapupudasain', origin: 'सत्यापित अतिथि (hotelanand.com)', quote: 'सुंदर और शांत वातावरण के साथ उत्कृष्ट आतिथ्य और शानदार शुद्ध शाकाहारी भोजन।' },
            { author: 'Lionel M', origin: 'सत्यापित अतिथि (hotelanand.com)', quote: 'पशुपतिनाथ मंदिर के पास बेहतरीन होटल, स्वादिष्ट शाकाहारी भोजन और सुंदर रूफटॉप दृश्य।' },
            { author: 'Bindi K', origin: 'सत्यापित अतिथि (hotelanand.com)', quote: 'पशुपतिनाथ मंदिर के बहुत करीब अद्भुत सात्विक भोजन और मिलनसार स्टाफ।' },
            { author: 'Sudhir kumar P', origin: 'सत्यापित अतिथि (hotelanand.com)', quote: 'पूरी तरह शुद्ध शाकाहारी होटल, शांत वातावरण और बेहद विनम्र सेवा।' },
          ],
        },
      })
    );
    insertCms.run(
      'home-faq', 'home', 'faq', 4,
      JSON.stringify({
        en: {
          items: [
            { q: 'Where is Hotel Ananda Pashupati located?', a: 'Tilganga-08, Pashupatinath Area, Beside Tilganga Eye Hospital, Kathmandu, Nepal—within walking distance of Pashupatinath Temple and minutes from Tribhuvan International Airport.' },
            { q: 'Does Parikar serve 100% pure vegetarian and Satvik meals?', a: 'Yes. Hotel Ananda Pashupati is proud to be a 100% pure vegetarian hotel with Parikar Vegetarian Restaurant preparing Satvik meals without onion or garlic.' },
            { q: 'What room categories are available?', a: 'Pashupati Suite, Kutumba (Family Room), Namah (AC Deluxe — 58 rooms), ॐ OM (Non-AC Room — 6 rooms), and Ashram (Dormitory Beds — 22 beds).' },
            { q: 'How do I confirm group stays or airport pickups?', a: 'Select your dates in our online booking engine or reach Reservations directly via phone/WhatsApp at +977-9802321916 / +977-9802311738 or Front Desk +977-9802311758.' },
          ],
        },
        ne: {
          items: [
            { q: 'होटल आनन्द पशुपति कहाँ अवस्थित छ?', a: 'तिलगङ्गा-०८, पशुपतिनाथ क्षेत्र, तिलगङ्गा आँखा अस्पताल नजिक, काठमाडौं, नेपाल।' },
            { q: 'के परिकर रेस्टुरेन्ट १००% शुद्ध शाकाहारी छ?', a: 'हो, होटल आनन्द पशुपति १००% शुद्ध शाकाहारी होटल हो र प्याज-लसुन बिनाको सात्विक भोजन उपलब्ध छ।' },
            { q: 'होटलमा कस्ता कोठाहरू उपलब्ध छन्?', a: 'पशुपति सुइट, कुटुम्ब फेमिली रुम, ५८ नमः एसी डिलक्स कोठा, ६ ॐ नन-एसी कोठा र २२-बेड आश्रम डर्मिटोरी।' },
            { q: 'समूह बुकिङ वा एयरपोर्ट पिकअप कसरी बुक गर्ने?', a: 'अनलाइन बुकिङ वा रिजर्भेसन (+९७७-९८०२३२१९१६ / +९७७-९८०२३११७५८) मा सिधै सम्पर्क गर्न सक्नुहुन्छ।' },
          ],
        },
        hi: {
          items: [
            { q: 'होटल आनंद पशुपति कहाँ स्थित है?', a: 'तिलगंगा-08, पशुपतिनाथ क्षेत्र, तिलगंगा नेत्र अस्पताल के पास, काठमांडू, नेपाल।' },
            { q: 'क्या परिकर रेस्तरां 100% शुद्ध शाकाहारी है?', a: 'हाँ, होटल आनंद पशुपति 100% शुद्ध शाकाहारी है और बिना प्याज-लहसुन का सात्विक भोजन उपलब्ध है।' },
            { q: 'कौन-कौन से कमरा प्रकार उपलब्ध हैं?', a: 'पशुपति सुइट, कुटुंब फैमिली रूम, 58 नमः AC डीलक्स, 6 ॐ नॉन-AC कमरे और 22-बेड आश्रम डॉर्मिटरी।' },
            { q: 'ग्रुप बुकिंग या एयरपोर्ट पिकअप कैसे बुक करें?', a: 'ऑनलाइन बुकिंग इंजन या आरक्षण डेस्क (+977-9802321916 / +977-9802311758) पर सीधे संपर्क करें।' },
          ],
        },
      })
    );
  }

  // Seed all 28 required CMS pages for SEO & Page Management
  const pagesCount = (db.prepare('SELECT COUNT(*) as c FROM cms_pages').get() as { c: number }).c;
  if (pagesCount === 0) {
    const insPage = db.prepare(`INSERT INTO cms_pages (slug, title_json, seo_title_json, seo_description_json, status, requires_confirmation) VALUES (?, ?, ?, ?, 'published', ?)`);
    const pageDefs: [string, string, string, string, number][] = [
      ['home', 'Home', 'होटल पशुपति — मुख्य पृष्ठ', 'मुख्य पृष्ठ', 0],
      ['about', 'About Hotel', 'होटलको बारेमा', 'होटल के बारे में', 0],
      ['accommodation', 'Accommodation', 'आवास र कोठाहरू', 'आवास एवं कमरे', 0],
      ['room-detail', 'Individual Room Details', 'कोठाको विस्तृत जानकारी', 'कमरे का विवरण', 0],
      ['restaurant-parikar', 'Parikar Pure Veg Restaurant', 'परिकर शुद्ध शाकाहारी रेस्टुरेन्ट', 'परिकर शुद्ध शाकाहारी रेस्तरां', 0],
      ['dining-food', 'Dining & Satvik Food', 'भोजन र सात्विक परिकार', 'भोजन और सात्विक आहार', 0],
      ['parikar-spa', 'Parikar Spa & Wellness Center', 'परिकर स्पा र वेलनेस', 'परिकर स्पा और वेलनेस', 0],
      ['yoga', 'Yoga & Meditation Center', 'योग र ध्यान केन्द्र', 'योग और ध्यान केंद्र', 0],
      ['facilities', 'Hotel Facilities', 'होटलका सुविधाहरू', 'होटल सुविधाएं', 0],
      ['services', 'Hotel Services', 'होटल सेवाहरू', 'होटल सेवाएं', 0],
      ['gallery', 'Photo Gallery', 'फोटो ग्यालरी', 'फोटो गैलरी', 0],
      ['offers', 'Special Offers & Packages', 'विशेष अफर र प्याकेजहरू', 'विशेष ऑफ़र और पैकेज', 1],
      ['banquet', 'Banquet Hall', 'ब्याङ्क्वेट हल', 'बैंक्वेट हॉल', 0],
      ['boardroom', 'Executive Boardroom', 'बोर्डरुम', 'बोर्डरूम', 0],
      ['meetings', 'Meetings & Conferences', 'बैठक र सम्मेलन', 'मीटिंग और सम्मेलन', 0],
      ['group-accommodation', 'Group & Pilgrimage Stays', 'समूह र तीर्थयात्री आवास', 'समूह और तीर्थयात्री आवास', 0],
      ['spiritual-guide', 'Spiritual Guide', 'आध्यात्मिक मार्गदर्शिका', 'आध्यात्मिक मार्गदर्शिका', 0],
      ['pashupatinath-experiences', 'Pashupatinath Experiences', 'पशुपतिनाथ अनुभव र आरती', 'पशुपतिनाथ अनुभव और आरती', 0],
      ['local-attractions', 'Local Attractions & Tirtha Yatra', 'स्थानीय आकर्षण र तीर्थ यात्रा', 'स्थानीय आकर्षण और तीर्थ यात्रा', 0],
      ['location', 'Location & Directions', 'स्थान र मार्गनिर्देशन', 'स्थान और दिशा-निर्देश', 0],
      ['reviews', 'Guest Reviews', 'अतिथि समीक्षा', 'अतिथि समीक्षाएं', 0],
      ['faq', 'Frequently Asked Questions', 'बारम्बार सोधिने प्रश्नहरू', 'अक्सर पूछे जाने वाले प्रश्न', 0],
      ['contact', 'Contact & Reception', 'सम्पर्क र रिसेप्सन', 'संपर्क और रिसेप्शन', 0],
      ['booking', 'Visual Room Booking', 'कोठा बुकिङ', 'कमरा बुकिंग', 0],
      ['booking-confirmation', 'Booking Confirmation', 'बुकिङ पुष्टि', 'बुकिंग की पुष्टि', 0],
      ['privacy', 'Privacy Policy', 'गोपनीयता नीति', 'गोपनीयता नीति', 0],
      ['terms', 'Terms & Conditions', 'नियम र सर्तहरू', 'नियम और शर्तें', 0],
      ['cancellation', 'Cancellation Policy', 'रद्द गर्ने नीति', 'रद्दीकरण नीति', 1],
    ];
    const seoOverrides: Record<string, { title: Record<'en' | 'ne' | 'hi', string>; desc: Record<'en' | 'ne' | 'hi', string> }> = {
      home: {
        title: {
          en: 'Best Pure Veg Hotel in Nepal | Hotels in Nepal — Hotel Ananda Pashupati',
          ne: 'नेपालको उत्कृष्ट शुद्ध शाकाहारी होटल | होटल आनन्द पशुपति, काठमाडौं',
          hi: 'नेपाल का सर्वश्रेष्ठ शुद्ध शाकाहारी होटल | होटल आनंद पशुपति, काठमांडू',
        },
        desc: {
          en: 'Stay at Hotel Ananda Pashupati, top-rated 100% pure veg hotel in Nepal near Pashupatinath Temple (450m) & Kathmandu Airport (1km). Direct booking, Satvik dining, spa & yoga.',
          ne: 'पशुपतिनाथ मन्दिर (४५० मी) र त्रिभुवन विमानस्थल (१ किमी) नजिक नेपालको उत्कृष्ट शुद्ध शाकाहारी होटल — सिधा अनलाइन बुकिङ र सात्विक भोजन।',
          hi: 'पशुपतिनाथ मंदिर (450 मी) और काठमांडू एयरपोर्ट (1 किमी) के पास नेपाल का सर्वश्रेष्ठ शुद्ध शाकाहारी होटल — डायरेक्ट बुकिंग और सात्विक भोजन।',
        },
      },
      accommodation: {
        title: {
          en: 'Rooms & Suites | Veg Hotel in Nepal & Kathmandu Airport Stay — Hotel Ananda Pashupati',
          ne: 'कोठा र सुइटहरू | नेपालको शुद्ध शाकाहारी होटल — होटल आनन्द पशुपति',
          hi: 'कमरे एवं सुइट्स | नेपाल का शुद्ध शाकाहारी होटल — होटल आनंद पशुपति',
        },
        desc: {
          en: 'Compare Pashupati Suite, Kutumba Family Room, Namah AC Deluxe, OM Non-AC & Ashram Dormitory at Nepal top pure vegetarian hotel near Pashupatinath Temple.',
          ne: 'पशुपति सुइट, कुटुम्ब पारिवारिक कोठा, नमः डिलक्स र आश्रम डर्मिटरी सिधै उत्कृष्ट मूल्यमा बुक गर्नुहोस्।',
          hi: 'पशुपति सुइट, कुटुम्ब फैमिली रूम, नमः डीलक्स और आश्रम डॉर्मिटरी सीधे सर्वोत्तम दर पर बुक करें।',
        },
      },
      'restaurant-parikar': {
        title: {
          en: 'Parikar Pure Vegetarian & Satvik Restaurant in Kathmandu | Veg Hotel in Nepal',
          ne: 'परिकर शुद्ध शाकाहारी र सात्विक रेस्टुरेन्ट, काठमाडौं | होटल आनन्द पशुपति',
          hi: 'परिकर शुद्ध शाकाहारी एवं सात्विक रेस्तरां, काठमांडू | होटल आनंद पशुपति',
        },
        desc: {
          en: 'Dine at Parikar 100% pure veg Satvik & no-onion no-garlic restaurant near Pashupatinath Temple, Kathmandu. Book rooms or reserve tables online.',
          ne: 'पशुपतिनाथ मन्दिर नजिक १००% शुद्ध शाकाहारी सात्विक भोजन (लसुन-प्याज रहित विकल्प सहित) परिकर रेस्टुरेन्ट।',
          hi: 'पशुपतिनाथ मंदिर के पास 100% शुद्ध शाकाहारी सात्विक भोजन (बिना प्याज-लहसुन विकल्प सहित) परिकर रेस्तरां।',
        },
      },
      location: {
        title: {
          en: 'Location & Directions | Hotel Near Pashupatinath Temple & Kathmandu Airport',
          ne: 'स्थान र मार्गनिर्देशन | पशुपतिनाथ मन्दिर र विमानस्थल नजिक होटल',
          hi: 'स्थान और दिशा-निर्देश | पशुपतिनाथ मंदिर और काठमांडू एयरपोर्ट के पास होटल',
        },
        desc: {
          en: 'Tilganga-08, Kathmandu: 450m walk to Pashupatinath Temple, 1km from Tribhuvan International Airport, next to Tilganga Eye Hospital with 3D campus map.',
          ne: 'तिलगङ्गा-०८, काठमाडौं: पशुपतिनाथ मन्दिरबाट ४५० मी र विमानस्थलबाट १ किमी दूरीमा अवस्थित होटल आनन्द पशुपति।',
          hi: 'तिलगंगा-08, काठमांडू: पशुपतिनाथ मंदिर से 450 मी पैदल और एयरपोर्ट से 1 किमी दूरी पर होटल आनंद पशुपति।',
        },
      },
      booking: {
        title: {
          en: 'Direct Online Booking | Hotels in Nepal — Hotel Ananda Pashupati Kathmandu',
          ne: 'सिधा अनलाइन बुकिङ | नेपालको शुद्ध शाकाहारी होटल — होटल आनन्द पशुपति',
          hi: 'डायरेक्ट ऑनलाइन बुकिंग | नेपाल का शुद्ध शाकाहारी होटल — होटल आनंद पशुपति',
        },
        desc: {
          en: 'Book direct with instant confirmation, zero OTA commission, floor-matched Wi-Fi & 100% pure vegetarian Satvik hospitality near Pashupatinath Temple.',
          ne: 'तुरुन्त पुष्टिकरण, शून्य कमिसन र नि:शुल्क Wi-Fi सहित सिधा कोठा बुक गर्नुहोस्।',
          hi: 'तुरंत कन्फर्मेशन, जीरो कमीशन और मुफ्त Wi-Fi के साथ सीधे कमरा बुक करें।',
        },
      },
    };
    for (const [slug, en, ne, hi, req] of pageDefs) {
      const ov = seoOverrides[slug];
      insPage.run(
        slug,
        JSON.stringify({ en, ne, hi }),
        JSON.stringify(
          ov?.title || { en: `${en} | Hotel Ananda Pashupati — Pure Veg Hotel in Nepal`, ne: `${ne} | होटल आनन्द पशुपति`, hi: `${hi} | होटल आनंद पशुपति` }
        ),
        JSON.stringify(
          ov?.desc || {
            en: `${en} at Hotel Ananda Pashupati — top-rated 100% pure vegetarian hotel in Nepal beside Pashupatinath Temple & Kathmandu Airport.`,
            ne: `पशुपतिनाथ नजिक होटल आनन्द पशुपतिको ${ne}।`,
            hi: `पशुपतिनाथ के पास होटल आनंद पशुपति का ${hi}।`,
          }
        ),
        req
      );
    }
  }

  // Seed Owner Visual Review Checklist (15 required screens - NEVER auto-approved)
  const reviewCount = (db.prepare('SELECT COUNT(*) as c FROM owner_review_checklist').get() as { c: number }).c;
  if (reviewCount === 0) {
    const insRev = db.prepare(`
      INSERT INTO owner_review_checklist (screen_key, screen_name, module_group, dev_status, test_status, owner_status, owner_notes)
      VALUES (?, ?, ?, 'Completed', 'Tested', 'Owner Review Required', '')
    `);
    const screens: [string, string, string][] = [
      ['01-homepage', '1. Public Homepage', 'Public Website'],
      ['02-accommodation', '2. Accommodation Listing & Comparison', 'Public Website'],
      ['03-room-pages', '3. Individual Room Pages (Suite, Kutumba, Namah, OM, Ashram)', 'Public Website'],
      ['04-room-gallery', '4. Room Photo Galleries & Lightbox', 'Media & Gallery'],
      ['05-booking-search', '5. Visual Booking Search', 'Booking Engine'],
      ['06-visual-selection', '6. Visual Room & Rate Plan Selection', 'Booking Engine'],
      ['07-booking-confirm', '7. Booking Details & Confirmation Page', 'Booking Engine'],
      ['08-cms-dashboard', '8. Multilingual CMS, Media Library & Page Manager', 'CMS'],
      ['09-frontdesk', '9. Front Desk Dashboard & Check-In/Out', 'Internal HMS'],
      ['10-room-rack', '10. Visual Room Rack & Blocking', 'Internal HMS'],
      ['11-housekeeping', '11. Housekeeping & Lost/Found', 'Internal HMS'],
      ['12-finance', '12. Finance, Invoices & Settlements', 'Finance'],
      ['13-reports', '13. Operational & Revenue Reports (ADR/RevPAR/Source)', 'Reports'],
      ['14-mobile-pwa', '14. Guest & Staff Mobile PWA', 'Mobile & PWA'],
      ['15-qr-hub', '15. QR Guest Hub & Live Concierge', 'QR Services'],
    ];
    for (const s of screens) insRev.run(...s);
  }

  // Seed official media if fresh install
  const mediaCount = (db.prepare('SELECT COUNT(*) as c FROM media_library').get() as { c: number }).c;
  if (mediaCount === 0) {
    seedOfficialMediaInventory();
  }

  // Production-ready fresh start: no synthetic demo bookings or sample guest records are seeded.

  const intCount = (db.prepare('SELECT COUNT(*) as c FROM integration_providers').get() as { c: number }).c;
  if (intCount === 0) {
    const insInt = db.prepare(`INSERT INTO integration_providers (id, name, category, status, sync_direction, source_of_truth) VALUES (?, ?, ?, 'not_configured', 'bidirectional', 'internal_hms')`);
    insInt.run('generic-ota-cm', 'Channel Manager / OTA Adapter (REST/Webhook)', 'channel_manager');
    insInt.run('external-pms', 'External Property Management System (Canonical Sync)', 'pms');
    insInt.run('payment-gateway', 'Nepal / International Payment Gateway Adapter', 'payment');
    insInt.run('messaging-gateway', 'WhatsApp & SMTP Notification Adapter', 'messaging');
  }

  const insTpl = db.prepare(`INSERT OR IGNORE INTO notification_templates (id, event_key, channel, subject_json, body_json, active) VALUES (?, ?, ?, ?, ?, 1)`);
  insTpl.run(
    'tpl-booking-confirm', 'booking_confirmed', 'email',
    JSON.stringify({
      en: 'Booking Confirmed ({{reference}}) – Hotel Ananda Pashupati',
      ne: 'बुकिङ पुष्टि ({{reference}}) – होटल आनन्द पशुपति',
      hi: 'बुकिंग की पुष्टि ({{reference}}) – होटल आनंद पशुपति',
    }),
    JSON.stringify({
      en: 'Namaste {{guest_name}}, your stay {{reference}} for {{room_type}} from {{check_in}} to {{check_out}} ({{nights}} nights) is confirmed. View your itinerary or loyalty status anytime in My Stays.',
      ne: 'नमस्ते {{guest_name}}, तपाईंको बुकिङ {{reference}} ({{room_type}}, {{check_in}} देखि {{check_out}}, {{nights}} रात) पुष्टि भएको छ।',
      hi: 'नमस्ते {{guest_name}}, आपकी बुकिंग {{reference}} ({{room_type}}, {{check_in}} से {{check_out}}, {{nights}} रात) की पुष्टि हो गई है।',
    })
  );
  insTpl.run(
    'tpl-booking-modified', 'booking_modified', 'email',
    JSON.stringify({
      en: 'Reservation Updated ({{reference}}) – Hotel Ananda Pashupati',
      ne: 'बुकिङ अद्यावधिक ({{reference}}) – होटल आनन्द पशुपति',
      hi: 'बुकिंग अपडेट ({{reference}}) – होटल आनंद पशुपति',
    }),
    JSON.stringify({
      en: 'Namaste {{guest_name}}, your reservation {{reference}} for {{room_type}} has been updated to {{check_in}} – {{check_out}} ({{nights}} nights).',
      ne: 'नमस्ते {{guest_name}}, तपाईंको बुकिङ {{reference}} ({{room_type}}) {{check_in}} – {{check_out}} मा अद्यावधिक गरिएको छ।',
      hi: 'नमस्ते {{guest_name}}, आपकी बुकिंग {{reference}} ({{room_type}}) को {{check_in}} – {{check_out}} के लिए अपडेट किया गया है।',
    })
  );
  insTpl.run(
    'tpl-booking-cancelled', 'booking_cancelled', 'email',
    JSON.stringify({
      en: 'Reservation Cancelled ({{reference}}) – Hotel Ananda Pashupati',
      ne: 'बुकिङ रद्द ({{reference}}) – होटल आनन्द पशुपति',
      hi: 'बुकिंग रद्द ({{reference}}) – होटल आनंद पशुपति',
    }),
    JSON.stringify({
      en: 'Namaste {{guest_name}}, your reservation {{reference}} ({{check_in}} – {{check_out}}) has been cancelled as requested.',
      ne: 'नमस्ते {{guest_name}}, तपाईंको बुकिङ {{reference}} ({{check_in}} – {{check_out}}) रद्द गरिएको छ।',
      hi: 'नमस्ते {{guest_name}}, आपकी बुकिंग {{reference}} ({{check_in}} – {{check_out}}) रद्द कर दी गई है।',
    })
  );
  insTpl.run(
    'tpl-guest-checked-in', 'guest_checked_in', 'email',
    JSON.stringify({
      en: 'Welcome to Hotel Ananda Pashupati ({{reference}})',
      ne: 'होटल आनन्द पशुपतिमा स्वागत छ ({{reference}})',
      hi: 'होटल आनंद पशुपति में आपका स्वागत है ({{reference}})',
    }),
    JSON.stringify({
      en: 'Namaste {{guest_name}}, you are now checked in to {{room_type}} (Room {{room_number}}). Enjoy complimentary guest Wi-Fi ({{wifi_ssid}}) and 100% pure vegetarian Satvik dining at Parikar (06:30–22:00).',
      ne: 'नमस्ते {{guest_name}}, तपाईं {{room_type}} (कोठा {{room_number}}) मा चेक-इन हुनुभएको छ। नि:शुल्क Wi-Fi ({{wifi_ssid}}) र परिकर शुद्ध शाकाहारी भोजन (०६:३०–२२:००) को आनन्द लिनुहोस्।',
      hi: 'नमस्ते {{guest_name}}, आपका {{room_type}} (कमरा {{room_number}}) में चेक-इन पूरा हो गया है। मुफ्त Wi-Fi ({{wifi_ssid}}) और परिकर शुद्ध शाकाहारी भोजन (06:30–22:00) का आनंद लें।',
    })
  );
  insTpl.run(
    'tpl-guest-checked-out', 'guest_checked_out', 'email',
    JSON.stringify({
      en: 'Thank You for Staying With Us ({{reference}}) – Hotel Ananda Pashupati',
      ne: 'होटल आनन्द पशुपतिमा बसाइको लागि धन्यवाद ({{reference}})',
      hi: 'होटल आनंद पशुपति में ठहरने के लिए धन्यवाद ({{reference}})',
    }),
    JSON.stringify({
      en: 'Dhanyabad {{guest_name}}, thank you for choosing Hotel Ananda Pashupati ({{check_in}} to {{check_out}}). We warmly invite you to share a 30-second review of your stay.',
      ne: 'धन्यवाद {{guest_name}}, होटल आनन्द पशुपति रोज्नुभएकोमा आभार। कृपया आफ्नो अनुभवको समीक्षा साझा गर्नुहोस्।',
      hi: 'धन्यवाद {{guest_name}}, होटल आनंद पशुपति चुनने के लिए आभार। कृपया अपने प्रवास का अनुभव साझा करें।',
    })
  );
  insTpl.run(
    'tpl-payment-confirm', 'payment_confirmation', 'email',
    JSON.stringify({
      en: 'Payment Receipt {{invoice_number}} ({{reference}}) – Hotel Ananda Pashupati',
      ne: 'भुक्तानी रसिद {{invoice_number}} ({{reference}}) – होटल आनन्द पशुपति',
      hi: 'भुगतान रसीद {{invoice_number}} ({{reference}}) – होटल आनंद पशुपति',
    }),
    JSON.stringify({
      en: 'Namaste {{guest_name}}, we have recorded your payment of NPR {{amount_npr}} under receipt {{invoice_number}} for reservation {{reference}}.',
      ne: 'नमस्ते {{guest_name}}, बुकिङ {{reference}} का लागि रू. {{amount_npr}} भुक्तानी रसिद {{invoice_number}} दर्ता गरिएको छ।',
      hi: 'नमस्ते {{guest_name}}, बुकिंग {{reference}} के लिए NPR {{amount_npr}} का भुगतान रसीद {{invoice_number}} में दर्ज किया गया है।',
    })
  );
  insTpl.run(
    'tpl-table-booking', 'table_booking_confirmed', 'email',
    JSON.stringify({
      en: 'Parikar Dining Reservation ({{booking_ref}}) – Hotel Ananda Pashupati',
      ne: 'परिकर रेस्टुरेन्ट टेबल बुकिङ ({{booking_ref}}) – होटल आनन्द पशुपति',
      hi: 'परिकर रेस्तरां टेबल बुकिंग ({{booking_ref}}) – होटल आनंद पशुपति',
    }),
    JSON.stringify({
      en: 'Namaste {{guest_name}}, your 100% Pure Vegetarian dining table request ({{booking_ref}}) for {{party_size}} guests on {{reservation_date}} at {{time_slot}} has been recorded.',
      ne: 'नमस्ते {{guest_name}}, {{reservation_date}} ({{time_slot}}) मा {{party_size}} जनाको लागि शुद्ध शाकाहारी टेबल बुकिङ ({{booking_ref}}) दर्ता भएको छ।',
      hi: 'नमस्ते {{guest_name}}, {{reservation_date}} ({{time_slot}}) को {{party_size}} अतिथियों के लिए शुद्ध शाकाहारी टेबल बुकिंग ({{booking_ref}}) दर्ज कर ली गई है।',
    })
  );
  insTpl.run(
    'tpl-qr-service', 'guest_service_created', 'whatsapp',
    JSON.stringify({ en: 'Guest Service Request Received', ne: 'अतिथि सेवा अनुरोध प्राप्त भयो', hi: 'अतिथि सेवा अनुरोध प्राप्त हुआ' }),
    JSON.stringify({ en: 'Room {{room_number}} requested {{category}}. Assigned to {{assigned_to}}.', ne: 'कोठा {{room_number}} बाट {{category}} अनुरोध प्राप्त।', hi: 'कमरा {{room_number}} से {{category}} अनुरोध प्राप्त।' })
  );
}

function auditMediaFileMetadata(): void {
  const rows = db.prepare(`SELECT id, url, width, height, file_size FROM media_library`).all() as {
    id: number;
    url: string;
    width: number;
    height: number;
    file_size: number;
  }[];
  const upd = db.prepare(`UPDATE media_library SET width = ?, height = ?, file_size = ? WHERE id = ?`);
  for (const r of rows) {
    if (r.width > 0 && r.height > 0 && r.file_size > 0) continue;
    if (!r.url.startsWith('/assets/') && !r.url.startsWith('/uploads/')) continue;
    const diskPath = path.resolve(process.cwd(), 'public', r.url.replace(/^\/+/, ''));
    if (!diskPath.startsWith(path.resolve(process.cwd(), 'public') + path.sep) || !fs.existsSync(diskPath)) continue;
    try {
      const stat = fs.statSync(diskPath);
      const buf = fs.readFileSync(diskPath);
      const dims = inspectImageDimensions(buf);
      upd.run(dims.width, dims.height, stat.size, r.id);
    } catch {
      // skip unreadable file
    }
  }
}

export const DEFAULT_SITE_CHROME_CONFIG: SiteChromeConfig = {
  header: {
    logoUrl: '/ananda-logo.png',
    brandName: { en: 'Hotel Ananda Pashupati', ne: 'होटल आनन्द पशुपति', hi: 'होटल आनंद पशुपति' },
    tagline: { en: '100% Pure Vegetarian Hospitality', ne: '१००% शुद्ध शाकाहारी आतिथ्य', hi: '100% शुद्ध शाकाहारी आतिथ्य' },
    sticky: true,
    bgColor: '#FFFFFF',
    textColor: '#18201B',
    ctaLabel: { en: 'Book Now', ne: 'बुक गर्नुहोस्', hi: 'अभी बुक करें' },
    ctaRoute: 'booking',
    ctaColor: '#38A333',
    showLanguageSwitcher: true,
    navItems: [
      { id: 'nav-home', route: 'home', label: { en: 'Home', ne: 'गृहपृष्ठ', hi: 'होम' }, visible: true },
      {
        id: 'nav-rooms',
        route: 'accommodation',
        label: { en: 'Accommodation', ne: 'आवास', hi: 'आवास' },
        visible: true,
        children: [
          { id: 'sub-all', route: 'accommodation', label: { en: 'All Rooms & Comparison', ne: 'सबै कोठाहरू', hi: 'सभी कमरे' } },
          { id: 'sub-ps', route: 'room-detail', roomTypeId: 'pashupati-suite', label: { en: 'Pashupati Suite', ne: 'पशुपति सुइट', hi: 'पशुपति सुइट' } },
          { id: 'sub-kf', route: 'room-detail', roomTypeId: 'kutumba-family', label: { en: 'Kutumba Family Room', ne: 'कुटुम्ब पारिवारिक कोठा', hi: 'कुटुम्ब फ़ैमिली रूम' } },
          { id: 'sub-nd', route: 'room-detail', roomTypeId: 'namah-deluxe', label: { en: 'Namah AC Deluxe', ne: 'नमः एसी डिलक्स', hi: 'नमः एसी डीलक्स' } },
          { id: 'sub-om', route: 'room-detail', roomTypeId: 'om-non-ac', label: { en: 'ॐ OM Non-AC Room', ne: 'ॐ नन-एसी कोठा', hi: 'ॐ नॉन-एसी रूम' } },
          { id: 'sub-as', route: 'room-detail', roomTypeId: 'ashram-dorm', label: { en: 'Ashram Dormitory Beds', ne: 'आश्रम डर्मिटरी', hi: 'आश्रम डॉर्मिटरी' } },
        ],
      },
      { id: 'nav-dining', route: 'restaurant-parikar', label: { en: 'Restaurant', ne: 'रेस्टुरेन्ट', hi: 'रेस्तरां' }, visible: true },
      { id: 'nav-exp', route: 'pashupatinath-experiences', label: { en: 'Experiences', ne: 'अनुभव र वेलनेस', hi: 'अनुभव एवं वेलनेस' }, visible: true },
      { id: 'nav-gallery', route: 'gallery', label: { en: 'Gallery', ne: 'ग्यालरी', hi: 'गैलरी' }, visible: true },
      { id: 'nav-contact', route: 'contact', label: { en: 'Contact', ne: 'सम्पर्क', hi: 'संपर्क' }, visible: true },
    ],
  },
  footer: {
    bgColor: '#FFFFFF',
    textColor: '#525C56',
    description: {
      en: 'Tilganga-08, Pashupatinath Area (Beside Tilganga Eye Hospital), Kathmandu, Nepal — steps from Pashupatinath Temple.',
      ne: 'तिलगङ्गा-०८, पशुपतिनाथ क्षेत्र, काठमाडौं, नेपाल — पशुपतिनाथ मन्दिर नजिक।',
      hi: 'तिलगंगा-08, पशुपतिनाथ क्षेत्र, काठमांडू, नेपाल — पशुपतिनाथ मंदिर के समीप।',
    },
    copyright: {
      en: 'Hotel Ananda Pashupati, Kathmandu, Nepal · Developed by Trident Ad Media & Tech Solution, Kathmandu Nepal',
      ne: 'होटल आनन्द पशुपति, काठमाडौं, नेपाल · विकासकर्ता: Trident Ad Media & Tech Solution, काठमाडौं, नेपाल',
      hi: 'होटल आनंद पशुपति, काठमांडू, नेपाल · डेवलपमेंट: Trident Ad Media & Tech Solution, काठमांडू, नेपाल',
    },
    socialLinks: [
      { label: 'Facebook', url: '', handle: 'Confirm official Facebook URL in CMS', confirmed: false },
      { label: 'Instagram', url: '', handle: 'Confirm official Instagram URL in CMS', confirmed: false },
    ],
    columns: [
      {
        id: 'col-rooms',
        title: { en: 'Stay & Dining', ne: 'बसाइ र भोजन', hi: 'आवास और भोजन' },
        links: [
          { route: 'accommodation', label: { en: 'All Rooms & Suites', ne: 'सबै कोठाहरू', hi: 'सभी कमरे और सुइट्स' } },
          { route: 'room-detail', roomTypeId: 'pashupati-suite', label: { en: 'Pashupati Suite', ne: 'पशुपति सुइट', hi: 'पशुपति सुइट' } },
          { route: 'room-detail', roomTypeId: 'kutumba-family', label: { en: 'Kutumba Family Room', ne: 'कुटुम्ब पारिवारिक', hi: 'कुटुम्ब फ़ैमिली' } },
          { route: 'room-detail', roomTypeId: 'namah-deluxe', label: { en: 'Namah AC Deluxe', ne: 'नमः एसी डिलक्स', hi: 'नमः एसी डीलक्स' } },
          { route: 'restaurant-parikar', label: { en: 'Parikar Pure-Veg Dining', ne: 'परिकर शुद्ध शाकाहारी भोजन', hi: 'परिकर शुद्ध शाकाहारी भोजन' } },
          { route: 'offers', label: { en: 'Offers & Packages', ne: 'अफर र प्याकेज', hi: 'ऑफ़र और पैकेज' } },
        ],
      },
      {
        id: 'col-wellness',
        title: { en: 'Wellness, Events & Guide', ne: 'वेलनेस, कार्यक्रम र गाइड', hi: 'वेलनेस, आयोजन व गाइड' },
        links: [
          { route: 'parikar-spa', label: { en: 'Parikar Spa & Yoga', ne: 'परिकर स्पा र योग', hi: 'परिकर स्पा व योग' } },
          { route: 'facilities', label: { en: 'Facilities & Travel Desk', ne: 'सुविधा र ट्राभल डेस्क', hi: 'सुविधाएं व ट्रैवल डेस्क' } },
          { route: 'banquet', label: { en: 'Banquet & Boardroom', ne: 'ब्याङ्क्वेट र बोर्डरुम', hi: 'बैंक्वेट व बोर्डरूम' } },
          { route: 'spiritual-guide', label: { en: 'Pashupatinath & Local Guide', ne: 'पशुपतिनाथ र स्थानीय जानकारी', hi: 'पशुपतिनाथ और स्थानीय जानकारी' } },
          { route: 'location', label: { en: 'Location, Map & 3D Campus', ne: 'स्थान, नक्सा र ३डी क्याम्पस', hi: 'स्थान, मानचित्र व 3D परिसर' } },
          { route: 'gallery', label: { en: 'Photo Gallery', ne: 'फोटो ग्यालरी', hi: 'फोटो गैलरी' } },
        ],
      },
      {
        id: 'col-spiritual',
        title: { en: 'Bookings & Guest Hub', ne: 'बुकिङ र अतिथि पोर्टल', hi: 'बुकिंग और अतिथि पोर्टल' },
        links: [
          { route: 'booking', label: { en: 'Book Direct (Best Rate)', ne: 'सिधा अनलाइन बुकिङ', hi: 'डायरेक्ट बुकिंग (सर्वोत्तम दर)' } },
          { route: 'lookup', label: { en: 'Manage Booking', ne: 'बुकिङ व्यवस्थापन', hi: 'बुकिंग प्रबंधन' } },
          { route: 'my-stays', label: { en: 'My Stays & Loyalty', ne: 'मेरो बसाइ र लोयल्टी', hi: 'मेरे प्रवास एवं लॉयल्टी' } },
          { route: 'reviews', label: { en: 'Guest Reviews', ne: 'अतिथि समीक्षा', hi: 'अतिथि समीक्षाएं' } },
          { route: 'faq', label: { en: 'FAQ', ne: 'प्रश्नोत्तर', hi: 'अक्सर पूछे जाने वाले प्रश्न' } },
          { route: 'qr', label: { en: 'In-Room QR Hub', ne: 'कोठा QR अतिथि हब', hi: 'इन-रूम QR अतिथि हब' } },
        ],
      },
    ],
  },
};

function seedVisualBuilderAndHmsExtensions(): void {
  // 1. Seed header/footer chrome config
  const chromeExists = db.prepare(`SELECT id, config_json, updated_by FROM site_chrome_config WHERE id = 1`).get() as
    | { id: number; config_json: string; updated_by: string }
    | undefined;
  if (!chromeExists) {
    db.prepare(`INSERT INTO site_chrome_config (id, config_json, updated_by) VALUES (1, ?, 'system')`).run(
      JSON.stringify(DEFAULT_SITE_CHROME_CONFIG)
    );
  } else {
    try {
      const parsed = JSON.parse(chromeExists.config_json);
      let changed = false;
      if (chromeExists.config_json.includes('Official Site Reference') || chromeExists.config_json.includes('hotelanand.com')) {
        if (parsed?.footer?.copyright) {
          for (const langKey of ['en', 'ne', 'hi'] as const) {
            if (typeof parsed.footer.copyright[langKey] === 'string') {
              const cleaned = parsed.footer.copyright[langKey]
                .replace(/\s*·\s*Official Site Reference:\s*hotelanand\.com/gi, '')
                .replace(/\s*·\s*hotelanand\.com/gi, '')
                .trim();
              if (cleaned !== parsed.footer.copyright[langKey]) {
                parsed.footer.copyright[langKey] = cleaned;
                changed = true;
              }
            }
          }
        }
        if (Array.isArray(parsed?.footer?.socialLinks)) {
          const filteredLinks = parsed.footer.socialLinks.filter(
            (s: { label?: string; url?: string }) =>
              !(String(s?.label || '').toLowerCase() === 'official website' && String(s?.url || '').includes('hotelanand.com'))
          );
          if (filteredLinks.length !== parsed.footer.socialLinks.length) {
            parsed.footer.socialLinks = filteredLinks;
            changed = true;
          }
        }
      }
      if (chromeExists.updated_by === 'system' && !chromeExists.config_json.includes('Trident Ad Media') && parsed?.footer) {
        parsed.footer.copyright = DEFAULT_SITE_CHROME_CONFIG.footer.copyright;
        changed = true;
      }
      // Deduplicate system-seeded footer columns cleanly on upgrade
      if (chromeExists.updated_by === 'system' && parsed?.footer) {
        const currentColsJson = JSON.stringify(parsed.footer.columns || []);
        const targetColsJson = JSON.stringify(DEFAULT_SITE_CHROME_CONFIG.footer.columns);
        if (currentColsJson.includes('dining-food') || currentColsJson.includes('pashupatinath-experiences')) {
          parsed.footer.columns = DEFAULT_SITE_CHROME_CONFIG.footer.columns;
          changed = true;
        } else if (currentColsJson !== targetColsJson && (!Array.isArray(parsed.footer.columns) || parsed.footer.columns.length === 0)) {
          parsed.footer.columns = DEFAULT_SITE_CHROME_CONFIG.footer.columns;
          changed = true;
        }
      }
      if (changed) {
        db.prepare(`UPDATE site_chrome_config SET config_json = ? WHERE id = 1`).run(JSON.stringify(parsed));
      }
    } catch {
      // ignore malformed
    }
  }

  // 1b. Upgrade unmodified legacy CMS SEO titles to Hotels-in-Nepal / Veg-Hotel keywords
  const legacySeoUpgrades: [string, string, Record<'en' | 'ne' | 'hi', string>, Record<'en' | 'ne' | 'hi', string>][] = [
    [
      'home',
      'Home | Hotel Ananda Pashupati, Kathmandu',
      {
        en: 'Best Pure Veg Hotel in Nepal | Hotels in Nepal — Hotel Ananda Pashupati',
        ne: 'नेपालको उत्कृष्ट शुद्ध शाकाहारी होटल | होटल आनन्द पशुपति, काठमाडौं',
        hi: 'नेपाल का सर्वश्रेष्ठ शुद्ध शाकाहारी होटल | होटल आनंद पशुपति, काठमांडू',
      },
      {
        en: 'Stay at Hotel Ananda Pashupati, top-rated 100% pure veg hotel in Nepal near Pashupatinath Temple (450m) & Kathmandu Airport (1km). Direct booking, Satvik dining, spa & yoga.',
        ne: 'पशुपतिनाथ मन्दिर (४५० मी) र त्रिभुवन विमानस्थल (१ किमी) नजिक नेपालको उत्कृष्ट शुद्ध शाकाहारी होटल — सिधा अनलाइन बुकिङ र सात्विक भोजन।',
        hi: 'पशुपतिनाथ मंदिर (450 मी) और काठमांडू एयरपोर्ट (1 किमी) के पास नेपाल का सर्वश्रेष्ठ शुद्ध शाकाहारी होटल — डायरेक्ट बुकिंग और सात्विक भोजन।',
      },
    ],
    [
      'accommodation',
      'Accommodation | Hotel Ananda Pashupati, Kathmandu',
      {
        en: 'Rooms & Suites | Veg Hotel in Nepal & Kathmandu Airport Stay — Hotel Ananda Pashupati',
        ne: 'कोठा र सुइटहरू | नेपालको शुद्ध शाकाहारी होटल — होटल आनन्द पशुपति',
        hi: 'कमरे एवं सुइट्स | नेपाल का शुद्ध शाकाहारी होटल — होटल आनंद पशुपति',
      },
      {
        en: 'Compare Pashupati Suite, Kutumba Family Room, Namah AC Deluxe, OM Non-AC & Ashram Dormitory at Nepal top pure vegetarian hotel near Pashupatinath Temple.',
        ne: 'पशुपति सुइट, कुटुम्ब पारिवारिक कोठा, नमः डिलक्स र आश्रम डर्मिटरी सिधै उत्कृष्ट मूल्यमा बुक गर्नुहोस्।',
        hi: 'पशुपति सुइट, कुटुम्ब फैमिली रूम, नमः डीलक्स और आश्रम डॉर्मिटरी सीधे सर्वोत्तम दर पर बुक करें।',
      },
    ],
    [
      'restaurant-parikar',
      'Parikar Pure Veg Restaurant | Hotel Ananda Pashupati, Kathmandu',
      {
        en: 'Parikar Pure Vegetarian & Satvik Restaurant in Kathmandu | Veg Hotel in Nepal',
        ne: 'परिकर शुद्ध शाकाहारी र सात्विक रेस्टुरेन्ट, काठमाडौं | होटल आनन्द पशुपति',
        hi: 'परिकर शुद्ध शाकाहारी एवं सात्विक रेस्तरां, काठमांडू | होटल आनंद पशुपति',
      },
      {
        en: 'Dine at Parikar 100% pure veg Satvik & no-onion no-garlic restaurant near Pashupatinath Temple, Kathmandu. Book rooms or reserve tables online.',
        ne: 'पशुपतिनाथ मन्दिर नजिक १००% शुद्ध शाकाहारी सात्विक भोजन (लसुन-प्याज रहित विकल्प सहित) परिकर रेस्टुरेन्ट।',
        hi: 'पशुपतिनाथ मंदिर के पास 100% शुद्ध शाकाहारी सात्विक भोजन (बिना प्याज-लहसुन विकल्प सहित) परिकर रेस्तरां।',
      },
    ],
    [
      'location',
      'Location & Directions | Hotel Ananda Pashupati, Kathmandu',
      {
        en: 'Location & Directions | Hotel Near Pashupatinath Temple & Kathmandu Airport',
        ne: 'स्थान र मार्गनिर्देशन | पशुपतिनाथ मन्दिर र विमानस्थल नजिक होटल',
        hi: 'स्थान और दिशा-निर्देश | पशुपतिनाथ मंदिर और काठमांडू एयरपोर्ट के पास होटल',
      },
      {
        en: 'Tilganga-08, Kathmandu: 450m walk to Pashupatinath Temple, 1km from Tribhuvan International Airport, next to Tilganga Eye Hospital with 3D campus map.',
        ne: 'तिलगङ्गा-०८, काठमाडौं: पशुपतिनाथ मन्दिरबाट ४५० मी र विमानस्थलबाट १ किमी दूरीमा अवस्थित होटल आनन्द पशुपति।',
        hi: 'तिलगंगा-08, काठमांडू: पशुपतिनाथ मंदिर से 450 मी पैदल और एयरपोर्ट से 1 किमी दूरी पर होटल आनंद पशुपति।',
      },
    ],
    [
      'booking',
      'Visual Room Booking | Hotel Ananda Pashupati, Kathmandu',
      {
        en: 'Direct Online Booking | Hotels in Nepal — Hotel Ananda Pashupati Kathmandu',
        ne: 'सिधा अनलाइन बुकिङ | नेपालको शुद्ध शाकाहारी होटल — होटल आनन्द पशुपति',
        hi: 'डायरेक्ट ऑनलाइन बुकिंग | नेपाल का शुद्ध शाकाहारी होटल — होटल आनंद पशुपति',
      },
      {
        en: 'Book direct with instant confirmation, zero OTA commission, floor-matched Wi-Fi & 100% pure vegetarian Satvik hospitality near Pashupatinath Temple.',
        ne: 'तुरुन्त पुष्टिकरण, शून्य कमिसन र नि:शुल्क Wi-Fi सहित सिधा कोठा बुक गर्नुहोस्।',
        hi: 'तुरंत कन्फर्मेशन, जीरो कमीशन और मुफ्त Wi-Fi के साथ सीधे कमरा बुक करें।',
      },
    ],
  ];
  for (const [slug, legacyTitleEn, nextTitles, nextDescs] of legacySeoUpgrades) {
    const pageRow = db.prepare(`SELECT seo_title_json FROM cms_pages WHERE slug = ?`).get(slug) as { seo_title_json: string } | undefined;
    if (pageRow) {
      try {
        const parsedTitle = JSON.parse(pageRow.seo_title_json || '{}') as Record<string, string>;
        if (!parsedTitle.en || parsedTitle.en === legacyTitleEn || parsedTitle.en.includes('Rich in Hospitality') || parsedTitle.en.includes('Digital Hospitality')) {
          db.prepare(`UPDATE cms_pages SET seo_title_json = ?, seo_description_json = ? WHERE slug = ?`).run(
            JSON.stringify(nextTitles),
            JSON.stringify(nextDescs),
            slug
          );
        }
      } catch {
        // ignore parse errors
      }
    }
  }

  // 2. Seed dynamic RBAC permissions table & hydrate security cache
  const insPerm = db.prepare(`INSERT OR IGNORE INTO role_permissions (role, permissions_json, updated_by) VALUES (?, ?, 'system')`);
  for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    insPerm.run(role, JSON.stringify(perms));
  }
  // Ensure owner role never carries api_keys:manage (SuperAdmin-only API & Owner Review)
  db.prepare(`UPDATE role_permissions SET permissions_json = ? WHERE role = 'owner'`).run(
    JSON.stringify(DEFAULT_ROLE_PERMISSIONS.owner)
  );
  const roleRows = db.prepare(`SELECT role, permissions_json FROM role_permissions`).all() as {
    role: StaffRole;
    permissions_json: string;
  }[];
  for (const rr of roleRows) {
    try {
      const perms = JSON.parse(rr.permissions_json) as Permission[];
      setDynamicRolePermissions(rr.role, perms);
    } catch {
      // keep defaults on parse error
    }
  }

  // 2b. Optional env-driven SuperAdmin auto-seed (only when no active super_admin exists)
  const envAdminEmail = process.env.DEFAULT_SUPERADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPass = process.env.DEFAULT_SUPERADMIN_PASSWORD?.trim();
  if (envAdminEmail && envAdminPass && envAdminPass.length >= 8) {
    const hasSuperAdmin = db.prepare(`SELECT id FROM staff_users WHERE role = 'super_admin' LIMIT 1`).get();
    if (!hasSuperAdmin) {
      db.prepare(`
        INSERT OR IGNORE INTO staff_users (full_name, email, role, password_hash, active)
        VALUES ('Super Admin', ?, 'super_admin', ?, 1)
      `).run(envAdminEmail, hashPassword(envAdminPass));
    }
  }

  // 3. Seed reusable Visual CMS Templates
  const tplCount = (db.prepare(`SELECT COUNT(*) as c FROM cms_templates`).get() as { c: number }).c;
  if (tplCount === 0) {
    const insT = db.prepare(`
      INSERT INTO cms_templates (id, name, scope, category, block_type, is_shared, template_json, created_by)
      VALUES (?, ?, 'section', ?, ?, ?, ?, 'system')
    `);
    insT.run(
      'tpl-hero-banner',
      'Sanctuary Split Hero',
      'Hero',
      'hero',
      0,
      JSON.stringify({
        en: {
          title: 'Peaceful Hospitality Near Sacred Pashupatinath',
          subtitle: 'Tilganga-08, Kathmandu · 100% Pure Vegetarian Hotel',
          ctaLabel: 'Book Your Stay',
          ctaRoute: 'booking',
          image: '/assets/hotel/exterior/hero-facade-1.png',
        },
        ne: { title: 'पवित्र पशुपतिनाथ नजिक शान्त आतिथ्य', subtitle: 'तिलगङ्गा-०८, काठमाडौं', ctaLabel: 'बुक गर्नुहोस्', ctaRoute: 'booking', image: '/assets/hotel/exterior/hero-facade-1.png' },
        hi: { title: 'पवित्र पशुपतिनाथ के पास शांत आतिथ्य', subtitle: 'तिलगंगा-08, काठमांडू', ctaLabel: 'बुक करें', ctaRoute: 'booking', image: '/assets/hotel/exterior/hero-facade-1.png' },
        _style: { paddingY: 'lg', bgColor: '#FAFAF7', headingSize: 'xl' },
      })
    );
    insT.run(
      'tpl-rich-editorial',
      'Editorial Rich-Text + Heading',
      'Content',
      'rich_text',
      0,
      JSON.stringify({
        en: {
          heading: 'Satvik Serenity & Warm Nepalese Welcome',
          html: '<p>Experience serene vegetarian hospitality at Tilganga-08, moments from Bagmati Aarati and Tribhuvan International Airport.</p><ul><li>100% Pure Vegetarian kitchen</li><li>24-hour front desk assistance</li></ul>',
        },
        ne: { heading: 'सात्विक शान्ति र नेपाली आतिथ्य', html: '<p>पशुपतिनाथ नजिक शान्त आतिथ्य।</p>' },
        hi: { heading: 'सात्विक शांति और नेपाली आतिथ्य', html: '<p>पशुपतिनाथ के पास शांत आतिथ्य।</p>' },
        _style: { paddingY: 'md', bgColor: '#FFFFFF', maxWidth: 'standard' },
      })
    );
    insT.run(
      'tpl-cta-band',
      'Direct Reservation Call-To-Action',
      'Conversion',
      'cta',
      0,
      JSON.stringify({
        en: {
          heading: 'Plan Your Group, Family, or Pilgrimage Stay',
          body: 'Contact our reservations desk directly for confirmed availability and tailored Satvik dining arrangements.',
          ctaLabel: 'Check Availability',
          ctaRoute: 'booking',
        },
        ne: { heading: 'समूह वा पारिवारिक बसाइको योजना बनाउनुहोस्', body: 'सीधा बुकिङ र सात्विक भोजन व्यवस्थाका लागि सम्पर्क गर्नुहोस्।', ctaLabel: 'उपलब्धता हेर्नुहोस्', ctaRoute: 'booking' },
        hi: { heading: 'अपने परिवार या समूह प्रवास की योजना बनाएं', body: 'सीधी बुकिंग और सात्विक भोजन व्यवस्था के लिए संपर्क करें।', ctaLabel: 'उपलब्धता देखें', ctaRoute: 'booking' },
        _style: { paddingY: 'lg', bgColor: '#18201B', textColor: '#FAFAF7', headingColor: '#FFFFFF', align: 'center' },
      })
    );
    insT.run(
      'tpl-image-split',
      'Image + Story Feature Split',
      'Media',
      'image_text',
      0,
      JSON.stringify({
        en: {
          heading: 'Parikar Wellness & Spiritual Stillness',
          body: 'Combine temple visits with steam, sauna, yoga, and calm pure vegetarian meals under one roof.',
          note: 'Official photography · Editable in Visual CMS',
          image: '/assets/hotel/spa/spa-1.jpeg',
        },
        ne: { heading: 'परिकर वेलनेस र शान्ति', body: 'स्पा, योग र शुद्ध शाकाहारी भोजन।', note: 'CMS बाट सम्पादन योग्य', image: '/assets/hotel/spa/spa-1.jpeg' },
        hi: { heading: 'परिकर वेलनेस और शांति', body: 'स्पा, योग और शुद्ध शाकाहारी भोजन।', note: 'CMS में संपादन योग्य', image: '/assets/hotel/spa/spa-1.jpeg' },
        _style: { paddingY: 'md', bgColor: '#F3F1EA' },
      })
    );
  }

  // 4. Seed Spa & Yoga Services with clean baseline NPR rates (editable in Spa & Banquet Hub)
  const spaCount = (db.prepare(`SELECT COUNT(*) as c FROM spa_services`).get() as { c: number }).c;
  if (spaCount === 0) {
    const insSpa = db.prepare(`
      INSERT INTO spa_services (category, name_json, description_json, duration_minutes, price_npr, requires_confirmation, active)
      VALUES (?, ?, ?, ?, ?, 0, 1)
    `);
    insSpa.run(
      'spa',
      JSON.stringify({ en: 'Himalayan Herbal Restorative Therapy', ne: 'हिमालयन हर्बल थेरापी', hi: 'हिमालयन हर्बल थेरेपी' }),
      JSON.stringify({ en: 'Relaxing massage and warm herbal compress tailored for weary travelers and pilgrims.', ne: 'थकान कम गर्ने हर्बल मसाज थेरापी।', hi: 'यात्रियों और तीर्थयात्रियों के लिए आरामदायक हर्बल थेरेपी।' }),
      60, 2800
    );
    insSpa.run(
      'sauna_steam',
      JSON.stringify({ en: 'Parikar Steam & Sauna Session', ne: 'परिकर स्टिम र साउना सत्र', hi: 'परिकर स्टीम और सॉना सत्र' }),
      JSON.stringify({ en: 'Thermal sauna and steam room access inside Parikar Wellness Center.', ne: 'परिकर वेलनेस केन्द्र भित्र स्टिम र साउना।', hi: 'परिकर वेलनेस केंद्र के भीतर स्टीम और सॉना।' }),
      45, 1200
    );
    insSpa.run(
      'yoga',
      JSON.stringify({ en: 'Morning Yoga & Pranayama Session', ne: 'प्रातःकालीन योग र प्राणायाम', hi: 'प्रातःकालीन योग एवं प्राणायाम' }),
      JSON.stringify({ en: 'Guided gentle yoga and breathwork session in our dedicated Yoga Studio.', ne: 'योग स्टुडियोमा निर्देशित योग र प्राणायाम।', hi: 'योग स्टूडियो में निर्देशित योग एवं प्राणायाम।' }),
      60, 800
    );
    insSpa.run(
      'meditation',
      JSON.stringify({ en: 'Evening Guided Meditation & Reiki Mindfulness', ne: 'सन्ध्याकालीन ध्यान र रेकी सत्र', hi: 'संध्याकालीन ध्यान और रेकी सत्र' }),
      JSON.stringify({ en: 'Quiet meditative stillness before or after Bagmati Aarati.', ne: 'आरती अघि वा पछि शान्त ध्यान सत्र।', hi: 'आरती से पहले या बाद शांत ध्यान सत्र।' }),
      45, 650
    );
  }

  // 5. Seed Verified Banquet & Boardroom Venues (capacities & tariffs flagged Subject to hotel confirmation)
  const venueCount = (db.prepare(`SELECT COUNT(*) as c FROM banquet_venues`).get() as { c: number }).c;
  if (venueCount === 0) {
    const insV = db.prepare(`
      INSERT INTO banquet_venues (
        id, name_json, venue_type, capacity_theater, capacity_banquet, capacity_boardroom,
        base_rate_half_day_npr, base_rate_full_day_npr, equipment_json, image_url, requires_confirmation, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)
    `);
    insV.run(
      'banquet-hall',
      JSON.stringify({ en: 'Grand Banquet Hall', ne: 'ब्याङ्क्वेट हल', hi: 'ग्रैंड बैंक्वेट हॉल' }),
      'banquet',
      0, 0, 0, 0, 0,
      JSON.stringify(['Projector & Screen', 'Microphones & Sound System', '100% Pure Veg Catering Kitchen', 'Flexible Stage / Seating']),
      '/assets/hotel/banquet/banquet-1.jpeg'
    );
    insV.run(
      'executive-boardroom',
      JSON.stringify({ en: 'Executive Boardroom', ne: 'एक्जिक्युटिभ बोर्डरुम', hi: 'एग्जीक्यूटिव बोर्डरूम' }),
      'boardroom',
      0, 0, 0, 0, 0,
      JSON.stringify(['Conference Table Seating', 'Display / Presentation Screen', 'High-Speed Wi-Fi', 'Satvik Tea & Snacks Service']),
      '/assets/hotel/boardroom/boardroom-1.jpg'
    );
    insV.run(
      'meditation-meeting-hall',
      JSON.stringify({ en: 'Yoga, Spiritual Discourse & Retreat Hall', ne: 'योग तथा आध्यात्मिक सभा कक्ष', hi: 'योग एवं आध्यात्मिक सभा हॉल' }),
      'meeting',
      0, 0, 0, 0, 0,
      JSON.stringify(['Acoustic Quiet Zone', 'Yoga Mats & Cushions', 'Audio System']),
      '/assets/hotel/yoga/meditation-1.jpg'
    );
  }

  // 6b. Seed Guest Review & Automation Email Templates
  const insMailTpl = db.prepare(
    `INSERT OR IGNORE INTO notification_templates (id, event_key, channel, subject_json, body_json, active) VALUES (?, ?, 'email', ?, ?, 1)`
  );
  const extraMailSeeds: [string, string, string, string][] = [
    [
      'tpl-review-invite',
      'guest_review_invite',
      'Share Your Stay Experience ({{reference}}) – Hotel Ananda Pashupati',
      'Dhanyabad {{guest_name}}! Thank you for staying at Hotel Ananda Pashupati ({{check_in}} – {{check_out}}). We would be honored to hear about your experience near Pashupatinath and at Parikar Pure Veg Restaurant.',
    ],
    [
      'tpl-review-reply',
      'review_reply_notification',
      'Management Response to Your Review – Hotel Ananda Pashupati',
      'Namaste {{guest_name}}, thank you for your {{rating}}/5 review. Hotel Management has shared a personal response: "{{staff_reply}}"',
    ],
    [
      'tpl-low-rating-alert',
      'low_rating_alert',
      '[Duty Manager Alert] Guest Review Requires Attention ({{rating}}/5)',
      'Guest {{guest_name}} ({{origin}}) submitted a {{rating}}/5 review ({{booking_reference}}): "{{comment}}". Please review and follow up immediately.',
    ],
    [
      'tpl-qr-sla-alert',
      'qr_sla_alert',
      '[QR Concierge SLA Alert] Room {{room_number}} Request Overdue ({{minutes_open}}m)',
      'Guest service request #{{request_id}} for Room {{room_number}} ({{category}}) has remained pending for {{minutes_open}} minutes and was auto-escalated to Urgent.',
    ],
    [
      'tpl-daily-ops-digest',
      'daily_ops_digest',
      '[Daily HMS Digest] Operations & Follow-Up Summary ({{audit_date}})',
      'Operations digest for {{audit_date}}: {{summary_text}}',
    ],
  ];
  for (const [id, ev, sub, body] of extraMailSeeds) {
    insMailTpl.run(id, ev, JSON.stringify({ en: sub, ne: sub, hi: sub }), JSON.stringify({ en: body, ne: body, hi: body }));
  }

  // 7. One-time safe RBAC migration to grant reviews:write to review-handling roles on pre-existing DBs
  const rbacMigrated = db.prepare(`SELECT value FROM app_kv_settings WHERE key = 'rbac_migrated_reviews_v1'`).get();
  if (!rbacMigrated) {
    const rolesForReview: StaffRole[] = ['super_admin', 'owner', 'manager', 'reception', 'booking_manager', 'content_editor', 'marketing'];
    for (const r of rolesForReview) {
      const existingRow = db.prepare(`SELECT permissions_json FROM role_permissions WHERE role = ?`).get(r) as { permissions_json: string } | undefined;
      if (existingRow) {
        try {
          const parsed = JSON.parse(existingRow.permissions_json) as Permission[];
          if (!parsed.includes('reviews:write')) {
            const next = [...parsed, 'reviews:write' as Permission];
            db.prepare(`UPDATE role_permissions SET permissions_json = ? WHERE role = ?`).run(JSON.stringify(next), r);
            setDynamicRolePermissions(r, next);
          }
        } catch {
          // keep current
        }
      }
    }
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES ('rbac_migrated_reviews_v1', '1', CURRENT_TIMESTAMP)`).run();
  }

  // 7b. One-time safe RBAC migration to grant wifi:manage to network-managing roles on pre-existing DBs
  const rbacWifiMigrated = db.prepare(`SELECT value FROM app_kv_settings WHERE key = 'rbac_migrated_wifi_v1'`).get();
  if (!rbacWifiMigrated) {
    const rolesForWifi: StaffRole[] = ['super_admin', 'owner', 'manager', 'maintenance'];
    for (const r of rolesForWifi) {
      const existingRow = db.prepare(`SELECT permissions_json FROM role_permissions WHERE role = ?`).get(r) as { permissions_json: string } | undefined;
      if (existingRow) {
        try {
          const parsed = JSON.parse(existingRow.permissions_json) as Permission[];
          if (!parsed.includes('wifi:manage')) {
            const next = [...parsed, 'wifi:manage' as Permission];
            db.prepare(`UPDATE role_permissions SET permissions_json = ? WHERE role = ?`).run(JSON.stringify(next), r);
            setDynamicRolePermissions(r, next);
          }
        } catch {
          // keep current
        }
      }
    }
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES ('rbac_migrated_wifi_v1', '1', CURRENT_TIMESTAMP)`).run();
  }

  // 7c. Seed Floor-by-Floor & Zone Wi-Fi Directory if empty
  const wifiZoneCount = (db.prepare(`SELECT COUNT(*) as c FROM wifi_zones`).get() as { c: number }).c;
  if (wifiZoneCount === 0) {
    const insWifi = db.prepare(`
      INSERT INTO wifi_zones (
        zone_code, zone_name, zone_type, floor_number, room_range, ssid, password,
        security_type, band, vlan_id, ap_hardware_model, ap_location_notes, bandwidth_cap_mbps, hidden, active, rotated_by, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'system_seed', ?)
    `);
    const defaultZones: [string, string, string, number, string, string, string, string, string, number | null, string, string, number | null, number, string][] = [
      ['LOBBY', 'Grand Lobby & 24h Reception', 'public_area', 0, 'Ground Reception', 'Ananda_Lobby_WiFi', 'AnandaDarshan', 'WPA2/WPA3', 'Dual-Band 2.4/5GHz', 10, 'Ceiling Mesh AP', 'Main Reception Ceiling', 50, 0, 'Primary arrival check-in & waiting lounge SSID'],
      ['PARIKAR-DINING', 'Parikar 100% Pure-Veg Dining Hall', 'dining', 0, 'Ground Restaurant', 'Ananda_Parikar_Dining', 'SatvikDining88', 'WPA2/WPA3', 'Dual-Band 2.4/5GHz', 12, 'Wall/Ceiling AP', 'Parikar Dining Hall Center', 50, 0, 'Dedicated restaurant & digital menu dining Wi-Fi'],
      ['BANQUET-HALL', 'Banquet Hall & Conference Boardroom', 'banquet', 0, 'Event & Meeting Wing', 'Ananda_Banquet_Event', 'AnandaConference', 'WPA2/WPA3', 'Wi-Fi 6 Dual-Band', 20, 'High-Density Ceiling AP', 'Banquet Main Pillar', 100, 0, 'High-density Wi-Fi for satsang events, weddings & boardrooms'],
      ['FLOOR-1', '1st Floor Guest Wing (Ashram Dormitory)', 'guest_floor', 1, 'Rooms 101–104', 'Ananda_Floor1_WiFi', 'Shiva108F1', 'WPA2/WPA3', 'Dual-Band 2.4/5GHz', 101, 'Floor Corridor AP', '1st Floor Elevator Lobby', 50, 0, 'Floor 1 room zone (101–104)'],
      ['FLOOR-2', '2nd Floor Guest Wing (OM Non-AC)', 'guest_floor', 2, 'Rooms 201–205', 'Ananda_Floor2_WiFi', 'OmNamah202F2', 'WPA2/WPA3', 'Dual-Band 2.4/5GHz', 102, 'Floor Corridor AP', '2nd Floor Central Corridor', 50, 0, 'Floor 2 room zone (201–205)'],
      ['FLOOR-3', '3rd Floor Guest Wing (Namah Deluxe)', 'guest_floor', 3, 'Rooms 301–306', 'Ananda_Floor3_WiFi', 'Pashupati303F3', 'WPA2/WPA3', 'Wi-Fi 6 Dual-Band', 103, 'Floor Corridor AP', '3rd Floor Mid-Corridor', 75, 0, 'Floor 3 room zone (301–306)'],
      ['FLOOR-4', '4th Floor Guest Wing (Kutumba Family)', 'guest_floor', 4, 'Rooms 401–403', 'Ananda_Floor4_WiFi', 'Kutumba404F4', 'WPA2/WPA3', 'Wi-Fi 6 Dual-Band', 104, 'Floor Corridor AP', '4th Floor Family Wing', 75, 0, 'Floor 4 room zone (401–403)'],
      ['FLOOR-5', '5th Floor Sanctuary Suites (Pashupati Suite)', 'guest_floor', 5, 'Rooms 501–502', 'Ananda_Floor5_Suite', 'AnandaSuite505', 'WPA2/WPA3', 'Wi-Fi 6 5GHz Priority', 105, 'Suite Dedicated AP', '5th Floor Suite Foyer', 150, 0, 'Priority high-bandwidth suite SSID (501–502)'],
      ['ROOFTOP-SPA', 'Rooftop Temple Terrace, Spa & Yoga Studio', 'public_area', 6, 'Rooftop & Spa Floor', 'Ananda_Rooftop_Zen', 'SatvikZen606', 'WPA2/WPA3', 'Dual-Band 2.4/5GHz', 30, 'Outdoor/Terrace AP', 'Rooftop Yoga & Tea Lounge', 50, 0, 'Temple-view terrace & Parikar Spa lounge'],
      ['STAFF-CORP', 'Internal HMS, Front Desk & POS Operations', 'staff_only', 0, 'Back-of-House & Terminals', 'Ananda_Staff_Ops', 'HapStaffOps99#', 'WPA3', '5GHz Isolated', 99, 'Managed Core AP', 'Reception Rack / Back Office', null, 1, 'Hidden staff VLAN for HMS iPads, KOT & reception terminals'],
    ];
    for (const zRow of defaultZones) {
      insWifi.run(...zRow);
    }
  }

  // 8. Seed Verified Guest Reviews from hotelanand.com if empty
  const reviewCount = (db.prepare(`SELECT COUNT(*) as c FROM guest_reviews`).get() as { c: number }).c;
  if (reviewCount === 0) {
    const insRev = db.prepare(`
      INSERT INTO guest_reviews (
        booking_reference, room_type_id, guest_name, guest_email, origin,
        rating_overall, rating_cleanliness, rating_staff, rating_dining, rating_location,
        title, comment, source, verified_stay, featured, status, staff_reply, replied_by, replied_at, lang
      ) VALUES (?, ?, ?, '', ?, 5, 5, 5, 5, 5, ?, ?, 'hotelanand_verified', 1, 1, 'published', ?, 'Front Desk & Guest Relations', CURRENT_TIMESTAMP, 'en')
    `);
    insRev.run(
      'HAP-VERIFIED-01',
      'namah-deluxe',
      'Sapupudasain',
      'Verified Guest (hotelanand.com)',
      'Wonderful hospitality & peaceful atmosphere',
      'Wonderful hospitality with beautiful and peaceful atmosphere. Staffs are well presented and helpful specially front desk. Being a vegetarian hotel food is fantastic.',
      'Dhanyabad! We are truly honored by your kind words about our front desk team and 100% pure vegetarian kitchen.'
    );
    insRev.run(
      'HAP-VERIFIED-02',
      'pashupati-suite',
      'Lionel M',
      'Verified Guest (hotelanand.com)',
      'Lovely ambience & delicious vegetarian food',
      'One of the best hotel near Pashupatinath temple with lovely ambience, delicious vegetarian food, huge spaces inside and out plus great rooftop view.',
      'Thank you for sharing your experience of our rooftop view and Parikar Restaurant.'
    );
    insRev.run(
      'HAP-VERIFIED-03',
      'kutumba-family',
      'Bindi K',
      'Verified Guest (hotelanand.com)',
      'Satvik food & 5 minutes from Airport',
      'Amazing hotel, with lovely friendly staff. Food is amazing and is very much satvic. Ambiance is amazing and very close to Pashupati Temple. Airport is just 5 min distance.',
      'Namaste! Glad you enjoyed our calm Satvik hospitality near Pashupatinath Temple and Tribhuvan Airport.'
    );
    insRev.run(
      'HAP-VERIFIED-04',
      'namah-deluxe',
      'Sudhir kumar P',
      'Verified Guest (hotelanand.com)',
      'Best pure veg hotel near Pashupatinath Temple',
      'The best hotel near Pashupati nath temple, relaxing environment, the most important thing this hotel is pure veg and all staff are so polite.',
      'We sincerely appreciate your blessings and look forward to welcoming you back on your next pilgrimage.'
    );
  }

  // 9. Seed 9 Live Server-Side Automation Rules
  const insAuto = db.prepare(`
    INSERT OR IGNORE INTO automation_rules (rule_key, name, description, category, enabled, schedule_minutes, config_json)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `);
  const autoRules: [string, string, string, string, number, Record<string, unknown>][] = [
    [
      'post_checkout_review_invite',
      'Post-Checkout Guest Review Invitations',
      'Automatically emails checked-out guests a verified review link to submit star ratings and feedback for their stay.',
      'Guest Reviews',
      15,
      { auto_send_on_checkout: true, auto_publish_verified: true, min_auto_publish_rating: 4 },
    ],
    [
      'pre_arrival_reminder',
      '24-Hour Pre-Arrival Welcome Email',
      'Sends check-in instructions, Pashupatinath walking directions, and Wi-Fi preview to confirmed guests arriving tomorrow or today.',
      'Reservations',
      60,
      { days_ahead: 1 },
    ],
    [
      'auto_assign_arrivals',
      'Smart Clean Room Auto-Assignment',
      'Automatically assigns clean available rooms matching the booked category to unassigned confirmed arrivals within 48 hours.',
      'Front Desk',
      15,
      { days_ahead: 2, prefer_inspected: true },
    ],
    [
      'daily_stayover_housekeeping',
      'Daily Stayover & QR Housekeeping Sync',
      'Generates daily stayover housekeeping checklists for occupied rooms and routes QR towel/housekeeping requests into Housekeeping Tasks.',
      'Housekeeping',
      60,
      { auto_route_qr_hk: true },
    ],
    [
      'qr_sla_escalation',
      'QR Service Request SLA Escalation',
      'Monitors pending QR concierge requests and auto-escalates overdue tickets to Urgent priority with a Front Desk email alert.',
      'Guest Services',
      5,
      { sla_minutes: 30 },
    ],
    [
      'cms_scheduled_publisher',
      'Scheduled CMS Section Auto-Publisher',
      'Publishes scheduled Visual CMS blocks automatically once their scheduled timestamp is reached.',
      'Visual CMS',
      5,
      {},
    ],
    [
      'unpaid_departure_followup',
      'Unpaid Departure & Overdue Inquiry Digest',
      'Alerts management about checked-in departures with unpaid balances and event/banquet inquiries open over 24 hours.',
      'Finance & Leads',
      120,
      { inquiry_overdue_hours: 24 },
    ],
    [
      'outbox_auto_retry',
      'Email Outbox Auto-Retry Sweep',
      'Automatically retries queued or transiently failed emails in the notification outbox when Resend credentials are active.',
      'Communications',
      10,
      { max_attempts: 3, batch_size: 20 },
    ],
    [
      'night_audit_snapshot',
      'Daily Night Audit & P&L Ledger Snapshot',
      'Records daily occupancy, ADR, RevPAR, dining/spa/event revenue, and balance snapshots in night_audits.',
      'Night Audit & KPI',
      360,
      {},
    ],
  ];
  for (const [k, n, d, cat, mins, cfg] of autoRules) {
    insAuto.run(k, n, d, cat, mins, JSON.stringify(cfg));
  }

  // 10. Ensure all 20 owner review checklist screens exist (preserving any existing statuses untouched)
  const insChk = db.prepare(`
    INSERT OR IGNORE INTO owner_review_checklist (screen_key, screen_name, module_group, dev_status, test_status, owner_status, owner_notes)
    VALUES (?, ?, ?, 'Completed', 'Tested', 'Owner Review Required', '')
  `);
  const extraScreens: [string, string, string][] = [
    ['16-visual-cms-builder', '16. Visual Drag-and-Drop Website & Header/Footer Builder', 'CMS'],
    ['17-spa-events-hms', '17. Parikar Spa, Yoga, Banquet Venues & Immutable Folio', 'Internal HMS'],
    ['18-resend-email-automation', '18. Resend Automated Email Outbox & Templates', 'Communications'],
    ['19-guest-reviews-reputation', '19. Guest Reviews, Verified Stays & Management Replies', 'Guest Experience'],
    ['20-hms-automation-night-audit', '20. Scheduled HMS Automation Engine & Night Audit', 'Automation'],
    ['21-seo-ocr-portal-notifications', '21. SSR SEO Cockpit, AI ID Card OCR, Live Notifications, RBAC & Guest Loyalty Portal', 'Platform'],
    ['22-wifi-network-ops', '22. Floor-by-Floor Wi-Fi Directory, Event Passes & Controller Ops', 'Operations'],
  ];
  for (const es of extraScreens) {
    insChk.run(...es);
  }

  // 11. One-time Production Cleanup & Published NPR Tariff Sync for pre-existing DBs
  const prodCleaned = db.prepare(`SELECT value FROM app_kv_settings WHERE key = 'production_launch_cleanup_v1'`).get();
  if (!prodCleaned) {
    const cleanupTx = db.transaction(() => {
      // Remove seeded synthetic demo guests & bookings (preserving any real user-created records)
      const demoRefs = ['HAP-2026-1001', 'HAP-2026-1002', 'HAP-2026-1003'];
      const demoResRows = db
        .prepare(`SELECT id, assigned_room_id FROM reservations WHERE reference IN ('HAP-2026-1001','HAP-2026-1002','HAP-2026-1003')`)
        .all() as { id: number; assigned_room_id: number | null }[];
      for (const dr of demoResRows) {
        db.prepare(`DELETE FROM payments WHERE reservation_id = ?`).run(dr.id);
        db.prepare(`DELETE FROM folio_entries WHERE reservation_id = ?`).run(dr.id);
        db.prepare(`DELETE FROM reservation_history WHERE reservation_id = ?`).run(dr.id);
        db.prepare(`DELETE FROM reservations WHERE id = ?`).run(dr.id);
        if (dr.assigned_room_id) {
          db.prepare(`UPDATE rooms SET status = 'available', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(dr.assigned_room_id);
        }
      }
      db.prepare(`DELETE FROM guests WHERE email IN ('aarav.adhikari@example.np','meera.d@example.in','k.takahashi@example.jp')`).run();
      db.prepare(`DELETE FROM event_inquiries WHERE email = 'prakash@hhtours.example.np'`).run();
      db.prepare(`DELETE FROM guest_service_requests WHERE guest_name = 'Aarav Adhikari' AND room_number = '303'`).run();
      db.prepare(`DELETE FROM housekeeping_tasks WHERE assigned_to IN ('Sita Tamang','Bina Rai') AND notes IN ('Morning checkout','Afternoon arrival')`).run();
      db.prepare(`DELETE FROM maintenance_tickets WHERE assigned_to = 'Hari Bahadur' AND location = 'Room 205'`).run();
      db.prepare(`UPDATE rooms SET status = 'available', notes = CASE WHEN notes LIKE '%occupied%' OR notes LIKE '%reserved%' OR notes LIKE '%checkout%' OR notes LIKE '%progress%' OR notes LIKE '%arrival%' OR notes LIKE '%regulator%' THEN 'Clean & operational' ELSE notes END WHERE status IN ('dirty','cleaning','inspected','maintenance','reserved','occupied') AND id NOT IN (SELECT assigned_room_id FROM reservations WHERE assigned_room_id IS NOT NULL AND status IN ('confirmed','checked_in'))`).run();

      // Update check-in to 12:00 noon & remove tax confirmation flag
      db.prepare(`UPDATE hotel_settings SET checkin_time = '12:00', checkout_time = '12:00', tax_requires_confirmation = 0 WHERE id = 1`).run();

      // Sync researched NPR base room rates (converting old INR baseline figures via 1.60 NPR/INR peg)
      const rateFixes: [string, number, number, number, number, number, string, string][] = [
        ['pashupati-suite', 7500, 12000, 1800, 900, 48, 'Suite King Bed + Separate Living & Dining Lounge', 'Pashupati Suite'],
        ['kutumba-family', 3437, 5500, 1100, 600, 38, '1 King Bed + Family Twin Setup & Private Balcony', 'Kutumba (Family Room)'],
        ['namah-deluxe', 2800, 4480, 950, 500, 26, '1 Double Bed or 2 Twin Beds', 'Namah (AC Deluxe)'],
        ['om-non-ac', 1687, 2700, 700, 400, 20, '1 Double Bed or 2 Twin Beds (2nd Floor Non-AC)', 'ॐ (OM - Non-AC Room)'],
        ['ashram-dorm', 850, 950, 0, 0, 12, 'Single Bed (22 Dormitory Beds Total)', 'Ashram (Dormitory Beds)'],
      ];
      for (const [id, oldRate, newRate, exAdult, exChild, area, bedCfg] of rateFixes) {
        db.prepare(`
          UPDATE room_types
          SET base_rate_npr = CASE WHEN base_rate_npr = ? THEN ? ELSE base_rate_npr END,
              extra_adult_npr = ?,
              extra_child_npr = ?,
              area_sqm = CASE WHEN area_sqm = 0 THEN ? ELSE area_sqm END,
              bed_configuration = ?,
              confirmation_notes = '',
              area_verified = 1,
              rate_verified = 1,
              requires_confirmation = 0
          WHERE id = ?
        `).run(oldRate, newRate, exAdult, exChild, area, bedCfg, id);
      }

      // Clean draft strings from rate plans & promotions
      db.prepare(`UPDATE rate_plans SET name_json = ?, description_json = ? WHERE id = 'room-only'`).run(
        JSON.stringify({ en: 'Standard Room Rate', ne: 'सामान्य कोठा दर', hi: 'स्टैंडर्ड रूम रेट' }),
        JSON.stringify({ en: 'Accommodation only with complimentary high-speed Wi-Fi and 24-hour reception.', ne: 'नि:शुल्क वाइफाइ र २४ घण्टा रिसेप्सन सहितको कोठा आवास।', hi: 'मुफ्त वाई-फाई और 24 घंटे रिसेप्शन सहायता सहित कमरे का आवास।' })
      );
      db.prepare(`UPDATE rate_plans SET description_json = ?, flat_addon_npr = CASE WHEN flat_addon_npr = 450 THEN 500 ELSE flat_addon_npr END WHERE id = 'bed-breakfast'`).run(
        JSON.stringify({ en: 'Includes morning 100% pure vegetarian Satvik buffet/à la carte breakfast at Parikar Restaurant (07:00–10:00).', ne: 'परिकर रेस्टुरेन्टमा बिहानी १००% शुद्ध शाकाहारी सात्विक नास्ता (०७:००–१०:००) समावेश।', hi: 'परिकर रेस्तरां में सुबह का 100% शुद्ध शाकाहारी सात्विक नाश्ता (07:00–10:00) शामिल।' })
      );
      db.prepare(`UPDATE rate_plans SET description_json = ? WHERE id = 'non-refundable'`).run(
        JSON.stringify({ en: '10% direct-booking savings for confirmed non-refundable reservations.', ne: 'पुष्टि गरिएको गैर-फिर्ता योग्य बुकिङमा १०% प्रत्यक्ष छुट।', hi: 'पुष्ट नॉन-रिफंडेबल बुकिंग पर 10% की सीधी बचत।' })
      );
      db.prepare(`UPDATE promotions SET title = 'Direct Website Welcome Benefit', requires_confirmation = 0 WHERE code = 'ANANDA10'`).run();
      db.prepare(`UPDATE promotions SET title = 'Extended Pilgrimage Stay (3+ Nights)', requires_confirmation = 0 WHERE code = 'PILGRIM15'`).run();

      // Clean Parikar menu placeholder timings & expand missing pure-veg items
      db.prepare(`UPDATE restaurant_menu_items SET timing = 'Lunch & Dinner (11:30 - 22:00)' WHERE timing LIKE '%Confirm Hours%' AND timing LIKE '%Lunch%'`).run();
      db.prepare(`UPDATE restaurant_menu_items SET timing = 'All Day (07:00 - 22:00)' WHERE timing LIKE '%Confirm Hours%'`).run();
      db.prepare(`UPDATE restaurant_menu_items SET description_json = ? WHERE category = 'Signature Thali' AND description_json LIKE '%Confirm current seasonal%'`).run(
        JSON.stringify({ en: 'Paneer Makhani, Dal Tadka, seasonal sabzi, jeera rice, 2 tandoori rotis, raita, papad & sweet.', ne: 'पनिर मखनी, दाल तड्का, मौसमी तरकारी, जिरा राइस, २ रोटी, रायता, पापड र मिठाई।', hi: 'पनीर मखनी, दाल तड़का, मौसमी सब्जी, जीरा राइस, 2 रोटी, रायता, पापड़ और मिठाई।' })
      );

      // Ensure full 12-item Parikar pure-veg menu exists
      const extraDishes: [string, Record<'en' | 'ne' | 'hi', string>, Record<'en' | 'ne' | 'hi', string>, number, number, string[], string, string][] = [
        [
          'Breakfast',
          { en: 'Parikar Satvik Morning Nashta Platter', ne: 'परिकर सात्विक बिहानी नास्ता', hi: 'परिकर सात्विक मॉर्निंग नाश्ता प्लैटर' },
          { en: 'Hot poori-bhaji, seasonal fruit bowl, roasted poha, and masala chai prepared without onion or garlic.', ne: 'तातो पुरी-भाजी, फलफूल, पोहा र मसला चिया (प्याज-लसुन रहित)।', hi: 'ताज़ा पूरी-भाजी, मौसमी फल, पोहा और मसाला चाय (बिना प्याज-लहसुन)।' },
          450, 1, ['Gluten', 'Dairy'], 'Breakfast (07:00 - 10:00)', '/assets/hotel/parikar/parikar-1.jpg',
        ],
        [
          'Breakfast',
          { en: 'Aloo Paratha & Homemade Curd', ne: 'आलु पराठा र दही', hi: 'आलू पराठा और ताज़ा दही' },
          { en: 'Two whole-wheat griddle parathas stuffed with spiced potato, served with fresh dahi and mango pickle.', ne: 'दुई वटा तातो आलु पराठा, ताजा दही र अचार।', hi: 'दो गर्म आलू पराठे, घर का ताज़ा दही और अचार।' },
          320, 1, ['Gluten', 'Dairy'], 'Breakfast (07:00 - 10:00)', '/assets/hotel/parikar/parikar-2.jpg',
        ],
        [
          'Signature Thali',
          { en: 'Pashupati Executive Pure-Veg Thali', ne: 'पशुपति कार्यकारी शुद्ध शाकाहारी थाली', hi: 'पशुपति एग्जीक्यूटिव शुद्ध शाकाहारी थाली' },
          { en: 'Balanced Nepalese and North Indian vegetarian thali with dal, two curries, pulao, roti, salad & dessert.', ne: 'दाल, दुई तरकारी, पुलाउ, रोटी, सलाद र मिठाई सहितको पूर्ण शाकाहारी थाली।', hi: 'दाल, दो सब्जियां, पुलाव, रोटी, सलाद और मिठाई के साथ संपूर्ण शाकाहारी थाली।' },
          590, 0, ['Dairy', 'Gluten'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-3.jpg',
        ],
        [
          'Satvik Special',
          { en: 'Ghee Khichdi, Gujarati Kadhi & Papad', ne: 'घ्यू खिचडी, कढी र पापड', hi: 'देसी घी खिचड़ी, कढ़ी और पापड़' },
          { en: 'Comforting moong-dal rice khichdi tempered with pure cow ghee and cumin alongside soothing spiced kadhi.', ne: 'शुद्ध गाईको घ्यूमा पकाइएको मुग दाल खिचडी र कढी।', hi: 'शुद्ध देसी घी में बनी मूंग दाल खिचड़ी और स्वादिष्ट कढ़ी।' },
          360, 1, ['Dairy'], 'All Day (07:00 - 22:00)', '/assets/hotel/parikar/parikar-4.jpg',
        ],
        [
          'Nepalese Specialties',
          { en: 'Traditional Nepali Veg Dal-Bhat-Tarkari', ne: 'परम्परागत नेपाली शाकाहारी दाल-भात-तरकारी', hi: 'पारंपरिक नेपाली शाकाहारी दाल-भात-तरकारी' },
          { en: 'Steamed Basmati rice, jimbu-tempered black lentil dal, saag, aloo-tarkari, gundruk achar & ghee.', ne: 'बासमती चामल, जिम्बु झानेको दाल, साग, तरकारी, गुन्द्रुक र घ्यू।', hi: 'बासमती चावल, जिम्बू तड़का दाल, साग, सब्जी, अचार और देसी घी।' },
          480, 1, ['Dairy'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-2.jpg',
        ],
        [
          'Indian Main Course',
          { en: 'Paneer Butter Masala & 2 Butter Naan', ne: 'पनिर बटर मसला र २ बटर नान', hi: 'पनीर बटर मसाला और 2 बटर नान' },
          { en: 'Cottage cheese simmered in creamy tomato-cashew gravy served with freshly baked clay-oven butter naan.', ne: 'टमाटर-काजुको ग्रेभीमा पकाइएको पनिर बटर मसला र तन्दुरी बटर नान।', hi: 'टमाटर-काजू की मखमली ग्रेवी में पनीर बटर मसाला और तंदूरी बटर नान।' },
          580, 0, ['Dairy', 'Gluten', 'Nuts'], 'Lunch & Dinner (11:30 - 22:00)', '/assets/hotel/parikar/parikar-1.jpg',
        ],
        [
          'Desserts',
          { en: 'Hot Gulab Jamun (2 pcs) / Kesar Kheer', ne: 'तातो गुलाब जामुन / केसर खिर', hi: 'गर्म गुलाब जामुन / केसर खीर' },
          { en: 'Classic Satvik Indian milk-solid dumplings in cardamom rose syrup or saffron rice pudding.', ne: 'इलाइची र गुलाब जलमा भिजाइएको तातो गुलाब जामुन वा केसरिया खिर।', hi: 'इलायची और गुलाब जल की चाशनी में गर्म गुलाब जामुन या केसर खीर।' },
          240, 1, ['Dairy', 'Nuts'], 'All Day (07:00 - 22:00)', '/assets/hotel/parikar/parikar-3.jpg',
        ],
      ];
      for (const [cat, nm, desc, price, satvik, allergens, timing, imgUrl] of extraDishes) {
        const exists = db.prepare(`SELECT id FROM restaurant_menu_items WHERE name_json LIKE ? LIMIT 1`).get(`%${nm.en}%`);
        if (!exists) {
          db.prepare(`
            INSERT INTO restaurant_menu_items (category, name_json, description_json, price_npr, is_pure_veg, no_onion_garlic, allergens_json, timing, available, image_url)
            VALUES (?, ?, ?, ?, 1, ?, ?, ?, 1, ?)
          `).run(cat, JSON.stringify(nm), JSON.stringify(desc), price, satvik, JSON.stringify(allergens), timing, imgUrl);
        }
      }

      // Sync default spa rates if still 0
      db.prepare(`UPDATE spa_services SET price_npr = 2800, requires_confirmation = 0 WHERE category = 'spa' AND price_npr = 0`).run();
      db.prepare(`UPDATE spa_services SET price_npr = 1200, requires_confirmation = 0 WHERE category = 'sauna_steam' AND price_npr = 0`).run();
      db.prepare(`UPDATE spa_services SET price_npr = 800, requires_confirmation = 0 WHERE category = 'yoga' AND price_npr = 0`).run();
      db.prepare(`UPDATE spa_services SET price_npr = 650, requires_confirmation = 0 WHERE category = 'meditation' AND price_npr = 0`).run();

      void demoRefs;
      db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES ('production_launch_cleanup_v1', '1', CURRENT_TIMESTAMP)`).run();
    });
    cleanupTx.immediate();
  }

  // 12. Dynamic Yield Management Seed (Rules, Per-Room Guardrails & Automation Rule)
  const guardrailCount = (db.prepare(`SELECT COUNT(*) as c FROM yield_guardrails`).get() as { c: number }).c;
  if (guardrailCount === 0) {
    const rts = db.prepare(`SELECT id, base_rate_npr FROM room_types`).all() as { id: string; base_rate_npr: number }[];
    const insGr = db.prepare(`
      INSERT OR IGNORE INTO yield_guardrails (
        room_type_id, dynamic_pricing_enabled, min_rate_npr, max_rate_npr,
        max_discount_percent, max_surge_percent, auto_apply_threshold_percent, updated_by
      ) VALUES (?, 1, ?, ?, 20, 35, 20, 'system')
    `);
    for (const rt of rts) {
      const base = Number(rt.base_rate_npr || 2500);
      const floorRate = Math.max(500, Math.round((base * 0.78) / 50) * 50);
      const ceilRate = Math.round((base * 1.4) / 50) * 50;
      insGr.run(rt.id, floorRate, ceilRate);
    }
  }

  const yieldRuleCount = (db.prepare(`SELECT COUNT(*) as c FROM yield_rules`).get() as { c: number }).c;
  if (yieldRuleCount === 0) {
    const insYr = db.prepare(`
      INSERT INTO yield_rules (
        name, rule_type, room_type_id, adjustment_type, adjustment_value,
        min_occupancy_pct, max_occupancy_pct, min_lead_days, max_lead_days,
        min_nights, days_of_week, start_date, end_date, stack_mode, priority,
        requires_approval, active, badge_text, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'system')
    `);
    insYr.run('Low Occupancy Value Saver (< 25% Occ)', 'occupancy', null, 'percent', -10, 0, 24, null, null, null, '', '', '', 'stack', 20, 0, 'Value Saver -10%');
    insYr.run('High Demand Surge (70–84% Occ)', 'occupancy', null, 'percent', 12, 70, 84, null, null, null, '', '', '', 'stack', 30, 0, 'High Demand');
    insYr.run('Peak Occupancy Last Rooms (>= 85% Occ)', 'occupancy', null, 'percent', 20, 85, 100, null, null, null, '', '', '', 'stack', 40, 1, 'Last Few Rooms');
    insYr.run('Friday & Saturday Weekend Rate', 'weekend', null, 'percent', 10, null, null, null, null, null, '5,6', '', '', 'stack', 25, 0, 'Weekend Rate');
    insYr.run('Early Bird 14+ Days Advance', 'lead_time', null, 'percent', -8, null, null, 14, 365, null, '', '', '', 'stack', 15, 0, 'Early Bird -8%');
    insYr.run('Same-Day Last-Minute Unsold Drop', 'lead_time', null, 'percent', -10, 0, 69, 0, 0, null, '', '', '', 'stack', 18, 0, 'Tonight Deal -10%');
    insYr.run('Extended Pilgrimage Stay (3+ Nights)', 'length_of_stay', null, 'percent', -10, null, null, null, null, 3, '', '', '', 'stack', 22, 0, '3+ Nights -10%');
  }

  db.prepare(`
    INSERT OR IGNORE INTO automation_rules (rule_key, name, description, category, enabled, schedule_minutes, config_json)
    VALUES (?, ?, ?, ?, 1, 60, ?)
  `).run(
    'dynamic_yield_pricing',
    'Dynamic Yield & Rate Fluctuation Sweep',
    'Continuously monitors room-category occupancy, weekends, lead-time, and seasonal rules to calculate dynamic NPR tariffs within floor/ceiling guardrails.',
    'Revenue & Yield',
    JSON.stringify({ lookahead_days: 14, require_approval_above_threshold: true })
  );

  // 13. Safe RBAC migration v2 for KDS, Junior F&B, Front Office Manager, Bulk CSV & Refund separation
  const rbacV2 = db.prepare(`SELECT value FROM app_kv_settings WHERE key = 'rbac_migrated_full_ops_v2'`).get();
  if (!rbacV2) {
    const insPerm = db.prepare(`INSERT OR IGNORE INTO role_permissions (role, permissions_json, updated_by) VALUES (?, ?, 'system')`);
    for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
      insPerm.run(role, JSON.stringify(perms));
    }
    const grantList: Partial<Record<StaffRole, Permission[]>> = {
      super_admin: DEFAULT_ROLE_PERMISSIONS.super_admin,
      owner: DEFAULT_ROLE_PERMISSIONS.owner,
      manager: ['rates:bulk_csv', 'restaurant:order', 'restaurant:void', 'kitchen:read', 'kitchen:write', 'finance:refund'],
      front_office_manager: DEFAULT_ROLE_PERMISSIONS.front_office_manager,
      booking_manager: ['rates:bulk_csv'],
      restaurant_manager: ['restaurant:order', 'restaurant:void', 'kitchen:read', 'kitchen:write', 'rates:bulk_csv'],
      kitchen_head: DEFAULT_ROLE_PERMISSIONS.kitchen_head,
      restaurant_junior: DEFAULT_ROLE_PERMISSIONS.restaurant_junior,
      accountant: ['finance:refund'],
    };
    for (const [roleKey, addPerms] of Object.entries(grantList)) {
      const r = roleKey as StaffRole;
      const row = db.prepare(`SELECT permissions_json FROM role_permissions WHERE role = ?`).get(r) as { permissions_json: string } | undefined;
      if (row && addPerms) {
        try {
          const cur = JSON.parse(row.permissions_json) as Permission[];
          const merged = Array.from(new Set([...cur, ...addPerms]));
          db.prepare(`UPDATE role_permissions SET permissions_json = ? WHERE role = ?`).run(JSON.stringify(merged), r);
          setDynamicRolePermissions(r, merged);
        } catch {
          // keep current
        }
      }
    }
    db.prepare(`INSERT OR REPLACE INTO app_kv_settings (key, value, updated_at) VALUES ('rbac_migrated_full_ops_v2', '1', CURRENT_TIMESTAMP)`).run();
  }
}
