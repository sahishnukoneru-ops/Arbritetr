// Which cards earn the "Just listed" badge: listed under 48 hours ago, and only the newest few on a grid,
// so the badge still means something when a whole list is new. Pure; shared by the browser and the tests.
export const FRESH_MS = 48 * 3_600_000;
export const FRESH_MAX = 3;
export function freshIds(list, now = Date.now(), max = FRESH_MAX) {
  return new Set((list || [])
    .filter((l) => l && l.created && now - l.created >= 0 && now - l.created < FRESH_MS && l.status !== 'removed' && l.status !== 'traded' && l.status !== 'locked')
    .sort((a, b) => b.created - a.created)
    .slice(0, max)
    .map((l) => l.id));
}
