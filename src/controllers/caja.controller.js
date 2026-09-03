'use strict';

const cajaService = require('../services/caja.service');
const { validarApertura, validarMovimiento, validarCierre } = require('../validators/caja.validator');
const asyncHandler = require('../utils/asyncHandler');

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
  const datos = validarMovimiento(req.body, req.file);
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
  res.json(await cajaService.listarMovimientos(Number(req.params.id)));
});

// GET /api/caja/movimientos/:id/adjunto
const obtenerAdjunto = asyncHandler(async (req, res) => {
  const adjunto = await cajaService.obtenerAdjuntoMovimiento(Number(req.params.id));
  res.set('Content-Type', adjunto.mime_type);
  res.set('X-Content-Type-Options', 'nosniff');
  res.send(adjunto.datos);
});

module.exports = {
  abrir, actual, listar, crearMovimiento, cerrar, arqueo, listarMovimientos, obtenerAdjunto,
};
