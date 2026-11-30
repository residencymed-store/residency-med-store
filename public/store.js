const T = {
  bar: ['مصر فقط · الدفع عند الاستلام · إنستا باي · فودافون كاش', 'Egypt only · Cash on delivery · InstaPay · Vodafone Cash'],
  shop: ['المتجر', 'Shop'], track: ['تتبع طلبك', 'Track order'], cart: ['السلة', 'Cart'], lang: ['English', 'عربي'],
  heroT: ['هوديز لجيل الدكاترة', 'Hoodies for the white coat era'], heroS: ['تصميمات تشريحية للقلب والمخ بالنبيتي والكحلي. للي ساهرين، وللي في الجولات.', 'Anatomical heart and brain designs in burgundy and navy. For the all-nighters and the rounds.'],
  cta: ['شوف التشكيلة', 'Shop the collection'], coll: ['التشكيلة', 'Collection'], size: ['المقاس', 'Size'], add: ['ضيف للسلة', 'Add to cart'], added: ['اتضاف للسلة', 'Added to cart'],
  soldout: ['خلصت', 'Sold out'], low: ['باقي قطع قليلة', 'Few left'], noprice: ['السعر لسه هيتحدد', 'Price coming soon'], back: ['رجوع', 'Back'],
  empty: ['السلة فاضية', 'Your cart is empty'], remove: ['شيل', 'Remove'], checkout: ['إتمام الطلب', 'Checkout'], sub: ['المجموع', 'Subtotal'], ship: ['الشحن', 'Shipping'], total: ['الإجمالي', 'Total'],
  name: ['الاسم', 'Full name'], phone: ['رقم الموبايل', 'Mobile number'], city: ['المحافظة / المدينة', 'City'], addr: ['العنوان بالتفصيل', 'Full address'], notes: ['ملاحظات (اختياري)', 'Notes (optional)'],
  pay: ['طريقة الدفع', 'Payment method'], cod: ['الدفع عند الاستلام', 'Cash on delivery'], codd: ['ادفع للمندوب كاش لما الطلب يوصل.', 'Pay the courier in cash on delivery.'],
  insta: ['إنستا باي', 'InstaPay'], voda: ['فودافون كاش', 'Vodafone Cash'], ref: ['رقم العملية / المرجع بعد التحويل', 'Transfer reference number'],
  place: ['تأكيد الطلب', 'Place order'], placing: ['جاري الإرسال...', 'Placing...'], thanks: ['تم استلام طلبك', 'Order received'],
  keep: ['احتفظ بكود الطلب ورقم موبايلك لتتبع الطلب.', 'Keep your order code and phone number to track the order.'], code: ['كود الطلب', 'Order code'],
  manual: ['حوّل المبلغ بالظبط ورجّع الرقم المرجعي. الطلب بيتأكد بعد ما البائع يتأكد من التحويل.', 'Send the exact amount and enter the reference. The seller confirms the order after checking the transfer.'],
  to: ['حوّل على', 'Send to'], notset: ['رقم التحويل لسه مش متضاف، كلم البائع.', 'Payment details not added yet, contact the seller.'],
  find: ['تتبع', 'Track'], st: { new: ['طلب جديد', 'Received'], confirmed: ['تم التأكيد', 'Confirmed'], shipped: ['خرج للشحن', 'Shipped'], delivered: ['تم التسليم', 'Delivered'], cancelled: ['ملغي', 'Cancelled'] },
  paid: ['مدفوع', 'Paid'], unpaid: ['لسه متدفعش', 'Not paid yet'], nf: ['مفيش طلب بالبيانات دي', 'No order matches these details'],
  foot: ['Residency Med · هوديز لطلبة وأطباء الطب · مصر', 'Residency Med · hoodies for medical students and doctors · Egypt'],
  usp: [['شحن داخل مصر فقط', 'Delivery inside Egypt only'], ['كاش عند الاستلام', 'Cash on delivery'], ['إنستا باي · فودافون كاش', 'InstaPay · Vodafone Cash']],
  tag: ['ستريت وير للناس في عصر البالطو الأبيض.', 'Streetwear for the people in the white coat era.'],
  bad: ['راجع البيانات المكتوبة (الموبايل لازم رقم مصري صحيح).', 'Check your details (the mobile number must be a valid Egyptian number).'],
};
let lang = localStorage.rm_lang || 'en';
const t = (k) => (k === 'usp' ? T.usp.map((x) => x[lang === 'ar' ? 0 : 1]) : T[k][lang === 'ar' ? 0 : 1]);
const pname = (p) => (lang === 'ar' && p.name_ar) || p.name_en;
const pdesc = (p) => (lang === 'ar' && p.desc_ar) || p.desc_en;
let products = [], cfg = {}, cart = JSON.parse(localStorage.rm_cart || '[]');
const saveCart = () => { localStorage.rm_cart = JSON.stringify(cart); };
const app = document.getElementById('app');
const pimg = (p) => '/img/' + p.image;
const left = (p) => Object.values(p.stock).reduce((a, b) => a + b, 0);

function shell(content) {
  document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const cur = location.hash.slice(1) || '/';
  const nav = (to, label) => h('a', { href: '#' + to, class: cur === to ? 'on' : '' }, label);
  app.replaceChildren(
    h('div', { class: 'bar' }, t('bar')),
    h('header', { class: 'head' }, h('a', { href: '#/', class: 'brand' }, h('img', { src: '/img/logo.jpg', alt: '' }), h('span', {}, 'RESIDENCY MED')),
      h('nav', { class: 'nav' }, nav('/shop', t('shop')), nav('/track', t('track')), nav('/cart', `${t('cart')} (${cart.reduce((a, c) => a + c.qty, 0)})`),
        h('button', { onclick: () => { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.rm_lang = lang; route(); } }, t('lang')))),
    content, h('footer', { class: 'foot' }, t('foot')));
}
function card(p) {
  const n = left(p);
  return h('a', { href: '#/p/' + p.slug }, h('div', { class: 'ph' }, h('img', { src: pimg(p), alt: pname(p), loading: 'lazy' }), n === 0 && h('span', { class: 'tagso' }, t('soldout'))),
    h('div', { class: 'cn' }, pname(p)), h('div', { class: 'mut' }, p.price ? egp(p.price) : t('noprice')));
}
function home() {
  return h('div', {}, h('section', { class: 'hero' }, h('img', { src: '/img/heart-back.jpg', alt: '' }), h('div', { class: 't' }, h('p', { class: 'kick' }, 'RESIDENCY MED'), h('h1', {}, t('heroT')), h('p', {}, t('heroS')), h('a', { class: 'btn', href: '#/shop' }, t('cta')))),
    h('div', { class: 'usp' }, t('usp').map((x) => h('div', {}, x))),
    h('h2', { class: 'h' }, t('coll')), h('div', { class: 'grid' }, products.map(card)),
    h('section', { class: 'band' }, h('h2', {}, t('tag')), h('p', {}, 'STUDY · REPEAT')));
}
function shop() { return h('div', {}, h('h2', { class: 'h' }, t('shop')), h('div', { class: 'grid' }, products.map(card))); }
function product(slug) {
  const p = products.find((x) => x.slug === slug); if (!p) return shop();
  let size = SIZES_ORDER.find((s) => p.stock[s] > 0) || 'M';
  const msg = h('p', { class: 'ok', role: 'status' });
  const sizes = h('div', { class: 'sizes' });
  const draw = () => sizes.replaceChildren(...SIZES_ORDER.map((s) => h('button', { type: 'button', class: 'sz' + (s === size ? ' on' : ''), disabled: p.stock[s] < 1, onclick: () => { size = s; draw(); } }, s)));
  draw();
  const n = left(p);
  const addBtn = h('button', { type: 'button', class: 'btn full', disabled: n === 0 || !p.price, onclick: () => {
    const have = cart.filter((c) => c.product_id === p.id && c.size === size).reduce((a, c) => a + c.qty, 0);
    if (have >= p.stock[size]) return;
    const ex = cart.find((c) => c.product_id === p.id && c.size === size); if (ex) ex.qty++; else cart.push({ product_id: p.id, size, qty: 1 });
    saveCart(); msg.textContent = `${t('added')} (${size})`; shell(el); } }, n === 0 ? t('soldout') : t('add'));
  const el = h('div', { class: 'pdp' }, h('div', {}, h('img', { src: pimg(p), alt: pname(p) })),
    h('div', {}, h('a', { href: '#/shop', class: 'mut' }, t('back')), h('h1', {}, pname(p)), h('p', { class: 'mut' }, p.color + ' · ' + (p.price ? egp(p.price) : t('noprice'))), h('p', {}, pdesc(p)),
      h('p', {}, h('strong', {}, t('size'))), sizes, n > 0 && n <= 5 && h('p', { class: 'mut' }, t('low')), addBtn, msg));
  return el;
}
const SIZES_ORDER = ['S', 'M', 'L', 'XL'];
const cartLines = () => cart.map((c) => ({ ...c, p: products.find((x) => x.id === c.product_id) })).filter((c) => c.p);
const subtotal = () => cartLines().reduce((a, c) => a + c.p.price * c.qty, 0);
function totals() { const s = subtotal(); return h('div', {}, h('div', { class: 'tot' }, h('span', {}, t('sub')), h('span', {}, egp(s))), h('div', { class: 'tot' }, h('span', {}, t('ship')), h('span', {}, egp(cfg.shipping_fee))), h('div', { class: 'tot b' }, h('span', {}, t('total')), h('span', {}, egp(s + cfg.shipping_fee)))); }
function cartPage() {
  const lines = cartLines();
  if (!lines.length) return h('div', { class: 'wrap' }, h('h2', {}, t('cart')), h('p', { class: 'mut' }, t('empty')), h('a', { class: 'btn', href: '#/shop' }, t('shop')));
  return h('div', { class: 'wrap' }, h('h2', {}, t('cart')),
    lines.map((c) => h('div', { class: 'line' }, h('img', { src: pimg(c.p), alt: '' }), h('div', {}, h('strong', {}, pname(c.p)), h('div', { class: 'mut' }, `${t('size')} ${c.size} × ${c.qty} · ${egp(c.p.price * c.qty)}`)),
      h('button', { class: 'btn sec sm', onclick: () => { cart = cart.filter((x) => x !== cart.find((y) => y.product_id === c.product_id && y.size === c.size)); saveCart(); route(); } }, t('remove')))),
    totals(), h('a', { class: 'btn full', href: '#/checkout', style: 'margin-top:16px' }, t('checkout')));
}
function checkout() {
  if (!cartLines().length) return cartPage();
  let method = 'cod'; const err = h('p', { class: 'err', role: 'alert' });
  const F = (id, label, type = 'text', extra = {}) => h('label', { class: 'fld' }, h('span', {}, label), h(extra.area ? 'textarea' : 'input', { id, type, rows: extra.area ? 2 : false, autocomplete: extra.ac || false, inputmode: extra.im || false }));
  const payBox = h('div', {});
  const drawPay = () => {
    const opt = (k, title, desc) => h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'pm', checked: method === k, onchange: () => { method = k; drawPay(); } }), h('div', {}, h('strong', {}, title), desc && h('div', { class: 'mut' }, desc)));
    const dest = method === 'instapay' ? cfg.instapay_handle : method === 'vodafone' ? cfg.vodafone_number : '';
    payBox.replaceChildren(...[opt('cod', t('cod'), t('codd')), opt('instapay', t('insta')), opt('vodafone', t('voda')),
      method !== 'cod' ? h('div', { class: 'note' }, h('div', {}, t('manual')), h('div', {}, dest ? `${t('to')}: ` : t('notset'), dest && h('strong', {}, h('bdi', {}, dest))), F('ref', t('ref'))) : null].filter(Boolean));
  };
  drawPay();
  const btn = h('button', { type: 'button', class: 'btn full', onclick: async () => {
    const v = (id) => (document.getElementById(id)?.value || '').trim();
    err.textContent = ''; btn.disabled = true; btn.textContent = t('placing');
    try {
      const r = await api('/api/orders', { name: v('f-name'), phone: v('f-phone'), city: v('f-city'), address: v('f-addr'), notes: v('f-notes'), payment_method: method, payment_ref: v('ref'), items: cart.map((c) => ({ product_id: c.product_id, size: c.size, qty: c.qty })) });
      localStorage.rm_last = JSON.stringify({ code: r.code, phone: v('f-phone') }); cart = []; saveCart(); location.hash = '#/done/' + r.code;
    } catch (e) { err.textContent = e.status === 409 ? e.message : e.status === 400 ? t('bad') : e.message; btn.disabled = false; btn.textContent = t('place'); await load(); }
  } }, t('place'));
  const w = h('div', { class: 'wrap' }, h('h2', {}, t('checkout')), F('f-name', t('name'), 'text', { ac: 'name' }), F('f-phone', t('phone'), 'tel', { ac: 'tel', im: 'tel' }), F('f-city', t('city')), F('f-addr', t('addr'), 'text', { area: true }), F('f-notes', t('notes')),
    h('h2', {}, t('pay')), payBox, totals(), err, btn);
  w.querySelectorAll('input[id^=f-],textarea').forEach((e) => { if (e.id === 'f-phone') e.setAttribute('dir', 'ltr'); });
  return w;
}
function timeline(o) {
  const flow = ['new', 'confirmed', 'shipped', 'delivered'];
  const idx = flow.indexOf(o.status);
  return h('div', { class: 'steps' }, o.status === 'cancelled' ? h('div', { class: 'step bad' }, T.st.cancelled[lang === 'ar' ? 0 : 1]) : flow.map((s, i) => h('div', { class: 'step' + (i <= idx ? ' on' : '') }, T.st[s][lang === 'ar' ? 0 : 1])));
}
function done(code) {
  const last = JSON.parse(localStorage.rm_last || '{}');
  return h('div', { class: 'wrap' }, h('h2', {}, t('thanks')), h('p', {}, t('code') + ': ', h('strong', { style: 'font-size:22px' }, h('bdi', {}, code))), h('p', { class: 'mut' }, t('keep')),
    h('a', { class: 'btn', href: '#/track' }, t('track')), h('a', { class: 'btn sec', style: 'margin-inline-start:8px', href: '#/shop' }, t('shop')));
}
function trackPage() {
  const last = JSON.parse(localStorage.rm_last || '{}'); const out = h('div', {});
  const F = (id, label, val) => h('label', { class: 'fld' }, h('span', {}, label), h('input', { id, value: val || '', dir: 'ltr' }));
  const go = async () => {
    out.replaceChildren();
    try {
      const o = await api(`/api/track?code=${encodeURIComponent(document.getElementById('t-code').value)}&phone=${encodeURIComponent(document.getElementById('t-phone').value)}`);
      out.replaceChildren(h('h2', {}, h('bdi', {}, o.code)), timeline(o), h('p', {}, `${t('pay')}: ${t(o.payment_method === 'cod' ? 'cod' : o.payment_method === 'instapay' ? 'insta' : 'voda')} · `, h('strong', {}, o.payment_status === 'paid' ? t('paid') : t('unpaid'))),
        ...o.items.map((i) => h('div', { class: 'tot' }, h('span', {}, `${i.name} · ${i.size} × ${i.qty}`), h('span', {}, egp(i.price * i.qty)))), h('div', { class: 'tot b' }, h('span', {}, t('total')), h('span', {}, egp(o.total))));
    } catch { out.replaceChildren(h('p', { class: 'err' }, t('nf'))); }
  };
  const el = h('div', { class: 'wrap' }, h('h2', {}, t('track')), F('t-code', t('code'), last.code), F('t-phone', t('phone'), last.phone), h('button', { class: 'btn', type: 'button', onclick: go }, t('find')), out);
  if (last.code) setTimeout(go, 0);
  return el;
}
function route() {
  const hash = location.hash.slice(1) || '/'; const parts = hash.split('/').filter(Boolean);
  let c;
  if (!parts.length) c = home(); else if (parts[0] === 'shop') c = shop(); else if (parts[0] === 'p') c = product(parts[1]);
  else if (parts[0] === 'cart') c = cartPage(); else if (parts[0] === 'checkout') c = checkout(); else if (parts[0] === 'done') c = done(parts[1]);
  else if (parts[0] === 'track') c = trackPage(); else c = home();
  shell(c); window.scrollTo(0, 0);
}
async function load() { [products, cfg] = await Promise.all([api('/api/products'), api('/api/config')]); }
window.addEventListener('hashchange', route);
load().then(route);
