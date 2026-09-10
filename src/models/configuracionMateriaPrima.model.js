'use strict';

const { query } = require('../config/db');

const CAMPOS = 'descuenta_automatico, actualizado_por, updated_at';

// Fila única (id = 1). exec permite leerla dentro de una transacción.
async function obtener(exec = query) {
  const { rows } = await exec(`SELECT ${CAMPOS} FROM configuracion_materia_prima WHERE id = 1`);
  return rows[0];
}

async function actualizar(descuentaAutomatico, actualizadoPor) {
  const { rows } = await query(
    `UPDATE configuracion_materia_prima
     SET descuenta_automatico = $1, actualizado_por = $2, updated_at = now()
     WHERE id = 1
     RETURNING ${CAMPOS}`,
    [descuentaAutomatico, actualizadoPor]
  );
  return rows[0];
}

module.exports = { obtener, actualizar };
