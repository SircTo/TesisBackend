'use strict';

const { query } = require('../config/db');
const { local, enRango, diaLocal, aNumeros, filasConMontos, paramsSerie, SERIE, bucket, etiqueta } = require('./reporteComun');

// Consultas de la pestaña Ventas del panel de reportes.
// Todas reciben r = { inicio, fin }: timestamps locales de Chile, fin exclusivo.
// Solo cuentan comandas pagadas (con fila en ventas), salvo las anulaciones.
// El monto de los gráficos es la venta neta: subtotal (ya con descuento por línea)
// menos el descuento por tipo de cliente. La propina nunca es venta.

const NETO = 'v.subtotal - v.descuento_total';

// Productos y monto bruto de las líneas de una comanda, agregados por comanda
// (LATERAL) antes de unirse, para no multiplicar las filas de ventas por sus líneas.
const LINEAS = (comandaId) => `CROSS JOIN LATERAL (
       SELECT SUM(cd.cantidad) AS productos, SUM(cd.cantidad * cd.precio_unitario) AS brutas
       FROM comanda_detalle cd
       WHERE cd.comanda_id = ${comandaId}
     ) l`;

// Comandas anuladas en el período, con quien las anuló y cuándo (la última
// anulación registrada en trazabilidad de cada comanda).
const ANULADAS = `anuladas AS (
       SELECT DISTINCT ON (t.entidad_id) t.entidad_id AS comanda_id, t.usuario_id, t.created_at AS anulada_at
       FROM trazabilidad t
       JOIN comandas c ON c.id = t.entidad_id AND c.estado = 'anulada'
       WHERE t.accion = 'anular' AND t.entidad = 'comandas'
         AND ${enRango('t.created_at')}
       ORDER BY t.entidad_id, t.created_at DESC
     )`;

// Indicadores del período.
async function totales({ inicio, fin }) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(l.brutas), 0)::bigint AS brutas,
            (COALESCE(SUM(l.brutas), 0) - COALESCE(SUM(${NETO}), 0))::bigint AS descuentos,
            COALESCE(SUM(${NETO}), 0)::bigint AS netas,
            COUNT(*)::int AS cantidad,
            COALESCE(SUM(l.productos), 0)::bigint AS productos
     FROM ventas v
     ${LINEAS('v.comanda_id')}
     WHERE ${enRango('v.created_at')}`,
    [inicio, fin]
  );
  return aNumeros(rows[0], ['brutas', 'descuentos', 'netas', 'productos']);
}

// Evolución por hora/día/semana/mes. La serie completa de buckets sale de
// generate_series y los buckets sin ventas quedan en 0.
function evolucion(r, granularidad) {
  return filasConMontos(
    `WITH ${SERIE},
     datos AS (
       SELECT ${bucket('v.created_at')} AS b,
              SUM(${NETO}) AS monto, COUNT(*) AS cantidad
       FROM ventas v
       WHERE ${enRango('v.created_at')}
       GROUP BY 1
     )
     SELECT ${etiqueta('s.b')} AS etiqueta,
            COALESCE(d.monto, 0)::bigint AS monto,
            COALESCE(d.cantidad, 0)::int AS cantidad
     FROM serie s
     LEFT JOIN datos d ON d.b = s.b
     ORDER BY s.b`,
    paramsSerie(r, granularidad)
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
// Un pago con monto 0 trae solo propina: no cuenta como uso del medio de pago.
function mediosPago({ inicio, fin }) {
  return filasConMontos(
    `SELECT p.tipo_pago, SUM(p.monto)::bigint AS monto, COUNT(DISTINCT p.venta_id)::int AS cantidad
     FROM pagos p
     JOIN ventas v ON v.id = p.venta_id
     WHERE ${enRango('v.created_at')} AND p.monto > 0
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
     ${LINEAS('v.comanda_id')}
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
    `WITH ${ANULADAS}
     SELECT a.usuario_id, COALESCE(u.nombre, 'Sin usuario') AS usuario,
            COUNT(*)::int AS comandas,
            COALESCE(SUM(l.productos), 0)::int AS cantidad_productos,
            COALESCE(SUM(l.brutas), 0)::bigint AS monto
     FROM anuladas a
     LEFT JOIN usuarios u ON u.id = a.usuario_id
     ${LINEAS('a.comanda_id')}
     GROUP BY a.usuario_id, u.nombre
     ORDER BY monto DESC, usuario`,
    [inicio, fin]
  );
}

// Datos crudos para el export, desglosados por día local (y hora en la evolución).
// Mismas reglas que el panel: solo ventas pagadas, venta neta, propina fuera; las
// anulaciones van una fila por comanda, fechadas por su anulación.
async function desglose({ inicio, fin }) {
  const p = [inicio, fin];
  const dia = diaLocal('v.created_at');
  const [evolucionDia, medios, zonas, garzonesDia, anuladas] = await Promise.all([
    filasConMontos(
      `SELECT ${dia} AS fecha, EXTRACT(HOUR FROM ${local('v.created_at')})::int AS hora,
              SUM(${NETO})::bigint AS monto, COUNT(*)::int AS cantidad
       FROM ventas v
       WHERE ${enRango('v.created_at')}
       GROUP BY 1, 2
       ORDER BY 1, 2`,
      p
    ),
    filasConMontos(
      `SELECT ${dia} AS fecha, p.tipo_pago, SUM(p.monto)::bigint AS monto, COUNT(DISTINCT p.venta_id)::int AS cantidad
       FROM pagos p
       JOIN ventas v ON v.id = p.venta_id
       WHERE ${enRango('v.created_at')} AND p.monto > 0
       GROUP BY 1, p.tipo_pago
       ORDER BY 1, monto DESC, p.tipo_pago`,
      p
    ),
    filasConMontos(
      `SELECT ${dia} AS fecha, COALESCE(z.nombre, 'Sin zona') AS zona, SUM(${NETO})::bigint AS monto, COUNT(*)::int AS cantidad
       FROM ventas v
       JOIN comandas c ON c.id = v.comanda_id
       LEFT JOIN mesas m ON m.id = c.mesa_id
       LEFT JOIN zonas z ON z.id = m.zona_id
       WHERE ${enRango('v.created_at')}
       GROUP BY 1, z.id, z.nombre
       ORDER BY 1, monto DESC, zona`,
      p
    ),
    filasConMontos(
      `SELECT ${dia} AS fecha, u.nombre AS usuario,
              COALESCE(SUM(l.productos), 0)::int AS cantidad_productos,
              SUM(${NETO})::bigint AS monto
       FROM ventas v
       JOIN comandas c ON c.id = v.comanda_id
       JOIN usuarios u ON u.id = c.usuario_id
       ${LINEAS('v.comanda_id')}
       WHERE ${enRango('v.created_at')}
       GROUP BY 1, c.usuario_id, u.nombre
       ORDER BY 1, monto DESC, usuario`,
      p
    ),
    filasConMontos(
      `WITH ${ANULADAS}
       SELECT ${diaLocal('a.anulada_at')} AS fecha, COALESCE(u.nombre, 'Sin usuario') AS usuario, a.comanda_id,
              COALESCE(l.productos, 0)::int AS cantidad_productos,
              COALESCE(l.brutas, 0)::bigint AS monto
       FROM anuladas a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
       ${LINEAS('a.comanda_id')}
       ORDER BY a.anulada_at, a.comanda_id`,
      p
    ),
  ]);
  return { evolucion: evolucionDia, medios_pago: medios, zonas, garzones: garzonesDia, anulaciones: anuladas };
}

module.exports = { totales, evolucion, porDiaSemana, porHora, mediosPago, porZona, garzones, anulaciones, desglose };
