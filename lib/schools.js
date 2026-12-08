// "Which school do you work for?" search. Reads lib/data/schools.tsv (name, city, state per line) if it exists.
// Spelling does not need to be exact: names are compared by the three-letter pieces they share.
import { existsSync, readFileSync } from 'node:fs';

const FILE = new URL('./data/schools.tsv', import.meta.url);

const clean = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const grams = (s) => {
  const out = new Set();
  for (const word of s.split(' ')) {
    const w = ` ${word}`;
    for (let i = 0; i + 3 <= w.length; i += 1) out.add(w.slice(i, i + 3));
  }
  return out;
};

export function buildIndex(text) {
  const schools = text.split('\n').filter(Boolean).map((line) => {
    const [name, city, state] = line.split('\t');
    return { name, city, state, key: clean(`${name} ${city ?? ''} ${state ?? ''}`) };
  });
  const byGram = new Map();
  schools.forEach((school, i) => {
    for (const g of grams(school.key)) (byGram.get(g) ?? byGram.set(g, []).get(g)).push(i);
  });
  return { schools, byGram };
}

export function searchIndex({ schools, byGram }, query, limit = 8) {
  const q = clean(String(query ?? '').slice(0, 80));
  if (q.length < 3) return [];
  const wanted = grams(q);
  const hits = new Map();
  for (const g of wanted) for (const i of byGram.get(g) ?? []) hits.set(i, (hits.get(i) ?? 0) + 1);
  return [...hits]
    .filter(([, n]) => n >= Math.max(1, Math.ceil(wanted.size * 0.4)))
    .map(([i, n]) => {
      const s = schools[i];
      // More shared pieces wins; a name that starts the same way or is shorter breaks ties.
      return { s, score: n / wanted.size + (s.key.startsWith(q) ? 0.5 : s.key.includes(q) ? 0.25 : 0) - s.key.length / 2000 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ s }) => ({ name: s.name, city: s.city, state: s.state }));
}

let index = null;
export function search(query) {
  if (!existsSync(FILE)) return { available: false, results: [] };
  index ??= buildIndex(readFileSync(FILE, 'utf8'));
  return { available: true, results: searchIndex(index, query) };
}
