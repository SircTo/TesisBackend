'use strict';

const ApiError = require('../utils/apiError');

const TIPOS_PAGO = ['efectivo', 'tarjeta', 'transferencia'];
const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;
const esEnteroNoNegativo = (v) => Number.isInteger(v) && v >= 0;

function validarCrear(body = {}) {
  if (!esEnteroPositivo(body.comanda_id)) {
    throw new ApiError(400, 'comanda_id debe ser un entero positivo.');
  }
  if (!Array.isArray(body.pagos) || body.pagos.length === 0) {
    throw new ApiError(400, 'Debe incluir al menos un pago.');
  }
  const pagos = body.pagos.map((p, i) => {
    if (!p || typeof p !== 'object') throw new ApiError(400, `El pago ${i + 1} es inválido.`);
    if (!TIPOS_PAGO.includes(p.tipo_pago)) {
      throw new ApiError(400, `tipo_pago debe ser uno de: ${TIPOS_PAGO.join(', ')}.`);
    }
    const monto = p.monto === undefined ? 0 : p.monto;
    const propina = p.propina === undefined ? 0 : p.propina;
    if (!esEnteroNoNegativo(monto)) {
      throw new ApiError(400, `El monto del pago ${i + 1} debe ser un entero mayor o igual a 0.`);
    }
    if (!esEnteroNoNegativo(propina)) {
      throw new ApiError(400, `La propina del pago ${i + 1} debe ser un entero mayor o igual a 0.`);
    }
    if (monto + propina <= 0) {
      throw new ApiError(400, `El pago ${i + 1} no puede ser cero (monto + propina debe ser mayor a 0).`);
    }
    return { tipoPago: p.tipo_pago, monto, propina };
  });
  return { comandaId: body.comanda_id, pagos };
}

module.exports = { validarCrear };
