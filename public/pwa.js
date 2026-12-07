// Instalar en el celular: botón en Android/Chrome e instrucciones en iPhone.
(()=>{
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
 const instalada=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
 const ios=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const boton=document.getElementById('instalar'),ayuda=document.getElementById('ayuda-ios');
 if(instalada||!boton)return;
 let aviso=null;
 addEventListener('beforeinstallprompt',e=>{e.preventDefault();aviso=e;boton.hidden=false});
 if(ios){boton.textContent='Poner en inicio';boton.hidden=false}
 boton.addEventListener('click',async()=>{
  if(aviso){aviso.prompt();await aviso.userChoice;aviso=null;boton.hidden=true}
  else ayuda.hidden=!ayuda.hidden;
 });
 addEventListener('appinstalled',()=>{boton.hidden=true});
})();
