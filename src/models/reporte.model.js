'use strict';

const { query } = require('../config/db');
const { local } = require('./reporteComun');

// Los filtros de fecha se comparan en hora de Chile: desde es el inicio del día
// local y hasta llega como 'YYYY-MM-DDT23:59:59.999' (fin del día, inclusivo).

// Reporte de ventas con filtros y paginación (RF_22, IS_04).
async function ventas({ desde, hasta, productoId, usuarioId, page = 1, pageSize = 20 } = {}) {
  const cond = [];
  const params = [];
  if (desde) { params.push(desde); cond.push(`${local('v.created_at')} >= $${params.length}::timestamp`); }
  if (hasta) { params.push(hasta); cond.push(`${local('v.created_at')} <= $${params.length}::timestamp`); }
  if (usuarioId) { params.push(usuarioId); cond.push(`v.usuario_id = $${params.length}`); }
  if (productoId) {
    params.push(productoId);
    cond.push(`EXISTS (SELECT 1 FROM comanda_detalle cd WHERE cd.comanda_id = v.comanda_id AND cd.producto_id = $${params.length})`);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  const { rows: cRows } = await query(`SELECT COUNT(*)::int AS total FROM ventas v ${where}`, params);
  const total = cRows[0].total;

  params.push(pageSize);
  const pLimit = params.length;
  params.push((page - 1) * pageSize);
  const pOffset = params.length;
  const { rows } = await query(
    `SELECT v.id, v.created_at AS fecha, c.mesa_id, m.numero AS mesa_numero,
            u.nombre AS usuario, tc.nombre AS tipo_cliente,
            v.subtotal, v.descuento_total, v.propina, v.total,
            (SELECT string_agg(DISTINCT p.tipo_pago, ', ') FROM pagos p WHERE p.venta_id = v.id) AS tipos_pago
     FROM ventas v
     JOIN comandas c ON c.id = v.comanda_id
     JOIN mesas m ON m.id = c.mesa_id
     JOIN usuarios u ON u.id = v.usuario_id
     LEFT JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id
     ${where}
     ORDER BY v.created_at DESC
     LIMIT $${pLimit} OFFSET $${pOffset}`,
    params
  );
  return { data: rows, total };
}

// Stock actual de productos activos, paginado (RF_23, IS_03).
async function stockActual({ area, soloBajoMinimo, page = 1, pageSize = 20 } = {}) {
  const cond = [`p.estado = 'activo'`];
  const params = [];
  if (area) { params.push(area); cond.push(`p.area = $${params.length}`); }
  if (soloBajoMinimo) cond.push(`p.stock <= p.stock_minimo`);
  const where = `WHERE ${cond.join(' AND ')}`;

  const { rows: cRows } = await query(`SELECT COUNT(*)::int AS total FROM productos p ${where}`, params);
  const total = cRows[0].total;

  params.push(pageSize);
  const pLimit = params.length;
  params.push((page - 1) * pageSize);
  const pOffset = params.length;
  const { rows } = await query(
    `SELECT p.id, p.nombre, cat.nombre AS categoria, p.stock, p.stock_minimo,
            p.disponibilidad, p.area, (p.stock <= p.stock_minimo) AS bajo_minimo
     FROM productos p LEFT JOIN categorias cat ON cat.id = p.categoria_id
     ${where}
     ORDER BY p.nombre
     LIMIT $${pLimit} OFFSET $${pOffset}`,
    params
  );
  return { data: rows, total };
}

// Historial de movimientos/acciones por usuario, paginado (RF_23, RF_24, IS_06).
async function movimientos({ usuarioId, desde, hasta, page = 1, pageSize = 20 } = {}) {
  const cond = [];
  const params = [];
  if (usuarioId) { params.push(usuarioId); cond.push(`t.usuario_id = $${params.length}`); }
  if (desde) { params.push(desde); cond.push(`${local('t.created_at')} >= $${params.length}::timestamp`); }
  if (hasta) { params.push(hasta); cond.push(`${local('t.created_at')} <= $${params.length}::timestamp`); }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  const { rows: cRows } = await query(`SELECT COUNT(*)::int AS total FROM trazabilidad t ${where}`, params);
  const total = cRows[0].total;

  params.push(pageSize);
  const pLimit = params.length;
  params.push((page - 1) * pageSize);
  const pOffset = params.length;
  const { rows } = await query(
    `SELECT t.id, t.usuario_id, u.nombre AS usuario, t.accion, t.entidad, t.entidad_id, t.detalle, t.created_at
     FROM trazabilidad t LEFT JOIN usuarios u ON u.id = t.usuario_id
     ${where}
     ORDER BY t.id DESC
     LIMIT $${pLimit} OFFSET $${pOffset}`,
    params
  );
  return { data: rows, total };
}

module.exports = { ventas, stockActual, movimientos };
