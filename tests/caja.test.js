'use strict';

const request = require('supertest');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn(), query: jest.fn(), on: jest.fn(), end: jest.fn() },
  withTransaction: (cb) => cb({ query: jest.fn().mockResolvedValue({ rows: [] }) }),
  testConnection: jest.fn(),
}));
jest.mock('../src/models/caja.model');
jest.mock('../src/models/comanda.model');
jest.mock('../src/models/trazabilidad.model');

const cajaModel = require('../src/models/caja.model');
const comandaModel = require('../src/models/comanda.model');
const app = require('../src/app');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;
const JEFE = () => `Bearer ${tokenPara('jefe_cocina')}`;

const sesionAbierta = { id: 5, estado: 'abierta', monto_inicial: 100000, apertura_usuario_id: 1, apertura_at: '2026-07-23T12:00:00Z', cierre_usuario_id: null, cierre_at: null, observaciones: null };

describe('/api/caja', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Por defecto no hay comandas activas (sin cobrar) — los tests de cierre
    // que sí quieren probar el bloqueo lo sobrescriben explícitamente.
    comandaModel.contarActivas.mockResolvedValue(0);
  });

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

  it('200 /actual devuelve sesion null y sin último cierre si nunca hubo una caja', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    cajaModel.listarSesiones.mockResolvedValue([]);
    const res = await request(app).get('/api/caja/actual').set('Authorization', JEFE());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sesion: null, ultimoCierre: null });
  });

  it('200 /actual incluye el efectivo contado del último cierre cuando no hay caja abierta', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    cajaModel.listarSesiones.mockResolvedValue([
      { id: 4, estado: 'cerrada', cierre_at: '2026-08-01T22:00:00Z' },
    ]);
    cajaModel.listarConteo.mockResolvedValue([
      { tipo_pago: 'efectivo', monto_contado: 150000 },
      { tipo_pago: 'tarjeta', monto_contado: 0 },
      { tipo_pago: 'transferencia', monto_contado: 0 },
    ]);
    const res = await request(app).get('/api/caja/actual').set('Authorization', JEFE());
    expect(res.status).toBe(200);
    expect(res.body.ultimoCierre).toEqual({
      numero: 4,
      cierre_at: '2026-08-01T22:00:00Z',
      monto_contado_efectivo: 150000,
    });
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

  it('200 el jefe de cocina también puede ver el historial', async () => {
    cajaModel.listarSesiones.mockResolvedValue([sesionAbierta]);
    cajaModel.contarSesiones.mockResolvedValue(1);
    const res = await request(app).get('/api/caja?page=1&pageSize=10').set('Authorization', JEFE());
    expect(res.status).toBe(200);
  });

  it('403 un garzón no puede ver el historial de arqueos', async () => {
    const res = await request(app).get('/api/caja?page=1&pageSize=10').set('Authorization', GARZON());
    expect(res.status).toBe(403);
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

  it('201 admin registra un gasto con boleta adjunta', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    cajaModel.crearMovimiento.mockResolvedValue({
      id: 3, caja_sesion_id: 5, tipo: 'gasto', tipo_pago: 'efectivo', monto: 5000,
      descripcion: 'Verduras', usuario_id: 1, created_at: '2026-09-02T10:00:00Z', tiene_adjunto: true,
    });
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'gasto')
      .field('monto', '5000')
      .field('descripcion', 'Verduras')
      .attach('adjunto', Buffer.from('imagen-de-prueba'), { filename: 'boleta.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    expect(res.body.tiene_adjunto).toBe(true);
    expect(cajaModel.crearMovimiento).toHaveBeenCalledWith(
      expect.objectContaining({
        sesionId: 5, tipo: 'gasto', tipoPago: 'efectivo', monto: 5000, descripcion: 'Verduras', usuarioId: 1,
        adjunto: expect.objectContaining({ mimetype: 'image/jpeg' }),
      })
    );
  });

  it('201 admin registra un gasto sin adjunto (sigue siendo opcional)', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    cajaModel.crearMovimiento.mockResolvedValue({
      id: 4, caja_sesion_id: 5, tipo: 'gasto', tipo_pago: 'efectivo', monto: 3000,
      descripcion: null, usuario_id: 1, created_at: '2026-09-02T10:00:00Z', tiene_adjunto: false,
    });
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'gasto')
      .field('monto', '3000');
    expect(res.status).toBe(201);
    expect(cajaModel.crearMovimiento).toHaveBeenCalledWith(
      expect.objectContaining({ adjunto: undefined })
    );
  });

  it('400 si se adjunta una boleta a un retiro', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'retiro')
      .field('monto', '20000')
      .attach('adjunto', Buffer.from('imagen-de-prueba'), { filename: 'boleta.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(400);
    expect(cajaModel.crearMovimiento).not.toHaveBeenCalled();
  });

  it('400 si el adjunto no es una imagen permitida', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'gasto')
      .field('monto', '5000')
      .attach('adjunto', Buffer.from('no es una imagen'), { filename: 'boleta.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(cajaModel.crearMovimiento).not.toHaveBeenCalled();
  });

  it('400 si el adjunto supera el tamaño máximo', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const grande = Buffer.alloc(6 * 1024 * 1024); // 6MB > límite de 5MB
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'gasto')
      .field('monto', '5000')
      .attach('adjunto', grande, { filename: 'boleta.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(400);
    expect(cajaModel.crearMovimiento).not.toHaveBeenCalled();
  });

  it('400 si el adjunto está vacío', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'gasto')
      .field('monto', '5000')
      .attach('adjunto', Buffer.alloc(0), { filename: 'vacia.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(400);
    expect(cajaModel.crearMovimiento).not.toHaveBeenCalled();
  });

  it('400 si el archivo se envía en un campo distinto de "adjunto"', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const res = await request(app)
      .post('/api/caja/movimientos')
      .set('Authorization', ADMIN())
      .field('tipo', 'gasto')
      .field('monto', '5000')
      .attach('boleta', Buffer.from('imagen'), { filename: 'x.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(400);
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

  it('409 si hay comandas sin cobrar al cerrar', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    comandaModel.contarActivas.mockResolvedValue(2);
    const res = await request(app)
      .post('/api/caja/cierre')
      .set('Authorization', ADMIN())
      .send({
        conteo: [
          { tipo_pago: 'efectivo', monto_contado: 100000 },
          { tipo_pago: 'tarjeta', monto_contado: 0 },
          { tipo_pago: 'transferencia', monto_contado: 0 },
        ],
      });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('2');
    expect(cajaModel.cerrarSesion).not.toHaveBeenCalled();
  });

  it('409 si no hay caja abierta al cerrar', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/caja/cierre')
      .set('Authorization', ADMIN())
      .send({
        conteo: [
          { tipo_pago: 'efectivo', monto_contado: 100000 },
          { tipo_pago: 'tarjeta', monto_contado: 0 },
          { tipo_pago: 'transferencia', monto_contado: 0 },
        ],
      });
    expect(res.status).toBe(409);
  });

  it('200 cierra la caja, guarda el conteo y devuelve el arqueo con la diferencia', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta); // id 5, monto_inicial 100000
    cajaModel.crearConteo.mockResolvedValue({});
    cajaModel.cerrarSesion.mockResolvedValue({ ...sesionAbierta, estado: 'cerrada', cierre_usuario_id: 1, cierre_at: '2026-07-24T00:00:00Z' });
    // Datos para el arqueo (arqueo() vuelve a leer por id):
    cajaModel.buscarPorId.mockResolvedValue({ ...sesionAbierta, estado: 'cerrada', cierre_usuario_id: 1, cierre_at: '2026-07-24T00:00:00Z' });
    cajaModel.resumenPagos.mockResolvedValue([
      { tipo_pago: 'efectivo', ventas: 200000, propinas: 10000 },
      { tipo_pago: 'tarjeta', ventas: 300000, propinas: 5000 },
    ]);
    cajaModel.resumenMovimientos.mockResolvedValue([
      { tipo: 'gasto', tipo_pago: 'efectivo', total: 50000 },
      { tipo: 'retiro', tipo_pago: 'efectivo', total: 20000 },
    ]);
    cajaModel.listarConteo.mockResolvedValue([
      { tipo_pago: 'efectivo', monto_contado: 241000 },
      { tipo_pago: 'tarjeta', monto_contado: 305000 },
      { tipo_pago: 'transferencia', monto_contado: 0 },
    ]);

    const res = await request(app)
      .post('/api/caja/cierre')
      .set('Authorization', ADMIN())
      .send({
        conteo: [
          { tipo_pago: 'efectivo', monto_contado: 241000 },
          { tipo_pago: 'tarjeta', monto_contado: 305000 },
          { tipo_pago: 'transferencia', monto_contado: 0 },
        ],
        observaciones: 'Turno noche',
      });

    expect(res.status).toBe(200);
    // teórico efectivo = 100000 + 210000 - 70000 = 240000; contado 241000 => diferencia 1000
    expect(res.body.teorico.por_tipo.efectivo).toBe(240000);
    expect(res.body.contado.por_tipo.efectivo).toBe(241000);
    expect(res.body.diferencia.por_tipo.efectivo).toBe(1000);
    expect(res.body.diferencia.total).toBe(1000);
    expect(cajaModel.crearConteo).toHaveBeenCalledTimes(3);
    expect(cajaModel.cerrarSesion).toHaveBeenCalled();
  });

  it('400 si el conteo viene vacío', async () => {
    const res = await request(app)
      .post('/api/caja/cierre')
      .set('Authorization', ADMIN())
      .send({ conteo: [] });
    expect(res.status).toBe(400);
  });

  it('400 si el conteo no incluye los tres tipos de pago', async () => {
    cajaModel.buscarSesionAbierta.mockResolvedValue(sesionAbierta);
    const res = await request(app)
      .post('/api/caja/cierre')
      .set('Authorization', ADMIN())
      .send({ conteo: [{ tipo_pago: 'efectivo', monto_contado: 241000 }] });
    expect(res.status).toBe(400);
  });

  it('200 devuelve el arqueo de una sesión con los totales calculados', async () => {
    cajaModel.buscarPorId.mockResolvedValue({ ...sesionAbierta, estado: 'cerrada', cierre_usuario_id: 2, cierre_at: '2026-07-24T00:00:00Z', observaciones: 'ok' });
    cajaModel.resumenPagos.mockResolvedValue([
      { tipo_pago: 'efectivo', ventas: 200000, propinas: 10000 },
      { tipo_pago: 'tarjeta', ventas: 300000, propinas: 5000 },
    ]);
    cajaModel.resumenMovimientos.mockResolvedValue([
      { tipo: 'gasto', tipo_pago: 'efectivo', total: 50000 },
    ]);
    cajaModel.listarConteo.mockResolvedValue([
      { tipo_pago: 'efectivo', monto_contado: 260000 },
    ]);
    const res = await request(app).get('/api/caja/5/arqueo').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body.numero).toBe(5);
    // ingresos: efectivo 210000, tarjeta 305000 => total 515000
    expect(res.body.ingresos.total).toBe(515000);
    expect(res.body.ingresos.ventas.total).toBe(500000);
    expect(res.body.ingresos.propinas.total).toBe(15000);
    // egresos efectivo 50000
    expect(res.body.egresos.total).toBe(50000);
    // teórico efectivo = 100000 + 210000 - 50000 = 260000; contado 260000 => diferencia 0
    expect(res.body.teorico.por_tipo.efectivo).toBe(260000);
    expect(res.body.diferencia.por_tipo.efectivo).toBe(0);
  });

  it('404 si el arqueo no existe', async () => {
    cajaModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app).get('/api/caja/999/arqueo').set('Authorization', ADMIN());
    expect(res.status).toBe(404);
  });

  it('403 un garzón no puede ver el detalle de un arqueo', async () => {
    const res = await request(app).get('/api/caja/5/arqueo').set('Authorization', GARZON());
    expect(res.status).toBe(403);
  });

  it('200 devuelve los movimientos de una sesión', async () => {
    cajaModel.buscarPorId.mockResolvedValue(sesionAbierta);
    cajaModel.listarMovimientos.mockResolvedValue([
      { id: 1, caja_sesion_id: 5, tipo: 'gasto', tipo_pago: 'efectivo', monto: 5000, descripcion: 'Verduras', usuario_id: 1, created_at: '2026-07-24T10:00:00Z' },
    ]);
    const res = await request(app).get('/api/caja/5/movimientos').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ tipo: 'gasto', monto: 5000 });
  });

  it('404 si la sesión no existe al listar movimientos', async () => {
    cajaModel.buscarPorId.mockResolvedValue(null);
    const res = await request(app).get('/api/caja/999/movimientos').set('Authorization', ADMIN());
    expect(res.status).toBe(404);
  });

  it('200 el listado de movimientos indica si tienen adjunto', async () => {
    cajaModel.buscarPorId.mockResolvedValue(sesionAbierta);
    cajaModel.listarMovimientos.mockResolvedValue([
      { id: 1, caja_sesion_id: 5, tipo: 'gasto', tipo_pago: 'efectivo', monto: 5000, descripcion: 'Verduras', usuario_id: 1, created_at: '2026-09-02T10:00:00Z', tiene_adjunto: true },
    ]);
    const res = await request(app).get('/api/caja/5/movimientos').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body[0].tiene_adjunto).toBe(true);
  });

  it('200 devuelve el adjunto de un movimiento con el content-type correcto', async () => {
    cajaModel.buscarAdjunto.mockResolvedValue({ datos: Buffer.from('imagen'), mime_type: 'image/jpeg' });
    const res = await request(app).get('/api/caja/movimientos/1/adjunto').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
  });

  it('200 un garzón también puede ver el adjunto (mismo acceso que los movimientos)', async () => {
    cajaModel.buscarAdjunto.mockResolvedValue({ datos: Buffer.from('imagen'), mime_type: 'image/png' });
    const res = await request(app).get('/api/caja/movimientos/1/adjunto').set('Authorization', GARZON());
    expect(res.status).toBe(200);
  });

  it('404 si el movimiento no tiene adjunto', async () => {
    cajaModel.buscarAdjunto.mockResolvedValue(null);
    const res = await request(app).get('/api/caja/movimientos/1/adjunto').set('Authorization', ADMIN());
    expect(res.status).toBe(404);
  });
});
