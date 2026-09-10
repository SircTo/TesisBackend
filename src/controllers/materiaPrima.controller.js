'use strict';

const materiaPrimaService = require('../services/materiaPrima.service');
const { validarCrear, validarActualizar, validarAjusteStock, validarFiltros, validarRevision } = require('../validators/materiaPrima.validator');
const configuracionMateriaPrimaService = require('../services/configuracionMateriaPrima.service');
const { validarActualizar: validarActualizarConfiguracion } = require('../validators/configuracionMateriaPrima.validator');
const asyncHandler = require('../utils/asyncHandler');

// GET /api/materias-primas  (filtros: ?estado= &nombre=)
const listar = asyncHandler(async (req, res) => {
  const filtros = validarFiltros(req.query);
  res.json(await materiaPrimaService.listar(filtros));
});

// GET /api/materias-primas/:id
const obtener = asyncHandler(async (req, res) => {
  res.json(await materiaPrimaService.obtener(Number(req.params.id)));
});

// POST /api/materias-primas
const crear = asyncHandler(async (req, res) => {
  const datos = validarCrear(req.body);
  const materiaPrima = await materiaPrimaService.crear(datos, req.user.id);
  res.status(201).json(materiaPrima);
});

// PUT /api/materias-primas/:id  (no modifica el stock)
const actualizar = asyncHandler(async (req, res) => {
  const cambios = validarActualizar(req.body);
  const materiaPrima = await materiaPrimaService.actualizar(Number(req.params.id), cambios, req.user.id);
  res.json(materiaPrima);
});

// POST /api/materias-primas/:id/stock  (ajuste de stock)
const ajustarStock = asyncHandler(async (req, res) => {
  const datos = validarAjusteStock(req.body);
  const materiaPrima = await materiaPrimaService.ajustarStock(Number(req.params.id), datos, req.user.id);
  res.json(materiaPrima);
});

// GET /api/materias-primas/:id/movimientos?page=&pageSize=
const historialStock = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 20));
  res.json(await materiaPrimaService.historialStock(Number(req.params.id), { page, pageSize }));
});

// GET /api/materias-primas/por-vencer
const porVencer = asyncHandler(async (req, res) => {
  res.json(await materiaPrimaService.porVencer());
});

// POST /api/materias-primas/revision  (revisión de inventario)
const revisar = asyncHandler(async (req, res) => {
  const items = validarRevision(req.body);
  const resultado = await materiaPrimaService.revisarInventario(items, req.user.id);
  res.json(resultado);
});

// GET /api/materias-primas/configuracion
const obtenerConfiguracion = asyncHandler(async (req, res) => {
  res.json(await configuracionMateriaPrimaService.obtener());
});

// PUT /api/materias-primas/configuracion  (solo administrador)
const actualizarConfiguracion = asyncHandler(async (req, res) => {
  const valor = validarActualizarConfiguracion(req.body);
  res.json(await configuracionMateriaPrimaService.actualizar(valor, req.user.id));
});

module.exports = { listar, obtener, crear, actualizar, ajustarStock, historialStock, revisar, obtenerConfiguracion, actualizarConfiguracion, porVencer };
