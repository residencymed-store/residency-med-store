// Residency Med store on Cloudflare Workers + D1. No npm runtime dependencies.
// Secret needed: ADMIN_PASSWORD (set with `wrangler secret put ADMIN_PASSWORD`). There is no default.

const SIZES = ['S', 'M', 'L', 'XL'];
const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'];
const METHODS = ['cod', 'instapay', 'vodafone'];
const DEFAULT_SETTINGS = ['shipping_fee', 'instapay_handle', 'vodafone_number', 'whatsapp', 'store_note'];
const enc = new TextEncoder();

const json = (code, body, headers = {}) => new Response(JSON.stringify(body), { status: code, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers } });
const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };
const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const fail = (msg, code = 400) => Object.assign(new Error(msg), { code });
const now = () => new Date().toISOString();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function readBody(req) {
  const t = await req.text();
  if (t.length > 1e6) throw fail('too big');
  try { return t ? JSON.parse(t) : {}; } catch { throw fail('bad json'); }
}

// ---- auth: stateless signed cookie. Key comes from the ADMIN_PASSWORD secret, so changing it logs everyone out ----
async function hmac(env, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode('rm-session|' + env.ADMIN_PASSWORD), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
async function sha(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
async function safeEq(a, b) { const x = await sha(a), y = await sha(b); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const m = /(?:^|; )rm_admin=([^;]+)/.exec(req.headers.get('Cookie') || '');
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return await safeEq(sig, await hmac(env, exp));
}

// ---- data helpers ----
const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
const first = async (env, sql, ...args) => await env.DB.prepare(sql).bind(...args).first();
const stmt = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);

async function settings(env) { return Object.fromEntries((await all(env, 'SELECT key,value FROM settings')).map((r) => [r.key, r.value])); }

async function productsWithStock(env, includeAll) {
  const rows = await all(env, `SELECT * FROM products ${includeAll ? '' : 'WHERE active=1'} ORDER BY id`);
  const st = await all(env, 'SELECT * FROM stock');
  return rows.map((p) => {
    const stock = Object.fromEntries(SIZES.map((s) => [s, st.find((x) => x.product_id === p.id && x.size === s)?.qty || 0]));
    if (!includeAll) delete p.unit_cost;
    return { ...p, stock };
  });
}

async function ordersFull(env, orders) {
  if (!orders.length) return orders;
  const ids = orders.map((o) => o.id);
  const ph = ids.map(() => '?').join(',');
  const items = await all(env, `SELECT * FROM order_items WHERE order_id IN (${ph})`, ...ids);
  const events = await all(env, `SELECT order_id,status,ts FROM order_events WHERE order_id IN (${ph}) ORDER BY id`, ...ids);
  for (const o of orders) {
    o.items = items.filter((i) => i.order_id === o.id);
    o.events = events.filter((e) => e.order_id === o.id).map(({ status, ts }) => ({ status, ts }));
  }
  return orders;
}

async function setStatus(env, id, status) {
  const o = await first(env, 'SELECT * FROM orders WHERE id=?', id);
  if (!o) throw fail('not found', 404);
  if (!STATUSES.includes(status)) throw fail('bad status');
  if (o.status === status) return;
  const items = await all(env, 'SELECT * FROM order_items WHERE order_id=?', id);
  const ops = [];
  if (status === 'cancelled' && o.status !== 'cancelled') {
    for (const it of items) ops.push(stmt(env, 'UPDATE stock SET qty=qty+? WHERE product_id=? AND size=?', it.qty, it.product_id, it.size));
  }
  if (o.status === 'cancelled' && status !== 'cancelled') {
    for (const it of items) {
      const cur = (await first(env, 'SELECT qty FROM stock WHERE product_id=? AND size=?', it.product_id, it.size))?.qty || 0;
      if (cur < it.qty) throw fail('not enough stock to reopen this order');
      // guarded: only subtracts if the stock is still there
      ops.push(stmt(env, 'UPDATE stock SET qty=qty-? WHERE product_id=? AND size=? AND qty>=?', it.qty, it.product_id, it.size, it.qty));
    }
  }
  ops.push(stmt(env, 'UPDATE orders SET status=? WHERE id=?', status, id));
  if (status === 'delivered' && o.payment_method === 'cod') ops.push(stmt(env, "UPDATE orders SET payment_status='paid' WHERE id=?", id));
  ops.push(stmt(env, 'INSERT INTO order_events(order_id,status,ts) VALUES(?,?,?)', id, status, now()));
  await env.DB.batch(ops);
}

async function stats(env) {
  const d = await first(env, "SELECT COALESCE(SUM(o.total),0) revenue FROM orders o WHERE o.status='delivered'");
  const c = await first(env, "SELECT COALESCE(SUM(i.unit_cost*i.qty),0) cogs, COALESCE(SUM(i.qty),0) units FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status='delivered'");
  const expenses = (await first(env, 'SELECT COALESCE(SUM(amount),0) a FROM expenses')).a;
  const factoryTotal = (await first(env, 'SELECT COALESCE(SUM(total_cost),0) a FROM batches')).a;
  const factoryPaid = (await first(env, 'SELECT COALESCE(SUM(paid),0) a FROM batches')).a;
  const cashIn = (await first(env, "SELECT COALESCE(SUM(total),0) a FROM orders WHERE payment_status='paid' AND status!='cancelled'")).a;
  const counts = await all(env, 'SELECT status, COUNT(*) c FROM orders GROUP BY status');
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, counts.find((x) => x.status === s)?.c || 0]));
  const stockUnits = (await first(env, 'SELECT COALESCE(SUM(qty),0) a FROM stock')).a;
  const stockValue = (await first(env, 'SELECT COALESCE(SUM(s.qty*p.unit_cost),0) a FROM stock s JOIN products p ON p.id=s.product_id')).a;
  const awaitingCash = (await first(env, "SELECT COALESCE(SUM(total),0) a FROM orders WHERE payment_status!='paid' AND status NOT IN ('cancelled')")).a;
  const revenue = d.revenue, cogs = c.cogs;
  return { revenue, cogs, expenses, profit: revenue - cogs - expenses, unitsSold: c.units, factoryTotal, factoryPaid, factoryOwed: factoryTotal - factoryPaid,
    cashIn, cashBalance: cashIn - factoryPaid - expenses, byStatus, stockUnits, stockValue, awaitingCash };
}

async function createOrder(env, b) {
  const name = str(b.name, 100), phone = str(b.phone, 20).replace(/[\s-]/g, ''), city = str(b.city, 60), address = str(b.address, 300);
  if (!name || !city || !address) throw fail('missing fields');
  if (!/^(\+?20|0)?1[0125]\d{8}$/.test(phone)) throw fail('bad phone');
  if (!METHODS.includes(b.payment_method)) throw fail('bad payment method');
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 20) throw fail('empty cart');
  // validate lines, prices come from the database only
  const lines = []; let subtotal = 0;
  for (const it of b.items) {
    const qty = int(it.qty), size = str(it.size, 4);
    const prod = await first(env, 'SELECT * FROM products WHERE id=? AND active=1', int(it.product_id));
    if (!prod || !SIZES.includes(size) || qty < 1 || qty > 10) throw fail('bad item');
    lines.push({ prod, size, qty }); subtotal += prod.price * qty;
  }
  // reserve stock first with guarded updates; undo if any line fails
  const reserve = lines.map((l) => stmt(env, 'UPDATE stock SET qty=qty-? WHERE product_id=? AND size=? AND qty>=?', l.qty, l.prod.id, l.size, l.qty));
  const rr = await env.DB.batch(reserve);
  const bad = lines.findIndex((_, i) => !rr[i].meta.changes);
  if (bad >= 0) {
    const undo = lines.filter((_, i) => rr[i].meta.changes).map((l) => stmt(env, 'UPDATE stock SET qty=qty+? WHERE product_id=? AND size=?', l.qty, l.prod.id, l.size));
    if (undo.length) await env.DB.batch(undo);
    throw fail(`out of stock: ${lines[bad].prod.name_en} ${lines[bad].size}`, 409);
  }
  try {
    const shipping = int((await settings(env)).shipping_fee);
    const code = 'RM-' + randHex(3).toUpperCase();
    const ts = now();
    await env.DB.batch([
      stmt(env, 'INSERT INTO orders(code,name,phone,city,address,notes,payment_method,payment_ref,subtotal,shipping,total,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', code, name, phone, city, address, str(b.notes, 300), b.payment_method, str(b.payment_ref, 80), subtotal, shipping, subtotal + shipping, ts),
      ...lines.map((l) => stmt(env, 'INSERT INTO order_items(order_id,product_id,name,size,qty,price,unit_cost) VALUES((SELECT id FROM orders WHERE code=?),?,?,?,?,?,?)', code, l.prod.id, l.prod.name_en, l.size, l.qty, l.prod.price, l.prod.unit_cost)),
      stmt(env, "INSERT INTO order_events(order_id,status,ts) VALUES((SELECT id FROM orders WHERE code=?),'new',?)", code, ts),
    ]);
    return { code, total: subtotal + shipping, payment_method: b.payment_method };
  } catch (e) {
    await env.DB.batch(lines.map((l) => stmt(env, 'UPDATE stock SET qty=qty+? WHERE product_id=? AND size=?', l.qty, l.prod.id, l.size)));
    throw e;
  }
}

// ---- API ----
async function api(req, env, url) {
  const p = url.pathname, m = req.method;
  if (p === '/api/products' && m === 'GET') return json(200, await productsWithStock(env, false));
  if (p === '/api/config' && m === 'GET') { const s = await settings(env); return json(200, { shipping_fee: int(s.shipping_fee), instapay_handle: s.instapay_handle, vodafone_number: s.vodafone_number, whatsapp: s.whatsapp, store_note: s.store_note }); }
  if (p === '/api/orders' && m === 'POST') return json(201, await createOrder(env, await readBody(req)));
  if (p === '/api/track' && m === 'GET') {
    const code = str(url.searchParams.get('code'), 20).toUpperCase(), phone = str(url.searchParams.get('phone'), 20).replace(/[\s-]/g, '');
    const o = await first(env, 'SELECT * FROM orders WHERE code=?', code);
    if (!o || phone.length < 8 || !o.phone.endsWith(phone.slice(-8))) throw fail('not found', 404);
    const [f] = await ordersFull(env, [o]);
    return json(200, { code: f.code, status: f.status, payment_method: f.payment_method, payment_status: f.payment_status, total: f.total, shipping: f.shipping, items: f.items.map((i) => ({ name: i.name, size: i.size, qty: i.qty, price: i.price })), events: f.events });
  }
  if (p === '/api/admin/login' && m === 'POST') {
    if (!env.ADMIN_PASSWORD) throw fail('ADMIN_PASSWORD secret is not set on this Worker', 503);
    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    const t = Date.now();
    let a = await first(env, 'SELECT n,t FROM login_attempts WHERE ip=?', ip);
    if (!a || t - a.t > 15 * 60e3) a = { n: 0, t };
    if (a.n >= 8) throw fail('too many attempts, try later', 429);
    const b = await readBody(req);
    if (!(await safeEq(String(b.password || ''), env.ADMIN_PASSWORD))) {
      await stmt(env, 'INSERT INTO login_attempts(ip,n,t) VALUES(?,?,?) ON CONFLICT(ip) DO UPDATE SET n=excluded.n, t=excluded.t', ip, a.n + 1, a.t).run();
      throw fail('wrong password', 401);
    }
    await stmt(env, 'DELETE FROM login_attempts WHERE ip=?', ip).run();
    const exp = String(Date.now() + 86400e3);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return json(200, { ok: true }, { 'Set-Cookie': `rm_admin=${exp}.${await hmac(env, exp)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secure}` });
  }
  if (p.startsWith('/api/admin/')) {
    if (!(await isAdmin(req, env))) throw fail('unauthorized', 401);
    const r = p.slice(11);
    if (r === 'logout' && m === 'POST') return json(200, { ok: true }, { 'Set-Cookie': 'rm_admin=; Max-Age=0; Path=/' });
    if (r === 'stats') return json(200, await stats(env));
    if (r === 'products' && m === 'GET') return json(200, await productsWithStock(env, true));
    if (r === 'products' && m === 'POST') {
      const b = await readBody(req);
      const id = int(b.id);
      const f = { name_ar: str(b.name_ar, 100), name_en: str(b.name_en, 100), desc_ar: str(b.desc_ar, 600), desc_en: str(b.desc_en, 600), color: str(b.color, 40), price: Math.max(0, int(b.price)), unit_cost: Math.max(0, int(b.unit_cost)), active: b.active ? 1 : 0 };
      if (!f.name_en) throw fail('name required');
      let pid = id;
      if (id) {
        await stmt(env, 'UPDATE products SET name_ar=?,name_en=?,desc_ar=?,desc_en=?,color=?,price=?,unit_cost=?,active=? WHERE id=?', f.name_ar, f.name_en, f.desc_ar, f.desc_en, f.color, f.price, f.unit_cost, f.active, id).run();
      } else {
        const slug = f.name_en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + randHex(2);
        const r2 = await stmt(env, 'INSERT INTO products(slug,name_ar,name_en,desc_ar,desc_en,color,price,unit_cost,image,active) VALUES(?,?,?,?,?,?,?,?,?,?)', slug, f.name_ar, f.name_en, f.desc_ar, f.desc_en, f.color, f.price, f.unit_cost, str(b.image, 100) || 'logo.jpg', f.active).run();
        pid = r2.meta.last_row_id;
      }
      const ops = [];
      for (const s of SIZES) if (b.stock && b.stock[s] !== undefined) ops.push(stmt(env, 'INSERT INTO stock(product_id,size,qty) VALUES(?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET qty=excluded.qty', pid, s, Math.max(0, int(b.stock[s]))));
      if (ops.length) await env.DB.batch(ops);
      return json(200, { ok: true });
    }
    if (r === 'orders' && m === 'GET') return json(200, await ordersFull(env, await all(env, 'SELECT * FROM orders ORDER BY id DESC LIMIT 500')));
    let mm;
    if ((mm = /^orders\/(\d+)$/.exec(r)) && m === 'POST') {
      const b = await readBody(req); const id = int(mm[1]);
      if (b.status) await setStatus(env, id, b.status);
      if (b.payment_status) { if (!['pending', 'paid'].includes(b.payment_status)) throw fail('bad'); await stmt(env, 'UPDATE orders SET payment_status=? WHERE id=?', b.payment_status, id).run(); }
      return json(200, { ok: true });
    }
    if (r === 'expenses' && m === 'GET') return json(200, await all(env, 'SELECT * FROM expenses ORDER BY date DESC,id DESC'));
    if (r === 'expenses' && m === 'POST') {
      const b = await readBody(req); const amount = int(b.amount);
      if (amount <= 0) throw fail('amount');
      await stmt(env, 'INSERT INTO expenses(date,category,note,amount) VALUES(?,?,?,?)', str(b.date, 10) || now().slice(0, 10), str(b.category, 40) || 'other', str(b.note, 200), amount).run();
      return json(200, { ok: true });
    }
    if ((mm = /^expenses\/(\d+)\/delete$/.exec(r)) && m === 'POST') { await stmt(env, 'DELETE FROM expenses WHERE id=?', int(mm[1])).run(); return json(200, { ok: true }); }
    if (r === 'batches' && m === 'GET') return json(200, await all(env, 'SELECT b.*, p.name_en pname FROM batches b LEFT JOIN products p ON p.id=b.product_id ORDER BY b.date DESC,b.id DESC'));
    if (r === 'batches' && m === 'POST') {
      const b = await readBody(req); const pid = int(b.product_id);
      const sizes = Object.fromEntries(SIZES.map((s) => [s, Math.max(0, int(b.sizes?.[s]))])); const qty = Object.values(sizes).reduce((a, c) => a + c, 0);
      if (!(await first(env, 'SELECT 1 x FROM products WHERE id=?', pid)) || qty < 1) throw fail('product and quantities required');
      const total = Math.max(0, int(b.total_cost));
      const ops = [stmt(env, 'INSERT INTO batches(date,product_id,sizes,qty,total_cost,paid,note) VALUES(?,?,?,?,?,?,?)', str(b.date, 10) || now().slice(0, 10), pid, JSON.stringify(sizes), qty, total, Math.min(total, Math.max(0, int(b.paid))), str(b.note, 200))];
      for (const s of SIZES) if (sizes[s]) ops.push(stmt(env, 'INSERT INTO stock(product_id,size,qty) VALUES(?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET qty=qty+excluded.qty', pid, s, sizes[s]));
      if (b.update_unit_cost !== false && qty) ops.push(stmt(env, 'UPDATE products SET unit_cost=? WHERE id=?', Math.round(total / qty), pid));
      await env.DB.batch(ops);
      return json(200, { ok: true });
    }
    if ((mm = /^batches\/(\d+)\/pay$/.exec(r)) && m === 'POST') {
      const b = await readBody(req); const bt = await first(env, 'SELECT * FROM batches WHERE id=?', int(mm[1]));
      if (!bt) throw fail('not found', 404);
      await stmt(env, 'UPDATE batches SET paid=? WHERE id=?', Math.min(bt.total_cost, Math.max(0, bt.paid + int(b.amount))), bt.id).run();
      return json(200, { ok: true });
    }
    if (r === 'settings' && m === 'GET') return json(200, await settings(env));
    if (r === 'settings' && m === 'POST') {
      const b = await readBody(req);
      const ops = DEFAULT_SETTINGS.filter((k) => b[k] !== undefined).map((k) => stmt(env, 'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, str(b[k], 200)));
      if (ops.length) await env.DB.batch(ops);
      return json(200, { ok: true });
    }
  }
  throw fail('not found', 404);
}

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url);
      if (url.pathname === '/healthz') return json(200, { ok: true });
      if (url.pathname.startsWith('/api/')) return await api(req, env, url);
            return env.ASSETS.fetch(req);
    } catch (e) {
      if (!e.code || typeof e.code !== 'number') console.error(e);
      return json(typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'server error' });
    }
  },
};
