// "Looks like your other listing": compares a draft only with the person's OWN open listings.
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);

// Returns the first open listing of the same material with a near-identical title (and a similar size when both have one).
// Never matches an exact (trimmed, case-insensitive) title: the sell page already has a separate note for that.
export function lookalike(mine, draft) {
  const a = new Set(words(draft.title));
  if (a.size < 1 || !String(draft.title).trim()) return null;
  const exact = String(draft.title).trim().toLowerCase();
  return (mine || []).find((l) => {
    if (l.status !== 'open' || l.material !== draft.material || String(l.title).trim().toLowerCase() === exact) return false;
    const b = new Set(words(l.title));
    if (!b.size) return false;
    const shared = [...a].filter((w) => b.has(w)).length;
    if (shared / (a.size + b.size - shared) < 0.6) return false;
    const x = Number(draft.length), y = Number(l.length);
    return !(x > 0 && y > 0) || Math.abs(x - y) / Math.max(x, y) <= 0.15;
  }) || null;
}
