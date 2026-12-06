const Database = require("better-sqlite3");

const file = "./backups/ananda-pre-supabase-20261206-132433.db";
const db = new Database(file, { readonly: true });

console.log("Integrity:", db.pragma("integrity_check"));
console.log(
  "Tables:",
  db.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type = ?").get("table").total
);

db.close();
