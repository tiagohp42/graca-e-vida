// Teste da Graça Diária (regras de publicação e permissões).
// Roda só numa branch de teste: node --env-file=.env.teste scripts/teste-graca-diaria.mjs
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
const nivel = (n) => db.query(
  "INSERT INTO equipe (email,user_id,nome,nivel) VALUES ($1,'ba474f2c-2c33-490a-b821-ac8c6b49d9dd','Admin Teste',$2) ON CONFLICT (email) DO UPDATE SET nivel=$2, bloqueado=false, logout_em=NULL",
  [email, n]);
await db.query("DELETE FROM devocionais WHERE titulo LIKE '[TESTE]%'");

// Dias úteis em volta de hoje (horário de Brasília)
const { rows: [d] } = await db.query(`
  WITH h AS (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje)
  SELECT to_char(hoje,'YYYY-MM-DD') hoje,
    to_char((SELECT max(x) FROM generate_series(hoje - 6, hoje, '1 day') x WHERE extract(isodow FROM x) <= 5),'YYYY-MM-DD') ultimo_util,
    to_char((SELECT min(x) FROM generate_series(hoje + 1, hoje + 7, '1 day') x WHERE extract(isodow FROM x) <= 5),'YYYY-MM-DD') proximo_util,
    to_char((SELECT min(x) FROM generate_series(hoje + 1, hoje + 7, '1 day') x WHERE extract(isodow FROM x) >= 6),'YYYY-MM-DD') sabado
  FROM h`);
const { rows: [ant] } = await db.query(`SELECT to_char(max(x),'YYYY-MM-DD') d FROM generate_series($1::date - 7, $1::date - 1, '1 day') x WHERE extract(isodow FROM x) <= 5`, [d.ultimo_util]);
const { rows: [ant2] } = await db.query(`SELECT to_char(max(x),'YYYY-MM-DD') d FROM generate_series($1::date - 7, $1::date - 1, '1 day') x WHERE extract(isodow FROM x) <= 5`, [ant.d]);
console.log("hoje", d.hoje, "| último dia útil", d.ultimo_util, "| próximo", d.proximo_util);

await nivel("conteudo");
const r = await fetch(AUTH + "/sign-in/email", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password: process.env.TEST_ADMIN_PASSWORD }) });
const cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
const token = (await fetch(AUTH + "/token", { headers: { Cookie: cookie, Origin: ORIGIN } }).then((x) => x.json())).token;
const api = (c, init = {}) => fetch(API + c, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } }).then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) }));
const salvar = (b) => api("/admin/devocionais", { method: "POST", body: JSON.stringify(b) });
const base = (titulo, data, situacao) => ({ titulo: "[TESTE] " + titulo, data, situacao, versiculo_ref: "Lamentações 3:22-23", versiculo: "As misericórdias do Senhor são a causa de não sermos consumidos, porque as suas misericórdias não têm fim; novas são cada manhã; grande é a tua fidelidade.", reflexao: "Texto de reflexão de teste.", oracao: "Senhor, obrigado.", pergunta: "Pelo que você é grato hoje?", desafio: "Agradeça a alguém hoje." });

ok((await api("/admin/oracao")).status === 403, "nível Conteúdo não vê pedidos de oração");
ok((await api("/admin/devocionais")).status === 200, "nível Conteúdo vê a Graça Diária");
const hojeOuUltimo = await salvar(base("de hoje (ou último dia útil)", d.ultimo_util, "agendado"));
ok(hojeOuUltimo.status === 200, "agenda o devocional do último dia útil");
ok((await salvar(base("de amanhã", d.proximo_util, "agendado"))).status === 200, "agenda o do próximo dia útil");
ok((await salvar(base("rascunho", ant.d, "rascunho"))).status === 200, "salva um rascunho num dia anterior");
ok((await salvar(base("mais antigo", ant2.d, "agendado"))).status === 200, "agenda um mais antigo");
ok((await salvar(base("sábado", d.sabado, "agendado"))).json?.erro === "fim-de-semana", "não aceita sábado/domingo");
ok((await salvar(base("repetido", d.proximo_util, "agendado"))).status === 409, "não aceita dois no mesmo dia");
ok((await salvar({ ...base("incompleto", d.proximo_util, "agendado"), versiculo: "" })).json?.erro === "faltam-dados", "exige versículo, título e reflexão");
ok((await salvar({ ...base("quiz pela metade", d.proximo_util, "agendado"), quiz_pergunta: "Quem?", quiz_opcao_a: "X" })).json?.erro === "quiz-incompleto", "quiz pela metade não é aceito");
const comQuiz = { leituras: "Salmo 23; João 10:1-18", quiz_pergunta: "Quem escreveu Lamentações?", quiz_opcao_a: "Davi", quiz_opcao_b: "Jeremias", quiz_opcao_c: "Moisés", quiz_correta: "b", quiz_explicacao: "A tradição atribui a Jeremias." };
ok((await salvar({ ...base("de hoje (ou último dia útil)", d.ultimo_util, "agendado"), id: hojeOuUltimo.json.id, ...comQuiz })).status === 200, "salva leituras e Graça Quiz");

const pub = (q = "") => fetch(`${API}/?acao=devocional${q}`).then((x) => x.json());
let p = await pub();
ok(p.devocional?.titulo === "[TESTE] de hoje (ou último dia útil)", `o site mostra o de ${d.ultimo_util}` + (d.hoje !== d.ultimo_util ? " (fim de semana: fica o de sexta)" : ""));
ok(!JSON.stringify(p).includes("de amanhã"), "o de amanhã não aparece antes da meia-noite");
ok(p.devocional?.quiz_correta === "b" && p.devocional?.leituras === comQuiz.leituras && p.devocional?.quiz_opcao_b === "Jeremias", "o site recebe as leituras e o quiz");
ok(!("situacao" in (p.devocional || {})) && !("criado_por" in (p.devocional || {})), "a rota pública não mostra quem escreveu nem a situação");
p = await pub("&data=" + d.proximo_util);
ok(p.devocional?.data === d.ultimo_util, "pedir o dia de amanhã pelo link não adianta: mostra o de hoje");
p = await pub("&data=" + ant.d);
ok(p.devocional?.data === ant2.d, "rascunho não aparece: o link daquele dia mostra o anterior publicado");
ok(p.recentes.every((x) => x.data <= d.hoje) && !p.recentes.some((x) => x.titulo.includes("rascunho")), "lista de dias anteriores só tem publicados");

await nivel("editor");
ok((await api("/admin/devocionais")).status === 403, "Editor de conteúdo (mural/eventos) não mexe na Graça Diária");
await nivel("conteudo");
ok((await api(`/admin/devocionais/${hojeOuUltimo.json.id}/excluir`, { method: "POST" })).status === 200, "Conteúdo exclui um devocional");
const hist = (await api("/admin/historico")).json.linhas;
ok(hist.some((x) => x.acao === "agendou Graça Diária") && hist.some((x) => x.acao === "excluiu Graça Diária"), "histórico registra agendar e excluir");

await db.query("DELETE FROM devocionais WHERE titulo LIKE '[TESTE]%'");
await nivel("super");
await db.end();
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
