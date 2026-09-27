'use strict';

const kdsService = require('../services/kds.service');
const { validarArea, validarListo } = require('../validators/kds.validator');
const asyncHandler = require('../utils/asyncHandler');

// GET /api/kds?area=cocina|barra
const listar = asyncHandler(async (req, res) => {
  const area = validarArea(req.query.area);
  res.json(await kdsService.listar(area, req.user.rol));
});

// PATCH /api/kds/items/:id/listo
const marcarItem = asyncHandler(async (req, res) => {
  const listo = validarListo(req.body);
  res.json(await kdsService.marcarItem(Number(req.params.id), listo, req.user.rol));
});

// POST /api/kds/envios/:id/listo
const marcarEnvio = asyncHandler(async (req, res) => {
  const area = validarArea(req.body && req.body.area);
  res.json(await kdsService.marcarEnvio(Number(req.params.id), area, req.user.rol));
});

module.exports = { listar, marcarItem, marcarEnvio };
