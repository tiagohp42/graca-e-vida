// Teste da Jornada do visitante e das Células: permissões, etapas, contatos, encerrar, membros (uma célula por vez),
// relatório semanal com presença, e histórico sem nomes.
// Roda só numa branch de teste: node --env-file=.env.teste scripts/teste-jornada-celulas.mjs
import pg from "pg";

if (process.env.NEON_BRANCH === "production") throw new Error("Este teste cria dados: rode só numa branch de teste (.env.teste)");
const AUTH = process.env.NEON_AUTH_BASE_URL;
const API = `https://${process.env.NEON_BRANCH_ID}-api${process.env.NEON_FUNCTION_HOST_SUFFIX}`;
const ORIGIN = "https://www.gracaevida.com";
let falhas = 0;
const ok = (cond, msg) => { if (!cond) falhas++; console.log(cond ? "OK  " : "FALHOU", msg); };

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const email = process.env.TEST_ADMIN_EMAIL.toLowerCase();
const { rows: [antes] } = await db.query("SELECT nivel FROM equipe WHERE email = $1", [email]);
const nivel = (n) => db.query(
  "INSERT INTO equipe (email,user_id,nome,nivel) VALUES ($1,'ba474f2c-2c33-490a-b821-ac8c6b49d9dd','Admin Teste',$2) ON CONFLICT (email) DO UPDATE SET nivel=$2, bloqueado=false, logout_em=NULL",
  [email, n]);
const limpar = async () => {
  await db.query("DELETE FROM celulas WHERE nome LIKE '[TESTE]%'");
  await db.query("DELETE FROM pessoas WHERE nome LIKE '[TESTE]%'");
  await db.query("DELETE FROM familias WHERE nome LIKE '%[TESTE]%'");
  await db.query("DELETE FROM visitantes WHERE nome LIKE '[TESTE]%'");
};
await limpar();

const r = await fetch(AUTH + "/sign-in/email", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password: process.env.TEST_ADMIN_PASSWORD }) });
const cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
const token = (await fetch(AUTH + "/token", { headers: { Cookie: cookie, Origin: ORIGIN } }).then((x) => x.json())).token;
const api = (c, init = {}) => fetch(API + c, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } }).then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) }));
const post = (c, b) => api(c, { method: "POST", body: JSON.stringify(b) });

try {
  for (const n of ["editor", "lider", "tesouraria", "midia", "conteudo"]) {
    await nivel(n);
    ok((await api("/admin/jornada")).status === 403 && (await api("/admin/celulas")).status === 403 && (await post("/admin/celulas", { nome: "[TESTE] X" })).status === 403,
      `nível ${n} não vê jornada nem células`);
  }
  await nivel("admin");
  const { rows: [h] } = await db.query(`SELECT to_char(hoje,'YYYY-MM-DD') hoje, to_char(hoje - 7,'YYYY-MM-DD') semana, to_char(hoje + 1,'YYYY-MM-DD') amanha,
    to_char(hoje + 3,'YYYY-MM-DD') prox FROM (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date hoje) x`);

  const nova = async (nome, extra = {}) => (await post("/admin/pessoas", { nome, confirmar_duplicado: true, ...extra })).json.id;
  const lider = await nova("[TESTE] Líder Paulo", { situacao: "membro", whatsapp: "42999990001" });
  const ana = await nova("[TESTE] Ana Visitante", { whatsapp: "42999990002" });
  const bia = await nova("[TESTE] Bia Membro", { situacao: "membro" });

  // ----- Jornada -----
  ok((await post(`/admin/jornada/${ana}`, { etapa: "novo", responsavel_id: lider, proximo_passo: "Mandar mensagem de boas-vindas", proximo_em: h.amanha })).status === 200, "começa a acompanhar uma pessoa");
  ok((await post(`/admin/jornada/${ana}`, { responsavel_id: ana })).json?.erro === "responsavel-e-a-pessoa", "a pessoa não pode acompanhar a si mesma");
  let lista = (await api("/admin/jornada")).json;
  const linhaAna = lista.linhas.find((l) => l.id === ana);
  ok(linhaAna?.etapa === "novo" && linhaAna.responsavel === "[TESTE] Líder Paulo" && linhaAna.proximo_em === h.amanha && linhaAna.dias_parado === 0, "a lista mostra etapa, responsável, próximo passo e dias parado");
  ok((await post(`/admin/jornada/${ana}/contato`, { tipo: "whatsapp", resumo: "Respondeu, vem domingo", etapa: "contato_feito", proximo_passo: "Ver se veio ao culto", proximo_em: h.prox })).status === 200, "registra contato e avança a etapa");
  ok((await post(`/admin/jornada/${ana}/contato`, { tipo: "whatsapp", quando: h.amanha })).json?.erro === "data-no-futuro", "contato não pode ter data no futuro");
  ok((await post(`/admin/jornada/${ana}/contato`, { tipo: "telepatia" })).json?.erro === "faltam-dados", "tipo de contato inválido é recusado");
  let det = (await api(`/admin/jornada/${ana}`)).json;
  ok(det.jornada.etapa === "contato_feito" && det.jornada.proximo_em === h.prox && det.contatos.length === 1 && det.contatos[0].etapa_antes === "novo" && det.contatos[0].etapa_depois === "contato_feito", "o histórico guarda o contato com a etapa antes e depois");
  await post(`/admin/jornada/${ana}/contato`, { tipo: "culto", quando: h.semana });
  det = (await api(`/admin/jornada/${ana}`)).json;
  ok(det.jornada.etapa === "contato_feito" && det.jornada.proximo_em === h.prox && det.contatos[1].quando === h.semana, "contato sem etapa nem próximo passo mantém os dois (e aceita data passada)");
  await db.query("UPDATE jornada SET atualizado_em = now() - interval '20 days' WHERE pessoa_id = $1", [ana]);
  ok((await api("/admin/jornada")).json.linhas.find((l) => l.id === ana)?.dias_parado >= 19, "mostra há quantos dias a pessoa está parada");
  ok((await post(`/admin/jornada/${bia}/contato`, { tipo: "ligacao" })).status === 200 && (await api(`/admin/jornada/${bia}`)).json.jornada?.etapa === "novo", "registrar contato de quem não estava na jornada já começa o acompanhamento");

  // ----- Células -----
  const cel = await post("/admin/celulas", { nome: "[TESTE] Célula Centro", lider_id: lider, dia_semana: 4, horario: "20h", bairro: "Centro", publico: "mista" });
  ok(cel.status === 200, "cria célula");
  const cel2 = (await post("/admin/celulas", { nome: "[TESTE] Célula Jovem", publico: "jovens", dia_semana: 6 })).json.id;
  ok((await post("/admin/celulas", { nome: "[TESTE] X", lider_id: lider, colider_id: lider })).json?.erro === "lider-e-colider-iguais", "líder e colíder precisam ser pessoas diferentes");
  ok((await post("/admin/celulas", { nome: "[TESTE] X", lider_id: "999999999" })).json?.erro === "pessoa-nao-encontrada", "líder precisa estar em Pessoas");
  const c1 = cel.json.id;
  for (const p of [lider, ana, bia]) await post(`/admin/celulas/${c1}/membros`, { pessoa_id: p });
  let dc = (await api(`/admin/celulas/${c1}`)).json;
  ok(dc.membros.length === 3 && dc.celula.lider === "[TESTE] Líder Paulo", "põe membros na célula");
  ok((await api(`/admin/jornada/${ana}`)).json.jornada.etapa === "em_celula", "quem está na jornada e entra numa célula avança para \"Em célula\"");
  ok((await api(`/admin/pessoas/${ana}`)).json.celula?.id === c1 && (await api(`/admin/pessoas/${ana}`)).json.jornada?.etapa === "em_celula", "a ficha da pessoa mostra a célula e a etapa da jornada");
  ok((await post(`/admin/celulas/${c1}/membros`, { pessoa_id: ana })).json?.ja === true, "pôr de novo na mesma célula não duplica");
  // Entrou hoje e trocou hoje: o vínculo antigo some (engano); entrou antes e trocou: fica no histórico
  await db.query("UPDATE celula_membros SET desde = desde - 30 WHERE pessoa_id = $1", [bia]);
  const troca = await post(`/admin/celulas/${cel2}/membros`, { pessoa_id: bia });
  const { rows: hb } = await db.query("SELECT celula_id::text, ate IS NULL AS ativa FROM celula_membros WHERE pessoa_id = $1 ORDER BY id", [bia]);
  ok(troca.json?.trocou_de === c1 && hb.length === 2 && !hb[0].ativa && hb[1].ativa && hb[1].celula_id === cel2, "trocar de célula encerra a anterior e guarda o histórico");
  await post(`/admin/celulas/${cel2}/membros`, { pessoa_id: ana });
  const { rows: ha } = await db.query("SELECT count(*)::int n FROM celula_membros WHERE pessoa_id = $1", [ana]);
  ok(ha[0].n === 1, "trocar no mesmo dia em que entrou não deixa histórico falso");
  await post(`/admin/celulas/${cel2}/membros`, { pessoa_id: ana, acao: "sair" });
  await post(`/admin/celulas/${c1}/membros`, { pessoa_id: ana });

  // ----- Relatório semanal -----
  ok((await post(`/admin/celulas/${c1}/reuniao`, { data: h.amanha })).json?.erro === "data-no-futuro", "não lança reunião no futuro");
  const rr = await post(`/admin/celulas/${c1}/reuniao`, { data: h.semana, aconteceu: true, visitantes: 2, tema: "Família", presentes: [lider, ana, ana] });
  ok(rr.status === 200 && rr.json.presentes === 2, "lança a reunião com presença (sem repetir)");
  const rr2 = await post(`/admin/celulas/${c1}/reuniao`, { data: h.semana, aconteceu: true, visitantes: 3, presentes: [lider] });
  const rv = (await api(`/admin/celulas/${c1}/reuniao?data=${h.semana}`)).json;
  ok(rr2.json.id === rr.json.id && rv.reuniao.visitantes === 3 && rv.presentes.length === 1, "corrigir a mesma data atualiza em vez de duplicar");
  await post(`/admin/celulas/${c1}/reuniao`, { data: h.hoje, aconteceu: false, visitantes: 5, presentes: [lider], observacoes: "Chuva forte" });
  const rh = (await api(`/admin/celulas/${c1}/reuniao?data=${h.hoje}`)).json;
  ok(rh.reuniao.aconteceu === false && rh.reuniao.visitantes === 0 && rh.presentes.length === 0, "reunião que não aconteceu não guarda presença nem visitantes");
  const lc = (await api("/admin/celulas")).json.celulas.find((x) => x.id === c1);
  ok(lc.membros === 2 && lc.ultima === h.hoje && lc.reunioes_4s === 1 && lc.media_presentes === 1 && lc.media_visitantes === 3, "a lista de células mostra membros, última reunião e médias das 4 semanas");
  dc = (await api(`/admin/celulas/${c1}`)).json;
  ok(dc.reunioes.length === 2 && dc.reunioes[0].data === h.hoje, "a ficha da célula lista as reuniões, da mais nova para a mais antiga");

  // ----- Encerrar e visitante → pessoa -----
  ok((await post(`/admin/jornada/${ana}/encerrar`, { motivo: "integrado" })).status === 200, "encerra o acompanhamento");
  ok(!(await api("/admin/jornada")).json.linhas.some((l) => l.id === ana) && (await api("/admin/jornada?encerrados=1")).json.linhas.find((l) => l.id === ana)?.etapa === "integrado", "encerrado sai da lista e aparece nos encerrados");
  ok((await post(`/admin/jornada/${ana}/encerrar`, { motivo: "qualquer" })).json?.erro === "faltam-dados", "motivo inválido é recusado");
  ok((await post(`/admin/jornada/${ana}`, { etapa: "discipulado" })).status === 200 && (await api(`/admin/jornada/${ana}`)).json.jornada.encerrado_em === null, "dá para retomar o acompanhamento");
  const { rows: [v] } = await db.query("INSERT INTO visitantes (nome, whatsapp, consentimento) VALUES ('[TESTE] Visitante Rocha','42988880000',true) RETURNING id");
  const dv = await post(`/admin/pessoas/do-visitante/${v.id}`, {});
  ok((await api(`/admin/jornada/${dv.json.id}`)).json.jornada?.etapa === "novo", "\"Levar para Pessoas\" já põe o visitante na jornada, como Novo");

  const { rows: hist } = await db.query("SELECT alvo, detalhes::text AS det FROM atividades WHERE email = $1 AND quando > now() - interval '5 minutes' AND (alvo LIKE 'pessoa nº%' OR alvo LIKE 'célula nº%')", [email]);
  ok(hist.length >= 8 && hist.every((x) => !/TESTE|Respondeu|Chuva/.test(x.alvo + (x.det || ""))), "histórico registra as ações sem nomes nem resumos");
} finally {
  await db.query("DELETE FROM pessoas WHERE visitante_id IN (SELECT id FROM visitantes WHERE nome LIKE '[TESTE]%')");
  await limpar();
  if (antes) await nivel(antes.nivel);
  await db.end();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
