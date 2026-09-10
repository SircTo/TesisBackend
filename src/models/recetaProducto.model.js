'use strict';

const { query } = require('../config/db');

// exec permite ejecutar dentro de una transacción (recibe client.query).
async function listarPorProducto(productoId, exec = query) {
  const { rows } = await exec(
    `SELECT r.materia_prima_id, m.nombre, m.unidad_medida, r.cantidad
     FROM receta_producto r
     JOIN materias_primas m ON m.id = r.materia_prima_id
     WHERE r.producto_id = $1
     ORDER BY m.nombre`,
    [productoId]
  );
  // NUMERIC llega como string desde pg: se convierte para poder operar con normalidad.
  return rows.map((r) => ({ ...r, cantidad: Number(r.cantidad) }));
}

// Trae las recetas de VARIOS productos en una sola consulta (evita N+1 dentro
// de una transacción que confirma varios ítems de una comanda a la vez).
async function listarPorProductos(productoIds, exec = query) {
  if (productoIds.length === 0) return [];
  const { rows } = await exec(
    `SELECT r.producto_id, r.materia_prima_id, m.nombre, m.unidad_medida, r.cantidad
     FROM receta_producto r
     JOIN materias_primas m ON m.id = r.materia_prima_id
     WHERE r.producto_id = ANY($1)
     ORDER BY r.producto_id, m.nombre`,
    [productoIds]
  );
  return rows.map((r) => ({ ...r, cantidad: Number(r.cantidad) }));
}

async function eliminarPorProducto(productoId, exec = query) {
  await exec(`DELETE FROM receta_producto WHERE producto_id = $1`, [productoId]);
}

async function insertar(productoId, materiaPrimaId, cantidad, exec = query) {
  await exec(
    `INSERT INTO receta_producto (producto_id, materia_prima_id, cantidad) VALUES ($1, $2, $3)`,
    [productoId, materiaPrimaId, cantidad]
  );
}

module.exports = { listarPorProducto, listarPorProductos, eliminarPorProducto, insertar };
