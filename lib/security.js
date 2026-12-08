import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const MIN_AGE = 16;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (message, status = 400) => { throw new HttpError(status, message); };

export function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function checkPassword(password, stored) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(Buffer.from(key, 'hex'), scryptSync(password, Buffer.from(salt, 'hex'), 32));
}

export const newToken = () => randomBytes(32).toString('hex');
export const hashToken = (t) => createHash('sha256').update(t).digest('hex');
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function ageOn(dob, now = new Date()) {
  const d = new Date(`${dob}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dob) {
    fail('Enter a real date of birth.');
  }
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const beforeBirthday = now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate());
  if (beforeBirthday) age -= 1;
  if (age > 120) fail('Enter a real date of birth.');
  return age;
}

const MONEY = /[$€£₹]\s?\d|\d\s?[$€£₹]|\b(cash|venmo|paypal|zelle|cash\s?app|dollars?|bucks|usd)\b/i;
const BANNED = /\b(knife|knives|blades?|firearms?|ammo|ammunition|fireworks?|batter(y|ies)|lithium|solvents?|acids?|gasoline|propane|pesticides?|asbestos|chainsaws?|power\s?tools?)\b/i;

export function text(value, label, max, { required = true } = {}) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s && required) fail(`${label} is required.`);
  if (s.length > max) fail(`${label} must be ${max} characters or fewer.`);
  if (MONEY.test(s)) fail('No money deals. SwapYard is trades and credits only.');
  return s;
}

export function allowedItem(...strings) {
  if (strings.some((s) => BANNED.test(s))) fail('That item is not allowed (blades, power tools, chemicals, batteries, weapons).');
}

export function num(value, label, min, max, { optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  const n = Number(value);
  if (value === '' || value === null || !Number.isFinite(n) || n < min || n > max) fail(`${label} must be from ${min} to ${max}.`);
  return n;
}
