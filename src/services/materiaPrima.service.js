'use strict';

const { withTransaction } = require('../config/db');
const materiaPrimaModel = require('../models/materiaPrima.model');
const movimientoModel = require('../models/movimientoMateriaPrima.model');
const trazabilidad = require('../models/trazabilidad.model');
const avisoService = require('./avisoStockMateriaPrima.service');
const ApiError = require('../utils/apiError');

async function listar(filtros) {
  return materiaPrimaModel.listar(filtros);
}

async function obtener(id) {
  const materiaPrima = await materiaPrimaModel.buscarPorId(id);
  if (!materiaPrima) throw new ApiError(404, 'Materia prima no encontrada.');
  return materiaPrima;
}

async function crear(datos, actorId) {
  // Crea la materia prima y registra el ingreso de stock inicial en una sola transacción.
  const materiaPrima = await withTransaction(async (client) => {
    const exec = (text, params) => client.query(text, params);
    const creada = await materiaPrimaModel.crear(datos, exec);
    if (creada.stock > 0) {
      await movimientoModel.registrar(
        { materiaPrimaId: creada.id, usuarioId: actorId, tipo: 'ingreso', cantidad: creada.stock, motivo: 'Stock inicial' },
        exec
      );
    }
    return creada;
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'crear', entidad: 'materias_primas', entidadId: materiaPrima.id,
    detalle: `Creó la materia prima "${materiaPrima.nombre}"`,
  });
  await avisoService.evaluar(materiaPrima);
  return materiaPrima;
}

async function actualizar(id, cambios, actorId) {
  await obtener(id); // 404 si no existe
  const materiaPrima = await materiaPrimaModel.actualizar(id, cambios);
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'modificar', entidad: 'materias_primas', entidadId: id,
    detalle: `Modificó la materia prima "${materiaPrima.nombre}"`,
  });
  // El stock_minimo pudo cambiar, así que se re-evalúa el aviso.
  await avisoService.evaluar(materiaPrima);
  return materiaPrima;
}

/**
 * Ajusta el stock de una materia prima: registra el movimiento con el usuario
 * responsable y el motivo, de forma atómica. A diferencia de productos, el stock
 * puede quedar negativo — nunca se bloquea.
 */
async function ajustarStock(id, { cantidad, motivo }, actorId) {
  await obtener(id); // 404 si no existe
  const tipo = cantidad >= 0 ? 'ingreso' : 'ajuste';

  const materiaPrima = await withTransaction(async (client) => {
    const exec = (text, params) => client.query(text, params);
    const actualizada = await materiaPrimaModel.ajustarStock(id, cantidad, exec);
    await movimientoModel.registrar({ materiaPrimaId: id, usuarioId: actorId, tipo, cantidad, motivo }, exec);
    return actualizada;
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'ajustar_stock', entidad: 'materias_primas', entidadId: id,
    detalle: `Ajustó el stock de "${materiaPrima.nombre}" en ${cantidad} (motivo: ${motivo || 'sin motivo'})`,
  });
  await avisoService.evaluar(materiaPrima);
  return materiaPrima;
}

async function historialStock(id, paginacion) {
  await obtener(id);
  return movimientoModel.listarPorMateriaPrima(id, paginacion);
}

module.exports = { listar, obtener, crear, actualizar, ajustarStock, historialStock };
