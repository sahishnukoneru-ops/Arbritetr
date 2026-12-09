// Sends the 6-digit codes by email. With no mail account set up, codes only go to the server log (local demos).
// Settings come from the environment, never from the code or the repository:
//   BREVO_API_KEY  your Brevo API key
//   MAIL_FROM      the sender address you verified in Brevo
//   MAIL_FROM_NAME optional display name, default SwapYard
// Or, to send from a Gmail account instead (2-step verification on, app password made):
//   GMAIL_USER         the Gmail address
//   GMAIL_APP_PASSWORD the 16-letter app password
import { throttle } from './security.js';
import { smtpSend } from './smtp.js';

let mailer = async ({ to, subject, text }) => {
  const gmail = process.env.GMAIL_USER;
  const app = process.env.GMAIL_APP_PASSWORD;
  if (gmail && app && !process.env.BREVO_API_KEY) {
    return smtpSend({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT) || 465, secure: process.env.SMTP_SECURE !== '0',
      user: gmail, pass: app, fromName: process.env.MAIL_FROM_NAME || 'SwapYard', to, subject, text });
  }
  const key = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return false;
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: process.env.MAIL_FROM_NAME || 'SwapYard', email: from }, to: [{ email: to }], subject, textContent: text }),
  });
  if (!res.ok) throw new Error(`mail provider answered ${res.status}`);
  return true;
};

// Tests swap in a fake so nothing is really sent.
export const setMailer = (fn) => { const old = mailer; mailer = fn; return old; };
export const mailConfigured = () => !!((process.env.BREVO_API_KEY && process.env.MAIL_FROM) || (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD));

// The global cap stops anyone using sign-up to make us email strangers in bulk.
export function sendCode(db, { to, kind, code }) {
  const subjects = { signup: 'Your SwapYard verification code', reset: 'Your SwapYard password reset code', teacher: 'Your SwapYard school email code' };
  const text = `Your SwapYard code is ${code}.\n\nIt works for a short time. If you did not ask for it, you can ignore this email.`;
  try { throttle(db, 'mail:all', 300, 60 * 60 * 1000); } catch { return Promise.resolve(false); }
  return mailer({ to, subject: subjects[kind], text })
    .then((sent) => {
      // Nothing was sent, so the code goes to the server log instead (local demos only).
      if (!sent) console.log(`Code for ${to} (${kind}): ${code}`);
      return sent;
    })
    .catch((e) => { console.error(`Could not send ${kind} email: ${e.message}`); return false; });
}
