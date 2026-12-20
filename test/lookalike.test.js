import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookalike } from '../public/similar.js';

const mine = [
  { id: 1, status: 'open', material: 'wood', title: 'Oak plank offcut', length: 40 },
  { id: 2, status: 'removed', material: 'wood', title: 'Pine board scrap', length: 40 },
];
test('lookalike finds near-identical own open listings only', () => {
  assert.equal(lookalike(mine, { title: 'Oak plank offcuts', material: 'wood', length: 41 }), null, 'one changed word of two shared is below the threshold');
  assert.equal(lookalike(mine, { title: 'Offcut oak plank', material: 'wood', length: 40 })?.id, 1, 'same words, other order');
  assert.equal(lookalike(mine, { title: 'Oak plank offcut large', material: 'wood', length: 40 })?.id, 1);
  assert.equal(lookalike(mine, { title: 'Oak plank offcut large', material: 'metal', length: 40 }), null, 'other category');
  assert.equal(lookalike(mine, { title: 'Oak plank offcut large', material: 'wood', length: 90 }), null, 'very different size');
  assert.equal(lookalike(mine, { title: 'Oak plank offcut', material: 'wood', length: 40 }), null, 'exact title has its own note');
  assert.equal(lookalike(mine, { title: 'Pine board scrap x', material: 'wood', length: 40 }), null, 'closed listing ignored');
  assert.equal(lookalike(mine, { title: '', material: 'wood' }), null);
});
