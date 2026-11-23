'use strict';

const { query } = require('../config/db');
const { enRango, diaLocal, aNumeros, filasConMontos, paramsSerie, SERIE, bucket, etiqueta } = require('./reporteComun');

// Consultas de la pestaña Productos del panel de reportes.
// Todas reciben r = { inicio, fin }: timestamps locales de Chile, fin exclusivo.
// Solo cuentan comandas pagadas (JOIN ventas). El monto es el neto por línea: con
// el descuento de la línea, sin prorratear el descuento por tipo de cliente.
// categoriaId es opcional: sin él (null) entran todas las categorías.

const NETO_LINEA = 'cd.cantidad * cd.precio_unitario - ROUND(cd.cantidad * cd.precio_unitario * cd.descuento_porcentaje / 100)';
// Costo congelado de la línea al vender (NULL si el producto no tenía costo).
const COSTO_LINEA = 'cd.cantidad::bigint * cd.costo_unitario';

const LINEAS_PAGADAS = `FROM ventas v
     JOIN comanda_detalle cd ON cd.comanda_id = v.comanda_id
     JOIN productos p ON p.id = cd.producto_id`;

const deCategoria = (n) => `($${n}::int IS NULL OR p.categoria_id = $${n}::int)`;
const categoriaParam = (categoriaId) => categoriaId ?? null;

// Productos vendidos en el período, del más vendido (por cantidad) al menos.
function productos({ inicio, fin }, categoriaId) {
  return filasConMontos(
    `SELECT p.id AS producto_id, p.nombre, COALESCE(cat.nombre, 'Sin categoría') AS categoria,
            SUM(cd.cantidad)::int AS cantidad,
            SUM(${NETO_LINEA})::bigint AS monto
     ${LINEAS_PAGADAS}
     LEFT JOIN categorias cat ON cat.id = p.categoria_id
     WHERE ${enRango('v.created_at')} AND ${deCategoria(3)}
     GROUP BY p.id, p.nombre, cat.nombre
     ORDER BY cantidad DESC, monto DESC, p.nombre`,
    [inicio, fin, categoriaParam(categoriaId)]
  );
}

async function cantidadTotal({ inicio, fin }, categoriaId) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(cd.cantidad), 0)::bigint AS cantidad
     ${LINEAS_PAGADAS}
     WHERE ${enRango('v.created_at')} AND ${deCategoria(3)}`,
    [inicio, fin, categoriaParam(categoriaId)]
  );
  return Number(rows[0].cantidad);
}

// Cantidad por bucket y producto, en formato largo { etiqueta, producto_id, nombre, cantidad }.
// - Sin productoIds: todos los productos con ventas; cada bucket sale al menos una
//   vez (los vacíos con producto_id null y cantidad 0) para no perder etiquetas.
// - Con productoIds: grilla completa de esos productos por bucket, en 0 donde no
//   hubo ventas (así un producto elegido sin ventas también trae su nombre).
function evolucionProductos(r, granularidad, categoriaId, productoIds) {
  const params = [...paramsSerie(r, granularidad), categoriaParam(categoriaId)];
  const datos = (extra = '') => `datos AS (
       SELECT ${bucket('v.created_at')} AS b, cd.producto_id, SUM(cd.cantidad) AS cantidad
       ${LINEAS_PAGADAS}
       WHERE ${enRango('v.created_at')} AND ${deCategoria(6)}${extra}
       GROUP BY 1, 2
     )`;

  if (productoIds && productoIds.length) {
    return query(
      `WITH ${SERIE},
       ${datos(' AND cd.producto_id = ANY($7::int[])')}
       SELECT ${etiqueta('s.b')} AS etiqueta, p.id AS producto_id, p.nombre,
              COALESCE(d.cantidad, 0)::int AS cantidad
       FROM serie s
       CROSS JOIN productos p
       LEFT JOIN datos d ON d.b = s.b AND d.producto_id = p.id
       WHERE p.id = ANY($7::int[])
       ORDER BY s.b, p.id`,
      [...params, productoIds]
    ).then((res) => res.rows);
  }

  return query(
    `WITH ${SERIE},
     ${datos()}
     SELECT ${etiqueta('s.b')} AS etiqueta, d.producto_id, p.nombre,
            COALESCE(d.cantidad, 0)::int AS cantidad
     FROM serie s
     LEFT JOIN datos d ON d.b = s.b
     LEFT JOIN productos p ON p.id = d.producto_id
     ORDER BY s.b, d.producto_id`,
    params
  ).then((res) => res.rows);
}

// Venta neta por categoría (no aplica el filtro de categoría de la pestaña).
function porCategoria({ inicio, fin }) {
  return filasConMontos(
    `SELECT cat.id AS categoria_id, COALESCE(cat.nombre, 'Sin categoría') AS categoria,
            SUM(cd.cantidad)::int AS cantidad,
            SUM(${NETO_LINEA})::bigint AS monto
     ${LINEAS_PAGADAS}
     LEFT JOIN categorias cat ON cat.id = p.categoria_id
     WHERE ${enRango('v.created_at')}
     GROUP BY cat.id, cat.nombre
     ORDER BY monto DESC, categoria`,
    [inicio, fin]
  );
}

// Costo de mercadería vendida: solo líneas con costo congelado al vender. Las netas
// con costo permiten informar la cobertura del indicador.
async function cmv({ inicio, fin }, categoriaId) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(${COSTO_LINEA}) FILTER (WHERE cd.costo_unitario IS NOT NULL), 0)::bigint AS cmv,
            COALESCE(SUM(${NETO_LINEA}) FILTER (WHERE cd.costo_unitario IS NOT NULL), 0)::bigint AS netas_con_costo,
            COALESCE(SUM(${NETO_LINEA}), 0)::bigint AS netas_total
     ${LINEAS_PAGADAS}
     WHERE ${enRango('v.created_at')} AND ${deCategoria(3)}`,
    [inicio, fin, categoriaParam(categoriaId)]
  );
  return aNumeros(rows[0], ['cmv', 'netas_con_costo', 'netas_total']);
}

// ¿Hay algún costo cargado (producto o materia prima)? Sin ninguno, el CMV no se muestra.
async function hayCostos() {
  const { rows } = await query(
    `SELECT EXISTS (SELECT 1 FROM productos WHERE costo IS NOT NULL)
         OR EXISTS (SELECT 1 FROM materias_primas WHERE costo_unitario IS NOT NULL) AS hay`
  );
  return rows[0].hay;
}

// Detalle crudo para el export: por día local, categoría y producto. El costo suma
// solo las líneas con costo (igual que el CMV) y queda null si ninguna lo tiene.
async function detallePorFecha({ inicio, fin }, categoriaId) {
  const { rows } = await query(
    `SELECT ${diaLocal('v.created_at')} AS fecha, COALESCE(cat.nombre, 'Sin categoría') AS categoria,
            p.nombre AS producto,
            SUM(cd.cantidad)::int AS cantidad,
            SUM(${NETO_LINEA})::bigint AS monto,
            SUM(${COSTO_LINEA})::bigint AS costo
     ${LINEAS_PAGADAS}
     LEFT JOIN categorias cat ON cat.id = p.categoria_id
     WHERE ${enRango('v.created_at')} AND ${deCategoria(3)}
     GROUP BY 1, cat.nombre, p.id, p.nombre
     ORDER BY 1, categoria, producto`,
    [inicio, fin, categoriaParam(categoriaId)]
  );
  return rows.map((f) => ({ ...f, monto: Number(f.monto), costo: f.costo === null ? null : Number(f.costo) }));
}

module.exports = { productos, cantidadTotal, evolucionProductos, porCategoria, cmv, hayCostos, detallePorFecha };
