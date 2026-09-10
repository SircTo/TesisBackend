'use strict';

const ApiError = require('../utils/apiError');

function validarActualizar(body = {}) {
  if (typeof body.descuenta_automatico !== 'boolean') {
    throw new ApiError(400, 'descuenta_automatico debe ser true o false.');
  }
  return body.descuenta_automatico;
}

module.exports = { validarActualizar };
