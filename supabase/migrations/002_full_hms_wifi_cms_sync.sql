-- Hotel Ananda Pashupati — Full HMS, Wi-Fi, Visual CMS, Spa, Banquet, Folio, Reviews & Automation Sync
-- Run AFTER 001_initial_schema.sql in Supabase SQL Editor or via `supabase db push`.

-- 1. Align Phase-1 tables with extended columns
ALTER TABLE hotel_settings
  ADD COLUMN IF NOT EXISTS wifi_ssid TEXT NOT NULL DEFAULT 'Ananda_Guest_WiFi',
  ADD COLUMN IF NOT EXISTS wifi_instructions TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NOT NULL DEFAULT 27.7076,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NOT NULL DEFAULT 85.3496,
  ADD COLUMN IF NOT EXISTS pashupatinath_distance_m INTEGER NOT NULL DEFAULT 450,
  ADD COLUMN IF NOT EXISTS airport_distance_km NUMERIC(5,2) NOT NULL DEFAULT 1.00;

ALTER TABLE staff_profiles
  DROP CONSTRAINT IF EXISTS staff_profiles_role_check;
ALTER TABLE staff_profiles
  ADD CONSTRAINT staff_profiles_role_check CHECK (role IN (
    'super_admin','owner','manager','reception','booking_manager',
    'housekeeping','maintenance','restaurant_manager','accountant','content_editor','marketing','viewer'
  ));

ALTER TABLE room_types
  ADD COLUMN IF NOT EXISTS area_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rate_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS confirmation_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bathroom_features TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS seating_area TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS entertainment TEXT NOT NULL DEFAULT '';

ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS id_type TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS id_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS id_issuing_country TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS id_expiry TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS id_front_image TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS id_back_image TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dob TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS company_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS company_vat_pan TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS purpose_of_visit TEXT NOT NULL DEFAULT 'Pilgrimage / Tourism',
  ADD COLUMN IF NOT EXISTS arriving_from TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS next_destination TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS kyc_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS kyc_verified_by TEXT,
  ADD COLUMN IF NOT EXISTS vip_manual_lock BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS payment_txn_ref TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS qr_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qr_verified_by TEXT,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_in_by TEXT,
  ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_by TEXT;

-- 2. Operational PMS, Finance, Housekeeping, Maintenance & QR Service Tables
CREATE TABLE IF NOT EXISTS reservation_history (
  id BIGSERIAL PRIMARY KEY,
  reservation_id BIGINT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  reservation_id BIGINT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  amount_npr NUMERIC(12,2) NOT NULL,
  payment_type TEXT NOT NULL DEFAULT 'payment',
  method TEXT NOT NULL,
  reference_note TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS folio_entries (
  id BIGSERIAL PRIMARY KEY,
  reservation_id BIGINT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_npr NUMERIC(12,2) NOT NULL,
  reference_id TEXT NOT NULL DEFAULT '',
  reversed_entry_id BIGINT REFERENCES folio_entries(id),
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pg_folio_res ON folio_entries(reservation_id);

CREATE TABLE IF NOT EXISTS room_status_history (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_overrides (
  id BIGSERIAL PRIMARY KEY,
  room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  override_rate_npr NUMERIC(12,2) NOT NULL,
  label TEXT NOT NULL,
  is_weekend_only BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_history (
  id BIGSERIAL PRIMARY KEY,
  room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
  previous_rate_npr NUMERIC(12,2) NOT NULL,
  new_rate_npr NUMERIC(12,2) NOT NULL,
  changed_by TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS promotions (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  discount_percent NUMERIC(5,2) NOT NULL,
  valid_from DATE NOT NULL,
  valid_to DATE NOT NULL,
  min_nights INTEGER NOT NULL DEFAULT 1,
  usage_limit INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  requires_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS housekeeping_tasks (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  task_type TEXT NOT NULL DEFAULT 'turnover',
  status TEXT NOT NULL DEFAULT 'dirty',
  priority TEXT NOT NULL DEFAULT 'normal',
  assigned_to TEXT NOT NULL DEFAULT 'Unassigned',
  checklist_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lost_and_found (
  id BIGSERIAL PRIMARY KEY,
  room_number TEXT NOT NULL,
  item_description TEXT NOT NULL,
  found_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'held',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_tickets (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT REFERENCES rooms(id) ON DELETE SET NULL,
  location TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'reported',
  description TEXT NOT NULL,
  assigned_to TEXT NOT NULL DEFAULT 'Unassigned',
  takes_room_out_of_service BOOLEAN NOT NULL DEFAULT FALSE,
  image_url TEXT,
  resolution_notes TEXT NOT NULL DEFAULT '',
  verified_by TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_service_requests (
  id BIGSERIAL PRIMARY KEY,
  room_number TEXT NOT NULL,
  guest_name TEXT NOT NULL DEFAULT 'In-House Guest',
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'pending',
  details TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'qr',
  assigned_to TEXT NOT NULL DEFAULT 'Front Desk',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Parikar Pure Veg Dining, Table Reservations, Spa & Banquet Tables
CREATE TABLE IF NOT EXISTS restaurant_menu_items (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  name_json JSONB NOT NULL,
  description_json JSONB NOT NULL,
  price_npr NUMERIC(12,2) NOT NULL,
  is_pure_veg BOOLEAN NOT NULL DEFAULT TRUE,
  no_onion_garlic BOOLEAN NOT NULL DEFAULT FALSE,
  allergens_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  timing TEXT NOT NULL DEFAULT 'All Day (07:00 - 22:00)',
  available BOOLEAN NOT NULL DEFAULT TRUE,
  image_url TEXT NOT NULL DEFAULT '/assets/hotel/parikar/parikar-1.jpg'
);

CREATE TABLE IF NOT EXISTS restaurant_orders (
  id BIGSERIAL PRIMARY KEY,
  reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
  room_number TEXT NOT NULL DEFAULT 'Walk-in',
  table_number TEXT NOT NULL DEFAULT '',
  guest_name TEXT NOT NULL,
  items_json JSONB NOT NULL,
  order_type TEXT NOT NULL DEFAULT 'dine_in',
  kitchen_notes TEXT NOT NULL DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT 'open',
  payment_method TEXT NOT NULL DEFAULT 'unpaid',
  payment_txn_ref TEXT NOT NULL DEFAULT '',
  subtotal_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  service_charge_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_npr NUMERIC(12,2) NOT NULL,
  charge_to_room BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'received',
  settled_at TIMESTAMPTZ,
  kot_printed_count INTEGER NOT NULL DEFAULT 0,
  bill_number TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS table_reservations (
  id BIGSERIAL PRIMARY KEY,
  booking_ref TEXT NOT NULL UNIQUE,
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL DEFAULT '',
  guest_phone TEXT NOT NULL,
  party_size INTEGER NOT NULL DEFAULT 2,
  reservation_date DATE NOT NULL,
  time_slot TEXT NOT NULL,
  table_number TEXT NOT NULL DEFAULT '',
  dietary_preference TEXT NOT NULL DEFAULT 'pure_veg',
  special_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  source TEXT NOT NULL DEFAULT 'online',
  assigned_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_inquiries (
  id BIGSERIAL PRIMARY KEY,
  inquiry_type TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  event_date DATE,
  guest_count INTEGER NOT NULL DEFAULT 1,
  rooms_required INTEGER NOT NULL DEFAULT 0,
  food_requirements TEXT NOT NULL DEFAULT '100% Pure Vegetarian',
  quote_npr NUMERIC(12,2),
  status TEXT NOT NULL DEFAULT 'new',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spa_services (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'spa',
  name_json JSONB NOT NULL,
  description_json JSONB NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  price_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  requires_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS spa_appointments (
  id BIGSERIAL PRIMARY KEY,
  service_id BIGINT NOT NULL REFERENCES spa_services(id) ON DELETE RESTRICT,
  reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
  guest_name TEXT NOT NULL,
  guest_phone TEXT NOT NULL DEFAULT '',
  room_number TEXT NOT NULL DEFAULT 'Walk-in',
  appointment_date DATE NOT NULL,
  appointment_time TEXT NOT NULL DEFAULT '10:00',
  therapist_name TEXT NOT NULL DEFAULT 'Assigned on arrival',
  status TEXT NOT NULL DEFAULT 'scheduled',
  price_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  charge_to_room BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS banquet_venues (
  id TEXT PRIMARY KEY,
  name_json JSONB NOT NULL,
  venue_type TEXT NOT NULL,
  capacity_theater INTEGER NOT NULL DEFAULT 0,
  capacity_banquet INTEGER NOT NULL DEFAULT 0,
  capacity_boardroom INTEGER NOT NULL DEFAULT 0,
  base_rate_half_day_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  base_rate_full_day_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  equipment_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  image_url TEXT NOT NULL DEFAULT '/assets/hotel/banquet/banquet-1.jpeg',
  requires_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS event_bookings (
  id BIGSERIAL PRIMARY KEY,
  venue_id TEXT NOT NULL REFERENCES banquet_venues(id) ON DELETE RESTRICT,
  reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
  event_title TEXT NOT NULL,
  organizer_name TEXT NOT NULL,
  organizer_email TEXT NOT NULL DEFAULT '',
  organizer_phone TEXT NOT NULL DEFAULT '',
  event_date DATE NOT NULL,
  start_time TEXT NOT NULL DEFAULT '09:00',
  end_time TEXT NOT NULL DEFAULT '17:00',
  guest_count INTEGER NOT NULL DEFAULT 20,
  package_name TEXT NOT NULL DEFAULT 'Custom Vegetarian Package',
  seating_style TEXT NOT NULL DEFAULT 'banquet',
  catering_package_name TEXT NOT NULL DEFAULT '100% Pure Vegetarian Banquet',
  per_plate_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  hall_charge_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  equipment_requested TEXT NOT NULL DEFAULT '',
  total_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  advance_paid_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  payment_method TEXT NOT NULL DEFAULT 'bank',
  payment_txn_ref TEXT NOT NULL DEFAULT '',
  beo_number TEXT NOT NULL DEFAULT '',
  menu_notes TEXT NOT NULL DEFAULT '',
  charge_to_folio BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'tentative',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_payments (
  id BIGSERIAL PRIMARY KEY,
  event_booking_id BIGINT NOT NULL REFERENCES event_bookings(id) ON DELETE CASCADE,
  amount_npr NUMERIC(12,2) NOT NULL,
  method TEXT NOT NULL,
  reference_note TEXT NOT NULL DEFAULT '',
  receipt_number TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Visual CMS, Media Library, Reviews, Wi-Fi Ops, RBAC, Notifications & Automation
CREATE TABLE IF NOT EXISTS cms_pages (
  slug TEXT PRIMARY KEY,
  title_json JSONB NOT NULL,
  seo_title_json JSONB NOT NULL,
  seo_description_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  requires_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
  nav_visible BOOLEAN NOT NULL DEFAULT FALSE,
  featured_image TEXT NOT NULL DEFAULT '',
  canonical_url TEXT NOT NULL DEFAULT '',
  og_image TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cms_sections (
  id TEXT PRIMARY KEY,
  page_slug TEXT NOT NULL,
  block_type TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'published',
  scheduled_at TIMESTAMPTZ,
  content_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cms_versions (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  snapshot_json JSONB NOT NULL,
  saved_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cms_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'section',
  category TEXT NOT NULL DEFAULT 'Marketing',
  block_type TEXT NOT NULL,
  is_shared BOOLEAN NOT NULL DEFAULT FALSE,
  template_json JSONB NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_chrome_config (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  config_json JSONB NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcements (
  id BIGSERIAL PRIMARY KEY,
  title_json JSONB NOT NULL,
  body_json JSONB NOT NULL,
  cta_route TEXT NOT NULL DEFAULT 'offers',
  active BOOLEAN NOT NULL DEFAULT FALSE,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS media_library (
  id BIGSERIAL PRIMARY KEY,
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
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  file_size BIGINT NOT NULL DEFAULT 0,
  focal_point TEXT NOT NULL DEFAULT '50% 50%',
  crop_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_reviews (
  id BIGSERIAL PRIMARY KEY,
  reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
  booking_reference TEXT NOT NULL DEFAULT '',
  room_type_id TEXT NOT NULL DEFAULT '',
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'Kathmandu, Nepal',
  rating_overall SMALLINT NOT NULL CHECK (rating_overall BETWEEN 1 AND 5),
  rating_cleanliness SMALLINT NOT NULL DEFAULT 5 CHECK (rating_cleanliness BETWEEN 1 AND 5),
  rating_staff SMALLINT NOT NULL DEFAULT 5 CHECK (rating_staff BETWEEN 1 AND 5),
  rating_dining SMALLINT NOT NULL DEFAULT 5 CHECK (rating_dining BETWEEN 1 AND 5),
  rating_location SMALLINT NOT NULL DEFAULT 5 CHECK (rating_location BETWEEN 1 AND 5),
  title TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'website',
  verified_stay BOOLEAN NOT NULL DEFAULT FALSE,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending',
  staff_reply TEXT NOT NULL DEFAULT '',
  replied_by TEXT,
  replied_at TIMESTAMPTZ,
  lang TEXT NOT NULL DEFAULT 'en',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wifi_zones (
  id BIGSERIAL PRIMARY KEY,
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
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_rotated_at TIMESTAMPTZ,
  rotated_by TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wifi_vouchers (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  passphrase TEXT NOT NULL DEFAULT '',
  ssid TEXT NOT NULL DEFAULT 'Ananda_Banquet_Event',
  zone_code TEXT NOT NULL DEFAULT 'BANQUET-HALL',
  guest_or_event_name TEXT NOT NULL,
  voucher_type TEXT NOT NULL DEFAULT 'banquet_event',
  reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
  event_booking_id BIGINT REFERENCES event_bookings(id) ON DELETE SET NULL,
  max_devices INTEGER NOT NULL DEFAULT 5,
  bandwidth_cap_mbps INTEGER,
  valid_from TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  issued_by TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wifi_rotation_logs (
  id BIGSERIAL PRIMARY KEY,
  zone_id BIGINT NOT NULL REFERENCES wifi_zones(id) ON DELETE CASCADE,
  zone_code TEXT NOT NULL,
  ssid TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'rotate_password',
  actor_email TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT PRIMARY KEY,
  permissions_json JSONB NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_notifications (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_module TEXT NOT NULL DEFAULT 'overview',
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_by TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_templates (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL,
  channel TEXT NOT NULL,
  subject_json JSONB NOT NULL,
  body_json JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id BIGSERIAL PRIMARY KEY,
  event_key TEXT NOT NULL,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued_provider_not_configured',
  idempotency_key TEXT UNIQUE,
  category TEXT NOT NULL DEFAULT 'general',
  recipient_name TEXT NOT NULL DEFAULT '',
  html_body TEXT NOT NULL DEFAULT '',
  text_body TEXT NOT NULL DEFAULT '',
  provider_message_id TEXT,
  provider_response TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS automation_rules (
  rule_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  schedule_minutes INTEGER NOT NULL DEFAULT 15,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_run_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT 'never',
  last_summary TEXT NOT NULL DEFAULT '',
  total_runs INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS automation_logs (
  id BIGSERIAL PRIMARY KEY,
  rule_key TEXT NOT NULL,
  trigger_type TEXT NOT NULL DEFAULT 'scheduled',
  status TEXT NOT NULL DEFAULT 'success',
  affected_count INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  executed_by TEXT NOT NULL DEFAULT 'scheduler',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS night_audits (
  audit_date DATE PRIMARY KEY,
  total_rooms INTEGER NOT NULL DEFAULT 0,
  occupied_rooms INTEGER NOT NULL DEFAULT 0,
  occupancy_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  room_revenue_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  dining_revenue_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  spa_revenue_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  event_revenue_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  collected_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  outstanding_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  adr_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  revpar_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  arrivals_count INTEGER NOT NULL DEFAULT 0,
  departures_count INTEGER NOT NULL DEFAULT 0,
  open_housekeeping INTEGER NOT NULL DEFAULT 0,
  open_maintenance INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  run_by TEXT NOT NULL DEFAULT 'scheduler',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_shift_notes (
  id BIGSERIAL PRIMARY KEY,
  department TEXT NOT NULL DEFAULT 'all',
  priority TEXT NOT NULL DEFAULT 'normal',
  message TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  last_sync_at TIMESTAMPTZ,
  next_sync_at TIMESTAMPTZ,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS api_keys (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'availability:read,bookings:write',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS owner_review_checklist (
  screen_key TEXT PRIMARY KEY,
  screen_name TEXT NOT NULL,
  module_group TEXT NOT NULL,
  dev_status TEXT NOT NULL DEFAULT 'Completed',
  test_status TEXT NOT NULL DEFAULT 'Tested',
  owner_status TEXT NOT NULL DEFAULT 'Owner Review Required',
  owner_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_kv_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Enable RLS & Lock Sensitive Operational Tables
ALTER TABLE cms_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_chrome_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE wifi_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE wifi_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_review_checklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE folio_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_cms_pages" ON cms_pages;
CREATE POLICY "public_read_cms_pages" ON cms_pages FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_cms_sections" ON cms_sections;
CREATE POLICY "public_read_cms_sections" ON cms_sections FOR SELECT USING (status = 'published' AND visible = true);

DROP POLICY IF EXISTS "public_read_chrome" ON site_chrome_config;
CREATE POLICY "public_read_chrome" ON site_chrome_config FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_media" ON media_library;
CREATE POLICY "public_read_media" ON media_library FOR SELECT USING (approval_status <> 'rejected');

DROP POLICY IF EXISTS "public_read_reviews" ON guest_reviews;
CREATE POLICY "public_read_reviews" ON guest_reviews FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "super_admin_only_owner_review" ON owner_review_checklist;
CREATE POLICY "super_admin_only_owner_review" ON owner_review_checklist FOR ALL USING (
  public.is_active_staff(ARRAY['super_admin'])
);

DROP POLICY IF EXISTS "super_admin_only_api_keys" ON api_keys;
CREATE POLICY "super_admin_only_api_keys" ON api_keys FOR ALL USING (
  public.is_active_staff(ARRAY['super_admin'])
);

DROP POLICY IF EXISTS "staff_manage_wifi" ON wifi_zones;
CREATE POLICY "staff_manage_wifi" ON wifi_zones FOR ALL USING (
  public.is_active_staff(ARRAY['super_admin','owner','manager','reception','maintenance'])
);

-- 6. Supabase Storage Buckets (Public Hotel Media + Private Guest KYC)
INSERT INTO storage.buckets (id, name, public)
VALUES ('hotel-media', 'hotel-media', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('guest-kyc', 'guest-kyc', false)
ON CONFLICT (id) DO NOTHING;
