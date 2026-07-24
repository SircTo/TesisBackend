-- 008_caja.sql
-- Apertura, cierre y arqueo de caja. Movimientos (gastos y retiros).
-- Propina desglosada por pago (para arqueo por tipo de pago).

-- Sesión de caja: un ciclo apertura -> cierre. Su id es el número de arqueo.
CREATE TABLE cajas_sesion (
  id                  SERIAL PRIMARY KEY,
  estado              VARCHAR(20) NOT NULL DEFAULT 'abierta'
                        CHECK (estado IN ('abierta', 'cerrada')),
  monto_inicial       INTEGER     NOT NULL CHECK (monto_inicial >= 0),
  apertura_usuario_id INTEGER     NOT NULL REFERENCES usuarios(id),
  apertura_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  cierre_usuario_id   INTEGER     REFERENCES usuarios(id),
  cierre_at           TIMESTAMPTZ,
  observaciones       VARCHAR(255)
);

-- Solo una sesión abierta a la vez.
CREATE UNIQUE INDEX uq_caja_sesion_abierta
  ON cajas_sesion (estado)
  WHERE estado = 'abierta';

-- Conteo declarado al cerrar, por tipo de pago.
CREATE TABLE caja_conteo_cierre (
  id             SERIAL PRIMARY KEY,
  caja_sesion_id INTEGER     NOT NULL REFERENCES cajas_sesion(id) ON DELETE CASCADE,
  tipo_pago      VARCHAR(20) NOT NULL CHECK (tipo_pago IN ('efectivo', 'tarjeta', 'transferencia')),
  monto_contado  INTEGER     NOT NULL CHECK (monto_contado >= 0),
  UNIQUE (caja_sesion_id, tipo_pago)
);

-- Gastos y retiros de efectivo de una sesión (egresos).
CREATE TABLE caja_movimientos (
  id             SERIAL PRIMARY KEY,
  caja_sesion_id INTEGER     NOT NULL REFERENCES cajas_sesion(id),
  tipo           VARCHAR(20) NOT NULL CHECK (tipo IN ('gasto', 'retiro')),
  tipo_pago      VARCHAR(20) NOT NULL DEFAULT 'efectivo'
                   CHECK (tipo_pago IN ('efectivo', 'tarjeta', 'transferencia')),
  monto          INTEGER     NOT NULL CHECK (monto > 0),
  descripcion    VARCHAR(255),
  usuario_id     INTEGER     NOT NULL REFERENCES usuarios(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Asocia cada venta a la sesión de caja abierta al momento del cobro.
ALTER TABLE ventas ADD COLUMN caja_sesion_id INTEGER REFERENCES cajas_sesion(id);

-- Propina a nivel de cada pago (para desglosarla por tipo de pago en el arqueo).
ALTER TABLE pagos ADD COLUMN propina INTEGER NOT NULL DEFAULT 0 CHECK (propina >= 0);
ALTER TABLE pagos DROP CONSTRAINT pagos_monto_check;
ALTER TABLE pagos ADD CONSTRAINT pagos_monto_no_negativo CHECK (monto >= 0);
ALTER TABLE pagos ADD CONSTRAINT pagos_monto_propina_positivo CHECK (monto + propina > 0);
