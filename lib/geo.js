// Distances for "near me". Locations are rounded to two decimals (about 1 km) before they are stored or used.
export const MILE_KM = 1.609344;
export const DEFAULT_RADIUS_KM = 50 * MILE_KM;

export const round2 = (n) => Math.round(n * 100) / 100;

// Header format: "lat,lng". Anything else means no location.
export function parseWhere(value) {
  const m = /^(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 ? { lat: round2(lat), lng: round2(lng) } : null;
}

// Great-circle distance in kilometres.
export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// Radius query values are in kilometres. "any" turns the filter off.
export function radiusKm(value) {
  if (value === 'any') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 20000 ? n : DEFAULT_RADIUS_KM;
}
