-- Gestão · Fase 2: jornada do visitante e células (com relatório semanal).
-- Só tabelas novas: nenhuma tabela existente é alterada ou apagada.
-- Desfazer: backend/migracoes/0009_jornada_celulas_desfazer.sql

/* ---------- Jornada do visitante ----------
   Uma linha por pessoa em acompanhamento: em que etapa está, quem cuida e qual é o próximo passo.
   Etapas: novo → contato_feito → voltou → em_celula → decisao → discipulado → batismo → integrado */
CREATE TABLE IF NOT EXISTS jornada (
  pessoa_id       bigint PRIMARY KEY REFERENCES pessoas (id) ON DELETE CASCADE,
  etapa           text NOT NULL DEFAULT 'novo'
                  CHECK (etapa IN ('novo', 'contato_feito', 'voltou', 'em_celula', 'decisao', 'discipulado', 'batismo', 'integrado')),
  responsavel_id  bigint REFERENCES pessoas (id) ON DELETE SET NULL,  -- quem acompanha (líder, discipulador…)
  proximo_passo   text,                                               -- ex.: "convidar para a célula de quinta"
  proximo_em      date,                                               -- quando fazer o próximo passo
  encerrado_em    timestamptz,                                        -- saiu do acompanhamento
  motivo_fim      text CHECK (motivo_fim IN ('integrado', 'mudou_de_cidade', 'outra_igreja', 'sem_interesse', 'sem_contato', 'outro')),
  criado_por      text NOT NULL,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_em   timestamptz NOT NULL DEFAULT now()                  -- "parado há X dias" usa esta data
);
CREATE INDEX IF NOT EXISTS jornada_aberta_idx ON jornada (etapa, atualizado_em) WHERE encerrado_em IS NULL;
CREATE INDEX IF NOT EXISTS jornada_resp_idx   ON jornada (responsavel_id) WHERE encerrado_em IS NULL;

-- Histórico de contatos (o que foi feito com a pessoa). Só o essencial: nada de saúde, finanças ou aconselhamento.
CREATE TABLE IF NOT EXISTS jornada_contatos (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pessoa_id    bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  quando       date NOT NULL DEFAULT CURRENT_DATE,
  tipo         text NOT NULL CHECK (tipo IN ('whatsapp', 'ligacao', 'visita', 'culto', 'celula', 'outro')),
  resumo       text,                                                  -- ex.: "respondeu, vem domingo"
  etapa_antes  text,
  etapa_depois text,
  feito_por    text NOT NULL,
  criado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jornada_contatos_pessoa_idx ON jornada_contatos (pessoa_id, quando DESC);

/* ---------- Células ---------- */
CREATE TABLE IF NOT EXISTS celulas (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome          text NOT NULL,
  lider_id      bigint REFERENCES pessoas (id) ON DELETE SET NULL,
  colider_id    bigint REFERENCES pessoas (id) ON DELETE SET NULL,
  anfitriao     text,                                                 -- nome da casa que recebe (ex.: "casa da Ana")
  endereco      text,
  bairro        text,
  dia_semana    smallint CHECK (dia_semana BETWEEN 0 AND 6),          -- 0 = domingo
  horario       text,                                                 -- ex.: "20h"
  publico       text NOT NULL DEFAULT 'mista' CHECK (publico IN ('mista', 'casais', 'jovens', 'adolescentes', 'mulheres', 'homens', 'criancas')),
  ativa         boolean NOT NULL DEFAULT true,
  observacoes   text,
  criado_por    text NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Quem participa de cada célula. Cada pessoa fica em uma célula por vez (ao trocar, a antiga ganha "ate").
CREATE TABLE IF NOT EXISTS celula_membros (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  celula_id  bigint NOT NULL REFERENCES celulas (id) ON DELETE CASCADE,
  pessoa_id  bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  desde      date NOT NULL DEFAULT CURRENT_DATE,
  ate        date,
  CHECK (ate IS NULL OR ate >= desde)
);
CREATE UNIQUE INDEX IF NOT EXISTS celula_membros_uma_ativa ON celula_membros (pessoa_id) WHERE ate IS NULL;
CREATE INDEX IF NOT EXISTS celula_membros_celula_idx ON celula_membros (celula_id) WHERE ate IS NULL;

-- Relatório semanal: um por célula por data.
CREATE TABLE IF NOT EXISTS celula_reunioes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  celula_id     bigint NOT NULL REFERENCES celulas (id) ON DELETE CASCADE,
  data          date NOT NULL,
  aconteceu     boolean NOT NULL DEFAULT true,                        -- false = não teve reunião (com o motivo em observacoes)
  visitantes    int NOT NULL DEFAULT 0 CHECK (visitantes BETWEEN 0 AND 200), -- visitantes sem cadastro (só o número)
  tema          text,
  observacoes   text,                                                 -- motivos de oração ficam fora daqui (LGPD)
  criado_por    text NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (celula_id, data)
);

-- Presença de cada membro numa reunião
CREATE TABLE IF NOT EXISTS celula_presencas (
  reuniao_id bigint NOT NULL REFERENCES celula_reunioes (id) ON DELETE CASCADE,
  pessoa_id  bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  PRIMARY KEY (reuniao_id, pessoa_id)
);
