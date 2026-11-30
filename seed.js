// node seed.js          -> adds the 4 concept products (price 0, stock 0) if the catalog is empty
// node seed.js --demo   -> also adds DEMO prices, stock, orders and costs so you can try every screen
const { db } = require('./server');
const demo = process.argv.includes('--demo');
const P = [
  ['heart-back', 'هودي القلب · ضهر', 'Heart Back Hoodie', 'قلب تشريحي كبير على الضهر بالنبيتي والكحلي.', 'A large anatomical heart across the back in burgundy and navy.', 'Navy', 'heart-back.jpg'],
  ['brain-chest', 'هودي المخ · صدر', 'Brain Chest Hoodie', 'مخ كبير على الصدر بخيوط نبيتي وكحلي.', 'A large brain on the chest in burgundy and navy.', 'Navy', 'brain-chest.jpg'],
  ['mini-brain', 'هودي المخ الصغير', 'Mini Brain Hoodie', 'مخ صغير مطرز على الصدر الشمال.', 'A small embroidered brain on the left chest.', 'Burgundy', 'burgundy.jpg'],
  ['heart-compass', 'هودي القلب · بوصلة', 'Heart Compass Hoodie', 'قلب نبيتي وكحلي داخل دايرة بوصلة على الضهر.', 'A burgundy and navy heart inside a compass ring on the back.', 'Navy', 'navy-back.jpg'],
];
if (!db.prepare('SELECT COUNT(*) c FROM products').get().c) {
  P.forEach((p) => {
    const id = Number(db.prepare('INSERT INTO products(slug,name_ar,name_en,desc_ar,desc_en,color,price,unit_cost,image) VALUES(?,?,?,?,?,?,0,0,?)').run(p[0], p[1], p[2], p[3], p[4], p[5], p[6]).lastInsertRowid);
    for (const s of ['S', 'M', 'L', 'XL']) db.prepare('INSERT INTO stock VALUES(?,?,0)').run(id, s);
  });
  console.log('Seeded products.');
}
if (demo && !db.prepare('SELECT COUNT(*) c FROM orders').get().c) {
  const prods = db.prepare('SELECT id FROM products ORDER BY id').all();
  const prices = [950, 950, 850, 950], costs = [420, 440, 330, 420];
  prods.forEach((p, i) => {
    db.prepare('UPDATE products SET price=?,unit_cost=? WHERE id=?').run(prices[i], costs[i], p.id);
    ['S', 'M', 'L', 'XL'].forEach((s, j) => db.prepare('UPDATE stock SET qty=? WHERE product_id=? AND size=?').run([6, 14, 12, 5][j] - (i === 3 ? 4 : 0), p.id, s));
  });
  db.prepare("UPDATE settings SET value='DEMO_INSTAPAY' WHERE key='instapay_handle'").run();
  db.prepare("UPDATE settings SET value='01000000000' WHERE key='vodafone_number'").run();
  const people = [['Demo Mona', '01012345678', 'Cairo', 'cod', 'delivered'], ['Demo Omar', '01123456789', 'Alexandria', 'instapay', 'shipped'], ['Demo Sara', '01234567890', 'Giza', 'vodafone', 'confirmed'], ['Demo Youssef', '01509876543', 'Mansoura', 'cod', 'new'], ['Demo Nour', '01098765432', 'Cairo', 'instapay', 'delivered'], ['Demo Hana', '01155555555', 'Tanta', 'cod', 'cancelled']];
  people.forEach((c, i) => {
    const pid = prods[i % 4].id, price = prices[i % 4], cost = costs[i % 4], qty = 1 + (i % 2), sub = price * qty;
    const id = Number(db.prepare('INSERT INTO orders(code,name,phone,city,address,payment_method,payment_ref,payment_status,status,subtotal,shipping,total,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run('RM-D' + (100 + i), c[0], c[1], c[2], 'Demo address ' + (i + 1), c[3], c[3] === 'cod' ? '' : 'REF' + (9000 + i), c[3] !== 'cod' || c[4] === 'delivered' ? 'paid' : 'pending', c[4], sub, 60, sub + 60, new Date(Date.now() - (6 - i) * 864e5).toISOString()).lastInsertRowid);
    db.prepare('INSERT INTO order_items(order_id,product_id,name,size,qty,price,unit_cost) VALUES(?,?,?,?,?,?,?)').run(id, pid, 'Demo item', ['M', 'L', 'S', 'XL', 'M', 'L'][i], qty, price, cost);
    db.prepare('INSERT INTO order_events(order_id,status,ts) VALUES(?,?,?)').run(id, 'new', new Date(Date.now() - (6 - i) * 864e5).toISOString());
    if (c[4] !== 'new') db.prepare('INSERT INTO order_events(order_id,status,ts) VALUES(?,?,?)').run(id, c[4], new Date(Date.now() - (5 - i) * 864e5).toISOString());
  });
  db.prepare('INSERT INTO batches(date,product_id,sizes,qty,total_cost,paid,note) VALUES(?,?,?,?,?,?,?)').run('2026-11-20', prods[0].id, '{"S":6,"M":14,"L":12,"XL":5}', 37, 15540, 10000, 'DEMO first batch');
  db.prepare('INSERT INTO expenses(date,category,note,amount) VALUES(?,?,?,?)').run('2026-11-22', 'ads', 'DEMO Instagram ads', 1200);
  db.prepare('INSERT INTO expenses(date,category,note,amount) VALUES(?,?,?,?)').run('2026-11-24', 'packaging', 'DEMO packaging', 600);
  console.log('Seeded DEMO data (fake customers, prices and costs).');
}
