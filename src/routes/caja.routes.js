'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/authorize.middleware');
const { subirAdjunto } = require('../middlewares/upload.middleware');
const ctrl = require('../controllers/caja.controller');

const router = Router();

router.use(authenticate);

// Apertura, cierre y consulta del estado actual: cualquier rol autenticado.
router.post('/apertura', ctrl.abrir);
router.post('/cierre', ctrl.cerrar);
router.get('/actual', ctrl.actual);

// Historial de sesiones (arqueos pasados): solo administrador y jefe de cocina.
router.get('/', authorize('administrador', 'jefe_cocina'), ctrl.listar);

// Movimientos: solo administrador y jefe de cocina. subirAdjunto procesa el
// multipart/form-data (incluye el archivo opcional "adjunto") antes de llegar
// al controlador.
router.post('/movimientos', authorize('administrador', 'jefe_cocina'), subirAdjunto, ctrl.crearMovimiento);

// GET /api/caja/movimientos/:id/adjunto — mismo acceso que ver el detalle de
// movimientos (cualquier rol autenticado, sin authorize extra).
router.get('/movimientos/:id/adjunto', ctrl.obtenerAdjunto);

// Arqueo de una sesión: después de las rutas literales. Detalle de arqueo
// restringido igual que el historial; la lista de movimientos de una sesión
// (usada también en el resumen de la caja abierta) queda para cualquier rol.
router.get('/:id/arqueo', authorize('administrador', 'jefe_cocina'), ctrl.arqueo);
router.get('/:id/movimientos', ctrl.listarMovimientos);

module.exports = router;
