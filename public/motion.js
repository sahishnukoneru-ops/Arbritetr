// Motion: page slides and image morphs (View Transitions), entrance sequences, list reflow, a progress
// bar, smooth scrolling and a header that gets out of the way. Styles live in motion.css.
// Content is visible by default, and people who ask for reduced motion get none of it.
const { gsap, ScrollTrigger, SplitText, Lenis } = window;
gsap.registerPlugin(ScrollTrigger, SplitText);

const EASE = 'expo.out';
const SMOOTH = 'cubic-bezier(.22, 1, .36, 1)';
const SPRING = 'cubic-bezier(.34, 1.56, .64, 1)';
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
const canTransition = () => !reduced() && !!document.startViewTransition && !document.hidden;
const root_ = document.documentElement;

let lenis = null;
let tick = null;
export function startSmoothScroll() {
  if (reduced() || !fine() || lenis) return;
  lenis = new Lenis({ lerp: 0.1, allowNestedScroll: true });
  lenis.on('scroll', ScrollTrigger.update);
  tick = (time) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
}
function stopSmoothScroll() {
  if (tick) gsap.ticker.remove(tick);
  lenis?.destroy();
  lenis = null;
  tick = null;
}
// If the person turns reduced motion on while the page is open, stop everything that is running.
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', (e) => {
  if (!e.matches) return;
  stopSmoothScroll();
  clearMotion();
  document.querySelector('.site-head')?.classList.remove('away');
  document.querySelector('.progress-bar')?.remove();
  bar = null;
  // Finish any page-transition or entrance animation still on screen (view-transition pseudo-elements included).
  try { document.getAnimations().forEach((a) => { if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish(); }); } catch { /* not supported */ }
});
export function jumpToTop() {
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
  else scrollTo(0, 0);
  document.querySelector('.site-head')?.classList.remove('away');
}

export function hideHeaderOnScroll(head) {
  let last = 0;
  addEventListener('scroll', () => {
    const y = scrollY;
    head.classList.toggle('away', !reduced() && y > 120 && y > last && !head.contains(document.activeElement));
    head.classList.toggle('scrolled', y > 8);
    last = y;
  }, { passive: true });
}

/* ---------- entrance sequence ---------- */

// Everything that takes part in the entrance. The .deal wrapper is left out: its cards animate alone.
const ENTERS = '[data-rise], [data-fade]:not(.deal), [data-card], .deal-card, .swap-mark, .cat';
const holdsArt = (node) => node.style.viewTransitionName === 'item-art'
  || [...node.querySelectorAll('[style]')].some((n) => n.style.viewTransitionName === 'item-art');

let context = null;
let splits = [];
let watcher = null;
let running = new Set();
let counting = [];

// Hides entrance elements while the page transition runs, so they do not show and then replay.
// motion.css reveals them after 2s even if playMotion is never called.
function holdEntrance(root) {
  root.querySelectorAll(ENTERS).forEach((node) => {
    // The card that receives the morphing picture must stay put.
    if (holdsArt(node)) node.dataset.vtKeep = '';
    else node.classList.add('motion-wait');
  });
}
const release = () => document.querySelectorAll('.motion-wait').forEach((n) => n.classList.remove('motion-wait'));

export function clearMotion() {
  watcher?.disconnect();
  watcher = null;
  running.forEach((a) => a.cancel());
  running = new Set();
  context?.revert();
  splits.forEach((s) => s.revert());
  counting.forEach(([node, end]) => { node.textContent = String(end); });
  context = null;
  splits = [];
  counting = [];
  release();
}

// WAAPI with 'backwards' fill leaves no inline styles behind: a cancelled animation shows the content.
function animate(node, from, to, duration, delay = 0, easing = SMOOTH) {
  const a = node.animate([from, to], { duration, delay, easing, fill: 'backwards' });
  running.add(a);
  a.finished.then(() => running.delete(a), () => {});
}

function enter(node, delay) {
  if (node.matches('[data-rise]')) {
    // The whole heading rises. Splitting it into masked letters could leave it half hidden.
    animate(node, { opacity: 0, translate: '0 36px' }, { opacity: 1, translate: '0 0' }, 650, delay);
  } else if (node.matches('.deal-card')) {
    // `transform` only: style.css already uses `rotate` and `translate` on these cards.
    const side = node.previousElementSibling ? 1 : -1;
    animate(node, { opacity: 0, transform: `translateX(${side * 90}px) rotate(${side * 10}deg) scale(.85)` }, { opacity: 1, transform: 'none' }, 750, delay + 100, SPRING);
  } else if (node.matches('.swap-mark')) {
    animate(node, { opacity: 0, scale: '0', rotate: '-270deg' }, { opacity: 1, scale: '1', rotate: '0deg' }, 700, delay + 350, SPRING);
  } else if (node.matches('.cat')) {
    animate(node, { opacity: 0, translate: '0 28px', scale: '.7' }, { opacity: 1, translate: '0 0', scale: '1' }, 500, delay, SPRING);
  } else if (node.matches('[data-card]')) {
    animate(node, { opacity: 0, translate: '0 56px', scale: '.94' }, { opacity: 1, translate: '0 0', scale: '1' }, 650, delay);
  } else {
    animate(node, { opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }, 600, delay);
  }
}

// Home cards come in one after another, 40ms apart, for the first 8. Reduced motion gets no animation.
const STAGGER = 40;
const STAGGERED = 8;
const homeCards = (root) => (root.classList?.contains('page-home') ? [...root.querySelectorAll('article.listing[data-card]')].slice(0, STAGGERED) : []);

export function playMotion(root) {
  clearMotion();
  const kept = [...root.querySelectorAll('[data-vt-keep]')];
  kept.forEach((n) => delete n.dataset.vtKeep);
  if (reduced()) return; // no movement and no fade at all
  const staggered = homeCards(root);
  context = gsap.context(() => {}, root);

  const banner = root.querySelector('.banner');
  if (banner) animate(banner, { scale: '.95' }, { scale: '1' }, 700);

  const nodes = [...root.querySelectorAll(ENTERS)].filter((n) => !kept.includes(n) && !holdsArt(n));
  // First screen plays right away; the rest plays as it scrolls into view and is never hidden before that.
  const later = [];
  let order = 0;
  let cats = 0;
  nodes.forEach((node) => {
    const box = node.getBoundingClientRect();
    if (box.top >= innerHeight) later.push(node);
    else if (box.bottom > 0) {
      const slot = staggered.indexOf(node);
      if (slot >= 0) enter(node, 120 + slot * STAGGER);
      else enter(node, node.matches('.cat') ? 150 + cats++ * 40 : Math.min(order++ * 70, 700));
    }
  });
  if (later.length) {
    watcher = new IntersectionObserver((entries, observer) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => {
        observer.unobserve(e.target);
        enter(e.target, i * 70);
      });
    });
    later.forEach((n) => watcher.observe(n));
  }

  root.querySelectorAll('[data-count]').forEach((node) => {
    const end = Number(node.dataset.count);
    const state = { n: 0 };
    counting.push([node, end]);
    context.add(() => gsap.to(state, {
      n: end, duration: 1.4, ease: 'power3.out',
      onUpdate: () => { node.textContent = String(Number.isInteger(end) ? Math.round(state.n) : state.n.toFixed(1)); },
      onComplete: () => { node.textContent = String(end); },
    }));
  });

  const big = document.querySelector('.foot-big');
  if (big) {
    context.add(() => {
      const split = SplitText.create(big, { type: 'chars', mask: 'chars' });
      splits.push(split);
      gsap.from(split.chars, { yPercent: 100, ease: 'none', stagger: 0.08, scrollTrigger: { trigger: big, start: 'top bottom', end: 'bottom bottom', scrub: 0.6 } });
    });
  }
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

/* ---------- view transitions ---------- */

let latest = 0;
let named = [];
let parkedArt = null;

// Removes the temporary names used by swapList and gives item-art back.
function unnameList() {
  named.forEach((n) => { n.style.viewTransitionName = ''; });
  named = [];
  if (parkedArt?.isConnected) nameArt(parkedArt);
  parkedArt = null;
}

function nameCards() {
  const seen = new Set();
  document.querySelectorAll('main [data-id]').forEach((card) => {
    const id = card.dataset.id;
    if (!/^(listing|trade)-[\w-]+$/.test(id) || seen.has(id) || seen.size >= 60) return;
    seen.add(id);
    card.style.viewTransitionName = `card-${id}`;
    named.push(card);
  });
}

// Runs `callback` in a view transition of the given kind. Resolves when the transition has finished or
// was skipped. The callback runs exactly once; its own errors are passed on.
async function transit(kind, callback, cleanup) {
  const ticket = ++latest;
  let ran = false;
  const once = () => {
    if (ran) return undefined;
    ran = true;
    return callback();
  };
  root_.dataset.vt = kind;
  try {
    let transition;
    try {
      transition = document.startViewTransition(once);
    } catch {
      await once();
      return;
    }
    transition.ready.catch(() => {});
    transition.finished.catch(() => {});
    await transition.updateCallbackDone;
    await transition.finished.catch(() => {});
  } finally {
    // A newer transition owns the shared state now.
    if (ticket === latest) {
      delete root_.dataset.vt;
      cleanup?.();
    }
  }
}

// The underline is its own element so the browser can slide it from the old tab to the new one.
function markNav() {
  document.querySelectorAll('.nav-line').forEach((n) => n.remove());
  const link = document.querySelector('.site-head nav a[aria-current]');
  if (!link) return;
  const line = document.createElement('span');
  line.className = 'nav-line';
  line.setAttribute('aria-hidden', 'true');
  link.append(line);
}

export async function swapPage(update, { direction = 'forward' } = {}) {
  unnameList();
  if (!canTransition()) {
    await update();
    return;
  }
  markNav();
  const main = document.getElementById('main');
  const before = main?.getBoundingClientRect().top ?? 0;
  root_.style.setProperty('--vt-shift', '0px');
  await transit(direction === 'back' ? 'back' : 'forward', async () => {
    await update();
    markNav();
    if (!main) return;
    // Keeps the outgoing page where it was on screen even after the scroll position jumps.
    root_.style.setProperty('--vt-shift', `${before - main.getBoundingClientRect().top}px`);
    holdEntrance(main);
  });
}

export function nameArt(element) {
  document.querySelectorAll('[style]').forEach((n) => {
    if (n !== element && n.style.viewTransitionName === 'item-art') n.style.viewTransitionName = '';
  });
  if (element) element.style.viewTransitionName = 'item-art';
}

export async function swapList(update) {
  unnameList();
  if (!canTransition()) {
    await update();
    return;
  }
  clearMotion();
  const art = [...document.querySelectorAll('[style]')].find((n) => n.style.viewTransitionName === 'item-art');
  // A picture with its own name would fly apart from its card during the reflow.
  if (art) {
    parkedArt = art;
    art.style.viewTransitionName = '';
  }
  nameCards();
  await transit('list', async () => {
    await update();
    named.forEach((n) => { n.style.viewTransitionName = ''; });
    named = [];
    nameCards();
  }, unnameList);
}

/* ---------- progress bar and status pop ---------- */

let bar = null;
let waiting = null;
export const progress = {
  start() {
    if (reduced() || waiting || bar?.classList.contains('busy')) return;
    waiting = setTimeout(() => {
      waiting = null;
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'progress-bar';
        bar.setAttribute('aria-hidden', 'true');
        document.body.append(bar);
        bar.getBoundingClientRect();
      }
      bar.classList.remove('done');
      bar.classList.add('busy');
    }, 150);
  },
  done() {
    clearTimeout(waiting);
    waiting = null;
    if (!bar?.classList.contains('busy')) return;
    bar.classList.replace('busy', 'done');
  },
};

export function pop(element) {
  if (!element || reduced()) return;
  element.animate(
    [{ scale: '.5', opacity: 0 }, { scale: '1.22', opacity: 1, offset: 0.6 }, { scale: '1', opacity: 1 }],
    { duration: 480, easing: 'ease-out' },
  );
}
