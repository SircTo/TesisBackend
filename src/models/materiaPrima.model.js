'use strict';

const { query } = require('../config/db');

// fecha_caducidad se castea a texto (AAAA-MM-DD): ver la misma nota en
// producto.model.js (evita el corrimiento de zona horaria de Date→ISO).
const CAMPOS = "id, nombre, unidad_medida, stock, stock_minimo, estado, to_char(fecha_caducidad, 'YYYY-MM-DD') AS fecha_caducidad, costo_unitario::float AS costo_unitario, created_at";

// Umbral fijo (no configurable, YAGNI), mismo criterio que productos: con
// cuántos días de anticipación se considera "por vencer". Se calcula al
// vuelo en cada consulta, sin tabla de avisos ni tarea programada.
const DIAS_AVISO_CADUCIDAD = 7;

// Las columnas NUMERIC de pg llegan como string en JS (para no perder precisión);
// se convierten explícitamente a number para que el resto del código pueda operar
// con ellas con normalidad (igual que ya se hace con NUMERIC en otras partes, ej.
// descuento_porcentaje en comanda.service.js).
function mapear(row) {
  if (!row) return null;
  return { ...row, stock: Number(row.stock), stock_minimo: Number(row.stock_minimo) };
}

async function listar(filtros = {}) {
  const cond = [];
  const params = [];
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
    const { rows: cRows } = await query(`SELECT COUNT(*)::int AS total FROM materias_primas ${where}`, params);
    const total = cRows[0].total;
    params.push(filtros.pageSize);
    const pLimit = params.length;
    params.push((filtros.page - 1) * filtros.pageSize);
    const pOffset = params.length;
    const { rows } = await query(
      `SELECT ${CAMPOS} FROM materias_primas ${where} ORDER BY nombre LIMIT $${pLimit} OFFSET $${pOffset}`,
      params
    );
    return { data: rows.map(mapear), total, page: filtros.page, pageSize: filtros.pageSize };
  }

  const { rows } = await query(`SELECT ${CAMPOS} FROM materias_primas ${where} ORDER BY id`, params);
  return rows.map(mapear);
}

async function buscarPorId(id) {
  const { rows } = await query(`SELECT ${CAMPOS} FROM materias_primas WHERE id = $1`, [id]);
  return mapear(rows[0]);
}

// exec permite ejecutar dentro de una transacción (recibe client.query).
async function crear({ nombre, unidadMedida, stock, stockMinimo, fechaCaducidad, costoUnitario }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO materias_primas (nombre, unidad_medida, stock, stock_minimo, fecha_caducidad, costo_unitario)
     VALUES ($1, $2, COALESCE($3, 0::numeric), COALESCE($4, 0::numeric), $5, $6)
     RETURNING ${CAMPOS}`,
    [nombre, unidadMedida, stock ?? null, stockMinimo ?? null, fechaCaducidad || null, costoUnitario ?? null]
  );
  return mapear(rows[0]);
}

// Actualiza datos de la materia prima SIN tocar el stock (el stock se ajusta aparte).
async function actualizar(id, { nombre, unidadMedida, stockMinimo, estado, fechaCaducidad, costoUnitario }) {
  const { rows } = await query(
    `UPDATE materias_primas SET
       nombre          = COALESCE($2, nombre),
       unidad_medida   = COALESCE($3, unidad_medida),
       stock_minimo    = COALESCE($4, stock_minimo),
       estado          = COALESCE($5, estado),
       fecha_caducidad = CASE WHEN $6 THEN $7 ELSE fecha_caducidad END,
       costo_unitario  = CASE WHEN $8 THEN $9::numeric ELSE costo_unitario END
     WHERE id = $1
     RETURNING ${CAMPOS}`,
    [id, nombre || null, unidadMedida || null, stockMinimo ?? null, estado || null, fechaCaducidad !== undefined, fechaCaducidad || null, costoUnitario !== undefined, costoUnitario ?? null]
  );
  return mapear(rows[0]);
}

/**
 * Materias primas activas con fecha_caducidad dentro del umbral (o ya vencida).
 * No hay tabla de avisos: se calcula al vuelo en cada llamada.
 */
async function porVencer() {
  const { rows } = await query(
    `SELECT ${CAMPOS}, (fecha_caducidad < CURRENT_DATE) AS vencido
     FROM materias_primas
     WHERE estado = 'activo'
       AND fecha_caducidad IS NOT NULL
       AND fecha_caducidad <= CURRENT_DATE + $1::int
     ORDER BY materias_primas.fecha_caducidad`,
    [DIAS_AVISO_CADUCIDAD]
  );
  return rows.map(mapear);
}

/**
 * Aplica un delta al stock de forma atómica. A diferencia de productos, el stock
 * puede quedar negativo: no hay ninguna condición que lo impida.
 */
async function ajustarStock(id, delta, exec = query) {
  const { rows } = await exec(
    `UPDATE materias_primas SET stock = stock + $2
     WHERE id = $1
     RETURNING ${CAMPOS}`,
    [id, delta]
  );
  return mapear(rows[0]);
}

module.exports = { listar, buscarPorId, crear, actualizar, ajustarStock, porVencer };
