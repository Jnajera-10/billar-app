// No se guarda nada de la app ni de la API (son datos privados y deben estar al día).
// Solo se muestra un aviso si se abre sin internet.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:32px"><h1>Sin conexión</h1><p>Conéctate a internet y vuelve a intentarlo.</p><a href="/">Reintentar</a>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
