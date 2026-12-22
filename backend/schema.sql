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

-- ===== 0009: jornada do visitante e células =====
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

-- ===== 0010: escala de ministérios =====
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

-- ===== 0011: financeiro =====
-- Onde o dinheiro está: conta no banco e caixa em dinheiro (dá para criar outras depois)
CREATE TABLE IF NOT EXISTS fin_contas (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome             text NOT NULL UNIQUE,
  tipo             text NOT NULL CHECK (tipo IN ('banco', 'caixa')),
  saldo_inicial    bigint NOT NULL DEFAULT 0,               -- saldo no dia em que a igreja começou a usar o sistema
  saldo_inicial_em date NOT NULL DEFAULT CURRENT_DATE,
  ativa            boolean NOT NULL DEFAULT true,
  ordem            smallint NOT NULL DEFAULT 0,
  criado_em        timestamptz NOT NULL DEFAULT now()
);

-- Plano de contas simples: categorias de entrada e de saída, agrupadas para os relatórios
CREATE TABLE IF NOT EXISTS fin_categorias (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo   text NOT NULL CHECK (tipo IN ('entrada', 'saida')),
  nome   text NOT NULL,
  grupo  text NOT NULL,                                     -- ex.: Estrutura, Pessoal, Ministérios, Missões
  ativa  boolean NOT NULL DEFAULT true,
  ordem  smallint NOT NULL DEFAULT 0,
  UNIQUE (tipo, nome)
);

-- Contagem do culto: total de dízimos, ofertas e ofertas missionárias (sem nomes), em dinheiro e por Pix.
-- Ao salvar, o sistema cria os lançamentos: dinheiro entra no caixa, Pix entra no banco.
CREATE TABLE IF NOT EXISTS fin_cultos (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  data             date NOT NULL,
  horario          text NOT NULL DEFAULT '19h',
  titulo           text NOT NULL DEFAULT 'Culto de celebração',
  dizimos_dinheiro bigint NOT NULL DEFAULT 0 CHECK (dizimos_dinheiro >= 0),
  dizimos_pix      bigint NOT NULL DEFAULT 0 CHECK (dizimos_pix >= 0),
  ofertas_dinheiro bigint NOT NULL DEFAULT 0 CHECK (ofertas_dinheiro >= 0),
  ofertas_pix      bigint NOT NULL DEFAULT 0 CHECK (ofertas_pix >= 0),
  missoes_dinheiro bigint NOT NULL DEFAULT 0 CHECK (missoes_dinheiro >= 0),
  missoes_pix      bigint NOT NULL DEFAULT 0 CHECK (missoes_pix >= 0),
  contado_por      text,                                    -- quem contou (boa prática: duas pessoas)
  observacoes      text,
  criado_por       text NOT NULL,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  atualizado_em    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (data, horario)
);

-- Contas fixas que se repetem todo mês (aluguel, luz, internet, prebenda…): geram as contas a pagar de cada mês
CREATE TABLE IF NOT EXISTS fin_recorrencias (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo         text NOT NULL CHECK (tipo IN ('entrada', 'saida')),
  descricao    text NOT NULL,
  categoria_id bigint NOT NULL REFERENCES fin_categorias (id),
  conta_id     bigint NOT NULL REFERENCES fin_contas (id),
  valor        bigint NOT NULL CHECK (valor > 0),            -- valor previsto (dá para ajustar no mês, ex.: conta de luz)
  dia          smallint NOT NULL CHECK (dia BETWEEN 1 AND 31),
  favorecido   text,
  forma        text,
  inicio       date NOT NULL DEFAULT CURRENT_DATE,
  fim          date,
  ativa        boolean NOT NULL DEFAULT true,
  criado_por   text NOT NULL,
  criado_em    timestamptz NOT NULL DEFAULT now()
);

-- Todo movimento de dinheiro: entrada, saída ou transferência entre contas (ex.: depósito do caixa no banco).
-- Sem "data" = ainda em aberto (conta a pagar ou a receber, com vencimento).
CREATE TABLE IF NOT EXISTS fin_lancamentos (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo              text NOT NULL CHECK (tipo IN ('entrada', 'saida', 'transferencia')),
  conta_id          bigint NOT NULL REFERENCES fin_contas (id),
  conta_destino_id  bigint REFERENCES fin_contas (id),       -- só na transferência
  categoria_id      bigint REFERENCES fin_categorias (id),   -- obrigatória em entrada e saída
  descricao         text NOT NULL,
  favorecido        text,                                    -- quem recebeu ou pagou (fornecedor, empresa…)
  valor             bigint NOT NULL CHECK (valor > 0),
  vencimento        date,                                    -- conta a pagar/receber
  data              date,                                    -- quando foi pago/recebido (vazio = em aberto)
  forma             text CHECK (forma IN ('dinheiro', 'pix', 'boleto', 'cartao', 'transferencia', 'debito_automatico', 'cheque', 'outro')),
  documento         text,                                    -- nº da nota, recibo ou boleto
  observacoes       text,
  comprovante_chave text,                                    -- arquivo no armazenamento privado "financeiro"
  comprovante_tipo  text,
  culto_id          bigint REFERENCES fin_cultos (id) ON DELETE CASCADE,
  recorrencia_id    bigint REFERENCES fin_recorrencias (id) ON DELETE SET NULL,
  competencia       date,                                    -- mês a que a conta fixa se refere (1º dia do mês)
  conciliado        boolean NOT NULL DEFAULT false,          -- conferido com o extrato do banco
  cancelado_em      timestamptz,
  cancelado_motivo  text,
  criado_por        text NOT NULL,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_por    text,
  atualizado_em     timestamptz NOT NULL DEFAULT now(),
  CHECK (data IS NOT NULL OR vencimento IS NOT NULL),
  CHECK (tipo = 'transferencia' OR categoria_id IS NOT NULL),
  CHECK (tipo <> 'transferencia' OR (conta_destino_id IS NOT NULL AND conta_destino_id <> conta_id)),
  UNIQUE (recorrencia_id, competencia)
);
CREATE INDEX IF NOT EXISTS fin_lanc_data_idx  ON fin_lancamentos (data) WHERE cancelado_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_lanc_aberto_idx ON fin_lancamentos (vencimento) WHERE data IS NULL AND cancelado_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_lanc_conta_idx ON fin_lancamentos (conta_id);
CREATE INDEX IF NOT EXISTS fin_lanc_cat_idx   ON fin_lancamentos (categoria_id);
CREATE INDEX IF NOT EXISTS fin_lanc_culto_idx ON fin_lancamentos (culto_id);

-- Orçamento do ano: quanto se espera gastar (ou receber) por mês em cada categoria
CREATE TABLE IF NOT EXISTS fin_orcamento (
  ano           smallint NOT NULL,
  categoria_id  bigint NOT NULL REFERENCES fin_categorias (id) ON DELETE CASCADE,
  valor_mensal  bigint NOT NULL CHECK (valor_mensal >= 0),
  PRIMARY KEY (ano, categoria_id)
);

-- Fechamento do mês: confere o saldo de cada conta com o extrato e trava o mês (só o Super reabre)
CREATE TABLE IF NOT EXISTS fin_fechamentos (
  mes         date PRIMARY KEY,                              -- 1º dia do mês
  saldos      jsonb NOT NULL,                                -- por conta: saldo do sistema e saldo do extrato informado
  observacoes text,
  fechado_por text NOT NULL,
  fechado_em  timestamptz NOT NULL DEFAULT now()
);

-- Contas e categorias de partida (dá para mudar pelo painel)
INSERT INTO fin_contas (nome, tipo, ordem) VALUES ('Conta no banco', 'banco', 1), ('Caixa (dinheiro)', 'caixa', 2)
ON CONFLICT (nome) DO NOTHING;
INSERT INTO fin_categorias (tipo, nome, grupo, ordem) VALUES
  ('entrada', 'Dízimos', 'Contribuições', 1),
  ('entrada', 'Ofertas', 'Contribuições', 2),
  ('entrada', 'Ofertas missionárias', 'Missões', 3),
  ('entrada', 'Ofertas especiais e campanhas', 'Contribuições', 4),
  ('entrada', 'Doações', 'Contribuições', 5),
  ('entrada', 'Eventos e inscrições', 'Eventos', 6),
  ('entrada', 'Cantina e bazar', 'Outras', 7),
  ('entrada', 'Rendimentos bancários', 'Financeiro', 8),
  ('entrada', 'Outras entradas', 'Outras', 9),
  ('saida', 'Aluguel', 'Estrutura', 1),
  ('saida', 'Água', 'Estrutura', 2),
  ('saida', 'Energia elétrica', 'Estrutura', 3),
  ('saida', 'Internet e telefone', 'Estrutura', 4),
  ('saida', 'Manutenção e reformas', 'Estrutura', 5),
  ('saida', 'Limpeza e higiene', 'Estrutura', 6),
  ('saida', 'Prebenda pastoral', 'Pessoal', 7),
  ('saida', 'Salários e ajudas de custo', 'Pessoal', 8),
  ('saida', 'Encargos e impostos', 'Pessoal', 9),
  ('saida', 'Contabilidade e taxas', 'Administrativo', 10),
  ('saida', 'Material de escritório', 'Administrativo', 11),
  ('saida', 'Tarifas bancárias', 'Financeiro', 12),
  ('saida', 'Som, instrumentos e equipamentos', 'Ministérios', 13),
  ('saida', 'Comunicação e mídia', 'Ministérios', 14),
  ('saida', 'Kids', 'Ministérios', 15),
  ('saida', 'Santa Ceia e batismo', 'Ministérios', 16),
  ('saida', 'Eventos', 'Eventos', 17),
  ('saida', 'Missões (Moçambique)', 'Missões', 18),
  ('saida', 'Ação social e cestas', 'Ação social', 19),
  ('saida', 'Alimentação', 'Outras', 20),
  ('saida', 'Outras despesas', 'Outras', 21)
ON CONFLICT (tipo, nome) DO NOTHING;

-- Avisos no app escritos no painel (só Super). Ver backend/migracoes/0012_avisos_no_app.sql
CREATE TABLE IF NOT EXISTS push_avisos (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  titulo     text NOT NULL,
  corpo      text NOT NULL,
  link       text NOT NULL DEFAULT '/',
  enviar_em  timestamptz NOT NULL,
  situacao   text NOT NULL DEFAULT 'agendado' CHECK (situacao IN ('agendado', 'enviando', 'enviado', 'cancelado')),
  total      int,
  sucesso    int,
  enviado_em timestamptz,
  criado_por text NOT NULL,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_avisos_fila ON push_avisos (enviar_em) WHERE situacao = 'agendado';


-- Contador de visitas (sem identificar ninguém). Ver backend/migracoes/0013_visitas.sql
CREATE TABLE IF NOT EXISTS visitas_dia (
  data          date NOT NULL,
  pagina        text NOT NULL,
  visualizacoes int NOT NULL DEFAULT 0,  -- páginas abertas
  visitantes    int NOT NULL DEFAULT 0,  -- aparelhos diferentes no dia (contado na primeira página do dia)
  pelo_app      int NOT NULL DEFAULT 0,  -- páginas abertas pelo app instalado
  PRIMARY KEY (data, pagina)
);

-- Graça Diária: versão da Bíblia (opcional, ex.: NVT, ARC). Migração em backend/migracoes/0014_devocional_versao.sql
ALTER TABLE devocionais ADD COLUMN IF NOT EXISTS versao text;
