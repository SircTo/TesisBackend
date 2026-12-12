'use strict';

const ApiError = require('../utils/apiError');

const AREAS = ['cocina', 'barra'];
const ESTADOS = ['activo', 'inactivo'];

const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;
const esEnteroNoNegativo = (v) => Number.isInteger(v) && v >= 0;
// Date.parse hace roll-over de días fuera de rango (ej. "2026-02-30" → 2 de
// marzo) en vez de rechazarlos: se vuelve a formatear el resultado y se
// compara contra el string original para detectar ese caso.
function esFechaValida(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const MSG_COSTO = 'El costo debe ser un entero mayor o igual a 0.';

function validarCrear(body = {}) {
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre) throw new ApiError(400, 'El nombre del producto es obligatorio.');
  if (!esEnteroNoNegativo(body.precio)) {
    throw new ApiError(400, 'El precio debe ser un entero mayor o igual a 0.');
  }
  if (!AREAS.includes(body.area)) {
    throw new ApiError(400, `El área debe ser una de: ${AREAS.join(', ')}.`);
  }
  if (body.categoria_id !== undefined && body.categoria_id !== null && !esEnteroPositivo(body.categoria_id)) {
    throw new ApiError(400, 'categoria_id debe ser un entero positivo.');
  }
  if (body.stock !== undefined && !esEnteroNoNegativo(body.stock)) {
    throw new ApiError(400, 'El stock debe ser un entero mayor o igual a 0.');
  }
  if (body.stock_minimo !== undefined && !esEnteroNoNegativo(body.stock_minimo)) {
    throw new ApiError(400, 'El stock mínimo debe ser un entero mayor o igual a 0.');
  }
  if (body.disponibilidad !== undefined && typeof body.disponibilidad !== 'boolean') {
    throw new ApiError(400, 'disponibilidad debe ser booleano (true/false).');
  }
  if (body.costo !== undefined && body.costo !== null && !esEnteroNoNegativo(body.costo)) {
    throw new ApiError(400, MSG_COSTO);
  }
  if (body.fecha_caducidad !== undefined && body.fecha_caducidad !== null && !esFechaValida(body.fecha_caducidad)) {
    throw new ApiError(400, 'fecha_caducidad debe tener el formato AAAA-MM-DD.');
  }
  return {
    nombre,
    categoriaId: body.categoria_id,
    precio: body.precio,
    stock: body.stock,
    stockMinimo: body.stock_minimo,
    disponibilidad: body.disponibilidad,
    area: body.area,
    fechaCaducidad: body.fecha_caducidad,
    costo: body.costo,
  };
}

function validarActualizar(body = {}) {
  const cambios = {};
  if (body.nombre !== undefined) {
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    if (!nombre) throw new ApiError(400, 'El nombre no puede estar vacío.');
    cambios.nombre = nombre;
  }
  if (body.categoria_id !== undefined) {
    // null quita la categoría del producto.
    if (body.categoria_id !== null && !esEnteroPositivo(body.categoria_id)) {
      throw new ApiError(400, 'categoria_id debe ser un entero positivo.');
    }
    cambios.categoriaId = body.categoria_id;
  }
  if (body.precio !== undefined) {
    if (!esEnteroNoNegativo(body.precio)) throw new ApiError(400, 'El precio debe ser un entero mayor o igual a 0.');
    cambios.precio = body.precio;
  }
  if (body.stock_minimo !== undefined) {
    if (!esEnteroNoNegativo(body.stock_minimo)) throw new ApiError(400, 'El stock mínimo debe ser un entero mayor o igual a 0.');
    cambios.stockMinimo = body.stock_minimo;
  }
  if (body.disponibilidad !== undefined) {
    if (typeof body.disponibilidad !== 'boolean') throw new ApiError(400, 'disponibilidad debe ser booleano (true/false).');
    cambios.disponibilidad = body.disponibilidad;
  }
  if (body.area !== undefined) {
    if (!AREAS.includes(body.area)) throw new ApiError(400, `El área debe ser una de: ${AREAS.join(', ')}.`);
    cambios.area = body.area;
  }
  if (body.estado !== undefined) {
    if (!ESTADOS.includes(body.estado)) throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    cambios.estado = body.estado;
  }
  if (body.fecha_caducidad !== undefined) {
    if (body.fecha_caducidad !== null && !esFechaValida(body.fecha_caducidad)) {
      throw new ApiError(400, 'fecha_caducidad debe tener el formato AAAA-MM-DD.');
    }
    cambios.fechaCaducidad = body.fecha_caducidad; // null explícito = borrar la fecha
  }
  if (body.costo !== undefined) {
    if (body.costo !== null && !esEnteroNoNegativo(body.costo)) throw new ApiError(400, MSG_COSTO);
    cambios.costo = body.costo; // null explícito = borrar el costo
  }
  if (Object.keys(cambios).length === 0) {
    throw new ApiError(400, 'No se enviaron cambios para actualizar.');
  }
  return cambios;
}

function validarAjusteStock(body = {}) {
  if (!Number.isInteger(body.cantidad) || body.cantidad === 0) {
    throw new ApiError(400, 'cantidad debe ser un entero distinto de 0 (positivo suma, negativo descuenta).');
  }
  const motivo = typeof body.motivo === 'string' ? body.motivo.trim() : undefined;
  return { cantidad: body.cantidad, motivo };
}

function validarFiltros(query = {}) {
  const f = {};
  if (query.categoria_id !== undefined) {
    const n = Number(query.categoria_id);
    if (!esEnteroPositivo(n)) throw new ApiError(400, 'categoria_id debe ser un entero positivo.');
    f.categoriaId = n;
  }
  if (query.area !== undefined) {
    if (!AREAS.includes(query.area)) throw new ApiError(400, `El área debe ser una de: ${AREAS.join(', ')}.`);
    f.area = query.area;
  }
  if (query.disponibilidad !== undefined) {
    if (query.disponibilidad !== 'true' && query.disponibilidad !== 'false') {
      throw new ApiError(400, 'disponibilidad debe ser true o false.');
    }
    f.disponibilidad = query.disponibilidad === 'true';
  }
  if (query.estado !== undefined) {
    if (!ESTADOS.includes(query.estado)) throw new ApiError(400, `El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    f.estado = query.estado;
  }
  if (query.nombre !== undefined) {
    const nombre = String(query.nombre).trim();
    if (nombre) f.nombre = nombre;
  }
  // La paginación es opcional: solo se activa si se envía "page" (catálogos/selects
  // que necesitan la lista completa para filtrar en el cliente no la envían).
  if (query.page !== undefined) {
    f.page = Math.max(1, parseInt(query.page, 10) || 1);
    f.pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize, 10) || 20));
  }
  return f;
}

// Revisión de inventario: lista de { producto_id, stock_real, observacion? }.
function validarRevision(body = {}) {
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ApiError(400, 'Debe incluir al menos un producto en la revisión.');
  }
  const items = body.items.map((it, i) => {
    if (!it || typeof it !== 'object') throw new ApiError(400, `El ítem ${i + 1} es inválido.`);
    if (!esEnteroPositivo(it.producto_id)) {
      throw new ApiError(400, `producto_id del ítem ${i + 1} debe ser un entero positivo.`);
    }
    if (!esEnteroNoNegativo(it.stock_real)) {
      throw new ApiError(400, `stock_real del ítem ${i + 1} debe ser un entero mayor o igual a 0.`);
    }
    if (it.observacion !== undefined && typeof it.observacion !== 'string') {
      throw new ApiError(400, `observacion del ítem ${i + 1} debe ser texto.`);
    }
    const observacion = typeof it.observacion === 'string' ? it.observacion.trim() : undefined;
    return { productoId: it.producto_id, stockReal: it.stock_real, observacion: observacion || undefined };
  });
  return items;
}

module.exports = { esFechaValida, validarCrear, validarActualizar, validarAjusteStock, validarFiltros, validarRevision };
