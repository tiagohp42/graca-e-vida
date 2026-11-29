-- Graça Diária: tema da semana e autor (opcionais). Só acrescenta colunas.
-- Desfazer: backend/migracoes/0006_devocional_tema_autor_desfazer.sql
ALTER TABLE devocionais ADD COLUMN IF NOT EXISTS tema  text;
ALTER TABLE devocionais ADD COLUMN IF NOT EXISTS autor text;
