'use strict';

const { query } = require('../config/db');

// exec permite ejecutar dentro de una transacción (recibe client.query).
async function registrar({ materiaPrimaId, usuarioId, tipo, cantidad, motivo }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO movimientos_materia_prima (materia_prima_id, usuario_id, tipo, cantidad, motivo)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, materia_prima_id, usuario_id, tipo, cantidad, motivo, created_at`,
    [materiaPrimaId, usuarioId, tipo, cantidad, motivo || null]
  );
  const row = rows[0];
  return { ...row, cantidad: Number(row.cantidad) };
}

// Historial paginado de una materia prima (es un log: crece sin límite con cada ajuste).
async function listarPorMateriaPrima(materiaPrimaId, { page = 1, pageSize = 20 } = {}) {
  const { rows: cRows } = await query(
    `SELECT COUNT(*)::int AS total FROM movimientos_materia_prima WHERE materia_prima_id = $1`,
    [materiaPrimaId]
  );
  const total = cRows[0].total;
  const { rows } = await query(
    `SELECT m.id, m.materia_prima_id, m.usuario_id, u.nombre AS usuario, m.tipo, m.cantidad, m.motivo, m.created_at
     FROM movimientos_materia_prima m
     LEFT JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.materia_prima_id = $1
     ORDER BY m.id DESC
     LIMIT $2 OFFSET $3`,
    [materiaPrimaId, pageSize, (page - 1) * pageSize]
  );
  return { data: rows.map((r) => ({ ...r, cantidad: Number(r.cantidad) })), total, page, pageSize };
}

module.exports = { registrar, listarPorMateriaPrima };
