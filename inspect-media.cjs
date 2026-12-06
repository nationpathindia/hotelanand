const Database = require("better-sqlite3");
const db = new Database("./backups/ananda-complete.db", { readonly: true });

console.log("MEDIA LIBRARY SCHEMA:");
console.log(db.prepare("PRAGMA table_info(media_library)").all());

console.log("\nSAMPLE MEDIA RECORDS:");
console.log(db.prepare("SELECT * FROM media_library LIMIT 5").all());

db.close();
