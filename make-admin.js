// Usage: node make-admin.js you@example.com
import { fileURLToPath } from 'node:url';
import { openDb } from './lib/db.js';

const email = String(process.argv[2]).toLowerCase();
const db = openDb(fileURLToPath(new URL('./data/market.db', import.meta.url)));
const r = db.prepare("UPDATE users SET role = 'admin' WHERE email = ? AND verified = 1").run(email);
if (!r.changes) {
  console.error('Need a verified account email. Start the app and sign up first.');
  process.exit(1);
}
console.log(`${email} is now an admin.`);
