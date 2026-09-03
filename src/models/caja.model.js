'use strict';

const { query } = require('../config/db');

const CAMPOS_SESION =
  'id, estado, monto_inicial, apertura_usuario_id, apertura_at, cierre_usuario_id, cierre_at, observaciones';

async function crearSesion({ montoInicial, aperturaUsuarioId }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO cajas_sesion (monto_inicial, apertura_usuario_id)
     VALUES ($1, $2)
     RETURNING ${CAMPOS_SESION}`,
    [montoInicial, aperturaUsuarioId]
  );
  return rows[0];
}

async function buscarSesionAbierta(exec = query) {
  const { rows } = await exec(
    `SELECT ${CAMPOS_SESION} FROM cajas_sesion WHERE estado = 'abierta' LIMIT 1`
  );
  return rows[0] || null;
}

async function buscarPorId(id) {
  const { rows } = await query(`SELECT ${CAMPOS_SESION} FROM cajas_sesion WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function cerrarSesion({ id, cierreUsuarioId, observaciones }, exec = query) {
  const { rows } = await exec(
    `UPDATE cajas_sesion
        SET estado = 'cerrada', cierre_usuario_id = $2, cierre_at = now(), observaciones = $3
      WHERE id = $1 AND estado = 'abierta'
      RETURNING ${CAMPOS_SESION}`,
    [id, cierreUsuarioId, observaciones || null]
  );
  return rows[0] || null;
}

async function listarSesiones({ limit = 20, offset = 0 } = {}) {
  const { rows } = await query(
    `SELECT ${CAMPOS_SESION} FROM cajas_sesion
      ORDER BY apertura_at DESC, id DESC
      LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return rows;
}

async function contarSesiones() {
  const { rows } = await query('SELECT COUNT(*)::int AS total FROM cajas_sesion');
  return rows[0].total;
}

async function crearConteo({ sesionId, tipoPago, montoContado }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO caja_conteo_cierre (caja_sesion_id, tipo_pago, monto_contado)
     VALUES ($1, $2, $3)
     RETURNING id, caja_sesion_id, tipo_pago, monto_contado`,
    [sesionId, tipoPago, montoContado]
  );
  return rows[0];
}

async function listarConteo(sesionId) {
  const { rows } = await query(
    `SELECT tipo_pago, monto_contado FROM caja_conteo_cierre WHERE caja_sesion_id = $1`,
    [sesionId]
  );
  return rows;
}

async function crearMovimiento({ sesionId, tipo, tipoPago, monto, descripcion, usuarioId, adjunto }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO caja_movimientos
       (caja_sesion_id, tipo, tipo_pago, monto, descripcion, usuario_id, adjunto_datos, adjunto_mime_type, adjunto_tamano_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, caja_sesion_id, tipo, tipo_pago, monto, descripcion, usuario_id, created_at,
               (adjunto_datos IS NOT NULL) AS tiene_adjunto`,
    [
      sesionId, tipo, tipoPago, monto, descripcion || null, usuarioId,
      adjunto ? adjunto.buffer : null,
      adjunto ? adjunto.mimetype : null,
      adjunto ? adjunto.size : null,
    ]
  );
  return rows[0];
}

async function listarMovimientos(sesionId) {
  const { rows } = await query(
    `SELECT id, caja_sesion_id, tipo, tipo_pago, monto, descripcion, usuario_id, created_at,
            (adjunto_datos IS NOT NULL) AS tiene_adjunto
       FROM caja_movimientos WHERE caja_sesion_id = $1 ORDER BY id`,
    [sesionId]
  );
  return rows;
}

// Suma consumo (monto) y propina de todos los pagos de las ventas de la sesión.
async function resumenPagos(sesionId) {
  const { rows } = await query(
    `SELECT p.tipo_pago,
            COALESCE(SUM(p.monto), 0)::int   AS ventas,
            COALESCE(SUM(p.propina), 0)::int AS propinas
       FROM pagos p
       JOIN ventas v ON v.id = p.venta_id
      WHERE v.caja_sesion_id = $1
      GROUP BY p.tipo_pago`,
    [sesionId]
  );
  return rows;
}

// Suma egresos por tipo de movimiento y tipo de pago.
async function resumenMovimientos(sesionId) {
  const { rows } = await query(
    `SELECT tipo, tipo_pago, COALESCE(SUM(monto), 0)::int AS total
       FROM caja_movimientos
      WHERE caja_sesion_id = $1
      GROUP BY tipo, tipo_pago`,
    [sesionId]
  );
  return rows;
}

// Trae el adjunto de un movimiento puntual (para el endpoint de descarga).
// null si el movimiento no existe o no tiene adjunto.
async function buscarAdjunto(movimientoId) {
  const { rows } = await query(
    `SELECT adjunto_datos AS datos, adjunto_mime_type AS mime_type
       FROM caja_movimientos
      WHERE id = $1 AND adjunto_datos IS NOT NULL`,
    [movimientoId]
  );
  return rows[0] || null;
}

module.exports = {
  crearSesion,
  buscarSesionAbierta,
  buscarPorId,
  cerrarSesion,
  listarSesiones,
  contarSesiones,
  crearConteo,
  listarConteo,
  crearMovimiento,
  listarMovimientos,
  resumenPagos,
  resumenMovimientos,
  buscarAdjunto,
};
