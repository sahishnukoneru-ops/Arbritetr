// What a trader should bring to the handoff, worked out from the listing's category, size and weight.
// Returns English keys (translated when drawn). Lengths are inches, weight is pounds.
const GLOVES = new Set(['wood', 'metal', 'wire', 'hardware', 'plastic']);
const SMALL = new Set(['rope', 'fabric', 'craft', 'hardware', 'wire', 'other']);

export function bringList(item) {
  const list = [];
  const longest = Math.max(Number(item.length) || 0, Number(item.width) || 0, Number(item.thickness) || 0);
  if (longest > 0) list.push('A tape measure, to check the size');
  if (GLOVES.has(item.material)) list.push('Work gloves');
  if (Number(item.pounds) >= 25) list.push('A helper or a cart, it is heavy');
  if (longest >= 48) list.push('A car or van, it is long');
  else if (SMALL.has(item.material) && Number(item.pounds) < 25) list.push('A bag or box to carry it');
  return list;
}
