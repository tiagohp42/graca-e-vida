/* Comunidade Graça e Vida · página da campanha Projeto de Vida 2027 (/projeto-de-vida/) */
(function () {
  "use strict";
  var C = window.CGV_CONFIG || {};
  var API = String(C.NEON_API_URL || "").replace(/\/$/, "");
  var $ = function (s) { return document.querySelector(s); };

  // Data de hoje em Brasília (AAAA-MM-DD), independente do fuso do celular
  function hojeSP() {
    var p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    var v = {}; p.forEach(function (x) { v[x.type] = x.value; });
    return v.year + "-" + v.month + "-" + v.day;
  }
  function diasEntre(a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); }
  var hoje = hojeSP();

  /* Arte da campanha: aparece quando o arquivo existir */
  var arte = $("[data-pv-arte]");
  arte.onload = function () { arte.hidden = false; document.querySelector(".pv-topo").classList.add("com-arte"); };
  arte.src = "/img/campanha/projeto-de-vida-2027.jpg";

  /* Calendário: destaca o domingo de hoje ou o próximo */
  var itens = Array.prototype.slice.call(document.querySelectorAll("[data-pv-data]"));
  var destaque = null;
  itens.forEach(function (li) {
    var d = li.getAttribute("data-pv-data");
    if (d < hoje) li.classList.add("passou");
    if (!destaque && d >= hoje) destaque = li;
  });
  if (destaque) {
    destaque.classList.add("atual");
    var selo = document.createElement("span"); selo.className = "pv-selo";
    selo.textContent = destaque.getAttribute("data-pv-data") === hoje ? "Hoje" : "Próximo";
    destaque.querySelector("div").appendChild(selo);
  }

  /* Contagem regressiva para o culto da Virada (31/12) */
  var falta = diasEntre(hoje, "2026-12-31");
  if (falta >= 0) {
    $("[data-pv-dias]").textContent = falta === 0 ? "Hoje" : String(falta);
    $("[data-pv-texto]").textContent = falta === 0 ? "é o Culto da Virada, às 22h! 🙌" : (falta === 1 ? "dia" : "dias") + " para o Culto da Virada (31/12, às 22h)";
    $("[data-pv-contagem]").hidden = false;
  }

  /* Devocionais da campanha (só os já publicados) */
  var lista = $("[data-pv-devs]");
  var DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  function vazio(t) { lista.textContent = ""; var li = document.createElement("li"); li.className = "pv-vazio"; li.textContent = t; lista.appendChild(li); }
  if (!API) vazio("Os devocionais da campanha começam em 30/11.");
  else fetch(API + "/?acao=devocionais&de=2026-11-30&ate=2026-12-31").then(function (r) { return r.json(); }).then(function (j) {
    var devs = (j && j.devocionais) || [];
    if (!devs.length) return vazio("Os devocionais da campanha começam na segunda, 30/11, às 6h.");
    lista.textContent = "";
    devs.forEach(function (d) {
      var p = d.data.split("-"), dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "/devocional/" + d.data + "/";
      var quando = document.createElement("span"); quando.className = "pv-dev-dia"; quando.textContent = DIAS[dt.getUTCDay()] + ", " + p[2] + "/" + p[1];
      var t = document.createElement("b"); t.textContent = d.titulo;
      var ref = document.createElement("small"); ref.textContent = d.versiculo_ref;
      a.appendChild(quando); a.appendChild(t); a.appendChild(ref); li.appendChild(a); lista.appendChild(li);
    });
  }).catch(function () { vazio("Não conseguimos carregar os devocionais agora."); });

  /* Compartilhar no WhatsApp */
  var msg = "*Projeto de Vida 2027* 🙌\n“Deus chama à existência as coisas que não existem.” (Romanos 4:17)\n\n" +
    "Escreva seus projetos para 2027 e traga a folha todo domingo de dezembro, às 19h, na Comunidade Graça e Vida.\n\n" +
    location.origin + "/projeto-de-vida/";
  $("[data-pv-whats]").href = "https://wa.me/?text=" + encodeURIComponent(msg);
})();
