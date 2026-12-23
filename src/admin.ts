/* Painel do ministério (/equipe/) e Gestão da igreja (/gestao/): mesma página, mesmo login (Neon Auth);
   cada endereço mostra só o seu menu. Cadastros, eventos, usuários, pessoas e histórico vêm da API.
   Gerado em js/admin.js por `npm run build`. */
import { createAuthClient, type VanillaBetterAuthClient } from "@neon/auth";
import { iniciarCriativos } from "./criativos";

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

type Perm = { tabelas: string[]; mural: boolean; eventos: boolean; exportar: boolean; usuarios: boolean; devocionais: boolean; pessoas?: boolean; financeiro?: boolean };
type Eu = { id: string; email: string; super: boolean; dono: boolean; nivel: string; perm: Perm };
type Linha = Record<string, unknown>;

const NIVEL: Record<string, string> = {
  super: "Super Admin", admin: "Admin", editor: "Editor de conteúdo",
  tesouraria: "Tesouraria", lider: "Líder de célula", midia: "Mídia", conteudo: "Conteúdo (Graça Diária)",
};
const ABAS: Record<string, string> = {
  oracao: "Pedidos de oração", visitantes: "Visitantes", inscricoes: "Inscrições", pessoas: "Pessoas", jornada: "Jornada", celulas: "Células", escala: "Escala", financeiro: "Financeiro", aniversariantes: "Aniversariantes",
  devocionais: "Graça Diária", eventos: "Eventos", avisos: "Recados da igreja", criativos: "Criativos", fotos: "Banco de fotos", notificacoes: "Notificações", visitas: "Visitas do site", equipe: "Usuários", historico: "Histórico",
};

/* ---------- endereços: /equipe/<aba>/<id> e /gestao/<aba>/<id> (links diretos para notificações e app) ---------- */
// Gestão da igreja (pessoas, famílias e, depois, escala, financeiro e relatórios) tem endereço e menu próprios
const GESTAO = /^\/gestao(\/|$)/.test(location.pathname);
const BASE = GESTAO ? "/gestao/" : "/equipe/";
const SLUG: Record<string, string> = { oracao: "pedidos", visitantes: "visitantes", inscricoes: "inscricoes", pessoas: "pessoas", jornada: "jornada", celulas: "celulas", escala: "escala", financeiro: "financeiro", aniversariantes: "aniversariantes", eventos: "eventos", avisos: "avisos", criativos: "criativos", fotos: "fotos", notificacoes: "notificacoes", visitas: "visitas", devocionais: "graca-diaria", equipe: "usuarios", historico: "historico" };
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
let criativosProntos = false; // o gerador de artes monta a tela uma vez só
function abasPermitidas(): string[] {
  const p = eu!.perm;
  if (GESTAO) return [...(p.pessoas ? ["pessoas", "jornada", "celulas", "escala", "aniversariantes"] : []), ...(p.financeiro ? ["financeiro"] : [])];
  return [...p.tabelas, ...(p.devocionais ? ["devocionais"] : []), ...(p.eventos ? ["eventos", "avisos", "criativos", "fotos"] : []), ...(eu!.super || eu!.nivel === "admin" ? ["visitas"] : []), ...(p.usuarios ? ["notificacoes", "equipe"] : []), "historico"];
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
  if (aba === "jornada") return carregarJornada();
  if (aba === "celulas") return carregarCelulas();
  if (aba === "escala") return carregarEscala();
  if (aba === "financeiro") return carregarFinanceiro();
  if (aba === "devocionais") { formDev.hidden = true; return carregarDevocionais(); }
  if (aba === "eventos") return carregarEventos();
  if (aba === "avisos") return carregarAvisos();
  if (aba === "criativos") { if (!criativosProntos) { criativosProntos = true; iniciarCriativos($('[data-sec="criativos"]'), api, API); } return; }
  if (aba === "fotos") return carregarFotos();
  if (aba === "notificacoes") return carregarNotificacoes();
  if (aba === "visitas") return carregarVisitas();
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

/* ---------- Graça Diária (todos os dias desde 27/12/2026; antes, seg a sex e sábado/domingo como postagem extra) ---------- */
type Devocional = {
  id: string; data: string; titulo: string; versiculo_ref: string; versiculo: string; reflexao: string;
  oracao: string | null; pergunta: string | null; desafio: string | null; situacao: string; criado_por: string; atualizado_por: string | null;
  leituras: string | null; quiz_pergunta: string | null; quiz_opcao_a: string | null; quiz_opcao_b: string | null; quiz_opcao_c: string | null;
  quiz_correta: string | null; quiz_explicacao: string | null; tema: string | null; autor: string | null; versao: string | null; publicado: boolean;
};
const CAMPOS_DEV = ["titulo", "versiculo_ref", "versiculo", "reflexao", "oracao", "pergunta", "desafio", "leituras",
  "quiz_pergunta", "quiz_opcao_a", "quiz_opcao_b", "quiz_opcao_c", "quiz_correta", "quiz_explicacao", "tema", "autor"] as const;
const formDev = $<HTMLFormElement>("[data-form-dev]");
let devocionais: Devocional[] = [];
let hojeSP = "";
// A partir deste dia a Graça Diária sai todos os dias, inclusive sábado e domingo
const INICIO_DIARIO = "2026-12-27";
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
      return '<tr data-dev-dia="' + v.data + '" tabindex="0"' + (v.data === hojeSP ? ' class="hoje"' : "") + '><td data-rotulo="Dia">' + diaBonito(v.data) + (v.data === hojeSP ? " · hoje" : "") + (ehExtra(v.data) ? " ✨ extra" : "") +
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
          return '<li><button type="button" data-dev-dia="' + v.data + '"><span class="qd">' + diaBonito(v.data) + (v.data === hojeSP ? " · hoje" : "") + (ehExtra(v.data) ? " ✨" : "") +
            '</span><span class="tag est-' + c + '">' + t + '</span><span class="t">' + esc(v.titulo) + "</span></button></li>";
        }).join("")
      : '<li class="msg">Nenhuma Graça Diária programada. Toque em "Escrever nova Graça Diária" para agendar a próxima.</li>';
    const falta = diasSemDevocional(5);
    $("[data-dev-falta]").hidden = !falta.length;
    $("[data-dev-falta]").innerHTML = falta.length
      ? "Faltam nos próximos dias: " + falta.map((d) => '<button type="button" data-dev-escrever="' + d + '">' + diaCurto(d) + "</button>").join(", ")
      : "";
    pintarCalendario();
    // "Postar extra (sáb/dom)" só existe até 26/12/2026: depois, sábado e domingo são dias normais
    $("[data-dev-extra]").hidden = !proximoFdsLivre();
    status.textContent = agendados ? agendados + (agendados === 1 ? " Graça Diária agendada" : " Graças Diárias agendadas") + " a partir de hoje." : "";
  } catch { status.textContent = "Não conseguimos carregar a Graça Diária agora. Tente de novo."; }
}
$("[data-dev-nova]").addEventListener("click", () => preencherDev(""));
// Postagem extra (só até 26/12/2026): o próximo sábado ou domingo (a partir de hoje) que ainda está livre
function proximoFdsLivre(): string {
  let d = hojeSP;
  for (let i = 0; i < 60; i++, d = somaDias(d, 1)) if (ehExtra(d) && !devocionais.some((v) => v.data === d)) return d;
  return "";
}
$("[data-dev-extra]").addEventListener("click", () => preencherDev(proximoFdsLivre()));
// Próximos dias (a partir de hoje) que ainda não têm Graça Diária, até `n` dias (antes de 27/12/2026, só seg a sex)
function diasSemDevocional(n: number): string[] {
  const r: string[] = [];
  if (!hojeSP) return r;
  let d = hojeSP;
  for (let i = 0; i < 21 && r.length < n; i++, d = somaDias(d, 1)) {
    if (!ehExtra(d) && !devocionais.some((v) => v.data === d)) r.push(d);
  }
  return r;
}
$("[data-dev-prog]").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-dev-dia],[data-dev-escrever]");
  if (b) preencherDev(b.dataset.devDia || b.dataset.devEscrever!);
});

/* Calendário do mês: dias coloridos pela situação (fim de semana antes de 27/12/2026 = postagem extra); tocar num dia abre o formulário */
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
    const fds = (dow === 0 || dow === 6) && iso < INICIO_DIARIO; // fim de semana só é "extra" antes de 27/12/2026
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
   Desde 27/12/2026 a Graça Diária sai todos os dias, e a data fica no próprio dia. Antes disso, data no fim de semana
   virava sugestão para a sexta antes (ou a segunda depois, no Advento, que começa no domingo). */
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
  if (iso >= INICIO_DIARIO) return iso;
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

// Até 26/12/2026, sábado e domingo eram postagem extra (livre). Desde 27/12/2026, todo dia vale igual.
const ehFds = (iso: string) => !!iso && (diaSemana(iso) === 0 || diaSemana(iso) === 6);
const ehExtra = (iso: string) => ehFds(iso) && iso < INICIO_DIARIO;
function avisoFds(dia: string) {
  const el = $("[data-dev-fds]");
  el.hidden = !ehExtra(dia);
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
  // "Escrever nova" já sugere o próximo dia que está faltando
  const diaForm = dia || diasSemDevocional(1)[0] || "";
  set("id", v?.id); set("data", diaForm);
  $("[data-dev-ia-res]").hidden = true;
  if (v) { CAMPOS_DEV.forEach((k) => set(k, v[k])); set("versao", v.versao); }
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
  if (situacao === "agendado" && !confirm("Agendar esta " + (ehExtra(String(dados.data)) ? "postagem extra" : "Graça Diária") + "? Ela aparece no site em " + diaBonito(String(dados.data)).toLowerCase() + ", às 6h.")) return;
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
    "<blockquote>“" + g("versiculo") + "”<cite>" + g("versiculo_ref") + (g("versao") ? " (" + g("versao") + ")" : "") + "</cite></blockquote>" + par(g("reflexao")) +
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
  $("[data-pes-liga]", dlgPes).hidden = true;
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
    // Onde a pessoa está na jornada e em qual célula (com atalho para abrir)
    const liga = $("[data-pes-liga]", dlgPes);
    const jo = j.jornada as { etapa: string; encerrado: boolean } | null, ce = j.celula as { id: string; nome: string } | null;
    liga.hidden = false;
    liga.innerHTML = "<span>Jornada: " + (jo ? tagEtapa(jo.etapa) + (jo.encerrado ? " (encerrada)" : "") + ' <button type="button" data-liga-jornada>abrir</button>'
      : '<button type="button" data-liga-jornada>acompanhar na Jornada</button>') + "</span>" +
      "<span>Célula: " + (ce ? esc(ce.nome) + ' <button type="button" data-liga-celula="' + esc(ce.id) + '">abrir</button>' : "nenhuma") + "</span>";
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

dlgPes.addEventListener("close", () => { if (["pessoas", "aniversariantes", "jornada", "celulas"].includes(aba)) marcarRota(aba); });
dlgPes.addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo === dlgPes || alvo.closest("[data-pes-fechar]")) return dlgPes.close();
  const outro = alvo.closest<HTMLElement>("[data-pes-abrir]");
  if (outro) return abrirPessoa(outro.dataset.pesAbrir!);
  if (alvo.closest("[data-liga-jornada]") && pesAtual) { const id = String(pesAtual.id); dlgPes.close(); return abrirJornada(id); }
  const lc = alvo.closest<HTMLElement>("[data-liga-celula]");
  if (lc) { dlgPes.close(); return abrirCelula(lc.dataset.ligaCelula); }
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

/* ---------- Gestão: escolher uma pessoa já cadastrada (busca por nome) ---------- */
type Escolha = { id: string; nome: string };
const hojeLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dm = (iso: unknown) => { const s = String(iso || ""); return s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) : ""; };
function picker(caixa: HTMLElement, aoEscolher: (p: Escolha) => void) {
  const q = $<HTMLInputElement>("[data-picker-q]", caixa), res = $("[data-picker-res]", caixa);
  const oculto = caixa.querySelector<HTMLInputElement>("input[type=hidden]");
  let t = 0, seq = 0;
  q.addEventListener("input", () => {
    if (oculto) { oculto.value = ""; q.classList.remove("ok"); }
    clearTimeout(t);
    const termo = q.value.trim();
    if (termo.length < 2) { res.innerHTML = ""; return; }
    t = window.setTimeout(async () => {
      const meu = ++seq;
      try {
        const j = await api("/admin/pessoas?q=" + encodeURIComponent(termo));
        if (meu !== seq) return;
        const ls = j.linhas as Linha[];
        res.innerHTML = ls.length
          ? ls.slice(0, 8).map((l) => '<li><button type="button" data-escolher="' + esc(l.id) + '" data-nome="' + esc(l.nome) + '">' + esc(l.nome) +
              (l.bairro ? " <small>· " + esc(l.bairro) + "</small>" : "") + "</button></li>").join("")
          : '<li class="nada">Ninguém com esse nome em Pessoas. Cadastre primeiro na aba Pessoas.</li>';
      } catch { res.innerHTML = '<li class="nada">Não conseguimos buscar agora.</li>'; }
    }, 250);
  });
  res.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-escolher]");
    if (!b) return;
    res.innerHTML = "";
    const p = { id: b.dataset.escolher!, nome: b.dataset.nome! };
    if (oculto) { oculto.value = p.id; q.value = p.nome; q.classList.add("ok"); } else q.value = "";
    aoEscolher(p);
  });
}
function definirEscolha(caixa: HTMLElement, id: unknown, nome: unknown) {
  const q = $<HTMLInputElement>("[data-picker-q]", caixa), oculto = caixa.querySelector<HTMLInputElement>("input[type=hidden]");
  if (oculto) oculto.value = id ? String(id) : "";
  q.value = id ? String(nome || "") : "";
  q.classList.toggle("ok", !!id);
  $("[data-picker-res]", caixa).innerHTML = "";
}
function msgDlg(el: HTMLElement, texto: string, ok = false) {
  // A mensagem fica fixa logo abaixo do título da janela; some sozinha depois de alguns segundos se for de sucesso
  el.hidden = !texto; el.textContent = texto; el.classList.toggle("ok", ok);
  clearTimeout(Number(el.dataset.t || 0));
  if (texto && ok) el.dataset.t = String(window.setTimeout(() => { el.hidden = true; }, 5000));
}

/* ---------- Gestão: jornada do visitante ---------- */
const ETAPA: Record<string, string> = {
  novo: "Novo", contato_feito: "Contato feito", voltou: "Voltou", em_celula: "Em célula",
  decisao: "Decisão", discipulado: "Discipulado", batismo: "Batismo", integrado: "Integrado",
};
const TIPO_CONTATO: Record<string, string> = { whatsapp: "WhatsApp", ligacao: "Ligação", visita: "Visita", culto: "Veio ao culto", celula: "Foi à célula", outro: "Outro" };
const MOTIVO_FIM: Record<string, string> = {
  integrado: "integrado na igreja", mudou_de_cidade: "mudou de cidade", outra_igreja: "foi para outra igreja",
  sem_interesse: "sem interesse", sem_contato: "sem contato", outro: "outro motivo",
};
const tagEtapa = (e: unknown) => '<span class="tag et et-' + esc(e) + '">' + esc(ETAPA[String(e)] || e) + "</span>";
document.querySelectorAll<HTMLSelectElement>("[data-jor-etapas]").forEach((sel) => {
  sel.insertAdjacentHTML("beforeend", Object.entries(ETAPA).map(([v, t]) => '<option value="' + v + '">' + t + "</option>").join(""));
});
let jorEncerrados = false, jorEtapa = "", jorHoje = "";
let jorLinhas: Linha[] = [];
const jorAtrasado = (l: Linha) => !!l.proximo_em && String(l.proximo_em) < jorHoje;
const jorParado = (l: Linha) => Number(l.dias_parado) >= 14;
async function carregarJornada() {
  const caixa = $("[data-jor-lista]");
  caixa.innerHTML = '<p class="msg">Carregando…</p>';
  try {
    const j = await api("/admin/jornada" + (jorEncerrados ? "?encerrados=1" : ""));
    jorLinhas = j.linhas; jorHoje = j.hoje;
    desenharJornada();
  } catch {
    caixa.innerHTML = '<div class="aviso-erro">Não conseguimos carregar a jornada agora. <button class="btn btn-borda btn-sm" type="button" data-jor-recarregar>Tentar de novo</button></div>';
  }
}
function desenharJornada() {
  const so = $<HTMLInputElement>("[data-jor-atrasados]").checked;
  const cont: Record<string, number> = {};
  jorLinhas.forEach((l) => { cont[String(l.etapa)] = (cont[String(l.etapa)] || 0) + 1; });
  $("[data-jor-resumo]").innerHTML = jorEncerrados || !jorLinhas.length ? "" :
    '<button type="button" data-etapa="" aria-pressed="' + (jorEtapa === "") + '">Todas <b>' + jorLinhas.length + "</b></button>" +
    Object.keys(ETAPA).filter((k) => cont[k]).map((k) => '<button type="button" data-etapa="' + k + '" aria-pressed="' + (jorEtapa === k) + '">' + ETAPA[k] + " <b>" + cont[k] + "</b></button>").join("");
  const ls = jorLinhas.filter((l) => (!jorEtapa || l.etapa === jorEtapa) && (jorEncerrados || !so || jorAtrasado(l) || jorParado(l)));
  const atencao = jorLinhas.filter((l) => jorAtrasado(l) || jorParado(l)).length;
  $("[data-jor-lista]").innerHTML = !ls.length
    ? vazio(jorEncerrados ? "Nenhum acompanhamento encerrado." : jorLinhas.length ? "Ninguém nesse filtro." : "Ninguém em acompanhamento. Toque em “Acompanhar pessoa” ou leve um visitante para Pessoas.")
    : '<ul class="jor-lista">' + ls.map((l) => {
      const dias = Number(l.dias_parado);
      const info = jorEncerrados
        ? "<span>Encerrado em " + esc(dm(l.encerrado_em)) + " · " + esc(MOTIVO_FIM[String(l.motivo_fim)] || "") + "</span>"
        : "<span>👤 " + (l.responsavel ? esc(l.responsavel) : "Sem responsável") + "</span>" +
          (l.proximo_passo || l.proximo_em ? '<span class="' + (jorAtrasado(l) ? "atrasado" : "") + '">➡️ ' + esc(l.proximo_passo || "Próximo passo") +
            (l.proximo_em ? " · até " + esc(dm(l.proximo_em)) + (jorAtrasado(l) ? " (atrasado)" : "") : "") + "</span>" : '<span class="atrasado">Sem próximo passo</span>') +
          '<span class="' + (jorParado(l) ? "atrasado" : "") + '">⏱ ' + (dias === 0 ? "atualizado hoje" : "parado há " + dias + (dias === 1 ? " dia" : " dias")) + "</span>" +
          (l.ultimo_contato ? "<span>Último contato: " + esc(dm(l.ultimo_contato)) + " · " + esc(TIPO_CONTATO[String(l.ultimo_tipo)] || "") + "</span>" : "") +
          (l.celula ? "<span>🏠 " + esc(l.celula) + "</span>" : "");
      return '<li><button class="nome" type="button" data-jor-abrir="' + esc(l.id) + '">' + esc(l.nome) + "</button>" +
        '<div class="acoes">' + tagEtapa(l.etapa) +
        (l.whatsapp ? '<a class="btn btn-borda btn-sm" href="' + esc(linkZap(l.whatsapp)) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") +
        (jorEncerrados ? "" : '<button class="btn btn-ouro btn-sm" type="button" data-jor-contatar="' + esc(l.id) + '">Registrar contato</button>') + "</div>" +
        '<div class="info">' + info + "</div></li>";
    }).join("") + "</ul>";
  status.textContent = jorEncerrados ? "" : jorLinhas.length + (jorLinhas.length === 1 ? " pessoa em acompanhamento" : " pessoas em acompanhamento") +
    (atencao ? " · " + atencao + (atencao === 1 ? " precisa de atenção" : " precisam de atenção") : "");
}
$('[data-sec="jornada"]').addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-jor-recarregar]")) return void carregarJornada();
  const et = alvo.closest<HTMLElement>("[data-etapa]");
  if (et) { jorEtapa = et.dataset.etapa!; return desenharJornada(); }
  const enc = alvo.closest<HTMLButtonElement>("[data-jor-encerrados]");
  if (enc) {
    jorEncerrados = !jorEncerrados; jorEtapa = "";
    enc.setAttribute("aria-pressed", String(jorEncerrados));
    enc.textContent = jorEncerrados ? "Ver em acompanhamento" : "Ver encerrados";
    return void carregarJornada();
  }
  if (alvo.closest("[data-jor-nova]")) return void abrirJornada();
  const ab = alvo.closest<HTMLElement>("[data-jor-abrir]");
  if (ab) return void abrirJornada(ab.dataset.jorAbrir);
  const ct = alvo.closest<HTMLElement>("[data-jor-contatar]");
  if (ct) return void abrirJornada(ct.dataset.jorContatar, true);
});
$("[data-jor-atrasados]").addEventListener("change", desenharJornada);

const dlgJor = $<HTMLDialogElement>("[data-jor-dlg]");
const fJor = $<HTMLFormElement>("[data-jor-form]");
const fCont = $<HTMLFormElement>("[data-jor-contato]");
const erroJor = $("[data-jor-erro]");
const respJor = $("[data-jor-resp]");
let jorId = "";
const ERROS_JOR: Record<string, string> = {
  "responsavel-e-a-pessoa": "A pessoa não pode acompanhar a si mesma. Escolha outra pessoa.",
  "data-no-futuro": "A data do contato não pode ser no futuro.",
  "faltam-dados": "Escolha o que foi feito.",
  "pessoa-nao-encontrada": "Essa pessoa não existe mais em Pessoas.",
};
picker($("[data-jor-escolher]"), (p) => { abrirJornada(p.id); });
picker(respJor, () => {});
async function abrirJornada(id?: string, focarContato = false) {
  jorId = id || "";
  msgDlg(erroJor, "");
  $("[data-jor-escolher]").hidden = !!id;
  $("[data-jor-corpo]").hidden = true;
  $("[data-jor-rodape]").hidden = true;
  $("[data-jor-titulo]").textContent = id ? "Carregando…" : "Acompanhar pessoa";
  if (!dlgJor.open) dlgJor.showModal();
  if (!id) {
    const q = $<HTMLInputElement>("[data-jor-escolher] [data-picker-q]");
    q.value = ""; $("[data-jor-escolher] [data-picker-res]").innerHTML = ""; q.focus();
    return;
  }
  try {
    const j = await api("/admin/jornada/" + id);
    const p = j.pessoa as Linha, jo = j.jornada as Linha | null;
    $("[data-jor-titulo]").textContent = String(p.nome);
    $("[data-jor-sub]").innerHTML = tagSit(p.situacao) + " · " + (jo
      ? tagEtapa(jo.etapa) + (jo.encerrado_em ? " · encerrado em " + esc(dm(jo.encerrado_em)) + " (" + esc(MOTIVO_FIM[String(jo.motivo_fim)] || "") + ")" : "")
      : "ainda não está sendo acompanhada. Escolha a etapa e toque em “Salvar acompanhamento”.");
    fJor.reset(); fCont.reset();
    const campo = (f: HTMLFormElement, n: string) => f.elements.namedItem(n) as HTMLInputElement;
    campo(fJor, "etapa").value = String(jo?.etapa || "novo");
    definirEscolha(respJor, jo?.responsavel_id, jo?.responsavel);
    campo(fJor, "proximo_passo").value = String(jo?.proximo_passo || "");
    campo(fJor, "proximo_em").value = String(jo?.proximo_em || "");
    campo(fCont, "quando").value = hojeLocal();
    campo(fCont, "quando").max = hojeLocal();
    const contatos = j.contatos as Linha[];
    $("[data-jor-hist]").innerHTML = contatos.length ? contatos.map((x) => "<li><b>" + esc(dm(x.quando)) + "</b> " + esc(TIPO_CONTATO[String(x.tipo)] || x.tipo) +
      (x.resumo ? " · " + esc(x.resumo) : "") + (x.etapa_antes !== x.etapa_depois ? " · " + tagEtapa(x.etapa_antes) + " → " + tagEtapa(x.etapa_depois) : "") +
      " <small>(" + esc(x.feito_por) + ")</small></li>").join("") : "<li>Nenhum contato registrado ainda.</li>";
    const zapJ = $<HTMLAnchorElement>("[data-jor-zap]");
    zapJ.hidden = !p.whatsapp;
    if (p.whatsapp) zapJ.href = linkZap(p.whatsapp);
    const motivo = $<HTMLSelectElement>("[data-jor-motivo]");
    motivo.value = ""; motivo.hidden = !jo || !!jo.encerrado_em;
    $("[data-jor-retomar]").hidden = !jo?.encerrado_em;
    $("[data-jor-corpo]").hidden = false;
    $("[data-jor-rodape]").hidden = false;
    if (focarContato) { fCont.scrollIntoView({ block: "center" }); (fCont.elements.namedItem("tipo") as HTMLSelectElement).focus(); }
  } catch (e) {
    $("[data-jor-titulo]").textContent = "Jornada";
    msgDlg(erroJor, (e as { status?: number }).status === 404 ? "Essa pessoa não existe ou você não tem acesso a ela." : "Não conseguimos abrir agora. Tente de novo.");
  }
}
async function salvarJornada() {
  const dados = Object.fromEntries(new FormData(fJor).entries());
  try {
    await api("/admin/jornada/" + jorId, { method: "POST", body: JSON.stringify(dados) });
    await abrirJornada(jorId);
    msgDlg(erroJor, "Acompanhamento salvo.", true);
  } catch (x) { msgDlg(erroJor, ERROS_JOR[(x as Error).message] || "Não conseguimos salvar agora. Tente de novo."); }
}
fJor.addEventListener("submit", (e) => { e.preventDefault(); salvarJornada(); });
fCont.addEventListener("submit", async (e) => {
  e.preventDefault();
  const dados = Object.fromEntries(new FormData(fCont).entries());
  try {
    await api("/admin/jornada/" + jorId + "/contato", { method: "POST", body: JSON.stringify(dados) });
    await abrirJornada(jorId);
    msgDlg(erroJor, "Contato registrado.", true);
  } catch (x) { msgDlg(erroJor, ERROS_JOR[(x as Error).message] || "Não conseguimos registrar agora. Tente de novo."); }
});
$("[data-jor-motivo]").addEventListener("change", async (e) => {
  const sel = e.target as HTMLSelectElement;
  if (!sel.value) return;
  if (!confirm("Encerrar o acompanhamento (" + MOTIVO_FIM[sel.value] + ")? Dá para retomar depois.")) { sel.value = ""; return; }
  try {
    await api("/admin/jornada/" + jorId + "/encerrar", { method: "POST", body: JSON.stringify({ motivo: sel.value }) });
    await abrirJornada(jorId);
    msgDlg(erroJor, "Acompanhamento encerrado.", true);
  } catch { msgDlg(erroJor, "Não conseguimos encerrar agora. Tente de novo."); }
});
$("[data-jor-retomar]").addEventListener("click", () => { salvarJornada(); });
$("[data-jor-ficha]").addEventListener("click", () => { const id = jorId; dlgJor.close(); abrirPessoa(id); });
$("[data-jor-fechar]").addEventListener("click", () => dlgJor.close());
dlgJor.addEventListener("close", () => { if (aba === "jornada") carregarJornada(); });

/* ---------- Gestão: células e relatório semanal ---------- */
const PUBLICO: Record<string, string> = { mista: "Mista", casais: "Casais", jovens: "Jovens", adolescentes: "Adolescentes", mulheres: "Mulheres", homens: "Homens", criancas: "Crianças" };
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
async function carregarCelulas() {
  const caixa = $("[data-cel-lista]");
  caixa.innerHTML = '<p class="msg">Carregando…</p>';
  try {
    const j = await api("/admin/celulas");
    const cs = j.celulas as Linha[], hoje = String(j.hoje);
    const semRel = (c: Linha) => !!c.ativa && (!c.ultima || diasEntre(String(c.ultima), hoje) > 8);
    caixa.innerHTML = !cs.length ? vazio("Nenhuma célula cadastrada. Toque em “Nova célula” para começar.") :
      '<div class="cel-grade">' + cs.map((c) => '<div class="cel-card' + (c.ativa ? "" : " inativa") + '"><h3>' + esc(c.nome) + (c.ativa ? "" : " <small>(inativa)</small>") + "</h3>" +
        '<p><span class="tag">' + esc(PUBLICO[String(c.publico)] || c.publico) + "</span>" +
        (c.dia_semana != null ? " · " + esc(DIA_SEMANA[Number(c.dia_semana)]) : "") + (c.horario ? " · " + esc(c.horario) : "") + (c.bairro ? " · " + esc(c.bairro) : "") + "</p>" +
        "<p>Líder: " + (c.lider ? esc(c.lider) : "<i>sem líder</i>") + "</p>" +
        '<p class="cel-num">' + esc(c.membros) + (Number(c.membros) === 1 ? " membro" : " membros") +
        (c.reunioes_4s ? " · " + esc(c.reunioes_4s) + (Number(c.reunioes_4s) === 1 ? " reunião" : " reuniões") + ", média de " + esc(c.media_presentes ?? 0) + " presentes e " + esc(c.media_visitantes ?? 0) + " visitantes" : "") + "</p>" +
        '<p class="' + (semRel(c) ? "atrasado" : "") + '">' + (c.ultima ? "Último relatório: " + esc(dm(c.ultima)) + (semRel(c) ? " (há " + diasEntre(String(c.ultima), hoje) + " dias)" : "") : (c.ativa ? "Nenhum relatório lançado" : "")) + "</p>" +
        '<div class="acoes">' + (c.ativa ? '<button class="btn btn-ouro btn-sm" type="button" data-cel-lancar-id="' + esc(c.id) + '">Lançar reunião</button>' : "") +
        '<button class="btn btn-borda btn-sm" type="button" data-cel-abrir="' + esc(c.id) + '">Abrir</button></div></div>').join("") + "</div>";
    const ativas = cs.filter((c) => c.ativa), faltam = cs.filter(semRel).length;
    status.textContent = ativas.length + (ativas.length === 1 ? " célula ativa" : " células ativas") + (faltam ? " · " + faltam + " sem relatório nos últimos 8 dias" : "");
  } catch {
    caixa.innerHTML = '<div class="aviso-erro">Não conseguimos carregar as células agora. <button class="btn btn-borda btn-sm" type="button" data-cel-recarregar>Tentar de novo</button></div>';
  }
}
$('[data-sec="celulas"]').addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-cel-recarregar]")) return void carregarCelulas();
  if (alvo.closest("[data-cel-nova]")) return void abrirCelula();
  const l = alvo.closest<HTMLElement>("[data-cel-lancar-id]");
  if (l) return void abrirCelula(l.dataset.celLancarId, true);
  const ab = alvo.closest<HTMLElement>("[data-cel-abrir]");
  if (ab) return void abrirCelula(ab.dataset.celAbrir);
});

const dlgCel = $<HTMLDialogElement>("[data-cel-dlg]");
const fCel = $<HTMLFormElement>("[data-cel-form]");
const fReu = $<HTMLFormElement>("[data-cel-reuniao]");
const erroCel = $("[data-cel-erro]");
const liderCel = $("[data-cel-lider]"), coliderCel = $("[data-cel-colider]");
let celId = "", celDia: number | null = null, celMembros: Linha[] = [];
const ERROS_CEL: Record<string, string> = {
  "faltam-dados": "Dê um nome para a célula.",
  "lider-e-colider-iguais": "Líder e colíder precisam ser pessoas diferentes.",
  "pessoa-nao-encontrada": "O líder ou o colíder não existe mais em Pessoas.",
  "data-no-futuro": "A data da reunião não pode ser no futuro.",
};
picker(liderCel, () => {});
picker(coliderCel, () => {});
picker($("[data-cel-add]"), async (p) => {
  try {
    const pj = await api("/admin/pessoas/" + p.id);
    const atual = pj.celula as { id: string; nome: string } | null;
    if (atual && atual.id === celId) { msgDlg(erroCel, p.nome + " já está nesta célula."); return; }
    if (atual && !confirm(p.nome + " está na célula “" + atual.nome + "”. Trocar para esta?")) return;
    await api("/admin/celulas/" + celId + "/membros", { method: "POST", body: JSON.stringify({ pessoa_id: p.id }) });
    await abrirCelula(celId);
    msgDlg(erroCel, p.nome + (atual ? " trocou de célula." : " entrou na célula."), true);
  } catch { msgDlg(erroCel, "Não conseguimos adicionar agora. Tente de novo."); }
});
async function abrirCelula(id?: string, lancar = false) {
  celId = id || "";
  msgDlg(erroCel, "");
  $("[data-cel-reuniao-bloco]").hidden = true;
  $("[data-cel-principal]").hidden = false;
  $("[data-cel-extra]").hidden = true;
  fCel.reset();
  definirEscolha(liderCel, "", ""); definirEscolha(coliderCel, "", "");
  $("[data-cel-titulo]").textContent = id ? "Carregando…" : "Nova célula";
  if (!dlgCel.open) dlgCel.showModal();
  if (!id) { (fCel.elements.namedItem("nome") as HTMLInputElement).focus(); return; }
  try {
    const j = await api("/admin/celulas/" + id);
    const c = j.celula as Linha;
    const campo = (n: string) => fCel.elements.namedItem(n) as HTMLInputElement;
    for (const k of ["id", "nome", "horario", "publico", "anfitriao", "bairro", "endereco", "observacoes"]) campo(k).value = c[k] == null ? "" : String(c[k]);
    campo("dia_semana").value = c.dia_semana == null ? "" : String(c.dia_semana);
    campo("ativa").checked = c.ativa === true;
    definirEscolha(liderCel, c.lider_id, c.lider); definirEscolha(coliderCel, c.colider_id, c.colider);
    celDia = c.dia_semana == null ? null : Number(c.dia_semana);
    celMembros = j.membros as Linha[];
    $("[data-cel-titulo]").textContent = String(c.nome);
    $("[data-cel-n]").textContent = "(" + celMembros.length + ")";
    $("[data-cel-membros]").innerHTML = celMembros.length ? celMembros.map((m) => "<li><b>" + esc(m.nome) + "</b> " + tagSit(m.situacao) +
      " <small>desde " + esc(dm(m.desde)) + '</small><span class="esp"></span>' +
      (m.whatsapp ? '<a href="' + esc(linkZap(m.whatsapp)) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") +
      '<button type="button" data-cel-tirar="' + esc(m.id) + '" data-nome="' + esc(m.nome) + '">Tirar da célula</button></li>').join("")
      : "<li>Ninguém ainda. Adicione abaixo.</li>";
    const rs = j.reunioes as Linha[];
    $("[data-cel-reunioes]").innerHTML = rs.length ? rs.map((r) => "<li><b>" + esc(dm(r.data)) + "</b> " +
      (r.aconteceu ? esc(r.presentes) + " presentes · " + esc(r.visitantes) + " visitantes" + (r.tema ? " · " + esc(r.tema) : "") : "<i>não teve reunião</i>") +
      '<span class="esp"></span><button type="button" data-cel-editar="' + esc(r.data) + '">Corrigir</button></li>').join("")
      : "<li>Nenhuma reunião lançada ainda.</li>";
    $("[data-cel-extra]").hidden = false;
    if (lancar) abrirReuniao();
  } catch (e) {
    $("[data-cel-titulo]").textContent = "Célula";
    msgDlg(erroCel, (e as { status?: number }).status === 404 ? "Essa célula não existe mais." : "Não conseguimos abrir agora. Tente de novo.");
  }
}
// Data sugerida: o último dia da semana da célula até hoje (ou hoje, se a célula não tem dia definido)
function ultimaReuniao(): string {
  const hoje = hojeLocal();
  if (celDia == null) return hoje;
  const d = new Date(hoje + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() - celDia + 7) % 7));
  return d.toISOString().slice(0, 10);
}
function contarPresenca() {
  const marcados = fReu.querySelectorAll("input[name=presente]:checked").length;
  $("[data-cel-conta]").textContent = "(" + marcados + " de " + celMembros.length + ")";
}
async function carregarReuniao(dia: string) {
  const campo = (n: string) => fReu.elements.namedItem(n) as HTMLInputElement;
  $("[data-cel-lista-presenca]").innerHTML = celMembros.length
    ? celMembros.map((m) => '<label><input type="checkbox" name="presente" value="' + esc(m.id) + '"> ' + esc(m.como_chamar || m.nome) + "</label>").join("")
    : '<p class="msg">A célula ainda não tem membros. Adicione os membros primeiro.</p>';
  try {
    const j = await api("/admin/celulas/" + celId + "/reuniao?data=" + dia);
    const r = j.reuniao as Linha | null;
    campo("aconteceu").checked = r ? r.aconteceu === true : true;
    campo("visitantes").value = r ? String(r.visitantes) : "0";
    campo("tema").value = r?.tema ? String(r.tema) : "";
    campo("observacoes").value = r?.observacoes ? String(r.observacoes) : "";
    const presentes = new Set(j.presentes as string[]);
    fReu.querySelectorAll<HTMLInputElement>("input[name=presente]").forEach((x) => { x.checked = presentes.has(x.value); });
    $("[data-cel-reuniao-titulo]").textContent = (r ? "Corrigir o relatório de " : "Relatório da reunião de ") + dm(dia);
  } catch { msgDlg(erroCel, "Não conseguimos carregar essa data agora."); }
  $("[data-cel-presenca]").hidden = !campo("aconteceu").checked;
  contarPresenca();
}
function abrirReuniao(dia?: string) {
  msgDlg(erroCel, "");
  $("[data-cel-principal]").hidden = true;
  $("[data-cel-reuniao-bloco]").hidden = false;
  fReu.reset();
  const d = fReu.elements.namedItem("data") as HTMLInputElement;
  d.max = hojeLocal();
  d.value = dia || ultimaReuniao();
  carregarReuniao(d.value);
}
(fReu.elements.namedItem("data") as HTMLInputElement).addEventListener("change", (e) => { const v = (e.target as HTMLInputElement).value; if (v) carregarReuniao(v); });
(fReu.elements.namedItem("aconteceu") as HTMLInputElement).addEventListener("change", (e) => { $("[data-cel-presenca]").hidden = !(e.target as HTMLInputElement).checked; });
fReu.addEventListener("change", (e) => { if ((e.target as HTMLInputElement).name === "presente") contarPresenca(); });
fReu.addEventListener("submit", async (e) => {
  e.preventDefault();
  const campo = (n: string) => fReu.elements.namedItem(n) as HTMLInputElement;
  const dados = {
    data: campo("data").value, aconteceu: campo("aconteceu").checked, visitantes: campo("visitantes").value,
    tema: campo("tema").value, observacoes: campo("observacoes").value,
    presentes: [...fReu.querySelectorAll<HTMLInputElement>("input[name=presente]:checked")].map((x) => x.value),
  };
  if (!dados.data) { msgDlg(erroCel, "Escolha a data da reunião."); return; }
  try {
    await api("/admin/celulas/" + celId + "/reuniao", { method: "POST", body: JSON.stringify(dados) });
    await abrirCelula(celId);
    msgDlg(erroCel, "Relatório de " + dm(dados.data) + " salvo" + (dados.aconteceu ? " com " + dados.presentes.length + " presentes." : "."), true);
  } catch (x) { msgDlg(erroCel, ERROS_CEL[(x as Error).message] || "Não conseguimos salvar agora. Tente de novo."); }
});
$("[data-cel-reuniao-fechar]").addEventListener("click", () => { $("[data-cel-reuniao-bloco]").hidden = true; $("[data-cel-principal]").hidden = false; msgDlg(erroCel, ""); });
fCel.addEventListener("submit", async (e) => {
  e.preventDefault();
  const dados: Record<string, unknown> = Object.fromEntries(new FormData(fCel).entries());
  dados.ativa = (fCel.elements.namedItem("ativa") as HTMLInputElement).checked;
  if (!String(dados.nome || "").trim()) { msgDlg(erroCel, ERROS_CEL["faltam-dados"]); return; }
  try {
    const { id } = await api("/admin/celulas", { method: "POST", body: JSON.stringify(dados) });
    const nova = !celId;
    await abrirCelula(id);
    msgDlg(erroCel, nova ? "Célula criada. Agora adicione os membros." : "Célula salva.", true);
  } catch (x) { msgDlg(erroCel, ERROS_CEL[(x as Error).message] || "Não conseguimos salvar agora. Tente de novo."); }
});
dlgCel.addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-cel-fechar]")) return dlgCel.close();
  if (alvo.closest("[data-cel-lancar]")) return abrirReuniao();
  const ed = alvo.closest<HTMLElement>("[data-cel-editar]");
  if (ed) return abrirReuniao(ed.dataset.celEditar);
  const ti = alvo.closest<HTMLElement>("[data-cel-tirar]");
  if (ti && confirm("Tirar " + ti.dataset.nome + " desta célula?")) {
    try {
      await api("/admin/celulas/" + celId + "/membros", { method: "POST", body: JSON.stringify({ pessoa_id: ti.dataset.celTirar, acao: "sair" }) });
      await abrirCelula(celId);
      msgDlg(erroCel, ti.dataset.nome + " saiu da célula.", true);
    } catch { msgDlg(erroCel, "Não conseguimos tirar agora. Tente de novo."); }
  }
});
dlgCel.addEventListener("close", () => { if (aba === "celulas") carregarCelulas(); });

/* ---------- Gestão: escala de ministérios ---------- */
type Ministerio = { id: string; nome: string; ativo: boolean };
type Funcao = { id: string; ministerio_id: string; nome: string; vagas: number; ativo: boolean };
type Voluntario = { id: string; ministerio_id: string; pessoa_id: string; nome: string; como_chamar: string | null; whatsapp: string | null; lider: boolean; ativo: boolean; funcoes: string[] };
type Indisp = { id: string; pessoa_id: string; nome: string; de: string; ate: string };
type ItemEscala = { id: string; evento_id: string; funcao_id: string; pessoa_id: string; nome: string; como_chamar: string | null; whatsapp: string | null; status: string; indisponivel: boolean };
type Culto = { id: string; data: string; horario: string; titulo: string; observacoes: string | null };
let escMes = "", escHoje = "", escVista = "cultos", escMin = "";
let escMins: Ministerio[] = [], escFuncoes: Funcao[] = [], escVol: Voluntario[] = [], escIndisp: Indisp[] = [];
let escCultos: Culto[] = [], escItens: ItemEscala[] = [];
const MESES_ESC = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const primeiroNomeDe = (n: unknown, apelido?: unknown) => String(apelido || String(n || "").split(" ")[0]);
function toastEsc(texto: string, alerta = false) {
  const t = $("[data-esc-toast]");
  t.textContent = texto; t.hidden = false; t.classList.toggle("alerta", alerta);
  clearTimeout(Number(t.dataset.t || 0));
  t.dataset.t = String(window.setTimeout(() => { t.hidden = true; }, alerta ? 9000 : 4000));
}
async function carregarEscala(soEscala = false) {
  try {
    const [m, e] = await Promise.all([
      soEscala && escMins.length ? Promise.resolve(null) : api("/admin/ministerios"),
      api("/admin/escala" + (escMes ? "?mes=" + escMes : "")),
    ]);
    if (m) { escMins = m.ministerios; escFuncoes = m.funcoes; escVol = m.membros; escIndisp = m.indisponivel; }
    escMes = e.mes; escHoje = e.hoje; escCultos = e.eventos; escItens = e.itens;
    if (!escMin && escMins.length) escMin = escVista === "equipes" ? escMins[0].id : "";
    desenharEscala();
  } catch {
    $("[data-esc-lista]").innerHTML = '<div class="aviso-erro">Não conseguimos carregar a escala agora. <button class="btn btn-borda btn-sm" type="button" data-esc-recarregar>Tentar de novo</button></div>';
  }
}
function desenharEscala() {
  document.querySelectorAll("[data-esc-vista]").forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.escVista === escVista)));
  $("[data-esc-cultos]").hidden = escVista !== "cultos";
  $("[data-esc-equipes]").hidden = escVista !== "equipes";
  const ativos = escMins.filter((m) => m.ativo);
  if (escVista === "equipes" && !escMin && ativos.length) escMin = ativos[0].id;
  $("[data-esc-mins]").innerHTML = (escVista === "cultos" ? '<button type="button" data-esc-min="" aria-pressed="' + (escMin === "") + '">Todos</button>' : "") +
    ativos.map((m) => '<button type="button" data-esc-min="' + esc(m.id) + '" aria-pressed="' + (escMin === m.id) + '">' + esc(m.nome) + "</button>").join("");
  if (escVista === "cultos") desenharCultos(); else desenharEquipes();
}
// Uma linha por função: quem está escalado (com confirmar, recusar, WhatsApp e tirar) e um seletor para escalar
function linhaFuncao(cu: Culto, f: Funcao, minNome: string) {
  const its = escItens.filter((i) => i.evento_id === cu.id && i.funcao_id === f.id);
  const validos = its.filter((i) => i.status !== "recusado").length;
  const falta = Math.max(0, f.vagas - validos);
  const quando = DIA_SEMANA[new Date(cu.data + "T12:00:00Z").getUTCDay()].toLowerCase() + ", " + dm(cu.data);
  const chips = its.map((i) => {
    const msg = "Oi, " + primeiroNomeDe(i.nome, i.como_chamar) + "! Você está na escala do " + minNome + " (" + f.nome + ") no " + cu.titulo.toLowerCase() +
      " de " + quando + ", às " + cu.horario + ". Pode confirmar? 🙏";
    return '<span class="esc-p st-' + esc(i.status) + (i.indisponivel ? " indisp" : "") + '" title="' + (i.indisponivel ? "Marcou que está indisponível nessa data" : esc(i.status)) + '">' +
      esc(primeiroNomeDe(i.nome, i.como_chamar)) + (i.indisponivel ? " ⚠️" : "") +
      '<button type="button" data-esc-st="confirmado" data-item="' + esc(i.id) + '" aria-pressed="' + (i.status === "confirmado") + '" aria-label="Confirmado">✓</button>' +
      '<button type="button" data-esc-st="recusado" data-item="' + esc(i.id) + '" aria-pressed="' + (i.status === "recusado") + '" aria-label="Não pode">✗</button>' +
      (i.whatsapp ? '<a href="' + esc(linkZap(i.whatsapp, msg)) + '" target="_blank" rel="noopener" aria-label="Avisar pelo WhatsApp">💬</a>' : "") +
      '<button type="button" data-esc-tirar="' + esc(i.id) + '" aria-label="Tirar da escala">×</button></span>';
  }).join("");
  // Quem pode entrar: primeiro quem faz a função, depois o resto da equipe do ministério
  const ja = new Set(its.map((i) => i.pessoa_id));
  const vols = escVol.filter((v) => v.ativo && v.ministerio_id === f.ministerio_id && !ja.has(v.pessoa_id));
  const vezes = (pid: string) => new Set(escItens.filter((i) => i.pessoa_id === pid).map((i) => i.evento_id)).size;
  const indisp = (pid: string) => escIndisp.some((x) => x.pessoa_id === pid && cu.data >= x.de && cu.data <= x.ate);
  const opc = (v: Voluntario) => '<option value="' + esc(v.pessoa_id) + '">' + esc(v.nome) + " (" + vezes(v.pessoa_id) + "x no mês)" + (indisp(v.pessoa_id) ? " ⚠️ indisponível" : "") + "</option>";
  const fazem = vols.filter((v) => v.funcoes.includes(f.id)), outros = vols.filter((v) => !v.funcoes.includes(f.id));
  const sel = vols.length ? '<select data-esc-add data-ev="' + esc(cu.id) + '" data-funcao="' + esc(f.id) + '" aria-label="Escalar em ' + esc(f.nome) + '"><option value="">+ escalar</option>' +
    (fazem.length ? '<optgroup label="Fazem ' + esc(f.nome) + '">' + fazem.map(opc).join("") + "</optgroup>" : "") +
    (outros.length ? '<optgroup label="Outros da equipe">' + outros.map(opc).join("") + "</optgroup>" : "") + "</select>" : "";
  return '<div class="esc-fun"><div class="nome-f">' + esc(f.nome) + "<small" + (falta ? ' class="falta"' : "") + ">" + validos + " de " + f.vagas + (falta ? " · falta " + falta : " ✓") + "</small></div>" +
    '<div class="esc-pessoas">' + chips + sel + (!vols.length && !its.length ? '<small class="msg">Ninguém na equipe ainda (aba Equipes).</small>' : "") + "</div></div>";
}
function desenharCultos() {
  const [a, m] = escMes.split("-").map(Number);
  $("[data-esc-mes-nome]").textContent = MESES_ESC[m - 1].charAt(0).toUpperCase() + MESES_ESC[m - 1].slice(1) + " de " + a;
  const mins = escMins.filter((x) => x.ativo && (!escMin || x.id === escMin));
  const lista = $("[data-esc-lista]");
  if (!escCultos.length) { lista.innerHTML = vazio("Nenhum culto neste mês. Toque em “Criar os domingos do mês” ou em “+ Culto ou evento”."); status.textContent = ""; return; }
  let vagasAbertas = 0;
  lista.innerHTML = escCultos.map((cu) => {
    const dia = DIA_SEMANA[new Date(cu.data + "T12:00:00Z").getUTCDay()];
    const blocos = mins.map((mi) => {
      const fs = escFuncoes.filter((f) => f.ministerio_id === mi.id && f.ativo);
      fs.forEach((f) => { if (cu.data >= escHoje) vagasAbertas += Math.max(0, f.vagas - escItens.filter((i) => i.evento_id === cu.id && i.funcao_id === f.id && i.status !== "recusado").length); });
      return '<div class="esc-min"><h4>' + esc(mi.nome) + "</h4>" + fs.map((f) => linhaFuncao(cu, f, mi.nome)).join("") + "</div>";
    }).join("");
    return '<article class="esc-culto' + (cu.data < escHoje ? " passado" : "") + '"><header><b>' + esc(dia) + ", " + esc(dm(cu.data)) + " · " + esc(cu.horario) + " · " + esc(cu.titulo) + "</b>" +
      '<span class="acoes"><button type="button" data-esc-editar="' + esc(cu.id) + '">Editar</button><button type="button" data-esc-excluir="' + esc(cu.id) + '">Excluir</button></span></header>' + blocos + "</article>";
  }).join("");
  status.textContent = escCultos.length + (escCultos.length === 1 ? " culto" : " cultos") + " no mês" + (vagasAbertas ? " · " + vagasAbertas + (vagasAbertas === 1 ? " vaga aberta" : " vagas abertas") + " de hoje em diante" : " · tudo preenchido de hoje em diante");
}
function desenharEquipes() {
  const mi = escMins.find((m) => m.id === escMin);
  if (!mi) return;
  const fs = escFuncoes.filter((f) => f.ministerio_id === mi.id);
  const vs = escVol.filter((v) => v.ministerio_id === mi.id).sort((x, y) => Number(y.ativo) - Number(x.ativo));
  $("[data-esc-vol]").innerHTML = vs.length ? '<ul class="esc-tab">' + vs.map((v) => '<li class="' + (v.ativo ? "" : "fora") + '" data-vol="' + esc(v.pessoa_id) + '"><b>' + esc(v.nome) + "</b>" +
    (v.ativo ? '<label><input type="checkbox" data-vol-lider' + (v.lider ? " checked" : "") + "> Líder</label>" + fs.filter((f) => f.ativo).map((f) => '<label><input type="checkbox" data-vol-funcao="' + esc(f.id) + '"' + (v.funcoes.includes(f.id) ? " checked" : "") + "> " + esc(f.nome) + "</label>").join("") : " <small>(fora da equipe)</small>") +
    '<span class="esp"></span><button type="button" data-vol-ativo="' + (v.ativo ? "0" : "1") + '">' + (v.ativo ? "Tirar da equipe" : "Voltar para a equipe") + "</button></li>").join("") + "</ul>"
    : '<p class="msg">Ninguém na equipe do ' + esc(mi.nome) + " ainda. Adicione abaixo.</p>";
  $("[data-esc-funcoes]").innerHTML = '<ul class="esc-tab">' + fs.map((f) => '<li data-fun="' + esc(f.id) + '"><input type="text" data-fun-nome value="' + esc(f.nome) + '" maxlength="60" aria-label="Nome da função">' +
    '<label>vagas <input type="number" data-fun-vagas min="1" max="20" value="' + esc(f.vagas) + '"></label><label><input type="checkbox" data-fun-ativo' + (f.ativo ? " checked" : "") + "> ativa</label>" +
    '<button type="button" data-fun-salvar>Salvar</button></li>').join("") +
    '<li data-fun=""><input type="text" data-fun-nome placeholder="Nova função" maxlength="60" aria-label="Nova função"><label>vagas <input type="number" data-fun-vagas min="1" max="20" value="1"></label><button type="button" data-fun-salvar>Adicionar</button></li></ul>';
  const pids = new Set(escVol.filter((v) => v.ministerio_id === mi.id).map((v) => v.pessoa_id));
  const ind = escIndisp.filter((x) => pids.has(x.pessoa_id));
  $("[data-esc-indisp]").innerHTML = ind.length ? '<ul class="esc-tab">' + ind.map((x) => "<li><b>" + esc(x.nome) + "</b> " + esc(dm(x.de)) + (x.ate !== x.de ? " a " + esc(dm(x.ate)) : "") +
    '<span class="esp"></span><button type="button" data-ind-excluir="' + esc(x.id) + '">Tirar</button></li>').join("") + "</ul>" : '<p class="msg">Ninguém da equipe marcou indisponibilidade.</p>';
  status.textContent = vs.filter((v) => v.ativo).length + " voluntários no " + mi.nome;
}
const AVISOS_ESC: Record<string, string> = {
  indisponivel: "marcou que está indisponível nessa data",
  "outra-funcao": "já está em outra função neste culto",
  "fora-da-funcao": "não está marcado(a) para essa função na equipe",
  "muitas-vezes": "já serve muitas vezes neste mês",
  "acima-das-vagas": "essa função passou do número de vagas",
};
$('[data-sec="escala"]').addEventListener("change", async (e) => {
  const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("[data-esc-add]");
  if (sel && sel.value) {
    const nome = sel.selectedOptions[0].textContent!.replace(/ \(.*$/, "");
    sel.disabled = true;
    try {
      const j = await api("/admin/escala/eventos/" + sel.dataset.ev + "/itens", { method: "POST", body: JSON.stringify({ funcao_id: sel.dataset.funcao, pessoa_id: sel.value }) });
      await carregarEscala(true);
      const av = (j.avisos as string[]).map((k) => AVISOS_ESC[k]).filter(Boolean);
      toastEsc(av.length ? "Escalado(a), mas atenção: " + nome + " " + av.join("; ") + "." : nome + " escalado(a).", av.length > 0);
    } catch (x) {
      sel.disabled = false; sel.value = "";
      toastEsc((x as Error).message === "ja-escalado" ? "Essa pessoa já está nessa função." : (x as Error).message === "nao-e-voluntario" ? "Essa pessoa não está na equipe desse ministério." : "Não conseguimos escalar agora. Tente de novo.", true);
    }
    return;
  }
  const li = (e.target as HTMLElement).closest<HTMLElement>("[data-vol]");
  if (li && ((e.target as HTMLElement).matches("[data-vol-funcao],[data-vol-lider]"))) {
    const funcoes = [...li.querySelectorAll<HTMLInputElement>("[data-vol-funcao]:checked")].map((x) => x.dataset.volFuncao);
    const lider = li.querySelector<HTMLInputElement>("[data-vol-lider]")?.checked === true;
    try {
      await api("/admin/ministerios/" + escMin + "/membros", { method: "POST", body: JSON.stringify({ pessoa_id: li.dataset.vol, funcoes, lider }) });
      const v = escVol.find((x) => x.ministerio_id === escMin && x.pessoa_id === li.dataset.vol);
      if (v) { v.funcoes = funcoes as string[]; v.lider = lider; }
      toastEsc("Salvo.");
    } catch { toastEsc("Não conseguimos salvar agora. Tente de novo.", true); carregarEscala(); }
  }
});
$('[data-sec="escala"]').addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-esc-recarregar]")) return void carregarEscala();
  const vista = alvo.closest<HTMLElement>("[data-esc-vista]");
  if (vista) { escVista = vista.dataset.escVista!; escMin = escVista === "equipes" ? (escMins.find((m) => m.ativo)?.id || "") : ""; return desenharEscala(); }
  const mn = alvo.closest<HTMLElement>("[data-esc-min]");
  if (mn) { escMin = mn.dataset.escMin!; return desenharEscala(); }
  const mes = alvo.closest<HTMLElement>("[data-esc-mes]");
  if (mes) {
    const [a, m] = escMes.split("-").map(Number);
    const d = new Date(Date.UTC(a, m - 1 + Number(mes.dataset.escMes), 1));
    escMes = d.toISOString().slice(0, 7);
    return void carregarEscala(true);
  }
  if (alvo.closest("[data-esc-domingos]")) {
    try {
      const j = await api("/admin/escala/domingos", { method: "POST", body: JSON.stringify({ mes: escMes }) });
      await carregarEscala(true);
      toastEsc(j.criados ? j.criados + (j.criados === 1 ? " domingo criado." : " domingos criados.") : "Os domingos deste mês já estavam criados.");
    } catch { toastEsc("Não conseguimos criar agora. Tente de novo.", true); }
    return;
  }
  const fEsc = $<HTMLFormElement>("[data-esc-form]");
  if (alvo.closest("[data-esc-novo]")) {
    fEsc.reset(); (fEsc.elements.namedItem("id") as HTMLInputElement).value = "";
    (fEsc.elements.namedItem("data") as HTMLInputElement).value = escMes + "-01" < escHoje && escHoje.startsWith(escMes) ? escHoje : escMes + "-01";
    fEsc.hidden = false; (fEsc.elements.namedItem("data") as HTMLInputElement).focus();
    return;
  }
  if (alvo.closest("[data-esc-form-fechar]")) { fEsc.hidden = true; return; }
  const ed = alvo.closest<HTMLElement>("[data-esc-editar]");
  if (ed) {
    const cu = escCultos.find((x) => x.id === ed.dataset.escEditar)!;
    const campo = (n: string) => fEsc.elements.namedItem(n) as HTMLInputElement;
    campo("id").value = cu.id; campo("data").value = cu.data; campo("horario").value = cu.horario; campo("titulo").value = cu.titulo;
    fEsc.hidden = false; fEsc.scrollIntoView({ block: "center" });
    return;
  }
  const ex = alvo.closest<HTMLElement>("[data-esc-excluir]");
  if (ex) {
    const n = escItens.filter((i) => i.evento_id === ex.dataset.escExcluir).length;
    if (!confirm("Excluir este culto da escala?" + (n ? " As " + n + " pessoas escaladas nele saem também." : ""))) return;
    try { await api("/admin/escala/eventos/" + ex.dataset.escExcluir + "/excluir", { method: "POST" }); await carregarEscala(true); toastEsc("Culto excluído da escala."); }
    catch { toastEsc("Não conseguimos excluir agora.", true); }
    return;
  }
  const st = alvo.closest<HTMLButtonElement>("[data-esc-st]");
  if (st) {
    const atual = escItens.find((i) => i.id === st.dataset.item);
    const novo = atual?.status === st.dataset.escSt ? "pendente" : st.dataset.escSt;
    try { await api("/admin/escala/itens/" + st.dataset.item, { method: "POST", body: JSON.stringify({ status: novo }) }); if (atual) atual.status = novo!; desenharCultos(); }
    catch { toastEsc("Não conseguimos salvar agora.", true); }
    return;
  }
  const ti = alvo.closest<HTMLElement>("[data-esc-tirar]");
  if (ti) {
    try { await api("/admin/escala/itens/" + ti.dataset.escTirar, { method: "POST", body: JSON.stringify({ remover: true }) }); await carregarEscala(true); }
    catch { toastEsc("Não conseguimos tirar agora.", true); }
    return;
  }
  const va = alvo.closest<HTMLElement>("[data-vol-ativo]");
  if (va) {
    const li = va.closest<HTMLElement>("[data-vol]")!;
    const v = escVol.find((x) => x.ministerio_id === escMin && x.pessoa_id === li.dataset.vol)!;
    if (va.dataset.volAtivo === "0" && !confirm("Tirar " + v.nome + " da equipe? As escalas já feitas continuam; só não aparece mais para escalar.")) return;
    try { await api("/admin/ministerios/" + escMin + "/membros", { method: "POST", body: JSON.stringify({ pessoa_id: v.pessoa_id, funcoes: v.funcoes, lider: v.lider, ativo: va.dataset.volAtivo === "1" }) }); await carregarEscala(); }
    catch { toastEsc("Não conseguimos salvar agora.", true); }
    return;
  }
  const fs = alvo.closest<HTMLElement>("[data-fun-salvar]");
  if (fs) {
    const li = fs.closest<HTMLElement>("[data-fun]")!;
    const nome = li.querySelector<HTMLInputElement>("[data-fun-nome]")!.value.trim();
    if (nome.length < 2) { toastEsc("Escreva o nome da função.", true); return; }
    const ativo = li.querySelector<HTMLInputElement>("[data-fun-ativo]");
    try {
      await api("/admin/ministerios/" + escMin + "/funcoes", { method: "POST", body: JSON.stringify({ id: li.dataset.fun || undefined, nome, vagas: li.querySelector<HTMLInputElement>("[data-fun-vagas]")!.value, ativo: ativo ? ativo.checked : true }) });
      await carregarEscala(); toastEsc(li.dataset.fun ? "Função salva." : "Função criada.");
    } catch (x) { toastEsc((x as Error).message === "funcao-repetida" ? "Já existe uma função com esse nome." : "Não conseguimos salvar agora.", true); }
    return;
  }
  const ie = alvo.closest<HTMLElement>("[data-ind-excluir]");
  if (ie) {
    try { await api("/admin/escala/indisponivel/" + ie.dataset.indExcluir + "/excluir", { method: "POST" }); await carregarEscala(); }
    catch { toastEsc("Não conseguimos tirar agora.", true); }
  }
});
$<HTMLFormElement>("[data-esc-form]").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const dados = Object.fromEntries(new FormData(f).entries()) as Record<string, string>;
  if (!dados.data) { toastEsc("Escolha a data.", true); return; }
  try {
    await api("/admin/escala/eventos", { method: "POST", body: JSON.stringify({ ...dados, id: dados.id || undefined }) });
    f.hidden = true;
    escMes = dados.data.slice(0, 7);
    await carregarEscala(true);
    toastEsc(dados.id ? "Culto atualizado." : "Culto criado.");
  } catch (x) { toastEsc((x as Error).message === "culto-repetido" ? "Já existe um culto nesse dia e horário." : "Não conseguimos salvar agora.", true); }
});
picker($("[data-esc-add-vol]"), async (p) => {
  if (escVol.some((v) => v.ministerio_id === escMin && v.pessoa_id === p.id && v.ativo)) { toastEsc(p.nome + " já está na equipe."); return; }
  try {
    await api("/admin/ministerios/" + escMin + "/membros", { method: "POST", body: JSON.stringify({ pessoa_id: p.id, funcoes: [] }) });
    await carregarEscala();
    toastEsc(p.nome + " entrou na equipe. Marque as funções que faz.");
  } catch { toastEsc("Não conseguimos adicionar agora.", true); }
});
const indPessoa = $("[data-esc-ind-pessoa]");
picker(indPessoa, () => {});
$<HTMLFormElement>("[data-esc-ind-form]").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const dados = Object.fromEntries(new FormData(f).entries()) as Record<string, string>;
  if (!dados.pessoa_id) { toastEsc("Escolha a pessoa pela busca.", true); return; }
  if (!dados.de) { toastEsc("Escolha a data.", true); return; }
  try {
    await api("/admin/escala/indisponivel", { method: "POST", body: JSON.stringify(dados) });
    f.reset(); definirEscolha(indPessoa, "", "");
    await carregarEscala();
    toastEsc("Indisponibilidade marcada.");
  } catch (x) { toastEsc((x as Error).message === "datas-invertidas" ? "A data final vem antes da inicial." : "Não conseguimos salvar agora.", true); }
});

/* ---------- Gestão: financeiro (Tesouraria e Super) ---------- */
type FinConta = { id: string; nome: string; tipo: string; ativa: boolean; saldo: number; saldo_inicial: number; saldo_inicial_em: string };
type FinCat = { id: string; tipo: string; nome: string; grupo: string; ativa: boolean };
type FinFixa = { id: string; tipo: string; descricao: string; categoria_id: string; conta_id: string; valor: number; dia: number; favorecido: string | null; forma: string | null; inicio: string; fim: string | null; ativa: boolean };
type FinLanc = {
  id: string; tipo: string; conta_id: string; conta: string; conta_destino_id: string | null; conta_destino: string | null; categoria_id: string | null; categoria: string | null;
  descricao: string; favorecido: string | null; valor: number; vencimento: string | null; data: string | null; forma: string | null; documento: string | null; observacoes: string | null;
  tem_comprovante: boolean; culto_id: string | null; recorrencia_id: string | null; conciliado: boolean; cancelado_em: string | null; cancelado_motivo: string | null; criado_por: string;
};
const PARTES_CULTO = ["dizimos_dinheiro", "dizimos_pix", "ofertas_dinheiro", "ofertas_pix", "missoes_dinheiro", "missoes_pix"];
const NOME_PARTE: Record<string, string> = { dizimos_dinheiro: "dízimos em dinheiro", dizimos_pix: "dízimos por Pix", ofertas_dinheiro: "ofertas em dinheiro",
  ofertas_pix: "ofertas por Pix", missoes_dinheiro: "ofertas missionárias em dinheiro", missoes_pix: "ofertas missionárias por Pix" };
const FORMA: Record<string, string> = { pix: "Pix", dinheiro: "Dinheiro", boleto: "Boleto", cartao: "Cartão", transferencia: "Transferência", debito_automatico: "Débito automático", cheque: "Cheque", outro: "Outro" };
const brl = (c: unknown) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brlSinal = (c: number) => '<span class="' + (c < 0 ? "neg" : c > 0 ? "pos" : "") + '">' + brl(c) + "</span>";
// "1.234,56" ou "1234.56" ou "R$ 50" → centavos (null se inválido; 0 se vazio)
function lerDinheiro(v: string): number | null {
  let s = String(v || "").replace(/R\$|\s/g, "");
  if (!s) return 0;
  // Com vírgula, os pontos são de milhar (1.250,50). Sem vírgula, "1.200" ou "12.500.000" também são milhar
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}
const paraCampo = (c: number) => (c ? (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
let finVista = "painel", finMes = "", finHoje = "";
let finContas: FinConta[] = [], finCats: FinCat[] = [], finFixas: FinFixa[] = [], finLinhas: FinLanc[] = [];
function toastFin(texto: string, alerta = false) {
  const t = $("[data-fin-toast]");
  t.textContent = texto; t.hidden = false; t.classList.toggle("alerta", alerta);
  clearTimeout(Number(t.dataset.t || 0));
  t.dataset.t = String(window.setTimeout(() => { t.hidden = true; }, alerta ? 8000 : 3500));
}
const ERROS_FIN: Record<string, string> = {
  "mes-fechado": "Esse mês já foi fechado. Para mudar, o Super Admin precisa reabrir o mês.",
  "data-no-futuro": "A data do pagamento não pode ser no futuro. Para conta futura, desmarque “Já foi pago” e use o vencimento.",
  "categoria-errada": "Essa categoria não é do tipo escolhido.",
  "transferencia-invalida": "Escolha duas contas diferentes para a transferência.",
  "faltam-dados": "Preencha descrição, valor, conta, categoria e a data (ou o vencimento).",
  "lancamento-do-culto": "Esse lançamento vem da contagem do culto: corrija pela aba Contagem do culto.",
  "cancelado": "Esse lançamento está cancelado.",
  "ja-pago": "Essa conta já foi paga.",
  "falta-motivo": "Escreva o motivo do cancelamento.",
  "nome-repetido": "Já existe um item com esse nome.",
  "culto-repetido": "Já existe contagem desse culto (mesma data e horário). Abra a que existe para corrigir.",
  "sem-valores": "Preencha pelo menos um valor.",
  "valor-invalido": "Algum valor está escrito errado. Use, por exemplo, 1.250,50.",
  "falta-configuracao": "Faltam as categorias Dízimos/Ofertas/Ofertas missionárias ou uma conta de banco e uma de caixa ativas (veja Configurações).",
  "mes-nao-terminou": "Só dá para fechar um mês que já terminou.",
  "ja-fechado": "Esse mês já está fechado.",
  "so-super": "Só o Super Admin pode reabrir um mês fechado.",
  "formato-invalido": "O comprovante precisa ser foto (JPG, PNG, WebP) ou PDF.",
  "tamanho-invalido": "O comprovante pode ter no máximo 8 MB.",
};
const erroFin = (x: unknown) => ERROS_FIN[(x as Error).message] || "Não conseguimos salvar agora. Tente de novo.";
const nomeMes = (m: string) => { const [a, n] = m.split("-").map(Number); return MESES_ESC[n - 1].charAt(0).toUpperCase() + MESES_ESC[n - 1].slice(1) + " de " + a; };
async function carregarFinConfig() {
  const j = await api("/admin/fin/config");
  finContas = j.contas; finCats = j.categorias; finFixas = j.recorrencias; finHoje = j.hoje;
  if (!finMes) finMes = finHoje.slice(0, 7);
  const ativas = finContas.filter((c) => c.ativa);
  document.querySelectorAll<HTMLSelectElement>("[data-fin-contas-sel]").forEach((s) => { const v = s.value; s.innerHTML = '<option value="">Todas</option>' + finContas.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.nome) + "</option>").join(""); s.value = v; });
  document.querySelectorAll<HTMLSelectElement>("[data-fin-contas-ativas]").forEach((s) => { s.innerHTML = ativas.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.nome) + "</option>").join(""); });
  document.querySelectorAll<HTMLSelectElement>("[data-fin-cats-sel]").forEach((s) => {
    const v = s.value;
    s.innerHTML = '<option value="">Todas</option>' + ["entrada", "saida"].map((t) => '<optgroup label="' + (t === "entrada" ? "Entradas" : "Saídas") + '">' +
      finCats.filter((c) => c.tipo === t).map((c) => '<option value="' + esc(c.id) + '">' + esc(c.nome) + "</option>").join("") + "</optgroup>").join("");
    s.value = v;
  });
}
async function carregarFinanceiro() {
  try { await carregarFinConfig(); } catch { $("[data-fin-v=painel]").innerHTML = '<div class="aviso-erro">Não conseguimos carregar o financeiro agora. Recarregue a página.</div>'; return; }
  mostrarFin(finVista);
}
function mostrarFin(v: string) {
  finVista = v;
  document.querySelectorAll<HTMLElement>("[data-fin-v]").forEach((x) => { x.hidden = x.dataset.finV !== v; });
  document.querySelectorAll(".fin-nav [data-fin-vista]").forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.finVista === v)));
  document.querySelectorAll("[data-fin-mes-nome]").forEach((b) => { b.textContent = nomeMes(finMes); });
  status.textContent = "";
  if (v === "painel") return void finPainel();
  if (v === "lancamentos") return void finLancamentos();
  if (v === "cultos") return void finCultos();
  if (v === "relatorio") return void finRelatorio();
  if (v === "config") return void finConfig();
}
const situacaoLanc = (l: FinLanc): [string, string] => l.cancelado_em ? ["Cancelado", "cancelado"] : l.data ? [l.tipo === "entrada" ? "Recebido" : l.tipo === "saida" ? "Pago" : "Feita", "pago"]
  : (l.vencimento && l.vencimento < finHoje) ? ["Vencido", "vencido"] : ["Em aberto", "aberto"];

/* Painel */
async function finPainel() {
  try {
    const j = await api("/admin/fin/painel");
    finHoje = j.hoje;
    const ativas = (j.contas as FinConta[]).filter((c) => c.ativa);
    const total = ativas.reduce((s, c) => s + c.saldo, 0);
    $("[data-fin-saldos]").innerHTML = ativas.map((c) => '<div class="fin-card"><small>' + esc(c.nome) + "</small><b>" + brlSinal(c.saldo) + "</b></div>").join("") +
      '<div class="fin-card total"><small>Total disponível hoje</small><b>' + brlSinal(total) + "</b></div>";
    const res = j.mes_entradas - j.mes_saidas;
    $("[data-fin-mes]").innerHTML = '<div class="fin-card"><small>Entradas de ' + esc(nomeMes(j.mes).toLowerCase()) + '</small><b class="pos">' + brl(j.mes_entradas) + "</b></div>" +
      '<div class="fin-card"><small>Saídas do mês</small><b class="neg">' + brl(j.mes_saidas) + "</b></div>" +
      '<div class="fin-card"><small>Resultado do mês</small><b>' + brlSinal(res) + "</b></div>";
    const ab = j.abertos as (FinLanc & { vencido: boolean })[];
    $("[data-fin-abertos]").innerHTML = ab.length ? '<ul class="esc-tab">' + ab.map((l) => '<li><span class="fin-sit ' + (l.vencido ? "vencido" : "aberto") + '">' + (l.vencido ? "Vencida " : "Vence ") + esc(dm(l.vencimento)) + "</span><b>" + esc(l.descricao) + "</b>" +
      (l.categoria ? " <small>" + esc(l.categoria) + "</small>" : "") + '<span class="esp"></span><b class="' + (l.tipo === "entrada" ? "pos" : "neg") + '">' + brl(l.valor) + "</b>" +
      '<button type="button" data-fin-abrir="' + esc(l.id) + '">' + (l.tipo === "entrada" ? "Receber" : "Pagar") + "</button></li>").join("") + "</ul>" : '<p class="msg">Nenhuma conta vencida nem para os próximos 15 dias. 🙌</p>';
    const serie = j.serie as { mes: string; entradas: number; saidas: number }[];
    const max = Math.max(1, ...serie.map((s) => Math.max(s.entradas, s.saidas)));
    $("[data-fin-serie]").innerHTML = '<table class="cartoes"><thead><tr><th>Mês</th><th class="valor">Entradas</th><th class="valor">Saídas</th><th class="valor">Resultado</th></tr></thead><tbody>' +
      serie.slice().reverse().map((s) => '<tr><td data-rotulo="Mês">' + esc(nomeMes(s.mes)) + '</td><td data-rotulo="Entradas" class="valor">' + brl(s.entradas) + '<span class="fin-barra" style="background:#3d8b4f;width:' + Math.round(60 * s.entradas / max) + 'px"></span></td>' +
        '<td data-rotulo="Saídas" class="valor">' + brl(s.saidas) + '<span class="fin-barra" style="background:#b5602e;width:' + Math.round(60 * s.saidas / max) + 'px"></span></td><td data-rotulo="Resultado" class="valor">' + brlSinal(s.entradas - s.saidas) + "</td></tr>").join("") + "</tbody></table>";
    status.textContent = ab.filter((l) => l.vencido).length ? ab.filter((l) => l.vencido).length + " conta(s) vencida(s)" : "";
  } catch { $("[data-fin-saldos]").innerHTML = '<div class="aviso-erro">Não conseguimos carregar o painel agora.</div>'; }
}

/* Lançamentos */
const fFiltros = $<HTMLFormElement>("[data-fin-filtros]");
async function finLancamentos() {
  const fd = new FormData(fFiltros), qs = new URLSearchParams();
  for (const [k, v] of fd.entries()) if (String(v).trim() && k !== "todos_meses") qs.set(k, String(v).trim());
  if (!fd.get("todos_meses")) qs.set("mes", finMes);
  const caixa = $("[data-fin-lista]");
  caixa.innerHTML = '<p class="msg">Carregando…</p>';
  try {
    const j = await api("/admin/fin/lancamentos?" + qs);
    finHoje = j.hoje; finLinhas = j.linhas;
    const validos = finLinhas.filter((l) => !l.cancelado_em);
    const soma = (f: (l: FinLanc) => boolean) => validos.filter(f).reduce((s, l) => s + l.valor, 0);
    const ent = soma((l) => l.tipo === "entrada" && !!l.data), sai = soma((l) => l.tipo === "saida" && !!l.data);
    const aPagar = soma((l) => l.tipo === "saida" && !l.data), aReceber = soma((l) => l.tipo === "entrada" && !l.data);
    $("[data-fin-totais]").innerHTML = '<div class="fin-card"><small>Recebido</small><b class="pos">' + brl(ent) + '</b></div><div class="fin-card"><small>Pago</small><b class="neg">' + brl(sai) + "</b></div>" +
      '<div class="fin-card"><small>Resultado</small><b>' + brlSinal(ent - sai) + '</b></div><div class="fin-card"><small>Em aberto</small><b>' + brl(aPagar) + ' <small>a pagar</small></b>' + (aReceber ? "<small>" + brl(aReceber) + " a receber</small>" : "") + "</div>";
    caixa.innerHTML = !finLinhas.length ? vazio("Nenhum lançamento com esses filtros.") :
      '<table class="cartoes"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Conta</th><th class="valor">Valor</th><th>Situação</th><th>Extrato</th></tr></thead><tbody>' +
      finLinhas.map((l) => {
        const [st, cls] = situacaoLanc(l);
        const sinal = l.tipo === "entrada" ? 1 : l.tipo === "saida" ? -1 : 0;
        return '<tr data-fin-abrir="' + esc(l.id) + '" tabindex="0"' + (l.cancelado_em ? ' class="cancelado"' : "") + '><td data-rotulo="Data">' + esc(dm(l.data || l.vencimento)) + (l.data ? "" : " <small>venc.</small>") + "</td>" +
          '<td data-rotulo="Descrição"><b>' + esc(l.descricao) + "</b>" + (l.favorecido ? " <small>· " + esc(l.favorecido) + "</small>" : "") + (l.tem_comprovante ? " 📎" : "") + (l.culto_id ? " <small>(contagem)</small>" : "") + "</td>" +
          '<td data-rotulo="Categoria">' + (l.categoria ? esc(l.categoria) : "Transferência") + "</td>" +
          '<td data-rotulo="Conta">' + esc(l.conta) + (l.conta_destino ? " → " + esc(l.conta_destino) : "") + "</td>" +
          '<td data-rotulo="Valor" class="valor">' + (sinal ? brlSinal(sinal * l.valor) : brl(l.valor)) + "</td>" +
          '<td data-rotulo="Situação"><span class="fin-sit ' + cls + '">' + st + "</span></td>" +
          '<td data-rotulo="Extrato">' + (l.data && !l.cancelado_em ? '<input type="checkbox" data-fin-conc="' + esc(l.id) + '"' + (l.conciliado ? " checked" : "") + ' aria-label="Conferido com o extrato">' : "") + "</td></tr>";
      }).join("") + "</tbody></table>";
    status.textContent = finLinhas.length + (finLinhas.length === 1 ? " lançamento" : " lançamentos") + (finLinhas.length >= 1000 ? " (mostrando os 1000 mais recentes)" : "");
  } catch { caixa.innerHTML = '<div class="aviso-erro">Não conseguimos carregar os lançamentos agora.</div>'; }
}
let finFiltroT = 0;
fFiltros.addEventListener("input", () => { clearTimeout(finFiltroT); finFiltroT = window.setTimeout(finLancamentos, 300); });
fFiltros.addEventListener("submit", (e) => { e.preventDefault(); finLancamentos(); });
function baixarCsv() {
  const linhas = finVista === "lancamentos" ? finLinhas : null;
  const go = async () => {
    const dados: FinLanc[] = linhas || (await api("/admin/fin/lancamentos?mes=" + finMes)).linhas;
    const q = (v: unknown) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const cab = ["Data", "Vencimento", "Tipo", "Descrição", "Favorecido", "Categoria", "Conta", "Conta destino", "Valor", "Forma", "Documento", "Situação", "Conferido", "Motivo do cancelamento"];
    const corpo = dados.map((l) => [l.data || "", l.vencimento || "", l.tipo, l.descricao, l.favorecido || "", l.categoria || "", l.conta, l.conta_destino || "",
      (l.valor / 100).toFixed(2).replace(".", ","), FORMA[String(l.forma)] || "", l.documento || "", situacaoLanc(l)[0], l.conciliado ? "sim" : "", l.cancelado_motivo || ""].map(q).join(";"));
    const blob = new Blob(["﻿" + [cab.map(q).join(";"), ...corpo].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "financeiro-" + finMes + ".csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  go().catch(() => toastFin("Não conseguimos gerar a planilha agora.", true));
}

/* Diálogo do lançamento */
const dlgFin = $<HTMLDialogElement>("[data-fin-dlg]");
const fFin = $<HTMLFormElement>("[data-fin-form]");
const erroFinDlg = $("[data-fin-erro]");
let finAtual: FinLanc | null = null;
const campoFin = (n: string) => fFin.elements.namedItem(n) as HTMLInputElement;
function tipoFin(): string { return (fFin.querySelector<HTMLInputElement>("input[name=tipo]:checked")?.value) || "saida"; }
function ajustarFormFin() {
  const t = tipoFin(), pago = campoFin("ja_pago").checked;
  fFin.querySelectorAll<HTMLElement>('[data-fin-so="cat"]').forEach((x) => { x.hidden = t === "transferencia"; });
  fFin.querySelectorAll<HTMLElement>('[data-fin-so="transf"]').forEach((x) => { x.hidden = t !== "transferencia"; });
  fFin.querySelectorAll<HTMLElement>('[data-fin-so="pago"]').forEach((x) => { x.hidden = !pago; });
  $("[data-fin-conta-lbl]").textContent = t === "transferencia" ? "Sai da conta *" : t === "entrada" ? "Entra na conta *" : "Sai da conta *";
  $("[data-fin-fav-lbl]").textContent = t === "entrada" ? "Recebido de" : "Pago a";
  $("[data-fin-pago-lbl]").textContent = t === "entrada" ? "Já foi recebido" : t === "transferencia" ? "Já foi feita" : "Já foi pago";
  $("[data-fin-data-lbl]").textContent = (t === "entrada" ? "Data do recebimento" : "Data do pagamento") + " *";
  $("[data-fin-venc-opc]").textContent = pago ? "(opcional)" : "*";
  const sel = campoFin("categoria_id") as unknown as HTMLSelectElement, v = sel.value;
  sel.innerHTML = '<option value="">Escolha…</option>' + [...new Set(finCats.filter((c) => c.tipo === t && c.ativa).map((c) => c.grupo))].map((g) => '<optgroup label="' + esc(g) + '">' +
    finCats.filter((c) => c.tipo === t && c.ativa && c.grupo === g).map((c) => '<option value="' + esc(c.id) + '">' + esc(c.nome) + "</option>").join("") + "</optgroup>").join("");
  if ([...sel.options].some((o) => o.value === v)) sel.value = v;
}
fFin.addEventListener("change", (e) => { const n = (e.target as HTMLInputElement).name; if (n === "tipo" || n === "ja_pago") ajustarFormFin(); });
async function abrirLanc(id?: string, tipo = "saida") {
  msgDlg(erroFinDlg, "");
  fFin.reset(); finAtual = null;
  campoFin("id").value = "";
  (fFin.querySelector<HTMLInputElement>('input[name=tipo][value="' + tipo + '"]')!).checked = true;
  campoFin("data").value = hojeLocal(); campoFin("data").max = hojeLocal();
  $("[data-fin-sub]").hidden = true; $("[data-fin-comp-atual]").innerHTML = "";
  $("[data-fin-pagar]").hidden = true; $("[data-fin-cancelar]").hidden = true;
  $<HTMLButtonElement>("[data-fin-salvar]").hidden = false;
  fFin.querySelectorAll<HTMLInputElement>("input,select").forEach((x) => { x.disabled = false; });
  $("[data-fin-titulo]").textContent = id ? "Carregando…" : tipo === "entrada" ? "Nova entrada" : tipo === "transferencia" ? "Nova transferência" : "Nova saída";
  ajustarFormFin();
  if (!dlgFin.open) dlgFin.showModal();
  if (!id) { campoFin("descricao").focus(); return; }
  try {
    const l = (await api("/admin/fin/lancamentos/" + id)).lancamento as FinLanc;
    finAtual = l;
    (fFin.querySelector<HTMLInputElement>('input[name=tipo][value="' + l.tipo + '"]')!).checked = true;
    ajustarFormFin();
    campoFin("id").value = l.id; campoFin("descricao").value = l.descricao; campoFin("valor").value = paraCampo(l.valor);
    (campoFin("categoria_id") as unknown as HTMLSelectElement).value = l.categoria_id || "";
    (campoFin("conta_id") as unknown as HTMLSelectElement).value = l.conta_id;
    (campoFin("conta_destino_id") as unknown as HTMLSelectElement).value = l.conta_destino_id || "";
    campoFin("favorecido").value = l.favorecido || ""; campoFin("ja_pago").checked = !!l.data;
    campoFin("data").value = l.data || hojeLocal(); campoFin("vencimento").value = l.vencimento || "";
    (campoFin("forma") as unknown as HTMLSelectElement).value = l.forma || ""; campoFin("documento").value = l.documento || "";
    campoFin("observacoes").value = l.observacoes || ""; campoFin("conciliado").checked = l.conciliado;
    ajustarFormFin();
    const [st] = situacaoLanc(l);
    $("[data-fin-titulo]").textContent = l.descricao;
    const sub = $("[data-fin-sub]");
    sub.hidden = false;
    sub.innerHTML = "Nº " + esc(l.id) + " · " + esc(st) + " · lançado por " + esc(l.criado_por) +
      (l.culto_id ? "<br><b>Vem da contagem do culto.</b> Para corrigir, use a aba Contagem do culto." : "") +
      (l.recorrencia_id ? "<br>Conta fixa: ajuste o valor deste mês aqui, se precisar." : "") +
      (l.cancelado_em ? "<br><b>Cancelado em " + esc(dm(l.cancelado_em)) + ":</b> " + esc(l.cancelado_motivo) : "");
    if (l.tem_comprovante) $("[data-fin-comp-atual]").innerHTML = ' <button class="btn btn-borda btn-sm" type="button" data-fin-ver-comp>Ver comprovante atual</button>';
    const travado = !!l.culto_id || !!l.cancelado_em;
    if (travado) { fFin.querySelectorAll<HTMLInputElement>("input,select").forEach((x) => { x.disabled = true; }); $<HTMLButtonElement>("[data-fin-salvar]").hidden = true; }
    $("[data-fin-pagar]").hidden = travado || !!l.data;
    $("[data-fin-pagar]").textContent = l.tipo === "entrada" ? "Marcar como recebido hoje" : "Marcar como pago hoje";
    $("[data-fin-cancelar]").hidden = travado;
  } catch { $("[data-fin-titulo]").textContent = "Lançamento"; msgDlg(erroFinDlg, "Não conseguimos abrir esse lançamento agora."); }
}
fFin.addEventListener("submit", async (e) => {
  e.preventDefault();
  const t = tipoFin(), valor = lerDinheiro(campoFin("valor").value), pago = campoFin("ja_pago").checked;
  if (!valor) { msgDlg(erroFinDlg, "Escreva o valor (ex.: 150,00)."); return; }
  if (!pago && !campoFin("vencimento").value) { msgDlg(erroFinDlg, "Sem pagamento, informe o vencimento."); return; }
  const dados = {
    id: campoFin("id").value || undefined, tipo: t, descricao: campoFin("descricao").value, valor,
    categoria_id: campoFin("categoria_id").value, conta_id: campoFin("conta_id").value, conta_destino_id: campoFin("conta_destino_id").value,
    favorecido: campoFin("favorecido").value, data: pago ? campoFin("data").value : null, vencimento: campoFin("vencimento").value || null,
    forma: campoFin("forma").value, documento: campoFin("documento").value, observacoes: campoFin("observacoes").value, conciliado: campoFin("conciliado").checked,
  };
  const arq = $<HTMLInputElement>("[data-fin-arquivo]").files?.[0];
  if (arq && arq.size > 8 * 1024 * 1024) { msgDlg(erroFinDlg, ERROS_FIN["tamanho-invalido"]); return; }
  try {
    const { id } = await api("/admin/fin/lancamentos", { method: "POST", body: JSON.stringify(dados) });
    if (arq) {
      try { await api("/admin/fin/lancamentos/" + id + "/comprovante", { method: "POST", headers: { "Content-Type": arq.type }, body: arq }); }
      catch (x) { await abrirLanc(id); msgDlg(erroFinDlg, "Lançamento salvo, mas o comprovante não foi: " + erroFin(x)); return; }
    }
    dlgFin.close();
    toastFin(dados.id ? "Lançamento atualizado." : "Lançamento salvo.");
  } catch (x) { msgDlg(erroFinDlg, erroFin(x)); }
});
dlgFin.addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  if (alvo.closest("[data-fin-fechar]")) return dlgFin.close();
  if (alvo.closest("[data-fin-ver-comp]") && finAtual) {
    try { const { url } = await api("/admin/fin/lancamentos/" + finAtual.id + "/comprovante"); window.open(url, "_blank", "noopener"); }
    catch { msgDlg(erroFinDlg, "Não conseguimos abrir o comprovante agora."); }
    return;
  }
  if (alvo.closest("[data-fin-pagar]") && finAtual) {
    const valor = lerDinheiro(campoFin("valor").value);
    try {
      await api("/admin/fin/lancamentos/" + finAtual.id + "/pagar", { method: "POST", body: JSON.stringify({ data: hojeLocal(), valor: valor || undefined, conta_id: campoFin("conta_id").value, forma: campoFin("forma").value || undefined }) });
      dlgFin.close(); toastFin(finAtual.tipo === "entrada" ? "Marcado como recebido." : "Marcado como pago.");
    } catch (x) { msgDlg(erroFinDlg, erroFin(x)); }
    return;
  }
  if (alvo.closest("[data-fin-cancelar]") && finAtual) {
    const motivo = prompt("Por que este lançamento vai ser cancelado? (fica registrado)");
    if (motivo == null) return;
    try { await api("/admin/fin/lancamentos/" + finAtual.id + "/cancelar", { method: "POST", body: JSON.stringify({ motivo }) }); dlgFin.close(); toastFin("Lançamento cancelado."); }
    catch (x) { msgDlg(erroFinDlg, erroFin(x)); }
  }
});
dlgFin.addEventListener("close", () => { if (aba === "financeiro") mostrarFin(finVista); });

/* Contagem do culto */
const fCulto = $<HTMLFormElement>("[data-fin-culto]");
const campoCulto = (n: string) => fCulto.elements.namedItem(n) as HTMLInputElement;
function totalCulto() {
  const t = PARTES_CULTO.reduce((s, k) => s + (lerDinheiro(campoCulto(k).value) || 0), 0);
  $("[data-fin-culto-total]").textContent = brl(t);
}
fCulto.addEventListener("input", totalCulto);
function limparCulto() {
  fCulto.reset(); campoCulto("id").value = "";
  campoCulto("data").value = hojeLocal(); campoCulto("data").max = hojeLocal();
  $("[data-fin-culto-titulo]").textContent = "Contagem do culto";
  totalCulto();
}
let finCultosLista: Linha[] = [];
async function finCultos() {
  if (!campoCulto("data").value) limparCulto();
  const caixa = $("[data-fin-cultos]");
  try {
    const j = await api("/admin/fin/cultos?mes=" + finMes);
    finCultosLista = j.cultos;
    const tot = (c: Linha) => PARTES_CULTO.reduce((s, k) => s + Number(c[k] || 0), 0);
    caixa.innerHTML = !finCultosLista.length ? vazio("Nenhuma contagem neste mês.") :
      '<table class="cartoes"><thead><tr><th>Culto</th><th class="valor">Dízimos</th><th class="valor">Ofertas</th><th class="valor">Missões</th><th class="valor">Total</th><th>Contado por</th><th></th></tr></thead><tbody>' +
      finCultosLista.map((c) => '<tr><td data-rotulo="Culto"><b>' + esc(dm(c.data)) + " · " + esc(c.horario) + "</b> <small>" + esc(c.titulo) + "</small></td>" +
        '<td data-rotulo="Dízimos" class="valor">' + brl(Number(c.dizimos_dinheiro) + Number(c.dizimos_pix)) + "</td>" +
        '<td data-rotulo="Ofertas" class="valor">' + brl(Number(c.ofertas_dinheiro) + Number(c.ofertas_pix)) + "</td>" +
        '<td data-rotulo="Missões" class="valor">' + brl(Number(c.missoes_dinheiro) + Number(c.missoes_pix)) + "</td>" +
        '<td data-rotulo="Total" class="valor"><b>' + brl(tot(c)) + "</b></td>" +
        '<td data-rotulo="Contado por">' + esc(c.contado_por || "—") + "</td>" +
        '<td><button class="btn btn-borda btn-sm" type="button" data-fin-culto-editar="' + esc(c.id) + '">Corrigir</button> <button class="btn btn-borda btn-sm perigo" type="button" data-fin-culto-excluir="' + esc(c.id) + '">Excluir</button></td></tr>').join("") +
      '<tr><td><b>Total do mês</b></td><td class="valor">' + brl(finCultosLista.reduce((s, c) => s + Number(c.dizimos_dinheiro) + Number(c.dizimos_pix), 0)) + '</td><td class="valor">' +
      brl(finCultosLista.reduce((s, c) => s + Number(c.ofertas_dinheiro) + Number(c.ofertas_pix), 0)) + '</td><td class="valor">' + brl(finCultosLista.reduce((s, c) => s + Number(c.missoes_dinheiro) + Number(c.missoes_pix), 0)) +
      '</td><td class="valor"><b>' + brl(finCultosLista.reduce((s, c) => s + tot(c), 0)) + "</b></td><td></td><td></td></tr></tbody></table>";
  } catch { caixa.innerHTML = '<div class="aviso-erro">Não conseguimos carregar as contagens agora.</div>'; }
}
fCulto.addEventListener("submit", async (e) => {
  e.preventDefault();
  const dados: Record<string, unknown> = { id: campoCulto("id").value || undefined, data: campoCulto("data").value, horario: campoCulto("horario").value, titulo: campoCulto("titulo").value,
    contado_por: campoCulto("contado_por").value, observacoes: campoCulto("observacoes").value };
  for (const k of PARTES_CULTO) {
    const v = lerDinheiro(campoCulto(k).value);
    if (v === null) { toastFin("O valor de " + NOME_PARTE[k] + " está escrito errado. Use, por exemplo, 1.250,50.", true); campoCulto(k).focus(); return; }
    dados[k] = v;
  }
  try {
    const j = await api("/admin/fin/cultos", { method: "POST", body: JSON.stringify(dados) });
    toastFin("Contagem salva: " + brl(j.total) + ".");
    finMes = String(dados.data).slice(0, 7);
    document.querySelectorAll("[data-fin-mes-nome]").forEach((b) => { b.textContent = nomeMes(finMes); });
    limparCulto(); finCultos();
  } catch (x) { toastFin(erroFin(x), true); }
});

/* Prestação de contas */
async function finRelatorio() {
  const caixa = $("[data-fin-relatorio]");
  caixa.innerHTML = '<p class="msg">Carregando…</p>';
  try {
    const j = await api("/admin/fin/relatorio?mes=" + finMes);
    const cats = j.categorias as { tipo: string; nome: string; grupo: string; realizado: number; orcado: number }[];
    const bloco = (tipo: string, titulo: string) => {
      const cs = cats.filter((c) => c.tipo === tipo && (c.realizado || c.orcado));
      const grupos = [...new Set(cs.map((c) => c.grupo))];
      const total = cs.reduce((s, c) => s + c.realizado, 0), totalOrc = cs.reduce((s, c) => s + c.orcado, 0);
      return "<h4>" + titulo + '</h4><table><thead><tr><th>Categoria</th><th class="valor">Realizado</th><th class="valor">Orçado</th><th class="valor">%</th></tr></thead><tbody>' +
        (cs.length ? grupos.map((g) => { const gs = cs.filter((c) => c.grupo === g);
          return '<tr class="grupo"><td>' + esc(g) + '</td><td class="valor">' + brl(gs.reduce((s, c) => s + c.realizado, 0)) + '</td><td class="valor">' + brl(gs.reduce((s, c) => s + c.orcado, 0)) + "</td><td></td></tr>" +
            gs.map((c) => "<tr><td>" + esc(c.nome) + '</td><td class="valor">' + brl(c.realizado) + '</td><td class="valor">' + (c.orcado ? brl(c.orcado) : "—") + '</td><td class="valor">' +
              (c.orcado ? '<span class="' + (tipo === "saida" && c.realizado > c.orcado ? "neg" : "") + '">' + Math.round(100 * c.realizado / c.orcado) + "%</span>" : "") + "</td></tr>").join(""); }).join("")
          : '<tr><td colspan="4">Nada neste mês.</td></tr>') +
        '<tr class="total"><td>Total</td><td class="valor">' + brl(total) + '</td><td class="valor">' + (totalOrc ? brl(totalOrc) : "—") + "</td><td></td></tr></tbody></table>";
    };
    const ent = cats.filter((c) => c.tipo === "entrada").reduce((s, c) => s + c.realizado, 0), sai = cats.filter((c) => c.tipo === "saida").reduce((s, c) => s + c.realizado, 0);
    const contas = j.contas as { nome: string; inicial: number; final: number }[];
    caixa.innerHTML = "<h3>Prestação de contas · " + esc(nomeMes(j.mes)) + "</h3><p class=\"msg\">Comunidade Graça e Vida · de " + esc(dm(j.inicio)) + " a " + esc(dm(j.fim)) + "/" + esc(j.mes.slice(0, 4)) +
      (j.fechamento ? " · <b>mês fechado</b> em " + esc(j.fechamento.fechado_em) : " · mês ainda aberto (os números podem mudar)") + "</p>" +
      '<h4>Resumo</h4><table><tbody><tr><td>Entradas</td><td class="valor pos">' + brl(ent) + '</td></tr><tr><td>Saídas</td><td class="valor neg">' + brl(sai) + '</td></tr><tr class="total"><td>Resultado do mês</td><td class="valor">' + brlSinal(ent - sai) + "</td></tr></tbody></table>" +
      '<h4>Saldos das contas</h4><table><thead><tr><th>Conta</th><th class="valor">Início do mês</th><th class="valor">Fim do mês</th></tr></thead><tbody>' +
      contas.map((c) => "<tr><td>" + esc(c.nome) + '</td><td class="valor">' + brl(c.inicial) + '</td><td class="valor">' + brl(c.final) + "</td></tr>").join("") +
      '<tr class="total"><td>Total</td><td class="valor">' + brl(contas.reduce((s, c) => s + c.inicial, 0)) + '</td><td class="valor">' + brl(contas.reduce((s, c) => s + c.final, 0)) + "</td></tr></tbody></table>" +
      bloco("entrada", "Entradas por categoria") + bloco("saida", "Saídas por categoria") +
      "<h4>Cultos do mês</h4><p>" + esc(j.cultos.cultos) + (j.cultos.cultos === 1 ? " contagem" : " contagens") + " · dízimos " + brl(j.cultos.dizimos) + " · ofertas " + brl(j.cultos.ofertas) + " · ofertas missionárias " + brl(j.cultos.missoes) + "</p>" +
      (j.abertos.n ? "<h4>Em aberto até o fim do mês</h4><p>" + esc(j.abertos.n) + " conta(s): " + brl(j.abertos.a_pagar) + " a pagar" + (j.abertos.a_receber ? " e " + brl(j.abertos.a_receber) + " a receber" : "") + "</p>" : "") +
      '<div class="assin"><span>Tesouraria</span><span>Pastor / Conselho</span></div>';
    // Fechamento
    const fc = $("[data-fin-fechamento]");
    if (j.fechamento) {
      const sd = (j.fechamento.saldos as { nome: string; sistema: number; extrato: number | null }[]);
      fc.innerHTML = '<h3 class="esc-sub">Fechamento</h3><p class="msg">Fechado em ' + esc(j.fechamento.fechado_em) + " por " + esc(j.fechamento.fechado_por) + ".</p><ul class=\"esc-tab\">" +
        sd.map((s) => "<li><b>" + esc(s.nome) + "</b> sistema " + brl(s.sistema) + (s.extrato != null ? " · extrato " + brl(s.extrato) + (s.extrato !== s.sistema ? ' <b class="neg">diferença de ' + brl(s.extrato - s.sistema) + "</b>" : " ✓") : "") + "</li>").join("") + "</ul>" +
        (eu?.super ? '<div class="linha-botoes"><button class="btn btn-borda btn-sm perigo" type="button" data-fin-reabrir>Reabrir este mês</button></div>' : "");
    } else if (j.mes < finHoje.slice(0, 7)) {
      fc.innerHTML = '<h3 class="esc-sub">Fechar o mês</h3><p class="msg">Confira o saldo de cada conta no fim do mês com o extrato do banco e o dinheiro contado no caixa. Depois de fechado, o mês não aceita mudanças.</p>' +
        '<form class="esc-novo" data-fin-fechar-form>' + contas.map((c, i) => '<div class="campo"><label class="lbl" for="fx' + i + '">' + esc(c.nome) + " (sistema: " + brl(c.final) + ')</label><input id="fx' + i + '" data-conta="' + esc((j.contas as { id: string }[])[i].id) + '" inputmode="decimal" placeholder="Saldo do extrato"></div>').join("") +
        '<div class="campo largo"><label class="lbl" for="fx-obs">Observações</label><input id="fx-obs" name="observacoes" maxlength="500"></div><div class="linha-botoes"><button class="btn btn-preto btn-sm" type="submit">Fechar ' + esc(nomeMes(j.mes).toLowerCase()) + "</button></div></form>";
    } else fc.innerHTML = '<p class="msg">O fechamento fica disponível depois que o mês terminar.</p>';
  } catch { caixa.innerHTML = '<div class="aviso-erro">Não conseguimos montar a prestação de contas agora.</div>'; }
}

/* Configurações */
async function finConfig() {
  try { await carregarFinConfig(); } catch { toastFin("Não conseguimos carregar as configurações.", true); return; }
  const opcCat = (t: string, sel?: string | null) => finCats.filter((c) => c.tipo === t).map((c) => '<option value="' + esc(c.id) + '"' + (c.id === sel ? " selected" : "") + ">" + esc(c.nome) + "</option>").join("");
  const opcConta = (sel?: string) => finContas.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === sel ? " selected" : "") + ">" + esc(c.nome) + "</option>").join("");
  const linhaConta = (c?: FinConta) => '<li data-cfg-conta="' + esc(c?.id || "") + '"' + (c ? "" : ' class="nova"') + '><label>Nome<input name="nome" value="' + esc(c?.nome || "") + '" maxlength="60" placeholder="Nova conta"></label>' +
    '<label>Tipo<select name="tipo"><option value="banco"' + (c?.tipo === "banco" ? " selected" : "") + '>Banco</option><option value="caixa"' + (c?.tipo === "caixa" ? " selected" : "") + ">Caixa</option></select></label>" +
    '<label>Saldo inicial<input name="saldo_inicial" inputmode="decimal" value="' + esc(c ? paraCampo(c.saldo_inicial) : "") + '" placeholder="0,00"></label>' +
    '<label>Na data<input name="saldo_inicial_em" type="date" value="' + esc(c?.saldo_inicial_em || hojeLocal()) + '"></label>' +
    (c ? '<label class="chk"><input type="checkbox" name="ativa"' + (c.ativa ? " checked" : "") + "> ativa</label><span>Saldo hoje: <b>" + brl(c.saldo) + "</b></span>" : "") +
    '<button type="button" data-cfg-salvar="conta">' + (c ? "Salvar" : "Adicionar") + "</button></li>";
  $("[data-fin-cfg-contas]").innerHTML = '<ul class="fin-cfg">' + finContas.map((c) => linhaConta(c)).join("") + linhaConta() + "</ul>";
  const linhaFixa = (f?: FinFixa) => '<li data-cfg-fixa="' + esc(f?.id || "") + '"' + (f ? "" : ' class="nova"') + '><label>Tipo<select name="tipo" data-cfg-tipo><option value="saida"' + (f?.tipo !== "entrada" ? " selected" : "") + '>Saída</option><option value="entrada"' + (f?.tipo === "entrada" ? " selected" : "") + ">Entrada</option></select></label>" +
    '<label>Descrição<input name="descricao" value="' + esc(f?.descricao || "") + '" maxlength="120" placeholder="Ex.: Aluguel"></label>' +
    '<label>Categoria<select name="categoria_id">' + opcCat(f?.tipo || "saida", f?.categoria_id) + "</select></label>" +
    '<label>Conta<select name="conta_id">' + opcConta(f?.conta_id) + "</select></label>" +
    '<label>Valor<input name="valor" inputmode="decimal" value="' + esc(f ? paraCampo(f.valor) : "") + '" placeholder="0,00"></label>' +
    '<label>Dia do vencimento<input name="dia" type="number" min="1" max="31" value="' + esc(f?.dia || 10) + '"></label>' +
    '<label>Pago a<input name="favorecido" value="' + esc(f?.favorecido || "") + '" maxlength="120"></label>' +
    '<label>Desde<input name="inicio" type="date" value="' + esc(f?.inicio || hojeLocal()) + '"></label>' +
    '<label>Até (opcional)<input name="fim" type="date" value="' + esc(f?.fim || "") + '"></label>' +
    (f ? '<label class="chk"><input type="checkbox" name="ativa"' + (f.ativa ? " checked" : "") + "> ativa</label>" : "") +
    '<button type="button" data-cfg-salvar="fixa">' + (f ? "Salvar" : "Adicionar") + "</button></li>";
  $("[data-fin-cfg-fixas]").innerHTML = '<ul class="fin-cfg">' + finFixas.map((f) => linhaFixa(f)).join("") + linhaFixa() + "</ul>" +
    '<div class="linha-botoes"><button class="btn btn-borda btn-sm" type="button" data-fin-gerar>Gerar as contas fixas de ' + esc(nomeMes(finMes).toLowerCase()) + "</button></div>";
  const linhaCat = (c?: FinCat, tipo = "saida") => '<li data-cfg-cat="' + esc(c?.id || "") + '" data-tipo="' + esc(c?.tipo || tipo) + '"' + (c ? "" : ' class="nova"') + '><label>' + (c ? (c.tipo === "entrada" ? "Entrada" : "Saída") : (tipo === "entrada" ? "Nova entrada" : "Nova saída")) +
    '<input name="nome" value="' + esc(c?.nome || "") + '" maxlength="60"></label><label>Grupo<input name="grupo" value="' + esc(c?.grupo || "") + '" maxlength="40" list="fin-grupos"></label>' +
    (c ? '<label class="chk"><input type="checkbox" name="ativa"' + (c.ativa ? " checked" : "") + "> ativa</label>" : "") + '<button type="button" data-cfg-salvar="cat">' + (c ? "Salvar" : "Adicionar") + "</button></li>";
  const grupos = [...new Set(finCats.map((c) => c.grupo))];
  $("[data-fin-cfg-cats]").innerHTML = '<datalist id="fin-grupos">' + grupos.map((g) => '<option value="' + esc(g) + '">').join("") + "</datalist>" +
    '<ul class="fin-cfg">' + finCats.map((c) => linhaCat(c)).join("") + linhaCat(undefined, "entrada") + linhaCat(undefined, "saida") + "</ul>";
  // Orçamento
  const ano = finMes.slice(0, 4);
  try {
    const o = await api("/admin/fin/orcamento?ano=" + ano);
    const val = (id: string) => (o.itens as { categoria_id: string; valor_mensal: number }[]).find((x) => x.categoria_id === id)?.valor_mensal || 0;
    $("[data-fin-cfg-orc]").innerHTML = '<p class="msg">Quanto se espera por mês em ' + esc(ano) + ' (deixe vazio o que não tiver orçamento). A prestação de contas compara com o realizado.</p><form data-fin-orc data-ano="' + esc(ano) + '"><table class="fin-orc cartoes"><thead><tr><th>Categoria</th><th class="valor">Por mês</th></tr></thead><tbody>' +
      ["saida", "entrada"].map((t) => '<tr><td colspan="2"><b>' + (t === "saida" ? "Saídas" : "Entradas") + "</b></td></tr>" + finCats.filter((c) => c.tipo === t && c.ativa).map((c) => '<tr><td data-rotulo="Categoria">' + esc(c.nome) +
        ' <small>' + esc(c.grupo) + '</small></td><td data-rotulo="Por mês" class="valor"><input data-orc="' + esc(c.id) + '" inputmode="decimal" value="' + esc(paraCampo(val(c.id))) + '" placeholder="0,00"></td></tr>').join("")).join("") +
      '</tbody></table><div class="linha-botoes"><button class="btn btn-preto btn-sm" type="submit">Salvar orçamento de ' + esc(ano) + "</button></div></form>";
  } catch { $("[data-fin-cfg-orc]").innerHTML = '<p class="msg">Não conseguimos carregar o orçamento.</p>'; }
}
async function salvarCfg(li: HTMLElement, qual: string) {
  const v = (n: string) => li.querySelector<HTMLInputElement>('[name="' + n + '"]');
  try {
    if (qual === "conta") {
      const saldo = lerDinheiro(v("saldo_inicial")!.value);
      if (saldo === null) { toastFin("Saldo inicial escrito errado.", true); return; }
      await api("/admin/fin/contas", { method: "POST", body: JSON.stringify({ id: li.dataset.cfgConta || undefined, nome: v("nome")!.value, tipo: v("tipo")!.value, saldo_inicial: saldo, saldo_inicial_em: v("saldo_inicial_em")!.value, ativa: v("ativa") ? v("ativa")!.checked : true }) });
    } else if (qual === "fixa") {
      const valor = lerDinheiro(v("valor")!.value);
      if (!valor) { toastFin("Escreva o valor da conta fixa.", true); return; }
      await api("/admin/fin/recorrencias", { method: "POST", body: JSON.stringify({ id: li.dataset.cfgFixa || undefined, tipo: v("tipo")!.value, descricao: v("descricao")!.value, categoria_id: v("categoria_id")!.value,
        conta_id: v("conta_id")!.value, valor, dia: v("dia")!.value, favorecido: v("favorecido")!.value, inicio: v("inicio")!.value, fim: v("fim")!.value || null, ativa: v("ativa") ? v("ativa")!.checked : true }) });
    } else {
      await api("/admin/fin/categorias", { method: "POST", body: JSON.stringify({ id: li.dataset.cfgCat || undefined, tipo: li.dataset.tipo, nome: v("nome")!.value, grupo: v("grupo")!.value, ativa: v("ativa") ? v("ativa")!.checked : true }) });
    }
    toastFin("Salvo."); finConfig();
  } catch (x) { toastFin(erroFin(x), true); }
}

/* Eventos da aba */
$('[data-sec="financeiro"]').addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  const vi = alvo.closest<HTMLElement>("[data-fin-vista]");
  if (vi) return mostrarFin(vi.dataset.finVista!);
  const mes = alvo.closest<HTMLElement>("[data-fin-mes]");
  if (mes) { const [a, m] = finMes.split("-").map(Number); finMes = new Date(Date.UTC(a, m - 1 + Number(mes.dataset.finMes), 1)).toISOString().slice(0, 7); return mostrarFin(finVista); }
  const nv = alvo.closest<HTMLElement>("[data-fin-novo]");
  if (nv) return void abrirLanc(undefined, nv.dataset.finNovo);
  const conc = alvo.closest<HTMLInputElement>("[data-fin-conc]");
  if (conc) {
    try { await api("/admin/fin/lancamentos/" + conc.dataset.finConc + "/conciliar", { method: "POST", body: JSON.stringify({ conciliado: conc.checked }) }); }
    catch (x) { conc.checked = !conc.checked; toastFin(erroFin(x), true); }
    return;
  }
  const ab = alvo.closest<HTMLElement>("[data-fin-abrir]");
  if (ab) return void abrirLanc(ab.dataset.finAbrir);
  if (alvo.closest("[data-fin-csv]")) return baixarCsv();
  if (alvo.closest("[data-fin-imprimir]")) return window.print();
  if (alvo.closest("[data-fin-culto-limpar]")) return limparCulto();
  const ce = alvo.closest<HTMLElement>("[data-fin-culto-editar]");
  if (ce) {
    const c = finCultosLista.find((x) => x.id === ce.dataset.finCultoEditar)!;
    limparCulto();
    for (const k of ["id", "data", "horario", "titulo", "contado_por", "observacoes"]) campoCulto(k).value = c[k] == null ? "" : String(c[k]);
    for (const k of PARTES_CULTO) campoCulto(k).value = paraCampo(Number(c[k]));
    $("[data-fin-culto-titulo]").textContent = "Corrigir a contagem de " + dm(c.data);
    totalCulto(); fCulto.scrollIntoView({ block: "start" });
    return;
  }
  const cx = alvo.closest<HTMLElement>("[data-fin-culto-excluir]");
  if (cx) {
    if (!confirm("Excluir esta contagem? Os lançamentos dela saem do caixa e do banco.")) return;
    try { await api("/admin/fin/cultos/" + cx.dataset.finCultoExcluir + "/excluir", { method: "POST" }); toastFin("Contagem excluída."); finCultos(); }
    catch (x) { toastFin(erroFin(x), true); }
    return;
  }
  if (alvo.closest("[data-fin-reabrir]")) {
    if (!confirm("Reabrir " + nomeMes(finMes).toLowerCase() + "? Ele volta a aceitar mudanças.")) return;
    try { await api("/admin/fin/fechamento/reabrir", { method: "POST", body: JSON.stringify({ mes: finMes }) }); toastFin("Mês reaberto."); finRelatorio(); }
    catch (x) { toastFin(erroFin(x), true); }
    return;
  }
  if (alvo.closest("[data-fin-gerar]")) {
    try { const j = await api("/admin/fin/recorrencias/gerar", { method: "POST", body: JSON.stringify({ mes: finMes }) }); toastFin(j.criados ? j.criados + " conta(s) criada(s) em " + nomeMes(finMes).toLowerCase() + "." : "As contas fixas desse mês já estavam criadas."); }
    catch (x) { toastFin(erroFin(x), true); }
    return;
  }
  const cs = alvo.closest<HTMLElement>("[data-cfg-salvar]");
  if (cs) return void salvarCfg(cs.closest("li")!, cs.dataset.cfgSalvar!);
});
$('[data-sec="financeiro"]').addEventListener("change", (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.matches("[data-cfg-tipo]")) {
    const sel = t.closest("li")!.querySelector<HTMLSelectElement>('[name="categoria_id"]')!;
    sel.innerHTML = finCats.filter((c) => c.tipo === t.value).map((c) => '<option value="' + esc(c.id) + '">' + esc(c.nome) + "</option>").join("");
  }
});
$('[data-sec="financeiro"]').addEventListener("keydown", (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>("tr[data-fin-abrir]");
  if (tr && (e.key === "Enter" || e.key === " ") && !(e.target as HTMLElement).matches("input")) { e.preventDefault(); abrirLanc(tr.dataset.finAbrir); }
});
$('[data-sec="financeiro"]').addEventListener("submit", async (e) => {
  const f = e.target as HTMLFormElement;
  if (f.matches("[data-fin-fechar-form]")) {
    e.preventDefault();
    const extratos: Record<string, number> = {};
    for (const i of f.querySelectorAll<HTMLInputElement>("[data-conta]")) {
      if (!i.value.trim()) continue;
      const v = lerDinheiro(i.value.replace(/^-/, ""));
      if (v === null) { toastFin("Saldo do extrato escrito errado.", true); return; }
      extratos[i.dataset.conta!] = i.value.trim().startsWith("-") ? -v : v;
    }
    if (!confirm("Fechar " + nomeMes(finMes).toLowerCase() + "? Depois disso o mês não aceita mudanças (só o Super Admin reabre).")) return;
    try {
      const j = await api("/admin/fin/fechamento", { method: "POST", body: JSON.stringify({ mes: finMes, extratos, observacoes: (f.elements.namedItem("observacoes") as HTMLInputElement).value }) });
      const dif = (j.saldos as { extrato: number | null; sistema: number }[]).filter((s) => s.extrato != null && s.extrato !== s.sistema).length;
      toastFin(dif ? "Mês fechado, mas " + dif + " conta(s) com diferença entre o sistema e o extrato. Confira." : "Mês fechado. Saldos conferem.", dif > 0);
      finRelatorio();
    } catch (x) { toastFin(erroFin(x), true); }
  }
  if (f.matches("[data-fin-orc]")) {
    e.preventDefault();
    const itens: { categoria_id: string; valor_mensal: number }[] = [];
    for (const i of f.querySelectorAll<HTMLInputElement>("[data-orc]")) {
      const v = lerDinheiro(i.value);
      if (v === null) { toastFin("Algum valor do orçamento está escrito errado.", true); i.focus(); return; }
      itens.push({ categoria_id: i.dataset.orc!, valor_mensal: v });
    }
    try { await api("/admin/fin/orcamento", { method: "POST", body: JSON.stringify({ ano: f.dataset.ano, itens }) }); toastFin("Orçamento salvo."); }
    catch (x) { toastFin(erroFin(x), true); }
  }
});

/* ---------- avisos do site (faixa na página inicial) ---------- */
type Aviso = { id: string; texto: string; botao_texto: string | null; botao_link: string | null; inicio: string; fim: string; ativo: boolean; no_ar: boolean; criado_por: string };
const formAviso = $<HTMLFormElement>("[data-form-aviso]");
let avisos: Aviso[] = [];
const dataHora = (v: string) => { const [d, h] = v.split("T"); return d.split("-").reverse().join("/") + " " + h; };

/* ---------- banco de fotos (equipe de mídia e criativos) ----------
   As fotos ficam em /img/banco/. Para acrescentar: salve o .jpg lá e coloque uma linha aqui. */
const FOTOS: { a: string; t: string; l: string; h?: boolean }[] = [
  { a: "louvor-atos-2", t: "Louvor", l: "Ministra cantando, com “Como em Atos 2” no telão", h: true },
  { a: "louvor-no-palco", t: "Louvor", l: "Ministra de verde e amarelo com a banda", h: true },
  { a: "louvor-santa-ceia", t: "Louvor", l: "Ministro de braços abertos, com a mesa da Santa Ceia" },
  { a: "adoracao-na-pista", t: "Louvor", l: "Irmão adorando de mão levantada, com bateria e banda" },
  { a: "danca-e-banda", t: "Dança", l: "Bailarina diante da banda e da bandeira do Brasil", h: true },
  { a: "danca-com-bandeiras", t: "Dança", l: "Dança com bandeiras de adoração azul e amarela" },
  { a: "danca-alegria", t: "Dança", l: "Bailarina sorrindo, de vinho, diante do palco" },
  { a: "danca-adoracao", t: "Dança", l: "Bailarina de mãos erguidas, com a ministra e o violão" },
  { a: "santa-ceia-calice", t: "Santa Ceia", l: "Cálice da Ceia com 1 Coríntios 11.24 no telão" },
  { a: "abraco", t: "Comunhão", l: "Abraço entre irmãos depois do culto" },
];
let temaFoto = "";
function carregarFotos() {
  const temas = [...new Set(FOTOS.map((f) => f.t))];
  $("[data-fotos-temas]").innerHTML = ["", ...temas].map((t) =>
    '<button class="btn btn-borda btn-sm" type="button" data-foto-tema="' + esc(t) + '" aria-pressed="' + (t === temaFoto) + '">' + (t ? esc(t) : "Todas") + "</button>").join("");
  const lista = FOTOS.filter((f) => !temaFoto || f.t === temaFoto);
  $("[data-fotos]").innerHTML = lista.map((f) => {
    const src = "/img/banco/" + f.a + ".jpg";
    return '<figure class="foto-banco' + (f.h ? " deitada" : "") + '"><a href="' + src + '" target="_blank" rel="noopener"><img src="' + src + '" alt="' + esc(f.l) +
      '" loading="lazy" decoding="async"></a><figcaption><span class="tag">' + esc(f.t) + "</span> " + esc(f.l) + (f.h ? " · horizontal" : " · vertical") +
      '</figcaption><div class="acoes"><a class="btn btn-preto btn-sm" href="' + src + '" download="graca-e-vida-' + f.a + '.jpg">Baixar</a>' +
      '<button class="btn btn-borda btn-sm" type="button" data-foto-link="' + src + '">Copiar link</button></div></figure>';
  }).join("");
}
$("[data-sec=fotos]").addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  const t = alvo.closest<HTMLButtonElement>("[data-foto-tema]");
  if (t) { temaFoto = t.dataset.fotoTema || ""; carregarFotos(); return; }
  const b = alvo.closest<HTMLButtonElement>("[data-foto-link]");
  if (!b) return;
  try { await navigator.clipboard.writeText(location.origin + b.dataset.fotoLink); b.textContent = "Link copiado"; }
  catch { b.textContent = "Não deu para copiar"; }
  setTimeout(() => { b.textContent = "Copiar link"; }, 2000);
});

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

/* ---------- visitas do site (Super e Admin) ----------
   Só números por dia e página: o site não guarda IP, cookie nem nada que identifique alguém. */
const NOME_PAGINA: Record<string, string> = {
  inicio: "Início", primeira: "Primeira vez", eventos: "Eventos", aovivo: "Ao vivo", devocional: "Graça Diária", oracao: "Mural de oração",
  contribua: "Semear", missoes: "Missões", "missoes-contribua": "Missões · contribuir", historia: "Nossa caminhada", downloads: "Materiais das células",
  escala: "Escala", "projeto-de-vida": "Projeto de Vida", app: "Instalar o app", outra: "Outras páginas",
};
async function carregarVisitas() {
  try {
    const j = await api("/admin/visitas");
    const dias = j.dias as { data: string; visitantes: number; visualizacoes: number; pelo_app: number }[];
    const soma = (n: number, k: "visitantes" | "visualizacoes" | "pelo_app") => dias.slice(-n).reduce((s, d) => s + d[k], 0);
    const num = (n: number) => n.toLocaleString("pt-BR");
    const bloco = (rot: string, n: number) =>
      '<div class="vis-num"><small>' + rot + "</small><b>" + num(soma(n, "visitantes")) + "</b><span>" + (soma(n, "visitantes") === 1 ? "pessoa" : "pessoas") + " · " + num(soma(n, "visualizacoes")) + " páginas</span></div>";
    const app30 = soma(30, "pelo_app"), pag30 = soma(30, "visualizacoes");
    $("[data-vis-resumo]").innerHTML = bloco("Hoje", 1) + bloco("Últimos 7 dias", 7) + bloco("Últimos 30 dias", 30) +
      '<div class="vis-num"><small>Pelo app instalado</small><b>' + (pag30 ? Math.round((app30 / pag30) * 100) : 0) + "%</b><span>das páginas em 30 dias</span></div>";
    const max = Math.max(1, ...dias.map((d) => d.visitantes));
    $("[data-vis-grafico]").innerHTML = dias.map((d) => {
      const [, m, dd] = d.data.split("-");
      const dom = new Date(d.data + "T12:00").getDay() === 0;
      return '<div class="vis-dia' + (dom ? " dom" : "") + '" title="' + dd + "/" + m + ": " + d.visitantes + " pessoas, " + d.visualizacoes + ' páginas"><i style="height:' +
        Math.round((d.visitantes / max) * 100) + '%"></i><small>' + (dom || d === dias[dias.length - 1] ? dd + "/" + m : "") + "</small></div>";
    }).join("");
    const pags = j.paginas as { pagina: string; visualizacoes: number; visitantes: number }[];
    $("[data-vis-paginas]").innerHTML = pags.length === 0 ? vazio("Ainda não há visitas contadas.") :
      '<table class="cartoes"><thead><tr><th>Página</th><th>Páginas abertas</th><th>Entraram por ela</th></tr></thead><tbody>' +
      pags.map((p) => '<tr><td data-rotulo="Página"><b>' + esc(NOME_PAGINA[p.pagina] || p.pagina) + '</b></td><td data-rotulo="Páginas abertas">' + num(p.visualizacoes) +
        '</td><td data-rotulo="Entraram por ela">' + num(p.visitantes) + "</td></tr>").join("") + "</tbody></table>";
    $("[data-vis-desde]").textContent = j.total.desde
      ? "Contando desde " + j.total.desde.split("-").reverse().join("/") + ": " + num(j.total.visitantes) + " visitas de pessoas e " + num(j.total.visualizacoes) + " páginas abertas no total."
      : "O contador começa a somar a partir de agora.";
  } catch { status.textContent = "Não conseguimos carregar as visitas agora."; }
}

/* ---------- notificações no app (só super) ----------
   Vão para todos os aparelhos que aceitaram receber avisos. Nada de nomes nem dados pessoais no texto. */
type AvisoPush = { id: string; titulo: string; corpo: string; link: string; situacao: string; total: number | null; sucesso: number | null; criado_por: string; enviar_em: string; enviado_em: string | null };
const MODELOS_PUSH: { nome: string; titulo: string; corpo: string; link: string }[] = [
  { nome: "Santa Ceia amanhã", titulo: "🍞 Amanhã é dia de Santa Ceia", corpo: "No culto de celebração, às 19h. Venha celebrar com a gente!", link: "/eventos/" },
  { nome: "Culto hoje", titulo: "⛪ Hoje tem culto!", corpo: "Culto de celebração às 19h, na Rua Independência, 259. Te esperamos!", link: "/eventos/" },
  { nome: "Ao vivo agora", titulo: "🔴 Estamos ao vivo", corpo: "O culto já começou. Assista agora pelo site.", link: "/ao-vivo/" },
  { nome: "Culto especial", titulo: "✨ Culto especial neste domingo", corpo: "Às 19h. Convide sua família e seus amigos!", link: "/eventos/" },
  { nome: "Evento com inscrição", titulo: "📅 Inscrições abertas", corpo: "Garanta sua vaga pelo site. As vagas são limitadas.", link: "/eventos/" },
  { nome: "Pedido de oração", titulo: "🙏 Como podemos orar por você?", corpo: "Mande seu pedido de oração pelo site. Nossa equipe ora por cada um.", link: "/oracao/" },
  { nome: "Oração hoje", titulo: "🙏 Hoje à noite tem oração", corpo: "Às 20h, aqui na igreja. Traga seus pedidos!", link: "/oracao/" },
  { nome: "Graça Diária", titulo: "📖 Sua Graça Diária está esperando", corpo: "Leia, ore e responda ao quiz de hoje.", link: "/devocional/" },
  { nome: "Primeira vez", titulo: "🤝 Convide alguém para o culto", corpo: "Mande o link da Primeira vez para quem você quer ver lá no domingo.", link: "/primeira-vez/" },
  { nome: "Mudança de horário", titulo: "⚠️ Atenção: mudança de horário", corpo: "Neste domingo o culto será às 18h. Te esperamos!", link: "/eventos/" },
];
const formPush = $<HTMLFormElement>("[data-form-push]");
let avisosPush: AvisoPush[] = [];
const SITUACAO_PUSH: Record<string, string> = { agendado: "Agendado", enviando: "Enviando", enviado: "Enviado", cancelado: "Cancelado" };
function prevPush() {
  const f = formPush.elements;
  $("[data-push-prev-t]").textContent = (f.namedItem("titulo") as HTMLInputElement).value || "Título do aviso";
  $("[data-push-prev-c]").textContent = (f.namedItem("corpo") as HTMLTextAreaElement).value || "Texto do aviso";
}
async function carregarNotificacoes() {
  $("[data-push-modelos]").innerHTML = MODELOS_PUSH.map((m, i) =>
    '<button class="btn btn-borda btn-sm" type="button" data-push-modelo="' + i + '">' + esc(m.nome) + "</button>").join("");
  try {
    const j = await api("/admin/notificacoes");
    avisosPush = j.avisos;
    const n = j.inscritos;
    $("[data-push-inscritos]").textContent = n.aparelhos === 1 ? "1 aparelho recebe as notificações." : n.aparelhos + " aparelhos recebem as notificações" +
      (n.avisos < n.aparelhos ? " (" + n.avisos + " com os avisos ligados)." : ".");
    $("[data-lista-push]").innerHTML = avisosPush.length === 0 ? vazio("Nenhuma notificação ainda.") :
      '<table class="cartoes"><thead><tr><th>Notificação</th><th>Quando</th><th>Situação</th><th></th></tr></thead><tbody>' +
      avisosPush.map((v) => '<tr><td data-rotulo="Notificação"><b>' + esc(v.titulo) + "</b><br><small>" + esc(v.corpo) + " · abre " + esc(v.link) + "</small></td>" +
        '<td data-rotulo="Quando">' + esc(dataHora(v.enviado_em || v.enviar_em)) + "</td>" +
        '<td data-rotulo="Situação"><span class="tag' + (v.situacao === "cancelado" ? " bloq" : "") + '">' + esc(SITUACAO_PUSH[v.situacao] || v.situacao) + "</span>" +
        (v.situacao === "enviado" && v.total != null ? "<br><small>chegou a " + v.sucesso + " de " + v.total + "</small>" : "") + "</td>" +
        "<td>" + (v.situacao === "agendado" ? '<div class="acoes"><button class="btn btn-borda" type="button" data-push-editar="' + esc(v.id) + '">Editar</button>' +
          '<button class="btn btn-borda" type="button" data-push-cancelar="' + esc(v.id) + '">Cancelar</button></div>' : "") + "</td></tr>").join("") +
      "</tbody></table>";
  } catch { status.textContent = "Não conseguimos carregar as notificações agora."; }
}
function botaoPush(agendar: boolean) {
  ($("[data-push-quando]") as HTMLElement).hidden = !agendar;
  formPush.querySelector<HTMLButtonElement>("button[type=submit]")!.textContent = agendar ? "Agendar notificação" : "Enviar agora";
}
function limparPush() {
  formPush.reset();
  (formPush.elements.namedItem("id") as HTMLInputElement).value = "";
  $("[data-push-titulo-form]").textContent = "Nova notificação";
  $("[data-push-cancelar-ed]").hidden = true;
  botaoPush(false);
  prevPush();
}
formPush.addEventListener("input", prevPush);
formPush.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === "modo") botaoPush(t.value === "agendar");
});
formPush.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(formPush);
  const agora = fd.get("modo") !== "agendar";
  const quando = String(fd.get("quando") || "");
  if (!agora && !quando) { status.textContent = "Escolha o dia e a hora do envio."; return; }
  if (agora && !confirm("Enviar agora para todos os aparelhos? Não dá para desfazer depois que sair.")) return;
  status.textContent = agora ? "Enviando…" : "Agendando…";
  try {
    const j = await api("/admin/notificacoes", {
      method: "POST",
      body: JSON.stringify({ id: fd.get("id"), titulo: fd.get("titulo"), corpo: fd.get("corpo"), link: fd.get("link") || "/", quando: agora ? "agora" : quando }),
    });
    limparPush();
    status.textContent = agora ? "Enviada! Chegou a " + (j.enviado?.ok ?? 0) + " aparelho(s)." : "Notificação agendada.";
    await carregarNotificacoes();
  } catch (x) {
    const m = (x as Error).message;
    status.textContent = m === "link-invalido" ? "O link precisa ser uma página do site, começando com / (ex.: /eventos/)."
      : m === "faltam-dados" ? "Preencha o título e o texto." : m === "ja-enviado" ? "Essa notificação já saiu ou foi cancelada."
      : m === "push-desligado" ? "As notificações não estão configuradas no servidor." : "Não conseguimos enviar agora.";
  }
});
$("[data-push-cancelar-ed]").addEventListener("click", limparPush);
$("[data-sec=notificacoes]").addEventListener("click", async (e) => {
  const alvo = e.target as HTMLElement;
  const mod = alvo.closest<HTMLButtonElement>("[data-push-modelo]");
  if (mod) {
    const m = MODELOS_PUSH[Number(mod.dataset.pushModelo)];
    const f = formPush.elements;
    (f.namedItem("titulo") as HTMLInputElement).value = m.titulo;
    (f.namedItem("corpo") as HTMLTextAreaElement).value = m.corpo;
    (f.namedItem("link") as HTMLInputElement).value = m.link;
    prevPush();
    (f.namedItem("titulo") as HTMLInputElement).focus();
    return;
  }
  const ed = alvo.closest<HTMLButtonElement>("[data-push-editar]");
  if (ed) {
    const v = avisosPush.find((x) => x.id === ed.dataset.pushEditar)!;
    const f = formPush.elements;
    (f.namedItem("id") as HTMLInputElement).value = v.id;
    (f.namedItem("titulo") as HTMLInputElement).value = v.titulo;
    (f.namedItem("corpo") as HTMLTextAreaElement).value = v.corpo;
    (f.namedItem("link") as HTMLInputElement).value = v.link;
    (formPush.querySelector('[name=modo][value=agendar]') as HTMLInputElement).checked = true;
    (f.namedItem("quando") as HTMLInputElement).value = v.enviar_em;
    botaoPush(true);
    $("[data-push-titulo-form]").textContent = "Editar notificação agendada";
    $("[data-push-cancelar-ed]").hidden = false;
    prevPush();
    formPush.scrollIntoView({ behavior: "smooth" });
    return;
  }
  const ca = alvo.closest<HTMLButtonElement>("[data-push-cancelar]");
  if (ca && confirm("Cancelar esta notificação agendada? Ela não vai ser enviada.")) {
    ca.disabled = true;
    await api("/admin/notificacoes/" + ca.dataset.pushCancelar + "/cancelar", { method: "POST" }).catch(() => { status.textContent = "Não conseguimos cancelar agora."; });
    await carregarNotificacoes();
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
  trocar.hidden = !GESTAO && !eu.perm.pessoas && !eu.perm.financeiro;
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
