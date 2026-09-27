'use strict';

// Límite de intentos fallidos de login por correo, en memoria (un solo proceso).
// Protege sobre todo los PIN de 4 dígitos de las estaciones. Se reinicia al
// reiniciar el backend.
const MAX_INTENTOS = 5;
const VENTANA_MS = 15 * 60 * 1000;

const intentos = new Map(); // correo normalizado -> { cuenta, desde }

const clave = (correo) => String(correo).trim().toLowerCase();

function bloqueado(correo, ahora = Date.now()) {
  const k = clave(correo);
  const r = intentos.get(k);
  if (!r) return false;
  if (ahora - r.desde > VENTANA_MS) {
    intentos.delete(k);
    return false;
  }
  return r.cuenta >= MAX_INTENTOS;
}

function registrarFallo(correo, ahora = Date.now()) {
  const k = clave(correo);
  const r = intentos.get(k);
  if (!r || ahora - r.desde > VENTANA_MS) intentos.set(k, { cuenta: 1, desde: ahora });
  else r.cuenta += 1;
}

// Sin argumento limpia todo (útil en tests).
function reiniciar(correo) {
  if (correo === undefined) intentos.clear();
  else intentos.delete(clave(correo));
}

module.exports = { bloqueado, registrarFallo, reiniciar, MAX_INTENTOS, VENTANA_MS };
