-- Desfaz a 0008: volta a aceitar só segunda a sexta.
-- Antes, mude a data ou exclua (pelo painel) as postagens extras de sábado e domingo; senão esta regra é recusada.
ALTER TABLE devocionais ADD CONSTRAINT devocionais_data_check CHECK (EXTRACT(ISODOW FROM data) BETWEEN 1 AND 5);
