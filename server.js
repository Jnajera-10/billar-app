const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const TZ = process.env.TZ_NEGOCIO || 'America/Bogota';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const q = (t, p) => pool.query(t, p).then(r => r.rows);
const err = (status, msg) => Object.assign(new Error(msg), { status });
const h = fn => (req, res) => fn(req, res).catch(e => {
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.message });
});
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { c.release(); }
}
const num = v => (v === undefined || v === null || v === '' ? null : Math.max(0, Math.round(Number(v)) || 0));

async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ajustes (id int PRIMARY KEY DEFAULT 1, tarifa_hora int NOT NULL DEFAULT 12000);
    CREATE TABLE IF NOT EXISTS mesas (id int PRIMARY KEY, inicio timestamptz, split jsonb);
    CREATE TABLE IF NOT EXISTS productos (
      id serial PRIMARY KEY, nombre text NOT NULL, precio int NOT NULL DEFAULT 0, stock int NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS consumos (
      id serial PRIMARY KEY, mesa_id int NOT NULL REFERENCES mesas(id) ON DELETE CASCADE,
      producto_id int NOT NULL, nombre text NOT NULL, precio int NOT NULL, cantidad int NOT NULL DEFAULT 1,
      UNIQUE (mesa_id, producto_id));
    CREATE TABLE IF NOT EXISTS ventas (
      id serial PRIMARY KEY, fecha timestamptz NOT NULL DEFAULT now(), mesa int NOT NULL, minutos int NOT NULL,
      valor_tiempo int NOT NULL, valor_bar int NOT NULL, total int NOT NULL, detalle jsonb NOT NULL DEFAULT '[]');
    INSERT INTO ajustes (id) VALUES (1) ON CONFLICT DO NOTHING;
  `);
  if (!(await q('SELECT 1 FROM mesas LIMIT 1')).length)
    await q('INSERT INTO mesas (id) SELECT generate_series(1,6)');
  if (!(await q('SELECT 1 FROM productos LIMIT 1')).length)
    await q(`INSERT INTO productos (nombre,precio,stock) VALUES
      ('Cerveza',5000,24),('Gaseosa',3000,20),('Agua',2000,20),('Papas',3500,15)`);
}

const app = express();
app.use(express.json());

if (process.env.APP_PASSWORD) {
  app.use((req, res, next) => {
    const a = req.headers.authorization || '';
    if (a.startsWith('Basic ')) {
      const s = Buffer.from(a.slice(6), 'base64').toString();
      if (s.slice(s.indexOf(':') + 1) === process.env.APP_PASSWORD) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Billar"').status(401).send('Acceso restringido');
  });
}
app.use(express.static(path.join(__dirname, 'public')));

app.get('/healthz', (req, res) => res.send('ok'));

app.get('/api/estado', h(async (req, res) => {
  const [aj] = await q('SELECT tarifa_hora FROM ajustes WHERE id=1');
  const mesas = (await q(`
    SELECT m.id, EXTRACT(EPOCH FROM m.inicio)*1000 AS inicio, m.split,
      COALESCE(json_agg(json_build_object('id',c.producto_id,'n',c.nombre,'p',c.precio,'q',c.cantidad) ORDER BY c.id)
        FILTER (WHERE c.id IS NOT NULL), '[]') AS items
    FROM mesas m LEFT JOIN consumos c ON c.mesa_id = m.id GROUP BY m.id ORDER BY m.id`))
    .map(m => ({ id: m.id, inicio: m.inicio == null ? null : Math.round(Number(m.inicio)), split: m.split, items: m.items }));
  const productos = await q('SELECT id, nombre AS n, precio AS p, stock AS s FROM productos ORDER BY nombre');
  res.json({ rate: aj.tarifa_hora, mesas, productos, now: Date.now() });
}));

app.post('/api/mesas/:id/iniciar', h(async (req, res) => {
  await q('UPDATE mesas SET inicio = now() WHERE id=$1 AND inicio IS NULL', [req.params.id]);
  res.json({ ok: true });
}));

app.post('/api/mesas/:id/agregar', h(async (req, res) => {
  await tx(async c => {
    const mesa = await c.query('SELECT inicio FROM mesas WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!mesa.rows[0] || !mesa.rows[0].inicio) throw err(409, 'La mesa no está ocupada');
    const p = await c.query('UPDATE productos SET stock = stock - 1 WHERE id=$1 AND stock > 0 RETURNING nombre, precio', [req.body.producto_id]);
    if (!p.rows[0]) throw err(409, 'Sin stock');
    await c.query(`INSERT INTO consumos (mesa_id, producto_id, nombre, precio) VALUES ($1,$2,$3,$4)
      ON CONFLICT (mesa_id, producto_id) DO UPDATE SET cantidad = consumos.cantidad + 1`,
      [req.params.id, req.body.producto_id, p.rows[0].nombre, p.rows[0].precio]);
  });
  res.json({ ok: true });
}));

app.post('/api/mesas/:id/quitar', h(async (req, res) => {
  await tx(async c => {
    const r = await c.query('UPDATE consumos SET cantidad = cantidad - 1 WHERE mesa_id=$1 AND producto_id=$2 RETURNING id, cantidad',
      [req.params.id, req.body.producto_id]);
    if (!r.rows[0]) return;
    if (r.rows[0].cantidad <= 0) await c.query('DELETE FROM consumos WHERE id=$1', [r.rows[0].id]);
    await c.query('UPDATE productos SET stock = stock + 1 WHERE id=$1', [req.body.producto_id]);
  });
  res.json({ ok: true });
}));

app.put('/api/mesas/:id/split', h(async (req, res) => {
  const { j, p, b } = req.body;
  const s = { j: Math.min(4, Math.max(2, +j || 2)), b: b === 'a' ? 'a' : 't' };
  s.p = Math.min(s.j, Math.max(1, +p || 1));
  await q('UPDATE mesas SET split=$2 WHERE id=$1', [req.params.id, s]);
  res.json({ ok: true });
}));

app.post('/api/mesas/:id/cobrar', h(async (req, res) => {
  const venta = await tx(async c => {
    const m = (await c.query('SELECT inicio FROM mesas WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!m || !m.inicio) throw err(409, 'La mesa no está ocupada');
    const { tarifa_hora } = (await c.query('SELECT tarifa_hora FROM ajustes WHERE id=1')).rows[0];
    const items = (await c.query('SELECT producto_id AS id, nombre AS n, precio AS p, cantidad AS q FROM consumos WHERE mesa_id=$1', [req.params.id])).rows;
    const ms = Date.now() - new Date(m.inicio).getTime();
    const vt = Math.round(ms / 3600000 * tarifa_hora / 100) * 100;
    const vb = items.reduce((a, i) => a + i.p * i.q, 0);
    const v = (await c.query(`INSERT INTO ventas (mesa, minutos, valor_tiempo, valor_bar, total, detalle)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [req.params.id, Math.round(ms / 60000), vt, vb, vt + vb, JSON.stringify(items)])).rows[0];
    await c.query('DELETE FROM consumos WHERE mesa_id=$1', [req.params.id]);
    await c.query('UPDATE mesas SET inicio=NULL, split=NULL WHERE id=$1', [req.params.id]);
    return v;
  });
  res.json(venta);
}));

app.post('/api/mesas/:id/anular', h(async (req, res) => {
  await tx(async c => {
    await c.query(`UPDATE productos p SET stock = p.stock + c.cantidad FROM consumos c
      WHERE c.producto_id = p.id AND c.mesa_id = $1`, [req.params.id]);
    await c.query('DELETE FROM consumos WHERE mesa_id=$1', [req.params.id]);
    await c.query('UPDATE mesas SET inicio=NULL, split=NULL WHERE id=$1', [req.params.id]);
  });
  res.json({ ok: true });
}));

app.post('/api/productos', h(async (req, res) => {
  const n = String(req.body.n || '').trim();
  if (!n) throw err(400, 'Falta el nombre');
  await q('INSERT INTO productos (nombre, precio, stock) VALUES ($1,$2,$3)', [n, num(req.body.p) || 0, num(req.body.s) || 0]);
  res.json({ ok: true });
}));
app.put('/api/productos/:id', h(async (req, res) => {
  await q('UPDATE productos SET nombre=COALESCE($2,nombre), precio=COALESCE($3,precio), stock=COALESCE($4,stock) WHERE id=$1',
    [req.params.id, req.body.n || null, num(req.body.p), num(req.body.s)]);
  res.json({ ok: true });
}));
app.delete('/api/productos/:id', h(async (req, res) => {
  await q('DELETE FROM productos WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

app.put('/api/ajustes', h(async (req, res) => {
  const rate = num(req.body.rate), n = Math.min(30, Math.max(1, num(req.body.mesas) || 1));
  await tx(async c => {
    if (rate !== null) await c.query('UPDATE ajustes SET tarifa_hora=$1 WHERE id=1', [rate]);
    let cnt = +(await c.query('SELECT count(*) FROM mesas')).rows[0].count;
    while (cnt < n) { await c.query('INSERT INTO mesas (id) SELECT COALESCE(MAX(id),0)+1 FROM mesas'); cnt++; }
    while (cnt > n) {
      const d = await c.query('DELETE FROM mesas WHERE id = (SELECT MAX(id) FROM mesas) AND inicio IS NULL');
      if (!d.rowCount) break;
      cnt--;
    }
  });
  res.json({ ok: true });
}));

app.get('/api/ventas', h(async (req, res) => {
  const [s] = await q(`SELECT
    COALESCE(SUM(total) FILTER (WHERE (fecha AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date),0) AS hoy_total,
    COUNT(*) FILTER (WHERE (fecha AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date) AS hoy_n,
    COALESCE(SUM(total),0) AS total FROM ventas`, [TZ]);
  const ventas = await q('SELECT fecha, mesa, minutos, valor_tiempo, valor_bar, total FROM ventas ORDER BY fecha DESC LIMIT 200');
  res.json({ stats: { hoy_total: +s.hoy_total, hoy_n: +s.hoy_n, total: +s.total }, ventas });
}));
app.delete('/api/ventas', h(async (req, res) => {
  await q('DELETE FROM ventas');
  res.json({ ok: true });
}));

const port = process.env.PORT || 3000;
init().then(() => app.listen(port, () => console.log('Billar escuchando en puerto ' + port)))
  .catch(e => { console.error('Error al iniciar:', e); process.exit(1); });
