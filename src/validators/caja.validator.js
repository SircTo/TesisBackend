'use strict';

const ApiError = require('../utils/apiError');

const TIPOS_PAGO = ['efectivo', 'tarjeta', 'transferencia'];
const TIPOS_MOV = ['gasto', 'retiro'];
const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;
const esEnteroNoNegativo = (v) => Number.isInteger(v) && v >= 0;

function validarApertura(body = {}) {
  if (!esEnteroNoNegativo(body.monto_inicial)) {
    throw new ApiError(400, 'monto_inicial debe ser un entero mayor o igual a 0.');
  }
  return { montoInicial: body.monto_inicial };
}

function validarCierre(body = {}) {
  if (!Array.isArray(body.conteo) || body.conteo.length === 0) {
    throw new ApiError(400, 'Debe incluir el conteo de cierre.');
  }
  const vistos = new Set();
  const conteo = body.conteo.map((c, i) => {
    if (!c || typeof c !== 'object') throw new ApiError(400, `El conteo ${i + 1} es inválido.`);
    if (!TIPOS_PAGO.includes(c.tipo_pago)) {
      throw new ApiError(400, `tipo_pago debe ser uno de: ${TIPOS_PAGO.join(', ')}.`);
    }
    if (vistos.has(c.tipo_pago)) {
      throw new ApiError(400, `El tipo de pago '${c.tipo_pago}' está repetido en el conteo.`);
    }
    vistos.add(c.tipo_pago);
    if (!esEnteroNoNegativo(c.monto_contado)) {
      throw new ApiError(400, `El monto contado de '${c.tipo_pago}' debe ser un entero mayor o igual a 0.`);
    }
    return { tipoPago: c.tipo_pago, montoContado: c.monto_contado };
  });
  const faltantes = TIPOS_PAGO.filter((t) => !vistos.has(t));
  if (faltantes.length > 0) {
    throw new ApiError(400, `Debe incluir el conteo de los tres tipos de pago: ${TIPOS_PAGO.join(', ')}.`);
  }
  if (body.observaciones !== undefined && typeof body.observaciones !== 'string') {
    throw new ApiError(400, 'observaciones debe ser texto.');
  }
  return { conteo, observaciones: body.observaciones };
}

function validarMovimiento(body = {}, archivo) {
  if (!TIPOS_MOV.includes(body.tipo)) {
    throw new ApiError(400, `tipo debe ser uno de: ${TIPOS_MOV.join(', ')}.`);
  }
  const tipoPago = body.tipo_pago === undefined ? 'efectivo' : body.tipo_pago;
  if (!TIPOS_PAGO.includes(tipoPago)) {
    throw new ApiError(400, `tipo_pago debe ser uno de: ${TIPOS_PAGO.join(', ')}.`);
  }
  // multipart/form-data manda los campos como texto; JSON ya los manda como número.
  const monto = typeof body.monto === 'string' ? Number(body.monto) : body.monto;
  if (!esEnteroPositivo(monto)) {
    throw new ApiError(400, 'El monto debe ser un entero positivo.');
  }
  if (body.descripcion !== undefined && typeof body.descripcion !== 'string') {
    throw new ApiError(400, 'descripcion debe ser texto.');
  }
  if (archivo && body.tipo !== 'gasto') {
    throw new ApiError(400, 'Solo un gasto puede llevar un comprobante adjunto.');
  }
  if (archivo && !archivo.size) {
    throw new ApiError(400, 'El adjunto está vacío.');
  }
  return { tipo: body.tipo, tipoPago, monto, descripcion: body.descripcion, adjunto: archivo };
}

module.exports = { validarApertura, validarCierre, validarMovimiento };
