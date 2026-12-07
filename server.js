const express = require('express');
const { Pool } = require('pg');
const path = require('path');
const crypto = require('crypto');
const finanzas = require('./finanzas');
const inventario = require('./inventario');
const cuentas = require('./cuentas');
const contabilidad = require('./contabilidad');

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
    ALTER TABLE ventas ADD COLUMN IF NOT EXISTS usuario text;
    CREATE TABLE IF NOT EXISTS usuarios (id serial PRIMARY KEY, usuario text NOT NULL, clave_hash text NOT NULL, rol text NOT NULL DEFAULT 'cajero');
    CREATE UNIQUE INDEX IF NOT EXISTS usuarios_usuario_uq ON usuarios (lower(usuario));
    INSERT INTO ajustes (id) VALUES (1) ON CONFLICT DO NOTHING;
  `);
  await pool.query(finanzas.esquema);
  await pool.query(inventario.esquema);
  await pool.query(cuentas.esquema);
  await pool.query(contabilidad.esquema);
  if (!(await q('SELECT 1 FROM usuarios LIMIT 1')).length) {
    const pw = process.env.ADMIN_PASSWORD || process.env.APP_PASSWORD;
    if (!pw || pw.length < 6) throw new Error('Define ADMIN_PASSWORD (mínimo 6 caracteres) para crear el primer usuario');
    const nombre = process.env.ADMIN_USER || 'admin';
    await q('INSERT INTO usuarios (usuario, clave_hash, rol) VALUES ($1,$2,$3)', [nombre, hashPw(pw), 'dueno']);
    console.log('Usuario inicial creado: ' + nombre);
  }
  if (!(await q('SELECT 1 FROM mesas LIMIT 1')).length)
    await q('INSERT INTO mesas (id) SELECT generate_series(1,6)');
  if (!(await q('SELECT 1 FROM productos LIMIT 1')).length)
    await q(`INSERT INTO productos (nombre,precio,stock) VALUES
      ('Cerveza',5000,24),('Gaseosa',3000,20),('Agua',2000,20),('Papas',3500,15)`);
  await pool.query(inventario.saldosIniciales);
}

const app = express();
app.use(express.json());

app.set('trust proxy', 1);

// ---- Autenticación (usuarios en la base de datos, sesión en cookie firmada) ----
const SECRET = process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update('billar|' + (process.env.DATABASE_URL || '')).digest('hex');
const hashPw = pw => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + crypto.scryptSync(pw, s, 64).toString('hex'); };
const checkPw = (pw, stored) => {
  const [s, hx] = String(stored).split(':');
  if (!s || !hx) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(hx, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const sign = p => {
  const d = Buffer.from(JSON.stringify(p)).toString('base64url');
  return d + '.' + crypto.createHmac('sha256', SECRET).update(d).digest('base64url');
};
const verify = t => {
  const [d, m] = String(t || '').split('.');
  if (!d || !m) return null;
  const e = crypto.createHmac('sha256', SECRET).update(d).digest('base64url');
  if (m.length !== e.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(e))) return null;
  try { const p = JSON.parse(Buffer.from(d, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
};
const auth = async (req, res, next) => {
  try {
    const m = /(?:^|;\s*)sess=([^;]+)/.exec(req.headers.cookie || '');
    const s = verify(m && decodeURIComponent(m[1]));
    if (s) {
      const [u] = await q('SELECT id, usuario, rol FROM usuarios WHERE id=$1', [s.id]);
      if (u) { req.user = u; return next(); }
    }
  } catch (e) { console.error(e); }
  if (req.originalUrl.startsWith('/api')) return res.status(401).json({ error: 'Sesión vencida' });
  res.redirect('/login.html');
};
const soloDueno = (req, res, next) =>
  req.user.rol === 'dueno' ? next() : res.status(403).json({ error: 'Solo el dueño puede hacer esto' });

app.get('/healthz', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public'))); // archivos públicos (login y scripts)

const intentos = new Map();
app.post('/api/login', h(async (req, res) => {
  const t = Date.now(), r = intentos.get(req.ip) || { n: 0, t };
  if (t - r.t > 600000) { r.n = 0; r.t = t; }
  if (r.n >= 8) throw err(429, 'Demasiados intentos. Espera unos minutos.');
  const [u] = await q('SELECT * FROM usuarios WHERE lower(usuario)=lower($1)', [String(req.body.usuario || '').trim()]);
  if (!u || !checkPw(String(req.body.clave || ''), u.clave_hash)) {
    r.n++; intentos.set(req.ip, r);
    throw err(401, 'Usuario o contraseña incorrectos');
  }
  intentos.delete(req.ip);
  const dur = 12 * 3600 * 1000;
  res.cookie('sess', sign({ id: u.id, exp: Date.now() + dur }), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: dur });
  res.json({ ok: true });
}));
app.post('/api/logout', (req, res) => { res.clearCookie('sess'); res.json({ ok: true }); });

app.get('/', auth, (req, res) => res.sendFile(path.join(__dirname, 'views', 'app.html')));
app.use('/api', auth);
app.get('/api/yo', (req, res) => res.json(req.user));

app.get('/api/usuarios', soloDueno, h(async (req, res) => res.json(await q('SELECT id, usuario, rol FROM usuarios ORDER BY id'))));
app.post('/api/usuarios', soloDueno, h(async (req, res) => {
  const u = String(req.body.usuario || '').trim(), c = String(req.body.clave || '');
  if (!/^[\w.-]{3,30}$/.test(u)) throw err(400, 'Usuario: de 3 a 30 letras, números, punto o guion');
  if (c.length < 6) throw err(400, 'La clave debe tener mínimo 6 caracteres');
  try { await q('INSERT INTO usuarios (usuario, clave_hash, rol) VALUES ($1,$2,$3)', [u, hashPw(c), req.body.rol === 'dueno' ? 'dueno' : 'cajero']); }
  catch (e) { if (e.code === '23505') throw err(409, 'Ese usuario ya existe'); throw e; }
  res.json({ ok: true });
}));
app.put('/api/usuarios/:id', soloDueno, h(async (req, res) => {
  const c = String(req.body.clave || '');
  if (c.length < 6) throw err(400, 'La clave debe tener mínimo 6 caracteres');
  await q('UPDATE usuarios SET clave_hash=$2 WHERE id=$1', [req.params.id, hashPw(c)]);
  res.json({ ok: true });
}));
app.delete('/api/usuarios/:id', soloDueno, h(async (req, res) => {
  if (+req.params.id === req.user.id) throw err(400, 'No puedes borrar tu propio usuario');
  await q('DELETE FROM usuarios WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));


app.get('/api/estado', h(async (req, res) => {
  const [aj] = await q('SELECT tarifa_hora FROM ajustes WHERE id=1');
  const mesas = (await q(`
    SELECT m.id, EXTRACT(EPOCH FROM m.inicio)*1000 AS inicio, m.split,
      COALESCE(json_agg(json_build_object('id',c.producto_id,'n',c.nombre,'p',c.precio,'q',c.cantidad) ORDER BY c.id)
        FILTER (WHERE c.id IS NOT NULL), '[]') AS items
    FROM mesas m LEFT JOIN consumos c ON c.mesa_id = m.id GROUP BY m.id ORDER BY m.id`))
    .map(m => ({ id: m.id, inicio: m.inicio == null ? null : Math.round(Number(m.inicio)), split: m.split, items: m.items }));
  const productos = await q('SELECT id, nombre AS n, precio AS p, stock AS s, minimo AS min, costo::float AS c FROM productos ORDER BY nombre');
  if (req.user.rol !== 'dueno') productos.forEach(p => delete p.c); // el cajero no ve costos
  const alertas = req.user.rol === 'dueno' ? await cuentas.contarAlertas(q, TZ) : 0;
  res.json({ rate: aj.tarifa_hora, mesas, productos, alertas, now: Date.now() });
}));

app.post('/api/mesas/:id/iniciar', h(async (req, res) => {
  await q('UPDATE mesas SET inicio = now() WHERE id=$1 AND inicio IS NULL', [req.params.id]);
  res.json({ ok: true });
}));

app.post('/api/mesas/:id/agregar', h(async (req, res) => {
  await tx(async c => {
    const mesa = await c.query('SELECT inicio FROM mesas WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!mesa.rows[0] || !mesa.rows[0].inicio) throw err(409, 'La mesa no está ocupada');
    const p = await inventario.mover(c, { id: parseInt(req.body.producto_id, 10) || 0, delta: -1, motivo: `Venta mesa ${req.params.id}`, usuario: req.user.usuario });
    if (!p) throw err(409, 'Sin stock');
    await c.query(`INSERT INTO consumos (mesa_id, producto_id, nombre, precio) VALUES ($1,$2,$3,$4)
      ON CONFLICT (mesa_id, producto_id) DO UPDATE SET cantidad = consumos.cantidad + 1`,
      [req.params.id, req.body.producto_id, p.nombre, p.precio]);
  });
  res.json({ ok: true });
}));

app.post('/api/mesas/:id/quitar', h(async (req, res) => {
  await tx(async c => {
    const r = await c.query('UPDATE consumos SET cantidad = cantidad - 1 WHERE mesa_id=$1 AND producto_id=$2 RETURNING id, cantidad',
      [req.params.id, req.body.producto_id]);
    if (!r.rows[0]) return;
    if (r.rows[0].cantidad <= 0) await c.query('DELETE FROM consumos WHERE id=$1', [r.rows[0].id]);
    await inventario.mover(c, { id: parseInt(req.body.producto_id, 10) || 0, delta: 1, motivo: `Devolución mesa ${req.params.id}`, usuario: req.user.usuario });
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
  const fiado = req.body.metodo === 'Fiado', cliente = String(req.body.cliente || '').trim().slice(0, 80);
  if (fiado && !cliente) throw err(400, 'Para fiar escribe el nombre del cliente');
  const vence = req.body.vence || null;
  if (fiado && vence && !(/^\d{4}-\d{2}-\d{2}$/.test(vence) && !isNaN(Date.parse(vence)) && new Date(vence).toISOString().slice(0, 10) === vence))
    throw err(400, 'Fecha de vencimiento no válida');
  const venta = await tx(async c => {
    const m = (await c.query('SELECT inicio FROM mesas WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!m || !m.inicio) throw err(409, 'La mesa no está ocupada');
    const { tarifa_hora } = (await c.query('SELECT tarifa_hora FROM ajustes WHERE id=1')).rows[0];
    const items = (await c.query('SELECT producto_id AS id, nombre AS n, precio AS p, cantidad AS q FROM consumos WHERE mesa_id=$1', [req.params.id])).rows;
    const ms = Date.now() - new Date(m.inicio).getTime();
    const vt = Math.round(ms / 3600000 * tarifa_hora / 100) * 100;
    const vb = items.reduce((a, i) => a + i.p * i.q, 0);
    const v = (await c.query(`INSERT INTO ventas (mesa, minutos, valor_tiempo, valor_bar, total, detalle, usuario, metodo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [req.params.id, Math.round(ms / 60000), vt, vb, vt + vb, JSON.stringify(items), req.user.usuario, fiado ? 'Fiado' : finanzas.metodoValido(req.body.metodo)])).rows[0];
    if (fiado && v.total > 0)
      await c.query(`INSERT INTO movimientos (tipo, concepto, categoria, valor, fecha, vence, usuario, tercero, venta_id)
        VALUES ('ingreso',$1,'Mesas y bar',$2,(now() AT TIME ZONE $3)::date,$4,$5,$6,$7)`,
        [`Mesa ${v.mesa}`, v.total, TZ, vence, req.user.usuario, cliente, v.id]);
    await c.query('DELETE FROM consumos WHERE mesa_id=$1', [req.params.id]);
    await c.query('UPDATE mesas SET inicio=NULL, split=NULL WHERE id=$1', [req.params.id]);
    return v;
  });
  res.json(venta);
}));

app.post('/api/mesas/:id/anular', h(async (req, res) => {
  await tx(async c => {
    const items = (await c.query('SELECT producto_id, cantidad FROM consumos WHERE mesa_id=$1 ORDER BY producto_id FOR UPDATE', [req.params.id])).rows;
    for (const i of items)
      await inventario.mover(c, { id: i.producto_id, delta: i.cantidad, motivo: `Anulación mesa ${req.params.id}`, usuario: req.user.usuario });
    await c.query('DELETE FROM consumos WHERE mesa_id=$1', [req.params.id]);
    await c.query('UPDATE mesas SET inicio=NULL, split=NULL WHERE id=$1', [req.params.id]);
  });
  res.json({ ok: true });
}));

app.post('/api/productos', soloDueno, h(async (req, res) => {
  const n = String(req.body.n || '').trim();
  if (!n) throw err(400, 'Falta el nombre');
  await tx(async c => {
    const costo = num(req.body.c) || 0, stock = num(req.body.s) || 0;
    const { id } = (await c.query('INSERT INTO productos (nombre, precio, costo, minimo) VALUES ($1,$2,$3,$4) RETURNING id',
      [n, num(req.body.p) || 0, costo, num(req.body.min) ?? 5])).rows[0];
    await inventario.mover(c, { id, delta: stock, motivo: 'Saldo inicial', usuario: req.user.usuario });
  });
  res.json({ ok: true });
}));
app.put('/api/productos/:id', soloDueno, h(async (req, res) => {
  // Las existencias solo cambian con entradas y salidas, para que queden en el kardex
  await q('UPDATE productos SET nombre=COALESCE($2,nombre), precio=COALESCE($3,precio), minimo=COALESCE($4,minimo) WHERE id=$1',
    [req.params.id, req.body.n || null, num(req.body.p), num(req.body.min)]);
  res.json({ ok: true });
}));
app.delete('/api/productos/:id', soloDueno, h(async (req, res) => {
  await q('DELETE FROM productos WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

app.put('/api/ajustes', soloDueno, h(async (req, res) => {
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

app.get('/api/ventas', soloDueno, h(async (req, res) => {
  const [s] = await q(`SELECT
    COALESCE(SUM(total) FILTER (WHERE (fecha AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date),0) AS hoy_total,
    COUNT(*) FILTER (WHERE (fecha AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date) AS hoy_n,
    COALESCE(SUM(total),0) AS total FROM ventas`, [TZ]);
  const ventas = await q('SELECT fecha, mesa, minutos, valor_tiempo, valor_bar, total, usuario, metodo FROM ventas ORDER BY fecha DESC LIMIT 200');
  res.json({ stats: { hoy_total: +s.hoy_total, hoy_n: +s.hoy_n, total: +s.total }, ventas });
}));
app.delete('/api/ventas', soloDueno, h(async (req, res) => {
  await q('DELETE FROM ventas');
  res.json({ ok: true });
}));

app.use('/api/finanzas', soloDueno, finanzas.rutas({ q, h, err, TZ }));

app.use('/api/inventario', soloDueno, inventario.rutas({ q, h, err, tx, TZ, metodoValido: finanzas.metodoValido }));

app.use('/api/cuentas', soloDueno, cuentas.rutas({ q, h, err, tx, TZ, metodoValido: finanzas.metodoValido }));

app.use('/api/contabilidad', soloDueno, contabilidad.rutas({ q, h, err, tx, TZ }));

app.use((e, req, res, next) => {
  if (e.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo supera 2 MB' });
  next(e);
});

const port = process.env.PORT || 3000;
init().then(() => app.listen(port, () => console.log('Billar escuchando en puerto ' + port)))
  .catch(e => { console.error('Error al iniciar:', e); process.exit(1); });
