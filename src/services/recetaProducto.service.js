'use strict';

const { withTransaction } = require('../config/db');
const recetaModel = require('../models/recetaProducto.model');
const productoModel = require('../models/producto.model');
const materiaPrimaModel = require('../models/materiaPrima.model');
const trazabilidad = require('../models/trazabilidad.model');
const ApiError = require('../utils/apiError');

async function obtener(productoId) {
  const producto = await productoModel.buscarPorId(productoId);
  if (!producto) throw new ApiError(404, 'Producto no encontrado.');
  return recetaModel.listarPorProducto(productoId);
}

// Reemplaza la receta completa (borra todo lo anterior e inserta lo nuevo, en
// una transacción): más simple que diffear, y las recetas son pocas líneas.
async function reemplazar(productoId, items, actorId) {
  const producto = await productoModel.buscarPorId(productoId);
  if (!producto) throw new ApiError(404, 'Producto no encontrado.');

  for (const it of items) {
    const materiaPrima = await materiaPrimaModel.buscarPorId(it.materiaPrimaId);
    if (!materiaPrima) throw new ApiError(400, `La materia prima ${it.materiaPrimaId} no existe.`);
    if (materiaPrima.estado !== 'activo') {
      throw new ApiError(400, `La materia prima "${materiaPrima.nombre}" está inactiva y no puede usarse en una receta.`);
    }
  }

  await withTransaction(async (client) => {
    const exec = (text, params) => client.query(text, params);
    await recetaModel.eliminarPorProducto(productoId, exec);
    for (const it of items) {
      await recetaModel.insertar(productoId, it.materiaPrimaId, it.cantidad, exec);
    }
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'modificar', entidad: 'receta_producto', entidadId: productoId,
    detalle: `Actualizó la receta del producto #${productoId} (${items.length} línea(s))`,
  });
  return recetaModel.listarPorProducto(productoId);
}

module.exports = { obtener, reemplazar };
