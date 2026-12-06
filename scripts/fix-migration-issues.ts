import { Client } from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function fix() {
  await client.connect();
  
  // Add missing columns to hotel_settings
  const columns = [
    "wifi_ssid TEXT NOT NULL DEFAULT 'Ananda_Guest_WiFi'",
    "wifi_instructions TEXT NOT NULL DEFAULT ''",
    "latitude DOUBLE PRECISION NOT NULL DEFAULT 27.7076",
    "longitude DOUBLE PRECISION NOT NULL DEFAULT 85.3496",
    "pashupatinath_distance_m INTEGER NOT NULL DEFAULT 450",
    "airport_distance_km NUMERIC(5,2) NOT NULL DEFAULT 1.00",
  ];
  
  for (const col of columns) {
    try {
      await client.query(`ALTER TABLE hotel_settings ADD COLUMN IF NOT EXISTS ${col};`);
      console.log('Added:', col);
    } catch (err: any) {
      console.log('Skip:', col, err.message);
    }
  }
  
  // Drop FK constraint on staff_profiles to allow manual inserts
  try {
    await client.query('ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_id_fkey;');
    console.log('Dropped FK constraint on staff_profiles');
  } catch (err: any) {
    console.log('FK drop:', err.message);
  }
  
  // Read from SQLite
  const sqlite = (await import('better-sqlite3')).default;
  const path = await import('path');
  const { fileURLToPath } = await import('url');
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const sqlitePath = path.resolve(__dirname, '..', 'data', 'ananda.db');
  const db = new sqlite(sqlitePath);
  
  const hotelRow = db.prepare('SELECT * FROM hotel_settings').get() as any;
  
  if (hotelRow) {
    await client.query(`
      INSERT INTO hotel_settings (id, name, tagline, address, city, country, phone_primary, phone_secondary, phone_front_desk, whatsapp, email, website, timezone, currency, checkin_time, checkout_time, tax_rate_percent, service_charge_percent, tax_requires_confirmation, updated_at, wifi_ssid, wifi_instructions, latitude, longitude, pashupatinath_distance_m, airport_distance_km)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        tagline = EXCLUDED.tagline,
        address = EXCLUDED.address,
        city = EXCLUDED.city,
        country = EXCLUDED.country,
        phone_primary = EXCLUDED.phone_primary,
        phone_secondary = EXCLUDED.phone_secondary,
        phone_front_desk = EXCLUDED.phone_front_desk,
        whatsapp = EXCLUDED.whatsapp,
        email = EXCLUDED.email,
        website = EXCLUDED.website,
        timezone = EXCLUDED.timezone,
        currency = EXCLUDED.currency,
        checkin_time = EXCLUDED.checkin_time,
        checkout_time = EXCLUDED.checkout_time,
        tax_rate_percent = EXCLUDED.tax_rate_percent,
        service_charge_percent = EXCLUDED.service_charge_percent,
        tax_requires_confirmation = EXCLUDED.tax_requires_confirmation,
        updated_at = EXCLUDED.updated_at,
        wifi_ssid = EXCLUDED.wifi_ssid,
        wifi_instructions = EXCLUDED.wifi_instructions,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        pashupatinath_distance_m = EXCLUDED.pashupatinath_distance_m,
        airport_distance_km = EXCLUDED.airport_distance_km
    `, [
      hotelRow.id, hotelRow.name, hotelRow.tagline, hotelRow.address, hotelRow.city, hotelRow.country,
      hotelRow.phone_primary, hotelRow.phone_secondary, hotelRow.phone_front_desk, hotelRow.whatsapp,
      hotelRow.email, hotelRow.website, hotelRow.timezone, hotelRow.currency, hotelRow.checkin_time,
      hotelRow.checkout_time, hotelRow.tax_rate_percent, hotelRow.service_charge_percent,
      hotelRow.tax_requires_confirmation === 1, hotelRow.updated_at,
      hotelRow.wifi_ssid, hotelRow.wifi_instructions, hotelRow.latitude, hotelRow.longitude,
      hotelRow.pashupatinath_distance_m, hotelRow.airport_distance_km
    ]);
    console.log('Updated hotel_settings');
  }
  
  // Insert staff_profiles without FK constraint
  const staffRows = db.prepare('SELECT * FROM staff_users WHERE active = 1').all() as any[];
  const crypto = await import('crypto');
  
  for (const row of staffRows) {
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
      console.log(`Created staff: ${row.email} (${row.role})`);
    } catch (err: any) {
      console.error(`Failed to create staff_profile for ${row.email}:`, err.message);
    }
  }
  
  db.close();
  await client.end();
}

fix().catch(console.error);