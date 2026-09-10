'use strict';

const request = require('supertest');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/comanda.model');
jest.mock('../src/models/comandaDetalle.model');
jest.mock('../src/models/mesa.model');
jest.mock('../src/models/producto.model');
jest.mock('../src/models/tipoCliente.model');
jest.mock('../src/models/movimientoStock.model');
jest.mock('../src/models/avisoStock.model');
jest.mock('../src/models/recetaProducto.model');
jest.mock('../src/models/materiaPrima.model');
jest.mock('../src/models/movimientoMateriaPrima.model');
jest.mock('../src/models/recetaComandaDescuento.model');
jest.mock('../src/models/configuracionMateriaPrima.model');
jest.mock('../src/models/avisoStockMateriaPrima.model');
jest.mock('../src/models/trazabilidad.model');
jest.mock('../src/models/caja.model');

const comandaModel = require('../src/models/comanda.model');
const detalleModel = require('../src/models/comandaDetalle.model');
const mesaModel = require('../src/models/mesa.model');
const productoModel = require('../src/models/producto.model');
const avisoModel = require('../src/models/avisoStock.model');
const recetaProductoModel = require('../src/models/recetaProducto.model');
const materiaPrimaModel = require('../src/models/materiaPrima.model');
const movimientoMateriaPrimaModel = require('../src/models/movimientoMateriaPrima.model');
const recetaComandaDescuentoModel = require('../src/models/recetaComandaDescuento.model');
const configuracionMateriaPrimaModel = require('../src/models/configuracionMateriaPrima.model');
const avisoModelMP = require('../src/models/avisoStockMateriaPrima.model');
const cajaModel = require('../src/models/caja.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const GARZON = () => `Bearer ${tokenPara('garzon')}`;
const COCINA = () => `Bearer ${tokenPara('jefe_cocina')}`;
const ADMIN = () => `Bearer ${tokenPara('administrador')}`;

describe('/api/comandas', () => {
  beforeEach(() => jest.clearAllMocks());
  beforeEach(() => {
    // Por defecto el cambio de estado del modelo tiene éxito (sin conflicto de
    // concurrencia); los tests de 409 por estado cambiado en paralelo lo
    // sobreescriben explícitamente con mockResolvedValue(null).
    comandaModel.cambiarEstado.mockResolvedValue({ id: 1 });
  });

  it('401 sin token', async () => {
    const res = await request(app).get('/api/comandas');
    expect(res.status).toBe(401);
  });

  it('403 el jefe de cocina no puede crear comandas', async () => {
    const res = await request(app).post('/api/comandas').set('Authorization', COCINA()).send({ mesa_id: 1 });
    expect(res.status).toBe(403);
  });

  it('400 al crear sin mesa_id', async () => {
    const res = await request(app).post('/api/comandas').set('Authorization', GARZON()).send({});
    expect(res.status).toBe(400);
  });

  it('201 el garzón crea una comanda', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue({ id: 1, estado: 'abierta', monto_inicial: 0 });
    mesaModel.buscarPorId.mockResolvedValue({ id: 1, numero: 1, zona_id: 1, estado: 'libre' });
    comandaModel.crear.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
    comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
    detalleModel.listarPorComanda.mockResolvedValue([]);
    const res = await request(app).post('/api/comandas').set('Authorization', GARZON()).send({ mesa_id: 1 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 1, estado: 'abierta' });
    expect(res.body.resumen).toEqual({ subtotal: 0, descuento_tipo_cliente: 0, total: 0 });
  });

  it('409 si la mesa ya tiene una comanda activa', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue({ id: 1, estado: 'abierta', monto_inicial: 0 });
    mesaModel.buscarPorId.mockResolvedValue({ id: 1 });
    comandaModel.crear.mockRejectedValue({ code: '23505' });
    const res = await request(app).post('/api/comandas').set('Authorization', GARZON()).send({ mesa_id: 1 });
    expect(res.status).toBe(409);
  });

  it('409 si no hay una caja abierta al crear una comanda', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    const res = await request(app).post('/api/comandas').set('Authorization', GARZON()).send({ mesa_id: 1 });
    expect(res.status).toBe(409);
    expect(mesaModel.buscarPorId).not.toHaveBeenCalled();
  });

  describe('items', () => {
    it('409 al agregar producto a una comanda no abierta', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'entregada' });
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(409);
    });

    it('409 al agregar producto con stock insuficiente', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 1, disponibilidad: true, estado: 'activo' });
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 5 });
      expect(res.status).toBe(409);
    });

    it('201 al agregar un producto disponible con stock suficiente', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.agregar.mockResolvedValue({ id: 1 });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 1, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 2 });
      expect(res.status).toBe(201);
      expect(res.body.resumen.total).toBe(2000);
    });
  });

  describe('cantidad de ítems', () => {
    it('201 suma la cantidad si el producto ya está en la comanda', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue({ id: 5, producto_id: 1, cantidad: 2 });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(201);
      expect(detalleModel.actualizarCantidad).toHaveBeenCalledWith(5, 3);
    });

    it('200 cambia la cantidad de un ítem (PATCH)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1 });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, stock: 10 });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .patch('/api/comandas/1/items/5')
        .set('Authorization', GARZON())
        .send({ cantidad: 4 });
      expect(res.status).toBe(200);
      expect(detalleModel.actualizarCantidad).toHaveBeenCalledWith(5, 4);
    });

    it('409 al cambiar la cantidad si la comanda no está abierta', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'entregada' });
      const res = await request(app)
        .patch('/api/comandas/1/items/5')
        .set('Authorization', GARZON())
        .send({ cantidad: 4 });
      expect(res.status).toBe(409);
    });
  });

  describe('cambio de estado', () => {
    it('409 ante una transición no permitida (abierta → entregada)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'entregada' });
      expect(res.status).toBe(409);
    });

    it('200 al confirmar (abierta → en_preparacion) con stock suficiente', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 1, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 8, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(200);
    });

    it('409 al confirmar si el stock es insuficiente', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 1, producto_id: 1, producto_nombre: 'Café', cantidad: 99, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue(null); // el UPDATE no afectó filas (stock insuficiente)
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(409);
    });

    it('200 al confirmar con el interruptor apagado no toca materia prima', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 8, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: false });
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(200);
      expect(recetaProductoModel.listarPorProductos).not.toHaveBeenCalled();
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
      expect(recetaComandaDescuentoModel.registrar).not.toHaveBeenCalled();
    });

    it('200 al confirmar con el interruptor prendido y el producto sin receta no toca materia prima', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 8, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
      recetaProductoModel.listarPorProductos.mockResolvedValue([]);
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(200);
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('200 al confirmar con receta descuenta cada materia prima y guarda el snapshot', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 7, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
      recetaProductoModel.listarPorProductos.mockResolvedValue([
        { producto_id: 1, materia_prima_id: 5, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.2 },
      ]);
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: 4.4, stock_minimo: 1 });
      avisoModelMP.buscarPendiente.mockResolvedValue(null);
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(200);
      expect(materiaPrimaModel.ajustarStock).toHaveBeenCalledWith(5, -0.6, expect.any(Function));
      expect(movimientoMateriaPrimaModel.registrar).toHaveBeenCalledWith(
        { materiaPrimaId: 5, usuarioId: 1, tipo: 'consumo', cantidad: -0.6, motivo: 'Comanda #1' },
        expect.any(Function)
      );
      expect(recetaComandaDescuentoModel.registrar).toHaveBeenCalledWith(
        { comandaDetalleId: 10, materiaPrimaId: 5, cantidad: 0.6 },
        expect.any(Function)
      );
    });

    it('200 al confirmar descuenta materia prima aunque quede negativa (nunca bloquea)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 1, precio_unitario: 4000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 9, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
      recetaProductoModel.listarPorProductos.mockResolvedValue([
        { producto_id: 1, materia_prima_id: 5, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 10 },
      ]);
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: -8, stock_minimo: 1 });
      avisoModelMP.buscarPendiente.mockResolvedValue(null);
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(200);
      expect(avisoModelMP.crear).toHaveBeenCalledWith({ materiaPrimaId: 5, stockAlGenerar: -8 });
    });

    it('409 si la comanda cambió de estado concurrentemente mientras se confirmaba', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 8, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: false });
      comandaModel.cambiarEstado.mockResolvedValue(null); // el UPDATE no afectó filas: otra llamada ya cambió el estado
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'en_preparacion', expect.any(Function), 'abierta');
      expect(res.status).toBe(409);
    });

    it('200 con interruptor apagado por defecto (configuración no definida) no toca materia prima', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 8, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      // configuracionMateriaPrimaModel.obtener sin mockear: automock de Jest resuelve undefined.
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(200);
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
    });
  });

  describe('entrega parcial', () => {
    it('403 un jefe de cocina no puede entregar un ítem', async () => {
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', COCINA());
      expect(res.status).toBe(403);
    });

    it('409 si la comanda no está en preparación', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(409);
    });

    it('404 si el ítem no pertenece a la comanda', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 2, entregado: false });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(404);
      expect(detalleModel.marcarEntregado).not.toHaveBeenCalled();
    });

    it('409 si el ítem ya estaba entregado', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: true });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(409);
    });

    it('200 entrega un ítem sin marcar la comanda como entregada si quedan otros pendientes', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.todosEntregados.mockResolvedValue(false);
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 5, producto_id: 1, producto_nombre: 'Café', cantidad: 1, precio_unitario: 1000, descuento_porcentaje: '0', entregado: true },
        { id: 6, producto_id: 2, producto_nombre: 'Té', cantidad: 1, precio_unitario: 900, descuento_porcentaje: '0', entregado: false },
      ]);
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(detalleModel.marcarEntregado).toHaveBeenCalledWith(5, expect.any(Function));
      expect(comandaModel.cambiarEstado).not.toHaveBeenCalled();
    });

    it('200 entrega el último ítem pendiente y transiciona la comanda a entregada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 6, comanda_id: 1, entregado: false });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.todosEntregados.mockResolvedValue(true);
      comandaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'entregada' });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 5, producto_id: 1, producto_nombre: 'Café', cantidad: 1, precio_unitario: 1000, descuento_porcentaje: '0', entregado: true },
        { id: 6, producto_id: 2, producto_nombre: 'Té', cantidad: 1, precio_unitario: 900, descuento_porcentaje: '0', entregado: true },
      ]);
      const res = await request(app)
        .patch('/api/comandas/1/items/6/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'entregada', expect.any(Function), 'en_preparacion');
    });

    it('409 si la comanda cambió de estado concurrentemente al entregar el último ítem', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 6, comanda_id: 1, entregado: false });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.todosEntregados.mockResolvedValue(true);
      comandaModel.cambiarEstado.mockResolvedValue(null);
      const res = await request(app)
        .patch('/api/comandas/1/items/6/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(409);
    });

    it('409 si la comanda fue anulada justo antes de tomar el lock', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'anulada' });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(409);
      expect(detalleModel.marcarEntregado).not.toHaveBeenCalled();
    });

    it('200 la transición manual a entregada marca todos los ítems como entregados', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'entregada' });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .patch('/api/comandas/1/estado')
        .set('Authorization', GARZON())
        .send({ estado: 'entregada' });
      expect(res.status).toBe(200);
      expect(detalleModel.marcarTodosEntregados).toHaveBeenCalledWith(1, expect.any(Function));
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'entregada', expect.any(Function), 'en_preparacion');
    });

    it('toma un lock sobre la comanda antes de marcar el ítem entregado', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.todosEntregados.mockResolvedValue(false);
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
    });
  });

  describe('solicitar cuenta', () => {
    it('200 marca la mesa como pagando para una comanda entregada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'entregada', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'pagando' });
      const res = await request(app).post('/api/comandas/1/solicitar-cuenta').set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(mesaModel.cambiarEstado).toHaveBeenCalledWith(1, 'pagando');
    });

    it('409 si la comanda no está entregada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta' });
      const res = await request(app).post('/api/comandas/1/solicitar-cuenta').set('Authorization', GARZON());
      expect(res.status).toBe(409);
    });
  });

  describe('anular', () => {
    it('403 un garzón no puede anular una comanda', async () => {
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', GARZON());
      expect(res.status).toBe(403);
    });

    it('200 anula una comanda abierta sin tocar stock ni materia prima', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(200);
      // La única llamada esperada viene de obtener(id) al final de anular(), que
      // siempre arma la respuesta; una comanda "abierta" no dispara la reversión
      // de ítems (que llamaría a listarPorComanda una segunda vez).
      expect(detalleModel.listarPorComanda).toHaveBeenCalledTimes(1);
      expect(productoModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('200 anula una comanda confirmada: devuelve stock de producto y de materia prima según el snapshot', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      recetaComandaDescuentoModel.listarPorComandaDetalleIds.mockResolvedValue([{ comanda_detalle_id: 10, materia_prima_id: 5, cantidad: 0.6 }]);
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: 5, stock_minimo: 1 });
      avisoModelMP.buscarPendiente.mockResolvedValue(null);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'libre' });
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(200);
      expect(productoModel.ajustarStock).toHaveBeenCalledWith(1, 3, expect.any(Function));
      expect(materiaPrimaModel.ajustarStock).toHaveBeenCalledWith(5, 0.6, expect.any(Function));
      expect(movimientoMateriaPrimaModel.registrar).toHaveBeenCalledWith(
        { materiaPrimaId: 5, usuarioId: 1, tipo: 'ingreso', cantidad: 0.6, motivo: 'Anulación comanda #1' },
        expect.any(Function)
      );
    });

    it('200 anula una comanda confirmada sin snapshot (comanda anterior a esta fase) sin tocar materia prima', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'libre' });
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(200);
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('409 si la comanda cambió de estado concurrentemente mientras se anulaba', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      comandaModel.cambiarEstado.mockResolvedValue(null); // idem: otra llamada ya cambió el estado
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'anulada', expect.any(Function), 'en_preparacion');
      expect(res.status).toBe(409);
    });

    it('anular nunca vuelve a leer la receta actual del producto', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      recetaComandaDescuentoModel.listarPorComandaDetalleIds.mockResolvedValue([]);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'libre' });
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(200);
      expect(recetaProductoModel.listarPorProductos).not.toHaveBeenCalled();
    });
  });

  // Ata el valor exacto que confirmar() escribe en el snapshot con lo que anular() debe revertir,
  // en vez de testear cada lado con números hardcodeados independientes.
  it('round-trip: lo que se descuenta al confirmar es exactamente lo que se revierte al anular', async () => {
    // --- Confirmar ---
    comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
    detalleModel.listarPorComanda.mockResolvedValue([
      { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000, descuento_porcentaje: '0' },
    ]);
    productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 7, stock_minimo: 5 });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
    recetaProductoModel.listarPorProductos.mockResolvedValue([
      { producto_id: 1, materia_prima_id: 5, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.2 },
    ]);
    materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: 4.4, stock_minimo: 1 });
    avisoModelMP.buscarPendiente.mockResolvedValue(null);

    const resConfirmar = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
    expect(resConfirmar.status).toBe(200);

    // Capturamos EXACTAMENTE lo que se escribió en el snapshot al confirmar.
    const snapshotEscrito = recetaComandaDescuentoModel.registrar.mock.calls[0][0];
    expect(snapshotEscrito).toEqual({ comandaDetalleId: 10, materiaPrimaId: 5, cantidad: 0.6 });

    // --- Anular, alimentando el mock de lectura con EXACTAMENTE lo que se acaba de capturar ---
    jest.clearAllMocks();
    comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
    comandaModel.cambiarEstado.mockResolvedValue({ id: 1 });
    detalleModel.listarPorComanda.mockResolvedValue([
      { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000, descuento_porcentaje: '0' },
    ]);
    productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    recetaComandaDescuentoModel.listarPorComandaDetalleIds.mockResolvedValue([
      { comanda_detalle_id: snapshotEscrito.comandaDetalleId, materia_prima_id: snapshotEscrito.materiaPrimaId, cantidad: snapshotEscrito.cantidad },
    ]);
    materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: 5, stock_minimo: 1 });
    avisoModelMP.buscarPendiente.mockResolvedValue(null);
    mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'libre' });

    const resAnular = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
    expect(resAnular.status).toBe(200);
    // La reversión usa exactamente la cantidad positiva que se guardó al confirmar: net cero.
    expect(materiaPrimaModel.ajustarStock).toHaveBeenCalledWith(
      snapshotEscrito.materiaPrimaId,
      snapshotEscrito.cantidad,
      expect.any(Function)
    );
  });
});
