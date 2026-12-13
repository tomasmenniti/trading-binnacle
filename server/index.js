import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';

const db = new Database('bitacora.db');
db.exec(`CREATE TABLE IF NOT EXISTS trades(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('long','short')),
  leverage REAL, qty REAL, result REAL,
  imgs TEXT DEFAULT '{}',
  apertura TEXT, cierre TEXT)`);

// Hora de carga (UTC). A los trades viejos, que no la tenían, se les asigna una
// respetando el orden en que se cargaron (un minuto de diferencia entre sí).
const existing = db.prepare('PRAGMA table_info(trades)').all().map(c => c.name);
if (!existing.includes('created_at')) db.exec('ALTER TABLE trades ADD COLUMN created_at TEXT');
if (!existing.includes('tps')) db.exec("ALTER TABLE trades ADD COLUMN tps TEXT DEFAULT '[]'"); // take profits parciales
if (!existing.includes('tags')) db.exec("ALTER TABLE trades ADD COLUMN tags TEXT DEFAULT '[]'"); // etiquetas
db.exec(`UPDATE trades SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', date || ' 00:00:00', '+' || id || ' minutes')
         WHERE created_at IS NULL`);

// Estado abierto/cerrado: los trades que ya tenían un P&L final quedan cerrados
if (!existing.includes('closed')) {
  db.exec('ALTER TABLE trades ADD COLUMN closed INTEGER DEFAULT 0');
  db.exec('UPDATE trades SET closed = 1 WHERE result IS NOT NULL');
}
// El campo P&L ya no existe: su valor pasa a ser un take profit más
db.exec(`UPDATE trades SET tps = json_insert(COALESCE(tps, '[]'), '$[#]', result), result = NULL WHERE result IS NOT NULL`);

const COLS = ['symbol', 'side', 'leverage', 'qty', 'imgs', 'apertura', 'cierre', 'tps', 'tags', 'closed'];
const values = b => COLS.map(c => c === 'imgs' ? JSON.stringify(b.imgs || {}) : c === 'tps' ? JSON.stringify(b.tps || []) : c === 'tags' ? JSON.stringify(b.tags || []) : c === 'closed' ? (b.closed ? 1 : 0) : (b[c] === '' || b[c] === undefined ? null : b[c]));
// La lista no incluye las capturas (pesan mucho): se piden aparte con /api/trades/:id/images
const LIST_COLS = 'id, date, created_at, symbol, side, leverage, qty, tps, tags, apertura, cierre, closed';
const out = r => ({ ...r, tps: JSON.parse(r.tps || '[]'), tags: JSON.parse(r.tags || '[]'), closed: !!r.closed, apertura: r.apertura ?? '', cierre: r.cierre ?? '' });
const one = id => out(db.prepare(`SELECT ${LIST_COLS} FROM trades WHERE id=?`).get(id));

const app = express();
app.use(cors(), express.json({ limit: '50mb' })); // las capturas viajan como imágenes en base64

app.get('/api/trades', (_, res) =>
  res.json(db.prepare(`SELECT ${LIST_COLS} FROM trades ORDER BY created_at DESC, id DESC`).all().map(out)));

app.post('/api/trades', (req, res) => {
  try {
    const now = new Date().toISOString();
    const sql = `INSERT INTO trades(date, created_at, ${COLS}) VALUES(?, ?, ${COLS.map(() => '?')})`;
    const info = db.prepare(sql).run(now.slice(0, 10), now, ...values(req.body));
    res.status(201).json(one(info.lastInsertRowid));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/trades/:id', (req, res) => {
  try {
    db.prepare(`UPDATE trades SET ${COLS.map(c => c + '=?')} WHERE id=?`).run(...values(req.body), req.params.id);
    res.json(one(req.params.id));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.get('/api/trades/:id/images', (req, res) => {
  const r = db.prepare('SELECT imgs FROM trades WHERE id=?').get(req.params.id);
  res.json(r ? JSON.parse(r.imgs || '{}') : {});
});

app.patch('/api/trades/:id/status', (req, res) => {
  db.prepare('UPDATE trades SET closed=? WHERE id=?').run(req.body.closed ? 1 : 0, req.params.id);
  res.json(one(req.params.id));
});

app.delete('/api/trades/:id', (req, res) => {
  db.prepare('DELETE FROM trades WHERE id=?').run(req.params.id);
  res.status(204).end();
});

app.listen(3001, () => console.log('API en http://localhost:3001'));
