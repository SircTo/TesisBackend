'use strict';

const request = require('supertest');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/caja.model');
jest.mock('../src/models/trazabilidad.model');

const cajaModel = require('../src/models/caja.model');
const app = require('../src/app');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;
const JEFE = () => `Bearer ${tokenPara('jefe_cocina')}`;

const sesionAbierta = { id: 5, estado: 'abierta', monto_inicial: 100000, apertura_usuario_id: 1, apertura_at: '2026-07-23T12:00:00Z', cierre_usuario_id: null, cierre_at: null, observaciones: null };

describe('/api/caja', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).post('/api/caja/apertura').send({ monto_inicial: 100000 });
    expect(res.status).toBe(401);
  });

  it('201 abre la caja (cualquier rol)', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    cajaModel.crearSesion.mockResolvedValue(sesionAbierta);
    const res = await request(app).post('/api/caja/apertura').set('Authorization', GARZON()).send({ monto_inicial: 100000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 5, estado: 'abierta', monto_inicial: 100000 });
    expect(cajaModel.crearSesion).toHaveBeenCalledWith({ montoInicial: 100000, aperturaUsuarioId: 1 }, undefined);
  });

  it('409 si ya hay una caja abierta', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const res = await request(app).post('/api/caja/apertura').set('Authorization', ADMIN()).send({ monto_inicial: 5000 });
    expect(res.status).toBe(409);
  });

  it('400 si monto_inicial es inválido', async () => {
    const res = await request(app).post('/api/caja/apertura').set('Authorization', ADMIN()).send({ monto_inicial: -1 });
    expect(res.status).toBe(400);
  });

  it('200 /actual devuelve sesion null cuando no hay caja abierta', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    const res = await request(app).get('/api/caja/actual').set('Authorization', JEFE());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sesion: null });
  });

  it('200 /actual devuelve la sesion abierta con su arqueo corriente', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    cajaModel.resumenPagos.mockResolvedValue([{ tipo_pago: 'efectivo', ventas: 200000, propinas: 10000 }]);
    cajaModel.resumenMovimientos.mockResolvedValue([]);
    const res = await request(app).get('/api/caja/actual').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body.sesion.id).toBe(5);
    expect(res.body.arqueo.ingresos.por_tipo.efectivo).toBe(210000);
    expect(res.body.arqueo.contado).toBeNull();
  });

  it('200 lista el historial de sesiones paginado', async () => {
    cajaModel.listarSesiones.mockResolvedValue([sesionAbierta]);
    cajaModel.contarSesiones.mockResolvedValue(1);
    const res = await request(app).get('/api/caja?page=1&pageSize=10').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 10 });
    expect(res.body.data).toHaveLength(1);
  });

  it('403 un garzón no puede registrar movimientos', async () => {
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', GARZON())
      .send({ tipo: 'gasto', monto: 5000 });
    expect(res.status).toBe(403);
  });

  it('201 admin registra un gasto (tipo_pago efectivo por defecto)', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    cajaModel.crearMovimiento.mockResolvedValue({ id: 1, caja_sesion_id: 5, tipo: 'gasto', tipo_pago: 'efectivo', monto: 5000, descripcion: 'Verduras', usuario_id: 1 });
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .send({ tipo: 'gasto', monto: 5000, descripcion: 'Verduras' });
    expect(res.status).toBe(201);
    expect(cajaModel.crearMovimiento).toHaveBeenCalledWith(
      { sesionId: 5, tipo: 'gasto', tipoPago: 'efectivo', monto: 5000, descripcion: 'Verduras', usuarioId: 1 }
    );
  });

  it('201 jefe de cocina registra un retiro', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    cajaModel.crearMovimiento.mockResolvedValue({ id: 2, caja_sesion_id: 5, tipo: 'retiro', tipo_pago: 'efectivo', monto: 20000, descripcion: null, usuario_id: 1 });
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', JEFE())
      .send({ tipo: 'retiro', monto: 20000 });
    expect(res.status).toBe(201);
  });

  it('409 si no hay caja abierta al registrar un movimiento', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .send({ tipo: 'gasto', monto: 5000 });
    expect(res.status).toBe(409);
  });

  it('400 si el tipo de movimiento es inválido', async () => {
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .send({ tipo: 'otro', monto: 5000 });
    expect(res.status).toBe(400);
  });
});
