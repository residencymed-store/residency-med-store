let lang = localStorage.rm_alang || 'en';
const L = (ar, en) => (lang === 'ar' ? ar : en);
const app = document.getElementById('app');
const SIZES = ['S', 'M', 'L', 'XL'];
const ST = { new: ['جديد', 'New'], confirmed: ['مؤكد', 'Confirmed'], shipped: ['اتشحن', 'Shipped'], delivered: ['اتسلم', 'Delivered'], cancelled: ['ملغي', 'Cancelled'] };
const PM = { cod: ['عند الاستلام', 'COD'], instapay: ['إنستا باي', 'InstaPay'], vodafone: ['فودافون كاش', 'Vodafone Cash'] };
let tab = localStorage.rm_tab || 'overview';
const TABS = [['overview', 'نظرة عامة', 'Overview'], ['orders', 'الأوردرات', 'Orders'], ['inventory', 'المخزن والمنتجات', 'Inventory'], ['factory', 'المصنع', 'Factory'], ['money', 'الفلوس والمصاريف', 'Money'], ['settings', 'الإعدادات', 'Settings']];
const pill = (cls, txt) => h('span', { class: 'pill ' + cls }, txt);
const kpi = (label, val, cls, sub) => h('div', { class: 'kpi ' + (cls || '') }, h('small', {}, label), h('b', {}, val), sub && h('small', {}, sub));
const num = (id, v = '', ph = '') => h('input', { id, type: 'number', min: 0, value: v, placeholder: ph, inputmode: 'numeric' });
const gv = (id) => document.getElementById(id)?.value ?? '';
const dt = (s) => new Date(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

function shell(content) {
  document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  app.replaceChildren(
    h('div', { class: 'top' }, h('strong', {}, 'RESIDENCY MED · ' + L('لوحة البائع', 'Seller dashboard')), h('span', {},
      h('button', { class: 'btn sec sm', style: 'color:#F6F1E7;border-color:#F6F1E7', onclick: () => { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.rm_alang = lang; render(); } }, L('English', 'عربي')), ' ',
      h('button', { class: 'btn sec sm', style: 'color:#F6F1E7;border-color:#F6F1E7', onclick: async () => { await api('/api/admin/logout', {}); render(); } }, L('خروج', 'Log out')))),
    h('nav', { class: 'tabs' }, TABS.map((x) => h('button', { class: tab === x[0] ? 'on' : '', onclick: () => { tab = x[0]; localStorage.rm_tab = tab; render(); } }, L(x[1], x[2])))),
    h('main', { class: 'main' }, content));
}
function login(err) {
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const e = h('p', { class: 'err' }, err || '');
  const go = async () => { try { await api('/api/admin/login', { password: gv('pw') }); render(); } catch (x) { login(x.status === 429 ? x.message : L('الباسورد غلط', 'Wrong password')); } };
  app.replaceChildren(h('div', { class: 'wrap', style: 'padding-top:48px' }, h('h2', {}, L('دخول البائع', 'Seller login')), h('label', { class: 'fld' }, h('span', {}, L('الباسورد', 'Password')), h('input', { id: 'pw', type: 'password', autocomplete: 'current-password', onkeydown: (ev) => ev.key === 'Enter' && go() })), e, h('button', { class: 'btn', onclick: go }, L('دخول', 'Log in'))));
}
const safe = (fn) => async (...a) => { try { await fn(...a); } catch (e) { alert(e.message); } };

async function overview() {
  const s = await api('/api/admin/stats'), orders = await api('/api/admin/orders');
  const open = orders.filter((o) => ['new', 'confirmed'].includes(o.status));
  return h('div', {}, h('h2', {}, L('نظرة عامة', 'Overview')),
    h('div', { class: 'cards' }, kpi(L('أوردرات جديدة', 'New orders'), s.byStatus.new, s.byStatus.new ? 'badk' : ''), kpi(L('في الشحن', 'Shipped'), s.byStatus.shipped), kpi(L('اتسلمت', 'Delivered'), s.byStatus.delivered), kpi(L('قطع في المخزن', 'Units in stock'), s.stockUnits, '', L('قيمتها بالتكلفة ', 'At cost ') + egp(s.stockValue))),
    h('div', { class: 'cards' }, kpi(L('المبيعات (المسلّم)', 'Revenue (delivered)'), egp(s.revenue)), kpi(L('تكلفة القطع المباعة', 'Cost of goods sold'), egp(s.cogs)), kpi(L('مصاريف', 'Expenses'), egp(s.expenses)), kpi(L('الربح', 'Profit'), egp(s.profit), s.profit >= 0 ? 'good' : 'badk')),
    h('div', { class: 'cards' }, kpi(L('فلوس دخلت', 'Cash in'), egp(s.cashIn)), kpi(L('مدفوع للمصنع', 'Paid to factory'), egp(s.factoryPaid)), kpi(L('متبقي للمصنع', 'Owed to factory'), egp(s.factoryOwed), s.factoryOwed ? 'badk' : ''), kpi(L('رصيد الكاش', 'Cash balance'), egp(s.cashBalance), s.cashBalance >= 0 ? 'good' : 'badk', L('متوقع تحصيله: ', 'Still to collect: ') + egp(s.awaitingCash))),
    h('h3', {}, L('محتاجة تصرف', 'Needs action')), open.length ? ordersTable(open.slice(0, 8), true) : h('p', { class: 'bd' }, L('مفيش أوردرات مستنية.', 'Nothing waiting.')),
    h('p', { class: 'bd' }, L('الربح = مبيعات الأوردرات المسلّمة (بالشحن) - تكلفة القطع - المصاريف. تكلفة القطعة من آخر دفعة مصنع.', 'Profit = delivered orders (incl. shipping) - cost of goods - expenses. Unit cost comes from the latest factory batch.')));
}
function ordersTable(list, compact) {
  const rows = list.map((o) => h('tr', {},
    h('td', {}, h('strong', {}, h('bdi', {}, o.code)), h('div', { class: 'bd' }, dt(o.created_at))),
    h('td', {}, o.name, h('div', { class: 'bd' }, h('bdi', {}, o.phone)), h('div', { class: 'bd' }, o.city + ' · ' + o.address), o.notes && h('div', { class: 'bd' }, '“' + o.notes + '”')),
    h('td', {}, o.items.map((i) => h('div', {}, `${i.name} ${i.size} ×${i.qty}`))),
    h('td', {}, egp(o.total), h('div', { class: 'bd' }, L(...PM[o.payment_method].map((x) => x)) , o.payment_ref && h('div', {}, 'ref: ', h('bdi', {}, o.payment_ref))), pill(o.payment_status === 'paid' ? 'paid' : '', o.payment_status === 'paid' ? L('مدفوع', 'Paid') : L('لسه', 'Unpaid'))),
    h('td', {}, pill(o.status, L(...ST[o.status])), h('div', { class: 'row' }, h('select', { onchange: safe(async (ev) => { await api('/api/admin/orders/' + o.id, { status: ev.target.value }); render(); }) }, Object.keys(ST).map((s) => h('option', { value: s, selected: s === o.status }, L(...ST[s])))),
      o.payment_status !== 'paid' && o.status !== 'cancelled' && h('button', { class: 'btn sm sec', onclick: safe(async () => { await api('/api/admin/orders/' + o.id, { payment_status: 'paid' }); render(); }) }, L('تم الدفع', 'Mark paid'))))));
  return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['الكود', 'العميل', 'المنتجات', 'الدفع', 'الحالة'].map((x, i) => h('th', {}, L(x, ['Code', 'Customer', 'Items', 'Payment', 'Status'][i]))))), h('tbody', {}, rows)));
}
async function orders() {
  const all = await api('/api/admin/orders'); let f = localStorage.rm_of || 'all';
  const box = h('div', {});
  const draw = () => box.replaceChildren(ordersTable(f === 'all' ? all : all.filter((o) => o.status === f)));
  draw();
  return h('div', {}, h('h2', {}, L('الأوردرات', 'Orders')), h('div', { class: 'row' }, h('select', { onchange: (ev) => { f = ev.target.value; localStorage.rm_of = f; draw(); } }, h('option', { value: 'all', selected: f === 'all' }, L('الكل', 'All') + ` (${all.length})`), Object.keys(ST).map((s) => h('option', { value: s, selected: f === s }, L(...ST[s]))))),
    h('p', { class: 'bd' }, L('الإلغاء بيرجّع القطع للمخزن. تسليم الكاش بيعلّم الأوردر مدفوع تلقائي.', 'Cancelling returns the stock. Delivering a COD order marks it paid automatically.')), box);
}
async function inventory() {
  const ps = await api('/api/admin/products');
  const cards = ps.map((p) => h('div', { class: 'panel' }, h('div', { class: 'row' }, h('img', { src: '/img/' + p.image, style: 'width:56px;height:70px;object-fit:cover;border-radius:4px', alt: '' }), h('strong', {}, p.name_en + ' / ' + p.name_ar), p.active ? pill('confirmed', L('ظاهر', 'Live')) : pill('', L('مخفي', 'Hidden'))),
    h('div', { class: 'g2' }, h('label', { class: 'fld' }, h('span', {}, L('سعر البيع (جنيه)', 'Price (EGP)')), num('pr' + p.id, p.price)), h('label', { class: 'fld' }, h('span', {}, L('تكلفة القطعة (جنيه)', 'Unit cost (EGP)')), num('uc' + p.id, p.unit_cost))),
    h('div', { class: 'bd' }, L('المخزن لكل مقاس', 'Stock per size')), h('div', { class: 'g4' }, SIZES.map((s) => h('label', {}, s, num(`st${p.id}${s}`, p.stock[s])))),
    h('div', { class: 'row' }, h('label', {}, h('input', { type: 'checkbox', id: 'ac' + p.id, checked: !!p.active }), ' ' + L('ظاهر في المتجر', 'Show in store')),
      h('button', { class: 'btn sm', onclick: safe(async () => { await api('/api/admin/products', { ...p, price: gv('pr' + p.id), unit_cost: gv('uc' + p.id), active: document.getElementById('ac' + p.id).checked, stock: Object.fromEntries(SIZES.map((s) => [s, gv(`st${p.id}${s}`)])) }); render(); }) }, L('حفظ', 'Save')))));
  return h('div', {}, h('h2', {}, L('المخزن والمنتجات', 'Inventory & products')), h('p', { class: 'bd' }, L('المنتج بسعر 0 مش بيتباع. الأسعار والتكاليف هنا أنت اللي بتحددها.', 'A product with price 0 cannot be bought. You set prices and costs here.')), cards);
}
async function factory() {
  const [bs, ps] = await Promise.all([api('/api/admin/batches'), api('/api/admin/products')]);
  const form = h('div', { class: 'panel' }, h('h3', {}, L('دفعة جديدة من المصنع (بتزود المخزن)', 'New factory batch (adds to stock)')),
    h('div', { class: 'row' }, h('select', { id: 'bp' }, ps.map((p) => h('option', { value: p.id }, p.name_en))), h('input', { id: 'bd', type: 'date', value: new Date().toISOString().slice(0, 10) })),
    h('div', { class: 'g4' }, SIZES.map((s) => h('label', {}, s, num('bs' + s, 0)))),
    h('div', { class: 'g2' }, h('label', { class: 'fld' }, h('span', {}, L('إجمالي تكلفة الدفعة', 'Batch total cost')), num('bc')), h('label', { class: 'fld' }, h('span', {}, L('اللي اتدفع للمصنع', 'Paid so far')), num('bpd'))),
    h('label', { class: 'fld' }, h('span', {}, L('ملاحظة', 'Note')), h('input', { id: 'bn' })),
    h('button', { class: 'btn', onclick: safe(async () => { await api('/api/admin/batches', { product_id: gv('bp'), date: gv('bd'), sizes: Object.fromEntries(SIZES.map((s) => [s, gv('bs' + s)])), total_cost: gv('bc'), paid: gv('bpd'), note: gv('bn') }); render(); }) }, L('إضافة الدفعة', 'Add batch')),
    h('p', { class: 'bd' }, L('تكلفة القطعة للمنتج بتتحدث تلقائي = إجمالي الدفعة ÷ عدد القطع.', 'The product unit cost updates automatically = batch cost ÷ pieces.')));
  const rows = bs.map((b) => { const owed = b.total_cost - b.paid; return h('tr', {}, h('td', {}, b.date), h('td', {}, b.pname, h('div', { class: 'bd' }, Object.entries(JSON.parse(b.sizes)).filter((x) => x[1]).map((x) => x.join(':')).join(' '), b.note && ' · ' + b.note)), h('td', {}, b.qty), h('td', {}, egp(b.total_cost)), h('td', {}, egp(b.paid)),
    h('td', {}, owed > 0 ? [h('strong', {}, egp(owed)), h('div', { class: 'row' }, num('pay' + b.id, '', L('مبلغ', 'amount')), h('button', { class: 'btn sm sec', onclick: safe(async () => { await api(`/api/admin/batches/${b.id}/pay`, { amount: gv('pay' + b.id) }); render(); }) }, L('سدد', 'Pay')))] : pill('paid', L('خالص', 'Settled')))); });
  return h('div', {}, h('h2', {}, L('المصنع', 'Factory')), form, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, [['التاريخ', 'Date'], ['المنتج', 'Product'], ['العدد', 'Qty'], ['التكلفة', 'Cost'], ['مدفوع', 'Paid'], ['متبقي', 'Owed']].map((x) => h('th', {}, L(...x))))), h('tbody', {}, rows))));
}
async function money() {
  const [s, ex] = await Promise.all([api('/api/admin/stats'), api('/api/admin/expenses')]);
  const cats = [['ads', 'إعلانات', 'Ads'], ['shipping', 'شحن', 'Shipping'], ['packaging', 'تغليف', 'Packaging'], ['design', 'تصميم', 'Design'], ['other', 'أخرى', 'Other']];
  return h('div', {}, h('h2', {}, L('الفلوس والمصاريف', 'Money & expenses')),
    h('div', { class: 'cards' }, kpi(L('الربح', 'Profit'), egp(s.profit), s.profit >= 0 ? 'good' : 'badk'), kpi(L('رصيد الكاش', 'Cash balance'), egp(s.cashBalance), s.cashBalance >= 0 ? 'good' : 'badk'), kpi(L('مصاريف', 'Expenses'), egp(s.expenses)), kpi(L('متبقي للمصنع', 'Owed to factory'), egp(s.factoryOwed))),
    h('div', { class: 'panel' }, h('h3', {}, L('مصروف جديد', 'Add expense')), h('div', { class: 'row' }, h('input', { id: 'xd', type: 'date', value: new Date().toISOString().slice(0, 10) }), h('select', { id: 'xc' }, cats.map((c) => h('option', { value: c[0] }, L(c[1], c[2])))), num('xa', '', L('المبلغ', 'Amount')), h('input', { id: 'xn', placeholder: L('ملاحظة', 'Note') }),
      h('button', { class: 'btn sm', onclick: safe(async () => { await api('/api/admin/expenses', { date: gv('xd'), category: gv('xc'), amount: gv('xa'), note: gv('xn') }); render(); }) }, L('إضافة', 'Add')))),
    h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, ex.map((e) => h('tr', {}, h('td', {}, e.date), h('td', {}, e.category), h('td', {}, e.note), h('td', {}, egp(e.amount)), h('td', {}, h('button', { class: 'btn sm sec', onclick: safe(async () => { await api(`/api/admin/expenses/${e.id}/delete`, {}); render(); }) }, L('حذف', 'Delete')))))))),
    h('p', { class: 'bd' }, L('رصيد الكاش = الأوردرات المدفوعة - المدفوع للمصنع - المصاريف.', 'Cash balance = paid orders - paid to factory - expenses.')));
}
async function settings() {
  const s = await api('/api/admin/settings');
  const F = (k, label) => h('label', { class: 'fld' }, h('span', {}, label), h('input', { id: 's_' + k, value: s[k] || '' }));
  return h('div', { class: 'wrap' }, h('h2', {}, L('الإعدادات', 'Settings')), F('shipping_fee', L('سعر الشحن (جنيه)', 'Shipping fee (EGP)')), F('instapay_handle', L('عنوان إنستا باي اللي العملاء يحولوا عليه', 'InstaPay address customers pay to')), F('vodafone_number', L('رقم فودافون كاش', 'Vodafone Cash number')), F('whatsapp', L('واتساب (اختياري)', 'WhatsApp (optional)')),
    h('button', { class: 'btn', onclick: safe(async () => { const b = {}; for (const k of ['shipping_fee', 'instapay_handle', 'vodafone_number', 'whatsapp']) b[k] = gv('s_' + k); await api('/api/admin/settings', b); alert(L('تم الحفظ', 'Saved')); }) }, L('حفظ', 'Save')));
}
async function render() {
  try { await api('/api/admin/stats'); } catch (e) { return login(); }
  const fn = { overview, orders, inventory, factory, money, settings }[tab] || overview;
  shell(await fn());
}
render();
