'use strict';

const ApiError = require('../utils/apiError');

const ESTADOS = ['activo', 'inactivo'];

const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;
const esNumeroNoNegativo = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
// Date.parse hace roll-over de días fuera de rango (ej. "2026-02-30" → 2 de
// marzo) en vez de rechazarlos: se vuelve a formatear el resultado y se
// compara contra el string original para detectar ese caso.
function esFechaValida(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const MSG_COSTO = 'El costo unitario debe ser un número mayor o igual a 0.';

function validarCrear(body = {}) {
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre) throw new ApiError(400, 'El nombre de la materia prima es obligatorio.');
  const unidadMedida = typeof body.unidad_medida === 'string' ? body.unidad_medida.trim() : '';
  if (!unidadMedida) throw new ApiError(400, 'La unidad de medida es obligatoria.');
  if (body.stock !== undefined && !esNumeroNoNegativo(body.stock)) {
    throw new ApiError(400, 'El stock debe ser un número mayor o igual a 0.');
  }
  if (body.stock_minimo !== undefined && !esNumeroNoNegativo(body.stock_minimo)) {
    throw new ApiError(400, 'El stock mínimo debe ser un número mayor o igual a 0.');
  }
  if (body.fecha_caducidad !== undefined && body.fecha_caducidad !== null && !esFechaValida(body.fecha_caducidad)) {
    throw new ApiError(400, 'fecha_caducidad debe tener el formato AAAA-MM-DD.');
  }
  if (body.costo_unitario !== undefined && body.costo_unitario !== null && !esNumeroNoNegativo(body.costo_unitario)) {
    throw new ApiError(400, MSG_COSTO);
  }
  return {
    nombre, unidadMedida, stock: body.stock, stockMinimo: body.stock_minimo,
    fechaCaducidad: body.fecha_caducidad,
    costoUnitario: body.costo_unitario,
  };
}

function validarActualizar(body = {}) {
  const cambios = {};
  if (body.nombre !== undefined) {
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    if (!nombre) throw new ApiError(400, 'El nombre no puede estar vacío.');
    cambios.nombre = nombre;
  }
  if (body.unidad_medida !== undefined) {
    const unidadMedida = typeof body.unidad_medida === 'string' ? body.unidad_medida.trim() : '';
    if (!unidadMedida) throw new ApiError(400, 'La unidad de medida no puede estar vacía.');
    cambios.unidadMedida = unidadMedida;
  }
  if (body.stock_minimo !== undefined) {
    if (!esNumeroNoNegativo(body.stock_minimo)) {
      throw new ApiError(400, 'El stock mínimo debe ser un número mayor o igual a 0.');
    }
    cambios.stockMinimo = body.stock_minimo;
  }
  if (body.estado !== undefined) {
    if (!ESTADOS.includes(body.estado)) throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    cambios.estado = body.estado;
  }
  if (body.fecha_caducidad !== undefined) {
    if (body.fecha_caducidad !== null && !esFechaValida(body.fecha_caducidad)) {
      throw new ApiError(400, 'fecha_caducidad debe tener el formato AAAA-MM-DD.');
    }
    cambios.fechaCaducidad = body.fecha_caducidad; // null explícito = borrar la fecha
  }
  if (body.costo_unitario !== undefined) {
    if (body.costo_unitario !== null && !esNumeroNoNegativo(body.costo_unitario)) throw new ApiError(400, MSG_COSTO);
    cambios.costoUnitario = body.costo_unitario; // null explícito = borrar el costo
  }
  if (Object.keys(cambios).length === 0) {
    throw new ApiError(400, 'No se enviaron cambios para actualizar.');
  }
  return cambios;
}

function validarAjusteStock(body = {}) {
  if (typeof body.cantidad !== 'number' || !Number.isFinite(body.cantidad)) {
    throw new ApiError(400, 'cantidad debe ser un número distinto de 0 (positivo suma, negativo descuenta).');
  }
  // Redondeado a 3 decimales (misma precisión que la columna NUMERIC(10,3)) antes de
  // validar que sea distinto de 0: una cantidad como 0.0001 pasaría la validación pero
  // Postgres la redondearía a 0 al escribir, dejando el stock sin cambios en los hechos.
  const cantidad = Math.round(body.cantidad * 1000) / 1000;
  if (cantidad === 0) {
    throw new ApiError(400, 'cantidad debe ser un número distinto de 0 (positivo suma, negativo descuenta).');
  }
  const motivo = typeof body.motivo === 'string' ? body.motivo.trim() : undefined;
  if (motivo && motivo.length > 255) {
    throw new ApiError(400, 'motivo no puede superar 255 caracteres.');
  }
  return { cantidad, motivo };
}

function validarFiltros(query = {}) {
  const f = {};
  if (query.estado !== undefined) {
    if (!ESTADOS.includes(query.estado)) throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    f.estado = query.estado;
  }
  if (query.nombre !== undefined) {
    const nombre = String(query.nombre).trim();
    if (nombre) f.nombre = nombre;
  }
  // La paginación es opcional: solo se activa si se envía "page" (catálogos/selects
  // que necesitan la lista completa para filtrar en el cliente no la envían).
  if (query.page !== undefined) {
    f.page = Math.max(1, parseInt(query.page, 10) || 1);
    f.pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize, 10) || 20));
  }
  return f;
}

// Revisión de inventario: lista de { materia_prima_id, stock_real, observacion? }.
function validarRevision(body = {}) {
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ApiError(400, 'Debe incluir al menos una materia prima en la revisión.');
  }
  const vistos = new Set();
  const items = body.items.map((it, i) => {
    if (!it || typeof it !== 'object') throw new ApiError(400, `El ítem ${i + 1} es inválido.`);
    if (!esEnteroPositivo(it.materia_prima_id)) {
      throw new ApiError(400, `materia_prima_id del ítem ${i + 1} debe ser un entero positivo.`);
    }
    if (vistos.has(it.materia_prima_id)) {
      throw new ApiError(400, 'No se puede repetir la misma materia prima en una revisión.');
    }
    vistos.add(it.materia_prima_id);
    if (!esNumeroNoNegativo(it.stock_real)) {
      throw new ApiError(400, `stock_real del ítem ${i + 1} debe ser un número mayor o igual a 0.`);
    }
    if (it.observacion !== undefined && typeof it.observacion !== 'string') {
      throw new ApiError(400, `observacion del ítem ${i + 1} debe ser texto.`);
    }
    const observacion = typeof it.observacion === 'string' ? it.observacion.trim() : undefined;
    if (observacion && observacion.length > 200) {
      throw new ApiError(400, `observacion del ítem ${i + 1} no puede superar 200 caracteres.`);
    }
    return { materiaPrimaId: it.materia_prima_id, stockReal: it.stock_real, observacion: observacion || undefined };
  });
  return items;
}

module.exports = { validarCrear, validarActualizar, validarAjusteStock, validarFiltros, validarRevision };
