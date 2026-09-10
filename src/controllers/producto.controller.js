'use strict';

const productoService = require('../services/producto.service');
const recetaProductoService = require('../services/recetaProducto.service');
const {
  validarCrear,
  validarActualizar,
  validarAjusteStock,
  validarFiltros,
  validarRevision,
} = require('../validators/producto.validator');
const { validarReemplazo } = require('../validators/recetaProducto.validator');
const asyncHandler = require('../utils/asyncHandler');

// GET /api/productos  (filtros: ?categoria_id= &area= &disponibilidad= &estado=)
const listar = asyncHandler(async (req, res) => {
  const filtros = validarFiltros(req.query);
  res.json(await productoService.listar(filtros));
});

// GET /api/productos/:id
const obtener = asyncHandler(async (req, res) => {
  res.json(await productoService.obtener(Number(req.params.id)));
});

// POST /api/productos
const crear = asyncHandler(async (req, res) => {
  const datos = validarCrear(req.body);
  const producto = await productoService.crear(datos, req.user.id);
  res.status(201).json(producto);
});

// PUT /api/productos/:id  (no modifica el stock)
const actualizar = asyncHandler(async (req, res) => {
  const cambios = validarActualizar(req.body);
  const producto = await productoService.actualizar(Number(req.params.id), cambios, req.user.id);
  res.json(producto);
});

// POST /api/productos/:id/stock  (ajuste de stock, RF_17)
const ajustarStock = asyncHandler(async (req, res) => {
  const datos = validarAjusteStock(req.body);
  const producto = await productoService.ajustarStock(Number(req.params.id), datos, req.user.id);
  res.json(producto);
});

// GET /api/productos/:id/movimientos?page=&pageSize=
const historialStock = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 20));
  res.json(await productoService.historialStock(Number(req.params.id), { page, pageSize }));
});

// POST /api/productos/revision  (revisión de inventario, RF de auditoría de stock)
const revisar = asyncHandler(async (req, res) => {
  const items = validarRevision(req.body);
  const resultado = await productoService.revisarInventario(items, req.user.id);
  res.json(resultado);
});

// GET /api/productos/por-vencer
const porVencer = asyncHandler(async (req, res) => {
  res.json(await productoService.porVencer());
});

// GET /api/productos/:id/receta
const obtenerReceta = asyncHandler(async (req, res) => {
  res.json(await recetaProductoService.obtener(Number(req.params.id)));
});

// PUT /api/productos/:id/receta  (reemplaza la receta completa)
const guardarReceta = asyncHandler(async (req, res) => {
  const items = validarReemplazo(req.body);
  const receta = await recetaProductoService.reemplazar(Number(req.params.id), items, req.user.id);
  res.json(receta);
});

module.exports = { listar, obtener, crear, actualizar, ajustarStock, historialStock, revisar, obtenerReceta, guardarReceta, porVencer };
