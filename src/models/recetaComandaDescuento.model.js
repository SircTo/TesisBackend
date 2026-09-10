'use strict';

const { query } = require('../config/db');

// exec permite ejecutar dentro de una transacción (recibe client.query).
async function registrar({ comandaDetalleId, materiaPrimaId, cantidad }, exec = query) {
  await exec(
    `INSERT INTO receta_comanda_descuento (comanda_detalle_id, materia_prima_id, cantidad)
     VALUES ($1, $2, $3)`,
    [comandaDetalleId, materiaPrimaId, cantidad]
  );
}

async function listarPorComandaDetalleIds(comandaDetalleIds, exec = query) {
  if (comandaDetalleIds.length === 0) return [];
  const { rows } = await exec(
    `SELECT comanda_detalle_id, materia_prima_id, cantidad
     FROM receta_comanda_descuento
     WHERE comanda_detalle_id = ANY($1)`,
    [comandaDetalleIds]
  );
  return rows.map((r) => ({ ...r, cantidad: Number(r.cantidad) }));
}

module.exports = { registrar, listarPorComandaDetalleIds };
