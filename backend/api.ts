/* Comunidade Graça e Vida · API do site (Neon Function "api")
 *
 * Público (sem login):
 *   GET  /?acao=mural      pedidos aprovados do mural
 *   GET  /?acao=eventos    eventos publicados de hoje em diante
 *   GET  /?acao=teste      checa a ligação com o banco
 *   POST /                 formulários: { tipo: "visitante" | "inscricao" | "oracao" | "orei", ... }
 *   POST /mural/live       consulta selada do Realtime para o mural ao vivo
 *
 * Convite (Authorization: Bearer <JWT>, qualquer conta logada):
 *   GET  /convite?token=...        o link ainda vale?
 *   POST /convite/aceitar          { token } -> entra para a equipe com o nível do convite
 *
 * Admin (Authorization: Bearer <JWT do Neon Auth>; dono em SUPER_ADMIN_IDS ou membro ativo da tabela equipe).
 * O que cada nível pode fazer está em NIVEIS.
 *   GET  /admin/eu, /admin/historico
 *   POST /visita                   contador de visitas (público, sem identificar ninguém)
 *   Visitas (Super e Admin): GET /admin/visitas
 *   Notificações (só super): GET /admin/notificacoes · POST /admin/notificacoes, /admin/notificacoes/:id/cancelar
 *   GET  /admin/equipe · POST /admin/convites, /admin/convites/:id/revogar,
 *        /admin/equipe/adicionar, /admin/equipe/acao                       (só super)
 *   GET  /admin/eventos · POST /admin/eventos, /admin/eventos/:id/arte, /admin/eventos/:id/excluir
 *   GET  /admin/:tabela            visitantes | inscricoes | oracao
 *   POST /admin/oracao/:id         { aprovado?: boolean, visibilidade?: "Mural" | "Privado" }
 *   POST /admin/exportar/:tabela   gera CSV no Object Storage e devolve link temporário
 *   Gestão (perm.pessoas): GET /admin/pessoas, /admin/pessoas/aniversariantes, /admin/pessoas/:id, /admin/familias
 *        POST /admin/pessoas, /admin/pessoas/:id/arquivar, /admin/pessoas/do-visitante/:id, /admin/familias
 *        Jornada: GET /admin/jornada[?encerrados=1], /admin/jornada/:id
 *                 POST /admin/jornada/:id, /admin/jornada/:id/contato, /admin/jornada/:id/encerrar
 *        Células: GET /admin/celulas, /admin/celulas/:id, /admin/celulas/:id/reuniao?data=
 *                 POST /admin/celulas, /admin/celulas/:id/membros, /admin/celulas/:id/reuniao
 *        Escala:  GET /admin/ministerios, /admin/escala?mes=AAAA-MM
 *                 POST /admin/ministerios/:id/funcoes, /admin/ministerios/:id/membros, /admin/escala/eventos,
 *                      /admin/escala/domingos, /admin/escala/eventos/:id/excluir, /admin/escala/eventos/:id/itens,
 *                      /admin/escala/itens/:id, /admin/escala/indisponivel, /admin/escala/indisponivel/:id/excluir
 *   Financeiro (perm.financeiro: Tesouraria e Super): GET /admin/fin/config, /admin/fin/painel, /admin/fin/lancamentos[?mes,conta,categoria,tipo,situacao,q],
 *        /admin/fin/lancamentos/:id, /admin/fin/lancamentos/:id/comprovante, /admin/fin/cultos?mes, /admin/fin/relatorio?mes, /admin/fin/orcamento?ano
 *        POST /admin/fin/contas, /admin/fin/categorias, /admin/fin/recorrencias, /admin/fin/recorrencias/gerar, /admin/fin/lancamentos,
 *             /admin/fin/lancamentos/:id/{pagar,cancelar,conciliar,comprovante}, /admin/fin/cultos, /admin/fin/cultos/:id/excluir,
 *             /admin/fin/orcamento, /admin/fin/fechamento, /admin/fin/fechamento/reabrir (só Super)
 */
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { Pool } from "pg";
import { attachDatabasePool } from "@neon/functions";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createRealtime, rawSql } from "@neon/realtime/server";
import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";
import { createHash, randomBytes } from "node:crypto";
import { handleAuthProxyRequest } from "@neon/auth/server";
import { parseTriggerDelivery } from "@neon/functions/triggers";
import { sendNotification, setVapidDetails } from "web-push";
import { z } from "zod";

const FUSO = "America/Sao_Paulo";
const ORIGENS = [/^https:\/\/(www\.)?gracaevida\.com$/, /^https:\/\/tiagohp42\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
  // Origens extras só para branches de teste (ex.: o Preview da Vercel), separadas por vírgula
  ...(process.env.ORIGENS_EXTRA || "").split(",").map((o) => o.trim()).filter(Boolean).map((o) => new RegExp("^" + o.replace(/[.]/g, "\\.").replace(/\*/g, "[a-z0-9-]+") + "$"))];

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
attachDatabasePool(pool);

const realtime = createRealtime({
  secret: (process.env.REALTIME_SECRET || process.env.NEON_REALTIME_SECRET)!,
  db: new URL(process.env.DATABASE_URL!).pathname.slice(1),
});

const files = new Files({ adapter: neon({ bucket: "assets" }) });
// Comprovantes do financeiro: bucket privado, aberto só por link temporário para Tesouraria e Super
const comprovantes = new Files({ adapter: neon({ bucket: "financeiro" }) });
// Artes dos eventos: bucket público, lido direto pelo site
const artes = new Files({ adapter: neon({ bucket: "eventos" }) });

const jwks = createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL!));
const issuer = new URL(process.env.NEON_AUTH_BASE_URL!).origin;
// Super admins pelo id da conta no Neon Auth (o e-mail sozinho não basta: o cadastro não verifica e-mail)
const SUPER = (process.env.SUPER_ADMIN_IDS || "").split(",").map((e) => e.trim()).filter(Boolean);
const CONVITE_DIAS = 7;

/* ---------- utilidades ---------- */
function txt(v: unknown, max = 200): string {
  return String(v ?? "").trim().slice(0, max);
}
function data(v: unknown): string | null {
  const s = txt(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
function primeiroNome(nome: string): string {
  return nome.split(/\s+/)[0] || "";
}
function dm(d: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: FUSO }).format(d);
}

// Limite simples por IP (por isolate): 10 envios por minuto
const envios = new Map<string, number[]>();
function limiteOk(ip: string): boolean {
  const agora = Date.now();
  const lista = (envios.get(ip) || []).filter((t) => agora - t < 60_000);
  if (lista.length >= 10) return false;
  lista.push(agora);
  envios.set(ip, lista);
  if (envios.size > 5000) envios.clear();
  return true;
}
function ipDe(c: Context): string {
  return (c.req.header("x-forwarded-for") || "").split(",")[0].trim() || "?";
}

/* ---------- mural ---------- */
type LinhaMural = { id: string; autor_publico: string; pedido: string; criado_em: Date; oracoes: number };

const SQL_MURAL =
  "SELECT id, autor_publico, pedido, criado_em, oracoes FROM pedidos_oracao " +
  "WHERE visibilidade = 'Mural' AND aprovado ORDER BY criado_em DESC LIMIT 60";

async function mural() {
  const { rows } = await pool.query<LinhaMural>(SQL_MURAL);
  return rows.map((r) => ({ id: String(r.id), autor: r.autor_publico, texto: r.pedido, data: dm(r.criado_em), oracoes: r.oracoes }));
}

/* ---------- formulários ---------- */
async function salvar(d: Record<string, unknown>): Promise<string | null> {
  if (d.tipo === "visitante") {
    const nome = txt(d.nome, 120), whatsapp = txt(d.whatsapp, 20);
    if (!nome || !whatsapp || d.consentimento !== true) return "faltam-dados";
    const pedido = txt(d.pedido, 600);
    await pool.query(
      `WITH v AS (
         INSERT INTO visitantes (nome, whatsapp, email, nascimento, bairro, origem, quer_visita, quer_celula, quer_batismo,
           quer_jesus, quer_oracao, endereco, melhor_horario, pedido, mensagem, consentimento)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,true) RETURNING id)
       INSERT INTO pedidos_oracao (nome, anonimo, autor_publico, pedido, visibilidade, origem)
       SELECT $1, false, $16, $14, 'Privado', 'visitante' FROM v WHERE $11 AND $14 <> ''`,
      [nome, whatsapp, txt(d.email, 120), data(d.nascimento), txt(d.bairro, 80), txt(d.origem, 60),
        d.visita === true, d.celula === true, d.batismo === true, d.jesus === true, d.oracao === true,
        txt(d.endereco, 160), txt(d.melhorHorario, 120), pedido, txt(d.mensagem, 1000), primeiroNome(nome) || "Anônimo"],
    );
    return null;
  }
  if (d.tipo === "inscricao") {
    const nome = txt(d.nome, 120), whatsapp = txt(d.whatsapp, 20), evento = txt(d.evento, 120);
    if (!nome || !whatsapp || !evento || d.consentimento !== true) return "faltam-dados";
    const pessoas = Math.max(1, Math.min(10, parseInt(String(d.pessoas), 10) || 1));
    await pool.query(
      "INSERT INTO inscricoes (evento, nome, whatsapp, email, pessoas, obs, consentimento) VALUES ($1,$2,$3,$4,$5,$6,true)",
      [evento, nome, whatsapp, txt(d.email, 120), pessoas, txt(d.obs, 600)],
    );
    return null;
  }
  if (d.tipo === "oracao") {
    const pedido = txt(d.pedido, 600);
    if (!pedido) return "faltam-dados";
    const nome = txt(d.nome, 80);
    const anonimo = d.anonimo === true || !nome;
    await pool.query(
      "INSERT INTO pedidos_oracao (nome, anonimo, autor_publico, pedido, visibilidade) VALUES ($1,$2,$3,$4,$5)",
      [anonimo ? null : nome, anonimo, anonimo ? "Anônimo" : primeiroNome(nome), pedido, d.visibilidade === "Privado" ? "Privado" : "Mural"],
    );
    return null;
  }
  if (d.tipo === "orei") {
    const id = txt(d.id, 20);
    if (/^\d+$/.test(id)) {
      await pool.query(
        "UPDATE pedidos_oracao SET oracoes = oracoes + 1 WHERE id = $1 AND visibilidade = 'Mural' AND aprovado",
        [id],
      );
    }
    return null;
  }
  return "tipo-desconhecido";
}

/* ---------- admin ---------- */
type Usuario = { id: string; email: string; nome: string; iat: number };
type Nivel = "super" | "admin" | "editor" | "tesouraria" | "lider" | "midia" | "conteudo";
type Permissoes = {
  tabelas: string[];      // abas de cadastros que pode ver
  mural: boolean;         // aprovar/tirar pedidos do mural
  eventos: boolean;       // criar e editar eventos
  exportar: boolean;      // exportar CSV das tabelas que vê
  usuarios: boolean;      // gerenciar a equipe (só super)
  devocionais: boolean;   // escrever e agendar a Graça Diária
  pessoas: boolean;       // cadastro de pessoas e famílias (gestão)
  financeiro: boolean;    // financeiro da igreja (só Tesouraria e Super)
};
type Admin = Usuario & { super: boolean; dono: boolean; nivel: Nivel; perm: Permissoes };

const NIVEIS: Record<Nivel, Permissoes> = {
  super: { tabelas: ["oracao", "visitantes", "inscricoes"], mural: true, eventos: true, exportar: true, usuarios: true, devocionais: true, pessoas: true, financeiro: true },
  admin: { tabelas: ["oracao", "visitantes", "inscricoes"], mural: true, eventos: true, exportar: true, usuarios: false, devocionais: true, pessoas: true, financeiro: false },
  editor: { tabelas: ["oracao"], mural: true, eventos: true, exportar: false, usuarios: false, devocionais: false, pessoas: false, financeiro: false },
  tesouraria: { tabelas: ["inscricoes"], mural: false, eventos: false, exportar: true, usuarios: false, devocionais: false, pessoas: false, financeiro: true },
  lider: { tabelas: ["visitantes"], mural: false, eventos: false, exportar: false, usuarios: false, devocionais: false, pessoas: false, financeiro: false },
  midia: { tabelas: [], mural: false, eventos: true, exportar: false, usuarios: false, devocionais: false, pessoas: false, financeiro: false },
  // Graça Diária (Felipe): só escreve e agenda os devocionais
  conteudo: { tabelas: [], mural: false, eventos: false, exportar: false, usuarios: false, devocionais: true, pessoas: false, financeiro: false },
};
const NOMES_NIVEL = Object.keys(NIVEIS) as Nivel[];

async function usuario(c: Context): Promise<Usuario | null> {
  const h = c.req.header("authorization") || "";
  if (!h.toLowerCase().startsWith("bearer ")) return null;
  try {
    const { payload } = await jwtVerify(h.slice(7), jwks, { issuer });
    if (!payload.sub) return null;
    return { id: payload.sub, email: String(payload.email || "").toLowerCase(), nome: String(payload.name || ""), iat: payload.iat || 0 };
  } catch {
    return null;
  }
}

async function admin(c: Context): Promise<Admin | null> {
  const u = await usuario(c);
  if (!u) return null;
  if (SUPER.includes(u.id)) return { ...u, super: true, dono: true, nivel: "super", perm: NIVEIS.super };
  const { rows } = await pool.query<{ nivel: Nivel; bloqueado: boolean; logout_em: Date | null }>(
    "SELECT nivel, bloqueado, logout_em FROM equipe WHERE user_id = $1", [u.id],
  );
  const m = rows[0];
  if (!m || m.bloqueado) return null;
  // Forçar logout / senha nova: tokens emitidos antes disso não valem mais
  if (m.logout_em && u.iat * 1000 < m.logout_em.getTime()) return null;
  return { ...u, super: m.nivel === "super", dono: false, nivel: m.nivel, perm: NIVEIS[m.nivel] || NIVEIS.midia };
}

const quem = (c: Context) => c.get("admin" as never) as Admin;

async function registrar(a: Admin, acao: string, alvo?: string | null, detalhes?: Record<string, unknown>) {
  await pool.query(
    "INSERT INTO atividades (user_id, email, acao, alvo, detalhes) VALUES ($1,$2,$3,$4,$5)",
    [a.id, a.email, acao, alvo ?? null, detalhes ? JSON.stringify(detalhes) : null],
  );
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

// O que cada nível enxerga de cada tabela, com filtros e paginação.
// Os filtros entram sempre como parâmetros ($1, $2...), nunca no texto do SQL.
type Filtros = { de?: string; ate?: string; q?: string; visibilidade?: string; estado?: string; origem?: string; status?: string; id?: string };
type Consulta = { colunas: string; from: string; where: string[]; params: unknown[] };

const DIA_SP = "(criado_em AT TIME ZONE 'America/Sao_Paulo')::date";
const ESTADO_PEDIDO = `CASE WHEN visibilidade = 'Privado' THEN 'privado' WHEN aprovado THEN 'no_mural'
  WHEN retirado_em IS NOT NULL THEN 'retirado' ELSE 'aguardando' END`;

function consulta(tabela: string, a: Admin, f: Filtros = {}): Consulta | null {
  if (!a.perm.tabelas.includes(tabela)) return null;
  const q: Consulta = { colunas: "*", from: "", where: [], params: [] };
  const p = (v: unknown) => { q.params.push(v); return "$" + q.params.length; };
  const busca = (campos: string[]) => {
    const termo = txt(f.q, 80);
    if (termo) { const x = p("%" + termo.replace(/[%_\\]/g, "\\$&") + "%"); q.where.push("(" + campos.map((c) => `${c} ILIKE ${x}`).join(" OR ") + ")"); }
  };
  if (tabela === "visitantes") {
    q.from = "visitantes";
    if (a.nivel === "lider") {
      q.colunas = "id, criado_em, nome, whatsapp, bairro, quer_celula, melhor_horario, status";
      q.where.push("quer_celula");
      busca(["nome", "bairro"]);
    } else {
      busca(["nome", "whatsapp", "email", "bairro", "mensagem", "pedido"]);
    }
    if (f.status) q.where.push("status = " + p(txt(f.status, 30)));
  } else if (tabela === "oracao") {
    q.from = "pedidos_oracao";
    if (a.nivel === "editor") {
      q.colunas = `id, criado_em, autor_publico AS nome, anonimo, pedido, visibilidade, aprovado, oracoes, origem, retirado_em, ${ESTADO_PEDIDO} AS estado`;
      q.where.push("visibilidade = 'Mural'");
      busca(["autor_publico", "pedido"]);
    } else {
      q.colunas = `*, ${ESTADO_PEDIDO} AS estado`;
      busca(["nome", "autor_publico", "pedido"]);
    }
    if (f.visibilidade === "Mural" || f.visibilidade === "Privado") q.where.push("visibilidade = " + p(f.visibilidade));
    if (f.estado && ["aguardando", "no_mural", "retirado", "privado"].includes(f.estado)) q.where.push(`(${ESTADO_PEDIDO}) = ` + p(f.estado));
    if (f.origem === "oracao" || f.origem === "visitante") q.where.push("origem = " + p(f.origem));
  } else if (tabela === "inscricoes") {
    q.from = "inscricoes";
    busca(["nome", "evento", "whatsapp", "email", "obs"]);
  } else return null;
  if (data(f.de)) q.where.push(`${DIA_SP} >= ` + p(data(f.de)));
  if (data(f.ate)) q.where.push(`${DIA_SP} <= ` + p(data(f.ate)));
  if (f.id) q.where.push("id = " + p(f.id));
  return q;
}

const ondeSql = (q: Consulta) => (q.where.length ? " WHERE " + q.where.join(" AND ") : "");
const filtrosDe = (c: Context): Filtros => {
  const g = (k: string) => c.req.query(k) || undefined;
  return { de: g("de"), ate: g("ate"), q: g("q"), visibilidade: g("visibilidade"), estado: g("estado"), origem: g("origem"), status: g("status") };
};
const POR_PAGINA = 20;

/* CSV para o Excel brasileiro: UTF-8 com BOM, separado por ponto e vírgula, datas dd/mm/aaaa hh:mm */
const ROTULOS_CSV: Record<string, string> = {
  id: "Nº", criado_em: "Data", nome: "Nome", anonimo: "Anônimo", autor_publico: "Nome no mural", pedido: "Pedido",
  visibilidade: "Visibilidade", aprovado: "No mural", oracoes: "Orações", origem: "Origem", retirado_em: "Retirado do mural em",
  estado: "Situação", whatsapp: "WhatsApp", email: "E-mail", nascimento: "Nascimento", bairro: "Bairro",
  quer_visita: "Quer visita", quer_celula: "Quer célula", quer_batismo: "Quer batismo", quer_jesus: "Quer conhecer Jesus",
  quer_oracao: "Quer oração", endereco: "Endereço", melhor_horario: "Melhor horário", mensagem: "Mensagem",
  consentimento: "Autorizou contato", status: "Status", evento: "Evento", pessoas: "Pessoas", obs: "Observações", confirmado: "Confirmado",
};
export const VALORES: Record<string, Record<string, string>> = {
  origem: { oracao: "Formulário de oração", visitante: "Cadastro de visitante" },
  estado: { aguardando: "Aguardando aprovação", no_mural: "No mural", retirado: "Retirado do mural", privado: "Privado" },
};
const dataHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const soData = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });

function csv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "﻿Nenhum registro com esses filtros.";
  const cols = Object.keys(rows[0]);
  const valor = (k: string, v: unknown) => {
    if (v == null) return k === "nome" ? "Anônimo" : "";
    if (v instanceof Date) return k === "nascimento" ? soData.format(v) : dataHora.format(v).replace(",", "");
    if (typeof v === "boolean") return v ? "Sim" : "Não";
    return VALORES[k]?.[String(v)] ?? String(v);
  };
  const cel = (k: string, v: unknown) => {
    const s = valor(k, v);
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return "﻿" + [cols.map((k) => ROTULOS_CSV[k] || k).join(";"), ...rows.map((r) => cols.map((k) => cel(k, r[k])).join(";"))].join("\r\n");
}

/* ---------- Graça Diária ---------- */
const HOJE_SP = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
// Publicado = agendado e já no dia (horário de Brasília). Usado em todo lugar que mostra devocional ao público.
const SQL_PUBLICADO = `situacao = 'agendado' AND (data < ${HOJE_SP} OR (data = ${HOJE_SP} AND (now() AT TIME ZONE 'America/Sao_Paulo')::time >= '06:00'))`;
const SQL_DEVOCIONAL = `SELECT to_char(data, 'YYYY-MM-DD') AS data, titulo, versiculo_ref, versiculo, reflexao, oracao, pergunta, desafio,
  leituras, quiz_pergunta, quiz_opcao_a, quiz_opcao_b, quiz_opcao_c, quiz_correta, quiz_explicacao, tema, autor, versao FROM devocionais`;
const SQL_DEVOCIONAL_ADMIN = `SELECT id::text, to_char(data, 'YYYY-MM-DD') AS data, titulo, versiculo_ref, versiculo, reflexao, oracao, pergunta, desafio,
  leituras, quiz_pergunta, quiz_opcao_a, quiz_opcao_b, quiz_opcao_c, quiz_correta, quiz_explicacao, tema, autor, versao,
  (${SQL_PUBLICADO}) AS publicado,
  situacao, criado_por, atualizado_por, atualizado_em FROM devocionais`;

/* ---------- eventos ---------- */
const ARTE_URL = (process.env.AWS_ENDPOINT_URL_S3 || "").replace(/\/$/, "") + "/eventos/";
const ARTE_TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const ARTE_MAX = 5 * 1024 * 1024;

type Evento = { id: string; titulo: string; descricao: string | null; data: string; horario: string | null; local: string | null; vagas: number | null; arte_chave: string | null; publicado: boolean; inscricao: boolean };
const SQL_EVENTO = "SELECT id, titulo, descricao, to_char(data, 'YYYY-MM-DD') AS data, horario, local, vagas, arte_chave, publicado, inscricao FROM eventos";
const comArte = (e: Evento) => ({ ...e, id: String(e.id), arte: e.arte_chave ? ARTE_URL + e.arte_chave : null });

/* ---------- rotas ---------- */
const app = new Hono();

app.use("*", cors({
  origin: (o) => (ORIGENS.some((re) => re.test(o)) ? o : null),
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["GET", "POST", "OPTIONS"],
}));

app.onError((err, c) => {
  console.error(err);
  return c.json({ ok: false, erro: "falha" }, 500);
});

app.get("/", async (c) => {
  const acao = c.req.query("acao");
  if (acao === "mural") return c.json({ ok: true, pedidos: await mural() });
  if (acao === "devocional") {
    // Graça Diária: o do dia pedido (ou de hoje); se o dia não tiver, o último publicado antes dele.
    // Publicado = agendado e com data até hoje no horário de Brasília (o de amanhã não aparece antes da meia-noite).
    const pedido = data(c.req.query("data"));
    const { rows } = await pool.query(
      `${SQL_DEVOCIONAL} WHERE ${SQL_PUBLICADO} AND data <= COALESCE($1::date, ${HOJE_SP})
       ORDER BY data DESC LIMIT 1`, [pedido],
    );
    const recentes = await pool.query(
      `SELECT to_char(data, 'YYYY-MM-DD') AS data, titulo, tema FROM devocionais
       WHERE ${SQL_PUBLICADO} ORDER BY data DESC LIMIT 120`,
    );
    return c.json({ ok: true, devocional: rows[0] || null, hoje: (await pool.query(`SELECT to_char(${HOJE_SP}, 'YYYY-MM-DD') AS d`)).rows[0].d, recentes: recentes.rows });
  }
  if (acao === "avisos") {
    // Faixas de aviso que estão valendo agora (o período é controlado pelo banco, não pelo navegador)
    const { rows } = await pool.query(
      `SELECT id::text, texto, botao_texto, botao_link FROM avisos WHERE ativo AND now() >= inicio AND now() < fim ORDER BY inicio DESC LIMIT 3`);
    return c.json({ ok: true, avisos: rows });
  }
  if (acao === "devocionais") {
    // Lista dos publicados num período (ex.: os devocionais da campanha), sem o texto completo
    const de = data(c.req.query("de")), ate = data(c.req.query("ate"));
    const { rows } = await pool.query(
      `SELECT to_char(data, 'YYYY-MM-DD') AS data, titulo, versiculo_ref, tema FROM devocionais
       WHERE ${SQL_PUBLICADO} AND ($1::date IS NULL OR data >= $1::date) AND ($2::date IS NULL OR data <= $2::date)
       ORDER BY data DESC LIMIT 60`, [de, ate]);
    return c.json({ ok: true, devocionais: rows });
  }
  if (acao === "eventos") {
    const { rows } = await pool.query<Evento>(
      SQL_EVENTO + " WHERE publicado AND data >= (now() AT TIME ZONE 'America/Sao_Paulo')::date ORDER BY data, id LIMIT 30",
    );
    return c.json({ ok: true, eventos: rows.map(comArte) });
  }
  if (acao === "escala") {
    // Escala dos ministérios para os voluntários (página /escala/, link sem índice no Google).
    // Só o nome curto (como chamar ou o nome) e a função; quem recusou não aparece. Nada de contato.
    const mes = mesOk(c.req.query("mes")) || (await pool.query(`SELECT to_char(${HOJE_DATA}, 'YYYY-MM') AS m`)).rows[0].m;
    const ini = mes + "-01";
    const [{ rows: eventos }, { rows: itens }, { rows: [h] }] = await Promise.all([
      pool.query(`SELECT id::text, to_char(data, 'YYYY-MM-DD') AS data, horario, titulo FROM escala_eventos
        WHERE data >= $1::date AND data < ($1::date + interval '1 month') ORDER BY data, horario`, [ini]),
      pool.query(`SELECT i.evento_id::text AS evento, m.nome AS ministerio, m.ordem AS mo, f.nome AS funcao, f.ordem AS fo,
          COALESCE(NULLIF(p.como_chamar, ''), p.nome) AS nome, (i.status = 'confirmado') AS confirmado
        FROM escala_itens i JOIN escala_eventos e ON e.id = i.evento_id JOIN ministerio_funcoes f ON f.id = i.funcao_id
        JOIN ministerios m ON m.id = f.ministerio_id JOIN pessoas p ON p.id = i.pessoa_id
        WHERE e.data >= $1::date AND e.data < ($1::date + interval '1 month') AND i.status <> 'recusado' AND p.arquivado_em IS NULL
        ORDER BY m.ordem, f.ordem, i.id`, [ini]),
      pool.query(`SELECT to_char(${HOJE_DATA}, 'YYYY-MM-DD') AS hoje`),
    ]);
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ ok: true, mes, hoje: h.hoje, eventos, itens: itens.map(({ mo, fo, ...x }) => (void mo, void fo, x)) });
  }
  if (acao === "teste") {
    await pool.query("SELECT 1");
    return c.json({ ok: true, mensagem: "Ligação com o banco funcionando." });
  }
  return c.json({ ok: false, erro: "acao-desconhecida" }, 400);
});

/* Contador de visitas: só números por dia e página. Nada de IP, cookie ou identificador.
   O navegador diz apenas a página, se é a primeira página do dia neste aparelho e se veio pelo app instalado. */
const PAGINAS_VISITA = ["inicio", "primeira", "eventos", "aovivo", "devocional", "oracao", "contribua", "missoes", "missoes-contribua",
  "historia", "downloads", "escala", "projeto-de-vida", "app"];
app.post("/visita", async (c) => {
  if (/bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless/i.test(c.req.header("user-agent") || "")) return c.json({ ok: true });
  let d: Record<string, unknown> = {};
  try { d = JSON.parse(await c.req.text()); } catch { return c.json({ ok: false }, 400); }
  const pagina = PAGINAS_VISITA.includes(String(d.pagina)) ? String(d.pagina) : "outra";
  await pool.query(
    `INSERT INTO visitas_dia (data, pagina, visualizacoes, visitantes, pelo_app) VALUES (${HOJE_SP}, $1, 1, $2, $3)
     ON CONFLICT (data, pagina) DO UPDATE SET visualizacoes = visitas_dia.visualizacoes + 1,
       visitantes = visitas_dia.visitantes + EXCLUDED.visitantes, pelo_app = visitas_dia.pelo_app + EXCLUDED.pelo_app`,
    [pagina, d.novo === true ? 1 : 0, d.app === true ? 1 : 0]);
  return c.json({ ok: true });
});

app.post("/", async (c) => {
  let d: Record<string, unknown>;
  try { d = JSON.parse(await c.req.text()); } catch { return c.json({ ok: false, erro: "dados-invalidos" }, 400); }
  if (!d || typeof d !== "object") return c.json({ ok: false, erro: "dados-invalidos" }, 400);
  if (!limiteOk(ipDe(c))) return c.json({ ok: false, erro: "muitos-envios" }, 429);
  const erro = await salvar(d);
  return erro ? c.json({ ok: false, erro }, 400) : c.json({ ok: true });
});

// O mural é público, então a consulta selada também é: só traz o que já aparece no site.
app.post("/mural/live", async (c) => {
  return c.json(await realtime.seal({ query: rawSql<LinhaMural>(SQL_MURAL) }));
});

/* ---------- Notificações do app (Web Push com VAPID) ----------
   Quem ativa no celular fica só com o endereço técnico de entrega (endpoint e chaves do navegador):
   nenhum nome, e-mail ou telefone. O envio da Graça Diária é disparado por um gatilho agendado da Neon. */
const PUSH_OK = !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (PUSH_OK) setVapidDetails(process.env.VAPID_SUBJECT || "mailto:contato@gracaevida.com", process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
const TOPICOS = ["graca-diaria", "agenda", "avisos"];
// Só aceita endereços dos serviços de push dos navegadores (Google, Apple, Mozilla, Microsoft)
const PUSH_HOSTS = /^https:\/\/([a-z0-9.-]+\.)?(fcm\.googleapis\.com|android\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//i;
type InscricaoPush = { endpoint: string; p256dh: string; auth: string };
async function enviarPush(s: InscricaoPush, dados: Record<string, unknown>): Promise<"ok" | "removida" | "falhou"> {
  try {
    await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(dados), { TTL: 6 * 3600, urgency: "normal" });
    await pool.query("UPDATE push_inscricoes SET ultimo_envio = now(), falhas = 0 WHERE endpoint = $1", [s.endpoint]);
    return "ok";
  } catch (e) {
    const st = (e as { statusCode?: number }).statusCode;
    // 404/410: a pessoa desinstalou ou bloqueou; o endereço não vale mais
    if (st === 404 || st === 410) { await pool.query("DELETE FROM push_inscricoes WHERE endpoint = $1", [s.endpoint]); return "removida"; }
    await pool.query("UPDATE push_inscricoes SET falhas = falhas + 1 WHERE endpoint = $1", [s.endpoint]);
    console.error("push falhou:", st, String(e).slice(0, 200));
    return "falhou";
  }
}
function lerInscricao(b: Record<string, unknown>): InscricaoPush | null {
  const sub = (b.inscricao || {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = txt(sub.endpoint, 1000), p256dh = txt(sub.keys?.p256dh, 200), auth = txt(sub.keys?.auth, 100);
  if (!PUSH_HOSTS.test(endpoint) || !/^[A-Za-z0-9_-]{40,}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,}$/.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

app.post("/push/inscrever", async (c) => {
  if (!PUSH_OK) return c.json({ ok: false, erro: "push-desligado" }, 503);
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const s = lerInscricao(b);
  if (!s) return c.json({ ok: false, erro: "inscricao-invalida" }, 400);
  const pedidos = (Array.isArray(b.topicos) ? b.topicos : ["graca-diaria"]).map(String).filter((t) => TOPICOS.includes(t));
  if (!pedidos.length) return c.json({ ok: false, erro: "topico-invalido" }, 400);
  // Soma os assuntos aos que a pessoa já tinha (ativar a agenda não desliga a Graça Diária)
  const { rows: [antes] } = await pool.query<{ topicos: string[] }>("SELECT topicos FROM push_inscricoes WHERE endpoint = $1", [s.endpoint]);
  const ja = antes?.topicos || [];
  const todos = [...new Set([...ja, ...pedidos])];
  await pool.query(
    `INSERT INTO push_inscricoes (endpoint, p256dh, auth, topicos) VALUES ($1,$2,$3,$4)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, topicos = EXCLUDED.topicos, falhas = 0`,
    [s.endpoint, s.p256dh, s.auth, todos]);
  // Confirmação na hora, só do que acabou de ser ativado
  const novos = pedidos.filter((t) => !ja.includes(t));
  if (novos.length > 1) {
    await enviarPush(s, { title: "Notificações ativadas 🔔", body: "Você vai receber a Graça Diária às 6h, os lembretes dos cultos e encontros e os avisos da igreja.", url: "/", tag: "boas-vindas" });
    return c.json({ ok: true, topicos: todos });
  }
  if (novos.includes("graca-diaria")) await enviarPush(s, { title: "Pronto! 🙌", body: "Você vai receber a Graça Diária todos os dias, às 6h.", url: "/devocional/", tag: "boas-vindas" });
  if (novos.includes("agenda")) await enviarPush(s, { title: "Lembretes ativados 📅", body: "Avisamos no dia do culto e dos encontros, e na véspera dos eventos.", url: "/eventos/", tag: "boas-vindas-agenda" });
  return c.json({ ok: true, topicos: todos });
});

// O que este aparelho está recebendo (o endereço de entrega é o próprio identificador)
app.post("/push/estado", async (c) => {
  const b = await c.req.json<{ endpoint?: string }>().catch(() => ({ endpoint: "" }));
  const { rows: [r] } = await pool.query<{ topicos: string[] }>("SELECT topicos FROM push_inscricoes WHERE endpoint = $1", [txt(b.endpoint, 1000)]);
  return c.json({ ok: true, topicos: r?.topicos || [] });
});

// Desliga um assunto; sem nenhum assunto, o endereço é apagado
app.post("/push/topicos", async (c) => {
  const b = await c.req.json<{ endpoint?: string; remover?: unknown }>().catch(() => ({ endpoint: "", remover: [] }));
  const endpoint = txt(b.endpoint, 1000);
  const remover = (Array.isArray(b.remover) ? b.remover : []).map(String);
  const { rows: [r] } = await pool.query<{ topicos: string[] }>(
    "UPDATE push_inscricoes SET topicos = ARRAY(SELECT unnest(topicos) EXCEPT SELECT unnest($2::text[])) WHERE endpoint = $1 RETURNING topicos",
    [endpoint, remover]);
  if (r && !r.topicos.length) await pool.query("DELETE FROM push_inscricoes WHERE endpoint = $1", [endpoint]);
  return c.json({ ok: true, topicos: r?.topicos || [] });
});

// Quando a ativação falha no celular, o site conta só a etapa, o erro e o navegador (sem nada que identifique a pessoa)
app.post("/push/falha", async (c) => {
  let d: Record<string, unknown> = {};
  try { d = JSON.parse(await c.req.text()); } catch { return c.json({ ok: false }, 400); }
  console.error("push ativação falhou:", JSON.stringify({ etapa: txt(d.etapa, 20), erro: txt(d.erro, 60), navegador: txt(d.navegador, 60) }));
  return c.json({ ok: true });
});

app.post("/push/cancelar", async (c) => {
  const b = await c.req.json<{ endpoint?: string }>().catch(() => ({ endpoint: "" }));
  const endpoint = txt(b.endpoint, 1000);
  if (endpoint) await pool.query("DELETE FROM push_inscricoes WHERE endpoint = $1", [endpoint]);
  return c.json({ ok: true });
});

// Manda para todos que ativaram um assunto, uma vez só por "chave" do dia (mesmo que o gatilho dispare duas vezes)
async function transmitir(topico: string, dia: string, chave: string, dados: Record<string, unknown>) {
  const { rowCount } = await pool.query("INSERT INTO push_envios (data, topico) VALUES ($1::date, $2) ON CONFLICT DO NOTHING", [dia, chave]);
  if (!rowCount) return { ok: 0, removida: 0, falhou: 0, repetido: true };
  const { rows } = await pool.query<InscricaoPush>("SELECT endpoint, p256dh, auth FROM push_inscricoes WHERE $1 = ANY(topicos)", [topico]);
  const res = { ok: 0, removida: 0, falhou: 0, repetido: false };
  for (let i = 0; i < rows.length; i += 20) {
    const lote = await Promise.all(rows.slice(i, i + 20).map((s) => enviarPush(s, dados)));
    lote.forEach((x) => res[x]++);
  }
  await pool.query("UPDATE push_envios SET total = $3, sucesso = $4 WHERE data = $1::date AND topico = $2", [dia, chave, rows.length, res.ok]);
  console.log("push", chave, dia, JSON.stringify(res));
  return res;
}

// Gatilho agendado da Neon (todo dia, 6h de Brasília; só envia se houver Graça Diária agendada para o dia). A Neon remove cabeçalhos x-neon-* de pedidos públicos,
// então só um disparo de verdade passa pelo parseTriggerDelivery.
app.post("/push/graca-diaria", async (c) => {
  const disparo = await parseTriggerDelivery(c.req.raw);
  if (!disparo.ok) return c.json({ ok: false, erro: disparo.error }, disparo.error === "invalid_body" ? 400 : 401);
  if (!PUSH_OK) return c.json({ ok: false, erro: "push-desligado" });
  const { rows: [dev] } = await pool.query(
    `SELECT to_char(data,'YYYY-MM-DD') AS data, titulo, versiculo_ref FROM devocionais WHERE situacao='agendado' AND data = ${HOJE_SP}`);
  if (!dev) return c.json({ ok: true, enviados: 0, motivo: "sem Graça Diária hoje" });
  const r = await transmitir("graca-diaria", dev.data, "graca-diaria",
    { title: "☀️ Bom dia! Sua Graça Diária chegou", body: dev.titulo + " · " + dev.versiculo_ref, url: "/devocional/" + dev.data + "/", tag: "graca-diaria" });
  return c.json({ ok: true, enviados: r.ok, removidas: r.removida, falharam: r.falhou, repetido: r.repetido });
});

/* ---------- Avisos no app, escritos no painel (só Super) ----------
   "Enviar agora" ou agendar. O gatilho "avisos-agendados" passa a cada meia hora, das 6h às 22h30 de Brasília,
   e manda os que já chegaram na hora. Cada aviso sai uma vez só (chave "aviso-<id>" em push_envios). */
type AvisoPush = { id: string; titulo: string; corpo: string; link: string };
async function enviarAvisoPush(v: AvisoPush) {
  const { rows: [h] } = await pool.query(`SELECT to_char(${HOJE_SP}, 'YYYY-MM-DD') AS hoje`);
  const r = await transmitir("avisos", h.hoje, "aviso-" + v.id, { title: v.titulo, body: v.corpo, url: v.link || "/", tag: "aviso-" + v.id });
  await pool.query("UPDATE push_avisos SET situacao = 'enviado', enviado_em = now(), total = $2, sucesso = $3 WHERE id = $1",
    [v.id, r.ok + r.removida + r.falhou, r.ok]);
  return r;
}
app.post("/push/avisos", async (c) => {
  const disparo = await parseTriggerDelivery(c.req.raw);
  if (!disparo.ok) return c.json({ ok: false, erro: disparo.error }, disparo.error === "invalid_body" ? 400 : 401);
  if (!PUSH_OK) return c.json({ ok: false, erro: "push-desligado" });
  // Pega os que já venceram (com 2 min de folga) e marca "enviando" para nenhum outro disparo pegar o mesmo
  const { rows } = await pool.query<AvisoPush>(
    `UPDATE push_avisos SET situacao = 'enviando' WHERE id IN (
       SELECT id FROM push_avisos WHERE situacao = 'agendado' AND enviar_em <= now() + interval '2 minutes'
       ORDER BY enviar_em LIMIT 5 FOR UPDATE SKIP LOCKED)
     RETURNING id::text, titulo, corpo, link`);
  const enviados: Record<string, unknown> = {};
  for (const v of rows) enviados[v.id] = await enviarAvisoPush(v);
  return c.json({ ok: true, enviados });
});

/* Agenda fixa da igreja (a mesma da página inicial e de Eventos).
   Culto de domingo e oração de sexta têm 3 avisos no dia: de manhã (9h), à tarde (15h) e 1 hora antes.
   Macrocélula e Arena têm um aviso só, à tarde. Arena volta sozinha em 2027.
   PAUSADOS: encontros suspensos até a liderança avisar (o mesmo interruptor fica em js/site.js). */
const PAUSADOS = new Set(["oracao", "macrocelula"]);
type Aviso = { id: string; title: string; body: string; url?: string };
function agendaDoDia(iso: string, hora: number): Aviso[] {
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d)), dow = dt.getUTCDay();
  const diasNoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const out: Aviso[] = [];
  const ceia = dow === 0 && d <= 7; // 1º domingo do mês: culto com Santa Ceia
  if (dow === 0) {
    if (hora === 9) out.push(ceia
      ? { id: "culto-manha", title: "🍞 Hoje é dia de mesa", body: "Culto com Santa Ceia às 19h. Traga alguém com você: tem lugar para todos à mesa." }
      : { id: "culto-manha", title: "⛪ Hoje tem culto!", body: "Culto de celebração às 19h. Te esperamos na Rua Independência, 259." });
    if (hora === 15) out.push({ id: "culto-tarde", title: "🤝 Convide alguém para o culto de hoje", body: "Às 19h. Mande o link da Primeira vez para quem você quer ver lá.", url: "/primeira-vez/" });
    if (hora === 18) out.push({ id: "culto-1h", title: "⏰ Falta 1 hora para o culto", body: "Às 19h, na Rua Independência, 259. Não pode vir? Assista ao vivo no site.", url: "/ao-vivo/" });
  }
  if (dow === 5 && !PAUSADOS.has("oracao")) {
    if (hora === 9) out.push({ id: "oracao-manha", title: "🙏 Hoje é dia de oração", body: "Encontro de oração às 20h. Termine a semana em oração com a gente." });
    if (hora === 15) out.push({ id: "oracao-tarde", title: "🙏 Hoje à noite tem oração", body: "Às 20h. Traga seus pedidos, e quem precisa de oração também.", url: "/oracao/" });
    if (hora === 19) out.push({ id: "oracao-1h", title: "⏰ Falta 1 hora para a oração", body: "Às 20h, aqui na igreja. Te esperamos!" });
  }
  // Sábado antes do 1º domingo: aviso da Santa Ceia de amanhã (às 19h, ou no disparo extra da noite)
  if (hora >= 19 && dow === 6 && d <= 6) out.push({ id: "ceia-vespera", title: "🍞 Domingo é dia de mesa", body: "Amanhã tem Santa Ceia, às 19h. Quem você vai trazer?" });
  if (!PAUSADOS.has("macrocelula") && hora === 15 && dow === 3 && d >= 8 && d <= 14) out.push({ id: "macrocelula", title: "🍲 Hoje tem Macrocélula", body: "Às 20h, aqui na igreja. Mesa posta para todos: traga um prato e alguém com você!" });
  if (a >= 2027 && hora === 15 && dow === 6 && d + 7 > diasNoMes) out.push({ id: "arena", title: "🔥 Hoje tem Arena UFC", body: "Culto de jovens às 20h. Chama a galera!" });
  return out;
}

// Gatilho da agenda (horário de Brasília): 9h, 15h e 18h avisam o que tem hoje; 19h avisa a oração de sexta (se não estiver em pausa) e os eventos especiais de amanhã
app.post("/push/agenda", async (c) => {
  const disparo = await parseTriggerDelivery(c.req.raw);
  if (!disparo.ok) return c.json({ ok: false, erro: disparo.error }, disparo.error === "invalid_body" ? 400 : 401);
  if (!PUSH_OK) return c.json({ ok: false, erro: "push-desligado" });
  const { rows: [h] } = await pool.query(
    `SELECT to_char(${HOJE_SP}, 'YYYY-MM-DD') AS hoje, to_char(${HOJE_SP} + 1, 'YYYY-MM-DD') AS amanha,
       extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo')::int AS hora`);
  const enviados: Record<string, unknown> = {};
  for (const it of agendaDoDia(h.hoje, h.hora)) {
    enviados[it.id] = await transmitir("agenda", h.hoje, "agenda-" + it.id, { title: it.title, body: it.body, url: it.url || "/eventos/", tag: "agenda-" + it.id });
  }
  if (h.hora === 19) {
    const { rows: evs } = await pool.query(
      `SELECT id, titulo, horario, local, inscricao FROM eventos WHERE publicado AND data = $1::date ORDER BY horario NULLS LAST LIMIT 3`, [h.amanha]);
    for (const ev of evs) {
      const partes = [ev.horario, ev.local].filter(Boolean).join(" · ");
      enviados["evento-" + ev.id] = await transmitir("agenda", h.amanha, "agenda-evento-" + ev.id, {
        title: "📅 Amanhã: " + ev.titulo,
        body: (partes ? partes + ". " : "") + (ev.inscricao ? "Faça sua inscrição pelo site." : "Te esperamos!"),
        url: "/eventos/", tag: "agenda-evento-" + ev.id,
      });
    }
  }
  return c.json({ ok: true, hora: h.hora, enviados });
});

/* ---------- login pelo próprio domínio (proxy oficial do Neon Better Auth) ----------
   A Vercel manda www.gracaevida.com/api/auth/* para cá e o handleAuthProxyRequest do @neon/auth
   repassa ao Managed Better Auth (o mesmo proxy que a Neon usa no Next.js). Assim os cookies da sessão
   ficam no domínio do site e o login funciona no Safari/iPhone. */
const AUTH_BASE = (process.env.NEON_AUTH_BASE_URL || "").replace(/\/$/, "");
app.all("/auth/*", async (c) => {
  const caminho = c.req.path.replace(/^\/auth\//, "");
  if (!/^[a-z0-9/_-]+$/i.test(caminho)) return c.json({ ok: false, erro: "caminho-invalido" }, 400);
  return handleAuthProxyRequest({
    request: c.req.raw,
    path: caminho,
    baseUrl: AUTH_BASE,
    cookieSecret: process.env.AUTH_COOKIE_SECRET!,
    sameSite: "lax",
  });
});

app.get("/convite", async (c) => {
  const token = txt(c.req.query("token"), 100);
  const { rows } = await pool.query(
    "SELECT nivel FROM convites WHERE token_hash = $1 AND NOT revogado AND usado_em IS NULL AND expira_em > now()",
    [hashToken(token)],
  );
  return c.json({ ok: true, valido: rows.length > 0 });
});

app.post("/convite/aceitar", async (c) => {
  const u = await usuario(c);
  if (!u) return c.json({ ok: false, erro: "nao-autorizado" }, 401);
  const { token } = await c.req.json<{ token?: string }>().catch(() => ({ token: "" }));
  // Uma instrução só: usa o convite e cadastra na equipe com o nível do convite, ou não faz nada
  const { rows } = await pool.query(
    `WITH c AS (
       UPDATE convites SET usado_em = now(), usado_por = $2
       WHERE token_hash = $1 AND NOT revogado AND usado_em IS NULL AND expira_em > now()
       RETURNING id, nivel)
     INSERT INTO equipe (email, user_id, nome, convite_id, nivel)
     SELECT $2, $3, $4, id, nivel FROM c
     ON CONFLICT (email) DO UPDATE SET user_id = EXCLUDED.user_id, convite_id = EXCLUDED.convite_id, nivel = EXCLUDED.nivel, bloqueado = false
     RETURNING email, nivel`,
    [hashToken(txt(token, 100)), u.email, u.id, u.nome],
  );
  if (!rows[0]) return c.json({ ok: false, erro: "convite-invalido" }, 400);
  await pool.query("INSERT INTO atividades (user_id, email, acao, alvo, detalhes) VALUES ($1,$2,'entrou pelo convite',$2,$3)",
    [u.id, u.email, JSON.stringify({ nivel: rows[0].nivel })]);
  return c.json({ ok: true });
});

app.use("/admin/*", async (c, next) => {
  const a = await admin(c);
  if (!a) return c.json({ ok: false, erro: "nao-autorizado" }, 401);
  c.set("admin" as never, a as never);
  await next();
});

const soSuper = async (c: Context, next: () => Promise<void>) => {
  if (!quem(c).perm.usuarios) return c.json({ ok: false, erro: "so-super-admin" }, 403);
  await next();
};
const podeEventos = async (c: Context, next: () => Promise<void>) => {
  if (!quem(c).perm.eventos) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  await next();
};

app.get("/admin/eu", (c) => {
  const a = quem(c);
  return c.json({ ok: true, admin: { id: a.id, email: a.email, super: a.super, dono: a.dono, nivel: a.nivel, perm: a.perm } });
});

/* Histórico: o super vê tudo; os outros, só o que fizeram */
app.get("/admin/historico", async (c) => {
  const a = quem(c);
  const { rows } = a.super
    ? await pool.query("SELECT quando, email, acao, alvo, detalhes FROM atividades ORDER BY quando DESC LIMIT 300")
    : await pool.query("SELECT quando, email, acao, alvo, detalhes FROM atividades WHERE user_id = $1 ORDER BY quando DESC LIMIT 300", [a.id]);
  return c.json({ ok: true, linhas: rows });
});

/* ---------- visitas do site (Super e Admin) ---------- */
app.get("/admin/visitas", async (c) => {
  const a = quem(c);
  if (!(a.super || a.nivel === "admin")) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  const { rows: dias } = await pool.query(
    `SELECT to_char(d, 'YYYY-MM-DD') AS data, COALESCE(sum(v.visitantes), 0)::int AS visitantes,
       COALESCE(sum(v.visualizacoes), 0)::int AS visualizacoes, COALESCE(sum(v.pelo_app), 0)::int AS pelo_app
     FROM generate_series(${HOJE_SP} - 29, ${HOJE_SP}, interval '1 day') d
     LEFT JOIN visitas_dia v ON v.data = d::date GROUP BY d ORDER BY d`);
  const { rows: paginas } = await pool.query(
    `SELECT pagina, sum(visualizacoes)::int AS visualizacoes, sum(visitantes)::int AS visitantes
     FROM visitas_dia WHERE data > ${HOJE_SP} - 30 GROUP BY pagina ORDER BY 2 DESC`);
  const { rows: [total] } = await pool.query(
    `SELECT COALESCE(sum(visitantes), 0)::int AS visitantes, COALESCE(sum(visualizacoes), 0)::int AS visualizacoes,
       to_char(min(data), 'YYYY-MM-DD') AS desde FROM visitas_dia`);
  return c.json({ ok: true, dias, paginas, total });
});

/* ---------- notificações no app (só super) ---------- */
const SQL_PUSH_AVISO = `SELECT id::text, titulo, corpo, link, situacao, total, sucesso, criado_por,
  to_char(enviar_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') AS enviar_em,
  to_char(enviado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') AS enviado_em FROM push_avisos`;
app.get("/admin/notificacoes", soSuper, async (c) => {
  const { rows } = await pool.query(SQL_PUSH_AVISO + ` ORDER BY (situacao = 'agendado') DESC,
    CASE WHEN situacao = 'agendado' THEN enviar_em END ASC, enviar_em DESC LIMIT 100`);
  const { rows: [n] } = await pool.query(
    `SELECT count(*)::int AS aparelhos, count(*) FILTER (WHERE 'avisos' = ANY(topicos))::int AS avisos,
       count(*) FILTER (WHERE 'agenda' = ANY(topicos))::int AS agenda, count(*) FILTER (WHERE 'graca-diaria' = ANY(topicos))::int AS graca
     FROM push_inscricoes`);
  return c.json({ ok: true, avisos: rows, inscritos: n, push: PUSH_OK });
});
app.post("/admin/notificacoes", soSuper, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const titulo = txt(d.titulo, 60), corpo = txt(d.corpo, 180), link = txt(d.link, 200) || "/";
  if (!titulo || !corpo) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  // Ao tocar, a notificação abre uma página do próprio site
  if (!/^\/[a-z0-9\-\/?=&#._]*$/i.test(link)) return c.json({ ok: false, erro: "link-invalido" }, 400);
  const agora = d.quando === "agora";
  const quando = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(d.quando || "")) ? String(d.quando) : null;
  if (!agora && !quando) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (agora && !PUSH_OK) return c.json({ ok: false, erro: "push-desligado" }, 503);
  const id = txt(d.id, 20);
  if (/^\d+$/.test(id)) {
    // Só dá para mexer no que ainda não saiu
    const { rowCount } = await pool.query(
      `UPDATE push_avisos SET titulo = $2, corpo = $3, link = $4,
         enviar_em = CASE WHEN $5::text IS NULL THEN now() ELSE $5::timestamp AT TIME ZONE 'America/Sao_Paulo' END,
         situacao = CASE WHEN $5::text IS NULL THEN 'enviando' ELSE 'agendado' END
       WHERE id = $1 AND situacao = 'agendado'`, [id, titulo, corpo, link, agora ? null : quando]);
    if (!rowCount) return c.json({ ok: false, erro: "ja-enviado" }, 409);
    await registrar(a, agora ? "enviou notificação" : "editou notificação agendada", titulo, { aviso: id });
    const r = agora ? await enviarAvisoPush({ id, titulo, corpo, link }) : null;
    return c.json({ ok: true, id, enviado: r });
  }
  const { rows: [v] } = await pool.query<{ id: string }>(
    `INSERT INTO push_avisos (titulo, corpo, link, enviar_em, situacao, criado_por)
     VALUES ($1, $2, $3, CASE WHEN $4::text IS NULL THEN now() ELSE $4::timestamp AT TIME ZONE 'America/Sao_Paulo' END,
       CASE WHEN $4::text IS NULL THEN 'enviando' ELSE 'agendado' END, $5) RETURNING id::text`,
    [titulo, corpo, link, agora ? null : quando, a.email]);
  await registrar(a, agora ? "enviou notificação" : "agendou notificação", titulo, { aviso: v.id, quando: agora ? "agora" : quando });
  const r = agora ? await enviarAvisoPush({ id: v.id, titulo, corpo, link }) : null;
  return c.json({ ok: true, id: v.id, enviado: r });
});
app.post("/admin/notificacoes/:id/cancelar", soSuper, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows } = await pool.query("UPDATE push_avisos SET situacao = 'cancelado' WHERE id = $1 AND situacao = 'agendado' RETURNING titulo", [id]);
  if (!rows[0]) return c.json({ ok: false, erro: "ja-enviado" }, 409);
  await registrar(quem(c), "cancelou notificação", rows[0].titulo, { aviso: id });
  return c.json({ ok: true });
});

/* ---------- usuários (só super) ---------- */
app.get("/admin/equipe", soSuper, async (c) => {
  const membros = await pool.query(
    `SELECT e.email, e.user_id, e.nome, e.nivel, e.bloqueado, e.adicionado_em,
       (SELECT max(s."updatedAt") FROM neon_auth.session s WHERE s."userId"::text = e.user_id) AS ultimo_acesso
     FROM equipe e ORDER BY e.adicionado_em`,
  );
  const donos = await pool.query(
    `SELECT id AS user_id, email, name AS nome FROM neon_auth."user" WHERE id::text = ANY($1)`, [SUPER],
  );
  const convites = await pool.query(
    `SELECT id, criado_em, criado_por, expira_em, usado_em, usado_por, nivel,
       CASE WHEN revogado THEN 'Cancelado' WHEN usado_em IS NOT NULL THEN 'Usado'
            WHEN expira_em <= now() THEN 'Vencido' ELSE 'Aguardando' END AS situacao
     FROM convites ORDER BY criado_em DESC LIMIT 50`,
  );
  return c.json({ ok: true, donos: donos.rows, membros: membros.rows, convites: convites.rows, niveis: NOMES_NIVEL });
});

app.post("/admin/convites", soSuper, async (c) => {
  const a = quem(c);
  const { nivel } = await c.req.json<{ nivel?: string }>().catch(() => ({ nivel: "" }));
  const n = (NOMES_NIVEL as string[]).includes(String(nivel)) ? String(nivel) : "admin";
  const token = randomBytes(24).toString("base64url");
  const { rows } = await pool.query(
    `INSERT INTO convites (token_hash, criado_por, expira_em, nivel) VALUES ($1, $2, now() + make_interval(days => $3), $4)
     RETURNING id, expira_em`,
    [hashToken(token), a.email, CONVITE_DIAS, n],
  );
  await registrar(a, "criou link de cadastro", null, { nivel: n, convite: rows[0].id });
  return c.json({ ok: true, id: rows[0].id, token, expira_em: rows[0].expira_em });
});

app.post("/admin/convites/:id/revogar", soSuper, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rowCount } = await pool.query("UPDATE convites SET revogado = true WHERE id = $1 AND usado_em IS NULL AND NOT revogado", [id]);
  if (rowCount) await registrar(quem(c), "cancelou link de cadastro", null, { convite: id });
  return c.json({ ok: true });
});

/* Usuário criado direto pelo super admin (a conta é criada no Neon Auth pelo navegador do super admin) */
app.post("/admin/equipe/adicionar", soSuper, async (c) => {
  const d = await c.req.json<{ user_id?: string; email?: string; nome?: string; nivel?: string }>().catch(() => ({}) as Record<string, string>);
  const userId = txt(d.user_id, 100), nivel = String(d.nivel || "");
  if (!userId || !(NOMES_NIVEL as string[]).includes(nivel)) return c.json({ ok: false, erro: "dados-invalidos" }, 400);
  // Confere no Neon Auth que a conta existe e pega o e-mail de lá
  const { rows } = await pool.query(`SELECT email, name FROM neon_auth."user" WHERE id = $1`, [userId]);
  if (!rows[0]) return c.json({ ok: false, erro: "conta-nao-encontrada" }, 404);
  const email = String(rows[0].email).toLowerCase();
  await pool.query(
    `INSERT INTO equipe (email, user_id, nome, nivel) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO UPDATE SET user_id = EXCLUDED.user_id, nome = EXCLUDED.nome, nivel = EXCLUDED.nivel, bloqueado = false`,
    [email, userId, txt(d.nome, 80) || rows[0].name, nivel],
  );
  await registrar(quem(c), "criou usuário", email, { nivel });
  return c.json({ ok: true });
});

/* Ações sobre um membro. Senha, sessões, bloqueio e exclusão da conta no Neon Auth são feitos
   pelo navegador do super admin (papel "admin" no Neon Auth); aqui a equipe é atualizada e tudo fica no histórico. */
app.post("/admin/equipe/acao", soSuper, async (c) => {
  const a = quem(c);
  const d = await c.req.json<{ user_id?: string; acao?: string; nivel?: string }>().catch(() => ({}) as Record<string, string>);
  const userId = txt(d.user_id, 100);
  if (!userId || SUPER.includes(userId)) return c.json({ ok: false, erro: "nao-permitido" }, 400);
  const { rows } = await pool.query("SELECT email FROM equipe WHERE user_id = $1", [userId]);
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  const email = rows[0].email as string;
  switch (d.acao) {
    case "nivel": {
      if (!(NOMES_NIVEL as string[]).includes(String(d.nivel))) return c.json({ ok: false, erro: "nivel-invalido" }, 400);
      await pool.query("UPDATE equipe SET nivel = $2 WHERE user_id = $1", [userId, d.nivel]);
      await registrar(a, "mudou nível", email, { nivel: d.nivel });
      break;
    }
    case "bloquear":
      await pool.query("UPDATE equipe SET bloqueado = true, logout_em = now() WHERE user_id = $1", [userId]);
      await registrar(a, "bloqueou", email);
      break;
    case "desbloquear":
      await pool.query("UPDATE equipe SET bloqueado = false WHERE user_id = $1", [userId]);
      await registrar(a, "desbloqueou", email);
      break;
    case "logout":
      await pool.query("UPDATE equipe SET logout_em = now() WHERE user_id = $1", [userId]);
      await registrar(a, "forçou logout", email);
      break;
    case "senha":
      await pool.query("UPDATE equipe SET logout_em = now() WHERE user_id = $1", [userId]);
      await registrar(a, "redefiniu a senha", email);
      break;
    case "excluir":
      await pool.query("DELETE FROM equipe WHERE user_id = $1", [userId]);
      await registrar(a, "excluiu usuário", email);
      break;
    case "remover":
      await pool.query("DELETE FROM equipe WHERE user_id = $1", [userId]);
      await registrar(a, "tirou o acesso", email);
      break;
    default:
      return c.json({ ok: false, erro: "acao-desconhecida" }, 400);
  }
  return c.json({ ok: true });
});

/* ---------- Graça Diária (devocionais: Conteúdo, Admin, Super) ---------- */
const podeDevocionais = async (c: Context, next: () => Promise<void>) => {
  if (!quem(c).perm.devocionais) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  await next();
};

/* ---------- Motor de IA: OpenRouter e NVIDIA (APIs no formato OpenAI) ----------
   Fila por ordem de rapidez. Se a primeira não responder em 25 s, a próxima começa junto e vale a resposta
   que chegar primeiro (as outras são canceladas). Se uma cair, ficar sem créditos ou bater no limite,
   ela fica em pausa por um tempo e vai para o fim da fila, sem a pessoa perceber.
   Medição de 06/12/2026 (prompt real): ERNIE 17 s, Nemotron Super pelo OpenRouter 31 s, Nemotron Super pela NVIDIA 41 s. */
type Provedor = { nome: string; url: string; chave: string; modelo: string; json: boolean; cabecalhos?: Record<string, string> };
const OPENROUTER = { url: "https://openrouter.ai/api/v1/chat/completions", chave: process.env.OPENROUTER_API_KEY || "", json: true,
  cabecalhos: { "HTTP-Referer": "https://www.gracaevida.com", "X-Title": "Graca Diaria" } };
const PROVEDORES: Provedor[] = [
  { nome: "OpenRouter", ...OPENROUTER, modelo: process.env.OPENROUTER_MODEL || "baidu/ernie-5.5-flash-preview:free" },
  { nome: "OpenRouter reserva", ...OPENROUTER, modelo: process.env.OPENROUTER_MODEL_2 || "nvidia/nemotron-3.5-super-vl:free" },
  {
    nome: "NVIDIA", url: "https://integrate.api.nvidia.com/v1/chat/completions", chave: process.env.NVIDIA_API_KEY || "",
    modelo: process.env.NVIDIA_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b", json: false,
  },
].filter((p) => p.chave);
const ESPERA_REFORCO = 25_000; // sem resposta nesse tempo, a próxima da fila entra junto
const pausas = new Map<string, { ate: number; motivo: string }>();
const MIN = 60_000;
// Quanto tempo a chave fica de lado, conforme o erro
function pausar(p: Provedor, status: number, detalhe: string) {
  const [ms, motivo] =
    status === 401 || status === 403 ? [6 * 60 * MIN, "chave recusada"]
    : status === 402 ? [6 * 60 * MIN, "sem créditos"]
    : status === 429 ? [5 * MIN, "limite de uso"]
    : status === 0 ? [2 * MIN, "sem resposta"]
    : status >= 500 ? [2 * MIN, "fora do ar"]
    : [MIN, "resposta inválida"];
  pausas.set(p.nome, { ate: Date.now() + ms, motivo });
  console.error(`IA ${p.nome} em pausa (${motivo}, ${status}): ${detalhe.slice(0, 300)}`);
  return `${p.nome}: ${motivo}`;
}
// Pega o JSON da resposta, mesmo que venha dentro de ```json ... ``` ou com texto em volta
function extrairJson(t: string): unknown {
  const ini = t.indexOf("{"), fim = t.lastIndexOf("}");
  if (ini < 0 || fim <= ini) throw new Error("sem JSON");
  return JSON.parse(t.slice(ini, fim + 1));
}
async function tentarIA<T>(p: Provedor, system: string, usuario: string, schema: z.ZodType<T>, cancelar: AbortSignal) {
  const t0 = Date.now();
  console.log(`IA tentando ${p.nome} (${p.modelo})`);
  try {
    const r = await fetch(p.url, {
      method: "POST",
      signal: AbortSignal.any([AbortSignal.timeout(90_000), cancelar]),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.chave}`, ...(p.cabecalhos || {}) },
      body: JSON.stringify({
        model: p.modelo,
        // Folga para os modelos que "pensam" antes de responder (nos gratuitos isso não custa nada)
        max_tokens: Number(process.env.IA_MAX_TOKENS) || 10000,
        temperature: 0.4,
        messages: [{ role: "system", content: system }, { role: "user", content: usuario }],
        ...(p.json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    const corpo = await r.text();
    if (!r.ok) throw new Error(pausar(p, r.status, corpo));
    const j = JSON.parse(corpo) as { choices?: { message?: { content?: string } }[]; error?: { code?: number; message?: string } };
    const texto = j.choices?.[0]?.message?.content;
    if (!texto) throw new Error(pausar(p, Number(j.error?.code) || 500, corpo));
    const ok = schema.safeParse(extrairJson(texto));
    if (!ok.success) throw new Error(pausar(p, 200, "JSON fora do formato: " + ok.error.message));
    pausas.delete(p.nome);
    console.log(`IA ${p.nome} respondeu em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    return { dados: ok.data, provedor: p.nome, modelo: p.modelo };
  } catch (e) {
    if (cancelar.aborted) throw new Error(`${p.nome}: cancelada (outra respondeu antes)`);
    const m = (e as Error).message || "";
    throw new Error(m.startsWith(p.nome + ":") ? m : pausar(p, 0, String(e)));
  }
}
async function chamarIA<T>(system: string, usuario: string, schema: z.ZodType<T>): Promise<{ dados: T; provedor: string; modelo: string }> {
  if (!PROVEDORES.length) throw Object.assign(new Error("ia-sem-chave"), { semChave: true });
  // As que estão em pausa vão para o fim da fila
  const agora = Date.now();
  const fila = [...PROVEDORES].sort((a, b) => Number((pausas.get(a.nome)?.ate ?? 0) > agora) - Number((pausas.get(b.nome)?.ate ?? 0) > agora));
  const cancelar = new AbortController();
  const falhas: string[] = [];
  return new Promise((resolve, reject) => {
    let i = 0, ativas = 0, fim = false;
    const terminar = () => {
      if (!fim && ativas === 0 && i >= fila.length) { fim = true; reject(Object.assign(new Error("ia-falhou"), { detalhe: falhas.join("; ") })); }
    };
    const proxima = () => {
      if (fim || i >= fila.length) return;
      const p = fila[i++];
      ativas++;
      const reforco = setTimeout(proxima, ESPERA_REFORCO);
      tentarIA(p, system, usuario, schema, cancelar.signal)
        .then((r) => { if (!fim) { fim = true; cancelar.abort(); resolve(r); } })
        .catch((e) => { falhas.push((e as Error).message); clearTimeout(reforco); if (!fim) proxima(); })
        .finally(() => { ativas--; terminar(); });
    };
    proxima();
  });
}

/* Preenchimento automático: o Felipe cola o texto e a IA separa os campos, corrige o português
   e cria o que faltar (quiz, desafio, pergunta...). Nada é publicado: só volta para o formulário revisar. */
const texto = z.preprocess((v) => (v == null ? "" : String(v)), z.string());
const listaTextos = z.preprocess((v) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []), z.array(z.string()));
const PreenchimentoSchema = z.object({
  titulo: texto,
  versiculo_ref: texto,
  versiculo: texto,
  reflexao: texto,
  oracao: texto,
  pergunta: texto,
  desafio: texto,
  leituras: texto,
  quiz_pergunta: texto,
  quiz_opcao_a: texto,
  quiz_opcao_b: texto,
  quiz_opcao_c: texto,
  quiz_correta: z.preprocess((v) => String(v ?? "").trim().toLowerCase().replace(/[^abc]/g, "").slice(0, 1), z.enum(["a", "b", "c"])),
  quiz_explicacao: texto,
  correcoes: listaTextos,
  avisos: listaTextos,
}).refine((d) => d.titulo.trim() && d.reflexao.trim() && d.versiculo_ref.trim(), "faltou título, referência ou reflexão");
const PROMPT_PREENCHER = `Você ajuda a equipe da Comunidade Graça e Vida (igreja evangélica em Telêmaco Borba, PR) a publicar a "Graça Diária", um devocional diário e curto, lido principalmente no celular por irmãos de todas as idades.

O diácono Felipe manda o texto do devocional como escreveu: às vezes completo, às vezes só um rascunho com título, versículo base e a reflexão. Sua tarefa é transformar esse texto nos campos do formulário.

Regras:
- Bíblia: sempre a Nova Versão Transformadora (NVT). Se o Felipe colou o texto do versículo, mantenha as palavras dele (só corrija erro de digitação evidente). Se ele mandou só a referência, escreva o texto NVT dessa referência e avise em "avisos" que é preciso conferir o versículo na Bíblia NVT antes de agendar. Se o texto colado claramente for de outra versão (ex.: "vós", "vossa" da Almeida), avise em "avisos" que o versículo parece não ser da NVT.
- Referência no formato "Livro capítulo:versículo" (ex.: "Lamentações 3:22-23"), com o nome do livro por extenso em português.
- Reflexão: é o texto do Felipe. Corrija ortografia, acentuação, pontuação e concordância, e reescreva frases confusas ou longas demais para ficarem claras, sem mudar a mensagem, o tom pastoral nem o jeito dele falar. Não acrescente ideias, histórias ou versículos que ele não trouxe. Separe os parágrafos com uma linha em branco. Não use markdown, títulos nem listas.
- Título: use o do Felipe (corrigido). Se não houver, crie um curto (até 6 palavras) a partir da mensagem.
- Oração, pergunta para conversar em família ou na célula, e desafio do dia: use o que o Felipe escreveu (corrigido). O que ele não mandou, crie você, curto e ligado à reflexão: oração de 2 a 4 frases em primeira pessoa; uma pergunta aberta; um desafio prático que dê para fazer hoje.
- Leituras do dia: as passagens que ele indicar; se não indicar, sugira 1 ou 2 passagens ligadas ao tema, separadas por ponto e vírgula (ex.: "Salmo 23; João 10:1-18").
- Graça Quiz: uma pergunta sobre a Bíblia ligada ao versículo ou ao tema do dia, com 3 opções curtas (só uma certa, sem pegadinha) e uma explicação de 1 a 2 frases. Use o quiz do Felipe se ele mandar. Varie a posição da resposta certa.
- "correcoes": liste, em frases curtas e simples, as principais mudanças que você fez no texto do Felipe (ex.: "Corrigi 'concerteza' para 'com certeza'", "Dividi a frase longa do 2º parágrafo"). Se não precisou mudar nada, deixe vazia.
- "avisos": o que o Felipe precisa conferir antes de agendar (versículo escrito por você, partes que você criou, algo que pareceu teologicamente estranho ou ambíguo no texto). Mencione quais campos você criou.
- Escreva em português do Brasil. Nada de emojis.

Responda SOMENTE com um objeto JSON válido (sem texto antes ou depois, sem markdown), com exatamente estas chaves, todas texto, exceto "correcoes" e "avisos", que são listas de textos:
{"titulo": "", "versiculo_ref": "", "versiculo": "", "reflexao": "", "oracao": "", "pergunta": "", "desafio": "", "leituras": "", "quiz_pergunta": "", "quiz_opcao_a": "", "quiz_opcao_b": "", "quiz_opcao_c": "", "quiz_correta": "a, b ou c", "quiz_explicacao": "", "correcoes": [], "avisos": []}
Na reflexão e na oração, use \\n\\n entre os parágrafos dentro do texto JSON.`;

app.post("/admin/devocionais/preencher", podeDevocionais, async (c) => {
  const a = quem(c);
  if (!PROVEDORES.length) return c.json({ ok: false, erro: "ia-sem-chave" }, 503);
  const { texto: bruto } = await c.req.json<{ texto?: string }>().catch(() => ({ texto: "" }));
  const t = txt(bruto, 12000);
  if (t.length < 40) return c.json({ ok: false, erro: "texto-curto" }, 400);
  // Freio contra uso exagerado: até 30 preenchimentos por pessoa por dia
  const { rows: [uso] } = await pool.query(
    "SELECT count(*)::int AS n FROM atividades WHERE user_id = $1 AND acao = 'usou o preenchimento automático' AND quando > now() - interval '1 day'", [a.id]);
  if (uso.n >= 30) return c.json({ ok: false, erro: "limite-ia" }, 429);
  console.log(`preencher: pedido de ${a.email} (${t.length} caracteres)`);
  try {
    const r = await chamarIA(PROMPT_PREENCHER, "Texto do Felipe:\n\n<texto>\n" + t + "\n</texto>", PreenchimentoSchema);
    // Embaralha as opções do quiz para a resposta certa não cair sempre na mesma letra
    const d = r.dados, letras = ["a", "b", "c"] as const;
    const opcoes = letras.map((l) => ({ txt: d[`quiz_opcao_${l}`], certa: l === d.quiz_correta }));
    for (let i = opcoes.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [opcoes[i], opcoes[k]] = [opcoes[k], opcoes[i]]; }
    letras.forEach((l, i) => { d[`quiz_opcao_${l}`] = opcoes[i].txt; if (opcoes[i].certa) d.quiz_correta = l; });
    await registrar(a, "usou o preenchimento automático", r.dados.titulo || null, { provedor: r.provedor, modelo: r.modelo });
    return c.json({ ok: true, campos: r.dados, provedor: r.provedor });
  } catch (e) {
    const detalhe = (e as { detalhe?: string }).detalhe || "";
    console.error("preencher falhou:", detalhe || String(e));
    return c.json({ ok: false, erro: "ia-falhou", detalhe }, 502);
  }
});

app.get("/admin/devocionais", podeDevocionais, async (c) => {
  // Dos últimos 2 meses até 1 ano à frente (ou o mês pedido: ?mes=AAAA-MM)
  const mes = /^\d{4}-\d{2}$/.test(c.req.query("mes") || "") ? c.req.query("mes") + "-01" : null;
  const { rows } = await pool.query(
    `${SQL_DEVOCIONAL_ADMIN} WHERE ($1::date IS NULL AND data BETWEEN ${HOJE_SP} - 60 AND ${HOJE_SP} + 366)
       OR ($1::date IS NOT NULL AND date_trunc('month', data) = $1::date) ORDER BY data`, [mes],
  );
  return c.json({ ok: true, devocionais: rows, hoje: (await pool.query(`SELECT to_char(${HOJE_SP}, 'YYYY-MM-DD') AS d`)).rows[0].d });
});

app.get("/admin/devocionais/:id", podeDevocionais, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows } = await pool.query(`${SQL_DEVOCIONAL_ADMIN} WHERE id = $1`, [id]);
  return rows[0] ? c.json({ ok: true, devocional: rows[0] }) : c.json({ ok: false, erro: "nao-encontrado" }, 404);
});

app.post("/admin/devocionais", podeDevocionais, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const dia = data(d.data);
  const campos = {
    titulo: txt(d.titulo, 120), versiculo_ref: txt(d.versiculo_ref, 80), versiculo: txt(d.versiculo, 1200),
    reflexao: txt(d.reflexao, 6000), oracao: txt(d.oracao, 1500) || null, pergunta: txt(d.pergunta, 400) || null, desafio: txt(d.desafio, 400) || null,
    leituras: txt(d.leituras, 300) || null, tema: txt(d.tema, 60) || null, autor: txt(d.autor, 80) || null,
    versao: txt(d.versao, 20) || null,
  };
  // Graça Quiz (opcional): com pergunta, precisa das 3 opções e da certa; sem pergunta, fica tudo vazio
  const quiz = {
    pergunta: txt(d.quiz_pergunta, 300) || null, a: txt(d.quiz_opcao_a, 150) || null, b: txt(d.quiz_opcao_b, 150) || null,
    c: txt(d.quiz_opcao_c, 150) || null, correta: ["a", "b", "c"].includes(String(d.quiz_correta)) ? String(d.quiz_correta) : null,
    explicacao: txt(d.quiz_explicacao, 600) || null,
  };
  if (!quiz.pergunta) Object.assign(quiz, { a: null, b: null, c: null, correta: null, explicacao: null });
  const situacao = d.situacao === "agendado" ? "agendado" : "rascunho";
  if (!dia || !campos.titulo || !campos.versiculo_ref || !campos.versiculo || !campos.reflexao) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (quiz.pergunta && (!quiz.a || !quiz.b || !quiz.c || !quiz.correta)) return c.json({ ok: false, erro: "quiz-incompleto" }, 400);
  // Qualquer dia da semana é aceito (desde 27/12/2026 a Graça Diária sai todos os dias).
  const id = txt(d.id, 20);
  const valores = [dia, campos.titulo, campos.versiculo_ref, campos.versiculo, campos.reflexao, campos.oracao, campos.pergunta, campos.desafio, situacao, a.email,
    campos.leituras, quiz.pergunta, quiz.a, quiz.b, quiz.c, quiz.correta, quiz.explicacao, campos.tema, campos.autor, campos.versao];
  try {
    let linha: { id: string } | undefined;
    if (/^\d+$/.test(id)) {
      ({ rows: [linha] } = await pool.query(
        `UPDATE devocionais SET data=$1, titulo=$2, versiculo_ref=$3, versiculo=$4, reflexao=$5, oracao=$6, pergunta=$7, desafio=$8,
           situacao=$9, atualizado_por=$10, atualizado_em=now(), leituras=$11, quiz_pergunta=$12, quiz_opcao_a=$13, quiz_opcao_b=$14,
           quiz_opcao_c=$15, quiz_correta=$16, quiz_explicacao=$17, tema=$18, autor=$19, versao=$20 WHERE id = $21 RETURNING id`, [...valores, id],
      ));
      if (!linha) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    } else {
      ({ rows: [linha] } = await pool.query(
        `INSERT INTO devocionais (data, titulo, versiculo_ref, versiculo, reflexao, oracao, pergunta, desafio, situacao, criado_por,
           leituras, quiz_pergunta, quiz_opcao_a, quiz_opcao_b, quiz_opcao_c, quiz_correta, quiz_explicacao, tema, autor, versao)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`, valores,
      ));
    }
    await registrar(a, situacao === "agendado" ? "agendou Graça Diária" : "salvou rascunho da Graça Diária", campos.titulo, { data: dia, devocional: linha!.id });
    return c.json({ ok: true, id: String(linha!.id) });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "dia-ocupado" }, 409);
    throw e;
  }
});

app.post("/admin/devocionais/:id/excluir", podeDevocionais, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows } = await pool.query("DELETE FROM devocionais WHERE id = $1 RETURNING titulo, to_char(data, 'YYYY-MM-DD') AS data", [id]);
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(quem(c), "excluiu Graça Diária", rows[0].titulo, { data: rows[0].data });
  return c.json({ ok: true });
});

/* ---------- avisos do site (mesmas pessoas que cuidam dos eventos) ---------- */
const SQL_AVISO = `SELECT id::text, texto, botao_texto, botao_link, ativo,
  to_char(inicio AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') AS inicio,
  to_char(fim AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') AS fim,
  (ativo AND now() >= inicio AND now() < fim) AS no_ar, criado_por FROM avisos`;
app.get("/admin/avisos", podeEventos, async (c) => {
  const { rows } = await pool.query(SQL_AVISO + " ORDER BY fim DESC, id DESC LIMIT 100");
  return c.json({ ok: true, avisos: rows });
});
app.post("/admin/avisos", podeEventos, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const texto = txt(d.texto, 200), botao = txt(d.botao_texto, 40) || null, link = txt(d.botao_link, 300) || null;
  const quando = (v: unknown) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : null);
  const inicio = quando(d.inicio), fim = quando(d.fim);
  if (!texto || !fim) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  // Link do botão: página do próprio site (/...) ou endereço https
  if (link && !/^\/[a-z0-9\-\/?=&#._]*$/i.test(link) && !/^https:\/\//i.test(link)) return c.json({ ok: false, erro: "link-invalido" }, 400);
  const valores = [texto, botao, link, inicio, fim, d.ativo !== false];
  const id = txt(d.id, 20);
  // As datas do formulário são no horário de Brasília
  if (/^\d+$/.test(id)) {
    const { rowCount } = await pool.query(
      `UPDATE avisos SET texto=$2, botao_texto=$3, botao_link=$4,
         inicio=COALESCE($5::timestamp AT TIME ZONE 'America/Sao_Paulo', inicio), fim=$6::timestamp AT TIME ZONE 'America/Sao_Paulo',
         ativo=$7, atualizado_em=now() WHERE id = $1`, [id, ...valores]);
    if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    await registrar(a, "editou aviso", texto, { aviso: id });
    return c.json({ ok: true, id });
  }
  const { rows: [r] } = await pool.query(
    `INSERT INTO avisos (texto, botao_texto, botao_link, inicio, fim, ativo, criado_por)
     VALUES ($1,$2,$3,COALESCE($4::timestamp AT TIME ZONE 'America/Sao_Paulo', now()),$5::timestamp AT TIME ZONE 'America/Sao_Paulo',$6,$7) RETURNING id::text`,
    [...valores, a.email]);
  await registrar(a, "criou aviso", texto, { aviso: r.id });
  return c.json({ ok: true, id: r.id });
});
app.post("/admin/avisos/:id/excluir", podeEventos, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows } = await pool.query("DELETE FROM avisos WHERE id = $1 RETURNING texto", [id]);
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(quem(c), "excluiu aviso", rows[0].texto, { aviso: id });
  return c.json({ ok: true });
});

/* ---------- eventos (admin, editor, mídia, super) ---------- */
app.get("/admin/eventos", podeEventos, async (c) => {
  const { rows } = await pool.query<Evento>(SQL_EVENTO + " ORDER BY data DESC, id DESC LIMIT 200");
  return c.json({ ok: true, eventos: rows.map(comArte) });
});

app.post("/admin/eventos", podeEventos, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const titulo = txt(d.titulo, 120), dia = data(d.data);
  if (!titulo || !dia) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const vagas = d.vagas === "" || d.vagas == null ? null : Math.max(1, Math.min(100000, parseInt(String(d.vagas), 10) || 0)) || null;
  const valores = [titulo, txt(d.descricao, 1000) || null, dia, txt(d.horario, 40) || null, txt(d.local, 160) || null, vagas, d.publicado !== false, d.inscricao !== false];
  const id = txt(d.id, 20);
  let linha: Evento | undefined;
  if (/^\d+$/.test(id)) {
    ({ rows: [linha] } = await pool.query<Evento>(
      `UPDATE eventos SET titulo=$2, descricao=$3, data=$4, horario=$5, local=$6, vagas=$7, publicado=$8, inscricao=$9, atualizado_em=now()
       WHERE id = $1 RETURNING id`, [id, ...valores],
    ));
    if (!linha) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    await registrar(a, "editou evento", titulo, { evento: id });
  } else {
    ({ rows: [linha] } = await pool.query<Evento>(
      `INSERT INTO eventos (titulo, descricao, data, horario, local, vagas, publicado, inscricao, criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [...valores, a.email],
    ));
    await registrar(a, "criou evento", titulo, { evento: linha!.id });
  }
  return c.json({ ok: true, id: String(linha!.id) });
});

// Arte do evento: o corpo é a própria imagem (JPG, PNG ou WebP, até 5 MB), no bucket público "eventos"
app.post("/admin/eventos/:id/arte", podeEventos, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const tipo = (c.req.header("content-type") || "").split(";")[0].trim();
  const ext = ARTE_TIPOS[tipo];
  if (!ext) return c.json({ ok: false, erro: "formato-invalido" }, 400);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0 || bytes.length > ARTE_MAX) return c.json({ ok: false, erro: "tamanho-invalido" }, 400);
  const { rows } = await pool.query("SELECT titulo, arte_chave FROM eventos WHERE id = $1", [id]);
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  // Chave nova a cada envio, para o navegador não mostrar a arte antiga do cache
  const chave = `${id}/${randomBytes(6).toString("hex")}.${ext}`;
  await artes.upload(chave, bytes, { contentType: tipo, cacheControl: "public, max-age=31536000, immutable" });
  await pool.query("UPDATE eventos SET arte_chave = $2, atualizado_em = now() WHERE id = $1", [id, chave]);
  if (rows[0].arte_chave) await artes.delete(rows[0].arte_chave).catch(() => {});
  await registrar(quem(c), "trocou a arte do evento", rows[0].titulo, { evento: id });
  return c.json({ ok: true, arte: ARTE_URL + chave });
});

app.post("/admin/eventos/:id/excluir", podeEventos, async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows } = await pool.query("DELETE FROM eventos WHERE id = $1 RETURNING titulo, arte_chave", [id]);
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (rows[0].arte_chave) await artes.delete(rows[0].arte_chave).catch(() => {});
  await registrar(quem(c), "excluiu evento", rows[0].titulo, { evento: id });
  return c.json({ ok: true });
});

/* ---------- criativos (gerador de artes da comunicação): só leitura ---------- */
// Versículo do Graça Diária de um dia, inclusive os já agendados (para preparar a arte antes)
app.get("/admin/criativos/devocional", podeEventos, async (c) => {
  const dia = data(c.req.query("data")) || hojeBrasilia();
  const { rows } = await pool.query(
    `SELECT to_char(data, 'YYYY-MM-DD') AS data, titulo, versiculo_ref, versiculo, tema FROM devocionais
     WHERE data = $1::date AND situacao = 'agendado' LIMIT 1`, [dia]);
  return c.json({ ok: true, devocional: rows[0] || null });
});
// Aniversariantes de nascimento de um mês: só o nome curto e o dia (nada de contato, idade ou ano)
app.get("/admin/criativos/aniversariantes", podeEventos, async (c) => {
  const mes = (c.req.query("mes") || "").match(/^\d{4}-(0[1-9]|1[0-2])$/)?.[1];
  if (!mes) return c.json({ ok: false, erro: "mes-invalido" }, 400);
  const { rows } = await pool.query(
    `SELECT COALESCE(NULLIF(como_chamar, ''), nome) AS nome, extract(day FROM nascimento)::int AS dia FROM pessoas
     WHERE nascimento IS NOT NULL AND arquivado_em IS NULL AND situacao NOT IN ('falecido', 'transferido')
       AND extract(month FROM nascimento) = $1::int
     ORDER BY dia, lower(nome)`, [mes]);
  return c.json({ ok: true, linhas: rows });
});

/* ---------- gestão: pessoas e famílias (Super e Admin) ----------
   Cada pessoa aparece uma vez só. Nada é apagado: a pessoa é arquivada. */
const podePessoas = async (c: Context, next: () => Promise<void>) => {
  if (!quem(c).perm.pessoas) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  await next();
};
const SITUACOES = ["visitante", "frequentador", "novo_convertido", "membro", "afastado", "transferido", "falecido"];
const ESTADOS_CIVIS = ["solteiro", "casado", "uniao_estavel", "divorciado", "viuvo"];
const PAPEIS = ["responsavel", "conjuge", "filho", "outro"];
const umDe = (v: unknown, lista: string[]) => (lista.includes(String(v ?? "")) ? String(v) : null);
const soId = (v: unknown) => (/^\d{1,15}$/.test(String(v ?? "")) ? String(v) : null);
// WhatsApp só com números; com DDD e sem o 55 ganha o 55
function zap(v: unknown): string | null {
  const n = String(v ?? "").replace(/\D/g, "");
  if (n.length === 10 || n.length === 11) return "55" + n;
  return n.length >= 12 && n.length <= 13 ? n : null;
}
const emailOk = (v: unknown) => { const e = txt(v, 120).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null; };
const IDADE = "CASE WHEN p.nascimento IS NULL THEN NULL ELSE date_part('year', age((now() AT TIME ZONE 'America/Sao_Paulo')::date, p.nascimento))::int END";
// "Hoje" no horário de Brasília (à noite o UTC já está no dia seguinte)
const hojeBrasilia = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const DATAS_PESSOA = ["nascimento", "data_casamento", "primeira_visita", "data_conversao", "data_batismo", "membro_desde"];
const SQL_PESSOA = `SELECT p.id::text, p.nome, p.como_chamar, p.sexo, p.whatsapp, p.email, p.estado_civil, p.papel_familia, p.situacao,
  p.origem, p.consentimento, p.consentimento_em, p.observacoes, p.arquivado_em, p.criado_por, p.criado_em, p.atualizado_em,
  p.familia_id::text, p.visitante_id::text, ${IDADE} AS idade,
  ${DATAS_PESSOA.map((k) => `to_char(p.${k}, 'YYYY-MM-DD') AS ${k}`).join(", ")}
  FROM pessoas p`;

app.get("/admin/pessoas", podePessoas, async (c) => {
  const where: string[] = [], params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return "$" + params.length; };
  where.push(c.req.query("arquivados") === "1" ? "p.arquivado_em IS NOT NULL" : "p.arquivado_em IS NULL");
  const termo = txt(c.req.query("q"), 80);
  if (termo) {
    const x = p("%" + termo.replace(/[%_\\]/g, "\\$&") + "%");
    const n = termo.replace(/\D/g, "");
    where.push(`(p.nome ILIKE ${x} OR p.como_chamar ILIKE ${x} OR f.nome ILIKE ${x} OR f.bairro ILIKE ${x}` + (n.length >= 4 ? ` OR p.whatsapp LIKE ${p("%" + n + "%")}` : "") + ")");
  }
  const sit = umDe(c.req.query("situacao"), SITUACOES);
  if (sit) where.push("p.situacao = " + p(sit));
  const pagina = Math.max(1, parseInt(c.req.query("pagina") || "1", 10) || 1);
  const onde = " WHERE " + where.join(" AND ");
  const de = " FROM pessoas p LEFT JOIN familias f ON f.id = p.familia_id";
  const [{ rows }, { rows: [conta] }, { rows: resumo }] = await Promise.all([
    pool.query(`SELECT p.id::text, p.nome, p.como_chamar, p.situacao, p.whatsapp, ${IDADE} AS idade, p.papel_familia,
        p.familia_id::text, f.nome AS familia, f.bairro${de}${onde} ORDER BY lower(p.nome), p.id LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`, params),
    pool.query(`SELECT count(*)::int AS total${de}${onde}`, params),
    pool.query("SELECT situacao, count(*)::int AS total FROM pessoas WHERE arquivado_em IS NULL GROUP BY situacao"),
  ]);
  return c.json({ ok: true, linhas: rows, total: conta.total, pagina, paginas: Math.max(1, Math.ceil(conta.total / POR_PAGINA)), resumo });
});

// Aniversários de nascimento, casamento e batismo nos próximos dias (horário de Brasília).
// Quem nasceu em 29/02 comemora em 28/02 nos anos que não são bissextos.
app.get("/admin/pessoas/aniversariantes", podePessoas, async (c) => {
  const dias = Math.min(31, Math.max(1, parseInt(c.req.query("dias") || "7", 10) || 7));
  const { rows } = await pool.query(
    `WITH d AS (SELECT ((now() AT TIME ZONE 'America/Sao_Paulo')::date + i) AS dia FROM generate_series(0, $1 - 1) i)
     SELECT p.id::text, p.nome, p.como_chamar, p.whatsapp, v.tipo, to_char(d.dia, 'YYYY-MM-DD') AS dia,
       (extract(year FROM d.dia) - extract(year FROM v.dt))::int AS anos
     FROM pessoas p
     CROSS JOIN LATERAL (VALUES ('nascimento', p.nascimento), ('casamento', p.data_casamento), ('batismo', p.data_batismo)) v(tipo, dt)
     JOIN d ON to_char(v.dt, 'MM-DD') = to_char(d.dia, 'MM-DD')
       OR (to_char(v.dt, 'MM-DD') = '02-29' AND to_char(d.dia, 'MM-DD') = '02-28' AND to_char(d.dia + 1, 'MM-DD') <> '02-29')
     WHERE v.dt IS NOT NULL AND p.arquivado_em IS NULL AND p.situacao NOT IN ('falecido', 'transferido')
     ORDER BY d.dia, lower(p.nome)`, [dias]);
  return c.json({ ok: true, dias, linhas: rows });
});

app.get("/admin/pessoas/:id", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [pessoa] } = await pool.query(SQL_PESSOA + " WHERE p.id = $1", [id]);
  if (!pessoa) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  let familia = null, membros: unknown[] = [];
  if (pessoa.familia_id) {
    [{ rows: [familia] }, { rows: membros }] = await Promise.all([
      pool.query("SELECT id::text, nome, endereco, bairro, cidade, observacoes FROM familias WHERE id = $1", [pessoa.familia_id]),
      pool.query(`SELECT p.id::text, p.nome, p.papel_familia, p.situacao, ${IDADE} AS idade FROM pessoas p
        WHERE p.familia_id = $1 AND p.id <> $2 AND p.arquivado_em IS NULL
        ORDER BY array_position(ARRAY['responsavel','conjuge','filho','outro'], p.papel_familia), p.nascimento NULLS LAST`, [pessoa.familia_id, id]),
    ]);
  }
  const [{ rows: [jornada] }, { rows: [celula] }] = await Promise.all([
    pool.query("SELECT etapa, (encerrado_em IS NOT NULL) AS encerrado FROM jornada WHERE pessoa_id = $1", [id]),
    pool.query("SELECT c.id::text, c.nome FROM celula_membros m JOIN celulas c ON c.id = m.celula_id WHERE m.pessoa_id = $1 AND m.ate IS NULL", [id]),
  ]);
  return c.json({ ok: true, pessoa, familia, membros, jornada: jornada || null, celula: celula || null });
});

app.get("/admin/familias", podePessoas, async (c) => {
  const { rows } = await pool.query(
    `SELECT f.id::text, f.nome, f.endereco, f.bairro, count(p.id)::int AS membros FROM familias f
     LEFT JOIN pessoas p ON p.familia_id = f.id AND p.arquivado_em IS NULL
     GROUP BY f.id ORDER BY lower(f.nome), f.id LIMIT 2000`);
  return c.json({ ok: true, familias: rows });
});

app.post("/admin/familias", podePessoas, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const nome = txt(d.nome, 100);
  if (nome.length < 2) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const valores = [nome, txt(d.endereco, 200) || null, txt(d.bairro, 80) || null, txt(d.observacoes, 500) || null];
  const id = soId(d.id);
  if (id) {
    const { rowCount } = await pool.query("UPDATE familias SET nome=$2, endereco=$3, bairro=$4, observacoes=$5, atualizado_em=now() WHERE id=$1", [id, ...valores]);
    if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    await registrar(a, "editou família", "família nº " + id);
    return c.json({ ok: true, id });
  }
  const { rows: [f] } = await pool.query("INSERT INTO familias (nome, endereco, bairro, observacoes, criado_por) VALUES ($1,$2,$3,$4,$5) RETURNING id::text", [...valores, a.email]);
  await registrar(a, "criou família", "família nº " + f.id);
  return c.json({ ok: true, id: f.id });
});

app.post("/admin/pessoas", podePessoas, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const nome = txt(d.nome, 120).replace(/\s+/g, " ");
  if (nome.length < 2) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const id = soId(d.id);
  const estado = umDe(d.estado_civil, ESTADOS_CIVIS);
  const datas = Object.fromEntries(DATAS_PESSOA.map((k) => [k, data(d[k])]));
  if (estado === null || estado === "solteiro") datas.data_casamento = null;
  for (const k of DATAS_PESSOA) if (datas[k] && datas[k]! > hojeBrasilia()) return c.json({ ok: false, erro: "data-no-futuro", campo: k }, 400);
  const whatsapp = zap(d.whatsapp);
  const consent = d.consentimento === true;

  // Família: uma que já existe, uma nova (criada junto) ou nenhuma
  let familiaId = soId(d.familia_id);
  const nova = (d.nova_familia && typeof d.nova_familia === "object" ? d.nova_familia : null) as Record<string, unknown> | null;
  if (nova && txt(nova.nome, 100).length < 2) return c.json({ ok: false, erro: "familia-sem-nome" }, 400);

  // Na hora de cadastrar, avisa se parece repetido (mesmo nome, ou mesmo WhatsApp e mesmo primeiro nome)
  if (!id && d.confirmar_duplicado !== true) {
    const { rows } = await pool.query(
      `SELECT id::text, nome FROM pessoas WHERE lower(nome) = lower($1)
         OR ($2::text IS NOT NULL AND whatsapp = $2 AND lower(split_part(nome, ' ', 1)) = lower(split_part($1, ' ', 1))) LIMIT 3`,
      [nome, whatsapp]);
    if (rows.length) return c.json({ ok: false, erro: "possivel-duplicado", parecidos: rows }, 409);
  }

  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    if (nova) {
      const { rows: [f] } = await cli.query(
        "INSERT INTO familias (nome, endereco, bairro, criado_por) VALUES ($1,$2,$3,$4) RETURNING id::text",
        [txt(nova.nome, 100), txt(nova.endereco, 200) || null, txt(nova.bairro, 80) || null, a.email]);
      familiaId = f.id;
    }
    const valores = [nome, txt(d.como_chamar, 40) || null, umDe(d.sexo, ["F", "M"]), datas.nascimento, whatsapp, emailOk(d.email),
      estado, datas.data_casamento, familiaId, familiaId ? umDe(d.papel_familia, PAPEIS) : null,
      umDe(d.situacao, SITUACOES) || "visitante", datas.primeira_visita, datas.data_conversao, datas.data_batismo, datas.membro_desde,
      txt(d.origem, 80) || null, consent, txt(d.observacoes, 1000) || null];
    let pid = id;
    if (id) {
      const { rowCount } = await cli.query(
        `UPDATE pessoas SET nome=$2, como_chamar=$3, sexo=$4, nascimento=$5, whatsapp=$6, email=$7, estado_civil=$8, data_casamento=$9,
           familia_id=$10, papel_familia=$11, situacao=$12, primeira_visita=$13, data_conversao=$14, data_batismo=$15, membro_desde=$16,
           origem=$17, consentimento_em = CASE WHEN $18 AND NOT consentimento THEN now() WHEN NOT $18 THEN NULL ELSE consentimento_em END,
           consentimento=$18, observacoes=$19, atualizado_em=now()
         WHERE id=$1`, [id, ...valores]);
      if (!rowCount) { await cli.query("ROLLBACK"); return c.json({ ok: false, erro: "nao-encontrado" }, 404); }
    } else {
      const { rows: [p] } = await cli.query(
        `INSERT INTO pessoas (nome, como_chamar, sexo, nascimento, whatsapp, email, estado_civil, data_casamento, familia_id, papel_familia,
           situacao, primeira_visita, data_conversao, data_batismo, membro_desde, origem, consentimento, observacoes, consentimento_em, criado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, CASE WHEN $17 THEN now() END, $19) RETURNING id::text`,
        [...valores, a.email]);
      pid = p.id;
    }
    await cli.query("COMMIT");
    await registrar(a, id ? "editou pessoa" : "cadastrou pessoa", "pessoa nº " + pid, nova ? { familia_nova: familiaId } : undefined);
    return c.json({ ok: true, id: pid, familia_id: familiaId });
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "familia-nao-encontrada" }, 400);
    throw e;
  } finally {
    cli.release();
  }
});

app.post("/admin/pessoas/:id/arquivar", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { arquivar } = await c.req.json<{ arquivar?: boolean }>().catch(() => ({ arquivar: true }));
  const { rowCount } = await pool.query(
    "UPDATE pessoas SET arquivado_em = CASE WHEN $2 THEN now() END, atualizado_em = now() WHERE id = $1", [id, arquivar !== false]);
  if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(quem(c), arquivar !== false ? "arquivou pessoa" : "reativou pessoa", "pessoa nº " + id);
  return c.json({ ok: true });
});

// Leva um cadastro de visitante (formulário do site) para Pessoas. O formulário e a tabela de visitantes não mudam.
app.post("/admin/pessoas/do-visitante/:id", podePessoas, async (c) => {
  const a = quem(c);
  const vid = soId(c.req.param("id"));
  if (!vid) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [ja] } = await pool.query("SELECT id::text FROM pessoas WHERE visitante_id = $1", [vid]);
  if (ja) return c.json({ ok: true, id: ja.id, existia: true });
  const { rows: [v] } = await pool.query(
    `SELECT nome, whatsapp, email, to_char(nascimento, 'YYYY-MM-DD') AS nascimento, bairro, endereco, origem, consentimento, criado_em,
       to_char(criado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS dia FROM visitantes WHERE id = $1`, [vid]);
  if (!v) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    let familiaId: string | null = null;
    if (v.bairro || v.endereco) {
      const sobrenome = String(v.nome).trim().split(/\s+/).slice(-1)[0];
      const { rows: [f] } = await cli.query(
        "INSERT INTO familias (nome, endereco, bairro, criado_por) VALUES ($1,$2,$3,$4) RETURNING id::text",
        ["Família " + sobrenome, v.endereco || null, v.bairro || null, a.email]);
      familiaId = f.id;
    }
    const { rows: [p] } = await cli.query(
      `INSERT INTO pessoas (nome, whatsapp, email, nascimento, familia_id, papel_familia, situacao, primeira_visita, origem,
         visitante_id, consentimento, consentimento_em, criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,'visitante',$7,$8,$9,$10, CASE WHEN $10 THEN $11::timestamptz END, $12) RETURNING id::text`,
      [txt(v.nome, 120), zap(v.whatsapp), emailOk(v.email), v.nascimento, familiaId, familiaId ? "responsavel" : null,
        v.dia, txt(v.origem, 80) || "Formulário do site", vid, v.consentimento === true, v.criado_em, a.email]);
    // Já entra na Jornada do visitante, na etapa "Novo"
    await cli.query("INSERT INTO jornada (pessoa_id, criado_por) VALUES ($1, $2) ON CONFLICT DO NOTHING", [p.id, a.email]);
    await cli.query("COMMIT");
    await registrar(a, "levou visitante para Pessoas", "pessoa nº " + p.id, { visitante: vid });
    return c.json({ ok: true, id: p.id, existia: false });
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    cli.release();
  }
});

/* ---------- gestão: jornada do visitante (Super e Admin) ----------
   Uma linha por pessoa acompanhada (etapa, quem cuida, próximo passo) e o histórico de contatos.
   O histórico da equipe guarda só "pessoa nº X", nunca o nome nem o resumo do contato. */
const ETAPAS = ["novo", "contato_feito", "voltou", "em_celula", "decisao", "discipulado", "batismo", "integrado"];
const TIPOS_CONTATO = ["whatsapp", "ligacao", "visita", "culto", "celula", "outro"];
const MOTIVOS_FIM = ["integrado", "mudou_de_cidade", "outra_igreja", "sem_interesse", "sem_contato", "outro"];
const HOJE_DATA = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
const naoFuturo = (d: string | null) => !d || d <= hojeBrasilia();

app.get("/admin/jornada", podePessoas, async (c) => {
  const encerrados = c.req.query("encerrados") === "1";
  const { rows } = await pool.query(
    `SELECT j.pessoa_id::text AS id, p.nome, p.como_chamar, p.whatsapp, p.situacao, j.etapa,
       j.responsavel_id::text, r.nome AS responsavel, j.proximo_passo, to_char(j.proximo_em, 'YYYY-MM-DD') AS proximo_em,
       (${HOJE_DATA} - (j.atualizado_em AT TIME ZONE 'America/Sao_Paulo')::date)::int AS dias_parado,
       to_char(j.encerrado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS encerrado_em, j.motivo_fim,
       u.quando AS ultimo_contato, u.tipo AS ultimo_tipo, cel.nome AS celula
     FROM jornada j JOIN pessoas p ON p.id = j.pessoa_id
     LEFT JOIN pessoas r ON r.id = j.responsavel_id
     LEFT JOIN LATERAL (SELECT to_char(quando, 'YYYY-MM-DD') AS quando, tipo FROM jornada_contatos
                        WHERE pessoa_id = j.pessoa_id ORDER BY quando DESC, id DESC LIMIT 1) u ON true
     LEFT JOIN LATERAL (SELECT c.nome FROM celula_membros m JOIN celulas c ON c.id = m.celula_id
                        WHERE m.pessoa_id = j.pessoa_id AND m.ate IS NULL LIMIT 1) cel ON true
     WHERE p.arquivado_em IS NULL AND j.encerrado_em IS ${encerrados ? "NOT NULL" : "NULL"}
     ORDER BY ${encerrados ? "j.encerrado_em DESC" : "j.proximo_em NULLS LAST, j.atualizado_em"} LIMIT 500`);
  return c.json({ ok: true, linhas: rows, hoje: (await pool.query(`SELECT to_char(${HOJE_DATA}, 'YYYY-MM-DD') AS d`)).rows[0].d });
});

app.get("/admin/jornada/:id", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [p] } = await pool.query("SELECT id::text, nome, como_chamar, whatsapp, situacao FROM pessoas WHERE id = $1", [id]);
  if (!p) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  const [{ rows: [j] }, { rows: contatos }] = await Promise.all([
    pool.query(`SELECT j.etapa, j.responsavel_id::text, r.nome AS responsavel, j.proximo_passo, to_char(j.proximo_em, 'YYYY-MM-DD') AS proximo_em,
        to_char(j.encerrado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS encerrado_em, j.motivo_fim
      FROM jornada j LEFT JOIN pessoas r ON r.id = j.responsavel_id WHERE j.pessoa_id = $1`, [id]),
    pool.query(`SELECT id::text, to_char(quando, 'YYYY-MM-DD') AS quando, tipo, resumo, etapa_antes, etapa_depois, feito_por
      FROM jornada_contatos WHERE pessoa_id = $1 ORDER BY quando DESC, id DESC LIMIT 50`, [id]),
  ]);
  return c.json({ ok: true, pessoa: p, jornada: j || null, contatos });
});

// Começa (ou retoma) o acompanhamento e muda etapa, responsável e próximo passo
app.post("/admin/jornada/:id", podePessoas, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const etapa = umDe(d.etapa, ETAPAS) || "novo";
  const resp = soId(d.responsavel_id);
  if (resp === id) return c.json({ ok: false, erro: "responsavel-e-a-pessoa" }, 400);
  try {
    await pool.query(
      `INSERT INTO jornada (pessoa_id, etapa, responsavel_id, proximo_passo, proximo_em, criado_por) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (pessoa_id) DO UPDATE SET etapa=$2, responsavel_id=$3, proximo_passo=$4, proximo_em=$5,
         encerrado_em=NULL, motivo_fim=NULL, atualizado_em=now()`,
      [id, etapa, resp, txt(d.proximo_passo, 200) || null, data(d.proximo_em), a.email]);
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "pessoa-nao-encontrada" }, 400);
    throw e;
  }
  await registrar(a, "atualizou a jornada", "pessoa nº " + id, { etapa });
  return c.json({ ok: true });
});

// Registra um contato; pode avançar a etapa e marcar o próximo passo
app.post("/admin/jornada/:id/contato", podePessoas, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const tipo = umDe(d.tipo, TIPOS_CONTATO);
  if (!tipo) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const quando = data(d.quando);
  if (!naoFuturo(quando)) return c.json({ ok: false, erro: "data-no-futuro" }, 400);
  const nova = umDe(d.etapa, ETAPAS);
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    await cli.query("INSERT INTO jornada (pessoa_id, criado_por) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, a.email]);
    const { rows: [j] } = await cli.query("SELECT etapa FROM jornada WHERE pessoa_id = $1 FOR UPDATE", [id]);
    await cli.query(
      `INSERT INTO jornada_contatos (pessoa_id, quando, tipo, resumo, etapa_antes, etapa_depois, feito_por)
       VALUES ($1, COALESCE($2::date, ${HOJE_DATA}), $3, $4, $5, $6, $7)`,
      [id, quando, tipo, txt(d.resumo, 300) || null, j.etapa, nova || j.etapa, a.email]);
    await cli.query(
      `UPDATE jornada SET etapa = COALESCE($2, etapa), encerrado_em = NULL, motivo_fim = NULL, atualizado_em = now(),
         proximo_passo = CASE WHEN $5 THEN $3 ELSE proximo_passo END, proximo_em = CASE WHEN $5 THEN $4::date ELSE proximo_em END
       WHERE pessoa_id = $1`,
      [id, nova, txt(d.proximo_passo, 200) || null, data(d.proximo_em), "proximo_passo" in d || "proximo_em" in d]);
    await cli.query("COMMIT");
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  } finally {
    cli.release();
  }
  await registrar(a, "registrou contato na jornada", "pessoa nº " + id, { tipo, etapa: nova || undefined });
  return c.json({ ok: true });
});

app.post("/admin/jornada/:id/encerrar", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const motivo = umDe(d.motivo, MOTIVOS_FIM);
  if (!motivo) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rowCount } = await pool.query(
    `UPDATE jornada SET encerrado_em = now(), motivo_fim = $2, etapa = CASE WHEN $2 = 'integrado' THEN 'integrado' ELSE etapa END,
       atualizado_em = now() WHERE pessoa_id = $1`, [id, motivo]);
  if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(quem(c), "encerrou acompanhamento", "pessoa nº " + id, { motivo });
  return c.json({ ok: true });
});

/* ---------- gestão: células e relatório semanal (Super e Admin) ---------- */
const PUBLICOS = ["mista", "casais", "jovens", "adolescentes", "mulheres", "homens", "criancas"];

app.get("/admin/celulas", podePessoas, async (c) => {
  const { rows } = await pool.query(
    `SELECT c.id::text, c.nome, c.dia_semana, c.horario, c.bairro, c.publico, c.ativa, c.lider_id::text, l.nome AS lider,
       (SELECT count(*)::int FROM celula_membros m JOIN pessoas p ON p.id = m.pessoa_id
          WHERE m.celula_id = c.id AND m.ate IS NULL AND p.arquivado_em IS NULL) AS membros,
       u.ultima, u.reunioes_4s, u.media_presentes, u.media_visitantes
     FROM celulas c LEFT JOIN pessoas l ON l.id = c.lider_id
     LEFT JOIN LATERAL (
       SELECT to_char(max(r.data), 'YYYY-MM-DD') AS ultima,
         count(*) FILTER (WHERE r.aconteceu AND r.data > ${HOJE_DATA} - 28)::int AS reunioes_4s,
         round(avg((SELECT count(*) FROM celula_presencas pr WHERE pr.reuniao_id = r.id)) FILTER (WHERE r.aconteceu AND r.data > ${HOJE_DATA} - 28), 1)::float AS media_presentes,
         round(avg(r.visitantes) FILTER (WHERE r.aconteceu AND r.data > ${HOJE_DATA} - 28), 1)::float AS media_visitantes
       FROM celula_reunioes r WHERE r.celula_id = c.id) u ON true
     ORDER BY c.ativa DESC, lower(c.nome)`);
  return c.json({ ok: true, celulas: rows, hoje: (await pool.query(`SELECT to_char(${HOJE_DATA}, 'YYYY-MM-DD') AS d`)).rows[0].d });
});

app.get("/admin/celulas/:id", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [cel] } = await pool.query(
    `SELECT c.id::text, c.nome, c.lider_id::text, l.nome AS lider, c.colider_id::text, cl.nome AS colider, c.anfitriao, c.endereco, c.bairro,
       c.dia_semana, c.horario, c.publico, c.ativa, c.observacoes
     FROM celulas c LEFT JOIN pessoas l ON l.id = c.lider_id LEFT JOIN pessoas cl ON cl.id = c.colider_id WHERE c.id = $1`, [id]);
  if (!cel) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  const [{ rows: membros }, { rows: reunioes }] = await Promise.all([
    pool.query(`SELECT p.id::text, p.nome, p.como_chamar, p.whatsapp, p.situacao, to_char(m.desde, 'YYYY-MM-DD') AS desde
      FROM celula_membros m JOIN pessoas p ON p.id = m.pessoa_id
      WHERE m.celula_id = $1 AND m.ate IS NULL AND p.arquivado_em IS NULL ORDER BY lower(p.nome)`, [id]),
    pool.query(`SELECT r.id::text, to_char(r.data, 'YYYY-MM-DD') AS data, r.aconteceu, r.visitantes, r.tema,
        (SELECT count(*)::int FROM celula_presencas pr WHERE pr.reuniao_id = r.id) AS presentes
      FROM celula_reunioes r WHERE r.celula_id = $1 ORDER BY r.data DESC LIMIT 12`, [id]),
  ]);
  return c.json({ ok: true, celula: cel, membros, reunioes });
});

app.post("/admin/celulas", podePessoas, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const nome = txt(d.nome, 80);
  if (nome.length < 2) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const dia = /^[0-6]$/.test(String(d.dia_semana ?? "")) ? Number(d.dia_semana) : null;
  const lider = soId(d.lider_id), colider = soId(d.colider_id);
  if (lider && lider === colider) return c.json({ ok: false, erro: "lider-e-colider-iguais" }, 400);
  const valores = [nome, lider, colider, txt(d.anfitriao, 80) || null, txt(d.endereco, 200) || null, txt(d.bairro, 80) || null,
    dia, txt(d.horario, 20) || null, umDe(d.publico, PUBLICOS) || "mista", d.ativa !== false, txt(d.observacoes, 500) || null];
  const id = soId(d.id);
  try {
    if (id) {
      const { rowCount } = await pool.query(
        `UPDATE celulas SET nome=$2, lider_id=$3, colider_id=$4, anfitriao=$5, endereco=$6, bairro=$7, dia_semana=$8, horario=$9,
           publico=$10, ativa=$11, observacoes=$12, atualizado_em=now() WHERE id=$1`, [id, ...valores]);
      if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
      await registrar(a, "editou célula", "célula nº " + id);
      return c.json({ ok: true, id });
    }
    const { rows: [n] } = await pool.query(
      `INSERT INTO celulas (nome, lider_id, colider_id, anfitriao, endereco, bairro, dia_semana, horario, publico, ativa, observacoes, criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id::text`, [...valores, a.email]);
    await registrar(a, "criou célula", "célula nº " + n.id);
    return c.json({ ok: true, id: n.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "pessoa-nao-encontrada" }, 400);
    throw e;
  }
});

// Põe ou tira uma pessoa da célula. Cada pessoa fica numa célula por vez: entrar numa nova encerra a anterior.
app.post("/admin/celulas/:id/membros", podePessoas, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const pessoa = soId(d.pessoa_id);
  if (!id || !pessoa) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    if (d.acao === "sair") {
      // Saiu no mesmo dia em que entrou: apaga o vínculo (foi engano); senão guarda até quando participou
      await cli.query("DELETE FROM celula_membros WHERE celula_id = $1 AND pessoa_id = $2 AND ate IS NULL AND desde >= " + HOJE_DATA, [id, pessoa]);
      await cli.query(`UPDATE celula_membros SET ate = ${HOJE_DATA} WHERE celula_id = $1 AND pessoa_id = $2 AND ate IS NULL`, [id, pessoa]);
      await cli.query("COMMIT");
      await registrar(a, "tirou pessoa da célula", "pessoa nº " + pessoa, { celula: id });
      return c.json({ ok: true });
    }
    const { rows: [ja] } = await cli.query("SELECT celula_id::text FROM celula_membros WHERE pessoa_id = $1 AND ate IS NULL FOR UPDATE", [pessoa]);
    if (ja?.celula_id === id) { await cli.query("ROLLBACK"); return c.json({ ok: true, ja: true }); }
    if (ja) {
      await cli.query("DELETE FROM celula_membros WHERE pessoa_id = $1 AND ate IS NULL AND desde >= " + HOJE_DATA, [pessoa]);
      await cli.query(`UPDATE celula_membros SET ate = ${HOJE_DATA} WHERE pessoa_id = $1 AND ate IS NULL`, [pessoa]);
    }
    await cli.query(`INSERT INTO celula_membros (celula_id, pessoa_id, desde) VALUES ($1, $2, ${HOJE_DATA})`, [id, pessoa]);
    // Quem está sendo acompanhado e entrou numa célula avança para "Em célula"
    await cli.query(
      `UPDATE jornada SET etapa = 'em_celula', atualizado_em = now()
       WHERE pessoa_id = $1 AND encerrado_em IS NULL AND etapa IN ('novo', 'contato_feito', 'voltou')`, [pessoa]);
    await cli.query("COMMIT");
    await registrar(a, "pôs pessoa na célula", "pessoa nº " + pessoa, { celula: id, trocou_de: ja?.celula_id });
    return c.json({ ok: true, trocou_de: ja?.celula_id || null });
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  } finally {
    cli.release();
  }
});

app.get("/admin/celulas/:id/reuniao", podePessoas, async (c) => {
  const id = soId(c.req.param("id")), dia = data(c.req.query("data"));
  if (!id || !dia) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rows: [r] } = await pool.query(
    "SELECT id::text, aconteceu, visitantes, tema, observacoes FROM celula_reunioes WHERE celula_id = $1 AND data = $2", [id, dia]);
  const presentes = r ? (await pool.query("SELECT pessoa_id::text AS id FROM celula_presencas WHERE reuniao_id = $1", [r.id])).rows.map((x) => x.id) : [];
  return c.json({ ok: true, reuniao: r || null, presentes });
});

// Relatório semanal: grava (ou corrige) a reunião do dia e a lista de presença
app.post("/admin/celulas/:id/reuniao", podePessoas, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const dia = data(d.data);
  if (!id || !dia) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (!naoFuturo(dia)) return c.json({ ok: false, erro: "data-no-futuro" }, 400);
  const aconteceu = d.aconteceu !== false;
  const visitantes = Math.min(200, Math.max(0, parseInt(String(d.visitantes ?? "0"), 10) || 0));
  const presentes = aconteceu && Array.isArray(d.presentes) ? [...new Set(d.presentes.map(soId).filter(Boolean))].slice(0, 300) as string[] : [];
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    const { rows: [r] } = await cli.query(
      `INSERT INTO celula_reunioes (celula_id, data, aconteceu, visitantes, tema, observacoes, criado_por) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (celula_id, data) DO UPDATE SET aconteceu=$3, visitantes=$4, tema=$5, observacoes=$6, atualizado_em=now()
       RETURNING id::text`,
      [id, dia, aconteceu, aconteceu ? visitantes : 0, txt(d.tema, 120) || null, txt(d.observacoes, 500) || null, a.email]);
    await cli.query("DELETE FROM celula_presencas WHERE reuniao_id = $1", [r.id]);
    if (presentes.length) {
      await cli.query("INSERT INTO celula_presencas (reuniao_id, pessoa_id) SELECT $1, unnest($2::bigint[]) ON CONFLICT DO NOTHING", [r.id, presentes]);
    }
    await cli.query("COMMIT");
    await registrar(a, "lançou reunião de célula", "célula nº " + id, { data: dia, presentes: presentes.length, visitantes });
    return c.json({ ok: true, id: r.id, presentes: presentes.length });
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  } finally {
    cli.release();
  }
});

/* ---------- gestão: escala de ministérios (Super e Admin) ----------
   Ministérios → funções (com vagas por culto) → voluntários (pessoas do cadastro, com as funções que fazem).
   Cada culto (escala_eventos) recebe pessoas por função; avisos de conflito não bloqueiam, só alertam. */
const STATUS_ESCALA = ["pendente", "confirmado", "recusado"];
const mesOk = (v: unknown) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v ?? "")) ? String(v) : null);

app.get("/admin/ministerios", podePessoas, async (c) => {
  const [{ rows: mins }, { rows: funcoes }, { rows: membros }, { rows: indisp }] = await Promise.all([
    pool.query("SELECT id::text, nome, ordem, ativo FROM ministerios ORDER BY ordem, nome"),
    pool.query("SELECT id::text, ministerio_id::text, nome, vagas, ordem, ativo FROM ministerio_funcoes ORDER BY ordem, nome"),
    pool.query(`SELECT m.id::text, m.ministerio_id::text, m.pessoa_id::text, p.nome, p.como_chamar, p.whatsapp, m.lider, m.ativo,
        COALESCE(array_agg(mf.funcao_id::text) FILTER (WHERE mf.funcao_id IS NOT NULL), '{}') AS funcoes
      FROM ministerio_membros m JOIN pessoas p ON p.id = m.pessoa_id
      LEFT JOIN ministerio_membro_funcoes mf ON mf.membro_id = m.id
      WHERE p.arquivado_em IS NULL GROUP BY m.id, p.id ORDER BY m.lider DESC, lower(p.nome)`),
    pool.query(`SELECT i.id::text, i.pessoa_id::text, p.nome, to_char(i.de, 'YYYY-MM-DD') AS de, to_char(i.ate, 'YYYY-MM-DD') AS ate
      FROM escala_indisponivel i JOIN pessoas p ON p.id = i.pessoa_id WHERE i.ate >= ${HOJE_DATA} ORDER BY i.de`),
  ]);
  return c.json({ ok: true, ministerios: mins, funcoes, membros, indisponivel: indisp });
});

// Cria ou edita uma função do ministério (nome, vagas por culto, ativa)
app.post("/admin/ministerios/:id/funcoes", podePessoas, async (c) => {
  const a = quem(c);
  const mid = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const nome = txt(d.nome, 60);
  if (!mid || nome.length < 2) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const vagas = Math.min(20, Math.max(1, parseInt(String(d.vagas ?? "1"), 10) || 1));
  const id = soId(d.id);
  try {
    if (id) {
      const { rowCount } = await pool.query(
        "UPDATE ministerio_funcoes SET nome=$3, vagas=$4, ativo=$5 WHERE id=$1 AND ministerio_id=$2", [id, mid, nome, vagas, d.ativo !== false]);
      if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    } else {
      const { rows: [f] } = await pool.query(
        `INSERT INTO ministerio_funcoes (ministerio_id, nome, vagas, ordem)
         VALUES ($1, $2, $3, (SELECT COALESCE(max(ordem), 0) + 1 FROM ministerio_funcoes WHERE ministerio_id = $1)) RETURNING id::text`, [mid, nome, vagas]);
      await registrar(a, "criou função de ministério", "ministério nº " + mid, { funcao: f.id });
      return c.json({ ok: true, id: f.id });
    }
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return c.json({ ok: false, erro: "funcao-repetida" }, 409);
    if (code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  }
  await registrar(a, "editou função de ministério", "ministério nº " + mid, { funcao: id });
  return c.json({ ok: true, id });
});

// Põe (ou atualiza) um voluntário no ministério com as funções que ele faz; ativo=false tira da equipe sem apagar o histórico
app.post("/admin/ministerios/:id/membros", podePessoas, async (c) => {
  const a = quem(c);
  const mid = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const pessoa = soId(d.pessoa_id);
  if (!mid || !pessoa) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const funcoes = Array.isArray(d.funcoes) ? [...new Set(d.funcoes.map(soId).filter(Boolean))] as string[] : [];
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    const { rows: [m] } = await cli.query(
      `INSERT INTO ministerio_membros (ministerio_id, pessoa_id, lider, ativo) VALUES ($1, $2, $3, $4)
       ON CONFLICT (ministerio_id, pessoa_id) DO UPDATE SET lider = $3, ativo = $4 RETURNING id::text`,
      [mid, pessoa, d.lider === true, d.ativo !== false]);
    await cli.query("DELETE FROM ministerio_membro_funcoes WHERE membro_id = $1", [m.id]);
    // Só aceita funções deste ministério
    if (funcoes.length) await cli.query(
      `INSERT INTO ministerio_membro_funcoes (membro_id, funcao_id)
       SELECT $1, f.id FROM ministerio_funcoes f WHERE f.ministerio_id = $2 AND f.id = ANY($3::bigint[])`, [m.id, mid, funcoes]);
    await cli.query("COMMIT");
    await registrar(a, d.ativo === false ? "tirou voluntário do ministério" : "atualizou voluntário do ministério", "pessoa nº " + pessoa, { ministerio: mid });
    return c.json({ ok: true, id: m.id });
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  } finally {
    cli.release();
  }
});

// Escala do mês: cultos, quem está em cada função e quantas vezes cada pessoa serve no mês
app.get("/admin/escala", podePessoas, async (c) => {
  const mes = mesOk(c.req.query("mes")) || (await pool.query(`SELECT to_char(${HOJE_DATA}, 'YYYY-MM') AS m`)).rows[0].m;
  const ini = mes + "-01";
  const [{ rows: eventos }, { rows: itens }, { rows: [h] }] = await Promise.all([
    pool.query(`SELECT id::text, to_char(data, 'YYYY-MM-DD') AS data, horario, titulo, observacoes FROM escala_eventos
      WHERE data >= $1::date AND data < ($1::date + interval '1 month') ORDER BY data, horario`, [ini]),
    pool.query(`SELECT i.id::text, i.evento_id::text, i.funcao_id::text, i.pessoa_id::text, p.nome, p.como_chamar, p.whatsapp, i.status,
        EXISTS (SELECT 1 FROM escala_indisponivel x WHERE x.pessoa_id = i.pessoa_id AND e.data BETWEEN x.de AND x.ate) AS indisponivel
      FROM escala_itens i JOIN escala_eventos e ON e.id = i.evento_id JOIN pessoas p ON p.id = i.pessoa_id
      WHERE e.data >= $1::date AND e.data < ($1::date + interval '1 month') ORDER BY i.id`, [ini]),
    pool.query(`SELECT to_char(${HOJE_DATA}, 'YYYY-MM-DD') AS hoje`),
  ]);
  return c.json({ ok: true, mes, hoje: h.hoje, eventos, itens });
});

app.post("/admin/escala/eventos", podePessoas, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const dia = data(d.data);
  if (!dia) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const valores = [dia, txt(d.horario, 20) || "19h", txt(d.titulo, 80) || "Culto de celebração", txt(d.observacoes, 300) || null];
  const id = soId(d.id);
  try {
    if (id) {
      const { rowCount } = await pool.query("UPDATE escala_eventos SET data=$2, horario=$3, titulo=$4, observacoes=$5 WHERE id=$1", [id, ...valores]);
      if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
      await registrar(a, "editou culto da escala", "culto nº " + id);
      return c.json({ ok: true, id });
    }
    const { rows: [e] } = await pool.query(
      "INSERT INTO escala_eventos (data, horario, titulo, observacoes, criado_por) VALUES ($1,$2,$3,$4,$5) RETURNING id::text", [...valores, a.email]);
    await registrar(a, "criou culto na escala", "culto nº " + e.id, { data: dia });
    return c.json({ ok: true, id: e.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "culto-repetido" }, 409);
    throw e;
  }
});

// Cria os cultos de domingo do mês (19h), sem repetir os que já existem
app.post("/admin/escala/domingos", podePessoas, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const mes = mesOk(d.mes);
  if (!mes) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rows } = await pool.query(
    `INSERT INTO escala_eventos (data, horario, titulo, criado_por)
     SELECT dia::date, '19h', 'Culto de celebração', $2 FROM generate_series($1::date, $1::date + interval '1 month' - interval '1 day', interval '1 day') dia
     WHERE extract(dow FROM dia) = 0
     ON CONFLICT (data, horario) DO NOTHING RETURNING id::text`, [mes + "-01", a.email]);
  if (rows.length) await registrar(a, "criou os domingos na escala", "mês " + mes, { cultos: rows.length });
  return c.json({ ok: true, criados: rows.length });
});

app.post("/admin/escala/eventos/:id/excluir", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [e] } = await pool.query("DELETE FROM escala_eventos WHERE id = $1 RETURNING to_char(data, 'YYYY-MM-DD') AS data", [id]);
  if (!e) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(quem(c), "excluiu culto da escala", "culto nº " + id, { data: e.data });
  return c.json({ ok: true });
});

// Escala alguém numa função. Precisa ser voluntário ativo do ministério; os conflitos voltam como avisos.
app.post("/admin/escala/eventos/:id/itens", podePessoas, async (c) => {
  const a = quem(c);
  const ev = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const funcao = soId(d.funcao_id), pessoa = soId(d.pessoa_id);
  if (!ev || !funcao || !pessoa) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rows: [ok] } = await pool.query(
    `SELECT e.data, f.vagas, mm.id AS membro, EXISTS (SELECT 1 FROM ministerio_membro_funcoes x WHERE x.membro_id = mm.id AND x.funcao_id = f.id) AS faz
     FROM escala_eventos e CROSS JOIN ministerio_funcoes f
     LEFT JOIN ministerio_membros mm ON mm.ministerio_id = f.ministerio_id AND mm.pessoa_id = $3 AND mm.ativo
     WHERE e.id = $1 AND f.id = $2`, [ev, funcao, pessoa]);
  if (!ok) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (!ok.membro) return c.json({ ok: false, erro: "nao-e-voluntario" }, 400);
  let item;
  try {
    ({ rows: [item] } = await pool.query(
      "INSERT INTO escala_itens (evento_id, funcao_id, pessoa_id, criado_por) VALUES ($1,$2,$3,$4) RETURNING id::text", [ev, funcao, pessoa, a.email]));
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "ja-escalado" }, 409);
    throw e;
  }
  const { rows: [av] } = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM escala_indisponivel WHERE pessoa_id = $2 AND $3::date BETWEEN de AND ate) AS indisponivel,
       (SELECT count(*)::int FROM escala_itens WHERE evento_id = $1 AND pessoa_id = $2) - 1 AS outras_funcoes,
       (SELECT count(DISTINCT i.evento_id)::int FROM escala_itens i JOIN escala_eventos e ON e.id = i.evento_id
          WHERE i.pessoa_id = $2 AND date_trunc('month', e.data) = date_trunc('month', $3::date)) AS vezes_no_mes,
       (SELECT count(*)::int FROM escala_itens WHERE evento_id = $1 AND funcao_id = $4) AS na_funcao`,
    [ev, pessoa, ok.data, funcao]);
  const avisos: string[] = [];
  if (av.indisponivel) avisos.push("indisponivel");
  if (av.outras_funcoes > 0) avisos.push("outra-funcao");
  if (!ok.faz) avisos.push("fora-da-funcao");
  if (av.vezes_no_mes >= 4) avisos.push("muitas-vezes");
  if (av.na_funcao > ok.vagas) avisos.push("acima-das-vagas");
  await registrar(a, "escalou voluntário", "pessoa nº " + pessoa, { culto: ev, funcao });
  return c.json({ ok: true, id: item.id, avisos, vezes_no_mes: av.vezes_no_mes });
});

// Muda a situação (pendente, confirmado, recusado) ou tira da escala
app.post("/admin/escala/itens/:id", podePessoas, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  if (d.remover === true) {
    const { rows: [r] } = await pool.query("DELETE FROM escala_itens WHERE id = $1 RETURNING pessoa_id::text, evento_id::text", [id]);
    if (!r) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    await registrar(a, "tirou da escala", "pessoa nº " + r.pessoa_id, { culto: r.evento_id });
    return c.json({ ok: true });
  }
  const st = umDe(d.status, STATUS_ESCALA);
  if (!st) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rows: [r] } = await pool.query(
    "UPDATE escala_itens SET status = $2, atualizado_em = now() WHERE id = $1 RETURNING pessoa_id::text, evento_id::text", [id, st]);
  if (!r) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(a, "marcou a escala como " + st, "pessoa nº " + r.pessoa_id, { culto: r.evento_id });
  return c.json({ ok: true });
});

app.post("/admin/escala/indisponivel", podePessoas, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const pessoa = soId(d.pessoa_id), de = data(d.de), ate = data(d.ate) || data(d.de);
  if (!pessoa || !de || !ate) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (ate < de) return c.json({ ok: false, erro: "datas-invertidas" }, 400);
  try {
    const { rows: [r] } = await pool.query(
      "INSERT INTO escala_indisponivel (pessoa_id, de, ate, criado_por) VALUES ($1,$2,$3,$4) RETURNING id::text", [pessoa, de, ate, a.email]);
    await registrar(a, "marcou indisponibilidade", "pessoa nº " + pessoa, { de, ate });
    return c.json({ ok: true, id: r.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  }
});

app.post("/admin/escala/indisponivel/:id/excluir", podePessoas, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [r] } = await pool.query("DELETE FROM escala_indisponivel WHERE id = $1 RETURNING pessoa_id::text", [id]);
  if (!r) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(quem(c), "tirou indisponibilidade", "pessoa nº " + r.pessoa_id);
  return c.json({ ok: true });
});

/* ---------- gestão: financeiro (Tesouraria e Super) ----------
   Valores em centavos. Nada é apagado: lançamento errado é cancelado com motivo.
   Mês fechado (fin_fechamentos) não aceita lançamento novo, edição, pagamento nem cancelamento; só o Super reabre.
   Lançamento sem "data" está em aberto (conta a pagar/receber, pelo vencimento). */
const podeFin = async (c: Context, next: () => Promise<void>) => {
  if (!quem(c).perm.financeiro) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  await next();
};
const FORMAS = ["dinheiro", "pix", "boleto", "cartao", "transferencia", "debito_automatico", "cheque", "outro"];
const TIPOS_LANC = ["entrada", "saida", "transferencia"];
const COMPROVANTE_TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const COMPROVANTE_MAX = 8 * 1024 * 1024;
// Centavos: inteiro positivo até R$ 1 bilhão
const centavos = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 1e11 ? n : null; };
const centavosOuZero = (v: unknown) => { const n = Number(v ?? 0); return Number.isInteger(n) && n >= 0 && n <= 1e11 ? n : null; };
const primeiroDia = (d: string) => d.slice(0, 7) + "-01";
// Saldo de cada conta até uma data (inclusive), contando só o que foi pago/recebido e não cancelado
const SQL_SALDOS = `SELECT c.id::text, c.nome, c.tipo, c.ativa, c.saldo_inicial::bigint AS saldo_inicial, to_char(c.saldo_inicial_em, 'YYYY-MM-DD') AS saldo_inicial_em,
    (c.saldo_inicial + COALESCE((SELECT sum(CASE WHEN l.tipo = 'entrada' THEN l.valor WHEN l.tipo = 'saida' THEN -l.valor
        WHEN l.conta_id = c.id THEN -l.valor ELSE l.valor END)
      FROM fin_lancamentos l WHERE (l.conta_id = c.id OR l.conta_destino_id = c.id) AND l.cancelado_em IS NULL
        AND l.data IS NOT NULL AND l.data >= c.saldo_inicial_em AND l.data <= $1::date), 0))::bigint AS saldo
  FROM fin_contas c ORDER BY c.ordem, c.nome`;
const numerico = <T extends Record<string, unknown>>(r: T, ...k: string[]) => { for (const x of k) if (r[x] != null) (r as Record<string, unknown>)[x] = Number(r[x]); return r; };
async function mesFechado(db: { query: typeof pool.query }, ...datas: (string | null | undefined)[]) {
  const meses = [...new Set(datas.filter(Boolean).map((d) => primeiroDia(d!)))];
  if (!meses.length) return false;
  const { rows } = await db.query("SELECT 1 FROM fin_fechamentos WHERE mes = ANY($1::date[]) LIMIT 1", [meses]);
  return rows.length > 0;
}
// Cria as contas fixas do mês que ainda não existem (não recria as canceladas)
async function gerarRecorrencias(mes: string, email: string) {
  const ini = mes + "-01";
  const { rows } = await pool.query(
    `INSERT INTO fin_lancamentos (tipo, conta_id, categoria_id, descricao, favorecido, valor, vencimento, forma, recorrencia_id, competencia, criado_por)
     SELECT r.tipo, r.conta_id, r.categoria_id, r.descricao, r.favorecido, r.valor,
       ($1::date + (LEAST(r.dia, extract(day FROM ($1::date + interval '1 month' - interval '1 day'))::int) - 1)),
       r.forma, r.id, $1::date, $2
     FROM fin_recorrencias r
     WHERE r.ativa AND r.inicio < ($1::date + interval '1 month') AND (r.fim IS NULL OR r.fim >= $1::date)
       AND NOT EXISTS (SELECT 1 FROM fin_fechamentos f WHERE f.mes = $1::date)
     ON CONFLICT (recorrencia_id, competencia) DO NOTHING RETURNING id`, [ini, email]);
  return rows.length;
}

// Tudo que as telas precisam para montar os formulários: contas (com saldo de hoje), categorias e contas fixas
app.get("/admin/fin/config", podeFin, async (c) => {
  const hoje = hojeBrasilia();
  const [{ rows: contas }, { rows: categorias }, { rows: recorrencias }] = await Promise.all([
    pool.query(SQL_SALDOS, [hoje]),
    pool.query("SELECT id::text, tipo, nome, grupo, ativa, ordem FROM fin_categorias ORDER BY tipo, ordem, nome"),
    pool.query(`SELECT r.id::text, r.tipo, r.descricao, r.categoria_id::text, r.conta_id::text, r.valor::bigint AS valor, r.dia, r.favorecido, r.forma,
        to_char(r.inicio, 'YYYY-MM-DD') AS inicio, to_char(r.fim, 'YYYY-MM-DD') AS fim, r.ativa FROM fin_recorrencias r ORDER BY r.ativa DESC, r.dia, r.descricao`),
  ]);
  return c.json({ ok: true, hoje, contas: contas.map((x) => numerico(x, "saldo", "saldo_inicial")), categorias, recorrencias: recorrencias.map((x) => numerico(x, "valor")) });
});

app.post("/admin/fin/contas", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const nome = txt(d.nome, 60), tipo = umDe(d.tipo, ["banco", "caixa"]);
  const saldo = Number(d.saldo_inicial ?? 0), em = data(d.saldo_inicial_em) || hojeBrasilia();
  if (nome.length < 2 || !tipo || !Number.isInteger(saldo) || Math.abs(saldo) > 1e11) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const id = soId(d.id);
  try {
    if (id) {
      const { rows: [atual] } = await pool.query("SELECT saldo_inicial::bigint AS s, to_char(saldo_inicial_em, 'YYYY-MM-DD') AS em FROM fin_contas WHERE id = $1", [id]);
      if (!atual) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
      // Mudar o saldo inicial muda todos os saldos: não pode se já houver mês fechado
      if ((Number(atual.s) !== saldo || atual.em !== em) && (await pool.query("SELECT 1 FROM fin_fechamentos LIMIT 1")).rows.length)
        return c.json({ ok: false, erro: "mes-fechado" }, 409);
      await pool.query("UPDATE fin_contas SET nome=$2, tipo=$3, saldo_inicial=$4, saldo_inicial_em=$5, ativa=$6 WHERE id=$1", [id, nome, tipo, saldo, em, d.ativa !== false]);
      await registrar(a, "editou conta do financeiro", "conta nº " + id, { saldo_inicial: saldo, em });
      return c.json({ ok: true, id });
    }
    const { rows: [n] } = await pool.query(
      "INSERT INTO fin_contas (nome, tipo, saldo_inicial, saldo_inicial_em, ordem) VALUES ($1,$2,$3,$4,(SELECT COALESCE(max(ordem),0)+1 FROM fin_contas)) RETURNING id::text",
      [nome, tipo, saldo, em]);
    await registrar(a, "criou conta do financeiro", "conta nº " + n.id, { saldo_inicial: saldo, em });
    return c.json({ ok: true, id: n.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "nome-repetido" }, 409);
    throw e;
  }
});

app.post("/admin/fin/categorias", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const nome = txt(d.nome, 60), tipo = umDe(d.tipo, ["entrada", "saida"]), grupo = txt(d.grupo, 40) || "Outras";
  if (nome.length < 2 || !tipo) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const id = soId(d.id);
  try {
    if (id) {
      const { rowCount } = await pool.query("UPDATE fin_categorias SET nome=$2, grupo=$3, ativa=$4 WHERE id=$1", [id, nome, grupo, d.ativa !== false]);
      if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
      await registrar(a, "editou categoria do financeiro", "categoria nº " + id);
      return c.json({ ok: true, id });
    }
    const { rows: [n] } = await pool.query(
      "INSERT INTO fin_categorias (tipo, nome, grupo, ordem) VALUES ($1,$2,$3,(SELECT COALESCE(max(ordem),0)+1 FROM fin_categorias WHERE tipo=$1)) RETURNING id::text", [tipo, nome, grupo]);
    await registrar(a, "criou categoria do financeiro", "categoria nº " + n.id);
    return c.json({ ok: true, id: n.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "nome-repetido" }, 409);
    throw e;
  }
});

app.post("/admin/fin/recorrencias", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const tipo = umDe(d.tipo, ["entrada", "saida"]), descricao = txt(d.descricao, 120), valor = centavos(d.valor);
  const dia = parseInt(String(d.dia ?? ""), 10), cat = soId(d.categoria_id), conta = soId(d.conta_id);
  if (!tipo || descricao.length < 2 || !valor || !(dia >= 1 && dia <= 31) || !cat || !conta) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rows: [ct] } = await pool.query("SELECT tipo FROM fin_categorias WHERE id = $1", [cat]);
  if (!ct || ct.tipo !== tipo) return c.json({ ok: false, erro: "categoria-errada" }, 400);
  const valores = [tipo, descricao, cat, conta, valor, dia, txt(d.favorecido, 120) || null, umDe(d.forma, FORMAS), data(d.inicio) || hojeBrasilia(), data(d.fim), d.ativa !== false];
  const id = soId(d.id);
  try {
    if (id) {
      const { rowCount } = await pool.query(
        "UPDATE fin_recorrencias SET tipo=$2, descricao=$3, categoria_id=$4, conta_id=$5, valor=$6, dia=$7, favorecido=$8, forma=$9, inicio=$10, fim=$11, ativa=$12 WHERE id=$1", [id, ...valores]);
      if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
      await registrar(a, "editou conta fixa", "conta fixa nº " + id, { valor });
      return c.json({ ok: true, id });
    }
    const { rows: [n] } = await pool.query(
      `INSERT INTO fin_recorrencias (tipo, descricao, categoria_id, conta_id, valor, dia, favorecido, forma, inicio, fim, ativa, criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id::text`, [...valores, a.email]);
    await registrar(a, "criou conta fixa", "conta fixa nº " + n.id, { valor });
    return c.json({ ok: true, id: n.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  }
});

app.post("/admin/fin/recorrencias/gerar", podeFin, async (c) => {
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const mes = mesOk(d.mes);
  if (!mes) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const criados = await gerarRecorrencias(mes, quem(c).email);
  if (criados) await registrar(quem(c), "gerou as contas fixas do mês", "mês " + mes, { criados });
  return c.json({ ok: true, criados });
});

// Painel: saldos de hoje, resultado do mês, contas vencidas e a vencer, e os últimos 12 meses
app.get("/admin/fin/painel", podeFin, async (c) => {
  const a = quem(c);
  const hoje = hojeBrasilia(), mes = hoje.slice(0, 7);
  // As contas fixas do mês atual e do próximo aparecem sozinhas
  const prox = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 1)).toISOString().slice(0, 7);
  await gerarRecorrencias(mes, a.email);
  await gerarRecorrencias(prox, a.email);
  const [{ rows: contas }, { rows: [res] }, { rows: abertos }, { rows: serie }] = await Promise.all([
    pool.query(SQL_SALDOS, [hoje]),
    pool.query(`SELECT COALESCE(sum(valor) FILTER (WHERE tipo='entrada'),0)::bigint AS entradas, COALESCE(sum(valor) FILTER (WHERE tipo='saida'),0)::bigint AS saidas
      FROM fin_lancamentos WHERE cancelado_em IS NULL AND data >= $1::date AND data < ($1::date + interval '1 month')`, [mes + "-01"]),
    pool.query(`SELECT l.id::text, l.tipo, l.descricao, l.favorecido, l.valor::bigint AS valor, to_char(l.vencimento, 'YYYY-MM-DD') AS vencimento, cat.nome AS categoria,
        (l.vencimento < $1::date) AS vencido
      FROM fin_lancamentos l LEFT JOIN fin_categorias cat ON cat.id = l.categoria_id
      WHERE l.data IS NULL AND l.cancelado_em IS NULL AND l.vencimento <= $1::date + 15 ORDER BY l.vencimento, l.id LIMIT 50`, [hoje]),
    pool.query(`SELECT to_char(m, 'YYYY-MM') AS mes,
        COALESCE((SELECT sum(valor) FROM fin_lancamentos WHERE tipo='entrada' AND cancelado_em IS NULL AND data >= m AND data < m + interval '1 month'),0)::bigint AS entradas,
        COALESCE((SELECT sum(valor) FROM fin_lancamentos WHERE tipo='saida' AND cancelado_em IS NULL AND data >= m AND data < m + interval '1 month'),0)::bigint AS saidas
      FROM generate_series(date_trunc('month', $1::date) - interval '11 months', date_trunc('month', $1::date), interval '1 month') m ORDER BY m`, [hoje]),
  ]);
  return c.json({ ok: true, hoje, mes, contas: contas.map((x) => numerico(x, "saldo", "saldo_inicial")), mes_entradas: Number(res.entradas), mes_saidas: Number(res.saidas),
    abertos: abertos.map((x) => numerico(x, "valor")), serie: serie.map((x) => numerico(x, "entradas", "saidas")) });
});

const SQL_LANC = `SELECT l.id::text, l.tipo, l.conta_id::text, co.nome AS conta, l.conta_destino_id::text, cd.nome AS conta_destino,
    l.categoria_id::text, cat.nome AS categoria, cat.grupo, l.descricao, l.favorecido, l.valor::bigint AS valor,
    to_char(l.vencimento, 'YYYY-MM-DD') AS vencimento, to_char(l.data, 'YYYY-MM-DD') AS data, l.forma, l.documento, l.observacoes,
    (l.comprovante_chave IS NOT NULL) AS tem_comprovante, l.culto_id::text, l.recorrencia_id::text, l.conciliado,
    to_char(l.cancelado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS cancelado_em, l.cancelado_motivo, l.criado_por, l.atualizado_por
  FROM fin_lancamentos l JOIN fin_contas co ON co.id = l.conta_id LEFT JOIN fin_contas cd ON cd.id = l.conta_destino_id
  LEFT JOIN fin_categorias cat ON cat.id = l.categoria_id`;

// Lançamentos do mês (pela data de pagamento ou, se em aberto, pelo vencimento), com filtros
app.get("/admin/fin/lancamentos", podeFin, async (c) => {
  const where: string[] = [], params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return "$" + params.length; };
  const mes = mesOk(c.req.query("mes"));
  if (mes) { const x = p(mes + "-01"); where.push(`COALESCE(l.data, l.vencimento) >= ${x}::date AND COALESCE(l.data, l.vencimento) < (${x}::date + interval '1 month')`); }
  const conta = soId(c.req.query("conta"));
  if (conta) { const x = p(conta); where.push(`(l.conta_id = ${x} OR l.conta_destino_id = ${x})`); }
  const cat = soId(c.req.query("categoria"));
  if (cat) where.push("l.categoria_id = " + p(cat));
  const tipo = umDe(c.req.query("tipo"), TIPOS_LANC);
  if (tipo) where.push("l.tipo = " + p(tipo));
  const sit = c.req.query("situacao") || "";
  if (sit === "cancelados") where.push("l.cancelado_em IS NOT NULL");
  else {
    where.push("l.cancelado_em IS NULL");
    if (sit === "pagos") where.push("l.data IS NOT NULL");
    if (sit === "abertos") where.push("l.data IS NULL");
    if (sit === "vencidos") where.push(`l.data IS NULL AND l.vencimento < ${p(hojeBrasilia())}::date`);
  }
  const termo = txt(c.req.query("q"), 60);
  if (termo) { const x = p("%" + termo.replace(/[%_\\]/g, "\\$&") + "%"); where.push(`(l.descricao ILIKE ${x} OR l.favorecido ILIKE ${x} OR l.documento ILIKE ${x})`); }
  const { rows } = await pool.query(SQL_LANC + (where.length ? " WHERE " + where.join(" AND ") : "") +
    " ORDER BY COALESCE(l.data, l.vencimento) DESC, l.id DESC LIMIT 1000", params);
  return c.json({ ok: true, hoje: hojeBrasilia(), linhas: rows.map((x) => numerico(x, "valor")) });
});

app.get("/admin/fin/lancamentos/:id", podeFin, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [l] } = await pool.query(SQL_LANC + " WHERE l.id = $1", [id]);
  if (!l) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  return c.json({ ok: true, lancamento: numerico(l, "valor") });
});

// Cria ou edita um lançamento (os da contagem do culto só mudam pela própria contagem)
app.post("/admin/fin/lancamentos", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const tipo = umDe(d.tipo, TIPOS_LANC), conta = soId(d.conta_id), valor = centavos(d.valor);
  const descricao = txt(d.descricao, 160), dataPg = data(d.data), venc = data(d.vencimento);
  const destino = tipo === "transferencia" ? soId(d.conta_destino_id) : null;
  const cat = tipo === "transferencia" ? null : soId(d.categoria_id);
  if (!tipo || !conta || !valor || descricao.length < 2 || (!dataPg && !venc)) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (tipo === "transferencia" && (!destino || destino === conta)) return c.json({ ok: false, erro: "transferencia-invalida" }, 400);
  if (tipo !== "transferencia" && !cat) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (dataPg && dataPg > hojeBrasilia()) return c.json({ ok: false, erro: "data-no-futuro" }, 400);
  if (cat) {
    const { rows: [ct] } = await pool.query("SELECT tipo FROM fin_categorias WHERE id = $1", [cat]);
    if (!ct || ct.tipo !== tipo) return c.json({ ok: false, erro: "categoria-errada" }, 400);
  }
  const id = soId(d.id);
  let antes: Record<string, unknown> | undefined;
  if (id) {
    ({ rows: [antes] } = await pool.query("SELECT to_char(data,'YYYY-MM-DD') AS data, culto_id, cancelado_em FROM fin_lancamentos WHERE id = $1", [id]));
    if (!antes) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    if (antes.culto_id) return c.json({ ok: false, erro: "lancamento-do-culto" }, 409);
    if (antes.cancelado_em) return c.json({ ok: false, erro: "cancelado" }, 409);
  }
  if (await mesFechado(pool, dataPg, antes?.data as string | null)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  const valores = [tipo, conta, destino, cat, descricao, txt(d.favorecido, 120) || null, valor, venc, dataPg, umDe(d.forma, FORMAS),
    txt(d.documento, 60) || null, txt(d.observacoes, 500) || null, d.conciliado === true];
  try {
    if (id) {
      await pool.query(
        `UPDATE fin_lancamentos SET tipo=$2, conta_id=$3, conta_destino_id=$4, categoria_id=$5, descricao=$6, favorecido=$7, valor=$8, vencimento=$9,
           data=$10, forma=$11, documento=$12, observacoes=$13, conciliado=$14, atualizado_por=$15, atualizado_em=now() WHERE id=$1`, [id, ...valores, a.email]);
      await registrar(a, "editou lançamento", "lançamento nº " + id, { tipo, valor, data: dataPg });
      return c.json({ ok: true, id });
    }
    const { rows: [n] } = await pool.query(
      `INSERT INTO fin_lancamentos (tipo, conta_id, conta_destino_id, categoria_id, descricao, favorecido, valor, vencimento, data, forma, documento, observacoes, conciliado, criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id::text`, [...valores, a.email]);
    await registrar(a, "lançou no financeiro", "lançamento nº " + n.id, { tipo, valor, data: dataPg, vencimento: venc });
    return c.json({ ok: true, id: n.id });
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  }
});

// Paga (ou recebe) uma conta em aberto: registra a data e, se mudou, a conta, o valor e a forma
app.post("/admin/fin/lancamentos/:id/pagar", podeFin, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const dataPg = data(d.data) || hojeBrasilia();
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  if (dataPg > hojeBrasilia()) return c.json({ ok: false, erro: "data-no-futuro" }, 400);
  const { rows: [l] } = await pool.query("SELECT data, cancelado_em FROM fin_lancamentos WHERE id = $1", [id]);
  if (!l) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (l.cancelado_em) return c.json({ ok: false, erro: "cancelado" }, 409);
  if (l.data) return c.json({ ok: false, erro: "ja-pago" }, 409);
  if (await mesFechado(pool, dataPg)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  const valor = d.valor == null ? null : centavos(d.valor);
  if (d.valor != null && !valor) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  await pool.query(
    `UPDATE fin_lancamentos SET data=$2, conta_id=COALESCE($3, conta_id), valor=COALESCE($4, valor), forma=COALESCE($5, forma),
       atualizado_por=$6, atualizado_em=now() WHERE id=$1`, [id, dataPg, soId(d.conta_id), valor, umDe(d.forma, FORMAS), a.email]);
  await registrar(a, "pagou/recebeu conta", "lançamento nº " + id, { data: dataPg, valor: valor || undefined });
  return c.json({ ok: true });
});

app.post("/admin/fin/lancamentos/:id/cancelar", podeFin, async (c) => {
  const a = quem(c);
  const id = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const motivo = txt(d.motivo, 200);
  if (!id || motivo.length < 3) return c.json({ ok: false, erro: "falta-motivo" }, 400);
  const { rows: [l] } = await pool.query("SELECT to_char(data,'YYYY-MM-DD') AS data, culto_id, cancelado_em, valor::bigint AS valor FROM fin_lancamentos WHERE id = $1", [id]);
  if (!l) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (l.culto_id) return c.json({ ok: false, erro: "lancamento-do-culto" }, 409);
  if (l.cancelado_em) return c.json({ ok: true });
  if (await mesFechado(pool, l.data)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  await pool.query("UPDATE fin_lancamentos SET cancelado_em=now(), cancelado_motivo=$2, atualizado_por=$3, atualizado_em=now() WHERE id=$1", [id, motivo, a.email]);
  await registrar(a, "cancelou lançamento", "lançamento nº " + id, { valor: Number(l.valor), motivo });
  return c.json({ ok: true });
});

app.post("/admin/fin/lancamentos/:id/conciliar", podeFin, async (c) => {
  const id = soId(c.req.param("id"));
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [l] } = await pool.query("SELECT to_char(data,'YYYY-MM-DD') AS data FROM fin_lancamentos WHERE id = $1", [id]);
  if (!l) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (await mesFechado(pool, l.data)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  await pool.query("UPDATE fin_lancamentos SET conciliado=$2 WHERE id=$1", [id, d.conciliado === true]);
  return c.json({ ok: true });
});

// Comprovante: o corpo é o próprio arquivo (JPG, PNG, WebP ou PDF, até 8 MB), no armazenamento privado "financeiro"
app.post("/admin/fin/lancamentos/:id/comprovante", podeFin, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const tipo = (c.req.header("content-type") || "").split(";")[0].trim();
  const ext = COMPROVANTE_TIPOS[tipo];
  if (!ext) return c.json({ ok: false, erro: "formato-invalido" }, 400);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0 || bytes.length > COMPROVANTE_MAX) return c.json({ ok: false, erro: "tamanho-invalido" }, 400);
  const { rows: [l] } = await pool.query("SELECT comprovante_chave, to_char(data,'YYYY-MM-DD') AS data FROM fin_lancamentos WHERE id = $1", [id]);
  if (!l) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (await mesFechado(pool, l.data)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  const chave = `lancamentos/${id}/${randomBytes(8).toString("hex")}.${ext}`;
  await comprovantes.upload(chave, bytes, { contentType: tipo });
  await pool.query("UPDATE fin_lancamentos SET comprovante_chave=$2, comprovante_tipo=$3, atualizado_em=now() WHERE id=$1", [id, chave, tipo]);
  if (l.comprovante_chave) await comprovantes.delete(l.comprovante_chave).catch(() => {});
  await registrar(quem(c), "anexou comprovante", "lançamento nº " + id);
  return c.json({ ok: true });
});

app.get("/admin/fin/lancamentos/:id/comprovante", podeFin, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [l] } = await pool.query("SELECT comprovante_chave FROM fin_lancamentos WHERE id = $1", [id]);
  if (!l?.comprovante_chave) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  return c.json({ ok: true, url: await comprovantes.url(l.comprovante_chave, { expiresIn: 300 }) });
});

/* Contagem do culto: os totais viram lançamentos (dinheiro no caixa, Pix no banco) */
const PARTES_CULTO: [string, string, "caixa" | "banco"][] = [
  ["dizimos_dinheiro", "Dízimos", "caixa"], ["dizimos_pix", "Dízimos", "banco"],
  ["ofertas_dinheiro", "Ofertas", "caixa"], ["ofertas_pix", "Ofertas", "banco"],
  ["missoes_dinheiro", "Ofertas missionárias", "caixa"], ["missoes_pix", "Ofertas missionárias", "banco"],
];
app.get("/admin/fin/cultos", podeFin, async (c) => {
  const mes = mesOk(c.req.query("mes")) || hojeBrasilia().slice(0, 7);
  const { rows } = await pool.query(
    `SELECT id::text, to_char(data, 'YYYY-MM-DD') AS data, horario, titulo, ${PARTES_CULTO.map(([k]) => k + "::bigint AS " + k).join(", ")}, contado_por, observacoes, criado_por
     FROM fin_cultos WHERE data >= $1::date AND data < ($1::date + interval '1 month') ORDER BY data DESC, horario`, [mes + "-01"]);
  return c.json({ ok: true, mes, cultos: rows.map((x) => numerico(x, ...PARTES_CULTO.map(([k]) => k))) });
});

app.post("/admin/fin/cultos", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const dia = data(d.data);
  if (!dia) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (dia > hojeBrasilia()) return c.json({ ok: false, erro: "data-no-futuro" }, 400);
  const vals = PARTES_CULTO.map(([k]) => centavosOuZero(d[k]));
  if (vals.some((v) => v === null)) return c.json({ ok: false, erro: "valor-invalido" }, 400);
  if (!vals.some((v) => v! > 0)) return c.json({ ok: false, erro: "sem-valores" }, 400);
  const id = soId(d.id);
  const { rows: [antes] } = id ? await pool.query("SELECT to_char(data,'YYYY-MM-DD') AS data FROM fin_cultos WHERE id = $1", [id]) : { rows: [] as Record<string, string>[] };
  if (id && !antes) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (await mesFechado(pool, dia, antes?.data)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  // Categorias e contas que recebem os valores
  const { rows: cats } = await pool.query("SELECT id::text, nome FROM fin_categorias WHERE tipo = 'entrada' AND nome IN ('Dízimos', 'Ofertas', 'Ofertas missionárias')");
  const { rows: contas } = await pool.query("SELECT DISTINCT ON (tipo) id::text, tipo FROM fin_contas WHERE ativa ORDER BY tipo, ordem, id");
  const catDe = (n: string) => cats.find((x) => x.nome === n)?.id, contaDe = (t: string) => contas.find((x) => x.tipo === t)?.id;
  for (const [k, cat, conta] of PARTES_CULTO) if (Number(d[k] || 0) > 0 && (!catDe(cat) || !contaDe(conta))) return c.json({ ok: false, erro: "falta-configuracao", detalhe: cat + " / " + conta }, 400);
  const horario = txt(d.horario, 20) || "19h", titulo = txt(d.titulo, 80) || "Culto de celebração";
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    let cid = id;
    const comuns = [dia, horario, titulo, ...vals, txt(d.contado_por, 120) || null, txt(d.observacoes, 300) || null];
    if (id) {
      await cli.query(`UPDATE fin_cultos SET data=$2, horario=$3, titulo=$4, ${PARTES_CULTO.map(([k], i) => k + "=$" + (i + 5)).join(", ")},
        contado_por=$11, observacoes=$12, atualizado_em=now() WHERE id=$1`, [id, ...comuns]);
      await cli.query("DELETE FROM fin_lancamentos WHERE culto_id = $1", [id]);
    } else {
      ({ rows: [{ id: cid }] } = await cli.query(
        `INSERT INTO fin_cultos (data, horario, titulo, ${PARTES_CULTO.map(([k]) => k).join(", ")}, contado_por, observacoes, criado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id::text`, [...comuns, a.email]));
    }
    for (let i = 0; i < PARTES_CULTO.length; i++) {
      const [, cat, conta] = PARTES_CULTO[i];
      if (!vals[i]) continue;
      await cli.query(
        `INSERT INTO fin_lancamentos (tipo, conta_id, categoria_id, descricao, valor, data, forma, culto_id, criado_por)
         VALUES ('entrada', $1, $2, $3, $4, $5, $6, $7, $8)`,
        [contaDe(conta), catDe(cat), cat + " · " + titulo + " " + dia.slice(8, 10) + "/" + dia.slice(5, 7) + " " + horario, vals[i], dia, conta === "caixa" ? "dinheiro" : "pix", cid, a.email]);
    }
    await cli.query("COMMIT");
    const total = vals.reduce<number>((s, v) => s + (v || 0), 0);
    await registrar(a, id ? "corrigiu contagem do culto" : "lançou contagem do culto", "culto de " + dia + " " + horario, { total });
    return c.json({ ok: true, id: cid, total });
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "culto-repetido" }, 409);
    throw e;
  } finally {
    cli.release();
  }
});

app.post("/admin/fin/cultos/:id/excluir", podeFin, async (c) => {
  const id = soId(c.req.param("id"));
  if (!id) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows: [cu] } = await pool.query(`SELECT to_char(data,'YYYY-MM-DD') AS data, horario, (${PARTES_CULTO.map(([k]) => k).join(" + ")})::bigint AS total FROM fin_cultos WHERE id = $1`, [id]);
  if (!cu) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  if (await mesFechado(pool, cu.data)) return c.json({ ok: false, erro: "mes-fechado" }, 409);
  await pool.query("DELETE FROM fin_cultos WHERE id = $1", [id]);
  await registrar(quem(c), "excluiu contagem do culto", "culto de " + cu.data + " " + cu.horario, { total: Number(cu.total) });
  return c.json({ ok: true });
});

// Relatório do mês (prestação de contas): por categoria e grupo, comparado com o orçamento, e saldos das contas
app.get("/admin/fin/relatorio", podeFin, async (c) => {
  const mes = mesOk(c.req.query("mes")) || hojeBrasilia().slice(0, 7);
  const ini = mes + "-01";
  const fim = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10);
  const antes = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1, 0)).toISOString().slice(0, 10);
  const [{ rows: cats }, { rows: ini_ }, { rows: fim_ }, { rows: [ab] }, { rows: [cul] }, { rows: [fech] }] = await Promise.all([
    pool.query(`SELECT cat.id::text, cat.tipo, cat.nome, cat.grupo,
        COALESCE(sum(l.valor) FILTER (WHERE l.data >= $1::date AND l.data <= $2::date AND l.cancelado_em IS NULL), 0)::bigint AS realizado,
        COALESCE(o.valor_mensal, 0)::bigint AS orcado
      FROM fin_categorias cat LEFT JOIN fin_lancamentos l ON l.categoria_id = cat.id
      LEFT JOIN fin_orcamento o ON o.categoria_id = cat.id AND o.ano = $3
      GROUP BY cat.id, o.valor_mensal ORDER BY cat.tipo, cat.grupo, cat.ordem`, [ini, fim, +mes.slice(0, 4)]),
    pool.query(SQL_SALDOS, [antes]),
    pool.query(SQL_SALDOS, [fim]),
    pool.query(`SELECT COALESCE(sum(valor) FILTER (WHERE tipo='saida'),0)::bigint AS a_pagar, COALESCE(sum(valor) FILTER (WHERE tipo='entrada'),0)::bigint AS a_receber, count(*)::int AS n
      FROM fin_lancamentos WHERE data IS NULL AND cancelado_em IS NULL AND vencimento <= $1::date`, [fim]),
    pool.query(`SELECT count(*)::int AS cultos, COALESCE(sum(${PARTES_CULTO.map(([k]) => k).join(" + ")}),0)::bigint AS total,
        COALESCE(sum(dizimos_dinheiro + dizimos_pix),0)::bigint AS dizimos, COALESCE(sum(ofertas_dinheiro + ofertas_pix),0)::bigint AS ofertas,
        COALESCE(sum(missoes_dinheiro + missoes_pix),0)::bigint AS missoes
      FROM fin_cultos WHERE data >= $1::date AND data <= $2::date`, [ini, fim]),
    pool.query("SELECT saldos, observacoes, fechado_por, to_char(fechado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS fechado_em FROM fin_fechamentos WHERE mes = $1", [ini]),
  ]);
  const contas = fim_.map((x) => ({ id: x.id, nome: x.nome, tipo: x.tipo, inicial: Number(ini_.find((y) => y.id === x.id)?.saldo ?? 0), final: Number(x.saldo) }));
  return c.json({ ok: true, mes, inicio: ini, fim, categorias: cats.map((x) => numerico(x, "realizado", "orcado")), contas,
    abertos: { a_pagar: Number(ab.a_pagar), a_receber: Number(ab.a_receber), n: ab.n },
    cultos: numerico(cul, "total", "dizimos", "ofertas", "missoes"), fechamento: fech || null });
});

app.get("/admin/fin/orcamento", podeFin, async (c) => {
  const ano = parseInt(c.req.query("ano") || hojeBrasilia().slice(0, 4), 10);
  if (!(ano >= 2000 && ano <= 2100)) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rows } = await pool.query("SELECT categoria_id::text, valor_mensal::bigint AS valor_mensal FROM fin_orcamento WHERE ano = $1", [ano]);
  return c.json({ ok: true, ano, itens: rows.map((x) => numerico(x, "valor_mensal")) });
});

app.post("/admin/fin/orcamento", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const ano = parseInt(String(d.ano ?? ""), 10);
  if (!(ano >= 2000 && ano <= 2100) || !Array.isArray(d.itens)) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const itens = (d.itens as Record<string, unknown>[]).map((x) => ({ cat: soId(x.categoria_id), v: centavosOuZero(x.valor_mensal) }));
  if (itens.some((x) => !x.cat || x.v === null)) return c.json({ ok: false, erro: "valor-invalido" }, 400);
  const cli = await pool.connect();
  try {
    await cli.query("BEGIN");
    for (const x of itens) {
      if (x.v) await cli.query("INSERT INTO fin_orcamento (ano, categoria_id, valor_mensal) VALUES ($1,$2,$3) ON CONFLICT (ano, categoria_id) DO UPDATE SET valor_mensal=$3", [ano, x.cat, x.v]);
      else await cli.query("DELETE FROM fin_orcamento WHERE ano=$1 AND categoria_id=$2", [ano, x.cat]);
    }
    await cli.query("COMMIT");
  } catch (e) {
    await cli.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23503") return c.json({ ok: false, erro: "nao-encontrado" }, 404);
    throw e;
  } finally {
    cli.release();
  }
  await registrar(a, "salvou o orçamento", "ano " + ano, { categorias: itens.length });
  return c.json({ ok: true });
});

// Fechamento: só de mês que já terminou. Guarda o saldo do sistema e o do extrato informado por conta.
app.post("/admin/fin/fechamento", podeFin, async (c) => {
  const a = quem(c);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const mes = mesOk(d.mes);
  if (!mes) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  if (mes >= hojeBrasilia().slice(0, 7)) return c.json({ ok: false, erro: "mes-nao-terminou" }, 400);
  const fim = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10);
  const { rows: contas } = await pool.query(SQL_SALDOS, [fim]);
  const informados = (d.extratos && typeof d.extratos === "object" ? d.extratos : {}) as Record<string, unknown>;
  const saldos = contas.filter((x) => x.ativa).map((x) => {
    const inf = informados[x.id] == null || informados[x.id] === "" ? null : Number(informados[x.id]);
    return { conta_id: x.id, nome: x.nome, sistema: Number(x.saldo), extrato: Number.isInteger(inf) ? inf : null };
  });
  try {
    await pool.query("INSERT INTO fin_fechamentos (mes, saldos, observacoes, fechado_por) VALUES ($1, $2, $3, $4)",
      [mes + "-01", JSON.stringify(saldos), txt(d.observacoes, 500) || null, a.email]);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return c.json({ ok: false, erro: "ja-fechado" }, 409);
    throw e;
  }
  await registrar(a, "fechou o mês do financeiro", "mês " + mes, { diferencas: saldos.filter((s) => s.extrato != null && s.extrato !== s.sistema).length });
  return c.json({ ok: true, saldos });
});

app.post("/admin/fin/fechamento/reabrir", podeFin, async (c) => {
  const a = quem(c);
  if (!a.super) return c.json({ ok: false, erro: "so-super" }, 403);
  const d = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const mes = mesOk(d.mes);
  if (!mes) return c.json({ ok: false, erro: "faltam-dados" }, 400);
  const { rowCount } = await pool.query("DELETE FROM fin_fechamentos WHERE mes = $1", [mes + "-01"]);
  if (!rowCount) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(a, "reabriu o mês do financeiro", "mês " + mes);
  return c.json({ ok: true });
});

/* ---------- cadastros ---------- */
app.get("/admin/:tabela", async (c) => {
  const q = consulta(c.req.param("tabela") || "", quem(c), filtrosDe(c));
  if (!q) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  const pagina = Math.max(1, parseInt(c.req.query("pagina") || "1", 10) || 1);
  const onde = ondeSql(q);
  const [{ rows }, { rows: [conta] }] = await Promise.all([
    pool.query(`SELECT ${q.colunas} FROM ${q.from}${onde} ORDER BY criado_em DESC, id DESC LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`, q.params),
    pool.query(`SELECT count(*)::int AS total FROM ${q.from}${onde}`, q.params),
  ]);
  return c.json({ ok: true, linhas: rows, total: conta.total, pagina, paginas: Math.max(1, Math.ceil(conta.total / POR_PAGINA)), porPagina: POR_PAGINA });
});

// Um registro só (links diretos /equipe/pedidos/ID etc.), com as mesmas regras de acesso da lista
app.get("/admin/:tabela/:id", async (c) => {
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const q = consulta(c.req.param("tabela") || "", quem(c), { id });
  if (!q) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  const { rows } = await pool.query(`SELECT ${q.colunas} FROM ${q.from}${ondeSql(q)}`, q.params);
  return rows[0] ? c.json({ ok: true, linha: rows[0] }) : c.json({ ok: false, erro: "nao-encontrado" }, 404);
});

app.post("/admin/oracao/:id", async (c) => {
  const a = quem(c);
  if (!a.perm.mural) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const d = await c.req.json<{ aprovado?: boolean; visibilidade?: string }>().catch(() => ({}) as Record<string, unknown>);
  const vis = d.visibilidade === "Mural" || d.visibilidade === "Privado" ? d.visibilidade : null;
  const apr = typeof d.aprovado === "boolean" ? d.aprovado : null;
  // O editor só mexe em pedidos do mural. Tirar do mural guarda a data (estado "Retirado do mural").
  const { rows } = await pool.query(
    `UPDATE pedidos_oracao SET aprovado = COALESCE($2, aprovado), visibilidade = COALESCE($3, visibilidade),
       retirado_em = CASE WHEN $2 IS FALSE AND aprovado THEN now() WHEN $2 IS TRUE THEN NULL ELSE retirado_em END
     WHERE id = $1 AND ($4 OR visibilidade = 'Mural') RETURNING id, autor_publico, aprovado`,
    [id, apr, a.nivel === "editor" ? null : vis, a.nivel !== "editor"],
  );
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(a, rows[0].aprovado ? "aprovou pedido no mural" : "tirou pedido do mural", rows[0].autor_publico, { pedido: id });
  return c.json({ ok: true, linha: rows[0] });
});

// Excluir de vez (só Super Admin e Admin). Fica no histórico sem o conteúdo do registro.
const TABELA_SQL: Record<string, { tabela: string; nome: string; rotulo: string }> = {
  oracao: { tabela: "pedidos_oracao", nome: "COALESCE(autor_publico, 'Anônimo')", rotulo: "pedido de oração" },
  visitantes: { tabela: "visitantes", nome: "nome", rotulo: "visitante" },
  inscricoes: { tabela: "inscricoes", nome: "nome || ' · ' || evento", rotulo: "inscrição" },
};
app.post("/admin/:tabela/:id/excluir", async (c) => {
  const a = quem(c);
  const t = TABELA_SQL[c.req.param("tabela") || ""];
  if (!t || !(a.super || a.nivel === "admin") || !a.perm.tabelas.includes(c.req.param("tabela") || "")) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  const id = c.req.param("id") || "";
  if (!/^\d+$/.test(id)) return c.json({ ok: false, erro: "id-invalido" }, 400);
  const { rows } = await pool.query(`DELETE FROM ${t.tabela} WHERE id = $1 RETURNING ${t.nome} AS nome`, [id]);
  if (!rows[0]) return c.json({ ok: false, erro: "nao-encontrado" }, 404);
  await registrar(a, "excluiu " + t.rotulo, rows[0].nome, { id });
  return c.json({ ok: true });
});

app.post("/admin/exportar/:tabela", async (c) => {
  const a = quem(c);
  const nome = c.req.param("tabela") || "";
  const q = consulta(nome, a, filtrosDe(c));
  if (!q || !a.perm.exportar) return c.json({ ok: false, erro: "sem-permissao" }, 403);
  const { rows } = await pool.query(`SELECT ${q.colunas} FROM ${q.from}${ondeSql(q)} ORDER BY criado_em DESC, id DESC LIMIT 5000`, q.params);
  const chave = `exportacoes/${nome}/${new Date().toISOString().replace(/[:.]/g, "-")}.csv`;
  await files.upload(chave, csv(rows), { contentType: "text/csv; charset=utf-8" });
  await pool.query("INSERT INTO exportacoes (tabela, chave, linhas, feito_por) VALUES ($1,$2,$3,$4)", [nome, chave, rows.length, a.email]);
  await registrar(a, "exportou CSV", nome, { linhas: rows.length, filtros: filtrosDe(c) });
  const url = await files.url(chave, { expiresIn: 600 });
  return c.json({ ok: true, chave, linhas: rows.length, url });
});

export default app;
