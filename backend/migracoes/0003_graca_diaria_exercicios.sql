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
