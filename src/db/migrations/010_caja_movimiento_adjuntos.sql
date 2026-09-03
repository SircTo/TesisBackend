-- 010_caja_movimiento_adjuntos.sql
-- Boleta/comprobante opcional adjunto a un gasto (nunca a un retiro). Se guarda
-- directamente en la base de datos (el backend corre en un filesystem efímero
-- en producción y no hay storage externo configurado).
ALTER TABLE caja_movimientos
  ADD COLUMN adjunto_datos        BYTEA,
  ADD COLUMN adjunto_mime_type    VARCHAR(50)
    CHECK (adjunto_mime_type IS NULL OR adjunto_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD COLUMN adjunto_tamano_bytes INTEGER
    CHECK (adjunto_tamano_bytes IS NULL OR (adjunto_tamano_bytes > 0 AND adjunto_tamano_bytes <= 5242880));

-- Un retiro no es una compra: no puede llevar comprobante.
ALTER TABLE caja_movimientos
  ADD CONSTRAINT caja_movimientos_adjunto_solo_gasto
    CHECK (tipo = 'gasto' OR adjunto_datos IS NULL);
