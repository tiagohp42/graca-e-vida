-- Avisos no app (notificações escritas no painel, só Super). Uma tabela nova + cópia de segurança.
-- Nenhuma estrutura existente é alterada. Desfazer: backend/migracoes/0012_avisos_no_app_desfazer.sql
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

-- Todos os aparelhos que já aceitaram notificações passam a receber todos os assuntos.
-- Antes, guarda como estava (para poder voltar atrás).
CREATE TABLE IF NOT EXISTS push_inscricoes_topicos_0012 AS SELECT endpoint, topicos FROM push_inscricoes;
UPDATE push_inscricoes SET topicos = ARRAY['graca-diaria', 'agenda', 'avisos'];

-- Avisos pré-programados (dá para editar ou cancelar no painel). Horários de Brasília.
INSERT INTO push_avisos (titulo, corpo, link, enviar_em, criado_por)
SELECT * FROM (VALUES
  ('🙏 Como podemos orar por você?', 'Mande seu pedido de oração pelo site. Nossa equipe ora por cada um.', '/oracao/', timestamp '2026-12-09 12:00' AT TIME ZONE 'America/Sao_Paulo', 'pré-programado'),
  ('🎄 Feliz Natal!', 'Que o amor de Jesus encha a sua casa hoje. Um abraço da sua família Graça e Vida.', '/', timestamp '2026-12-25 09:00' AT TIME ZONE 'America/Sao_Paulo', 'pré-programado'),
  ('🎆 Feliz 2027!', 'Que este ano seja de graça e vida para você e sua família. Te esperamos domingo, às 19h.', '/eventos/', timestamp '2027-01-01 10:00' AT TIME ZONE 'America/Sao_Paulo', 'pré-programado'),
  ('📖 Comece o ano na Palavra', 'A Graça Diária chega às 6h, de segunda a sexta. Leia, ore e responda ao quiz.', '/devocional/', timestamp '2027-01-04 07:00' AT TIME ZONE 'America/Sao_Paulo', 'pré-programado')
) AS v(titulo, corpo, link, enviar_em, criado_por)
WHERE NOT EXISTS (SELECT 1 FROM push_avisos WHERE criado_por = 'pré-programado');
