// Residency Med store: zero dependencies. Needs Node 22+.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-me';
if (ADMIN_PASSWORD === 'change-me') console.warn('WARNING: set ADMIN_PASSWORD before going live.');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'store.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name_ar TEXT, name_en TEXT, desc_ar TEXT, desc_en TEXT, color TEXT, price INTEGER NOT NULL DEFAULT 0, unit_cost INTEGER NOT NULL DEFAULT 0, image TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS stock(product_id INTEGER, size TEXT, qty INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(product_id,size));
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT, phone TEXT, city TEXT, address TEXT, notes TEXT, payment_method TEXT, payment_ref TEXT, payment_status TEXT DEFAULT 'pending', status TEXT DEFAULT 'new', subtotal INTEGER, shipping INTEGER, total INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY, order_id INTEGER, product_id INTEGER, name TEXT, size TEXT, qty INTEGER, price INTEGER, unit_cost INTEGER);
CREATE TABLE IF NOT EXISTS order_events(id INTEGER PRIMARY KEY, order_id INTEGER, status TEXT, ts TEXT);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, date TEXT, category TEXT, note TEXT, amount INTEGER);
CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, date TEXT, product_id INTEGER, sizes TEXT, qty INTEGER, total_cost INTEGER, paid INTEGER DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
`);
const SIZES = ['S', 'M', 'L', 'XL'];
const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'];
const METHODS = ['cod', 'instapay', 'vodafone'];
const DEFAULT_SETTINGS = { shipping_fee: '60', instapay_handle: '', vodafone_number: '', whatsapp: '', store_note: '' };
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run(k, v);
const settings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => [r.key, r.value]));
const now = () => new Date().toISOString();
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

// ---- auth (single seller password, signed cookie) ----
const SECRET = crypto.randomBytes(32);
const sign = (v) => v + '.' + crypto.createHmac('sha256', SECRET).update(v).digest('hex');
const sessions = new Set();
function isAdmin(req) {
  const m = /(?:^|; )rm_admin=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [id, sig] = m[1].split('.');
  const ok = sig && crypto.timingSafeEqual(Buffer.from(sig.padEnd(64, '0').slice(0, 64)), Buffer.from(sign(id).split('.')[1]));
  return ok && sessions.has(id);
}
const attempts = new Map();
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };

// ---- helpers ----
const send = (res, code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok, no) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e6) { no(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(new Error('bad json')); } }); });
const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };
const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const fail = (msg, code = 400) => Object.assign(new Error(msg), { code });

function productsWithStock(all) {
  const rows = db.prepare(`SELECT * FROM products ${all ? '' : 'WHERE active=1'} ORDER BY id`).all();
  const st = db.prepare('SELECT * FROM stock').all();
  return rows.map((p) => {
    const stock = Object.fromEntries(SIZES.map((s) => [s, st.find((x) => x.product_id === p.id && x.size === s)?.qty || 0]));
    if (!all) { delete p.unit_cost; }
    return { ...p, stock };
  });
}
function orderFull(o) {
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);
  o.events = db.prepare('SELECT status,ts FROM order_events WHERE order_id=? ORDER BY id').all(o.id);
  return o;
}
function setStatus(id, status) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!o) throw fail('not found', 404);
  if (!STATUSES.includes(status)) throw fail('bad status');
  if (o.status === status) return;
  tx(() => {
    if (status === 'cancelled' && o.status !== 'cancelled') {
      for (const it of db.prepare('SELECT * FROM order_items WHERE order_id=?').all(id))
        db.prepare('UPDATE stock SET qty=qty+? WHERE product_id=? AND size=?').run(it.qty, it.product_id, it.size);
    }
    if (o.status === 'cancelled' && status !== 'cancelled') {
      for (const it of db.prepare('SELECT * FROM order_items WHERE order_id=?').all(id)) {
        const cur = db.prepare('SELECT qty FROM stock WHERE product_id=? AND size=?').get(it.product_id, it.size)?.qty || 0;
        if (cur < it.qty) throw fail('not enough stock to reopen this order');
        db.prepare('UPDATE stock SET qty=qty-? WHERE product_id=? AND size=?').run(it.qty, it.product_id, it.size);
      }
    }
    db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, id);
    if (status === 'delivered' && o.payment_method === 'cod') db.prepare("UPDATE orders SET payment_status='paid' WHERE id=?").run(id);
    db.prepare('INSERT INTO order_events(order_id,status,ts) VALUES(?,?,?)').run(id, status, now());
  });
}
function stats() {
  const delivered = db.prepare("SELECT * FROM orders WHERE status='delivered'").all();
  let revenue = 0, cogs = 0, units = 0;
  for (const o of delivered) {
    revenue += o.total;
    for (const it of db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id)) { cogs += it.unit_cost * it.qty; units += it.qty; }
  }
  const expenses = db.prepare('SELECT COALESCE(SUM(amount),0) a FROM expenses').get().a;
  const factoryTotal = db.prepare('SELECT COALESCE(SUM(total_cost),0) a FROM batches').get().a;
  const factoryPaid = db.prepare('SELECT COALESCE(SUM(paid),0) a FROM batches').get().a;
  const cashIn = db.prepare("SELECT COALESCE(SUM(total),0) a FROM orders WHERE payment_status='paid' AND status!='cancelled'").get().a;
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, db.prepare('SELECT COUNT(*) c FROM orders WHERE status=?').get(s).c]));
  const stockUnits = db.prepare('SELECT COALESCE(SUM(qty),0) a FROM stock').get().a;
  const stockValue = db.prepare('SELECT COALESCE(SUM(s.qty*p.unit_cost),0) a FROM stock s JOIN products p ON p.id=s.product_id').get().a;
  const awaitingCash = db.prepare("SELECT COALESCE(SUM(total),0) a FROM orders WHERE payment_status!='paid' AND status NOT IN ('cancelled')").get().a;
  return { revenue, cogs, expenses, profit: revenue - cogs - expenses, unitsSold: units, factoryTotal, factoryPaid, factoryOwed: factoryTotal - factoryPaid,
    cashIn, cashBalance: cashIn - factoryPaid - expenses, byStatus, stockUnits, stockValue, awaitingCash };
}

// ---- API ----
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  if (p === '/api/products' && m === 'GET') return send(res, 200, productsWithStock(false));
  if (p === '/api/config' && m === 'GET') { const s = settings(); return send(res, 200, { shipping_fee: int(s.shipping_fee), instapay_handle: s.instapay_handle, vodafone_number: s.vodafone_number, whatsapp: s.whatsapp, store_note: s.store_note }); }
  if (p === '/api/orders' && m === 'POST') {
    const b = await readBody(req);
    const name = str(b.name, 100), phone = str(b.phone, 20).replace(/[\s-]/g, ''), city = str(b.city, 60), address = str(b.address, 300);
    if (!name || !city || !address) throw fail('missing fields');
    if (!/^(\+?20|0)?1[0125]\d{8}$/.test(phone)) throw fail('bad phone');
    if (!METHODS.includes(b.payment_method)) throw fail('bad payment method');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 20) throw fail('empty cart');
    const code = 'RM-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const order = tx(() => {
      let subtotal = 0; const lines = [];
      for (const it of b.items) {
        const qty = int(it.qty); const size = str(it.size, 4);
        const prod = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(int(it.product_id));
        if (!prod || !SIZES.includes(size) || qty < 1 || qty > 10) throw fail('bad item');
        const have = db.prepare('SELECT qty FROM stock WHERE product_id=? AND size=?').get(prod.id, size)?.qty || 0;
        if (have < qty) throw fail(`out of stock: ${prod.name_en} ${size}`, 409);
        db.prepare('UPDATE stock SET qty=qty-? WHERE product_id=? AND size=?').run(qty, prod.id, size);
        subtotal += prod.price * qty; lines.push({ prod, size, qty });
      }
      const shipping = int(settings().shipping_fee);
      const r = db.prepare('INSERT INTO orders(code,name,phone,city,address,notes,payment_method,payment_ref,subtotal,shipping,total,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(code, name, phone, city, address, str(b.notes, 300), b.payment_method, str(b.payment_ref, 80), subtotal, shipping, subtotal + shipping, now());
      const id = Number(r.lastInsertRowid);
      for (const l of lines) db.prepare('INSERT INTO order_items(order_id,product_id,name,size,qty,price,unit_cost) VALUES(?,?,?,?,?,?,?)').run(id, l.prod.id, l.prod.name_en, l.size, l.qty, l.prod.price, l.prod.unit_cost);
      db.prepare('INSERT INTO order_events(order_id,status,ts) VALUES(?,?,?)').run(id, 'new', now());
      return db.prepare('SELECT code,total,payment_method FROM orders WHERE id=?').get(id);
    });
    return send(res, 201, order);
  }
  if (p === '/api/track' && m === 'GET') {
    const code = str(url.searchParams.get('code'), 20).toUpperCase(), phone = str(url.searchParams.get('phone'), 20).replace(/[\s-]/g, '');
    const o = db.prepare('SELECT * FROM orders WHERE code=?').get(code);
    if (!o || phone.length < 8 || !o.phone.endsWith(phone.slice(-8))) throw fail('not found', 404);
    const f = orderFull(o);
    return send(res, 200, { code: f.code, status: f.status, payment_method: f.payment_method, payment_status: f.payment_status, total: f.total, shipping: f.shipping, items: f.items.map((i) => ({ name: i.name, size: i.size, qty: i.qty, price: i.price })), events: f.events });
  }
  if (p === '/api/admin/login' && m === 'POST') {
    const ip = req.socket.remoteAddress; const a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 8) throw fail('too many attempts, try later', 429);
    const b = await readBody(req);
    if (!safeEq(String(b.password || ''), ADMIN_PASSWORD)) { a.n++; attempts.set(ip, a); throw fail('wrong password', 401); }
    const id = crypto.randomBytes(16).toString('hex'); sessions.add(id);
    return send(res, 200, { ok: true }, { 'Set-Cookie': `rm_admin=${sign(id)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400` });
  }
  if (p.startsWith('/api/admin/')) {
    if (!isAdmin(req)) throw fail('unauthorized', 401);
    const r = p.slice(11);
    if (r === 'logout' && m === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': 'rm_admin=; Max-Age=0; Path=/' });
    if (r === 'stats') return send(res, 200, stats());
    if (r === 'products' && m === 'GET') return send(res, 200, productsWithStock(true));
    if (r === 'products' && m === 'POST') {
      const b = await readBody(req);
      const id = int(b.id);
      const f = { name_ar: str(b.name_ar, 100), name_en: str(b.name_en, 100), desc_ar: str(b.desc_ar, 600), desc_en: str(b.desc_en, 600), color: str(b.color, 40), price: Math.max(0, int(b.price)), unit_cost: Math.max(0, int(b.unit_cost)), active: b.active ? 1 : 0 };
      if (!f.name_en) throw fail('name required');
      tx(() => {
        let pid = id;
        if (id) db.prepare('UPDATE products SET name_ar=?,name_en=?,desc_ar=?,desc_en=?,color=?,price=?,unit_cost=?,active=? WHERE id=?').run(f.name_ar, f.name_en, f.desc_ar, f.desc_en, f.color, f.price, f.unit_cost, f.active, id);
        else { const slug = f.name_en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + crypto.randomBytes(2).toString('hex');
          pid = Number(db.prepare('INSERT INTO products(slug,name_ar,name_en,desc_ar,desc_en,color,price,unit_cost,image,active) VALUES(?,?,?,?,?,?,?,?,?,?)').run(slug, f.name_ar, f.name_en, f.desc_ar, f.desc_en, f.color, f.price, f.unit_cost, str(b.image, 100) || 'logo.jpg', f.active).lastInsertRowid); }
        for (const s of SIZES) if (b.stock && b.stock[s] !== undefined) db.prepare('INSERT INTO stock(product_id,size,qty) VALUES(?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET qty=excluded.qty').run(pid, s, Math.max(0, int(b.stock[s])));
      });
      return send(res, 200, { ok: true });
    }
    if (r === 'orders' && m === 'GET') return send(res, 200, db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 500').all().map(orderFull));
    let mm;
    if ((mm = /^orders\/(\d+)$/.exec(r)) && m === 'POST') {
      const b = await readBody(req); const id = int(mm[1]);
      if (b.status) setStatus(id, b.status);
      if (b.payment_status) { if (!['pending', 'paid'].includes(b.payment_status)) throw fail('bad'); db.prepare('UPDATE orders SET payment_status=? WHERE id=?').run(b.payment_status, id); }
      return send(res, 200, { ok: true });
    }
    if (r === 'expenses' && m === 'GET') return send(res, 200, db.prepare('SELECT * FROM expenses ORDER BY date DESC,id DESC').all());
    if (r === 'expenses' && m === 'POST') {
      const b = await readBody(req); const amount = int(b.amount);
      if (amount <= 0) throw fail('amount');
      db.prepare('INSERT INTO expenses(date,category,note,amount) VALUES(?,?,?,?)').run(str(b.date, 10) || now().slice(0, 10), str(b.category, 40) || 'other', str(b.note, 200), amount);
      return send(res, 200, { ok: true });
    }
    if ((mm = /^expenses\/(\d+)\/delete$/.exec(r)) && m === 'POST') { db.prepare('DELETE FROM expenses WHERE id=?').run(int(mm[1])); return send(res, 200, { ok: true }); }
    if (r === 'batches' && m === 'GET') return send(res, 200, db.prepare('SELECT b.*, p.name_en pname FROM batches b LEFT JOIN products p ON p.id=b.product_id ORDER BY b.date DESC,b.id DESC').all());
    if (r === 'batches' && m === 'POST') {
      const b = await readBody(req); const pid = int(b.product_id);
      const sizes = Object.fromEntries(SIZES.map((s) => [s, Math.max(0, int(b.sizes?.[s]))])); const qty = Object.values(sizes).reduce((a, c) => a + c, 0);
      if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(pid) || qty < 1) throw fail('product and quantities required');
      const total = Math.max(0, int(b.total_cost));
      tx(() => {
        db.prepare('INSERT INTO batches(date,product_id,sizes,qty,total_cost,paid,note) VALUES(?,?,?,?,?,?,?)').run(str(b.date, 10) || now().slice(0, 10), pid, JSON.stringify(sizes), qty, total, Math.min(total, Math.max(0, int(b.paid))), str(b.note, 200));
        for (const s of SIZES) if (sizes[s]) db.prepare('INSERT INTO stock(product_id,size,qty) VALUES(?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET qty=qty+excluded.qty').run(pid, s, sizes[s]);
        if (b.update_unit_cost !== false && qty) db.prepare('UPDATE products SET unit_cost=? WHERE id=?').run(Math.round(total / qty), pid);
      });
      return send(res, 200, { ok: true });
    }
    if ((mm = /^batches\/(\d+)\/pay$/.exec(r)) && m === 'POST') {
      const b = await readBody(req); const bt = db.prepare('SELECT * FROM batches WHERE id=?').get(int(mm[1]));
      if (!bt) throw fail('not found', 404);
      db.prepare('UPDATE batches SET paid=? WHERE id=?').run(Math.min(bt.total_cost, Math.max(0, bt.paid + int(b.amount))), bt.id);
      return send(res, 200, { ok: true });
    }
    if (r === 'settings' && m === 'GET') return send(res, 200, settings());
    if (r === 'settings' && m === 'POST') {
      const b = await readBody(req);
      for (const k of Object.keys(DEFAULT_SETTINGS)) if (b[k] !== undefined) db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, str(b[k], 200));
      return send(res, 200, { ok: true });
    }
  }
  throw fail('not found', 404);
}

// ---- static ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz') return send(res, 200, { ok: true });
    if (url.pathname.startsWith('/api/')) { const out = await api(req, res, url); if (req.method !== 'GET' && res.statusCode < 400 && global.__persist) global.__persist(); return out; }
    let f = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : url.pathname;
    const full = path.join(__dirname, 'public', path.normalize(f));
    if (!full.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  } catch (e) {
    if (!e.code || typeof e.code !== 'number') console.error(e);
    send(res, typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'server error' });
  }
});
if (require.main === module) server.listen(PORT, () => console.log(`Store: http://localhost:${PORT}   Seller dashboard: http://localhost:${PORT}/admin`));
module.exports = { db, server, PORT };
