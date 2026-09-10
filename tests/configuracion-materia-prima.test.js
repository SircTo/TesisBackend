'use strict';

const request = require('supertest');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/configuracionMateriaPrima.model');
jest.mock('../src/models/trazabilidad.model');

const configModel = require('../src/models/configuracionMateriaPrima.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const COCINA = () => `Bearer ${tokenPara('jefe_cocina')}`;
const ADMIN = () => `Bearer ${tokenPara('administrador')}`;

describe('/api/materias-primas/configuracion', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/materias-primas/configuracion');
    expect(res.status).toBe(401);
  });

  it('200 cualquier rol autenticado puede leer la configuración', async () => {
    configModel.obtener.mockResolvedValue({ descuenta_automatico: false, actualizado_por: null, updated_at: 'x' });
    const res = await request(app).get('/api/materias-primas/configuracion').set('Authorization', COCINA());
    expect(res.status).toBe(200);
    expect(res.body.descuenta_automatico).toBe(false);
  });

  it('403 jefe de cocina no puede cambiar el interruptor', async () => {
    const res = await request(app)
      .put('/api/materias-primas/configuracion')
      .set('Authorization', COCINA())
      .send({ descuenta_automatico: true });
    expect(res.status).toBe(403);
  });

  it('400 si descuenta_automatico no es boolean', async () => {
    const res = await request(app)
      .put('/api/materias-primas/configuracion')
      .set('Authorization', ADMIN())
      .send({ descuenta_automatico: 'si' });
    expect(res.status).toBe(400);
  });

  it('200 el administrador activa el interruptor', async () => {
    configModel.actualizar.mockResolvedValue({ descuenta_automatico: true, actualizado_por: 1, updated_at: 'x' });
    const res = await request(app)
      .put('/api/materias-primas/configuracion')
      .set('Authorization', ADMIN())
      .send({ descuenta_automatico: true });
    expect(res.status).toBe(200);
    expect(configModel.actualizar).toHaveBeenCalledWith(true, 1);
    expect(res.body.descuenta_automatico).toBe(true);
  });
});
