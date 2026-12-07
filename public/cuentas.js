// Pestaña Cuentas. Usa load, money, esc, $, api y toast definidos en app.html.
const Cta=(()=>{
 let D=null,tipo='ingreso',redibujar=()=>{},armado=null;
 const dia=d=>d.split('-').reverse().join('/');
 const estado=c=>!c.vence?['muted','Sin vencimiento']:c.vence<D.hoy?['neg','Venció el '+dia(c.vence)]:c.vence===D.hoy?['neg','Vence hoy']:[c.vence<=D.pronto?'aviso':'muted','Vence el '+dia(c.vence)];
 const abonos=c=>c.abonos.map(a=>`<div class="muted">Abono ${money(a.valor)} el ${dia(a.fecha)}, ${esc(a.metodo)} (${esc(a.usuario||'')})</div>`).join('');

 function cuenta(c){
  const[cl,texto]=estado(c);
  return `<div class="panel ${cl==='neg'?'alerta':''}"><div class="tot"><b>${esc(c.tercero||'Sin nombre')}</b><b>${money(c.saldo)}</b></div>
  <div>${esc(c.concepto)}${c.fiado?' (fiado)':''}</div><div class="muted">Total ${money(c.valor)}, registrada el ${dia(c.fecha)}</div><div class="${cl}">${texto}</div>${abonos(c)}
  <div class="row campos"><label>Abono<input type="number" min="1" max="${c.saldo}" id="av${c.id}"></label>
   <label>Método<select id="am${c.id}">${['Efectivo','Nequi','Daviplata','Tarjeta','Transferencia','Otro'].map(x=>`<option>${x}</option>`).join('')}</select></label>
   <button class="pri" data-c="abono" data-id="${c.id}">Abonar</button><button data-c="todo" data-id="${c.id}" data-saldo="${c.saldo}">Pagar todo</button></div>
  <details><summary>Editar nombre o vencimiento</summary><div class="row campos"><label>${c.tipo==='ingreso'?'Cliente':'Proveedor'}<input id="en${c.id}" value="${esc(c.tercero||'')}" maxlength="80"></label>
   <label>Vence<input type="date" id="ev${c.id}" value="${c.vence||''}"></label><button data-c="editar" data-id="${c.id}">Guardar</button>
   ${c.fiado?'':`<button class="dng" data-c="del" data-id="${c.id}">Quitar cuenta</button>`}</div></details></div>`;
 }
 function html(){
  if(!D)return '<p class="muted">Cargando…</p>';
  const mias=D.cuentas.filter(c=>c.tipo===tipo),pend=mias.filter(c=>!c.saldada),pagadas=mias.filter(c=>c.saldada);
  const suma=l=>l.reduce((a,c)=>a+c.saldo,0),vencidas=pend.filter(c=>c.vence&&c.vence<D.hoy),porVencer=pend.filter(c=>c.vence&&c.vence>=D.hoy&&c.vence<=D.pronto);
  const quien=tipo==='ingreso'?'Cliente':'Proveedor',nombres={};
  pend.forEach(c=>{const n=c.tercero||'Sin nombre';nombres[n]=(nombres[n]||0)+c.saldo});
  return `<div class="row" style="margin-bottom:12px"><button data-c="ver" data-k="ingreso" class="${tipo==='ingreso'?'on':''}">Clientes me deben</button><button data-c="ver" data-k="gasto" class="${tipo==='gasto'?'on':''}">Debo a proveedores</button></div>
  <div class="stats"><div class="panel"><div class="muted">Pendiente</div><div class="big">${money(suma(pend))}</div></div>
  <div class="panel"><div class="muted">Vencido (${vencidas.length})</div><div class="big neg">${money(suma(vencidas))}</div></div>
  <div class="panel"><div class="muted">Vence en 7 días (${porVencer.length})</div><div class="big aviso">${money(suma(porVencer))}</div></div></div>
  ${Object.keys(nombres).length?`<div class="panel"><b>Total por ${quien.toLowerCase()}</b>${Object.entries(nombres).sort((a,b)=>b[1]-a[1]).map(([n,v])=>`<div class="tot"><span>${esc(n)}</span><span>${money(v)}</span></div>`).join('')}</div>`:''}
  <div class="panel"><b>${tipo==='ingreso'?'Registrar deuda de cliente':'Registrar deuda con proveedor'}</b>
   <div class="row campos"><label>${quien}<input id="cn" maxlength="80"></label><label>Concepto<input id="cc" maxlength="120"></label>
   <label>Valor (COP)<input id="cv" type="number" min="1"></label><label>Vence<input id="cf" type="date"></label><button class="pri" data-c="add">Registrar</button></div></div>
  ${pend.map(cuenta).join('')||'<p class="muted">No hay cuentas pendientes.</p>'}
  ${pagadas.length?`<details class="panel"><summary>Saldadas con abonos (${pagadas.length})</summary>${pagadas.map(c=>`<p><b>${esc(c.tercero||'Sin nombre')}</b>: ${esc(c.concepto)}, ${money(c.valor)}</p>${abonos(c)}`).join('')}</details>`:''}`;
 }
 const pedir=async()=>{D=await api('GET','/cuentas')};

 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-c]');if(!b)return;
  const a=b.dataset.c,id=+b.dataset.id;
  if(a==='ver'){tipo=b.dataset.k;armado=null;redibujar();return}
  if(a==='del'&&armado!==id){armado=id;b.textContent='¿Seguro? Se borran sus abonos';return}
  b.disabled=true;
  try{
   if(a==='add'){const n=$('cn').value.trim();if(!n)throw new Error('Escribe el nombre');
    await api('POST','/finanzas/movimientos',{tipo,tercero:n,concepto:$('cc').value,valor:$('cv').value,vence:$('cf').value,pagado:false,categoria:'Cuentas'})}
   if(a==='abono'||a==='todo')await api('POST',`/cuentas/${id}/abonos`,{valor:a==='todo'?+b.dataset.saldo:$('av'+id).value,metodo:$('am'+id).value});
   if(a==='editar')await api('PUT','/cuentas/'+id,{tercero:$('en'+id).value,vence:$('ev'+id).value});
   if(a==='del')await api('DELETE','/finanzas/movimientos/'+id);
   armado=null;await pedir();await load();redibujar();toast('Guardado',true);
  }catch(x){b.disabled=false;toast(x.message)}
 });
 return{html,abrir(fn){redibujar=fn;D=null;armado=null;fn();return pedir().then(redibujar)}};
})();
