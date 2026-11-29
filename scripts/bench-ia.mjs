// Compara modelos de IA com o prompt real da Graça Diária: node --env-file=.env.teste scripts/bench-ia.mjs nvidia modelo1 modelo2...
import { readFileSync } from "node:fs";
const fonte = readFileSync("backend/api.ts", "utf8");
const prompt = eval("`" + fonte.match(/const PROMPT_PREENCHER = `([\s\S]*?)`;/)[1] + "`");
const [prov, ...modelos] = process.argv.slice(2);
const cfg = prov === "nvidia"
  ? { url: "https://integrate.api.nvidia.com/v1/chat/completions", chave: process.env.NVIDIA_API_KEY, json: false }
  : { url: "https://openrouter.ai/api/v1/chat/completions", chave: process.env.OPENROUTER_API_KEY, json: true };
const texto = `Titulo: Ele cuida de você
Versiculo base: 1 Pedro 5:7

Muitas vezes agente carrega preocupação que nao era pra gente carregar, a conta pra pagar, o filho que ta longe de Deus, a saude que nao ta boa, e ai agente fica achando que tem que resolver tudo sozinho porque se nao for agente quem vai resolver.

Mas a palavra é clara, lança sobre Ele toda a sua ansiedade. Não é uma parte é toda. Deus nao ta distante nem cansado de te ouvir, ele tem cuidado de voce e isso é uma promessa.

Hoje antes de começar o dia entregue pra Ele o que ta tirando sua paz.`;
await Promise.all(modelos.map(async (m) => {
  const t0 = Date.now();
  try {
    const r = await fetch(cfg.url, { method: "POST", signal: AbortSignal.timeout(150000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.chave },
      body: JSON.stringify({ model: m, max_tokens: Number(process.env.MAXT || 3000), temperature: 0.4, messages: [{ role: "system", content: prompt }, { role: "user", content: "Texto do Felipe:\n\n<texto>\n" + texto + "\n</texto>" }], ...(cfg.json && !process.env.SEMJSON ? { response_format: { type: "json_object" } } : {}) }) });
    const j = await r.json();
    const c = j.choices?.[0]?.message?.content || "";
    let ok = false; try { const o = JSON.parse(c.slice(c.indexOf("{"), c.lastIndexOf("}") + 1)); ok = !!(o.titulo && o.reflexao); } catch {}
    console.log(`${m}: ${r.status} ${((Date.now() - t0) / 1000).toFixed(1)}s json=${ok} tokens=${j.usage?.completion_tokens}`);
    if (ok) console.log("   " + c.replace(/\s+/g, " ").slice(0, 260));
  } catch (e) { console.log(`${m}: erro ${((Date.now() - t0) / 1000).toFixed(1)}s ${String(e).slice(0, 80)}`); }
}));
