// Pestaña Finanzas. Usa money, esc, $, api y toast definidos en app.html.
const Fin=(()=>{
 let D=null,mes='',armado=null,redibujar=()=>{};
 const nombreMes=m=>new Date(m+'-15T12:00:00').toLocaleDateString('es-CO',{month:'short',year:'2-digit'});
 const dia=d=>d?d.split('-').reverse().join('/'):'';
 const tarjeta=(titulo,valor,clase='')=>`<div class="panel"><div class="muted">${titulo}</div><div class="big ${clase}">${money(valor)}</div></div>`;

 function grafico(){
  const max=Math.max(1,...D.serie.flatMap(s=>[s.ingresos,s.gastos]));
  return `<div class="panel"><b>Ingresos y gastos, últimos 6 meses</b>
  <div class="leyenda"><span><i class="in"></i>Ingresos</span><span><i class="ga"></i>Gastos</span></div>
  <div class="barras">${D.serie.map(s=>`<div title="${nombreMes(s.mes)}: ingresos ${money(s.ingresos)}, gastos ${money(s.gastos)}">
   <div class="par"><i class="in" style="height:${s.ingresos/max*100}%"></i><i class="ga" style="height:${s.gastos/max*100}%"></i></div>
   <small>${nombreMes(s.mes)}</small></div>`).join('')}</div>
  <div class="scroll"><table><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th><th>Resultado</th></tr>
  ${D.serie.map(s=>`<tr><td>${nombreMes(s.mes)}</td><td>${money(s.ingresos)}</td><td>${money(s.gastos)}</td><td class="${s.ingresos<s.gastos?'neg':''}">${money(s.ingresos-s.gastos)}</td></tr>`).join('')}</table></div></div>`;
 }
 function porCategoria(){
  const max=Math.max(1,...D.categorias.map(c=>c.valor));
  return `<div class="panel"><b>Gastos del mes por categoría</b>${D.categorias.map(c=>`<div class="tot"><span>${esc(c.categoria)}</span><span>${money(c.valor)}</span></div>
  <div class="pista"><i class="ga" style="width:${c.valor/max*100}%"></i></div>`).join('')||'<p class="muted">Sin gastos en este mes.</p>'}</div>`;
 }
 const borrar=m=>`<button class="dng" data-f="del" data-id="${m.id}">${armado===m.id?'¿Seguro?':'Quitar'}</button>`;
 function cuentas(tipo,titulo,accion){
  const l=D.pendientes.filter(m=>m.tipo===tipo);
  return `<div class="panel scroll"><b>${titulo}</b><table>${l.map(m=>`<tr><td>${esc(m.concepto)}<br>
  <small class="${m.vence&&m.vence<D.hoy?'neg':'muted'}">${m.vence?(m.vence<D.hoy?'Venció ':'Vence ')+dia(m.vence):'Sin vencimiento'}</small></td>
  <td>${money(m.valor)}</td><td><button data-f="pagar" data-id="${m.id}">${accion}</button> ${borrar(m)}</td></tr>`).join('')||'<tr><td class="muted">No hay cuentas pendientes</td></tr>'}</table></div>`;
 }

 function html(){
  if(!D)return '<p class="muted">Cargando…</p>';
  const a=D.serie[D.serie.length-1],res=a.ingresos-a.gastos;
  return `<div class="panel"><label>Mes<input type="month" id="fmes" value="${D.mes}"></label></div>
  <div class="stats">${tarjeta('Ingresos del mes',a.ingresos)}${tarjeta('Gastos del mes',a.gastos)}
  ${tarjeta(res<0?'Pérdida del mes':'Ganancia del mes',Math.abs(res),res<0?'neg':'pos')}${tarjeta('Saldo disponible hoy',D.saldo,D.saldo<0?'neg':'')}
  ${tarjeta('Por cobrar',D.cobrar)}${tarjeta('Por pagar',D.pagar)}</div>
  ${grafico()}${porCategoria()}
  <div class="panel"><b>Registrar ingreso o gasto</b>
   <div class="row campos"><label>Tipo<select id="ftipo"><option value="gasto">Gasto</option><option value="ingreso">Ingreso</option></select></label>
   <label>Concepto<input id="fcon" maxlength="120" placeholder="Arriendo, surtido…"></label>
   <label>Categoría<input id="fcat" maxlength="40" list="cats" placeholder="Otros"></label>
   <label>Valor (COP)<input id="fval" type="number" min="1"></label></div>
   <datalist id="cats">${['Arriendo','Servicios','Nómina','Surtido bar','Mantenimiento','Impuestos','Otros'].map(c=>`<option value="${c}">`).join('')}</datalist>
   <div class="row campos"><label>Fecha<input id="ffec" type="date" value="${D.hoy}"></label>
   <label>Estado<select id="fest"><option value="1">Ya se pagó / cobró</option><option value="0">Queda pendiente</option></select></label>
   <label>Vence (si queda pendiente)<input id="fven" type="date"></label>
   <button class="pri" data-f="add">Registrar</button></div>
   <p class="muted">Los cobros de las mesas ya se suman solos: no los registres aquí otra vez.</p></div>
  ${cuentas('ingreso','Cuentas por cobrar','Cobrada')}${cuentas('gasto','Cuentas por pagar','Pagada')}
  <div class="panel scroll"><b>Movimientos manuales del mes</b><table>${D.movimientos.map(m=>`<tr><td>${dia(m.fecha)}</td><td>${esc(m.concepto)}<br><small class="muted">${esc(m.categoria)}${m.pagado?'':', pendiente'}</small></td>
  <td class="${m.tipo==='gasto'?'neg':'pos'}">${m.tipo==='gasto'?'−':'+'}${money(m.valor)}</td><td>${borrar(m)}</td></tr>`).join('')||'<tr><td class="muted">Sin movimientos</td></tr>'}</table></div>
  <div class="panel"><div class="row"><label>Saldo inicial (dinero que había antes de usar el sistema)<input id="fsi" type="number" value="${D.saldo_inicial}"></label>
  <button data-f="saldo">Guardar saldo inicial</button></div></div>`;
 }

 async function cargar(){D=await api('GET','/finanzas'+(mes?'?mes='+mes:''));redibujar()}

 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-f]');if(!b)return;
  const a=b.dataset.f,id=+b.dataset.id;
  try{
   if(a==='del'&&armado!==id){armado=id;redibujar();return}
   b.disabled=true;
   if(a==='del')await api('DELETE','/finanzas/movimientos/'+id);
   if(a==='pagar')await api('POST',`/finanzas/movimientos/${id}/pagar`);
   if(a==='saldo')await api('PUT','/finanzas/saldo-inicial',{valor:$('fsi').value});
   if(a==='add')await api('POST','/finanzas/movimientos',{tipo:$('ftipo').value,concepto:$('fcon').value,categoria:$('fcat').value,
    valor:$('fval').value,fecha:$('ffec').value,pagado:$('fest').value==='1',vence:$('fven').value});
   armado=null;await cargar();toast('Guardado',true);
  }catch(x){b.disabled=false;toast(x.message)}
 });
 document.addEventListener('change',e=>{if(e.target.id==='fmes'){mes=e.target.value;cargar().catch(x=>toast(x.message))}});

 return{html,abrir(fn){redibujar=fn;D=null;armado=null;fn();return cargar()}};
})();
