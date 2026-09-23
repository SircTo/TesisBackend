'use strict';

const request = require('supertest');

jest.mock('../src/models/mesa.model');
jest.mock('../src/models/zona.model');
jest.mock('../src/models/trazabilidad.model');
const mesaModel = require('../src/models/mesa.model');
const zonaModel = require('../src/models/zona.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;

describe('/api/mesas', () => {
  beforeEach(() => jest.clearAllMocks());

  it('403 un garzón no puede crear mesas', async () => {
    const res = await request(app)
      .post('/api/mesas')
      .set('Authorization', GARZON())
      .send({ numero: 1, zona_id: 1 });
    expect(res.status).toBe(403);
  });

  it('400 si zona_id del filtro no es válido', async () => {
    const res = await request(app).get('/api/mesas?zona_id=abc').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('201 crea una mesa en una zona existente', async () => {
    zonaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Salón' });
    mesaModel.crear.mockResolvedValue({ id: 1, numero: 1, zona_id: 1, estado: 'libre' });
    const res = await request(app)
      .post('/api/mesas')
      .set('Authorization', ADMIN())
      .send({ numero: 1, zona_id: 1 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ numero: 1, zona_id: 1, estado: 'libre' });
  });

  it('404 si la zona no existe', async () => {
    zonaModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/mesas')
      .set('Authorization', ADMIN())
      .send({ numero: 1, zona_id: 999 });
    expect(res.status).toBe(404);
  });

  it('409 si el número de mesa ya existe en la zona', async () => {
    zonaModel.buscarPorId.mockResolvedValue({ id: 1 });
    mesaModel.crear.mockRejectedValue({ code: '23505' });
    const res = await request(app)
      .post('/api/mesas')
      .set('Authorization', ADMIN())
      .send({ numero: 1, zona_id: 1 });
    expect(res.status).toBe(409);
  });

  it('409 no se puede desactivar una mesa ocupada', async () => {
    mesaModel.buscarPorId.mockResolvedValue({ id: 1, numero: 3, zona_id: 1, estado: 'ocupada', activa: true });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ activa: false });
    expect(res.status).toBe(409);
    expect(mesaModel.actualizar).not.toHaveBeenCalled();
  });

  it('200 desactiva una mesa libre', async () => {
    mesaModel.buscarPorId.mockResolvedValue({ id: 1, numero: 3, zona_id: 1, estado: 'libre', activa: true });
    mesaModel.actualizar.mockResolvedValue({ id: 1, numero: 3, zona_id: 1, estado: 'libre', activa: false });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ activa: false });
    expect(res.status).toBe(200);
    expect(res.body.activa).toBe(false);
  });

  it('409 no se puede activar una mesa si su zona está inactiva', async () => {
    mesaModel.buscarPorId.mockResolvedValue({ id: 1, numero: 3, zona_id: 2, estado: 'libre', activa: false });
    zonaModel.buscarPorId.mockResolvedValue({ id: 2, nombre: 'Terraza', estado: 'inactivo' });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ activa: true });
    expect(res.status).toBe(409);
    expect(mesaModel.actualizar).not.toHaveBeenCalled();
  });

  it('200 activa una mesa cuando su zona está activa', async () => {
    mesaModel.buscarPorId.mockResolvedValue({ id: 1, numero: 3, zona_id: 2, estado: 'libre', activa: false });
    zonaModel.buscarPorId.mockResolvedValue({ id: 2, nombre: 'Terraza', estado: 'activo' });
    mesaModel.actualizar.mockResolvedValue({ id: 1, numero: 3, zona_id: 2, estado: 'libre', activa: true });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ activa: true });
    expect(res.status).toBe(200);
    expect(res.body.activa).toBe(true);
  });

  it('400 si activa no es booleano', async () => {
    mesaModel.buscarPorId.mockResolvedValue({ id: 1, numero: 3, zona_id: 1, estado: 'libre', activa: true });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ activa: 'si' });
    expect(res.status).toBe(400);
  });
  it('limpia la posición en el plano al cambiar la mesa de zona', async () => {
    mesaModel.buscarPorId.mockResolvedValue({
      id: 1, numero: 3, zona_id: 1, estado: 'libre', activa: true, pos_col: 2, pos_fila: 0,
    });
    zonaModel.buscarPorId.mockResolvedValue({ id: 2, nombre: 'Terraza', estado: 'activo' });
    mesaModel.actualizar.mockResolvedValue({
      id: 1, numero: 3, zona_id: 2, estado: 'libre', activa: true, pos_col: null, pos_fila: null,
    });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ zona_id: 2 });
    expect(res.status).toBe(200);
    expect(mesaModel.actualizar).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ zonaId: 2, limpiarPosicion: true })
    );
  });

  it('conserva la posición en el plano si la mesa no cambia de zona', async () => {
    mesaModel.buscarPorId.mockResolvedValue({
      id: 1, numero: 3, zona_id: 1, estado: 'libre', activa: true, pos_col: 2, pos_fila: 0,
    });
    mesaModel.actualizar.mockResolvedValue({
      id: 1, numero: 4, zona_id: 1, estado: 'libre', activa: true, pos_col: 2, pos_fila: 0,
    });
    const res = await request(app)
      .put('/api/mesas/1')
      .set('Authorization', ADMIN())
      .send({ numero: 4 });
    expect(res.status).toBe(200);
    expect(mesaModel.actualizar).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ limpiarPosicion: false })
    );
  });
});
