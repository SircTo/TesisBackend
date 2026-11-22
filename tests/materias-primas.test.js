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

  it('201 crea una materia prima con fecha de caducidad', async () => {
    materiaPrimaModel.crear.mockResolvedValue({
      id: 1, nombre: 'Leche', unidad_medida: 'litros', stock: 0, stock_minimo: 0,
      estado: 'activo', fecha_caducidad: '2026-10-01',
    });
    avisoModel.buscarPendiente.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/materias-primas')
      .set('Authorization', COCINA())
      .send({ nombre: 'Leche', unidad_medida: 'litros', fecha_caducidad: '2026-10-01' });
    expect(res.status).toBe(201);
    expect(materiaPrimaModel.crear).toHaveBeenCalledWith(
      expect.objectContaining({ fechaCaducidad: '2026-10-01' }),
      expect.any(Function)
    );
  });

  it('400 al crear con fecha_caducidad en formato inválido', async () => {
    const res = await request(app)
      .post('/api/materias-primas')
      .set('Authorization', COCINA())
      .send({ nombre: 'Leche', unidad_medida: 'litros', fecha_caducidad: '10-09-2026' });
    expect(res.status).toBe(400);
  });

  it('400 al crear con una fecha de caducidad calendáricamente inválida', async () => {
    const res = await request(app)
      .post('/api/materias-primas')
      .set('Authorization', COCINA())
      .send({ nombre: 'Leche', unidad_medida: 'litros', fecha_caducidad: '2026-02-30' });
    expect(res.status).toBe(400);
  });

  it('400 al actualizar con fecha_caducidad en formato inválido', async () => {
    materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Leche' });
    const res = await request(app)
      .put('/api/materias-primas/1')
      .set('Authorization', COCINA())
      .send({ fecha_caducidad: 'no-es-fecha' });
    expect(res.status).toBe(400);
  });

  it('200 borra la fecha de caducidad de una materia prima enviando null', async () => {
    materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Leche' });
    materiaPrimaModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Leche', fecha_caducidad: null });
    const res = await request(app)
      .put('/api/materias-primas/1')
      .set('Authorization', COCINA())
      .send({ fecha_caducidad: null });
    expect(res.status).toBe(200);
    expect(materiaPrimaModel.actualizar).toHaveBeenCalledWith(1, expect.objectContaining({ fechaCaducidad: null }));
  });

  describe('costo unitario opcional', () => {
    it('201 crea una materia prima con costo_unitario decimal', async () => {
      materiaPrimaModel.crear.mockResolvedValue({ id: 1, nombre: 'Leche', costo_unitario: 3500.5 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/materias-primas')
        .set('Authorization', COCINA())
        .send({ nombre: 'Leche', unidad_medida: 'litros', costo_unitario: 3500.5 });
      expect(res.status).toBe(201);
      expect(materiaPrimaModel.crear).toHaveBeenCalledWith(
        expect.objectContaining({ costoUnitario: 3500.5 }),
        expect.any(Function)
      );
    });

    it.each([-1, 'abc'])('400 al crear con costo_unitario inválido (%p)', async (costo) => {
      const res = await request(app)
        .post('/api/materias-primas')
        .set('Authorization', COCINA())
        .send({ nombre: 'Leche', unidad_medida: 'litros', costo_unitario: costo });
      expect(res.status).toBe(400);
    });

    it('400 al actualizar con costo_unitario negativo', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Leche' });
      const res = await request(app)
        .put('/api/materias-primas/1')
        .set('Authorization', COCINA())
        .send({ costo_unitario: -1 });
      expect(res.status).toBe(400);
    });

    it('200 borra el costo_unitario enviando null', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Leche' });
      materiaPrimaModel.actualizar.mockResolvedValue({ id: 1, nombre: 'Leche', costo_unitario: null });
      const res = await request(app)
        .put('/api/materias-primas/1')
        .set('Authorization', COCINA())
        .send({ costo_unitario: null });
      expect(res.status).toBe(200);
      expect(materiaPrimaModel.actualizar).toHaveBeenCalledWith(1, expect.objectContaining({ costoUnitario: null }));
    });
  });

  describe('GET /por-vencer', () => {
    it('403 un garzón no puede ver las materias primas por vencer', async () => {
      const res = await request(app).get('/api/materias-primas/por-vencer').set('Authorization', GARZON());
      expect(res.status).toBe(403);
    });

    it('200 el jefe de cocina ve las materias primas por vencer', async () => {
      materiaPrimaModel.porVencer.mockResolvedValue([
        { id: 1, nombre: 'Leche', fecha_caducidad: '2026-09-12', vencido: false },
      ]);
      const res = await request(app).get('/api/materias-primas/por-vencer').set('Authorization', COCINA());
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });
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

    it('400 si el motivo del ajuste supera los 255 caracteres', async () => {
      const res = await request(app)
        .post('/api/materias-primas/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: 5, motivo: 'x'.repeat(256) });
      expect(res.status).toBe(400);
    });

    it('400 si la cantidad redondeada a 3 decimales queda en 0', async () => {
      const res = await request(app)
        .post('/api/materias-primas/1/stock')
        .set('Authorization', COCINA())
        .send({ cantidad: 0.0001 });
      expect(res.status).toBe(400);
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

  describe('POST /revision (revisión de inventario)', () => {
    it('200 corrige las materias primas con diferencia', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 8, stock_minimo: 2 });
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 5, stock_minimo: 2 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ materia_prima_id: 1, stock_real: 5 }] });
      expect(res.status).toBe(200);
      expect(res.body.corregidos).toBe(1);
    });

    it('200 incluye la observación del usuario en el motivo del movimiento', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 8, stock_minimo: 2 });
      materiaPrimaModel.ajustarStock.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 5, stock_minimo: 2 });
      avisoModel.buscarPendiente.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ materia_prima_id: 1, stock_real: 5, observacion: 'Se derramaron 3 kg' }] });
      expect(res.status).toBe(200);
      expect(movimientoModel.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ motivo: 'Revisión de inventario: Se derramaron 3 kg' }),
        expect.any(Function)
      );
    });

    it('200 sin cambios cuando el stock coincide', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 8, stock_minimo: 2 });
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ materia_prima_id: 1, stock_real: 8 }] });
      expect(res.status).toBe(200);
      expect(res.body.corregidos).toBe(0);
    });

    it('200 sin cambios cuando la diferencia es de redondeo decimal (no un cambio real)', async () => {
      // 8.1 - 8.1 debería dar delta 0 exacto, pero por precisión flotante en JS
      // (0.1 no es representable exacto en binario) una resta directa podría dar
      // un residuo minúsculo — se redondea a 3 decimales antes de comparar.
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 8.1, stock_minimo: 2 });
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ materia_prima_id: 1, stock_real: 8.1 }] });
      expect(res.status).toBe(200);
      expect(res.body.corregidos).toBe(0);
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('403 un garzón no puede revisar inventario', async () => {
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', GARZON())
        .send({ items: [{ materia_prima_id: 1, stock_real: 5 }] });
      expect(res.status).toBe(403);
    });

    it('400 si la observación supera los 200 caracteres', async () => {
      materiaPrimaModel.buscarPorId.mockResolvedValue({ id: 1, nombre: 'Harina', stock: 8, stock_minimo: 2 });
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ materia_prima_id: 1, stock_real: 5, observacion: 'x'.repeat(201) }] });
      expect(res.status).toBe(400);
      expect(materiaPrimaModel.ajustarStock).not.toHaveBeenCalled();
    });

    it('400 si se repite la misma materia prima en la revisión', async () => {
      const res = await request(app)
        .post('/api/materias-primas/revision')
        .set('Authorization', COCINA())
        .send({ items: [{ materia_prima_id: 1, stock_real: 5 }, { materia_prima_id: 1, stock_real: 5 }] });
      expect(res.status).toBe(400);
      expect(materiaPrimaModel.buscarPorId).not.toHaveBeenCalled();
    });
  });
});
