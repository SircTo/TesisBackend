'use strict';

const { query } = require('../config/db');

// Piezas comunes a los modelos de los paneles de reportes.
// Todas las consultas reciben el rango como $1 = inicio y $2 = fin: timestamps
// locales de Chile, fin exclusivo.

const ZONA = 'America/Santiago';
const local = (col) => `(${col} AT TIME ZONE '${ZONA}')`;
const enRango = (col) => `${local(col)} >= $1::timestamp AND ${local(col)} < $2::timestamp`;
// Día local 'YYYY-MM-DD' (desgloses por fecha del export).
const diaLocal = (col) => `to_char(${local(col)}, 'YYYY-MM-DD')`;

// Las sumas de montos se piden como bigint (un rango de 2 años puede pasar el
// máximo de integer) y pg las entrega como texto: se pasan a número aquí.
const aNumeros = (fila, campos) => {
  const r = { ...fila };
  campos.forEach((c) => { r[c] = Number(r[c]); });
  return r;
};
const filasConMontos = async (sql, params, campos = ['monto']) => {
  const { rows } = await query(sql, params);
  return rows.map((f) => aNumeros(f, campos));
};

const GRANULARIDADES = {
  hora: { unidad: 'hour', formato: 'YYYY-MM-DD HH24:00' },
  dia: { unidad: 'day', formato: 'YYYY-MM-DD' },
  semana: { unidad: 'week', formato: 'YYYY-MM-DD' },
  mes: { unidad: 'month', formato: 'YYYY-MM-DD' },
};

// Evoluciones: los parámetros $3 a $5 son la unidad de date_trunc, el intervalo
// del generate_series y el formato de la etiqueta.
const paramsSerie = ({ inicio, fin }, granularidad) => {
  const { unidad, formato } = GRANULARIDADES[granularidad];
  return [inicio, fin, unidad, `1 ${unidad}`, formato];
};

// Serie completa de buckets del período (b). Las semanas parten el lunes.
const SERIE = `serie AS (
       SELECT b
       FROM generate_series(date_trunc($3::text, $1::timestamp), $2::timestamp, $4::interval) AS b
       WHERE b < $2::timestamp
     )`;

const bucket = (col) => `date_trunc($3::text, ${local(col)})`;

// Con semana o mes el primer bucket puede partir antes del inicio (date_trunc):
// la etiqueta se acota al inicio para no mostrar días fuera del período.
const etiqueta = (b) => `to_char(GREATEST(${b}, $1::timestamp), $5::text)`;

module.exports = { local, enRango, diaLocal, aNumeros, filasConMontos, paramsSerie, SERIE, bucket, etiqueta };
