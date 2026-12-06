import { Client } from 'pg';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sqlitePath = path.resolve(__dirname, '..', 'data', 'ananda.db');
const sqlite = new Database(sqlitePath);

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error('DATABASE_URL must be set in .env');
  process.exit(1);
}

const client = new Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

async function migrateTable(
  tableName: string,
  selectQuery: string,
  transformRow: (row: any) => any,
  batchSize = 100
): Promise<number> {
  const rows = sqlite.prepare(selectQuery).all() as any[];
  console.log(`Migrating ${tableName}: ${rows.length} rows`);

  let successCount = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize).map(transformRow);
    
    // Build upsert query
    if (batch.length === 0) continue;
    
    const columns = Object.keys(batch[0]);
    const placeholders = batch.map((_, rowIdx) => 
      '(' + columns.map((_, colIdx) => `$${rowIdx * columns.length + colIdx + 1}`).join(', ') + ')'
    ).join(', ');
    
    const values = batch.flatMap(row => columns.map(col => row[col]));
    
    const conflictColumn = columns.includes('id') ? 'id' : columns[0];
    const updateSet = columns.filter(c => c !== conflictColumn).map(c => `${c} = EXCLUDED.${c}`).join(', ');
    
    const query = `
      INSERT INTO ${tableName} (${columns.join(', ')})
      VALUES ${placeholders}
      ON CONFLICT (${conflictColumn}) DO UPDATE SET ${updateSet}
    `;
    
    try {
      await client.query(query, values);
      successCount += batch.length;
    } catch (err: any) {
      console.error(`  Error migrating ${tableName} batch ${i}:`, err.message);
    }
  }
  console.log(`  ${successCount}/${rows.length} rows migrated successfully`);
  return successCount;
}

async function runMigration() {
  console.log('Starting SQLite to Supabase migration via direct PostgreSQL...\n');

  try {
    await client.connect();
    console.log('Connected to Supabase PostgreSQL\n');

    // 1. hotel_settings (single row, id=1)
    console.log('=== 1. hotel_settings ===');
    await migrateTable('hotel_settings', 'SELECT * FROM hotel_settings', (row) => ({
      id: row.id,
      name: row.name,
      tagline: row.tagline,
      address: row.address,
      city: row.city,
      country: row.country,
      phone_primary: row.phone_primary,
      phone_secondary: row.phone_secondary,
      phone_front_desk: row.phone_front_desk,
      whatsapp: row.whatsapp,
      email: row.email,
      website: row.website,
      timezone: row.timezone,
      currency: row.currency,
      checkin_time: row.checkin_time,
      checkout_time: row.checkout_time,
      tax_rate_percent: row.tax_rate_percent,
      service_charge_percent: row.service_charge_percent,
      tax_requires_confirmation: row.tax_requires_confirmation === 1,
      wifi_ssid: row.wifi_ssid,
      wifi_instructions: row.wifi_instructions,
      latitude: row.latitude,
      longitude: row.longitude,
      pashupatinath_distance_m: row.pashupatinath_distance_m,
      airport_distance_km: row.airport_distance_km,
      updated_at: row.updated_at,
    }));

    // 2. staff_users -> staff_profiles (skip auth user creation, just create profiles)
    console.log('\n=== 2. staff_profiles ===');
    const staffRows = sqlite.prepare('SELECT * FROM staff_users WHERE active = 1').all() as any[];
    for (const row of staffRows) {
      // Generate a deterministic UUID from email for staff_profiles
      const crypto = await import('crypto');
      const uuid = crypto.createHash('md5').update(row.email).digest('hex');
      const formattedUuid = `${uuid.slice(0,8)}-${uuid.slice(8,12)}-${uuid.slice(12,16)}-${uuid.slice(16,20)}-${uuid.slice(20,32)}`;
      
      try {
        await client.query(`
          INSERT INTO staff_profiles (id, full_name, email, role, active, created_at)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            role = EXCLUDED.role,
            active = EXCLUDED.active
        `, [formattedUuid, row.full_name, row.email, row.role, row.active === 1, row.created_at]);
        console.log(`  Created staff: ${row.email} (${row.role})`);
      } catch (err: any) {
        console.error(`  Failed to create staff_profile for ${row.email}:`, err.message);
      }
    }

    // 3. room_types
    console.log('\n=== 3. room_types ===');
    await migrateTable('room_types', 'SELECT * FROM room_types ORDER BY sort_order', (row) => ({
      id: row.id,
      slug: row.slug,
      code: row.code,
      name_json: row.name_json,
      subtitle_json: row.subtitle_json,
      description_json: row.description_json,
      base_rate_npr: row.base_rate_npr,
      extra_adult_npr: row.extra_adult_npr,
      extra_child_npr: row.extra_child_npr,
      max_adults: row.max_adults,
      max_children: row.max_children,
      max_occupancy: row.max_occupancy,
      bed_configuration: row.bed_configuration,
      area_sqm: row.area_sqm,
      has_ac: row.has_ac === 1,
      amenities_json: row.amenities_json,
      images_json: row.images_json,
      featured: row.featured === 1,
      requires_confirmation: row.requires_confirmation === 1,
      sort_order: row.sort_order,
      area_verified: row.area_verified === 1,
      rate_verified: row.rate_verified === 1,
      confirmation_notes: row.confirmation_notes || '',
      bathroom_features: row.bathroom_features || '',
      seating_area: row.seating_area || '',
      entertainment: row.entertainment || '',
    }));

    // 4. rooms
    console.log('\n=== 4. rooms ===');
    await migrateTable('rooms', 'SELECT * FROM rooms ORDER BY room_number', (row) => ({
      id: row.id,
      room_number: row.room_number,
      room_type_id: row.room_type_id,
      floor: row.floor,
      status: row.status,
      notes: row.notes || '',
      is_blocked: row.is_blocked === 1,
      block_reason: row.block_reason,
      updated_at: row.updated_at,
    }));

    // 5. rate_plans
    console.log('\n=== 5. rate_plans ===');
    await migrateTable('rate_plans', 'SELECT * FROM rate_plans', (row) => ({
      id: row.id,
      code: row.code,
      name_json: row.name_json,
      description_json: row.description_json,
      multiplier: row.multiplier,
      flat_addon_npr: row.flat_addon_npr,
      includes_breakfast: row.includes_breakfast === 1,
      refundable: row.refundable === 1,
      min_stay: row.min_stay,
      max_stay: row.max_stay,
      active: row.active === 1,
    }));

    // 6. banquet_venues
    console.log('\n=== 6. banquet_venues ===');
    await migrateTable('banquet_venues', 'SELECT * FROM banquet_venues', (row) => ({
      id: row.id,
      name_json: row.name_json,
      venue_type: row.venue_type,
      capacity_theater: row.capacity_theater,
      capacity_banquet: row.capacity_banquet,
      capacity_boardroom: row.capacity_boardroom,
      base_rate_half_day_npr: row.base_rate_half_day_npr,
      base_rate_full_day_npr: row.base_rate_full_day_npr,
      equipment_json: row.equipment_json,
      image_url: row.image_url,
      requires_confirmation: row.requires_confirmation === 1,
      active: row.active === 1,
    }));

    // 7. guests (exclude demo/test)
    console.log('\n=== 7. guests ===');
    await migrateTable('guests', "SELECT * FROM guests WHERE email NOT LIKE '%demo%' AND email NOT LIKE '%test%'", (row) => ({
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      phone: row.phone,
      country: row.country,
      vip_status: row.vip_status,
      preferences: row.preferences || '',
      notes: row.notes || '',
      created_at: row.created_at,
      id_type: row.id_type || '',
      id_number: row.id_number || '',
      id_issuing_country: row.id_issuing_country || '',
      id_expiry: row.id_expiry || '',
      id_front_image: row.id_front_image || '',
      id_back_image: row.id_back_image || '',
      dob: row.dob || '',
      address: row.address || '',
      company_name: row.company_name || '',
      company_vat_pan: row.company_vat_pan || '',
      purpose_of_visit: row.purpose_of_visit || 'Pilgrimage / Tourism',
      arriving_from: row.arriving_from || '',
      next_destination: row.next_destination || '',
      kyc_verified_at: row.kyc_verified_at,
      kyc_verified_by: row.kyc_verified_by,
      vip_manual_lock: row.vip_manual_lock === 1,
    }));

    // 8. reservations (only active/confirmed, exclude cancelled demo)
    console.log('\n=== 8. reservations ===');
    await migrateTable('reservations', 
      `SELECT * FROM reservations WHERE status NOT IN ('cancelled', 'no_show') AND guest_id IN (SELECT id FROM guests WHERE email NOT LIKE '%demo%' AND email NOT LIKE '%test%')`,
      (row) => ({
        id: row.id,
        reference: row.reference,
        idempotency_key: row.idempotency_key,
        guest_id: row.guest_id,
        room_type_id: row.room_type_id,
        rate_plan_id: row.rate_plan_id,
        assigned_room_id: row.assigned_room_id,
        check_in: row.check_in,
        check_out: row.check_out,
        nights: row.nights,
        adults: row.adults,
        children: row.children,
        rooms_count: row.rooms_count,
        booking_source: row.booking_source,
        booking_type: row.booking_type,
        status: row.status,
        promo_code: row.promo_code,
        subtotal_npr: row.subtotal_npr,
        discount_npr: row.discount_npr,
        extras_npr: row.extras_npr,
        service_charge_npr: row.service_charge_npr,
        tax_npr: row.tax_npr,
        total_npr: row.total_npr,
        paid_npr: row.paid_npr,
        payment_status: row.payment_status,
        payment_method: row.payment_method,
        special_requests: row.special_requests || '',
        internal_notes: row.internal_notes || '',
        created_at: row.created_at,
        updated_at: row.updated_at,
        payment_txn_ref: row.payment_txn_ref || '',
        qr_verified_at: row.qr_verified_at,
        qr_verified_by: row.qr_verified_by,
        checked_in_at: row.checked_in_at,
        checked_in_by: row.checked_in_by,
        checked_out_at: row.checked_out_at,
        checked_out_by: row.checked_out_by,
      }));

    // 9. media_library
    console.log('\n=== 9. media_library ===');
    await migrateTable('media_library', 'SELECT * FROM media_library ORDER BY category, id', (row) => ({
      id: row.id,
      asset_code: row.asset_code || '',
      original_filename: row.original_filename || '',
      title: row.title,
      category: row.category,
      url: row.url,
      alt_text: row.alt_text,
      caption: row.caption || '',
      room_type_id: row.room_type_id,
      source: row.source || 'official_website',
      verification_status: row.verification_status || 'verified_official',
      approval_status: row.approval_status || 'pending_owner_review',
      is_featured: row.is_featured === 1,
      sort_order: row.sort_order,
      width: row.width || 0,
      height: row.height || 0,
      file_size: row.file_size || 0,
      focal_point: row.focal_point || '50% 50%',
      crop_json: row.crop_json || '{}',
      created_at: row.created_at,
    }));

    // 10. cms_pages (uses slug as PK, not id)
    console.log('\n=== 10. cms_pages ===');
    await migrateTable('cms_pages', 'SELECT * FROM cms_pages', (row) => ({
      slug: row.slug,
      title_json: row.title_json,
      seo_title_json: row.seo_title_json,
      seo_description_json: row.seo_description_json,
      status: row.status,
      requires_confirmation: row.requires_confirmation === 1,
      nav_visible: row.nav_visible === 1,
      featured_image: row.featured_image || '',
      canonical_url: row.canonical_url || '',
      og_image: row.og_image || '',
      updated_at: row.updated_at,
    }));

    // 11. cms_sections
    console.log('\n=== 11. cms_sections ===');
    await migrateTable('cms_sections', 'SELECT * FROM cms_sections', (row) => ({
      id: row.id,
      page_slug: row.page_slug,
      block_type: row.block_type,
      sort_order: row.sort_order,
      visible: row.visible === 1,
      status: row.status,
      scheduled_at: row.scheduled_at,
      content_json: row.content_json,
      updated_at: row.updated_at,
    }));

    // 12. site_chrome_config
    console.log('\n=== 12. site_chrome_config ===');
    await migrateTable('site_chrome_config', 'SELECT * FROM site_chrome_config', (row) => ({
      id: row.id,
      config_json: row.config_json,
      updated_by: row.updated_by || 'system',
      updated_at: row.updated_at,
    }));

    // 13. restaurant_menu_items
    console.log('\n=== 13. restaurant_menu_items ===');
    await migrateTable('restaurant_menu_items', 'SELECT * FROM restaurant_menu_items', (row) => ({
      id: row.id,
      category: row.category,
      name_json: row.name_json,
      description_json: row.description_json,
      price_npr: row.price_npr,
      is_pure_veg: row.is_pure_veg === 1,
      no_onion_garlic: row.no_onion_garlic === 1,
      allergens_json: row.allergens_json || '[]',
      timing: row.timing,
      available: row.available === 1,
      image_url: row.image_url,
    }));

    // 14. spa_services
    console.log('\n=== 14. spa_services ===');
    await migrateTable('spa_services', 'SELECT * FROM spa_services', (row) => ({
      id: row.id,
      category: row.category,
      name_json: row.name_json,
      description_json: row.description_json,
      duration_minutes: row.duration_minutes,
      price_npr: row.price_npr,
      requires_confirmation: row.requires_confirmation === 1,
      active: row.active === 1,
    }));

    // 15. event_inquiries
    console.log('\n=== 15. event_inquiries ===');
    await migrateTable('event_inquiries', 'SELECT * FROM event_inquiries', (row) => ({
      id: row.id,
      inquiry_type: row.inquiry_type,
      contact_name: row.contact_name,
      organization: row.organization || '',
      email: row.email,
      phone: row.phone,
      event_date: row.event_date,
      guest_count: row.guest_count,
      rooms_required: row.rooms_required,
      food_requirements: row.food_requirements || '100% Pure Vegetarian',
      quote_npr: row.quote_npr,
      status: row.status,
      notes: row.notes || '',
      created_at: row.created_at,
    }));

    // 16. housekeeping_tasks
    console.log('\n=== 16. housekeeping_tasks ===');
    await migrateTable('housekeeping_tasks', 'SELECT * FROM housekeeping_tasks', (row) => ({
      id: row.id,
      room_id: row.room_id,
      task_type: row.task_type,
      status: row.status,
      priority: row.priority,
      assigned_to: row.assigned_to || 'Unassigned',
      checklist_json: row.checklist_json || '[]',
      notes: row.notes || '',
      updated_at: row.updated_at,
    }));

    // 17. maintenance_tickets
    console.log('\n=== 17. maintenance_tickets ===');
    await migrateTable('maintenance_tickets', 'SELECT * FROM maintenance_tickets', (row) => ({
      id: row.id,
      room_id: row.room_id,
      location: row.location,
      category: row.category,
      priority: row.priority,
      status: row.status,
      description: row.description,
      assigned_to: row.assigned_to || 'Unassigned',
      takes_room_out_of_service: row.takes_room_out_of_service === 1,
      image_url: row.image_url,
      resolution_notes: row.resolution_notes || '',
      verified_by: row.verified_by,
      notes: row.notes || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    // 18. guest_service_requests
    console.log('\n=== 18. guest_service_requests ===');
    await migrateTable('guest_service_requests', 'SELECT * FROM guest_service_requests', (row) => ({
      id: row.id,
      room_number: row.room_number,
      guest_name: row.guest_name,
      category: row.category,
      priority: row.priority,
      status: row.status,
      details: row.details || '',
      source: row.source || 'qr',
      assigned_to: row.assigned_to || 'Front Desk',
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    // 19. rate_overrides
    console.log('\n=== 19. rate_overrides ===');
    await migrateTable('rate_overrides', 'SELECT * FROM rate_overrides', (row) => ({
      id: row.id,
      room_type_id: row.room_type_id,
      start_date: row.start_date,
      end_date: row.end_date,
      override_rate_npr: row.override_rate_npr,
      label: row.label,
      is_weekend_only: row.is_weekend_only === 1,
      created_by: row.created_by,
      created_at: row.created_at,
    }));

    // 20. rate_history
    console.log('\n=== 20. rate_history ===');
    await migrateTable('rate_history', 'SELECT * FROM rate_history', (row) => ({
      id: row.id,
      room_type_id: row.room_type_id,
      previous_rate_npr: row.previous_rate_npr,
      new_rate_npr: row.new_rate_npr,
      changed_by: row.changed_by,
      reason: row.reason || '',
      created_at: row.created_at,
    }));

    // 21. promotions
    console.log('\n=== 21. promotions ===');
    await migrateTable('promotions', 'SELECT * FROM promotions', (row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      discount_percent: row.discount_percent,
      valid_from: row.valid_from,
      valid_to: row.valid_to,
      min_nights: row.min_nights,
      usage_limit: row.usage_limit,
      used_count: row.used_count || 0,
      requires_confirmation: row.requires_confirmation === 1,
      active: row.active === 1,
    }));

    // 22. yield_rules
    console.log('\n=== 22. yield_rules ===');
    await migrateTable('yield_rules', 'SELECT * FROM yield_rules', (row) => ({
      id: row.id,
      name: row.name,
      rule_type: row.rule_type,
      room_type_id: row.room_type_id,
      adjustment_type: row.adjustment_type,
      adjustment_value: row.adjustment_value,
      min_occupancy_pct: row.min_occupancy_pct,
      max_occupancy_pct: row.max_occupancy_pct,
      min_lead_days: row.min_lead_days,
      max_lead_days: row.max_lead_days,
      min_nights: row.min_nights,
      days_of_week: row.days_of_week || '',
      start_date: row.start_date || '',
      end_date: row.end_date || '',
      stack_mode: row.stack_mode || 'stack',
      priority: row.priority,
      requires_approval: row.requires_approval === 1,
      active: row.active === 1,
      badge_text: row.badge_text || '',
      updated_by: row.updated_by || 'system',
      updated_at: row.updated_at,
    }));

    // 23. yield_guardrails (PK is room_type_id, not id)
    console.log('\n=== 23. yield_guardrails ===');
    await migrateTable('yield_guardrails', 'SELECT * FROM yield_guardrails', (row) => ({
      room_type_id: row.room_type_id,
      dynamic_pricing_enabled: row.dynamic_pricing_enabled === 1,
      min_rate_npr: row.min_rate_npr,
      max_rate_npr: row.max_rate_npr,
      max_discount_percent: row.max_discount_percent,
      max_surge_percent: row.max_surge_percent,
      auto_apply_threshold_percent: row.auto_apply_threshold_percent,
      updated_by: row.updated_by || 'system',
      updated_at: row.updated_at,
    }));

    // 24. payments
    console.log('\n=== 24. payments ===');
    await migrateTable('payments', 'SELECT * FROM payments', (row) => ({
      id: row.id,
      reservation_id: row.reservation_id,
      invoice_number: row.invoice_number,
      amount_npr: row.amount_npr,
      payment_type: row.payment_type,
      method: row.method,
      reference_note: row.reference_note || '',
      recorded_by: row.recorded_by,
      created_at: row.created_at,
    }));

    // 25. folio_entries
    console.log('\n=== 25. folio_entries ===');
    await migrateTable('folio_entries', 'SELECT * FROM folio_entries', (row) => ({
      id: row.id,
      reservation_id: row.reservation_id,
      entry_type: row.entry_type,
      description: row.description,
      amount_npr: row.amount_npr,
      reference_id: row.reference_id || '',
      reversed_entry_id: row.reversed_entry_id,
      folio_bucket: row.folio_bucket || 'A',
      recorded_by: row.recorded_by,
      created_at: row.created_at,
    }));

    // 26. room_status_history
    console.log('\n=== 26. room_status_history ===');
    await migrateTable('room_status_history', 'SELECT * FROM room_status_history', (row) => ({
      id: row.id,
      room_id: row.room_id,
      from_status: row.from_status,
      to_status: row.to_status,
      reason: row.reason || '',
      changed_by: row.changed_by,
      created_at: row.created_at,
    }));

    // 27. reservation_history
    console.log('\n=== 27. reservation_history ===');
    await migrateTable('reservation_history', 'SELECT * FROM reservation_history', (row) => ({
      id: row.id,
      reservation_id: row.reservation_id,
      action: row.action,
      previous_status: row.previous_status,
      new_status: row.new_status,
      note: row.note || '',
      actor: row.actor,
      created_at: row.created_at,
    }));

    // 28. lost_and_found
    console.log('\n=== 28. lost_and_found ===');
    await migrateTable('lost_and_found', 'SELECT * FROM lost_and_found', (row) => ({
      id: row.id,
      room_number: row.room_number,
      item_description: row.item_description,
      found_by: row.found_by,
      status: row.status,
      notes: row.notes || '',
      created_at: row.created_at,
    }));

    // 29. restaurant_orders
    console.log('\n=== 29. restaurant_orders ===');
    await migrateTable('restaurant_orders', 'SELECT * FROM restaurant_orders', (row) => ({
      id: row.id,
      reservation_id: row.reservation_id,
      room_number: row.room_number,
      table_number: row.table_number || '',
      guest_name: row.guest_name,
      items_json: row.items_json,
      order_type: row.order_type || 'dine_in',
      kitchen_notes: row.kitchen_notes || '',
      payment_status: row.payment_status || 'open',
      payment_method: row.payment_method || 'unpaid',
      payment_txn_ref: row.payment_txn_ref || '',
      subtotal_npr: row.subtotal_npr || 0,
      service_charge_npr: row.service_charge_npr || 0,
      tax_npr: row.tax_npr || 0,
      total_npr: row.total_npr,
      charge_to_room: row.charge_to_room === 1,
      status: row.status,
      settled_at: row.settled_at,
      kot_printed_count: row.kot_printed_count || 0,
      bill_number: row.bill_number || '',
      created_by: row.created_by,
      created_at: row.created_at,
    }));

    // 30. table_reservations
    console.log('\n=== 30. table_reservations ===');
    await migrateTable('table_reservations', 'SELECT * FROM table_reservations', (row) => ({
      id: row.id,
      booking_ref: row.booking_ref,
      guest_name: row.guest_name,
      guest_email: row.guest_email || '',
      guest_phone: row.guest_phone,
      party_size: row.party_size,
      reservation_date: row.reservation_date,
      time_slot: row.time_slot,
      table_number: row.table_number || '',
      dietary_preference: row.dietary_preference || 'pure_veg',
      special_notes: row.special_notes || '',
      status: row.status,
      source: row.source || 'online',
      assigned_by: row.assigned_by || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    // 31. spa_appointments
    console.log('\n=== 31. spa_appointments ===');
    await migrateTable('spa_appointments', 'SELECT * FROM spa_appointments', (row) => ({
      id: row.id,
      service_id: row.service_id,
      reservation_id: row.reservation_id,
      guest_name: row.guest_name,
      guest_phone: row.guest_phone || '',
      room_number: row.room_number || 'Walk-in',
      appointment_date: row.appointment_date,
      appointment_time: row.appointment_time,
      therapist_name: row.therapist_name || 'Assigned on arrival',
      status: row.status,
      price_npr: row.price_npr,
      charge_to_room: row.charge_to_room === 1,
      notes: row.notes || '',
      created_at: row.created_at,
    }));

    // 32. event_bookings
    console.log('\n=== 32. event_bookings ===');
    await migrateTable('event_bookings', 'SELECT * FROM event_bookings', (row) => ({
      id: row.id,
      venue_id: row.venue_id,
      reservation_id: row.reservation_id,
      event_title: row.event_title,
      organizer_name: row.organizer_name,
      organizer_email: row.organizer_email || '',
      organizer_phone: row.organizer_phone || '',
      event_date: row.event_date,
      start_time: row.start_time,
      end_time: row.end_time,
      guest_count: row.guest_count,
      package_name: row.package_name || 'Custom Vegetarian Package',
      seating_style: row.seating_style || 'banquet',
      catering_package_name: row.catering_package_name || '100% Pure Vegetarian Banquet',
      per_plate_npr: row.per_plate_npr || 0,
      hall_charge_npr: row.hall_charge_npr || 0,
      equipment_requested: row.equipment_requested || '',
      total_npr: row.total_npr || 0,
      advance_paid_npr: row.advance_paid_npr || 0,
      payment_status: row.payment_status || 'unpaid',
      payment_method: row.payment_method || 'bank',
      payment_txn_ref: row.payment_txn_ref || '',
      beo_number: row.beo_number || '',
      menu_notes: row.menu_notes || '',
      charge_to_folio: row.charge_to_folio === 1,
      status: row.status,
      notes: row.notes || '',
      created_at: row.created_at,
    }));

    // 33. event_payments
    console.log('\n=== 33. event_payments ===');
    await migrateTable('event_payments', 'SELECT * FROM event_payments', (row) => ({
      id: row.id,
      event_booking_id: row.event_booking_id,
      amount_npr: row.amount_npr,
      method: row.method,
      reference_note: row.reference_note || '',
      receipt_number: row.receipt_number,
      recorded_by: row.recorded_by,
      created_at: row.created_at,
    }));

    // 34. wifi_zones
    console.log('\n=== 34. wifi_zones ===');
    await migrateTable('wifi_zones', 'SELECT * FROM wifi_zones', (row) => ({
      id: row.id,
      zone_code: row.zone_code,
      zone_name: row.zone_name,
      zone_type: row.zone_type,
      floor_number: row.floor_number,
      room_range: row.room_range || '',
      ssid: row.ssid,
      password: row.password || '',
      security_type: row.security_type || 'WPA2/WPA3',
      band: row.band || 'Dual-Band 2.4/5GHz',
      vlan_id: row.vlan_id,
      ap_hardware_model: row.ap_hardware_model || '',
      ap_location_notes: row.ap_location_notes || '',
      ap_mac_or_ip: row.ap_mac_or_ip || '',
      bandwidth_cap_mbps: row.bandwidth_cap_mbps,
      hidden: row.hidden === 1,
      active: row.active === 1,
      last_rotated_at: row.last_rotated_at,
      rotated_by: row.rotated_by || '',
      notes: row.notes || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    // 35. wifi_vouchers
    console.log('\n=== 35. wifi_vouchers ===');
    await migrateTable('wifi_vouchers', 'SELECT * FROM wifi_vouchers', (row) => ({
      id: row.id,
      code: row.code,
      passphrase: row.passphrase || '',
      ssid: row.ssid || 'Ananda_Banquet_Event',
      zone_code: row.zone_code || 'BANQUET-HALL',
      guest_or_event_name: row.guest_or_event_name,
      voucher_type: row.voucher_type || 'banquet_event',
      reservation_id: row.reservation_id,
      event_booking_id: row.event_booking_id,
      max_devices: row.max_devices,
      bandwidth_cap_mbps: row.bandwidth_cap_mbps,
      valid_from: row.valid_from,
      expires_at: row.expires_at,
      status: row.status,
      issued_by: row.issued_by || '',
      notes: row.notes || '',
      created_at: row.created_at,
    }));

    // 36. wifi_rotation_logs
    console.log('\n=== 36. wifi_rotation_logs ===');
    await migrateTable('wifi_rotation_logs', 'SELECT * FROM wifi_rotation_logs', (row) => ({
      id: row.id,
      zone_id: row.zone_id,
      zone_code: row.zone_code,
      ssid: row.ssid,
      action: row.action || 'rotate_password',
      actor_email: row.actor_email,
      note: row.note || '',
      created_at: row.created_at,
    }));

    // 37. guest_reviews
    console.log('\n=== 37. guest_reviews ===');
    await migrateTable('guest_reviews', 'SELECT * FROM guest_reviews', (row) => ({
      id: row.id,
      reservation_id: row.reservation_id,
      booking_reference: row.booking_reference || '',
      room_type_id: row.room_type_id || '',
      guest_name: row.guest_name,
      guest_email: row.guest_email || '',
      origin: row.origin || 'Kathmandu, Nepal',
      rating_overall: row.rating_overall,
      rating_cleanliness: row.rating_cleanliness,
      rating_staff: row.rating_staff,
      rating_dining: row.rating_dining,
      rating_location: row.rating_location,
      title: row.title || '',
      comment: row.comment,
      source: row.source || 'website',
      verified_stay: row.verified_stay === 1,
      featured: row.featured === 1,
      status: row.status,
      staff_reply: row.staff_reply || '',
      replied_by: row.replied_by,
      replied_at: row.replied_at,
      lang: row.lang || 'en',
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    // 38. automation_rules (PK is rule_key)
    console.log('\n=== 38. automation_rules ===');
    await migrateTable('automation_rules', 'SELECT * FROM automation_rules', (row) => ({
      rule_key: row.rule_key,
      name: row.name,
      description: row.description,
      category: row.category,
      enabled: row.enabled === 1,
      schedule_minutes: row.schedule_minutes,
      config_json: row.config_json || '{}',
      last_run_at: row.last_run_at,
      last_status: row.last_status || 'never',
      last_summary: row.last_summary || '',
      total_runs: row.total_runs || 0,
      updated_by: row.updated_by || 'system',
      updated_at: row.updated_at,
    }));

    // 39. automation_logs
    console.log('\n=== 39. automation_logs ===');
    await migrateTable('automation_logs', 'SELECT * FROM automation_logs', (row) => ({
      id: row.id,
      rule_key: row.rule_key,
      trigger_type: row.trigger_type || 'scheduled',
      status: row.status || 'success',
      affected_count: row.affected_count || 0,
      summary: row.summary,
      details_json: row.details_json || '{}',
      executed_by: row.executed_by || 'scheduler',
      created_at: row.created_at,
    }));

    // 40. night_audits (PK is audit_date)
    console.log('\n=== 40. night_audits ===');
    await migrateTable('night_audits', 'SELECT * FROM night_audits', (row) => ({
      audit_date: row.audit_date,
      total_rooms: row.total_rooms,
      occupied_rooms: row.occupied_rooms,
      occupancy_percent: row.occupancy_percent,
      room_revenue_npr: row.room_revenue_npr,
      dining_revenue_npr: row.dining_revenue_npr,
      spa_revenue_npr: row.spa_revenue_npr,
      event_revenue_npr: row.event_revenue_npr,
      collected_npr: row.collected_npr,
      outstanding_npr: row.outstanding_npr,
      adr_npr: row.adr_npr,
      revpar_npr: row.revpar_npr,
      arrivals_count: row.arrivals_count,
      departures_count: row.departures_count,
      open_housekeeping: row.open_housekeeping,
      open_maintenance: row.open_maintenance,
      notes: row.notes || '',
      run_by: row.run_by || 'scheduler',
      created_at: row.created_at,
    }));

    // 41. staff_shift_notes
    console.log('\n=== 41. staff_shift_notes ===');
    await migrateTable('staff_shift_notes', 'SELECT * FROM staff_shift_notes', (row) => ({
      id: row.id,
      department: row.department || 'all',
      priority: row.priority || 'normal',
      message: row.message,
      author_name: row.author_name,
      author_role: row.author_role,
      pinned: row.pinned === 1,
      resolved: row.resolved === 1,
      resolved_by: row.resolved_by,
      created_at: row.created_at,
    }));

    // 42. airport_transfers
    console.log('\n=== 42. airport_transfers ===');
    await migrateTable('airport_transfers', 'SELECT * FROM airport_transfers', (row) => ({
      id: row.id,
      reservation_id: row.reservation_id,
      direction: row.direction || 'pickup',
      guest_name: row.guest_name,
      guest_phone: row.guest_phone || '',
      flight_number: row.flight_number || '',
      transfer_date: row.transfer_date,
      transfer_time: row.transfer_time || '12:00',
      vehicle_type: row.vehicle_type || 'Private Car',
      driver_name: row.driver_name || '',
      fee_npr: row.fee_npr || 0,
      posted_to_folio: row.posted_to_folio === 1,
      status: row.status || 'scheduled',
      notes: row.notes || '',
      updated_by: row.updated_by || '',
      created_at: row.created_at,
    }));

    // 43. cms_versions
    console.log('\n=== 43. cms_versions ===');
    await migrateTable('cms_versions', 'SELECT * FROM cms_versions', (row) => ({
      id: row.id,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      version_number: row.version_number,
      snapshot_json: row.snapshot_json,
      saved_by: row.saved_by,
      created_at: row.created_at,
    }));

    // 44. cms_templates
    console.log('\n=== 44. cms_templates ===');
    await migrateTable('cms_templates', 'SELECT * FROM cms_templates', (row) => ({
      id: row.id,
      name: row.name,
      scope: row.scope || 'section',
      category: row.category || 'Marketing',
      block_type: row.block_type,
      is_shared: row.is_shared === 1,
      template_json: row.template_json,
      created_by: row.created_by || 'system',
      created_at: row.created_at,
    }));

    // 45. announcements
    console.log('\n=== 45. announcements ===');
    await migrateTable('announcements', 'SELECT * FROM announcements', (row) => ({
      id: row.id,
      title_json: row.title_json,
      body_json: row.body_json,
      cta_route: row.cta_route || 'offers',
      active: row.active === 1,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
    }));

    // 46. newsletter_subscribers
    console.log('\n=== 46. newsletter_subscribers ===');
    await migrateTable('newsletter_subscribers', 'SELECT * FROM newsletter_subscribers', (row) => ({
      id: row.id,
      email: row.email,
      lang: row.lang || 'en',
      created_at: row.created_at,
    }));

    // 47. role_permissions (PK is role)
    console.log('\n=== 47. role_permissions ===');
    await migrateTable('role_permissions', 'SELECT * FROM role_permissions', (row) => ({
      role: row.role,
      permissions_json: row.permissions_json,
      updated_by: row.updated_by || 'system',
      updated_at: row.updated_at,
    }));

    // 48. staff_notifications
    console.log('\n=== 48. staff_notifications ===');
    await migrateTable('staff_notifications', 'SELECT * FROM staff_notifications', (row) => ({
      id: row.id,
      category: row.category,
      severity: row.severity || 'info',
      title: row.title,
      message: row.message,
      target_module: row.target_module || 'overview',
      entity_type: row.entity_type || '',
      entity_id: row.entity_id || '',
      is_read: row.is_read === 1,
      read_by: row.read_by || '',
      read_at: row.read_at,
      created_at: row.created_at,
    }));

    // 49. notification_templates
    console.log('\n=== 49. notification_templates ===');
    await migrateTable('notification_templates', 'SELECT * FROM notification_templates', (row) => ({
      id: row.id,
      event_key: row.event_key,
      channel: row.channel,
      subject_json: row.subject_json,
      body_json: row.body_json,
      active: row.active === 1,
    }));

    // 50. notification_outbox
    console.log('\n=== 50. notification_outbox ===');
    await migrateTable('notification_outbox', 'SELECT * FROM notification_outbox', (row) => ({
      id: row.id,
      event_key: row.event_key,
      channel: row.channel,
      recipient: row.recipient,
      subject: row.subject,
      body: row.body,
      status: row.status || 'queued_provider_not_configured',
      idempotency_key: row.idempotency_key,
      category: row.category || 'general',
      recipient_name: row.recipient_name || '',
      html_body: row.html_body || '',
      text_body: row.text_body || '',
      provider_message_id: row.provider_message_id,
      provider_response: row.provider_response,
      attempts: row.attempts || 0,
      last_error: row.last_error,
      sent_at: row.sent_at,
      created_at: row.created_at,
    }));

    // 51. api_keys
    console.log('\n=== 51. api_keys ===');
    await migrateTable('api_keys', 'SELECT * FROM api_keys', (row) => ({
      id: row.id,
      name: row.name,
      key_prefix: row.key_prefix,
      key_hash: row.key_hash,
      scopes: row.scopes || 'availability:read,bookings:write',
      active: row.active === 1,
      created_by: row.created_by,
      last_used_at: row.last_used_at,
      created_at: row.created_at,
    }));

    // 52. owner_review_checklist (PK is screen_key)
    console.log('\n=== 52. owner_review_checklist ===');
    await migrateTable('owner_review_checklist', 'SELECT * FROM owner_review_checklist', (row) => ({
      screen_key: row.screen_key,
      screen_name: row.screen_name,
      module_group: row.module_group,
      dev_status: row.dev_status || 'Completed',
      test_status: row.test_status || 'Tested',
      owner_status: row.owner_status || 'Owner Review Required',
      owner_notes: row.owner_notes || '',
      updated_at: row.updated_at,
    }));

    // 53. app_kv_settings (PK is key)
    console.log('\n=== 53. app_kv_settings ===');
    await migrateTable('app_kv_settings', 'SELECT * FROM app_kv_settings', (row) => ({
      key: row.key,
      value: row.value,
      updated_at: row.updated_at,
    }));

    // 54. audit_logs
    console.log('\n=== 54. audit_logs ===');
    await migrateTable('audit_logs', 'SELECT * FROM audit_logs', (row) => ({
      id: row.id,
      actor_id: row.actor_id,
      actor_email: row.actor_email,
      actor_role: row.actor_role,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      details_json: row.details_json || '{}',
      created_at: row.created_at,
    }));

    // 55. integration_providers
    console.log('\n=== 55. integration_providers ===');
    await migrateTable('integration_providers', 'SELECT * FROM integration_providers', (row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      status: row.status || 'not_configured',
      sync_direction: row.sync_direction || 'bidirectional',
      source_of_truth: row.source_of_truth || 'internal_hms',
      base_url: row.base_url || '',
      encrypted_credentials: row.encrypted_credentials,
      webhook_secret_hash: row.webhook_secret_hash,
      last_sync_at: row.last_sync_at,
      next_sync_at: row.next_sync_at,
      last_error: row.last_error,
    }));

    // 56. external_id_mappings
    console.log('\n=== 56. external_id_mappings ===');
    await migrateTable('external_id_mappings', 'SELECT * FROM external_id_mappings', (row) => ({
      id: row.id,
      provider_id: row.provider_id,
      entity_type: row.entity_type,
      internal_id: row.internal_id,
      external_id: row.external_id,
      updated_at: row.updated_at,
    }));

    // 57. sync_jobs
    console.log('\n=== 57. sync_jobs ===');
    await migrateTable('sync_jobs', 'SELECT * FROM sync_jobs', (row) => ({
      id: row.id,
      provider_id: row.provider_id,
      direction: row.direction,
      status: row.status,
      records_processed: row.records_processed || 0,
      conflicts_detected: row.conflicts_detected || 0,
      summary: row.summary || '',
      started_at: row.started_at,
      completed_at: row.completed_at,
    }));

    // 58. webhook_events
    console.log('\n=== 58. webhook_events ===');
    await migrateTable('webhook_events', 'SELECT * FROM webhook_events', (row) => ({
      id: row.id,
      provider_id: row.provider_id,
      event_id: row.event_id,
      event_type: row.event_type,
      payload_json: row.payload_json,
      signature_verified: row.signature_verified === 1,
      status: row.status || 'received',
      created_at: row.created_at,
    }));

    // 59. integration_logs
    console.log('\n=== 59. integration_logs ===');
    await migrateTable('integration_logs', 'SELECT * FROM integration_logs', (row) => ({
      id: row.id,
      provider_id: row.provider_id,
      level: row.level,
      message: row.message,
      created_at: row.created_at,
    }));

    // 60. yield_rate_snapshots
    console.log('\n=== 60. yield_rate_snapshots ===');
    await migrateTable('yield_rate_snapshots', 'SELECT * FROM yield_rate_snapshots', (row) => ({
      id: row.id,
      room_type_id: row.room_type_id,
      target_date: row.target_date,
      base_rate_npr: row.base_rate_npr,
      computed_rate_npr: row.computed_rate_npr,
      occupancy_percent: row.occupancy_percent,
      applied_rules_json: row.applied_rules_json || '[]',
      status: row.status || 'applied',
      acted_by: row.acted_by || 'yield_engine',
      created_at: row.created_at,
    }));

    console.log('\n=== Migration Complete ===');
    console.log('All tables migrated to Supabase PostgreSQL.');

  } catch (error) {
    console.error('Migration failed:', error);
  } finally {
    sqlite.close();
    await client.end();
  }
}

runMigration();