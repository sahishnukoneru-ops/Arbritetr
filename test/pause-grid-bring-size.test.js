import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('pause buttons wrap in a grid instead of clipping long Russian and German labels', () => {
  assert.match(css, /\.away-box \.row\s*\{[^}]*display:\s*grid/);
  assert.match(css, /\.away-box \.row \.btn\s*\{[^}]*white-space:\s*normal/);
});
test('handoff card size run is a left-to-right no-wrap bdi', () => {
  assert.match(app, /el\('bdi', \{ dir: 'ltr', class: 'bring-size' \}/);
  assert.match(css, /\.bring-size\s*\{\s*white-space:\s*nowrap/);
});
