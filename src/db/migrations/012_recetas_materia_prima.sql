-- Fase 2: recetas (producto ↔ materia prima ↔ cantidad), interruptor global de
-- descuento automático, y snapshot de lo descontado por comanda (para revertir
-- con precisión al anular sin depender de la receta vigente en ese momento).

-- Qué materias primas (y cuánto de cada una) lleva un producto. Ausencia de
-- filas para un producto_id = "no tiene receta".
CREATE TABLE receta_producto (
  id               SERIAL PRIMARY KEY,
  producto_id      INTEGER       NOT NULL REFERENCES productos(id),
  materia_prima_id INTEGER       NOT NULL REFERENCES materias_primas(id),
  cantidad         NUMERIC(10,3) NOT NULL CHECK (cantidad > 0),
  UNIQUE (producto_id, materia_prima_id)
);

-- Interruptor global de descuento automático. Fila única (id fijo en 1).
CREATE TABLE configuracion_materia_prima (
  id                   SMALLINT    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  descuenta_automatico BOOLEAN     NOT NULL DEFAULT false,
  actualizado_por      INTEGER     REFERENCES usuarios(id),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO configuracion_materia_prima (id) VALUES (1);

-- Snapshot de lo realmente descontado por cada línea de comanda al confirmar,
-- para revertir con precisión al anular sin depender de la receta actual.
CREATE TABLE receta_comanda_descuento (
  id                 SERIAL        PRIMARY KEY,
  comanda_detalle_id INTEGER       NOT NULL REFERENCES comanda_detalle(id),
  materia_prima_id   INTEGER       NOT NULL REFERENCES materias_primas(id),
  cantidad           NUMERIC(10,3) NOT NULL,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Amplía el CHECK existente de la Fase 1 (011): agrega 'consumo' para el
-- descuento automático por receta (la reversión al anular reutiliza 'ingreso',
-- igual que ya hace productos.ajustarStock en comanda.service.js → anular()).
ALTER TABLE movimientos_materia_prima DROP CONSTRAINT movimientos_materia_prima_tipo_check;
ALTER TABLE movimientos_materia_prima
  ADD CONSTRAINT movimientos_materia_prima_tipo_check
  CHECK (tipo IN ('ingreso', 'ajuste', 'consumo'));
