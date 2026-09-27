'use strict';

const ApiError = require('../utils/apiError');

const AREAS = ['cocina', 'barra'];

function validarArea(valor) {
  if (!AREAS.includes(valor)) throw new ApiError(400, `area debe ser una de: ${AREAS.join(', ')}.`);
  return valor;
}

function validarListo(body = {}) {
  if (typeof body.listo !== 'boolean') throw new ApiError(400, 'listo debe ser true o false.');
  return body.listo;
}

module.exports = { validarArea, validarListo };
