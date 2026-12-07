// Pestaña Inventario. Usa S, load, money, esc, $, api y toast definidos en app.html.
const Inv=(()=>{
 let K=null,prod='',armado=null,redibujar=()=>{};
 const bajos=()=>S.productos.filter(p=>p.s<=p.min);
 const opciones=sel=>S.productos.map(p=>`<option value="${p.id}" ${String(p.id)===sel?'selected':''}>${esc(p.n)}</option>`).join('');
 const campo=(p,k,v)=>`<input type="number" min="0" value="${v}" data-ie="${k}" data-id="${p.id}" aria-label="${k} de ${esc(p.n)}" style="width:90px">`;

 function kardex(){
  return `<div class="scroll"><table><tr><th>Fecha</th><th>Producto</th><th>Concepto</th><th>Entrada</th><th>Salida</th><th>Saldo</th><th>Costo unit.</th><th>Costo promedio</th><th>Valor saldo</th><th>Usuario</th></tr>
  ${K.map(k=>`<tr><td>${new Date(k.fecha).toLocaleString('es-CO',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(k.producto)}</td><td>${esc(k.motivo)}</td>
  <td class="pos">${k.cantidad>0?k.cantidad:''}</td><td class="neg">${k.cantidad<0?-k.cantidad:''}</td><td>${k.saldo}</td><td>${money(k.costo_unit)}</td><td>${money(k.costo_prom)}</td><td>${money(k.saldo*k.costo_prom)}</td><td>${esc(k.usuario||'')}</td></tr>`).join('')||'<tr><td class="muted" colspan="10">Sin movimientos</td></tr>'}</table></div>
  ${K.length===300?'<p class="muted">Se muestran los 300 más recientes.</p>':''}`;
 }
 function html(){
  if(!K)return '<p class="muted">Cargando…</p>';
  const b=bajos(),valor=S.productos.reduce((a,p)=>a+p.s*p.c,0);
  return `${b.length?`<div class="panel alerta"><b class="neg">Stock bajo</b>${b.map(p=>`<div>${esc(p.n)}: quedan ${p.s} (mínimo ${p.min})</div>`).join('')}</div>`:''}
  <div class="panel"><div class="muted">Valor del inventario al costo</div><div class="big">${money(valor)}</div></div>
  <div class="panel scroll"><b>Existencias</b><table><tr><th>Producto</th><th>Stock</th><th>Costo promedio</th><th>Precio venta</th><th>Mínimo</th><th></th></tr>
  ${S.productos.map(p=>`<tr><td>${esc(p.n)}</td><td class="${p.s<=p.min?'neg':''}"><b>${p.s}</b></td><td>${money(p.c)}</td><td>${campo(p,'p',p.p)}</td><td>${campo(p,'min',p.min)}</td>
  <td><button class="dng" data-i="del" data-id="${p.id}">${armado===p.id?'¿Seguro?':'Quitar'}</button></td></tr>`).join('')||'<tr><td class="muted">Sin productos</td></tr>'}</table></div>
  <div class="panel"><b>Registrar entrada o salida</b>
   <div class="row campos"><label>Producto<select id="iprod">${opciones()}</select></label>
   <label>Movimiento<select id="imot"><option value="entrada|Compra">Entrada: compra</option><option value="entrada|Ajuste de conteo">Entrada: ajuste de conteo</option>
    ${['Daño o pérdida','Vencimiento','Consumo interno','Ajuste de conteo'].map(m=>`<option value="salida|${m}">Salida: ${m.toLowerCase()}</option>`).join('')}</select></label>
   <label>Cantidad<input id="icant" type="number" min="1" step="1"></label></div>
   <div id="icompra"><div class="row campos"><label>Costo de compra por unidad<input id="icosto" type="number" min="0"></label>
   <label>Gasto en Finanzas<select id="igasto"><option value="pagado">Registrar como pagado</option><option value="pendiente">Registrar por pagar</option><option value="no">No registrar</option></select></label>
   <label>Método de pago<select id="imet">${['Efectivo','Nequi','Daviplata','Tarjeta','Transferencia','Otro'].map(x=>`<option>${x}</option>`).join('')}</select></label></div></div>
   <div class="row campos"><button class="pri" data-i="mov">Guardar movimiento</button></div></div>
  <div class="panel"><b>Registrar producto</b><div class="row campos"><label>Nombre<input id="pn"></label><label>Precio de venta<input id="pp" type="number" min="0"></label>
   <label>Costo por unidad<input id="pc" type="number" min="0"></label><label>Existencias actuales<input id="ps" type="number" min="0"></label>
   <label>Stock mínimo<input id="pm" type="number" min="0" value="5"></label><button class="pri" data-i="add">Registrar producto</button></div></div>
  <div class="panel"><b>Kardex</b><label>Producto<select id="kprod"><option value="">Todos</option>${opciones(prod)}</select></label><div id="klista">${kardex()}</div></div>`;
 }
 const pedir=async()=>{K=await api('GET','/inventario/kardex'+(prod?'?producto_id='+prod:''))};
 const recargar=async()=>{await load();await pedir();redibujar()};

 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-i]');if(!b)return;
  const a=b.dataset.i,id=+b.dataset.id;
  if(a==='del'&&armado!==id){armado=id;b.textContent='¿Seguro?';return}
  b.disabled=true;
  try{
   if(a==='del'){await api('DELETE','/productos/'+id);if(prod===String(id))prod=''}
   if(a==='add')await api('POST','/productos',{n:$('pn').value,p:$('pp').value,c:$('pc').value,s:$('ps').value,min:$('pm').value});
   if(a==='mov'){const[tipo,motivo]=$('imot').value.split('|'),g=$('igasto').value;
    await api('POST','/inventario/movimiento',{producto_id:$('iprod').value,tipo,motivo,cantidad:$('icant').value,costo:$('icosto').value,
     gasto:motivo==='Compra'&&g!=='no',pagado:g==='pagado',metodo:$('imet').value})}
   armado=null;await recargar();toast('Guardado',true);
  }catch(x){b.disabled=false;toast(x.message)}
 });
 document.addEventListener('change',async e=>{
  const t=e.target;
  try{
   if(t.id==='imot')$('icompra').hidden=t.value!=='entrada|Compra';
   if(t.id==='kprod'){prod=t.value;await pedir();$('klista').innerHTML=kardex()}
   // Solo se guarda el dato, sin redibujar, para no borrar lo que haya en los formularios
   if(t.dataset.ie){await api('PUT','/productos/'+t.dataset.id,{[t.dataset.ie]:t.value});await load();toast('Guardado',true)}
  }catch(x){toast(x.message)}
 });
 return{html,bajos,abrir(fn){redibujar=fn;K=null;prod='';armado=null;fn();return pedir()}};
})();
