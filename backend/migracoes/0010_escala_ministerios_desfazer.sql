-- Desfaz a 0010_escala_ministerios.sql: apaga SÓ as tabelas novas da escala (e os dados delas).
-- Pessoas, famílias, jornada e células não são tocadas.
DROP TABLE IF EXISTS escala_indisponivel;
DROP TABLE IF EXISTS escala_itens;
DROP TABLE IF EXISTS escala_eventos;
DROP TABLE IF EXISTS ministerio_membro_funcoes;
DROP TABLE IF EXISTS ministerio_membros;
DROP TABLE IF EXISTS ministerio_funcoes;
DROP TABLE IF EXISTS ministerios;
