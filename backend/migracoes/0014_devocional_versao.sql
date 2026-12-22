-- Graça Diária: versão da Bíblia do versículo (opcional). Só acrescenta uma coluna.
-- Os devocionais já agendados até 25/12/2026 recebem "NVT", para o site continuar mostrando igual.
-- Desfazer: backend/migracoes/0014_devocional_versao_desfazer.sql
ALTER TABLE devocionais ADD COLUMN IF NOT EXISTS versao text;
UPDATE devocionais SET versao = 'NVT'
 WHERE data <= '2026-12-25' AND situacao = 'agendado' AND versao IS NULL;
