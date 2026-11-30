# Residency Med store

Buyer storefront + seller dashboard. Node 22+, no npm packages, SQLite built into Node. Free to run.

## Run on your computer
    node seed.js --demo          # optional: fake demo data (skip --demo for a clean start)
    ADMIN_PASSWORD=your-password node server.js
    Store:     http://localhost:3000
    Seller:    http://localhost:3000/admin

## What works end to end
- Buyer: products with live stock per size, cart, checkout (name, phone, city, address), COD / InstaPay / Vodafone Cash, order code, order tracking by code + phone. Arabic (RTL) and English.
- Seller (password login): orders and status flow (new, confirmed, shipped, delivered, cancelled), mark paid, stock per size, prices and unit costs, factory batches (adds stock, tracks what you owe the factory), expenses, profit and cash balance, settings (shipping fee, InstaPay address, Vodafone number).
- Server checks prices and stock itself (a buyer cannot change prices from the browser). Cancelling an order returns stock.

## What is NOT automatic
- InstaPay / Vodafone Cash are manual: the buyer sends the money and types the reference; you check your own app and press "Mark paid". There is no payment gateway.
- No emails/SMS/WhatsApp notifications. No courier integration. No customer accounts.
- Product prices are 0 until you set them (demo data uses fake prices). Images are AI concept renders: replace public/img/* with real photos.

## Going live on a free host (deploy steps)
Start command: `node start.js` (or `npm start`). Node 22+. Health check path: `/healthz`.

Environment variables:
- ADMIN_PASSWORD (required): the seller dashboard password. Choose a long one.
- PORT: set by most hosts automatically.
- DATA_DIR: folder for the local SQLite file (default ./data). Only keeps data across restarts if the host gives a persistent disk.
- TURSO_URL and TURSO_TOKEN (recommended on free hosts): free cloud backup so orders and stock survive restarts and redeploys.

Keep data on a free host with Turso (free plan, check current limits):
1. Create a free account at turso.tech, create a database.
2. Copy its URL (starts with libsql://) and create a database token.
3. Put them in the host's env vars as TURSO_URL and TURSO_TOKEN.
4. Deploy. After every change the app copies the database to Turso (a few hundred ms later). On a fresh start with an empty disk it restores from Turso. First start with an empty Turso seeds the 4 products (price 0).
Honest limits: this backup was tested against a local mock of the Turso API, not a real Turso account, so test it once after deploy (change a setting, redeploy, check it is still there). A change made in the last fraction of a second before a crash can be lost. Meant for one seller and low traffic.

Free hosts (check current limits): Render free web service sleeps after 15 minutes idle (first visit then takes about a minute to wake) and has no persistent disk on the free plan, so use Turso. Other hosts that run Node work the same way.
A custom domain and HTTPS on your own domain cost money (domain is a yearly fee); the host's free subdomain works at first.
