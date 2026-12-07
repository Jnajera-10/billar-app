// Pestaña Finanzas. Usa money, esc, $, api y toast definidos en app.html.
const Fin=(()=>{
 let D=null,mes='',redibujar=()=>{};
 const nombreMes=m=>new Date(m+'-15T12:00:00').toLocaleDateString('es-CO',{month:'short',year:'2-digit'});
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
 function html(){
  if(!D)return '<p class="muted">Cargando…</p>';
  const a=D.serie[D.serie.length-1],res=a.ingresos-a.gastos;
  return `<div class="panel"><label>Mes<input type="month" id="fmes" value="${D.mes}"></label></div>
  <div class="stats">${tarjeta('Ingresos del mes',a.ingresos)}${tarjeta('Gastos del mes',a.gastos)}
  ${tarjeta(res<0?'Pérdida del mes':'Ganancia del mes',Math.abs(res),res<0?'neg':'pos')}${tarjeta('Saldo disponible hoy',D.saldo,D.saldo<0?'neg':'')}
  ${tarjeta('Por cobrar',D.cobrar)}${tarjeta('Por pagar',D.pagar)}</div>
  ${grafico()}${porCategoria()}
  <div class="panel"><div class="row"><label>Saldo inicial (dinero que había antes de usar el sistema)<input id="fsi" type="number" value="${D.saldo_inicial}"></label>
  <button data-f="saldo">Guardar saldo inicial</button></div></div>`;
 }

 async function cargar(){D=await api('GET','/finanzas'+(mes?'?mes='+mes:''));redibujar()}

 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-f]');if(!b)return;
  const a=b.dataset.f;
  try{
   b.disabled=true;
   if(a==='saldo')await api('PUT','/finanzas/saldo-inicial',{valor:$('fsi').value});
   await cargar();toast('Guardado',true);
  }catch(x){b.disabled=false;toast(x.message)}
 });
 document.addEventListener('change',e=>{if(e.target.id==='fmes'){mes=e.target.value;cargar().catch(x=>toast(x.message))}});

 return{html,abrir(fn){redibujar=fn;D=null;fn();return cargar()}};
})();
