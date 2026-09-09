'use strict';

const { query } = require('../config/db');

const CAMPOS = 'id, materia_prima_id, stock_al_generar, estado, created_at, resuelto_at';

// Las columnas NUMERIC de pg llegan como string; se convierten a number.
function mapear(row) {
  if (!row) return row;
  return { ...row, stock_al_generar: Number(row.stock_al_generar) };
}

async function buscarPendiente(materiaPrimaId) {
  const { rows } = await query(
    `SELECT ${CAMPOS} FROM avisos_stock_materia_prima WHERE materia_prima_id = $1 AND estado = 'pendiente'`,
    [materiaPrimaId]
  );
  return mapear(rows[0]);
}

async function crear({ materiaPrimaId, stockAlGenerar }) {
  const { rows } = await query(
    `INSERT INTO avisos_stock_materia_prima (materia_prima_id, stock_al_generar)
     VALUES ($1, $2)
     RETURNING ${CAMPOS}`,
    [materiaPrimaId, stockAlGenerar]
  );
  return mapear(rows[0]);
}

async function resolver(materiaPrimaId) {
  await query(
    `UPDATE avisos_stock_materia_prima SET estado = 'resuelto', resuelto_at = now()
     WHERE materia_prima_id = $1 AND estado = 'pendiente'`,
    [materiaPrimaId]
  );
}

async function listar(estado) {
  if (estado) {
    const { rows } = await query(
      `SELECT ${CAMPOS} FROM avisos_stock_materia_prima WHERE estado = $1 ORDER BY id DESC`,
      [estado]
    );
    return rows.map(mapear);
  }
  const { rows } = await query(`SELECT ${CAMPOS} FROM avisos_stock_materia_prima ORDER BY id DESC`);
  return rows.map(mapear);
}

module.exports = { buscarPendiente, crear, resolver, listar };
