import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { mailConfigured } from './lib/mail.js';
import { fileURLToPath } from 'node:url';
import { openDb, seedSamples, seedDemoTrades, seedDemoSam } from './lib/db.js';
import { createApp } from './lib/app.js';
import { backupConfig, restoreIfMissing, startBackups, keyKind } from './lib/backup.js';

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
const dbPath = process.env.DB_PATH || fileURLToPath(new URL('./data/market.db', import.meta.url));
// Hosts with a wiped disk (Render free plan): bring back the last saved copy before opening the database.
const backup = backupConfig();
await restoreIfMissing(dbPath, backup);
const db = openDb(dbPath);
// SAMPLE_DATA=1 adds the sample listings on a public site too; their accounts cannot be signed in to there.
if (demo || process.env.SAMPLE_DATA === '1') seedSamples(db, { lock: !demo });
// Sample trades only in demo mode, never on a public site.
if (demo) { seedDemoTrades(db); seedDemoSam(db); }

// Optional HTTPS for testing on a phone (TLS_KEY and TLS_CERT are file paths).
const tls = process.env.TLS_KEY && process.env.TLS_CERT
  ? { key: readFileSync(process.env.TLS_KEY), cert: readFileSync(process.env.TLS_CERT) } : null;

const backups = backup ? startBackups(db, backup) : null;
if (backups) {
  await backups.flush();
  console.log(`Backups: ON (encrypted copy saved to outside storage on every change and before shutdown). Storage key: ${keyKind(backup.key)}.`);
}

const server = createApp(db, { demo, secure: process.env.SECURE_COOKIES === '1' || Boolean(tls), tls });
// Render sends SIGTERM before a restart or deploy: save one last copy first.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    server.close();
    if (backups) await backups.flush();
    process.exit(0);
  });
}
server
  .listen(port, host, () => {
    console.log(`SwapYard running at ${tls ? 'https' : 'http'}://localhost:${port}${demo ? ' (demo mode)' : ''}`);
    console.log(mailConfigured() ? 'Email codes: ON (sent by email).' : 'Email codes: OFF (codes are printed here instead).');
  });
