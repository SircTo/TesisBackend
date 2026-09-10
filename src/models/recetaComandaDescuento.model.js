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

async function listarPorComandaDetalle(comandaDetalleId, exec = query) {
  const { rows } = await exec(
    `SELECT materia_prima_id, cantidad FROM receta_comanda_descuento WHERE comanda_detalle_id = $1`,
    [comandaDetalleId]
  );
  return rows.map((r) => ({ ...r, cantidad: Number(r.cantidad) }));
}

module.exports = { registrar, listarPorComandaDetalle };
