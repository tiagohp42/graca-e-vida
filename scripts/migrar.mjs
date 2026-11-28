// Roda um arquivo de migração no banco do arquivo de ambiente usado.
// Uso: node --env-file=.env.teste scripts/migrar.mjs backend/migracoes/0002_graca_diaria.sql
import { readFile } from "node:fs/promises";
import pg from "pg";

const arquivo = process.argv[2];
if (!arquivo) throw new Error("Informe o arquivo .sql");
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(await readFile(arquivo, "utf8"));
  console.log(`Aplicado em ${process.env.NEON_BRANCH}: ${arquivo}`);
} finally {
  await client.end();
}
