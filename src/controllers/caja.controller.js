'use strict';

const cajaService = require('../services/caja.service');
const { validarApertura, validarMovimiento, validarCierre } = require('../validators/caja.validator');
const asyncHandler = require('../utils/asyncHandler');
const cajaModel = require('../models/caja.model');
const ApiError = require('../utils/apiError');

// POST /api/caja/apertura
const abrir = asyncHandler(async (req, res) => {
  const datos = validarApertura(req.body);
  const sesion = await cajaService.abrir(datos, req.user.id);
  res.status(201).json(sesion);
});

// GET /api/caja/actual
const actual = asyncHandler(async (req, res) => {
  res.json(await cajaService.actual());
});

// GET /api/caja?page=1&pageSize=20
const listar = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 20));
  res.json(await cajaService.listar({ page, pageSize }));
});

// POST /api/caja/movimientos
const crearMovimiento = asyncHandler(async (req, res) => {
  const datos = validarMovimiento(req.body);
  const mov = await cajaService.registrarMovimiento(datos, req.user.id);
  res.status(201).json(mov);
});

// POST /api/caja/cierre
const cerrar = asyncHandler(async (req, res) => {
  const datos = validarCierre(req.body);
  const arqueo = await cajaService.cerrar(datos, req.user.id);
  res.json(arqueo);
});

// GET /api/caja/:id/arqueo
const arqueo = asyncHandler(async (req, res) => {
  res.json(await cajaService.arqueo(Number(req.params.id)));
});

// GET /api/caja/:id/movimientos
const listarMovimientos = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const sesion = await cajaModel.buscarPorId(id);
  if (!sesion) throw new ApiError(404, 'Sesión de caja no encontrada.');
  res.json(await cajaModel.listarMovimientos(id));
});

module.exports = { abrir, actual, listar, crearMovimiento, cerrar, arqueo, listarMovimientos };
