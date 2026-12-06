-- Contador de visitas do site. Só tabela nova; nada existente é alterado.
-- Guarda apenas números por dia e página: nenhum IP, cookie ou identificador de pessoa.
-- Desfazer: backend/migracoes/0013_visitas_desfazer.sql
CREATE TABLE IF NOT EXISTS visitas_dia (
  data          date NOT NULL,
  pagina        text NOT NULL,
  visualizacoes int NOT NULL DEFAULT 0,  -- páginas abertas
  visitantes    int NOT NULL DEFAULT 0,  -- aparelhos diferentes no dia (contado na primeira página do dia)
  pelo_app      int NOT NULL DEFAULT 0,  -- páginas abertas pelo app instalado
  PRIMARY KEY (data, pagina)
);
