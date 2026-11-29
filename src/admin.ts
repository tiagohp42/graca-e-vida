/* Painel do ministério (/equipe/) e Gestão da igreja (/gestao/): mesma página, mesmo login (Neon Auth);
   cada endereço mostra só o seu menu. Cadastros, eventos, usuários, pessoas e histórico vêm da API.
   Gerado em js/admin.js por `npm run build`. */
import { createAuthClient, type VanillaBetterAuthClient } from "@neon/auth";

type Config = { NEON_API_URL?: string; NEON_AUTH_URL?: string };
const C: Config = (window as unknown as { CGV_CONFIG?: Config }).CGV_CONFIG || {};
const API = (C.NEON_API_URL || "").replace(/\/$/, "");
// No site oficial o login passa por www.gracaevida.com/api/auth (a Vercel repassa para o Neon Auth):
// assim o cookie da sessão é do próprio site e funciona no Safari/iPhone. O Preview da Vercel usa o mesmo caminho; fora deles, o Neon Auth direto.
const AUTH_URL = /(^|\.)gracaevida\.com$|\.vercel\.app$/.test(location.hostname) ? location.origin + "/api/auth" : (C.NEON_AUTH_URL || "");

// Métodos do Neon Auth usados aqui. token() vem do plugin JWT e admin.* do plugin de admin
// (só funcionam para contas com papel "admin" no Neon Auth, ou seja, o super admin).
type Res = Promise<{ data: unknown; error: { message?: string; status?: number } | null }>;
type AuthAdmin = {
  createUser(b: { email: string; password: string; name: string; role?: string }): Res;
  setRole(b: { userId: string; role: string }): Res;
  setUserPassword(b: { userId: string; newPassword: string }): Res;
  revokeUserSessions(b: { userId: string }): Res;
  banUser(b: { userId: string; banReason?: string }): Res;
  unbanUser(b: { userId: string }): Res;
  removeUser(b: { userId: string }): Res;
};
const auth = createAuthClient(AUTH_URL) as VanillaBetterAuthClient & {
  token(): Promise<{ data: { token: string } | null }>;
};
const authAdmin = (auth as unknown as { admin: AuthAdmin }).admin;

type Perm = { tabelas: string[]; mural: boolean; eventos: boolean; exportar: boolean; usuarios: boolean; devocionais: boolean; pessoas?: boolean };
type Eu = { id: string; email: string; super: boolean; dono: boolean; nivel: string; perm: Perm };
type Linha = Record<string, unknown>;

const NIVEL: Record<string, string> = {
  super: "Super Admin", admin: "Admin", editor: "Editor de conteúdo",
  tesouraria: "Tesouraria", lider: "Líder de célula", midia: "Mídia", conteudo: "Conteúdo (Graça Diária)",
};
const ABAS: Record<string, string> = {
  oracao: "Pedidos de oração", visitantes: "Visitantes", inscricoes: "Inscrições", pessoas: "Pessoas", aniversariantes: "Aniversariantes",
  devocionais: "Graça Diária", eventos: "Eventos", avisos: "Recados da igreja", equipe: "Usuários", historico: "Histórico",
};

/* ---------- endereços: /equipe/<aba>/<id> e /gestao/<aba>/<id> (links diretos para notificações e app) ---------- */
// Gestão da igreja (pessoas, famílias e, depois, escala, financeiro e relatórios) tem endereço e menu próprios
const GESTAO = /^\/gestao(\/|$)/.test(location.pathname);
const BASE = GESTAO ? "/gestao/" : "/equipe/";
const SLUG: Record<string, string> = { oracao: "pedidos", visitantes: "visitantes", inscricoes: "inscricoes", pessoas: "pessoas", aniversariantes: "aniversariantes", eventos: "eventos", avisos: "avisos", devocionais: "graca-diaria", equipe: "usuarios", historico: "historico" };
const DO_SLUG: Record<string, string> = Object.fromEntries(Object.entries(SLUG).map(([k, v]) => [v, k]));
function lerRota(): { aba?: string; id?: string } {
  const m = location.pathname.match(/\/(?:equipe|gestao)\/([a-z-]+)(?:\/(\d+))?/);
  return m ? { aba: DO_SLUG[m[1]], id: m[2] } : {};
}
function marcarRota(a: string, id?: string, trocar = false) {
  const url = BASE + SLUG[a] + "/" + (id ? id + "/" : "");
  if (location.pathname !== url) history[trocar ? "replaceState" : "pushState"](null, "", url);
}

const $ = <T extends HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T>(s)!;
const login = $<HTMLFormElement>("[data-login]");
const painel = $("[data-painel]");
const quem = $("[data-quem]");
const erro = $("[data-erro]");
const status = $("[data-status]");
const tabela = $("[data-tabela]");
const sair = $<HTMLButtonElement>("[data-sair]");
const cadastro = $<HTMLFormElement>("[data-cadastro]");
const erroCadastro = $("[data-erro-cadastro]");
const exportar = $<HTMLButtonElement>("[data-exportar]");
const formEvento = $<HTMLFormElement>("[data-form-evento]");
const formFiltros = $<HTMLFormElement>("[data-filtros]");
const paginacao = $("[data-paginacao]");
const ficha = $<HTMLDialogElement>("[data-ficha]");
let eu: Eu | null = null;
let aba = "";
// Link de cadastro da equipe: /equipe/?convite=...
let convite = new URLSearchParams(location.search).get("convite");

/* ---------- rótulos legíveis (os valores guardados no banco não mudam) ---------- */
const ORIGEM: Record<string, string> = { oracao: "Formulário de oração", visitante: "Cadastro de visitante" };
const ESTADO: Record<string, [string, string]> = {
  aguardando: ["Aguardando aprovação", "aguardando"], no_mural: ["No mural", "mural"],
  retirado: ["Retirado do mural", "retirado"], privado: ["Privado", "privado"],
};
const nomeOuAnonimo = (l: Linha) => (l.anonimo === true || !String(l.nome ?? "").trim() ? "Anônimo" : String(l.nome));
function noMural(l: Linha): string {
  if (l.visibilidade === "Privado") return "Não se aplica";
  if (l.aprovado) return "Sim";
  return l.estado === "retirado" ? "Não (retirado)" : "Aguardando aprovação";
}
const tagEstado = (l: Linha) => { const e = ESTADO[String(l.estado)] || ["—", ""]; return '<span class="tag est-' + e[1] + '">' + e[0] + "</span>"; };

type Col = { k: string; t: string; f?: (l: Linha) => string; longo?: boolean };
const simNao = (k: string) => (l: Linha) => (l[k] ? "Sim" : "—");
const COLUNAS: Record<string, Col[]> = {
  oracao: [
    { k: "criado_em", t: "Quando" },
    { k: "nome", t: "Nome", f: (l) => esc(nomeOuAnonimo(l)) },
    { k: "pedido", t: "Pedido", longo: true },
    { k: "estado", t: "Situação", f: tagEstado },
    { k: "visibilidade", t: "Visibilidade" },
    { k: "aprovado", t: "No mural", f: (l) => esc(noMural(l)) },
    { k: "oracoes", t: "Orações" },
    { k: "origem", t: "Origem", f: (l) => esc(ORIGEM[String(l.origem)] || l.origem) },
  ],
  visitantes: [
    { k: "criado_em", t: "Quando" }, { k: "nome", t: "Nome" }, { k: "whatsapp", t: "WhatsApp" }, { k: "email", t: "E-mail" },
    { k: "bairro", t: "Bairro" }, { k: "origem", t: "Como conheceu" }, { k: "quer_visita", t: "Visita", f: simNao("quer_visita") },
    { k: "quer_celula", t: "Célula", f: simNao("quer_celula") }, { k: "quer_batismo", t: "Batismo", f: simNao("quer_batismo") },
    { k: "quer_jesus", t: "Jesus", f: simNao("quer_jesus") }, { k: "melhor_horario", t: "Melhor horário" },
    { k: "mensagem", t: "Mensagem", longo: true }, { k: "status", t: "Status" },
  ],
  inscricoes: [
    { k: "criado_em", t: "Quando" }, { k: "evento", t: "Evento" }, { k: "nome", t: "Nome" }, { k: "whatsapp", t: "WhatsApp" },
    { k: "email", t: "E-mail" }, { k: "pessoas", t: "Pessoas" }, { k: "obs", t: "Observações", longo: true },
    { k: "confirmado", t: "Confirmado", f: simNao("confirmado") },
  ],
};
// Ficha: todos os campos, com nomes legíveis
const ROTULO: Record<string, string> = {
  id: "Nº", criado_em: "Recebido em", nome: "Nome", anonimo: "Anônimo", autor_publico: "Nome no mural", pedido: "Pedido",
  visibilidade: "Visibilidade", aprovado: "No mural", oracoes: "Orações", origem: "Origem", retirado_em: "Retirado do mural em",
  estado: "Situação", whatsapp: "WhatsApp", email: "E-mail", nascimento: "Nascimento", bairro: "Bairro",
  quer_visita: "Quer visita pastoral", quer_celula: "Quer célula", quer_batismo: "Quer se batizar", quer_jesus: "Quer conhecer Jesus",
  quer_oracao: "Quer oração", endereco: "Endereço", melhor_horario: "Melhor horário", mensagem: "Mensagem",
  consentimento: "Autorizou contato", status: "Status", evento: "Evento", pessoas: "Pessoas", obs: "Observações", confirmado: "Confirmado",
};
const VAZIO_ABA: Record<string, string> = {
  oracao: "Ainda não chegou nenhum pedido de oração.", visitantes: "Ainda não há visitantes cadastrados.", inscricoes: "Ainda não há inscrições.",
};

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
const quando = (v: unknown) => (v ? new Date(String(v)).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "—");
function cel(c: Col, l: Linha): string {
  if (c.f) return c.f(l);
  const v = l[c.k];
  if (c.k.endsWith("_em")) return quando(v);
  if (typeof v === "boolean") return v ? "Sim" : "—";
  return v == null || v === "" ? "—" : esc(v);
}
const vazio = (t: string) => '<p class="msg" style="padding:14px">' + t + "</p>";
function senhaProvisoria(): string {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(r, (n) => a[n % a.length]).join("");
}

// O cliente da Neon põe o JWT em session.token (vem do cabeçalho set-auth-jwt); token() fica de reserva
async function jwt(): Promise<string> {
  try {
    const { data } = await auth.getSession();
    const t = data && "session" in data ? data.session?.token : "";
    if (t && t.split(".").length === 3) return t;
  } catch { /* tenta o outro jeito */ }
  // Logo depois de criar a conta a sessão guardada no navegador vem sem o JWT:
  // busca a sessão de novo direto no Neon Auth (sem cache), que devolve o JWT no cabeçalho.
  try {
    const { data } = await (auth.getSession as (o: unknown) => ReturnType<typeof auth.getSession>)({
      query: { disableCookieCache: "true" },
      fetchOptions: { headers: { "X-Force-Fetch": "1" } },
    });
    const t = data && "session" in data ? data.session?.token : "";
    if (t && t.split(".").length === 3) return t;
  } catch { /* tenta o último jeito */ }
  try { return (await auth.token())?.data?.token || ""; } catch { return ""; }
}

async function api(caminho: string, init: RequestInit = {}) {
  const token = await jwt();
  if (!token) throw Object.assign(new Error("sem-token"), { status: 0 });
  const r = await fetch(API + caminho, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}), Authorization: "Bearer " + token },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw Object.assign(new Error(j.erro || "falha"), { status: r.status, detalhe: j.detalhe || "" });
  return j;
}

// Chama um método de admin do Neon Auth e transforma o erro em exceção
async function naConta(p: Res) {
  const { error } = await p;
  if (error) throw new Error(error.message || "Não foi possível concluir no sistema de login.");
}

/* ---------- abas ---------- */
function abasPermitidas(): string[] {
  const p = eu!.perm;
  if (GESTAO) return p.pessoas ? ["pessoas", "aniversariantes"] : [];
  return [...p.tabelas, ...(p.devocionais ? ["devocionais"] : []), ...(p.eventos ? ["eventos", "avisos"] : []), ...(p.usuarios ? ["equipe"] : []), "historico"];
}
function montarAbas() {
  const lista = abasPermitidas();
  if (!lista.length) {
    document.querySelectorAll<HTMLElement>("[data-sec]").forEach((s) => { s.hidden = true; });
    $("[data-abas]").innerHTML = "";
    status.textContent = GESTAO ? "Sua conta não tem acesso à Gestão da igreja. Use o Painel do ministério." : "Sua conta não tem nenhuma área liberada.";
    return;
  }
  $("[data-abas]").innerHTML = lista.map((a) =>
    '<button class="btn btn-borda btn-sm" type="button" data-aba="' + a + '" aria-pressed="false">' + ABAS[a] + "</button>").join("");
  const r = lerRota();
  const inicial = r.aba && lista.includes(r.aba) ? r.aba : lista[0];
  abrir(inicial, r.aba === inicial ? r.id : undefined, true);
}

function abrir(nova: string, id?: string, trocarUrl = false) {
  const mudou = aba !== nova;
  aba = nova;
  marcarRota(aba, id, trocarUrl);
  document.querySelectorAll("[data-aba]").forEach((x) => x.setAttribute("aria-pressed", String(x.getAttribute("data-aba") === aba)));
  const sec = COLUNAS[aba] ? "tabela" : aba;
  document.querySelectorAll<HTMLElement>("[data-sec]").forEach((s) => { s.hidden = s.dataset.sec !== sec; });
  exportar.hidden = !(COLUNAS[aba] && eu!.perm.exportar);
  status.textContent = "";
  if (COLUNAS[aba]) {
    if (mudou) { formFiltros.reset(); pagina = 1; }
    formFiltros.querySelectorAll<HTMLElement>("[data-so]").forEach((x) => { x.hidden = x.dataset.so !== aba; });
    carregarTabela();
    if (id) abrirFicha(id);
    return;
  }
  if (aba === "pessoas") { if (mudou) { formPes.reset(); pagPes = 1; } carregarPessoas(); if (id) abrirPessoa(id); return; }
  if (aba === "aniversariantes") return carregarAniversariantes();
  if (aba === "devocionais") { formDev.hidden = true; return carregarDevocionais(); }
  if (aba === "eventos") return carregarEventos();
  if (aba === "avisos") return carregarAvisos();
  if (aba === "equipe") return carregarEquipe();
  if (aba === "historico") return carregarHistorico();
}

$("[data-abas]").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-aba]");
  if (b) abrir(b.dataset.aba!);
});
window.addEventListener("popstate", () => {
  if (!eu) return;
  const r = lerRota();
  if (r.aba && abasPermitidas().includes(r.aba)) {
    if (r.aba === aba && COLUNAS[aba]) { if (r.id) abrirFicha(r.id); else if (ficha.open) ficha.close(); }
    else if (r.aba === aba && aba === "pessoas") { if (r.id) abrirPessoa(r.id); else if (dlgPes.open) dlgPes.close(); }
    else abrir(r.aba, r.id, true);
  }
});

/* ---------- cadastros: filtros, páginas, cartões no celular ---------- */
let pagina = 1;
function filtrosQS(): string {
  const fd = new FormData(formFiltros);
  const qs = new URLSearchParams();
  for (const [k, v] of fd.entries()) {
    const campo = formFiltros.elements.namedItem(k) as HTMLElement | null;
    if (String(v).trim() && !(campo?.closest("[data-so]") as HTMLElement | null)?.hidden) qs.set(k, String(v).trim());
  }
  return qs.toString();
}

async function carregarTabela() {
  const filtros = filtrosQS();
  status.textContent = "Carregando…";
  try {
    const j = await api("/admin/" + aba + "?" + filtros + (filtros ? "&" : "") + "pagina=" + pagina);
    const cols = COLUNAS[aba];
    const linhas: Linha[] = j.linhas;
    const acao = aba === "oracao" && eu!.perm.mural;
    tabela.innerHTML = linhas.length === 0 ? vazio(filtros ? "Nenhum registro encontrado com esses filtros." : VAZIO_ABA[aba]) :
      '<table class="cartoes"><thead><tr>' + cols.map((c) => "<th>" + c.t + "</th>").join("") + (acao ? "<th></th>" : "") + "</tr></thead><tbody>" +
      linhas.map((l) => '<tr data-abrir="' + esc(l.id) + '" tabindex="0">' + cols.map((c) =>
        '<td data-rotulo="' + c.t + '" class="' + (c.longo ? "txt" : "") + '">' + cel(c, l) + "</td>").join("") +
        (acao ? '<td class="acoes-linha">' + botaoMural(l) + "</td>" : "") +
        "</tr>").join("") + "</tbody></table>";
    status.textContent = j.total + (j.total === 1 ? " registro" : " registros") + (filtros ? " com esses filtros" : "");
    paginacao.hidden = j.paginas <= 1;
    paginacao.innerHTML = '<button class="btn btn-borda btn-sm" type="button" data-pag="' + (pagina - 1) + '"' + (pagina <= 1 ? " disabled" : "") + ">‹ Anterior</button>" +
      "<span>Página " + j.pagina + " de " + j.paginas + "</span>" +
      '<button class="btn btn-borda btn-sm" type="button" data-pag="' + (pagina + 1) + '"' + (pagina >= j.paginas ? " disabled" : "") + ">Próxima ›</button>";
  } catch (e) {
    status.textContent = "";
    paginacao.hidden = true;
    tabela.innerHTML = '<div class="aviso-erro">' + ((e as { status?: number }).status === 403
      ? "Você não tem acesso a esta aba."
      : 'Não conseguimos carregar agora. Confira sua internet e tente de novo. <button class="btn btn-borda btn-sm" type="button" data-recarregar>Tentar de novo</button>') + "</div>";
  }
}

function botaoMural(l: Linha): string {
  if (l.visibilidade === "Privado") return "";
  return '<button class="btn btn-borda btn-sm" type="button" data-aprovar="' + esc(l.id) + '" data-v="' + (l.aprovado ? "0" : "1") + '">' +
    (l.aprovado ? "Tirar do mural" : "Aprovar") + "</button>";
}

async function mudarMural(id: string, aprovar: boolean): Promise<boolean> {
  const pergunta = aprovar
    ? "Aprovar este pedido? Ele vai aparecer no mural de oração do site."
    : "Tirar este pedido do mural? Ele deixa de aparecer no site.";
  if (!confirm(pergunta)) return false;
  try {
    await api("/admin/oracao/" + id, { method: "POST", body: JSON.stringify({ aprovado: aprovar }) });
    status.textContent = aprovar ? "Pedido aprovado e publicado no mural." : "Pedido retirado do mural.";
    return true;
  } catch { alert("Não conseguimos salvar agora. Tente de novo."); return false; }
}

formFiltros.addEventListener("submit", (e) => { e.preventDefault(); pagina = 1; carregarTabela(); });
formFiltros.addEventListener("reset", () => { setTimeout(() => { if (COLUNAS[aba]) { pagina = 1; carregarTabela(); } }, 0); });
paginacao.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-pag]");
  if (b && !b.disabled) { pagina = +b.dataset.pag!; carregarTabela(); tabela.scrollIntoView({ behavior: "smooth", block: "start" }); }
});

tabela.addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-recarregar]")) return carregarTabela();
  const b = alvo.closest<HTMLButtonElement>("[data-aprovar]");
  if (b) {
    b.disabled = true;
    if (await mudarMural(b.dataset.aprovar!, b.dataset.v === "1")) await carregarTabela();
    else b.disabled = false;
    return;
  }
  const tr = alvo.closest<HTMLElement>("[data-abrir]");
  if (tr && !alvo.closest("a")) abrirFicha(tr.dataset.abrir!);
});
tabela.addEventListener("keydown", (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>("[data-abrir]");
  if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirFicha(tr.dataset.abrir!); }
});

/* ---------- ficha de um registro (abre também pelo link /equipe/<aba>/<id>) ---------- */
async function abrirFicha(id: string) {
  marcarRota(aba, id);
  const corpo = $("[data-ficha-corpo]", ficha);
  corpo.innerHTML = '<p class="msg">Carregando…</p>';
  $("[data-ficha-acoes]", ficha).innerHTML = "";
  if (!ficha.open) ficha.showModal();
  try {
    const { linha: l } = await api("/admin/" + aba + "/" + id);
    const extra: Record<string, string> = aba === "oracao"
      ? { nome: esc(nomeOuAnonimo(l)), estado: tagEstado(l), aprovado: esc(noMural(l)), origem: esc(ORIGEM[String(l.origem)] || l.origem) }
      : {};
    const ocultos = new Set(["id", "anonimo"]);
    corpo.innerHTML = '<p class="msg">' + ABAS[aba] + " · Nº " + esc(l.id) + "</p><dl class=\"ficha-dados\">" +
      Object.keys(l).filter((k) => !ocultos.has(k)).map((k) => {
        const v = extra[k] ?? cel({ k, t: k }, l);
        return "<dt>" + esc(ROTULO[k] || k) + "</dt><dd" + (k === "pedido" || k === "mensagem" || k === "obs" ? ' class="txt"' : "") + ">" + v + "</dd>";
      }).join("") + "</dl>";
    const acoes: string[] = [];
    if (aba === "oracao" && eu!.perm.mural && l.visibilidade !== "Privado") acoes.push(botaoMural(l).replace("btn-borda", "btn-preto"));
    if (aba === "visitantes" && eu!.perm.pessoas) acoes.push('<button class="btn btn-preto btn-sm" type="button" data-para-pessoas="' + esc(l.id) + '">Levar para Pessoas</button>');
    if (eu!.super || eu!.nivel === "admin") acoes.push('<button class="btn btn-borda btn-sm perigo" type="button" data-excluir="' + esc(l.id) + '">Excluir</button>');
    $("[data-ficha-acoes]", ficha).innerHTML = acoes.join("");
  } catch (e) {
    corpo.innerHTML = '<div class="aviso-erro">' + ((e as { status?: number }).status === 404
      ? "Este registro não existe mais ou você não tem acesso a ele."
      : "Não conseguimos abrir agora. Confira sua internet e tente de novo.") + "</div>";
  }
}

function fecharFicha() { if (ficha.open) ficha.close(); }
ficha.addEventListener("close", () => { if (COLUNAS[aba]) marcarRota(aba); });
ficha.addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo === ficha || alvo.closest("[data-ficha-fechar]")) return fecharFicha();
  const ap = alvo.closest<HTMLButtonElement>("[data-aprovar]");
  if (ap && await mudarMural(ap.dataset.aprovar!, ap.dataset.v === "1")) { await abrirFicha(ap.dataset.aprovar!); carregarTabela(); }
  const pp = alvo.closest<HTMLButtonElement>("[data-para-pessoas]");
  if (pp) {
    pp.disabled = true;
    try {
      const j = await api("/admin/pessoas/do-visitante/" + pp.dataset.paraPessoas, { method: "POST" });
      // Pessoas fica na Gestão da igreja (/gestao/): abre a ficha lá
      location.href = "/gestao/pessoas/" + encodeURIComponent(j.id) + "/";
    } catch { pp.disabled = false; alert("Não conseguimos levar para Pessoas agora. Tente de novo."); }
    return;
  }
  const ex = alvo.closest<HTMLButtonElement>("[data-excluir]");
  if (ex && confirm("Excluir este registro de vez? Não dá para desfazer.")) {
    try {
      await api("/admin/" + aba + "/" + ex.dataset.excluir + "/excluir", { method: "POST" });
      fecharFicha(); status.textContent = "Registro excluído."; carregarTabela();
    } catch { alert("Não conseguimos excluir agora. Tente de novo."); }
  }
});

exportar.addEventListener("click", async () => {
  status.textContent = "Gerando CSV…";
  try {
    const filtros = filtrosQS();
    const j = await api("/admin/exportar/" + aba + (filtros ? "?" + filtros : ""), { method: "POST" });
    status.innerHTML = "CSV pronto (" + j.linhas + (j.linhas === 1 ? " linha" : " linhas") + (filtros ? ", com os filtros aplicados" : "") +
      '). <a href="' + esc(j.url) + '" download>Baixar</a> (link vale 10 minutos)';
  } catch { status.textContent = "Não conseguimos exportar agora. Tente de novo."; }
});

/* ---------- sair sozinho depois de 30 minutos sem usar ---------- */
const INATIVO_MS = 30 * 60 * 1000;
let ultimoUso = Date.now();
["click", "keydown", "touchstart", "scroll"].forEach((ev) => window.addEventListener(ev, () => { ultimoUso = Date.now(); }, { passive: true }));
setInterval(async () => {
  if (!eu || Date.now() - ultimoUso < INATIVO_MS) return;
  eu = null;
  try { await auth.signOut(); } catch { /* já saiu */ }
  sessionStorage.setItem("cgv-saiu-inativo", "1");
  location.href = BASE;
}, 60 * 1000);

/* ---------- Graça Diária (compromisso de segunda a sexta; sábado e domingo como postagem extra) ---------- */
type Devocional = {
  id: string; data: string; titulo: string; versiculo_ref: string; versiculo: string; reflexao: string;
  oracao: string | null; pergunta: string | null; desafio: string | null; situacao: string; criado_por: string; atualizado_por: string | null;
  leituras: string | null; quiz_pergunta: string | null; quiz_opcao_a: string | null; quiz_opcao_b: string | null; quiz_opcao_c: string | null;
  quiz_correta: string | null; quiz_explicacao: string | null; tema: string | null; autor: string | null; publicado: boolean;
};
const CAMPOS_DEV = ["titulo", "versiculo_ref", "versiculo", "reflexao", "oracao", "pergunta", "desafio", "leituras",
  "quiz_pergunta", "quiz_opcao_a", "quiz_opcao_b", "quiz_opcao_c", "quiz_correta", "quiz_explicacao", "tema", "autor"] as const;
const formDev = $<HTMLFormElement>("[data-form-dev]");
let devocionais: Devocional[] = [];
let hojeSP = "";
const DIA_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const diaBonito = (iso: string) => { const [a, m, d] = iso.split("-").map(Number); const dt = new Date(Date.UTC(a, m - 1, d)); return DIA_SEMANA[dt.getUTCDay()] + ", " + String(d).padStart(2, "0") + "/" + String(m).padStart(2, "0"); };
function situacaoDev(v?: Devocional): [string, string] {
  if (!v) return ["Vazio", "vazio"];
  if (v.situacao === "rascunho") return ["Rascunho", "aguardando"];
  return v.publicado ? ["Publicado", "mural"] : ["Agendado (6h)", "privado"];
}
// Só os devocionais já escritos: primeiro os próximos (do mais perto ao mais longe), depois os que já passaram
async function carregarDevocionais() {
  status.textContent = "Carregando…";
  try {
    const j = await api("/admin/devocionais");
    devocionais = j.devocionais; hojeSP = j.hoje;
    const proximos = devocionais.filter((v) => v.data >= hojeSP).sort((a, b) => a.data.localeCompare(b.data));
    const passados = devocionais.filter((v) => v.data < hojeSP).sort((a, b) => b.data.localeCompare(a.data));
    const linha = (v: Devocional) => {
      const [t, c] = situacaoDev(v);
      return '<tr data-dev-dia="' + v.data + '" tabindex="0"' + (v.data === hojeSP ? ' class="hoje"' : "") + '><td data-rotulo="Dia">' + diaBonito(v.data) + (v.data === hojeSP ? " · hoje" : "") + (ehFds(v.data) ? " ✨ extra" : "") +
        '</td><td data-rotulo="Situação"><span class="tag est-' + c + '">' + t + '</span></td><td data-rotulo="Título">' + esc(v.titulo) + "</td></tr>";
    };
    $("[data-dev-lista]").innerHTML = passados.length
      ? '<table class="cartoes"><thead><tr><th>Dia</th><th>Situação</th><th>Título</th></tr></thead><tbody>' +
        passados.map(linha).join("") + "</tbody></table>"
      : vazio("Nenhuma Graça Diária publicada ainda.");
    const agendados = proximos.filter((v) => v.situacao === "agendado").length;
    // Programados: de hoje em diante, do mais perto ao mais longe
    const rasc = proximos.length - agendados;
    $("[data-dev-prog-n]").textContent = proximos.length
      ? "· " + agendados + (agendados === 1 ? " agendada" : " agendadas") + (rasc ? " · " + rasc + (rasc === 1 ? " rascunho" : " rascunhos") : "")
      : "";
    $("[data-dev-prog-lista]").innerHTML = proximos.length
      ? proximos.map((v) => {
          const [t, c] = situacaoDev(v);
          return '<li><button type="button" data-dev-dia="' + v.data + '"><span class="qd">' + diaBonito(v.data) + (v.data === hojeSP ? " · hoje" : "") + (ehFds(v.data) ? " ✨" : "") +
            '</span><span class="tag est-' + c + '">' + t + '</span><span class="t">' + esc(v.titulo) + "</span></button></li>";
        }).join("")
      : '<li class="msg">Nenhuma Graça Diária programada. Toque em "Escrever nova Graça Diária" para agendar a próxima.</li>';
    const falta = diasSemDevocional(5);
    $("[data-dev-falta]").hidden = !falta.length;
    $("[data-dev-falta]").innerHTML = falta.length
      ? "Faltam nos próximos dias úteis: " + falta.map((d) => '<button type="button" data-dev-escrever="' + d + '">' + diaCurto(d) + "</button>").join(", ")
      : "";
    pintarCalendario();
    status.textContent = agendados ? agendados + (agendados === 1 ? " Graça Diária agendada" : " Graças Diárias agendadas") + " a partir de hoje." : "";
  } catch { status.textContent = "Não conseguimos carregar a Graça Diária agora. Tente de novo."; }
}
$("[data-dev-nova]").addEventListener("click", () => preencherDev(""));
// Postagem extra: o próximo sábado ou domingo (a partir de hoje) que ainda está livre
function proximoFdsLivre(): string {
  let d = hojeSP;
  for (let i = 0; i < 60; i++, d = somaDias(d, 1)) if (ehFds(d) && !devocionais.some((v) => v.data === d)) return d;
  return "";
}
$("[data-dev-extra]").addEventListener("click", () => preencherDev(proximoFdsLivre()));
// Próximos dias úteis (a partir de hoje) que ainda não têm Graça Diária, até `n` dias
function diasSemDevocional(n: number): string[] {
  const r: string[] = [];
  if (!hojeSP) return r;
  let d = hojeSP;
  for (let i = 0; i < 21 && r.length < n; i++, d = somaDias(d, 1)) {
    const w = diaSemana(d);
    if (w !== 0 && w !== 6 && !devocionais.some((v) => v.data === d)) r.push(d);
  }
  return r;
}
$("[data-dev-prog]").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-dev-dia],[data-dev-escrever]");
  if (b) preencherDev(b.dataset.devDia || b.dataset.devEscrever!);
});

/* Calendário do mês: dias coloridos pela situação (fim de semana = postagem extra); tocar num dia abre o formulário */
let mesCal = "";
const MESES_CAL = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
async function pintarCalendario() {
  if (!mesCal) mesCal = hojeSP.slice(0, 7);
  const [a, m] = mesCal.split("-").map(Number);
  $("[data-cal-mes]").textContent = MESES_CAL[m - 1].charAt(0).toUpperCase() + MESES_CAL[m - 1].slice(1) + " de " + a;
  // Busca o mês inteiro (a lista principal só traz de 2 meses atrás até 1 ano à frente)
  let doMes: Devocional[] = devocionais.filter((v) => v.data.startsWith(mesCal));
  try { doMes = (await api("/admin/devocionais?mes=" + mesCal)).devocionais; } catch { /* usa o que já tem */ }
  const porDia = new Map(doMes.map((v) => [v.data, v]));
  const primeiro = new Date(Date.UTC(a, m - 1, 1)).getUTCDay(), dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  let html = ["D", "S", "T", "Q", "Q", "S", "S"].map((d) => '<span class="sem">' + d + "</span>").join("");
  for (let i = 0; i < primeiro; i++) html += '<span class="cal-dia fora"></span>';
  for (let d = 1; d <= dias; d++) {
    const iso = mesCal + "-" + String(d).padStart(2, "0"), dow = (primeiro + d - 1) % 7, v = porDia.get(iso);
    const fds = dow === 0 || dow === 6;
    const cls = (fds ? "fds " : "") + (!v ? (iso >= hojeSP && !fds ? "vazio" : "") : (v.situacao === "rascunho" ? "ras" : v.publicado ? "pub" : "ag") + (fds ? " extra" : ""));
    const esp = especiaisDoDia(iso);
    const tip = (!v ? (fds ? "Livre para postagem extra" : "Sem Graça Diária") : (fds ? "✨ Extra: " : "") + v.titulo + " (" + situacaoDev(v)[0] + ")") + esp.map((x) => " · " + x.nome).join("");
    html += '<button type="button" class="cal-dia ' + cls + (esp.length ? " esp" : "") + (iso === hojeSP ? " hoje" : "") + '" data-cal-dia="' + iso + '" title="' + esc(tip) + '" aria-label="' + esc(d + ": " + tip) + '">' + d + "</button>";
  }
  $("[data-cal-grade]").innerHTML = html;
  // Datas especiais do mês, com a ideia e um atalho para escrever
  const doMesEsp = datasEspeciais(a).filter((x) => x.dia.startsWith(mesCal));
  $("[data-cal-esp]").hidden = !doMesEsp.length;
  $("[data-cal-esp-lista]").innerHTML = doMesEsp.map((x) =>
    '<li><span class="qd">' + diaCurto(x.dia) + '</span><span><b>' + esc(x.nome) + "</b>" + (x.quando !== x.dia ? " · " + diaCurto(x.quando) : "") + " · tema: " + esc(x.tema) + "</span>" +
    '<span class="ideia">' + esc(x.ideia) + "</span>" +
    (porDia.has(x.dia) ? "" : '<button type="button" data-cal-dia="' + x.dia + '">Escrever neste dia</button>') + "</li>").join("");
}
$("[data-cal-esp-lista]").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cal-dia]");
  if (b) preencherDev(b.dataset.calDia!);
});
$("[data-cal-grade]").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cal-dia]");
  if (!b) return;
  const dia = b.dataset.calDia!;
  if (!devocionais.some((x) => x.data === dia)) {
    try { const extra = (await api("/admin/devocionais?mes=" + dia.slice(0, 7))).devocionais as Devocional[]; extra.forEach((x) => { if (!devocionais.some((y) => y.id === x.id)) devocionais.push(x); }); } catch { /* segue */ }
  }
  preencherDev(dia);
});
const mudarMes = (n: number) => { const [a, m] = mesCal.split("-").map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); mesCal = d.toISOString().slice(0, 7); pintarCalendario(); };
$("[data-cal-ant]").addEventListener("click", () => mudarMes(-1));
$("[data-cal-prox]").addEventListener("click", () => mudarMes(1));

// Tema sugerido pela data na campanha Projeto de Vida 2027 (dá para trocar)
function temaSugerido(iso: string): string {
  if (iso === "2026-12-25") return "Natal";
  if (iso === "2026-12-31") return "Virada";
  if (iso >= "2026-11-30" && iso <= "2026-12-04") return "Escreve a visão";
  if (iso >= "2026-12-07" && iso <= "2026-12-11") return "Família";
  if (iso >= "2026-12-14" && iso <= "2026-12-18") return "Finanças e trabalho";
  if (iso >= "2026-12-21" && iso <= "2026-12-25") return "Ministério e chamado";
  if (iso >= "2026-12-28" && iso <= "2026-12-31") return "Vida pessoal e saúde";
  return "";
}
/* Datas especiais do ano (cristãs e do calendário brasileiro), com sugestão de tema e de texto.
   A Graça Diária sai de segunda a sexta: data no fim de semana vira sugestão para a sexta antes
   (ou a segunda depois, no Advento, que começa no domingo). */
type DataEspecial = { quando: string; dia: string; nome: string; tema: string; ideia: string };
const isoUTC = (d: Date) => d.toISOString().slice(0, 10);
const somaDias = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return isoUTC(d); };
const diaSemana = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay();
function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return ano + "-" + String(mes).padStart(2, "0") + "-" + String(dia).padStart(2, "0");
}
function enesimo(ano: number, mes: number, semana: number, n: number): string {
  const d = new Date(Date.UTC(ano, mes - 1, 1, 12)); let achados = 0;
  while (true) { if (d.getUTCDay() === semana && ++achados === n) return isoUTC(d); d.setUTCDate(d.getUTCDate() + 1); }
}
const dd = (ano: number, mes: number, dia: number) => ano + "-" + String(mes).padStart(2, "0") + "-" + String(dia).padStart(2, "0");
function paraDiaUtil(iso: string, depois = false): string {
  const w = diaSemana(iso);
  if (w === 6) return somaDias(iso, depois ? 2 : -1);
  if (w === 0) return somaDias(iso, depois ? 1 : -2);
  return iso;
}
const cacheEsp = new Map<number, DataEspecial[]>();
function datasEspeciais(ano: number): DataEspecial[] {
  if (cacheEsp.has(ano)) return cacheEsp.get(ano)!;
  const P = pascoa(ano);
  const natal = dd(ano, 12, 25), advento1 = somaDias(natal, -(diaSemana(natal) || 7) - 21);
  const lista: [string, string, string, string, boolean?][] = [
    [dd(ano, 1, 1), "Ano Novo", "Recomeço", "As misericórdias do Senhor se renovam cada manhã (Lamentações 3.22-23)."],
    [dd(ano, 1, 6), "Dia de Reis", "Adoração", "Os magos viajaram para adorar Jesus (Mateus 2.1-11)."],
    [somaDias(P, -47), "Carnaval", "Alegria verdadeira", "Na presença de Deus há plenitude de alegria (Salmo 16.11)."],
    [dd(ano, 3, 8), "Dia Internacional da Mulher", "Mulheres de fé", "Mulheres que marcaram a Bíblia: Débora, Rute, Maria (Provérbios 31.30)."],
    [somaDias(P, -2), "Sexta-feira da Paixão", "A cruz", "Ele foi ferido por nossas transgressões (Isaías 53.5)."],
    [somaDias(P, 1), "Páscoa (segunda depois)", "Ressurreição", "Ele não está aqui, ressuscitou! (Mateus 28.6)."],
    [enesimo(ano, 5, 0, 2), "Dia das Mães", "Mães", "Seus filhos se levantam e a chamam bem-aventurada (Provérbios 31.28)."],
    [somaDias(P, 49), "Pentecostes", "Espírito Santo", "Todos ficaram cheios do Espírito Santo (Atos 2.1-4)."],
    [enesimo(ano, 6, 0, 2), "Dia do Pastor", "Honrar quem cuida", "Obedeçam aos seus líderes, pois cuidam de vocês (Hebreus 13.17)."],
    [dd(ano, 6, 12), "Dia dos Namorados", "Amor que permanece", "O amor é paciente, o amor é bondoso (1 Coríntios 13.4-7)."],
    [enesimo(ano, 8, 0, 2), "Dia dos Pais", "Pais", "O pai que corre ao encontro do filho (Lucas 15.20)."],
    [dd(ano, 9, 1), "Setembro Amarelo", "Vida e esperança", "Por que estás abatida, ó minha alma? Espera em Deus (Salmo 42.11). Lembrar: CVV 188."],
    [dd(ano, 9, 7), "Independência do Brasil", "Orar pelo Brasil", "Orem pelas autoridades, para termos uma vida tranquila (1 Timóteo 2.1-2)."],
    [dd(ano, 10, 12), "Dia das Crianças", "Crianças", "Deixem vir a mim as crianças (Marcos 10.14)."],
    [dd(ano, 10, 31), "Dia da Reforma Protestante", "Somente pela graça", "Pela graça vocês são salvos, por meio da fé (Efésios 2.8-9)."],
    [dd(ano, 11, 2), "Finados", "Esperança eterna", "Eu sou a ressurreição e a vida (João 11.25)."],
    [enesimo(ano, 11, 4, 4), "Dia de Ação de Graças", "Gratidão", "Em tudo deem graças (1 Tessalonicenses 5.18)."],
    [dd(ano, 11, 30), "Dia Nacional do Evangélico", "Luz do mundo", "Vocês são a luz do mundo (Mateus 5.14-16)."],
    [advento1, "1º domingo do Advento", "Advento · Esperança", "O povo que andava em trevas viu uma grande luz (Isaías 9.2).", true],
    [somaDias(advento1, 7), "2º domingo do Advento", "Advento · Paz", "Ele será chamado Príncipe da Paz (Isaías 9.6).", true],
    [enesimo(ano, 12, 0, 2), "Dia da Bíblia", "A Palavra", "Lâmpada para os meus pés é a tua palavra (Salmo 119.105)."],
    [somaDias(advento1, 14), "3º domingo do Advento", "Advento · Alegria", "Eis que vos trago boas-novas de grande alegria (Lucas 2.10).", true],
    [somaDias(advento1, 21), "4º domingo do Advento", "Advento · Amor", "Deus amou o mundo de tal maneira (João 3.16).", true],
    [natal, "Natal", "Natal", "O Verbo se fez carne e habitou entre nós (João 1.14)."],
    [dd(ano, 12, 31), "Virada do ano", "Gratidão pelo ano", "Bendize, ó minha alma, ao Senhor (Salmo 103.2)."],
  ];
  const r = lista.map(([quando, nome, tema, ideia, depois]) => ({ quando, dia: paraDiaUtil(quando, !!depois), nome, tema, ideia }))
    .sort((a, b) => a.dia.localeCompare(b.dia));
  cacheEsp.set(ano, r);
  return r;
}
const especiaisDoDia = (iso: string) => iso ? datasEspeciais(+iso.slice(0, 4)).filter((x) => x.dia === iso) : [];
const diaCurto = (iso: string) => { const d = new Date(iso + "T12:00:00Z"); return ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][d.getUTCDay()] + " " + d.getUTCDate() + "/" + (d.getUTCMonth() + 1); };
function dicaSazonal(iso: string) {
  const el = $("[data-dev-sazonal]"), esp = especiaisDoDia(iso);
  el.hidden = !esp.length;
  el.textContent = esp.map((x) => "Data especial: " + x.nome + (x.quando !== x.dia ? " (" + diaCurto(x.quando) + ")" : "") + ". Ideia: " + x.ideia).join(" ");
}
const temaDoDia = (iso: string) => temaSugerido(iso) || (especiaisDoDia(iso)[0]?.tema ?? "");

// Sábado e domingo não têm Graça Diária: avisa na hora e oferece a sexta antes ou a segunda depois
const ehFds = (iso: string) => !!iso && (diaSemana(iso) === 0 || diaSemana(iso) === 6);
function avisoFds(dia: string) {
  const el = $("[data-dev-fds]");
  el.hidden = !ehFds(dia);
  el.textContent = el.hidden ? "" : "✨ Postagem extra: " + (diaSemana(dia) === 6 ? "sábado" : "domingo") +
    " é livre (o compromisso é de segunda a sexta). Ela também vai ao ar às 6h e não conta para a sequência de leitura.";
}
function msgDev(texto: string, ok = false) {
  const el = $("[data-dev-msg]");
  el.hidden = !texto; el.textContent = texto; el.classList.toggle("ok", ok);
}
(formDev.elements.namedItem("data") as HTMLInputElement).addEventListener("change", (e) => {
  const dia = (e.target as HTMLInputElement).value;
  const tema = formDev.elements.namedItem("tema") as HTMLInputElement, sug = temaDoDia(dia);
  if (sug && !tema.value) tema.value = sug;
  dicaSazonal(dia);
  avisoFds(dia);
  msgDev("");
});

function preencherDev(dia: string) {
  const v = dia ? devocionais.find((x) => x.data === dia) : undefined;
  formDev.reset();
  const f = formDev.elements;
  const set = (n: string, val: unknown) => { (f.namedItem(n) as HTMLInputElement).value = val == null ? "" : String(val); };
  // "Escrever nova" já sugere o próximo dia útil que está faltando
  const diaForm = dia || diasSemDevocional(1)[0] || "";
  set("id", v?.id); set("data", diaForm);
  $("[data-dev-ia-res]").hidden = true;
  if (v) CAMPOS_DEV.forEach((k) => set(k, v[k]));
  else { set("autor", "Felipe Souza"); set("tema", diaForm ? temaDoDia(diaForm) : ""); }
  dicaSazonal(diaForm);
  avisoFds(diaForm);
  msgDev("");
  $("[data-dev-titulo-form]").textContent = !dia ? "Escrever nova Graça Diária" : (v ? "Editar" : "Escrever") + " a Graça Diária de " + diaBonito(dia).toLowerCase();
  $("[data-dev-quem]").textContent = v ? "Escrito por " + v.criado_por + (v.atualizado_por ? " · última edição por " + v.atualizado_por : "") : "";
  $("[data-dev-excluir]").hidden = !v;
  formDev.hidden = false;
  formDev.scrollIntoView({ behavior: "smooth", block: "start" });
}

$("[data-dev-lista]").addEventListener("click", (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>("[data-dev-dia]");
  if (tr) preencherDev(tr.dataset.devDia!);
});
$("[data-dev-lista]").addEventListener("keydown", (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>("[data-dev-dia]");
  if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); preencherDev(tr.dataset.devDia!); }
});

const ERROS_DEV: Record<string, string> = {
  "dia-ocupado": "Já existe uma Graça Diária nesse dia. Escolha outra data ou edite a que já existe.",
  "fim-de-semana": "O servidor ainda não aceita sábado e domingo. Tente de novo em alguns minutos.",
  "faltam-dados": "Preencha data, título, referência, versículo e reflexão.",
  "quiz-incompleto": "No Graça Quiz, preencha as 3 opções e escolha qual é a certa (ou deixe a pergunta vazia).",
};
async function salvarDev(situacao: "rascunho" | "agendado") {
  if (!formDev.reportValidity()) return;
  const fd = new FormData(formDev);
  const dados: Record<string, unknown> = Object.fromEntries(fd.entries());
  dados.situacao = situacao;
  if (situacao === "agendado" && !confirm("Agendar esta " + (ehFds(String(dados.data)) ? "postagem extra" : "Graça Diária") + "? Ela aparece no site em " + diaBonito(String(dados.data)).toLowerCase() + ", às 6h.")) return;
  status.textContent = "Salvando…"; msgDev("");
  try {
    const { id } = await api("/admin/devocionais", { method: "POST", body: JSON.stringify(dados) });
    (formDev.elements.namedItem("id") as HTMLInputElement).value = id;
    const dia = diaBonito(String(dados.data)).toLowerCase();
    const ok = situacao === "agendado"
      ? (String(dados.data) === hojeSP ? "Agendada! ✅ Aparece no site hoje (a partir das 6h)." : "Agendada! ✅ Vai ao ar " + dia + ", às 6h.")
      : "Rascunho salvo. Ainda não aparece no site: quando estiver pronto, toque em Agendar.";
    status.textContent = ok; msgDev(ok, true);
    await carregarDevocionais();
    status.textContent = ok;
  } catch (x) {
    const erro = ERROS_DEV[(x as Error).message] || "Não conseguimos salvar agora. Tente de novo.";
    status.textContent = erro; msgDev(erro);
  }
}
// Preenchimento automático: manda o texto colado para a API (Claude) e preenche o formulário para revisar
const ERROS_IA: Record<string, string> = {
  "ia-sem-chave": "O preenchimento automático ainda não foi configurado. Fale com o responsável pelo site.",
  "texto-curto": "Cole o texto completo do devocional (pelo menos algumas frases).",
  "limite-ia": "Você já usou o preenchimento automático muitas vezes hoje. Tente amanhã ou preencha à mão.",
  "ia-falhou": "Não conseguimos preencher agora. Tente de novo em instantes ou preencha à mão.",
};
$("[data-dev-preencher]").addEventListener("click", async () => {
  const caixa = $<HTMLTextAreaElement>("[data-dev-colar]"), botao = $<HTMLButtonElement>("[data-dev-preencher]"), res = $("[data-dev-ia-res]");
  const texto = caixa.value.trim();
  if (texto.length < 40) { res.hidden = false; res.textContent = ERROS_IA["texto-curto"]; return; }
  const f = formDev.elements;
  const valor = (n: string) => (f.namedItem(n) as HTMLInputElement).value.trim();
  if (CAMPOS_DEV.some((k) => k !== "quiz_correta" && valor(k)) && !confirm("Substituir o que já está escrito no formulário pelo preenchimento automático?")) return;
  botao.disabled = true; botao.textContent = "Preenchendo… (pode levar até 1 minuto)";
  res.hidden = false; res.textContent = "Lendo o texto, corrigindo e montando os campos…";
  try {
    const { campos } = await api("/admin/devocionais/preencher", { method: "POST", body: JSON.stringify({ texto }) });
    CAMPOS_DEV.forEach((k) => { (f.namedItem(k) as HTMLInputElement).value = campos[k] ?? ""; });
    const lista = (titulo: string, itens: string[], cls = "") => itens.length
      ? "<h4>" + titulo + "</h4><ul" + (cls ? ' class="' + cls + '"' : "") + ">" + itens.map((i) => "<li>" + esc(i) + "</li>").join("") + "</ul>" : "";
    res.innerHTML = "<strong>Pronto! Revise os campos abaixo antes de agendar.</strong>" +
      lista("Confira antes de agendar", campos.avisos || [], "aviso-ia") + lista("O que foi corrigido", campos.correcoes || []);
    (f.namedItem("titulo") as HTMLInputElement).scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (x) {
    const e = x as Error & { status?: number; detalhe?: string };
    res.textContent = ERROS_IA[e.message] || ERROS_IA["ia-falhou"];
    // Detalhe técnico em letra pequena, para saber o que aconteceu (ex.: qual provedor caiu)
    const info = document.createElement("small");
    info.style.cssText = "display:block;margin-top:6px;color:#6b5f52";
    info.textContent = "Detalhe: " + (e.detalhe || e.message) + (e.status ? " (código " + e.status + ")" : "");
    res.appendChild(info);
  } finally {
    botao.disabled = false; botao.textContent = "✨ Preencher automaticamente";
  }
});

$("[data-dev-rascunho]").addEventListener("click", () => salvarDev("rascunho"));
formDev.addEventListener("submit", (e) => { e.preventDefault(); salvarDev("agendado"); });
$("[data-dev-cancelar]").addEventListener("click", () => { formDev.hidden = true; });
$("[data-dev-excluir]").addEventListener("click", async () => {
  const id = (formDev.elements.namedItem("id") as HTMLInputElement).value;
  if (!id || !confirm("Excluir esta Graça Diária? Não dá para desfazer.")) return;
  try { await api("/admin/devocionais/" + id + "/excluir", { method: "POST" }); formDev.hidden = true; await carregarDevocionais(); status.textContent = "Excluída."; }
  catch { status.textContent = "Não conseguimos excluir agora."; }
});
// Prévia: mostra como vai ficar no site antes de agendar (sem publicar nada)
$("[data-dev-previa]").addEventListener("click", () => {
  const fd = new FormData(formDev);
  const g = (k: string) => esc(String(fd.get(k) || "").trim());
  const par = (t: string) => t.split(/\n{2,}/).map((p) => "<p>" + p.replace(/\n/g, "<br>") + "</p>").join("");
  const corpo = $("[data-ficha-corpo]", ficha);
  corpo.innerHTML = '<div class="previa-dev"><p class="msg">Prévia · ' + esc(diaBonito(String(fd.get("data") || hojeSP))) + "</p><h3>" + g("titulo") + "</h3>" +
    "<blockquote>“" + g("versiculo") + "”<cite>" + g("versiculo_ref") + " (NVT)</cite></blockquote>" + par(g("reflexao")) +
    (g("oracao") ? "<h4>Oração</h4>" + par(g("oracao")) : "") + (g("pergunta") ? "<h4>Para conversar em família ou na célula</h4><p>" + g("pergunta") + "</p>" : "") +
    (g("desafio") ? "<h4>Desafio do dia</h4><p>" + g("desafio") + "</p>" : "") +
    (g("leituras") ? "<h4>Leituras do dia</h4><ul>" + g("leituras").split(";").map((l) => l.trim()).filter(Boolean).map((l) => "<li>☐ " + l + "</li>").join("") + "</ul>" : "") +
    (g("quiz_pergunta") ? "<h4>Graça Quiz</h4><p>" + g("quiz_pergunta") + "</p><ul>" + (["a", "b", "c"] as const).map((o) =>
      "<li>" + (fd.get("quiz_correta") === o ? "✅ " : "◻️ ") + o.toUpperCase() + ") " + g("quiz_opcao_" + o) + "</li>").join("") + "</ul>" +
      (g("quiz_explicacao") ? "<p><em>" + g("quiz_explicacao") + "</em></p>" : "") : "") + "</div>";
  $("[data-ficha-acoes]", ficha).innerHTML = "";
  if (!ficha.open) ficha.showModal();
});

/* ---------- eventos ---------- */
type Evento = { id: string; titulo: string; descricao: string | null; data: string; horario: string | null; local: string | null; vagas: number | null; publicado: boolean; inscricao: boolean; arte: string | null };
let eventos: Evento[] = [];

async function carregarEventos() {
  try {
    eventos = (await api("/admin/eventos")).eventos;
    const hoje = new Date().toISOString().slice(0, 10);
    $("[data-lista-eventos]").innerHTML = eventos.length === 0 ? vazio("Nenhum evento criado ainda.") :
      "<table><thead><tr><th>Arte</th><th>Evento</th><th>Data</th><th>Situação</th><th></th></tr></thead><tbody>" +
      eventos.map((v) => "<tr><td>" + (v.arte ? '<img class="mini" src="' + esc(v.arte) + '" alt="">' : "—") + "</td><td><b>" + esc(v.titulo) + "</b><br>" +
        esc([v.horario, v.local].filter(Boolean).join(" · ")) + "<br><small>" + (v.inscricao ? "Com inscrição" : "Sem inscrição") + "</small></td><td>" + esc(v.data.split("-").reverse().join("/")) + "</td><td>" +
        (v.data < hoje ? '<span class="tag">Já passou</span>' : v.publicado ? '<span class="tag">No site</span>' : '<span class="tag bloq">Escondido</span>') +
        '</td><td><div class="acoes"><button class="btn btn-borda" type="button" data-ev-editar="' + esc(v.id) + '">Editar</button>' +
        '<button class="btn btn-borda" type="button" data-ev-excluir="' + esc(v.id) + '">Excluir</button></div></td></tr>').join("") +
      "</tbody></table>";
  } catch { status.textContent = "Não conseguimos carregar os eventos agora."; }
}

function limparEvento() {
  formEvento.reset();
  (formEvento.elements.namedItem("id") as HTMLInputElement).value = "";
  $("[data-ev-titulo-form]").textContent = "Novo evento";
  $("[data-ev-cancelar]").hidden = true;
}

formEvento.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(formEvento);
  const arte = fd.get("arte") as File | null;
  if (arte && arte.size > 5 * 1024 * 1024) { status.textContent = "A arte passa de 5 MB. Diminua a imagem e tente de novo."; return; }
  status.textContent = "Salvando…";
  try {
    const { id } = await api("/admin/eventos", {
      method: "POST",
      body: JSON.stringify({
        id: fd.get("id"), titulo: fd.get("titulo"), data: fd.get("data"), horario: fd.get("horario"), local: fd.get("local"),
        vagas: fd.get("vagas"), descricao: fd.get("descricao"), publicado: fd.get("publicado") === "on", inscricao: fd.get("inscricao") === "on",
      }),
    });
    if (arte && arte.size > 0) await api("/admin/eventos/" + id + "/arte", { method: "POST", headers: { "Content-Type": arte.type }, body: arte });
    limparEvento();
    status.textContent = "Evento salvo.";
    await carregarEventos();
  } catch (x) {
    const m = (x as Error).message;
    status.textContent = m === "formato-invalido" ? "A arte precisa ser JPG, PNG ou WebP." : "Não conseguimos salvar o evento agora.";
  }
});

$("[data-ev-cancelar]").addEventListener("click", limparEvento);

$("[data-lista-eventos]").addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  const ed = alvo.closest<HTMLButtonElement>("[data-ev-editar]");
  const ex = alvo.closest<HTMLButtonElement>("[data-ev-excluir]");
  if (ed) {
    const v = eventos.find((x) => x.id === ed.dataset.evEditar)!;
    const f = formEvento.elements;
    const set = (n: string, val: unknown) => { (f.namedItem(n) as HTMLInputElement).value = val == null ? "" : String(val); };
    set("id", v.id); set("titulo", v.titulo); set("data", v.data); set("horario", v.horario); set("local", v.local);
    set("vagas", v.vagas); set("descricao", v.descricao);
    (f.namedItem("publicado") as HTMLInputElement).checked = v.publicado;
    (f.namedItem("inscricao") as HTMLInputElement).checked = v.inscricao;
    $("[data-ev-titulo-form]").textContent = "Editar evento";
    $("[data-ev-cancelar]").hidden = false;
    formEvento.scrollIntoView({ behavior: "smooth" });
  }
  if (ex && confirm("Excluir este evento? Ele sai do site e não dá para desfazer.")) {
    ex.disabled = true;
    await api("/admin/eventos/" + ex.dataset.evExcluir + "/excluir", { method: "POST" }).catch(() => { status.textContent = "Não conseguimos excluir agora."; });
    await carregarEventos();
  }
});

/* ---------- Pessoas e famílias (gestão) ---------- */
const SITUACAO: Record<string, string> = {
  visitante: "Visitante", frequentador: "Frequentador", novo_convertido: "Novo convertido", membro: "Membro",
  afastado: "Afastado", transferido: "Transferido", falecido: "Falecido",
};
const PAPEL: Record<string, string> = { responsavel: "Responsável", conjuge: "Cônjuge", filho: "Filho(a)", outro: "Outro" };
const formPes = $<HTMLFormElement>("[data-pes-filtros]");
const listaPes = $("[data-pes-lista]");
const pagPesNav = $("[data-pes-pag]");
const dlgPes = $<HTMLDialogElement>("[data-pes-dlg]");
const fPes = $<HTMLFormElement>("[data-pes-form]");
const selFamilia = $<HTMLSelectElement>("[data-pes-familias]");
let pagPes = 1;
let familias: { id: string; nome: string; bairro: string | null; endereco: string | null; membros: number }[] = [];
const tagSit = (s: unknown) => '<span class="tag sit-' + esc(s) + '">' + esc(SITUACAO[String(s)] || s) + "</span>";
const zapFormatado = (n: unknown) => {
  const d = String(n ?? "").replace(/^55/, "");
  return d.length >= 10 ? "(" + d.slice(0, 2) + ") " + d.slice(2, -4) + "-" + d.slice(-4) : String(n ?? "");
};
const linkZap = (n: unknown, texto = "") => "https://wa.me/" + String(n ?? "").replace(/\D/g, "") + (texto ? "?text=" + encodeURIComponent(texto) : "");
document.querySelectorAll<HTMLSelectElement>("[data-pes-situacoes]").forEach((sel) => {
  sel.insertAdjacentHTML("beforeend", Object.entries(SITUACAO).map(([v, t]) => '<option value="' + v + '">' + t + "</option>").join(""));
});

async function carregarPessoas() {
  const fd = new FormData(formPes);
  const qs = new URLSearchParams();
  for (const [k, v] of fd.entries()) if (String(v).trim()) qs.set(k, String(v).trim());
  qs.set("pagina", String(pagPes));
  listaPes.innerHTML = '<p class="msg" style="padding:14px">Carregando…</p>';
  try {
    const j = await api("/admin/pessoas?" + qs);
    const filtrando = [...qs.keys()].some((k) => k !== "pagina");
    const total = (j.resumo as { situacao: string; total: number }[]).reduce((s, r) => s + r.total, 0);
    const sit = String(fd.get("situacao") || "");
    $("[data-pes-resumo]").innerHTML = total === 0 ? "" :
      '<button type="button" data-sit="" aria-pressed="' + (sit === "") + '">Todas <b>' + total + "</b></button>" +
      Object.keys(SITUACAO).map((k) => { const r = (j.resumo as { situacao: string; total: number }[]).find((x) => x.situacao === k);
        return r ? '<button type="button" data-sit="' + k + '" aria-pressed="' + (sit === k) + '">' + SITUACAO[k] + " <b>" + r.total + "</b></button>" : ""; }).join("");
    const linhas: Linha[] = j.linhas;
    listaPes.innerHTML = linhas.length === 0
      ? vazio(filtrando ? "Ninguém encontrado com essa busca." : "Ainda não há pessoas cadastradas. Toque em “Cadastrar pessoa” ou leve alguém da aba Visitantes.")
      : '<table class="cartoes"><thead><tr><th>Nome</th><th>Situação</th><th>Idade</th><th>Família</th><th>Bairro</th><th>WhatsApp</th></tr></thead><tbody>' +
        linhas.map((l) => '<tr data-pes-abrir="' + esc(l.id) + '" tabindex="0">' +
          '<td data-rotulo="Nome"><b>' + esc(l.nome) + "</b>" + (l.como_chamar ? " <small>(" + esc(l.como_chamar) + ")</small>" : "") + "</td>" +
          '<td data-rotulo="Situação">' + tagSit(l.situacao) + "</td>" +
          '<td data-rotulo="Idade">' + (l.idade == null ? "—" : esc(l.idade)) + "</td>" +
          '<td data-rotulo="Família">' + (l.familia ? esc(l.familia) + (l.papel_familia ? " <small>· " + esc(PAPEL[String(l.papel_familia)] || "") + "</small>" : "") : "—") + "</td>" +
          '<td data-rotulo="Bairro">' + (l.bairro ? esc(l.bairro) : "—") + "</td>" +
          '<td data-rotulo="WhatsApp" class="zap">' + (l.whatsapp ? esc(zapFormatado(l.whatsapp)) : "—") + "</td></tr>").join("") + "</tbody></table>";
    status.textContent = j.total + (j.total === 1 ? " pessoa" : " pessoas") + (filtrando ? " com essa busca" : "");
    pagPesNav.hidden = j.paginas <= 1;
    pagPesNav.innerHTML = '<button class="btn btn-borda btn-sm" type="button" data-pag="' + (pagPes - 1) + '"' + (pagPes <= 1 ? " disabled" : "") + ">‹ Anterior</button>" +
      "<span>Página " + j.pagina + " de " + j.paginas + "</span>" +
      '<button class="btn btn-borda btn-sm" type="button" data-pag="' + (pagPes + 1) + '"' + (pagPes >= j.paginas ? " disabled" : "") + ">Próxima ›</button>";
  } catch (e) {
    pagPesNav.hidden = true;
    listaPes.innerHTML = '<div class="aviso-erro">' + ((e as { status?: number }).status === 403 ? "Você não tem acesso a esta aba."
      : 'Não conseguimos carregar agora. <button class="btn btn-borda btn-sm" type="button" data-pes-recarregar>Tentar de novo</button>') + "</div>";
  }
}

const NOME_DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" });
let diasAniv = 7;
async function carregarAniversariantes() {
  const caixa = $("[data-aniv]");
  document.querySelectorAll("[data-aniv-dias]").forEach((b) => b.setAttribute("aria-pressed", String(+(b as HTMLElement).dataset.anivDias! === diasAniv)));
  $("[data-aniv-titulo]").textContent = "Aniversariantes dos próximos " + diasAniv + " dias";
  try {
    const j = await api("/admin/pessoas/aniversariantes?dias=" + diasAniv);
    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const amanha = new Date(Date.parse(hoje + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
    const linhas = j.linhas as { id: string; nome: string; como_chamar: string | null; whatsapp: string | null; tipo: string; dia: string; anos: number }[];
    if (!linhas.length) { caixa.innerHTML = '<p class="msg">Ninguém faz aniversário nos próximos ' + diasAniv + ' dias.</p>'; return; }
    caixa.innerHTML = '<ul class="aniv">' + linhas.map((a) => {
      const nome = a.como_chamar || a.nome.split(" ")[0];
      const qd = a.dia === hoje ? "Hoje" : a.dia === amanha ? "Amanhã" : NOME_DIA.format(new Date(a.dia + "T12:00:00Z")).replace(".", "");
      const oque = a.tipo === "nascimento" ? "faz " + a.anos + (a.anos === 1 ? " ano" : " anos")
        : a.tipo === "casamento" ? a.anos + (a.anos === 1 ? " ano" : " anos") + " de casamento"
        : a.anos + (a.anos === 1 ? " ano" : " anos") + " de batismo";
      const msg = a.tipo === "nascimento"
        ? "Feliz aniversário, " + nome + "! 🎉 Que Deus te abençoe muito neste novo ano de vida. Com carinho, Comunidade Graça e Vida."
        : a.tipo === "casamento"
          ? "Feliz aniversário de casamento, " + nome + "! 💛 Que Deus continue abençoando a família de vocês. Com carinho, Comunidade Graça e Vida."
          : "Parabéns, " + nome + "! Hoje faz " + a.anos + (a.anos === 1 ? " ano" : " anos") + " do seu batismo. Que alegria caminhar com você! Comunidade Graça e Vida.";
      return '<li><span class="qd">' + esc(qd) + '</span><span class="quem"><b>' + esc(a.nome) + "</b><small>" + esc(oque) + "</small></span>" +
        (a.whatsapp ? '<a class="btn btn-ouro btn-sm" href="' + esc(linkZap(a.whatsapp, msg)) + '" target="_blank" rel="noopener">Mandar mensagem</a>' : "") +
        '<button class="btn btn-borda btn-sm" type="button" data-pes-abrir="' + esc(a.id) + '">Ver ficha</button></li>';
    }).join("") + "</ul>";
  } catch { caixa.innerHTML = '<p class="msg">Não conseguimos carregar os aniversariantes agora.</p>'; }
}

async function carregarFamilias() {
  familias = (await api("/admin/familias")).familias;
}
function montarFamilias(sel: string) {
  selFamilia.innerHTML = '<option value="">Sem família cadastrada</option><option value="nova">+ Nova família</option>' +
    familias.map((f) => '<option value="' + esc(f.id) + '">' + esc(f.nome) + (f.bairro ? " · " + esc(f.bairro) : "") + " (" + f.membros + ")</option>").join("");
  selFamilia.value = sel;
}
function atualizarFamilia(membros?: Linha[]) {
  const v = selFamilia.value;
  $("[data-pes-nova-fam]", dlgPes).hidden = v !== "nova";
  $("[data-pes-papel]", dlgPes).hidden = v === "";
  const info = $("[data-pes-fam-info]", dlgPes);
  const f = familias.find((x) => x.id === v);
  info.hidden = !f;
  if (f) {
    info.innerHTML = "<b>" + esc(f.nome) + "</b>" + (f.endereco || f.bairro ? "<br>" + esc([f.endereco, f.bairro].filter(Boolean).join(" · ")) : "<br><small>Sem endereço cadastrado.</small>") +
      (membros && membros.length ? "<ul>" + membros.map((m) => '<li><button type="button" data-pes-abrir="' + esc(m.id) + '">' + esc(m.nome) + "</button> · " +
        esc(PAPEL[String(m.papel_familia)] || "—") + (m.idade != null ? ", " + esc(m.idade) + " anos" : "") + " · " + esc(SITUACAO[String(m.situacao)] || "") + "</li>").join("") + "</ul>" : "");
  }
}
function atualizarCasamento() {
  const ec = (fPes.elements.namedItem("estado_civil") as HTMLSelectElement).value;
  $("[data-pes-casamento]", dlgPes).hidden = !ec || ec === "solteiro";
}
selFamilia.addEventListener("change", () => {
  atualizarFamilia();
  if (selFamilia.value === "nova") {
    const sobrenome = (fPes.elements.namedItem("nome") as HTMLInputElement).value.trim().split(/\s+/).slice(-1)[0];
    const fn = fPes.elements.namedItem("fam_nome") as HTMLInputElement;
    if (!fn.value && sobrenome) fn.value = "Família " + sobrenome;
    (fPes.elements.namedItem("papel_familia") as HTMLSelectElement).value = "responsavel";
  }
});
(fPes.elements.namedItem("estado_civil") as HTMLSelectElement).addEventListener("change", atualizarCasamento);

let pesAtual: Linha | null = null;
async function abrirPessoa(id?: string) {
  const erroP = $("[data-pes-erro]", dlgPes);
  erroP.hidden = true;
  fPes.reset();
  pesAtual = null;
  $("[data-pes-titulo]", dlgPes).textContent = id ? "Carregando…" : "Cadastrar pessoa";
  $("[data-pes-sub]", dlgPes).hidden = true;
  $("[data-pes-zap]", dlgPes).hidden = true;
  $("[data-pes-arquivar]", dlgPes).hidden = true;
  (fPes.elements.namedItem("id") as HTMLInputElement).value = "";
  (fPes.elements.namedItem("situacao") as HTMLSelectElement).value = "visitante";
  if (!dlgPes.open) dlgPes.showModal();
  try {
    const [j] = await Promise.all([id ? api("/admin/pessoas/" + id) : Promise.resolve(null), carregarFamilias()]);
    if (!j) {
      marcarRota("pessoas");
      montarFamilias(""); atualizarFamilia(); atualizarCasamento();
      (fPes.elements.namedItem("nome") as HTMLInputElement).focus();
      return;
    }
    marcarRota("pessoas", id);
    const p = j.pessoa as Linha;
    pesAtual = p;
    for (const el of Array.from(fPes.elements) as HTMLInputElement[]) {
      if (!el.name || !(el.name in p) || el.name === "familia_id") continue;
      if (el.type === "checkbox") el.checked = p[el.name] === true;
      else el.value = p[el.name] == null ? "" : el.name === "whatsapp" ? zapFormatado(p[el.name]) : String(p[el.name]);
    }
    montarFamilias(String(p.familia_id || ""));
    if (p.papel_familia) (fPes.elements.namedItem("papel_familia") as HTMLSelectElement).value = String(p.papel_familia);
    atualizarFamilia(j.membros); atualizarCasamento();
    $("[data-pes-titulo]", dlgPes).textContent = String(p.nome);
    const sub = $("[data-pes-sub]", dlgPes);
    sub.hidden = false;
    sub.innerHTML = "Nº " + esc(p.id) + " · " + tagSit(p.situacao) + (p.idade != null ? " · " + esc(p.idade) + " anos" : "") +
      (p.arquivado_em ? ' · <span class="tag bloq">Arquivado</span>' : "") + "<br><small>Cadastrado por " + esc(p.criado_por) + " em " + quando(p.criado_em) +
      (p.visitante_id ? " · veio do formulário de visitante nº " + esc(p.visitante_id) : "") + "</small>";
    const zap = $<HTMLAnchorElement>("[data-pes-zap]", dlgPes);
    if (p.whatsapp) { zap.hidden = false; zap.href = linkZap(p.whatsapp); }
    const arq = $<HTMLButtonElement>("[data-pes-arquivar]", dlgPes);
    arq.hidden = false;
    arq.textContent = p.arquivado_em ? "Reativar" : "Arquivar";
  } catch (e) {
    $("[data-pes-titulo]", dlgPes).textContent = "Ficha da pessoa";
    erroP.hidden = false;
    erroP.textContent = (e as { status?: number }).status === 404 ? "Esta pessoa não existe ou você não tem acesso a ela." : "Não conseguimos abrir agora. Confira sua internet e tente de novo.";
  }
}

const ERROS_PES: Record<string, string> = {
  "faltam-dados": "Escreva o nome completo.",
  "familia-sem-nome": "Dê um nome para a nova família.",
  "familia-nao-encontrada": "Essa família não existe mais. Escolha outra.",
  "data-no-futuro": "Tem uma data no futuro. Confira as datas.",
};
async function salvarPessoa(confirmarDuplicado = false) {
  const erroP = $("[data-pes-erro]", dlgPes);
  erroP.hidden = true;
  const fd = new FormData(fPes);
  const g = (k: string) => String(fd.get(k) || "").trim();
  if (g("nome").length < 2) { erroP.hidden = false; erroP.textContent = ERROS_PES["faltam-dados"]; return; }
  const fam = g("familia_id");
  const corpo: Record<string, unknown> = {
    id: g("id") || undefined, nome: g("nome"), como_chamar: g("como_chamar"), sexo: g("sexo"), nascimento: g("nascimento"),
    whatsapp: g("whatsapp"), email: g("email"), estado_civil: g("estado_civil"), data_casamento: g("data_casamento"),
    familia_id: fam && fam !== "nova" ? fam : null, papel_familia: fam ? g("papel_familia") : null,
    nova_familia: fam === "nova" ? { nome: g("fam_nome"), endereco: g("fam_endereco"), bairro: g("fam_bairro") } : null,
    situacao: g("situacao"), origem: g("origem"), primeira_visita: g("primeira_visita"), data_conversao: g("data_conversao"),
    data_batismo: g("data_batismo"), membro_desde: g("membro_desde"), observacoes: g("observacoes"),
    consentimento: fd.get("consentimento") === "on", confirmar_duplicado: confirmarDuplicado,
  };
  const botao = fPes.querySelector<HTMLButtonElement>("[type=submit]")!;
  botao.disabled = true;
  try {
    const r = await fetch(API + "/admin/pessoas", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + await jwt() }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && j.erro === "possivel-duplicado") {
      const nomes = (j.parecidos as { id: string; nome: string }[]).map((x) => "• " + x.nome + " (nº " + x.id + ")").join("\n");
      if (confirm("Já existe alguém parecido:\n" + nomes + "\n\nToque em OK para cadastrar mesmo assim, ou em Cancelar para abrir a ficha que já existe.")) return salvarPessoa(true);
      return abrirPessoa(j.parecidos[0].id);
    }
    if (!r.ok || j.ok === false) { erroP.hidden = false; erroP.textContent = ERROS_PES[j.erro] || "Não conseguimos salvar agora. Tente de novo."; return; }
    status.textContent = corpo.id ? "Ficha atualizada." : "Pessoa cadastrada.";
    dlgPes.close();
    carregarPessoas(); carregarAniversariantes();
  } catch { erroP.hidden = false; erroP.textContent = "Não conseguimos salvar agora. Confira sua internet e tente de novo."; }
  finally { botao.disabled = false; }
}
fPes.addEventListener("submit", (e) => { e.preventDefault(); salvarPessoa(); });

dlgPes.addEventListener("close", () => { if (aba === "pessoas" || aba === "aniversariantes") marcarRota(aba); });
dlgPes.addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo === dlgPes || alvo.closest("[data-pes-fechar]")) return dlgPes.close();
  const outro = alvo.closest<HTMLElement>("[data-pes-abrir]");
  if (outro) return abrirPessoa(outro.dataset.pesAbrir!);
  if (alvo.closest("[data-pes-arquivar]") && pesAtual) {
    const arquivar = !pesAtual.arquivado_em;
    if (!confirm(arquivar ? "Arquivar esta pessoa? Ela sai da lista e dos aniversariantes, mas nada é apagado. Dá para reativar depois." : "Reativar esta pessoa?")) return;
    try {
      await api("/admin/pessoas/" + pesAtual.id + "/arquivar", { method: "POST", body: JSON.stringify({ arquivar }) });
      dlgPes.close(); status.textContent = arquivar ? "Pessoa arquivada." : "Pessoa reativada.";
      carregarPessoas(); carregarAniversariantes();
    } catch { alert("Não conseguimos salvar agora. Tente de novo."); }
  }
});

$("[data-pes-nova]").addEventListener("click", () => abrirPessoa());
formPes.addEventListener("submit", (e) => { e.preventDefault(); pagPes = 1; carregarPessoas(); });
formPes.addEventListener("reset", () => { setTimeout(() => { pagPes = 1; carregarPessoas(); }, 0); });
formPes.addEventListener("change", (e) => { if ((e.target as HTMLElement).matches("select,[type=checkbox]")) { pagPes = 1; carregarPessoas(); } });
$("[data-pes-resumo]").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-sit]");
  if (!b) return;
  (formPes.elements.namedItem("situacao") as HTMLSelectElement).value = b.dataset.sit!;
  pagPes = 1; carregarPessoas();
});
pagPesNav.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-pag]");
  if (b && !b.disabled) { pagPes = +b.dataset.pag!; carregarPessoas(); listaPes.scrollIntoView({ behavior: "smooth", block: "start" }); }
});
$('[data-sec="aniversariantes"]').addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  const b = alvo.closest<HTMLElement>("[data-pes-abrir]");
  if (b && !alvo.closest("a")) abrirPessoa(b.dataset.pesAbrir!);
  const d = alvo.closest<HTMLButtonElement>("[data-aniv-dias]");
  if (d) { diasAniv = +d.dataset.anivDias!; carregarAniversariantes(); }
});
$('[data-sec="pessoas"]').addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-pes-recarregar]")) return carregarPessoas();
  const tr = alvo.closest<HTMLElement>("[data-pes-abrir]");
  if (tr && !alvo.closest("a")) abrirPessoa(tr.dataset.pesAbrir!);
});
listaPes.addEventListener("keydown", (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>("[data-pes-abrir]");
  if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirPessoa(tr.dataset.pesAbrir!); }
});

/* ---------- avisos do site (faixa na página inicial) ---------- */
type Aviso = { id: string; texto: string; botao_texto: string | null; botao_link: string | null; inicio: string; fim: string; ativo: boolean; no_ar: boolean; criado_por: string };
const formAviso = $<HTMLFormElement>("[data-form-aviso]");
let avisos: Aviso[] = [];
const dataHora = (v: string) => { const [d, h] = v.split("T"); return d.split("-").reverse().join("/") + " " + h; };

async function carregarAvisos() {
  try {
    avisos = (await api("/admin/avisos")).avisos;
    const agora = new Date().toISOString().slice(0, 16);
    $("[data-lista-avisos]").innerHTML = avisos.length === 0 ? vazio("Nenhum aviso criado ainda.") :
      '<table class="cartoes"><thead><tr><th>Aviso</th><th>Período</th><th>Situação</th><th></th></tr></thead><tbody>' +
      avisos.map((v) => '<tr><td data-rotulo="Aviso"><b>' + esc(v.texto) + "</b>" + (v.botao_texto ? "<br><small>Botão: " + esc(v.botao_texto) + " → " + esc(v.botao_link || "") + "</small>" : "") +
        '</td><td data-rotulo="Período">' + esc(dataHora(v.inicio)) + " até " + esc(dataHora(v.fim)) + '</td><td data-rotulo="Situação">' +
        (v.no_ar ? '<span class="tag">No ar</span>' : !v.ativo ? '<span class="tag bloq">Escondido</span>' : v.fim < agora ? '<span class="tag">Encerrado</span>' : '<span class="tag">Agendado</span>') +
        '</td><td><div class="acoes"><button class="btn btn-borda" type="button" data-av-editar="' + esc(v.id) + '">Editar</button>' +
        '<button class="btn btn-borda" type="button" data-av-excluir="' + esc(v.id) + '">Excluir</button></div></td></tr>').join("") +
      "</tbody></table>";
  } catch { status.textContent = "Não conseguimos carregar os avisos agora."; }
}
function limparAviso() {
  formAviso.reset();
  (formAviso.elements.namedItem("id") as HTMLInputElement).value = "";
  $("[data-av-titulo-form]").textContent = "Novo recado";
  $("[data-av-cancelar]").hidden = true;
}
formAviso.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(formAviso);
  status.textContent = "Salvando…";
  try {
    await api("/admin/avisos", {
      method: "POST",
      body: JSON.stringify({ id: fd.get("id"), texto: fd.get("texto"), botao_texto: fd.get("botao_texto"), botao_link: fd.get("botao_link"),
        inicio: fd.get("inicio"), fim: fd.get("fim"), ativo: fd.get("ativo") === "on" }),
    });
    limparAviso();
    status.textContent = "Aviso salvo.";
    await carregarAvisos();
  } catch (x) {
    const m = (x as Error).message;
    status.textContent = m === "link-invalido" ? "O link do botão precisa ser uma página do site (começando com /) ou um endereço https://."
      : m === "faltam-dados" ? "Preencha o texto e quando o aviso termina." : "Não conseguimos salvar o aviso agora.";
  }
});
$("[data-av-cancelar]").addEventListener("click", limparAviso);
$("[data-lista-avisos]").addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  const ed = alvo.closest<HTMLButtonElement>("[data-av-editar]");
  const ex = alvo.closest<HTMLButtonElement>("[data-av-excluir]");
  if (ed) {
    const v = avisos.find((x) => x.id === ed.dataset.avEditar)!;
    const f = formAviso.elements;
    const set = (n: string, val: unknown) => { (f.namedItem(n) as HTMLInputElement).value = val == null ? "" : String(val); };
    set("id", v.id); set("texto", v.texto); set("botao_texto", v.botao_texto); set("botao_link", v.botao_link); set("inicio", v.inicio); set("fim", v.fim);
    (f.namedItem("ativo") as HTMLInputElement).checked = v.ativo;
    $("[data-av-titulo-form]").textContent = "Editar recado";
    $("[data-av-cancelar]").hidden = false;
    formAviso.scrollIntoView({ behavior: "smooth" });
  }
  if (ex && confirm("Excluir este aviso? Ele sai do site na hora.")) {
    ex.disabled = true;
    await api("/admin/avisos/" + ex.dataset.avExcluir + "/excluir", { method: "POST" }).catch(() => { status.textContent = "Não conseguimos excluir agora."; });
    await carregarAvisos();
  }
});

/* ---------- usuários e permissões (só super) ---------- */
type Membro = { email: string; user_id: string; nome: string | null; nivel: string; bloqueado: boolean; adicionado_em: string; ultimo_acesso: string | null };
let membros: Membro[] = [];

function opcoesNivel(sel?: string) {
  return Object.entries(NIVEL).map(([k, t]) => '<option value="' + k + '"' + (k === sel ? " selected" : "") + ">" + t + "</option>").join("");
}

async function carregarEquipe() {
  status.textContent = "Carregando…";
  try {
    const j = await api("/admin/equipe");
    membros = j.membros;
    const linhaDono = (d: { email: string; nome: string | null }) =>
      "<tr><td>" + esc(d.nome) + "</td><td>" + esc(d.email) + '</td><td><span class="tag dono">Super Admin · dono</span></td><td><span class="tag">Ativo</span></td><td>—</td><td></td></tr>';
    $("[data-membros]").innerHTML =
      "<table><thead><tr><th>Nome</th><th>E-mail</th><th>Nível</th><th>Situação</th><th>Último acesso</th><th></th></tr></thead><tbody>" +
      j.donos.map(linhaDono).join("") +
      membros.map((m) => "<tr><td>" + esc(m.nome) + "</td><td>" + esc(m.email) + '</td><td><select data-nivel-de="' + esc(m.user_id) + '">' + opcoesNivel(m.nivel) + "</select></td><td>" +
        (m.bloqueado ? '<span class="tag bloq">Bloqueado</span>' : '<span class="tag">Ativo</span>') + "</td><td>" + quando(m.ultimo_acesso) + "</td>" +
        '<td><div class="acoes" data-uid="' + esc(m.user_id) + '">' +
        '<button class="btn btn-borda" type="button" data-u="senha">Redefinir senha</button>' +
        '<button class="btn btn-borda" type="button" data-u="logout">Forçar logout</button>' +
        (m.bloqueado ? '<button class="btn btn-borda" type="button" data-u="desbloquear">Desbloquear</button>'
          : '<button class="btn btn-borda" type="button" data-u="bloquear">Bloquear</button>') +
        '<button class="btn btn-borda" type="button" data-u="excluir">Excluir</button></div></td></tr>').join("") +
      "</tbody></table>" + (membros.length ? "" : vazio("Ninguém da equipe ainda. Crie um usuário ou um link acima."));
    $("[data-convites]").innerHTML = j.convites.length === 0 ? vazio("Nenhum link criado.") :
      "<table><thead><tr><th>Criado em</th><th>Nível</th><th>Situação</th><th>Vale até</th><th>Usado por</th><th></th></tr></thead><tbody>" +
      j.convites.map((v: Record<string, unknown>) => "<tr><td>" + quando(v.criado_em) + "</td><td>" + esc(NIVEL[String(v.nivel)] || v.nivel) + "</td><td>" + esc(v.situacao) +
        "</td><td>" + quando(v.expira_em) + "</td><td>" + esc(v.usado_por || "—") + "</td><td>" +
        (v.situacao === "Aguardando" ? '<button class="btn btn-borda btn-sm" type="button" data-revogar="' + esc(v.id) + '">Cancelar link</button>' : "") +
        "</td></tr>").join("") + "</tbody></table>";
    status.textContent = "";
  } catch {
    status.textContent = "Não conseguimos carregar os usuários agora.";
  }
}

const formUsuario = $<HTMLFormElement>("[data-form-usuario]");
formUsuario.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(formUsuario);
  const nome = String(fd.get("nome")), email = String(fd.get("email")).trim().toLowerCase();
  const senha = String(fd.get("senha")), nivel = String(fd.get("nivel"));
  const aviso = $("[data-aviso-usuario]");
  aviso.hidden = true;
  status.textContent = "Criando usuário…";
  try {
    const { data, error } = await authAdmin.createUser({ email, password: senha, name: nome, role: nivel === "super" ? "admin" : "user" });
    if (error) throw new Error(/exist/i.test(error.message || "") ? "Já existe uma conta com esse e-mail. Use um link de convite para ela." : error.message);
    const userId = (data as { user: { id: string } }).user.id;
    await api("/admin/equipe/adicionar", { method: "POST", body: JSON.stringify({ user_id: userId, email, nome, nivel }) });
    aviso.innerHTML = "Usuário criado como <b>" + esc(NIVEL[nivel]) + "</b>. Passe para a pessoa:<br>E-mail: <code>" + esc(email) +
      "</code><br>Senha provisória: <code>" + esc(senha) + "</code><br>Endereço: <code>" + esc(location.origin + BASE) + "</code>";
    aviso.hidden = false;
    formUsuario.reset();
    (formUsuario.elements.namedItem("senha") as HTMLInputElement).value = senhaProvisoria();
    status.textContent = "";
    await carregarEquipe();
  } catch (x) { status.textContent = (x as Error).message || "Não conseguimos criar o usuário agora."; }
});

$("[data-membros]").addEventListener("change", async (e) => {
  const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("[data-nivel-de]");
  if (!sel) return;
  const uid = sel.dataset.nivelDe!, antes = membros.find((m) => m.user_id === uid)!.nivel, nivel = sel.value;
  if (!confirm("Mudar o nível de acesso para " + NIVEL[nivel] + "?")) { sel.value = antes; return; }
  sel.disabled = true;
  try {
    // Super Admin precisa do papel "admin" no Neon Auth para gerenciar contas
    if ((nivel === "super") !== (antes === "super")) await naConta(authAdmin.setRole({ userId: uid, role: nivel === "super" ? "admin" : "user" }));
    await api("/admin/equipe/acao", { method: "POST", body: JSON.stringify({ user_id: uid, acao: "nivel", nivel }) });
    status.textContent = "Nível atualizado.";
  } catch (x) { status.textContent = (x as Error).message || "Não conseguimos mudar o nível."; }
  await carregarEquipe();
});

$("[data-membros]").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-u]");
  if (!b) return;
  const uid = b.closest<HTMLElement>("[data-uid]")!.dataset.uid!;
  const m = membros.find((x) => x.user_id === uid)!;
  const acao = b.dataset.u!;
  try {
    if (acao === "senha") {
      const nova = prompt("Senha provisória para " + m.email + " (mínimo 8 caracteres). Todas as sessões dela serão encerradas.", senhaProvisoria());
      if (!nova) return;
      if (nova.length < 8) { status.textContent = "A senha precisa ter pelo menos 8 caracteres."; return; }
      await naConta(authAdmin.setUserPassword({ userId: uid, newPassword: nova }));
      await naConta(authAdmin.revokeUserSessions({ userId: uid }));
      await api("/admin/equipe/acao", { method: "POST", body: JSON.stringify({ user_id: uid, acao }) });
      status.innerHTML = "Senha de " + esc(m.email) + " trocada para <code>" + esc(nova) + "</code>. Passe para a pessoa.";
    } else if (acao === "logout") {
      if (!confirm("Desconectar " + m.email + " de todos os aparelhos agora?")) return;
      await naConta(authAdmin.revokeUserSessions({ userId: uid }));
      await api("/admin/equipe/acao", { method: "POST", body: JSON.stringify({ user_id: uid, acao }) });
      status.textContent = m.email + " foi desconectado.";
    } else if (acao === "bloquear") {
      if (!confirm("Bloquear " + m.email + "? A pessoa sai na hora e não consegue entrar até ser desbloqueada.")) return;
      await naConta(authAdmin.banUser({ userId: uid, banReason: "Bloqueado pela área da equipe" }));
      await api("/admin/equipe/acao", { method: "POST", body: JSON.stringify({ user_id: uid, acao }) });
      status.textContent = m.email + " foi bloqueado.";
    } else if (acao === "desbloquear") {
      await naConta(authAdmin.unbanUser({ userId: uid }));
      await api("/admin/equipe/acao", { method: "POST", body: JSON.stringify({ user_id: uid, acao }) });
      status.textContent = m.email + " foi desbloqueado.";
    } else if (acao === "excluir") {
      if (!confirm("Excluir a conta de " + m.email + "? Isso apaga o login da pessoa e não dá para desfazer.")) return;
      await naConta(authAdmin.removeUser({ userId: uid }));
      await api("/admin/equipe/acao", { method: "POST", body: JSON.stringify({ user_id: uid, acao }) });
      status.textContent = "Conta de " + m.email + " excluída.";
    }
  } catch (x) { status.textContent = (x as Error).message || "Não conseguimos concluir agora."; }
  await carregarEquipe();
});

$("[data-gerar]").addEventListener("click", async () => {
  status.textContent = "";
  try {
    const nivel = $<HTMLSelectElement>("[data-nivel-convite]").value;
    const { token } = await api("/admin/convites", { method: "POST", body: JSON.stringify({ nivel }) });
    $<HTMLInputElement>("[data-link]").value = location.origin + BASE + "?convite=" + encodeURIComponent(token);
    $("[data-novo-link]").hidden = false;
    await carregarEquipe();
  } catch { status.textContent = "Não conseguimos criar o link agora."; }
});

$("[data-copiar]").addEventListener("click", async () => {
  const campo = $<HTMLInputElement>("[data-link]");
  try { await navigator.clipboard.writeText(campo.value); } catch { campo.select(); document.execCommand("copy"); }
  status.textContent = "Link copiado. Mande para a pessoa pelo WhatsApp ou e-mail.";
});

$("[data-convites]").addEventListener("click", async (e) => {
  const rev = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-revogar]");
  if (!rev) return;
  rev.disabled = true;
  await api("/admin/convites/" + rev.dataset.revogar + "/revogar", { method: "POST" }).catch(() => {});
  await carregarEquipe();
});

/* ---------- histórico ---------- */
async function carregarHistorico() {
  status.textContent = "Carregando…";
  try {
    const { linhas } = await api("/admin/historico");
    $("[data-historico]").innerHTML = linhas.length === 0 ? vazio("Nenhuma atividade registrada ainda.") :
      "<table><thead><tr><th>Quando</th><th>Quem</th><th>O que fez</th><th>Em</th></tr></thead><tbody>" +
      linhas.map((l: Record<string, unknown>) => "<tr><td>" + quando(l.quando) + "</td><td>" + esc(l.email) + "</td><td>" + esc(l.acao) +
        "</td><td>" + esc(l.alvo || "—") + "</td></tr>").join("") + "</tbody></table>";
    status.textContent = eu!.super ? "Mostrando as últimas 300 atividades de toda a equipe." : "Mostrando o que você fez.";
  } catch { status.textContent = "Não conseguimos carregar o histórico agora."; }
}

/* ---------- login, cadastro por convite e tela inicial ---------- */
function telaLogin(msg?: string) {
  login.hidden = false;
  cadastro.hidden = true;
  formSenha.hidden = true;
  if (msg) { erro.textContent = msg; erro.hidden = false; }
}

async function mostrar() {
  const { data: s } = await auth.getSession();
  const user = s && "user" in s ? s.user : null;
  painel.hidden = true;
  login.hidden = true;
  formSenha.hidden = true;
  cadastro.hidden = true;
  sair.hidden = !user;
  $("[data-titulo]").classList.toggle("so-login", true);

  if (!user) {
    if (convite) {
      const { valido } = await fetch(API + "/convite?token=" + encodeURIComponent(convite)).then((r) => r.json()).catch(() => ({ valido: false }));
      if (valido) {
        quem.textContent = "Você foi convidado para a equipe. Crie sua conta para entrar.";
        cadastro.hidden = false;
        $("[data-ir-cadastro]").hidden = false;
        return;
      }
      convite = null;
      quem.textContent = "Entre com o e-mail autorizado para ver os cadastros.";
      return telaLogin("Este link de cadastro não vale mais. Peça um novo para quem te convidou.");
    }
    quem.textContent = "Entre com o e-mail autorizado para ver os cadastros.";
    if (sessionStorage.getItem("cgv-saiu-inativo")) {
      sessionStorage.removeItem("cgv-saiu-inativo");
      return telaLogin("Por segurança, você saiu depois de 30 minutos sem usar o painel. Entre de novo.");
    }
    return telaLogin();
  }

  if (convite) {
    // O link só sai do endereço quando o convite foi usado (ou não vale mais); se falhar, dá para tentar de novo
    let usado = true;
    try { await api("/convite/aceitar", { method: "POST", body: JSON.stringify({ token: convite }) }); }
    catch (e) { status.textContent = ""; usado = (e as Error).message === "convite-invalido"; }
    if (usado) {
      convite = null;
      history.replaceState(null, "", BASE);
    }
  }

  let falha = 0;
  eu = null;
  try { eu = (await api("/admin/eu")).admin; } catch (e) { falha = (e as { status?: number }).status ?? -1; }
  if (!eu) {
    quem.textContent = falha === 401 || falha === 403
      ? "A conta " + user.email + " não tem acesso agora. Fale com o responsável pelo site."
      : "Não conseguimos confirmar seu login agora. Clique em Sair, entre de novo e, se continuar, recarregue a página.";
    return;
  }
  $("[data-titulo]").classList.toggle("so-login", false);
  const trocar = $<HTMLAnchorElement>("[data-trocar-area]");
  trocar.hidden = !GESTAO && !eu.perm.pessoas;
  trocar.href = GESTAO ? "/equipe/" : "/gestao/";
  trocar.textContent = GESTAO ? "Painel do ministério" : "Gestão da igreja";
  quem.textContent = "Conectado como " + user.email + " · " + (eu.dono ? "Super Admin (dono)" : NIVEL[eu.nivel] || eu.nivel);
  document.querySelectorAll<HTMLSelectElement>("[data-niveis]").forEach((s) => { s.innerHTML = opcoesNivel("admin"); });
  (formUsuario.elements.namedItem("senha") as HTMLInputElement).value = senhaProvisoria();
  painel.hidden = false;
  montarAbas();
}

login.addEventListener("submit", async (e) => {
  e.preventDefault();
  erro.hidden = true;
  const fd = new FormData(login);
  const { error } = await auth.signIn.email({ email: String(fd.get("email")), password: String(fd.get("senha")) });
  if (error) {
    erro.textContent = error.status === 401 ? "E-mail ou senha incorretos."
      : error.status === 403 ? "Esta conta está bloqueada. Fale com o responsável pelo site."
      : error.message || "Não foi possível entrar.";
    erro.hidden = false;
    return;
  }
  await mostrar();
});

cadastro.addEventListener("submit", async (e) => {
  e.preventDefault();
  erroCadastro.hidden = true;
  const fd = new FormData(cadastro);
  const { error } = await auth.signUp.email({ email: String(fd.get("email")), password: String(fd.get("senha")), name: String(fd.get("nome")) });
  if (error) {
    erroCadastro.textContent = error.status === 422 || /exist/i.test(error.message || "")
      ? "Já existe uma conta com esse e-mail. Clique em \"Já tenho conta\" e entre com ela."
      : error.message || "Não foi possível criar a conta.";
    erroCadastro.hidden = false;
    return;
  }
  // Entra com a conta recém-criada pelo mesmo caminho do login normal (que já traz o JWT)
  await auth.signIn.email({ email: String(fd.get("email")), password: String(fd.get("senha")) }).catch(() => null);
  await mostrar();
});

$("[data-ir-login]").addEventListener("click", () => { cadastro.hidden = true; login.hidden = false; });
$("[data-ir-cadastro]").addEventListener("click", () => { login.hidden = true; cadastro.hidden = false; });
/* Esqueci minha senha: código por e-mail (Neon Auth, e-mail OTP) e senha nova */
type EmailOtp = {
  sendVerificationOtp(b: { email: string; type: "forget-password" }): Res;
  resetPassword(b: { email: string; otp: string; password: string }): Res;
};
const emailOtp = (auth as unknown as { emailOtp: EmailOtp }).emailOtp;
const formSenha = $<HTMLFormElement>("[data-senha]");
const erroSenha = $("[data-erro-senha]");
const passo2 = $("[data-senha-passo2]");
const botaoSenha = $<HTMLButtonElement>("[data-senha-botao]");
function abrirSenha() {
  login.hidden = true; cadastro.hidden = true; formSenha.hidden = false;
  passo2.hidden = true; erroSenha.hidden = true; botaoSenha.textContent = "Enviar código";
  $("[data-senha-msg]").textContent = "Digite o e-mail da sua conta. Vamos mandar um código para você criar uma senha nova.";
  (formSenha.elements.namedItem("email") as HTMLInputElement).value = (login.elements.namedItem("email") as HTMLInputElement).value;
}
$("[data-ir-senha]").addEventListener("click", abrirSenha);
$("[data-senha-voltar]").addEventListener("click", () => telaLogin());
formSenha.addEventListener("submit", async (e) => {
  e.preventDefault();
  erroSenha.hidden = true;
  const campo = (n: string) => (formSenha.elements.namedItem(n) as HTMLInputElement).value.trim();
  const email = campo("email").toLowerCase();
  const falhou = (t: string) => { erroSenha.textContent = t; erroSenha.hidden = false; botaoSenha.disabled = false; };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return falhou("Digite um e-mail válido.");
  botaoSenha.disabled = true;
  if (passo2.hidden) {
    const { error } = await emailOtp.sendVerificationOtp({ email, type: "forget-password" });
    if (error) return falhou(error.message || "Não conseguimos enviar o código agora. Tente de novo.");
    passo2.hidden = false;
    botaoSenha.textContent = "Salvar senha nova e entrar";
    $("[data-senha-msg]").textContent = "Se esse e-mail tiver conta, chegou um código (veja também o spam; o remetente é Neon Auth). Digite o código e a senha nova.";
    botaoSenha.disabled = false;
    (formSenha.elements.namedItem("codigo") as HTMLInputElement).focus();
    return;
  }
  const otp = campo("codigo"), password = (formSenha.elements.namedItem("senha") as HTMLInputElement).value;
  if (!otp) return falhou("Digite o código que chegou no e-mail.");
  if (password.length < 8) return falhou("A senha nova precisa ter pelo menos 8 caracteres.");
  const { error } = await emailOtp.resetPassword({ email, otp, password });
  if (error) return falhou(/otp|code|invalid|expired/i.test(error.message || "") ? "Código errado ou vencido. Confira ou peça outro código." : error.message || "Não foi possível trocar a senha.");
  const r = await auth.signIn.email({ email, password });
  botaoSenha.disabled = false;
  formSenha.reset();
  if (r.error) return telaLogin("Senha trocada! Agora entre com a senha nova.");
  await mostrar();
});

sair.addEventListener("click", async () => { await auth.signOut(); location.reload(); });

if (GESTAO) {
  document.title = "Gestão da igreja · Comunidade Graça e Vida";
  $("[data-area-titulo]").textContent = "Gestão da igreja";
}
mostrar();
