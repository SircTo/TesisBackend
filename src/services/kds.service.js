'use strict';

const kdsModel = require('../models/kds.model');
const ApiError = require('../utils/apiError');

const ESTADOS_ACTIVOS = ['en_preparacion', 'entregada'];
// Área fija de cada rol de estación; jefe de cocina y administrador ven ambas.
const AREA_DEL_ROL = { cocina: 'cocina', barra: 'barra' };

function verificarArea(rol, area) {
  const propia = AREA_DEL_ROL[rol];
  if (propia && propia !== area) throw new ApiError(403, 'No tienes acceso a esa estación.');
}

function agruparPendientes(filas) {
  const envios = [];
  const porId = new Map();
  for (const f of filas) {
    let envio = porId.get(f.envio_id);
    if (!envio) {
      envio = {
        envio_id: f.envio_id, numero: f.numero, comanda_id: f.comanda_id, created_at: f.created_at,
        mesa_numero: f.mesa_numero, zona_nombre: f.zona_nombre, garzon_nombre: f.garzon_nombre, items: [],
      };
      porId.set(f.envio_id, envio);
      envios.push(envio);
    }
    envio.items.push({ id: f.id, producto_nombre: f.producto_nombre, cantidad: f.cantidad, observaciones: f.observaciones });
  }
  return envios;
}

async function listar(area, rol) {
  verificarArea(rol, area);
  const [filas, recientes] = await Promise.all([kdsModel.listarPendientes(area), kdsModel.listarRecientes(area)]);
  return { pendientes: agruparPendientes(filas), recientes };
}

async function marcarItem(itemId, listo, rol) {
  const item = await kdsModel.buscarItem(itemId);
  if (!item) throw new ApiError(404, 'Producto no encontrado.');
  verificarArea(rol, item.area);
  if (item.envio_id === null) throw new ApiError(409, 'Ese producto aún no se envía.');
  if (item.entregado) throw new ApiError(409, 'Ese producto ya fue entregado.');
  if (!ESTADOS_ACTIVOS.includes(item.comanda_estado)) {
    throw new ApiError(409, 'La comanda ya no está en preparación.');
  }
  const actualizado = await kdsModel.marcarListo(itemId, listo);
  if (!actualizado) throw new ApiError(409, 'Ese producto ya fue entregado.');
  return actualizado;
}

async function marcarEnvio(envioId, area, rol) {
  verificarArea(rol, area);
  const envio = await kdsModel.buscarEnvio(envioId);
  if (!envio) throw new ApiError(404, 'Envío no encontrado.');
  if (!ESTADOS_ACTIVOS.includes(envio.comanda_estado)) {
    throw new ApiError(409, 'La comanda ya no está en preparación.');
  }
  const marcados = await kdsModel.marcarEnvioListo(envioId, area);
  return { marcados };
}

module.exports = { listar, marcarItem, marcarEnvio };
