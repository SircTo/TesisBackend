'use strict';

const { query } = require('../config/db');

// fecha_caducidad se castea a texto (AAAA-MM-DD): una columna DATE llega de
// pg como objeto Date y Express la serializa con toISOString(), que aplica
// la zona horaria del servidor y puede correr el día — el cast evita ese
// redondeo, igual que ya se convierte explícitamente NUMERIC en otras partes.
const CAMPOS =
  "id, nombre, categoria_id, precio, stock, stock_minimo, disponibilidad, area, estado, to_char(fecha_caducidad, 'YYYY-MM-DD') AS fecha_caducidad, costo, created_at";

// Umbral fijo (no configurable, YAGNI): con cuántos días de anticipación se
// considera "por vencer" un producto. No hay tabla de avisos ni tarea
// programada para esto — se calcula al vuelo en cada consulta.
const DIAS_AVISO_CADUCIDAD = 7;

/**
 * Lista productos con filtros opcionales (categoriaId, area, disponibilidad, estado, nombre).
 * Si vienen page/pageSize, pagina en el servidor y devuelve { data, total, page, pageSize };
 * si no, devuelve el arreglo completo (uso de catálogos/selects que necesitan todo para filtrar en el cliente).
 */
async function listar(filtros = {}) {
  const cond = [];
  const params = [];
  if (filtros.categoriaId) {
    params.push(filtros.categoriaId);
    cond.push(`categoria_id = $${params.length}`);
  }
  if (filtros.area) {
    params.push(filtros.area);
    cond.push(`area = $${params.length}`);
  }
  if (filtros.disponibilidad !== undefined) {
    params.push(filtros.disponibilidad);
    cond.push(`disponibilidad = $${params.length}`);
  }
  if (filtros.estado) {
    params.push(filtros.estado);
    cond.push(`estado = $${params.length}`);
  }
  if (filtros.nombre) {
    params.push(`%${filtros.nombre}%`);
    cond.push(`nombre ILIKE $${params.length}`);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  if (filtros.page) {
    const { rows: cRows } = await query(`SELECT COUNT(*)::int AS total FROM productos ${where}`, params);
    const total = cRows[0].total;
    params.push(filtros.pageSize);
    const pLimit = params.length;
    params.push((filtros.page - 1) * filtros.pageSize);
    const pOffset = params.length;
    const { rows } = await query(
      `SELECT ${CAMPOS} FROM productos ${where} ORDER BY nombre LIMIT $${pLimit} OFFSET $${pOffset}`,
      params
    );
    return { data: rows, total, page: filtros.page, pageSize: filtros.pageSize };
  }

  const { rows } = await query(`SELECT ${CAMPOS} FROM productos ${where} ORDER BY id`, params);
  return rows;
}

async function buscarPorId(id) {
  const { rows } = await query(`SELECT ${CAMPOS} FROM productos WHERE id = $1`, [id]);
  return rows[0] || null;
}

// exec permite ejecutar dentro de una transacción (recibe client.query).
async function crear({ nombre, categoriaId, precio, stock, stockMinimo, disponibilidad, area, fechaCaducidad, costo }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO productos (nombre, categoria_id, precio, stock, stock_minimo, disponibilidad, area, fecha_caducidad, costo)
     VALUES ($1, $2, $3, COALESCE($4, 0), COALESCE($5, 0), COALESCE($6, true), $7, $8, $9)
     RETURNING ${CAMPOS}`,
    [nombre, categoriaId || null, precio, stock ?? null, stockMinimo ?? null, disponibilidad ?? null, area, fechaCaducidad || null, costo ?? null]
  );
  return rows[0];
}

// Actualiza datos del producto SIN tocar el stock (el stock se ajusta aparte, RF_17).
async function actualizar(id, { nombre, categoriaId, precio, stockMinimo, disponibilidad, area, estado, fechaCaducidad, costo }) {
  const { rows } = await query(
    `UPDATE productos SET
       nombre         = COALESCE($2, nombre),
       precio         = COALESCE($3, precio),
       stock_minimo   = COALESCE($4, stock_minimo),
       disponibilidad = COALESCE($5, disponibilidad),
       area           = COALESCE($6, area),
       estado         = COALESCE($7, estado),
       fecha_caducidad = CASE WHEN $8 THEN $9 ELSE fecha_caducidad END,
       costo          = CASE WHEN $10 THEN $11 ELSE costo END,
       categoria_id   = CASE WHEN $12 THEN $13 ELSE categoria_id END
     WHERE id = $1
     RETURNING ${CAMPOS}`,
    [
      id, nombre || null, precio ?? null, stockMinimo ?? null,
      disponibilidad ?? null, area || null, estado || null,
      fechaCaducidad !== undefined, fechaCaducidad || null,
      costo !== undefined, costo ?? null,
      // categoriaId null quita la categoría; undefined la deja como está.
      categoriaId !== undefined, categoriaId ?? null,
    ]
  );
  return rows[0] || null;
}

/**
 * Productos activos con fecha_caducidad dentro del umbral (o ya vencida).
 * No hay tabla de avisos: se calcula al vuelo en cada llamada.
 */
async function porVencer() {
  const { rows } = await query(
    `SELECT ${CAMPOS}, (fecha_caducidad < CURRENT_DATE) AS vencido
     FROM productos
     WHERE estado = 'activo'
       AND fecha_caducidad IS NOT NULL
       AND fecha_caducidad <= CURRENT_DATE + $1::int
     ORDER BY productos.fecha_caducidad`,
    [DIAS_AVISO_CADUCIDAD]
  );
  return rows;
}

/**
 * Aplica un delta al stock de forma atómica. Devuelve el producto actualizado,
 * o null si el ajuste dejaría el stock en negativo (o el producto no existe).
 */
async function ajustarStock(id, delta, exec = query) {
  const { rows } = await exec(
    `UPDATE productos SET stock = stock + $2
     WHERE id = $1 AND stock + $2 >= 0
     RETURNING ${CAMPOS}`,
    [id, delta]
  );
  return rows[0] || null;
}

module.exports = { listar, buscarPorId, crear, actualizar, ajustarStock, porVencer };
