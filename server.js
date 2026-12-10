import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { mailConfigured } from './lib/mail.js';
import { fileURLToPath } from 'node:url';
import { openDb, seedDemo, seedDemoExtras, attachDemoPhotos, attachDemoPlaces } from './lib/db.js';
import { createApp } from './lib/app.js';

// Optional .env file next to server.js (never committed): lines like GMAIL_USER=name@gmail.com
if (existsSync(new URL('./.env', import.meta.url))) {
  for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const demo = process.env.DEMO === '1';
const port = Number(process.env.PORT) || 3000;
// Demo mode shows verification codes on screen, so it only listens on this computer.
const host = demo ? '127.0.0.1' : process.env.HOST || '127.0.0.1';

mkdirSync(new URL('./data', import.meta.url), { recursive: true });
// One database for everything, in both modes. Demo mode only adds sample people and listings when
// the database has no users at all, and remembers that it did, so sample data never mixes into real accounts.
const db = openDb(process.env.DB_PATH || fileURLToPath(new URL('./data/market.db', import.meta.url)));
if (demo) {
  const marked = () => db.prepare("SELECT 1 FROM meta WHERE key = 'demo_seeded'").get();
  if (!marked() && db.prepare('SELECT COUNT(*) n FROM users').get().n === 0) {
    seedDemo(db);
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_seeded', '1')").run();
  }
  if (marked()) { seedDemoExtras(db); attachDemoPlaces(db); attachDemoPhotos(db); }
}

// Optional HTTPS for testing on a phone (TLS_KEY and TLS_CERT are file paths).
const tls = process.env.TLS_KEY && process.env.TLS_CERT
  ? { key: readFileSync(process.env.TLS_KEY), cert: readFileSync(process.env.TLS_CERT) } : null;

createApp(db, { demo, secure: process.env.SECURE_COOKIES === '1' || Boolean(tls), tls })
  .listen(port, host, () => {
    console.log(`SwapYard running at ${tls ? 'https' : 'http'}://localhost:${port}${demo ? ' (demo mode)' : ''}`);
    console.log(mailConfigured() ? 'Email codes: ON (sent by email).' : 'Email codes: OFF (codes are printed here instead).');
  });
