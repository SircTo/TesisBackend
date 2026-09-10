'use strict';

const ApiError = require('../utils/apiError');

const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;
const esNumeroPositivo = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// Reemplazo completo de la receta: { items: [{ materia_prima_id, cantidad }, ...] }.
// items: [] es válido (deja al producto sin receta).
function validarReemplazo(body = {}) {
  if (!Array.isArray(body.items)) {
    throw new ApiError(400, 'items debe ser un arreglo (puede ser vacío para no tener receta).');
  }
  const vistos = new Set();
  const items = body.items.map((it, i) => {
    if (!it || typeof it !== 'object') throw new ApiError(400, `El ítem ${i + 1} es inválido.`);
    if (!esEnteroPositivo(it.materia_prima_id)) {
      throw new ApiError(400, `materia_prima_id del ítem ${i + 1} debe ser un entero positivo.`);
    }
    if (vistos.has(it.materia_prima_id)) {
      throw new ApiError(400, 'No se puede repetir la misma materia prima en la receta.');
    }
    vistos.add(it.materia_prima_id);
    if (!esNumeroPositivo(it.cantidad)) {
      throw new ApiError(400, `cantidad del ítem ${i + 1} debe ser un número mayor a 0.`);
    }
    // Redondeado a 3 decimales (misma precisión que NUMERIC(10,3)) antes de
    // volver a comprobar > 0: evita guardar una receta con una cantidad que
    // Postgres redondearía a 0 (mismo gotcha ya resuelto en materiaPrima.validator.js).
    const cantidad = Math.round(it.cantidad * 1000) / 1000;
    if (cantidad <= 0) {
      throw new ApiError(400, `cantidad del ítem ${i + 1} debe ser un número mayor a 0.`);
    }
    return { materiaPrimaId: it.materia_prima_id, cantidad };
  });
  return items;
}

module.exports = { validarReemplazo };
