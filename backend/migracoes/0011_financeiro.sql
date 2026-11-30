-- Gestão · Fase 4: financeiro da igreja (Tesouraria e Super Admin).
-- Só tabelas novas: nenhuma tabela existente é alterada ou apagada.
-- Valores sempre em centavos (bigint), para não ter erro de arredondamento.
-- Nada é apagado: lançamento errado é cancelado (com motivo) e mês fechado não aceita mudança.
-- Desfazer: backend/migracoes/0011_financeiro_desfazer.sql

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
