/* Comunidade Graça e Vida · Graça Diária (/devocional/ e /devocional/AAAA-MM-DD/)
   Mostra o devocional do dia, gera o card do versículo para compartilhar e o momento de oração. */
(function () {
  "use strict";
  var C = window.CGV_CONFIG || {};
  var API = String(C.NEON_API_URL || "").replace(/\/$/, "");
  var $ = function (s) { return document.querySelector(s); };
  var DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  var atual = null;

  function partes(iso) { var p = iso.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function dataLonga(iso) { var d = partes(iso); return DIAS[d.getUTCDay()] + ", " + d.getUTCDate() + " de " + MESES[d.getUTCMonth()]; }
  function dataCurta(iso) { var d = partes(iso); return d.getUTCDate() + " de " + MESES[d.getUTCMonth()]; }
  // Texto com parágrafos (linha em branco separa) — sempre como texto, nunca HTML
  function paragrafos(el, texto) {
    el.textContent = "";
    String(texto || "").split(/\n{2,}/).forEach(function (t) {
      if (!t.trim()) return;
      var p = document.createElement("p");
      t.split("\n").forEach(function (linha, i) { if (i) p.appendChild(document.createElement("br")); p.appendChild(document.createTextNode(linha)); });
      el.appendChild(p);
    });
  }
  function mostrarBloco(sel, valor, alvo) {
    var bloco = $(sel); bloco.hidden = !valor;
    if (valor) paragrafos($(alvo), valor);
  }

  /* ---------- carregar ---------- */
  var m = location.pathname.match(/\/devocional\/(\d{4}-\d{2}-\d{2})\/?$/);
  var pedido = m ? m[1] : "";
  var estado = $("[data-gd-estado]");

  function carregar() {
    if (!API) { estado.textContent = "A Graça Diária ainda não está disponível."; return; }
    fetch(API + "/?acao=devocional" + (pedido ? "&data=" + pedido : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok) throw new Error("falha");
      var v = j.devocional;
      if (!v) {
        if (pedido) { estado.textContent = "Não encontramos Graça Diária nessa data. "; var a = document.createElement("a"); a.href = "/devocional/"; a.textContent = "Ver a mais recente"; estado.appendChild(a); }
        else estado.textContent = "A primeira Graça Diária chega em breve. Volte na segunda-feira! ☀️";
        return;
      }
      atual = v;
      estado.hidden = true;
      $("[data-gd]").hidden = false;
      $("[data-gd-dia]").textContent = dataLonga(v.data);
      $("[data-gd-titulo]").textContent = v.titulo;
      $("[data-gd-versiculo]").textContent = "“" + v.versiculo + "”";
      $("[data-gd-ref]").textContent = v.versiculo_ref + " (ARC)";
      paragrafos($("[data-gd-reflexao]"), v.reflexao);
      mostrarBloco("[data-gd-bloco-oracao]", v.oracao, "[data-gd-oracao]");
      mostrarBloco("[data-gd-bloco-pergunta]", v.pergunta, "[data-gd-pergunta]");
      mostrarBloco("[data-gd-bloco-desafio]", v.desafio, "[data-gd-desafio]");
      // Aviso: fim de semana, ou link de um dia que não teve Graça Diária
      var aviso = $("[data-gd-aviso]");
      var dow = partes(j.hoje).getUTCDay();
      if (pedido && pedido > j.hoje) { aviso.textContent = "A Graça Diária de " + dataCurta(pedido) + " ainda não chegou. Esta é a mais recente."; aviso.hidden = false; }
      else if (pedido && pedido !== v.data) { aviso.textContent = "Não teve Graça Diária em " + dataCurta(pedido) + ". Esta é a mais recente antes dessa data."; aviso.hidden = false; }
      else if (!pedido && v.data !== j.hoje && (dow === 0 || dow === 6)) { aviso.textContent = "Bom fim de semana! A próxima Graça Diária chega na segunda-feira. Enquanto isso, releia a de sexta. ☀️"; aviso.hidden = false; }
      document.title = v.titulo + " · Graça Diária · Comunidade Graça e Vida";
      // Dias anteriores
      var lista = (j.recentes || []).filter(function (x) { return x.data !== v.data; }).slice(0, 7);
      var ul = $("[data-gd-lista]"); ul.textContent = "";
      lista.forEach(function (x) {
        var li = document.createElement("li"), a = document.createElement("a");
        a.href = "/devocional/" + x.data + "/";
        var dia = document.createElement("span"); dia.className = "gd-ant-dia"; var dl = dataLonga(x.data); dia.textContent = dl.charAt(0).toUpperCase() + dl.slice(1);
        var t = document.createElement("span"); t.className = "gd-ant-titulo"; t.textContent = x.titulo;
        a.appendChild(dia); a.appendChild(t); li.appendChild(a); ul.appendChild(li);
      });
      $("[data-gd-anteriores]").hidden = lista.length === 0;
    }).catch(function () {
      estado.textContent = "Não conseguimos carregar a Graça Diária agora. Confira sua internet e tente de novo.";
    });
  }

  /* ---------- card do versículo para compartilhar ---------- */
  function quebrar(ctx, texto, largura) {
    var palavras = texto.split(/\s+/), linhas = [], linha = "";
    palavras.forEach(function (p) {
      var teste = linha ? linha + " " + p : p;
      if (ctx.measureText(teste).width > largura && linha) { linhas.push(linha); linha = p; } else linha = teste;
    });
    if (linha) linhas.push(linha);
    return linhas;
  }
  function carregarImagem(src) {
    return new Promise(function (ok, erro) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = erro; i.src = src; });
  }
  function gerarCard(formato) {
    var W = 1080, H = formato === "story" ? 1920 : 1080;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var ctx = cv.getContext("2d");
    var fontes = document.fonts ? Promise.all([
      document.fonts.load('italic 600 64px "Cormorant Garamond"'), document.fonts.load('700 30px "Montserrat"'), document.fonts.load('600 30px "Montserrat"')
    ]) : Promise.resolve();
    return Promise.all([fontes, carregarImagem("/img/logo.png").catch(function () { return null; })]).then(function (r) {
      var logo = r[1];
      var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#17120D"); g.addColorStop(1, "#0B0907");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(225,198,106,.55)"; ctx.lineWidth = 3; ctx.strokeRect(48, 48, W - 96, H - 96);
      ctx.textAlign = "center";
      var topo = formato === "story" ? 230 : 130;
      if (logo) { var lw = formato === "story" ? 230 : 170, lh = lw * logo.height / logo.width; ctx.drawImage(logo, (W - lw) / 2, topo - 40, lw, lh); topo += lh + 30; }
      ctx.fillStyle = "#E1C66A"; ctx.font = '700 30px "Montserrat", sans-serif';
      ctx.fillText("GRAÇA DIÁRIA  ·  " + dataCurta(atual.data).toUpperCase(), W / 2, topo + 20);
      // Versículo: diminui a fonte até caber
      var area = formato === "story" ? 1000 : 520, tam = formato === "story" ? 92 : 60, linhas, alt;
      do {
        ctx.font = 'italic 600 ' + tam + 'px "Cormorant Garamond", Georgia, serif';
        linhas = quebrar(ctx, "“" + atual.versiculo + "”", W - 220);
        alt = linhas.length * tam * 1.28; tam -= 4;
      } while (alt > area && tam > 34);
      tam += 4;
      var y = (formato === "story" ? H / 2 - 40 : H / 2 + 40) - alt / 2 + tam;
      ctx.fillStyle = "#FFFFFF";
      linhas.forEach(function (l) { ctx.fillText(l, W / 2, y); y += tam * 1.28; });
      ctx.fillStyle = "#E1C66A"; ctx.font = '600 34px "Montserrat", sans-serif';
      ctx.fillText(atual.versiculo_ref + " (ARC)", W / 2, y + 30);
      ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.font = '600 28px "Montserrat", sans-serif';
      ctx.fillText("gracaevida.com/devocional", W / 2, H - (formato === "story" ? 150 : 100));
      return new Promise(function (ok) { cv.toBlob(ok, "image/png"); });
    });
  }
  function compartilhar(formato) {
    var msg = $("[data-gd-card-msg]");
    msg.hidden = false; msg.textContent = "Gerando a imagem…";
    gerarCard(formato).then(function (blob) {
      var nome = "graca-diaria-" + atual.data + "-" + formato + ".png";
      var arq = new File([blob], nome, { type: "image/png" });
      var texto = "Graça Diária de hoje: " + atual.titulo + " — " + location.origin + "/devocional/" + atual.data + "/";
      if (navigator.canShare && navigator.canShare({ files: [arq] })) {
        msg.hidden = true;
        return navigator.share({ files: [arq], text: texto, title: "Graça Diária" }).catch(function () {});
      }
      // Sem compartilhamento de arquivos (ex.: computador): baixa a imagem
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
      msg.textContent = "Imagem baixada. É só enviar no WhatsApp ou no Instagram.";
    }).catch(function () { msg.textContent = "Não conseguimos gerar a imagem agora. Tente de novo."; });
  }
  $("[data-gd-compartilhar]").addEventListener("click", function () {
    var box = $("[data-gd-card-opcoes]"); box.hidden = !box.hidden;
  });
  document.querySelectorAll("[data-gd-formato]").forEach(function (b) {
    b.addEventListener("click", function () { if (atual) compartilhar(b.getAttribute("data-gd-formato")); });
  });

  /* ---------- momento de oração (2 minutos) ---------- */
  var TOTAL = 120, resta = TOTAL, relogio = null;
  var mostrador = $("[data-gd-relogio]"), botao = $("[data-gd-timer-iniciar]");
  function pintar() { mostrador.textContent = Math.floor(resta / 60) + ":" + ("0" + (resta % 60)).slice(-2); }
  function parar() { clearInterval(relogio); relogio = null; }
  $("[data-gd-orar]").addEventListener("click", function () {
    var t = $("[data-gd-timer]"); t.hidden = false; t.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  botao.addEventListener("click", function () {
    if (relogio) { parar(); botao.textContent = "Continuar"; return; }
    if (resta <= 0) { resta = TOTAL; $("[data-gd-amem]").hidden = true; }
    botao.textContent = "Pausar";
    relogio = setInterval(function () {
      resta--; pintar();
      if (resta <= 0) { parar(); botao.textContent = "Orar de novo"; $("[data-gd-amem]").hidden = false; if (navigator.vibrate) navigator.vibrate(200); }
    }, 1000);
  });
  $("[data-gd-timer-zerar]").addEventListener("click", function () {
    parar(); resta = TOTAL; pintar(); botao.textContent = "Começar"; $("[data-gd-amem]").hidden = true;
  });

  carregar();
})();
