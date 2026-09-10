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
    `INSERT INTO configuracion_materia_prima (id, descuenta_automatico, actualizado_por, updated_at)
     VALUES (1, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET
       descuenta_automatico = EXCLUDED.descuenta_automatico,
       actualizado_por      = EXCLUDED.actualizado_por,
       updated_at           = EXCLUDED.updated_at
     RETURNING ${CAMPOS}`,
    [descuentaAutomatico, actualizadoPor]
  );
  return rows[0];
}

module.exports = { obtener, actualizar };
