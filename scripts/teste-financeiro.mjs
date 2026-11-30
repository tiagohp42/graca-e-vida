// Teste do financeiro: permissões, contas e saldos, lançamentos, contas a pagar, transferência, cancelamento,
// comprovante, contagem do culto, contas fixas, orçamento, relatório, fechamento (trava o mês) e reabertura.
// Usa janeiro e fevereiro de 2025 (meses passados) e contas próprias "[TESTE]".
// Roda só numa branch de teste: node --env-file=.env.teste scripts/teste-financeiro.mjs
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
  await db.query("DELETE FROM fin_fechamentos WHERE mes IN ('2025-01-01', '2025-02-01')");
  await db.query("DELETE FROM fin_cultos WHERE titulo LIKE '[TESTE]%'");
  await db.query(`DELETE FROM fin_lancamentos WHERE descricao LIKE '[TESTE]%'
    OR conta_id IN (SELECT id FROM fin_contas WHERE nome LIKE '[TESTE]%') OR conta_destino_id IN (SELECT id FROM fin_contas WHERE nome LIKE '[TESTE]%')
    OR recorrencia_id IN (SELECT id FROM fin_recorrencias WHERE descricao LIKE '[TESTE]%')`);
  await db.query("DELETE FROM fin_recorrencias WHERE descricao LIKE '[TESTE]%'");
  await db.query("DELETE FROM fin_orcamento WHERE ano = 2025");
  await db.query("DELETE FROM fin_contas WHERE nome LIKE '[TESTE]%'");
  await db.query("DELETE FROM fin_categorias WHERE nome LIKE '[TESTE]%'");
};
await limpar();

const r = await fetch(AUTH + "/sign-in/email", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password: process.env.TEST_ADMIN_PASSWORD }) });
const cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
const token = (await fetch(AUTH + "/token", { headers: { Cookie: cookie, Origin: ORIGIN } }).then((x) => x.json())).token;
const api = (c, init = {}) => fetch(API + c, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) } })
  .then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) }));
const post = (c, b) => api(c, { method: "POST", body: JSON.stringify(b) });
const saldoDe = async (id) => (await api("/admin/fin/config")).json.contas.find((x) => x.id === id)?.saldo;

try {
  for (const n of ["admin", "editor", "lider", "midia", "conteudo"]) {
    await nivel(n);
    ok((await api("/admin/fin/painel")).status === 403 && (await post("/admin/fin/lancamentos", {})).status === 403, `nível ${n} não entra no financeiro`);
  }
  await nivel("tesouraria");
  ok((await api("/admin/eu")).json?.admin?.perm?.financeiro === true && (await api("/admin/pessoas")).status === 403, "Tesouraria entra no financeiro (e não em Pessoas)");
  const cfg = (await api("/admin/fin/config")).json;
  const cat = (tipo, nome) => cfg.categorias.find((x) => x.tipo === tipo && x.nome === nome)?.id;
  ok(cfg.contas.some((x) => x.tipo === "banco") && cfg.contas.some((x) => x.tipo === "caixa") && cat("entrada", "Dízimos") && cat("saida", "Aluguel"), "contas e categorias de partida existem");
  const aluguel = cat("saida", "Aluguel"), energia = cat("saida", "Energia elétrica"), doacoes = cat("entrada", "Doações");

  // Contas próprias do teste, com saldo inicial em 01/01/2025
  const banco = (await post("/admin/fin/contas", { nome: "[TESTE] Banco", tipo: "banco", saldo_inicial: 100000, saldo_inicial_em: "2025-01-01" })).json.id;
  const caixa = (await post("/admin/fin/contas", { nome: "[TESTE] Caixa", tipo: "caixa", saldo_inicial: 20000, saldo_inicial_em: "2025-01-01" })).json.id;
  ok(banco && caixa && (await saldoDe(banco)) === 100000, "cria contas com saldo inicial");
  ok((await post("/admin/fin/contas", { nome: "[TESTE] Banco", tipo: "banco" })).json?.erro === "nome-repetido", "não repete nome de conta");

  // Lançamentos
  const l1 = await post("/admin/fin/lancamentos", { tipo: "saida", conta_id: banco, categoria_id: aluguel, descricao: "[TESTE] Aluguel janeiro", favorecido: "Imobiliária X", valor: 80000, data: "2025-01-10", forma: "pix" });
  ok(l1.status === 200 && (await saldoDe(banco)) === 20000, "saída paga diminui o saldo do banco");
  await post("/admin/fin/lancamentos", { tipo: "entrada", conta_id: banco, categoria_id: doacoes, descricao: "[TESTE] Doação", valor: 15000, data: "2025-01-12", forma: "pix" });
  const tr = await post("/admin/fin/lancamentos", { tipo: "transferencia", conta_id: caixa, conta_destino_id: banco, descricao: "[TESTE] Depósito do caixa", valor: 5000, data: "2025-01-13" });
  ok(tr.status === 200 && (await saldoDe(banco)) === 40000 && (await saldoDe(caixa)) === 15000, "transferência tira de uma conta e põe na outra");
  const conta = await post("/admin/fin/lancamentos", { tipo: "saida", conta_id: banco, categoria_id: energia, descricao: "[TESTE] Luz janeiro", valor: 15000, vencimento: "2025-01-20" });
  ok(conta.status === 200 && (await saldoDe(banco)) === 40000, "conta a pagar (sem data) não mexe no saldo");
  const abertos = (await api("/admin/fin/lancamentos?situacao=vencidos&conta=" + banco)).json.linhas;
  ok(abertos.some((x) => x.id === conta.json.id), "conta vencida aparece em \"vencidos\"");
  ok((await post(`/admin/fin/lancamentos/${conta.json.id}/pagar`, { data: "2025-01-21", valor: 16340 })).status === 200 && (await saldoDe(banco)) === 23660, "pagar a conta com o valor ajustado");
  ok((await post(`/admin/fin/lancamentos/${conta.json.id}/pagar`, { data: "2025-01-22" })).json?.erro === "ja-pago", "não paga duas vezes");

  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const amanha = new Date(Date.parse(hoje + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
  const base = { tipo: "saida", conta_id: banco, categoria_id: aluguel, descricao: "[TESTE] X", valor: 100, data: "2025-01-15" };
  ok((await post("/admin/fin/lancamentos", { ...base, data: amanha })).json?.erro === "data-no-futuro", "pagamento não pode ter data no futuro");
  ok((await post("/admin/fin/lancamentos", { ...base, tipo: "entrada" })).json?.erro === "categoria-errada", "categoria de saída não serve para entrada");
  ok((await post("/admin/fin/lancamentos", { ...base, tipo: "transferencia", conta_destino_id: banco })).json?.erro === "transferencia-invalida", "transferência para a mesma conta é recusada");
  ok((await post("/admin/fin/lancamentos", { ...base, valor: 0 })).json?.erro === "faltam-dados" && (await post("/admin/fin/lancamentos", { ...base, valor: 10.5 })).json?.erro === "faltam-dados", "valor zero ou quebrado (não centavos) é recusado");
  ok((await post("/admin/fin/lancamentos", { ...base, data: null })).json?.erro === "faltam-dados", "precisa de data de pagamento ou de vencimento");

  const errado = (await post("/admin/fin/lancamentos", { ...base, descricao: "[TESTE] Lançado errado", valor: 999 })).json.id;
  ok((await post(`/admin/fin/lancamentos/${errado}/cancelar`, {})).json?.erro === "falta-motivo", "cancelar exige motivo");
  ok((await post(`/admin/fin/lancamentos/${errado}/cancelar`, { motivo: "Valor digitado errado" })).status === 200 && (await saldoDe(banco)) === 23660, "cancelar devolve o saldo (e nada é apagado)");
  ok((await api("/admin/fin/lancamentos?situacao=cancelados&conta=" + banco)).json.linhas.find((x) => x.id === errado)?.cancelado_motivo === "Valor digitado errado", "o cancelado aparece em \"cancelados\" com o motivo");
  ok((await post("/admin/fin/lancamentos", { ...base, id: errado, valor: 500 })).json?.erro === "cancelado", "lançamento cancelado não pode ser editado");

  // Comprovante (PNG de 1 pixel)
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (ch) => ch.charCodeAt(0));
  const up = await fetch(API + `/admin/fin/lancamentos/${l1.json.id}/comprovante`, { method: "POST", headers: { "Content-Type": "image/png", Authorization: `Bearer ${token}` }, body: png });
  ok(up.status === 200, "anexa comprovante");
  const link = (await api(`/admin/fin/lancamentos/${l1.json.id}/comprovante`)).json?.url;
  const baixado = link ? await fetch(link) : null;
  ok(baixado?.ok && (await baixado.arrayBuffer()).byteLength === png.length, "abre o comprovante por link temporário");
  ok((await fetch(API + `/admin/fin/lancamentos/${l1.json.id}/comprovante`, { method: "POST", headers: { "Content-Type": "text/plain", Authorization: `Bearer ${token}` }, body: "x" })).status === 400, "recusa arquivo que não é imagem nem PDF");

  // Contagem do culto
  const cu = await post("/admin/fin/cultos", { data: "2025-01-05", titulo: "[TESTE] Culto", dizimos_dinheiro: 50000, dizimos_pix: 30000, ofertas_dinheiro: 10000, missoes_pix: 5000, contado_por: "Ana e Beto" });
  ok(cu.status === 200 && cu.json.total === 95000, "lança a contagem do culto");
  const { rows: lc } = await db.query("SELECT l.valor::int AS v, l.forma, c.tipo AS conta, cat.nome AS cat FROM fin_lancamentos l JOIN fin_contas c ON c.id = l.conta_id JOIN fin_categorias cat ON cat.id = l.categoria_id WHERE l.culto_id = $1 ORDER BY l.id", [cu.json.id]);
  ok(lc.length === 4 && lc.find((x) => x.cat === "Dízimos" && x.conta === "caixa" && x.v === 50000 && x.forma === "dinheiro") && lc.find((x) => x.cat === "Ofertas missionárias" && x.conta === "banco" && x.forma === "pix"),
    "a contagem vira lançamentos: dinheiro no caixa, Pix no banco");
  const { rows: [lcu] } = await db.query("SELECT id FROM fin_lancamentos WHERE culto_id = $1 LIMIT 1", [cu.json.id]);
  ok((await post("/admin/fin/lancamentos", { ...base, id: String(lcu.id) })).json?.erro === "lancamento-do-culto", "lançamento da contagem só muda pela própria contagem");
  ok((await post("/admin/fin/cultos", { id: cu.json.id, data: "2025-01-05", titulo: "[TESTE] Culto", dizimos_dinheiro: 60000 })).json?.total === 60000
    && (await db.query("SELECT count(*)::int n FROM fin_lancamentos WHERE culto_id = $1", [cu.json.id])).rows[0].n === 1, "corrigir a contagem refaz os lançamentos");
  ok((await post("/admin/fin/cultos", { data: "2025-01-05", titulo: "[TESTE] Culto", ofertas_pix: 100 })).json?.erro === "culto-repetido", "não repete contagem do mesmo culto");
  ok((await post("/admin/fin/cultos", { data: "2025-01-12", titulo: "[TESTE] Culto" })).json?.erro === "sem-valores", "contagem sem nenhum valor é recusada");
  ok((await post("/admin/fin/cultos", { data: amanha, titulo: "[TESTE] Culto", ofertas_pix: 100 })).json?.erro === "data-no-futuro", "contagem não pode ser no futuro");

  // Contas fixas
  ok((await post("/admin/fin/recorrencias", { tipo: "entrada", descricao: "[TESTE] X", categoria_id: aluguel, conta_id: banco, valor: 100, dia: 5 })).json?.erro === "categoria-errada", "conta fixa com categoria do tipo errado é recusada");
  const rec = await post("/admin/fin/recorrencias", { tipo: "saida", descricao: "[TESTE] Aluguel fixo", categoria_id: aluguel, conta_id: banco, valor: 80000, dia: 31, inicio: "2025-01-01", fim: "2025-02-28" });
  ok(rec.status === 200, "cria conta fixa");
  ok((await post("/admin/fin/recorrencias/gerar", { mes: "2025-02" })).json?.criados >= 1, "gera as contas fixas do mês");
  const { rows: [gf] } = await db.query("SELECT to_char(vencimento,'YYYY-MM-DD') v, data FROM fin_lancamentos WHERE recorrencia_id = $1", [rec.json.id]);
  ok(gf?.v === "2025-02-28" && gf.data === null, "o dia 31 vira o último dia de fevereiro, e a conta fica em aberto");
  await post("/admin/fin/recorrencias/gerar", { mes: "2025-02" });
  ok((await db.query("SELECT count(*)::int n FROM fin_lancamentos WHERE recorrencia_id = $1", [rec.json.id])).rows[0].n === 1, "gerar de novo não duplica");

  // Orçamento e relatório
  ok((await post("/admin/fin/orcamento", { ano: 2025, itens: [{ categoria_id: aluguel, valor_mensal: 80000 }, { categoria_id: energia, valor_mensal: 15000 }] })).status === 200, "salva o orçamento do ano");
  const rel = (await api("/admin/fin/relatorio?mes=2025-01")).json;
  const ra = rel.categorias.find((x) => x.id === aluguel), re = rel.categorias.find((x) => x.id === energia);
  ok(ra.realizado === 80000 && ra.orcado === 80000 && re.realizado === 16340 && re.orcado === 15000, "relatório compara o realizado com o orçamento");
  const rb = rel.contas.find((x) => x.id === banco);
  ok(rb.inicial === 100000 && rb.final === 23660 && rel.cultos.cultos === 1 && rel.cultos.dizimos === 60000, "relatório traz saldo inicial e final de cada conta e o total dos cultos");

  // Fechamento
  const mesAtual = hoje.slice(0, 7);
  ok((await post("/admin/fin/fechamento", { mes: mesAtual })).json?.erro === "mes-nao-terminou", "não fecha o mês que ainda não terminou");
  const fe = await post("/admin/fin/fechamento", { mes: "2025-01", extratos: { [banco]: 23660, [caixa]: 15000 } });
  ok(fe.status === 200 && fe.json.saldos.find((x) => x.conta_id === banco)?.sistema === 23660, "fecha janeiro guardando o saldo do sistema e do extrato");
  ok((await post("/admin/fin/lancamentos", { ...base, descricao: "[TESTE] Depois do fechamento" })).json?.erro === "mes-fechado", "mês fechado não aceita lançamento novo");
  ok((await post(`/admin/fin/lancamentos/${l1.json.id}/cancelar`, { motivo: "teste" })).json?.erro === "mes-fechado", "mês fechado não aceita cancelar");
  ok((await post(`/admin/fin/lancamentos/${gf ? (await db.query("SELECT id FROM fin_lancamentos WHERE recorrencia_id = $1", [rec.json.id])).rows[0].id : 0}/pagar`, { data: "2025-01-31" })).json?.erro === "mes-fechado", "não paga com data dentro do mês fechado");
  ok((await post("/admin/fin/cultos", { data: "2025-01-19", titulo: "[TESTE] Culto", ofertas_pix: 100 })).json?.erro === "mes-fechado", "mês fechado não aceita contagem de culto");
  ok((await post("/admin/fin/contas", { id: banco, nome: "[TESTE] Banco", tipo: "banco", saldo_inicial: 1, saldo_inicial_em: "2025-01-01" })).json?.erro === "mes-fechado", "não muda saldo inicial depois de fechar um mês");
  ok((await post("/admin/fin/fechamento", { mes: "2025-01" })).json?.erro === "ja-fechado", "não fecha duas vezes");
  ok((await post("/admin/fin/fechamento/reabrir", { mes: "2025-01" })).json?.erro === "so-super", "Tesouraria não reabre mês fechado");
  await nivel("super");
  ok((await post("/admin/fin/fechamento/reabrir", { mes: "2025-01" })).status === 200 && (await post(`/admin/fin/lancamentos/${errado}/conciliar`, { conciliado: true })).status === 200, "Super reabre o mês e ele volta a aceitar mudanças");

  const painel = (await api("/admin/fin/painel")).json;
  ok(painel.ok && painel.serie.length === 12 && painel.contas.some((x) => x.id === banco), "painel traz saldos e os últimos 12 meses");
} finally {
  await limpar();
  if (antes) await nivel(antes.nivel);
  await db.end();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
