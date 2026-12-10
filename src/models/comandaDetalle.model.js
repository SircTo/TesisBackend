'use strict';

const { query } = require('../config/db');

const CAMPOS = `id, comanda_id, producto_id, cantidad, precio_unitario, descuento_porcentaje, observaciones,
                entregado, envio_id, listo, listo_at`;

async function listarPorComanda(comandaId, exec = query) {
  const { rows } = await exec(
    `SELECT cd.id, cd.producto_id, p.nombre AS producto_nombre, cd.cantidad,
            cd.precio_unitario, cd.descuento_porcentaje, cd.observaciones, cd.entregado,
            cd.envio_id, e.numero AS envio_numero, e.created_at AS envio_created_at,
            cd.listo, cd.listo_at
     FROM comanda_detalle cd
     JOIN productos p ON p.id = cd.producto_id
     LEFT JOIN comanda_envios e ON e.id = cd.envio_id
     WHERE cd.comanda_id = $1
     ORDER BY cd.id`,
    [comandaId]
  );
  return rows;
}

// Productos que el garzón todavía no envía (para el próximo envío). Se llama
// siempre con la comanda ya bloqueada (bloquearPorId), así que el FOR UPDATE
// de estas filas no puede generar deadlock: el orden de lock es siempre
// comanda primero, comanda_detalle después. El lock cierra la carrera con un
// PATCH/DELETE de ítem concurrente que edite una de estas filas entre esta
// lectura y el UPDATE de asignarEnvio.
async function listarSinEnviar(comandaId, exec = query) {
  const { rows } = await exec(
    `SELECT cd.id, cd.producto_id, p.nombre AS producto_nombre, cd.cantidad
     FROM comanda_detalle cd
     JOIN productos p ON p.id = cd.producto_id
     WHERE cd.comanda_id = $1 AND cd.envio_id IS NULL
     ORDER BY cd.id
     FOR UPDATE OF cd`,
    [comandaId]
  );
  return rows;
}

async function asignarEnvio(comandaId, envioId, exec = query) {
  await exec(
    'UPDATE comanda_detalle SET envio_id = $2 WHERE comanda_id = $1 AND envio_id IS NULL',
    [comandaId, envioId]
  );
}

async function hayPorEnviar(comandaId, exec = query) {
  const { rows } = await exec(
    'SELECT EXISTS (SELECT 1 FROM comanda_detalle WHERE comanda_id = $1 AND envio_id IS NULL) AS hay',
    [comandaId]
  );
  return rows[0].hay;
}

async function buscarPorId(id, exec = query) {
  const { rows } = await exec(`SELECT ${CAMPOS} FROM comanda_detalle WHERE id = $1`, [id]);
  return rows[0] || null;
}

// exec permite ejecutar dentro de una transacción (recibe client.query).
async function agregar({ comandaId, productoId, cantidad, precioUnitario, descuentoPorcentaje, observaciones }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO comanda_detalle (comanda_id, producto_id, cantidad, precio_unitario, descuento_porcentaje, observaciones)
     VALUES ($1, $2, $3, $4, COALESCE($5, 0), $6)
     RETURNING ${CAMPOS}`,
    [comandaId, productoId, cantidad, precioUnitario, descuentoPorcentaje ?? null, observaciones || null]
  );
  return rows[0];
}

// Solo busca entre los productos aún no enviados: lo enviado no se modifica.
async function buscarEnComandaPorProducto(comandaId, productoId, exec = query) {
  const { rows } = await exec(
    `SELECT ${CAMPOS} FROM comanda_detalle
     WHERE comanda_id = $1 AND producto_id = $2 AND envio_id IS NULL`,
    [comandaId, productoId]
  );
  return rows[0] || null;
}

// El guard "envio_id IS NULL" evita modificar/eliminar un ítem que un envío
// concurrente ya asignó a un envío entre la lectura y este UPDATE/DELETE.
async function actualizarCantidad(id, cantidad, exec = query) {
  const { rows } = await exec(
    `UPDATE comanda_detalle SET cantidad = $2 WHERE id = $1 AND envio_id IS NULL RETURNING ${CAMPOS}`,
    [id, cantidad]
  );
  return rows[0] || null;
}

// Guarda la observación ('' se guarda como NULL). Solo si el ítem aún no se envió.
async function actualizarObservaciones(id, observaciones, exec = query) {
  const { rows } = await exec(
    `UPDATE comanda_detalle SET observaciones = $2 WHERE id = $1 AND envio_id IS NULL RETURNING ${CAMPOS}`,
    [id, observaciones === '' ? null : observaciones]
  );
  return rows[0] || null;
}

async function eliminar(id, exec = query) {
  const { rowCount } = await exec('DELETE FROM comanda_detalle WHERE id = $1 AND envio_id IS NULL', [id]);
  return rowCount > 0;
}

// Marca un ítem como entregado (entrega parcial). Entregar implica listo.
async function marcarEntregado(id, exec = query) {
  const { rows } = await exec(
    `UPDATE comanda_detalle
     SET entregado = true, listo = true, listo_at = COALESCE(listo_at, now())
     WHERE id = $1
     RETURNING ${CAMPOS}`,
    [id]
  );
  return rows[0] || null;
}

// true si ya no queda ningún ítem pendiente de entrega (lo no enviado cuenta como pendiente).
async function todosEntregados(comandaId, exec = query) {
  const { rows } = await exec(
    `SELECT NOT EXISTS (
       SELECT 1 FROM comanda_detalle WHERE comanda_id = $1 AND entregado = false
     ) AS todos`,
    [comandaId]
  );
  return rows[0].todos;
}

// Atajo para la transición manual a 'entregada': marca todos los enviados de una.
async function marcarTodosEntregados(comandaId, exec = query) {
  await exec(
    `UPDATE comanda_detalle
     SET entregado = true, listo = true, listo_at = COALESCE(listo_at, now())
     WHERE comanda_id = $1 AND envio_id IS NOT NULL AND entregado = false`,
    [comandaId]
  );
}

// Guarda en cada ítem de la comanda el costo unitario vigente al cobrar (snapshot,
// para que cambios futuros de costos no alteren reportes pasados). Orden de la
// regla: costo propio del producto; si no, receta completa (solo si tiene
// insumos y todos tienen costo); si no, NULL (sin costo).
async function grabarCostos(comandaId, exec = query) {
  await exec(
    `UPDATE comanda_detalle cd
     SET costo_unitario = sub.costo
     FROM (
       SELECT p.id,
              COALESCE(p.costo,
                CASE WHEN COUNT(rp.materia_prima_id) > 0 AND bool_and(mp.costo_unitario IS NOT NULL)
                     THEN ROUND(SUM(rp.cantidad * mp.costo_unitario))::int
                END
              ) AS costo
       FROM productos p
       LEFT JOIN receta_producto rp ON rp.producto_id = p.id
       LEFT JOIN materias_primas mp ON mp.id = rp.materia_prima_id
       WHERE p.id IN (SELECT producto_id FROM comanda_detalle WHERE comanda_id = $1)
       GROUP BY p.id
     ) sub
     WHERE cd.producto_id = sub.id AND cd.comanda_id = $1`,
    [comandaId]
  );
}

module.exports = {
  grabarCostos,
  listarPorComanda, listarSinEnviar, asignarEnvio, hayPorEnviar, buscarPorId, buscarEnComandaPorProducto,
  actualizarCantidad, actualizarObservaciones, agregar, eliminar, marcarEntregado, todosEntregados, marcarTodosEntregados,
};
