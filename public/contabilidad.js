// Pestaña Contabilidad. Usa money, esc, $, api y toast definidos en app.html.
const Con=(()=>{
 let D=null,vista='diario',cuenta='',armado=null,redibujar=()=>{},F={};
 const VISTAS=[['diario','Libro diario'],['mayor','Libro mayor'],['prueba','Balance de prueba'],['resultados','Estado de resultados'],['balance','Balance general'],['asiento','Nuevo asiento'],['puc','PUC']];
 const dia=d=>d.split('-').reverse().join('/');
 const nombre=c=>(D.puc.find(p=>p.codigo===c)||{}).nombre||'';
 const tabla=(cab,filas)=>`<div class="scroll"><table><tr>${cab.map(c=>`<th>${c}</th>`).join('')}</tr>${filas.join('')||`<tr><td class="muted" colspan="${cab.length}">Sin datos en estas fechas</td></tr>`}</table></div>`;
 const fila=(celdas,fuerte)=>`<tr>${celdas.map(c=>`<td>${fuerte?`<b>${c}</b>`:c}</td>`).join('')}</tr>`;
 const opciones=sel=>D.puc.map(p=>`<option value="${p.codigo}" ${p.codigo===sel?'selected':''}>${p.codigo} ${esc(p.nombre)}</option>`).join('');

 // Saldo = débitos menos créditos
 function saldos(){
  const s={},de=c=>s[c]||(s[c]={cuenta:c,ant:D.anterior[c]||0,d:0,c:0});
  Object.keys(D.anterior).forEach(de);
  D.asientos.forEach(a=>a.lineas.forEach(l=>{const x=de(l.cuenta);x.d+=l.d;x.c+=l.c}));
  return Object.values(s).map(x=>({...x,fin:x.ant+x.d-x.c})).sort((a,b)=>a.cuenta.localeCompare(b.cuenta));
 }

 const vistas={
  diario(){
   const l=D.asientos.slice(-300);
   return `${D.asientos.length>300?'<p class="muted">Se muestran los 300 asientos más recientes. Acorta las fechas para ver los demás.</p>':''}
   ${tabla(['Fecha','Ref.','Cuenta','Débito','Crédito'],l.map(a=>`<tr><td>${dia(a.fecha)}</td><td>${a.ref}</td><td colspan="3"><b>${esc(a.descripcion)}</b>
    ${a.manual?`<button class="dng" data-w="del" data-id="${a.manual}">${armado===a.manual?'¿Seguro?':'Quitar'}</button>`:''}</td></tr>`
    +a.lineas.map(x=>fila(['','',`${x.cuenta} ${esc(nombre(x.cuenta))}`,x.d?money(x.d):'',x.c?money(x.c):''])).join('')))}`;
  },
  mayor(){
   const s=saldos();if(!s.some(x=>x.cuenta===cuenta))cuenta=s[0]?s[0].cuenta:'';
   let saldo=D.anterior[cuenta]||0;
   const filas=[fila(['','','Saldo anterior','','',money(saldo)])];
   D.asientos.forEach(a=>a.lineas.forEach(l=>{if(l.cuenta!==cuenta)return;saldo+=l.d-l.c;filas.push(fila([dia(a.fecha),a.ref,esc(a.descripcion),l.d?money(l.d):'',l.c?money(l.c):'',money(saldo)]))}));
   return `<label>Cuenta<select id="kcta">${s.map(x=>`<option value="${x.cuenta}" ${x.cuenta===cuenta?'selected':''}>${x.cuenta} ${esc(nombre(x.cuenta))}</option>`).join('')}</select></label>
   ${tabla(['Fecha','Ref.','Detalle','Débito','Crédito','Saldo'],cuenta?filas:[])}<p class="muted">Saldo positivo es débito; negativo es crédito.</p>`;
  },
  prueba(){
   const s=saldos(),t=k=>s.reduce((a,x)=>a+k(x),0);
   return tabla(['Cuenta','Saldo anterior','Débitos','Créditos','Saldo débito','Saldo crédito'],[
    ...s.map(x=>fila([`${x.cuenta} ${esc(nombre(x.cuenta))}`,money(x.ant),money(x.d),money(x.c),x.fin>0?money(x.fin):'',x.fin<0?money(-x.fin):''])),
    fila(['Totales',money(t(x=>x.ant)),money(t(x=>x.d)),money(t(x=>x.c)),money(t(x=>Math.max(0,x.fin))),money(t(x=>Math.max(0,-x.fin)))],true)]);
  },
  resultados(){
   const s=saldos();
   const grupo=(titulo,clases,signo)=>{const l=s.filter(x=>clases.includes(x.cuenta[0])&&(x.d||x.c)),total=l.reduce((a,x)=>a+signo*(x.d-x.c),0);
    return{total,html:fila([titulo,''],true)+l.map(x=>fila([`${x.cuenta} ${esc(nombre(x.cuenta))}`,money(signo*(x.d-x.c))])).join('')+fila(['Total '+titulo.toLowerCase(),money(total)],true)}};
   const i=grupo('Ingresos','4',-1),c=grupo('Costos','67',1),g=grupo('Gastos','5',1),neto=i.total-c.total-g.total;
   return `<p class="muted">Del ${dia(D.desde)} al ${dia(D.hasta)}</p>`+tabla(['Concepto','Valor'],[i.html,c.html,fila(['Utilidad bruta',money(i.total-c.total)],true),g.html,fila([neto<0?'Pérdida del periodo':'Utilidad del periodo',money(neto)],true)]);
  },
  balance(){
   const s=saldos().filter(x=>x.fin);
   const grupo=(titulo,clase,signo)=>{const l=s.filter(x=>x.cuenta[0]===clase),total=l.reduce((a,x)=>a+signo*x.fin,0);
    return{total,filas:[fila([titulo,''],true),...l.map(x=>fila([`${x.cuenta} ${esc(nombre(x.cuenta))}`,money(signo*x.fin)]))]}};
   const a=grupo('Activo','1',1),p=grupo('Pasivo','2',-1),pt=grupo('Patrimonio','3',-1);
   const res=-s.filter(x=>'4567'.includes(x.cuenta[0])).reduce((t,x)=>t+x.fin,0),patr=pt.total+res,dif=a.total-p.total-patr;
   const inv=D.inventario,desc=inv.libros-inv.kardex;
   return `<p class="muted">A ${dia(D.hasta)}</p>`+tabla(['Concepto','Valor'],[...a.filas,fila(['Total activo',money(a.total)],true),...p.filas,fila(['Total pasivo',money(p.total)],true),
    ...pt.filas,fila(['Resultados acumulados sin cerrar',money(res)]),fila(['Total patrimonio',money(patr)],true),fila(['Pasivo + patrimonio',money(p.total+patr)],true)])
   +`<p class="${dif?'neg':'pos'}">${dif?'No cuadra: diferencia de '+money(dif):'El balance cuadra: activo = pasivo + patrimonio.'}</p>
   ${Math.abs(desc)>100?`<p class="aviso">Revisar inventario: hoy los libros dicen ${money(inv.libros)} y el kardex ${money(inv.kardex)}.${desc<0?` Si la diferencia viene de productos que no tenían costo, registra un asiento: débito 1435 y crédito 3105 por ${money(-desc)}.`:''}</p>`:''}`;
  },
  asiento(){
   return `<div class="row campos"><label>Fecha<input type="date" id="kfec" value="${D.hoy}"></label><label>Descripción<input id="kdes" maxlength="200"></label></div>
   ${[0,1,2,3,4,5].map(i=>`<div class="row campos"><label>Cuenta<select id="kc${i}"><option value="">Sin usar</option>${opciones()}</select></label>
    <label>Débito<input type="number" min="0" id="kd${i}"></label><label>Crédito<input type="number" min="0" id="kh${i}"></label></div>`).join('')}
   <div class="row campos"><button class="pri" data-w="asiento">Guardar asiento</button></div>`;
  },
  puc(){
   return `<div class="row campos"><label>Código<input id="kcod" inputmode="numeric" maxlength="8"></label><label>Nombre<input id="knom" maxlength="80"></label><button class="pri" data-w="cuenta">Agregar cuenta</button></div>
   ${tabla(['Código','Nombre'],D.puc.map(p=>fila([p.codigo,esc(p.nombre)])))}`;
  }
 };

 function html(){
  if(!D)return '<p class="muted">Cargando…</p>';
  return `<div class="panel"><div class="row campos"><label>Desde<input type="date" data-kf="desde" value="${D.desde}"></label><label>Hasta<input type="date" data-kf="hasta" value="${D.hasta}"></label></div>
  <div class="row" style="margin-top:8px">${VISTAS.map(([k,l])=>`<button data-w="ver" data-v="${k}" class="${vista===k?'on':''}">${l}</button>`).join('')}</div></div>
  <div class="panel">${vistas[vista]()}</div>`;
 }
 const pedir=async()=>{D=await api('GET','/contabilidad?'+new URLSearchParams(F))};

 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-w]');if(!b)return;
  const a=b.dataset.w,id=+b.dataset.id;
  if(a==='ver'){vista=b.dataset.v;armado=null;redibujar();return}
  if(a==='del'&&armado!==id){armado=id;b.textContent='¿Seguro?';return}
  if(!['del','asiento','cuenta'].includes(a))return;
  b.disabled=true;
  try{
   if(a==='del')await api('DELETE','/contabilidad/asientos/'+id);
   if(a==='cuenta')await api('POST','/contabilidad/cuentas',{codigo:$('kcod').value,nombre:$('knom').value});
   if(a==='asiento')await api('POST','/contabilidad/asientos',{fecha:$('kfec').value,descripcion:$('kdes').value,
    lineas:[0,1,2,3,4,5].map(i=>({cuenta:$('kc'+i).value,d:$('kd'+i).value,c:$('kh'+i).value})).filter(l=>l.cuenta||l.d||l.c)});
   armado=null;await pedir();redibujar();toast('Guardado',true);
  }catch(x){b.disabled=false;toast(x.message)}
 });
 document.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='kcta'){cuenta=t.value;redibujar()}
  if(t.dataset.kf){F[t.dataset.kf]=t.value;try{await pedir();redibujar()}catch(x){toast(x.message)}}
 });
 return{html,abrir(fn){redibujar=fn;D=null;F={};armado=null;fn();return pedir()}};
})();
