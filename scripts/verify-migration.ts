import { Client } from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function verify() {
  await client.connect();
  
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
  
  await client.end();
}

verify().catch(console.error);