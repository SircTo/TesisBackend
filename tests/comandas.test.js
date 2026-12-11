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
jest.mock('../src/models/comandaEnvio.model');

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
const trazabilidadModel = require('../src/models/trazabilidad.model');
const cajaModel = require('../src/models/caja.model');
const envioModel = require('../src/models/comandaEnvio.model');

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
    envioModel.crear.mockResolvedValue({ id: 50, comanda_id: 1, numero: 1 });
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
    it('409 al agregar producto a una comanda pagada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'pagada' });
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(409);
    });

    it('201 permite agregar una segunda ronda a una comanda en preparación', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 3, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 3, estado: 'en_preparacion' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue(null);
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app).post('/api/comandas/1/items').set('Authorization', GARZON()).send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(201);
      expect(detalleModel.agregar).toHaveBeenCalled();
      expect(comandaModel.cambiarEstado).not.toHaveBeenCalled();
    });

    it('201 agregar a una comanda entregada la devuelve a en_preparacion y la mesa a ocupada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 3, estado: 'entregada', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 3, estado: 'entregada' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue(null);
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app).post('/api/comandas/1/items').set('Authorization', GARZON()).send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(201);
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'en_preparacion', expect.any(Function), 'entregada');
      expect(mesaModel.cambiarEstado).toHaveBeenCalledWith(3, 'ocupada', expect.any(Function));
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
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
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

    it('409 si la comanda cambió a un estado no editable justo antes de tomar el lock al agregar un ítem', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue(null);
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'pagada' });
      const res = await request(app).post('/api/comandas/1/items').set('Authorization', GARZON()).send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(409);
      expect(detalleModel.agregar).not.toHaveBeenCalled();
    });
  });

  describe('cantidad de ítems', () => {
    it('201 suma la cantidad si el producto ya está en la comanda', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue({ id: 5, producto_id: 1, cantidad: 2 });
      detalleModel.actualizarCantidad.mockResolvedValue({ id: 5, producto_id: 1, cantidad: 3 });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(201);
      expect(detalleModel.actualizarCantidad).toHaveBeenCalledWith(5, 3, expect.any(Function));
    });

    it('409 si el producto existente se envía justo antes de sumarle la cantidad (guard de concurrencia)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue({ id: 5, producto_id: 1, cantidad: 2 });
      detalleModel.actualizarCantidad.mockResolvedValue(null); // un envío concurrente ya lo marcó (envio_id ya no es NULL)
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 1 });
      expect(res.status).toBe(409);
    });

    it('200 cambia la cantidad de un ítem (PATCH)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1 });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, stock: 10 });
      detalleModel.actualizarCantidad.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, cantidad: 4 });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .patch('/api/comandas/1/items/5')
        .set('Authorization', GARZON())
        .send({ cantidad: 4 });
      expect(res.status).toBe(200);
      // El lock de la comanda se toma antes que el UPDATE del ítem (mismo orden que enviar()/agregarItem()).
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
      expect(detalleModel.actualizarCantidad).toHaveBeenCalledWith(5, 4, expect.any(Function));
    });

    it('409 al cambiar la cantidad de un producto ya enviado', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: 50 });
      const res = await request(app).patch('/api/comandas/1/items/5').set('Authorization', GARZON()).send({ cantidad: 4 });
      expect(res.status).toBe(409);
      expect(detalleModel.actualizarCantidad).not.toHaveBeenCalled();
    });

    it('409 si el ítem se envía justo antes de tomar el lock al cambiar la cantidad (re-lectura bajo el lock)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, stock: 10 });
      detalleModel.buscarPorId
        .mockResolvedValueOnce({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null }) // lectura previa al lock
        .mockResolvedValueOnce({ id: 5, comanda_id: 1, producto_id: 1, envio_id: 50 }); // re-lectura bajo el lock: ya se envió
      const res = await request(app).patch('/api/comandas/1/items/5').set('Authorization', GARZON()).send({ cantidad: 4 });
      expect(res.status).toBe(409);
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
      expect(detalleModel.actualizarCantidad).not.toHaveBeenCalled();
    });

    it('409 al quitar un producto ya enviado', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: 50 });
      const res = await request(app).delete('/api/comandas/1/items/5').set('Authorization', GARZON());
      expect(res.status).toBe(409);
      expect(detalleModel.eliminar).not.toHaveBeenCalled();
    });

    it('409 si el ítem se envía justo antes de tomar el lock al eliminarlo (re-lectura bajo el lock)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId
        .mockResolvedValueOnce({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null }) // lectura previa al lock
        .mockResolvedValueOnce({ id: 5, comanda_id: 1, producto_id: 1, envio_id: 50 }); // re-lectura bajo el lock: ya se envió
      const res = await request(app).delete('/api/comandas/1/items/5').set('Authorization', GARZON());
      expect(res.status).toBe(409);
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
      expect(detalleModel.eliminar).not.toHaveBeenCalled();
    });

    it('409 al cambiar la cantidad si la comanda está pagada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'pagada' });
      const res = await request(app).patch('/api/comandas/1/items/5').set('Authorization', GARZON()).send({ cantidad: 4 });
      expect(res.status).toBe(409);
    });

    it('201 al sumar cantidad de un producto por enviar no toca su observación', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', precio: 1000, stock: 10, disponibilidad: true, estado: 'activo' });
      detalleModel.buscarEnComandaPorProducto.mockResolvedValue({ id: 5, producto_id: 1, cantidad: 2, observaciones: 'sin azúcar' });
      detalleModel.actualizarCantidad.mockResolvedValue({ id: 5, producto_id: 1, cantidad: 3 });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      const res = await request(app)
        .post('/api/comandas/1/items')
        .set('Authorization', GARZON())
        .send({ producto_id: 1, cantidad: 1, observaciones: 'otra cosa' });
      expect(res.status).toBe(201);
      expect(detalleModel.actualizarCantidad).toHaveBeenCalled();
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
      expect(detalleModel.agregar).not.toHaveBeenCalled();
    });
  });

  describe('observaciones de ítems', () => {
    const patch = (body, auth = GARZON()) =>
      request(app).patch('/api/comandas/1/items/5/observaciones').set('Authorization', auth).send(body);
    const preparar = () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'abierta' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null });
      detalleModel.actualizarObservaciones.mockResolvedValue({ id: 5, comanda_id: 1, observaciones: 'sin cebolla' });
      detalleModel.listarPorComanda.mockResolvedValue([]);
    };

    it('200 guarda la observación de un ítem por enviar', async () => {
      preparar();
      const res = await patch({ observaciones: '  sin cebolla  ' });
      expect(res.status).toBe(200);
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
      expect(detalleModel.actualizarObservaciones).toHaveBeenCalledWith(5, 'sin cebolla', expect.any(Function));
    });

    it('200 con texto vacío quita la observación', async () => {
      preparar();
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null, observaciones: 'sin cebolla' });
      const res = await patch({ observaciones: '' });
      expect(res.status).toBe(200);
      expect(detalleModel.actualizarObservaciones).toHaveBeenCalledWith(5, '', expect.any(Function));
    });

    it('200 sin escribir ni registrar trazabilidad si la observación no cambió', async () => {
      preparar();
      trazabilidadModel.registrar.mockClear();
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null, observaciones: 'sin cebolla' });
      const res = await patch({ observaciones: '  sin cebolla ' });
      expect(res.status).toBe(200);
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
      expect(trazabilidadModel.registrar).not.toHaveBeenCalled();
    });

    it('200 sin escribir si se quita una observación que ya no existía', async () => {
      preparar();
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null, observaciones: null });
      const res = await patch({ observaciones: '' });
      expect(res.status).toBe(200);
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
    });

    it('409 si el ítem ya se envió', async () => {
      preparar();
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, producto_id: 1, envio_id: 50 });
      const res = await patch({ observaciones: 'x' });
      expect(res.status).toBe(409);
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
    });

    it('409 si el ítem se envía justo antes de tomar el lock', async () => {
      preparar();
      detalleModel.buscarPorId.mockReset();
      detalleModel.buscarPorId
        .mockResolvedValueOnce({ id: 5, comanda_id: 1, producto_id: 1, envio_id: null })
        .mockResolvedValueOnce({ id: 5, comanda_id: 1, producto_id: 1, envio_id: 50 });
      const res = await patch({ observaciones: 'x' });
      expect(res.status).toBe(409);
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
    });

    it('409 si la comanda está pagada', async () => {
      preparar();
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'pagada' });
      const res = await patch({ observaciones: 'x' });
      expect(res.status).toBe(409);
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
    });

    it('404 si el ítem es de otra comanda', async () => {
      preparar();
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 2, producto_id: 1, envio_id: null });
      const res = await patch({ observaciones: 'x' });
      expect(res.status).toBe(404);
    });

    it('400 si observaciones no es texto', async () => {
      preparar();
      const res = await patch({ observaciones: 3 });
      expect(res.status).toBe(400);
    });

    it('400 si supera 255 caracteres', async () => {
      preparar();
      const res = await patch({ observaciones: 'x'.repeat(256) });
      expect(res.status).toBe(400);
    });

    it('403 para jefe_cocina', async () => {
      preparar();
      const res = await patch({ observaciones: 'x' }, COCINA());
      expect(res.status).toBe(403);
      expect(detalleModel.actualizarObservaciones).not.toHaveBeenCalled();
    });
  });

  describe('enviar', () => {
    const ITEM = { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0' };

    // Deja lista una comanda con un producto sin enviar y stock suficiente.
    function prepararEnvio(estado = 'abierta', items = [ITEM]) {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado, descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado });
      detalleModel.listarSinEnviar.mockResolvedValue(items);
      detalleModel.listarPorComanda.mockResolvedValue(items);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 8, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
    }
    const enviar = (auth = GARZON()) => request(app).post('/api/comandas/1/enviar').set('Authorization', auth);

    it('403 el jefe de cocina no puede enviar una comanda', async () => {
      const res = await enviar(COCINA());
      expect(res.status).toBe(403);
    });

    it('200 primer envío: crea el envío, asigna los productos, descuenta stock y pasa a en_preparacion', async () => {
      prepararEnvio('abierta');
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
      expect(envioModel.crear).toHaveBeenCalledWith({ comandaId: 1, usuarioId: 1 }, expect.any(Function));
      expect(detalleModel.asignarEnvio).toHaveBeenCalledWith(1, 50, expect.any(Function));
      expect(productoModel.ajustarStock).toHaveBeenCalledWith(1, -2, expect.any(Function));
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'en_preparacion', expect.any(Function), 'abierta');
    });

    it('200 segundo envío en preparación: descuenta solo lo nuevo y no cambia el estado', async () => {
      prepararEnvio('en_preparacion', [{ ...ITEM, id: 11, cantidad: 1 }]);
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(productoModel.ajustarStock).toHaveBeenCalledTimes(1);
      expect(productoModel.ajustarStock).toHaveBeenCalledWith(1, -1, expect.any(Function));
      expect(comandaModel.cambiarEstado).not.toHaveBeenCalled();
    });

    it('409 sin productos por enviar (doble toque) y sin tocar stock', async () => {
      prepararEnvio('en_preparacion', []);
      const res = await enviar();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('No hay productos por enviar.');
      expect(productoModel.ajustarStock).not.toHaveBeenCalled();
      expect(envioModel.crear).not.toHaveBeenCalled();
    });

    it('409 si la comanda está pagada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'pagada' });
      const res = await enviar();
      expect(res.status).toBe(409);
    });

    it('409 si la comanda fue anulada justo antes de tomar el lock', async () => {
      prepararEnvio('abierta');
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'anulada' });
      const res = await enviar();
      expect(res.status).toBe(409);
      expect(productoModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('409 si el stock es insuficiente', async () => {
      prepararEnvio('abierta', [{ ...ITEM, cantidad: 99 }]);
      productoModel.ajustarStock.mockResolvedValue(null);
      const res = await enviar();
      expect(res.status).toBe(409);
    });

    it('200 con el interruptor apagado no toca materia prima', async () => {
      prepararEnvio('abierta');
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: false });
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(recetaProductoModel.listarPorProductos).not.toHaveBeenCalled();
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('200 con receta descuenta cada materia prima y guarda el snapshot', async () => {
      prepararEnvio('abierta', [{ ...ITEM, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000 }]);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
      recetaProductoModel.listarPorProductos.mockResolvedValue([
        { producto_id: 1, materia_prima_id: 5, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.2 },
      ]);
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: 4.4, stock_minimo: 1 });
      avisoModelMP.buscarPendiente.mockResolvedValue(null);
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(materiaPrimaModel.ajustarStock).toHaveBeenCalledWith(5, -0.6, expect.any(Function));
      expect(recetaComandaDescuentoModel.registrar).toHaveBeenCalledWith(
        { comandaDetalleId: 10, materiaPrimaId: 5, cantidad: 0.6 },
        expect.any(Function)
      );
      expect(movimientoMateriaPrimaModel.registrar).toHaveBeenCalledWith(
        { materiaPrimaId: 5, usuarioId: 1, tipo: 'consumo', cantidad: -0.6, motivo: 'Comanda #1' },
        expect.any(Function)
      );
    });

    it('200 descuenta materia prima aunque quede negativa (nunca bloquea) y genera el aviso', async () => {
      prepararEnvio('abierta', [{ ...ITEM, producto_nombre: 'Pastel de choclo', cantidad: 1, precio_unitario: 4000 }]);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
      recetaProductoModel.listarPorProductos.mockResolvedValue([
        { producto_id: 1, materia_prima_id: 5, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 10 },
      ]);
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: -8, stock_minimo: 1 });
      avisoModelMP.buscarPendiente.mockResolvedValue(null);
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(avisoModelMP.crear).toHaveBeenCalledWith({ materiaPrimaId: 5, stockAlGenerar: -8 });
    });

    it('200 sin configuración de materia prima se trata como apagado y no toca materia prima', async () => {
      prepararEnvio('abierta');
      configuracionMateriaPrimaModel.obtener.mockResolvedValue(undefined);
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(recetaProductoModel.listarPorProductos).not.toHaveBeenCalled();
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
      expect(recetaComandaDescuentoModel.registrar).not.toHaveBeenCalled();
    });

    it('200 con el interruptor prendido y el producto sin receta no toca materia prima', async () => {
      prepararEnvio('abierta');
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
      recetaProductoModel.listarPorProductos.mockResolvedValue([]);
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(recetaProductoModel.listarPorProductos).toHaveBeenCalledWith([1], expect.any(Function));
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
      expect(movimientoMateriaPrimaModel.registrar).not.toHaveBeenCalled();
      expect(recetaComandaDescuentoModel.registrar).not.toHaveBeenCalled();
    });

    it('409 si la comanda cambió de estado en paralelo al enviar desde abierta', async () => {
      prepararEnvio('abierta');
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: false });
      comandaModel.cambiarEstado.mockResolvedValue(null);
      const res = await enviar();
      expect(comandaModel.cambiarEstado).toHaveBeenCalledWith(1, 'en_preparacion', expect.any(Function), 'abierta');
      expect(res.status).toBe(409);
    });

    it('ajusta el stock en orden de producto_id (evita deadlocks entre envíos concurrentes)', async () => {
      prepararEnvio('abierta', [
        { ...ITEM, id: 12, producto_id: 3, cantidad: 1 },
        { ...ITEM, id: 10, producto_id: 1, cantidad: 2 },
      ]);
      configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: false });
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(productoModel.ajustarStock.mock.calls.map((c) => c[0])).toEqual([1, 3]);
    });

    it('400 PATCH estado ya no acepta en_preparacion (se usa /enviar)', async () => {
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'en_preparacion' });
      expect(res.status).toBe(400);
    });

    it('409 marcar entregada con productos por enviar', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.hayPorEnviar.mockResolvedValue(true);
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'entregada' });
      expect(res.status).toBe(409);
      expect(detalleModel.marcarTodosEntregados).not.toHaveBeenCalled();
    });

    it('409 si la comanda cambió de estado concurrentemente justo antes de tomar el lock al marcar entregada', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'entregada' }); // otra llamada ya la marcó entregada
      const res = await request(app).patch('/api/comandas/1/estado').set('Authorization', GARZON()).send({ estado: 'entregada' });
      expect(res.status).toBe(409);
      expect(detalleModel.hayPorEnviar).not.toHaveBeenCalled();
      expect(detalleModel.marcarTodosEntregados).not.toHaveBeenCalled();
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
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 2, entregado: false, envio_id: 50 });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(404);
      expect(detalleModel.marcarEntregado).not.toHaveBeenCalled();
    });

    it('409 al entregar un producto que aún no se envía', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false, envio_id: null });
      const res = await request(app).patch('/api/comandas/1/items/5/entregar').set('Authorization', GARZON());
      expect(res.status).toBe(409);
      expect(detalleModel.marcarEntregado).not.toHaveBeenCalled();
    });

    it('409 si el ítem ya estaba entregado', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: true, envio_id: 50 });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(409);
    });

    it('200 entrega un ítem sin marcar la comanda como entregada si quedan otros pendientes', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false, envio_id: 50 });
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
      detalleModel.buscarPorId.mockResolvedValue({ id: 6, comanda_id: 1, entregado: false, envio_id: 50 });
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
      detalleModel.buscarPorId.mockResolvedValue({ id: 6, comanda_id: 1, entregado: false, envio_id: 50 });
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
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false, envio_id: 50 });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'anulada' });
      const res = await request(app)
        .patch('/api/comandas/1/items/5/entregar')
        .set('Authorization', GARZON());
      expect(res.status).toBe(409);
      expect(detalleModel.marcarEntregado).not.toHaveBeenCalled();
    });

    it('200 la transición manual a entregada marca todos los ítems como entregados', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, estado: 'en_preparacion' });
      comandaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'entregada' });
      detalleModel.hayPorEnviar.mockResolvedValue(false);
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
      detalleModel.buscarPorId.mockResolvedValue({ id: 5, comanda_id: 1, entregado: false, envio_id: 50 });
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
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'entregada' });
      detalleModel.listarPorComanda.mockResolvedValue([]);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'pagando' });
      const res = await request(app).post('/api/comandas/1/solicitar-cuenta').set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(comandaModel.bloquearPorId).toHaveBeenCalledWith(1, expect.any(Function));
      expect(mesaModel.cambiarEstado).toHaveBeenCalledWith(1, 'pagando', expect.any(Function));
    });

    it('409 si bajo el lock la comanda ya no está entregada (cambió en paralelo)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'entregada', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
      const res = await request(app).post('/api/comandas/1/solicitar-cuenta').set('Authorization', GARZON());
      expect(res.status).toBe(409);
      expect(mesaModel.cambiarEstado).not.toHaveBeenCalled();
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
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta' });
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
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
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
      // La lectura de ítems ocurre bajo el lock de la comanda (mismo orden que enviar/entregarItem).
      expect(detalleModel.listarPorComanda).toHaveBeenCalledWith(1, expect.any(Function));
      expect(productoModel.ajustarStock).toHaveBeenCalledWith(1, 3, expect.any(Function));
      expect(materiaPrimaModel.ajustarStock).toHaveBeenCalledWith(5, 0.6, expect.any(Function));
      expect(movimientoMateriaPrimaModel.registrar).toHaveBeenCalledWith(
        { materiaPrimaId: 5, usuarioId: 1, tipo: 'ingreso', cantidad: 0.6, motivo: 'Anulación comanda #1' },
        expect.any(Function)
      );
    });

    it('200 anula una comanda confirmada sin snapshot (comanda anterior a esta fase) sin tocar materia prima', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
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
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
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

    it('409 si la comanda ya fue pagada/anulada justo antes de tomar el lock al anular', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'pagada' });
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(409);
      expect(productoModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('anular nunca vuelve a leer la receta actual del producto', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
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

    it('200 anular devuelve stock solo de los productos enviados', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 10, producto_id: 1, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0', envio_id: 50 },
        { id: 11, producto_id: 2, producto_nombre: 'Té', cantidad: 3, precio_unitario: 900, descuento_porcentaje: '0', envio_id: null },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      recetaComandaDescuentoModel.listarPorComandaDetalleIds.mockResolvedValue([]);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'libre' });
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(200);
      expect(productoModel.ajustarStock).toHaveBeenCalledTimes(1);
      expect(productoModel.ajustarStock).toHaveBeenCalledWith(1, 2, expect.any(Function));
    });

    it('devuelve el stock en orden de producto_id (mismo orden de lock que enviar)', async () => {
      comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
      comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
      detalleModel.listarPorComanda.mockResolvedValue([
        { id: 11, producto_id: 4, producto_nombre: 'Té', cantidad: 3, precio_unitario: 900, descuento_porcentaje: '0', envio_id: 50 },
        { id: 10, producto_id: 2, producto_nombre: 'Café', cantidad: 2, precio_unitario: 1000, descuento_porcentaje: '0', envio_id: 50 },
      ]);
      productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 10, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      recetaComandaDescuentoModel.listarPorComandaDetalleIds.mockResolvedValue([]);
      mesaModel.cambiarEstado.mockResolvedValue({ id: 1, estado: 'libre' });
      const res = await request(app).post('/api/comandas/1/anular').set('Authorization', ADMIN());
      expect(res.status).toBe(200);
      expect(productoModel.ajustarStock.mock.calls.map((c) => c[0])).toEqual([2, 4]);
    });
  });

  // Ata el valor exacto que confirmar() escribe en el snapshot con lo que anular() debe revertir,
  // en vez de testear cada lado con números hardcodeados independientes.
  it('round-trip: lo que se descuenta al enviar es exactamente lo que se revierte al anular', async () => {
    const item = { id: 10, producto_id: 1, producto_nombre: 'Pastel de choclo', cantidad: 3, precio_unitario: 4000, descuento_porcentaje: '0' };
    comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta', descuento_tipo_cliente_porcentaje: null });
    comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'abierta' });
    detalleModel.listarSinEnviar.mockResolvedValue([item]);
    detalleModel.listarPorComanda.mockResolvedValue([item]);
    productoModel.ajustarStock.mockResolvedValue({ id: 1, stock: 7, stock_minimo: 5 });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    configuracionMateriaPrimaModel.obtener.mockResolvedValue({ descuenta_automatico: true });
    recetaProductoModel.listarPorProductos.mockResolvedValue([
      { producto_id: 1, materia_prima_id: 5, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.2 },
    ]);
    materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 5, nombre: 'Choclo', stock: 4.4, stock_minimo: 1 });
    avisoModelMP.buscarPendiente.mockResolvedValue(null);

    const resEnviar = await request(app).post('/api/comandas/1/enviar').set('Authorization', GARZON());
    expect(resEnviar.status).toBe(200);
    const snapshotEscrito = recetaComandaDescuentoModel.registrar.mock.calls[0][0];
    expect(snapshotEscrito).toEqual({ comandaDetalleId: 10, materiaPrimaId: 5, cantidad: 0.6 });

    jest.clearAllMocks();
    comandaModel.buscarPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion', descuento_tipo_cliente_porcentaje: null });
    comandaModel.bloquearPorId.mockResolvedValue({ id: 1, mesa_id: 1, estado: 'en_preparacion' });
    comandaModel.cambiarEstado.mockResolvedValue({ id: 1 });
    detalleModel.listarPorComanda.mockResolvedValue([{ ...item, envio_id: 50 }]);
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
    expect(materiaPrimaModel.ajustarStock).toHaveBeenCalledWith(snapshotEscrito.materiaPrimaId, snapshotEscrito.cantidad, expect.any(Function));
  });
});
