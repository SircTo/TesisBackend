'use strict';

const { query } = require('../config/db');

// exec permite ejecutar dentro de una transacción.
async function crear({ ventaId, tipoPago, monto, propina }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO pagos (venta_id, tipo_pago, monto, propina)
     VALUES ($1, $2, $3, $4)
     RETURNING id, venta_id, tipo_pago, monto, propina`,
    [ventaId, tipoPago, monto, propina]
  );
  return rows[0];
}

async function listarPorVenta(ventaId) {
  const { rows } = await query(
    `SELECT id, venta_id, tipo_pago, monto, propina FROM pagos WHERE venta_id = $1 ORDER BY id`,
    [ventaId]
  );
  return rows;
}

module.exports = { crear, listarPorVenta };
