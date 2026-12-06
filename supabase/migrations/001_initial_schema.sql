-- Hotel Ananda Pashupati — Production Supabase / PostgreSQL Schema & RLS Policies
-- Execute via Supabase SQL Editor or CLI migrations when deploying to Supabase cloud.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS hotel_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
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
  checkin_time TIME NOT NULL DEFAULT '14:00',
  checkout_time TIME NOT NULL DEFAULT '11:00',
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 13.00,
  service_charge_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  tax_requires_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN (
    'super_admin','owner','manager','reception','booking_manager',
    'housekeeping','maintenance','restaurant_manager','accountant','content_editor','viewer'
  )),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_types (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  name_json JSONB NOT NULL,
  subtitle_json JSONB NOT NULL,
  description_json JSONB NOT NULL,
  base_rate_npr NUMERIC(12,2) NOT NULL,
  extra_adult_npr NUMERIC(12,2) NOT NULL DEFAULT 600,
  extra_child_npr NUMERIC(12,2) NOT NULL DEFAULT 350,
  max_adults INTEGER NOT NULL,
  max_children INTEGER NOT NULL,
  max_occupancy INTEGER NOT NULL,
  bed_configuration TEXT NOT NULL,
  area_sqm INTEGER NOT NULL DEFAULT 22,
  has_ac BOOLEAN NOT NULL DEFAULT TRUE,
  amenities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  images_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  requires_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rooms (
  id BIGSERIAL PRIMARY KEY,
  room_number TEXT NOT NULL UNIQUE,
  room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
  floor INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN (
    'available','reserved','occupied','dirty','cleaning','inspected','out_of_service','maintenance'
  )),
  notes TEXT NOT NULL DEFAULT '',
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  block_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name_json JSONB NOT NULL,
  description_json JSONB NOT NULL,
  multiplier NUMERIC(5,3) NOT NULL DEFAULT 1.000,
  flat_addon_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  includes_breakfast BOOLEAN NOT NULL DEFAULT FALSE,
  refundable BOOLEAN NOT NULL DEFAULT TRUE,
  min_stay INTEGER NOT NULL DEFAULT 1,
  max_stay INTEGER NOT NULL DEFAULT 30,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS guests (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Nepal',
  vip_status TEXT NOT NULL DEFAULT 'standard',
  preferences TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
  id BIGSERIAL PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  guest_id BIGINT NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
  room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
  rate_plan_id TEXT NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
  assigned_room_id BIGINT REFERENCES rooms(id) ON DELETE SET NULL,
  check_in DATE NOT NULL,
  check_out DATE NOT NULL,
  nights INTEGER NOT NULL CHECK (nights > 0),
  adults INTEGER NOT NULL CHECK (adults > 0),
  children INTEGER NOT NULL DEFAULT 0,
  rooms_count INTEGER NOT NULL DEFAULT 1,
  booking_source TEXT NOT NULL DEFAULT 'direct_web',
  booking_type TEXT NOT NULL DEFAULT 'individual',
  status TEXT NOT NULL DEFAULT 'confirmed',
  promo_code TEXT,
  subtotal_npr NUMERIC(12,2) NOT NULL,
  discount_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  extras_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  service_charge_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_npr NUMERIC(12,2) NOT NULL,
  paid_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  payment_method TEXT NOT NULL DEFAULT 'pay_at_hotel',
  special_requests TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pg_res_dates ON reservations(check_in, check_out, status);

-- Enable Row Level Security (RLS) on all tables
ALTER TABLE hotel_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;

-- Public read access only for non-sensitive catalog tables
CREATE POLICY "public_read_hotel_settings" ON hotel_settings FOR SELECT USING (true);
CREATE POLICY "public_read_room_types" ON room_types FOR SELECT USING (true);
CREATE POLICY "public_read_rate_plans" ON rate_plans FOR SELECT USING (active = true);

-- Staff access helper function
CREATE OR REPLACE FUNCTION public.is_active_staff(allowed_roles TEXT[])
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM staff_profiles
    WHERE id = auth.uid() AND active = true AND role = ANY(allowed_roles)
  );
$$;

CREATE POLICY "staff_read_guests" ON guests FOR SELECT USING (
  public.is_active_staff(ARRAY['super_admin','owner','manager','reception','booking_manager','accountant'])
);
CREATE POLICY "staff_manage_reservations" ON reservations FOR ALL USING (
  public.is_active_staff(ARRAY['super_admin','owner','manager','reception','booking_manager','accountant'])
);
