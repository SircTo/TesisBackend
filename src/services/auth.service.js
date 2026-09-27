'use strict';

const usuarioModel = require('../models/usuario.model');
const { compararPassword } = require('../utils/password');
const { firmarToken } = require('../utils/jwt');
const { esRolEstacion } = require('../utils/roles');
const limiteLogin = require('../utils/limiteLogin');
const env = require('../config/env');
const ApiError = require('../utils/apiError');

/**
 * Valida credenciales y devuelve un token JWT junto con los datos públicos
 * del usuario (RF_01). Tras 5 fallos seguidos con un correo, lo bloquea 15 min.
 */
async function login(correo, password) {
  if (limiteLogin.bloqueado(correo)) {
    throw new ApiError(429, 'Demasiados intentos. Espera unos minutos.');
  }
  // El intento se reserva antes del primer await: así una ráfaga de solicitudes
  // en paralelo ya ve los fallos anteriores y no se salta el límite. Un login
  // exitoso lo reinicia más abajo.
  limiteLogin.registrarFallo(correo);

  const usuario = await usuarioModel.buscarPorCorreo(correo);
  // Mismo mensaje para correo inexistente o contraseña incorrecta (no revelar cuál falló).
  if (!usuario) {
    throw new ApiError(401, 'Correo o contraseña incorrectos.');
  }
  if (usuario.estado !== 'activo') throw new ApiError(403, 'La cuenta está inactiva.');

  const passwordOk = await compararPassword(password, usuario.password_hash);
  if (!passwordOk) {
    throw new ApiError(401, 'Correo o contraseña incorrectos.');
  }
  limiteLogin.reiniciar(correo);

  const expiresIn = esRolEstacion(usuario.rol) ? env.jwt.expiresInEstacion : env.jwt.expiresIn;
  const token = firmarToken({ id: usuario.id, rol: usuario.rol, nombre: usuario.nombre }, expiresIn);
  return {
    token,
    usuario: {
      id: usuario.id,
      nombre: usuario.nombre,
      correo: usuario.correo,
      rol: usuario.rol,
    },
  };
}

module.exports = { login };
