// Cuentas por cobrar y por pagar: abonos, vencimientos y fiados.
// Una cuenta es un movimiento sin fecha_pago; cada abono es dinero que entra o sale.
const express = require('express');

const esquema = `
  ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS tercero text;
  ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS venta_id int; -- fiado: el ingreso ya está en ventas
  CREATE TABLE IF NOT EXISTS abonos (
    id serial PRIMARY KEY, movimiento_id int NOT NULL REFERENCES movimientos(id) ON DELETE CASCADE,
    valor int NOT NULL CHECK (valor > 0), fecha date NOT NULL, metodo text NOT NULL, usuario text);
`;
const fechaValida = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

// Alertas: vencidas o que vencen en los próximos 7 días
const contarAlertas = async (q, TZ) => +(await q(`SELECT COUNT(*) AS n FROM movimientos
  WHERE fecha_pago IS NULL AND vence <= (now() AT TIME ZONE $1)::date + 7`, [TZ]))[0].n;

function rutas({ q, h, err, tx, TZ, metodoValido }) {
  const r = express.Router();
  const num = v => parseInt(v, 10) || 0;

  r.get('/', h(async (req, res) => {
    const [{ d: hoy, p: pronto }] = await q(`SELECT to_char(now() AT TIME ZONE $1,'YYYY-MM-DD') AS d,
      to_char((now() AT TIME ZONE $1) + interval '7 days','YYYY-MM-DD') AS p`, [TZ]);
    const cuentas = await q(`SELECT m.id, m.tipo, m.concepto, m.tercero, m.valor, to_char(m.fecha,'YYYY-MM-DD') AS fecha,
        to_char(m.vence,'YYYY-MM-DD') AS vence, m.venta_id IS NOT NULL AS fiado, m.fecha_pago IS NOT NULL AS saldada,
        COALESCE(json_agg(json_build_object('valor',a.valor,'fecha',to_char(a.fecha,'YYYY-MM-DD'),'metodo',a.metodo,'usuario',a.usuario) ORDER BY a.id)
          FILTER (WHERE a.id IS NOT NULL), '[]') AS abonos
      FROM movimientos m LEFT JOIN abonos a ON a.movimiento_id = m.id
      GROUP BY m.id HAVING m.fecha_pago IS NULL OR COUNT(a.id) > 0
      ORDER BY m.fecha_pago IS NOT NULL, m.vence NULLS LAST, m.id DESC LIMIT 500`);
    cuentas.forEach(c => { c.saldo = c.saldada ? 0 : c.valor - c.abonos.reduce((s, a) => s + a.valor, 0); });
    res.json({ hoy, pronto, cuentas });
  }));

  r.post('/:id/abonos', h(async (req, res) => {
    const valor = Number(req.body.valor);
    if (!(Number.isInteger(valor) && valor > 0)) throw err(400, 'Escribe el valor del abono, sin decimales');
    await tx(async c => {
      const m = (await c.query('SELECT valor, fecha_pago FROM movimientos WHERE id=$1 FOR UPDATE', [num(req.params.id)])).rows[0];
      if (!m || m.fecha_pago) throw err(409, 'Esa cuenta ya no está pendiente');
      const { s } = (await c.query('SELECT COALESCE(SUM(valor),0)::int AS s FROM abonos WHERE movimiento_id=$1', [num(req.params.id)])).rows[0];
      const saldo = m.valor - s;
      if (valor > saldo) throw err(400, `El abono supera lo que falta (${saldo})`);
      const metodo = metodoValido(req.body.metodo);
      await c.query(`INSERT INTO abonos (movimiento_id, valor, fecha, metodo, usuario)
        VALUES ($1,$2,(now() AT TIME ZONE $3)::date,$4,$5)`, [num(req.params.id), valor, TZ, metodo, req.user.usuario]);
      if (valor === saldo)
        await c.query(`UPDATE movimientos SET fecha_pago=(now() AT TIME ZONE $2)::date,
          metodo=(SELECT CASE WHEN COUNT(DISTINCT metodo)=1 THEN MIN(metodo) ELSE 'Varios' END FROM abonos WHERE movimiento_id=$1)
          WHERE id=$1`, [num(req.params.id), TZ]);
    });
    res.json({ ok: true });
  }));

  // Completar o corregir a quién se le debe y cuándo vence
  r.put('/:id', h(async (req, res) => {
    const vence = req.body.vence || null;
    if (vence && !fechaValida(vence)) throw err(400, 'Fecha no válida');
    await q('UPDATE movimientos SET tercero=$2, vence=$3 WHERE id=$1 AND fecha_pago IS NULL',
      [num(req.params.id), String(req.body.tercero || '').trim().slice(0, 80) || null, vence]);
    res.json({ ok: true });
  }));
  return r;
}

module.exports = { esquema, rutas, contarAlertas };
