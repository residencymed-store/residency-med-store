// Optional free cloud backup so data survives free-host restarts (no disk needed).
// Set TURSO_URL (libsql://...) and TURSO_TOKEN. Uses Turso's HTTP API, no npm packages.
// How it works: after every change the whole (small) database is copied to one row in Turso.
// On boot, if the local database is empty, it is restored from that row.
const TABLES = ['products', 'stock', 'orders', 'order_items', 'order_events', 'expenses', 'batches', 'settings'];
const URL_ = (process.env.TURSO_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
const TOKEN = process.env.TURSO_TOKEN || '';
const enabled = !!(URL_ && TOKEN);
async function run(stmts) {
  const r = await fetch(URL_ + '/v2/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: [...stmts.map((stmt) => ({ type: 'execute', stmt })), { type: 'close' }] }) });
  if (!r.ok) throw new Error('turso http ' + r.status);
  const j = await r.json();
  for (const x of j.results) if (x.type === 'error') throw new Error('turso: ' + (x.error?.message || 'error'));
  return j.results;
}
const text = (v) => ({ type: 'text', value: v });
async function init() { await run([{ sql: 'CREATE TABLE IF NOT EXISTS rm_backup(id INTEGER PRIMARY KEY, data TEXT, updated_at TEXT)' }]); }
async function restore(db) {
  if (!enabled) return false;
  await init();
  if (db.prepare('SELECT COUNT(*) c FROM products').get().c) return false;
  const res = await run([{ sql: 'SELECT data FROM rm_backup WHERE id=1' }]);
  const row = res[0].response.result.rows[0];
  if (!row) return false;
  const snap = JSON.parse(row[0].value);
  db.exec('BEGIN');
  try {
    for (const t of TABLES) for (const r of snap[t] || []) {
      const cols = Object.keys(r);
      db.prepare(`INSERT OR REPLACE INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map((c) => r[c]));
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  console.log('Restored data from Turso backup.');
  return true;
}
let timer = null, busy = false, again = false, dbRef = null;
async function push() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    const snap = {}; for (const t of TABLES) snap[t] = dbRef.prepare(`SELECT * FROM ${t}`).all();
    await run([{ sql: 'INSERT INTO rm_backup(id,data,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at', args: [text(JSON.stringify(snap)), text(new Date().toISOString())] }]);
  } catch (e) { console.error('backup failed:', e.message); }
  busy = false;
  if (again) { again = false; push(); }
}
function schedule(db) { dbRef = db; global.__persist = () => { clearTimeout(timer); timer = setTimeout(push, 300); }; }
module.exports = { enabled, restore, schedule, push };
