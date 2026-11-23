'use strict';

const ApiError = require('./apiError');
const ZONA = 'America/Santiago';

const formateador = new Intl.DateTimeFormat('sv-SE', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

// Un instante (Date o texto ISO) en la hora local de Santiago, 'YYYY-MM-DD HH:MI:SS'.
function horaChile(instante) {
  const fecha = instante instanceof Date ? instante : new Date(instante);
  const p = Object.fromEntries(formateador.formatToParts(fecha).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

// Hora actual en Santiago, sin depender de la zona de la máquina.
const ahoraChile = () => horaChile(new Date());

const aUtc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

function sumarDias(iso, n) {
  const d = new Date(aUtc(iso));
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const diasEntre = (desde, hasta) => Math.round((aUtc(hasta) - aUtc(desde)) / 86400000) + 1;

function granularidadPara(dias) {
  if (dias <= 1) return 'hora';
  if (dias <= 31) return 'dia';
  if (dias <= 184) return 'semana';
  return 'mes';
}

// Resuelve el período actual, el anterior equivalente y la granularidad del panel.
// Los timestamps son locales (Chile) y el fin es exclusivo.
function resolverPeriodo({ desde, hasta, ahora }) {
  const hoy = ahora.slice(0, 10);
  if (desde > hoy) throw new ApiError(400, 'desde no puede ser posterior a hoy.');
  const hastaEfectivo = hasta > hoy ? hoy : hasta;
  const dias = diasEntre(desde, hastaEfectivo);
  const incluyeHoy = hastaEfectivo === hoy;

  const anteriorDesde = sumarDias(desde, -dias);
  const anteriorHasta = sumarDias(desde, -1);
  const hora = ahora.slice(11);

  const fin = incluyeHoy ? ahora : `${sumarDias(hastaEfectivo, 1)} 00:00:00`;
  const anteriorFin = incluyeHoy
    ? `${sumarDias(hoy, -dias)} ${hora}`
    : `${sumarDias(anteriorHasta, 1)} 00:00:00`;

  return {
    desde,
    hasta: hastaEfectivo,
    dias,
    incluyeHoy,
    granularidad: granularidadPara(dias),
    actual: { inicio: `${desde} 00:00:00`, fin },
    anterior: { inicio: `${anteriorDesde} 00:00:00`, fin: anteriorFin, desde: anteriorDesde, hasta: anteriorHasta },
  };
}

module.exports = { ahoraChile, horaChile, resolverPeriodo, diasEntre };
