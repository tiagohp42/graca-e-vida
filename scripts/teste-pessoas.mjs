// Teste de Pessoas e famílias (gestão): permissões, cadastro, família, duplicados, aniversariantes, arquivar, visitante → pessoa.
// Roda só numa branch de teste: node --env-file=.env.teste scripts/teste-pessoas.mjs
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
  await db.query("DELETE FROM pessoas WHERE nome LIKE '[TESTE]%'");
  await db.query("DELETE FROM familias WHERE nome LIKE '[TESTE]%' OR nome LIKE 'Família [TESTE]%'");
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
    ok((await api("/admin/pessoas")).status === 403 && (await post("/admin/pessoas", { nome: "[TESTE] X" })).status === 403, `nível ${n} não vê nem cadastra pessoas`);
  }
  await nivel("admin");
  ok((await api("/admin/eu")).json?.admin?.perm?.pessoas === true, "Admin tem a permissão de Pessoas");

  // Datas em volta de hoje (Brasília) para os aniversariantes
  const { rows: [h] } = await db.query(`SELECT to_char(hoje - interval '30 years','YYYY-MM-DD') nasc, to_char(hoje + 2 - interval '10 years','YYYY-MM-DD') cas,
    to_char(hoje + 20 - interval '5 years','YYYY-MM-DD') longe, to_char(hoje + 1,'YYYY-MM-DD') amanha FROM (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date hoje) x`);

  const ana = await post("/admin/pessoas", { nome: "[TESTE] Ana Souza", nascimento: h.nasc, whatsapp: "(42) 99999-1111", email: "ANA@EXEMPLO.COM",
    estado_civil: "casado", data_casamento: h.cas, situacao: "membro", consentimento: true, nova_familia: { nome: "[TESTE] Família Souza", bairro: "Centro", endereco: "Rua A, 1" }, papel_familia: "responsavel" });
  ok(ana.status === 200 && ana.json.familia_id, "cadastra pessoa criando a família junto");
  const famId = ana.json.familia_id;
  const { rows: [a1] } = await db.query("SELECT whatsapp, email, consentimento_em IS NOT NULL AS c FROM pessoas WHERE id = $1", [ana.json.id]);
  ok(a1.whatsapp === "5542999991111" && a1.email === "ana@exemplo.com" && a1.c, "WhatsApp vira só números com 55, e-mail minúsculo e data do consentimento guardada");

  const filho = await post("/admin/pessoas", { nome: "[TESTE] Pedro Souza", nascimento: h.longe, familia_id: famId, papel_familia: "filho", situacao: "frequentador" });
  ok(filho.status === 200, "cadastra o filho na mesma família");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Ana Souza" })).status === 409, "avisa que parece repetido (mesmo nome)");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Ana Maria", whatsapp: "42999991111" })).json?.erro === "possivel-duplicado", "avisa que parece repetido (mesmo WhatsApp e primeiro nome)");
  const dup = await post("/admin/pessoas", { nome: "[TESTE] Ana Souza", confirmar_duplicado: true, situacao: "visitante" });
  ok(dup.status === 200, "cadastra mesmo assim quando confirmado");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Futuro", nascimento: h.amanha })).json?.erro === "data-no-futuro", "não aceita data no futuro");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Sem fam", nova_familia: { nome: "" } })).json?.erro === "familia-sem-nome", "nova família precisa de nome");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Fam inexistente", familia_id: "999999999" })).json?.erro === "familia-nao-encontrada", "família que não existe é recusada");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Solteiro", estado_civil: "solteiro", data_casamento: h.cas })).status === 200, "solteiro com data de casamento: a data é ignorada");
  ok((await post("/admin/pessoas", { nome: "[TESTE] Sit", situacao: "chefe" })).status === 200, "situação inválida vira visitante");

  const ficha = await api("/admin/pessoas/" + ana.json.id);
  ok(ficha.json?.pessoa?.idade === 30 && ficha.json?.familia?.bairro === "Centro" && ficha.json?.membros?.length === 1 && ficha.json.membros[0].papel_familia === "filho", "ficha traz idade, família e os outros da casa");

  const lista = await api("/admin/pessoas?q=" + encodeURIComponent("[TESTE] Família Souza"));
  ok(lista.json?.total === 2, "busca pelo nome da família acha os 2 da casa");
  ok((await api("/admin/pessoas?q=99999-1111")).json?.linhas?.some((l) => l.nome === "[TESTE] Ana Souza"), "busca pelo WhatsApp");
  ok((await api("/admin/pessoas?situacao=membro&q=[TESTE]")).json?.total === 1, "filtro por situação");

  const aniv = (await api("/admin/pessoas/aniversariantes?dias=7")).json?.linhas || [];
  ok(aniv.some((x) => x.nome === "[TESTE] Ana Souza" && x.tipo === "nascimento" && x.anos === 30), "aniversário de hoje aparece (30 anos)");
  ok(aniv.some((x) => x.nome === "[TESTE] Ana Souza" && x.tipo === "casamento" && x.anos === 10), "aniversário de casamento em 2 dias aparece (10 anos)");
  ok(!aniv.some((x) => x.nome === "[TESTE] Pedro Souza"), "aniversário daqui a 20 dias não aparece na semana");

  const ed = await post("/admin/pessoas", { id: ana.json.id, nome: "[TESTE] Ana Souza", situacao: "membro", consentimento: false, familia_id: famId, papel_familia: "responsavel" });
  const { rows: [a2] } = await db.query("SELECT consentimento, consentimento_em FROM pessoas WHERE id = $1", [ana.json.id]);
  ok(ed.status === 200 && a2.consentimento === false && a2.consentimento_em === null, "edição: tirar o consentimento apaga a data");

  ok((await post(`/admin/pessoas/${filho.json.id}/arquivar`, { arquivar: true })).status === 200, "arquiva");
  ok((await api("/admin/pessoas?q=Pedro Souza")).json?.total === 0 && (await api("/admin/pessoas?arquivados=1&q=Pedro Souza")).json?.total === 1, "arquivado sai da lista e aparece em Ver arquivados");
  const { rows: [ex] } = await db.query("SELECT count(*)::int n FROM pessoas WHERE id = $1", [filho.json.id]);
  ok(ex.n === 1, "arquivar não apaga");

  const { rows: [v] } = await db.query(
    "INSERT INTO visitantes (nome, whatsapp, bairro, origem, consentimento) VALUES ('[TESTE] Visitante Lima','42988887777','Jardim Alegre','Instagram',true) RETURNING id");
  const dv = await post(`/admin/pessoas/do-visitante/${v.id}`, {});
  ok(dv.status === 200 && dv.json.existia === false, "leva o visitante para Pessoas");
  const dv2 = await post(`/admin/pessoas/do-visitante/${v.id}`, {});
  ok(dv2.json?.existia === true && dv2.json.id === dv.json.id, "levar de novo não duplica");
  const fv = (await api("/admin/pessoas/" + dv.json.id)).json;
  ok(fv.pessoa.situacao === "visitante" && fv.pessoa.whatsapp === "5542988887777" && fv.pessoa.consentimento === true && fv.familia?.bairro === "Jardim Alegre" && fv.pessoa.visitante_id === String(v.id), "copia nome, WhatsApp, consentimento e bairro (numa família nova)");
  const { rows: [vv] } = await db.query("SELECT status FROM visitantes WHERE id = $1", [v.id]);
  ok(vv.status === "Novo", "a ficha do visitante não muda");
  await db.query("DELETE FROM familias WHERE nome = 'Família Lima' AND id = $1", [fv.familia.id]);

  const fam = await post("/admin/familias", { id: famId, nome: "[TESTE] Família Souza", bairro: "Alto das Oliveiras" });
  ok(fam.status === 200 && (await api("/admin/familias")).json.familias.some((f) => f.id === famId && f.bairro === "Alto das Oliveiras"), "edita a família");
  const { rows: hist } = await db.query("SELECT acao, alvo FROM atividades WHERE email = $1 AND quando > now() - interval '5 minutes' AND alvo LIKE 'pessoa nº%'", [email]);
  ok(hist.length >= 5 && hist.every((x) => !/TESTE/.test(x.alvo)), "histórico registra as ações sem guardar o nome");
} finally {
  await db.query("DELETE FROM pessoas WHERE visitante_id IN (SELECT id FROM visitantes WHERE nome LIKE '[TESTE]%')");
  await db.query("DELETE FROM familias f WHERE nome = 'Família Lima' AND NOT EXISTS (SELECT 1 FROM pessoas p WHERE p.familia_id = f.id)");
  await limpar();
  if (antes) await nivel(antes.nivel);
  await db.end();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
