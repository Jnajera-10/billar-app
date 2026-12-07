// Módulo financiero: resumen del mes, ingresos/gastos manuales y cuentas por cobrar y pagar.
const express = require('express');

const MAX = 2000000000;
const METODOS = ['Efectivo', 'Nequi', 'Daviplata', 'Tarjeta', 'Transferencia', 'Otro'];
const metodoValido = m => (METODOS.includes(m) ? m : 'Efectivo');
// El tipo del comprobante se reconoce por sus primeros bytes, no por lo que diga el navegador
const tipoArchivo = b =>
  b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' :
  b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' :
  b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' :
  b.toString('latin1', 0, 5) === '%PDF-' ? 'application/pdf' : null;
const fechaValida = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

const esquema = `
  ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS saldo_inicial bigint NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS movimientos (
    id serial PRIMARY KEY,
    tipo text NOT NULL CHECK (tipo IN ('ingreso','gasto')),
    concepto text NOT NULL, categoria text NOT NULL DEFAULT 'Otros',
    valor int NOT NULL CHECK (valor > 0),
    fecha date NOT NULL, vence date, fecha_pago date, usuario text);
  ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS metodo text;
  ALTER TABLE ventas ADD COLUMN IF NOT EXISTS metodo text;
  CREATE TABLE IF NOT EXISTS comprobantes (
    movimiento_id int PRIMARY KEY REFERENCES movimientos(id) ON DELETE CASCADE,
    tipo text NOT NULL, datos bytea NOT NULL);
`;

function rutas({ q, h, err, TZ }) {
  const r = express.Router();
  const hoy = async () => (await q("SELECT to_char(now() AT TIME ZONE $1,'YYYY-MM-DD') AS d", [TZ]))[0].d;

  r.get('/', h(async (req, res) => {
    const dia = await hoy();
    const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.mes) ? req.query.mes : dia.slice(0, 7);
    // Todo lo que suma: cobros de mesas + movimientos manuales
    const base = `WITH t AS (
      SELECT 'ingreso' AS tipo, total::bigint AS valor, (fecha AT TIME ZONE $1)::date AS fecha FROM ventas
      UNION ALL SELECT tipo, valor::bigint, fecha FROM movimientos)`;
    const serie = (await q(`${base},
      meses AS (SELECT generate_series(($2::date - interval '5 months'), $2::date, interval '1 month')::date AS m)
      SELECT to_char(m,'YYYY-MM') AS mes,
        COALESCE(SUM(valor) FILTER (WHERE tipo='ingreso'),0) AS ingresos,
        COALESCE(SUM(valor) FILTER (WHERE tipo='gasto'),0) AS gastos
      FROM meses LEFT JOIN t ON t.fecha >= m AND t.fecha < m + interval '1 month'
      GROUP BY m ORDER BY m`, [TZ, mes + '-01']))
      .map(x => ({ mes: x.mes, ingresos: +x.ingresos, gastos: +x.gastos }));
    const categorias = (await q(`SELECT categoria, SUM(valor) AS valor FROM movimientos
      WHERE tipo='gasto' AND to_char(fecha,'YYYY-MM')=$1 GROUP BY categoria ORDER BY 2 DESC`, [mes]))
      .map(x => ({ categoria: x.categoria, valor: +x.valor }));
    // Saldo: dinero que realmente entró y salió (lo pendiente no cuenta)
    const [s] = await q(`SELECT (SELECT saldo_inicial FROM ajustes WHERE id=1) AS inicial,
      (SELECT COALESCE(SUM(total),0) FROM ventas) AS ventas,
      COALESCE(SUM(CASE WHEN tipo='ingreso' THEN valor ELSE -valor END) FILTER (WHERE fecha_pago IS NOT NULL),0) AS neto,
      COALESCE(SUM(valor) FILTER (WHERE tipo='ingreso' AND fecha_pago IS NULL),0) AS cobrar,
      COALESCE(SUM(valor) FILTER (WHERE tipo='gasto' AND fecha_pago IS NULL),0) AS pagar
      FROM movimientos`);
    const cols = `id, tipo, concepto, categoria, valor, to_char(fecha,'YYYY-MM-DD') AS fecha,
      to_char(vence,'YYYY-MM-DD') AS vence, fecha_pago IS NOT NULL AS pagado`;
    const pendientes = await q(`SELECT ${cols} FROM movimientos WHERE fecha_pago IS NULL ORDER BY vence NULLS LAST, id`);
    const movimientos = await q(`SELECT ${cols} FROM movimientos WHERE to_char(fecha,'YYYY-MM')=$1 ORDER BY movimientos.fecha DESC, id DESC`, [mes]);
    res.json({
      mes, hoy: dia, serie, categorias, pendientes, movimientos,
      saldo_inicial: +s.inicial, saldo: +s.inicial + +s.ventas + +s.neto, cobrar: +s.cobrar, pagar: +s.pagar
    });
  }));

  r.post('/movimientos', h(async (req, res) => {
    const b = req.body, concepto = String(b.concepto || '').trim().slice(0, 120), valor = Math.round(Number(b.valor));
    if (!['ingreso', 'gasto'].includes(b.tipo)) throw err(400, 'Tipo no válido');
    if (!concepto) throw err(400, 'Falta el concepto');
    if (!(valor > 0 && valor <= MAX)) throw err(400, 'El valor debe ser mayor que cero');
    const dia = await hoy(), fecha = b.fecha || dia, vence = b.vence || null;
    if (!fechaValida(fecha) || (vence && !fechaValida(vence))) throw err(400, 'Fecha no válida');
    const pagado = b.pagado !== false;
    const [nuevo] = await q(`INSERT INTO movimientos (tipo, concepto, categoria, valor, fecha, vence, fecha_pago, usuario, metodo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [b.tipo, concepto, String(b.categoria || '').trim().slice(0, 40) || 'Otros', valor, fecha,
        pagado ? null : vence, pagado ? fecha : null, req.user.usuario, pagado ? metodoValido(b.metodo) : null]);
    res.json({ ok: true, id: nuevo.id });
  }));

  r.post('/movimientos/:id/pagar', h(async (req, res) => {
    await q('UPDATE movimientos SET fecha_pago=$2, metodo=$3 WHERE id=$1 AND fecha_pago IS NULL',
      [parseInt(req.params.id, 10) || 0, await hoy(), metodoValido(req.body.metodo)]);
    res.json({ ok: true });
  }));
  r.delete('/movimientos/:id', h(async (req, res) => {
    await q('DELETE FROM movimientos WHERE id=$1', [parseInt(req.params.id, 10) || 0]);
    res.json({ ok: true });
  }));
  r.get('/historial', h(async (req, res) => {
    const f = k => String(req.query[k] || '').trim();
    const dia = await hoy(), desde = f('desde') || dia.slice(0, 8) + '01', hasta = f('hasta') || dia;
    if (!fechaValida(desde) || !fechaValida(hasta)) throw err(400, 'Fecha no válida');
    const p = [TZ, desde, hasta], donde = ['fecha BETWEEN $2 AND $3'];
    for (const k of ['tipo', 'categoria', 'metodo']) if (f(k)) { p.push(f(k)); donde.push(`${k} = $${p.length}`); }
    if (f('texto')) { p.push(f('texto').toLowerCase()); donde.push(`strpos(lower(concepto), $${p.length}) > 0`); }
    const base = `WITH t AS (
      SELECT NULL::int AS id, 'ingreso' AS tipo, 'Mesa ' || mesa AS concepto, 'Mesas y bar' AS categoria, total AS valor,
        (fecha AT TIME ZONE $1)::date AS fecha, COALESCE(metodo,'Sin dato') AS metodo, true AS pagado, false AS comprobante, usuario, id AS orden
      FROM ventas
      UNION ALL SELECT m.id, m.tipo, m.concepto, m.categoria, m.valor, m.fecha,
        COALESCE(m.metodo, CASE WHEN m.fecha_pago IS NULL THEN 'Pendiente' ELSE 'Sin dato' END), m.fecha_pago IS NOT NULL,
        c.movimiento_id IS NOT NULL, m.usuario, m.id
      FROM movimientos m LEFT JOIN comprobantes c ON c.movimiento_id = m.id)`;
    const filtro = 'FROM t WHERE ' + donde.join(' AND ');
    const [s] = await q(`${base} SELECT COUNT(*) AS n,
      COALESCE(SUM(valor) FILTER (WHERE tipo='ingreso'),0) AS ingresos,
      COALESCE(SUM(valor) FILTER (WHERE tipo='gasto'),0) AS gastos ${filtro} AND $1::text <> ''`, p);
    const filas = await q(`${base} SELECT id, tipo, concepto, categoria, valor, to_char(fecha,'YYYY-MM-DD') AS fecha,
      metodo, pagado, comprobante, usuario ${filtro} AND $1::text <> '' ORDER BY t.fecha DESC, orden DESC LIMIT 500`, p);
    const categorias = (await q('SELECT DISTINCT categoria FROM movimientos ORDER BY 1')).map(x => x.categoria);
    res.json({ desde, hasta, hoy: dia, filas, total: +s.n, ingresos: +s.ingresos, gastos: +s.gastos, categorias, metodos: METODOS });
  }));

  r.put('/movimientos/:id/comprobante', express.raw({ type: () => true, limit: '2mb' }), h(async (req, res) => {
    const datos = req.body, tipo = Buffer.isBuffer(datos) && tipoArchivo(datos);
    if (!tipo) throw err(400, 'El comprobante debe ser una imagen (JPG, PNG, WEBP) o un PDF');
    const filas = await q(`INSERT INTO comprobantes (movimiento_id, tipo, datos)
      SELECT id, $2, $3 FROM movimientos WHERE id=$1
      ON CONFLICT (movimiento_id) DO UPDATE SET tipo=$2, datos=$3 RETURNING movimiento_id`, [parseInt(req.params.id, 10) || 0, tipo, datos]);
    if (!filas.length) throw err(404, 'Ese movimiento no existe');
    res.json({ ok: true });
  }));
  r.get('/movimientos/:id/comprobante', h(async (req, res) => {
    const [c] = await q('SELECT tipo, datos FROM comprobantes WHERE movimiento_id=$1', [parseInt(req.params.id, 10) || 0]);
    if (!c) throw err(404, 'No hay comprobante');
    res.set({ 'Content-Type': c.tipo, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).send(c.datos);
  }));

  r.put('/saldo-inicial', h(async (req, res) => {
    const v = Math.round(Number(req.body.valor));
    if (!Number.isSafeInteger(v)) throw err(400, 'Valor no válido');
    await q('UPDATE ajustes SET saldo_inicial=$1 WHERE id=1', [v]);
    res.json({ ok: true });
  }));
  return r;
}

module.exports = { esquema, rutas, metodoValido };
