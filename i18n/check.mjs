// Usage: node i18n/check.mjs es fr de   (checks public/lang/<code>.js against i18n/keys.json)
import { readFileSync, existsSync } from 'node:fs';
const keys = JSON.parse(readFileSync(new URL('./keys.json', import.meta.url), 'utf8'));
let bad = 0;
for (const code of process.argv.slice(2)) {
  const file = new URL(`../public/lang/${code}.js`, import.meta.url);
  if (!existsSync(file)) { console.log(`${code}: file missing`); bad++; continue; }
  const dict = (await import(`${file.href}?${Date.now()}`)).default;
  const problems = [];
  for (const k of keys) {
    const v = dict[k];
    if (typeof v !== 'string' || !v.trim()) { problems.push(`missing: ${k}`); continue; }
    const holes = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();
    if (holes(k) !== holes(v)) problems.push(`placeholders differ: ${k}`);
  }
  for (const k of Object.keys(dict)) if (!keys.includes(k)) problems.push(`unknown key: ${k}`);
  console.log(`${code}: ${keys.length - problems.length} ok, ${problems.length} problems`);
  problems.slice(0, 8).forEach((p) => console.log('  ', p));
  bad += problems.length;
}
process.exit(bad ? 1 : 0);
