-- Desfaz a 0011_financeiro.sql: apaga SÓ as tabelas novas do financeiro (e os dados delas).
-- ATENÇÃO: se já houver lançamentos de verdade, exporte antes (relatório em CSV). Os comprovantes ficam no armazenamento "financeiro".
DROP TABLE IF EXISTS fin_fechamentos;
DROP TABLE IF EXISTS fin_orcamento;
DROP TABLE IF EXISTS fin_lancamentos;
DROP TABLE IF EXISTS fin_recorrencias;
DROP TABLE IF EXISTS fin_cultos;
DROP TABLE IF EXISTS fin_categorias;
DROP TABLE IF EXISTS fin_contas;
