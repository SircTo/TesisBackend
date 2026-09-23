'use strict';

const ApiError = require('../utils/apiError');

const ESTADOS = ['activo', 'inactivo'];

function validarCrear(body = {}) {
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre) throw new ApiError(400, 'El nombre de la zona es obligatorio.');
  if (body.estado !== undefined && !ESTADOS.includes(body.estado)) {
    throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
  }
  const descripcion = typeof body.descripcion === 'string' ? body.descripcion.trim() : undefined;
  return { nombre, descripcion, estado: body.estado };
}

function validarActualizar(body = {}) {
  const cambios = {};
  if (body.nombre !== undefined) {
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    if (!nombre) throw new ApiError(400, 'El nombre no puede estar vacío.');
    cambios.nombre = nombre;
  }
  if (body.descripcion !== undefined) {
    cambios.descripcion = typeof body.descripcion === 'string' ? body.descripcion.trim() : '';
  }
  if (body.estado !== undefined) {
    if (!ESTADOS.includes(body.estado)) {
      throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    }
    cambios.estado = body.estado;
  }
  if (Object.keys(cambios).length === 0) {
    throw new ApiError(400, 'No se enviaron cambios para actualizar.');
  }
  return cambios;
}

// Coordenada máxima de una celda del plano: evita planos absurdamente grandes.
const MAX_COORDENADA = 99;

function esCoordenada(valor) {
  return Number.isInteger(valor) && valor >= 0 && valor <= MAX_COORDENADA;
}

/**
 * Valida el plano completo de una zona: { posiciones: [{ id, col, fila }] }.
 * Rechaza mesas repetidas y dos mesas en la misma celda.
 */
function validarPlano(body = {}) {
  const { posiciones } = body;
  if (!Array.isArray(posiciones) || posiciones.length === 0) {
    throw new ApiError(400, 'Debes enviar al menos una posición.');
  }
  const ids = new Set();
  const celdas = new Set();
  return posiciones.map((p) => {
    if (!p || !Number.isInteger(p.id) || p.id <= 0) {
      throw new ApiError(400, 'Cada posición necesita un id de mesa válido.');
    }
    if (!esCoordenada(p.col) || !esCoordenada(p.fila)) {
      throw new ApiError(400, `col y fila deben ser enteros entre 0 y ${MAX_COORDENADA}.`);
    }
    if (ids.has(p.id)) throw new ApiError(400, `La mesa ${p.id} aparece más de una vez.`);
    const celda = `${p.col},${p.fila}`;
    if (celdas.has(celda)) {
      throw new ApiError(400, `Dos mesas no pueden ocupar la misma celda (${p.col}, ${p.fila}).`);
    }
    ids.add(p.id);
    celdas.add(celda);
    return { id: p.id, col: p.col, fila: p.fila };
  });
}

module.exports = { validarCrear, validarActualizar, validarPlano };
