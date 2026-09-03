'use strict';

const { withTransaction } = require('../config/db');
const zonaModel = require('../models/zona.model');
const mesaModel = require('../models/mesa.model');
const trazabilidad = require('../models/trazabilidad.model');
const ApiError = require('../utils/apiError');

async function listar() {
  return zonaModel.listar();
}

async function obtener(id) {
  const zona = await zonaModel.buscarPorId(id);
  if (!zona) throw new ApiError(404, 'Zona no encontrada.');
  return zona;
}

async function crear(datos, actorId) {
  const zona = await zonaModel.crear(datos);
  await trazabilidad.registrar({
    usuarioId: actorId,
    accion: 'crear',
    entidad: 'zonas',
    entidadId: zona.id,
    detalle: `Creó la zona "${zona.nombre}"`,
  });
  return zona;
}

// Desactivar una zona apaga en cascada todas sus mesas, pero solo si ninguna
// está abierta (ocupada o pagando); si alguna lo está, se rechaza el cambio
// completo (la zona sigue activa) y se informa cuáles mesas lo impiden.
// Activar una zona reactiva en cascada todas sus mesas.
async function actualizar(id, cambios, actorId) {
  const actual = await obtener(id); // 404 si no existe

  if (cambios.estado === 'inactivo' && actual.estado !== 'inactivo') {
    const mesas = await mesaModel.listar(id);
    const abiertas = mesas.filter((m) => m.estado !== 'libre');
    if (abiertas.length > 0) {
      const detalle = abiertas.map((m) => `#${m.numero} (${m.estado})`).join(', ');
      throw new ApiError(409, `No se puede desactivar la zona: hay mesas abiertas (${detalle}).`);
    }
    const zona = await withTransaction(async (client) => {
      const exec = (t, p) => client.query(t, p);
      await mesaModel.desactivarTodasDeZona(id, exec);
      return zonaModel.actualizar(id, cambios, exec);
    });
    await trazabilidad.registrar({
      usuarioId: actorId,
      accion: 'modificar',
      entidad: 'zonas',
      entidadId: id,
      detalle: `Desactivó la zona "${zona.nombre}" (y sus mesas)`,
    });
    return zona;
  }

  if (cambios.estado === 'activo' && actual.estado !== 'activo') {
    const zona = await withTransaction(async (client) => {
      const exec = (t, p) => client.query(t, p);
      await mesaModel.activarTodasDeZona(id, exec);
      return zonaModel.actualizar(id, cambios, exec);
    });
    await trazabilidad.registrar({
      usuarioId: actorId,
      accion: 'modificar',
      entidad: 'zonas',
      entidadId: id,
      detalle: `Activó la zona "${zona.nombre}" (y sus mesas)`,
    });
    return zona;
  }

  const zona = await zonaModel.actualizar(id, cambios);
  await trazabilidad.registrar({
    usuarioId: actorId,
    accion: 'modificar',
    entidad: 'zonas',
    entidadId: id,
    detalle: `Modificó la zona "${zona.nombre}"`,
  });
  return zona;
}

module.exports = { listar, obtener, crear, actualizar };
