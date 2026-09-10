'use strict';

const configModel = require('../models/configuracionMateriaPrima.model');
const trazabilidad = require('../models/trazabilidad.model');

async function obtener() {
  return configModel.obtener();
}

async function actualizar(descuentaAutomatico, actorId) {
  const config = await configModel.actualizar(descuentaAutomatico, actorId);
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'modificar', entidad: 'configuracion_materia_prima', entidadId: null,
    detalle: `Cambió el descuento automático de materia prima a ${descuentaAutomatico ? 'activado' : 'desactivado'}`,
  });
  return config;
}

module.exports = { obtener, actualizar };
