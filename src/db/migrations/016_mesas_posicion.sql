-- 016_mesas_posicion.sql
-- Posición de cada mesa en el plano de su zona (cuadrícula de celdas enteras).
-- NULL = sin ubicar: el frontend la coloca en la primera celda libre.
ALTER TABLE mesas ADD COLUMN pos_col  INTEGER CHECK (pos_col  >= 0);
ALTER TABLE mesas ADD COLUMN pos_fila INTEGER CHECK (pos_fila >= 0);

-- Dos mesas de la misma zona no pueden ocupar la misma celda. Diferida para
-- que un intercambio dentro de una transacción no choque a mitad de camino.
-- UNIQUE admite varios NULL, así que las mesas sin ubicar no chocan entre sí.
ALTER TABLE mesas ADD CONSTRAINT mesas_posicion_unica
  UNIQUE (zona_id, pos_col, pos_fila) DEFERRABLE INITIALLY DEFERRED;
