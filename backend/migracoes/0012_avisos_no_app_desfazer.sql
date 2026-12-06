-- Desfaz a 0012_avisos_no_app.sql: devolve os assuntos de cada aparelho como eram e apaga só as tabelas novas.
UPDATE push_inscricoes p SET topicos = b.topicos FROM push_inscricoes_topicos_0012 b WHERE b.endpoint = p.endpoint;
DROP TABLE IF EXISTS push_avisos;
DROP TABLE IF EXISTS push_inscricoes_topicos_0012;
