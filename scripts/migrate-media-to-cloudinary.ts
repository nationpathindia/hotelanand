import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { v2 as cloudinary } from 'cloudinary';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.resolve(__dirname, '..', 'data', 'ananda.db');
const db = new Database(dbPath);

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;

if (!cloudName || !apiKey || !apiSecret) {
  console.error('Cloudinary credentials not configured');
  process.exit(1);
}

cloudinary.config({
  cloud_name: cloudName,
  api_key: apiKey,
  api_secret: apiSecret,
  secure: true,
});

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } }) : null;

async function uploadToCloudinary(localPath: string, folder: string, publicId: string): Promise<{ url: string; width: number; height: number; fileSize: number; format: string } | null> {
  try {
    const result = await cloudinary.uploader.upload(localPath, {
      folder: `hotel/${folder}`,
      public_id: publicId,
      resource_type: 'image',
      overwrite: false,
      unique_filename: false,
      use_filename: false,
    });
    return {
      url: result.secure_url,
      width: result.width || 0,
      height: result.height || 0,
      fileSize: result.bytes || 0,
      format: result.format || '',
    };
  } catch (error) {
    console.error(`Failed to upload ${localPath}:`, error);
    return null;
  }
}

function getCategoryFolder(category: string): string {
  const map: Record<string, string> = {
    'A. Hotel exterior': 'exterior',
    'B. Main entrance': 'entrance',
    'C. Reception and lobby': 'lobby',
    'D. Pashupati Suite': 'pashupati-suite',
    'E. Kutumba Family Room': 'kutumba-family',
    'F. Namah AC Deluxe': 'namah-deluxe',
    'G. OM Non-AC Room': 'om-non-ac',
    'H. Ashram Dormitory': 'ashram-dorm',
    'I. Bathrooms': 'bathrooms',
    'J. Restaurant and dining': 'parikar',
    'K. Food photography': 'food',
    'L. Spa': 'spa',
    'M. Yoga': 'yoga',
    'N. Banquet': 'banquet',
    'O. Boardroom': 'boardroom',
    'P. Meeting facilities': 'meeting',
    'Q. Rooftop and views': 'rooftop',
    'R. Corridors and common areas': 'corridors',
    'S. Spiritual and local experiences': 'spiritual',
    'T. Other hotel facilities': 'other',
  };
  return map[category] || 'other';
}

async function migrateMedia() {
  const mediaRows = db.prepare(`
    SELECT id, category, url, alt_text, caption, room_type_id, source, verification_status, approval_status, is_featured, sort_order, width, height, file_size
    FROM media_library
    ORDER BY category, id
  `).all() as {
    id: number;
    category: string;
    url: string;
    alt_text: string;
    caption: string;
    room_type_id: string | null;
    source: string;
    verification_status: string;
    approval_status: string;
    is_featured: number;
    sort_order: number;
    width: number;
    height: number;
    file_size: number;
  }[];

  console.log(`Found ${mediaRows.length} media assets to migrate`);

  let successCount = 0;
  let failCount = 0;

  for (const row of mediaRows) {
    const localPath = path.resolve(__dirname, '..', 'public', row.url.replace(/^\//, ''));
    
    if (!fs.existsSync(localPath)) {
      console.warn(`File not found: ${localPath}`);
      failCount++;
      continue;
    }

    const folder = getCategoryFolder(row.category);
    const ext = path.extname(row.url).slice(1) || 'jpg';
    const publicId = `${folder}/${path.basename(row.url, path.extname(row.url))}-${row.id}`;

    console.log(`Uploading ${row.url} to Cloudinary (${folder}/${publicId})...`);

    const result = await uploadToCloudinary(localPath, 'media', publicId);
    
    if (result) {
      db.prepare(`
        UPDATE media_library 
        SET url = ?, width = ?, height = ?, file_size = ?, source = 'official_website'
        WHERE id = ?
      `).run(result.url, result.width, result.height, result.fileSize, row.id);

      // Update room_types images_json if this media is linked to a room type
      if (row.room_type_id) {
        const roomType = db.prepare(`SELECT images_json FROM room_types WHERE id = ?`).get(row.room_type_id) as { images_json: string } | undefined;
        if (roomType) {
          try {
            const images = JSON.parse(roomType.images_json || '[]');
            const idx = images.findIndex((img: string) => img === row.url);
            if (idx !== -1) {
              images[idx] = result.url;
              db.prepare(`UPDATE room_types SET images_json = ? WHERE id = ?`).run(JSON.stringify(images), row.room_type_id);
              console.log(`  Updated room_type ${row.room_type_id} images_json`);
            }
          } catch (e) {
            console.warn(`  Failed to update room_type images_json:`, e);
          }
        }
      }

      // Update cms_sections content_json if it references this URL
      const sections = db.prepare(`SELECT id, content_json FROM cms_sections WHERE content_json LIKE ?`).all(`%${row.url}%`) as { id: string; content_json: string }[];
      for (const section of sections) {
        try {
          const content = JSON.parse(section.content_json);
          let updated = false;
          for (const lang of ['en', 'ne', 'hi']) {
            if (content[lang] && content[lang].image === row.url) {
              content[lang].image = result.url;
              updated = true;
            }
            if (content[lang] && Array.isArray(content[lang].images)) {
              const idx = content[lang].images.findIndex((img: string) => img === row.url);
              if (idx !== -1) {
                content[lang].images[idx] = result.url;
                updated = true;
              }
            }
          }
          if (updated) {
            db.prepare(`UPDATE cms_sections SET content_json = ? WHERE id = ?`).run(JSON.stringify(content), section.id);
            console.log(`  Updated cms_section ${section.id} content_json`);
          }
        } catch (e) {
          console.warn(`  Failed to update cms_section ${section.id}:`, e);
        }
      }

      // Update site_chrome_config if it references this URL
      const chrome = db.prepare(`SELECT config_json FROM site_chrome_config WHERE id = 1`).get() as { config_json: string } | undefined;
      if (chrome && chrome.config_json.includes(row.url)) {
        try {
          const config = JSON.parse(chrome.config_json);
          let updated = false;
          if (config.logo?.image === row.url) {
            config.logo.image = result.url;
            updated = true;
          }
          if (config.favicon?.image === row.url) {
            config.favicon.image = result.url;
            updated = true;
          }
          if (updated) {
            db.prepare(`UPDATE site_chrome_config SET config_json = ? WHERE id = 1`).run(JSON.stringify(config));
            console.log(`  Updated site_chrome_config`);
          }
        } catch (e) {
          console.warn(`  Failed to update site_chrome_config:`, e);
        }
      }

      // Also update restaurant_menu_items if they reference this URL
      const menuItems = db.prepare(`SELECT id FROM restaurant_menu_items WHERE image_url = ?`).all(row.url) as { id: number }[];
      for (const item of menuItems) {
        db.prepare(`UPDATE restaurant_menu_items SET image_url = ? WHERE id = ?`).run(result.url, item.id);
        console.log(`  Updated restaurant_menu_items ${item.id}`);
      }

      // Update banquet_venues if they reference this URL
      const venues = db.prepare(`SELECT id FROM banquet_venues WHERE image_url = ?`).all(row.url) as { id: string }[];
      for (const venue of venues) {
        db.prepare(`UPDATE banquet_venues SET image_url = ? WHERE id = ?`).run(result.url, venue.id);
        console.log(`  Updated banquet_venues ${venue.id}`);
      }

      console.log(`  SUCCESS: ${result.url}`);
      successCount++;
    } else {
      failCount++;
    }

    // Small delay to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  console.log(`\nMigration complete: ${successCount} succeeded, ${failCount} failed`);
  
  db.close();
}

migrateMedia().catch(console.error);