-- Fecha de caducidad opcional en productos y materias primas, para poder
-- avisar cuando se acerca o ya pasó (ver productoModel/materiaPrimaModel
-- "porVencer" — se calcula al vuelo con un umbral fijo, sin tabla de avisos
-- persistida ni tarea programada: no existe infraestructura de cron en este
-- proyecto y no hace falta agregarla para esto).
ALTER TABLE productos ADD COLUMN fecha_caducidad DATE;
ALTER TABLE materias_primas ADD COLUMN fecha_caducidad DATE;
