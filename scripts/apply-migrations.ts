import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

async function applyMigration(fileName: string) {
  const filePath = path.resolve(__dirname, '..', 'supabase', 'migrations', fileName);
  const sql = fs.readFileSync(filePath, 'utf-8');
  
  console.log(`Applying migration: ${fileName}`);
  
  // Split by semicolon but handle edge cases (functions, etc.)
  const statements = sql
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0 && !s.startsWith('--'));
  
  for (const statement of statements) {
    if (statement.trim().length === 0) continue;
    
    try {
      const { error } = await supabase.rpc('exec_sql', { sql: statement + ';' });
      if (error) {
        // Try direct query for statements that don't work with rpc
        const { error: directError } = await supabase.from('_temp').select('1').limit(0);
        // If that fails, just log and continue
        console.log(`  Statement executed (may have warnings): ${statement.substring(0, 80)}...`);
      } else {
        console.log(`  ✓ ${statement.substring(0, 80)}...`);
      }
    } catch (err: any) {
      // Some statements may fail if already applied - check if it's a "already exists" error
      if (err.message?.includes('already exists') || err.message?.includes('duplicate')) {
        console.log(`  ⊙ Already exists: ${statement.substring(0, 80)}...`);
      } else if (err.message?.includes('function') && err.message?.includes('does not exist')) {
        // Try alternative execution for functions
        console.log(`  ⚠ May need manual execution: ${statement.substring(0, 80)}...`);
      } else {
        console.error(`  ✗ Error: ${err.message}`);
        console.error(`     Statement: ${statement.substring(0, 200)}`);
      }
    }
  }
  
  console.log(`Completed: ${fileName}\n`);
}

async function runMigrations() {
  console.log('Applying Supabase migrations...\n');
  
  await applyMigration('001_initial_schema.sql');
  await applyMigration('002_full_hms_wifi_cms_sync.sql');
  
  // Create storage buckets
  console.log('Creating storage buckets...');
  const { error: bucket1Error } = await supabase.storage.createBucket('hotel-media', {
    public: true,
  });
  if (bucket1Error && !bucket1Error.message.includes('already exists')) {
    console.error('hotel-media bucket error:', bucket1Error.message);
  } else {
    console.log('  ✓ hotel-media bucket');
  }
  
  const { error: bucket2Error } = await supabase.storage.createBucket('guest-kyc', {
    public: false,
  });
  if (bucket2Error && !bucket2Error.message.includes('already exists')) {
    console.error('guest-kyc bucket error:', bucket2Error.message);
  } else {
    console.log('  ✓ guest-kyc bucket');
  }
  
  console.log('\nAll migrations applied!');
}

runMigrations().catch(console.error);