-- Índice para el único patrón de lectura de esta tabla (anular() la consulta
-- por comanda_detalle_id dentro de la transacción de reversión). Postgres no
-- indexa automáticamente las columnas FK.
CREATE INDEX idx_receta_comanda_descuento_detalle
  ON receta_comanda_descuento (comanda_detalle_id);
