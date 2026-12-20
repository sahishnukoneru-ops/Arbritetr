// Small building blocks. Everything is made of DOM nodes and text, so user content is never parsed as HTML.
import { translate, language } from './i18n.js';
export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}

// Renders `node` only when `cond` is truthy. Returns null otherwise, so a numeric 0 from the API can never
// reach the page as a stray "0" (as `count && el(...)` would). `node` may be a function to build it lazily.
export const when = (cond, node) => (cond ? (typeof node === 'function' ? node() : node) : null);

// The label is doubled so a mouse hover can roll it up and bring the copy in from below.
const label = (text) => el('span', { class: 'btn-label' }, el('span', { class: 'roll', 'data-text': text }, text));
export const button = (text, onclick, kind = 'main', props = {}) =>
  el('button', { type: 'button', class: `btn btn-${kind}`, onclick, ...props }, label(text));
export const submit = (text, kind = 'main') => el('button', { type: 'submit', class: `btn btn-${kind}` }, label(text));
export const linkButton = (text, href, kind = 'main') => el('a', { class: `btn btn-${kind}`, href }, label(text));
export const textButton = (text, onclick) => el('button', { type: 'button', class: 'text-btn', onclick }, text);

export const field = (text, name, props = {}) => el('label', { class: 'field' }, el('span', {}, text), el('input', { name, ...props }));
export const area = (text, name, props = {}) => el('label', { class: 'field wide' }, el('span', {}, text), el('textarea', { name, rows: 3, ...props }));
export const select = (text, name, options, value) => el('label', { class: 'field' }, el('span', {}, text),
  el('select', { name }, options.map(([v, t]) => el('option', { value: v, selected: String(v) === String(value ?? '') }, t))));
export const form = (cls, onsubmit, ...kids) => el('form', {
  class: cls,
  onsubmit: (e) => { e.preventDefault(); onsubmit(Object.fromEntries(new FormData(e.target)), e.target); },
}, ...kids);

// Everything is stored in inches, pounds and kilometres. People see and type their own units.
const prefs = { units: 'imperial' };
const KM_PER_MILE = 1.609344;
export function setUnits(units) { prefs.units = units === 'metric' ? 'metric' : 'imperial'; }
export const units = () => prefs.units;
const tidy = (n) => String(Math.round(n * 100) / 100);
export const lengthText = (inches) => (prefs.units === 'metric' ? `${tidy(inches * 2.54)} cm` : `${inches} in`);
export const weightText = (pounds) => (prefs.units === 'metric' ? `${tidy(pounds / 2.20462)} kg` : `${pounds} lb`);
export const distanceText = (km) => (prefs.units === 'metric' ? `${km} km` : `${Math.round(km / KM_PER_MILE)} mi`);
export const size = (x) => [x.length, x.width, x.thickness].filter((n) => n != null).map(lengthText).join(' × ');
// What the person typed, back to the stored units. Used on the way to the server.
export const toInches = (v) => (prefs.units === 'metric' ? Math.round((Number(v) / 2.54) * 1000) / 1000 : v);
export const toPounds = (v) => (prefs.units === 'metric' ? Math.round(Number(v) * 2.20462 * 1000) / 1000 : v);
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// A material name inside a sentence ("More wood"): translated first, lower case except in German where nouns keep theirs.
export const materialWord = (m) => { const t = translate(cap(String(m))); return language() === 'de' ? t : t.toLowerCase(); };
// The unit word people type sizes in, for labels built in code.
export const lengthUnit = () => (prefs.units === 'metric' ? 'cm' : 'in');
// A stored inch value shown as a typed number in the chosen unit, for filling form fields.
export const inchesForField = (inches) => (prefs.units === 'metric' ? Math.round(inches * 2.54 * 100) / 100 : inches);

// Drawn stand-ins for listings without a photo: one flat object on one pale ground per material,
// so nobody mistakes them for a photo of the actual item.
const SVG = 'http://www.w3.org/2000/svg';
const shape = (tag, attrs) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const line = (d, stroke, width = 3) => shape('path', { d, stroke, 'stroke-width': width, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });

// Listings without a photo get a plain tile, never a drawing.
export function art(item) {
  if (item.photo) return el('img', { src: item.photo, alt: item.title, loading: 'lazy' });
  return el('span', { class: 'nophoto', role: 'img', 'aria-label': translate('No photo yet') }, el('span', {}, 'No photo yet'));
}

// The SwapYard sign: a signpost with two boards pointing opposite ways.
export function signpost() {
  const svg = shape('svg', { viewBox: '0 0 64 64', width: 36, height: 36, 'aria-hidden': 'true', class: 'signpost' });
  svg.append(shape('rect', { x: 29, y: 8, width: 6, height: 52, rx: 2, fill: '#7a5a3a' }),
    shape('path', { d: 'M8 14h34l12 11-12 11H8z', fill: '#FF6B4A' }),
    shape('path', { d: 'M56 34H22L10 45l12 11h34z', fill: '#3730C9' }),
    line('M17 25h22M47 45H25', '#FFFFFF', 3));
  return svg;
}

// The credit symbol: a coral coin with swap arrows.
export function coinIcon() {
  const svg = shape('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': 'true', class: 'coin' });
  svg.append(shape('circle', { cx: 12, cy: 12, r: 11, fill: '#FF6B4A' }), shape('circle', { cx: 12, cy: 12, r: 8.6, fill: 'none', stroke: '#1A1830', 'stroke-width': 1 }),
    line('M7.5 10.2h9l-2-2M16.5 13.8h-9l2 2', '#1A1830', 1.8));
  return svg;
}

export function swapIcon() {
  const svg = shape('svg', { viewBox: '0 0 24 24', width: 22, height: 22 });
  svg.append(line('M4 8h14l-4-4M20 16H6l4 4', 'currentColor', 2.4));
  return svg;
}

let toastTimer;
export function toast(message, isError = false) {
  const t = $('toast');
  t.textContent = message;
  t.className = message ? `show${isError ? ' error' : ''}` : '';
  clearTimeout(toastTimer);
  if (message) toastTimer = setTimeout(() => { t.className = ''; }, isError ? 7000 : 4500);
}

// One polite live region for short spoken updates (saved, copied, sort changed). Made on first use.
// The text is cleared first so the same message is read again when it repeats.
let liveRegion;
export function announce(text) {
  if (!liveRegion) {
    liveRegion = el('p', { id: 'announcer', class: 'sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    document.body.append(liveRegion);
  }
  liveRegion.textContent = '';
  setTimeout(() => { liveRegion.textContent = text; }, 50);
}
