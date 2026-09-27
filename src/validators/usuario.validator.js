'use strict';

const ApiError = require('../utils/apiError');
const { ROLES, PIN_RE, esRolEstacion } = require('../utils/roles');

const ESTADOS = ['activo', 'inactivo'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 6;

// Los roles de estación usan un PIN de 4 a 6 dígitos; el resto, una contraseña de 6+.
function validarPasswordParaRol(password, rol) {
  if (esRolEstacion(rol)) {
    if (typeof password !== 'string' || !PIN_RE.test(password)) {
      throw new ApiError(400, 'El PIN debe tener entre 4 y 6 dígitos.');
    }
    return;
  }
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) {
    throw new ApiError(400, `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`);
  }
}

function validarLogin(body = {}) {
  const correo = typeof body.correo === 'string' ? body.correo.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!correo || !password) {
    throw new ApiError(400, 'Correo y contraseña son obligatorios.');
  }
  return { correo, password };
}

function validarCrear(body = {}) {
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const correo = typeof body.correo === 'string' ? body.correo.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!nombre) throw new ApiError(400, 'El nombre es obligatorio.');
  if (!EMAIL_RE.test(correo)) throw new ApiError(400, 'El correo no es válido.');
  if (!ROLES.includes(body.rol)) {
    throw new ApiError(400, `El rol debe ser uno de: ${ROLES.join(', ')}.`);
  }
  validarPasswordParaRol(password, body.rol);
  if (body.estado !== undefined && !ESTADOS.includes(body.estado)) {
    throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
  }

  return { nombre, correo, password, rol: body.rol, estado: body.estado };
}

function validarActualizar(body = {}) {
  const cambios = {};

  if (body.nombre !== undefined) {
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    if (!nombre) throw new ApiError(400, 'El nombre no puede estar vacío.');
    cambios.nombre = nombre;
  }
  if (body.rol !== undefined) {
    if (!ROLES.includes(body.rol)) throw new ApiError(400, `El rol debe ser uno de: ${ROLES.join(', ')}.`);
    cambios.rol = body.rol;
  }
  if (body.estado !== undefined) {
    if (!ESTADOS.includes(body.estado)) throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    cambios.estado = body.estado;
  }
  if (body.password !== undefined) {
    if (typeof body.password !== 'string' || body.password.length === 0) {
      throw new ApiError(400, 'La contraseña no puede estar vacía.');
    }
    cambios.password = body.password;
  }

  if (Object.keys(cambios).length === 0) {
    throw new ApiError(400, 'No se enviaron cambios para actualizar.');
  }
  return cambios;
}

module.exports = { validarLogin, validarCrear, validarActualizar, validarPasswordParaRol };
