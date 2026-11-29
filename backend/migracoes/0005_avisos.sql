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
