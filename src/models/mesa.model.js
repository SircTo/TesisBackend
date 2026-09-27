'use strict';

const { query } = require('../config/db');

const CAMPOS = 'id, numero, zona_id, estado, activa, pos_col, pos_fila';

// items_listos: productos que cocina/barra marcaron listos y el garzón aún no
// entrega, de la comanda activa de la mesa (aviso "listo para retirar" del plano).
const LISTOS = `COALESCE((
  SELECT COUNT(*)::int FROM comanda_detalle cd
  JOIN comandas c ON c.id = cd.comanda_id
  WHERE c.mesa_id = m.id AND c.estado IN ('en_preparacion', 'entregada')
    AND cd.listo = true AND cd.entregado = false
), 0) AS items_listos`;
const CAMPOS_M = 'm.id, m.numero, m.zona_id, m.estado, m.activa, m.pos_col, m.pos_fila';

/**
 * Lista mesas; si se entrega zonaId, filtra por esa zona.
 */
async function listar(zonaId) {
  if (zonaId) {
    const { rows } = await query(
      `SELECT ${CAMPOS_M}, ${LISTOS} FROM mesas m WHERE m.zona_id = $1 ORDER BY m.numero`,
      [zonaId]
    );
    return rows;
  }
  const { rows } = await query(`SELECT ${CAMPOS_M}, ${LISTOS} FROM mesas m ORDER BY m.zona_id, m.numero`);
  return rows;
}

async function buscarPorId(id) {
  const { rows } = await query(`SELECT ${CAMPOS} FROM mesas WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function crear({ numero, zonaId, estado }) {
  const { rows } = await query(
    `INSERT INTO mesas (numero, zona_id, estado)
     VALUES ($1, $2, COALESCE($3, 'libre'))
     RETURNING ${CAMPOS}`,
    [numero, zonaId, estado || null]
  );
  return rows[0];
}

// limpiarPosicion: la mesa cambió de zona y su celda del plano anterior ya no aplica.
async function actualizar(id, { numero, zonaId, estado, activa, limpiarPosicion }) {
  const { rows } = await query(
    `UPDATE mesas SET
       numero   = COALESCE($2, numero),
       zona_id  = COALESCE($3, zona_id),
       estado   = COALESCE($4, estado),
       activa   = COALESCE($5, activa),
       pos_col  = CASE WHEN $6 THEN NULL ELSE pos_col END,
       pos_fila = CASE WHEN $6 THEN NULL ELSE pos_fila END
     WHERE id = $1
     RETURNING ${CAMPOS}`,
    [id, numero || null, zonaId || null, estado || null, activa ?? null, limpiarPosicion === true]
  );
  return rows[0] || null;
}

// Cambia solo el estado de la mesa (libre/ocupada/pagando). exec permite usarlo dentro de una transacción.
async function cambiarEstado(id, estado, exec = query) {
  const { rows } = await exec(
    `UPDATE mesas SET estado = $2 WHERE id = $1 RETURNING ${CAMPOS}`,
    [id, estado]
  );
  return rows[0] || null;
}

// Desactiva/activa todas las mesas de una zona (cascada al cambiar el estado
// de la zona). exec permite usarlo dentro de la misma transacción que actualiza la zona.
async function desactivarTodasDeZona(zonaId, exec = query) {
  const { rows } = await exec(
    `UPDATE mesas SET activa = false WHERE zona_id = $1 RETURNING ${CAMPOS}`,
    [zonaId]
  );
  return rows;
}

async function activarTodasDeZona(zonaId, exec = query) {
  const { rows } = await exec(
    `UPDATE mesas SET activa = true WHERE zona_id = $1 RETURNING ${CAMPOS}`,
    [zonaId]
  );
  return rows;
}

// Plano de la zona (ver zona.service.guardarPlano): se deja toda la zona sin
// ubicar y luego se asigna la celda de cada mesa enviada, en la misma transacción.
async function limpiarPosicionesDeZona(zonaId, exec = query) {
  await exec('UPDATE mesas SET pos_col = NULL, pos_fila = NULL WHERE zona_id = $1', [zonaId]);
}

async function actualizarPosicion(id, zonaId, col, fila, exec = query) {
  const { rows } = await exec(
    `UPDATE mesas SET pos_col = $3, pos_fila = $4
     WHERE id = $1 AND zona_id = $2
     RETURNING ${CAMPOS}`,
    [id, zonaId, col, fila]
  );
  return rows[0] || null;
}

module.exports = {
  listar,
  buscarPorId,
  crear,
  actualizar,
  cambiarEstado,
  desactivarTodasDeZona,
  activarTodasDeZona,
  limpiarPosicionesDeZona,
  actualizarPosicion,
};
