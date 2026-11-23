'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/authorize.middleware');
const ctrl = require('../controllers/reporte.controller');

const router = Router();

// Todos los reportes son exclusivos del administrador (RF_22, RF_23).
router.use(authenticate, authorize('administrador'));

router.get('/ventas', ctrl.ventas);
router.get('/productos-mas-vendidos', ctrl.productosMasVendidos);
router.get('/ingresos', ctrl.ingresos);
router.get('/resumen', ctrl.resumen);
router.get('/stock', ctrl.stock);
router.get('/movimientos', ctrl.movimientos);

// Paneles por pestaña (período actual comparado con el anterior).
router.get('/panel/ventas', ctrl.panelVentas);
router.get('/panel/productos', ctrl.panelProductos);
router.get('/panel/operacion', ctrl.panelOperacion);

// Exportación a Excel de la pestaña (en detalle, del listado elegido).
router.get('/export/:pestana', ctrl.exportar);

module.exports = router;
