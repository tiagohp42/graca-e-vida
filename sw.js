/* Comunidade Graça e Vida · service worker do app.
   Etapa 1: só torna o site instalável (o navegador busca tudo na internet, como antes).
   A etapa 2 (funcionar sem internet) entra aqui depois. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
