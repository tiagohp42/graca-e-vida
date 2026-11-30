// Teste da escala de ministérios: permissões, funções, voluntários, cultos (e domingos do mês), escalar com avisos,
// confirmar/recusar/tirar, indisponível, e histórico sem nomes.
// Roda só numa branch de teste: node --env-file=.env.teste scripts/teste-escala.mjs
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
// Mês de teste bem no futuro, para não misturar com cultos de verdade
const MES = "2031-03";
const limpar = async () => {
  await db.query("DELETE FROM escala_eventos WHERE data >= '2031-03-01' AND data < '2031-04-01'");
  await db.query("DELETE FROM ministerio_funcoes WHERE nome LIKE '[TESTE]%'");
  await db.query("DELETE FROM pessoas WHERE nome LIKE '[TESTE]%'");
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
    ok((await api("/admin/ministerios")).status === 403 && (await api("/admin/escala")).status === 403 && (await post("/admin/escala/domingos", { mes: MES })).status === 403,
      `nível ${n} não vê nem monta a escala`);
  }
  await nivel("admin");

  let m = (await api("/admin/ministerios")).json;
  const min = (nome) => m.ministerios.find((x) => x.nome === nome);
  const fun = (mn, nome) => m.funcoes.find((f) => f.ministerio_id === min(mn).id && f.nome === nome);
  ok(["Louvor", "Comunicação", "Recepção", "Kids"].every((n) => min(n)) && fun("Louvor", "Voz")?.vagas === 3 && fun("Kids", "Auxiliar")?.vagas === 2, "os quatro ministérios e as funções de partida existem");
  const louvor = min("Louvor").id, recepcao = min("Recepção").id;
  const voz = fun("Louvor", "Voz").id, teclado = fun("Louvor", "Teclado").id, bateria = fun("Louvor", "Bateria").id, porta = fun("Recepção", "Porta e boas-vindas").id;

  const nf = await post(`/admin/ministerios/${louvor}/funcoes`, { nome: "[TESTE] Saxofone", vagas: 1 });
  ok(nf.status === 200, "cria uma função nova");
  ok((await post(`/admin/ministerios/${louvor}/funcoes`, { nome: "[TESTE] Saxofone" })).json?.erro === "funcao-repetida", "não repete função no mesmo ministério");
  ok((await post(`/admin/ministerios/${louvor}/funcoes`, { id: nf.json.id, nome: "[TESTE] Saxofone", vagas: 2, ativo: false })).status === 200, "edita vagas e desativa a função");

  const nova = async (nome, extra = {}) => (await post("/admin/pessoas", { nome, confirmar_duplicado: true, situacao: "membro", ...extra })).json.id;
  const ana = await nova("[TESTE] Ana Louvor", { whatsapp: "42999990011", como_chamar: "Ana" });
  const beto = await nova("[TESTE] Beto Bateria");
  const caio = await nova("[TESTE] Caio Fora");

  ok((await post(`/admin/ministerios/${louvor}/membros`, { pessoa_id: ana, funcoes: [voz, teclado, porta], lider: true })).status === 200, "põe voluntária no Louvor com funções");
  await post(`/admin/ministerios/${louvor}/membros`, { pessoa_id: beto, funcoes: [bateria] });
  await post(`/admin/ministerios/${recepcao}/membros`, { pessoa_id: ana, funcoes: [porta] });
  m = (await api("/admin/ministerios")).json;
  const anaL = m.membros.find((x) => x.ministerio_id === louvor && x.pessoa_id === ana);
  ok(anaL?.lider === true && anaL.funcoes.length === 2 && anaL.funcoes.includes(voz) && !anaL.funcoes.includes(porta), "guarda as funções (só as do próprio ministério) e o líder");

  // Cultos
  const dom = await post("/admin/escala/domingos", { mes: MES });
  ok(dom.json?.criados === 5, "cria os 5 domingos de março de 2031");
  ok((await post("/admin/escala/domingos", { mes: MES })).json?.criados === 0, "criar de novo não repete os domingos");
  const extra = await post("/admin/escala/eventos", { data: "2031-03-14", horario: "20h", titulo: "Culto de oração" });
  ok(extra.status === 200, "cria um culto avulso");
  ok((await post("/admin/escala/eventos", { data: "2031-03-14", horario: "20h" })).json?.erro === "culto-repetido", "não repete culto no mesmo dia e horário");
  let esc = (await api("/admin/escala?mes=" + MES)).json;
  ok(esc.eventos.length === 6 && esc.eventos[0].data === "2031-03-02" && esc.eventos[0].titulo === "Culto de celebração", "lista os cultos do mês em ordem");
  const c1 = esc.eventos[0].id, c2 = esc.eventos[1].id;

  // Escalar
  const e1 = await post(`/admin/escala/eventos/${c1}/itens`, { funcao_id: voz, pessoa_id: ana });
  ok(e1.status === 200 && e1.json.avisos.length === 0, "escala a voluntária sem avisos");
  ok((await post(`/admin/escala/eventos/${c1}/itens`, { funcao_id: voz, pessoa_id: ana })).json?.erro === "ja-escalado", "não escala duas vezes na mesma função");
  ok((await post(`/admin/escala/eventos/${c1}/itens`, { funcao_id: voz, pessoa_id: caio })).json?.erro === "nao-e-voluntario", "só escala quem é voluntário do ministério");
  const e2 = await post(`/admin/escala/eventos/${c1}/itens`, { funcao_id: teclado, pessoa_id: ana });
  ok(e2.json?.avisos?.includes("outra-funcao"), "avisa quando a pessoa já está em outra função no mesmo culto");
  const e3 = await post(`/admin/escala/eventos/${c1}/itens`, { funcao_id: bateria, pessoa_id: ana });
  ok(e3.json?.avisos?.includes("fora-da-funcao"), "avisa quando a pessoa não faz aquela função");
  await post(`/admin/escala/itens/${e3.json.id}`, { remover: true });

  ok((await post("/admin/escala/indisponivel", { pessoa_id: beto, de: "2031-03-09", ate: "2031-03-08" })).json?.erro === "datas-invertidas", "recusa datas invertidas");
  const ind = await post("/admin/escala/indisponivel", { pessoa_id: beto, de: "2031-03-08", ate: "2031-03-10" });
  ok(ind.status === 200, "marca indisponível");
  const e4 = await post(`/admin/escala/eventos/${c2}/itens`, { funcao_id: bateria, pessoa_id: beto });
  ok(e4.json?.avisos?.includes("indisponivel"), "avisa quando a pessoa está indisponível na data");
  for (const ev of esc.eventos.slice(2, 5)) await post(`/admin/escala/eventos/${ev.id}/itens`, { funcao_id: voz, pessoa_id: ana });
  const e5 = await post(`/admin/escala/eventos/${esc.eventos[5].id}/itens`, { funcao_id: voz, pessoa_id: ana });
  ok(e5.json?.avisos?.includes("muitas-vezes") && e5.json.vezes_no_mes >= 5, "avisa quando a pessoa já serve muitas vezes no mês");

  ok((await post(`/admin/escala/itens/${e1.json.id}`, { status: "confirmado" })).status === 200, "marca como confirmado");
  ok((await post(`/admin/escala/itens/${e1.json.id}`, { status: "talvez" })).json?.erro === "faltam-dados", "situação inválida é recusada");
  esc = (await api("/admin/escala?mes=" + MES)).json;
  const it1 = esc.itens.find((x) => x.id === e1.json.id), it4 = esc.itens.find((x) => x.id === e4.json.id);
  ok(it1?.status === "confirmado" && it1.nome === "[TESTE] Ana Louvor" && it1.whatsapp === "5542999990011", "a escala do mês traz a situação, o nome e o WhatsApp");
  ok(it4?.indisponivel === true && !it1.indisponivel, "a escala marca quem está indisponível na data");
  ok((await api("/admin/ministerios")).json.indisponivel.some((x) => x.id === ind.json.id && x.de === "2031-03-08" && x.ate === "2031-03-10"), "a lista da equipe mostra as indisponibilidades de hoje em diante");

  ok((await post(`/admin/ministerios/${louvor}/membros`, { pessoa_id: beto, funcoes: [bateria], ativo: false })).status === 200
    && (await post(`/admin/escala/eventos/${c1}/itens`, { funcao_id: bateria, pessoa_id: beto })).json?.erro === "nao-e-voluntario", "voluntário tirado da equipe não pode mais ser escalado");
  ok((await post(`/admin/escala/indisponivel/${ind.json.id}/excluir`, {})).status === 200, "tira a indisponibilidade");
  ok((await post(`/admin/escala/eventos/${extra.json.id}/excluir`, {})).status === 200 && (await api("/admin/escala?mes=" + MES)).json.eventos.length === 5, "exclui um culto (e a escala dele)");

  const { rows: hist } = await db.query("SELECT alvo, detalhes::text AS det FROM atividades WHERE email = $1 AND quando > now() - interval '5 minutes' AND (acao LIKE '%escala%' OR acao LIKE '%voluntário%' OR acao LIKE '%indisponib%' OR acao LIKE '%função%' OR acao LIKE '%culto%')", [email]);
  ok(hist.length >= 10 && hist.every((x) => !/TESTE|Ana|Beto/.test(x.alvo + (x.det || ""))), "histórico registra as ações sem nomes");
} finally {
  await limpar();
  if (antes) await nivel(antes.nivel);
  await db.end();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
