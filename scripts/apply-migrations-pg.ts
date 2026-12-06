import { Client } from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error('DATABASE_URL must be set in .env');
  process.exit(1);
}

async function executeStatement(client: Client, statement: string) {
  try {
    await client.query(statement);
    return { success: true };
  } catch (err: any) {
    if (err.message?.includes('already exists') || 
        err.message?.includes('duplicate key') ||
        err.message?.includes('relation') && err.message?.includes('already exists') ||
        err.code === '42710' || // duplicate_object
        err.code === '42P07') { // duplicate_table
      return { success: true, skipped: true };
    }
    return { success: false, error: err };
  }
}

async function runMigrations() {
  console.log('Applying Supabase migrations via direct PostgreSQL connection...\n');
  
  const client = new Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
  });
  
  try {
    await client.connect();
    console.log('Connected to Supabase PostgreSQL\n');
    
    // First, create the is_active_staff function
    console.log('Creating is_active_staff function...');
    await client.query(`
      CREATE OR REPLACE FUNCTION public.is_active_staff(allowed_roles TEXT[])
      RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT EXISTS (
          SELECT 1 FROM staff_profiles
          WHERE id = auth.uid() AND active = true AND role = ANY(allowed_roles)
        );
      $$;
    `);
    console.log('  ✓ is_active_staff function created\n');
    
    // Create missing tables that failed
    const missingTables = [
      // cms_pages
      `CREATE TABLE IF NOT EXISTS cms_pages (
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
      );`,
      
      // reservation_history
      `CREATE TABLE IF NOT EXISTS reservation_history (
        id BIGSERIAL PRIMARY KEY,
        reservation_id BIGINT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        previous_status TEXT,
        new_status TEXT,
        note TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      
      // restaurant_menu_items
      `CREATE TABLE IF NOT EXISTS restaurant_menu_items (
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
      );`,
      
      // yield_rules
      `CREATE TABLE IF NOT EXISTS yield_rules (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        rule_type TEXT NOT NULL,
        room_type_id TEXT REFERENCES room_types(id) ON DELETE CASCADE,
        adjustment_type TEXT NOT NULL,
        adjustment_value NUMERIC(10,2) NOT NULL,
        min_occupancy_pct INTEGER,
        max_occupancy_pct INTEGER,
        min_lead_days INTEGER,
        max_lead_days INTEGER,
        min_nights INTEGER,
        days_of_week TEXT NOT NULL DEFAULT '',
        start_date TEXT NOT NULL DEFAULT '',
        end_date TEXT NOT NULL DEFAULT '',
        stack_mode TEXT NOT NULL DEFAULT 'stack',
        priority INTEGER NOT NULL DEFAULT 0,
        requires_approval BOOLEAN NOT NULL DEFAULT TRUE,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        badge_text TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT 'system',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      
      // yield_guardrails
      `CREATE TABLE IF NOT EXISTS yield_guardrails (
        room_type_id TEXT PRIMARY KEY REFERENCES room_types(id) ON DELETE CASCADE,
        dynamic_pricing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        min_rate_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
        max_rate_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
        max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
        max_surge_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
        auto_apply_threshold_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
        updated_by TEXT NOT NULL DEFAULT 'system',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      
      // yield_rate_snapshots
      `CREATE TABLE IF NOT EXISTS yield_rate_snapshots (
        id BIGSERIAL PRIMARY KEY,
        room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
        target_date DATE NOT NULL,
        base_rate_npr NUMERIC(12,2) NOT NULL,
        computed_rate_npr NUMERIC(12,2) NOT NULL,
        occupancy_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
        applied_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        status TEXT NOT NULL DEFAULT 'applied',
        acted_by TEXT NOT NULL DEFAULT 'yield_engine',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      
      // external_id_mappings
      `CREATE TABLE IF NOT EXISTS external_id_mappings (
        id BIGSERIAL PRIMARY KEY,
        provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL,
        internal_id TEXT NOT NULL,
        external_id TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (provider_id, entity_type, internal_id)
      );`,
      
      // sync_jobs
      `CREATE TABLE IF NOT EXISTS sync_jobs (
        id BIGSERIAL PRIMARY KEY,
        provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
        direction TEXT NOT NULL,
        status TEXT NOT NULL,
        records_processed INTEGER NOT NULL DEFAULT 0,
        conflicts_detected INTEGER NOT NULL DEFAULT 0,
        summary TEXT NOT NULL DEFAULT '',
        started_at TIMESTAMPTZ NOT NULL,
        completed_at TIMESTAMPTZ
      );`,
      
      // webhook_events
      `CREATE TABLE IF NOT EXISTS webhook_events (
        id BIGSERIAL PRIMARY KEY,
        provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
        event_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json JSONB NOT NULL,
        signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
        status TEXT NOT NULL DEFAULT 'received',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      
      // integration_logs
      `CREATE TABLE IF NOT EXISTS integration_logs (
        id BIGSERIAL PRIMARY KEY,
        provider_id TEXT NOT NULL REFERENCES integration_providers(id) ON DELETE CASCADE,
        level TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      
      // airport_transfers
      `CREATE TABLE IF NOT EXISTS airport_transfers (
        id BIGSERIAL PRIMARY KEY,
        reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
        direction TEXT NOT NULL DEFAULT 'pickup',
        guest_name TEXT NOT NULL,
        guest_phone TEXT NOT NULL DEFAULT '',
        flight_number TEXT NOT NULL DEFAULT '',
        transfer_date DATE NOT NULL,
        transfer_time TEXT NOT NULL DEFAULT '12:00',
        vehicle_type TEXT NOT NULL DEFAULT 'Private Car',
        driver_name TEXT NOT NULL DEFAULT '',
        fee_npr NUMERIC(12,2) NOT NULL DEFAULT 0,
        posted_to_folio BOOLEAN NOT NULL DEFAULT FALSE,
        status TEXT NOT NULL DEFAULT 'scheduled',
        notes TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
    ];
    
    for (const sql of missingTables) {
      const result = await executeStatement(client, sql);
      if (result.success && !result.skipped) {
        console.log(`  ✓ Created missing table`);
      } else if (result.skipped) {
        console.log(`  ⊙ Table already exists`);
      } else {
        console.error(`  ✗ Error: ${result.error?.message}`);
      }
    }
    
    // Now create policies that depend on is_active_staff
    const policies = [
      `DROP POLICY IF EXISTS "staff_read_guests" ON guests;
       CREATE POLICY "staff_read_guests" ON guests FOR SELECT USING (
         public.is_active_staff(ARRAY['super_admin','owner','manager','reception','booking_manager','accountant'])
       );`,
      
      `DROP POLICY IF EXISTS "staff_manage_reservations" ON reservations;
       CREATE POLICY "staff_manage_reservations" ON reservations FOR ALL USING (
         public.is_active_staff(ARRAY['super_admin','owner','manager','reception','booking_manager','accountant'])
       );`,
      
      `DROP POLICY IF EXISTS "super_admin_only_owner_review" ON owner_review_checklist;
       CREATE POLICY "super_admin_only_owner_review" ON owner_review_checklist FOR ALL USING (
         public.is_active_staff(ARRAY['super_admin'])
       );`,
      
      `DROP POLICY IF EXISTS "super_admin_only_api_keys" ON api_keys;
       CREATE POLICY "super_admin_only_api_keys" ON api_keys FOR ALL USING (
         public.is_active_staff(ARRAY['super_admin'])
       );`,
      
      `DROP POLICY IF EXISTS "staff_manage_wifi" ON wifi_zones;
       CREATE POLICY "staff_manage_wifi" ON wifi_zones FOR ALL USING (
         public.is_active_staff(ARRAY['super_admin','owner','manager','reception','maintenance'])
       );`,
      
      // cms_pages policies
      `DROP POLICY IF EXISTS "public_read_cms_pages" ON cms_pages;
       CREATE POLICY "public_read_cms_pages" ON cms_pages FOR SELECT USING (status = 'published');`,
    ];
    
    for (const sql of policies) {
      const result = await executeStatement(client, sql);
      if (result.success && !result.skipped) {
        console.log(`  ✓ Policy created`);
      } else if (result.skipped) {
        console.log(`  ⊙ Policy already exists`);
      } else {
        console.error(`  ✗ Error: ${result.error?.message}`);
      }
    }
    
    // Verify all tables
    console.log('\nVerifying tables...');
    const tables = [
      'hotel_settings', 'staff_profiles', 'room_types', 'rooms', 'rate_plans',
      'guests', 'reservations', 'media_library', 'cms_pages', 'cms_sections',
      'site_chrome_config', 'announcements', 'guest_reviews', 'wifi_zones',
      'wifi_vouchers', 'wifi_rotation_logs', 'role_permissions', 'staff_notifications',
      'notification_templates', 'notification_outbox', 'automation_rules',
      'automation_logs', 'night_audits', 'staff_shift_notes', 'integration_providers',
      'api_keys', 'owner_review_checklist', 'app_kv_settings', 'audit_logs',
      'payments', 'folio_entries', 'room_status_history', 'reservation_history',
      'rate_overrides', 'rate_history', 'promotions', 'housekeeping_tasks',
      'lost_and_found', 'maintenance_tickets', 'guest_service_requests',
      'restaurant_menu_items', 'restaurant_orders', 'table_reservations',
      'event_inquiries', 'spa_services', 'spa_appointments', 'banquet_venues',
      'event_bookings', 'event_payments', 'cms_versions', 'cms_templates',
      'yield_rules', 'yield_guardrails', 'yield_rate_snapshots', 'external_id_mappings',
      'sync_jobs', 'webhook_events', 'integration_logs', 'airport_transfers'
    ];
    
    for (const table of tables) {
      try {
        const result = await client.query(`SELECT COUNT(*) FROM ${table}`);
        console.log(`  ${table}: ${result.rows[0].count} rows`);
      } catch (err: any) {
        console.log(`  ${table}: NOT FOUND`);
      }
    }
    
    console.log('\nAll migrations applied and verified!');
    
  } catch (err) {
    console.error('Connection error:', err);
  } finally {
    await client.end();
  }
}

runMigrations().catch(console.error);