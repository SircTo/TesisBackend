'use strict';

const { query } = require('../config/db');

// Consultas de la pestaña Ventas del panel de reportes.
// Todas reciben r = { inicio, fin }: timestamps locales de Chile, fin exclusivo.
// Solo cuentan comandas pagadas (con fila en ventas), salvo las anulaciones.
// El monto de los gráficos es la venta neta: subtotal (ya con descuento por línea)
// menos el descuento por tipo de cliente. La propina nunca es venta.

const ZONA = 'America/Santiago';
const local = (col) => `(${col} AT TIME ZONE '${ZONA}')`;
const enRango = (col) => `${local(col)} >= $1::timestamp AND ${local(col)} < $2::timestamp`;
const NETO = 'v.subtotal - v.descuento_total';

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

// Indicadores del período. Las líneas se agregan por comanda (LATERAL) antes de
// unirse a ventas, para no multiplicar las filas de ventas por sus líneas.
async function totales({ inicio, fin }) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(l.brutas), 0)::bigint AS brutas,
            (COALESCE(SUM(l.brutas), 0) - COALESCE(SUM(${NETO}), 0))::bigint AS descuentos,
            COALESCE(SUM(${NETO}), 0)::bigint AS netas,
            COUNT(*)::int AS cantidad,
            COALESCE(SUM(l.productos), 0)::bigint AS productos
     FROM ventas v
     CROSS JOIN LATERAL (
       SELECT SUM(cd.cantidad * cd.precio_unitario) AS brutas, SUM(cd.cantidad) AS productos
       FROM comanda_detalle cd
       WHERE cd.comanda_id = v.comanda_id
     ) l
     WHERE ${enRango('v.created_at')}`,
    [inicio, fin]
  );
  return aNumeros(rows[0], ['brutas', 'descuentos', 'netas', 'productos']);
}

// Evolución por hora/día/semana/mes. La serie completa de buckets sale de
// generate_series y los buckets sin ventas quedan en 0. Las semanas parten el lunes.
function evolucion({ inicio, fin }, granularidad) {
  const { unidad, formato } = GRANULARIDADES[granularidad];
  return filasConMontos(
    `WITH serie AS (
       SELECT b
       FROM generate_series(date_trunc($3::text, $1::timestamp), $2::timestamp, $4::interval) AS b
       WHERE b < $2::timestamp
     ),
     datos AS (
       SELECT date_trunc($3::text, ${local('v.created_at')}) AS b,
              SUM(${NETO}) AS monto, COUNT(*) AS cantidad
       FROM ventas v
       WHERE ${enRango('v.created_at')}
       GROUP BY 1
     )
     SELECT to_char(s.b, $5::text) AS etiqueta,
            COALESCE(d.monto, 0)::bigint AS monto,
            COALESCE(d.cantidad, 0)::int AS cantidad
     FROM serie s
     LEFT JOIN datos d ON d.b = s.b
     ORDER BY s.b`,
    [inicio, fin, unidad, `1 ${unidad}`, formato]
  );
}

// Siempre 7 filas, dia = ISODOW (1 = lunes ... 7 = domingo).
function porDiaSemana({ inicio, fin }) {
  return filasConMontos(
    `SELECT d.dia, COALESCE(x.monto, 0)::bigint AS monto, COALESCE(x.cantidad, 0)::int AS cantidad
     FROM generate_series(1, 7) AS d(dia)
     LEFT JOIN (
       SELECT EXTRACT(ISODOW FROM ${local('v.created_at')})::int AS dia,
              SUM(${NETO}) AS monto, COUNT(*) AS cantidad
       FROM ventas v
       WHERE ${enRango('v.created_at')}
       GROUP BY 1
     ) x ON x.dia = d.dia
     ORDER BY d.dia`,
    [inicio, fin]
  );
}

// Siempre 24 filas, hora 0..23.
function porHora({ inicio, fin }) {
  return filasConMontos(
    `SELECT h.hora, COALESCE(x.monto, 0)::bigint AS monto, COALESCE(x.cantidad, 0)::int AS cantidad
     FROM generate_series(0, 23) AS h(hora)
     LEFT JOIN (
       SELECT EXTRACT(HOUR FROM ${local('v.created_at')})::int AS hora,
              SUM(${NETO}) AS monto, COUNT(*) AS cantidad
       FROM ventas v
       WHERE ${enRango('v.created_at')}
       GROUP BY 1
     ) x ON x.hora = h.hora
     ORDER BY h.hora`,
    [inicio, fin]
  );
}

// Σ pagos.monto (sin propina) por tipo de pago; cantidad = ventas distintas.
function mediosPago({ inicio, fin }) {
  return filasConMontos(
    `SELECT p.tipo_pago, SUM(p.monto)::bigint AS monto, COUNT(DISTINCT p.venta_id)::int AS cantidad
     FROM pagos p
     JOIN ventas v ON v.id = p.venta_id
     WHERE ${enRango('v.created_at')}
     GROUP BY p.tipo_pago
     ORDER BY monto DESC, p.tipo_pago`,
    [inicio, fin]
  );
}

// Venta neta por zona (comandas.mesa_id → mesas.zona_id).
function porZona({ inicio, fin }) {
  return filasConMontos(
    `SELECT COALESCE(z.nombre, 'Sin zona') AS zona, SUM(${NETO})::bigint AS monto, COUNT(*)::int AS cantidad
     FROM ventas v
     JOIN comandas c ON c.id = v.comanda_id
     LEFT JOIN mesas m ON m.id = c.mesa_id
     LEFT JOIN zonas z ON z.id = m.zona_id
     WHERE ${enRango('v.created_at')}
     GROUP BY z.id, z.nombre
     ORDER BY monto DESC, zona`,
    [inicio, fin]
  );
}

// Ranking por el garzón de la comanda (comandas.usuario_id), con venta neta.
function garzones({ inicio, fin }) {
  return filasConMontos(
    `SELECT c.usuario_id, u.nombre AS usuario,
            COALESCE(SUM(l.productos), 0)::int AS cantidad_productos,
            SUM(${NETO})::bigint AS monto
     FROM ventas v
     JOIN comandas c ON c.id = v.comanda_id
     JOIN usuarios u ON u.id = c.usuario_id
     CROSS JOIN LATERAL (
       SELECT SUM(cd.cantidad) AS productos
       FROM comanda_detalle cd
       WHERE cd.comanda_id = v.comanda_id
     ) l
     WHERE ${enRango('v.created_at')}
     GROUP BY c.usuario_id, u.nombre
     ORDER BY monto DESC, usuario`,
    [inicio, fin]
  );
}

// Comandas anuladas en el período, agrupadas por quien las anuló. El usuario y la
// fecha salen de trazabilidad; el monto es Σ cant × precio de sus líneas.
function anulaciones({ inicio, fin }) {
  return filasConMontos(
    `WITH anuladas AS (
       SELECT DISTINCT ON (t.entidad_id) t.entidad_id AS comanda_id, t.usuario_id
       FROM trazabilidad t
       JOIN comandas c ON c.id = t.entidad_id AND c.estado = 'anulada'
       WHERE t.accion = 'anular' AND t.entidad = 'comandas'
         AND ${enRango('t.created_at')}
       ORDER BY t.entidad_id, t.created_at DESC
     )
     SELECT a.usuario_id, COALESCE(u.nombre, 'Sin usuario') AS usuario,
            COUNT(*)::int AS comandas,
            COALESCE(SUM(l.productos), 0)::int AS cantidad_productos,
            COALESCE(SUM(l.monto), 0)::bigint AS monto
     FROM anuladas a
     LEFT JOIN usuarios u ON u.id = a.usuario_id
     CROSS JOIN LATERAL (
       SELECT SUM(cd.cantidad) AS productos, SUM(cd.cantidad * cd.precio_unitario) AS monto
       FROM comanda_detalle cd
       WHERE cd.comanda_id = a.comanda_id
     ) l
     GROUP BY a.usuario_id, u.nombre
     ORDER BY monto DESC, usuario`,
    [inicio, fin]
  );
}

module.exports = { totales, evolucion, porDiaSemana, porHora, mediosPago, porZona, garzones, anulaciones };
