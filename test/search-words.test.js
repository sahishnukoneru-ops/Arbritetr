import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchGroups } from '../lib/market.js';

const match = (q, hay) => searchGroups(q).every((g) => g(hay.toLowerCase()));

test('every word must match (AND)', () => {
  assert.ok(match('pine 2x4', 'Pine 2x4 offcuts good condition'));
  assert.ok(match('2x4 pine', 'Pine lumber, about 2m'));
  assert.ok(!match('pine 2x4', 'Oak 2x4 offcuts'));
  assert.ok(!match('pine 2x4', 'Pine shelf'));
});

test('synonyms match whole words only', () => {
  assert.ok(!match('lumber', 'Flat cardboard sheets'));
  assert.ok(match('lumber', 'Spare boards'));
  assert.ok(match('lumber', 'Old board'));
  assert.ok(!match('timber', 'cardboard boxes'));
});

test('typed word matches the start of a word; phrases and empty queries', () => {
  assert.ok(match('ply', 'Plywood sheet'));
  assert.ok(match('birch ply', 'birch ply offcut'));
  assert.ok(!match('wood', 'plywood sheet'));
  assert.deepEqual(searchGroups('   '), []);
  assert.equal(searchGroups(undefined).length, 0);
});

test('"-word" excludes with the same start-of-word rule', async () => {
  const { splitQuery } = await import('../lib/market.js');
  assert.deepEqual(splitQuery('pine -oak'), { include: 'pine', exclude: ['oak'] });
  assert.deepEqual(splitQuery('-oak -Oak  - well-known'), { include: 'well-known', exclude: ['oak'] });
  assert.deepEqual(splitQuery(undefined), { include: '', exclude: [] });
  const bad = searchGroups('oak')[0];
  assert.ok(bad('oak board'));
  assert.ok(!bad('soak tub'));
  assert.ok(bad('hardwood board') === false);
});
