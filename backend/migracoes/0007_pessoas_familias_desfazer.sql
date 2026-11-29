-- Desfaz a 0007_pessoas_familias.sql: apaga SÓ as tabelas novas da gestão (e os dados delas).
-- Faça uma exportação antes, se já houver cadastros.
DROP TABLE IF EXISTS pessoas_links;
DROP TABLE IF EXISTS pessoas;
DROP TABLE IF EXISTS pessoas_importacoes;
DROP TABLE IF EXISTS familias;
