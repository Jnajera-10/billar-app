// Inventario: productos, entradas y salidas, costo promedio y kardex.
const express = require('express');

const esquema = `
  ALTER TABLE productos ADD COLUMN IF NOT EXISTS costo numeric(14,2) NOT NULL DEFAULT 0;
  ALTER TABLE productos ADD COLUMN IF NOT EXISTS minimo int NOT NULL DEFAULT 5;
  CREATE TABLE IF NOT EXISTS kardex (
    id serial PRIMARY KEY, fecha timestamptz NOT NULL DEFAULT now(),
    producto_id int NOT NULL, producto text NOT NULL, motivo text NOT NULL,
    cantidad int NOT NULL, saldo int NOT NULL,
    costo_unit numeric(14,2) NOT NULL, costo_prom numeric(14,2) NOT NULL, usuario text);
`;
// Existencias que ya había antes de llevar kardex
const saldosIniciales = `
  INSERT INTO kardex (producto_id, producto, motivo, cantidad, saldo, costo_unit, costo_prom)
  SELECT id, nombre, 'Saldo inicial', stock, stock, costo, costo FROM productos p
  WHERE NOT EXISTS (SELECT 1 FROM kardex k WHERE k.producto_id = p.id)`;

// Único punto que cambia existencias: actualiza el producto y deja la línea en el kardex.
// delta > 0 entra, delta < 0 sale. costo solo se pasa en compras (recalcula el promedio).
// Devuelve null si el producto no existe o no hay stock suficiente.
async function mover(c, { id, delta, motivo, costo = null, usuario }) {
  const p = (await c.query(`UPDATE productos SET stock = stock + $2::int,
      costo = CASE WHEN $3::numeric IS NULL THEN costo
        WHEN costo = 0 THEN $3::numeric  -- sin costo conocido: se toma el de esta compra
        ELSE ROUND((stock * costo + $2::int * $3::numeric) / (stock + $2::int), 2) END
    WHERE id=$1 AND stock + $2::int >= 0 RETURNING nombre, precio, stock, costo`, [id, delta, costo])).rows[0];
  if (!p) return null;
  await c.query(`INSERT INTO kardex (producto_id, producto, motivo, cantidad, saldo, costo_unit, costo_prom, usuario)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, p.nombre, motivo, delta, p.stock, costo === null ? p.costo : costo, p.costo, usuario]);
  return p;
}

const SALIDAS = ['Daño o pérdida', 'Vencimiento', 'Consumo interno', 'Ajuste de conteo'];

function rutas({ q, h, err, tx, TZ, metodoValido }) {
  const r = express.Router();
  const entero = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 100000 ? n : null; };

  r.post('/movimiento', h(async (req, res) => {
    const b = req.body, id = parseInt(b.producto_id, 10) || 0, cant = entero(b.cantidad);
    if (!cant) throw err(400, 'La cantidad debe ser un número entero mayor que cero');
    const entrada = b.tipo === 'entrada';
    let costo = null, motivo;
    if (entrada) {
      motivo = b.motivo === 'Ajuste de conteo' ? 'Ajuste de conteo' : 'Compra';
      if (motivo === 'Compra') {
        costo = b.costo === '' || b.costo == null ? NaN : Number(b.costo);
        if (!(costo >= 0 && costo <= 10000000)) throw err(400, 'Escribe el costo de compra por unidad');
      }
    } else {
      if (!SALIDAS.includes(b.motivo)) throw err(400, 'Elige el motivo de la salida');
      motivo = b.motivo;
    }
    await tx(async c => {
      const p = await mover(c, { id, delta: entrada ? cant : -cant, motivo, costo, usuario: req.user.usuario });
      if (!p) throw err(409, entrada ? 'Ese producto no existe' : 'No hay existencias suficientes');
      const valor = Math.round(cant * (costo || 0));
      if (b.gasto && valor > 0) {
        const pagado = b.pagado !== false;
        await c.query(`INSERT INTO movimientos (tipo, concepto, categoria, valor, fecha, fecha_pago, usuario, metodo)
          VALUES ('gasto',$1,'Surtido bar',$2,(now() AT TIME ZONE $3)::date,
            CASE WHEN $4::boolean THEN (now() AT TIME ZONE $3)::date END,$5,$6)`,
          [`Compra: ${cant} × ${p.nombre}`, valor, TZ, pagado, req.user.usuario, pagado ? metodoValido(b.metodo) : null]);
      }
    });
    res.json({ ok: true });
  }));

  r.get('/kardex', h(async (req, res) => {
    const id = parseInt(req.query.producto_id, 10) || null;
    const filas = await q(`SELECT fecha, producto, motivo, cantidad, saldo, costo_unit::float, costo_prom::float, usuario
      FROM kardex WHERE $1::int IS NULL OR producto_id=$1 ORDER BY id DESC LIMIT 300`, [id]);
    res.json(filas);
  }));
  return r;
}

module.exports = { esquema, saldosIniciales, mover, rutas };
