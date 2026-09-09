-- 011_materias_primas.sql
-- Inventario de materias primas (insumos), independiente del catálogo de productos
-- vendibles. El stock puede quedar negativo: es un dato de apoyo/costeo, no bloquea
-- ninguna operación (a diferencia del stock de productos).
CREATE TABLE materias_primas (
  id            SERIAL PRIMARY KEY,
  nombre        VARCHAR(120) NOT NULL,
  unidad_medida VARCHAR(20)  NOT NULL,
  stock         NUMERIC(10,3) NOT NULL DEFAULT 0,
  stock_minimo  NUMERIC(10,3) NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
  estado        VARCHAR(10)  NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'inactivo')),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Registra cada cambio de stock (mismo propósito que movimientos_stock, para productos).
CREATE TABLE movimientos_materia_prima (
  id               SERIAL PRIMARY KEY,
  materia_prima_id INTEGER     NOT NULL REFERENCES materias_primas(id),
  usuario_id       INTEGER     NOT NULL REFERENCES usuarios(id),
  tipo             VARCHAR(20) NOT NULL CHECK (tipo IN ('ingreso', 'ajuste')),
  cantidad         NUMERIC(10,3) NOT NULL,  -- positivo suma stock, negativo lo descuenta
  motivo           VARCHAR(255),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Avisos generados cuando el stock de una materia prima llega a su mínimo (o queda
-- negativo). Mismo patrón que avisos_stock, para productos.
CREATE TABLE avisos_stock_materia_prima (
  id               SERIAL PRIMARY KEY,
  materia_prima_id INTEGER     NOT NULL REFERENCES materias_primas(id),
  stock_al_generar NUMERIC(10,3) NOT NULL,
  estado           VARCHAR(10) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'resuelto')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  resuelto_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_aviso_stock_materia_prima_pendiente
  ON avisos_stock_materia_prima (materia_prima_id)
  WHERE estado = 'pendiente';
