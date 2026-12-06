import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  preview: {
    realtime: true,
  },
  auth: true,
  aiGateway: true,
  functions: {
    api: {
      name: "API do site",
      source: "./backend/api.ts",
      // Super admins da área /admin/: id da conta no Neon Auth (separados por vírgula). Fica no .env.local.
      // O resto da equipe entra por link de convite e fica na tabela "equipe".
      env: {
        SUPER_ADMIN_IDS: process.env.SUPER_ADMIN_IDS!,
        // O segredo do Realtime não é injetado nas Functions (e o prefixo NEON_ é reservado)
        REALTIME_SECRET: process.env.NEON_REALTIME_SECRET!,
        // Assina o cache de sessão do login pelo próprio domínio (proxy do Neon Better Auth)
        AUTH_COOKIE_SECRET: process.env.AUTH_COOKIE_SECRET!,
        // Preenchimento automático da Graça Diária: OpenRouter e NVIDIA (uma reveza com a outra e cobre se a outra cair).
        // Sem nenhuma chave, o botão avisa que não está configurado. Os *_MODEL são opcionais.
        ...Object.fromEntries(["OPENROUTER_API_KEY", "OPENROUTER_MODEL", "NVIDIA_API_KEY", "NVIDIA_MODEL", "IA_MAX_TOKENS",
          // Notificações do app (Web Push). A chave pública também fica no js/config.js; a privada só aqui.
          "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]
          .filter((k) => process.env[k]).map((k) => [k, process.env[k]!])),
        // Só nas branches de teste (Preview da Vercel); em produção fica vazio
        ...(process.env.ORIGENS_EXTRA ? { ORIGENS_EXTRA: process.env.ORIGENS_EXTRA } : {}),
      },
    },
  },
  buckets: {
    // "private" is the default; use "public_read" for anonymous reads
    assets: { access: "private" },
    // Artes dos eventos, mostradas no site
    eventos: { access: "public_read" },
    // Comprovantes do financeiro (notas, recibos): privado, só por link temporário pela API
    financeiro: { access: "private" },
  },
  // Notificação da Graça Diária: todo dia às 9h UTC (só envia se houver Graça Diária agendada no dia) = 6h de Brasília (sem horário de verão)
  triggers: {
    "graca-diaria-6h": { type: "schedule", function: "api", cron: "0 9 * * *", functionPath: "/push/graca-diaria" },
    // Lembretes da agenda: 12h, 18h, 21h e 22h UTC = 9h, 15h, 18h e 19h de Brasília
    // (domingo e sexta: 3 avisos no dia; 19h também avisa os eventos especiais de amanhã)
    "agenda-lembretes": { type: "schedule", function: "api", cron: "0 12,18,21,22 * * *", functionPath: "/push/agenda" },
    // Avisos agendados no painel: a cada meia hora, das 9h às 1h30 UTC = 6h às 22h30 de Brasília
    "avisos-agendados": { type: "schedule", function: "api", cron: "0,30 0,1,9-23 * * *", functionPath: "/push/avisos" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
