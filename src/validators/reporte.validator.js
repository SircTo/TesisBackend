'use strict';

const ApiError = require('../utils/apiError');
const { esFechaValida } = require('./producto.validator');
const { diasEntre } = require('../utils/periodo');

const AREAS = ['cocina', 'barra'];
const PERIODOS = ['diario', 'semanal', 'mensual'];
const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;

function parseFecha(valor, nombre, finDelDia = false) {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'string' || Number.isNaN(Date.parse(valor))) {
    throw new ApiError(400, `${nombre} debe ser una fecha válida (por ejemplo YYYY-MM-DD).`);
  }
  // Si viene solo la fecha y es el extremo "hasta", se incluye todo el día.
  if (finDelDia && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return `${valor}T23:59:59.999`;
  return valor;
}

function parseIdOpcional(valor, nombre) {
  if (valor === undefined) return undefined;
  const n = Number(valor);
  if (!esEnteroPositivo(n)) throw new ApiError(400, `${nombre} debe ser un entero positivo.`);
  return n;
}

function parseLimite(valor, porDefecto) {
  if (valor === undefined) return porDefecto;
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0 || n > 1000) {
    throw new ApiError(400, 'limite debe ser un entero entre 1 y 1000.');
  }
  return n;
}

function parsePaginacion(q = {}) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(q.pageSize, 10) || 20));
  return { page, pageSize };
}

function validarFiltrosVentas(q = {}) {
  return {
    desde: parseFecha(q.desde, 'desde'),
    hasta: parseFecha(q.hasta, 'hasta', true),
    productoId: parseIdOpcional(q.producto_id, 'producto_id'),
    usuarioId: parseIdOpcional(q.usuario_id, 'usuario_id'),
    ...parsePaginacion(q),
  };
}

function validarRango(q = {}) {
  return {
    desde: parseFecha(q.desde, 'desde'),
    hasta: parseFecha(q.hasta, 'hasta', true),
    limite: parseLimite(q.limite, 50),
  };
}

function validarResumen(q = {}) {
  if (!PERIODOS.includes(q.periodo)) {
    throw new ApiError(400, `periodo debe ser uno de: ${PERIODOS.join(', ')}.`);
  }
  return {
    periodo: q.periodo,
    desde: parseFecha(q.desde, 'desde'),
    hasta: parseFecha(q.hasta, 'hasta', true),
  };
}

function validarFiltrosMovimientos(q = {}) {
  return {
    usuarioId: parseIdOpcional(q.usuario_id, 'usuario_id'),
    desde: parseFecha(q.desde, 'desde'),
    hasta: parseFecha(q.hasta, 'hasta', true),
    ...parsePaginacion(q),
  };
}

function validarFiltrosStock(q = {}) {
  let area;
  if (q.area !== undefined) {
    if (!AREAS.includes(q.area)) throw new ApiError(400, `area debe ser una de: ${AREAS.join(', ')}.`);
    area = q.area;
  }
  return { area, soloBajoMinimo: q.bajo_minimo === 'true', ...parsePaginacion(q) };
}

const MAX_DIAS_PANEL = 731;
const MAX_PRODUCTOS_PANEL = 10;
const PESTANAS_EXPORT = ['ventas', 'productos', 'operacion', 'detalle'];
const LISTADOS_DETALLE = ['ventas', 'stock', 'movimientos'];

function parseFechaPanel(valor, nombre) {
  if (valor === undefined) throw new ApiError(400, `${nombre} es obligatorio (YYYY-MM-DD).`);
  if (!esFechaValida(valor)) throw new ApiError(400, `${nombre} debe ser una fecha válida con formato YYYY-MM-DD.`);
  return valor;
}

function parseProductoIds(valor) {
  if (valor === undefined) return undefined;
  const ids = String(valor).split(',').map((x) => (/^\d+$/.test(x.trim()) ? Number(x.trim()) : NaN));
  if (ids.length > MAX_PRODUCTOS_PANEL || !ids.every(esEnteroPositivo)) {
    throw new ApiError(400, `producto_ids debe ser una lista de hasta ${MAX_PRODUCTOS_PANEL} enteros positivos separados por coma.`);
  }
  return ids;
}

function validarPanel(q = {}) {
  const desde = parseFechaPanel(q.desde, 'desde');
  const hasta = parseFechaPanel(q.hasta, 'hasta');
  if (hasta < desde) throw new ApiError(400, 'hasta no puede ser anterior a desde.');
  if (diasEntre(desde, hasta) > MAX_DIAS_PANEL) {
    throw new ApiError(400, `El rango no puede superar ${MAX_DIAS_PANEL} días.`);
  }
  return {
    desde,
    hasta,
    categoriaId: parseIdOpcional(q.categoria_id, 'categoria_id'),
    productoIds: parseProductoIds(q.producto_ids),
  };
}

function validarExport(pestana, q = {}) {
  if (!PESTANAS_EXPORT.includes(pestana)) {
    throw new ApiError(400, `pestaña debe ser una de: ${PESTANAS_EXPORT.join(', ')}.`);
  }
  if (pestana !== 'detalle') return { pestana, ...validarPanel(q) };
  if (!LISTADOS_DETALLE.includes(q.listado)) {
    throw new ApiError(400, `listado debe ser uno de: ${LISTADOS_DETALLE.join(', ')}.`);
  }
  const validadores = {
    ventas: validarFiltrosVentas,
    stock: validarFiltrosStock,
    movimientos: validarFiltrosMovimientos,
  };
  // El export trae todo el listado: se descarta la paginación.
  const { page, pageSize, ...filtros } = validadores[q.listado](q);
  return { pestana, listado: q.listado, ...filtros };
}

module.exports = {
  validarPanel,
  validarExport,
  validarFiltrosVentas,
  validarRango,
  validarResumen,
  validarFiltrosMovimientos,
  validarFiltrosStock,
};
