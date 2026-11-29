-- Graça Diária: sábado e domingo passam a aceitar postagem extra (livre).
-- O compromisso continua de segunda a sexta (isso fica no painel); o banco só deixa de recusar o fim de semana.
-- Altera só uma regra da tabela devocionais: nenhuma coluna ou dado é mudado ou apagado.
-- Desfazer: backend/migracoes/0008_graca_diaria_extra_fds_desfazer.sql
ALTER TABLE devocionais DROP CONSTRAINT IF EXISTS devocionais_data_check;
