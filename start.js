// Production entry: restore from backup if configured, seed the 4 products if empty, then listen.
const { db, server, PORT } = require('./server');
const persist = require('./persist');
(async () => {
  try { await persist.restore(db); } catch (e) { console.error('restore failed:', e.message); }
  require('./seed.js');
  if (persist.enabled) { persist.schedule(db); await persist.push(); } else console.warn('No TURSO_URL/TURSO_TOKEN: data lives only on local disk.');
  server.listen(PORT, '0.0.0.0', () => console.log('Residency Med store on port ' + PORT));
  process.on('SIGTERM', async () => { if (persist.enabled) await persist.push(); process.exit(0); });
})();
