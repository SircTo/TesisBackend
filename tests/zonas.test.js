'use strict';

const request = require('supertest');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/zona.model');
jest.mock('../src/models/mesa.model');
jest.mock('../src/models/trazabilidad.model');
const zonaModel = require('../src/models/zona.model');
const mesaModel = require('../src/models/mesa.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;

describe('/api/zonas', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/zonas');
    expect(res.status).toBe(401);
  });

  it('200 cualquier usuario autenticado puede listar', async () => {
    zonaModel.listar.mockResolvedValue([{ id: 1, nombre: 'Salón', descripcion: null, estado: 'activo' }]);
    const res = await request(app).get('/api/zonas').set('Authorization', GARZON());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it('403 un garzón no puede crear zonas', async () => {
    const res = await request(app)
      .post('/api/zonas')
      .set('Authorization', GARZON())
      .send({ nombre: 'Terraza' });
    expect(res.status).toBe(403);
  });

  it('400 crear sin nombre', async () => {
    const res = await request(app).post('/api/zonas').set('Authorization', ADMIN()).send({});
    expect(res.status).toBe(400);
  });

  it('201 el administrador crea una zona', async () => {
    zonaModel.crear.mockResolvedValue({ id: 1, nombre: 'Salón', descripcion: 'Planta baja', estado: 'activo' });
    const res = await request(app)
      .post('/api/zonas')
      .set('Authorization', ADMIN())
      .send({ nombre: 'Salón', descripcion: 'Planta baja' });
    expect(res.status).toBe(201);
    expect(res.body.nombre).toBe('Salón');
  });

  it('404 al obtener una zona inexistente', async () => {
    zonaModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app).get('/api/zonas/999').set('Authorization', ADMIN());
    expect(res.status).toBe(404);
  });

  it('409 no se puede desactivar una zona con una mesa ocupada', async () => {
    zonaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Salón', descripcion: null, estado: 'activo' });
    mesaModel.listar.mockResolvedValue([
      { id: 1, numero: 2, zona_id: 1, estado: 'ocupada', activa: true },
      { id: 2, numero: 5, zona_id: 1, estado: 'libre', activa: true },
    ]);
    const res = await request(app)
      .put('/api/zonas/1')
      .set('Authorization', ADMIN())
      .send({ estado: 'inactivo' });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('2');
    expect(zonaModel.actualizar).not.toHaveBeenCalled();
    expect(mesaModel.desactivarTodasDeZona).not.toHaveBeenCalled();
  });

  it('200 desactiva la zona y sus mesas cuando todas están libres', async () => {
    zonaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Salón', descripcion: null, estado: 'activo' });
    mesaModel.listar.mockResolvedValue([
      { id: 1, numero: 2, zona_id: 1, estado: 'libre', activa: true },
    ]);
    zonaModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Salón', descripcion: null, estado: 'inactivo' });
    const res = await request(app)
      .put('/api/zonas/1')
      .set('Authorization', ADMIN())
      .send({ estado: 'inactivo' });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('inactivo');
    expect(mesaModel.desactivarTodasDeZona).toHaveBeenCalledWith(1, expect.any(Function));
    expect(zonaModel.actualizar).toHaveBeenCalledWith(1, { estado: 'inactivo' }, expect.any(Function));
  });

  it('200 activa la zona y reactiva sus mesas', async () => {
    zonaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Salón', descripcion: null, estado: 'inactivo' });
    zonaModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Salón', descripcion: null, estado: 'activo' });
    const res = await request(app)
      .put('/api/zonas/1')
      .set('Authorization', ADMIN())
      .send({ estado: 'activo' });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('activo');
    expect(mesaModel.activarTodasDeZona).toHaveBeenCalledWith(1, expect.any(Function));
    expect(mesaModel.desactivarTodasDeZona).not.toHaveBeenCalled();
  });
});

describe('PUT /api/zonas/:id/plano', () => {
  const ZONA = { id: 1, nombre: 'Salón', descripcion: null, estado: 'activo' };
  const MESAS = [
    { id: 1, numero: 1, zona_id: 1, estado: 'libre', activa: true, pos_col: 0, pos_fila: 0 },
    { id: 2, numero: 2, zona_id: 1, estado: 'libre', activa: true, pos_col: 1, pos_fila: 0 },
  ];
  const guardar = (auth, body) =>
    request(app).put('/api/zonas/1/plano').set('Authorization', auth).send(body);

  beforeEach(() => {
    jest.clearAllMocks();
    zonaModel.buscarPorId.mockResolvedValue(ZONA);
    mesaModel.listar.mockResolvedValue(MESAS);
  });

  it('403 un garzón no puede modificar el plano', async () => {
    const res = await guardar(GARZON(), { posiciones: [{ id: 1, col: 0, fila: 0 }] });
    expect(res.status).toBe(403);
  });

  it('400 si no se envían posiciones', async () => {
    const res = await guardar(ADMIN(), { posiciones: [] });
    expect(res.status).toBe(400);
  });

  it('400 si una coordenada es negativa o no es entera', async () => {
    const neg = await guardar(ADMIN(), { posiciones: [{ id: 1, col: -1, fila: 0 }] });
    const dec = await guardar(ADMIN(), { posiciones: [{ id: 1, col: 0, fila: 1.5 }] });
    expect(neg.status).toBe(400);
    expect(dec.status).toBe(400);
  });

  it('400 si una coordenada supera el máximo permitido', async () => {
    const res = await guardar(ADMIN(), { posiciones: [{ id: 1, col: 100000, fila: 0 }] });
    expect(res.status).toBe(400);
  });

  it('400 si una mesa aparece dos veces', async () => {
    const res = await guardar(ADMIN(), {
      posiciones: [{ id: 1, col: 0, fila: 0 }, { id: 1, col: 1, fila: 0 }],
    });
    expect(res.status).toBe(400);
  });

  it('400 si dos mesas ocupan la misma celda', async () => {
    const res = await guardar(ADMIN(), {
      posiciones: [{ id: 1, col: 0, fila: 0 }, { id: 2, col: 0, fila: 0 }],
    });
    expect(res.status).toBe(400);
  });

  it('404 si la zona no existe', async () => {
    zonaModel.buscarPorId.mockResolvedValue(null);
    const res = await guardar(ADMIN(), { posiciones: [{ id: 1, col: 0, fila: 0 }] });
    expect(res.status).toBe(404);
  });

  it('400 si una mesa no pertenece a la zona', async () => {
    const res = await guardar(ADMIN(), { posiciones: [{ id: 99, col: 0, fila: 0 }] });
    expect(res.status).toBe(400);
    expect(mesaModel.actualizarPosicion).not.toHaveBeenCalled();
  });

  it('200 intercambia dos mesas, limpiando antes la zona completa', async () => {
    const res = await guardar(ADMIN(), {
      posiciones: [{ id: 1, col: 1, fila: 0 }, { id: 2, col: 0, fila: 0 }],
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(mesaModel.limpiarPosicionesDeZona).toHaveBeenCalledWith(1, expect.any(Function));
    expect(mesaModel.actualizarPosicion).toHaveBeenCalledWith(1, 1, 1, 0, expect.any(Function));
    expect(mesaModel.actualizarPosicion).toHaveBeenCalledWith(2, 1, 0, 0, expect.any(Function));
    expect(mesaModel.limpiarPosicionesDeZona.mock.invocationCallOrder[0]).toBeLessThan(
      mesaModel.actualizarPosicion.mock.invocationCallOrder[0]
    );
  });

  it('409 si la base rechaza la celda por un cambio simultáneo', async () => {
    mesaModel.actualizarPosicion.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    const res = await guardar(ADMIN(), { posiciones: [{ id: 1, col: 3, fila: 0 }] });
    expect(res.status).toBe(409);
  });
});
