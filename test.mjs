// Run against a running `wrangler dev` (or a deployed URL):  BASE=http://localhost:8787 ADMIN_PASSWORD=... node test.mjs
const BASE = process.env.BASE || 'http://localhost:8787', PW = process.env.ADMIN_PASSWORD || 'test-pass-123';
let cookie = '', pass = 0, failn = 0;
const ok = (c, name) => { c ? pass++ : failn++; console.log((c ? 'PASS ' : 'FAIL ') + name); };
const call = async (method, path, body, ck = cookie) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch {}
  return { s: r.status, j, t, h: r.headers };
};
const phone = '01012345678';
let r = await call('GET', '/api/admin/stats', null, '');
ok(r.s === 401, 'admin API needs login (401)');
r = await call('POST', '/api/admin/login', { password: 'wrong' }, '');
ok(r.s === 401, 'wrong password rejected');
r = await call('POST', '/api/admin/login', { password: PW }, '');
ok(r.s === 200, 'login ok'); cookie = (r.h.get('set-cookie') || '').split(';')[0];
r = await call('GET', '/api/admin/stats'); ok(r.s === 200 && r.j.profit === 0, 'stats after login');
let prods = (await call('GET', '/api/admin/products')).j;
const p = prods[0];
r = await call('POST', '/api/admin/products', { id: p.id, name_ar: p.name_ar, name_en: p.name_en, desc_ar: '', desc_en: '', color: 'Navy', price: 900, unit_cost: 400, active: true, stock: { S: 2, M: 5, L: 5, XL: 5 } });
ok(r.s === 200, 'set price, cost, stock');
r = await call('GET', '/api/products', null, ''); const pub = r.j.find((x) => x.id === p.id);
ok(pub.price === 900 && pub.unit_cost === undefined, 'public product hides unit cost');
// buyer order, tampered price ignored
r = await call('POST', '/api/orders', { name: 'T', phone, city: 'Cairo', address: 'x', payment_method: 'cod', price: 1, total: 1, items: [{ product_id: p.id, size: 'M', qty: 2, price: 1 }] }, '');
ok(r.s === 201 && r.j.total === 1860, 'order total from server prices (900x2+60 shipping), tampering ignored');
const code = r.j.code;
r = await call('GET', '/api/products', null, ''); ok(r.j.find((x) => x.id === p.id).stock.M === 3, 'stock reduced');
r = await call('POST', '/api/orders', { name: 'T', phone, city: 'Cairo', address: 'x', payment_method: 'cod', items: [{ product_id: p.id, size: 'S', qty: 3 }, { product_id: p.id, size: 'M', qty: 1 }] }, '');
ok(r.s === 409, 'oversell rejected (409)');
r = await call('GET', '/api/products', null, ''); const st = r.j.find((x) => x.id === p.id).stock; ok(st.M === 3 && st.S === 2, 'failed order leaves stock untouched');
r = await call('POST', '/api/orders', { name: 'T', phone: '123', city: 'c', address: 'a', payment_method: 'cod', items: [{ product_id: p.id, size: 'M', qty: 1 }] }, ''); ok(r.s === 400, 'bad phone rejected');
r = await call('POST', '/api/orders', { name: 'T', phone, city: 'c', address: 'a', payment_method: 'bitcoin', items: [{ product_id: p.id, size: 'M', qty: 1 }] }, ''); ok(r.s === 400, 'bad payment method rejected');
// tracking
r = await call('GET', `/api/track?code=${code}&phone=${phone}`, null, ''); ok(r.s === 200 && r.j.status === 'new' && r.j.items.length === 1 && !('address' in r.j), 'tracking works with right phone, no address leaked');
r = await call('GET', `/api/track?code=${code}&phone=01099999999`, null, ''); ok(r.s === 404, 'tracking needs the right phone');
// status flow
const orders = (await call('GET', '/api/admin/orders')).j; const o = orders.find((x) => x.code === code);
ok(o && o.items.length === 1 && o.events.length === 1, 'admin sees order with items and events');
r = await call('POST', `/api/admin/orders/${o.id}`, { status: 'cancelled' }); ok(r.s === 200, 'cancel');
r = await call('GET', '/api/products', null, ''); ok(r.j.find((x) => x.id === p.id).stock.M === 5, 'stock restored on cancel');
r = await call('POST', `/api/admin/orders/${o.id}`, { status: 'new' }); ok(r.s === 200, 'reopen');
r = await call('GET', '/api/products', null, ''); ok(r.j.find((x) => x.id === p.id).stock.M === 3, 'stock taken again on reopen');
r = await call('POST', `/api/admin/orders/${o.id}`, { status: 'delivered' });
const o2 = (await call('GET', '/api/admin/orders')).j.find((x) => x.code === code); ok(o2.status === 'delivered' && o2.payment_status === 'paid', 'delivered COD marks paid');
r = await call('GET', '/api/admin/stats'); ok(r.j.revenue === 1860 && r.j.cogs === 800 && r.j.unitsSold === 2, 'stats revenue/cogs/units');
// money
r = await call('POST', '/api/admin/expenses', { amount: 100, category: 'ads', note: 'x' }); ok(r.s === 200, 'add expense');
r = await call('POST', '/api/admin/batches', { product_id: p.id, sizes: { S: 1, M: 1, L: 1, XL: 1 }, total_cost: 2000, paid: 500, note: 'b' }); ok(r.s === 200, 'add factory batch');
r = await call('GET', '/api/admin/stats'); ok(r.j.factoryOwed === 1500 && r.j.expenses === 100 && r.j.profit === 1860 - 800 - 100, 'factory owed and profit');
r = await call('GET', '/api/products', null, ''); ok(r.j.find((x) => x.id === p.id).stock.S === 3, 'batch adds stock');
r = await call('POST', '/api/admin/settings', { shipping_fee: '70', whatsapp: '0100' }); ok(r.s === 200 && (await call('GET', '/api/config', null, '')).j.shipping_fee === 70, 'settings saved');
await call('POST', '/api/admin/settings', { shipping_fee: '60' });
// static + security
for (const [path, want] of [['/', 200], ['/admin', 200], ['/img/logo.jpg', 200], ['/store.js', 200], ['/nope-xyz', 404], ['/..%2f..%2fwrangler.jsonc', 404], ['/healthz', 200]]) { r = await call('GET', path, null, ''); ok(r.s === want, `GET ${path} -> ${want} (got ${r.s})`); }
r = await call('GET', '/wrangler.jsonc', null, ''); ok(r.s === 404, 'source files are not served');
r = await call('GET', '/', null, ''); ok(!/\bnull\b|undefined/.test(r.t.replace(/<script[\s\S]*?<\/script>/g, '')), 'no stray null/undefined in home HTML');
// tampered cookie
r = await call('GET', '/api/admin/stats', null, 'rm_admin=' + (Date.now() + 1e9) + '.deadbeef'); ok(r.s === 401, 'forged cookie rejected');
// rate limit (last)
let last; for (let i = 0; i < 10; i++) last = await call('POST', '/api/admin/login', { password: 'bad' + i }, ''); ok(last.s === 429, 'login rate limit (429)');
console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
