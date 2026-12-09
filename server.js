import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb, seedDemo, seedDemoExtras, attachDemoPhotos, attachDemoPlaces } from './lib/db.js';
import { createApp } from './lib/app.js';

const demo = process.env.DEMO === '1';
const port = Number(process.env.PORT) || 3000;
// Demo mode shows verification codes on screen, so it only listens on this computer.
const host = demo ? '127.0.0.1' : process.env.HOST || '127.0.0.1';

mkdirSync(new URL('./data', import.meta.url), { recursive: true });
const db = openDb(fileURLToPath(new URL(`./data/${demo ? 'market-demo' : 'market'}.db`, import.meta.url)));
if (demo) { seedDemo(db); seedDemoExtras(db); attachDemoPhotos(db); attachDemoPlaces(db); }

createApp(db, { demo, secure: process.env.SECURE_COOKIES === '1' })
  .listen(port, host, () => console.log(`SwapYard running at http://localhost:${port}${demo ? ' (demo mode)' : ''}`));
