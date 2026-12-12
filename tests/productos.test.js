'use strict';

const request = require('supertest');

// Mock de la capa de datos y de la transacción (no se conecta a la base real).
jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/producto.model');
jest.mock('../src/models/categoria.model');
jest.mock('../src/models/movimientoStock.model');
jest.mock('../src/models/avisoStock.model');
jest.mock('../src/models/trazabilidad.model');

const productoModel = require('../src/models/producto.model');
const categoriaModel = require('../src/models/categoria.model');
const avisoModel = require('../src/models/avisoStock.model');
const movimientoModel = require('../src/models/movimientoStock.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const COCINA = () => `Bearer ${tokenPara('jefe_cocina')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;

describe('/api/productos', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/productos');
    expect(res.status).toBe(401);
  });

  it('200 lista el arreglo completo cuando no se pide paginación (uso de catálogos)', async () => {
    productoModel.listar.mockResolvedValue([{ id: 1, nombre: 'Café' }]);
    const res = await request(app).get('/api/productos').set('Authorization', GARZON());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(productoModel.listar).toHaveBeenCalledWith({});
  });

  it('200 pagina y filtra por nombre cuando se envían page/pageSize', async () => {
    productoModel.listar.mockResolvedValue({ data: [{ id: 1, nombre: 'Café' }], total: 1, page: 1, pageSize: 20 });
    const res = await request(app)
      .get('/api/productos?page=1&pageSize=20&nombre=caf')
      .set('Authorization', GARZON());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(productoModel.listar).toHaveBeenCalledWith({ nombre: 'caf', page: 1, pageSize: 20 });
  });

  it('403 un garzón no puede crear productos', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', GARZON())
      .send({ nombre: 'Café', precio: 1500, area: 'barra' });
    expect(res.status).toBe(403);
  });

  it('400 al crear sin precio ni área', async () => {
    const res = await request(app).post('/api/productos').set('Authorization', COCINA()).send({ nombre: 'Café' });
    expect(res.status).toBe(400);
  });

  it('201 el jefe de cocina crea un producto', async () => {
    categoriaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Bebestibles' });
    productoModel.crear.mockResolvedValue({
      id: 1, nombre: 'Café', categoria_id: 1, precio: 1500, stock: 10, stock_minimo: 5,
      disponibilidad: true, area: 'barra', estado: 'activo',
    });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', COCINA())
      .send({ nombre: 'Café', categoria_id: 1, precio: 1500, stock: 10, stock_minimo: 5, area: 'barra' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Café', stock: 10 });
  });

  it('400 al crear con categoría inexistente', async () => {
    categoriaModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', COCINA())
      .send({ nombre: 'Café', categoria_id: 999, precio: 1500, area: 'barra' });
    expect(res.status).toBe(400);
  });

  it('201 crea un producto con fecha de caducidad', async () => {
    productoModel.crear.mockResolvedValue({
      id: 1, nombre: 'Yogurt', precio: 1200, stock: 0, stock_minimo: 0,
      disponibilidad: true, area: 'barra', estado: 'activo', fecha_caducidad: '2026-10-01',
    });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', COCINA())
      .send({ nombre: 'Yogurt', precio: 1200, area: 'barra', fecha_caducidad: '2026-10-01' });
    expect(res.status).toBe(201);
    expect(productoModel.crear).toHaveBeenCalledWith(
      expect.objectContaining({ fechaCaducidad: '2026-10-01' }),
      expect.any(Function)
    );
  });

  it('400 al crear con fecha_caducidad en formato inválido', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', COCINA())
      .send({ nombre: 'Yogurt', precio: 1200, area: 'barra', fecha_caducidad: '01/10/2026' });
    expect(res.status).toBe(400);
  });

  it('400 al crear con una fecha de caducidad calendáricamente inválida', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', COCINA())
      .send({ nombre: 'Yogurt', precio: 1200, area: 'barra', fecha_caducidad: '2026-02-30' });
    expect(res.status).toBe(400);
  });

  it('400 al actualizar con fecha_caducidad en formato inválido', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Yogurt' });
    const res = await request(app)
      .put('/api/productos/1')
      .set('Authorization', COCINA())
      .send({ fecha_caducidad: 'no-es-fecha' });
    expect(res.status).toBe(400);
  });

  it('200 borra la fecha de caducidad enviando null', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Yogurt' });
    productoModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Yogurt', fecha_caducidad: null });
    const res = await request(app)
      .put('/api/productos/1')
      .set('Authorization', COCINA())
      .send({ fecha_caducidad: null });
    expect(res.status).toBe(200);
    expect(productoModel.actualizar).toHaveBeenCalledWith(1, expect.objectContaining({ fechaCaducidad: null }));
  });

  describe('costo opcional', () => {
    it('201 crea un producto con costo y lo pasa al modelo', async () => {
      productoModel.crear.mockResolvedValue({ id: 1, nombre: 'Yogurt', costo: 1200 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/productos')
        .set('Authorization', COCINA())
        .send({ nombre: 'Yogurt', precio: 2000, area: 'barra', costo: 1200 });
      expect(res.status).toBe(201);
      expect(productoModel.crear).toHaveBeenCalledWith(
        expect.objectContaining({ costo: 1200 }),
        expect.any(Function)
      );
    });

    it.each([-1, 1.5, 'abc'])('400 al crear con costo inválido (%p)', async (costo) => {
      const res = await request(app)
        .post('/api/productos')
        .set('Authorization', COCINA())
        .send({ nombre: 'Yogurt', precio: 2000, area: 'barra', costo });
      expect(res.status).toBe(400);
      expect(res.body.message || res.body.error || JSON.stringify(res.body)).toMatch(/costo/i);
    });

    it('400 al actualizar con costo inválido', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Yogurt' });
      const res = await request(app)
        .put('/api/productos/1')
        .set('Authorization', COCINA())
        .send({ costo: -5 });
      expect(res.status).toBe(400);
    });

    it('200 borra el costo enviando null', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Yogurt' });
      productoModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Yogurt', costo: null });
      const res = await request(app)
        .put('/api/productos/1')
        .set('Authorization', COCINA())
        .send({ costo: null });
      expect(res.status).toBe(200);
      expect(productoModel.actualizar).toHaveBeenCalledWith(1, expect.objectContaining({ costo: null }));
    });
  });

  describe('sin categoría', () => {
    it('201 crea un producto sin categoría enviando null', async () => {
      productoModel.crear.mockResolvedValue({ id: 2, nombre: 'Agua', categoria_id: null, precio: 1000, area: 'barra' });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/productos')
        .set('Authorization', COCINA())
        .send({ nombre: 'Agua', categoria_id: null, precio: 1000, area: 'barra' });
      expect(res.status).toBe(201);
      expect(categoriaModel.buscarPorId).not.toHaveBeenCalled();
      expect(productoModel.crear).toHaveBeenCalledWith(expect.objectContaining({ categoriaId: null }), expect.anything());
    });

    it('200 quita la categoría al actualizar enviando null', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Agua', categoria_id: 3 });
      productoModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Agua', categoria_id: null });
      const res = await request(app)
        .put('/api/productos/1')
        .set('Authorization', COCINA())
        .send({ categoria_id: null });
      expect(res.status).toBe(200);
      expect(categoriaModel.buscarPorId).not.toHaveBeenCalled();
      expect(productoModel.actualizar).toHaveBeenCalledWith(1, expect.objectContaining({ categoriaId: null }));
    });

    it('400 al actualizar con categoria_id 0', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Agua' });
      const res = await request(app)
        .put('/api/productos/1')
        .set('Authorization', COCINA())
        .send({ categoria_id: 0 });
      expect(res.status).toBe(400);
    });

    it('400 con categoria_id no entero', async () => {
      const res = await request(app)
        .post('/api/productos')
        .set('Authorization', COCINA())
        .send({ nombre: 'Agua', categoria_id: 'x', precio: 1000, area: 'barra' });
      expect(res.status).toBe(400);
    });
  });

  describe('GET /por-vencer', () => {
    it('403 un garzón no puede ver los productos por vencer', async () => {
      const res = await request(app).get('/api/productos/por-vencer').set('Authorization', GARZON());
      expect(res.status).toBe(403);
    });

    it('200 el jefe de cocina ve los productos por vencer', async () => {
      productoModel.porVencer.mockResolvedValue([
        { id: 1, nombre: 'Yogurt', fecha_caducidad: '2026-09-12', vencido: false },
      ]);
      const res = await request(app).get('/api/productos/por-vencer').set('Authorization', COCINA());
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });
  });

  describe('POST /:id/stock (ajuste de stock)', () => {
    it('400 si cantidad es 0', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 10, stock_minimo: 5 });
      const res = await request(app).post('/api/productos/1/stock').set('Authorization', COCINA()).send({ cantidad: 0 });
      expect(res.status).toBe(400);
    });

    it('200 al ajustar el stock correctamente', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 10, stock_minimo: 5 });
      productoModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Café', stock: 15, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/productos/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: 5, motivo: 'Reposición' });
      expect(res.status).toBe(200);
      expect(res.body.stock).toBe(15);
    });

    it('400 si el ajuste dejaría el stock en negativo', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 3, stock_minimo: 5 });
      productoModel.ajustarStock.mockResolvedValue(null); // el UPDATE no afectó filas
      const res = await request(app)
        .post('/api/productos/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: -10 });
      expect(res.status).toBe(400);
    });
  });

  describe('POST /revision (revisión de inventario)', () => {
    it('200 corrige los productos con diferencia', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 8, stock_minimo: 2 });
      productoModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Café', stock: 5, stock_minimo: 2 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/productos/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ producto_id: 1, stock_real: 5 }] });
      expect(res.status).toBe(200);
      expect(res.body.corregidos).toBe(1);
    });

    it('200 incluye la observación del usuario en el motivo del movimiento', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 8, stock_minimo: 2 });
      productoModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Café', stock: 5, stock_minimo: 2 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/productos/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ producto_id: 1, stock_real: 5, observacion: 'Se rompieron 3 unidades' }] });
      expect(res.status).toBe(200);
      expect(movimientoModel.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ motivo: 'Revisión de inventario: Se rompieron 3 unidades' }),
        expect.any(Function)
      );
    });

    it('200 sin observación deja el motivo genérico de siempre', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 8, stock_minimo: 2 });
      productoModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Café', stock: 5, stock_minimo: 2 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/productos/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ producto_id: 1, stock_real: 5 }] });
      expect(res.status).toBe(200);
      expect(movimientoModel.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ motivo: 'Revisión de inventario' }),
        expect.any(Function)
      );
    });

    it('200 sin cambios cuando el stock coincide', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café', stock: 8, stock_minimo: 2 });
      const res = await request(app)
        .post('/api/productos/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ producto_id: 1, stock_real: 8 }] });
      expect(res.status).toBe(200);
      expect(res.body.corregidos).toBe(0);
    });

    it('403 un garzón no puede revisar inventario', async () => {
      const res = await request(app)
        .post('/api/productos/revision')
        .set('Authorization', GARZON())
        .send({ items: [{ producto_id: 1, stock_real: 5 }] });
      expect(res.status).toBe(403);
    });
  });

  describe('GET /:id/movimientos (historial de stock, paginado)', () => {
    it('200 devuelve el historial paginado con valores por defecto', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café' });
      movimientoModel.listarPorProducto.mockResolvedValue({
        data: [{ id: 1, tipo: 'ajuste', cantidad: 5, usuario: 'Admin' }],
        total: 1,
        page: 1,
        pageSize: 20,
      });
      const res = await request(app).get('/api/productos/1/movimientos').set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
      expect(movimientoModel.listarPorProducto).toHaveBeenCalledWith(1, { page: 1, pageSize: 20 });
    });

    it('200 respeta page/pageSize enviados', async () => {
      productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Café' });
      movimientoModel.listarPorProducto.mockResolvedValue({ data: [], total: 0, page: 2, pageSize: 10 });
      const res = await request(app)
        .get('/api/productos/1/movimientos?page=2&pageSize=10')
        .set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(movimientoModel.listarPorProducto).toHaveBeenCalledWith(1, { page: 2, pageSize: 10 });
    });

    it('404 si el producto no existe', async () => {
      productoModel.buscarPorId.mockResolvedValue(null);
      const res = await request(app).get('/api/productos/999/movimientos').set('Authorization', GARZON());
      expect(res.status).toBe(404);
    });
  });
});
