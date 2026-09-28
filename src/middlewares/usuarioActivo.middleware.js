'use strict';

const usuarioModel = require('../models/usuario.model');

/**
 * Verifica en la base que el usuario del token siga activo. Las pantallas de
 * estación tienen tokens de 30 días: desactivar al usuario debe cortar el acceso
 * sin esperar a que el token venza. Lo mismo al cambiarle el rol: el token viejo
 * trae el rol anterior y deja de servir.
 */
async function exigirUsuarioActivo(req, res, next) {
  try {
    const usuario = await usuarioModel.buscarPorId(req.user.id);
    if (!usuario || usuario.estado !== 'activo' || usuario.rol !== req.user.rol) {
      return res.status(401).json({ message: 'La sesión ya no es válida.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { exigirUsuarioActivo };
