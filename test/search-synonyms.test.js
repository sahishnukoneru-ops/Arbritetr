import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerms } from '../lib/market.js';

test('search terms include synonyms', () => {
  assert.ok(searchTerms('ply').includes('plywood'));
  assert.ok(searchTerms('2x4').includes('lumber'));
  assert.ok(searchTerms('Denim').includes('jeans'));
  assert.ok(searchTerms('mdf').includes('particleboard'));
  assert.ok(searchTerms('PVC').includes('plastic pipe'));
  assert.ok(searchTerms('aluminum').includes('aluminium'));
});

test('unknown or empty queries stay as they are', () => {
  assert.deepEqual(searchTerms('quilt'), ['quilt']);
  assert.deepEqual(searchTerms('  '), []);
  assert.deepEqual(searchTerms(undefined), []);
});
