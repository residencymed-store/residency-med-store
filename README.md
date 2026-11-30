# Residency Med store (Cloudflare Workers + D1)

Storefront (/) and seller dashboard (/admin). Arabic + English, burgundy and navy. Egypt only. COD, InstaPay, Vodafone Cash (InstaPay and Vodafone are manual: the buyer sends the money and types the reference, the seller presses "Mark paid"; there is no payment gateway).
Free: Cloudflare Workers free plan + D1 free plan (no card needed; check Cloudflare's current limits).

## Files
- src/index.js: the Worker (API + auth). public/: pages, css, js, images (static assets).
- wrangler.jsonc: Worker config. D1 binding is named DB, assets binding ASSETS from ./public.
- schema.sql: all tables + the 4 products at price 0 and stock 0. Paste into the D1 console, or run with wrangler. Safe to run twice.
- migrations/0001_init.sql, seed.sql: the same thing split in two (used by `npm run db:remote`).
- test.mjs: 37 checks (see below).

## Deploy (dashboard or CLI)
1. Create the D1 database named residency-med-db (Cloudflare dashboard > Storage & databases > D1, or `npx wrangler d1 create residency-med-db`). Copy its database_id into wrangler.jsonc (replace REPLACE_WITH_DATABASE_ID).
2. Create the tables: open the D1 console and paste schema.sql, or `npx wrangler d1 execute DB --remote --file=schema.sql`.
3. Set the seller password as a secret (no default exists; without it the login answers 503): `npx wrangler secret put ADMIN_PASSWORD`. Use a long password.
4. Deploy: `npm install && npx wrangler deploy`. Or connect the GitHub repo in Cloudflare (Workers > Create > Import a repository), with build command empty and deploy command `npx wrangler deploy`, then add ADMIN_PASSWORD under Settings > Variables and Secrets (type Secret).
5. Open https://residency-med-store.<your-subdomain>.workers.dev and /admin. Log in, set prices, stock, InstaPay handle and Vodafone number in Settings.
6. Check once: place a test order, see it in /admin > Orders, change its status, then cancel it (stock comes back).

## Run and test on your computer
    npm install
    echo 'ADMIN_PASSWORD=test-pass-123' > .dev.vars
    npm run db:local
    npx wrangler dev --port 8787          # in another terminal:
    BASE=http://localhost:8787 ADMIN_PASSWORD=test-pass-123 node test.mjs
Note: the last test locks the login for 15 minutes after 8 wrong tries (rate limit); clear it with `npx wrangler d1 execute DB --local --command "DELETE FROM login_attempts"`.

## Honest notes
- Images are AI concept renders. Replace public/img/* with real photos.
- Seller login is a signed cookie valid for 24 hours. Changing the ADMIN_PASSWORD secret logs everyone out. Log out only clears the cookie in that browser.
- No emails/SMS/WhatsApp notifications, no courier integration, no customer accounts.
- A custom domain costs money; the free workers.dev address works.
