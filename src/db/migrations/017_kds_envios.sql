-- 017_kds_envios.sql
-- KDS: cada "Enviar" del garzón crea un envío; los productos quedan asociados a él
-- y cocina/barra los marcan como listos. Roles nuevos para las pantallas de estación.

CREATE TABLE comanda_envios (
  id          SERIAL PRIMARY KEY,
  comanda_id  INTEGER     NOT NULL REFERENCES comandas(id),
  numero      INTEGER     NOT NULL,
  usuario_id  INTEGER     NOT NULL REFERENCES usuarios(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comanda_id, numero)
);

-- envio_id NULL = producto aún no enviado ("Por enviar").
ALTER TABLE comanda_detalle ADD COLUMN envio_id INTEGER REFERENCES comanda_envios(id);
ALTER TABLE comanda_detalle ADD COLUMN listo    BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE comanda_detalle ADD COLUMN listo_at TIMESTAMPTZ;
CREATE INDEX idx_comanda_detalle_envio ON comanda_detalle (envio_id);

ALTER TABLE usuarios DROP CONSTRAINT usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check
  CHECK (rol IN ('administrador', 'garzon', 'jefe_cocina', 'cocina', 'barra'));

-- Datos existentes: las comandas ya enviadas reciben el envío 1 con todos sus productos.
INSERT INTO comanda_envios (comanda_id, numero, usuario_id, created_at)
SELECT id, 1, usuario_id, created_at
FROM comandas
WHERE estado IN ('en_preparacion', 'entregada', 'pagada');

UPDATE comanda_detalle cd
SET envio_id = e.id
FROM comanda_envios e
WHERE e.comanda_id = cd.comanda_id AND e.numero = 1;

UPDATE comanda_detalle cd
SET listo = true, listo_at = c.updated_at
FROM comandas c
WHERE c.id = cd.comanda_id AND cd.envio_id IS NOT NULL AND cd.entregado = true;
