'use strict';

const { query } = require('../config/db');

// Crea el siguiente envío de la comanda (numero = último + 1). Se llama con la
// fila de la comanda bloqueada, así que dos envíos simultáneos no chocan.
async function crear({ comandaId, usuarioId }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO comanda_envios (comanda_id, numero, usuario_id)
     SELECT $1, COALESCE(MAX(numero), 0) + 1, $2 FROM comanda_envios WHERE comanda_id = $1
     RETURNING id, comanda_id, numero, usuario_id, created_at`,
    [comandaId, usuarioId]
  );
  return rows[0];
}

module.exports = { crear };
