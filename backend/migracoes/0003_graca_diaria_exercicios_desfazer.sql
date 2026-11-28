-- Desfaz 0003_graca_diaria_exercicios.sql (apaga só as colunas novas)
ALTER TABLE devocionais
  DROP COLUMN IF EXISTS leituras,
  DROP COLUMN IF EXISTS quiz_pergunta,
  DROP COLUMN IF EXISTS quiz_opcao_a,
  DROP COLUMN IF EXISTS quiz_opcao_b,
  DROP COLUMN IF EXISTS quiz_opcao_c,
  DROP COLUMN IF EXISTS quiz_correta,
  DROP COLUMN IF EXISTS quiz_explicacao;
