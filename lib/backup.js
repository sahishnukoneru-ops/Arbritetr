// Keeps the database safe on hosts whose disk is wiped on restart (Render's free plan).
// The server saves an encrypted, compressed copy of the whole database to outside storage
// (Supabase Storage, plain HTTPS) right before shutdown and every few minutes after a change.
// On start, if there is no local database file, the newest good copy is restored first.
// Nothing here runs unless the three BACKUP settings are present.
import { gzipSync, gunzipSync } from 'node:zlib';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Two alternating files, so a broken upload can never destroy the last good copy.
const SLOTS = ['snapshot-a.bin', 'snapshot-b.bin'];
const MAGIC = Buffer.from('SYB1');

export function backupConfig(env = process.env) {
  // Values pasted into a host's settings page often carry a trailing newline or space.
  const clean = (v) => v?.replace(/\s+/g, '').replace(/^["']|["']$/g, '');
  const url = clean(env.SUPABASE_URL)?.replace(/\/+$/, '');
  const key = clean(env.SUPABASE_SERVICE_KEY);
  const secret = env.BACKUP_SECRET?.trim();
  if (!url || !key || !secret) return null;
  return { url, key, secret, bucket: env.SUPABASE_BUCKET || 'swapyard-backup' };
}

// iv (12) + tag (16) + AES-256-GCM(8-byte time + gzip(database)), behind a 4-byte marker.
export function seal(database, secret, now = Date.now()) {
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(now));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(secret).digest(), iv);
  const body = Buffer.concat([cipher.update(Buffer.concat([time, gzipSync(database)])), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

// Returns { time, database } or null when the bytes are damaged or the secret is wrong.
export function open(sealed, secret) {
  try {
    if (sealed.length < 40 || !sealed.subarray(0, 4).equals(MAGIC)) return null;
    const decipher = createDecipheriv('aes-256-gcm', createHash('sha256').update(secret).digest(), sealed.subarray(4, 16));
    decipher.setAuthTag(sealed.subarray(16, 32));
    const plain = Buffer.concat([decipher.update(sealed.subarray(32)), decipher.final()]);
    return { time: Number(plain.readBigUInt64BE(0)), database: gunzipSync(plain.subarray(8)) };
  } catch {
    return null;
  }
}

// Which kind of key was given (never the key itself), for the startup log.
export const keyKind = (key) => (key.startsWith('sb_publishable') ? 'publishable key (too weak: use the secret key)'
  : key.startsWith('sb_secret') ? 'secret key' : key.startsWith('eyJ') ? 'JWT key (anon or service_role)' : 'unknown format');

// Newer Supabase secret keys (sb_secret_...) go in the apikey header only; the older service_role key is a JWT and also goes in Authorization.
// Error text must never repeat a secret.
const redact = (message, cfg) => String(message).replaceAll(cfg.key, '[key]').replaceAll(cfg.secret, '[secret]').replace(/sb_secret_\S*/g, '[key]');

const headers = (cfg) => (cfg.key.startsWith('sb_') ? { apikey: cfg.key } : { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key });
const objectUrl = (cfg, name) => `${cfg.url}/storage/v1/object/${cfg.bucket}/${name}`;

async function put(cfg, name, bytes) {
  const res = await fetch(objectUrl(cfg, name), {
    method: 'POST', headers: { ...headers(cfg), 'x-upsert': 'true', 'Content-Type': 'application/octet-stream' }, body: bytes,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`storage upload ${name}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

async function get(cfg, name) {
  const res = await fetch(objectUrl(cfg, name), { headers: headers(cfg), signal: AbortSignal.timeout(60_000) });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = (await res.text()).slice(0, 200);
    // Supabase answers a missing object with HTTP 400 and "not_found" in the body.
    if (res.status === 400 && /not.?found/i.test(text)) return null;
    throw new Error(`storage download ${name}: HTTP ${res.status} ${text}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

// Writes the newest good copy to `path`, but only when no database file is there yet.
// If a copy may exist but could not be read (storage down, wrong BACKUP_SECRET), this throws instead of
// returning false: starting empty would make the next backup overwrite the good copies.
export async function restoreIfMissing(path, cfg, log = console.log, { retries = 3, retryMs = 2000 } = {}) {
  if (!cfg || path === ':memory:' || existsSync(path)) return false;
  let best = null;
  let unreadable = false;
  for (const name of SLOTS) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const sealed = await get(cfg, name);
        const found = sealed && open(sealed, cfg.secret);
        if (sealed && !found) { unreadable = true; log(`Backup restore: ${name} could not be decrypted (wrong BACKUP_SECRET, or a damaged file).`); }
        if (found && (!best || found.time > best.time)) best = found;
        break;
      } catch (e) {
        log(`Backup restore: ${redact(e.message, cfg)}`);
        if (attempt === retries) unreadable = true;
        else if (retryMs) await new Promise((r) => setTimeout(r, retryMs));
      }
    }
  }
  if (!best && unreadable) throw new Error('Backup restore failed: a saved copy may exist but could not be read. Not starting with an empty database. Check the storage settings and BACKUP_SECRET, then restart.');
  if (!best) { log('Backup restore: no saved copy found, starting with an empty database.'); return false; }
  // Write beside the target and rename, so a crash mid-write never leaves half a database that blocks later restores.
  const temp = `${path}.restoring`;
  writeFileSync(temp, best.database);
  renameSync(temp, path);
  log(`Backup restore: loaded the copy saved ${new Date(best.time).toISOString()}.`);
  return true;
}

// Saves one copy now. VACUUM INTO makes a consistent copy while the app keeps running.
export async function snapshot(db, cfg, state = { slot: 0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'swapyard-backup-'));
  try {
    const file = join(dir, 'copy.db');
    db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
    const sealed = seal(readFileSync(file), cfg.secret);
    await put(cfg, SLOTS[state.slot], sealed);
    state.slot = 1 - state.slot;
    return true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Saves when something changed, every `everyMs`; flush() saves right away (used at shutdown).
export function startBackups(db, cfg, { everyMs = 120_000, log = console.log } = {}) {
  const state = { slot: 0 };
  let saved = -1;
  let busy = null;
  const changes = () => db.prepare('SELECT total_changes() n').get().n;
  const run = async (force) => {
    if (busy) return busy;
    const now = changes();
    if (!force && now === saved) return false;
    busy = snapshot(db, cfg, state).then(() => { saved = now; return true; })
      .catch((e) => { log(`Backup: ${redact(e.message, cfg)}`); return false; })
      .finally(() => { busy = null; });
    return busy;
  };
  const timer = setInterval(() => run(false), everyMs);
  timer.unref();
  // A save already running may have started before the latest changes, so wait for it, then save again.
  return { flush: async () => { if (busy) await busy; return run(true); }, stop: () => clearInterval(timer) };
}
