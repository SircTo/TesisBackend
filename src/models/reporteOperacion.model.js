'use strict';

const { query } = require('../config/db');
const { enRango, local, filasConMontos } = require('./reporteComun');

// Consultas de la pestaña Operación del panel de reportes.
// Todas reciben r = { inicio, fin }: timestamps locales de Chile, fin exclusivo.

// Ítems despachados por el KDS: se fechan por el envío a cocina/barra (e.created_at)
// y los minutos son del envío hasta que quedó listo.
const ITEMS_KDS = `FROM comanda_detalle cd
     JOIN comanda_envios e ON e.id = cd.envio_id
     JOIN productos p ON p.id = cd.producto_id
     WHERE cd.listo_por_kds = true AND cd.listo_at IS NOT NULL`;
const MINUTOS = 'EXTRACT(EPOCH FROM (cd.listo_at - e.created_at)) / 60';

// Tiempo de preparación por área: promedio y percentil 90, en minutos con 1 decimal.
function preparacion({ inicio, fin }) {
  return filasConMontos(
    `SELECT p.area,
            ROUND(AVG(${MINUTOS})::numeric, 1) AS promedio_min,
            ROUND((percentile_cont(0.9) WITHIN GROUP (ORDER BY ${MINUTOS}))::numeric, 1) AS p90_min,
            COUNT(*)::int AS items
     ${ITEMS_KDS} AND ${enRango('e.created_at')}
     GROUP BY p.area
     ORDER BY p.area`,
    [inicio, fin],
    ['promedio_min', 'p90_min']
  );
}

// Promedio de preparación por día local y área.
function preparacionPorDia({ inicio, fin }) {
  return filasConMontos(
    `SELECT to_char(${local('e.created_at')}, 'YYYY-MM-DD') AS etiqueta, p.area,
            ROUND(AVG(${MINUTOS})::numeric, 1) AS promedio_min
     ${ITEMS_KDS} AND ${enRango('e.created_at')}
     GROUP BY 1, p.area
     ORDER BY 1, p.area`,
    [inicio, fin],
    ['promedio_min']
  );
}

// Propinas por garzón (el de la comanda, no el cajero), fechadas por la venta.
function propinasGarzon({ inicio, fin }) {
  return filasConMontos(
    `SELECT c.usuario_id, u.nombre AS usuario,
            COALESCE(SUM(v.propina), 0)::bigint AS propinas,
            COUNT(*)::int AS ventas
     FROM ventas v
     JOIN comandas c ON c.id = v.comanda_id
     JOIN usuarios u ON u.id = c.usuario_id
     WHERE ${enRango('v.created_at')}
     GROUP BY c.usuario_id, u.nombre
     ORDER BY propinas DESC, usuario`,
    [inicio, fin],
    ['propinas']
  );
}

// Venta neta (subtotal menos descuentos) por tipo de cliente.
function porTipoCliente({ inicio, fin }) {
  return filasConMontos(
    `SELECT COALESCE(tc.nombre, 'Sin tipo') AS tipo_cliente,
            COALESCE(SUM(v.subtotal - v.descuento_total), 0)::bigint AS monto,
            COUNT(*)::int AS cantidad
     FROM ventas v
     JOIN comandas c ON c.id = v.comanda_id
     LEFT JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id
     WHERE ${enRango('v.created_at')}
     GROUP BY tc.id, tc.nombre
     ORDER BY monto DESC, tipo_cliente`,
    [inicio, fin]
  );
}

// Insumos descontados por recetas en comandas pagadas. El costo es null cuando la
// materia prima no tiene costo unitario.
async function insumos({ inicio, fin }) {
  const { rows } = await query(
    `SELECT mp.id AS materia_prima_id, mp.nombre, mp.unidad_medida,
            SUM(rcd.cantidad) AS cantidad,
            ROUND(SUM(rcd.cantidad) * mp.costo_unitario)::bigint AS costo
     FROM receta_comanda_descuento rcd
     JOIN comanda_detalle cd ON cd.id = rcd.comanda_detalle_id
     JOIN ventas v ON v.comanda_id = cd.comanda_id
     JOIN materias_primas mp ON mp.id = rcd.materia_prima_id
     WHERE ${enRango('v.created_at')}
     GROUP BY mp.id, mp.nombre, mp.unidad_medida, mp.costo_unitario
     ORDER BY cantidad DESC, mp.nombre`,
    [inicio, fin]
  );
  return rows.map((f) => ({
    ...f,
    cantidad: Number(f.cantidad),
    costo: f.costo === null ? null : Number(f.costo),
  }));
}

// Sesiones de caja cerradas dentro del período.
async function sesionesCerradas({ inicio, fin }) {
  const { rows } = await query(
    `SELECT id, cierre_at
     FROM cajas_sesion
     WHERE estado = 'cerrada' AND ${enRango('cierre_at')}
     ORDER BY cierre_at`,
    [inicio, fin]
  );
  return rows;
}

module.exports = { preparacion, preparacionPorDia, propinasGarzon, porTipoCliente, insumos, sesionesCerradas };
