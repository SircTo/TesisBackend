'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/authorize.middleware');
const ctrl = require('../controllers/caja.controller');

const router = Router();

router.use(authenticate);

// Apertura y consulta: cualquier rol autenticado.
router.post('/apertura', ctrl.abrir);
router.post('/cierre', ctrl.cerrar);
router.get('/actual', ctrl.actual);
router.get('/', ctrl.listar);

// Movimientos: solo administrador y jefe de cocina.
router.post('/movimientos', authorize('administrador', 'jefe_cocina'), ctrl.crearMovimiento);

// Arqueo de una sesión: después de las rutas literales.
router.get('/:id/arqueo', ctrl.arqueo);
router.get('/:id/movimientos', ctrl.listarMovimientos);

module.exports = router;
