-- Desfaz a 0009_jornada_celulas.sql: apaga SÓ as tabelas novas da jornada e das células (e os dados delas).
-- Pessoas e famílias não são tocadas. Faça uma exportação antes, se já houver dados.
DROP TABLE IF EXISTS celula_presencas;
DROP TABLE IF EXISTS celula_reunioes;
DROP TABLE IF EXISTS celula_membros;
DROP TABLE IF EXISTS celulas;
DROP TABLE IF EXISTS jornada_contatos;
DROP TABLE IF EXISTS jornada;
