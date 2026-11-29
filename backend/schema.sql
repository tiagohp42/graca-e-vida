-- Comunidade Graça e Vida · tabelas do banco (Neon / Lakebase Postgres)
-- Aplicar com: npm run db:migrate  (pode rodar mais de uma vez)

CREATE TABLE IF NOT EXISTS visitantes (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  nome           text NOT NULL,
  whatsapp       text NOT NULL,
  email          text,
  nascimento     date,
  bairro         text,
  origem         text,
  quer_visita    boolean NOT NULL DEFAULT false,
  quer_celula    boolean NOT NULL DEFAULT false,
  quer_batismo   boolean NOT NULL DEFAULT false,
  quer_jesus     boolean NOT NULL DEFAULT false,
  quer_oracao    boolean NOT NULL DEFAULT false,
  endereco       text,
  melhor_horario text,
  pedido         text,
  mensagem       text,
  consentimento  boolean NOT NULL,
  status         text NOT NULL DEFAULT 'Novo'
);

CREATE TABLE IF NOT EXISTS inscricoes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  evento        text NOT NULL,
  nome          text NOT NULL,
  whatsapp      text NOT NULL,
  email         text,
  pessoas       int NOT NULL DEFAULT 1 CHECK (pessoas BETWEEN 1 AND 10),
  obs           text,
  consentimento boolean NOT NULL,
  confirmado    boolean NOT NULL DEFAULT false
);

-- "autor_publico" é só o primeiro nome (ou "Anônimo"): é o que o mural mostra.
-- O nome completo fica em "nome" e nunca sai na consulta pública.
CREATE TABLE IF NOT EXISTS pedidos_oracao (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  nome          text,
  anonimo       boolean NOT NULL DEFAULT false,
  autor_publico text NOT NULL,
  pedido        text NOT NULL,
  visibilidade  text NOT NULL CHECK (visibilidade IN ('Mural', 'Privado')),
  aprovado      boolean NOT NULL DEFAULT false,
  oracoes       int NOT NULL DEFAULT 0,
  origem        text NOT NULL DEFAULT 'oracao'
);

CREATE INDEX IF NOT EXISTS pedidos_oracao_mural_idx
  ON pedidos_oracao (criado_em DESC) WHERE visibilidade = 'Mural' AND aprovado;

-- Exportações em CSV guardadas no bucket "assets" (Object Storage)
CREATE TABLE IF NOT EXISTS exportacoes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  tabela     text NOT NULL,
  chave      text NOT NULL,
  linhas     int NOT NULL,
  feito_por  text NOT NULL
);

-- Equipe com acesso à área /admin/. Os super admins ficam em SUPER_ADMIN_EMAILS (variável da Function).
CREATE TABLE IF NOT EXISTS equipe (
  email         text PRIMARY KEY,
  user_id       text NOT NULL,
  nome          text,
  adicionado_em timestamptz NOT NULL DEFAULT now(),
  convite_id    bigint
);

-- Links de cadastro da equipe: guardamos só o hash do token. Valem 7 dias e uma vez só.
CREATE TABLE IF NOT EXISTS convites (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash  text NOT NULL UNIQUE,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  criado_por  text NOT NULL,
  expira_em   timestamptz NOT NULL,
  usado_em    timestamptz,
  usado_por   text,
  revogado    boolean NOT NULL DEFAULT false
);

-- Níveis de acesso da equipe (o dono, em SUPER_ADMIN_IDS, fica fora desta tabela)
ALTER TABLE equipe ADD COLUMN IF NOT EXISTS nivel text NOT NULL DEFAULT 'admin';
ALTER TABLE equipe ADD COLUMN IF NOT EXISTS bloqueado boolean NOT NULL DEFAULT false;
-- Tokens emitidos antes deste horário deixam de valer (forçar logout / senha nova)
ALTER TABLE equipe ADD COLUMN IF NOT EXISTS logout_em timestamptz;
ALTER TABLE convites ADD COLUMN IF NOT EXISTS nivel text NOT NULL DEFAULT 'admin';
DO $$ BEGIN
  ALTER TABLE equipe ADD CONSTRAINT equipe_nivel_ck CHECK (nivel IN ('super', 'admin', 'editor', 'tesouraria', 'lider', 'midia'));
  ALTER TABLE convites ADD CONSTRAINT convites_nivel_ck CHECK (nivel IN ('super', 'admin', 'editor', 'tesouraria', 'lider', 'midia'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Histórico: quem fez o quê e quando
CREATE TABLE IF NOT EXISTS atividades (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando    timestamptz NOT NULL DEFAULT now(),
  user_id   text NOT NULL,
  email     text NOT NULL,
  acao      text NOT NULL,
  alvo      text,
  detalhes  jsonb
);
CREATE INDEX IF NOT EXISTS atividades_user_idx ON atividades (user_id, quando DESC);

-- Eventos especiais criados pela área admin (a agenda semanal continua no js/config.js)
CREATE TABLE IF NOT EXISTS eventos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  titulo        text NOT NULL,
  descricao     text,
  data          date NOT NULL,
  horario       text,
  local         text,
  vagas         int CHECK (vagas IS NULL OR vagas > 0),
  arte_chave    text,
  publicado     boolean NOT NULL DEFAULT true,
  criado_por    text NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS eventos_data_idx ON eventos (data) WHERE publicado;

-- Evento especial pede inscrição? (a maioria pede; desmarque no painel quando não precisar)
ALTER TABLE eventos ADD COLUMN IF NOT EXISTS inscricao boolean NOT NULL DEFAULT true;

-- Fase 0: quando o pedido foi retirado do mural (migração em backend/migracoes/0001_fase0.sql)
ALTER TABLE pedidos_oracao ADD COLUMN IF NOT EXISTS retirado_em timestamptz;
n-- Graça Diária (migração em backend/migracoes/0002_graca_diaria.sql)
CREATE TABLE IF NOT EXISTS devocionais (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  data           date NOT NULL UNIQUE,                -- o dia em que aparece no site
  titulo         text NOT NULL,
  versiculo_ref  text NOT NULL,                       -- ex.: "Lamentações 3:22-23"
  versiculo      text NOT NULL,                       -- o texto do versículo (NVT; até nov/2026 era ARC)
  reflexao       text NOT NULL,
  oracao         text,
  pergunta       text,                                -- para conversar em família ou na célula
  desafio        text,                                -- desafio do dia
  situacao       text NOT NULL DEFAULT 'rascunho'
                 CHECK (situacao IN ('rascunho', 'agendado')),
  criado_por     text NOT NULL,
  atualizado_por text,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now(),
  CHECK (EXTRACT(ISODOW FROM data) BETWEEN 1 AND 5)   -- só segunda a sexta
);

-- Nível novo "Conteúdo" (acrescenta à lista, não tira nada)
ALTER TABLE equipe   DROP CONSTRAINT IF EXISTS equipe_nivel_ck;
ALTER TABLE equipe   ADD  CONSTRAINT equipe_nivel_ck
  CHECK (nivel IN ('super','admin','editor','tesouraria','lider','midia','conteudo'));
ALTER TABLE convites DROP CONSTRAINT IF EXISTS convites_nivel_ck;
ALTER TABLE convites ADD  CONSTRAINT convites_nivel_ck
  CHECK (nivel IN ('super','admin','editor','tesouraria','lider','midia','conteudo'));

-- Graça Diária: leituras do dia e Graça Quiz (todos opcionais). Só acrescenta colunas.
-- Desfazer: backend/migracoes/0003_graca_diaria_exercicios_desfazer.sql
ALTER TABLE devocionais
  ADD COLUMN IF NOT EXISTS leituras        text,      -- "Salmo 23; João 10:1-18"
  ADD COLUMN IF NOT EXISTS quiz_pergunta   text,
  ADD COLUMN IF NOT EXISTS quiz_opcao_a    text,
  ADD COLUMN IF NOT EXISTS quiz_opcao_b    text,
  ADD COLUMN IF NOT EXISTS quiz_opcao_c    text,
  ADD COLUMN IF NOT EXISTS quiz_correta    char(1) CHECK (quiz_correta IN ('a','b','c')),
  ADD COLUMN IF NOT EXISTS quiz_explicacao text;

-- Notificações do app (Web Push). Só tabelas novas; nada existente é alterado.
-- Guarda apenas o endereço técnico de entrega do navegador: nenhum nome, e-mail ou telefone.
-- Desfazer: backend/migracoes/0004_notificacoes_desfazer.sql
CREATE TABLE IF NOT EXISTS push_inscricoes (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint     text NOT NULL UNIQUE,          -- endereço de entrega (Google/Apple/Mozilla/Microsoft)
  p256dh       text NOT NULL,                 -- chaves públicas do navegador para cifrar a mensagem
  auth         text NOT NULL,
  topicos      text[] NOT NULL DEFAULT '{graca-diaria}',
  criado_em    timestamptz NOT NULL DEFAULT now(),
  ultimo_envio timestamptz,
  falhas       int NOT NULL DEFAULT 0
);

-- Um registro por dia e assunto: impede enviar duas vezes
CREATE TABLE IF NOT EXISTS push_envios (
  data       date NOT NULL,
  topico     text NOT NULL,
  enviado_em timestamptz NOT NULL DEFAULT now(),
  total      int,
  sucesso    int,
  PRIMARY KEY (data, topico)
);

-- Avisos do site (faixa na página inicial), editados pela Área da equipe. Só tabela nova.
-- Desfazer: backend/migracoes/0005_avisos_desfazer.sql
CREATE TABLE IF NOT EXISTS avisos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  texto         text NOT NULL,
  botao_texto   text,
  botao_link    text,
  inicio        timestamptz NOT NULL DEFAULT now(),
  fim           timestamptz NOT NULL,
  ativo         boolean NOT NULL DEFAULT true,
  criado_por    text NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Graça Diária: tema da semana e autor (opcionais). Só acrescenta colunas.
-- Desfazer: backend/migracoes/0006_devocional_tema_autor_desfazer.sql
ALTER TABLE devocionais ADD COLUMN IF NOT EXISTS tema  text;
ALTER TABLE devocionais ADD COLUMN IF NOT EXISTS autor text;

-- Gestão · Pessoas e famílias. Só tabelas novas.
-- Desfazer: backend/migracoes/0007_pessoas_familias_desfazer.sql

-- A casa: agrupa quem mora junto. O endereço fica aqui, não em cada pessoa.
CREATE TABLE IF NOT EXISTS familias (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome          text NOT NULL,                       -- ex.: "Família Souza"
  endereco      text,
  bairro        text,
  cidade        text NOT NULL DEFAULT 'Telêmaco Borba',
  observacoes   text,                                -- só informação prática (ex.: "portão azul")
  criado_por    text NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Cada pessoa aparece uma vez só, do primeiro dia como visitante até membro.
CREATE TABLE IF NOT EXISTS pessoas (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome             text NOT NULL,
  como_chamar      text,                             -- apelido / primeiro nome usado na igreja
  sexo             text CHECK (sexo IN ('F', 'M')),
  nascimento       date,
  whatsapp         text,                             -- só números, com DDD
  email            text,
  estado_civil     text CHECK (estado_civil IN ('solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo')),
  data_casamento   date,

  -- Família: a pessoa pode estar sem família (ex.: visitante sozinho)
  familia_id       bigint REFERENCES familias (id) ON DELETE SET NULL,
  papel_familia    text CHECK (papel_familia IN ('responsavel', 'conjuge', 'filho', 'outro')),

  -- Caminhada na igreja
  situacao         text NOT NULL DEFAULT 'visitante'
                   CHECK (situacao IN ('visitante', 'frequentador', 'novo_convertido', 'membro',
                                       'afastado', 'transferido', 'falecido')),
  primeira_visita  date,
  data_conversao   date,
  data_batismo     date,
  membro_desde     date,
  origem           text,                             -- como chegou: convite, redes, célula, evento…
  visitante_id     bigint REFERENCES visitantes (id) ON DELETE SET NULL, -- ficha do formulário do site

  -- Login futuro (líderes e membros acessando os próprios dados)
  user_id          text UNIQUE,

  -- LGPD
  consentimento    boolean NOT NULL DEFAULT false,
  consentimento_em timestamptz,
  observacoes      text,                             -- nada de saúde, finanças ou aconselhamento aqui

  -- Nunca apagamos: arquivamos (e o "esquecer meus dados" vira anonimização)
  arquivado_em     timestamptz,
  criado_por       text NOT NULL,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  atualizado_em    timestamptz NOT NULL DEFAULT now(),

  CHECK (data_casamento IS NULL OR estado_civil IN ('casado', 'uniao_estavel', 'viuvo', 'divorciado'))
);

CREATE INDEX IF NOT EXISTS pessoas_familia_idx  ON pessoas (familia_id);
CREATE INDEX IF NOT EXISTS pessoas_situacao_idx ON pessoas (situacao) WHERE arquivado_em IS NULL;
CREATE INDEX IF NOT EXISTS pessoas_nome_idx     ON pessoas (lower(nome));
CREATE INDEX IF NOT EXISTS pessoas_whatsapp_idx ON pessoas (whatsapp); -- achar duplicados na importação

-- Link para a própria pessoa conferir e atualizar os dados (igual aos convites da equipe:
-- guarda só o hash do token, vale 7 dias e uma vez só).
CREATE TABLE IF NOT EXISTS pessoas_links (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pessoa_id   bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  criado_por  text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  expira_em   timestamptz NOT NULL,
  usado_em    timestamptz
);

-- Importações das planilhas: guardamos o resumo, para conferir e desfazer um lote inteiro.
CREATE TABLE IF NOT EXISTS pessoas_importacoes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  arquivo     text NOT NULL,
  linhas      int NOT NULL,
  criadas     int NOT NULL DEFAULT 0,
  ignoradas   int NOT NULL DEFAULT 0,                -- duplicadas ou sem nome
  feito_por   text NOT NULL,
  feito_em    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE pessoas ADD COLUMN IF NOT EXISTS importacao_id bigint REFERENCES pessoas_importacoes (id) ON DELETE SET NULL;

-- 0008: sábado e domingo aceitam postagem extra da Graça Diária (a regra de só segunda a sexta acima deixa de existir)
ALTER TABLE devocionais DROP CONSTRAINT IF EXISTS devocionais_data_check;
