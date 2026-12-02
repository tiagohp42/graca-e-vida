// Teste da escala pública (/?acao=escala): mostra só nome curto e função, esconde quem recusou e qualquer contato.
// Roda só numa branch de teste: node --env-file=.env.teste scripts/teste-escala-publica.mjs
import pg from "pg";

if (process.env.NEON_BRANCH === "production") throw new Error("Este teste cria dados: rode só numa branch de teste (.env.teste)");
const API = `https://${process.env.NEON_BRANCH_ID}-api${process.env.NEON_FUNCTION_HOST_SUFFIX}`;
let falhas = 0;
const ok = (cond, msg) => { if (!cond) falhas++; console.log(cond ? "OK  " : "FALHOU", msg); };
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const limpar = async () => {
  await db.query("DELETE FROM escala_eventos WHERE data >= '2031-05-01' AND data < '2031-06-01'");
  await db.query("DELETE FROM pessoas WHERE nome LIKE '[TESTE]%'");
};
await limpar();
try {
  const { rows: [f] } = await db.query("SELECT f.id FROM ministerio_funcoes f JOIN ministerios m ON m.id = f.ministerio_id WHERE m.nome = 'Louvor' AND f.nome = 'Voz'");
  const pes = async (nome, apelido) => (await db.query("INSERT INTO pessoas (nome, como_chamar, whatsapp, email, situacao, criado_por) VALUES ($1,$2,'5542999990000','x@exemplo.com','membro','teste') RETURNING id", [nome, apelido])).rows[0].id;
  const ana = await pes("[TESTE] Ana Souza", "Aninha"), bia = await pes("[TESTE] Bia", null), caio = await pes("[TESTE] Caio", null);
  const { rows: [e] } = await db.query("INSERT INTO escala_eventos (data, horario, titulo, criado_por) VALUES ('2031-05-04','19h','Culto de celebração','teste') RETURNING id");
  await db.query("INSERT INTO escala_itens (evento_id, funcao_id, pessoa_id, status, criado_por) VALUES ($1,$2,$3,'confirmado','t'),($1,$2,$4,'pendente','t'),($1,$2,$5,'recusado','t')", [e.id, f.id, ana, bia, caio]);
  const j = await fetch(API + "/?acao=escala&mes=2031-05").then((r) => r.json());
  ok(j.ok && j.mes === "2031-05" && j.eventos.length === 1 && j.eventos[0].titulo === "Culto de celebração", "lista os cultos do mês sem login");
  const nomes = j.itens.map((i) => i.nome);
  ok(nomes.includes("Aninha") && nomes.includes("[TESTE] Bia") && !nomes.some((n) => /Caio/.test(n)), "mostra o apelido (ou o nome) e esconde quem recusou");
  ok(j.itens.find((i) => i.nome === "Aninha")?.confirmado === true && j.itens[0].ministerio === "Louvor" && j.itens[0].funcao === "Voz", "traz ministério, função e se confirmou");
  const texto = JSON.stringify(j);
  ok(!/5542|exemplo\.com|pessoa_id|status|criado_por/.test(texto), "não expõe telefone, e-mail, ids de pessoa nem quem lançou");
  ok((await fetch(API + "/?acao=escala&mes=abc").then((r) => r.json())).ok === true, "mês inválido cai no mês atual");
} finally {
  await limpar();
  await db.end();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
