/* Comunidade Graça e Vida · Graça Diária (/devocional/ e /devocional/AAAA-MM-DD/)
   Mostra o devocional do dia, gera o card do versículo para compartilhar e o momento de oração. */
(function () {
  "use strict";
  var C = window.CGV_CONFIG || {};
  var API = String(C.NEON_API_URL || "").replace(/\/$/, "");
  var $ = function (s) { return document.querySelector(s); };
  // A partir deste dia a Graça Diária sai todos os dias, inclusive sábado e domingo
  var INICIO_DIARIO = "2026-12-27";
  var DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  var atual = null;

  function partes(iso) { var p = iso.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function dataLonga(iso) { var d = partes(iso); return DIAS[d.getUTCDay()] + ", " + d.getUTCDate() + " de " + MESES[d.getUTCMonth()]; }
  function dataCurta(iso) { var d = partes(iso); return d.getUTCDate() + " de " + MESES[d.getUTCMonth()]; }
  // Referência do versículo; a versão da Bíblia só aparece quando foi preenchida
  function comVersao(v) { return v.versiculo_ref + (v.versao ? " (" + v.versao + ")" : ""); }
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
      $("[data-gd-ref]").textContent = comVersao(v);
      pintarReflexao();
      mostrarBloco("[data-gd-bloco-oracao]", v.oracao, "[data-gd-oracao]");
      mostrarBloco("[data-gd-bloco-pergunta]", v.pergunta, "[data-gd-pergunta]");
      mostrarBloco("[data-gd-bloco-desafio]", v.desafio, "[data-gd-desafio]");
      // Aviso: link de um dia que não teve Graça Diária, ou fim de semana (só até 26/12/2026; depois sai todo dia)
      var aviso = $("[data-gd-aviso]");
      var dow = partes(j.hoje).getUTCDay();
      if (pedido && pedido > j.hoje) { aviso.textContent = "A Graça Diária de " + dataCurta(pedido) + " ainda não chegou. Esta é a mais recente."; aviso.hidden = false; }
      else if (pedido && pedido !== v.data) { aviso.textContent = "Não teve Graça Diária em " + dataCurta(pedido) + ". Esta é a mais recente antes dessa data."; aviso.hidden = false; }
      else if (!pedido && v.data !== j.hoje && j.hoje < INICIO_DIARIO && (dow === 0 || dow === 6)) { aviso.textContent = "Bom fim de semana! A próxima Graça Diária chega na segunda-feira. Enquanto isso, releia a de sexta. ☀️"; aviso.hidden = false; }
      document.title = v.titulo + " · Graça Diária · Comunidade Graça e Vida";
      montarExercicios(v, j);
      // Tema e autor
      var meta = $("[data-gd-meta]"), partesMeta = [];
      if (v.tema) partesMeta.push("Tema da semana: " + v.tema);
      if (v.autor) partesMeta.push("Por " + v.autor);
      meta.textContent = partesMeta.join(" · "); meta.hidden = !partesMeta.length;
      // WhatsApp: título, versículo e link
      var link = location.origin + "/devocional/" + v.data + "/";
      var texto = "☀️ *Graça Diária · " + dataCurta(v.data) + "*\n*" + v.titulo + "*\n\n“" + v.versiculo + "” (" + v.versiculo_ref + ")\n\nLeia a reflexão completa: " + link;
      $("[data-gd-whats]").href = "https://wa.me/?text=" + encodeURIComponent(texto);
      // Dias anteriores, com filtro por tema
      anteriores = (j.recentes || []).filter(function (x) { return x.data !== v.data; });
      montarFiltros();
      pintarAnteriores();
    }).catch(function () {
      estado.textContent = "Não conseguimos carregar a Graça Diária agora. Confira sua internet e tente de novo.";
    });
  }

  /* ---------- arquivo dos dias anteriores (filtro por tema) ---------- */
  var anteriores = [], filtroTema = "", mostrar = 7;
  function montarFiltros() {
    var temas = [];
    anteriores.forEach(function (x) { if (x.tema && temas.indexOf(x.tema) < 0) temas.push(x.tema); });
    var box = $("[data-gd-filtros]"); box.textContent = "";
    box.hidden = temas.length < 2;
    ["Todos"].concat(temas).forEach(function (t) {
      var b = document.createElement("button"); b.type = "button"; b.className = "gd-filtro"; b.textContent = t;
      b.setAttribute("aria-pressed", String((t === "Todos" ? "" : t) === filtroTema));
      b.addEventListener("click", function () { filtroTema = t === "Todos" ? "" : t; mostrar = 7; montarFiltros(); pintarAnteriores(); });
      box.appendChild(b);
    });
  }
  function pintarAnteriores() {
    var lista = anteriores.filter(function (x) { return !filtroTema || x.tema === filtroTema; });
    var ul = $("[data-gd-lista]"); ul.textContent = "";
    lista.slice(0, mostrar).forEach(function (x) {
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = "/devocional/" + x.data + "/";
      var dia = document.createElement("span"); dia.className = "gd-ant-dia"; var dl = dataLonga(x.data); dia.textContent = dl.charAt(0).toUpperCase() + dl.slice(1) + (x.tema ? " · " + x.tema : "");
      var t = document.createElement("span"); t.className = "gd-ant-titulo"; t.textContent = x.titulo;
      a.appendChild(dia); a.appendChild(t); li.appendChild(a); ul.appendChild(li);
    });
    $("[data-gd-mais]").hidden = lista.length <= mostrar;
    $("[data-gd-anteriores]").hidden = anteriores.length === 0;
  }
  $("[data-gd-mais]").addEventListener("click", function () { mostrar += 14; pintarAnteriores(); });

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
      ctx.fillText(comVersao(atual), W / 2, y + 30);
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

  /* ---------- guardado só neste celular (nada vai para o servidor) ---------- */
  var CHAVE = "cgv-graca-diaria";
  var memoria = (function () {
    try { var m = JSON.parse(localStorage.getItem(CHAVE) || "null"); if (m && m.dias) return m; } catch (e) { /* sem armazenamento */ }
    return { dias: {} };
  })();
  function doDia(d) { return memoria.dias[d] || (memoria.dias[d] = {}); }
  function guardar() { try { localStorage.setItem(CHAVE, JSON.stringify(memoria)); } catch (e) { /* modo anônimo etc. */ } }
  var toastTimer = null;
  function avisar(t) {
    var el = $("[data-gd-toast]"); el.textContent = t; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.hidden = true; }, 3800);
  }

  /* ---------- Marque o trecho (grifos na reflexão) ---------- */
  var reflexao = $("[data-gd-reflexao]");
  var botaoGrifar = $("[data-gd-grifar]");
  var selecao = null, selTimer = null;
  function paragrafosDaReflexao() {
    return String(atual.reflexao || "").replace(/\r\n?/g, "\n").split(/\n{2,}/).filter(function (t) { return t.trim(); });
  }
  function juntar(faixas) {
    var out = [];
    faixas.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).forEach(function (f) {
      var u = out[out.length - 1];
      if (u && u[0] === f[0] && f[1] <= u[2]) u[2] = Math.max(u[2], f[2]); else out.push(f.slice());
    });
    return out;
  }
  function addTexto(pai, s) {
    s.split("\n").forEach(function (linha, i) { if (i) pai.appendChild(document.createElement("br")); if (linha) pai.appendChild(document.createTextNode(linha)); });
  }
  function pintarReflexao() {
    var grifos = juntar(doDia(atual.data).grifos || []);
    reflexao.textContent = "";
    paragrafosDaReflexao().forEach(function (t, i) {
      var p = document.createElement("p"), pos = 0;
      grifos.filter(function (g) { return g[0] === i; }).forEach(function (g) {
        var s = Math.min(g[1], t.length), e = Math.min(g[2], t.length);
        if (e <= s) return;
        if (s > pos) addTexto(p, t.slice(pos, s));
        var m = document.createElement("mark"); m.setAttribute("data-p", i); m.setAttribute("data-s", s); m.setAttribute("data-e", e);
        m.title = "Toque para tirar a marcação";
        addTexto(m, t.slice(s, e)); p.appendChild(m); pos = e;
      });
      if (pos < t.length) addTexto(p, t.slice(pos));
      reflexao.appendChild(p);
    });
  }
  function paragrafoDe(n) {
    while (n && n !== reflexao) { if (n.parentNode === reflexao) return n; n = n.parentNode; }
    return null;
  }
  // Posição no texto do parágrafo (cada quebra de linha conta 1, como no texto original)
  function posicao(p, node, off) {
    var r = document.createRange(); r.setStart(p, 0); r.setEnd(node, off);
    var f = r.cloneContents(); return f.textContent.length + f.querySelectorAll("br").length;
  }
  function tamanho(p) { return p.textContent.length + p.querySelectorAll("br").length; }
  function verSelecao() {
    var s = window.getSelection(); selecao = null;
    if (!atual || !s || s.isCollapsed || !s.rangeCount) { botaoGrifar.hidden = true; return; }
    var r = s.getRangeAt(0);
    var p1 = paragrafoDe(r.startContainer), p2 = paragrafoDe(r.endContainer);
    if (!p1 || !p2) { botaoGrifar.hidden = true; return; }
    var ps = Array.prototype.slice.call(reflexao.children), i1 = ps.indexOf(p1), i2 = ps.indexOf(p2), faixas = [];
    for (var i = i1; i <= i2; i++) {
      var ini = i === i1 ? posicao(ps[i], r.startContainer, r.startOffset) : 0;
      var fim = i === i2 ? posicao(ps[i], r.endContainer, r.endOffset) : tamanho(ps[i]);
      if (fim > ini) faixas.push([i, ini, fim]);
    }
    if (!faixas.length) { botaoGrifar.hidden = true; return; }
    selecao = faixas;
    var ret = r.getBoundingClientRect(), largura = document.documentElement.clientWidth;
    botaoGrifar.style.top = (window.scrollY + ret.bottom + 12) + "px";
    botaoGrifar.style.left = Math.max(16, Math.min(window.scrollX + ret.left + ret.width / 2 - 60, window.scrollX + largura - 150)) + "px";
    botaoGrifar.hidden = false;
  }
  document.addEventListener("selectionchange", function () { clearTimeout(selTimer); selTimer = setTimeout(verSelecao, 250); });
  botaoGrifar.addEventListener("pointerdown", function (e) { e.preventDefault(); }); // não perde a seleção ao tocar
  botaoGrifar.addEventListener("mousedown", function (e) { e.preventDefault(); });
  botaoGrifar.addEventListener("click", function () {
    if (!selecao || !atual) return;
    var d = doDia(atual.data);
    d.grifos = juntar((d.grifos || []).concat(selecao));
    guardar(); selecao = null; botaoGrifar.hidden = true;
    try { window.getSelection().removeAllRanges(); } catch (e) { /* ok */ }
    pintarReflexao(); avisar("Trecho marcado 🖍️"); atualizarConquistas(true);
  });
  reflexao.addEventListener("click", function (e) {
    var m = e.target.closest ? e.target.closest("mark") : null;
    if (!m || !atual) return;
    var s = window.getSelection(); if (s && !s.isCollapsed) return;
    if (!confirm("Tirar esta marcação?")) return;
    var p = +m.getAttribute("data-p"), ini = +m.getAttribute("data-s"), fim = +m.getAttribute("data-e"), d = doDia(atual.data);
    d.grifos = (d.grifos || []).filter(function (g) { return !(g[0] === p && g[1] < fim && g[2] > ini); });
    guardar(); pintarReflexao();
  });

  /* ---------- Exercícios do dia ---------- */
  function montarExercicios(v, j) {
    var d = doDia(v.data);
    // Leituras para marcar
    var leituras = String(v.leituras || "").split(";").map(function (x) { return x.trim(); }).filter(Boolean);
    $("[data-gd-bloco-leituras]").hidden = !leituras.length;
    var ul = $("[data-gd-leituras]"); ul.textContent = "";
    leituras.forEach(function (l, i) {
      var li = document.createElement("li"), lb = document.createElement("label"), cb = document.createElement("input");
      lb.className = "gd-check"; cb.type = "checkbox"; cb.checked = (d.leituras || []).indexOf(i) >= 0;
      cb.addEventListener("change", function () {
        var lista = (d.leituras || []).filter(function (x) { return x !== i; });
        if (cb.checked) lista.push(i);
        d.leituras = lista; guardar();
      });
      lb.appendChild(cb); lb.appendChild(document.createTextNode(" " + l)); li.appendChild(lb); ul.appendChild(li);
    });
    // Desafio cumprido
    var cbDes = $("[data-gd-desafio-feito]"); cbDes.checked = !!d.desafio;
    cbDes.onchange = function () { d.desafio = cbDes.checked; guardar(); if (cbDes.checked) avisar("Desafio cumprido! 🎯"); };
    // Graça Quiz
    var temQuiz = !!(v.quiz_pergunta && v.quiz_correta);
    $("[data-gd-bloco-quiz]").hidden = !temQuiz;
    if (temQuiz) montarQuiz(v, d);
    // Lista de gratidão
    var campos = document.querySelectorAll("[data-gd-gratidao]");
    campos.forEach(function (inp, i) {
      inp.value = (d.gratidao || [])[i] || "";
      inp.oninput = function () {
        var g = (d.gratidao || ["", "", ""]).slice(); g[i] = inp.value; d.gratidao = g; guardar();
      };
      inp.onchange = function () { atualizarConquistas(true); };
    });
    // Concluir
    var hoje = v.data === j.hoje;
    var botao = $("[data-gd-concluir]");
    function pintarBotao() {
      botao.classList.toggle("feito", !!d.feito);
      botao.textContent = d.feito ? "✅ Concluída! (toque para desmarcar)" : "✅ Concluí a Graça Diária " + (hoje ? "de hoje" : "deste dia");
      var msg = $("[data-gd-concluido]");
      msg.hidden = !d.feito;
      msg.textContent = d.feito ? "Que bom que você separou esse tempo com Deus. Até a próxima! 🙏" : "";
    }
    botao.onclick = function () { d.feito = !d.feito; guardar(); pintarBotao(); atualizarConquistas(true); };
    pintarBotao();
    publicados = (j.recentes || []).map(function (x) { return x.data; });
    if (publicados.indexOf(v.data) < 0 && v.data <= j.hoje) publicados.push(v.data);
    publicados.sort().reverse();
    $("[data-gd-conquistas]").hidden = false;
    atualizarConquistas(false);
  }

  function montarQuiz(v, d) {
    $("[data-gd-quiz-pergunta]").textContent = v.quiz_pergunta;
    var box = $("[data-gd-quiz-opcoes]"), res = $("[data-gd-quiz-res]");
    box.textContent = ""; res.hidden = true;
    var botoes = {};
    function mostrar(escolha) {
      Object.keys(botoes).forEach(function (k) {
        var b = botoes[k]; b.disabled = true;
        if (k === v.quiz_correta) b.classList.add("certa");
        else if (k === escolha) b.classList.add("errada");
      });
      var acertou = escolha === v.quiz_correta;
      res.textContent = (acertou ? "Acertou! 🎉 " : "Quase! A resposta certa é a " + v.quiz_correta.toUpperCase() + ". ") + (v.quiz_explicacao || "");
      res.hidden = false;
    }
    ["a", "b", "c"].forEach(function (k) {
      var txt = v["quiz_opcao_" + k]; if (!txt) return;
      var b = document.createElement("button"), letra = document.createElement("b");
      b.type = "button"; b.className = "gd-quiz-op"; letra.textContent = k.toUpperCase();
      b.appendChild(letra); b.appendChild(document.createTextNode(txt));
      b.addEventListener("click", function () {
        if (d.quiz) return;
        d.quiz = k; d.quizCerto = k === v.quiz_correta; guardar(); mostrar(k); atualizarConquistas(true);
      });
      botoes[k] = b; box.appendChild(b);
    });
    if (d.quiz) mostrar(d.quiz);
  }

  /* ---------- Conquistas ---------- */
  var publicados = [];
  var CONQUISTAS = [
    { id: "primeiro", ico: "🌱", nome: "Semente plantada", txt: "Concluiu a primeira Graça Diária", ok: function (e) { return e.feitos >= 1; } },
    { id: "tres", ico: "🔥", nome: "Raiz firme", txt: "3 dias seguidos", ok: function (e) { return e.seq >= 3; } },
    { id: "semana", ico: "📅", nome: "Fiel na semana", txt: "5 dias seguidos", ok: function (e) { return e.seq >= 5; } },
    { id: "duas", ico: "🏅", nome: "Constante", txt: "10 dias seguidos", ok: function (e) { return e.seq >= 10; } },
    { id: "mes", ico: "🌳", nome: "Árvore frutífera", txt: "20 dias seguidos", ok: function (e) { return e.seq >= 20; } },
    { id: "quiz", ico: "🧠", nome: "Conhece a Palavra", txt: "Acertou 5 Graça Quiz", ok: function (e) { return e.quiz >= 5; } },
    { id: "grato", ico: "🙌", nome: "Coração grato", txt: "“Hoje eu agradeço” em 5 dias", ok: function (e) { return e.grato >= 5; } },
    { id: "grifo", ico: "🖍️", nome: "Olhos na Palavra", txt: "Marcou trechos da Palavra em 3 dias", ok: function (e) { return e.grifos >= 3; } }
  ];
  function estatisticas() {
    var dias = memoria.dias, e = { feitos: 0, seq: 0, quiz: 0, grato: 0, grifos: 0 };
    Object.keys(dias).forEach(function (k) {
      var x = dias[k];
      if (x.feito) e.feitos++;
      if (x.quizCerto) e.quiz++;
      if ((x.gratidao || []).some(function (g) { return g && g.trim(); })) e.grato++;
      if ((x.grifos || []).length) e.grifos++;
    });
    // Sequência: dias com Graça Diária publicada, seguidos (dia sem devocional publicado não quebra).
    // Desde 27/12/2026 todos os dias contam. Antes, só segunda a sexta: a postagem extra de sábado
    // ou domingo era bônus e não conta nem quebra a sequência.
    // O mais recente pode estar pendente: ainda dá tempo de concluir.
    var uteis = publicados.filter(function (d) { var w = partes(d).getUTCDay(); return d >= INICIO_DIARIO || (w !== 0 && w !== 6); });
    for (var i = 0; i < uteis.length; i++) {
      if ((dias[uteis[i]] || {}).feito) e.seq++;
      else if (i === 0) continue;
      else break;
    }
    return e;
  }
  function atualizarConquistas(avisarNovas) {
    var e = estatisticas();
    var ganhas = memoria.ganhas || [];
    var ul = $("[data-gd-medalhas]"); ul.textContent = "";
    var novas = [];
    CONQUISTAS.forEach(function (c) {
      // Medalha conquistada fica para sempre, mesmo se a sequência recomeçar
      var tem = c.ok(e) || ganhas.indexOf(c.id) >= 0;
      if (tem && ganhas.indexOf(c.id) < 0) { novas.push(c); ganhas.push(c.id); }
      var li = document.createElement("li"); if (tem) li.className = "ganha";
      var ico = document.createElement("span"); ico.className = "m-ico"; ico.setAttribute("aria-hidden", "true"); ico.textContent = c.ico;
      var nome = document.createElement("b"); nome.textContent = c.nome;
      li.appendChild(ico); li.appendChild(nome); li.appendChild(document.createTextNode(c.txt + (tem ? "" : " · ainda não")));
      ul.appendChild(li);
    });
    memoria.ganhas = ganhas; guardar();
    $("[data-gd-seq]").textContent = e.seq
      ? "🔥 Sequência: " + (e.seq === 1 ? "1 dia" : e.seq + " dias seguidos") + " · " + e.feitos + (e.feitos === 1 ? " concluída" : " concluídas") + " no total"
      : (e.feitos ? "Conclua a Graça Diária de hoje para começar uma nova sequência." : "Conclua a Graça Diária para começar sua sequência.");
    if (avisarNovas && novas.length) avisar("Nova conquista: " + novas[novas.length - 1].ico + " " + novas[novas.length - 1].nome + "!");
  }

  carregar();
})();
