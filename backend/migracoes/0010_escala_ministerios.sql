-- Gestão · Fase 3: escala de ministérios (Louvor, Comunicação, Recepção, Kids).
-- Só tabelas novas: nenhuma tabela existente é alterada ou apagada.
-- Desfazer: backend/migracoes/0010_escala_ministerios_desfazer.sql

-- Ministérios que servem nos cultos
CREATE TABLE IF NOT EXISTS ministerios (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome       text NOT NULL UNIQUE,
  ordem      smallint NOT NULL DEFAULT 0,
  ativo      boolean NOT NULL DEFAULT true,
  criado_em  timestamptz NOT NULL DEFAULT now()
);

-- Funções de cada ministério e quantas pessoas cada culto precisa nela
CREATE TABLE IF NOT EXISTS ministerio_funcoes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ministerio_id bigint NOT NULL REFERENCES ministerios (id) ON DELETE CASCADE,
  nome          text NOT NULL,
  vagas         smallint NOT NULL DEFAULT 1 CHECK (vagas BETWEEN 1 AND 20),
  ordem         smallint NOT NULL DEFAULT 0,
  ativo         boolean NOT NULL DEFAULT true,
  UNIQUE (ministerio_id, nome)
);

-- Voluntários de cada ministério (pessoas do cadastro) e se é líder do ministério
CREATE TABLE IF NOT EXISTS ministerio_membros (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ministerio_id bigint NOT NULL REFERENCES ministerios (id) ON DELETE CASCADE,
  pessoa_id     bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  lider         boolean NOT NULL DEFAULT false,
  ativo         boolean NOT NULL DEFAULT true,
  desde         date NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (ministerio_id, pessoa_id)
);

-- Em quais funções cada voluntário pode servir (ex.: Ana → Voz e Teclado)
CREATE TABLE IF NOT EXISTS ministerio_membro_funcoes (
  membro_id bigint NOT NULL REFERENCES ministerio_membros (id) ON DELETE CASCADE,
  funcao_id bigint NOT NULL REFERENCES ministerio_funcoes (id) ON DELETE CASCADE,
  PRIMARY KEY (membro_id, funcao_id)
);

-- Cultos e eventos que precisam de escala
CREATE TABLE IF NOT EXISTS escala_eventos (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  data        date NOT NULL,
  horario     text NOT NULL DEFAULT '19h',
  titulo      text NOT NULL DEFAULT 'Culto de celebração',
  observacoes text,
  criado_por  text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (data, horario)
);

-- Quem serve em cada culto, em qual função, e se confirmou
CREATE TABLE IF NOT EXISTS escala_itens (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  evento_id   bigint NOT NULL REFERENCES escala_eventos (id) ON DELETE CASCADE,
  funcao_id   bigint NOT NULL REFERENCES ministerio_funcoes (id) ON DELETE CASCADE,
  pessoa_id   bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'confirmado', 'recusado')),
  criado_por  text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (evento_id, funcao_id, pessoa_id)
);
CREATE INDEX IF NOT EXISTS escala_itens_pessoa_idx ON escala_itens (pessoa_id);

-- Quando o voluntário avisa que não pode servir (viagem, trabalho…). Só datas: o motivo não é guardado.
CREATE TABLE IF NOT EXISTS escala_indisponivel (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pessoa_id  bigint NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
  de         date NOT NULL,
  ate        date NOT NULL,
  criado_por text NOT NULL,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  CHECK (ate >= de)
);
CREATE INDEX IF NOT EXISTS escala_indisponivel_idx ON escala_indisponivel (pessoa_id, de, ate);

-- Os quatro ministérios e as funções de partida (dá para mudar depois pelo painel)
INSERT INTO ministerios (nome, ordem) VALUES ('Louvor', 1), ('Comunicação', 2), ('Recepção', 3), ('Kids', 4)
ON CONFLICT (nome) DO NOTHING;
INSERT INTO ministerio_funcoes (ministerio_id, nome, vagas, ordem)
SELECT m.id, f.nome, f.vagas, f.ordem FROM ministerios m JOIN (VALUES
  ('Louvor', 'Ministração', 1, 1), ('Louvor', 'Voz', 3, 2), ('Louvor', 'Violão', 1, 3), ('Louvor', 'Guitarra', 1, 4),
  ('Louvor', 'Teclado', 1, 5), ('Louvor', 'Contrabaixo', 1, 6), ('Louvor', 'Bateria', 1, 7),
  ('Comunicação', 'Projeção', 1, 1), ('Comunicação', 'Som', 1, 2), ('Comunicação', 'Transmissão ao vivo', 1, 3),
  ('Comunicação', 'Fotos', 1, 4), ('Comunicação', 'Stories e redes', 1, 5),
  ('Recepção', 'Porta e boas-vindas', 2, 1), ('Recepção', 'Acolhida de visitantes', 1, 2), ('Recepção', 'Estacionamento', 1, 3),
  ('Kids', 'Professor(a)', 1, 1), ('Kids', 'Auxiliar', 2, 2), ('Kids', 'Berçário', 1, 3)
) AS f (ministerio, nome, vagas, ordem) ON f.ministerio = m.nome
ON CONFLICT (ministerio_id, nome) DO NOTHING;
