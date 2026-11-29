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
