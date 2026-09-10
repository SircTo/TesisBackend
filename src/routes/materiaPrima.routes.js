'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/authorize.middleware');
const ctrl = require('../controllers/materiaPrima.controller');

const router = Router();

router.use(authenticate);

// Lectura: cualquier usuario autenticado.
router.get('/', ctrl.listar);

// Interruptor global (Fase 2): DEBE ir antes de "/:id" (mismo verbo GET/PUT),
// si no Express interpreta "configuracion" como el :id.
router.get('/configuracion', ctrl.obtenerConfiguracion);
router.put('/configuracion', authorize('administrador'), ctrl.actualizarConfiguracion);

// Por vencer (fecha_caducidad): mismo motivo de orden que "/configuracion".
router.get('/por-vencer', authorize('jefe_cocina', 'administrador'), ctrl.porVencer);

router.get('/:id', ctrl.obtener);
router.get('/:id/movimientos', ctrl.historialStock);

// Gestión: jefe de cocina y administrador.
router.post('/', authorize('jefe_cocina', 'administrador'), ctrl.crear);
router.put('/:id', authorize('jefe_cocina', 'administrador'), ctrl.actualizar);

// Ajuste de stock: jefe de cocina y administrador.
router.post('/:id/stock', authorize('jefe_cocina', 'administrador'), ctrl.ajustarStock);

// Revisión de inventario (corrección por lotes): jefe de cocina y administrador.
router.post('/revision', authorize('jefe_cocina', 'administrador'), ctrl.revisar);

module.exports = router;
