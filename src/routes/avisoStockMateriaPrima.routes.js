'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/authorize.middleware');
const ctrl = require('../controllers/avisoStockMateriaPrima.controller');

const router = Router();

// Los avisos los consultan administrador y jefe de cocina.
router.use(authenticate, authorize('administrador', 'jefe_cocina'));

router.get('/', ctrl.listar);

module.exports = router;
