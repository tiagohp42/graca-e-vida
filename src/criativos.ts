/* Criativos (/equipe/criativos/): gerador de artes da comunicação, dentro do painel e com o mesmo login.
   Tudo é desenhado no navegador (canvas): nenhuma foto é enviada para a internet.
   Modelos: cultos e eventos, versículo do dia (Graça Diária) e aniversariantes (do mês ou de uma pessoa).
   Formatos: feed 1080×1350, story 1080×1920 e telão 1920×1080. */

type Api = (caminho: string, init?: RequestInit) => Promise<Record<string, unknown>>;
type Formato = "feed" | "story" | "telao";
type Tipo = "culto" | "versiculo" | "devocional" | "aniv-mes" | "aniv-pessoa" | "aniv-destaque" | "devocional-foto";
type Caixa = { x: number; y: number; w: number; h: number };
type Ctx = CanvasRenderingContext2D;

type Estado = {
  tipo: Tipo; modelo: string; formato: Formato; tema: "claro" | "escuro"; forma: string; granulado: boolean;
  slogan: string; endereco: string; cidade: string;
  // culto / evento
  titulo: string; topo: string; data: string; horarios: string; palavra: string; preletor: string;
  foto: string | null; fotoZoom: string; fotoX: string; fotoY: string; escurecer: string; pessoaZoom: string; pessoaX: string;
  // versículo do dia
  vDia: string; vTopo: string; vTexto: string; vRef: string; vTitulo: string; vTema: string;
  // devocional (cartão)
  dTitulo: string; cartao: string; arroba: string;
  // devocional com foto e bilhete
  nTitulo: string; nRotulo: string; nota: string;
  // aniversariantes
  aMes: string; aLista: string; aNome: string; aDia: string; aTitulo: string; aTopo: string;
  // aniversário em destaque
  aFrase: string; aVerso: string; aVersoRef: string; paleta: string;
};
// Os campos de texto, para o "preencher" do formulário
type Chave = keyof Estado;

const FORMATOS: Record<Formato, { w: number; h: number }> = {
  feed: { w: 1080, h: 1350 }, story: { w: 1080, h: 1920 }, telao: { w: 1920, h: 1080 },
};

type Tema = { fundo: string; rodape: string; tinta: string; titulo: [string, string, string]; vazio: string; cursiva: string; ouro: string; logo: "claro" | "escuro" };
const TEMAS: Record<string, Tema> = {
  claro: { fundo: "#F3ECDF", rodape: "#E8DECB", tinta: "#17120D", titulo: ["#17120D", "#17120D", "#7A5716"], vazio: "#17120D", cursiva: "#F5EFE6", ouro: "#865F18", logo: "escuro" },
  escuro: { fundo: "#0E0B08", rodape: "#17120D", tinta: "#F5EFE6", titulo: ["#F0DC90", "#E1C66A", "#9C7426"], vazio: "#2A2219", cursiva: "#F5EFE6", ouro: "#E1C66A", logo: "claro" },
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const hojeISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dataCurta = (iso: string) => { const [, m, d] = iso.split("-").map(Number); return d + " " + MESES[m - 1].slice(0, 3); };
const semanaDe = (iso: string) => SEMANA[new Date(iso + "T12:00:00").getDay()];
function proximoDia(semana: number) {
  const d = new Date(hojeISO() + "T12:00:00");
  d.setDate(d.getDate() + ((semana - d.getDay() + 7) % 7));
  return d.getDate() + " " + MESES[d.getMonth()].slice(0, 3);
}

const FOTOS: Record<string, string> = {
  louvor: "/img/louvor.jpg", adoracao: "/img/adoracao.jpg", hero: "/img/hero.jpg", mensagens: "/img/mensagens.jpg", fachada: "/img/fachada.jpg",
  // banco de fotos (/img/banco/): as mesmas da aba "Banco de fotos"
  atos2: "/img/banco/louvor-atos-2.jpg", palco: "/img/banco/louvor-no-palco.jpg", ministro: "/img/banco/louvor-santa-ceia.jpg",
  pista: "/img/banco/adoracao-na-pista.jpg", "danca-banda": "/img/banco/danca-e-banda.jpg", bandeiras: "/img/banco/danca-com-bandeiras.jpg",
  alegria: "/img/banco/danca-alegria.jpg", "maos-erguidas": "/img/banco/danca-adoracao.jpg", calice: "/img/banco/santa-ceia-calice.jpg", abraco: "/img/banco/abraco.jpg",
};
const NOME_FOTO: Record<string, string> = {
  louvor: "Louvor", adoracao: "Adoração", hero: "Igreja", mensagens: "Mensagem", fachada: "Fachada", atos2: "Atos 2", palco: "No palco",
  ministro: "Ministro", pista: "Adorando", "danca-banda": "Dança e banda", bandeiras: "Bandeiras", alegria: "Alegria", "maos-erguidas": "Mãos erguidas",
  calice: "Santa Ceia", abraco: "Abraço",
};

type Modelo = { nome: string; tipo: Tipo; campos: Partial<Estado> | (() => Partial<Estado>) };
const MODELOS: Record<string, Modelo> = {
  domingo: { nome: "Culto de domingo", tipo: "culto", campos: () => ({ titulo: "DMNG", topo: "DOMINGO NA GRAÇA E VIDA", data: proximoDia(0), horarios: "19h", palavra: "Domingo", preletor: "", tema: "claro", forma: "curva", foto: "louvor" }) },
  sexta: { nome: "Sexta de oração", tipo: "culto", campos: () => ({ titulo: "ORAÇÃO", topo: "SEXTA É DIA DE ORAR", data: proximoDia(5), horarios: "20h", palavra: "Sexta", preletor: "", tema: "escuro", forma: "arco", foto: "adoracao" }) },
  evento: { nome: "Evento", tipo: "culto", campos: () => ({ titulo: "EVENTO", topo: "VOCÊ É NOSSO CONVIDADO", data: proximoDia(6), horarios: "19h30", palavra: "Venha", preletor: "", tema: "claro", forma: "recorte", foto: "hero" }) },
  ceia: { nome: "Santa Ceia", tipo: "culto", campos: () => ({ titulo: "CEIA", topo: "FAZEI ISTO EM MEMÓRIA DE MIM", data: proximoDia(0), horarios: "19h", palavra: "Comunhão", preletor: "", tema: "escuro", forma: "cantos", foto: "mensagens" }) },
  versiculo: { nome: "Versículo do dia", tipo: "versiculo", campos: () => ({ vDia: hojeISO(), tema: "escuro" }) },
  devocionalFoto: { nome: "Devocional (foto)", tipo: "devocional-foto", campos: () => ({ vDia: hojeISO(), foto: "fachada", escurecer: "10", fotoY: "50" }) },
  devocional: { nome: "Devocional (cartão)", tipo: "devocional", campos: () => ({ vDia: hojeISO(), dTitulo: "Devo/cional" }) },
  anivMes: { nome: "Aniversariantes do mês", tipo: "aniv-mes", campos: () => ({ aMes: hojeISO().slice(0, 7), aTitulo: "Parabéns", tema: "claro" }) },
  anivDestaque: { nome: "Aniversário (destaque)", tipo: "aniv-destaque", campos: () => ({ aFrase: "feliz/aniver/sário", foto: null, fotoY: "30", escurecer: "0" }) },
  anivPessoa: { nome: "Aniversário (pessoa)", tipo: "aniv-pessoa", campos: () => ({ aTitulo: "PARABÉNS", aTopo: "FELIZ ANIVERSÁRIO", aDia: dataCurta(hojeISO()), tema: "claro", forma: "arco", foto: null, fotoY: "30" }) },
};

const BASE: Estado = {
  tipo: "culto", modelo: "domingo", formato: "feed", tema: "claro", forma: "curva", granulado: true,
  slogan: "UM LUGAR PARA *TODOS*", endereco: "RUA INDEPENDÊNCIA, 259", cidade: "TELÊMACO BORBA/PR",
  titulo: "DMNG", topo: "DOMINGO NA GRAÇA E VIDA", data: "", horarios: "19h", palavra: "Domingo", preletor: "",
  foto: "louvor", fotoZoom: "1", fotoX: "50", fotoY: "40", escurecer: "15", pessoaZoom: "1", pessoaX: "55",
  vDia: "", vTopo: "GRAÇA DIÁRIA", vTexto: "", vRef: "", vTitulo: "", vTema: "",
  dTitulo: "Devo/cional", cartao: "ouro", arroba: "",
  nTitulo: "DEVOCIONAL/DA SEMANA", nRotulo: "DEVOCIONAL/DA SEMANA", nota: "amarelo",
  aMes: "", aLista: "", aNome: "", aDia: "", aTitulo: "Parabéns", aTopo: "FELIZ ANIVERSÁRIO",
  aFrase: "feliz/aniver/sário", aVerso: "O Senhor te abençoe e te guarde.", aVersoRef: "Números 6:24", paleta: "azul",
};

/* ---------- desenho: peças ---------- */
const espac = (ctx: Ctx, px: number) => { (ctx as Ctx & { letterSpacing?: string }).letterSpacing = px + "px"; };
const SCRIPT = "'Mrs Saint Delafield'";

function caber(ctx: Ctx, texto: string, peso: string, familia: string, largura: number, max: number, track = 0) {
  let t = max;
  for (; t > 10; t -= 2) {
    ctx.font = peso + " " + t + "px " + familia; espac(ctx, track * t);
    if (ctx.measureText(texto).width <= largura) break;
  }
  return t;
}

function quebrar(ctx: Ctx, texto: string, largura: number): string[] {
  const linhas: string[] = [];
  for (const par of texto.split(/\n/)) {
    let linha = "";
    for (const p of par.split(/\s+/).filter(Boolean)) {
      const t = linha ? linha + " " + p : p;
      if (ctx.measureText(t).width > largura && linha) { linhas.push(linha); linha = p; } else linha = t;
    }
    if (linha) linhas.push(linha);
  }
  return linhas;
}

function caminhoForma(ctx: Ctx, b: Caixa, forma: string) {
  const { x, y, w, h } = b;
  ctx.beginPath();
  if (forma === "arco") {
    const r = Math.min(w / 2, h / 2);
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + r);
    ctx.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
    ctx.lineTo(x + w - r, y);
    ctx.arc(x + w - r, y + r, r, 1.5 * Math.PI, 0);
    ctx.lineTo(x + w, y + h);
  } else if (forma === "curva") {
    const r = Math.min(w * 0.5, h * 0.75);
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + r);
    ctx.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
    ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h);
  } else if (forma === "recorte") {
    const c = Math.min(w, h) * 0.22;
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + c); ctx.lineTo(x + c, y);
    ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c); ctx.lineTo(x + w, y + h);
  } else {
    ctx.roundRect(x, y, w, h, 44);
  }
  ctx.closePath();
}

function cobrir(ctx: Ctx, im: HTMLImageElement, b: Caixa, zoom: number, px: number, py: number) {
  const e = Math.max(b.w / im.width, b.h / im.height) * zoom;
  const w = im.width * e, h = im.height * e;
  ctx.drawImage(im, b.x + (b.w - w) * (px / 100), b.y + (b.h - h) * (py / 100), w, h);
}

function contorno(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, cor: string, lw = 2.5) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.lineWidth = lw; ctx.strokeStyle = cor; ctx.stroke();
}

// Barra do topo: palavras espalhadas dentro de uma pílula. Com "·" separa por grupos ("GRAÇA DIÁRIA · 2 DEZ").
function barraTopo(ctx: Ctx, T: Tema, texto: string, x: number, y: number, w: number, h: number) {
  contorno(ctx, x, y, w, h, h / 2, T.tinta);
  const bruto = texto.trim().toUpperCase();
  const palavras = (bruto.includes("·") ? bruto.split("·").map((s) => s.trim()) : bruto.split(/\s+/)).filter(Boolean).slice(0, 6);
  if (!palavras.length) return;
  const pad = h * 0.6, inner = w - pad * 2;
  let t = Math.round(h * 0.32);
  ctx.fillStyle = T.tinta; ctx.textBaseline = "middle";
  const medir = () => { ctx.font = "600 " + t + "px Montserrat"; espac(ctx, t * 0.04); return palavras.reduce((s, p) => s + ctx.measureText(p).width, 0); };
  let total = medir();
  while (total + (palavras.length - 1) * t > inner && t > 12) { t--; total = medir(); }
  if (palavras.length === 1) { ctx.textAlign = "center"; ctx.fillText(palavras[0], x + w / 2, y + h / 2 + 1); espac(ctx, 0); return; }
  const gap = (inner - total) / (palavras.length - 1);
  let cx = x + pad; ctx.textAlign = "left";
  for (const p of palavras) { ctx.fillText(p, cx, y + h / 2 + 1); cx += ctx.measureText(p).width + gap; }
  espac(ctx, 0);
}

// Título gigante com degradê. Devolve a altura usada (sem desenhar se "so medir").
function titulo(ctx: Ctx, T: Tema, texto: string, x: number, y: number, w: number, max: number, soMedir = false) {
  const txt = texto.trim().toUpperCase() || " ";
  const t = caber(ctx, txt, "900", "Montserrat", w, max, -0.06);
  ctx.font = "900 " + t + "px Montserrat"; espac(ctx, -0.06 * t);
  // altura das maiúsculas da Montserrat (~0,71) + espaço para acento (Ã, É...)
  const acento = /[ÁÀÂÃÉÊÍÓÔÕÚ]/.test(txt) ? 0.2 * t : 0, alt = 0.71 * t + acento;
  if (!soMedir) {
    const g = ctx.createLinearGradient(x, y, x + w, y + alt);
    g.addColorStop(0, T.titulo[0]); g.addColorStop(0.55, T.titulo[1]); g.addColorStop(1, T.titulo[2]);
    ctx.fillStyle = g; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(txt, x + Math.max(0, (w - ctx.measureText(txt).width) / 2), y + alt);
  }
  espac(ctx, 0);
  return alt;
}

// Linha: data ———— [19h] [20h]
function linhaData(ctx: Ctx, T: Tema, data: string, horarios: string, x: number, y: number, w: number, h: number) {
  const horas = horarios.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3);
  ctx.textBaseline = "middle";
  const ts = Math.round(h * 0.6);
  let esq = x;
  if (data.trim()) {
    ctx.font = "500 " + ts + "px Montserrat"; espac(ctx, -0.04 * ts); ctx.fillStyle = T.tinta; ctx.textAlign = "left";
    ctx.fillText(data.trim(), x, y + h / 2);
    esq = x + ctx.measureText(data.trim()).width + h * 0.4;
  }
  ctx.font = "500 " + ts + "px Montserrat"; espac(ctx, -0.03 * ts);
  let dir = x + w;
  for (let i = horas.length - 1; i >= 0; i--) {
    const lw = ctx.measureText(horas[i]).width + h * 0.6; dir -= lw;
    contorno(ctx, dir, y, lw, h, h * 0.28, T.tinta);
    ctx.fillStyle = T.tinta; ctx.textAlign = "center"; ctx.fillText(horas[i], dir + lw / 2, y + h / 2 + 1);
    dir -= h * 0.25;
  }
  espac(ctx, 0);
  if (dir - h * 0.2 > esq + 20) {
    ctx.beginPath(); ctx.moveTo(esq, y + h / 2); ctx.lineTo(dir - h * 0.2, y + h / 2);
    ctx.lineWidth = 2; ctx.strokeStyle = T.tinta; ctx.stroke();
  }
}

// Texto com *negrito*
function textoMisto(ctx: Ctx, txt: string, x: number, y: number, t: number, cor: string, alinhar: CanvasTextAlign, maxW: number) {
  const partes = txt.toUpperCase().split("*").map((s, i) => ({ s, b: i % 2 === 1 })).filter((p) => p.s);
  const fonte = (b: boolean) => { ctx.font = (b ? "800 " : "500 ") + t + "px Montserrat"; espac(ctx, t * 0.03); };
  const medir = () => partes.reduce((s, p) => { fonte(p.b); return s + ctx.measureText(p.s).width; }, 0);
  let w = medir();
  while (w > maxW && t > 10) { t--; w = medir(); }
  let cx = alinhar === "center" ? x - w / 2 : alinhar === "right" ? x - w : x;
  ctx.fillStyle = cor; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  for (const p of partes) { fonte(p.b); ctx.fillText(p.s, cx, y); cx += ctx.measureText(p.s).width; }
  espac(ctx, 0);
}

function cursiva(ctx: Ctx, texto: string, x: number, y: number, t: number, cor: string, alinhar: CanvasTextAlign, giro = -0.06, sombra = true) {
  ctx.save();
  ctx.font = "400 " + t + "px " + SCRIPT; espac(ctx, 0);
  ctx.translate(x, y); ctx.rotate(giro);
  if (sombra) { ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 16; }
  ctx.fillStyle = cor; ctx.textAlign = alinhar; ctx.textBaseline = "alphabetic";
  ctx.fillText(texto, 0, 0);
  ctx.restore();
}

/* ---------- o gerador ---------- */
export function iniciarCriativos(sec: HTMLElement, api: Api, apiPublica: string) {
  const $ = <T extends HTMLElement>(s: string) => sec.querySelector<T>(s)!;
  const $$ = <T extends HTMLElement>(s: string) => [...sec.querySelectorAll<T>(s)];
  const CHAVE = "gv-criativos-v1";
  let st: Estado;
  try { st = { ...BASE, ...JSON.parse(localStorage.getItem(CHAVE) || "{}") }; } catch { st = { ...BASE }; }
  if (!st.data) st.data = proximoDia(0);
  if (!st.vDia) st.vDia = hojeISO();
  if (!st.aMes) st.aMes = hojeISO().slice(0, 7);
  const salvar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(st)); } catch { /* sem espaço: segue */ } };

  const img: { foto: HTMLImageElement | null; pessoa: HTMLImageElement | null; logoClaro: HTMLImageElement | null; logoEscuro: HTMLImageElement | null } =
    { foto: null, pessoa: null, logoClaro: null, logoEscuro: null };
  const carregar = (src: string) => new Promise<HTMLImageElement>((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src; });

  sec.innerHTML = `
  <div class="cri">
    <form class="cri-painel" data-cri-form autocomplete="off">
      <h3>Modelo</h3>
      <div class="cri-op" data-cri-modelos>${Object.entries(MODELOS).map(([id, m]) => `<button type="button" data-modelo="${id}">${m.nome}</button>`).join("")}</div>

      <div data-so="culto">
        <h3>Textos</h3>
        <label class="campo"><span>Título grande</span><input name="titulo" maxlength="14"><small>Curto fica mais forte: DMNG, SEXTA, CULTO, CEIA...</small></label>
        <label class="campo"><span>Frase da barra do topo</span><input name="topo" maxlength="60"><small>As palavras se espalham pela barra (até 6). Use · para juntar: "CULTO · 7 DEZ"</small></label>
        <div class="cri-dupla">
          <label class="campo"><span>Data</span><input name="data" maxlength="20"></label>
          <label class="campo"><span>Horários</span><input name="horarios" maxlength="30"><small>Separe por vírgula</small></label>
        </div>
        <div class="cri-dupla">
          <label class="campo"><span>Palavra cursiva</span><input name="palavra" maxlength="16"><small>Vazio = sem</small></label>
          <label class="campo"><span>Quem ministra</span><input name="preletor" maxlength="28"><small>Vazio = sem</small></label>
        </div>
      </div>

      <div data-so="versiculo devocional devocional-foto">
        <h3>Versículo do dia</h3>
        <div class="cri-dupla">
          <label class="campo"><span>Dia do Graça Diária</span><input type="date" name="vDia"></label>
          <div class="campo"><span>&nbsp;</span><button class="btn btn-preto btn-sm" type="button" data-cri-dev>Puxar do Graça Diária</button></div>
        </div>
        <p class="msg" data-cri-dev-msg></p>
        <label class="campo"><span>Versículo</span><textarea name="vTexto" rows="4" maxlength="600"></textarea></label>
        <div class="cri-dupla">
          <label class="campo"><span>Referência</span><input name="vRef" maxlength="40"></label>
          <label class="campo"><span>Título do devocional</span><input name="vTitulo" maxlength="60"><small>Aparece em cursiva. Vazio = sem</small></label>
        </div>
        <label class="campo" data-so="versiculo"><span>Barra do topo</span><input name="vTopo" maxlength="60"><small>O dia é colocado sozinho depois do texto</small></label>
        <div class="cri-dupla" data-so="devocional">
          <label class="campo"><span>Tema (1ª linha)</span><input name="vTema" maxlength="40"><small>Vazio = GRAÇA DIÁRIA</small></label>
          <label class="campo"><span>Título grande</span><input name="dTitulo" maxlength="24"><small>Use / para quebrar a linha: Devo/cional</small></label>
        </div>
        <div class="cri-dupla" data-so="devocional-foto">
          <label class="campo"><span>Título gigante</span><input name="nTitulo" maxlength="40"><small>/ quebra a linha</small></label>
          <label class="campo"><span>Rótulo pequeno</span><input name="nRotulo" maxlength="40"><small>/ quebra a linha</small></label>
        </div>
        <div class="campo" data-so="devocional-foto"><span>Cor do bilhete</span><div class="cri-op" data-grupo="nota">
          <button type="button" data-v="amarelo">Amarelo</button><button type="button" data-v="ouro">Dourado</button><button type="button" data-v="creme">Creme</button><button type="button" data-v="branco">Branco</button><button type="button" data-v="preto">Preto</button>
        </div></div>
        <label class="campo" data-so="devocional"><span>Texto na lateral</span><input name="arroba" maxlength="40"><small>Ex.: o @ do Instagram. Vazio = sem</small></label>
        <div class="campo" data-so="devocional"><span>Cor do cartão</span><div class="cri-op" data-grupo="cartao">
          <button type="button" data-v="ouro">Dourado</button><button type="button" data-v="preto">Preto</button><button type="button" data-v="creme">Creme</button><button type="button" data-v="azul">Azul</button><button type="button" data-v="vinho">Vinho</button>
        </div></div>
      </div>

      <div data-so="aniv-mes">
        <h3>Aniversariantes do mês</h3>
        <div class="cri-dupla">
          <label class="campo"><span>Mês</span><input type="month" name="aMes"></label>
          <div class="campo"><span>&nbsp;</span><button class="btn btn-preto btn-sm" type="button" data-cri-aniv>Puxar do cadastro</button></div>
        </div>
        <p class="msg" data-cri-aniv-msg></p>
        <label class="campo"><span>Lista (um por linha: dia - nome)</span><textarea name="aLista" rows="8" maxlength="3000"></textarea><small>Pode corrigir, tirar ou acrescentar nomes à mão.</small></label>
        <label class="campo"><span>Palavra cursiva</span><input name="aTitulo" maxlength="16"></label>
      </div>

      <div data-so="aniv-pessoa">
        <h3>Aniversário</h3>
        <div class="cri-dupla">
          <label class="campo"><span>Nome</span><input name="aNome" maxlength="24"><small>Vai em cursiva por cima da foto</small></label>
          <label class="campo"><span>Data</span><input name="aDia" maxlength="20"></label>
        </div>
        <div class="cri-dupla">
          <label class="campo"><span>Título grande</span><input name="aTitulo" maxlength="14"></label>
          <label class="campo"><span>Barra do topo</span><input name="aTopo" maxlength="60"></label>
        </div>
      </div>

      <div data-so="aniv-destaque">
        <h3>Aniversário em destaque</h3>
        <label class="campo"><span>Nome</span><input name="aNome" maxlength="30"><small>Cada palavra vai numa etiqueta. Use / para escolher a quebra: "Pra./Cláudia"</small></label>
        <label class="campo"><span>Frase à mão</span><input name="aFrase" maxlength="40"><small>Use / para quebrar as linhas: feliz/aniver/sário</small></label>
        <label class="campo"><span>Versículo</span><textarea name="aVerso" rows="3" maxlength="200"></textarea></label>
        <label class="campo"><span>Referência</span><input name="aVersoRef" maxlength="40"></label>
        <div class="campo"><span>Cores</span><div class="cri-op" data-grupo="paleta">
          <button type="button" data-v="azul">Azul e dourado</button><button type="button" data-v="preto">Preto e dourado</button><button type="button" data-v="vinho">Vinho e dourado</button><button type="button" data-v="verde">Verde e dourado</button>
        </div></div>
      </div>

      <div data-so="culto aniv-pessoa aniv-destaque devocional-foto">
        <h3>Foto</h3>
        <label class="campo"><span>Foto de fundo</span><input type="file" accept="image/*" data-cri-foto></label>
        <div class="cri-op cri-fotos" data-cri-fotos>${Object.keys(FOTOS).map((n) => `<button type="button" data-v="${n}" title="${NOME_FOTO[n] || n}"><img src="${FOTOS[n]}" alt="" loading="lazy" decoding="async"><span>${NOME_FOTO[n] || n}</span></button>`).join("")}</div>
        <label class="campo"><span>Zoom da foto</span><input type="range" name="fotoZoom" min="1" max="2.5" step="0.01"></label>
        <div class="cri-dupla">
          <label class="campo"><span>Posição ↔</span><input type="range" name="fotoX" min="0" max="100" step="1"></label>
          <label class="campo"><span>Posição ↕</span><input type="range" name="fotoY" min="0" max="100" step="1"></label>
        </div>
        <label class="campo"><span>Escurecer a foto</span><input type="range" name="escurecer" min="0" max="70" step="1"></label>
        <label class="campo" data-so="culto aniv-pessoa"><span>Pessoa recortada (opcional)</span><input type="file" accept="image/png,image/webp" data-cri-pessoa>
          <small>PNG sem fundo (ex.: do remove.bg). A cabeça pode "sair" da forma.</small></label>
        <button class="btn btn-borda btn-sm" type="button" data-cri-tirar hidden>Tirar a pessoa</button>
        <div data-cri-ctrl-pessoa hidden>
          <label class="campo"><span>Tamanho da pessoa</span><input type="range" name="pessoaZoom" min="0.5" max="1.8" step="0.01"></label>
          <label class="campo"><span>Posição da pessoa ↔</span><input type="range" name="pessoaX" min="0" max="100" step="1"></label>
        </div>
      </div>

      <h3>Estilo</h3>
      <div class="cri-op" data-grupo="tema" data-so="culto versiculo aniv-mes aniv-pessoa"><button type="button" data-v="claro">Creme</button><button type="button" data-v="escuro">Preto e dourado</button></div>
      <div class="cri-op" data-grupo="forma" data-so="culto aniv-pessoa"><button type="button" data-v="curva">Curva</button><button type="button" data-v="arco">Arco</button><button type="button" data-v="recorte">Recorte</button><button type="button" data-v="cantos">Cantos</button></div>
      <label class="cri-check"><input type="checkbox" name="granulado"> Textura de papel</label>
      <div data-so="culto versiculo aniv-mes aniv-pessoa">
        <h3>Rodapé</h3>
        <label class="campo"><span>Frase</span><input name="slogan" maxlength="40"><small>*Asteriscos* = negrito</small></label>
        <div class="cri-dupla">
          <label class="campo"><span>Endereço</span><input name="endereco" maxlength="40"></label>
          <label class="campo"><span>Cidade</span><input name="cidade" maxlength="30"></label>
        </div>
      </div>
    </form>

    <div class="cri-palco">
      <div class="cri-barra">
        <div class="cri-op" data-grupo="formato"><button type="button" data-v="feed">Feed 4:5</button><button type="button" data-v="story">Story 9:16</button><button type="button" data-v="telao">Telão 16:9</button></div>
        <div class="cri-op"><button class="btn btn-ouro btn-sm" type="button" data-cri-baixar>Baixar PNG</button><button class="btn btn-preto btn-sm" type="button" data-cri-todos>Baixar os 3</button></div>
      </div>
      <div class="cri-tela"><canvas data-cri-canvas width="1080" height="1350" aria-label="Prévia da arte"></canvas></div>
      <p class="msg">O que você digita fica salvo neste navegador. A foto enviada precisa ser escolhida de novo se fechar a página.</p>
    </div>
  </div>`;

  const form = $<HTMLFormElement>("[data-cri-form]");
  const canvas = $<HTMLCanvasElement>("[data-cri-canvas]");

  /* ----- layouts ----- */
  let grao: HTMLCanvasElement | null = null;
  function texturaGrao() {
    if (grao) return grao;
    const c = document.createElement("canvas"); c.width = c.height = 220;
    const g = c.getContext("2d")!, d = g.createImageData(220, 220);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    return (grao = c);
  }

  function rodape(ctx: Ctx, T: Tema, W: number, y: number, h: number, m: number, ateOFim: boolean) {
    ctx.fillStyle = T.rodape; ctx.fillRect(0, y, W, ateOFim ? ctx.canvas.height - y : h);
    const meio = y + h / 2, t = Math.round(h * 0.17), col = (W - m * 2) / 3 - 24;
    textoMisto(ctx, st.endereco, m, meio - t * 0.75, t, T.tinta, "left", col);
    textoMisto(ctx, "*" + st.cidade + "*", m, meio + t * 0.75, t, T.tinta, "left", col);
    textoMisto(ctx, st.slogan, W / 2, meio, t, T.tinta, "center", col);
    const lg = T.logo === "escuro" ? img.logoEscuro : img.logoClaro;
    if (lg) { const lh = h * 0.86, lw = lg.width * lh / lg.height; ctx.drawImage(lg, W - m - lw, meio - lh / 2, lw, lh); }
  }

  // Foto na forma + pessoa recortada + palavra cursiva + nome de quem ministra
  function foto(ctx: Ctx, T: Tema, b: Caixa, limiteTopo: number, palavra: string, preletor: string) {
    ctx.save(); caminhoForma(ctx, b, st.forma); ctx.clip();
    ctx.fillStyle = T.vazio; ctx.fillRect(b.x, b.y, b.w, b.h);
    if (img.foto) cobrir(ctx, img.foto, b, +st.fotoZoom, +st.fotoX, +st.fotoY);
    const esc = +st.escurecer / 100;
    if (esc > 0) {
      const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
      g.addColorStop(0, "rgba(11,9,7," + esc * 0.6 + ")"); g.addColorStop(1, "rgba(11,9,7," + Math.min(0.9, esc * 1.5) + ")");
      ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h);
    }
    ctx.restore();

    if (img.pessoa) {
      const ext = Math.max(0, Math.min(b.h * 0.4, b.y - limiteTopo));
      ctx.save(); ctx.beginPath(); ctx.rect(b.x - 2, b.y - ext, b.w + 4, b.h + ext); ctx.clip();
      const h = b.h * 1.08 * +st.pessoaZoom, w = img.pessoa.width * (h / img.pessoa.height);
      ctx.drawImage(img.pessoa, b.x + b.w * (+st.pessoaX / 100) - w / 2, b.y + b.h - h, w, h);
      ctx.restore();
    }

    const pal = palavra.trim();
    if (pal) {
      ctx.save(); ctx.beginPath(); ctx.rect(b.x - 40, b.y - 200, b.w + 80, b.h + 200); ctx.clip();
      const t = Math.min(caber(ctx, pal, "400", SCRIPT, b.w * 0.95, 520), b.h * 0.62);
      cursiva(ctx, pal, b.x + b.w * 0.03, b.y + b.h * 0.9, t, T.cursiva, "left");
      ctx.restore();
    }

    const pre = preletor.trim();
    if (pre) {
      const t = Math.round(Math.min(b.w, b.h) * 0.1);
      const topoForma = st.forma === "arco" ? Math.min(b.w / 2, b.h / 2) * 0.55 : st.forma === "recorte" ? Math.min(b.w, b.h) * 0.22 : 0;
      cursiva(ctx, pre, b.x + b.w * 0.95, b.y + topoForma + t * 1.1, t, T.cursiva, "right", -0.07);
    }
  }

  // Culto, evento e aniversário de uma pessoa: barra, título gigante, data/horários e foto
  function layoutFoto(ctx: Ctx, T: Tema, fmt: Formato, d: { topo: string; titulo: string; data: string; horarios: string; palavra: string; preletor: string }) {
    const { w: W, h: H } = FORMATOS[fmt];
    if (fmt === "telao") {
      const m = 72, fh = 120, ft = H - fh;
      barraTopo(ctx, T, d.topo, m, 44, W - m * 2, 70);
      const box: Caixa = { x: W * 0.53, y: 44 + 70 + 44, w: W - m - W * 0.53, h: 0 }; box.h = ft - 28 - box.y;
      const colW = box.x - m - 56, lh = 78;
      const tAlt = titulo(ctx, T, d.titulo, 0, 0, colW, 330, true), total = tAlt + 40 + lh;
      const y0 = box.y + (box.h - total) / 2;
      titulo(ctx, T, d.titulo, m, y0, colW, 330);
      linhaData(ctx, T, d.data, d.horarios, m, y0 + tAlt + 40, colW, lh);
      foto(ctx, T, box, 44 + 70 + 10, d.palavra, d.preletor);
      rodape(ctx, T, W, ft, fh, m, true);
      return;
    }
    const story = fmt === "story", m = 56;
    // story: margens maiores em cima e embaixo, onde o Instagram põe os botões
    const topo = story ? 190 : 44, seguro = story ? 200 : 0, fh = 118;
    barraTopo(ctx, T, d.topo, m, topo, W - m * 2, 74);
    let y = topo + 74 + 40;
    y += titulo(ctx, T, d.titulo, m - 6, y, W - m * 2 + 12, story ? 360 : 330) + 34;
    const lh = 70; linhaData(ctx, T, d.data, d.horarios, m, y, W - m * 2, lh);
    const limite = y + lh + 10;
    y += lh + 40;
    const ft = H - seguro - fh;
    foto(ctx, T, { x: m, y, w: W - m * 2, h: ft - 26 - y }, limite, d.palavra, d.preletor);
    rodape(ctx, T, W, ft, fh, m, !story);
  }

  // Versículo do dia: aspas, texto em serifa, referência e o título do devocional em cursiva
  function layoutVersiculo(ctx: Ctx, T: Tema, fmt: Formato) {
    const { w: W, h: H } = FORMATOS[fmt];
    const telao = fmt === "telao", story = fmt === "story";
    const m = telao ? 72 : 56, topo = story ? 190 : 44, seguro = story ? 200 : 0, fh = telao ? 120 : 118, ph = telao ? 70 : 74;
    const dia = st.vDia ? semanaDe(st.vDia) + " · " + dataCurta(st.vDia) : "";
    barraTopo(ctx, T, [st.vTopo, dia].filter(Boolean).join(" · "), m, topo, W - m * 2, ph);
    const ft = H - seguro - fh;
    const areaY = topo + ph + (telao ? 40 : 60), areaH = ft - areaY - (telao ? 30 : 50);
    const mx = telao ? 220 : 90, larg = W - mx * 2;

    // tudo (aspas, texto, referência e título) forma um bloco centralizado na altura
    const aspas = telao ? 200 : 260, aspasH = aspas * 0.42;
    const texto = st.vTexto.trim() || "Escolha o dia e toque em “Puxar do Graça Diária”, ou digite o versículo.";
    const ref = st.vRef.trim().toUpperCase(), tit = st.vTitulo.trim();
    const titH = tit ? (telao ? 130 : 160) : 0, refH = ref ? 90 : 0;
    const caixaH = areaH - aspasH - refH - titH - 30;
    let t = telao ? 92 : story ? 96 : 84, linhas: string[] = [];
    for (; t > 26; t -= 2) {
      ctx.font = "600 " + t + "px 'Cormorant Garamond'"; espac(ctx, 0);
      linhas = quebrar(ctx, texto, larg);
      if (linhas.length * t * 1.15 <= caixaH) break;
    }
    const lh = t * 1.15, blocoH = linhas.length * lh;
    const y0 = areaY + Math.max(0, (areaH - (aspasH + 30 + blocoH + refH + titH)) / 2);
    ctx.font = "700 " + aspas + "px 'Cormorant Garamond'"; ctx.fillStyle = T.ouro; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText("“", mx - aspas * 0.12, y0 + aspas * 0.62);
    let y = y0 + aspasH + 30 + t * 0.8;
    ctx.font = "600 " + t + "px 'Cormorant Garamond'";
    ctx.fillStyle = T.tinta;
    for (const l of linhas) { ctx.fillText(l, mx, y); y += lh; }

    y += 20;
    if (ref) {
      ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(mx + 90, y); ctx.lineWidth = 4; ctx.strokeStyle = T.ouro; ctx.stroke();
      textoMisto(ctx, "*" + ref + "*", mx + 116, y, telao ? 34 : 36, T.tinta, "left", larg - 116);
      y += 70;
    }
    if (tit) {
      const ts = Math.min(caber(ctx, tit, "400", SCRIPT, larg, telao ? 120 : 130), 130);
      cursiva(ctx, tit, mx, y + ts * 0.75, ts, T.ouro, "left", -0.04, false);
    }
    rodape(ctx, T, W, ft, fh, m, !story);
  }

  // Devocional em cartão: fundo escuro, cartão colorido com luzes, título gigante "com movimento",
  // data empilhada no canto, texto na lateral, tema + título e o versículo justificado em caixa alta
  const CARTOES: Record<string, { de: string; ate: string; tinta: string; logo: "claro" | "escuro"; luz: string }> = {
    ouro: { de: "#EBD58E", ate: "#A9832F", tinta: "#17120D", logo: "escuro", luz: "255,250,230" },
    preto: { de: "#2A2219", ate: "#0B0907", tinta: "#F5EFE6", logo: "claro", luz: "225,198,106" },
    creme: { de: "#F6F0E4", ate: "#DCCDB1", tinta: "#17120D", logo: "escuro", luz: "255,255,255" },
    azul: { de: "#3463D6", ate: "#1B3C93", tinta: "#F7F3EA", logo: "claro", luz: "255,255,255" },
    vinho: { de: "#7A2433", ate: "#3E0F18", tinta: "#F7F3EA", logo: "claro", luz: "255,220,200" },
  };
  function layoutDevocional(ctx: Ctx, fmt: Formato) {
    const { w: W, h: H } = FORMATOS[fmt], C = CARTOES[st.cartao] || CARTOES.ouro;
    const telao = fmt === "telao", story = fmt === "story";
    ctx.fillStyle = "#0B0907"; ctx.fillRect(0, 0, W, H);
    // story: o cartão respeita as margens dos botões do Instagram
    const cx = telao ? 60 : 50, cy = story ? 120 : telao ? 50 : 50;
    const card: Caixa = { x: cx, y: cy, w: W - cx * 2, h: H - cy - (story ? 120 : 50) };
    ctx.save(); ctx.beginPath(); ctx.roundRect(card.x, card.y, card.w, card.h, 14); ctx.clip();
    const g = ctx.createLinearGradient(card.x, card.y, card.x + card.w * 0.4, card.y + card.h);
    g.addColorStop(0, C.de); g.addColorStop(1, C.ate);
    ctx.fillStyle = g; ctx.fillRect(card.x, card.y, card.w, card.h);
    // luzes desfocadas (arcos)
    ctx.filter = "blur(" + Math.round(card.w * 0.05) + "px)";
    ctx.lineWidth = card.w * 0.09; ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(" + C.luz + ",.45)";
    ctx.beginPath(); ctx.arc(card.x + card.w * 0.05, card.y - card.h * 0.05, card.w * 0.55, 0.15 * Math.PI, 0.6 * Math.PI); ctx.stroke();
    ctx.strokeStyle = "rgba(" + C.luz + ",.35)";
    ctx.beginPath(); ctx.arc(card.x + card.w * 1.1, card.y + card.h * 0.45, card.w * 0.32, 0.75 * Math.PI, 1.35 * Math.PI); ctx.stroke();
    ctx.filter = "none";
    ctx.restore();

    const pad = telao ? 70 : 60, ix = card.x + pad, iw = card.w - pad * 2;
    const tinta = C.tinta;

    // data empilhada: 22 / 04
    const [, mm, dd] = (st.vDia || hojeISO()).split("-");
    const td = telao ? 50 : 54;
    ctx.font = "500 " + td + "px Montserrat"; espac(ctx, 0); ctx.fillStyle = tinta; ctx.textAlign = "right"; ctx.textBaseline = "top";
    const dx = card.x + card.w - pad * 0.7, dy = card.y + pad * 0.5;
    ctx.fillText(dd, dx, dy); ctx.fillText("/", dx - td * 0.45, dy + td * 0.95); ctx.fillText(mm, dx, dy + td * 1.9);

    // texto na lateral (girado)
    if (st.arroba.trim()) {
      ctx.save(); ctx.translate(card.x + pad * 0.45, card.y + pad * 0.5); ctx.rotate(-Math.PI / 2);
      ctx.font = "600 20px Montserrat"; espac(ctx, 1.5); ctx.fillStyle = tinta; ctx.globalAlpha = 0.8;
      ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillText(st.arroba.trim().toUpperCase(), 0, 0);
      ctx.restore(); espac(ctx, 0);
    }

    // logo embaixo, no centro
    const lg = C.logo === "escuro" ? img.logoEscuro : img.logoClaro;
    const lh = telao ? 120 : story ? 150 : 120, lyBase = card.y + card.h - pad * 0.6;
    // no telão o logo fica embaixo da coluna do texto
    const lmeio = telao ? ix + iw * 0.56 + iw * 0.22 : card.x + card.w / 2;
    if (lg) { const lw = lg.width * lh / lg.height; ctx.drawImage(lg, lmeio - lw / 2, lyBase - lh, lw, lh); }

    // título gigante em duas linhas, com rastro desfocado
    const partes = (st.dTitulo.trim() || "Devo/cional").split("/").map((s) => s.trim()).filter(Boolean).slice(0, 3);
    const colTit = telao ? iw * 0.5 : iw;
    let tt = telao ? 300 : story ? 330 : 270;
    for (; tt > 40; tt -= 4) {
      ctx.font = "600 " + tt + "px Montserrat"; espac(ctx, -0.07 * tt);
      if (partes.every((p) => ctx.measureText(p).width <= colTit)) break;
    }
    const titLh = tt * 0.86, titH = partes.length * titLh;
    const topoTit = telao ? card.y + (card.h - titH) / 2 - tt * 0.1 : card.y + (story ? card.h * 0.17 : card.h * 0.11);
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = tinta;
    partes.forEach((p, i) => {
      const y = topoTit + tt * 0.74 + i * titLh;
      ctx.font = "600 " + tt + "px Montserrat"; espac(ctx, -0.07 * tt);
      ctx.save(); ctx.filter = "blur(" + Math.round(tt * 0.05) + "px)"; ctx.globalAlpha = 0.4; ctx.fillText(p, ix + tt * 0.17 * (i % 2 ? -1 : 1), y); ctx.restore();
      ctx.save(); ctx.filter = "blur(" + Math.round(tt * 0.025) + "px)"; ctx.globalAlpha = 0.5; ctx.fillText(p, ix + tt * 0.035 * (i % 2 ? 1 : -1), y); ctx.restore();
      ctx.fillText(p, ix, y);
    });
    espac(ctx, 0);

    // bloco de texto: tema, título do devocional e versículo
    const bx = telao ? ix + iw * 0.56 : ix, bw = telao ? iw * 0.44 : iw;
    const by = telao ? card.y + pad * 2.2 : topoTit + titH + (story ? 90 : 50);
    const bFim = lyBase - lh - (story ? 70 : 40);
    const l1 = (st.vTema.trim() || "Graça Diária").toUpperCase(), l2 = st.vTitulo.trim().toUpperCase();
    let ts = telao ? 48 : 52;
    ctx.font = "800 " + ts + "px Montserrat";
    while ((ctx.measureText(l1).width > bw || (l2 && (ctx.font = "italic 800 " + ts + "px Montserrat", ctx.measureText(l2).width > bw))) && ts > 20) { ts -= 2; ctx.font = "800 " + ts + "px Montserrat"; }
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillStyle = tinta;
    ctx.font = "800 " + ts + "px Montserrat"; ctx.fillText(l1, bx, by + ts * 0.8);
    let y = by + ts * 0.8;
    if (l2) { ctx.font = "italic 800 " + ts + "px Montserrat"; y += ts * 1.05; ctx.fillText(l2, bx, y); }
    y += ts * 0.9;

    const pals: { s: string; b: boolean }[] = [
      ...("“" + (st.vTexto.trim() || "Escolha o dia e toque em Puxar do Graça Diária.") + "”").toUpperCase().split(/\s+/).filter(Boolean).map((s) => ({ s, b: false })),
      ...(st.vRef.trim() ? ("(" + st.vRef.trim() + ")").toUpperCase().split(/\s+/).map((s) => ({ s, b: true })) : []),
    ];
    const disp = bFim - y;
    let tv = telao ? 40 : story ? 50 : 42, linhas: { s: string; b: boolean; w: number }[][] = [];
    const fonteV = (b: boolean, t: number) => { ctx.font = "italic " + (b ? "800 " : "500 ") + t + "px Montserrat"; };
    for (; tv > 14; tv -= 1) {
      linhas = []; let atual: { s: string; b: boolean; w: number }[] = [], larg = 0;
      fonteV(false, tv); const esp = ctx.measureText(" ").width;
      for (const p of pals) {
        fonteV(p.b, tv); const w = ctx.measureText(p.s).width;
        if (atual.length && larg + esp + w > bw) { linhas.push(atual); atual = []; larg = 0; }
        larg += (atual.length ? esp : 0) + w; atual.push({ ...p, w });
      }
      if (atual.length) linhas.push(atual);
      if (linhas.length * tv * 1.22 <= disp) break;
    }
    fonteV(false, tv); const esp = ctx.measureText(" ").width;
    y += tv * 0.4;
    linhas.forEach((ln, i) => {
      y += tv * 1.22;
      const soma = ln.reduce((s, p) => s + p.w, 0);
      // justifica, mas sem buracos: se o espaço ficar grande demais a linha fica alinhada à esquerda
      const just = i < linhas.length - 1 && ln.length > 1 ? (bw - soma) / (ln.length - 1) : esp;
      const gap = just > esp * 3 ? esp : just;
      let x = bx;
      for (const p of ln) { fonteV(p.b, tv); ctx.fillText(p.s, x, y); x += p.w + gap; }
    });
  }

  // Devocional com foto: foto na arte toda, título gigante em letra de máquina saindo pelas bordas,
  // um bilhete colorido por cima com o versículo, a referência e ícones, e rótulos pequenos
  const NOTAS: Record<string, { fundo: string; tinta: string }> = {
    amarelo: { fundo: "#ECF23F", tinta: "#1A1A12" }, ouro: { fundo: "#E1C66A", tinta: "#17120D" },
    creme: { fundo: "#F5EFE6", tinta: "#17120D" }, branco: { fundo: "#FFFFFF", tinta: "#17120D" }, preto: { fundo: "#0E0B08", tinta: "#F5EFE6" },
  };
  function icones(ctx: Ctx, x: number, y: number, s: number, cor: string, direita: number) {
    ctx.save(); ctx.strokeStyle = cor; ctx.lineWidth = s * 0.07; ctx.lineCap = "round"; ctx.lineJoin = "round";
    // sino
    ctx.beginPath(); ctx.moveTo(x + s * 0.12, y + s * 0.72); ctx.lineTo(x + s * 0.88, y + s * 0.72);
    ctx.moveTo(x + s * 0.2, y + s * 0.72); ctx.quadraticCurveTo(x + s * 0.2, y + s * 0.1, x + s * 0.5, y + s * 0.1);
    ctx.quadraticCurveTo(x + s * 0.8, y + s * 0.1, x + s * 0.8, y + s * 0.72);
    ctx.moveTo(x + s * 0.4, y + s * 0.86); ctx.lineTo(x + s * 0.6, y + s * 0.86); ctx.stroke();
    // mais (quadrado)
    const x2 = x + s * 1.3;
    ctx.beginPath(); ctx.roundRect(x2 + s * 0.08, y + s * 0.08, s * 0.84, s * 0.84, s * 0.16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2 + s * 0.5, y + s * 0.3); ctx.lineTo(x2 + s * 0.5, y + s * 0.7); ctx.moveTo(x2 + s * 0.3, y + s * 0.5); ctx.lineTo(x2 + s * 0.7, y + s * 0.5); ctx.stroke();
    // compartilhar
    const x3 = direita - s;
    const pts = [[x3 + s * 0.78, y + s * 0.2], [x3 + s * 0.22, y + s * 0.5], [x3 + s * 0.78, y + s * 0.8]];
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]); ctx.lineTo(pts[2][0], pts[2][1]); ctx.stroke();
    for (const [px, py] of pts) { ctx.beginPath(); ctx.arc(px, py, s * 0.13, 0, Math.PI * 2); ctx.fillStyle = NOTAS[st.nota]?.fundo || "#ECF23F"; ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  function rotulo(ctx: Ctx, x: number, y: number, t: number) {
    const ls = (st.nRotulo.trim() || "").toUpperCase().split("/").map((l) => l.trim()).filter(Boolean);
    ctx.font = "700 " + t + "px 'Space Mono'"; espac(ctx, 0); ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 10;
    ls.forEach((l, i) => ctx.fillText(l, x, y + i * t * 0.92));
    ctx.shadowBlur = 0;
  }
  function layoutDevocionalFoto(ctx: Ctx, fmt: Formato) {
    const { w: W, h: H } = FORMATOS[fmt], N = NOTAS[st.nota] || NOTAS.amarelo;
    const telao = fmt === "telao", story = fmt === "story";
    const tudo: Caixa = { x: 0, y: 0, w: W, h: H };
    ctx.fillStyle = "#3D5A6E"; ctx.fillRect(0, 0, W, H);
    if (img.foto) cobrir(ctx, img.foto, tudo, +st.fotoZoom, +st.fotoX, +st.fotoY);
    if (+st.escurecer > 0) { ctx.fillStyle = "rgba(11,9,7," + (+st.escurecer / 100) + ")"; ctx.fillRect(0, 0, W, H); }

    // título gigante: a linha mais longa passa um pouco das bordas
    const linhasT = (st.nTitulo.trim() || "DEVOCIONAL").toUpperCase().split("/").map((l) => l.trim()).filter(Boolean).slice(0, 3);
    ctx.font = "400 100px 'Space Mono'"; espac(ctx, -4);
    const maior = Math.max(...linhasT.map((l) => ctx.measureText(l).width));
    const tt = Math.min(telao ? 330 : 300, (W * 1.08) / maior * 100);
    const lhT = tt * 0.95, topoT = telao ? H * 0.2 : story ? H * 0.24 : H * 0.17;
    ctx.font = "400 " + tt + "px 'Space Mono'"; espac(ctx, -0.04 * tt);
    ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    linhasT.forEach((l, i) => ctx.fillText(l, W / 2, topoT + tt * 0.72 + i * lhT));
    espac(ctx, 0);

    // bilhete
    const nw = telao ? W * 0.36 : W * 0.57, nx = telao ? W * 0.5 - nw / 2 : W * 0.2;
    const ny = topoT + tt * 0.72 + (telao ? -tt * 0.1 : tt * 0.12);
    const pad = telao ? 48 : 56, iw = nw - pad * 2;
    const ref = st.vRef.trim().toUpperCase();
    const texto = (st.vTexto.trim() || "Escolha o dia e toque em Puxar do Graça Diária.").toUpperCase();
    const maxH = (telao ? H * 0.68 : story ? H * 0.42 : H * 0.48) - pad * 2 - 140;
    let tv = telao ? 26 : 30, linhas: { s: string; w: number }[][] = [];
    for (; tv > 14; tv--) {
      ctx.font = "400 " + tv + "px 'Space Mono'"; espac(ctx, 0);
      const esp = ctx.measureText(" ").width;
      linhas = []; let atual: { s: string; w: number }[] = [], larg = 0;
      for (const p of texto.split(/\s+/)) {
        const w = ctx.measureText(p).width;
        if (atual.length && larg + esp + w > iw) { linhas.push(atual); atual = []; larg = 0; }
        larg += (atual.length ? esp : 0) + w; atual.push({ s: p, w });
      }
      if (atual.length) linhas.push(atual);
      if (linhas.length * tv * 1.45 <= maxH) break;
    }
    const lh = tv * 1.45, ic = tv * 1.3;
    const nh = pad + linhas.length * lh + (ref ? lh * 2 : 0) + lh * 0.8 + ic + pad * 0.8;
    ctx.fillStyle = N.fundo; ctx.fillRect(nx, ny, nw, nh);
    ctx.font = "400 " + tv + "px 'Space Mono'"; ctx.fillStyle = N.tinta; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    const esp = ctx.measureText(" ").width;
    let y = ny + pad + tv;
    linhas.forEach((ln, i) => {
      const soma = ln.reduce((a, p) => a + p.w, 0);
      const just = i < linhas.length - 1 && ln.length > 1 ? (iw - soma) / (ln.length - 1) : esp;
      const gap = just > esp * 4 ? esp : just;
      let x = nx + pad;
      for (const p of ln) { ctx.fillText(p.s, x, y); x += p.w + gap; }
      y += lh;
    });
    if (ref) { y += lh; ctx.fillText(ref, nx + pad, y - lh * 0.0); y += lh * 0.2; }
    icones(ctx, nx + pad, ny + nh - pad * 0.8 - ic, ic, N.tinta, nx + nw - pad);

    // rótulos pequenos: no alto à direita e embaixo à esquerda
    const tr = telao ? 34 : 38;
    rotulo(ctx, telao ? W * 0.72 : W * 0.6, topoT - tr * 1.6, tr);
    rotulo(ctx, nx, Math.min(ny + nh + (telao ? 120 : H * 0.14), H - (story ? 260 : 80)), tr);

    // logo pequeno embaixo à direita
    const lg = img.logoClaro;
    if (lg) { const lh2 = telao ? 90 : 100, lw = lg.width * lh2 / lg.height; ctx.drawImage(lg, W - lw - 50, H - lh2 - (story ? 210 : 40), lw, lh2); }
  }

  // Aniversário em destaque: degradê com círculos e cruz, foto em retângulo, nome em etiquetas,
  // frase enorme escrita à mão por cima da foto e versículo pequeno em letra de máquina
  const PALETAS: Record<string, { escuro: string; meio: string; ouro: string; claro: string }> = {
    azul: { escuro: "#0E3F5C", meio: "#2F7F95", ouro: "#D8AE63", claro: "#FBF1DE" },
    preto: { escuro: "#0E0B08", meio: "#4A3A22", ouro: "#D9B45E", claro: "#FBF1DE" },
    vinho: { escuro: "#4A1420", meio: "#8A3A3F", ouro: "#DDB06A", claro: "#FBF1DE" },
    verde: { escuro: "#14382E", meio: "#3E7562", ouro: "#D8B064", claro: "#FBF1DE" },
  };
  function cruz(ctx: Ctx, x: number, y: number, t: number, cor: string) {
    const b = t * 0.17; // espessura
    ctx.fillStyle = cor;
    ctx.beginPath(); ctx.roundRect(x - b / 2, y - t / 2, b, t, b * 0.2); ctx.fill();
    ctx.beginPath(); ctx.roundRect(x - t * 0.34, y - t * 0.2, t * 0.68, b, b * 0.2); ctx.fill();
  }
  function layoutAnivDestaque(ctx: Ctx, fmt: Formato) {
    const { w: W, h: H } = FORMATOS[fmt], P = PALETAS[st.paleta] || PALETAS.azul;
    const telao = fmt === "telao", story = fmt === "story";
    // fundo: escuro no alto à direita, dourado embaixo à esquerda
    const g = ctx.createLinearGradient(W, 0, 0, H);
    g.addColorStop(0, P.escuro); g.addColorStop(0.45, P.meio); g.addColorStop(1, P.ouro);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.filter = "blur(" + Math.round(W * 0.06) + "px)";
    ctx.fillStyle = P.ouro; ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(0, H * 0.25, W * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(W, H * (telao ? 0.85 : 0.55), W * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // foto
    const foto: Caixa = telao ? { x: W * 0.07, y: H * 0.1, w: W * 0.4, h: H * 0.72 }
      : story ? { x: W * 0.08, y: H * 0.175, w: W * 0.84, h: H * 0.615 } : { x: W * 0.08, y: H * 0.12, w: W * 0.84, h: H * 0.62 };
    const R = telao ? H * 0.3 : W * 0.27;
    const c1 = telao ? { x: W * 0.83, y: H * 0.2 } : { x: W * 0.78, y: foto.y - R * 0.15 };
    const c2 = telao ? { x: W * 0.97, y: H * 0.62 } : { x: W * 0.98, y: foto.y + foto.h * 0.36 };

    // círculo de trás (cheio, com contorno dourado e cruz)
    ctx.save();
    ctx.fillStyle = P.escuro; ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.arc(c1.x, c1.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9; ctx.lineWidth = R * 0.07; ctx.strokeStyle = P.ouro; ctx.stroke();
    ctx.restore();
    cruz(ctx, c1.x + R * 0.05, c1.y + R * 0.05, R * 0.6, P.ouro);

    ctx.save(); ctx.beginPath(); ctx.rect(foto.x, foto.y, foto.w, foto.h); ctx.clip();
    ctx.fillStyle = P.meio; ctx.fillRect(foto.x, foto.y, foto.w, foto.h);
    if (img.foto) cobrir(ctx, img.foto, foto, +st.fotoZoom, +st.fotoX, +st.fotoY);
    // um véu da cor da paleta deixa a foto no mesmo tom
    ctx.globalCompositeOperation = "soft-light"; ctx.fillStyle = P.meio; ctx.globalAlpha = 0.6; ctx.fillRect(foto.x, foto.y, foto.w, foto.h);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = +st.escurecer / 100; ctx.fillStyle = "#0B0907"; ctx.fillRect(foto.x, foto.y, foto.w, foto.h);
    ctx.restore();

    // círculo da frente (só contorno, meio transparente, por cima da foto)
    ctx.save(); ctx.globalAlpha = 0.7; ctx.lineWidth = R * 0.07; ctx.strokeStyle = P.meio;
    ctx.beginPath(); ctx.arc(c2.x, c2.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.85; cruz(ctx, c2.x + R * 0.05, c2.y - R * 0.25, R * 0.6, P.escuro); ctx.restore();

    // frase enorme escrita à mão, em degraus
    const frase = (st.aFrase.trim() || "feliz/aniver/sário").split("/").map((s) => s.trim()).filter(Boolean).slice(0, 4);
    const larg = telao ? W * 0.55 : W * 0.92;
    let tf = telao ? 300 : story ? 380 : 300;
    for (; tf > 60; tf -= 6) {
      ctx.font = "600 " + tf + "px Caveat";
      if (frase.every((l, i) => ctx.measureText(l).width + i * tf * 0.25 <= larg)) break;
    }
    const fx = telao ? W * 0.36 : W * 0.06, lhF = tf * 0.72;
    let fy = telao ? H * 0.42 : foto.y + foto.h * (story ? 0.74 : 0.72);
    ctx.save(); ctx.fillStyle = P.claro; ctx.globalAlpha = 0.92; ctx.textBaseline = "alphabetic";
    ctx.shadowColor = "rgba(0,0,0,.18)"; ctx.shadowBlur = 20;
    frase.forEach((l, i) => {
      ctx.save(); ctx.translate(fx + i * tf * (telao ? 0.18 : 0.25), fy + i * lhF); ctx.rotate(-0.07);
      ctx.font = "600 " + tf + "px Caveat"; ctx.fillText(l, 0, 0); ctx.restore();
    });
    ctx.restore();

    // nome em etiquetas
    const nome = (st.aNome.trim() || "Nome").toUpperCase();
    const linhasNome = nome.includes("/") ? nome.split("/").map((s) => s.trim()).filter(Boolean) : nome.split(/\s+/);
    const tn = telao ? 40 : story ? 46 : 42, nx = telao ? W * 0.035 : W * 0.045;
    let ny = telao ? foto.y + foto.h * 0.55 : foto.y + foto.h * (story ? 0.52 : 0.47);
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    for (const l of linhasNome) {
      ctx.font = "700 " + tn + "px 'Space Mono'"; espac(ctx, 0);
      const w = ctx.measureText(l).width + tn * 0.35;
      ctx.fillStyle = P.meio; ctx.globalAlpha = 0.92; ctx.fillRect(nx, ny, w, tn * 1.1); ctx.globalAlpha = 1;
      ctx.fillStyle = P.claro; ctx.fillText(l, nx + tn * 0.17, ny + tn * 0.58);
      ny += tn * 1.1;
    }

    // versículo pequeno embaixo à esquerda (no telão, embaixo da frase)
    const vx = telao ? W * 0.5 : W * 0.045, vw = telao ? W * 0.3 : W * 0.3;
    const vy0 = telao ? H * 0.86 : foto.y + foto.h + (story ? 70 : 45);
    const tvv = telao ? 22 : story ? 24 : 20;
    ctx.font = "400 " + tvv + "px 'Space Mono'"; espac(ctx, tvv * 0.12);
    const lv = quebrar(ctx, st.aVerso.trim().toUpperCase(), vw);
    ctx.fillStyle = P.claro; ctx.globalAlpha = 0.9; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    let vy = vy0;
    for (const l of lv) { ctx.fillText(l, vx, vy); vy += tvv * 1.35; }
    if (st.aVersoRef.trim()) { ctx.font = "400 " + Math.round(tvv * 0.75) + "px 'Space Mono'"; espac(ctx, tvv * 0.35); ctx.fillText(st.aVersoRef.trim().toUpperCase(), vx, vy); }
    ctx.globalAlpha = 1; espac(ctx, 0);

    // assinatura da igreja embaixo, no centro
    const ys = telao ? H * 0.95 : H - (story ? 120 : 40);
    textoMisto(ctx, "COMUNIDADE *GRAÇA E VIDA*", telao ? W * 0.5 + W * 0.25 : W / 2, ys, telao ? 20 : 22, P.escuro, "center", W * 0.6);
  }

  // Aniversariantes do mês: nome do mês gigante, "Parabéns" em cursiva e a lista em colunas
  function layoutAnivMes(ctx: Ctx, T: Tema, fmt: Formato) {
    const { w: W, h: H } = FORMATOS[fmt];
    const telao = fmt === "telao", story = fmt === "story";
    const m = telao ? 72 : 56, topo = story ? 190 : 44, seguro = story ? 200 : 0, fh = telao ? 120 : 118, ph = telao ? 70 : 74;
    const mesNome = st.aMes ? MESES[+st.aMes.slice(5, 7) - 1] : "";
    barraTopo(ctx, T, "FELIZ · ANIVERSÁRIO · " + (st.aMes ? st.aMes.slice(0, 4) : ""), m, topo, W - m * 2, ph);
    let y = topo + ph + 36;
    const tAlt = titulo(ctx, T, mesNome, m - 6, y, W - m * 2 + 12, telao ? 250 : 300);
    if (st.aTitulo.trim()) {
      const ts = telao ? 150 : 170;
      cursiva(ctx, st.aTitulo.trim(), W - m, y + tAlt + ts * 0.4, ts, T.ouro, "right", -0.06, false);
    }
    y += tAlt + (telao ? 110 : 140);
    const ft = H - seguro - fh, areaH = ft - y - 30;

    const itens = st.aLista.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const mm = l.match(/^(\d{1,2})\s*[-–—.:/]?\s*(.+)$/);
      return mm ? { dia: mm[1].padStart(2, "0"), nome: mm[2].trim() } : { dia: "", nome: l };
    });
    if (!itens.length) {
      ctx.font = "500 34px Montserrat"; ctx.fillStyle = T.tinta; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("Toque em “Puxar do cadastro” ou digite a lista.", W / 2, y + areaH / 2);
      rodape(ctx, T, W, ft, fh, m, !story); return;
    }
    // colunas: até 6 nomes por coluna (8 no story); no telão até 3 colunas
    const porColIdeal = story ? 8 : telao ? 5 : 6;
    const cols = Math.min(telao ? 3 : 2, Math.max(1, Math.ceil(itens.length / porColIdeal)));
    const t = Math.max(16, Math.min(telao ? 44 : 46, Math.floor(areaH / Math.ceil(itens.length / cols) / 1.7)));
    const porCol = Math.ceil(itens.length / cols), lh = Math.min(t * 1.7, areaH / porCol);
    const colW = (W - m * 2 - (cols - 1) * 40) / cols;
    const pillW = t * 2.1, pillH = t * 1.25;
    itens.forEach((it, i) => {
      const c = Math.floor(i / porCol), r = i % porCol;
      const x = m + c * (colW + 40), yy = y + r * lh;
      if (it.dia) {
        contorno(ctx, x, yy, pillW, pillH, pillH * 0.3, T.tinta, 2);
        ctx.font = "600 " + Math.round(t * 0.75) + "px Montserrat"; espac(ctx, 0);
        ctx.fillStyle = T.tinta; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(it.dia, x + pillW / 2, yy + pillH / 2 + 1);
      }
      const nx = x + pillW + t * 0.5, maxW = colW - pillW - t * 0.5;
      let ts = t;
      ctx.font = "600 " + ts + "px Montserrat"; espac(ctx, -0.01 * ts);
      while (ctx.measureText(it.nome).width > maxW && ts > 14) { ts--; ctx.font = "600 " + ts + "px Montserrat"; }
      ctx.fillStyle = T.tinta; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(it.nome, nx, yy + pillH / 2 + 1);
      espac(ctx, 0);
    });
    rodape(ctx, T, W, ft, fh, m, !story);
  }

  function render(ctx: Ctx, fmt: Formato) {
    const { w: W, h: H } = FORMATOS[fmt], T = TEMAS[st.tema] || TEMAS.claro;
    ctx.canvas.width = W; ctx.canvas.height = H;
    ctx.fillStyle = T.fundo; ctx.fillRect(0, 0, W, H);
    if (st.tipo === "versiculo") layoutVersiculo(ctx, T, fmt);
    else if (st.tipo === "devocional") layoutDevocional(ctx, fmt);
    else if (st.tipo === "devocional-foto") layoutDevocionalFoto(ctx, fmt);
    else if (st.tipo === "aniv-mes") layoutAnivMes(ctx, T, fmt);
    else if (st.tipo === "aniv-destaque") layoutAnivDestaque(ctx, fmt);
    else if (st.tipo === "aniv-pessoa") layoutFoto(ctx, T, fmt, { topo: st.aTopo, titulo: st.aTitulo, data: st.aDia, horarios: "", palavra: st.aNome, preletor: "" });
    else layoutFoto(ctx, T, fmt, st);
    if (st.granulado) {
      ctx.save(); ctx.globalAlpha = st.tipo === "devocional" || st.tipo === "aniv-destaque" || st.tipo === "devocional-foto" ? 0.16 : st.tema === "escuro" ? 0.05 : 0.07; ctx.globalCompositeOperation = "overlay";
      ctx.fillStyle = ctx.createPattern(texturaGrao(), "repeat")!; ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  let pedido = 0;
  const desenhar = () => { cancelAnimationFrame(pedido); pedido = requestAnimationFrame(() => render(canvas.getContext("2d")!, st.formato)); };

  /* ----- formulário ----- */
  function preencher() {
    for (const el of Array.from(form.elements) as HTMLInputElement[]) {
      if (!el.name || !(el.name in st) || el.type === "file") continue;
      const v = st[el.name as Chave];
      if (el.type === "checkbox") el.checked = !!v; else el.value = v == null ? "" : String(v);
    }
    $$("[data-so]").forEach((x) => { x.hidden = !x.dataset.so!.split(" ").includes(st.tipo); });
    $$("[data-grupo]").forEach((g) => g.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(st[g.dataset.grupo as Chave] === b.dataset.v))));
    $$("[data-modelo]").forEach((b) => b.setAttribute("aria-pressed", String(st.modelo === b.dataset.modelo)));
    $$("[data-cri-fotos] button").forEach((b) => b.setAttribute("aria-pressed", String(st.foto === b.dataset.v)));
    desenhar();
  }
  function fotoPronta(nome: string | null) {
    st.foto = nome; salvar();
    $$("[data-cri-fotos] button").forEach((b) => b.setAttribute("aria-pressed", String(nome === b.dataset.v)));
    if (!nome) { img.foto = null; desenhar(); return; }
    carregar(FOTOS[nome] || FOTOS.louvor).then((i) => { img.foto = i; desenhar(); }).catch(() => {});
  }
  function aplicarModelo(id: string) {
    const m = MODELOS[id];
    const campos = typeof m.campos === "function" ? m.campos() : m.campos;
    st = { ...st, ...campos, tipo: m.tipo, modelo: id };
    salvar(); preencher();
    if ("foto" in campos) fotoPronta(campos.foto ?? null);
    if (m.tipo === "versiculo" || m.tipo === "devocional" || m.tipo === "devocional-foto") puxarDevocional(true);
    if (m.tipo === "aniv-mes" && !st.aLista.trim()) puxarAniversariantes(true);
  }

  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.name || el.type === "file") return;
    (st as Record<string, unknown>)[el.name] = el.type === "checkbox" ? el.checked : el.value;
    salvar(); desenhar();
  });
  form.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name === "vDia") puxarDevocional(false);
    if (el.name === "aMes") puxarAniversariantes(false);
  });
  sec.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    const mb = alvo.closest<HTMLElement>("[data-modelo]");
    if (mb) { aplicarModelo(mb.dataset.modelo!); return; }
    const fb = alvo.closest<HTMLElement>("[data-cri-fotos] button");
    if (fb) { fotoPronta(fb.dataset.v!); return; }
    const gb = alvo.closest<HTMLElement>("[data-grupo] button");
    if (gb) { (st as Record<string, unknown>)[gb.closest<HTMLElement>("[data-grupo]")!.dataset.grupo!] = gb.dataset.v; salvar(); preencher(); }
  });
  const lerArquivo = (input: HTMLInputElement, cb: (i: HTMLImageElement) => void) => input.addEventListener("change", () => {
    const f = input.files && input.files[0]; if (!f) return;
    carregar(URL.createObjectURL(f)).then(cb).catch(() => alert("Não consegui abrir essa imagem. Tente um JPG ou PNG."));
  });
  lerArquivo($("[data-cri-foto]"), (i) => { img.foto = i; st.foto = null; salvar(); preencher(); });
  lerArquivo($("[data-cri-pessoa]"), (i) => { img.pessoa = i; $("[data-cri-ctrl-pessoa]").hidden = false; $("[data-cri-tirar]").hidden = false; desenhar(); });
  $("[data-cri-tirar]").addEventListener("click", () => {
    img.pessoa = null; $<HTMLInputElement>("[data-cri-pessoa]").value = "";
    $("[data-cri-ctrl-pessoa]").hidden = true; $("[data-cri-tirar]").hidden = true; desenhar();
  });

  /* ----- dados do banco ----- */
  async function puxarDevocional(soSeVazio: boolean) {
    if (soSeVazio && st.vTexto.trim()) return;
    const msg = $("[data-cri-dev-msg]"), dia = st.vDia || hojeISO();
    msg.textContent = "Buscando o Graça Diária de " + dataCurta(dia) + "...";
    type Dev = { titulo?: string; versiculo?: string; versiculo_ref?: string; data?: string; tema?: string | null } | null;
    let dev: Dev = null;
    try { dev = (await api("/admin/criativos/devocional?data=" + dia)).devocional as Dev; }
    catch {
      // painel ainda sem a rota nova: usa o devocional publicado (só até hoje)
      try { const j = await (await fetch(apiPublica + "/?acao=devocional&data=" + dia)).json(); dev = j.devocional && j.devocional.data === dia ? j.devocional : null; } catch { dev = null; }
    }
    if (!dev) { msg.textContent = "Não há Graça Diária agendado para " + dataCurta(dia) + ". Digite o versículo abaixo."; return; }
    st.vTexto = (dev.versiculo || "").trim(); st.vRef = dev.versiculo_ref || ""; st.vTitulo = dev.titulo || ""; st.vTema = dev.tema || "";
    msg.textContent = "Puxado do Graça Diária: " + (dev.titulo || dataCurta(dia)) + ".";
    salvar(); preencher();
  }
  async function puxarAniversariantes(silencioso: boolean) {
    const msg = $("[data-cri-aniv-msg]"), mes = st.aMes || hojeISO().slice(0, 7);
    msg.textContent = "Buscando aniversariantes de " + MESES[+mes.slice(5, 7) - 1] + "...";
    try {
      const linhas = (await api("/admin/criativos/aniversariantes?mes=" + mes)).linhas as { nome: string; dia: number }[];
      st.aLista = linhas.map((l) => String(l.dia).padStart(2, "0") + " - " + l.nome).join("\n");
      msg.textContent = linhas.length ? linhas.length + " aniversariante(s) do cadastro de pessoas." : "Ninguém do cadastro faz aniversário nesse mês.";
      salvar(); preencher();
    } catch {
      msg.textContent = silencioso ? "" : "Não consegui puxar do cadastro agora. Digite a lista abaixo.";
    }
  }
  $("[data-cri-dev]").addEventListener("click", () => puxarDevocional(false));
  $("[data-cri-aniv]").addEventListener("click", () => puxarAniversariantes(false));

  /* ----- baixar ----- */
  const nomeArquivo = (fmt: Formato) => {
    const base = st.tipo === "versiculo" || st.tipo === "devocional" || st.tipo === "devocional-foto" ? "versiculo-" + st.vDia : st.tipo === "aniv-mes" ? "aniversariantes-" + st.aMes : st.tipo === "aniv-pessoa" || st.tipo === "aniv-destaque" ? "aniversario-" + st.aNome : st.titulo;
    return "arte-" + (base || "graca-e-vida").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-") + "-" + fmt + ".png";
  };
  const baixar = (fmt: Formato) => new Promise<void>((ok) => {
    const c = document.createElement("canvas"); render(c.getContext("2d")!, fmt);
    c.toBlob((blob) => {
      if (!blob) return ok();
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nomeArquivo(fmt);
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); ok();
    }, "image/png");
  });
  $("[data-cri-baixar]").addEventListener("click", () => baixar(st.formato));
  $("[data-cri-todos]").addEventListener("click", async () => {
    for (const f of Object.keys(FORMATOS) as Formato[]) { await baixar(f); await new Promise((r) => setTimeout(r, 400)); }
  });

  /* ----- início: espera fontes e logos ----- */
  preencher();
  Promise.all([
    ...["900 100px Montserrat", "800 30px Montserrat", "600 30px Montserrat", "500 30px Montserrat", "italic 500 30px Montserrat", "italic 800 30px Montserrat", "600 60px 'Cormorant Garamond'", "700 60px 'Cormorant Garamond'", "400 100px " + SCRIPT, "600 100px Caveat", "400 30px 'Space Mono'", "700 30px 'Space Mono'"]
      .map((f) => document.fonts.load(f)),
    carregar("/img/logo.png").then((i) => { img.logoClaro = i; }),
    carregar("/img/artes/logo-escuro.png").then((i) => { img.logoEscuro = i; }),
  ].map((p) => p.catch(() => null))).then(() => {
    fotoPronta(st.foto);
    if (st.tipo === "versiculo" || st.tipo === "devocional" || st.tipo === "devocional-foto") puxarDevocional(true);
  });
}
