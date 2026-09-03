'use strict';

const { withTransaction } = require('../config/db');
const cajaModel = require('../models/caja.model');
const comandaModel = require('../models/comanda.model');
const trazabilidad = require('../models/trazabilidad.model');
const ApiError = require('../utils/apiError');

const UNIQUE_VIOLATION = '23505';
const TIPOS = ['efectivo', 'tarjeta', 'transferencia'];
const porTipoVacio = () => ({ efectivo: 0, tarjeta: 0, transferencia: 0 });

// Arma la estructura de arqueo a partir de las filas agregadas de la BD.
// conteoRows vacío => arqueo "corriente" (sin contado ni diferencia).
function construirArqueo(sesion, pagosRows, movsRows, conteoRows) {
  const ventas = porTipoVacio();
  const propinas = porTipoVacio();
  for (const r of pagosRows) {
    ventas[r.tipo_pago] = Number(r.ventas);
    propinas[r.tipo_pago] = Number(r.propinas);
  }
  const gastos = porTipoVacio();
  const retiros = porTipoVacio();
  for (const r of movsRows) {
    const dest = r.tipo === 'gasto' ? gastos : retiros;
    dest[r.tipo_pago] = Number(r.total);
  }
  const contado = porTipoVacio();
  for (const c of conteoRows) contado[c.tipo_pago] = Number(c.monto_contado);

  const ingresos = porTipoVacio();
  const egresos = porTipoVacio();
  const teorico = porTipoVacio();
  const diferencia = porTipoVacio();
  for (const t of TIPOS) {
    ingresos[t] = ventas[t] + propinas[t];
    egresos[t] = gastos[t] + retiros[t];
    const inicial = t === 'efectivo' ? Number(sesion.monto_inicial) : 0;
    teorico[t] = inicial + ingresos[t] - egresos[t];
    diferencia[t] = contado[t] - teorico[t];
  }
  const sum = (o) => TIPOS.reduce((s, t) => s + o[t], 0);
  const tieneConteo = conteoRows.length > 0;

  return {
    numero: sesion.id,
    apertura: {
      fecha: sesion.apertura_at,
      responsable_id: sesion.apertura_usuario_id,
      monto_inicial: Number(sesion.monto_inicial),
    },
    cierre: sesion.cierre_at
      ? { fecha: sesion.cierre_at, responsable_id: sesion.cierre_usuario_id }
      : null,
    ingresos: {
      total: sum(ingresos),
      ventas: { total: sum(ventas), por_tipo: ventas },
      propinas: { total: sum(propinas), por_tipo: propinas },
      por_tipo: ingresos,
    },
    egresos: {
      total: sum(egresos),
      gastos: { total: sum(gastos), por_tipo: gastos },
      retiros: { total: sum(retiros), por_tipo: retiros },
      por_tipo: egresos,
    },
    teorico: { total: sum(teorico), por_tipo: teorico },
    contado: tieneConteo ? { total: sum(contado), por_tipo: contado } : null,
    diferencia: tieneConteo ? { total: sum(diferencia), por_tipo: diferencia } : null,
    observaciones: sesion.observaciones || null,
  };
}

async function abrir({ montoInicial }, actorId) {
  const abierta = await cajaModel.buscarSesionAbierta();
  if (abierta) throw new ApiError(409, 'Ya hay una caja abierta.');
  let sesion;
  try {
    sesion = await cajaModel.crearSesion({ montoInicial, aperturaUsuarioId: actorId }, undefined);
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) throw new ApiError(409, 'Ya hay una caja abierta.');
    throw err;
  }
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'registrar', entidad: 'cajas_sesion', entidadId: sesion.id,
    detalle: `Abrió la caja #${sesion.id} con monto inicial ${montoInicial}`,
  });
  return sesion;
}

async function actual() {
  const abierta = await cajaModel.buscarSesionAbierta();
  if (!abierta) return { sesion: null, ultimoCierre: await obtenerUltimoCierre() };
  const [pagos, movs] = await Promise.all([
    cajaModel.resumenPagos(abierta.id),
    cajaModel.resumenMovimientos(abierta.id),
  ]);
  return { sesion: abierta, arqueo: construirArqueo(abierta, pagos, movs, []) };
}

// Efectivo contado en el último cierre (para comparar al abrir la siguiente
// sesión y decidir si abrir con el mismo monto u otro). null si nunca se ha
// cerrado una caja.
async function obtenerUltimoCierre() {
  const [ultima] = await cajaModel.listarSesiones({ limit: 1, offset: 0 });
  if (!ultima || ultima.estado !== 'cerrada') return null;
  const conteo = await cajaModel.listarConteo(ultima.id);
  const efectivo = conteo.find((c) => c.tipo_pago === 'efectivo');
  return {
    numero: ultima.id,
    cierre_at: ultima.cierre_at,
    monto_contado_efectivo: efectivo ? Number(efectivo.monto_contado) : null,
  };
}

async function listar({ page = 1, pageSize = 20 } = {}) {
  const limit = pageSize;
  const offset = (page - 1) * pageSize;
  const [data, total] = await Promise.all([
    cajaModel.listarSesiones({ limit, offset }),
    cajaModel.contarSesiones(),
  ]);
  return { data, total, page, pageSize };
}

async function registrarMovimiento({ tipo, tipoPago, monto, descripcion, adjunto }, actorId) {
  const abierta = await cajaModel.buscarSesionAbierta();
  if (!abierta) throw new ApiError(409, 'No hay una caja abierta.');
  const mov = await cajaModel.crearMovimiento({
    sesionId: abierta.id, tipo, tipoPago, monto, descripcion, usuarioId: actorId, adjunto,
  });
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'registrar', entidad: 'caja_movimientos', entidadId: mov.id,
    detalle: `Registró un ${tipo} de ${monto} (${tipoPago}) en la caja #${abierta.id}`,
  });
  return mov;
}

async function arqueo(id) {
  const sesion = await cajaModel.buscarPorId(id);
  if (!sesion) throw new ApiError(404, 'Arqueo no encontrado.');
  const [pagos, movs, conteo] = await Promise.all([
    cajaModel.resumenPagos(id),
    cajaModel.resumenMovimientos(id),
    cajaModel.listarConteo(id),
  ]);
  return construirArqueo(sesion, pagos, movs, conteo);
}

async function listarMovimientos(id) {
  const sesion = await cajaModel.buscarPorId(id);
  if (!sesion) throw new ApiError(404, 'Sesión de caja no encontrada.');
  return cajaModel.listarMovimientos(id);
}

async function obtenerAdjuntoMovimiento(movimientoId) {
  const adjunto = await cajaModel.buscarAdjunto(movimientoId);
  if (!adjunto) throw new ApiError(404, 'Este movimiento no tiene un comprobante adjunto.');
  return adjunto;
}

async function cerrar({ conteo, observaciones }, actorId) {
  const abierta = await cajaModel.buscarSesionAbierta();
  if (!abierta) throw new ApiError(409, 'No hay una caja abierta para cerrar.');

  const pendientes = await comandaModel.contarActivas();
  if (pendientes > 0) {
    throw new ApiError(
      409,
      `Hay ${pendientes} comanda(s) sin cobrar. Cóbralas o anúlalas antes de cerrar la caja.`
    );
  }

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    for (const c of conteo) {
      await cajaModel.crearConteo(
        { sesionId: abierta.id, tipoPago: c.tipoPago, montoContado: c.montoContado },
        exec
      );
    }
    await cajaModel.cerrarSesion(
      { id: abierta.id, cierreUsuarioId: actorId, observaciones },
      exec
    );
  });
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'registrar', entidad: 'cajas_sesion', entidadId: abierta.id,
    detalle: `Cerró la caja #${abierta.id}`,
  });
  return arqueo(abierta.id);
}

module.exports = {
  abrir, actual, listar, registrarMovimiento, listarMovimientos, cerrar, arqueo, construirArqueo,
  obtenerAdjuntoMovimiento,
};
