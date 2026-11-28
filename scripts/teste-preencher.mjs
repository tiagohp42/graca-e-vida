// Testa o preenchimento automático da Graça Diária na branch de teste: node --env-file=.env.teste scripts/teste-preencher.mjs "texto"
import pg from "pg";
if (process.env.NEON_BRANCH === "production") throw new Error("só no teste");
const AUTH = process.env.NEON_AUTH_BASE_URL, ORIGIN = "https://www.gracaevida.com";
const API = `https://${process.env.NEON_BRANCH_ID}-api${process.env.NEON_FUNCTION_HOST_SUFFIX}`;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
await db.query("UPDATE equipe SET nivel='conteudo' WHERE email=$1", [process.env.TEST_ADMIN_EMAIL.toLowerCase()]);
const r = await fetch(AUTH + "/sign-in/email", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email: process.env.TEST_ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD }) });
const cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
const token = (await fetch(AUTH + "/token", { headers: { Cookie: cookie, Origin: ORIGIN } }).then((x) => x.json())).token;
const texto = process.argv[2] || "Título: teste\nVersículo: Salmos 23:1\nO Senhor cuida de nós todos os dias, mesmo quando agente nao percebe.";
const t0 = Date.now();
const res = await fetch(API + "/admin/devocionais/preencher", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ texto }) });
console.log(res.status, ((Date.now() - t0) / 1000).toFixed(1) + "s", JSON.stringify(await res.json(), null, 1).slice(0, 6000));
await db.query("UPDATE equipe SET nivel='super' WHERE email=$1", [process.env.TEST_ADMIN_EMAIL.toLowerCase()]);
await db.end();
