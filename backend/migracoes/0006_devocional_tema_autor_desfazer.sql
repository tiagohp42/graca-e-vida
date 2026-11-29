-- Desfaz 0006_devocional_tema_autor.sql
ALTER TABLE devocionais DROP COLUMN IF EXISTS tema, DROP COLUMN IF EXISTS autor;
