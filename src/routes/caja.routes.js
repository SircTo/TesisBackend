'use strict';

const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const ctrl = require('../controllers/caja.controller');

const router = Router();

router.use(authenticate);

// Apertura y consulta: cualquier rol autenticado.
router.post('/apertura', ctrl.abrir);
router.get('/actual', ctrl.actual);
router.get('/', ctrl.listar);

module.exports = router;
