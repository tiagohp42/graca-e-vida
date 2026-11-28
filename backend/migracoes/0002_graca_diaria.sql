-- Graça Diária: um devocional por dia útil (segunda a sexta) + nível "Conteúdo" na equipe.
-- Desfazer: backend/migracoes/0002_graca_diaria_desfazer.sql
CREATE TABLE IF NOT EXISTS devocionais (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  data           date NOT NULL UNIQUE,                -- o dia em que aparece no site
  titulo         text NOT NULL,
  versiculo_ref  text NOT NULL,                       -- ex.: "Lamentações 3:22-23"
  versiculo      text NOT NULL,                       -- o texto do versículo (ARC)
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
