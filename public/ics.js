// Builds a calendar file (.ics) in the browser from the time two traders agreed and the public meeting spot.
// Nothing is sent anywhere. The time is "floating" (no zone), so it shows at the same clock time on the trader's own calendar.
export const icsEscape = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

// Lines may not pass 75 bytes; continuation lines start with one space. Never split inside a UTF-8 character.
function fold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const stamp = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}T${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}`;

// local is the value of a datetime-local input, like "2026-12-18T15:30". Returns null when it is not a real time.
export function buildIcs({ id, local, summary, location, description, now = new Date(), minutes = 60 }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local ?? ''));
  if (!m) return null;
  const start = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  if (Number.isNaN(start.getTime()) || stamp(start).slice(0, 13) !== `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}`) return null;
  const end = new Date(start.getTime() + minutes * 60000);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SwapYard//Trade meetup//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:trade-${String(id).replace(/[^\w-]/g, '')}-${stamp(start)}@swapyard`,
    `DTSTAMP:${stamp(now)}Z`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsEscape(summary)}`,
    location ? `LOCATION:${icsEscape(location)}` : null,
    description ? `DESCRIPTION:${icsEscape(description)}` : null,
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean);
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
