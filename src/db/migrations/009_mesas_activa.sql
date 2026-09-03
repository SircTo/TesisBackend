-- 009_mesas_activa.sql
-- Habilitar/deshabilitar mesas, independiente de su estado de ocupación
-- (libre/ocupada/pagando). Se desactivan en cascada al desactivar su zona,
-- o de forma individual desde la administración de mesas.
ALTER TABLE mesas ADD COLUMN activa BOOLEAN NOT NULL DEFAULT true;
