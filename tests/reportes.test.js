'use strict';

const request = require('supertest');

jest.mock('../src/models/reporte.model');
const reporteModel = require('../src/models/reporte.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;

describe('/api/reportes', () => {
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    const res = await request(app).get('/api/reportes/ventas');
    expect(res.status).toBe(401);
  });

  it('403 un garzón no puede ver reportes', async () => {
    const res = await request(app).get('/api/reportes/ingresos').set('Authorization', GARZON());
    expect(res.status).toBe(403);
  });

  it('200 reporte de ventas paginado', async () => {
    reporteModel.ventas.mockResolvedValue({ data: [{ id: 1, total: 5000, tipos_pago: 'efectivo' }], total: 1 });
    const res = await request(app).get('/api/reportes/ventas?page=1&pageSize=20').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(res.body.data).toHaveLength(1);
  });

  it('400 si un filtro de fecha es inválido', async () => {
    const res = await request(app).get('/api/reportes/ventas?desde=noesfecha').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('400 si producto_id no es un entero positivo', async () => {
    const res = await request(app).get('/api/reportes/ventas?producto_id=abc').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('200 productos más vendidos', async () => {
    reporteModel.productosMasVendidos.mockResolvedValue([{ producto_id: 1, nombre: 'Café', cantidad_vendida: 10 }]);
    const res = await request(app).get('/api/reportes/productos-mas-vendidos').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body[0].cantidad_vendida).toBe(10);
  });

  it('200 ingresos con desglose por tipo de pago', async () => {
    reporteModel.ingresos.mockResolvedValue({
      resumen: { cantidad_ventas: 2, ingresos_totales: 10000, propinas_totales: 1000 },
      por_tipo_pago: [{ tipo_pago: 'efectivo', monto: 6000 }, { tipo_pago: 'tarjeta', monto: 4000 }],
      por_usuario: [{ usuario_id: 1, usuario: 'Garzón Uno', cantidad_ventas: 2, propinas: 1000 }],
    });
    const res = await request(app).get('/api/reportes/ingresos').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body.resumen.ingresos_totales).toBe(10000);
    expect(res.body.por_tipo_pago).toHaveLength(2);
    expect(res.body.por_usuario).toEqual([{ usuario_id: 1, usuario: 'Garzón Uno', cantidad_ventas: 2, propinas: 1000 }]);
  });

  it('200 stock actual paginado', async () => {
    reporteModel.stockActual.mockResolvedValue({ data: [{ id: 1, nombre: 'Café', stock: 3, stock_minimo: 5, bajo_minimo: true }], total: 1 });
    const res = await request(app).get('/api/reportes/stock?bajo_minimo=true').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body.data[0].bajo_minimo).toBe(true);
  });

  it('200 movimientos (trazabilidad) paginado', async () => {
    reporteModel.movimientos.mockResolvedValue({ data: [{ id: 1, usuario: 'Admin', accion: 'crear', entidad: 'productos' }], total: 1 });
    const res = await request(app).get('/api/reportes/movimientos?usuario_id=1').set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
  });

  it('403 un garzón no puede ver el resumen por período', async () => {
    const res = await request(app).get('/api/reportes/resumen?periodo=diario').set('Authorization', GARZON());
    expect(res.status).toBe(403);
  });

  it('400 si periodo no es válido', async () => {
    const res = await request(app).get('/api/reportes/resumen?periodo=anual').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('400 si falta periodo', async () => {
    const res = await request(app).get('/api/reportes/resumen').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('200 resumen agrupado por período', async () => {
    reporteModel.resumenPorPeriodo.mockResolvedValue([
      { etiqueta: '2026-09-01', cantidad_ventas: 3, ingresos_totales: 15000, propinas_totales: 1500 },
      { etiqueta: '2026-09-02', cantidad_ventas: 5, ingresos_totales: 22000, propinas_totales: 2000 },
    ]);
    const res = await request(app)
      .get('/api/reportes/resumen?periodo=diario&desde=2026-09-01&hasta=2026-09-02')
      .set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(reporteModel.resumenPorPeriodo).toHaveBeenCalledWith({
      periodo: 'diario', desde: '2026-09-01', hasta: '2026-09-02T23:59:59.999',
    });
  });
});
