import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('a removed or traded listing returns a minimal closed stub with similar open ones', async (t) => {
  const db = openDb();
  seedDemo(db);
  const open = db.prepare("SELECT * FROM listings WHERE status = 'open'").all();
  const target = open.find((l) => open.some((o) => o.id !== l.id && o.material === l.material));
  assert.ok(target);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api`;
  for (const status of ['removed', 'traded']) {
    db.prepare('UPDATE listings SET status = ? WHERE id = ?').run(status, target.id);
    const res = await fetch(`${base}/listings/${target.id}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.closed, true);
    assert.deepEqual(Object.keys(body).sort(), ['closed', 'material', 'similar']);
    assert.ok(body.similar.length > 0 && body.similar.every((l) => l.status === 'open' && l.material === target.material && l.id !== target.id));
    assert.ok(!JSON.stringify(body).includes(target.title));
  }
  assert.equal((await fetch(`${base}/listings/999999`)).status, 404);
});
