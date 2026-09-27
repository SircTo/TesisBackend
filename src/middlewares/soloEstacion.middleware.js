'use strict';

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { esRolEstacion } = require('../utils/roles');

/**
 * Las cuentas de estación (cocina, barra) solo pueden usar su pantalla KDS.
 * Se monta en routes/index.js después de /health, /auth y /kds, así que corre
 * para todo lo demás. Solo decodifica el token para conocer el rol: si falta o
 * es inválido deja pasar, y el `authenticate` de cada router responde el 401.
 */
function bloquearRolesEstacion(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next();

  let payload;
  try {
    payload = jwt.verify(token, env.jwt.secret);
  } catch (err) {
    return next();
  }
  if (esRolEstacion(payload.rol)) {
    return res.status(403).json({ message: 'Esta cuenta solo puede usar la pantalla de su estación.' });
  }
  return next();
}

module.exports = { bloquearRolesEstacion };
