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

// Outlined parts share one pen: path, rectangle, ellipse.
const pen = (stroke) => ({ stroke, 'stroke-width': 5, 'stroke-linejoin': 'round' });
const path = (d, fill, stroke) => shape('path', { d, fill, ...pen(stroke) });
const box = (x, y, width, height, rx, fill, stroke) => shape('rect', { x, y, width, height, rx, fill, ...pen(stroke) });
const oval = (cx, cy, rx, ry, fill, stroke) => shape('ellipse', { cx, cy, rx, ry, fill, ...pen(stroke) });

// Everything stays between x 70 and 330 so a square crop keeps the whole object.
const ART = {
  wood: ['#f9ede4', () => {
    const ink = '#8a4f2a';
    return [0, 1, 2].flatMap((i) => {
      const x = [92, 76, 100][i];
      const y = 84 + i * 46;
      return [box(x, y, 224, 40, 6, '#ebbd94', ink), box(x + 186, y, 38, 40, 6, '#f6d9bd', ink),
        oval(x + 205, y + 20, 8, 10, 'none', ink), line(`M${x + 20} ${y + 15} q 40 -8 80 0 t 62 0`, ink, 3)];
    });
  }],
  rope: ['#f5efe6', () => {
    const ink = '#80603b';
    return [line('M252 176 C 300 190 282 232 322 232', ink, 22), line('M252 176 C 300 190 282 232 322 232', '#dfc296', 12),
      ...[96, 74, 52, 30].flatMap((r) => [oval(190, 140, r, r * 0.78, 'none', ink), oval(190, 140, r - 11, (r - 11) * 0.78, 'none', '#d2ad76')])];
  }],
  fabric: ['#fcedf1', () => {
    const ink = '#8e3a55';
    return [box(90, 170, 220, 46, 20, '#e99db3', ink), box(100, 124, 200, 46, 20, '#f6c6d3', ink), box(94, 78, 212, 46, 20, '#cf7691', ink),
      line('M120 101 H 280 M126 147 H 274 M118 193 H 282', '#fff', 4)];
  }],
  metal: ['#ebeef5', () => {
    const ink = '#47536d';
    return [92, 158].flatMap((y, i) => {
      const x = 84 + i * 18;
      return [box(x, y, 210, 50, 8, '#c3cbdb', ink), oval(x + 210, y + 25, 15, 25, '#e0e5ef', ink),
        oval(x + 210, y + 25, 7, 14, '#8d98b1', ink), line(`M${x + 18} ${y + 14} H ${x + 170}`, '#fff', 6)];
    });
  }],
  plastic: ['#e8f4fb', () => {
    const ink = '#1f6486';
    return [box(126, 54, 44, 30, 6, '#4f9fc4', ink), path('M126 84 h44 l24 34 v108 q0 12 -12 12 h-68 q-12 0 -12 -12 v-108 z', '#b4def1', ink),
      box(102, 146, 92, 48, 0, '#fff', ink), path('M204 162 h110 l-12 70 q-2 8 -10 8 h-66 q-8 0 -10 -8 z', '#85c6e3', ink), box(198, 146, 122, 18, 8, '#d5eef8', ink)];
  }],
  cardboard: ['#f8f0e7', () => {
    const ink = '#7b5126';
    return [path('M108 118 l92 -30 92 30 -92 32 z', '#a97a47', ink), path('M108 118 v90 l92 36 v-94 z', '#dcb282', ink),
      path('M292 118 v90 l-92 36 v-94 z', '#c9995f', ink), path('M108 118 l-34 -34 88 -30 38 34 z', '#ebcb9f', ink),
      path('M292 118 l34 -34 -88 -30 -38 34 z', '#ebcb9f', ink)];
  }],
  wire: ['#e9f4f3', () => {
    const ink = '#285a57';
    return [box(122, 70, 156, 26, 10, '#8fc1bc', ink), box(142, 96, 116, 108, 0, '#e8a273', ink),
      ...[112, 130, 148, 166, 184].map((y) => line(`M144 ${y} q 56 14 112 0`, '#9c5226', 4)),
      box(122, 204, 156, 26, 10, '#8fc1bc', ink), line('M258 168 C 322 170 276 244 322 240', '#c26a37', 8)];
  }],
  hardware: ['#efeef4', () => {
    const ink = '#49466a';
    const nut = (x, y, r) => [path(`M${x - r} ${y} l${r / 2} ${-r * 0.87} h${r} l${r / 2} ${r * 0.87} l${-r / 2} ${r * 0.87} h${-r} z`, '#bfbdd0', ink),
      oval(x, y, r * 0.42, r * 0.42, '#efeef4', ink)];
    return [box(92, 82, 44, 80, 8, '#a7a4bd', ink), box(136, 102, 176, 40, 6, '#d5d4e1', ink),
      ...[212, 232, 252, 272, 292].map((x) => line(`M${x} 104 l-12 36`, ink, 4)), ...nut(150, 204, 42), ...nut(256, 208, 32)];
  }],
  craft: ['#f1eefd', () => {
    const ink = '#3c3490';
    return [oval(164, 148, 76, 76, '#b3aaf2', ink), line('M100 108 q 76 4 112 106 M130 80 q 80 20 108 90 M92 156 q 50 6 78 66 M104 196 q 60 -30 128 -96', ink, 4),
      line('M200 214 C 230 262 262 214 322 238', ink, 5), oval(274, 112, 38, 38, '#ff9a84', '#9c3a24'),
      ...[[263, 101], [285, 101], [263, 123], [285, 123]].map(([x, y]) => oval(x, y, 4, 4, '#fff', '#9c3a24'))];
  }],
  other: ['#eeedfc', () => {
    const ink = '#3730c9';
    return [path('M96 150 l66 -70 h128 q14 0 14 14 v112 q0 14 -14 14 h-128 z', '#fff', ink), oval(158, 150, 14, 14, '#eeedfc', ink),
      line('M192 132 h78 l-20 -20 M270 170 h-78 l20 20', ink, 9), line('M144 150 C 100 148 112 96 72 92', ink, 5)];
  }],
};

export function art(item) {
  if (item.photo) return el('img', { src: item.photo, alt: item.title, loading: 'lazy' });
  const [ground, draw] = ART[item.material] ?? ART.other;
  const svg = shape('svg', { viewBox: '0 0 400 300', preserveAspectRatio: 'xMidYMid slice', role: 'img', 'aria-label': translate(`Drawing of ${materialWord(item.material)}, no photo yet`) });
  svg.append(shape('rect', { x: 0, y: 0, width: 400, height: 300, fill: ground }), oval(200, 248, 120, 10, '#1a183012', 'none'), ...draw());
  return svg;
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
