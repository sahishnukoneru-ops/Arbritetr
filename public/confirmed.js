// "Confirmed N days ago": the owner's last "Still available" tap (the listing's `refreshed` time), shown to everyone.
// Returns whole days (0 = today), or null when the listing was never confirmed or the time is invalid.
export function confirmedDays(l, now = Date.now()) {
  const t = Number(l?.refreshed);
  if (!Number.isFinite(t) || t <= 0 || t > now + 60_000) return null;
  return Math.max(0, Math.floor((now - t) / 86_400_000));
}
