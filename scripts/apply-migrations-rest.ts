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

// Use the Supabase REST API directly to execute SQL
async function executeSql(sql: string) {
  const response = await fetch(`${supabaseUrl}/rest/v1/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${supabaseKey}`,
      'apikey': supabaseKey,
      'Prefer': 'return=minimal',
    },
    body: JSON.stringify({
      query: sql,
    }),
  });
  
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }
  
  return response.json();
}

async function applyMigration(fileName: string) {
  const filePath = path.resolve(__dirname, '..', 'supabase', 'migrations', fileName);
  const sql = fs.readFileSync(filePath, 'utf-8');
  
  console.log(`Applying migration: ${fileName}`);
  
  // Split statements by semicolon
  const statements = sql
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0 && !s.startsWith('--'));
  
  for (const statement of statements) {
    if (statement.trim().length === 0) continue;
    
    try {
      await executeSql(statement + ';');
      console.log(`  ✓ ${statement.substring(0, 80)}...`);
    } catch (err: any) {
      if (err.message?.includes('already exists') || err.message?.includes('duplicate key')) {
        console.log(`  ⊙ Already exists: ${statement.substring(0, 80)}...`);
      } else {
        console.error(`  ✗ Error: ${err.message}`);
        console.error(`     Statement: ${statement.substring(0, 200)}`);
      }
    }
  }
  
  console.log(`Completed: ${fileName}\n`);
}

async function runMigrations() {
  console.log('Applying Supabase migrations via REST API...\n');
  
  await applyMigration('001_initial_schema.sql');
  await applyMigration('002_full_hms_wifi_cms_sync.sql');
  
  console.log('\nAll migrations applied!');
}

runMigrations().catch(console.error);