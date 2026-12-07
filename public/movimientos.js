// Pestaña Ingresos y gastos. Usa money, esc, $, api y toast definidos en app.html.
const Mov=(()=>{
 let D=null,F={},armado=null,redibujar=()=>{};
 const dia=d=>d.split('-').reverse().join('/');
 const ops=(l,sel,todos)=>(todos?`<option value="">${todos}</option>`:'')+l.map(x=>`<option ${x===sel?'selected':''}>${esc(x)}</option>`).join('');
 const acepta='image/jpeg,image/png,image/webp,application/pdf';

 function lista(){
  return `<p>Ingresos <b class="pos">${money(D.ingresos)}</b>, gastos <b class="neg">${money(D.gastos)}</b>, diferencia <b>${money(D.ingresos-D.gastos)}</b></p>
  ${D.total>D.filas.length?`<p class="muted">Se muestran ${D.filas.length} de ${D.total}. Acorta las fechas para ver el resto.</p>`:''}
  <div class="scroll"><table><tr><th>Fecha</th><th>Concepto</th><th>Método</th><th>Valor</th><th>Comprobante</th><th></th></tr>
  ${D.filas.map(m=>`<tr><td>${dia(m.fecha)}</td><td>${esc(m.concepto)}<br><small class="muted">${esc(m.categoria)}${m.pagado?'':', pendiente'}</small></td>
  <td>${esc(m.metodo)}</td><td class="${m.tipo==='gasto'?'neg':'pos'}">${m.tipo==='gasto'?'−':'+'}${money(m.valor)}</td>
  <td>${m.id?`${m.comprobante?`<a href="/api/finanzas/movimientos/${m.id}/comprobante" target="_blank" rel="noopener">Ver</a> `:''}
   <label class="archivo">${m.comprobante?'Cambiar':'Adjuntar'}<input type="file" accept="${acepta}" data-sube="${m.id}" hidden></label>`:''}</td>
  <td>${m.id?`<button class="dng" data-m="del" data-id="${m.id}">${armado===m.id?'¿Seguro?':'Quitar'}</button>`:''}</td></tr>`).join('')||'<tr><td class="muted" colspan="6">No hay movimientos con estos filtros</td></tr>'}</table></div>`;
 }
 function html(){
  if(!D)return '<p class="muted">Cargando…</p>';
  const cats=[...new Set(['Arriendo','Servicios','Nómina','Surtido bar','Mantenimiento','Impuestos','Otros',...D.categorias])];
  return `<div class="panel"><b>Registrar movimiento</b>
   <div class="row campos"><label>Tipo<select id="mtipo"><option value="gasto">Gasto</option><option value="ingreso">Ingreso</option></select></label>
   <label>Concepto<input id="mcon" maxlength="120"></label>
   <label>Categoría<input id="mcat" maxlength="40" list="cats" placeholder="Otros"></label>
   <label>Valor (COP)<input id="mval" type="number" min="1"></label></div>
   <datalist id="cats">${cats.map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
   <div class="row campos"><label>Fecha<input id="mfec" type="date" value="${D.hoy}"></label>
   <label>Método de pago<select id="mmet">${ops(D.metodos)}</select></label>
   <label>Estado<select id="mest"><option value="1">Ya se pagó / cobró</option><option value="0">Queda pendiente</option></select></label>
   <label>Vence (si queda pendiente)<input id="mven" type="date"></label></div>
   <div class="row campos"><label>Comprobante (opcional)<input id="marc" type="file" accept="${acepta}"></label>
   <button class="pri" data-m="add">Registrar</button></div>
   <p class="muted">Los cobros de las mesas ya aparecen en el historial: no los registres otra vez.</p></div>
  <div class="panel"><b>Historial</b>
   <div class="row campos"><label>Desde<input type="date" data-filtro="desde" value="${D.desde}"></label>
   <label>Hasta<input type="date" data-filtro="hasta" value="${D.hasta}"></label>
   <label>Tipo<select data-filtro="tipo"><option value="">Todos</option><option value="ingreso" ${F.tipo==='ingreso'?'selected':''}>Ingresos</option><option value="gasto" ${F.tipo==='gasto'?'selected':''}>Gastos</option></select></label></div>
   <div class="row campos"><label>Categoría<select data-filtro="categoria">${ops(['Mesas y bar',...D.categorias],F.categoria,'Todas')}</select></label>
   <label>Método<select data-filtro="metodo">${ops([...D.metodos,'Fiado','Varios','Pendiente','Sin dato'],F.metodo,'Todos')}</select></label>
   <label>Buscar concepto<input data-filtro="texto" value="${esc(F.texto||'')}"></label></div>
   <div id="mlista">${lista()}</div></div>`;
 }

 const pedir=async()=>{D=await api('GET','/finanzas/historial?'+new URLSearchParams(F))};
 const refrescarLista=async()=>{await pedir();const e=$('mlista');if(e)e.innerHTML=lista()};

 // Las fotos del celular se reducen antes de subirlas para no llenar la base de datos
 async function preparar(a){
  if(!a.type.startsWith('image/'))return a;
  const img=await createImageBitmap(a),k=Math.min(1,1600/Math.max(img.width,img.height));
  const c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
  return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error('No se pudo leer la imagen')),'image/jpeg',.8));
 }
 async function subir(id,archivo){
  const cuerpo=await preparar(archivo);
  if(cuerpo.size>2*1024*1024)throw new Error('El archivo supera 2 MB');
  const r=await fetch(`/api/finanzas/movimientos/${id}/comprobante`,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:cuerpo});
  if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'No se pudo subir el comprobante');
 }

 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-m]');if(!b)return;
  const id=+b.dataset.id;
  try{
   if(b.dataset.m==='del'){
    if(armado!==id){armado=id;$('mlista').innerHTML=lista();return}
    b.disabled=true;await api('DELETE','/finanzas/movimientos/'+id);armado=null;await refrescarLista();toast('Movimiento quitado',true);return;
   }
   b.disabled=true;
   const archivo=$('marc').files[0];
   const r=await api('POST','/finanzas/movimientos',{tipo:$('mtipo').value,concepto:$('mcon').value,categoria:$('mcat').value,valor:$('mval').value,
    fecha:$('mfec').value,metodo:$('mmet').value,pagado:$('mest').value==='1',vence:$('mven').value});
   let fallo='';
   if(archivo)try{await subir(r.id,archivo)}catch(x){fallo=x.message}
   await pedir();redibujar();
   toast(fallo?`Movimiento guardado sin comprobante: ${fallo}. Adjúntalo desde el historial.`:'Movimiento registrado',!fallo);
  }catch(x){b.disabled=false;toast(x.message)}
 });
 document.addEventListener('change',async e=>{
  const t=e.target;
  try{
   if(t.dataset.filtro){F[t.dataset.filtro]=t.value;await refrescarLista()}
   else if(t.dataset.sube&&t.files[0]){await subir(+t.dataset.sube,t.files[0]);await refrescarLista();toast('Comprobante guardado',true)}
  }catch(x){toast(x.message)}
 });

 return{html,abrir(fn){redibujar=fn;D=null;F={};armado=null;fn();return pedir()}};
})();
