/* Comunidade Graça e Vida · service worker do app.
   Etapa 2: funciona sem internet.
   - Páginas, CSS e JS: busca na internet primeiro (sempre a versão nova); sem sinal, usa a última cópia guardada.
   - Imagens: usa a cópia guardada (mudam pouco) e atualiza por trás.
   - Dados públicos da API (Graça Diária, agenda, mural): internet primeiro; sem sinal, a última resposta guardada.
   - Nunca guarda: painel da equipe, login, envios de formulário e qualquer pedido com login (Authorization). */
var VERSAO = "cgv-v5";
var PAGINAS = VERSAO + "-paginas", IMAGENS = VERSAO + "-imagens", DADOS = VERSAO + "-dados";
var API = "https://br-wild-tooth-bdylubb6-api.compute.c-8.us-east-2.aws.neon.tech";
var ACOES_PUBLICAS = ["devocional", "eventos", "mural", "escala"];

// O essencial para abrir o app sem internet já na primeira vez
var ESSENCIAL = [
  "/", "/devocional/", "/eventos/", "/oracao/", "/contribua/", "/primeira-vez/", "/offline.html",
  "/css/site.css", "/js/config.js", "/js/site.js", "/js/graca-diaria.js",
  "/img/logo.png", "/img/app/icone-192.png", "/manifest.webmanifest"
];

self.addEventListener("install", function (e) {
  var guardar = caches.open(PAGINAS).then(function (c) {
    // Um arquivo que falhe não pode impedir a instalação
    return Promise.all(ESSENCIAL.map(function (u) { return c.add(new Request(u, { cache: "reload" })).catch(function () {}); }));
  });
  // Em internet fraca não espera tudo baixar: em até 8 s o app fica pronto (para ativar as notificações, por exemplo);
  // o que faltar é guardado depois, conforme as páginas forem abertas
  var prazo = new Promise(function (ok) { setTimeout(ok, 8000); });
  e.waitUntil(Promise.race([guardar, prazo]).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (nomes) {
    return Promise.all(nomes.filter(function (n) { return n.indexOf("cgv-") === 0 && n.indexOf(VERSAO + "-") !== 0; })
      .map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

// Busca com tempo limite: em sinal muito fraco, cai para a cópia guardada
function buscar(req, ms) {
  return new Promise(function (ok, erro) {
    var t = setTimeout(function () { erro(new Error("demorou")); }, ms);
    fetch(req).then(function (r) { clearTimeout(t); ok(r); }, function (e) { clearTimeout(t); erro(e); });
  });
}

function internetPrimeiro(req, cache, chave, ms, reserva) {
  return buscar(req, ms).then(function (r) {
    if (r && r.ok) { var copia = r.clone(); caches.open(cache).then(function (c) { c.put(chave, copia); }); }
    return r;
  }).catch(function () {
    return caches.open(cache).then(function (c) { return c.match(chave, { ignoreSearch: false }); }).then(function (r) {
      if (r) return r;
      if (reserva) return caches.match(reserva);
      return Response.error();
    });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET" || req.headers.get("Authorization")) return;
  var url = new URL(req.url);

  // Dados públicos da API (o site acrescenta &t=... para não usar cache do navegador: a chave ignora isso)
  if (url.origin === API) {
    var acao = url.searchParams.get("acao");
    if (url.pathname !== "/" || ACOES_PUBLICAS.indexOf(acao) < 0) return;
    url.searchParams.delete("t");
    e.respondWith(internetPrimeiro(req, DADOS, url.toString(), 8000));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Painel da equipe, login e área antiga: sempre direto na internet
  if (/^\/(equipe|gestao|admin|api)(\/|$)/.test(url.pathname)) return;

  if (req.mode === "navigate") {
    // Páginas: a chave ignora parâmetros como ?origem=app
    var pagina = url.origin + url.pathname;
    e.respondWith(internetPrimeiro(req, PAGINAS, pagina, 6000, "/offline.html"));
    return;
  }
  if (/^\/img\//.test(url.pathname)) {
    e.respondWith(caches.open(IMAGENS).then(function (c) {
      return c.match(req).then(function (guardada) {
        var nova = fetch(req).then(function (r) { if (r && r.ok) c.put(req, r.clone()); return r; }).catch(function () { return guardada; });
        return guardada || nova;
      });
    }));
    return;
  }
  if (/\.(css|js|webmanifest)$/.test(url.pathname)) {
    e.respondWith(internetPrimeiro(req, PAGINAS, url.origin + url.pathname, 6000));
  }
});

/* ---------- Notificações (Web Push) ---------- */
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Comunidade Graça e Vida", {
    body: d.body || "",
    icon: "/img/app/icone-192.png",
    badge: "/img/app/icone-192.png",
    tag: d.tag || "cgv",
    renotify: true,
    data: { url: d.url || "/" }
  }));
});

// Ao tocar na notificação: abre (ou traz para frente) a página certa
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var destino = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (janelas) {
    for (var i = 0; i < janelas.length; i++) {
      if (janelas[i].url.indexOf(self.location.origin) === 0 && "focus" in janelas[i]) {
        return janelas[i].navigate(destino).then(function (j) { return (j || janelas[i]).focus(); });
      }
    }
    return self.clients.openWindow(destino);
  }));
});
