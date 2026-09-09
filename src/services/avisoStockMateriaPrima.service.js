'use strict';

const avisoModel = require('../models/avisoStockMateriaPrima.model');

/**
 * Evalúa el estado de aviso de stock de una materia prima:
 * - Si el stock quedó en el mínimo, por debajo, o negativo, y no hay aviso
 *   pendiente, crea uno.
 * - Si el stock volvió por encima del mínimo y había un aviso pendiente, lo resuelve.
 * Es best-effort: un fallo aquí se loguea pero no interrumpe la operación de stock.
 */
async function evaluar(materiaPrima) {
  if (!materiaPrima) return;
  try {
    const bajoMinimo = materiaPrima.stock <= materiaPrima.stock_minimo;
    const pendiente = await avisoModel.buscarPendiente(materiaPrima.id);

    if (bajoMinimo && !pendiente) {
      await avisoModel.crear({ materiaPrimaId: materiaPrima.id, stockAlGenerar: materiaPrima.stock });
    } else if (!bajoMinimo && pendiente) {
      await avisoModel.resolver(materiaPrima.id);
    }
  } catch (err) {
    console.warn(
      `[avisos] No se pudo evaluar el aviso de stock de la materia prima ${materiaPrima.id}: ${err.message}`
    );
  }
}

async function listar(estado) {
  return avisoModel.listar(estado);
}

module.exports = { evaluar, listar };
