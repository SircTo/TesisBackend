'use strict';

const { withTransaction } = require('../config/db');
const ventaModel = require('../models/venta.model');
const pagoModel = require('../models/pago.model');
const detalleModel = require('../models/comandaDetalle.model');
const comandaModel = require('../models/comanda.model');
const mesaModel = require('../models/mesa.model');
const comandaService = require('./comanda.service');
const cajaModel = require('../models/caja.model');
const trazabilidad = require('../models/trazabilidad.model');
const ApiError = require('../utils/apiError');

const UNIQUE_VIOLATION = '23505';

async function obtener(id) {
  const venta = await ventaModel.buscarPorId(id);
  if (!venta) throw new ApiError(404, 'Venta no encontrada.');
  const pagos = await pagoModel.listarPorVenta(id);
  const items = await detalleModel.listarPorComanda(venta.comanda_id);
  return { ...venta, pagos, items };
}

// Página de ventas del lado del servidor (cada página consulta solo su porción).
async function listar({ mes = null, page = 1, pageSize = 20 } = {}) {
  const limit = pageSize;
  const offset = (page - 1) * pageSize;
  const [data, total] = await Promise.all([
    ventaModel.listar({ mes, limit, offset }),
    ventaModel.contar({ mes }),
  ]);
  return { data, total, page, pageSize };
}

/**
 * Registra la venta y el pago de una comanda entregada (RF_19, RF_20, RF_21).
 * Los montos de la venta se calculan en el servidor a partir de la comanda.
 */
async function crear(datos, actorId) {
  const comanda = await comandaModel.buscarPorId(datos.comandaId);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (comanda.estado !== 'entregada') {
    throw new ApiError(409, 'Solo se puede cobrar una comanda entregada.');
  }

  const cajaAbierta = await cajaModel.buscarSesionAbierta();
  if (!cajaAbierta) {
    throw new ApiError(409, 'Debe haber una caja abierta para cobrar.');
  }

  // Totales calculados desde la comanda (no se confía en el cliente).
  const { resumen } = await comandaService.obtener(datos.comandaId);
  const sumaConsumo = datos.pagos.reduce((suma, p) => suma + p.monto, 0);
  if (sumaConsumo !== resumen.total) {
    throw new ApiError(
      400,
      `El consumo pagado (${sumaConsumo}) no coincide con el total de la comanda (${resumen.total}).`
    );
  }
  const propina = datos.pagos.reduce((suma, p) => suma + p.propina, 0);
  const total = resumen.total + propina;

  let venta;
  try {
    venta = await withTransaction(async (client) => {
      const exec = (t, p) => client.query(t, p);
      const v = await ventaModel.crear(
        {
          comandaId: datos.comandaId,
          usuarioId: actorId,
          subtotal: resumen.subtotal,
          descuentoTotal: resumen.descuento_tipo_cliente,
          propina,
          total,
          cajaSesionId: cajaAbierta.id,
        },
        exec
      );
      for (const pago of datos.pagos) {
        await pagoModel.crear(
          { ventaId: v.id, tipoPago: pago.tipoPago, monto: pago.monto, propina: pago.propina },
          exec
        );
      }
      await detalleModel.grabarCostos(datos.comandaId, exec);
      // estadoEsperado='entregada' evita cobrar una comanda a la que, entre la
      // lectura de arriba y este punto, se le agregó un ítem sin enviar (lo que
      // la habría devuelto a 'en_preparacion').
      const actualizada = await comandaModel.cambiarEstado(datos.comandaId, 'pagada', exec, 'entregada');
      if (!actualizada) {
        throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba el cobro; volvé a intentarlo.');
      }
      await mesaModel.cambiarEstado(comanda.mesa_id, 'libre', exec);
      return v;
    });
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) throw new ApiError(409, 'La comanda ya fue cobrada.');
    throw err;
  }

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'registrar', entidad: 'ventas', entidadId: venta.id,
    detalle: `Registró la venta de la comanda #${datos.comandaId} (total ${venta.total}, propina ${propina})`,
  });
  return obtener(venta.id);
}

module.exports = { obtener, listar, crear };
