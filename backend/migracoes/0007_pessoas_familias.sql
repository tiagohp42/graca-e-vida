-- Gestão · Fase 1: cadastro de pessoas e famílias (base de todos os módulos de gestão).
-- Só tabelas novas: nenhuma tabela existente é alterada ou apagada.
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
