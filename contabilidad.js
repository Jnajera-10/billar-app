// Contabilidad: PUC, asientos y datos para libro diario, mayor, balance de prueba y estados financieros.
// Los asientos automáticos se calculan a partir de ventas, movimientos, abonos y kardex (no se duplican);
// los manuales se guardan en las tablas asientos y asiento_lineas.
const express = require('express');

const PUC = [
  ['1105', 'Caja'], ['1110', 'Bancos y billeteras digitales'], ['1305', 'Clientes'], ['1355', 'Anticipo de impuestos'],
  ['1380', 'Deudores varios'], ['1435', 'Mercancías (inventario)'], ['1524', 'Equipo de oficina y muebles'], ['1592', 'Depreciación acumulada'],
  ['2105', 'Obligaciones con bancos'], ['2205', 'Proveedores nacionales'], ['2335', 'Costos y gastos por pagar'], ['2365', 'Retención en la fuente'],
  ['2408', 'Impuesto sobre las ventas por pagar'], ['2505', 'Salarios por pagar'], ['3105', 'Capital suscrito y pagado / aportes'],
  ['3115', 'Aportes sociales'], ['3605', 'Utilidad del ejercicio'], ['3705', 'Utilidades acumuladas'],
  ['4135', 'Comercio al por mayor y al por menor (bar)'], ['4170', 'Servicios de entretenimiento (mesas)'], ['4295', 'Ingresos diversos'],
  ['5105', 'Gastos de personal'], ['5115', 'Impuestos'], ['5120', 'Arrendamientos'], ['5135', 'Servicios'],
  ['5145', 'Mantenimiento y reparaciones'], ['5160', 'Depreciaciones'], ['5195', 'Gastos diversos'], ['5305', 'Gastos financieros'],
  ['6135', 'Costo de ventas (bar)']
];

const esquema = `
  CREATE TABLE IF NOT EXISTS puc (codigo text PRIMARY KEY, nombre text NOT NULL);
  CREATE TABLE IF NOT EXISTS asientos (id serial PRIMARY KEY, fecha date NOT NULL, descripcion text NOT NULL, usuario text);
  CREATE TABLE IF NOT EXISTS asiento_lineas (
    id serial PRIMARY KEY, asiento_id int NOT NULL REFERENCES asientos(id) ON DELETE CASCADE,
    cuenta text NOT NULL REFERENCES puc(codigo), debito bigint NOT NULL DEFAULT 0, credito bigint NOT NULL DEFAULT 0);
  INSERT INTO puc (codigo, nombre) VALUES ${PUC.map(([c, n]) => `('${c}','${n}')`).join(',')} ON CONFLICT DO NOTHING;
`;

const fechaValida = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const caja = m => (['Nequi', 'Daviplata', 'Tarjeta', 'Transferencia'].includes(m) ? '1110' : '1105');
const GASTOS = { 'Nómina': '5105', Impuestos: '5115', Arriendo: '5120', Servicios: '5135', Mantenimiento: '5145', 'Surtido bar': '1435' };

async function construirAsientos(q, TZ) {
  const lista = [];
  // partidas: [cuenta, valor]; positivo es débito, negativo es crédito
  const asiento = (fecha, ref, descripcion, partidas) => {
    const lineas = partidas.filter(p => p[1]).map(([cuenta, v]) => ({ cuenta, d: v > 0 ? v : 0, c: v < 0 ? -v : 0 }));
    if (lineas.length) lista.push({ fecha, ref, descripcion, lineas });
  };
  const F = c => `to_char(${c},'YYYY-MM-DD')`;

  for (const v of await q(`SELECT id, ${F('fecha AT TIME ZONE $1')} AS f, mesa, valor_tiempo, valor_bar, total, metodo FROM ventas`, [TZ]))
    asiento(v.f, `V-${v.id}`, `Venta mesa ${v.mesa}`, [[v.metodo === 'Fiado' ? '1305' : caja(v.metodo), v.total], ['4170', -v.valor_tiempo], ['4135', -v.valor_bar]]);

  const abonos = await q(`SELECT id, movimiento_id, valor, metodo, ${F('fecha')} AS f FROM abonos`);
  const conAbonos = new Set(abonos.map(a => a.movimiento_id)), contra = new Map();
  for (const m of await q(`SELECT id, tipo, concepto, categoria, valor, metodo, venta_id, ${F('fecha')} AS f, ${F('fecha_pago')} AS pago FROM movimientos`)) {
    const ingreso = m.tipo === 'ingreso', signo = ingreso ? 1 : -1;
    const puente = m.venta_id ? '1305' : ingreso ? '1380' : m.categoria === 'Surtido bar' ? '2205' : '2335';
    contra.set(m.id, { puente, signo, concepto: m.concepto });
    const directo = !conAbonos.has(m.id) && m.pago === m.f;
    if (!m.venta_id) { // el ingreso de un fiado ya salió de la venta
      const resultado = ingreso ? '4295' : GASTOS[m.categoria] || '5195';
      asiento(m.f, `M-${m.id}`, m.concepto, [[directo ? caja(m.metodo) : puente, signo * m.valor], [resultado, -signo * m.valor]]);
    }
    // cuentas saldadas antes de que existieran los abonos
    if (!directo && m.pago && !conAbonos.has(m.id))
      asiento(m.pago, `P-${m.id}`, `Pago: ${m.concepto}`, [[caja(m.metodo), signo * m.valor], [puente, -signo * m.valor]]);
  }
  for (const a of abonos) {
    const m = contra.get(a.movimiento_id);
    if (m) asiento(a.f, `A-${a.id}`, `Abono: ${m.concepto}`, [[caja(a.metodo), m.signo * a.valor], [m.puente, -m.signo * a.valor]]);
  }

  // Inventario: las compras entran por el gasto "Surtido bar"; aquí van saldos iniciales, ventas, pérdidas y ajustes
  for (const k of await q(`SELECT id, ${F('fecha AT TIME ZONE $1')} AS f, producto, motivo, cantidad, costo_prom::float AS costo
      FROM kardex WHERE motivo <> 'Compra'`, [TZ])) {
    const valor = Math.round(k.cantidad * k.costo);
    const contrapartida = k.motivo === 'Saldo inicial' ? '3105' : / mesa \d+$/.test(k.motivo) ? '6135' : valor > 0 ? '4295' : '5195';
    asiento(k.f, `K-${k.id}`, `${k.motivo}: ${k.producto}`, [['1435', valor], [contrapartida, -valor]]);
  }

  for (const a of await q(`SELECT a.id, ${F('a.fecha')} AS f, a.descripcion,
      json_agg(json_build_array(l.cuenta, l.debito - l.credito) ORDER BY l.id) AS partidas
      FROM asientos a JOIN asiento_lineas l ON l.asiento_id = a.id GROUP BY a.id`)) {
    asiento(a.f, `C-${a.id}`, a.descripcion, a.partidas);
    lista[lista.length - 1].manual = a.id;
  }

  const [aj] = await q('SELECT saldo_inicial FROM ajustes WHERE id=1');
  const primera = lista.reduce((min, a) => (a.fecha < min ? a.fecha : min), (await q(`SELECT ${F('now() AT TIME ZONE $1')} AS f`, [TZ]))[0].f);
  asiento(primera, 'SI', 'Saldo inicial de dinero', [['1105', +aj.saldo_inicial], ['3105', -aj.saldo_inicial]]);

  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || (b.ref === 'SI') - (a.ref === 'SI'));
}

function rutas({ q, h, err, tx, TZ }) {
  const r = express.Router();

  r.get('/', h(async (req, res) => {
    const [{ d: hoy }] = await q("SELECT to_char(now() AT TIME ZONE $1,'YYYY-MM-DD') AS d", [TZ]);
    const desde = req.query.desde || hoy.slice(0, 4) + '-01-01', hasta = req.query.hasta || hoy;
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) throw err(400, 'Revisa las fechas');
    const todos = await construirAsientos(q, TZ), anterior = {};
    for (const a of todos) if (a.fecha < desde) for (const l of a.lineas) anterior[l.cuenta] = (anterior[l.cuenta] || 0) + l.d - l.c;
    const [inv] = await q('SELECT COALESCE(SUM(stock * costo),0)::float AS v FROM productos');
    const libroInv = todos.reduce((s, a) => s + a.lineas.reduce((t, l) => t + (l.cuenta === '1435' ? l.d - l.c : 0), 0), 0);
    res.json({
      desde, hasta, hoy, anterior,
      asientos: todos.filter(a => a.fecha >= desde && a.fecha <= hasta),
      puc: await q('SELECT codigo, nombre FROM puc ORDER BY codigo'),
      inventario: { libros: libroInv, kardex: Math.round(inv.v) }
    });
  }));

  r.post('/cuentas', h(async (req, res) => {
    const codigo = String(req.body.codigo || '').trim(), nombre = String(req.body.nombre || '').trim().slice(0, 80);
    if (!/^[1-7](\d{3}|\d{5}|\d{7})$/.test(codigo)) throw err(400, 'El código debe tener 4, 6 u 8 dígitos y empezar entre 1 y 7');
    if (!nombre) throw err(400, 'Falta el nombre de la cuenta');
    const nueva = await q('INSERT INTO puc (codigo, nombre) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING codigo', [codigo, nombre]);
    if (!nueva.length) throw err(409, 'Ese código ya existe');
    res.json({ ok: true });
  }));

  r.post('/asientos', h(async (req, res) => {
    const fecha = req.body.fecha, descripcion = String(req.body.descripcion || '').trim().slice(0, 200);
    const lineas = (Array.isArray(req.body.lineas) ? req.body.lineas : []).slice(0, 50)
      .map(l => ({ cuenta: String(l.cuenta || ''), d: Number(l.d || 0), c: Number(l.c || 0) }));
    if (!fechaValida(fecha) || !descripcion) throw err(400, 'Faltan la fecha o la descripción');
    const ok = l => Number.isSafeInteger(l.d) && Number.isSafeInteger(l.c) && l.d >= 0 && l.c >= 0 && (l.d > 0) !== (l.c > 0);
    if (lineas.length < 2 || !lineas.every(ok)) throw err(400, 'Cada línea lleva débito o crédito (no ambos), en pesos sin decimales');
    const dif = lineas.reduce((s, l) => s + l.d - l.c, 0);
    if (dif !== 0) throw err(400, `El asiento no cuadra: diferencia de ${Math.abs(dif)}`);
    await tx(async c => {
      const { id } = (await c.query('INSERT INTO asientos (fecha, descripcion, usuario) VALUES ($1,$2,$3) RETURNING id', [fecha, descripcion, req.user.usuario])).rows[0];
      for (const l of lineas) {
        if (!(await c.query('SELECT 1 FROM puc WHERE codigo=$1', [l.cuenta])).rowCount) throw err(400, `La cuenta ${l.cuenta} no existe`);
        await c.query('INSERT INTO asiento_lineas (asiento_id, cuenta, debito, credito) VALUES ($1,$2,$3,$4)', [id, l.cuenta, l.d, l.c]);
      }
    });
    res.json({ ok: true });
  }));

  r.delete('/asientos/:id', h(async (req, res) => {
    await q('DELETE FROM asientos WHERE id=$1', [parseInt(req.params.id, 10) || 0]);
    res.json({ ok: true });
  }));
  return r;
}

module.exports = { esquema, rutas };
