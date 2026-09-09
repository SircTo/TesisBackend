'use strict';

const request = require('supertest');

// Mock de la capa de datos y de la transacción (no se conecta a la base real).
jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/materiaPrima.model');
jest.mock('../src/models/movimientoMateriaPrima.model');
jest.mock('../src/models/avisoStockMateriaPrima.model');
jest.mock('../src/models/trazabilidad.model');

const materiaPrimaModel = require('../src/models/materiaPrima.model');
const avisoModel = require('../src/models/avisoStockMateriaPrima.model');
const movimientoModel = require('../src/models/movimientoMateriaPrima.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const COCINA = () => `Bearer ${tokenPara('jefe_cocina')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;

describe('/api/materias-primas', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/materias-primas');
    expect(res.status).toBe(401);
  });

  it('200 lista el arreglo completo cuando no se pide paginación (uso de catálogos)', async () => {
    materiaPrimaModel.listar.mockResolvedValue([{ id: 1, nombre: 'Harina' }]);
    const res = await request(app).get('/api/materias-primas').set('Authorization', GARZON());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(materiaPrimaModel.listar).toHaveBeenCalledWith({});
  });

  it('200 pagina y filtra por nombre cuando se envían page/pageSize', async () => {
    materiaPrimaModel.listar.mockResolvedValue({ data: [{ id: 1, nombre: 'Harina' }], total: 1, page: 1, pageSize: 20 });
    const res = await request(app)
      .get('/api/materias-primas?page=1&pageSize=20&nombre=har')
      .set('Authorization', GARZON());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(materiaPrimaModel.listar).toHaveBeenCalledWith({ nombre: 'har', page: 1, pageSize: 20 });
  });

  it('403 un garzón no puede crear materias primas', async () => {
    const res = await request(app)
      .post('/api/materias-primas')
      .set('Authorization', GARZON())
      .send({ nombre: 'Harina', unidad_medida: 'kg' });
    expect(res.status).toBe(403);
  });

  it('400 al crear sin unidad de medida', async () => {
    const res = await request(app)
      .post('/api/materias-primas')
      .set('Authorization', COCINA())
      .send({ nombre: 'Harina' });
    expect(res.status).toBe(400);
  });

  it('201 el jefe de cocina crea una materia prima', async () => {
    materiaPrimaModel.crear.mockResolvedValue({
      id: 1, nombre: 'Harina', unidad_medida: 'kg', stock: 10, stock_minimo: 5, estado: 'activo',
    });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/materias-primas')
      .set('Authorization', COCINA())
      .send({ nombre: 'Harina', unidad_medida: 'kg', stock: 10, stock_minimo: 5 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Harina', stock: 10 });
  });

  describe('POST /:id/stock (ajuste de stock)', () => {
    it('400 si cantidad es 0', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 10, stock_minimo: 5 });
      const res = await request(app)
        .post('/api/materias-primas/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: 0 });
      expect(res.status).toBe(400);
    });

    it('200 al ajustar el stock correctamente', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 10, stock_minimo: 5 });
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 10.5, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/materias-primas/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: 0.5, motivo: 'Reposición' });
      expect(res.status).toBe(200);
      expect(res.body.stock).toBe(10.5);
    });

    it('200 el ajuste permite dejar el stock en negativo (a diferencia de productos)', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 3, stock_minimo: 5 });
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Harina', stock: -2, stock_minimo: 5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/materias-primas/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: -5 });
      expect(res.status).toBe(200);
      expect(res.body.stock).toBe(-2);
    });

    it('404 si la materia prima no existe', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/materias-primas/999/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: 5 });
      expect(res.status).toBe(404);
    });
  });

  describe('GET /:id/movimientos (historial de stock, paginado)', () => {
    it('200 devuelve el historial paginado con valores por defecto', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina' });
      movimientoModel.listarPorMateriaPrima.mockResolvedValue({
        data: [{ id: 1, tipo: 'ajuste', cantidad: 5, usuario: 'Admin' }],
        total: 1,
        page: 1,
        pageSize: 20,
      });
      const res = await request(app).get('/api/materias-primas/1/movimientos').set('Authorization', GARZON());
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
      expect(movimientoModel.listarPorMateriaPrima).toHaveBeenCalledWith(1, { page: 1, pageSize: 20 });
    });

    it('404 si la materia prima no existe', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue(null);
      const res = await request(app).get('/api/materias-primas/999/movimientos').set('Authorization', GARZON());
      expect(res.status).toBe(404);
    });
  });
});
