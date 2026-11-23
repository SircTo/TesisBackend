'use strict';

const reporteService = require('../services/reporte.service');
const reportePanelService = require('../services/reportePanel.service');
const V = require('../validators/reporte.validator');
const asyncHandler = require('../utils/asyncHandler');

// GET /api/reportes/ventas
const ventas = asyncHandler(async (req, res) => {
  res.json(await reporteService.ventas(V.validarFiltrosVentas(req.query)));
});

// GET /api/reportes/productos-mas-vendidos
const productosMasVendidos = asyncHandler(async (req, res) => {
  res.json(await reporteService.productosMasVendidos(V.validarRango(req.query)));
});

// GET /api/reportes/ingresos
const ingresos = asyncHandler(async (req, res) => {
  res.json(await reporteService.ingresos(V.validarRango(req.query)));
});

// GET /api/reportes/stock
const stock = asyncHandler(async (req, res) => {
  res.json(await reporteService.stockActual(V.validarFiltrosStock(req.query)));
});

// GET /api/reportes/movimientos
const movimientos = asyncHandler(async (req, res) => {
  res.json(await reporteService.movimientos(V.validarFiltrosMovimientos(req.query)));
});

// GET /api/reportes/resumen
const resumen = asyncHandler(async (req, res) => {
  res.json(await reporteService.resumenPorPeriodo(V.validarResumen(req.query)));
});

// GET /api/reportes/panel/ventas
const panelVentas = asyncHandler(async (req, res) => {
  res.json(await reportePanelService.panelVentas(V.validarPanel(req.query)));
});

// GET /api/reportes/panel/productos
const panelProductos = asyncHandler(async (req, res) => {
  res.json(await reportePanelService.panelProductos(V.validarPanel(req.query)));
});

// GET /api/reportes/panel/operacion
const panelOperacion = asyncHandler(async (req, res) => {
  res.json(await reportePanelService.panelOperacion(V.validarPanel(req.query)));
});

module.exports = { ventas, productosMasVendidos, ingresos, stock, movimientos, resumen, panelVentas, panelProductos, panelOperacion };
