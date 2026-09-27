'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/authorize.middleware');
const { exigirUsuarioActivo } = require('../middlewares/usuarioActivo.middleware');
const ctrl = require('../controllers/kds.controller');

const router = Router();

// Pantallas de cocina y barra (KDS). El área concreta la valida el servicio.
router.use(authenticate, authorize('cocina', 'barra', 'jefe_cocina', 'administrador'), exigirUsuarioActivo);

router.get('/', ctrl.listar);
router.patch('/items/:id/listo', ctrl.marcarItem);
router.post('/envios/:id/listo', ctrl.marcarEnvio);

module.exports = router;
