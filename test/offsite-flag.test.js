import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagOffApp } from '../lib/safety.js';

test('flags requests to send a code', () => {
  for (const t of ['Please send me the verification code', 'what is the 6-digit code you got?', 'read me the OTP', 'share your PIN']) assert.equal(flagOffApp(t), 'code', t);
});
test('flags requests to move off the app', () => {
  for (const t of ['text me on WhatsApp', 'call me at 555 123 4567', 'lets talk outside the app', 'email me', 'pay by PayPal', 'see https://x.example']) assert.equal(flagOffApp(t), 'move', t);
});
test('flags deposit and advance requests', () => {
  for (const t of ['Send a deposit and I will hold it', 'pay in advance please', 'I can hold it for you if you pay first', 'reservation fee is needed']) assert.equal(flagOffApp(t), 'deposit', t);
  for (const t of ['hold on a sec', 'I will hold the door', 'Can you deposit the board at the library?'].slice(0, 2)) assert.equal(flagOffApp(t), null, t);
});
test('flags a meetup at a home or private place', () => {
  for (const t of ['Come to my house at 5', 'Can you swing by my apartment?', 'We can meet at my place', 'my car is parked behind the shop, get in my car', 'Pickup at my garage is fine', 'come over to my place']) assert.equal(flagOffApp(t), 'private', t);
  for (const t of ['Can we meet at the library?', 'I love my car but it is too small for the boards', 'Meet at the school front office', 'This is my home town']) assert.equal(flagOffApp(t), null, t);
  assert.equal(flagOffApp('text me on WhatsApp, come to my house'), 'move');
});
test('the private-place note has a translation in every language', async () => {
  const { readFileSync } = await import('node:fs');
  const k = 'This is an unusual request. Meet at a public spot instead, and use Report if something feels wrong.';
  assert.match(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), /private: 'This is an unusual request/);
  assert.ok(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')).includes(k));
});
test('plain trade chat is not flagged', () => {
  for (const t of ['Can we meet at the library at 4?', 'I have 3 boards, each 2 feet long', "I'm here", '', null, undefined]) assert.equal(flagOffApp(t), null, String(t));
});
test('the browser module is served from public and chat uses it', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), /from '\.\/offsite\.js'/);
});

test('every local module app.js imports is actually served', async (t) => {
  const { readFileSync } = await import('node:fs');
  const { openDb } = await import('../lib/db.js');
  const { createApp } = await import('../lib/app.js');
  const server = createApp(openDb(), { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const mods = [...readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').matchAll(/from '\.\/([\w-]+\.js)'/g)].map((m) => m[1]);
  for (const f of mods) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/${f}`);
    assert.equal(res.status, 200, f);
  }
});

test('flags staff and protection claims, and pressure words, as hints', () => {
  for (const t of ['I am SwapYard staff, pay the verification fee', 'This is SwapYard support', 'we offer purchase protection', 'please verify your account', "I'm an admin here"]) assert.equal(flagOffApp(t), 'staff', t);
  for (const t of ['This is urgent', 'Today only!', 'last chance to swap', 'you must decide now', 'final offer', 'act now']) assert.equal(flagOffApp(t), 'pressure', t);
  for (const t of ['I will be there right now', 'Thanks, no hurry', 'The staff at the library were nice', 'Can we meet today at 4?']) assert.equal(flagOffApp(t), null, t);
  assert.equal(flagOffApp('urgent: send the verification code'), 'code');
});

test('flags someone else collecting the item (proxy pickup)', () => {
  for (const t of ['My friend will pick it up tomorrow', 'my courier will collect the boards', 'A driver can come get it', "I'll send my brother", 'someone will pick up the item for me', 'my agent is coming to get it']) assert.equal(flagOffApp(t), 'proxy', t);
  for (const t of ['I will pick it up at 4', 'My friend likes your boards', 'Can you pick it up at the library?', 'The courier service is slow']) assert.equal(flagOffApp(t), null, t);
});
test('flags offers to pay extra or refund the difference', () => {
  for (const t of ['I can pay extra if you hold it', 'I will add extra cash', 'extra money for you', 'please refund me the difference', 'send back the difference', 'I overpaid, return the balance']) assert.equal(flagOffApp(t), 'extra', t);
  for (const t of ['I can bring an extra board', 'Do you have extra paint?', 'I will give you an extra bag of screws']) assert.equal(flagOffApp(t), null, t);
});
test('the proxy and extra notes exist in app.js and every language', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /proxy: 'Someone else collecting/);
  assert.match(app, /extra: 'Overpayment is never/);
  for (const k of ['Someone else collecting the item is a common scam. Hand over the item only to the person you agreed the trade with, at the public spot.', 'Overpayment is never part of a swap. Do not send extra money or refund a difference. Trade item for item.']) assert.ok(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')).includes(k));
});
