'use strict';

const ApiError = require('../utils/apiError');

const ESTADOS = ['activo', 'inactivo'];

const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;
const esNumeroNoNegativo = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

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
  return { nombre, unidadMedida, stock: body.stock, stockMinimo: body.stock_minimo };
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
  if (Object.keys(cambios).length === 0) {
    throw new ApiError(400, 'No se enviaron cambios para actualizar.');
  }
  return cambios;
}

function validarAjusteStock(body = {}) {
  if (typeof body.cantidad !== 'number' || !Number.isFinite(body.cantidad) || body.cantidad === 0) {
    throw new ApiError(400, 'cantidad debe ser un número distinto de 0 (positivo suma, negativo descuenta).');
  }
  const motivo = typeof body.motivo === 'string' ? body.motivo.trim() : undefined;
  return { cantidad: body.cantidad, motivo };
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

module.exports = { validarCrear, validarActualizar, validarAjusteStock, validarFiltros };
