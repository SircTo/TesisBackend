'use strict';

const request = require('supertest');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/recetaProducto.model');
jest.mock('../src/models/producto.model');
jest.mock('../src/models/materiaPrima.model');
jest.mock('../src/models/trazabilidad.model');

const recetaModel = require('../src/models/recetaProducto.model');
const productoModel = require('../src/models/producto.model');
const materiaPrimaModel = require('../src/models/materiaPrima.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const GARZON = () => `Bearer ${tokenPara('garzon')}`;
const COCINA = () => `Bearer ${tokenPara('jefe_cocina')}`;

describe('/api/productos/:id/receta', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/productos/1/receta');
    expect(res.status).toBe(401);
  });

  it('200 cualquier rol puede ver la receta', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Pastel de choclo' });
    recetaModel.listarPorProducto.mockResolvedValue([
      { materia_prima_id: 1, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.5 },
    ]);
    const res = await request(app).get('/api/productos/1/receta').set('Authorization', GARZON());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ materia_prima_id: 1, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.5 }]);
  });

  it('404 al ver la receta de un producto inexistente', async () => {
    productoModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app).get('/api/productos/999/receta').set('Authorization', GARZON());
    expect(res.status).toBe(404);
  });

  it('403 un garzón no puede reemplazar la receta', async () => {
    const res = await request(app).put('/api/productos/1/receta').set('Authorization', GARZON()).send({ items: [] });
    expect(res.status).toBe(403);
  });

  it('400 si items no es un arreglo', async () => {
    const res = await request(app).put('/api/productos/1/receta').set('Authorization', COCINA()).send({});
    expect(res.status).toBe(400);
  });

  it('400 con materia_prima_id repetida', async () => {
    const res = await request(app)
      .put('/api/productos/1/receta')
      .set('Authorization', COCINA())
      .send({ items: [{ materia_prima_id: 1, cantidad: 1 }, { materia_prima_id: 1, cantidad: 2 }] });
    expect(res.status).toBe(400);
  });

  it('400 con cantidad <= 0', async () => {
    const res = await request(app)
      .put('/api/productos/1/receta')
      .set('Authorization', COCINA())
      .send({ items: [{ materia_prima_id: 1, cantidad: 0 }] });
    expect(res.status).toBe(400);
  });

  it('404 al reemplazar la receta de un producto inexistente', async () => {
    productoModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app)
      .put('/api/productos/999/receta')
      .set('Authorization', COCINA())
      .send({ items: [] });
    expect(res.status).toBe(404);
  });

  it('400 con una materia prima inexistente', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Pastel de choclo' });
    materiaPrimaModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app)
      .put('/api/productos/1/receta')
      .set('Authorization', COCINA())
      .send({ items: [{ materia_prima_id: 999, cantidad: 1 }] });
    expect(res.status).toBe(400);
  });

  it('400 con una materia prima inactiva', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Pastel de choclo' });
    materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Choclo', unidad_medida: 'kg', estado: 'inactivo' });
    const res = await request(app)
      .put('/api/productos/1/receta')
      .set('Authorization', COCINA())
      .send({ items: [{ materia_prima_id: 1, cantidad: 1 }] });
    expect(res.status).toBe(400);
  });

  it('200 reemplaza la receta completa', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Pastel de choclo' });
    materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Choclo', unidad_medida: 'kg', estado: 'activo' });
    recetaModel.eliminarPorProducto.mockResolvedValue();
    recetaModel.insertar.mockResolvedValue();
    recetaModel.listarPorProducto.mockResolvedValue([
      { materia_prima_id: 1, nombre: 'Choclo', unidad_medida: 'kg', cantidad: 0.5 },
    ]);
    const res = await request(app)
      .put('/api/productos/1/receta')
      .set('Authorization', COCINA())
      .send({ items: [{ materia_prima_id: 1, cantidad: 0.5 }] });
    expect(res.status).toBe(200);
    expect(recetaModel.eliminarPorProducto).toHaveBeenCalledWith(1, expect.any(Function));
    expect(recetaModel.insertar).toHaveBeenCalledWith(1, 1, 0.5, expect.any(Function));
  });

  it('200 vacía la receta con items: []', async () => {
    productoModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Pastel de choclo' });
    recetaModel.eliminarPorProducto.mockResolvedValue();
    recetaModel.listarPorProducto.mockResolvedValue([]);
    const res = await request(app).put('/api/productos/1/receta').set('Authorization', COCINA()).send({ items: [] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(recetaModel.insertar).not.toHaveBeenCalled();
  });
});
