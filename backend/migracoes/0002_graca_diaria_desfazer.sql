-- Desfaz a 0002: apaga os devocionais e tira o nível "Conteúdo".
-- Antes, mude quem estiver como "conteudo" para outro nível (senão a lista nova não é aceita).
DROP TABLE IF EXISTS devocionais;
ALTER TABLE equipe   DROP CONSTRAINT IF EXISTS equipe_nivel_ck;
ALTER TABLE equipe   ADD  CONSTRAINT equipe_nivel_ck
  CHECK (nivel IN ('super','admin','editor','tesouraria','lider','midia'));
ALTER TABLE convites DROP CONSTRAINT IF EXISTS convites_nivel_ck;
ALTER TABLE convites ADD  CONSTRAINT convites_nivel_ck
  CHECK (nivel IN ('super','admin','editor','tesouraria','lider','midia'));
