'use strict';

const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

jest.mock('../src/models/usuario.model');
const usuarioModel = require('../src/models/usuario.model');

const app = require('../src/app');
const limiteLogin = require('../src/utils/limiteLogin');

describe('POST /api/auth/login', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    limiteLogin.reiniciar();
  });

  it('400 si faltan credenciales', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
  });

  it('401 si el usuario no existe', async () => {
    usuarioModel.buscarPorCorreo.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'x@y.cl', password: '123456' });
    expect(res.status).toBe(401);
  });

  it('401 si la contraseña es incorrecta', async () => {
    const hash = await bcrypt.hash('correcta', 10);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 1, nombre: 'Admin', correo: 'a@a.cl', password_hash: hash, rol: 'administrador', estado: 'activo',
    });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'a@a.cl', password: 'incorrecta' });
    expect(res.status).toBe(401);
  });

  it('403 si la cuenta está inactiva', async () => {
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 1, nombre: 'Admin', correo: 'a@a.cl', password_hash: 'x', rol: 'garzon', estado: 'inactivo',
    });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'a@a.cl', password: 'cualquiera' });
    expect(res.status).toBe(403);
  });

  it('200 y token si las credenciales son correctas', async () => {
    const hash = await bcrypt.hash('secret123', 10);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 1, nombre: 'Admin', correo: 'a@a.cl', password_hash: hash, rol: 'administrador', estado: 'activo',
    });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'a@a.cl', password: 'secret123' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.usuario).toMatchObject({ id: 1, rol: 'administrador' });
    expect(res.body.usuario.password_hash).toBeUndefined();
  });

  it('el token de un usuario de cocina dura 30 días y el de un garzón 1 hora (test env)', async () => {
    const hash = await bcrypt.hash('1234', 10);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 7, nombre: 'Cocina', correo: 'c@c.cl', password_hash: hash, rol: 'cocina', estado: 'activo',
    });
    const cocina = await request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '1234' });
    const pc = jwt.decode(cocina.body.token);
    expect(pc.exp - pc.iat).toBe(30 * 24 * 3600);

    const hashG = await bcrypt.hash('secret123', 10);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 8, nombre: 'G', correo: 'g@g.cl', password_hash: hashG, rol: 'garzon', estado: 'activo',
    });
    const garzon = await request(app).post('/api/auth/login').send({ correo: 'g@g.cl', password: 'secret123' });
    const pg = jwt.decode(garzon.body.token);
    expect(pg.exp - pg.iat).toBe(1 * 3600);
  });

  it('429 al sexto intento fallido con el mismo correo', async () => {
    const hash = await bcrypt.hash('1234', 10);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 7, nombre: 'Cocina', correo: 'c@c.cl', password_hash: hash, rol: 'cocina', estado: 'activo',
    });
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '0000' });
      expect(r.status).toBe(401);
    }
    const sexto = await request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '1234' });
    expect(sexto.status).toBe(429);
  });

  it('un login exitoso reinicia el contador de intentos', async () => {
    const hash = await bcrypt.hash('1234', 10);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 7, nombre: 'Cocina', correo: 'c@c.cl', password_hash: hash, rol: 'cocina', estado: 'activo',
    });
    for (let i = 0; i < 4; i++) await request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '0000' });
    const ok = await request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '1234' });
    expect(ok.status).toBe(200);
    for (let i = 0; i < 4; i++) {
      const r = await request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '0000' });
      expect(r.status).toBe(401);
    }
  });

  it('10 intentos concurrentes con PIN incorrecto: a lo más 5 llegan a 401 y el resto recibe 429', async () => {
    const hash = await bcrypt.hash('1234', 4);
    usuarioModel.buscarPorCorreo.mockResolvedValue({
      id: 7, nombre: 'Cocina', correo: 'c@c.cl', password_hash: hash, rol: 'cocina', estado: 'activo',
    });
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).post('/api/auth/login').send({ correo: 'c@c.cl', password: '0000' }))
    );
    const estados = respuestas.map((r) => r.status);
    expect(estados.filter((s) => s === 401).length).toBeLessThanOrEqual(5);
    expect(estados.filter((s) => s === 429).length).toBe(10 - estados.filter((s) => s === 401).length);
  });

  it('limiteLogin purga las entradas vencidas al registrar un fallo', () => {
    const t0 = 1_000_000;
    limiteLogin.registrarFallo('viejo1@x.cl', t0);
    limiteLogin.registrarFallo('viejo2@x.cl', t0);
    expect(limiteLogin.tamano()).toBe(2);
    limiteLogin.registrarFallo('nuevo@x.cl', t0 + limiteLogin.VENTANA_MS + 1);
    expect(limiteLogin.tamano()).toBe(1);
  });

  it('limiteLogin libera el correo pasada la ventana de 15 minutos', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) limiteLogin.registrarFallo('x@y.cl', t0);
    expect(limiteLogin.bloqueado('x@y.cl', t0 + 1000)).toBe(true);
    expect(limiteLogin.bloqueado('X@Y.cl', t0 + 1000)).toBe(true);
    expect(limiteLogin.bloqueado('x@y.cl', t0 + 15 * 60 * 1000 + 1)).toBe(false);
  });
});
