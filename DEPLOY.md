# Putting SwapYard online

People open `https://swapyard.store` (the old `https://swapyard-app.netlify.app` link also works). Netlify serves the pages.
Every `/api/...` call is passed through to the SwapYard server running on Render, which keeps the
database on a disk that is never wiped. To the browser it is all one site, so sign-in and location work.

Do the steps in order. Prices change, so check each one on the site before you pay.

## 0. Before you start

1. **Merge the hourly agent's pull request** on GitHub (`agent/next` into `main`) once its
   hosting work is listed as done in TASKS.md. Open the repo, go to Pull requests, open the one from
   `agent/next`, read the summary, then press **Merge**. If GitHub says there are conflicts, ask Claude
   to merge it instead.
2. **Decide about the old leaked password in git history.** It was revoked, so it no longer works,
   but it is still visible in old commits. If you want it gone before anything is public, ask Claude to
   rewrite history (this needs a force push and cannot be undone).
3. **Have ready:** your Gmail address for SwapYard and its 16-letter app password (the same values that
   are in your local `.env`). You will type them into Render yourself. Never paste them in chat or GitHub.

## 1. Render: the server

1. Go to render.com and sign up with **GitHub**.
2. When asked, give Render access to the `Arbritetr` repository only.
3. Click **New +** then **Blueprint**, pick `Arbritetr`, branch `main`. Render reads `render.yaml`
   and shows one web service called swapyard with a disk.
   - If there is no Blueprint option or no `render.yaml` yet, use **New + > Web Service** instead:
     runtime **Node**, build command `echo ok`, start command `node server.js`.
     Then under **Disks** add a disk: mount path `/var/data`, size 1 GB.
4. Pick a plan. A disk needs a paid instance (Render's cheapest paid plan, a few dollars a month).
   Without a disk every account is lost when the server restarts.
5. Under **Environment**, set these (Blueprint fills most in; type the secret ones yourself):

   | Name | Value |
   | --- | --- |
   | `HOST` | `0.0.0.0` |
   | `SECURE_COOKIES` | `1` |
   | `DB_PATH` | `/var/data/market.db` |
   | `NODE_VERSION` | `24` |
   | `SAMPLE_DATA` | `1` if you want the sample listings and photos, otherwise leave it out |
   | `GMAIL_USER` | your SwapYard Gmail address |
   | `GMAIL_APP_PASSWORD` | the 16-letter app password |

   Do **not** add `DEMO`, and do not add any Stripe keys. Payments stay off.
6. Press **Deploy**. When it says **Live**, copy the address at the top. It looks like
   `https://swapyard-xxxx.onrender.com`.
7. Check it: open `https://swapyard-xxxx.onrender.com/api/listings` in your browser.
   You should see `[]`, or a list if you turned on sample data.

## 2. Connect Netlify to Render

1. On GitHub, open `public/_redirects` in the repo, press the pencil (edit) button, and replace
   `SWAPYARD-API-HOST` with your Render address **without** `https://`, for example
   `swapyard-xxxx.onrender.com`. Commit to `main`.
   (Or tell Claude the address and it will do this.)

## 3. Netlify: the link

Done on Dec 10: the Netlify project `swapyard-app` exists, deploys `main` from GitHub, is set to Private,
and `netlify.toml` makes it publish only `public`. Skip to step 4 unless you start over.

1. Go to netlify.com and sign up with **GitHub**.
2. **Add new site > Import an existing project > GitHub**, pick `Arbritetr`.
3. Settings:
   - Branch: `main`
   - Base directory: leave empty
   - Build command: leave empty
   - Publish directory: `public`
4. Press **Deploy**.
5. **Site configuration > Change site name**: type `swapyard`. If it is taken, pick another, like
   `swapyard-app`. Your link is then `https://swapyard-app.netlify.app`.

## 4. Check it works

1. Open your Netlify link on your **phone using mobile data** (Wi-Fi off), so you know it works from
   anywhere.
2. Tap **Use my location** and allow it. You should see "Showing listings within 50 mi of you".
3. Sign up with your real email. The 6-digit code should arrive by email.
4. Try it on a laptop on a different network too.

## 5. Make yourself the admin

You need to be admin to handle reports and approve teachers.

1. Sign up on the live site first.
2. In Render, open your service, then **Shell** (paid plans have it).
3. Paste this, with your own email in place of `YOU@EXAMPLE.COM`, and press Enter:

   ```
   node -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.DB_PATH);console.log(d.prepare(\"UPDATE users SET role='admin' WHERE email=?\").run('YOU@EXAMPLE.COM'))"
   ```

   It should print `changes: 1`. Sign out and back in; **Admin** appears in the menu.

## 6. Your own domain (optional)

1. In Netlify: **Domain management > Add a domain > Buy a domain**. Search, pick one, pay.
2. Netlify connects it to the site and turns on HTTPS by itself. This can take up to an hour.
3. Nothing changes on Render. The domain only points at Netlify, and Netlify passes `/api` calls on.

## If something goes wrong

- **Page loads but listings never appear:** `public/_redirects` still has the placeholder, or the Render
  address in it is wrong.
- **Sign-in works then you are signed out at once:** `SECURE_COOKIES` must be `1`, and you must use the
  `https://` link.
- **No email code arrives:** check `GMAIL_USER` and `GMAIL_APP_PASSWORD` in Render, then look at Render's
  **Logs** for a mail error.
- **Everyone's accounts vanished:** the disk is missing or `DB_PATH` does not point inside `/var/data`.
- **First visit is very slow:** some cheap plans sleep when idle and take a moment to wake up.

## Before real people use it

- Payments stay off until an adult has reviewed PAYMENTS.md and the terms, and you have Stripe test keys.
- The privacy policy and terms are drafts. An adult should read them before you share the link widely.
- You are the moderator: check **Admin** for reports.

## Keeping the data on the free plan (Supabase backup)

Render's free plan wipes its disk on every restart. `lib/backup.js` saves an encrypted, compressed copy of the
whole database to Supabase Storage right before shutdown and every 2 minutes after a change, and restores the
newest good copy on start. A hard crash can lose the last 2 minutes.

1. supabase.com, sign in with GitHub, **New project** (free, no card). Wait until it is ready.
2. **Storage > New bucket**, name `swapyard-backup`, keep it **private**.
3. **Project Settings > API**: copy the **Project URL** and the **service_role** key (a secret: only type it into Render).
4. Render > swapyard-api > **Environment**: set `SUPABASE_URL` (the URL) and `SUPABASE_SERVICE_KEY` (the key).
   `BACKUP_SECRET` is generated by the blueprint. Do not change it later, or old copies cannot be read.
5. Deploy. The log shows `Backups: ON`. After that, restarts keep accounts and listings.
