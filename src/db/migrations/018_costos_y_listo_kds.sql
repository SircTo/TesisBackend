-- 018_costos_y_listo_kds.sql
-- Costo opcional para calcular el costo de mercadería vendida (CMV) en reportes:
-- costo de venta en productos, costo por unidad en materias primas, y el costo
-- congelado en cada línea de comanda al momento de la venta. Además marca las
-- líneas que cocina/barra dejaron listas desde el KDS, e indexa ventas por fecha.

ALTER TABLE productos       ADD COLUMN costo          INTEGER       CHECK (costo >= 0);
ALTER TABLE materias_primas ADD COLUMN costo_unitario NUMERIC(12,2) CHECK (costo_unitario >= 0);

-- NULL = la línea se vendió sin costo conocido.
ALTER TABLE comanda_detalle ADD COLUMN costo_unitario INTEGER;
ALTER TABLE comanda_detalle ADD COLUMN listo_por_kds  BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_ventas_created_at ON ventas (created_at);
