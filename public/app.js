import { $, el, button, submit, linkButton, textButton, field, area, select, form, size, cap, art, toast, announce, swapIcon, coinIcon, signpost, setUnits, units, toInches, toPounds, distanceText, weightText, materialWord, lengthUnit, inchesForField } from './ui.js';
import { LANGS, setLanguage, language, savedLanguage, watch, useMetric, translate } from './i18n.js';
import { buildIcs } from './ics.js';
import { lookalike } from './similar.js';
import { bringList } from './bring.js';
import { reduced, startSmoothScroll, jumpToTop, hideHeaderOnScroll, playMotion, clearMotion, swapPage, nameArt, swapList, progress, pop } from './motion.js';
import { flagOffApp, hasContactInfo } from './offsite.js';
import { freshIds } from './fresh.js';
import { hidePending } from './pickup.js';
import { confirmedDays } from './confirmed.js';

const state = { where: null, radius: String(Math.round(50 * 1.609344 * 10) / 10), me: null, materials: [], spots: {}, filter: {}, pending: {}, demo: false, showCode: false, filtersOpen: null, clicked: null, search: null };

// Where the person is, kept only in this browser. It is sent as a rounded header so the server can pick nearby listings.
const read = (key) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not remembered */ } };
const IMPERIAL_REGIONS = new Set(['US', 'GB', 'LR', 'MM']);
const regionUnits = () => (IMPERIAL_REGIONS.has((navigator.language ?? '').split('-')[1]?.toUpperCase()) ? 'imperial' : 'metric');
const MILE_KM = 1.609344;

function chooseUnits(next) {
  setUnits(next);
  useMetric(next === 'metric');
  write('units', next);
}
chooseUnits(read('units') ?? regionUnits());

// Typed sizes and weights go to the server in inches and pounds.
const SIZE_FIELDS = ['length', 'width', 'thickness', 'min_length', 'min_width'];
function stored(body) {
  if (!body || typeof body !== 'object') return body;
  const out = Array.isArray(body) ? [] : { ...body };
  for (const [k, v] of Object.entries(body)) {
    if (SIZE_FIELDS.includes(k) && v !== '' && v != null) out[k] = toInches(v);
    else if (k === 'pounds' && v !== '' && v != null) out[k] = toPounds(v);
    else if (k === 'pieces' && Array.isArray(v)) out[k] = v.map(stored);
  }
  return out;
}
const searchQuery = (filter) => new URLSearchParams(Object.entries(stored(filter)).filter(([, v]) => v));

// Friendly banner when a request cannot get through (offline, server unreachable). Retry redraws the page.
const LOAD_FAILED = 'Couldn’t load. Check your connection and try again.';
function loadBanner(on) {
  let bar = $('load-banner');
  if (!bar && !on) return;
  if (!bar) {
    bar = el('div', { id: 'load-banner', role: 'status', 'aria-live': 'polite', hidden: true },
      el('span', {}), button('Try again', () => { bar.hidden = true; render(false); }, 'line'));
    $('main').before(bar);
  }
  if (on) bar.firstChild.textContent = translate(LOAD_FAILED);
  bar.hidden = !on;
}

// "Too many tries. Try again in 3 minutes." from the server's retry_after (seconds).
function waitMessage(seconds) {
  const s = Math.max(1, Math.ceil(Number(seconds)));
  if (s < 60) return s === 1 ? translate('Too many tries. Try again in 1 second.') : translate('Too many tries. Try again in {0} seconds.').replace('{0}', s);
  const m = Math.ceil(s / 60);
  return m === 1 ? translate('Too many tries. Try again in 1 minute.') : translate('Too many tries. Try again in {0} minutes.').replace('{0}', m);
}

// body is typed in the chosen units unless asStored says it already holds inches and pounds.
async function api(path, body, asStored = false) {
  const headers = state.where ? { 'x-where': `${state.where.lat},${state.where.lng}` } : {};
  let res, data;
  try {
    res = await fetch(`/api${path}`, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(asStored ? body : stored(body)) }
      : { headers });
    data = await res.json();
  } catch {
    loadBanner(true);
    throw Object.assign(new Error(translate(LOAD_FAILED)), { status: 0 });
  }
  loadBanner(false);
  if (!res.ok) throw Object.assign(new Error(res.status === 429 && Number(data.retry_after) > 0 ? waitMessage(data.retry_after) : data.error), { status: res.status });
  return data;
}

// Runs an action, shows any error, then redraws the page in place.
async function run(action, done, goTo, popId) {
  progress.start();
  try {
    toast('');
    await action();
    if (goTo && location.hash !== goTo) location.hash = goTo;
    else {
      await render(false);
      const pill = popId && $('main').querySelector(`[data-id="${popId}"] .status`);
      if (pill) pop(pill);
    }
    if (done) toast(done);
  } catch (e) {
    toast(e.message, true);
  } finally {
    progress.done();
  }
}

// Redraws part of the page. Cards glide to their new places, and the footer motion is set up again.
async function inPlace(update) {
  await swapList(() => { clearMotion(); update(); });
  playMotion($('foot'));
}

const materialOptions = () => state.materials.map((m) => [m, cap(m)]);
const spotOptions = () => Object.entries(state.spots);
// "Meet at" with one-tap shortcuts for the busiest public spots. Only listed spots exist, so nothing private can be picked.
const SUGGESTED_SPOTS = ['library', 'school', 'police'];
// Kinds of public spot that usually have staff or cameras. Worded as typical, never a promise about one place.
const WATCHED_SPOTS = ['library', 'police', 'store'];
function spotPicker(value) {
  const pick = select('Meet at', 'spot', spotOptions(), value);
  const menu = pick.querySelector('select');
  const note = el('p', { class: 'meta' });
  const showNote = () => { note.textContent = WATCHED_SPOTS.includes(menu.value) ? translate('Usually staffed or camera-covered') : ''; };
  menu.addEventListener('change', showNote);
  showNote();
  return [pick, note, el('div', { class: 'row presets' }, el('span', { class: 'meta' }, 'Suggested meeting spots:'),
    SUGGESTED_SPOTS.filter((k) => state.spots[k]).map((k) => button(state.spots[k], () => { menu.value = k; menu.dispatchEvent(new Event('change', { bubbles: true })); }, 'line')))];
}
const heading = (text, lede) => el('div', { class: 'page-head' }, el('h1', { 'data-rise': true }, text), lede && el('p', { class: 'lede', 'data-fade': true }, lede));
const empty = (title, why, action) => el('div', { class: 'empty' }, el('h3', {}, title), el('p', {}, why), action);
const needSignIn = () => [heading('Your account'), empty('Sign in first', 'Browsing is open to everyone. Trading and listing need an account.', linkButton('Sign in or join', '#/signin', 'main'))];
// Text typed by people is wrapped like this, so the translator never touches it.
// A name like "Riley C." already ends in a dot; drop it where a sentence adds its own full stop.
const noDot = (name) => String(name ?? '').replace(/\.+$/, '');
// "pine -oak": the same split as splitQuery in lib/market.js. Words starting with "-" are excluded.
const splitQ = (q) => {
  const words = String(q ?? '').trim().split(/\s+/).filter(Boolean);
  return { include: words.filter((w) => w[0] !== '-').join(' '), exclude: words.filter((w) => w[0] === '-' && /[a-z0-9]/i.test(w)) };
};
const typed = (text) => el('bdi', { 'data-user': true, dir: 'auto' }, text);
// Isolated pieces inside a sentence: a typed name keeps its own direction, numbers and sizes always read left to right.
const who = (text) => el('bdi', { 'data-user': true, dir: 'auto' }, text);
const ltr = (text) => el('bdi', { dir: 'ltr' }, text);
// Joins nodes as a list in the current language (Arabic comma, Chinese enumeration comma), falling back to commas.
const listOf = (nodes) => {
  try {
    const marks = nodes.map((_, i) => `\u0000${i}\u0000`);
    return new Intl.ListFormat(language(), { type: 'conjunction', style: 'long' }).format(marks).split(/\u0000(\d+)\u0000/).map((p, i) => (i % 2 ? nodes[Number(p)] : p));
  } catch { return nodes.flatMap((n, i) => [i ? ', ' : '', n]); }
};
// Translates a phrase such as "Wants your {0}" and puts the nodes in where {0}, {1} are.
const usualDaysText = (n) => (n <= 1 ? translate('Usually trades within a day') : fill('Usually trades in {0} days', ltr(n)));
const fill = (phrase, ...parts) => translate(phrase).split(/(\{\d\})/).map((p) => (/^\{\d\}$/.test(p) ? parts[Number(p[1])] : p));
const lbl = (t) => (units() === 'metric' ? t.replace('(in', '(cm') : t);
const creditsText = (n) => `${n} ${n === 1 ? 'credit' : 'credits'}`;
const choices = (legend, name, options, value) => el('fieldset', { class: 'choices wide' }, el('legend', {}, legend),
  options.map(([v, t]) => el('label', { class: 'choice' },
    el('input', { type: 'radio', name, value: v, checked: v === value }), el('span', {}, t))));

/* ---------- location: follows the device, after the browser's own permission popup ---------- */

const round2 = (n) => Math.round(n * 100) / 100;
const spot = (p) => ({ lat: round2(p.coords.latitude), lng: round2(p.coords.longitude) });
// About 2 km: smaller moves do not change what is nearby.
const moved = (a, b) => !a || Math.abs(a.lat - b.lat) > 0.02 || Math.abs(a.lng - b.lng) > 0.02;
let watching = null;

function readPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(Object.assign(new Error('This browser cannot share a location.'), { code: 0 })); return; }
    navigator.geolocation.getCurrentPosition((p) => resolve(spot(p)), reject, { timeout: 15000, maximumAge: 300000 });
  });
}

function takePosition(next) {
  if (!moved(state.where, next)) return false;
  state.where = next;
  write('where', next);
  return true;
}

// Asks for the position (the browser shows its permission popup the first time) and keeps it current.
async function startLocation() {
  if (!navigator.geolocation) return;
  state.blocked = false;
  try {
    const first = await readPosition();
    write('whereAsk', 'yes');
    takePosition(first);
  } catch (e) {
    // code 1 means the person said no or the browser blocks it
    state.blocked = e?.code === 1;
    if (state.blocked) { state.where = null; write('where', null); }
    return;
  }
  if (watching === null) {
    watching = navigator.geolocation.watchPosition((p) => {
      // Only the home page re-draws by itself, so forms are never wiped while someone types.
      if (takePosition(spot(p)) && ['', '#/'].includes(location.hash.split('?')[0])) render(false);
    }, () => {}, { maximumAge: 300000 });
  }
}

function stopLocation() {
  if (watching !== null) navigator.geolocation.clearWatch(watching);
  watching = null;
  state.where = null;
  write('where', null);
  write('whereAsk', 'no');
}

// Walking distance for the quick chip: 2 km, or 1 mile.
// The server rounds distance_km up to 5 km steps (never below 5), so "3 mi" must use the same 5 km step or nothing matches.
const NEAR_KM = () => 5;
const walkKm = () => (units() === 'metric' ? '2' : '1.6');
// Distances are stored in km. Metric shows 5/10/25/50 km, imperial shows the same counts in miles.
const RADIUS_STEPS = [5, 10, 25, 50, 100];
const radiusValue = (n) => String(units() === 'metric' ? n : Math.round(n * 1.609344 * 10) / 10);
const radiusOptions = () => [...RADIUS_STEPS.map((n) => [radiusValue(n), `${n} ${units() === 'metric' ? 'km' : 'mi'}`]), ['any', 'Anywhere']];
// Keeps a saved radius on the nearest listed step after the unit setting changes.
const snapRadius = (r) => {
  if (r === 'any' || radiusOptions().some(([v]) => v === r)) return r;
  const n = Number(r);
  return RADIUS_STEPS.map(radiusValue).reduce((best, v) => (Math.abs(v - n) < Math.abs(best - n) ? v : best));
};

// Sell page: the item's place comes from the device, with nothing to type. Only a spot about 1 km wide is saved.
function locationChoice() {
  const lat = el('input', { type: 'hidden', name: 'lat', value: state.where?.lat ?? '' });
  const lng = el('input', { type: 'hidden', name: 'lng', value: state.where?.lng ?? '' });
  const note = el('p', { class: 'meta wide', role: 'status' });
  const say = () => {
    note.textContent = lat.value
      ? 'Your item will show for people within the distance they choose. Only a spot about 1 km wide is saved.'
      : 'No location: your item shows only to people who have not turned on location.';
  };
  const retry = button('Use my location', async () => {
    await startLocation();
    lat.value = state.where?.lat ?? '';
    lng.value = state.where?.lng ?? '';
    retry.hidden = !!state.where;
    say();
  }, 'line');
  retry.hidden = !!state.where;
  say();
  return el('div', { class: 'wide place' }, lat, lng, retry, note);
}

/* ---------- listing cards ---------- */

// The stored default phrase is ours, so it is translated. Anything a person typed is left alone.
// Seeded sample listings ask for these exact phrases; show them translated. Anything a person typed is left alone.
const SAMPLE_WANTS = new Set(['Open to offers', 'Rope or twine', 'Fabric or rope', 'Wire or craft supplies', 'A short wood board', 'Fabric scraps',
  'About 7 ft of rope', 'A hardwood board', 'A small piece of wood, 6 in or longer', 'Acrylic sheet or plastic', 'Wire or small hardware']);
const wantsText = (w) => (SAMPLE_WANTS.has(w) ? translate(w) : typed(w));

/* ---------- listing age ---------- */

// "3 days ago" in the app language, from the listing's created time. Returns null when the date is missing or invalid.
function agoLine(l, opts = {}) {
  const t = Number(l?.created);
  if (!Number.isFinite(t) || t <= 0) return null;
  const secs = Math.round((t - Date.now()) / 1000);
  const steps = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3600], ['minute', 60]];
  const [unit, size] = steps.find(([, n]) => Math.abs(secs) >= n) ?? ['second', 1];
  try {
    const text = new Intl.RelativeTimeFormat(language(), { numeric: 'auto' }).format(Math.min(0, Math.round(secs / size)), unit);
    if (opts.hint && Date.now() - t > 30 * 864e5) return el('p', { class: 'meta ago ago-old' }, 'Listed over a month ago');
    if (opts.listed) return el('p', { class: `meta ago${Date.now() - t > 30 * 864e5 ? ' stale' : ''}` }, fill('Listed {0}', text));
    return el('p', { class: 'meta ago' }, text);
  } catch { return null; }
}

// Tab bar edge fade: marks which side still has hidden tabs. Physical sides, so it works in RTL (scrollLeft is negative there).
function navHint(nav) {
  if (!nav) return;
  const update = () => {
    const max = nav.scrollWidth - nav.clientWidth;
    const x = Math.abs(nav.scrollLeft);
    const rtl = getComputedStyle(nav).direction === 'rtl';
    const atStart = x < 2, atEnd = x > max - 2;
    nav.classList.toggle('clip-l', max > 2 && (rtl ? !atEnd : !atStart));
    nav.classList.toggle('clip-r', max > 2 && (rtl ? !atStart : !atEnd));
  };
  if (!nav.dataset.hint) { nav.dataset.hint = '1'; nav.addEventListener('scroll', update, { passive: true }); window.addEventListener('resize', update); }
  requestAnimationFrame(update);
}

const savedCache = { uid: null, ids: null };
async function savedIds() {
  if (!state.me) return null;
  if (savedCache.uid !== state.me.id || !savedCache.ids) {
    savedCache.uid = state.me.id;
    savedCache.ids = api('/saved').then((r) => new Set(r.map((x) => x.id))).catch(() => new Set());
  }
  return savedCache.ids;
}
// Header "Saved (n)" link: the count follows the same cache the hearts use.
function paintSavedCount() {
  const a = document.querySelector('.saved-link');
  if (!a) return;
  savedIds().then((ids) => { if (ids) a.replaceChildren(translate('Saved'), ' ', ltr(`(${ids.size})`)); });
}
function heartButton(l) {
  let on = false;
  const btn = el('button', { type: 'button', class: 'heart', 'aria-pressed': 'false', 'aria-label': translate('Save'), title: translate('Save') }, '\u2661');
  const paint = () => {
    btn.textContent = on ? '\u2665' : '\u2661';
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', translate(on ? 'Saved' : 'Save'));
    btn.title = translate(on ? 'Saved' : 'Save');
  };
  savedIds().then((ids) => { on = ids.has(l.id); paint(); });
  btn.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    try {
      await api(`/listings/${l.id}/save`, { saved: !on });
      on = !on;
      (await savedIds())[on ? 'add' : 'delete'](l.id);
      paint();
      paintSavedCount();
      announce(translate(on ? 'Saved' : 'Removed from saved'));
    } catch (err) { toast(err.message, true); }
  });
  return btn;
}

const HIDDEN_KEY = 'swapyard.hidden';
const hiddenNow = new Set();
function hiddenIds() {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
    if (Array.isArray(v)) v.forEach((x) => hiddenNow.add(String(x)));
  } catch { /* storage unavailable */ }
  return hiddenNow;
}
function setHidden(id, hide) {
  hiddenNow[hide ? 'add' : 'delete'](String(id));
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hiddenNow].slice(-200))); } catch { /* storage unavailable */ }
}
function notInterested(l, card, onUndo) {
  return el('button', { type: 'button', class: 'dismiss', 'aria-label': translate('Not interested'), title: translate('Not interested'), onclick: (e) => {
    e.preventDefault(); e.stopPropagation();
    setHidden(l.id, true);
    card.remove();
    toast(translate('Hidden. Only on this device.'));
    const t = $('toast');
    t.append(' ', el('button', { type: 'button', class: 'undo', onclick: () => { setHidden(l.id, false); toast(''); onUndo(); } }, translate('Undo')));
  } }, '×');
}

// Data saver: card photos load only on tap. On by default when the browser asks for saved data.
const SAVER_KEY = 'swapyard.datasaver';
function dataSaver() {
  try { const v = localStorage.getItem(SAVER_KEY); if (v === '1' || v === '0') return v === '1'; } catch { /* storage unavailable */ }
  return navigator.connection?.saveData === true;
}
function setDataSaver(on) { try { localStorage.setItem(SAVER_KEY, on ? '1' : '0'); } catch { /* not remembered */ } }
function saverToggle(onChange) {
  const box = el('input', { type: 'checkbox', id: 'data-saver' });
  box.checked = dataSaver();
  box.addEventListener('change', () => { setDataSaver(box.checked); onChange(); });
  return el('label', { class: 'saver-toggle', for: 'data-saver' }, box, el('span', {}, 'Data saver: show photos only when tapped'));
}

// "Price dropped": shown only while the owner's last change lowered the credit price.
function dropTag(l) {
  if (!(l.prev_price > l.credit_price) || l.status !== 'open') return null;
  return ['\u00a0· ', el('span', { class: 'extra-tag price-drop' }, translate('Price dropped'), ' ', el('s', {}, ltr(l.prev_price)), ' \u2192 ', ltr(l.credit_price))];
}
function listingCard(l, opts) {
  const held = l.photo && dataSaver();
  const mine = state.me && l.owner_id === state.me.id;
  const fresh = opts?.fresh?.has(l.id);
  const closed = l.status === 'removed' || l.status === 'traded';
  const flag = closed ? 'Taken down or traded' : l.status === 'locked' ? (l.reserved ? 'Reserved' : 'In a trade') : l.hold && l.status === 'open' ? 'Pending pickup' : mine ? 'Yours' : fresh ? 'Just listed' : null;
  const picture = el('div', { class: 'art' }, held ? el('span', { class: 'nophoto', 'aria-hidden': 'true' }) : art(l), flag && el('span', { class: 'flag' }, flag),
    l.photo_count > 1 && el('span', { class: 'photo-count', title: translate('Photos') }, el('span', { class: 'sr' }, 'Photos'), ` ${l.photo_count}`),
    (l.photo_count === 1 || (!l.photo_count && l.photo)) && el('span', { class: 'photo-one' }, '1 photo'));
  const card = el('article', { class: 'listing', 'data-card': true, 'data-id': `listing-${l.id}` },
    el('a', { href: `#/item/${l.id}`, onclick: () => { state.clicked = picture; } },
      picture,
      el('div', { class: 'card-body' },
        el('h3', {}, typed(l.title)),
        el('p', { class: 'meta size-line' }, ltr(size(l).split(' × ').map((d, i) => [i ? ' × ' : '', el('span', { class: 'dim' }, d)])), '\u00a0· ', cap(l.condition), l.free_extra && ['\u00a0· ', el('span', { class: 'extra-tag', title: l.free_extra }, translate('+ extra'))], l.credit_price === 0 && ['\u00a0· ', el('span', { class: 'extra-tag' }, translate('Free to a good home'))], dropTag(l)),
        el('p', { class: l.area != null ? 'meta' : 'meta sign-hint' }, l.area != null ? typed(l.area) : 'Sign in to see who and where', l.distance_km != null && ['\u00a0· ', ltr(distanceText(l.distance_km))])),
        agoLine(l, { hint: true }),
      closed ? el('p', { class: 'wants meta' }, 'No longer available') : l.status === 'locked' ? el('p', { class: 'wants meta' }, 'In a trade') : el('p', { class: 'wants' }, swapIcon(), wantsText(l.wants)),
      !mine && !closed && state.me && state.wantedFitIds?.has(l.id) && el('p', { class: 'meta wanted-fit' }, '\u2713 ', translate('Fits your wanted ad')),
      mine && l.savedBy >= 1 && !closed && el('p', { class: 'meta' }, fill(l.savedBy === 1 ? 'Saved by {0} person' : 'Saved by {0} people', ltr(l.savedBy)))),
    state.me && !mine ? heartButton(l) : null);
  if (closed) card.classList.add('closed');
  // Saved items: say plainly when the listing is no longer open (in a trade, traded or taken down).
  if (opts?.savedTag && l.status !== 'open') card.querySelector('.card-body').append(el('p', { class: 'meta changed-tag' }, 'Changed since you saved'));
  if (held) {
    const show = el('button', { type: 'button', class: 'show-photo', 'aria-label': `${translate('Show photo')}: ${l.title}`, onclick: () => {
      picture.querySelector('.nophoto')?.replaceWith(art(l)); show.remove();
    } }, el('span', {}, 'Show photo'));
    card.append(show);
  }
  if (opts && opts.onUndo && !mine) card.append(notInterested(l, card, opts.onUndo));
  return card;
}
const RECENT_KEY = 'swapyard.recent';
function recentIds() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' || Number.isInteger(x)).slice(0, 6) : [];
  } catch { return []; }
}
function recordRecent(id) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentIds().filter((x) => String(x) !== String(id))].slice(0, 6))); } catch { /* storage unavailable */ }
}
const grid = (list, fallback, opts) => (list.length ? (() => { const fresh = freshIds(list); return el('div', { class: 'grid' }, list.map((l) => listingCard(l, { ...opts, fresh }))); })() : fallback);
const skeletons = () => el('div', { class: 'grid', 'aria-busy': 'true', 'aria-label': 'Loading listings' },
  Array.from({ length: 6 }, () => el('article', { class: 'listing skeleton', 'aria-hidden': true })));

/* ---------- home ---------- */

const SIZE_KEYS = ['length', 'width', 'thickness'];
const FIT_KEYS = ['min_length', 'min_width'];
const COMFORT_CHIPS = [['meeting_place', 'I do not like the meeting place'], ['messages', 'Their messages made me uneasy'], ['pressure', 'I felt pressured'], ['not_as_described', 'The item is not as described'], ['other', 'Something else']];
const NO_SHOW_NOTE = 'No-show reported. This trade was cancelled and held credits went back to their owners.';

// Industries and their items, loaded once.
let industries = null;
async function loadIndustries() {
  industries ??= await api('/industries').catch(() => []);
  return industries;
}

// One line: what the list is based on, and a way to change it.
function nearPrompt() {
  const again = () => textButton('Try again', async () => { await startLocation(); render(false); });
  if (state.where) {
    return el('p', { class: 'near-on' }, state.widened && state.radius === 'any' ? 'Nothing nearby yet, so these are listings from anywhere. ' : `Showing listings within ${radiusOptions().find(([v]) => v === state.radius)?.[1] ?? 'your area'} of you. `,
      textButton('Stop using my location', () => { stopLocation(); render(false); }));
  }
  if (state.blocked) {
    return el('p', { class: 'near-on' }, 'Location is blocked in your browser. Allow it in the site settings, then try again. ', again());
  }
  if (read('whereAsk') === 'no') {
    return el('p', { class: 'near-on' }, 'Showing listings from everywhere. ', textButton('Use my location', async () => { write('whereAsk', 'yes'); await startLocation(); render(false); }));
  }
  return el('p', { class: 'near-on' }, 'Waiting for your location permission.');
}

const RECENT_Q_KEY = 'swapyard.recentSearches';
function recentQueries() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_Q_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, 5) : [];
  } catch { return []; }
}
function saveRecentQuery(q) {
  if (!q) return;
  const next = [q, ...recentQueries().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 5);
  try { localStorage.setItem(RECENT_Q_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
}
function clearRecentQueries() {
  try { localStorage.removeItem(RECENT_Q_KEY); } catch { /* storage unavailable */ }
}

// Saved searches: up to 5 on this device only. "seen" is when the shopper last opened it, so new ones can be counted.
const SAVED_Q_KEY = 'swapyard.savedSearches';
const SAVED_MAX = 5;
function savedSearches() {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_Q_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && Number.isFinite(x.seen)).slice(0, SAVED_MAX) : [];
  } catch { return []; }
}
function writeSavedSearches(list) {
  try { localStorage.setItem(SAVED_Q_KEY, JSON.stringify(list.slice(0, SAVED_MAX))); return true; } catch { return false; }
}
const searchCore = (f) => ({ q: splitQ(f.q).include ? String(f.q).trim() : '', material: f.material || '', condition: f.condition || '' });
const sameSearch = (a, b) => ['q', 'material', 'condition'].every((k) => String(a[k] ?? '').toLowerCase() === String(b[k] ?? '').toLowerCase());
function newSince(search, listings) {
  const words = splitQ(search.q);
  const inc = words.include.toLowerCase().split(/\s+/).filter(Boolean);
  const exc = words.exclude.map((w) => w.replace(/^-+/, '').toLowerCase());
  return listings.filter((l) => {
    if (l.status !== 'open' || !(Number(l.created) > search.seen)) return false;
    if (search.material && l.material !== search.material) return false;
    if (search.condition && l.condition !== search.condition) return false;
    const text = `${l.title ?? ''} ${l.description ?? ''} ${l.material ?? ''}`.toLowerCase();
    return inc.every((w) => text.includes(w)) && !exc.some((w) => text.includes(w));
  }).length;
}

// 10 kg in pounds, the unit weights are stored in.
const EASY_CARRY_LB = 22.0462;

async function homePage() {
  const [stats, everything] = await Promise.all([api('/impact'), api('/listings')]);
  const open = everything.filter((l) => l.status === 'open');
  const results = el('div', { id: 'results' }, skeletons());
  const announce = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const chips = el('div', { class: 'active-filters' });
  let latest = 0;
  let freeOnly = false;
  let maxCredits = 0; // "Under N credits" chips; the server has no price filter, so it is applied here
  let photoOnly = false;
  let carryOnly = false;
  let walking = false;
  let todayOnly = false;
  let weekOnly = false;
  let hideHeld = false;
  let near5 = false; // 5 km (3 miles) from the shopper; only offered when the location is known
  // client-side condition chips: empty means any. Kept in the hash (#/?cond=new,good) so reload and Back restore them.
  const conds = new Set(new URLSearchParams(location.hash.split('?')[1] ?? '').get('cond')?.split(',').filter((c) => ['new', 'good', 'used'].includes(c)));
  const keepConds = () => {
    try { history.replaceState(history.state, '', conds.size ? `#/?cond=${[...conds].join(',')}` : '#/'); } catch { /* hash stays as it was */ }
  };

  let autoWidened = false;
  let load = async (showWait = true) => {
    const ticket = ++latest;
    drawChips();
    const asked = state.radius;
    const query = searchQuery({ ...state.filter, radius: state.where ? (walking ? walkKm() : state.radius) : '' });
    const slow = showWait && setTimeout(() => results.replaceChildren(skeletons()), 250);
    const show = async (...nodes) => {
      const update = () => results.replaceChildren(...nodes);
      if (!results.isConnected) return update();
      await swapList(update);
      playMotion($('foot'));
    };
    try {
      const found = await api(`/listings?${query}`);
      // Nothing open near this person (sample listings sit in one city): widen to anywhere once, and say so, instead of an empty page.
      // `asked` is the radius this request used; another load may already have widened state.radius, then just load again.
      if (ticket === latest && !found.length && state.where && asked !== 'any' && !walking && (!autoWidened || state.radius === 'any') && !Object.values(state.filter).some((v) => v != null && v !== '')) {
        autoWidened = true;
        state.widened = true;
        state.radius = 'any';
        const pick = document.querySelector('form.filters [name=radius]');
        if (pick) pick.value = 'any';
        const line = document.querySelector('.near-on');
        if (line?.firstChild?.nodeType === 3) line.firstChild.textContent = translate('Nothing nearby yet, so these are listings from anywhere.') + ' ';
        clearTimeout(slow);
        return load(showWait);
      }
      const gone = hiddenIds();
      const list = hidePending(found, hideHeld).filter((l) => (!freeOnly || l.credit_price === 0) && (!maxCredits || l.credit_price < maxCredits) && (!photoOnly || l.photo_count > 0 || l.photo) && (!carryOnly || (l.pounds > 0 && l.pounds <= EASY_CARRY_LB)) && (!todayOnly || Date.now() - Number(l.created) < 864e5) && (!weekOnly || Date.now() - Number(l.created) < 7 * 864e5) && (!near5 || (l.distance_km != null && l.distance_km <= NEAR_KM())) && (conds.size === 0 || conds.has(l.condition)) && !gone.has(String(l.id)));
      clearTimeout(slow);
      if (ticket !== latest) return;
      announce.textContent = translate(`${list.length} ${list.length === 1 ? 'result' : 'results'}`);
        await show(
        el('p', { class: 'meta count' }, `${list.length} ${list.length === 1 ? 'result' : 'results'}`, state.filter.q && [' ', el('span', {}, 'for'), ' ', typed(`"${state.filter.q}"`)]),
        grid(list, empty('Nothing matches that yet', 'No listing fits your search and filters right now.',
          el('div', { class: 'row' },
            state.where && state.radius !== 'any' && button('Show listings from anywhere', () => {
              state.radius = 'any';
              const pick = document.querySelector('form.filters [name=radius]');
              if (pick) pick.value = 'any';
              load();
            }, 'line'),
            linkButton('Post a wanted ad', '#/wanted', 'line'))), { onUndo: () => load(false) }));
    } catch (e) {
      clearTimeout(slow);
      if (ticket !== latest) return;
      toast(e.message, true);
      await show(empty('Could not load listings', e.message, button('Try again', () => load(), 'line')));
    }
  };

  const picks = state.me ? await api('/matches') : [];
  state.wantedFitIds = new Set(picks.filter((l) => !l.yours || l.needed).map((l) => l.id));
  const forYou = picks.length > 0 && el('section', { class: 'for-you' }, el('h2', {}, 'Matches for you'),
    el('div', { class: 'strip', 'data-lenis-prevent-horizontal': true }, picks.map((l) => el('a', { href: `#/item/${l.id}`, class: 'match' },
      el('span', { class: 'art' }, art(l)),
      el('b', {}, typed(l.title)),
      el('span', {}, l.yours ? fill('Wants your {0}', who(l.yours)) : 'Fits your wanted ad'),
      l.yours && l.needed && el('em', {}, 'And fits your wanted ad')))));

  const seen = recentIds().map((id) => open.find((l) => String(l.id) === String(id))).filter(Boolean);
  const recent = seen.length > 0 && el('section', { class: 'for-you recent' }, el('h2', {}, 'Recently viewed'),
    el('div', { class: 'strip', 'data-lenis-prevent-horizontal': true }, seen.map(listingCard)));

  const industryList = await loadIndustries();
  const byItem = new Map(industryList.flatMap((i) => i.items.map((x) => [x.id, x])));
  const pickRow = el('div', { class: 'industry-pick' });
  // Row one: industries. Row two appears once one is chosen: its 25 items.
  function drawIndustry() {
    const chosen = industryList.find((i) => i.id === state.filter.industry);
    const chip = (text, pressed, onclick) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(pressed), onclick }, text);
    pickRow.replaceChildren(
      el('h2', {}, 'Shop by industry'),
      el('div', { class: 'chips', role: 'group', 'aria-label': 'Industry' },
        chip('All industries', !chosen, () => { delete state.filter.industry; delete state.filter.item; drawIndustry(); drawChips(); load(); }),
        industryList.map((i) => chip(i.name, chosen?.id === i.id, () => {
          state.filter.industry = i.id; delete state.filter.item; drawIndustry(); drawChips(); load();
        }))),
      ...(chosen ? [el('div', { class: 'chips items', role: 'group', 'aria-label': 'Items' },
        chip(`All ${chosen.items.length} items`, !state.filter.item, () => { delete state.filter.item; drawIndustry(); drawChips(); load(); }),
        chosen.items.map((x) => chip(x.name, state.filter.item === x.id, () => {
          state.filter.item = state.filter.item === x.id ? undefined : x.id; drawIndustry(); drawChips(); load();
        })))] : []));
  }
  drawIndustry();

  const tiles = el('div', { class: 'cats', role: 'group', 'aria-label': 'Category' },
    [['', 'All'], ...materialOptions()].map(([value, text]) => el('button', {
      type: 'button', class: 'cat', 'data-fade': true, 'data-material': value,
      onclick: () => { state.filter.material = value; syncControls(); load(); },
    }, el('span', {}, text), el('small', { class: 'cat-count' }, String(value ? open.filter((l) => l.material === value).length : open.length)))));
  // A category with nothing open is greyed out and cannot be picked (unless it is already the chosen one).
  const dimEmpty = () => { for (const t of tiles.children) t.disabled = t.dataset.material !== '' && t.querySelector('.cat-count').textContent === '0' && state.filter.material !== t.dataset.material; };
  dimEmpty();
  // Edge fade: show a soft fade on whichever side still has hidden categories (works in LTR and RTL).
  const edgeFade = () => {
    const max = tiles.scrollWidth - tiles.clientWidth, x = Math.abs(tiles.scrollLeft);
    const rtl = getComputedStyle(tiles).direction === 'rtl';
    const startHidden = x > 4, endHidden = max - x > 4;
    tiles.style.setProperty('--fade-l', (rtl ? endHidden : startHidden) ? '32px' : '0px');
    tiles.style.setProperty('--fade-r', (rtl ? startHidden : endHidden) ? '32px' : '0px');
  };
  tiles.addEventListener('scroll', edgeFade, { passive: true });
  window.addEventListener('resize', edgeFade);
  requestAnimationFrame(edgeFade); setTimeout(edgeFade, 400);

  const f = state.filter;
  const condition = select('Condition', 'condition', [['', 'Any'], ['new', 'New'], ['good', 'Good'], ['used', 'Used']], f.condition);
  const sort = select('Sort by', 'sort', [['', 'Newest'], ['credits', 'Fewest credits'], ...(state.where ? [['near', 'Nearest']] : [])], f.sort);
  if (state.where) state.radius = snapRadius(state.radius);
  const radius = state.where ? select('Distance', 'radius', radiusOptions(), state.radius) : null;
  // One-tap pickup range. Shares state.radius with the Distance select above.
  const quickRange = state.where && el('div', { class: 'quick-sort quick-range', role: 'group', 'aria-label': 'Distance' },
    radiusOptions().slice(0, 4).map(([value, text]) => el('button', {
      type: 'button', class: 'sort-btn', dir: 'ltr', 'data-radius': value, 'aria-pressed': String(state.radius === value),
      onclick: () => { state.radius = value; syncControls(); load(); },
    }, text)));
  const quickSort = el('div', { class: 'quick-sort', role: 'group', 'aria-label': 'Sort by' },
    [['', 'Newest'], ['credits', 'Fewest credits'], ...(state.where ? [['near', 'Nearest']] : [])].map(([value, text]) => el('button', {
      type: 'button', class: 'sort-btn', 'data-sort': value,
      onclick: () => { state.filter.sort = value; syncControls(); drawChips(); load(); announce(translate('Sorted by {0}').replace('{0}', translate(text))); },
    }, text)));
  const freeChip = el('button', {
    type: 'button', class: 'sort-btn free-chip', 'aria-pressed': 'false',
    onclick: () => { freeOnly = !freeOnly; freeChip.setAttribute('aria-pressed', String(freeOnly)); drawChips(); load(); },
  }, 'Free to take');
  const photoChip = el('button', {
    type: 'button', class: 'sort-btn photo-chip', 'aria-pressed': 'false',
    onclick: () => { photoOnly = !photoOnly; syncControls(); drawChips(); load(); },
  }, 'Has photo');
  const carryChip = el('button', {
    type: 'button', class: 'sort-btn carry-chip', 'aria-pressed': 'false',
    onclick: () => { carryOnly = !carryOnly; syncControls(); drawChips(); load(); },
  }, 'Easy to carry');
  const walkChip = el('button', {
    type: 'button', class: 'sort-btn walk-chip', 'aria-pressed': 'false',
    onclick: () => { walking = !walking; syncControls(); drawChips(); load(); },
  }, translate('Within walking distance') + (units() === 'metric' ? ' (2 km)' : ' (1 mi)'));
  const todayChip = el('button', {
    type: 'button', class: 'sort-btn today-chip', 'aria-pressed': 'false',
    onclick: () => { todayOnly = !todayOnly; syncControls(); drawChips(); load(false); },
  }, 'Posted today');
  const weekChip = el('button', {
    type: 'button', class: 'sort-btn week-chip', 'aria-pressed': 'false',
    onclick: () => { weekOnly = !weekOnly; syncControls(); drawChips(); load(false); },
  }, 'New this week');
  const heldChip = el('button', {
    type: 'button', class: 'sort-btn held-chip', 'aria-pressed': 'false',
    onclick: () => { hideHeld = !hideHeld; syncControls(); drawChips(); load(false); },
  }, 'Hide pending pickup');
  // Signed-in only: the server hides listings the viewer already has a live offer on.
  const offeredChip = state.me && el('button', {
    type: 'button', class: 'sort-btn offered-chip', 'aria-pressed': 'false',
    onclick: () => { if (state.filter.hide_offered) delete state.filter.hide_offered; else state.filter.hide_offered = '1'; syncControls(); drawChips(); load(); },
  }, 'Hide listings I already offered on');
  const nearChip = el('button', {
    type: 'button', class: 'sort-btn near-chip', 'aria-pressed': 'false', dir: 'auto',
    onclick: () => { near5 = !near5; syncControls(); drawChips(); load(false); },
  }, translate('Within {0}').replace('{0}', units() === 'metric' ? '5 km' : '3 mi'));
  const condChips = [['new', 'New'], ['good', 'Good'], ['used', 'Used']].map(([value, text]) => el('button', {
    type: 'button', class: 'sort-btn cond-chip', 'data-cond': value, 'aria-pressed': 'false',
    onclick: () => { conds.has(value) ? conds.delete(value) : conds.add(value); keepConds(); syncControls(); load(false); },
  }, text));
  const underChips = [5, 10].map((n) => el('button', {
    type: 'button', class: 'sort-btn under-chip', 'data-under': n, 'aria-pressed': 'false',
    onclick: () => { maxCredits = maxCredits === n ? 0 : n; syncControls(); drawChips(); load(); },
  }, translate('Under {0} credits').replace('{0}', n)));
  // Signed-in only: a shortcut to the saved items on My listings (same route and scroll as the header link).
  const savedChip = state.me && el('a', { href: '#/mine', class: 'sort-btn saved-chip-link', onclick: () => { state.toSaved = true; state.onSaved = true; if (location.hash === '#/mine') document.getElementById('saved-items')?.scrollIntoView({ block: 'start' }); } }, translate('Saved'));
  if (savedChip) savedIds().then((ids) => { if (ids?.size) savedChip.replaceChildren(translate('Saved'), ' ', ltr(`(${ids.size})`)); });
  quickSort.append(...(savedChip ? [savedChip] : []), freeChip, ...underChips, photoChip, carryChip, todayChip, weekChip, heldChip, ...(offeredChip ? [offeredChip] : []), ...(state.where ? [nearChip] : []), ...condChips, ...(state.where ? [walkChip] : []));
  const sizeFields = [
    field(lbl('Length (in)'), 'length', { type: 'number', step: 'any', min: 0.1, inputmode: 'decimal', value: f.length }),
    field(lbl('Width (in)'), 'width', { type: 'number', step: 'any', min: 0.1, inputmode: 'decimal', value: f.width }),
    field(lbl('Thickness (in)'), 'thickness', { type: 'number', step: 'any', min: 0.01, inputmode: 'decimal', value: f.thickness }),
  ];
  // Works without a category: only listings at least this big, whatever they are made of.
  const fitFields = [
    field(lbl('At least this long (in)'), 'min_length', { type: 'number', step: 'any', min: 0.1, value: f.min_length }),
    field(lbl('At least this wide (in)'), 'min_width', { type: 'number', step: 'any', min: 0.1, value: f.min_width }),
  ];
  const sizeHint = el('p', { class: 'meta' }, 'Pick a category to filter by size.');
  const sizeBox = el('div', { class: 'size-fields fields wide' });
  const filters = form('filters', () => {}, condition, sort, radius, el('h3', {}, 'Fits my size'), sizeBox, el('div', { class: 'size-fields fields wide' }, ...fitFields),
    textButton('Clear all', () => { state.filter = {}; freeOnly = false; maxCredits = 0; photoOnly = false; carryOnly = false; walking = false; todayOnly = false; weekOnly = false; hideHeld = false; near5 = false; conds.clear(); keepConds(); syncControls(); drawIndustry(); load(); }));
  let timer;
  filters.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const data = Object.fromEntries(new FormData(filters));
      if (data.radius) { state.radius = data.radius; delete data.radius; }
      Object.assign(state.filter, data);
      if (quickRange) for (const b of quickRange.children) b.setAttribute('aria-pressed', String(state.radius === b.dataset.radius));
      load();
    }, 250);
  });

  // Brings every control in line with state.filter after a category, chip or "Clear all" change.
  function syncControls() {
    clearTimeout(timer);
    if (!state.filter.material) for (const k of SIZE_KEYS) delete state.filter[k];
    for (const [i, k] of SIZE_KEYS.entries()) sizeFields[i].querySelector('input').value = state.filter[k] ?? '';
    for (const [i, k] of FIT_KEYS.entries()) fitFields[i].querySelector('input').value = state.filter[k] ?? '';
    condition.querySelector('select').value = state.filter.condition ?? '';
    sort.querySelector('select').value = state.filter.sort ?? '';
    freeChip.setAttribute('aria-pressed', String(freeOnly));
    for (const b of underChips) b.setAttribute('aria-pressed', String(maxCredits === Number(b.dataset.under)));
    photoChip.setAttribute('aria-pressed', String(photoOnly));
    carryChip.setAttribute('aria-pressed', String(carryOnly));
    walkChip.setAttribute('aria-pressed', String(walking));
    todayChip.setAttribute('aria-pressed', String(todayOnly));
    weekChip.setAttribute('aria-pressed', String(weekOnly));
    heldChip.setAttribute('aria-pressed', String(hideHeld));
    offeredChip?.setAttribute('aria-pressed', String(Boolean(state.filter.hide_offered)));
    nearChip.setAttribute('aria-pressed', String(near5));
    for (const b of condChips) b.setAttribute('aria-pressed', String(conds.has(b.dataset.cond)));
    for (const b of quickSort.children) if (b.dataset.sort !== undefined) b.setAttribute('aria-pressed', String((state.filter.sort ?? '') === b.dataset.sort));
    if (radius) radius.querySelector('select').value = state.radius;
    if (quickRange) for (const b of quickRange.children) b.setAttribute('aria-pressed', String(state.radius === b.dataset.radius));
    sizeBox.replaceChildren(...(state.filter.material ? sizeFields : [sizeHint]));
    sizeHint.hidden = [...FIT_KEYS, ...SIZE_KEYS].some((k) => state.filter[k]);
    for (const t of tiles.children) t.setAttribute('aria-pressed', String((state.filter.material ?? '') === t.dataset.material));
    dimEmpty();
    const search = $('head').querySelector('.search input');
    if (search) search.value = state.filter.q ?? '';
  }

  function drawChips() {
    const x = state.filter;
    sizeHint.hidden = [...FIT_KEYS, ...SIZE_KEYS].some((k) => x[k]);
    const dim = (word, v) => v && [word, ` ${v} ${lengthUnit()}`];
    const names = {
      q: splitQ(x.q).include && [typed(`"${splitQ(x.q).include}"`)], industry: x.industry && [industryList.find((i) => i.id === x.industry)?.name ?? ''], item: x.item && [byItem.get(x.item)?.name ?? ''], material: x.material && [cap(x.material)], condition: x.condition && [cap(x.condition)],
      sort: x.sort && ['Fewest credits first'], length: dim('Length', x.length), width: dim('Width', x.width), thickness: dim('Thickness', x.thickness),
      min_length: !(x.min_length && x.min_width) && dim('Min length', x.min_length), min_width: !(x.min_length && x.min_width) && dim('Min width', x.min_width),
      fit: x.min_length && x.min_width && fill('Fits {0} or larger', typed(`${x.min_length} x ${x.min_width} ${lengthUnit()}`)),
    };
    const plain = (parts) => parts.map((p) => (typeof p === 'string' ? translate(p) : p.textContent)).join('');
    const active = Object.entries(names).filter(([, parts]) => parts);
    const without = splitQ(x.q).exclude.map((w) => {
      const parts = fill('Without {0}', typed(w.replace(/^-+/, '')));
      return el('button', {
        type: 'button', class: 'chip', 'aria-label': `${translate('Remove filter')} ${plain(parts)}`,
        onclick: () => { state.filter.q = String(state.filter.q).split(/\s+/).filter((t) => t !== w).join(' '); syncControls(); drawChips(); load(); },
      }, el('span', {}, parts), el('span', { 'aria-hidden': true }, '\u00d7'));
    });
    const clearAll = (active.length > 0 || without.length > 0 || freeOnly || maxCredits || photoOnly || carryOnly || walking || todayOnly || weekOnly || hideHeld || near5) && el('button', {
      type: 'button', class: 'chip clear-all',
      onclick: () => { state.filter = {}; freeOnly = false; maxCredits = 0; photoOnly = false; carryOnly = false; walking = false; todayOnly = false; weekOnly = false; hideHeld = false; near5 = false; conds.clear(); syncControls(); drawIndustry(); load(); },
    }, 'Clear all filters');
    if (typeof drawSaved === 'function') queueMicrotask(drawSaved);
    chips.replaceChildren(...without, ...active.map(([key, parts]) => el('button', {
      type: 'button', class: 'chip', 'aria-label': `${translate('Remove filter')} ${plain(parts)}`,
      onclick: () => { delete state.filter[key]; if (key === 'fit') for (const k of FIT_KEYS) delete state.filter[k]; if (key === 'industry') delete state.filter.item; syncControls(); drawIndustry(); load(); },
    }, parts, el('span', { 'aria-hidden': true }, ' \u00d7'))), ...(clearAll ? [clearAll] : []));
  }

  // Last 5 searches on this device, one tap to repeat.
  const recentBox = el('div', { class: 'recent-searches' });
  function drawRecentSearches() {
    const qs = recentQueries();
    recentBox.hidden = qs.length === 0;
    recentBox.replaceChildren(...(qs.length === 0 ? [] : [
      el('h3', {}, 'Recent searches'),
      el('div', { class: 'chips' }, qs.map((q) => el('button', { type: 'button', class: 'chip', onclick: () => {
        state.filter.q = q; saveRecentQuery(q); syncControls(); drawChips(); drawRecentSearches(); load().then(() => $('browse')?.scrollIntoView());
      } }, typed(q)))),
      textButton('Clear recent searches', () => { clearRecentQueries(); drawRecentSearches(); })]));
  }
  drawRecentSearches();

  // Saved searches (this device only): one tap to repeat, with how many matching listings are newer than the last look.
  const savedBox = el('div', { class: 'recent-searches saved-searches' });
  function drawSaved() {
    const list = savedSearches();
    const now = searchCore(state.filter);
    const canSave = (now.q || now.material || now.condition) && list.length < SAVED_MAX && !list.some((x) => sameSearch(x, now));
    savedBox.hidden = list.length === 0 && !canSave;
    const label = (x) => [x.q && typed(`"${x.q}"`), x.material && cap(x.material), x.condition && cap(x.condition)].filter(Boolean).flatMap((p, i) => (i ? [' · ', p] : [p]));
    savedBox.replaceChildren(...(savedBox.hidden ? [] : [
      el('h3', {}, 'Saved searches'),
      el('div', { class: 'chips saved-scroll', 'data-lenis-prevent-horizontal': true },
        list.map((x, i) => {
          const n = newSince(x, open);
          return el('span', { class: 'saved-chip' },
            el('button', { type: 'button', class: 'chip', onclick: () => {
              state.filter = { ...state.filter, q: x.q || undefined, material: x.material || undefined, condition: x.condition || undefined };
              const all = savedSearches(); if (all[i]) { all[i].seen = Date.now(); writeSavedSearches(all); }
              syncControls(); drawChips(); load().then(() => $('browse')?.scrollIntoView());
            } }, ...label(x), n > 0 && [' ', el('b', { class: 'new-count' }, fill('{0} new since you looked', String(n)))]),
            el('button', { type: 'button', class: 'chip', 'aria-label': translate('Remove saved search'), onclick: () => {
              writeSavedSearches(savedSearches().filter((_, j) => j !== i)); drawSaved();
            } }, el('span', { 'aria-hidden': true }, '\u00d7')));
        }),
        canSave && el('button', { type: 'button', class: 'chip save-search', onclick: () => {
          if (writeSavedSearches([...savedSearches(), { ...now, seen: Date.now() }])) announce(translate('Search saved'));
          drawSaved();
        } }, 'Save this search')),
      ...(list.some((x) => newSince(x, open) > 0) ? [textButton('Mark all seen', () => {
        writeSavedSearches(savedSearches().map((x) => ({ ...x, seen: Date.now() }))); drawSaved();
      })] : [])]));
  }
  drawSaved();

  // Listings hidden with "Not interested", with a way to bring each back.
  const hiddenBox = el('details', { class: 'hidden-items' });
  function drawHiddenItems() {
    const ids = [...hiddenIds()];
    const rows = ids.map((id) => everything.find((l) => String(l.id) === id)).filter(Boolean);
    hiddenBox.hidden = rows.length === 0;
    hiddenBox.replaceChildren(el('summary', {}, `${translate('Hidden items')} (${rows.length})`),
      el('p', { class: 'meta' }, 'Listings you marked Not interested. Only on this device.'),
      el('ul', {}, rows.map((l) => el('li', {}, el('a', { href: `#/item/${l.id}` }, typed(l.title)),
        textButton('Show again', () => { setHidden(l.id, false); drawHiddenItems(); load(false); })))));
  }
  drawHiddenItems();
  const baseLoad = load;
  load = async (...a) => { const r = await baseLoad(...a); drawHiddenItems(); return r; };

  const panel = el('details', { class: 'filter-panel', open: state.filtersOpen ?? matchMedia('(min-width: 801px)').matches },
    el('summary', {}, 'Filters'), filters);
  panel.addEventListener('toggle', () => { state.filtersOpen = panel.open; });

  syncControls();
  state.search = () => { if (!results.isConnected) return false; drawChips(); drawRecentSearches(); load().then(() => $('browse')?.scrollIntoView()); return true; };
  // Wait briefly so a fast connection swaps in real cards; a slow one shows placeholders.
  await Promise.race([load(false), new Promise((r) => setTimeout(r, 400))]);

  const side = (l, text) => {
    const picture = el('div', { class: 'art' }, art(l));
    return el('a', { href: `#/item/${l.id}`, class: 'deal-card', onclick: () => { state.clicked = picture; } }, picture, el('small', {}, text), el('b', {}, typed(l.title)));
  };
  const first = open[0];
  const second = first && open.find((l) => l.id !== first.id && (l.owner_id !== first.owner_id || l.material !== first.material));
  return [
    el('section', { class: 'banner' },
      el('div', {},
        el('h1', { 'data-rise': true }, 'Swap it, don\u2019t shop it'),
        el('p', { class: 'lede', 'data-fade': true }, 'Trade leftover materials for the ones you need. No buying, no selling, no cash.'),
        el('div', { class: 'row', 'data-fade': true }, linkButton('List an item', '#/sell', 'hot'), linkButton('Build a project', '#/project', 'line')),
        el('p', { class: 'meta', 'data-fade': true }, el('b', { 'data-count': stats.open }, String(stats.open)), ' items open to trade right now', stats.trades > 0 && [' \u00b7 ', el('b', { 'data-count': stats.trades }, String(stats.trades)), ' completed trades', stats.sample > 0 && ' (includes sample data)'])),
      second && el('div', { class: 'deal', 'data-fade': true }, side(first, 'You give'), el('span', { class: 'swap-mark', 'aria-hidden': true }, swapIcon()), side(second, 'You get'))),
    forYou,
    recent,
    pickRow,
    tiles,
    nearPrompt(),
    el('div', { class: 'browse', id: 'browse' }, panel, el('div', {}, el('h2', { 'data-rise': true }, 'Fresh listings'), savedBox, recentBox, saverToggle(() => load(false)), quickSort, quickRange, chips, announce, results, hiddenBox)),
  ];
}

/* ---------- trade builder: used for new offers and counters ---------- */

function picker(legend, items, name, chosen, noneLabel) {
  const option = (value, node, extra) => el('label', { class: 'pick' },
    el('input', { type: 'radio', name, value, checked: String(chosen ?? '') === String(value) }), el('span', { class: 'pick-body' }, node, extra));
  return el('fieldset', { class: 'picks' }, el('legend', {}, legend),
    option('', el('span', { class: 'pick-art none' }), el('span', {}, noneLabel)),
    items.map((l) => option(l.id, el('span', { class: 'pick-art' }, art(l)),
      el('span', {}, el('b', {}, typed(l.title)), el('small', {}, ltr(size(l))), l.match && el('em', {}, 'Matches what they want')))));
}

// Credits as a direction plus a positive number. The API takes one signed number: positive means "I add".
function creditChoice(value = 0) {
  const mode = value > 0 ? 'add' : value < 0 ? 'ask' : 'none';
  const amount = field('How many credits', 'creditAmount', { type: 'number', min: 1, max: 20, step: 1, inputmode: 'numeric', value: Math.abs(value) || 1 });
  const input = amount.querySelector('input');
  const node = el('div', { class: 'credit-choice fields' },
    choices('Credits', 'creditMode', [['none', 'None'], ['add', 'I add'], ['ask', 'I ask for']], mode),
    amount);
  const set = (m) => { input.disabled = m === 'none'; input.required = m !== 'none'; };
  node.addEventListener('change', (e) => { if (e.target.name === 'creditMode') set(e.target.value); });
  set(mode);
  return node;
}
const creditsFrom = (d) => (d.creditMode === 'add' ? 1 : d.creditMode === 'ask' ? -1 : 0) * Number(d.creditAmount || 0);

// One plain sentence saying what the form will send, kept up to date as choices change.
function liveSummary(node, read, label) {
  const line = el('p', { class: 'offer-summary', 'aria-live': 'polite' });
  const draw = () => {
    const d = Object.fromEntries(new FormData(node));
    const { give, get, credits } = read(d);
    // The inner words are translated here; the whole sentence is then fitted to one translated pattern.
    const part = (title, n) => [title, n > 0 && translate(creditsText(n))].filter(Boolean).join(` ${translate('plus')} `) || translate('nothing');
    line.textContent = `You give ${part(give, credits)} and get ${part(get, -credits)}. Meet at: ${translate(state.spots[d.spot] ?? '')}.`;
  };
  node.querySelector('[type=submit]').before(...(label ? [el('p', { class: 'meta' }, label)] : []), line);
  node.addEventListener('input', draw);
  node.addEventListener('change', draw);
  draw();
  return node;
}
// Side-by-side card: what you give and what you get, with photo, size, condition and credits. Credits only, never money.
function offerCompare(node, mine, available) {
  const side = (label) => {
    const frame = el('span', { class: 'pick-art' });
    const body = el('div', { class: 'compare-text' });
    return { box: el('section', { class: 'compare-side', 'aria-label': label }, el('h3', {}, label), frame, body), frame, body };
  };
  const give = side('Your offer'), get = side('Their item');
  const fill = (s, l, extra) => {
    s.frame.replaceChildren(...(l ? [art(l)] : []));
    s.frame.classList.toggle('none', !l);
    s.body.replaceChildren(...(l
      ? [el('b', {}, typed(l.title)), el('small', {}, ltr(size(l)), ' \u00b7 ', cap(l.condition)), Number(l.credit_price) > 0 && el('small', {}, `Listed at ${creditsText(Number(l.credit_price))}`)]
      : [el('b', {}, 'No item')]).concat(extra ? [el('em', {}, extra)] : []).filter(Boolean));
  };
  const card = el('div', { class: 'offer-compare', role: 'group', 'aria-live': 'polite' }, give.box, get.box);
  const draw = () => {
    const d = Object.fromEntries(new FormData(node));
    const c = creditsFrom(d);
    const plus = (n) => `${translate('plus')} ${translate(creditsText(n))}`;
    fill(give, mine.find((l) => String(l.id) === String(d.give)), c > 0 && plus(c));
    fill(get, available.find((l) => String(l.id) === String(d.want)), c < 0 && plus(-c));
  };
  node.addEventListener('input', draw);
  node.addEventListener('change', draw);
  draw();
  return card;
}
const titleOf = (list, id) => list.find((l) => String(l.id) === String(id))?.title;

/* ---------- item page ---------- */

// Short list of what to bring to the handoff, from the item's category, size and weight.
function bringSection(item) {
  const list = bringList(item);
  return list.length > 0 && el('section', { class: 'bring' }, el('h2', {}, 'Bring to the handoff'), el('ul', {}, list.map((t) => el('li', {}, t))));
}

async function itemPage(id) {
  const data = await api(`/listings/${id}`).catch((e) => { if (e.status === 404) return { closed: true, similar: [] }; throw e; });
  if (data.closed) return [heading('No longer available'),
    data.tradedAt && el('p', { class: 'meta' }, el('strong', {}, fill('Traded on {0}', day(data.tradedAt))), ' ', textButton('See similar', () => { state.filter = data.material ? { material: data.material } : {}; location.hash = '#/'; })),
    empty('This listing has closed', 'It was traded or taken down. Here are similar open ones, or ask for what you need.', linkButton('Post a wanted ad', '#/wanted', 'main')),
    data.similar.length > 0 && el('section', {}, el('h2', { 'data-rise': true }, 'Similar open listings'), grid(data.similar)),
    linkButton('Browse', '#/', 'line')];
  const { item, similar, tradedRange, savedBy, ownerSwaps, ownerNew, ownerSince, ownerRating, ownerVerified, ownerFacts, ownerUsualDays, offersWaiting } = data;
  recordRecent(item.id);
  const mine = state.me && item.owner_id === state.me.id;
  let isSaved = state.me && !mine ? (await api('/saved').catch(() => [])).some((l) => l.id === item.id) : false;
  const saveBtn = textButton('', async () => {
    try {
      await api(`/listings/${item.id}/save`, { saved: !isSaved });
      isSaved = !isSaved;
      (await savedIds())?.[isSaved ? 'add' : 'delete'](item.id);
      paintSave();
      paintSavedCount();
      announce(translate(isSaved ? 'Saved' : 'Removed from saved'));
    } catch (e) { toast(e.message, true); }
  });
  const paintSave = () => { saveBtn.textContent = translate(isSaved ? 'Saved' : 'Save'); saveBtn.setAttribute('aria-pressed', String(isSaved)); };
  paintSave();
  const picture = el('div', { class: 'art big' }, art(item));
  const all = item.photos.length ? item.photos : (item.photo ? [item.photo] : []);
  let shown = 0;
  // Tap or press Enter on the big photo to see it full screen. Arrows and Escape work too.
  const viewer = () => {
    let at = shown, swiped = false;
    const img = el('img', { alt: item.title });
    const count = el('p', { class: 'viewer-count', 'aria-live': 'polite' });
    const draw = () => {
      img.src = all[at]; prev.hidden = next.hidden = all.length < 2;
      count.hidden = all.length < 2;
      count.textContent = translate('Photo {0} of {1}').replace('{0}', at + 1).replace('{1}', all.length);
    };
    const isRtl = () => document.dir === 'rtl' || getComputedStyle(dialog).direction === 'rtl';
    const move = (d) => {
      at = (at + d + all.length) % all.length; draw();
      // Slide in from the side the next photo "lives" on; the CSS turns this off for reduced motion.
      img.style.setProperty('--slide-from', `${d * (isRtl() ? -1 : 1) * 40}px`);
      img.classList.remove('slide'); void img.offsetWidth; img.classList.add('slide');
    };
    const prev = el('button', { type: 'button', class: 'viewer-nav prev', 'aria-label': translate('Previous photo'), onclick: () => move(-1) }, '\u2039');
    const next = el('button', { type: 'button', class: 'viewer-nav next', 'aria-label': translate('Next photo'), onclick: () => move(1) }, '\u203A');
    const dialog = el('dialog', { class: 'viewer', 'aria-label': translate('Photo viewer') },
      el('button', { type: 'button', class: 'viewer-close', 'aria-label': translate('Close'), onclick: () => dialog.close() }, '\u00D7'),
      prev, img, next, count);
    dialog.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d && all.length > 1) move(isRtl() ? -d : d); });
    // Swipe: finger moving left shows the next photo (right in RTL).
    let start = null;
    dialog.addEventListener('pointerdown', (e) => { start = e.isPrimary && !e.target.closest('button') ? { x: e.clientX, y: e.clientY } : null; });
    dialog.addEventListener('pointercancel', () => { start = null; });
    dialog.addEventListener('pointerup', (e) => {
      if (!start || all.length < 2) { start = null; return; }
      const dx = e.clientX - start.x, dy = e.clientY - start.y; start = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      e.preventDefault();
      swiped = true; setTimeout(() => { swiped = false; }, 0);
      move((dx < 0 ? 1 : -1) * (isRtl() ? -1 : 1));
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog && !swiped) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); picture.focus(); });
    document.body.append(dialog);
    draw();
    dialog.showModal();
  };
  if (all.length) {
    picture.tabIndex = 0;
    picture.setAttribute('role', 'button');
    picture.setAttribute('aria-label', translate('Open photo full screen'));
    picture.classList.add('zoomable');
    picture.addEventListener('click', viewer);
    picture.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); viewer(); } });
  }
  const gallery = item.photos.length > 1 && el('div', { class: 'gallery' }, item.photos.map((src, i) => el('button', {
    type: 'button', 'aria-label': translate(`Show photo ${i + 1}`), 'aria-pressed': String(i === 0),
    onclick: (e) => {
      shown = i;
      picture.replaceChildren(art({ ...item, photo: src }));
      for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    },
    // Left and right arrows move between photos.
    onkeydown: (e) => {
      const dir = getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1;
      const step = ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] || 0) * dir;
      const next = step && e.currentTarget.parentNode.children[i + step];
      if (next) { e.preventDefault(); next.focus(); next.click(); }
    },
  }, el('img', { src, alt: '' }))));
  // Swipe the big photo: finger moving left shows the next photo (right in RTL). Vertical scrolling is untouched.
  if (gallery && item.photos.length > 1) {
    let from = null, swipedAt = 0;
    picture.addEventListener('pointerdown', (e) => { from = e.isPrimary && e.pointerType !== 'mouse' ? { x: e.clientX, y: e.clientY } : null; });
    picture.addEventListener('pointercancel', () => { from = null; });
    picture.addEventListener('pointerup', (e) => {
      if (!from) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y; from = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const rtl = getComputedStyle(picture).direction === 'rtl';
      const i = shown + (dx < 0 ? 1 : -1) * (rtl ? -1 : 1);
      if (i < 0 || i >= item.photos.length) return;
      swipedAt = Date.now();
      gallery.children[i].click();
    });
    picture.addEventListener('click', (e) => { if (Date.now() - swipedAt < 400) e.stopImmediatePropagation(); }, true);
  }
  const spec = (k, v) => [el('dt', {}, k), el('dd', {}, v)];
  // Other open listings from the same trader (signed-in viewers only; hidden when there are none).
  const fromTrader = state.me && !mine && item.owner_id
    ? (await api(`/users/${item.owner_id}/profile`).catch(() => ({ listings: [] }))).listings.filter((l) => l.id !== item.id).slice(0, 6)
    : [];

  // Which of my wanted ads this listing fits (signed-in viewers, not the owner).
  const wantedFit = state.me && !mine && item.status === 'open'
    ? (await api('/needs').catch(() => [])).find((n) => n.user_id === state.me.id && !n.expired && n.matches.some((m) => m.id === item.id))
    : null;

  let options;
  if (!state.me) {
    options = [el('p', {}, 'Sign in to offer a trade.'), linkButton('Sign in or join', '#/signin', 'main')];
  } else if (mine) {
    options = [el('p', {}, 'This is your listing.'), linkButton('See your offers', '#/trades', 'ink'),
      button('Sell another like this', () => {
        // Hand the sell form the category, size and pickup notes only: no photos, title or price.
        try {
          const pre = { material: item.material, length: inchesForField(item.length) };
          if (item.kind) pre.kind = item.kind;
          if (item.width) pre.width = inchesForField(item.width);
          if (item.thickness) pre.thickness = inchesForField(item.thickness);
          PICKUP_TICKS.forEach(([k], i) => { if (item.pickup & (1 << i)) pre[`pickup_${k}`] = '1'; });
          sessionStorage.setItem(PREFILL_KEY, JSON.stringify(pre));
        } catch { /* storage blocked: the form just opens empty */ }
        location.hash = '#/sell';
      }, 'line'),
      item.status === 'open' && el('form', { class: 'price-edit', onsubmit: (e) => { e.preventDefault(); run(() => api(`/listings/${item.id}/price`, { creditPrice: Number(e.target.elements.creditPrice.value) }), 'Price updated.'); } },
        field('New credit price (1 to 20)', 'creditPrice', { type: 'number', min: 1, max: 20, step: 1, value: item.credit_price, required: true }),
        submit('Change price', 'line')),
      item.status === 'open' && button(item.hold ? 'Reopen listing' : 'Mark as pending pickup', () => run(() => api(`/listings/${item.id}/hold`, { hold: !item.hold }), item.hold ? 'Listing reopened.' : 'Marked as pending pickup.'), 'line'),
      item.status === 'open' && button('Take listing down', () => run(() => api(`/listings/${item.id}/remove`, {}), 'Listing removed.', '#/mine'), 'line')];
  } else if (item.status !== 'open') {
    options = [el('p', { class: 'note' }, item.reserved ? 'Reserved: an offer on this item was accepted.' : 'This item is locked in another trade right now.')];
  } else if (item.hold) {
    options = [el('p', { class: 'note' }, 'Pending pickup: the owner has paused new offers on this item for now.')];
  } else {
    const own = (await api(`/users/${state.me.id}/listings`)).filter((l) => l.status === 'open')
      .map((l) => ({ ...l, match: l.material === item.wants_material }))
      .sort((a, b) => b.match - a.match);
    const first = own.find((l) => l.match);
    // An offer of mine that is still waiting on this listing: show a chip and block a second one.
    const sentAlready = (await api('/trades').catch(() => []))
      .some((t) => t.status === 'pending' && t.proposer_id === state.me.id && t.want_listing === item.id);
    const send = (give, credits, spot) => run(
      () => { rememberSpot(spot); return api('/trades', { recipientId: item.owner_id, wantListing: item.id, giveListing: give, credits, spot }); },
      'Offer sent. Nothing locks until they accept.', '#/trades');
    // "Make the same offer again" from the offers page leaves its choices here once. Only used for this listing.
    let again = null;
    try { const raw = JSON.parse(sessionStorage.getItem(AGAIN_KEY) ?? 'null'); sessionStorage.removeItem(AGAIN_KEY); if (raw && raw.want === item.id) again = raw; } catch { /* storage blocked: the form opens as usual */ }
    if (again && again.give && !own.some((l) => l.id === again.give)) again.give = null;
    const offer = form('offer', (d) => send(d.give, creditsFrom(d), d.spot),
      picker('Offer one of your items', own, 'give', again ? again.give : first?.id, 'No item, credits only'),
      !own.length && el('p', { class: 'meta' }, 'You have nothing listed yet. ', el('a', { href: '#/sell' }, 'List an item to trade it.')),
      el('details', { open: !!(again && again.credits) }, el('summary', {}, 'Add or ask for credits'), creditChoice(again ? again.credits : 0)),
      again && again.spot in state.spots ? spotPicker(again.spot) : rememberedSpot(),
      el('p', { class: 'meta' }, 'Handover at a public spot only.'),
      submit('Offer this trade', 'main'));
    if (sentAlready) offer.querySelector('[type=submit]').disabled = true;
    options = [
      sentAlready && el('p', { class: 'offer-chip' }, el('span', { class: 'chip', role: 'status' }, 'Offer sent'), ' ', el('a', { href: '#/trades' }, 'See your offers')),
      liveSummary(offer, (d) => ({ give: titleOf(own, d.give), get: item.title, credits: creditsFrom(d) })),
      el('div', { class: 'alt-way' },
        el('p', {}, 'No item to swap? ', `You have ${state.me.credits} credits.`),
        state.me.credits < item.credit_price && textButton('Buy credits', () => { location.hash = '#/wallet'; }),
        button(`Use ${item.credit_price} credits instead`, (e) => {
          const spot = e.target.closest('.options').querySelector('[name=spot]').value;
          send('', item.credit_price, spot);
        }, 'line', { disabled: sentAlready })),
    ];
  }

  // "Still available?" re-reads the listing, so no message is sent and chat stays closed until a trade is accepted.
  const stillNote = el('p', { class: 'meta', role: 'status' });
  const stillBtn = state.me && !mine && item.status === 'open' && button('Still available?', async () => {
    try {
      const fresh = (await api(`/listings/${item.id}`)).item;
      stillNote.textContent = translate(fresh.status === 'open' ? 'Yes, still available. You can offer a trade below.' : 'Not available any more.');
    } catch (e) { toast(e.message, true); }
  }, 'line');
  const howOffers = !mine && el('div', { class: 'swap-only' },
    el('span', { class: 'swap-badge' }, 'Swap only - no money'),
    el('details', {}, el('summary', {}, 'How offers work'),
      el('ul', {}, el('li', {}, 'Credits can only go with an item.'), el('li', {}, 'Both sides accept and confirm before anything is final.'), el('li', {}, 'Meet in a public place.'))));
  const optionsBox = el('div', { class: 'options', tabindex: '-1', 'data-fade': true }, el('h2', {}, 'Trade options'), howOffers, stillBtn, stillNote,
    !mine && el('div', { class: 'pickup' }, el('h3', {}, 'Pickup checklist'),
      el('ul', {}, ['Bring something to carry it', 'Measure your space first', 'Agree on a public meeting spot'].map((x) => el('li', {}, x)))),
    options);
  // The router owns the hash, so this link scrolls by hand.
  const offerBar = el('a', {
    class: 'offer-bar', href: '#main',
    onclick: (e) => {
      e.preventDefault();
      optionsBox.focus({ preventScroll: true });
      optionsBox.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
    },
  }, mine ? 'Manage your listing' : 'Offer a trade');

  return [
    el('p', {}, el('a', { href: '#/', class: 'back' }, 'Back to all listings')),
    el('div', { class: 'item' },
      el('div', { class: 'item-photo' }, picture, gallery),
      el('div', { class: 'item-main' },
        el('h1', { 'data-rise': true, 'data-user': true, dir: 'auto' }, item.title),
        !!item.reserved && item.status === 'locked' && el('p', { class: 'meta changed-tag reserved-chip' }, 'Reserved'),
        el('div', { class: 'wanted-box', 'data-fade': true }, el('span', {}, 'Looking for'), el('strong', {}, wantsText(item.wants))),
        el('p', { class: 'trader' }, item.owner
          ? [el('a', { href: `#/trader/${item.owner_id}` }, who(item.owner)), ' · ', fill(ownerSwaps === 1 ? '{0} completed trade' : '{0} completed trades', ltr(ownerSwaps)),
            ownerNew && [' · ', el('span', { class: 'new-member' }, 'New member')],
            ownerRating && [' · ', fill('{0} of 5 stars ({1})', ltr(ownerRating.average), ltr(ownerRating.count))], ' · ', who(item.area)]
          : 'Sign in to see who and where'),
        item.owner && ownerSince && el('p', { class: 'trader' }, fill('Member since {0}', new Date(Date.UTC(ownerSince.year, ownerSince.month - 1, 1)).toLocaleDateString(language(), { month: 'long', year: 'numeric', timeZone: 'UTC' }))),
        wantedFit && el('p', { class: 'meta wanted-fit' }, '\u2713 ', fill('Matches your wanted ad: {0}', el('a', { href: '#/wanted' }, materialWord(wantedFit.material), ' ', el('bdi', { dir: 'ltr' }, size(wantedFit))))),
        agoLine(item, { listed: true }),
        item.prev_price > item.credit_price && el('p', { class: 'meta' }, dropTag(item)),
        confirmedDays(item) !== null && el('p', { class: 'meta ago' }, '\u2713 ', confirmedDays(item) === 0 ? translate('Confirmed today') : confirmedDays(item) === 1 ? translate('Confirmed yesterday') : fill('Confirmed {0} days ago', ltr(confirmedDays(item)))),
        Date.now() - Number(item.refreshed ?? item.created) > 30 * 864e5 && el('p', { class: 'meta ago ago-old' }, 'Older listing, ask if still available'),
        savedBy >= 1 && el('p', { class: 'meta' }, fill(savedBy === 1 ? 'Saved by {0} person' : 'Saved by {0} people', ltr(savedBy))),
        offersWaiting >= 2 && el('p', { class: 'meta' }, fill('{0} offers waiting', ltr(offersWaiting))),
        ownerFacts?.recent && el('p', { class: 'trader' }, recentSwapsText(ownerFacts.recent)),
        ownerUsualDays && el('p', { class: 'trader' }, usualDaysText(ownerUsualDays)),
        (ownerVerified || ownerSwaps > 0) && el('ul', { class: 'trader-checks', 'aria-label': translate('Trader checklist') },
          ownerVerified && el('li', {}, '\u2713 ', translate('Email verified')),
          ownerSwaps > 0 && el('li', {}, '\u2713 ', translate('Has completed trades'))),
        optionsBox),
      el('div', { class: 'item-details' },
        el('dl', { class: 'specs' }, spec('Material', cap(item.material)), spec('Size', ltr(size(item))), spec('Condition', el('button', { type: 'button', class: 'text-btn cond-help-btn', 'aria-haspopup': 'dialog', onclick: () => conditionSheet(item.condition) }, cap(item.condition), ' ', el('span', { 'aria-hidden': 'true' }, '(?)'))),
          spec('Weight', [el('bdi', { dir: 'ltr' }, weightText(item.pounds)), ' ', '(estimate)']),
          item.pickup > 0 && spec('Pickup notes', PICKUP_TICKS.filter((_, i) => item.pickup & (1 << i)).map(([, t]) => translate(t)).join(', ')),
          item.access > 0 && spec('Pickup spot access', ACCESS_TICKS.filter((_, i) => item.access & (1 << i)).map(([, t]) => translate(t)).join(', '))),
                tradedRange && el('p', { class: 'meta' }, (tradedRange.min === tradedRange.max
          ? translate('Similar items traded for {0} credits.').replace('{0}', tradedRange.min)
          : translate('Similar items went for {0} to {1} credits.').replace('{0}', tradedRange.min).replace('{1}', tradedRange.max)),
          ' ', translate('Based on {0} completed trades.').replace('{0}', tradedRange.count)),
Boolean(item.clean_ready || item.damage_noted) && el('ul', { class: 'trader-checks owner-says', 'aria-label': translate('The owner says') },
          item.clean_ready ? el('li', {}, '\u2713 ', translate('Cleaned and ready to go')) : null,
          item.damage_noted ? el('li', {}, '\u2713 ', translate('Any damage is shown in the photos or description')) : null),
        item.free_extra && el('p', { class: 'free-extra' }, el('b', {}, translate('Free extra with this item'), ': '), typed(item.free_extra)),
        el('details', { class: 'condition-guide' }, el('summary', {}, 'Condition guide'),
          el('ul', {},
            el('li', {}, 'New: unused, still in its original state.'),
            el('li', {}, 'Good: used a little, no damage that affects use.'),
            el('li', {}, 'Used: clear wear or marks, still usable. Check the photos.'))),
        el('p', { class: 'safety-tip' }, 'Trade safety: meet in a public spot, inspect the item before you confirm, and never send or ask for money.', ' ', el('a', { href: '#/safety' }, 'Read the safety rules')),
        !mine && Number(item.credit_price) <= 3 && el('p', { class: 'safety-tip low-value-tip' }, 'Small swap tip: meet in daytime at a public spot and bring a friend if you can.', ' ', el('a', { href: '#/safety' }, 'Read the safety rules')),
        !mine && el('section', { class: 'swap-checklist', 'aria-labelledby': 'swap-checklist-h' },
          el('h3', { id: 'swap-checklist-h' }, 'Safe-swap checklist'),
          el('p', { class: 'meta' }, 'Walk away and report if you see any of these:'),
          el('ul', {}, [
            ['Asks for a deposit or any money to hold the item.', 'Asks for money'],
            ['Asks you to leave SwapYard to chat or pay.', 'Asks to chat or pay outside the app'],
            ['Asks to meet at a private place, not a public spot.', 'Asks to meet in a private place'],
          ].map(([text, reason]) => el('li', {}, el('span', {}, text),
            state.me && textButton('Report this', () => reportDialog('listing', item.id, item.owner_id, item.owner, undefined, translate(reason))))))),
        el('p', { 'data-user': true, dir: 'auto' }, item.description),
        !mine && bringSection(item),
        !mine && all.length === 1 && el('p', { class: 'meta photo-hint' }, 'Only one photo so far. Once a trade is accepted, you can ask for another in the trade chat.'),
        el('div', { class: 'row' }, textButton('Share link', shareListing), state.me && !mine && saveBtn),
        state.me && !mine && el('div', { class: 'row' },
          textButton('Report listing', () => reportDialog('listing', item.id, item.owner_id, item.owner, ['Photos look like stock or copied images', 'Listing not as described', 'Prohibited item', 'Wrong category', 'Duplicate or repost'])),
          textButton('Block trader', () => blockUser(item.owner_id, item.owner)))),
      offerBar),
    fromTrader.length > 0 && el('section', { class: 'more-from-trader' },
      el('h2', { 'data-rise': true }, fill('More from {0}', who(item.owner))), grid(fromTrader)),
    similar.length > 0 && el('section', {}, el('h2', { 'data-rise': true }, 'Similar open listings'), grid(similar)),
  ];
}

/* ---------- sell ---------- */

// Redrawing through a canvas shrinks the photo and drops hidden data such as GPS location.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
  const canvas = el('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.75;
  let data = canvas.toDataURL('image/jpeg', quality);
  while (data.length > 390_000 && quality > 0.2) data = canvas.toDataURL('image/jpeg', quality -= 0.15);
  return data;
}

const MAX_PHOTOS = 8;

// Collects photos across several picks, with previews, remove and cover choice.
function photoUploader() {
  const photos = [];
  const thumbs = el('div', { class: 'thumbs' });
  const count = el('p', { class: 'meta', role: 'status' });
  const draw = () => {
    count.textContent = `${photos.length} of ${MAX_PHOTOS} photos. The first one is the cover.`;
    thumbs.replaceChildren(...photos.map((src, i) => el('figure', {},
      el('img', { src, alt: translate(`Photo ${i + 1}`) }),
      el('figcaption', {},
        i === 0 ? el('b', {}, 'Cover') : textButton('Make cover', () => { photos.unshift(...photos.splice(i, 1)); draw(); }),
        textButton('Remove', () => { photos.splice(i, 1); draw(); })))));
  };
  const add = async (files) => {
    for (const file of files) {
      if (photos.length >= MAX_PHOTOS) { toast(translate(`Only ${MAX_PHOTOS} photos per listing.`), true); break; }
      try { photos.push(await shrink(file)); } catch { toast(translate(`Could not read ${file.name}. Try a JPEG or PNG.`), true); }
      draw();
    }
  };
  const input = el('input', {
    type: 'file', accept: 'image/*', multiple: true,
    onchange: () => {
      const files = [...input.files];
      input.value = '';
      add(files);
    },
  });
  // Dropping a file on the tile must add it, not make the browser leave the page to open it.
  const tile = el('label', {
    class: 'drop-tile',
    ondragover: (e) => e.preventDefault(),
    ondrop: (e) => { e.preventDefault(); add([...e.dataTransfer.files]); },
  }, el('span', {}, `Add photos (up to ${MAX_PHOTOS})`), input);
  draw();
  return { photos, node: el('div', { class: 'wide uploader' }, tile, count, thumbs, el('p', { class: 'count photo-tips want-post' },'Photo tips: use daylight, one clear shot of the whole item, and a close-up of any damage.')) };
}

const sizeInputs = () => [
  field(lbl('Length (in)'), 'length', { type: 'number', step: 'any', min: 0.1, inputmode: 'decimal', required: true }),
  field(lbl('Width (in, optional)'), 'width', { type: 'number', step: 'any', min: 0.1 }),
  field(lbl('Thickness (in, optional)'), 'thickness', { type: 'number', step: 'any', min: 0.01 }),
];
const dimensionFields = () => [select('Material', 'material', materialOptions()), ...sizeInputs()];

// The sell form keeps its text in this tab, so a refresh or a slip does not lose it. Photos are not kept.
const DRAFT_KEY = 'swapyard-sell-draft';
const PREFILL_KEY = 'swapyard-sell-prefill';
const AGAIN_KEY = 'swapyard-offer-again';
function clearDraft() { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* storage may be blocked */ } }
function saveDraft(f) {
  try {
    const draft = {};
    for (const [k, v] of new FormData(f)) if (typeof v === 'string' && v !== '' && v.length <= 500) draft[k] = v;
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch { /* storage may be blocked or full */ }
}
function restoreDraft(f) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    if (!draft || typeof draft !== 'object') return;
    for (const [k, v] of Object.entries(draft)) {
      if (typeof v !== 'string') continue;
      const named = [...f.elements].filter((x) => x.name === k && x.type !== 'file');
      for (const x of named) {
        if (x.type === 'radio' || x.type === 'checkbox') x.checked = x.value === v;
        else if (!x.matches('select') || [...x.options].some((o) => o.value === v)) x.value = v;
        if (x.closest('details')) x.closest('details').open = true;
      }
    }
  } catch { /* ignore a bad draft */ }
}

// One-tap pickup notes that append to the description, which shows on the item page.
const PICKUP_NOTES = ['Bring a bag', 'Heavy item', 'Fits in a car'];
function pickupChips() {
  return el('div', { class: 'row presets wide' }, el('span', { class: 'meta' }, 'Add a pickup note:'),
    PICKUP_NOTES.map((n) => button(n, (e) => {
      const box = e.target.closest('form')?.querySelector('[name=description]');
      if (!box) return;
      const text = translate(n);
      if (box.value.includes(text)) return;
      const next = box.value.trim() ? `${box.value.trim().replace(/[.!?。]$/, '')}. ${text}.` : `${text}.`;
      if (next.length > (box.maxLength > 0 ? box.maxLength : 400)) return;
      box.value = next;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }, 'line')));
}

// Fixed pickup ticks, same order as PICKUP_NOTES in lib/market.js (one bit each).
const PICKUP_TICKS = [['stairs', 'Stairs on the way out'], ['helper', 'Bring a helper'], ['vehicle', 'Bring a vehicle'], ['gloves', 'Bring gloves']];
// Pickup spot access, same order as ACCESS_NOTES in lib/market.js (one bit each).
const ACCESS_TICKS = [['steps', 'Steps to reach it'], ['ground', 'Ground floor'], ['lift', 'Lift available'], ['parking', 'Parking close by']];

async function sellPage() {
  if (!state.me) return needSignIn();
  const uploader = photoUploader();
  // Reuse the area from your last listing so you type it once.
  const myListings = await api(`/users/${state.me.id}/listings`);
  const lastArea = myListings[0]?.area;
  // Gentle warning only: never blocks posting.
  const dupNote = el('p', { class: 'note', role: 'status', hidden: true }, 'You already have an open listing with this name.');
  const checkDup = (v) => {
    const s = v.trim().toLowerCase();
    dupNote.hidden = !s || !myListings.some((l) => l.status === 'open' && String(l.title).trim().toLowerCase() === s);
    checkLike();
  };
  // Near-identical title, same category and size: link to it, never block.
  const likeNote = el('p', { class: 'note', role: 'status', hidden: true });
  const checkLike = () => {
    const f = likeNote.closest('form');
    const m = f && !dupNote.hidden ? null : f && lookalike(myListings, { title: f.title?.value || '', material: f.querySelector('[name=material]:checked, select[name=material]')?.value, length: stored({ length: f.length?.value }).length });
    likeNote.hidden = !m;
    if (m) likeNote.replaceChildren(translate('Looks like your other listing:'), ' ', el('a', { href: `#/item/${m.id}` }, m.title), ' ', translate('You can still post this one.'));
  };
  setTimeout(() => likeNote.closest('form')?.addEventListener('input', () => checkLike()));
  // Early heads-up only (the server still decides). Keep this list in step with BANNED in lib/security.js.
  const BANNED_TITLE = /\b(knife|knives|blades?|firearms?|ammo|ammunition|fireworks?|batter(y|ies)|lithium|solvents?|acids?|gasoline|propane|pesticides?|asbestos|chainsaws?|power\s?tools?)\b/i;
  const bannedNote = el('p', { class: 'note', role: 'status', hidden: true }, 'This looks like something we do not allow (blades, power tools, chemicals, batteries, weapons). It will be refused.');
  const contactNote = el('p', { class: 'note', role: 'status', hidden: true }, 'Please keep phone numbers, emails and links out of listings. Use SwapYard chat instead.');
  const manyPhotosNote = el('p', { class: 'note', role: 'status' }, 'Listings with 3 or more photos get more offers.');
  const CONDITION_HELP = { new: 'New: unused, still in its original state.', good: 'Good: used a little, no damage that affects use.', used: 'Used: clear wear or marks, still usable. Check the photos.' };
  const conditionHelp = el('p', { class: 'meta condition-help', 'aria-live': 'polite' }, CONDITION_HELP.good);
  const tapeNote = el('p', { class: 'note', role: 'status', hidden: true }, 'Tip: add a second photo with a tape measure beside the item so people can judge the size.');
  const sheet = (legend, ...kids) => el('fieldset', { class: 'sheet' }, el('legend', {}, legend), el('div', { class: 'fields' }, kids));
  // Advice only: the credit range of similar open listings. Hidden when there are fewer than 3, never blocks posting.
  const priceHintText = el('span', {});
  const priceHintUse = textButton('Use', () => {
    const f = priceHintNote.closest('form');
    const v = Number(priceHintUse.dataset.median);
    if (!f?.creditPrice || !(v >= 1 && v <= 20)) return;
    f.creditPrice.value = v;
    f.creditPrice.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const priceHintNote = el('p', { class: 'note wide', role: 'status', hidden: true }, priceHintText, ' ', priceHintUse);
  let hintSeq = 0;
  const showHint = async () => {
    const f = priceHintNote.closest('form');
    const material = f?.querySelector('[name=material]:checked, select[name=material]')?.value;
    const seq = ++hintSeq;
    if (!material) { priceHintNote.hidden = true; return; }
    try {
      const { hint } = await api(`/listings/price-hint?${new URLSearchParams({ material, kind: f.kind?.value || '' })}`);
      if (seq !== hintSeq) return;
      priceHintNote.hidden = !hint;
      if (hint) {
        priceHintText.textContent = translate('Similar listings ask {0} to {1} credits (middle: {2}). Just a guide, you choose.').replace('{0}', hint.min).replace('{1}', hint.max).replace('{2}', hint.median);
        priceHintUse.dataset.median = hint.median;
        priceHintUse.textContent = translate('Use {0}').replace('{0}', hint.median);
      }
    } catch { if (seq === hintSeq) priceHintNote.hidden = true; }
  };
  let sending = false;
  const [length, width, thickness] = sizeInputs();
  // Optional: what kind of item it is, grouped by industry. People in that industry can then find it by item.
  const industryList = await loadIndustries();
  const kindPick = el('label', { class: 'field' }, el('span', {}, 'What kind of item is it? (optional)'),
    el('select', { name: 'kind' }, el('option', { value: '' }, 'Not sure'),
      industryList.map((i) => el('optgroup', { label: translate(i.name) }, i.items.map((x) => el('option', { value: x.id }, translate(x.name)))))));
  // The item's place is only ever stored rounded to about 1 km, and only if the person shares it.
  const place = locationChoice();
  // "Looks good?" checklist: ticks live as the fields fill in.
  const checks = [['Photo added', (f) => uploader.photos.length > 0], ['Size filled in', (f) => Number(f.length?.value) > 0],
    ['Condition chosen', (f) => !!f.querySelector('[name=condition]:checked')], ['Meeting area noted', (f) => f.area?.value.trim().length > 0], ['Description added', (f) => (f.description?.value || '').trim().length > 0]];
  const checklist = el('ul', { class: 'looks-good' }, checks.map(([text]) => el('li', {}, el('span', { 'aria-hidden': 'true' }), text, ' ', el('span', { class: 'lg-state' }))));
  const checkCount = el('p', { class: 'meta looks-good-count' });
  const tick = () => {
    const f = checklist.closest('form');
    if (!f) return;
    let n = 0;
    checks.forEach(([text, test], i) => {
      const ok = test(f);
      if (ok) n++;
      const li = checklist.children[i];
      li.classList.toggle('done', ok);
      li.firstChild.textContent = ok ? '✓ ' : '○ ';
      li.lastChild.textContent = translate(ok ? 'done' : 'not yet');
    });
    checkCount.textContent = translate('{0} of {1} ready').replace('{0}', n).replace('{1}', checks.length);
  };
  new MutationObserver(() => { tick(); tapeNote.hidden = uploader.photos.length !== 1; manyPhotosNote.hidden = uploader.photos.length >= 3; }).observe(uploader.node, { childList: true, subtree: true });
  setTimeout(() => { const f = priceHintNote.closest('form'); f?.addEventListener('change', (e) => { if (e.target.name === 'material' || e.target.name === 'kind') showHint(); }); showHint(); });
  setTimeout(() => { const f = checklist.closest('form'); f?.addEventListener('input', tick); f?.addEventListener('change', tick); tick(); });
  // Live preview: the same card traders will see in the grid, redrawn as the form changes.
  const previewBox = el('div', { class: 'sell-preview', inert: true, 'aria-hidden': 'true' });
  const drawPreview = () => {
    const f = previewBox.closest('form');
    if (!f) return;
    const v = (n) => f.querySelector(`[name=${n}]`)?.value ?? '';
    const dims = stored({ length: v('length'), width: v('width'), thickness: v('thickness') });
    const num = (x) => (x === '' || x == null || !(Number(x) > 0) ? null : Number(x));
    previewBox.replaceChildren(listingCard({
      id: 'preview', owner_id: state.me.id, status: 'open', created: Date.now(),
      title: v('title').trim() || translate('Your title'), photo: uploader.photos[0] || null, photo_count: uploader.photos.length,
      length: num(dims.length) ?? 0, width: num(dims.width), thickness: num(dims.thickness),
      condition: f.querySelector('[name=condition]:checked')?.value || 'good', area: v('area').trim() || null, wants: v('wants').trim() || 'Open to offers',
    }, { fresh: new Set() }));
    // No length typed yet: do not show "0 in · Good"; say the size is not set.
    if (num(dims.length) == null) previewBox.querySelector('.size-line')?.replaceChildren(translate('Size not set'), '\u00a0· ', cap(f.querySelector('[name=condition]:checked')?.value || 'good'));
    // No area typed yet: hide the line instead of the signed-out hint.
    if (!v('area').trim()) previewBox.querySelector('.sign-hint')?.setAttribute('hidden', '');
  };
  const sheetForm = form('sell', async (d) => {
      if (sending) return;
      sending = true;
      progress.start();
      try {
        toast('');
        const pickup = PICKUP_TICKS.map(([k]) => k).filter((k) => d[`pickup_${k}`]);
        const access = ACCESS_TICKS.map(([k]) => k).filter((k) => d[`access_${k}`]);
        const { id } = await api('/listings', { ...d, pickup, access, photos: uploader.photos });
        clearDraft();
        location.hash = `#/item/${id}`;
        toast('Your listing is live.');
      } catch (e) {
        sending = false;
        toast(e.message, true);
      } finally {
        progress.done();
      }
    },
    sheet('Quick listing', uploader.node, tapeNote, manyPhotosNote,
      field('Title', 'title', { required: true, maxlength: 60 }),
      dupNote, likeNote, bannedNote, contactNote,
      choices('Material', 'material', materialOptions(), state.materials[0]),
      kindPick,
      length,
      field('Credit price (1 to 20, default 3)', 'creditPrice', { type: 'number', min: 1, max: 20 }),
      priceHintNote,
      field('What do you want in return? (optional)', 'wants', { maxlength: 120, placeholder: translate(units() === 'metric' ? 'About 2 m of rope' : 'About 7 ft of rope') }),
      field('General area (no street address)', 'area', { maxlength: 40, placeholder: 'North side', value: lastArea }),
      place,
      el('p', { class: 'meta wide' }, 'Handover at a public spot only.')),
    el('details', { class: 'extra' }, el('summary', {}, 'More details (optional, helps matching)'),
      sheet('Details',
        width, thickness,
        choices('Condition', 'condition', [['new', 'New'], ['good', 'Good'], ['used', 'Used']], 'good'),
        conditionHelp,
        el('fieldset', { class: 'read-checks wide' }, el('legend', {}, 'Tell traders'),
          [['cleanReady', 'Cleaned and ready to go'], ['damageNoted', 'Any damage is shown in the photos or description']].map(([name, text]) =>
            el('label', { class: 'check' }, el('input', { type: 'checkbox', name, value: '1' }), el('span', {}, text)))),
        field('Free extra with it (optional)', 'freeExtra', { maxlength: 60, placeholder: translate('A scrap bag of offcuts') }),
        area('Description', 'description', { maxlength: 400 }),
        pickupChips(),
        el('fieldset', { class: 'read-checks wide' }, el('legend', {}, 'Pickup notes (optional)'),
          PICKUP_TICKS.map(([k, t]) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `pickup_${k}`, value: '1' }), el('span', {}, t)))),
        el('fieldset', { class: 'read-checks wide' }, el('legend', {}, 'Pickup spot access (optional)'),
          ACCESS_TICKS.map(([k, t]) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `access_${k}`, value: '1' }), el('span', {}, t)))),
        select('Wanted material (for matching)', 'wantsMaterial', [['', 'Open to offers'], ...materialOptions()]),
        field(units() === 'metric' ? 'Estimated weight (kg)' : 'Estimated weight (lb)', 'pounds', { type: 'number', step: 'any', min: 0.01 }),
        field('Price if bought new (estimate)', 'newValue', { type: 'number', step: 'any', min: 0 }),
        )),
    el('section', { class: 'sheet', 'aria-live': 'polite' }, el('h3', {}, 'Looks good?'), checkCount, checklist),
    el('section', { class: 'sheet' }, el('h3', {}, 'Preview'), el('p', { class: 'meta' }, 'This is how your listing will look in the list.'), previewBox),
    el('div', {}, submit('Publish listing', 'main')));
  restoreDraft(sheetForm);
  // "Sell another like this" from your own item page: fill category, size and pickup notes once.
  try {
    const raw = sessionStorage.getItem(PREFILL_KEY);
    sessionStorage.removeItem(PREFILL_KEY);
    const pre = JSON.parse(raw || 'null');
    if (pre && typeof pre === 'object') {
      for (const [k, v] of Object.entries(pre)) {
        const named = [...sheetForm.elements].filter((x) => x.name === k && x.type !== 'file');
        for (const x of named) {
          if (x.type === 'radio') x.checked = x.value === String(v);
          else if (x.type === 'checkbox') x.checked = true;
          else if (!x.matches('select') || [...x.options].some((o) => o.value === String(v))) x.value = v;
          if (x.closest('details')) x.closest('details').open = true;
        }
      }
      saveDraft(sheetForm);
    }
  } catch { /* ignore a bad prefill */ }
  sheetForm.addEventListener('input', drawPreview);
  sheetForm.addEventListener('change', drawPreview);
  new MutationObserver(drawPreview).observe(uploader.node, { childList: true, subtree: true });
  setTimeout(drawPreview);
  checkDup(sheetForm.querySelector('[name=title]')?.value || '');
  bannedNote.hidden = !BANNED_TITLE.test(sheetForm.querySelector('[name=title]')?.value || '');
  sheetForm.addEventListener('input', (e) => { if (e.target.name === 'title') { checkDup(e.target.value); bannedNote.hidden = !BANNED_TITLE.test(e.target.value); } });
  const checkContact = () => { contactNote.hidden = !hasContactInfo(['title', 'description', 'wants'].map((n) => sheetForm.querySelector(`[name=${n}]`)?.value || '').join('\n')); };
  checkContact();
  sheetForm.addEventListener('input', (e) => { if (['title', 'description', 'wants'].includes(e.target.name)) checkContact(); });
  const showCondition = () => { const c = sheetForm.querySelector('[name=condition]:checked')?.value; conditionHelp.textContent = translate(CONDITION_HELP[c] || CONDITION_HELP.good); };
  sheetForm.addEventListener('change', (e) => { if (e.target.name === 'condition') showCondition(); });
  showCondition();
  const keep = () => saveDraft(sheetForm);
  sheetForm.addEventListener('input', keep);
  sheetForm.addEventListener('change', keep);
  return [
    heading('List an item', 'Photo, name, size, done. Not allowed: blades, power tools, chemicals, batteries or weapons. Keep faces and addresses out of photos.'),
    sheetForm,
  ];
}

const REPORT_KIND = { listing: 'Report about a listing', need: 'Report about a wanted ad', user: 'Report about a person', trade: 'Report about a trade' };

async function minePage() {
  if (!state.me) return needSignIn();
  const list = await api(`/users/${state.me.id}/listings`);
  const blocked = await api('/blocked');
  const saved = await api('/saved');
  // "Still available": listings older than 30 days can be refreshed once every 7 days. The server checks the same rules.
  const DAY = 86_400_000, now = Date.now();
  const ageRows = list.filter((l) => l.status === 'open').map((l) => {
    const days = Math.floor((now - (l.refreshed ?? l.created)) / DAY);
    const canRefresh = now - l.created > 30 * DAY && !(l.refreshed && now - l.refreshed < 7 * DAY);
    const when = days < 1 ? translate('Listed today') : days === 1 ? translate('Listed yesterday') : fill('Listed {0} days ago', ltr(days));
    return (days > 30 || canRefresh) && el('p', { class: 'row' }, el('a', { href: `#/item/${l.id}`, 'data-user': true }, l.title), ' ',
      el('span', { class: 'meta' }, days > 30 ? [translate('Older listing'), '. ', ...[when].flat()] : when), ' ',
      canRefresh && textButton('Still available', () => run(() => api(`/listings/${l.id}/refresh`, {}), 'Listing refreshed.')));
  }).filter(Boolean);
  const reports = await api('/reports/mine');
  const record = await api('/record');
  if (state.toSaved) { state.toSaved = false; setTimeout(() => document.getElementById('saved-items')?.scrollIntoView({ block: 'start' }), 450); }
  const away = !!state.me.away;
  const awayBox = el('section', { class: 'away-box' }, el('h2', {}, 'Away mode'),
    el('p', {}, 'Hide your open listings from Home while you are away. Trades you already started carry on.'),
    away && el('p', { class: 'meta' }, el('strong', {}, 'Away mode is on')),
    button(away ? 'Turn off away mode' : 'Turn on away mode', () => run(() => api('/away', { away: !away }), away ? 'Away mode is off' : 'Away mode is on'), 'line'));
  const pausedUntil = state.me.paused_until > Date.now() ? state.me.paused_until : 0;
  const pauseBox = el('section', { class: 'away-box', 'data-pause': true }, el('h2', {}, 'Pause my listings'),
    el('p', {}, 'Hide all your open listings and stop new offers for a few days. Trades you already started carry on.'),
    pausedUntil > 0
      ? [el('p', { class: 'meta' }, el('strong', {}, fill('Paused until {0}', pauseDate(pausedUntil)))), button('Resume listings', () => run(() => api('/pause', { days: 0 }), 'Your listings are back.'), 'line')]
      : el('div', { class: 'row' }, [3, 7, 14].map((d) => button(fill('Pause for {0} days', ltr(d)), () => run(() => api('/pause', { days: d }), 'Your listings are paused.'), 'line'))));
  const closable = list.filter((l) => l.status === 'open');
  const closeBox = closable.length > 0 && el('section', { class: 'close-box' }, el('h2', {}, 'Close a listing'),
    el('p', { class: 'meta' }, 'Closing removes it from Home and declines open offers with a note.'),
    closable.map((l) => {
      const why = el('select', { 'aria-label': translate('Why is it closing?') },
        [['taken', 'Someone here took it'], ['elsewhere', 'Traded elsewhere'], ['changed_mind', 'Changed my mind']].map(([v, t]) => el('option', { value: v }, t)));
      return el('div', { class: 'close-row' }, el('strong', {}, l.title), why,
        button('Close this listing', () => run(() => api(`/listings/${l.id}/remove`, { reason: why.value }), 'Listing closed. Open offers were declined.'), 'line'));
    }));
  return [heading('Your listings'), pausedUntil > 0 && el('p', { class: 'meta', role: 'status' }, el('strong', {}, fill('Paused until {0}', pauseDate(pausedUntil)))), awayBox, pauseBox, closeBox, grid(list, empty('You have nothing listed', 'Items you list show up here.', linkButton('List an item', '#/sell', 'main'))),
    ageRows.length > 0 && el('section', {}, ageRows),
    el('section', { class: 'record-box', 'data-testid': 'my-record' }, el('h2', {}, 'My trading record'),
      el('p', { class: 'meta' }, 'Only you can see this.'),
      el('p', {}, fill('Completed trades: {0}', ltr(record.completed))),
      el('p', {}, fill('Offers received: {0}', ltr(record.received))),
      el('p', {}, fill('Offers made: {0}', ltr(record.made)))),
    el('section', { id: 'saved-items' }, el('h2', {}, 'Saved items'),
      grid(saved, empty('Nothing saved yet', 'Press Save on an item to keep it here.', linkButton('Browse listings', '#/', 'line')), { savedTag: true })),
    reports.length > 0 && el('section', {}, el('h2', {}, 'My reports'),
      reports.map((r) => el('div', { class: 'report-row' },
        el('div', { class: 'report-top' }, el('span', {}, REPORT_KIND[r.kind] ?? 'Report'), el('span', { class: `status ${r.status === 'Received' ? 'pending' : 'completed'}` }, r.status)),
        el('p', { class: 'meta' }, day(r.created), ' · ', r.status === 'Received' ? 'A moderator will look at it soon.' : 'A moderator has looked at it. Thank you.')))),
    blocked.length > 0 && el('section', {}, el('h2', {}, 'Blocked people'),
      blocked.map((b) => el('p', { class: 'row' }, typed(b.name), ' ', textButton('Unblock', () => run(() => api(`/users/${b.id}/unblock`, {}), `${noDot(b.name)} is unblocked.`))))),
    el('section', {}, el('h2', {}, 'Delete my account'),
      el('p', {}, 'This removes your name, listings and wanted ads and signs you out. Your credits are lost. Finish or cancel accepted trades first.'),
      form('sheet fields', (d) => confirm(translate('Delete your account for good?')) && run(() => api('/account/delete', d), 'Your account is deleted.', '#/'),
        field('Password', 'password', { type: 'password', required: true, autocomplete: 'current-password' }), el('div', { class: 'wide' }, submit('Delete my account'))))];
}

/* ---------- wanted board ---------- */

// "Sam K. needs wood": the name sits in a <bdi> so its period and direction stay put in right-to-left text.
function needTitle(owner, word) {
  const phrase = translate(owner == null ? 'You need {0}' : '{0} needs {1}');
  return phrase.split(/(\{[01]\})/).filter(Boolean).map((part) => (part === '{0}' ? (owner == null ? word : el('bdi', { 'data-user': true }, owner)) : part === '{1}' ? word : part));
}

async function wantedPage() {
  if (!state.me) return needSignIn();
  const list = await api('/needs');
  const post = form('sheet fields', (d) => run(() => api('/needs', d), 'Wanted ad posted.'),
    ...dimensionFields(), select('Flexible on size', 'tolerance', [['0', 'Exact size'], ['10', 'Up to 10% smaller'], ['25', 'Up to 25% smaller'], ['50', 'Up to 50% smaller']]), select('Stays up for', 'days', [['30', '30 days'], ['14', '14 days'], ['7', '7 days']]), field('Note', 'note', { maxlength: 200 }), el('div', { class: 'wide' }, submit('Post wanted ad')));
  // Live count before posting: asks the server only for a number, and only once material and length are filled in.
  const fitLine = el('p', { class: 'meta want-fit', role: 'status', 'aria-live': 'polite' });
  const dupLine = el('p', { class: 'meta want-fit want-dup', role: 'status', 'aria-live': 'polite' });
  let fitTimer = 0, fitSeq = 0;
  const checkFit = () => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(async () => {
      const d = Object.fromEntries(new FormData(post));
      const seq = ++fitSeq;
      if (!d.material || !(Number(d.length) > 0)) { fitLine.textContent = ''; dupLine.textContent = ''; return; }
      const q = new URLSearchParams(Object.fromEntries(Object.entries(stored({ material: d.material, length: d.length, width: d.width, thickness: d.thickness, tolerance: d.tolerance })).filter(([, v]) => v !== '' && v != null)));
      try {
        const r = await api(`/needs/fit?${q}`);
        if (seq !== fitSeq) return;
        fitLine.replaceChildren(...(r.fits ? fill('Open listings that fit now: {0}', r.fits) : [translate('No open listing fits this yet.')]));
      } catch { if (seq === fitSeq) fitLine.textContent = ''; }
      // Non-blocking: only your own live wanted ads of the same material and a similar length.
      try {
        const r = await api(`/needs/similar?${q}`);
        if (seq !== fitSeq) return;
        const n = r.similar[0];
        dupLine.replaceChildren(...(n ? fill('Looks like a duplicate? You already have a wanted ad for {0}.', el('bdi', { dir: 'ltr' }, materialWord(n.material), ' ', size(n))) : []));
      } catch { if (seq === fitSeq) dupLine.textContent = ''; }
    }, 300);
  };
  post.addEventListener('input', checkFit);
  post.addEventListener('change', checkFit);
  post.querySelector('.wide')?.before(fitLine, dupLine);
  const postBox = el('details', { class: 'want-post', open: !list.some((n) => n.user_id === state.me.id) }, el('summary', {}, 'Post a wanted ad'), post);
  const live = list.filter((n) => !n.expired), expired = list.filter((n) => n.expired);
  const card = (n) => {
    const own = n.user_id === state.me.id;
    return el('article', { class: 'listing want', 'data-card': true, 'data-id': `need-${n.id}` },
      el('h3', {}, needTitle(own ? null : n.owner, materialWord(n.material))),
      el('p', { class: 'meta' }, el('bdi', { dir: 'ltr' }, size(n))),
      n.tolerance > 0 && el('p', { class: 'meta' }, fill('Flexible on size: up to {0}% smaller', n.tolerance)),
      el('p', { 'data-user': true, dir: 'auto' }, n.note),
      own ? [
        n.expired && el('p', { class: 'meta' }, fill('Hidden from others after {0} days.', n.days)),
        n.expired && (() => { const ago = Math.max(0, Math.floor((Date.now() - (n.created + n.days * 864e5)) / 864e5));
          return el('p', { class: 'meta expiry soon' }, ago < 1 ? 'Expired today' : ago < 2 ? 'Expired yesterday' : fill('Expired {0} days ago', ago)); })(),
        !n.expired && (() => { const left = Math.ceil((n.created + n.days * 864e5 - Date.now()) / 864e5);
          return el('p', { class: left < 5 ? 'meta expiry soon' : 'meta expiry' }, left < 2 ? (new Date(n.created + n.days * 864e5).toDateString() === new Date().toDateString() ? 'Ends today' : 'Ends tomorrow') : fill('Days left: {0}', left)); })(),
        el('p', { class: 'meta' }, n.matches.length ? 'Listings that fit:' : 'No listing fits yet.'),
        n.matches.map((m) => el('p', {}, el('a', { href: `#/item/${m.id}`, 'data-user': true, dir: 'auto' }, m.title))),
        (() => { const why = el('select', { 'aria-label': translate('Why is it closing?') },
          [['found_here', 'Found here'], ['found_elsewhere', 'Found elsewhere'], ['not_needed', 'No longer needed']].map(([v, t]) => el('option', { value: v }, t)));
          return el('div', { class: 'close-row want-actions' }, button(n.expired ? 'Renew' : 'Still looking?', () => run(() => api(`/needs/${n.id}/renew`, {}), 'Ad renewed.'), 'line'), why, button('Mark as found', () => run(() => api(`/needs/${n.id}/close`, { reason: why.value }), 'Wanted ad closed.'), 'line')); })(),
      ] : [
        (() => { const fits = n.matches.filter((m) => m.owner_id === state.me.id); return fits.length
          ? [el('p', { class: 'meta' }, 'Your listings that fit:'), fits.map((m) => el('p', {}, el('a', { href: `#/item/${m.id}`, 'data-user': true, dir: 'auto' }, m.title)))]
          : el('p', { class: 'meta' }, 'None of your listings fit this yet.'); })(),
        el('div', { class: 'row' }, linkButton('Offer mine', `#/offer/${n.id}`, 'ink'),
          textButton('Report', () => reportDialog('need', n.id, n.user_id, n.owner))),
      ]);
    };
  return [
    heading('Wanted', 'Say what you need. We show which listings can be cut to fit.'),
    postBox,
    list.length ? [live.length > 0 && el('div', { class: 'grid wanted-grid' }, live.map(card)), expired.length > 0 && el('details', { class: 'want-expired' },
      el('summary', {}, fill('Expired ({0})', expired.length)),
      button('Renew all', () => run(() => Promise.all(expired.map((n) => api(`/needs/${n.id}/renew`, {}))), 'Expired ads renewed.'), 'line'),
      el('div', { class: 'grid wanted-grid' }, expired.map(card)))] : empty('No wanted ads yet', 'Tell traders what you are looking for. Pick a material to start your ad.',
      el('div', { class: 'chips want-start', role: 'group', 'aria-label': translate('Start with a material') },
        ['wood', 'metal', 'fabric'].filter((m) => state.materials.includes(m)).slice(0, 3).map((m) => el('button', { type: 'button', class: 'chip', 'data-material': m, onclick: () => {
          const sel = post.querySelector('[name=material]'); postBox.open = true; sel.value = m; sel.dispatchEvent(new Event('change', { bubbles: true })); sel.focus(); postBox.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } }, cap(materialWord(m)))))),
  ];
}

// The last meeting spot, kept only in this browser. Just the spot key, never text.
const SPOT_KEY = 'swapyard-last-spot';
const rememberSpot = (spot) => { if (spot in state.spots) write(SPOT_KEY, spot); };
function rememberedSpot() {
  const saved = read(SPOT_KEY);
  const spot = typeof saved === 'string' && saved in state.spots ? saved : '';
  const parts = spotPicker(spot);
  if (!spot) return parts;
  const menu = parts[0].querySelector('select');
  const note = el('p', { class: 'meta wide' }, 'Using your last meeting spot.', ' ',
    textButton('Change', () => { try { localStorage.removeItem(SPOT_KEY); } catch { /* ignore */ } menu.selectedIndex = 0; menu.dispatchEvent(new Event('change', { bubbles: true })); note.remove(); menu.focus(); }));
  return [...parts, note];
}

// Answering a wanted ad: give one of your items, ask for one of theirs or for credits.
const BRING = {
  wood: 'Bring a tape measure to check the size before you swap.', metal: 'Bring a tape measure to check the size before you swap.',
  plastic: 'Bring a tape measure to check the size before you swap.', cardboard: 'Bring a tape measure to check the size before you swap.',
  fabric: 'Bring a tote bag. Fabric, rope and wire travel best rolled or coiled.', rope: 'Bring a tote bag. Fabric, rope and wire travel best rolled or coiled.',
  wire: 'Bring a tote bag. Fabric, rope and wire travel best rolled or coiled.',
  hardware: 'Bring a small box or bag so loose pieces do not get lost.',
  other: 'Bring a bag and check the item together before you swap.',
};

async function offerPage(needId) {
  if (!state.me) return needSignIn();
  const need = (await api('/needs')).find((n) => n.id === needId);
  if (!need) return [heading('Wanted'), empty('That ad has closed', 'The person is no longer looking for it.', linkButton('Back to wanted ads', '#/wanted', 'line'))];
  const [own, theirs] = await Promise.all([api(`/users/${state.me.id}/listings`), api(`/users/${need.user_id}/listings`)]);
  const fitting = new Set(need.matches.map((m) => m.id));
  const mine = own.filter((l) => l.status === 'open');
  const available = theirs.filter((l) => l.status === 'open');
  const sendOffer = submit('Review offer', 'main');
  // Optional: one fixed use, tapped again to clear. Never free text.
  let purpose = null;
  const purposeChips = () => el('fieldset', { class: 'purpose-chips' },
    el('legend', {}, 'What I\'ll use it for (optional)'),
    el('div', { class: 'chips' }, Object.entries(PURPOSES).map(([key, text]) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': 'false', 'data-purpose': key,
      onclick: (e) => {
        purpose = purpose === key ? null : key;
        for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b.dataset.purpose === purpose));
      },
    }, text))));
  // Optional: one fixed pick-up window, tapped again to clear.
  let pickup = null;
  const pickupChips = () => el('fieldset', { class: 'purpose-chips' },
    el('legend', {}, 'When can you pick up? (optional)'),
    el('div', { class: 'chips' }, Object.entries(PICKUPS).map(([key, text]) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': 'false', 'data-pickup': key,
      onclick: (e) => {
        pickup = pickup === key ? null : key;
        for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b.dataset.pickup === pickup));
      },
    }, text))));
  // Both boxes must be ticked before Send works. This only asks for a quick read; both sides still accept and confirm later.
  const readChecks = () => el('fieldset', { class: 'read-checks' },
    el('legend', {}, 'Before you send'),
    ['I have read the size', 'I have read the condition'].map((text) => el('label', { class: 'check' },
      el('input', { type: 'checkbox', onchange: (e) => {
        const boxes = [...e.target.closest('fieldset').querySelectorAll('input[type=checkbox]')];
        sendOffer.disabled = !boxes.every((b) => b.checked);
      } }), el('span', {}, text))));
  sendOffer.disabled = true;
  // Step two: the form hides and a read-only summary shows both items, credits and the public spot. Edit goes back, Send submits.
  let review = null;
  const showReview = (d) => {
    review?.remove();
    const c = creditsFrom(d);
    const title = el('h2', { tabindex: -1 }, 'Offer summary');
    const send = button('Send offer', () => run(
      () => { rememberSpot(d.spot); return api('/trades', { recipientId: need.user_id, giveListing: d.give, wantListing: d.want, credits: c, spot: d.spot, purpose, pickup }); },
      'Offer sent.', '#/trades'), 'main');
    const edit = button('Edit', () => { review.remove(); review = null; offer.hidden = false; offer.querySelector('select, input')?.focus(); }, 'line');
    review = el('section', { class: 'offer-review', 'aria-label': translate('Offer summary') }, title,
      offerCompare(offer, mine, available),
      el('p', { class: 'meta' }, el('b', {}, 'Credits'), ': ', c ? translate(creditsText(Math.abs(c))) : translate('None')),
      el('p', { class: 'meta' }, el('b', {}, 'Meet at'), ': ', translate(state.spots[d.spot] ?? '')),
      purpose && el('p', { class: 'meta' }, el('b', {}, 'What I\'ll use it for'), ': ', translate(PURPOSES[purpose])),
      pickup && el('p', { class: 'meta' }, el('b', {}, 'Pickup'), ': ', translate(PICKUPS[pickup])),
      el('p', { class: 'note' }, 'Check everything, then send. Nothing locks until they accept.'),
      el('div', { class: 'row' }, edit, send));
    offer.hidden = true;
    offer.after(review);
    title.focus();
  };
  const offer = form('offer sheet', (d) => showReview(d),
  el('div', { class: 'swap-columns' },
    picker('You give', mine, 'give', mine.find((l) => fitting.has(l.id))?.id, 'Choose an item'),
    picker('You get', available, 'want', '', 'No item, credits instead')),
  !mine.length && el('p', { class: 'meta' }, 'You have nothing listed yet. ', el('a', { href: '#/sell' }, 'List an item to trade it.')),
  creditChoice(),
  rememberedSpot(),
  purposeChips(),
  pickupChips(),
  el('p', { class: 'note bring' }, el('b', {}, 'What to bring'), ' ', BRING[need.material] ?? BRING.other),
  el('p', { class: 'note keep-in', role: 'note' }, el('b', {}, 'Keep it in SwapYard'), ' ', 'Reports and the trade record only cover trades accepted here.'),
  readChecks(),
  state.me.teen && el('p', { class: 'meta' }, 'You are 16 or 17: bring a trusted adult or friend to the meeting.'),
  sendOffer);
  offer.querySelector('.read-checks').before(offerCompare(offer, mine, available));
  return [
    heading(`Offer to ${need.owner}`, `They need ${materialWord(need.material)}, ${size(need)}.`),
    el('section', { class: 'offer-next', 'aria-label': translate('What happens next') }, el('p', { class: 'lede' }, 'What happens next'),
      el('ol', { class: 'next-steps' }, ['The owner reviews your offer.', 'You both accept and pick a public spot.', 'You meet and both confirm.'].map((t) => el('li', {}, t)))),
    liveSummary(offer, (d) => ({ give: titleOf(mine, d.give), get: titleOf(available, d.want), credits: creditsFrom(d) }), 'Your offer'),
  ];
}

async function counterPage(tradeId) {
  if (!state.me) return needSignIn();
  const t = (await api('/trades')).find((x) => x.id === tradeId);
  if (!t || t.status !== 'pending' || t.turn_id !== state.me.id) {
    return [heading('Counter offer'), empty('Nothing to counter', 'This offer is closed or waiting on the other person.', linkButton('Back to your trades', '#/trades', 'line'))];
  }
  const proposer = t.proposer_id === state.me.id;
  const themId = proposer ? t.recipient_id : t.proposer_id;
  const [own, theirs] = await Promise.all([api(`/users/${state.me.id}/listings`), api(`/users/${themId}/listings`)]);
  const sign = proposer ? 1 : -1;
  const mine = own.filter((l) => l.status === 'open');
  const available = theirs.filter((l) => l.status === 'open');
  const counter = form('offer sheet', (d) => run(() => api(`/trades/${t.id}/counter`, {
    giveListing: proposer ? d.mine : d.theirs, wantListing: proposer ? d.theirs : d.mine, credits: creditsFrom(d) * sign, spot: d.spot,
  }), 'Counter sent.', '#/trades'),
  el('div', { class: 'swap-columns' },
    picker('You give', mine, 'mine', proposer ? t.give_listing : t.want_listing, 'No item'),
    picker('You get', available, 'theirs', proposer ? t.want_listing : t.give_listing, 'No item')),
  creditChoice(t.credits * sign),
  spotPicker(t.spot),
  submit('Send counter', 'main'));
  return [
    heading('Counter offer', `Change the terms. ${proposer ? t.recipient : t.proposer} can then accept, decline or counter.`),
    liveSummary(counter, (d) => ({ give: titleOf(mine, d.mine), get: titleOf(available, d.theirs), credits: creditsFrom(d) })),
  ];
}

/* ---------- trades ---------- */

// Tap-to-fill openers about a public meetup. They never mention prices or money.
// One-tap notices. The text is fixed, goes through the normal chat, and never changes the trade itself.
const LEAVING_MSG = 'I am leaving now. I will be there in about 15 minutes.';
const LEAVING_HOURS = 2;
// True when this message is the leaving-now notice and is still fresh (under 2 hours old).
const leavingFresh = (m, now = Date.now()) => m.body === LEAVING_MSG && now - Number(m.created) < LEAVING_HOURS * 36e5 && now >= Number(m.created) - 6e4;
const TRADE_NOTICES = [['Leaving now, about 15 min', LEAVING_MSG], ['Running late', 'Sorry, I am running late. I will be there as soon as I can.'], ["Can't make it", "Sorry, I can't make it. Can we pick a new time at the same public spot?"]];
const QUICK_MESSAGES = ['Can we meet at the library entrance?', 'Is the school front office okay for the handoff?', 'I can meet in daylight at a public spot. What time works for you?', 'Running 10 minutes late', "I'm here", 'Could you send another photo of the item?', 'Picked up, thank you!'];
// Gentle hint only: never blocks sending. Matches phone numbers, links, WhatsApp/Telegram and PayPal-style off-site contact.
const QR_OR_TEXT = /\bqr\b|\bqr[- ]?code\b|\btexting\b|\bsms\b|\btext\s+(me|you)\b/i;
const offSite = (text) => flagOffApp(text) !== null || QR_OR_TEXT.test(String(text ?? ''));
const FLAG_NOTE = { code: 'Never share a verification code or PIN with anyone, even a trade partner.', deposit: 'Never pay a deposit or advance to hold an item. Check it at the public spot first.', private: 'This is an unusual request. Meet at a public spot instead, and use Report if something feels wrong.', staff: 'SwapYard staff never ask for codes or payments in chat. If someone says they are staff or offers "verification" or "purchase protection", do not pay or share anything.', pressure: 'Be wary of pressure to decide right now. Take your time and check the item at the public spot.', proxy: 'Someone else collecting the item is a common scam. Hand over the item only to the person you agreed the trade with, at the public spot.', extra: 'Overpayment is never part of a swap. Do not send extra money or refund a difference. Trade item for item.', move: 'This message asks to move off SwapYard. Chats outside the app are not covered by reports or blocks.' };
const OFFSITE_NOTE = 'Keep it in SwapYard. Chats outside the app are not covered by reports or blocks. Meet at the listed spot and never send money.';

// Gentle hint only: never blocks sending. Finds a clock time such as "6am", "9:30 pm" or "21:15" before 7am or after 8pm.
const ODD_HOUR_NOTE = 'That time is early or late. Daytime meetups at a public spot are safer.';
function oddHour(text) {
  const s = String(text);
  const hit = (h, m) => h < 7 || h > 20 || (h === 20 && m > 0);
  for (const x of s.matchAll(/\b(1[0-2]|[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b/gi)) {
    const h = (Number(x[1]) % 12) + (x[3].toLowerCase() === 'p' ? 12 : 0);
    if (hit(h, Number(x[2] ?? 0))) return true;
  }
  for (const x of s.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/gi)) if (hit(Number(x[1]), Number(x[2]))) return true;
  return /\bmidnight\b/i.test(s);
}

// Stored as a code by the server and shown translated, with the spot of this trade filled in.
const SPOT_REPLY = 'quick:spot';
const EXTRA_DAY_REPLY = 'quick:moreday';
const EXTRA_DAY_TEXT = 'I am giving you one more day to pick this up. The trade stays open.';
const SPOT_REPLY_TEXT = "Let's meet at our agreed public spot: {0}";

async function chatBox(t) {
  const list = await api(`/trades/${t.id}/messages`);
  // Shown while typing or when they send something off-site. Report files the last such message from them. "Got it" hides it for this trade on this device.
  const SEEN_KEY = `swapyard.offsiteSeen.${t.id}`;
  const themId = t.proposer_id === state.me.id ? t.recipient_id : t.proposer_id;
  const them = t.proposer_id === state.me.id ? t.recipient : t.proposer;
  const theirs = () => list.findLast((m) => m.sender_id !== state.me.id && offSite(m.body));
  const warn = el('div', { class: 'note offsite-warn', role: 'status', hidden: !theirs() || !!read(SEEN_KEY) },
    el('b', {}, 'Keep the chat in the app'),
    el('p', { class: 'meta' }, OFFSITE_NOTE),
    el('span', { class: 'row' },
      textButton('Report', () => { const m = theirs(); if (m) reportDialog('trade', t.id, themId, them, undefined, 'Unsafe or unwanted message:', m.body); }),
      textButton('Got it', () => { write(SEEN_KEY, true); warn.hidden = true; })));
  const input = el('input', { name: 'body', required: true, maxlength: 500, enterkeyhint: 'send', 'aria-label': 'Message', placeholder: 'Message' });
  const late = el('p', { class: 'note', role: 'status', hidden: !list.some((m) => oddHour(m.body)) }, ODD_HOUR_NOTE);
  input.addEventListener('input', () => { late.hidden = !(oddHour(input.value) || list.some((m) => oddHour(m.body))); });
  input.addEventListener('input', () => { warn.hidden = !!read(SEEN_KEY) || !(offSite(input.value) || theirs()); });
  const leaving = t.status === 'accepted' && list.findLast((m) => m.sender_id !== state.me.id && (leavingFresh(m) || leavingFresh({ ...m, body: m.body === translate(LEAVING_MSG) ? LEAVING_MSG : m.body })));
  // Recap of what both sides already agreed to, so nobody scrolls back through messages for it.
  const proposer = t.proposer_id === state.me.id;
  const net = t.credits * (proposer ? 1 : -1);
  const agreed = (label, title, credits) => el('p', { class: 'meta' }, label, ': ',
    el('span', { 'data-user': true }, title || ''),
    title && credits > 0 && ' + ', credits > 0 && creditsText(credits), !title && credits <= 0 && 'Nothing');
  const strip = t.status === 'accepted' && el('div', { class: 'note agreed' },
    el('b', {}, 'Agreed so far'),
    agreed('You give', proposer ? t.giveTitle : t.wantTitle, net),
    agreed('You get', proposer ? t.wantTitle : t.giveTitle, -net),
    state.spots[t.spot] && el('p', { class: 'meta' }, 'Meet at:', ' ', state.spots[t.spot]),
    t.pickup && PICKUPS[t.pickup] && el('p', { class: 'meta' }, 'Pickup', ': ', translate(PICKUPS[t.pickup])));
  // One-time rules reminder; once dismissed it stays hidden on this device.
  const RULES_KEY = 'swapyard.chatRulesSeen';
  const rules = t.status === 'accepted' && !read(RULES_KEY) && el('div', { class: 'note agreed chat-rules', role: 'note' },
    el('b', {}, 'Trade rules'),
    el('p', { class: 'meta' }, 'Keep the chat in the app, never send or ask for money, and meet in a public spot.', ' ', el('a', { href: '#/safety' }, 'Read the safety rules')),
    textButton('Got it', (e) => { write(RULES_KEY, true); e.target.closest('.chat-rules').remove(); }));
  return el('div', { class: 'chat-wrap' },
    rules,
    strip,
    leaving && el('p', { class: 'note', role: 'status' }, 'They are on their way, about 15 minutes. Please head to the public spot.'),
    el('div', { class: 'chat', 'data-lenis-prevent': true }, list.length
      ? list.flatMap((m) => {
        const mine = m.sender_id === state.me.id;
        const flag = mine ? null : flagOffApp(m.body);
        // The no-show note is written by the server, not typed by a person, so it can be translated.
        const system = m.body === NO_SHOW_NOTE;
        const spotReply = m.body === SPOT_REPLY;
        const bubble = m.body === EXTRA_DAY_REPLY
          ? el('p', { class: mine ? 'mine' : 'theirs', dir: 'auto' }, fill(EXTRA_DAY_TEXT))
          : spotReply
          ? el('p', { class: mine ? 'mine' : 'theirs', dir: 'auto' }, fill(SPOT_REPLY_TEXT, state.spots[t.spot] && translate(state.spots[t.spot])))
          : el('p', { class: mine ? 'mine' : 'theirs', 'data-user': system ? null : true, dir: 'auto' }, m.body);
        return [mine ? bubble : el('div', { class: 'msg-in' }, bubble,
          el('button', { type: 'button', class: 'text-btn msg-report', 'aria-label': 'Report message', title: 'Report message',
            onclick: () => reportDialog('trade', t.id, themId, them, undefined, 'Unsafe or unwanted message:', m.body) }, '...')),
        m.seen && el('small', { class: 'meta seen' }, 'Seen'),
        flag && el('p', { class: 'note chat-flag', role: 'note' }, FLAG_NOTE[flag], flag === 'staff' && [' ', el('a', { href: '#/safety' }, 'Read the safety rules')],
          flag === 'move' && [' ', textButton('Report', () => reportDialog('trade', t.id, themId, them, undefined, 'Unsafe or unwanted message:', m.body))])];
      })
      : el('p', { class: 'meta' }, 'Agree on a time. Do not share your address or phone number.')),
    // Extras sit in one closed section so Confirm and the message box stay near the top on a phone.
    t.status === 'accepted' && el('details', { class: 'more chat-more' }, el('summary', {}, 'Quick messages'),
    el('div', { class: 'row presets' }, el('span', { class: 'meta' }, 'Quick messages:'),
      QUICK_MESSAGES.map((m) => button(m, (e) => {
        const box = e.target.closest('.chat-wrap').querySelector('input[name=body]');
        box.value = translate(m);
        box.dispatchEvent(new Event('input'));
        box.focus();
      }, 'line'))),
    t.status === 'accepted' && el('div', { class: 'row presets trade-notices' }, el('span', { class: 'meta' }, 'Tell them:'),
      TRADE_NOTICES.map(([label, msg]) => button(label, () => run(() => api(`/trades/${t.id}/messages`, { body: translate(msg) }), 'Message sent. The trade stays open.'), 'line')),
      state.spots[t.spot] && button('Suggest our public spot', () => run(() => api(`/trades/${t.id}/messages`, { quick: 'spot' }), 'Message sent. The trade stays open.'), 'line'),
      el('span', { class: 'meta' }, 'This only sends a message. To call the trade off, use Cancel trade.')),
    // Three day choices fill the box with a plain request to move the meetup. The trader still edits and sends it, and the other side replies in chat.
    t.status === 'accepted' && el('div', { class: 'row presets day-ideas' }, el('span', { class: 'meta' }, 'Move to another day:'),
      [1, 2, 3].map((n) => {
        const label = new Date(Date.now() + n * 864e5).toLocaleDateString(language(), { weekday: 'long', month: 'short', day: 'numeric' });
        return button(label, (e) => {
          const box = e.target.closest('.chat-wrap').querySelector('input[name=body]');
          box.value = translate('Can we move our meetup to {0}, at the same public spot?').replace('{0}', label);
          box.dispatchEvent(new Event('input'));
          box.focus();
        }, 'line');
      })),
    // Every listed spot is public, so tapping one only fills the box. The trader can still edit it before sending.
    t.status === 'accepted' && el('div', { class: 'row presets spot-ideas' }, el('span', { class: 'meta' }, 'Suggested meeting spots:'),
      Object.keys(state.spots).map((k) => button(state.spots[k], (e) => {
        const box = e.target.closest('.chat-wrap').querySelector('input[name=body]');
        box.value = translate('Can we meet at {0}?').replace('{0}', translate(state.spots[k]));
        box.dispatchEvent(new Event('input'));
        box.focus();
      }, 'line'))),
    t.status === 'accepted' && (() => {
      // After the first download, a summary shows the time and spot, with a link to download the same file again.
      const summary = el('p', { class: 'meta meet-summary', role: 'status', hidden: true });
      let saved = null;
      const save = () => {
        const url = URL.createObjectURL(new Blob([saved], { type: 'text/calendar;charset=utf-8' }));
        const a = el('a', { href: url, download: `swapyard-trade-${t.id}.ics` });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      return el('div', { class: 'calendar-wrap' }, form('calendar-add row', (d) => {
        const text = buildIcs({ id: t.id, local: d.when, summary: translate('SwapYard meetup'), location: translate(state.spots[t.spot] ?? ''),
          description: translate('Meet only at the listed spot, in daylight, and tell someone you trust. Never send money.') });
        if (!text) return;
        saved = text;
        const at = new Date(d.when).toLocaleString(language(), { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        summary.replaceChildren(...fill('Meet at {0}, {1}', ltr(at), translate(state.spots[t.spot] ?? '')), ' ',
          textButton('Download again', save));
        summary.hidden = false;
        save();
      }, el('input', { type: 'datetime-local', name: 'when', required: true, 'aria-label': 'Meeting time' }), submit('Add to calendar', 'line')), summary);
    })()),
    warn, late,
    t.status === 'accepted' && form('send', (d) => run(() => api(`/trades/${t.id}/messages`, d)), input, submit('Send')));
}

const PICKUPS = { today: 'Today', week: 'This week', weekend: 'Weekend' };
const PURPOSES = { home_repair: 'Home repair', school_project: 'School project', garden: 'Garden', art_craft: 'Art or craft' };
const DECLINE_REASONS = { already_promised: 'Already promised to someone else', not_needed: 'Not what I need', too_far: 'Too far for me', different_size: 'Different size please', more_credits: 'Needs more credits', different_item: 'Prefers a different item', different_spot: 'Prefers a different meeting spot', item_gone: 'Item is no longer available' };

// Proposer's inline editor for the two fixed-list notes, shown only while the owner has not seen the offer.
function editNote(t, row) {
  let purpose = t.purpose || null, pickup = t.pickup || null;
  const chips = (list, key, get, set, legend) => el('fieldset', { class: 'purpose-chips' }, el('legend', {}, legend),
    el('div', { class: 'chips' }, Object.entries(list).map(([k, text]) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(get() === k), [`data-${key}`]: k,
      onclick: (e) => { set(get() === k ? null : k); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b.dataset[key] === get())); },
    }, text))));
  row.replaceChildren(
    chips(PURPOSES, 'purpose', () => purpose, (v) => { purpose = v; }, 'What I\'ll use it for (optional)'),
    chips(PICKUPS, 'pickup', () => pickup, (v) => { pickup = v; }, 'When can you pick up? (optional)'),
    button('Save note', () => run(() => api(`/trades/${t.id}/edit`, { purpose, pickup }), 'Note updated.', null, `trade-${t.id}`), 'main'));
}

// "Undo accept (7 min left)": the label refreshes at most every 30 seconds and the button leaves when the 10 minutes end.
// The timer stops by itself once the button is off the page (route change or redraw). The server still decides.
const UNDO_WINDOW_MS = 10 * 60 * 1000;
function undoAcceptButton(t, onUndo) {
  const left = () => (t.accepted_at ? t.accepted_at + UNDO_WINDOW_MS - Date.now() : 0);
  const draw = () => {
    const mins = Math.ceil(left() / 60000);
    return button(fill('Undo accept ({0} min left)', mins).join(''), onUndo, 'line');
  };
  if (left() <= 0) return null;
  let btn = draw();
  const tick = () => {
    if (!btn.isConnected) return;
    if (left() <= 0) { btn.remove(); return; }
    const next = draw();
    btn.replaceWith(next);
    btn = next;
    setTimeout(tick, Math.min(30000, Math.max(1000, left())));
  };
  setTimeout(tick, Math.min(30000, Math.max(1000, left())));
  return btn;
}

// One-time nudge per trade, remembered in this browser only.
function rateChipSeen(id, set) {
  try {
    const seen = JSON.parse(localStorage.getItem('swapyard-rate-chip') || '[]');
    if (!set) return seen.includes(id);
    localStorage.setItem('swapyard-rate-chip', JSON.stringify([...seen, id].slice(-200)));
  } catch { /* storage blocked */ }
  return false;
}

function expiresText(t) {
  const days = Math.max(1, Math.ceil((t.expires - Date.now()) / 864e5));
  return days === 1 ? 'Expires in 1 day' : `Expires in ${days} days`;
}

// Coarse gap between the two items on an accepted trade; the server sends only the bucket.
const APART = { lt5: ['Items are under {0} apart', 5], lt10: ['Items are under {0} apart', 10], lt25: ['Items are under {0} apart', 25], gte25: ['Items are {0} or more apart', 25] };
async function tradeRow(t) {
  const proposer = t.proposer_id === state.me.id;
  const them = proposer ? t.recipient : t.proposer;
  const themId = proposer ? t.recipient_id : t.proposer_id;
  const net = t.credits * (proposer ? 1 : -1);
  const side = (title, look, credits) => {
    const l = look;
    return el('div', { class: 'side' },
      el('span', { class: 'pick-art' }, l ? art(l) : null),
      el('b', {}, title || credits > 0 ? [title && typed(title), title && credits > 0 && ' + ', credits > 0 && el('bdi', {}, creditsText(credits))] : 'Nothing'));
  };
  const confirmed = proposer ? t.proposer_received : t.recipient_received;
  const copyRow = () => {
    const box = el('div');
    return el('div', { class: 'row' }, textButton('Copy meeting spot', () => copyText(translate(state.spots[t.spot]), 'Meeting spot copied.', box)), box);
  };
  const act = (name, done) => run(() => api(`/trades/${t.id}/${name}`, {}), done, null, `trade-${t.id}`);
  const act2 = (name, body, done) => run(() => api(`/trades/${t.id}/${name}`, body), done, null, `trade-${t.id}`);
  const mineTurn = t.status === 'pending' && t.turn_id === state.me.id;
  // Read-only recap of the terms in front of you, shown above Accept. Uses the trade data already loaded.
  const recap = () => {
    const give = proposer ? t.giveTitle : t.wantTitle;
    const get = proposer ? t.wantTitle : t.giveTitle;
    const line = (name, title, credits) => el('p', { class: 'recap-line' }, el('b', {}, name), ' ',
      title || credits > 0 ? [title && typed(title), title && credits > 0 && ' + ', credits > 0 && creditsText(credits)] : 'Nothing');
    return el('section', { class: 'note recap', 'aria-label': translate('Offer summary') }, el('b', {}, 'Offer summary'),
      line('You get', get, -net), line('You give', give, net),
      el('p', { class: 'recap-line' }, el('b', {}, 'Meet at:'), ' ', state.spots[t.spot]),
      el('p', { class: 'recap-line' }, 'Accepting locks both items. Nothing changes hands until you both confirm.'));
  };
  const label = { pending: mineTurn ? 'Your move' : fill('Waiting for {0}', who(them)), accepted: 'Accepted, meet up', completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired' }[t.status];
  // Steps reached so far; the next one is "now". Declined and cancelled trades show only their status.
  const reached = { pending: 0, accepted: t.proposer_received || t.recipient_received ? 3 : 2, completed: 4 }[t.status];
  const steps = reached !== undefined && el('ol', { class: 'steps' }, ['Offer', 'Accepted', 'Met', 'Done'].map((name, i) =>
    el('li', { class: i < reached ? 'done' : i === reached ? 'now' : null, 'aria-current': i === reached ? 'step' : null }, name)));
  const rated = Boolean(t.myRating);
  return el('article', { class: 'trade', 'data-card': true, 'data-id': `trade-${t.id}` },
    el('header', {}, el('h3', {}, fill('Trade with {0}', who(them))), el('span', { class: `status ${t.status}` }, label)),
    t.unread > 0 && el('p', { class: 'note', role: 'status' }, t.unread === 1 ? '1 new message' : fill('{0} new messages', t.unread)),
    steps,
    t.purpose && PURPOSES[t.purpose] && t.recipient_id === state.me.id && el('p', { class: 'meta', 'data-purpose-note': true }, el('b', {}, 'What I\'ll use it for'), ': ', translate(PURPOSES[t.purpose])),
    t.pickup && PICKUPS[t.pickup] && el('p', { class: 'meta', 'data-pickup-note': true }, el('b', {}, 'Pickup'), ': ', translate(PICKUPS[t.pickup])),
    t.proposerFollowThrough && el('p', { class: 'meta', 'data-follow-through': true }, fill('{0} of {1} handoffs completed', ltr(t.proposerFollowThrough.done), ltr(t.proposerFollowThrough.total))),
    nextStep(t, mineTurn, confirmed, them) && el('p', { class: 'meta', 'data-next-step': true }, nextStep(t, mineTurn, confirmed, them)),
    t.seenByOwner && el('p', { class: 'meta', 'data-seen-by-owner': true }, translate('Seen by owner')),
    t.status === 'pending' && t.waitingDays >= 2 && el('p', { class: 'meta', 'data-waiting': true }, fill('This offer has waited {0} days for a reply.', ltr(t.waitingDays))),
    t.status === 'pending' && proposer && t.waitingDays >= 5 && el('div', { class: 'note', 'data-no-answer': true },
      el('p', {}, 'No answer yet'),
      el('div', { class: 'row' },
        textButton('See similar', () => { state.filter = t.wantLook && t.wantLook.material ? { material: t.wantLook.material } : {}; location.hash = '#/'; }),
        t.canEdit && textButton('Withdraw offer', () => act('withdraw', 'Offer withdrawn.')))),
    confirmNote(t, confirmed, them),
    el('div', { class: 'swap' },
      el('div', {}, el('p', { class: 'meta' }, 'You give'), side(proposer ? t.giveTitle : t.wantTitle, proposer ? t.giveLook : t.wantLook, net)),
      el('div', {}, el('p', { class: 'meta' }, 'You get'), side(proposer ? t.wantTitle : t.giveTitle, proposer ? t.wantLook : t.giveLook, -net))),
    el('p', { class: 'meta' }, 'Meet at:', ' ', state.spots[t.spot]),
    t.apart && APART[t.apart] && el('p', { class: 'meta', 'data-apart': true }, fill(APART[t.apart][0], ltr(distanceText(APART[t.apart][1])))),
    ['pending', 'accepted', 'completed'].includes(t.status) && el('div', { class: 'row' }, textButton('Share trade status', () => shareTrade(t, proposer, net))),
    ['pending', 'accepted', 'completed'].includes(t.status) && el('div', { id: 'share-box' }),
    t.status === 'accepted' && state.spots[t.spot] && tellFriendRow(t, proposer),
    t.status === 'accepted' && state.spots[t.spot] && findUsCard(t, copyRow()),
    t.status === 'accepted' && runThroughCard(),
    t.status === 'accepted' && handoffCard(t, proposer, them, net),
    t.status === 'declined' && proposer && DECLINE_REASONS[t.decline_reason] && el('p', { class: 'note' }, translate('Declined: {0}').replace('{0}', translate(DECLINE_REASONS[t.decline_reason]))),
    t.wish_id && el('p', { class: 'note' }, 'Gift to a teacher. Nothing is traded back.'),
    mineTurn && recap(),
    mineTurn && el('div', { class: 'row' }, button('Accept', () => act('accept', 'Accepted. Items are locked.'), 'main'),
      !t.wish_id && linkButton('Counter', `#/counter/${t.id}`, 'line'), button('Decline', (e) => {
        const row = e.currentTarget.closest('.row');
        row.replaceChildren(el('p', { class: 'meta' }, 'Why are you declining?'),
          ...Object.entries(DECLINE_REASONS).slice(0, 4).map(([code, text]) => button(text, () => act2('decline', { reason: code }), 'line')),
          button('Decline without a reason', () => act('decline'), 'line'));
      }, 'line')),
    t.status === 'pending' && el('p', { class: 'meta' }, expiresText(t)),
    t.status === 'expired' && proposer && !t.wish_id && button('Send again', () => run(() => api('/trades', {
      recipientId: t.recipient_id, wantListing: t.want_listing, giveListing: t.give_listing, credits: t.credits, spot: t.spot,
    }), 'Offer sent again.', null, `trade-${t.id}`), 'line'),
    // Expired or withdrawn: open the offer form again with the same choices. The listing must still be open, and nothing is sent until they tap Offer.
    (t.status === 'expired' || (t.status === 'declined' && !t.decline_reason)) && proposer && !t.wish_id && t.want_listing && textButton('Make the same offer again', async () => {
      try {
        const live = (await api(`/listings/${t.want_listing}`)).item;
        if (live.status !== 'open' || live.hold) return toast(translate('That item is not open for offers right now.'), true);
        sessionStorage.setItem(AGAIN_KEY, JSON.stringify({ want: t.want_listing, give: t.give_listing, credits: t.credits, spot: t.spot }));
      } catch (e) { return toast(e.status === 404 ? translate('That item is not open for offers right now.') : e.message, true); }
      location.hash = `#/item/${t.want_listing}`;
    }),
    t.status === 'pending' && proposer && !mineTurn && !t.canEdit && t.seenByOwner && el('p', { class: 'meta', 'data-locked-note': true }, 'The owner has seen this offer. It can no longer be edited or withdrawn.'),
    t.canEdit && el('div', { class: 'row', 'data-edit-row': true }, textButton('Edit note', (e) => editNote(t, e.currentTarget.closest('.row')))),
    t.canEdit && !(t.waitingDays >= 5) && textButton('Withdraw offer', () => act('withdraw', 'Offer withdrawn.')),
    t.status === 'accepted' && [
      // One fold for the safety notes: the main rule stays visible as the summary, the tips and reminder open on tap.
      el('details', { class: 'note safety-fold' },
        el('summary', {}, 'Meet only at the listed spot, in daylight, and tell someone you trust. Never send money.'),
        el('b', {}, 'Safe meeting tips'),
        el('ul', {}, ['Bring a friend if the item is heavy.', 'Meet in daylight at a public spot.', 'Never pay or send codes up front.'].map((x) => el('li', {}, x))),
        !confirmed && el('p', { class: 'meta' }, 'Reminder: hand over only in a public place. Confirm after you have the item in your hands.')),
      t.theirStatus && el('p', { class: 'note meet-status', role: 'status' }, fill(t.theirStatus === 'arrived' ? '{0} has arrived.' : '{0} is on the way.', who(them)),
        ' ', el('span', { class: 'meta' }, new Date(t.theirStatusAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
      el('div', { class: 'row' },
        button('On my way', () => act2('status', { status: 'onway' }, 'Status shared. No location is sent.'), 'line'),
        button('I have arrived', () => act2('status', { status: 'arrived' }, 'Status shared. No location is sent.'), 'line')),
      t.myStatus && el('p', { class: 'meta' }, t.myStatus === 'arrived' ? 'You said: I have arrived.' : 'You said: On my way.'),
      el('p', { class: 'meta' }, `This only lets ${noDot(them)} know. It does not replace confirming the handoff.`),
      !confirmed && el('fieldset', { class: 'ticks' }, el('legend', { class: 'meta' }, 'Item checked'),
        ['It works', 'It is complete', 'It matches the description'].map((text) =>
          el('label', { class: 'tick' }, el('input', { type: 'checkbox', onchange: (e) => {
            const box = e.target.closest('.trade');
            const ready = [...box.querySelectorAll('.ticks input')].every((i) => i.checked);
            box.querySelector('[data-confirm]').disabled = !ready;
            const hint = box.querySelector('.tick-hint'); if (hint) hint.hidden = ready;
          } }), el('span', {}, text)))),
      !confirmed && el('p', { class: 'meta tick-hint' }, 'Tick all three first'),
      el('div', { class: 'row' },
        confirmed ? el('span', { class: 'meta' }, `You confirmed. Waiting for ${noDot(them)}.`)
          : button('I received my side', () => { if (confirm(translate('Confirm only after the handoff happened. This cannot be undone.'))) act('received'); }, 'main', { 'data-confirm': true, disabled: true }),
        t.turn_id === state.me.id && !t.proposer_received && !t.recipient_received && undoAcceptButton(t, () => act('undo', 'Back to pending. Items unlocked.')),
        !t.proposer_received && !t.recipient_received && (t.quietSince
          ? button('No reply, cancel trade', () => run(() => api(`/trades/${t.id}/cancel`, { reason: 'no-reply' }), 'Cancelled. Items unlocked.', null, `trade-${t.id}`), 'main')
          : button('Cancel trade', () => act('cancel', 'Cancelled. Items unlocked.'), 'line')),
      ),
      !t.proposer_received && !t.recipient_received && el('details', { class: 'comfort', 'data-comfort': true },
        el('summary', {}, "I'm not comfortable"),
        el('p', { class: 'meta' }, 'Pick a reason. The trade is cancelled with no mark on your record and held credits go back. Only SwapYard safety sees your choice.'),
        el('div', { class: 'chips', role: 'group', 'aria-label': "I'm not comfortable" }, COMFORT_CHIPS.map(([why, text]) =>
          el('button', { type: 'button', class: 'chip', 'data-why': why, onclick: () => run(() => api(`/trades/${t.id}/cancel`, { reason: 'uncomfortable', why }), 'Cancelled with no penalty. Items unlocked.', null, `trade-${t.id}`) }, text)))),
      t.quietSince && el('p', { class: 'meta' }, `Quiet for ${Math.floor((Date.now() - t.quietSince) / 86400000)} days`),
      !t.proposer_received && !t.recipient_received && el('div', { class: 'row trade-noshow' },
        t.ownerNoShowAt && Date.now() >= t.ownerNoShowAt && !t.proposer_received && !t.recipient_received && button('They did not show - make it available again', () => {
          if (confirm(translate('Cancel this trade and make your item available again? The other person is told.'))) act('owner-no-show', 'Trade cancelled. Your item is available again.');
        }, 'line'),
        t.ownerNoShowAt && !t.extraDayGiven && Date.now() >= t.ownerNoShowAt && button('Give one more day', () => run(() => api(`/trades/${t.id}/messages`, { quick: 'moreday' }), 'Message sent. The trade stays open.', null, `trade-${t.id}`), 'line'),
        t.extraDayGiven && Date.now() < t.ownerNoShowAt && el('p', { class: 'meta' }, 'You gave one more day. You can make your item available again after that.'),
        !t.proposer_received && !t.recipient_received && button('Report no-show', () => {
          if (confirm(translate('Report a no-show? The trade is cancelled, held credits go back to their owners and the other person is told.'))) act('no-show', 'Reported as a no-show. Trade cancelled, held credits released.');
        }, 'line')),
    ],
    t.status === 'completed' && !t.myRating && t.completedAt && Date.now() - t.completedAt > 7 * 864e5 && !rateChipSeen(t.id) && el('div', { class: 'row' },
      el('button', { type: 'button', class: 'chip', onclick: (e) => {
        rateChipSeen(t.id, true);
        const star = document.getElementById(`rate-${t.id}`)?.querySelector('button');
        e.currentTarget.parentElement.remove();
        star?.scrollIntoView({ block: 'center' }); star?.focus();
      } }, 'Rate your swap')),
    t.status === 'completed' && t.reportUntil && Date.now() < t.reportUntil && el('div', { class: 'row' },
      el('span', { class: 'meta' }, translate('You can report a problem with this swap for {0} more hours.').replace('{0}', Math.ceil((t.reportUntil - Date.now()) / 36e5))),
      button('Report a problem', () => reportDialog('trade', t.id, themId, them), 'line')),
    t.status === 'completed' && (t.myRating
      ? el('div', {}, el('p', { class: 'meta' }, `You rated ${them} ${t.myRating} of 5 stars.`),
        t.myRatingCounted === false && el('p', { class: 'meta' }, translate('Your rating counts once they rate too, or after 14 days.')))
      : el('div', { class: 'row', id: `rate-${t.id}` },
        t.rateDaysLeft !== null && t.rateDaysLeft !== undefined && el('p', { class: 'meta' }, t.rateDaysLeft > 0
          ? translate('Rate within 7 days while it is fresh: {0} days left.').replace('{0}', t.rateDaysLeft)
          : translate('No feedback left yet. You can still rate any time.')),
        el('span', { class: 'meta' }, `Rate ${them}:`),
        [1, 2, 3, 4, 5].map((n) => button(`${n} ${n === 1 ? 'star' : 'stars'}`, () => act2('rate', { stars: n }, 'Thanks for rating.'), 'line')))),
    ['accepted', 'completed', 'cancelled'].includes(t.status) && await chatBox(t),
    el('details', { class: 'more' }, el('summary', {}, 'Report trade'),
      el('div', { class: 'row' }, textButton('Report trade', () => reportDialog('trade', t.id, themId, them)), textButton('Block trader', () => blockUser(themId, them)))));
}

// A plain note for a friend: items and public spot only. No address, no email, no name.
function tellFriendRow(t, proposer) {
  const box = el('div');
  const tell = async () => {
    const give = (proposer ? t.giveTitle : t.wantTitle) || translate('nothing');
    const get = (proposer ? t.wantTitle : t.giveTitle) || translate('nothing');
    const parts = [give, get, translate(state.spots[t.spot])];
    const text = translate('I am swapping {0} for {1} on SwapYard. We meet at a public spot: {2}. Please check in with me afterwards.').replace(/\{(\d)\}/g, (_, i) => parts[i]);
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; /* otherwise fall back to copying */ }
    }
    await copyText(text, 'Summary copied.', box);
  };
  return el('div', { class: 'row' }, textButton('Tell a friend', tell), box);
}

// Copy text to the clipboard. With no clipboard access, show it in a read-only box to copy by hand.
async function copyText(text, doneKey, box) {
  try {
    await navigator.clipboard.writeText(text);
    toast(doneKey);
    announce(translate(doneKey));
  } catch {
    const area = el('textarea', { class: 'share-text', readonly: true, rows: 4, dir: 'auto', 'aria-label': translate('Copy this text:') }, text);
    area.value = text;
    box.replaceChildren(el('label', { class: 'note' }, translate('Copy this text:'), area));
    area.focus();
    area.select();
  }
}

// Each side's item with size and weight, so both know what to carry. Items come from the trade; nothing is guessed.
const RUNTHROUGH_KEY = 'swapyard-runthrough-seen';
// Plain maps link for the kind of public spot the trade uses. It searches the place type, so no address or location is ever sent.
function findUsCard(t, copy) {
  const name = translate(state.spots[t.spot]);
  return el('section', { class: 'find-us', 'aria-label': translate('How to find us') },
    el('h4', {}, 'How to find us'),
    el('p', {}, name),
    WATCHED_SPOTS.includes(t.spot) && el('p', { class: 'meta' }, 'Usually staffed or camera-covered'),
    el('p', { class: 'meta' }, 'Agree the exact place in the chat. Never share a home address.'),
    el('div', { class: 'row' }, el('a', { class: 'btn btn-line', href: `https://www.openstreetmap.org/search?query=${encodeURIComponent(name)}`, target: '_blank', rel: 'noopener noreferrer' }, translate('Find one on the map')), copy));
}

function runThroughCard() {
  let seen = false;
  try { seen = localStorage.getItem(RUNTHROUGH_KEY) === '1'; } catch { /* storage blocked: show the card */ }
  if (seen) return null;
  const card = el('section', { class: 'runthrough', 'aria-label': translate('Run through') },
    el('h4', {}, 'Run through'),
    el('ol', {}, el('li', {}, 'Meet in a public place.'), el('li', {}, 'Check the item before you hand anything over.'), el('li', {}, 'Both of you confirm in the app.')),
    button('Got it', () => {
      try { localStorage.setItem(RUNTHROUGH_KEY, '1'); } catch { /* ignore */ }
      card.remove();
    }, 'line'));
  return card;
}
function handoffCard(t, proposer, them, net) {
  const mine = proposer ? t.giveLook : t.wantLook;
  const theirs = proposer ? t.wantLook : t.giveLook;
  const myCredits = net > 0 ? net : 0;
  const theirCredits = net < 0 ? -net : 0;
  const detail = (l, credits) => {
    const bits = l ? [l.title, [size(l), l.pounds != null && weightText(l.pounds)].filter(Boolean).join(', ')].filter(Boolean) : [];
    const text = bits.length > 1 ? `${bits[0]} (${bits[1]})` : bits[0] ?? '';
    return [text, credits > 0 && translate(creditsText(credits))].filter(Boolean).join(` ${translate('plus')} `) || translate('nothing');
  };
  const mineText = detail(mine, myCredits);
  const theirText = detail(theirs, theirCredits);
  const lines = [translate('You bring {0}').replace('{0}', mineText), translate('{0} brings {1}').replace('{0}', them).replace('{1}', theirText)];
  const box = el('div');
  return el('div', { class: 'note tips', 'data-handoff': true },
    el('b', {}, 'Who brings what'),
    el('ul', { class: 'bring-list' }, [[mine, mineText, 'You bring {0}', null], [theirs, theirText, '{0} brings {1}', them]].map(([l, text, key, name]) => {
      // Photo thumbnail plus the sentence; names sit in <bdi> so Arabic and German names keep their direction.
      // The size ("30 in × 5 in") gets its own left-to-right, no-wrap <bdi> so Arabic does not reorder or split it.
      const sz = l && size(l);
      const rich = () => { const at = sz ? text.indexOf(sz) : -1; return at < 0 ? typed(text) : el('bdi', { 'data-user': true, dir: 'auto' }, text.slice(0, at), el('bdi', { dir: 'ltr', class: 'bring-size' }, sz), text.slice(at + sz.length)); };
      const parts = translate(key).split(/(\{\d\})/).map((p) => (key.startsWith('{0}') ? (p === '{0}' ? who(name) : p === '{1}' ? rich() : p) : (p === '{0}' ? rich() : p)));
      return el('li', { dir: 'auto' }, el('span', { class: 'pick-art bring-art' }, l ? art(l) : null), el('span', { class: 'bring-text' }, parts));
    })),
    el('div', { class: 'row' }, textButton('Copy list', () => copyText(lines.join('\n'), 'List copied.', box))), box,
    el('div', { class: 'check-item', 'data-check-item': true },
      el('b', {}, 'Check the item before you hand anything over.'),
      el('p', { class: 'meta' }, 'Not what the listing showed? Do not confirm. Tell us what is different.'),
      el('div', { class: 'row' }, textButton('Item differs from listing', () => reportDialog('trade', t.id, proposer ? t.recipient_id : t.proposer_id, them, ['Listing not as described', 'Wrong photos', 'Prohibited item'], translate('Listing not as described') + ': ')))));
}

// A neutral line for a friend or parent: public spot, date, items, status. No names, phone, address or email.
async function shareTrade(t, proposer, net) {
  const part = (title, credits) => [title, credits > 0 && translate(creditsText(credits))].filter(Boolean).join(` ${translate('plus')} `) || translate('nothing');
  const status = translate({ pending: 'Pending', accepted: 'Accepted', completed: 'Completed' }[t.status]);
  const when = new Date(t.created).toLocaleDateString(language(), { year: 'numeric', month: 'short', day: 'numeric' });
  const parts = [part(proposer ? t.giveTitle : t.wantTitle, net), part(proposer ? t.wantTitle : t.giveTitle, -net), translate(state.spots[t.spot] ?? ''), when, status];
  const line = translate('SwapYard trade. I give {0} and get {1}. Meet at: {2}. Started: {3}. Status: {4}.').replace(/\{(\d)\}/g, (_, i) => parts[i]);
  try {
    await navigator.clipboard.writeText(line);
    toast('Trade status copied.');
    announce(translate('Trade status copied.'));
  } catch {
    // No clipboard access: show the line in a read-only box the trader can select and copy by hand.
    const box = $('share-box');
    if (!box) { linkToast = `${translate('Copy this trade status:').trim()} ${line}`; toast(linkToast); return; }
    const field = el('textarea', { class: 'share-text', readonly: true, rows: 5, dir: 'auto', 'aria-label': translate('Copy this trade status:') }, line);
    field.value = line;
    box.replaceChildren(el('label', { class: 'note' }, translate('Copy this trade status:'), field));
    field.focus();
    field.select();
  }
}

// After one side taps confirm, a plain 48-hour note for both. Nothing completes or cancels by itself.
function confirmNote(t, confirmed, name) {
  if (t.status !== 'accepted' || !t.confirmDueAt) return null;
  const them = String(name).replace(/\.+$/, '');
  const late = Date.now() > t.confirmDueAt;
  const text = late ? 'More than 48 hours have passed. Message {0}, or report the trade if something went wrong.'
    : confirmed ? 'You confirmed. {0} has 48 hours to confirm too. Nothing completes by itself.'
      : '{0} confirmed. Please confirm within 48 hours once you have your side. Nothing completes by itself.';
  return el('p', { class: 'meta confirm-note', role: 'status' }, translate(text).replace('{0}', them));
}

// One plain line saying whose move it is, from the existing status. It changes no rules.
function nextStep(t, mineTurn, confirmed, name) {
  const them = String(name).replace(/\.+$/, ''); // "Riley C." would otherwise end the sentence with two periods
  if (t.status === 'pending') return mineTurn ? 'Next step for you: accept, counter or decline this offer.' : `Next step: wait for ${them} to accept, counter or decline.`;
  if (t.status === 'accepted') return confirmed ? `Next step: wait for ${them} to confirm too.` : `Next step for you: meet ${them} at the public spot, check the item, then confirm.`;
  if (t.status === 'completed' && !t.myRating) return `Next step for you: rate ${them}.`;
  return null;
}

// "Your move" means the trade is waiting for something only you can do.
function groupOf(t) {
  const confirmed = t.proposer_id === state.me.id ? t.proposer_received : t.recipient_received;
  if (t.status === 'pending') return t.turn_id === state.me.id ? 'Your move' : 'Waiting';
  if (t.status === 'accepted') return confirmed ? 'Waiting' : 'Your move';
  return 'Done';
}

// First-time help in the empty trades list. Dismissal is remembered in this browser only.
const SWAP_HELP_KEY = 'swapyard-swap-help-hidden';
function swapHelp() {
  try { if (localStorage.getItem(SWAP_HELP_KEY)) return null; } catch { /* storage blocked: show it */ }
  const box = el('section', { class: 'note swap-help' }, el('b', {}, 'How a swap works'),
    el('ol', {}, ['Send or accept an offer. Both sides must agree.', 'Meet at a public spot in daylight.', 'Both confirm the handoff. Then rate each other.'].map((x) => el('li', {}, x))),
    textButton('Got it', () => {
      try { localStorage.setItem(SWAP_HELP_KEY, '1'); } catch { /* ignore */ }
      box.remove();
    }));
  return box;
}

async function tradesPage() {
  if (!state.me) return needSignIn();
  const list = await api('/trades');
  const sets = { Active: ['Your move', 'Waiting'], 'Waiting for me': ['Your move'], Done: ['Done'] };
  const count = (key) => list.filter((t) => sets[key].includes(groupOf(t))).length;
  let current = count('Waiting for me') ? 'Waiting for me' : count('Active') ? 'Active' : count('Done') ? 'Done' : 'Active';
  // Remember the chip for this browser session only.
  try { const saved = sessionStorage.getItem('swapyard-trades-chip'); if (saved && sets[saved]) current = saved; } catch { /* storage blocked */ }
  const body = el('div', { 'aria-live': 'polite' });
  const bar = el('div', { class: 'trades-filter', role: 'group', 'aria-label': 'Filter trades' });
  const draw = async () => {
    bar.replaceChildren(...Object.keys(sets).map((key) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(key === current),
      onclick: () => { current = key; try { sessionStorage.setItem('swapyard-trades-chip', key); } catch { /* storage blocked */ } draw(); },
    }, `${translate(key)} (${count(key)})`)));
    const groups = await Promise.all(sets[current].map(async (name) => {
      const rows = await Promise.all(list.filter((t) => groupOf(t) === name).map((t) => tradeRow(t)));
      return rows.length > 0 && el('section', { class: 'trade-group' }, el('h2', {}, name), el('div', { class: 'trades' }, rows));
    }));
    body.replaceChildren(...(groups.some(Boolean) ? groups.filter(Boolean) : [empty('Nothing here', 'Trades in this group show up here.', linkButton('Browse listings', '#/', 'line'))]));
  };
  await draw();
  return [heading('Your trades', 'Both sides accept. Both sides confirm the handoff.'),
    list.length ? [bar, body] : [swapHelp(), empty('No trades yet', 'Offers you send or receive show up here.', linkButton('Browse listings', '#/', 'main'))]];
}

/* ---------- project mode ---------- */

const PRESETS = {
  Birdhouse: [['wood', 8, 5, '', 4], ['wood', 6, 5, '', 2]],
  'Small shelf': [['wood', 18, 5, '', 1], ['wood', 6, 5, '', 2]],
  'Rope planter': [['rope', 80, '', '', 1], ['wood', 6, 6, '', 1]],
  'Tote bag': [['fabric', 20, 16, '', 2], ['rope', 24, '', '', 2]],
};

// Presets are written in inches; the fields show the chosen unit.
const fieldNumber = (inches) => (inches === '' ? '' : inchesForField(inches));

function projectPage() {
  if (!state.me) return needSignIn();
  const rows = el('div', { class: 'pieces' });
  const results = el('div', { 'aria-live': 'polite' });
  const addRow = ([material, length, width, thickness, count] = [state.materials[0], '', '', '', 1]) => {
    const row = el('div', { class: 'piece fields' },
      select('Material', 'material', materialOptions(), material),
      field(lbl('Length (in)'), 'length', { type: 'number', step: 'any', min: 0.1, inputmode: 'decimal', required: true, value: fieldNumber(length) }),
      field(lbl('Width (in)'), 'width', { type: 'number', step: 'any', min: 0.1, inputmode: 'decimal', value: fieldNumber(width) }),
      field(lbl('Thickness (in)'), 'thickness', { type: 'number', step: 'any', min: 0.01, inputmode: 'decimal', value: fieldNumber(thickness) }),
      field('How many', 'count', { type: 'number', min: 1, max: 12, inputmode: 'numeric', required: true, value: count }),
      textButton('Remove', () => row.remove()));
    rows.append(row);
  };
  addRow();
  const search = form('sheet', async () => {
    progress.start();
    try {
      toast('');
      const pieces = [...rows.children].map((row) => Object.fromEntries([...row.querySelectorAll('input, select')].map((i) => [i.name, i.value])));
      const plan = await api('/project', { pieces });
      results.replaceChildren(
        el('h2', {}, `Found ${plan.found} of ${plan.total} pieces`),
        plan.widened && el('p', { class: 'note' }, 'Nothing nearby yet, so these are listings from anywhere.'),
        el('p', { class: 'meta' }, 'One listing can supply several pieces. This is an area estimate, so check sizes with the owner.'),
        el('div', { class: 'grid' }, plan.pieces.map((p, i) => (p.listing ? (plan.pieces.findIndex((q) => q.listing?.id === p.listing.id) === i
          ? el('div', {}, listingCard(p.listing), plan.pieces.filter((q) => q.listing?.id === p.listing.id).length > 1
            ? el('p', { class: 'meta' }, `Supplies ${plan.pieces.filter((q) => q.listing?.id === p.listing.id).length} of your pieces.`) : null)
          : null)
          : el('div', { class: 'empty' }, el('h3', {}, `Missing: ${materialWord(p.material)}`), el('p', {}, size(p)),
            button('Post a wanted ad', () => run(() => api('/needs', { material: p.material, length: p.length, width: p.width, thickness: p.thickness, note: 'For a project' }, true), 'Wanted ad posted.', '#/wanted'), 'line'))))));
      results.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' });
    } catch (e) {
      toast(e.message, true);
    } finally {
      progress.done();
    }
  }, rows, el('div', { class: 'row' }, button('Add a piece', () => addRow(), 'line'), submit('Find my pieces', 'hot')));
  const presets = el('div', { class: 'row presets' }, el('span', { class: 'meta' }, 'Start from:'),
    Object.entries(PRESETS).map(([name, list]) => button(name, () => { rows.replaceChildren(); list.forEach(addRow); results.replaceChildren(); }, 'line')));
  return [heading('Build a project', 'List the pieces you need. We look across everyone\u2019s listings. A large board can supply several pieces.'), presets, search, results];
}

/* ---------- teacher wishlists ---------- */

// Suggestions appear as you type. Typing a school that is not listed still works.
function schoolSearch() {
  const wrap = field('Which school do you work for?', 'school', { required: true, maxlength: 100, autocomplete: 'off', placeholder: 'Start typing your school' });
  const input = wrap.querySelector('input');
  const list = el('ul', { class: 'suggest', 'aria-live': 'polite' });
  let timer;
  let latest = 0;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const ticket = ++latest;
    timer = setTimeout(async () => {
      const { results } = await api(`/schools?q=${encodeURIComponent(input.value)}`).catch(() => ({ results: [] }));
      if (ticket !== latest) return;
      list.replaceChildren(...results.map((s) => el('li', {}, el('button', {
        type: 'button',
        onclick: () => { input.value = `${s.name}, ${s.city}, ${s.state}`.slice(0, 100); list.replaceChildren(); },
      }, el('b', {}, s.name), el('span', {}, ` ${s.city}, ${s.state}`)))));
    }, 200);
  });
  return el('div', { class: 'school-search' }, wrap, list);
}

async function teachersPage() {
  if (!state.me) return needSignIn();
  const [me, list] = await Promise.all([api('/teacher'), api('/wishes')]);

  const applyForm = () => form('sheet fields', (d) => run(async () => {
    const r = await api('/teacher/apply', d);
    state.teacherCode = r.devCode;
  }, state.demo ? 'Demo mode filled in your school code.' : 'Enter the code sent to your school email.'),
  el('p', { class: 'wide' }, el('b', {}, 'Teacher verification, 3 steps:'), ' ', 'school email code, staff page check by an admin, then approval. Adults only.'),
  el('p', { class: 'wide note' }, 'Open to teachers anywhere. School emails ending in .edu, .ac.xx, .edu.xx or .sch.uk, US district emails and universities on a public list are accepted. Any other school can use Request my school below, and an admin checks it.'),
  field('School email', 'schoolEmail', { type: 'email', required: true, placeholder: 'name@district.k12.nc.us' }),
  schoolSearch(),
  field('Link to your school staff page', 'staffPage', { type: 'url', required: true, placeholder: 'https://' }),
  el('div', { class: 'wide' }, submit('Send school code')));

  const requestForm = () => el('details', { class: 'teacher-join' }, el('summary', {}, 'My school email is not accepted: Request my school'),
    form('sheet fields', (d) => run(() => api('/teacher/school', d), 'Request sent. An admin will check your school.'),
      field('Your school email', 'schoolEmail', { type: 'email', required: true }),
      schoolSearch(),
      field('School website', 'website', { type: 'url', required: true, placeholder: 'https://' }),
      el('div', { class: 'wide' }, submit('Request my school'))));

  const panel = {
    none: () => [applyForm(), requestForm()],
    rejected: () => [el('p', { class: 'note' }, 'Your last application was not approved. You can apply again.'), applyForm(), requestForm()],
    email: () => form('sheet fields', (d) => run(() => api('/teacher/confirm', d), 'School email confirmed. An admin will check your staff page.'),
      field('6-digit school code', 'code', { required: true, inputmode: 'numeric', value: state.teacherCode }),
      el('div', { class: 'wide' }, submit('Confirm school email'))),
    review: () => el('p', { class: 'note' }, `Waiting for an admin to check your staff page for ${me.school}.`),
    approved: () => form('sheet fields', (d) => run(() => api('/wishes', d), 'Added to your wishlist.'),
      el('p', { class: 'wide' }, el('b', {}, `Verified teacher, ${me.school}.`), ' ', 'Add what your class needs.'),
      ...dimensionFields(), field('What it is for', 'note', { required: true, maxlength: 200 }),
      el('div', { class: 'wide' }, submit('Add to wishlist'))),
  }[me.status];

  const wishCard = (w) => {
    const own = w.teacher_id === state.me.id;
    const [spot, ...spotExtras] = spotPicker('school');
    return el('article', { class: 'trade', 'data-card': true },
      el('h3', {}, cap(w.material), ', ', ltr(size(w))),
      el('p', { class: 'meta' }, `${w.teacher} · ${w.school}`),
      el('p', { 'data-user': true, dir: 'auto' }, w.note),
      own ? textButton('Remove from wishlist', () => run(() => api(`/wishes/${w.id}/close`, {})))
        : w.yours.length ? [spot, ...spotExtras, w.yours.map((l) => button(`Give my ${l.title}`, () => run(
          () => api(`/wishes/${w.id}/give`, { listingId: l.id, spot: spot.querySelector('select').value }),
          'Gift offered. The teacher has to accept it.', '#/trades'), 'main'))]
          : el('p', { class: 'meta' }, 'None of your open listings fit.'));
  };

  return [
    heading('Teacher wishlists', 'Give a spare piece to a verified teacher. After both confirm the handoff you get 3 credits, within weekly limits.'),
    el('details', { class: 'teacher-join', open: me.status !== 'none' }, el('summary', {}, me.status === 'approved' ? 'Add to your wishlist' : 'I am a teacher'), panel()),
    list.length ? el('div', { class: 'trades' }, list.map(wishCard))
      : empty('No wishlist items yet', 'Verified teachers\u2019 requests show up here.', linkButton('Browse listings', '#/', 'line')),
  ];
}

/* ---------- impact, admin, sign in ---------- */

/* ---------- wallet: buy credits, cash out ---------- */

const money = (cents, currency = 'USD') => new Intl.NumberFormat(language(), { style: 'currency', currency }).format(cents / 100);
const day = (ms) => new Date(ms).toLocaleDateString(language(), { month: 'short', day: 'numeric' });

async function walletPage() {
  if (!state.me) return needSignIn();
  const w = await api('/wallet');
  const card = (value, label, note) => el('div', { class: 'stat', 'data-card': true }, el('b', {}, el('span', {}, String(value))), el('span', {}, label), note && el('small', { class: 'meta' }, note));
  const buy = async (bundle) => {
    progress.start();
    try {
      if (w.cardsOn) { const { url } = await api('/wallet/checkout', { credits: bundle.credits }); location.href = url; return; }
      await api('/wallet/demo-buy', { credits: bundle.credits });
      toast('Test credits added.');
      render(false);
    } catch (e) { toast(e.message, true); } finally { progress.done(); }
  };
  const canBuy = w.cardsOn || w.demo;
  const bundles = el('div', { class: 'grid bundles' }, w.bundles.map((b) => el('article', { class: 'listing bundle', 'data-card': true },
    el('h3', {}, coinIcon(), translate(`${b.credits} credits`)),
    el('p', { class: 'meta' }, 'Credits', ' ', money(b.baseCents)),
    el('p', { class: 'meta' }, translate(`Service fee (${w.rate.feePercent}%)`), ' ', money(b.feeCents)),
    el('p', {}, el('b', {}, 'Total'), ' ', money(b.totalCents)),
    canBuy ? button(w.cardsOn ? 'Buy' : 'Add test credits (demo)', () => buy(b), w.cardsOn ? 'main' : 'line') : null)));

  const amountInput = field('Credits to cash out', 'credits', { type: 'number', min: w.cashout.minCredits, max: Math.max(w.cashout.minCredits, w.cashable), step: 1, required: true, value: w.cashable >= w.cashout.minCredits ? w.cashable : w.cashout.minCredits });
  const worth = el('p', { class: 'meta', 'aria-live': 'polite' });
  const showWorth = () => { worth.textContent = money(Number(amountInput.querySelector('input').value || 0) * w.rate.creditCents); };
  amountInput.addEventListener('input', showWorth);
  showWorth();
  let cashOutPart;
  if (!w.cashout.adult) cashOutPart = el('p', { class: 'note' }, translate(`Cashing out is for people ${w.cashout.minAge} or older.`));
  else if (w.cashout.blocked) cashOutPart = el('p', { class: 'note' }, 'Cash-out is paused for your account. Contact an admin.');
  else {
    cashOutPart = [
      !w.demo && !w.cashout.connected && el('p', {}, button('Set up payouts', async () => {
        try { const { url } = await api('/wallet/connect', {}); location.href = url; } catch (e) { toast(e.message, true); }
      }, 'line')),
      form('offer sheet', (d) => {
        if (confirm(translate('Cash out now? The money is sent to your bank through Stripe and this cannot be undone.'))) {
          run(() => api('/wallet/cashout', { credits: Number(d.credits) }), 'Cash-out sent.');
        }
      }, amountInput, worth, submit('Cash out', 'main')),
    ];
  }

  const isNew = w.history.length === 0 && !w.bought && !w.earnedWaiting && !w.cashable;
  return [
    heading('Wallet', translate(`1 credit is worth ${money(w.rate.creditCents)}, whether you buy or cash out.`)),
    el('div', { class: 'stats' },
      card(w.total, 'credits in all'),
      card(w.bought, 'from purchases'),
      card(w.earnedWaiting, 'earned, waiting', w.nextRelease ? translate(`Next ready ${day(w.nextRelease)}`) : null),
      card(w.cashable, 'ready to cash out')),
    w.total === 0 && el('section', {}, el('h2', {}, 'How credits work'),
      el('p', { class: 'meta' }, 'Credits you buy with a card can be cashed out at the same rate.'),
      el('p', { class: 'meta' }, 'Credits you earn from trades wait 14 days before they can be cashed out.'),
      el('p', { class: 'meta' }, 'Cash-out is for people 18 or older. For now it runs in Stripe test mode, so no real money moves.')),
    el('section', {}, el('h2', {}, 'Buy credits'),
      el('p', { class: 'meta' }, w.cardsOn
        ? 'You pay through Stripe. It shows the price in your own currency when it can. SwapYard never sees your card.'
        : w.demo ? 'Demo mode: these buttons add test credits and take no money.' : 'Card payments are not switched on yet.'),
      bundles),
    el('section', {}, el('h2', {}, 'Cash out'),
      el('p', { class: 'meta' }, 'Only credits earned from sales that came from real purchases can be cashed out, after 14 days. Free credits and gift credits cannot. There is no fee to cash out.'),
      cashOutPart),
    el('section', { class: 'timeline' }, el('h2', {}, 'Credits timeline'),
      el('p', { class: 'meta' }, 'Earned credits are held for 14 days. Each batch shows the day it can be cashed out.'),
      w.pending.length
        ? el('ul', { class: 'history' }, w.pending.map((p) => el('li', {}, translate(`${p.credits} credits ready on ${day(p.releaseAt)}`))))
        : el('p', { class: 'meta' }, 'Nothing is waiting. Credits you earn will show up here.')),
    w.history.length > 0 && el('section', {}, el('h2', {}, 'History'),
      el('ul', { class: 'history' }, w.history.map((h) => el('li', {}, `${day(h.created)} `, h.kind, ` ${h.credits > 0 ? '+' : ''}${h.credits} credits`, h.cents ? ` (${money(h.cents, (h.currency ?? 'usd').toUpperCase())})` : '')))),
  ];
}

async function impactPage() {
  const s = await api('/impact');
  const stat = (value, text, prefix = '') => el('div', { class: 'stat', 'data-card': true }, el('b', {}, prefix, el('span', { 'data-count': value }, String(value))), el('span', {}, text));
  return [heading('Impact', 'Weight and value are estimates entered by traders.'),
    s.sample > 0 && el('p', { class: 'note' }, `Includes ${s.sample} sample trades made between demo accounts.`),
    el('div', { class: 'stats' }, stat(s.trades, 'completed trades'), stat(s.items, 'items reused'), (units() === 'metric' ? stat(Math.round((s.pounds / 2.20462) * 100) / 100, 'kilograms kept in use') : stat(s.pounds, 'pounds kept in use')), stat(s.saved, 'in new purchases avoided', '$'))];
}

const REPORT_CATEGORY_OF = { 'Photos look like stock or copied images': 'stock_photos', 'Listing not as described': 'not_as_described', 'Prohibited item': 'prohibited', 'Wrong category': 'wrong_category', 'Duplicate or repost': 'duplicate' };
const REPORT_CATEGORY_TEXT = Object.fromEntries(Object.entries(REPORT_CATEGORY_OF).map(([text, code]) => [code, text]));
const STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', review: 'In review', email: 'Awaiting email code' };
const KIND = { listing: 'Listing', need: 'Wanted ad', trade: 'Trade', comfort: 'Not comfortable' };

async function adminPage() {
  if (state.me?.role !== 'admin') return [heading('Reports'), empty('Admins only', 'This page is for SwapYard admins.', linkButton('Back to listings', '#/', 'line'))];
  const [data, teacherList, schools] = await Promise.all([api('/admin'), api('/admin/teachers'), api('/admin/schools')]);
  const school = (id, approve) => run(() => api(`/admin/schools/${id}`, { approve }), approve ? 'School approved.' : 'School rejected.');
  const review = (id, approve) => run(() => api(`/admin/teachers/${id}`, { approve }), approve ? 'Teacher approved.' : 'Teacher not approved.');
  const resolve = (r, action) => run(() => api(`/reports/${r.id}/resolve`, { action }));
  const ban = (id, banned) => run(() => api(`/admin/users/${id}`, { banned }), banned ? 'Account suspended.' : 'Account restored.');
  const counts = Object.entries(data.byReason ?? {});
  return [heading('Reports'),
    counts.length > 0 && el('p', { class: 'meta' }, translate('Reports by reason'), ': ', counts.map(([code, n]) => `${translate(REPORT_CATEGORY_TEXT[code] ?? code)} ${n}`).join(' · ')),
    data.reports.length ? el('div', { class: 'trades' }, data.reports.map((r) => el('article', { class: 'trade', 'data-card': true },
      el('h3', {}, KIND[r.kind] ?? cap(r.kind), ` #${r.target_id}`),
      el('p', { class: 'meta' }, `Reported by ${r.reporter}`),
      el('p', { 'data-user': true, dir: 'auto' }, r.reason),
      r.listing && el('p', {}, typed(`${r.listing.title}. ${r.listing.description}`), ' ', 'Wants:', ' ', typed(r.listing.wants)),
      r.photos?.length > 0 && el('div', { class: 'gallery' }, r.photos.map((src) => el('img', { src, alt: 'Reported listing photo' }))),
      r.photo && el('div', { class: 'gallery' }, el('img', { src: r.photo, alt: 'Photo from the reporter' })),
      r.need && el('p', {}, 'Wanted', ' ', materialWord(r.need.material), '. ', typed(r.need.note)),
      r.chat && el('div', { class: 'chat', 'data-lenis-prevent': true }, r.chat.map((m) => el('p', { 'data-user': true, dir: 'auto' }, `${m.sender}: ${m.body}`))),
      el('div', { class: 'row' },
        r.kind === 'listing' && button('Remove listing', () => resolve(r, 'remove-listing')),
        r.kind === 'need' && button('Remove ad', () => resolve(r, 'remove-need')),
        r.trade?.status === 'accepted' && button('Cancel trade', () => resolve(r, 'cancel-trade')),
        r.trade?.status === 'accepted' && button('Mark completed', () => resolve(r, 'complete-trade'), 'line'),
        r.people.filter((p) => p.role !== 'admin' && !p.banned).map((p) => button(`Suspend ${p.name}`, () => ban(p.id, true), 'line')),
        button('Dismiss', () => resolve(r, 'dismiss'), 'line'))))) : empty('No open reports', 'New reports from traders show up here.', linkButton('Back to listings', '#/', 'line')),
    schools.length > 0 && el('section', {}, el('h2', {}, 'School requests'),
      el('div', { class: 'trades' }, schools.map((x) => el('article', { class: 'trade' },
        el('h3', { 'data-user': true, dir: 'auto' }, x.school),
        el('p', { class: 'meta' }, `@${x.domain} · `, STATUS[x.status] ?? x.status),
        el('p', {}, 'Search for the school yourself and confirm this is its real website and email domain:'),
        el('p', {}, el('a', { href: x.website, target: '_blank', rel: 'noopener noreferrer' }, x.website)),
        el('div', { class: 'row' },
          x.status === 'pending' && button('Approve school', () => school(x.id, true)),
          button(x.status === 'pending' ? 'Reject' : 'Remove school', () => school(x.id, false), 'line')))))),
    teacherList.length > 0 && el('section', {}, el('h2', {}, 'Teacher applications'),
      el('div', { class: 'trades' }, teacherList.map((t) => el('article', { class: 'trade' },
        el('h3', {}, `${t.name}, ${t.school}`),
        el('p', { class: 'meta' }, `${t.school_email} · `, STATUS[t.status] ?? t.status),
        el('p', {}, 'Check that this person is on the school staff page. Open it only if the address is the real school site:'),
        el('p', {}, el('a', { href: t.staff_page, target: '_blank', rel: 'noopener noreferrer' }, t.staff_page)),
        el('div', { class: 'row' },
          t.status === 'review' && button('Approve teacher', () => review(t.user_id, true)),
          button(t.status === 'review' ? 'Reject' : 'Remove teacher status', () => review(t.user_id, false), 'line')))))),
    data.suspended.length > 0 && el('section', {}, el('h2', {}, 'Suspended accounts'),
      data.suspended.map((p) => el('p', { class: 'row' }, p.name, textButton('Restore', () => ban(p.id, false))))),
  ];
}

function signInPage() {
  const signup = form('fields', (d) => run(async () => {
    const r = await api('/signup', d);
    state.pending = { email: d.email, code: r.devCode };
    state.showCode = true;
  }, state.demo ? 'Account made. Demo mode filled in your code. Press Verify.' : 'Account made. Enter your verification code.'),
  field('Email', 'email', { type: 'email', required: true, autocomplete: 'email' }),
  field('Password (8+ characters, 1 special character)', 'password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }),
  field('First name', 'firstName', { required: true, maxlength: 30 }),
  field('Last initial', 'lastInitial', { required: true, maxlength: 1 }),
  field('Date of birth (16 or older)', 'dob', { type: 'date', required: true }),
  el('div', { class: 'wide' }, submit('Create account', 'main')));
  const verify = form('fields', (d) => run(async () => {
    await api('/verify', d);
    state.pending = {};
    state.showCode = false;
  }, 'Email verified. Sign in.'),
    field('Email', 'email', { type: 'email', required: true, value: state.pending.email }),
    field('6-digit code', 'code', { required: true, value: state.pending.code, inputmode: 'numeric' }),
    el('div', { class: 'wide' }, submit('Verify')));
  const login = form('fields', (d) => run(() => api('/login', d), 'Signed in.', '#/'),
    field('Email', 'email', { type: 'email', required: true, autocomplete: 'email' }),
    field('Password', 'password', { type: 'password', required: true, autocomplete: 'current-password' }),
    el('div', { class: 'wide' }, submit('Sign in')));
  const resetAsk = form('fields', (d) => run(async () => {
    const r = await api('/reset-request', d);
    state.reset = { email: d.email, code: r.devCode };
  }, 'If that email has an account, a reset code was made. Enter it below.'),
    field('Email', 'email', { type: 'email', required: true, autocomplete: 'email' }),
    el('div', { class: 'wide' }, submit('Send reset code')));
  const resetDo = form('fields', (d) => run(async () => {
    await api('/reset', d);
    state.reset = null;
  }, 'Password changed. Sign in with the new one.'),
    field('Email', 'email', { type: 'email', required: true, value: state.reset?.email }),
    field('6-digit code', 'code', { required: true, value: state.reset?.code, inputmode: 'numeric' }),
    field('New password (8+ characters, 1 special character)', 'password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }),
    el('div', { class: 'wide' }, submit('Change password')));
  const resetSection = el('section', { class: 'sheet' }, el('h2', {}, 'Forgot password'), resetAsk, state.reset ? resetDo : null);
  const forgot = textButton('Forgot password?', () => { state.reset = state.reset ?? {}; forgot.replaceWith(resetSection); resetSection.querySelector('input').focus(); });
  const codeSection = el('section', { class: 'sheet' }, el('h2', {}, 'Verify email'), verify);
  const haveCode = textButton('I have a code', () => {
    state.showCode = true;
    haveCode.replaceWith(codeSection);
    codeSection.querySelector('input').focus();
  });
  return [heading('Sign in or join', 'Anyone 16 or older can trade.'),
    el('div', { class: 'auth' },
      el('section', { class: 'sheet' }, el('h2', {}, 'Sign in'), login),
      el('section', { class: 'sheet' }, el('h2', {}, 'Create account'), signup),
      state.showCode ? codeSection : haveCode,
      state.reset ? resetSection : forgot)];
}

/* ---------- dialogs ---------- */

function reportDialog(kind, targetId, userId, name, presets, prefill = '', quote = '') {
  const dialog = $('dialog');
  let category = null;
  let photo = null;
  const preview = el('div', { class: 'thumbs' });
  const note = el('p', { class: 'meta', role: 'status' }, 'Only you and the admins can see this photo.');
  const input = el('input', {
    type: 'file', accept: 'image/*',
    onchange: async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      try {
        photo = await shrink(file);
        preview.replaceChildren(el('figure', {}, el('img', { src: photo, alt: translate('Photo of the problem') }),
          el('figcaption', {}, textButton('Remove', () => { photo = null; preview.replaceChildren(); }))));
      } catch { toast(translate(`Could not read ${file.name}. Try a JPEG or PNG.`), true); }
    },
  });
  const reasons = presets ?? ['Prohibited item', 'Looks like a scam', 'Wrong photos', 'Asks for money', 'Asks to chat or pay outside the app'];
  const chips = el('div', { class: 'trades-filter', role: 'group', 'aria-label': 'Common reasons' }, reasons.map((r) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': 'false',
    onclick: (e) => {
      const box = dialog.querySelector('textarea[name="reason"]');
      box.value = translate(r);
      category = REPORT_CATEGORY_OF[r] ?? null;
      chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget)));
      box.focus();
    },
  }, r)));
  dialog.replaceChildren(el('h2', {}, 'Report'), form('fields', async (d) => {
    await run(() => api('/reports', { kind, targetId, reason: quote ? `${d.reason}\n"${quote}"`.slice(0, 500) : d.reason, photo, category }), 'Report sent to the admins.');
    const steps = [el('p', { class: 'lede' }, 'What happens next'),
      el('ol', { class: 'next-steps' }, ['An admin reads your report.', 'They can hide the listing or suspend the account.', 'The other person is not told who reported.'].map((t) => el('li', {}, t)))];
    if (userId && userId !== state.me?.id) {
      dialog.replaceChildren(el('h2', {}, 'Report sent'), ...steps,
        el('p', {}, 'Thank you. Do you also want to stop seeing this trader?'),
        el('div', { class: 'row wide' },
          button('Block this trader', () => { dialog.close(); blockUser(userId, name || translate('this trader')); }),
          button('Close', () => dialog.close(), 'line')));
      return;
    }
    dialog.replaceChildren(el('h2', {}, 'Report sent'), ...steps, el('div', { class: 'row wide' }, button('Close', () => dialog.close(), 'line')));
  }, el('p', { class: 'note' }, 'Never pay or send codes up front.', ' ', el('a', { href: '#/safety', onclick: () => dialog.close() }, 'Safety rules')), chips, quote && el('blockquote', { class: 'note', 'data-user': true, dir: 'auto' }, quote.slice(0, 300)), area('What happened?', 'reason', { required: true, maxlength: 500 }),
  el('label', { class: 'field wide' }, el('span', {}, 'Add a photo of the problem (optional)'), input), preview, note,
  el('div', { class: 'row wide' }, submit('Send report'), button('Close', () => dialog.close(), 'line'))));
  dialog.showModal();
  if (prefill) { const box = dialog.querySelector('textarea'); box.value = `${translate(prefill)} `.slice(0, 500); box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
}

// Help sheet opened from the condition on the item page: what each level means and how to check it.
function conditionSheet(current) {
  const dialog = $('dialog');
  const rows = [['new', 'New', 'Never used, or used once with no marks. Still has its tags or wrapping if it came with any.'],
    ['good', 'Good', 'Used a little. Small scuffs are fine, but nothing that changes how it works.'],
    ['used', 'Used', 'Clear wear, marks or small dents. It still does its job, so look at every photo.']];
  dialog.replaceChildren(el('h2', {}, 'How to judge condition'),
    el('ul', { class: 'cond-levels' }, rows.map(([id, name, text]) => el('li', { class: id === current ? 'current' : '' }, el('strong', {}, name), id === current && el('small', {}, ' \u00b7 ', translate('This listing')), el('p', { class: 'meta' }, text)))),
    el('p', { class: 'meta' }, 'Not sure? Ask the owner for a close-up photo before you offer, and check the item in person before you confirm.'),
    el('div', { class: 'row wide' }, button('Close', () => dialog.close(), 'line')));
  dialog.showModal();
}

function blockUser(userId, name) {
  if (confirm(translate(`Block ${name}? You will stop seeing each other's posts. You can unblock them under My listings.`))) {
    run(() => api(`/users/${userId}/block`, {}), `${noDot(name)} is blocked.`, '#/');
  }
}

/* ---------- shell and routing ---------- */

function legalPage(which) {
  const section = (title, items) => el('section', { class: 'legal-part' }, el('h2', {}, title), el('ul', {}, items.map((t) => el('li', {}, t))));
  const note = el('p', { class: 'lede' }, 'DRAFT. Written by the student team, not a lawyer. It needs review by an adult before real people use SwapYard.');
  return which === 'privacy' ? [heading('Privacy policy (draft)'), note,
    section('What we keep', ['Your name, password (stored as a hash, never in plain text) and date of birth. The date of birth is used only for the age check.', 'Your school email, only if you apply as a teacher, and any school request you send.', 'Your listings, photos, wanted posts, trade messages, credit history, purchases and payouts.', 'Card payments and payouts are handled by Stripe. SwapYard never sees your card number. To pay you out, Stripe checks your identity, and your email is shared with Stripe for that.', 'Ratings, reports and blocks, so admins can keep people safe.', 'If you share your location, listings keep a spot rounded to about 1 km, never an address.']),
    section('What stays in your browser', ['Your approximate position, rounded to about 1 km. Your browser sends it with each request so we can sort and filter by distance. We do not store it unless you put it on a listing.', 'Your language and unit choices.']),
    section('What we do not do', ['We do not sell your data, show ads or use tracking.', 'We do not send your data to outside services, except an email service that delivers your sign-up and reset codes when the site is set up with one.']),
    section('Who sees what', ['Other members see your first name, last initial and listings, not your email or date of birth.', 'Admins can read reported listings and reported chats, and see school requests and teacher applications.']),
    section('Your choices', ['You can block people and report listings or messages.', 'Location is optional. You can turn it off at any time.', 'You can delete your account under My listings. This removes your name, listings and wanted ads and signs you out.'])]
    : [heading('Terms of use (draft)'), note,
    section('Who can join', ['Members must be 16 or older. Teachers must be 18 or older, use a school email and be approved by an admin.']),
    section('Trading', ['Trades need both sides to accept and confirm. Meet at public meeting spots.', 'Credits can be bought and cashed out at the same rate, 50 US cents each. Only credits that came from real purchases can be cashed out, after a 14-day wait, and only by people 18 or older. Credits cannot be sent without an item. Weekly limits apply.', 'No money offers and no banned items.']),
    section('Safety', ['Reported or unsafe accounts can be suspended by an admin.', 'Trade at your own risk. Check items before you accept them.'])];
}
const recentSwapsText = (r) => r.last
  ? fill('Their recent swaps: {0}, last on {1}', ltr(r.count), new Date(r.last).toLocaleDateString(language(), { month: 'short', day: 'numeric' }))
  : fill('Their recent swaps: {0}', ltr(r.count));
function badgeSheet(newMember, hasFollow) {
  const dialog = $('dialog');
  dialog.replaceChildren(el('h2', {}, 'What do these mean?'),
    el('ul', { class: 'badge-help' }, [
      'Completed trades: swaps where both sides accepted and confirmed the handoff.',
      hasFollow && 'Handoffs completed: how many of this trader\'s accepted trades ended with a confirmed handoff.',
      newMember && 'New member: this trader has few completed trades so far. Meet in a public spot, as always.',
    ].filter(Boolean).map((t) => el('li', {}, t))),
    el('p', { class: 'trader' }, 'Badges show past activity, not a guarantee. Still check the item and meet in public.'),
    el('div', { class: 'row wide' }, button('Close', () => dialog.close(), 'line')));
  dialog.showModal();
}
const pauseDate = (ms) => new Date(ms).toLocaleDateString(language(), { day: 'numeric', month: 'long' });
// Separator between list items: Arabic comma, ideographic comma for Chinese and Japanese.
const listSep = () => ({ ar: '\u060C ', zh: '\u3001', ja: '\u3001' })[language()] ?? ', ';

async function traderPage(id) {
  if (!state.me) return needSignIn();
  const { trader, completed, newMember, rating, ratingSpread, listings, active, away, meetsAt, recent, usualDays, replyTime, followThrough, cancelledAfterAccept, tradedSoFar, pausedUntil } = await api(`/users/${id}/profile`);
  return [el('p', {}, el('a', { href: '#/', class: 'back' }, 'Back to all listings')),
    heading(who(trader.name)),
    pausedUntil && el('p', { class: 'meta', role: 'status', 'data-paused': true }, el('strong', {}, fill('Paused until {0}', pauseDate(pausedUntil))),
      state.me.id === trader.id && [' ', button('Resume listings', () => run(() => api('/pause', { days: 0 }), 'Your listings are back.'), 'line')]),
    el('p', { class: 'trader' }, fill(completed === 1 ? '{0} completed trade' : '{0} completed trades', ltr(completed)),
      newMember && [' · ', el('span', { class: 'new-member' }, 'New member')],
      away && [' · ', el('span', { class: 'new-member' }, 'Away')],
      rating && [' · ', fill('{0} of 5 stars ({1})', ltr(rating.average), ltr(rating.count))],
      trader.memberSince && [' · ', fill('Member since {0}', new Date(Date.UTC(trader.memberSince.year, trader.memberSince.month - 1, 1)).toLocaleDateString(language(), { month: 'long', year: 'numeric', timeZone: 'UTC' }))]),
    ratingSpread && el('p', { class: 'trader star-spread' }, fill('Ratings by star: {0}', listOf([5, 4, 3, 2, 1].map((n) => ltr(`${n}★ ${ratingSpread[n]}`))))),
    active && el('p', { class: 'trader' }, { today: 'Last active today', week: 'Last active this week', month: 'Last active this month', older: 'Last active over a month ago' }[active]),
    recent && el('p', { class: 'trader' }, recentSwapsText(recent)),
    usualDays && el('p', { class: 'trader' }, usualDaysText(usualDays)),
    replyTime && el('p', { class: 'trader', 'data-reply-time': replyTime }, { hours: 'Usually replies within a few hours', day: 'Usually replies within about a day', days: 'Usually replies within a few days' }[replyTime]),
    followThrough && el('p', { class: 'trader' }, fill('{0} of {1} handoffs completed', ltr(followThrough.done), ltr(followThrough.total))),
    cancelledAfterAccept && el('p', { class: 'trader', 'data-cancel-after-accept': true }, fill('Cancelled after accepting: {0} of {1}', ltr(cancelledAfterAccept.cancelled), ltr(cancelledAfterAccept.total))),
    tradedSoFar && el('p', { class: 'trader' }, fill('Traded so far: {0}', listOf(tradedSoFar.map((t) => el('span', {}, cap(t.material), ' ', ltr(t.count)))))),
    meetsAt?.length > 0 && el('p', { class: 'trader' }, fill('Usually meets at: {0}', meetsAt.map((k) => translate(state.spots[k] ?? '')).filter(Boolean).join(', '))),
    trader.verifiedLevel && el('p', { class: 'trader' }, trader.verifiedLevel === 'school' ? 'School email verified' : 'Email verified'),
    textButton('What do these mean?', () => badgeSheet(newMember, !!followThrough)),
    completed === 0 && el('section', { class: 'tips' }, el('h2', {}, 'First trade tips'),
      el('ul', {}, ['Meet in a public place, in daylight.', 'Check the item before you confirm the trade.', 'Never send money. Trade item for item.'].map((t) => el('li', {}, t)))),
    listings.length > 0 && el('p', { class: 'meta', 'data-testid': 'list-summary' }, `${translate('What they list')}: `,
      [...listings.reduce((m, l) => m.set(l.material, (m.get(l.material) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([m, n]) => `${n} ${materialWord(m)}`).join(listSep())),
    el('h2', {}, 'Open listings'),
    grid(listings, empty('Nothing listed right now', 'This trader has no open listings.', linkButton('Back to listings', '#/', 'line')))];
}
async function creditsPage() {
  const rows = await api('/photo-credits');
  return [heading('Photo credits', 'Sample listing photos come from Wikimedia Commons. The extra views are close-ups cropped from the same photo.'),
    el('ul', { class: 'credit-list' }, rows.map((r) => el('li', {}, el('a', { href: r.page, target: '_blank', rel: 'noopener noreferrer' }, r.title), ' ',
      translate('Photo by {0}. License: {1}.').replace('{0}', r.author).replace('{1}', r.license))))];
}

const legalRoute = (which) => () => legalPage(which);
const safetyPage = () => [heading('Safety rules', 'These rules apply to every trade on SwapYard.'),
  el('ul', { class: 'legal-part' }, ['Meet in a public spot. Use the public meeting spots suggested in the app.', 'Never send or ask for money. Money offers are not allowed.', 'A trade only happens when both sides accept and confirm.', 'Members must be 16 or older.', 'Report a listing or message, or block a member, if something feels wrong. Reported or unsafe accounts can be suspended by an admin.'].map((t) => el('li', {}, t)))];

const PAGES = { safety: safetyPage, credits: creditsPage, privacy: legalRoute('privacy'), terms: legalRoute('terms'),  '': homePage, item: itemPage, sell: sellPage, mine: minePage, wanted: wantedPage, offer: offerPage, counter: counterPage, trades: tradesPage, trader: traderPage, wallet: walletPage, project: projectPage, teachers: teachersPage, impact: impactPage, admin: adminPage, signin: signInPage };

function searchBar() {
  return form('search', (d) => {
    state.filter.q = d.q.trim();
    saveRecentQuery(state.filter.q);
    // On the home page only the results change; elsewhere, go home with the search applied.
    if (!state.search?.()) location.hash = '#/';
  },
  el('input', { name: 'q', type: 'search', value: state.filter.q, placeholder: 'Search plywood, rope, canvas…', 'aria-label': 'Search listings',
    list: 'search-suggestions', autocomplete: 'off', onfocus: fillSuggestions }),
  el('datalist', { id: 'search-suggestions' }),
  submit('Search', 'main'));
}

// Suggestions under the search box (the browser's own list, so arrow keys and Enter work).
// Built once from open listing titles and industry item names; they are only text options.
let suggestionWords = null;
async function fillSuggestions() {
  const box = document.getElementById('search-suggestions');
  if (!box || box.childElementCount) return;
  try {
    if (!suggestionWords) {
      const [list, industries] = await Promise.all([api('/listings'), loadIndustries()]);
      const words = new Set([...list.filter((l) => l.status === 'open').map((l) => l.title), ...industries.flatMap((i) => i.items.map((x) => x.name))]);
      suggestionWords = [...words].filter(Boolean).sort((a, b) => a.localeCompare(b)).slice(0, 200);
    }
    box.replaceChildren(...suggestionWords.map((w) => el('option', { value: w })));
  } catch { /* suggestions are optional */ }
}

// A small count on the Trades tab when offers wait for this person's answer.
function tradesLink(a, n) {
  if (n > 0) {
    a.append(' ', el('span', { class: 'tab-count', 'aria-hidden': true }, ltr(`(${n > 99 ? '99+' : n})`)));
    a.setAttribute('aria-label', translate('Trades, {0} waiting for your answer').replace('{0}', n));
  }
  return a;
}

function drawShell(route) {
  if (route !== 'mine') state.onSaved = false;
  const onSaved = state.onSaved === true;
  const link = (key, text) => el('a', { href: `#/${key}`, ...(key === 'mine' && { onclick: (e) => { state.onSaved = false; if (location.hash === '#/mine') { const n = e.currentTarget.closest('nav'); n.querySelector('a[aria-current]')?.removeAttribute('aria-current'); e.currentTarget.setAttribute('aria-current', 'page'); } } }), 'aria-current': route === key && !(key === 'mine' && onSaved) ? 'page' : null }, text);
  const me = state.me;
  $('head').replaceChildren(
    el('a', { href: '#/', class: 'wordmark' }, el('span', { class: 'logo', 'aria-hidden': true }, signpost()), 'SwapYard'),
    searchBar(),
    el('nav', { 'aria-label': 'Main' }, link('', 'Browse'), link('wanted', 'Wanted'), link('project', 'Projects'), link('teachers', 'Teachers'), me && tradesLink(link('trades', 'Trades'), me.waitingOnMe), me && link('mine', 'My listings'), me && el('a', { href: '#/mine', class: 'saved-link', 'aria-current': onSaved ? 'page' : null, onclick: (e) => { state.onSaved = true; if (location.hash === '#/mine') { const n = e.currentTarget.closest('nav'); n.querySelector('a[aria-current]')?.removeAttribute('aria-current'); e.currentTarget.setAttribute('aria-current', 'page'); } if (location.hash === '#/mine' && document.getElementById('saved-items')) document.getElementById('saved-items').scrollIntoView({ block: 'start' }); else state.toSaved = true; } }, translate('Saved'), ' ', ltr('(0)')),
      link('impact', 'Impact'), me?.role === 'admin' && link('admin', 'Admin')),
    el('div', { class: 'row account' },
      el('select', { class: 'lang-picker', 'aria-label': 'Language', onchange: async (e) => { await setLanguage(e.target.value); render(); } },
        LANGS.map(([c, name]) => el('option', { value: c, selected: c === language() }, name))),
      me ? [el('a', { class: 'credits', href: '#/wallet' }, coinIcon(), typed(me.first_name), ' · ', el('bdi', {}, `${me.credits} credits`)), textButton('Sign out', () => run(() => api('/logout', {}), 'Signed out.', '#/'))]
        : linkButton('Sign in', '#/signin', 'line'),
      linkButton('List an item', '#/sell', 'hot')));
  paintSavedCount();
  // on phones the tab bar scrolls sideways: keep the current tab in view
  $('head').querySelector('nav a[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  navHint($('head').querySelector('nav'));
  {
    $('foot').replaceChildren(el('p', {}, 'Trades and credits. 1 credit is worth 50 US cents when you buy and when you cash out.'),
      el('p', {}, el('label', {}, 'Units ', el('select', { class: 'lang-picker', onchange: (e) => { chooseUnits(e.target.value); render(); } },
        [['imperial', 'Imperial (mi, in, lb)'], ['metric', 'Metric (km, cm, kg)']].map(([v, t]) => el('option', { value: v, selected: v === units() }, t))))), el('p', {}, el('a', { href: '#/privacy' }, 'Privacy (draft)'), ' · ', el('a', { href: '#/terms' }, 'Terms (draft)'), ' · ', el('a', { href: '#/safety' }, 'Safety rules'), ' · ', el('a', { href: '#/credits' }, 'Photo credits')), el('div', { class: 'foot-big', 'aria-hidden': true }, 'SwapYard'));
  }
}

const depthOf = (route) => (route === '' ? 0 : ['item', 'offer', 'counter', 'trader'].includes(route) ? 2 : 1);
const nav = { index: -1, depth: 0 };

// Each history entry gets a number, so browser Back and Forward can be told apart.
// A new entry (a clicked link) counts as "back" when it goes up to a shallower page.
function directionTo(route) {
  const depth = depthOf(route);
  let index = history.state?.index;
  let direction;
  if (index === undefined) {
    direction = depth < nav.depth ? 'back' : 'forward';
    index = nav.index + 1;
    history.replaceState({ index }, '');
  } else direction = index < nav.index ? 'back' : 'forward';
  Object.assign(nav, { index, depth });
  return direction;
}

const cardArt = (id) => $('main').querySelector(`[data-id="listing-${id}"] .art`);
// Only ever one element carries the shared picture name.
const moveName = (element) => { nameArt(null); if (element) nameArt(element); };

let turn = 0;
let shown = { route: null, id: null };
async function render(fresh = true) {
  const ticket = ++turn;
  const [, name = '', id] = location.hash.split('/');
  const route = Object.hasOwn(PAGES, name) ? name : '';
  const direction = fresh ? directionTo(route) : null;
  if (fresh) progress.start();
  try {
    let nodes;
    try {
      const me = await api('/me');
      Object.assign(state, { me: me.user, materials: me.materials, spots: me.spots });
      // Nodes are built before the swap so the transition never shows a half-loaded page.
      nodes = await PAGES[route](Number(id));
    } catch (e) {
      nodes = [heading('Something went wrong'), empty('This page did not load', e.message, linkButton('Back to listings', '#/', 'line'))];
    }
    if (ticket !== turn) return;
    const from = shown;
    const update = () => {
      clearMotion();
      nameArt(null);
      drawShell(route);
      $('main').className = `page-${route || 'home'}`;
      $('main').replaceChildren(...nodes.flat(Infinity).filter(Boolean));
      shown = { route, id };
      if (fresh) jumpToTop();
      if (route === 'item') moveName($('main').querySelector('.item-photo .art.big'));
      else if (fresh && from.route === 'item') {
        // Going back: bring the card on screen so the picture can shrink into it.
        const card = cardArt(from.id);
        if (card) {
          if (card.getBoundingClientRect().bottom > innerHeight) card.scrollIntoView({ block: 'center' });
          moveName(card);
        }
      }
    };
    if (!fresh) {
      // The very first paint can arrive here (the location lookup replaces it): give the page its entrance once.
      const first = shown.route === null;
      await inPlace(update);
      if (first && ticket === turn) playMotion($('main'));
      return;
    }
    // Name the picture on the old page before it is captured.
    if (route === 'item') moveName(state.clicked?.isConnected ? state.clicked : cardArt(id));
    state.clicked = null;
    await swapPage(update, { direction });
    if (ticket === turn) playMotion($('main'));
  } finally {
    if (fresh) progress.done();
  }
}

addEventListener('hashchange', () => {
  if (location.hash === '#main') return;
  // A "Sorted by ..." or "Saved" note belongs to the page being left; do not read it out on the next one.
  const live = $('announcer'); if (live) live.textContent = '';
  render();
});

// Offline bar: a thin strip at the top while the browser reports no connection.
// toast() is the page's polite live region, so screen readers hear the change too.
function watchConnection() {
  const bar = el('p', { id: 'offline-bar', hidden: true });
  document.body.prepend(bar);
  const show = (offline, announceIt) => {
    bar.textContent = offline ? translate('You are offline, changes are not saved') : '';
    bar.hidden = !offline;
    if (announceIt) toast(translate(offline ? 'You are offline, changes are not saved' : 'Back online.'), offline);
  };
  addEventListener('offline', () => show(true, true));
  addEventListener('online', () => show(false, true));
  if (!navigator.onLine) show(true, false);
}
watchConnection();
backToTop();
startSmoothScroll();
hideHeaderOnScroll($('head'));
state.where = read('where');
await setLanguage(savedLanguage());
watch();
fetch('/api/config').then((r) => r.json()).then((c) => { state.demo = c.demo; });
render();
// The browser's permission popup opens here the first time, unless the person turned location off before.
if (read('whereAsk') !== 'no') startLocation().then(() => render(false));

async function shareListing() {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied.');
    announce(translate('Link copied.'));
  } catch {
    // The words are translated on their own; the address is added after, so it is never altered.
    linkToast = `${translate('Copy this link:').trim()} ${url}`;
    toast(linkToast);
  }
}
// A copy-link message belongs to the page it was made on, so it goes when the route changes.
let linkToast = '';
addEventListener('hashchange', () => { if (linkToast && $('toast').textContent === linkToast) toast(''); linkToast = ''; });

// A round button that appears on the home page after about 3 screens of scrolling and returns to the top.
function backToTop() {
  const up = el('button', { type: 'button', class: 'to-top', 'aria-label': 'Back to top', hidden: true, onclick: () => { jumpToTop(); $('main').focus({ preventScroll: true }); } },
    el('span', { 'aria-hidden': 'true' }, '↑'));
  document.body.append(up);
  const update = () => {
    const home = ['', '#/', '#'].includes(location.hash.split('?')[0]);
    up.hidden = !(home && scrollY > innerHeight * 3);
  };
  addEventListener('scroll', update, { passive: true });
  addEventListener('hashchange', update);
}
