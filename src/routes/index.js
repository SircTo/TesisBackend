'use strict';

const { Router } = require('express');
const { bloquearRolesEstacion } = require('../middlewares/soloEstacion.middleware');

const router = Router();

// Healthcheck: permite verificar que la API está viva.
// GET /api/health
router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'sjmr-backend' });
});

// Rutas abiertas a las cuentas de estación: login y su pantalla KDS.
router.use('/auth', require('./auth.routes'));
router.use('/kds', require('./kds.routes'));

// Desde aquí, las cuentas de estación (cocina, barra) reciben 403.
router.use(bloquearRolesEstacion);

// Módulos del sistema
router.use('/usuarios', require('./usuario.routes'));
router.use('/zonas', require('./zona.routes'));
router.use('/mesas', require('./mesa.routes'));
router.use('/categorias', require('./categoria.routes'));
router.use('/productos', require('./producto.routes'));
router.use('/materias-primas', require('./materiaPrima.routes'));
router.use('/avisos-stock', require('./avisoStock.routes'));
router.use('/avisos-stock-materia-prima', require('./avisoStockMateriaPrima.routes'));
router.use('/tipos-cliente', require('./tipoCliente.routes'));
router.use('/comandas', require('./comanda.routes'));
router.use('/ventas', require('./venta.routes'));
router.use('/caja', require('./caja.routes'));
router.use('/reportes', require('./reporte.routes'));

module.exports = router;
