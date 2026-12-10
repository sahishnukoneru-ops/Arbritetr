// A small SMTP sender for a Gmail (or any SMTP) account, so no extra service is needed.
// Gmail needs 2-step verification on and an "app password"; the normal password does not work.
import tls from 'node:tls';
import net from 'node:net';

const reply = (socket) => new Promise((resolve, reject) => {
  let buffer = '';
  const onData = (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\r\n');
    // A reply ends on a line like "250 text" (a space after the code, not a dash).
    const last = lines.filter(Boolean).at(-1);
    if (last && /^\d{3} /.test(last) && buffer.endsWith('\r\n')) { cleanup(); resolve({ code: Number(last.slice(0, 3)), text: buffer }); }
  };
  const onError = (e) => { cleanup(); reject(e); };
  const cleanup = () => { socket.off('data', onData); socket.off('error', onError); };
  socket.on('data', onData);
  socket.on('error', onError);
});

const clean = (s) => String(s).replace(/[\r\n]+/g, ' ').trim();

export async function smtpSend({ host, port = 465, secure = true, user, pass, from, fromName = 'SwapYard', to, subject, text }) {
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) throw new Error('bad recipient');
  const socket = await new Promise((resolve, reject) => {
    const s = secure ? tls.connect({ host, port, servername: host }, () => resolve(s)) : net.connect({ host, port }, () => resolve(s));
    s.setTimeout(20000, () => { s.destroy(new Error('mail server timed out')); });
    s.once('error', reject);
  });
  const expect = async (codes) => {
    const r = await reply(socket);
    if (!codes.includes(r.code)) throw new Error(`mail server answered ${r.code}`);
    return r;
  };
  const say = (line) => socket.write(`${line}\r\n`);
  try {
    await expect([220]);
    say('EHLO swapyard'); await expect([250]);
    say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass}`).toString('base64')}`); await expect([235]);
    say(`MAIL FROM:<${user}>`); await expect([250]);
    say(`RCPT TO:<${to}>`); await expect([250, 251]);
    say('DATA'); await expect([354]);
    const body = String(text).replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const headers = [
      `From: =?UTF-8?B?${Buffer.from(clean(fromName)).toString('base64')}?= <${from ?? user}>`,
      `To: <${to}>`,
      `Subject: =?UTF-8?B?${Buffer.from(clean(subject)).toString('base64')}?=`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
    ];
    const encoded = Buffer.from(body).toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '';
    say(`${headers.join('\r\n')}\r\n\r\n${encoded}\r\n.`); await expect([250]);
    say('QUIT');
    return true;
  } finally {
    socket.end();
  }
}
