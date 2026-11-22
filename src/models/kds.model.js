'use strict';

const { query } = require('../config/db');

const ESTADOS_ACTIVOS = "('en_preparacion', 'entregada')";

// Una fila por producto pendiente del área; el servicio las agrupa por envío.
async function listarPendientes(area) {
  const { rows } = await query(
    `SELECT e.id AS envio_id, e.numero, e.comanda_id, e.created_at,
            m.numero AS mesa_numero, z.nombre AS zona_nombre, u.nombre AS garzon_nombre,
            cd.id, p.nombre AS producto_nombre, cd.cantidad, cd.observaciones
     FROM comanda_detalle cd
     JOIN comanda_envios e ON e.id = cd.envio_id
     JOIN comandas c ON c.id = cd.comanda_id
     JOIN mesas m ON m.id = c.mesa_id
     JOIN zonas z ON z.id = m.zona_id
     JOIN usuarios u ON u.id = e.usuario_id
     JOIN productos p ON p.id = cd.producto_id
     WHERE p.area = $1 AND c.estado IN ${ESTADOS_ACTIVOS}
       AND cd.listo = false AND cd.entregado = false
     ORDER BY e.created_at, e.id, cd.id`,
    [area]
  );
  return rows;
}

// Marcados listos hace poco y aún no entregados: se pueden deshacer.
async function listarRecientes(area) {
  const { rows } = await query(
    `SELECT cd.id, cd.envio_id, m.numero AS mesa_numero, p.nombre AS producto_nombre, cd.cantidad, cd.listo_at
     FROM comanda_detalle cd
     JOIN comandas c ON c.id = cd.comanda_id
     JOIN mesas m ON m.id = c.mesa_id
     JOIN productos p ON p.id = cd.producto_id
     WHERE p.area = $1 AND c.estado IN ${ESTADOS_ACTIVOS}
       AND cd.listo = true AND cd.entregado = false
       AND cd.listo_at > now() - interval '15 minutes'
     ORDER BY cd.listo_at DESC
     LIMIT 20`,
    [area]
  );
  return rows;
}

async function buscarItem(id) {
  const { rows } = await query(
    `SELECT cd.id, cd.envio_id, cd.listo, cd.entregado, c.estado AS comanda_estado, p.area
     FROM comanda_detalle cd
     JOIN comandas c ON c.id = cd.comanda_id
     JOIN productos p ON p.id = cd.producto_id
     WHERE cd.id = $1`,
    [id]
  );
  return rows[0] || null;
}

// La condición entregado = false evita pisar una entrega hecha entre la lectura y el UPDATE.
async function marcarListo(id, listo) {
  const { rows } = await query(
    `UPDATE comanda_detalle
     SET listo = $2, listo_at = CASE WHEN $2 THEN now() ELSE NULL END, listo_por_kds = $2
     WHERE id = $1 AND entregado = false
     RETURNING id, listo, listo_at`,
    [id, listo]
  );
  return rows[0] || null;
}

async function buscarEnvio(id) {
  const { rows } = await query(
    `SELECT e.id, c.estado AS comanda_estado
     FROM comanda_envios e JOIN comandas c ON c.id = e.comanda_id
     WHERE e.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function marcarEnvioListo(envioId, area) {
  const { rowCount } = await query(
    `UPDATE comanda_detalle cd
     SET listo = true, listo_at = now(), listo_por_kds = true
     FROM productos p
     WHERE p.id = cd.producto_id AND cd.envio_id = $1 AND p.area = $2
       AND cd.listo = false AND cd.entregado = false`,
    [envioId, area]
  );
  return rowCount;
}

module.exports = { listarPendientes, listarRecientes, buscarItem, marcarListo, buscarEnvio, marcarEnvioListo };
