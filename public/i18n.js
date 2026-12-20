// Language support. Phrases are translated by exact match, so the page code stays in plain English.
// A language file is public/lang/<code>.js: { "English phrase": "Translation" }. Phrases with {0} are patterns.
// These are machine translations and have not been reviewed by native speakers.
export const LANGS = [
  ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['zh', '中文'],
  ['ja', '日本語'], ['ko', '한국어'], ['vi', 'Tiếng Việt'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['ru', 'Русский'], ['tl', 'Tagalog'],
];
const RTL = new Set(['ar']);

let exact = new Map();
let patterns = [];
let code = 'en';

const escape = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

let latest = 0;
let watching = null;

// Loads a language file; tries once more (with a fresh URL, since browsers can cache a failed import) before giving up.
export async function loadDict(known, importer = (url) => import(url)) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return (await importer(`/lang/${known}.js${attempt ? `?retry=${Date.now()}` : ''}`)).default ?? {}; } catch { /* retry once */ }
  }
  return null;
}

export async function setLanguage(next) {
  const known = LANGS.some(([c]) => c === next) ? next : 'en';
  const ticket = ++latest;
  let dict = {};
  if (known !== 'en') dict = await loadDict(known) ?? {};
  if (ticket !== latest) return; // a newer choice arrived while this file was loading
  code = known;
  exact = new Map();
  patterns = [];
  for (const [phrase, text] of Object.entries(dict)) {
    if (/\{\d\}/.test(phrase)) {
      // "Trade with {0}" becomes a pattern that captures the name.
      const source = escape(phrase).replace(/\\?\{(\d)\}/g, '(.+?)');
      patterns.push([new RegExp(`^${source}$`), text, phrase.replace(/\{\d\}/g, '').length]);
    } else exact.set(phrase, text);
  }
  // Longer literal text first, so "Photo {0} of {1}" is not swallowed by "Photo {0}".
  patterns.sort((a, b) => b[2] - a[2]);
  // Static page text is not re-rendered, so redo it from its English source.
  document.querySelectorAll('[data-en]').forEach((n) => { n.textContent = translate(n.dataset.en); });
  document.documentElement.lang = known;
  document.documentElement.dir = RTL.has(known) ? 'rtl' : 'ltr';
  try { localStorage.setItem('lang', known); } catch { /* private mode: the choice just is not remembered */ }
  // If the page was already showing text before the file arrived, translate it now.
  if (watching && dict && Object.keys(dict).length) translateNode(watching);
}

export const language = () => code;
export const savedLanguage = () => {
  try { return localStorage.getItem('lang') ?? navigator.language?.slice(0, 2) ?? 'en'; } catch { return 'en'; }
};

let metric = false;
export const useMetric = (on) => { metric = on; };

// "Length (in)" becomes "Length (cm)" and "(lb)" becomes "(kg)" for people using metric, in any language.
const INCH_WORDS = ['in', 'इंच', 'بوصة', 'дюймы', 'дюйм', 'インチ', '英寸', '인치'];
const POUND_WORDS = ['lb', 'رطل', 'ポンド', '磅', '파운드'];
function unitLabels(out, source) {
  if (!metric || !/\((in|lb)\b/.test(source ?? '')) return out;
  const swap = (text, words, to) => words.reduce((t, w) => t.replace(new RegExp(`(?<=[（(][^）)]*)${w}(?![\\p{L}])`, 'u'), to), text);
  return swap(swap(out, INCH_WORDS, 'cm'), POUND_WORDS, 'kg');
}

// "Length (in) must be from 0.1 to 1000." states its limits in inches; show them in cm or kg for metric.
function metricLimits(text) {
  const m = metric && /^(.*\((in|lb)\b.*\)) must be from ([\d.]+) to ([\d.]+)\.$/.exec(text ?? '');
  if (!m) return text;
  const conv = (v) => String(Math.round((m[2] === 'in' ? v * 2.54 : v / 2.20462) * 1000) / 1000);
  return `${m[1]} must be from ${conv(Number(m[3]))} to ${conv(Number(m[4]))}.`;
}

export function translate(text) {
  const t = metricLimits(text);
  return unitLabels(translateWords(t), t);
}

const isolate = (piece) => (RTL.has(code) && piece ? `\u2068${piece}\u2069` : piece);

function translateWords(text) {
  if (code === 'en' || !text) return text;
  const lead = /^\s*/.exec(text)[0];
  const trail = /\s*$/.exec(text)[0];
  const core = text.trim();
  if (!core) return text;
  const hit = exact.get(core);
  if (hit !== undefined) return lead + hit + trail;
  for (const [pattern, out] of patterns) {
    const m = pattern.exec(core);
    // Pieces such as a field name inside "{0} is required." are translated too.
    // In right-to-left text each piece is isolated, so a Latin name keeps its own direction and the full stop stays at the end.
    if (m) return lead + out.replace(/\{(\d)\}/g, (_, i) => isolate(translateWords(m[Number(i) + 1] ?? ''))) + trail;
  }
  return text;
}

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'data-text'];

function translateNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    // Never touch what people typed: inputs, text areas and chat or listing text are marked by the page.
    if (!parent || parent.closest('textarea, script, style, [data-user]')) return;
    const out = translate(node.nodeValue);
    if (out !== node.nodeValue) node.nodeValue = out;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const visit = (n) => {
    if (n.nodeType === Node.TEXT_NODE) { translateNode(n); return; }
    if (n.closest?.('[data-user]')) return;
    for (const a of ATTRS) {
      const v = n.getAttribute?.(a);
      if (v) { const out = translate(v); if (out !== v) n.setAttribute(a, out); }
    }
  };
  visit(node);
  while (walk.nextNode()) visit(walk.currentNode);
}

// Translates everything added to the page from now on, and everything already there.
export function watch(root = document.body) {
  watching = root;
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') translateNode(r.target);
      else r.addedNodes.forEach(translateNode);
    }
  }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ATTRS });
  translateNode(root);
}
