const Database = require("better-sqlite3");

async function main() {
  const source = new Database("./data/ananda.db");
  const destination = "./backups/ananda-complete.db";

  await source.backup(destination);
  source.close();

  const verify = new Database(destination, { readonly: true });

  console.log("INTEGRITY:", verify.pragma("integrity_check"));
  console.log("TABLES:", verify.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
  ).get().n);

  for (const table of [
    "app_kv_settings",
    "audit_logs",
    "automation_logs",
    "staff_sessions",
    "staff_users",
    "yield_rate_snapshots"
  ]) {
    console.log(table + ":", verify.prepare(
      `SELECT COUNT(*) AS n FROM "${table}"`
    ).get().n);
  }

  verify.close();
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
