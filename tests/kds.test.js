'use strict';

const request = require('supertest');

jest.mock('../src/models/kds.model');
jest.mock('../src/models/usuario.model');
jest.mock('../src/models/comanda.model');
const kdsModel = require('../src/models/kds.model');
const usuarioModel = require('../src/models/usuario.model');
const comandaModel = require('../src/models/comanda.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

// El usuario que devuelve la base tiene el mismo rol que el último token armado,
// salvo que el test sobreescriba buscarPorId.
let rolActual;
const como = (rol) => {
  rolActual = rol;
  return `Bearer ${tokenPara(rol)}`;
};
const usuarioDelToken = async () => ({ id: 1, estado: 'activo', rol: rolActual });

const FILAS = [
  { envio_id: 31, numero: 2, comanda_id: 25, created_at: '2026-09-27T20:00:00Z', mesa_numero: 5, zona_nombre: 'Primer piso',
    garzon_nombre: 'Juan', id: 88, producto_nombre: 'Lomo', cantidad: 2, observaciones: 'sin cebolla' },
  { envio_id: 31, numero: 2, comanda_id: 25, created_at: '2026-09-27T20:00:00Z', mesa_numero: 5, zona_nombre: 'Primer piso',
    garzon_nombre: 'Juan', id: 89, producto_nombre: 'Papas', cantidad: 1, observaciones: null },
  { envio_id: 32, numero: 1, comanda_id: 26, created_at: '2026-09-27T20:05:00Z', mesa_numero: 7, zona_nombre: 'Terraza',
    garzon_nombre: 'Ana', id: 90, producto_nombre: 'Cazuela', cantidad: 1, observaciones: null },
];

describe('/api/kds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usuarioModel.buscarPorId.mockImplementation(usuarioDelToken);
    kdsModel.listarPendientes.mockResolvedValue(FILAS);
    kdsModel.listarRecientes.mockResolvedValue([]);
  });

  it('403 un garzón no puede ver el KDS', async () => {
    const res = await request(app).get('/api/kds?area=cocina').set('Authorization', como('garzon'));
    expect(res.status).toBe(403);
  });

  it('401 si el usuario de estación fue desactivado aunque el token siga vigente', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'inactivo' });
    const res = await request(app).get('/api/kds?area=cocina').set('Authorization', como('cocina'));
    expect(res.status).toBe(401);
  });

  it('401 si al usuario le cambiaron el rol: el token viejo deja de servir', async () => {
    usuarioModel.buscarPorId.mockResolvedValue({ id: 1, estado: 'activo', rol: 'barra' });
    const res = await request(app).get('/api/kds?area=cocina').set('Authorization', como('cocina'));
    expect(res.status).toBe(401);
    expect(kdsModel.listarPendientes).not.toHaveBeenCalled();
  });

  it('400 con un área inválida', async () => {
    const res = await request(app).get('/api/kds?area=parrilla').set('Authorization', como('cocina'));
    expect(res.status).toBe(400);
  });

  it('403 la barra no puede ver la pantalla de cocina', async () => {
    const res = await request(app).get('/api/kds?area=cocina').set('Authorization', como('barra'));
    expect(res.status).toBe(403);
  });

  it('200 agrupa los productos pendientes por envío, del más antiguo al más nuevo', async () => {
    const res = await request(app).get('/api/kds?area=cocina').set('Authorization', como('cocina'));
    expect(res.status).toBe(200);
    expect(kdsModel.listarPendientes).toHaveBeenCalledWith('cocina');
    expect(res.body.pendientes).toHaveLength(2);
    expect(res.body.pendientes[0]).toMatchObject({ envio_id: 31, numero: 2, mesa_numero: 5, garzon_nombre: 'Juan' });
    expect(res.body.pendientes[0].items.map((i) => i.id)).toEqual([88, 89]);
    expect(res.body.pendientes[1].items).toEqual([{ id: 90, producto_nombre: 'Cazuela', cantidad: 1, observaciones: null }]);
    expect(res.body.recientes).toEqual([]);
  });

  it('200 el jefe de cocina y el administrador pueden ver ambas áreas', async () => {
    const jefe = await request(app).get('/api/kds?area=barra').set('Authorization', como('jefe_cocina'));
    const admin = await request(app).get('/api/kds?area=cocina').set('Authorization', como('administrador'));
    expect(jefe.status).toBe(200);
    expect(admin.status).toBe(200);
  });

  describe('marcar listo', () => {
    const ITEM = { id: 88, envio_id: 31, listo: false, entregado: false, comanda_estado: 'en_preparacion', area: 'cocina' };

    it('200 cocina marca un producto como listo', async () => {
      kdsModel.buscarItem.mockResolvedValue(ITEM);
      kdsModel.marcarListo.mockResolvedValue({ id: 88, listo: true, listo_at: 'x' });
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: true });
      expect(res.status).toBe(200);
      expect(kdsModel.marcarListo).toHaveBeenCalledWith(88, true);
    });

    it('200 deshacer (listo: false)', async () => {
      kdsModel.buscarItem.mockResolvedValue({ ...ITEM, listo: true });
      kdsModel.marcarListo.mockResolvedValue({ id: 88, listo: false, listo_at: null });
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: false });
      expect(res.status).toBe(200);
      expect(kdsModel.marcarListo).toHaveBeenCalledWith(88, false);
    });

    it('400 si listo no es booleano', async () => {
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: 'si' });
      expect(res.status).toBe(400);
    });

    it('403 la barra no puede marcar un producto de cocina', async () => {
      kdsModel.buscarItem.mockResolvedValue(ITEM);
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('barra')).send({ listo: true });
      expect(res.status).toBe(403);
      expect(kdsModel.marcarListo).not.toHaveBeenCalled();
    });

    it('409 deshacer un producto que el garzón ya entregó', async () => {
      kdsModel.buscarItem.mockResolvedValue({ ...ITEM, listo: true, entregado: true });
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: false });
      expect(res.status).toBe(409);
      expect(kdsModel.marcarListo).not.toHaveBeenCalled();
    });

    it('409 un producto aún no enviado', async () => {
      kdsModel.buscarItem.mockResolvedValue({ ...ITEM, envio_id: null });
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: true });
      expect(res.status).toBe(409);
    });

    it('409 si la comanda ya no está en preparación', async () => {
      kdsModel.buscarItem.mockResolvedValue({ ...ITEM, comanda_estado: 'anulada' });
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: true });
      expect(res.status).toBe(409);
    });

    it('404 si el producto no existe', async () => {
      kdsModel.buscarItem.mockResolvedValue(null);
      const res = await request(app).patch('/api/kds/items/88/listo').set('Authorization', como('cocina')).send({ listo: true });
      expect(res.status).toBe(404);
    });

    it('200 "Todo listo" marca el envío completo del área', async () => {
      kdsModel.buscarEnvio.mockResolvedValue({ id: 31, comanda_estado: 'en_preparacion' });
      kdsModel.marcarEnvioListo.mockResolvedValue(2);
      const res = await request(app).post('/api/kds/envios/31/listo').set('Authorization', como('cocina')).send({ area: 'cocina' });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ marcados: 2 });
      expect(kdsModel.marcarEnvioListo).toHaveBeenCalledWith(31, 'cocina');
    });

    it('403 "Todo listo" de otra área', async () => {
      const res = await request(app).post('/api/kds/envios/31/listo').set('Authorization', como('barra')).send({ area: 'cocina' });
      expect(res.status).toBe(403);
    });
  });
});

describe('cuentas de estación fuera del KDS', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usuarioModel.buscarPorId.mockImplementation(usuarioDelToken);
    kdsModel.listarPendientes.mockResolvedValue([]);
    kdsModel.listarRecientes.mockResolvedValue([]);
    comandaModel.listar.mockResolvedValue([]);
  });

  it('403 cocina no puede abrir la caja', async () => {
    const res = await request(app).post('/api/caja/apertura').set('Authorization', como('cocina')).send({ montoInicial: 0 });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Esta cuenta solo puede usar la pantalla de su estación.');
  });

  it('403 barra no puede listar comandas', async () => {
    const res = await request(app).get('/api/comandas').set('Authorization', como('barra'));
    expect(res.status).toBe(403);
    expect(comandaModel.listar).not.toHaveBeenCalled();
  });

  it('200 cocina sigue usando su pantalla', async () => {
    const res = await request(app).get('/api/kds?area=cocina').set('Authorization', como('cocina'));
    expect(res.status).toBe(200);
  });

  it('200 un garzón sigue pudiendo listar comandas', async () => {
    const res = await request(app).get('/api/comandas').set('Authorization', como('garzon'));
    expect(res.status).toBe(200);
  });

  it('health y login siguen libres para cualquiera', async () => {
    const health = await request(app).get('/api/health').set('Authorization', como('cocina'));
    expect(health.status).toBe(200);
    const login = await request(app).post('/api/auth/login').set('Authorization', como('cocina')).send({});
    expect(login.status).toBe(400);
  });
});