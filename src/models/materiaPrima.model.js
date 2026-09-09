'use strict';

const { query } = require('../config/db');

const CAMPOS = 'id, nombre, unidad_medida, stock, stock_minimo, estado, created_at';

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
async function crear({ nombre, unidadMedida, stock, stockMinimo }, exec = query) {
  const { rows } = await exec(
    `INSERT INTO materias_primas (nombre, unidad_medida, stock, stock_minimo)
     VALUES ($1, $2, COALESCE($3, 0::numeric), COALESCE($4, 0::numeric))
     RETURNING ${CAMPOS}`,
    [nombre, unidadMedida, stock ?? null, stockMinimo ?? null]
  );
  return mapear(rows[0]);
}

// Actualiza datos de la materia prima SIN tocar el stock (el stock se ajusta aparte).
async function actualizar(id, { nombre, unidadMedida, stockMinimo, estado }) {
  const { rows } = await query(
    `UPDATE materias_primas SET
       nombre        = COALESCE($2, nombre),
       unidad_medida = COALESCE($3, unidad_medida),
       stock_minimo  = COALESCE($4, stock_minimo),
       estado        = COALESCE($5, estado)
     WHERE id = $1
     RETURNING ${CAMPOS}`,
    [id, nombre || null, unidadMedida || null, stockMinimo ?? null, estado || null]
  );
  return mapear(rows[0]);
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

module.exports = { listar, buscarPorId, crear, actualizar, ajustarStock };
