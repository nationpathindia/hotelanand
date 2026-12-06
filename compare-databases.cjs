const Database = require("better-sqlite3");

for (const file of [
  "./data/ananda.db",
  "./backups/ananda-pre-supabase-20261206-132433.db"
]) {
  const db = new Database(file, { readonly: true });
  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  ).all();

  console.log("\nDATABASE:", file);
  console.log("TABLE COUNT:", tables.length);

  for (const t of tables) {
    const count = db.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).get().n;
    console.log(`${t.name}: ${count}`);
  }

  db.close();
}
