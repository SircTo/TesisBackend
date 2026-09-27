'use strict';

const request = require('supertest');

jest.mock('../src/models/usuario.model');
jest.mock('../src/models/trazabilidad.model');
const usuarioModel = require('../src/models/usuario.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;

describe('/api/usuarios', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/usuarios');
    expect(res.status).toBe(401);
  });

  it('403 si el rol no es administrador', async () => {
    const res = await request(app)
      .get('/api/usuarios')
      .set('Authorization', `Bearer ${tokenPara('garzon')}`);
    expect(res.status).toBe(403);
  });

  it('200 lista para administrador', async () => {
    usuarioModel.listar.mockResolvedValue([
      { id: 1, nombre: 'Admin', correo: 'a@a.cl', rol: 'administrador', estado: 'activo' },
    ]);
    const res = await request(app).get('/api/usuarios').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it('400 al crear con datos inválidos', async () => {
    const res = await request(app)
      .post('/api/usuarios')
      .set('Authorization', ADMIN())
      .send({ nombre: 'x' });
    expect(res.status).toBe(400);
  });

  it('201 al crear un usuario válido', async () => {
    usuarioModel.buscarPorCorreo.mockResolvedValue(null);
    usuarioModel.crear.mockResolvedValue({
      id: 2, nombre: 'Juan', correo: 'j@j.cl', rol: 'garzon', estado: 'activo',
    });
    const res = await request(app)
      .post('/api/usuarios')
      .set('Authorization', ADMIN())
      .send({ nombre: 'Juan', correo: 'j@j.cl', password: '123456', rol: 'garzon' });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(2);
  });

  it('409 si un usuario intenta desactivar su propia cuenta', async () => {
    // El token de ADMIN() tiene id 1; se intenta desactivar al propio usuario 1.
    usuarioModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Admin', correo: 'a@a.cl', rol: 'administrador', estado: 'activo' });
    const res = await request(app)
      .put('/api/usuarios/1')
      .set('Authorization', ADMIN())
      .send({ estado: 'inactivo' });
    expect(res.status).toBe(409);
  });

  it('409 si un usuario intenta cambiar su propio rol', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Admin', correo: 'a@a.cl', rol: 'administrador', estado: 'activo' });
    const res = await request(app).put('/api/usuarios/1').set('Authorization', ADMIN()).send({ rol: 'garzon' });
    expect(res.status).toBe(409);
  });

  it('409 al desactivar al último administrador activo', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 2, nombre: 'Otro', correo: 'o@o.cl', rol: 'administrador', estado: 'activo' });
    usuarioModel.contarAdministradoresActivos.mockResolvedValue(1);
    const res = await request(app).put('/api/usuarios/2').set('Authorization', ADMIN()).send({ estado: 'inactivo' });
    expect(res.status).toBe(409);
  });

  it('200 al desactivar a un administrador cuando hay más de uno', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 2, nombre: 'Otro', correo: 'o@o.cl', rol: 'administrador', estado: 'activo' });
    usuarioModel.contarAdministradoresActivos.mockResolvedValue(2);
    usuarioModel.actualizar.mockResolvedValue({ id: 2, nombre: 'Otro', correo: 'o@o.cl', rol: 'administrador', estado: 'inactivo' });
    const res = await request(app).put('/api/usuarios/2').set('Authorization', ADMIN()).send({ estado: 'inactivo' });
    expect(res.status).toBe(200);
  });

  it('409 si el correo ya existe', async () => {
    usuarioModel.buscarPorCorreo.mockResolvedValue({ id: 9, correo: 'j@j.cl' });
    const res = await request(app)
      .post('/api/usuarios')
      .set('Authorization', ADMIN())
      .send({ nombre: 'Juan', correo: 'j@j.cl', password: '123456', rol: 'garzon' });
    expect(res.status).toBe(409);
  });

  it('201 crea un usuario de cocina con PIN de 4 dígitos', async () => {
    usuarioModel.buscarPorCorreo.mockResolvedValue(null);
    usuarioModel.crear.mockResolvedValue({ id: 3, nombre: 'Cocina', correo: 'c@c.cl', rol: 'cocina', estado: 'activo' });
    const res = await request(app)
      .post('/api/usuarios')
      .set('Authorization', ADMIN())
      .send({ nombre: 'Cocina', correo: 'c@c.cl', password: '1234', rol: 'cocina' });
    expect(res.status).toBe(201);
  });

  it('400 si un usuario de barra no tiene un PIN numérico de 4 a 6 dígitos', async () => {
    const letras = await request(app).post('/api/usuarios').set('Authorization', ADMIN())
      .send({ nombre: 'Barra', correo: 'b@b.cl', password: 'abcdef', rol: 'barra' });
    const largo = await request(app).post('/api/usuarios').set('Authorization', ADMIN())
      .send({ nombre: 'Barra', correo: 'b@b.cl', password: '1234567', rol: 'barra' });
    expect(letras.status).toBe(400);
    expect(largo.status).toBe(400);
  });

  it('400 si un garzón usa una contraseña de 4 dígitos', async () => {
    const res = await request(app).post('/api/usuarios').set('Authorization', ADMIN())
      .send({ nombre: 'G', correo: 'g@g.cl', password: '1234', rol: 'garzon' });
    expect(res.status).toBe(400);
  });

  it('400 al cambiar un garzón a cocina sin asignar PIN', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 5, nombre: 'G', correo: 'g@g.cl', rol: 'garzon', estado: 'activo' });
    const res = await request(app).put('/api/usuarios/5').set('Authorization', ADMIN()).send({ rol: 'cocina' });
    expect(res.status).toBe(400);
    expect(usuarioModel.actualizar).not.toHaveBeenCalled();
  });

  it('400 al poner una contraseña larga a un usuario de cocina', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 5, nombre: 'C', correo: 'c@c.cl', rol: 'cocina', estado: 'activo' });
    const res = await request(app).put('/api/usuarios/5').set('Authorization', ADMIN()).send({ password: 'secreta123' });
    expect(res.status).toBe(400);
  });

  it('200 al cambiar el PIN de un usuario de cocina', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 5, nombre: 'C', correo: 'c@c.cl', rol: 'cocina', estado: 'activo' });
    usuarioModel.actualizar.mockResolvedValue({ id: 5, nombre: 'C', correo: 'c@c.cl', rol: 'cocina', estado: 'activo' });
    const res = await request(app).put('/api/usuarios/5').set('Authorization', ADMIN()).send({ password: '9876' });
    expect(res.status).toBe(200);
  });
});
