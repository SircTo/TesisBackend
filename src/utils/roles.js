'use strict';

// Roles del sistema. Los de estación (pantallas KDS) entran con un PIN corto.
const ROLES = ['administrador', 'garzon', 'jefe_cocina', 'cocina', 'barra'];
const ROLES_ESTACION = ['cocina', 'barra'];
const PIN_RE = /^\d{4,6}$/;

function esRolEstacion(rol) {
  return ROLES_ESTACION.includes(rol);
}

module.exports = { ROLES, ROLES_ESTACION, PIN_RE, esRolEstacion };
