import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { HttpError, fail, stripPrivate } from './security.js';
import * as accounts from './accounts.js';
import * as market from './market.js';
import * as trades from './trades.js';
import * as safety from './safety.js';
import * as matching from './matching.js';
import * as teachers from './teachers.js';
import * as schools from './schools.js';
import { parseWhere } from './geo.js';
import { industryList } from './industries.js';
import { readFileSync } from 'node:fs';

const PHOTO_CREDITS = JSON.parse(readFileSync(new URL('./data/photo-credits.json', import.meta.url), 'utf8'));
import * as payments from './payments.js';
import { ageOn } from './security.js';

// 16 and 17 year olds get a reminder to bring a trusted adult or friend. Only this yes or no is sent, never the birth date.
const teenOf = (db, u) => { const dob = db.prepare('SELECT dob FROM users WHERE id = ?').get(u.id)?.dob; return !!dob && ageOn(dob) < 18; };

const LANGUAGES = ['es', 'fr', 'de', 'pt', 'zh', 'ja', 'ko', 'vi', 'ar', 'hi', 'ru', 'tl'];
const STATIC = Object.fromEntries([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/i18n.js', 'i18n.js', 'text/javascript; charset=utf-8'],
  ['/favicon.svg', 'favicon.svg', 'image/svg+xml'],
  ...LANGUAGES.map((c) => [`/lang/${c}.js`, `lang/${c}.js`, 'text/javascript; charset=utf-8']),
  ...['app.js', 'motion.js', 'ui.js', 'offsite.js', 'fresh.js', 'pickup.js', 'confirmed.js', 'ics.js', 'similar.js', 'bring.js'].map((f) => [`/${f}`, f, 'text/javascript; charset=utf-8']),
  ...['style.css', 'motion.css'].map((f) => [`/${f}`, f, 'text/css; charset=utf-8']),
  ...['gsap', 'ScrollTrigger', 'SplitText', 'lenis'].map((n) => [`/vendor/${n}.min.js`, `vendor/${n}.min.js`, 'text/javascript; charset=utf-8']),
].map(([path, file, type]) => [path, [file, type]]));

// Each listing card carries a cover photo, so one response is capped.
const MAX_LISTINGS = 200;

// Open to guests (the user may be null).
const PUBLIC = [
  ['GET', '/api/listings', (db, u, _, b, q, o) => market.listings(db, u, q, o.where).slice(0, MAX_LISTINGS)],
  ['GET', '/api/listings/price-hint', (db, u, _, b, q) => market.priceHint(db, u, q)],
  ['GET', '/api/listings/:id', (db, u, [id], b, q, o) => market.listing(db, u, id, o.where)],
  ['GET', '/api/impact', (db) => market.impact(db)],
  ['GET', '/api/industries', () => industryList()],
  ['GET', '/api/photo-credits', () => PHOTO_CREDITS],
  ['GET', '/api/health', () => ({ ok: true })],
  ['GET', '/api/me', (db, u) => ({ user: u && { ...u, teen: teenOf(db, u), waitingOnMe: trades.waitingOnMe(db, u) }, materials: market.MATERIALS, spots: market.SPOTS })],
];

// Every route here requires a signed-in user.
const PRIVATE = [
  ['POST', '/api/listings', (db, u, _, b) => market.createListing(db, u, b)],
  ['GET', '/api/record', (db, u) => market.myRecord(db, u)],
  ['GET', '/api/saved', (db, u, _, b, q, o) => market.savedListings(db, u, o.where)],
  ['POST', '/api/listings/:id/save', (db, u, [id], b) => market.setSaved(db, u, id, b.saved !== false)],
  ['POST', '/api/pause', (db, u, _, b) => market.setPause(db, u, Number(b.days))],
  ['POST', '/api/away', (db, u, _, b) => market.setAway(db, u, b.away === true)],
  ['POST', '/api/listings/:id/hold', (db, u, [id], b) => market.setHold(db, u, id, b.hold !== false)],
  ['POST', '/api/listings/:id/remove', (db, u, [id], b) => market.removeListing(db, u, id, b?.reason)],
  ['POST', '/api/listings/:id/price', (db, u, [id], b) => market.setPrice(db, u, id, b)],
  ['POST', '/api/listings/:id/refresh', (db, u, [id]) => market.refreshListing(db, u, id)],
  ['GET', '/api/users/:id/listings', (db, u, [id]) => market.listingsOf(db, u, id)],
  ['GET', '/api/users/:id/profile', (db, u, [id]) => market.traderProfile(db, u, id)],
  ['GET', '/api/needs', (db, u) => market.needs(db, u)],
  ['GET', '/api/needs/fit', (db, u, _, b, q) => market.needFit(db, u, q)],
  ['GET', '/api/needs/similar', (db, u, _, b, q) => market.needSimilar(db, u, q)],
  ['POST', '/api/needs', (db, u, _, b) => market.createNeed(db, u, b)],
  ['POST', '/api/needs/:id/renew', (db, u, [id]) => market.renewNeed(db, u, id)],
  ['POST', '/api/needs/:id/close', (db, u, [id], b) => market.closeNeed(db, u, id, b?.reason)],
  ['GET', '/api/trades', (db, u) => trades.trades(db, u)],
  ['POST', '/api/trades', (db, u, _, b) => trades.propose(db, u, b)],
  ['POST', '/api/trades/:id/accept', (db, u, [id]) => trades.accept(db, u, id)],
  ['POST', '/api/trades/:id/undo', (db, u, [id]) => trades.undoAccept(db, u, id)],
  ['POST', '/api/trades/:id/decline', (db, u, [id], b) => trades.decline(db, u, id, b)],
  ['POST', '/api/trades/:id/withdraw', (db, u, [id]) => trades.withdraw(db, u, id)],
  ['POST', '/api/trades/:id/edit', (db, u, [id], b) => trades.editOffer(db, u, id, b)],
  ['POST', '/api/trades/:id/counter', (db, u, [id], b) => trades.counter(db, u, id, b)],
  ['POST', '/api/trades/:id/cancel', (db, u, [id], b) => trades.cancel(db, u, id, b)],
  ['POST', '/api/trades/:id/no-show', (db, u, [id]) => trades.noShow(db, u, id)],
  ['POST', '/api/trades/:id/owner-no-show', (db, u, [id]) => trades.ownerNoShow(db, u, id)],
  ['POST', '/api/trades/:id/received', (db, u, [id]) => trades.received(db, u, id)],
  ['POST', '/api/trades/:id/status', (db, u, [id], b) => trades.setMeetStatus(db, u, id, b)],
  ['POST', '/api/trades/:id/rate', (db, u, [id], b) => trades.rate(db, u, id, b)],
  ['GET', '/api/trades/:id/messages', (db, u, [id]) => trades.messages(db, u, id)],
  ['POST', '/api/trades/:id/messages', (db, u, [id], b) => trades.sendMessage(db, u, id, b)],
  ['GET', '/api/wallet', (db, u, _, b, q, o) => payments.walletInfo(db, u, o)],
  ['POST', '/api/wallet/checkout', (db, u, _, b) => payments.createCheckout(db, u, b)],
  ['POST', '/api/wallet/demo-buy', (db, u, _, b, q, o) => payments.demoBuy(db, u, b, o)],
  ['POST', '/api/wallet/connect', (db, u) => payments.startConnect(db, u)],
  ['POST', '/api/wallet/cashout', (db, u, _, b, q, o) => payments.cashOut(db, u, b, o)],
  ['GET', '/api/matches', (db, u, _, b, q, o) => matching.matchesFor(db, u, o.where)],
  ['POST', '/api/project', (db, u, _, b, q, o) => matching.project(db, u, b, o.where)],
  ['GET', '/api/teacher', (db, u) => teachers.status(db, u)],
  ['POST', '/api/teacher/apply', (db, u, _, b, q, options) => teachers.apply(db, u, b, options)],
  ['POST', '/api/teacher/confirm', (db, u, _, b) => teachers.confirmEmail(db, u, b)],
  ['POST', '/api/teacher/school', (db, u, _, b) => teachers.requestSchool(db, u, b)],
  ['GET', '/api/admin/schools', (db, u) => teachers.schoolRequests(db, u)],
  ['POST', '/api/admin/schools/:id', (db, u, [id], b) => teachers.decideSchool(db, u, id, b.approve === true)],
  ['GET', '/api/schools', (db, u, _, b, q) => schools.search(q.q)],
  ['GET', '/api/wishes', (db, u) => teachers.wishes(db, u)],
  ['POST', '/api/wishes', (db, u, _, b) => teachers.createWish(db, u, b)],
  ['POST', '/api/wishes/:id/close', (db, u, [id]) => teachers.closeWish(db, u, id)],
  ['POST', '/api/wishes/:id/give', (db, u, [id], b) => teachers.offerGift(db, u, id, b)],
  ['GET', '/api/admin/teachers', (db, u) => teachers.applications(db, u)],
  ['POST', '/api/admin/teachers/:id', (db, u, [id], b) => teachers.decide(db, u, id, b.approve === true)],
  ['POST', '/api/reports', (db, u, _, b) => safety.report(db, u, b)],
  ['GET', '/api/reports/mine', (db, u) => safety.myReports(db, u)],
  ['POST', '/api/users/:id/block', (db, u, [id]) => safety.block(db, u, id)],
  ['POST', '/api/users/:id/unblock', (db, u, [id]) => safety.unblock(db, u, id)],
  ['GET', '/api/blocked', (db, u) => safety.blockedList(db, u)],
  ['GET', '/api/admin', (db, u) => safety.adminView(db, u)],
  ['POST', '/api/admin/users/:id', (db, u, [id], b) => safety.setBanned(db, u, id, b.banned === true)],
  ['POST', '/api/reports/:id/resolve', (db, u, [id], b) => safety.resolve(db, u, id, b.action)],
];

const ROUTES = [...PUBLIC.map((r) => [...r, true]), ...PRIVATE.map((r) => [...r, false])]
  .map(([method, path, handler, open]) => [method, new RegExp(`^${path.replaceAll(':id', '(\\d+)')}$`), handler, open]);

async function readJson(req, limit) {
  // Requiring a JSON content type stops other sites from posting forms with the user's cookie.
  if (!req.headers['content-type']?.startsWith('application/json')) fail('Send JSON.', 415);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) fail('Too large.', 413);
    chunks.push(c);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body && typeof body === 'object') return body;
  } catch { /* handled below */ }
  return fail('Bad JSON.');
}

const cookie = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];

export function createApp(db, { demo = false, secure = false, tls = null } = {}) {
  const sid = (value, age) => `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`;

  const make = tls ? (handler) => createTlsServer(tls, handler) : createServer;
  return make(async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const send = (status, data, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
      res.end(JSON.stringify(stripPrivate(data)));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const file = req.method === 'GET' && Object.hasOwn(STATIC, url.pathname) && STATIC[url.pathname];
      if (file) {
        const content = await readFile(new URL(`../public/${file[0]}`, import.meta.url));
        res.writeHead(200, { 'Content-Type': file[1] });
        return res.end(content);
      }
      // Stripe's webhook needs the exact bytes it signed, so it is read raw and checked before anything else.
      if (req.method === 'POST' && url.pathname === '/api/stripe/webhook') {
        const chunks = [];
        let total = 0;
        for await (const c of req) { total += c.length; if (total > 200_000) fail('Too large.', 413); chunks.push(c); }
        return send(200, payments.handleWebhook(db, Buffer.concat(chunks).toString('utf8'), req.headers['stripe-signature']));
      }
      // Only a signed-in user posting a listing may send a large body (several photos).
      const limit = url.pathname === '/api/listings' && accounts.userFor(db, cookie(req)) ? 3_500_000 : 500_000;
      const body = req.method === 'POST' ? await readJson(req, limit) : {};
      const route = `${req.method} ${url.pathname}`;
      if (route === 'GET /api/config') return send(200, { demo });
      if (route === 'POST /api/signup') return send(200, accounts.signup(db, body, { demo }));
      if (route === 'POST /api/verify') return send(200, accounts.verify(db, body));
      if (route === 'POST /api/reset-request') return send(200, accounts.requestReset(db, body, { demo }));
      if (route === 'POST /api/reset') return send(200, accounts.resetPassword(db, body));
      if (route === 'POST /api/login') {
        res.setHeader('Set-Cookie', sid(accounts.login(db, body), 7 * 86400));
        return send(200, {});
      }
      if (route === 'POST /api/account/delete') {
        const user = accounts.userFor(db, cookie(req));
        if (!user) fail('Sign in first.', 401);
        accounts.deleteAccount(db, user, body);
        res.setHeader('Set-Cookie', sid('', 0));
        return send(200, {});
      }
      if (route === 'POST /api/logout') {
        accounts.logout(db, cookie(req));
        res.setHeader('Set-Cookie', sid('', 0));
        return send(200, {});
      }
      for (const [method, pattern, handler, open] of ROUTES) {
        const m = method === req.method && pattern.exec(url.pathname);
        if (!m) continue;
        const user = accounts.userFor(db, cookie(req));
        if (!user && !open) fail('Sign in first.', 401);
        return send(200, await handler(db, user, m.slice(1).map(Number), body, Object.fromEntries(url.searchParams), { demo, where: parseWhere(req.headers['x-where']) }));
      }
      return send(404, { error: 'Not found.' });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, e.retryAfter ? { error: e.message, retry_after: e.retryAfter } : { error: e.message }, e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {});
      console.error(e);
      return send(500, { error: 'Something went wrong.' });
    }
  });
}
