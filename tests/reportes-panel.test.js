'use strict';

const request = require('supertest');

jest.mock('../src/models/reporteVentas.model');
const reporteVentas = require('../src/models/reporteVentas.model');
jest.mock('../src/models/reporteProductos.model');
const reporteProductos = require('../src/models/reporteProductos.model');

jest.mock('../src/models/reporteOperacion.model');
const reporteOperacion = require('../src/models/reporteOperacion.model');
jest.mock('../src/services/caja.service');
const cajaService = require('../src/services/caja.service');

const app = require('../src/app');
const { kpi, panelVentas, panelProductos, panelOperacion } = require('../src/services/reportePanel.service');
const { resolverPeriodo, ahoraChile } = require('../src/utils/periodo');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;

const TOTALES_VACIOS = { brutas: 0, descuentos: 0, netas: 0, cantidad: 0, productos: 0 };

// Deja el modelo de ventas respondiendo un período sin datos.
function modeloVentasVacio() {
  reporteVentas.totales.mockResolvedValue(TOTALES_VACIOS);
  reporteVentas.evolucion.mockResolvedValue([]);
  reporteVentas.porDiaSemana.mockResolvedValue([]);
  reporteVentas.porHora.mockResolvedValue([]);
  reporteVentas.mediosPago.mockResolvedValue([]);
  reporteVentas.porZona.mockResolvedValue([]);
  reporteVentas.garzones.mockResolvedValue([]);
  reporteVentas.anulaciones.mockResolvedValue([]);
}

// Recorre la respuesta buscando cualquier NaN (JSON lo convertiría en null y lo ocultaría).
function tieneNaN(valor) {
  if (typeof valor === 'number') return Number.isNaN(valor);
  if (valor && typeof valor === 'object') return Object.values(valor).some(tieneNaN);
  return false;
}

describe('kpi', () => {
  it('calcula la variación contra el período anterior', () => {
    expect(kpi(120, 100)).toEqual({ actual: 120, anterior: 100, variacion: 0.2 });
  });
  it('variación null si el anterior es 0', () => {
    expect(kpi(5, 0).variacion).toBeNull();
    expect(kpi(0, 0).variacion).toBeNull();
  });
  it('variación null si el anterior es null', () => {
    expect(kpi(5, null).variacion).toBeNull();
  });
});

describe('panelVentas (servicio)', () => {
  const AHORA = '2026-10-26 13:00:00';

  beforeEach(modeloVentasVacio);

  it('período sin ventas: promedio 0, variaciones null y sin NaN', async () => {
    const r = await panelVentas({ desde: '2026-10-20', hasta: '2026-10-26' }, AHORA);
    expect(r.indicadores.promedio_venta).toEqual({ actual: 0, anterior: 0, variacion: null });
    Object.values(r.indicadores).forEach((k) => expect(k.variacion).toBeNull());
    expect(tieneNaN(r)).toBe(false);
  });

  it('indicadores con datos: promedio = round(netas / cantidad) y descuentos comparados', async () => {
    reporteVentas.totales
      .mockResolvedValueOnce({ brutas: 12000, descuentos: 2000, netas: 10000, cantidad: 3, productos: 7 })
      .mockResolvedValueOnce({ brutas: 10000, descuentos: 1000, netas: 9000, cantidad: 2, productos: 5 });
    const r = await panelVentas({ desde: '2026-10-20', hasta: '2026-10-26' }, AHORA);
    expect(r.indicadores).toEqual({
      ventas_brutas: { actual: 12000, anterior: 10000, variacion: 0.2 },
      ventas_netas: { actual: 10000, anterior: 9000, variacion: (10000 - 9000) / 9000 },
      descuentos: { actual: 2000, anterior: 1000, variacion: 1 },
      cantidad_ventas: { actual: 3, anterior: 2, variacion: 0.5 },
      promedio_venta: { actual: 3333, anterior: 4500, variacion: (3333 - 4500) / 4500 },
    });
  });

  it('el resto de las consultas usa solo el período actual y la granularidad', async () => {
    const r = await panelVentas({ desde: '2026-10-20', hasta: '2026-10-26' }, AHORA);
    const actual = { inicio: '2026-10-20 00:00:00', fin: '2026-10-26 13:00:00' };
    expect(r.periodo.actual).toEqual(actual);
    expect(reporteVentas.evolucion).toHaveBeenCalledWith(actual, 'dia');
    ['porDiaSemana', 'porHora', 'mediosPago', 'porZona', 'garzones', 'anulaciones'].forEach((fn) => {
      expect(reporteVentas[fn]).toHaveBeenCalledTimes(1);
      expect(reporteVentas[fn]).toHaveBeenCalledWith(actual);
    });
  });
});

describe('GET /api/reportes/panel/ventas', () => {
  const URL = '/api/reportes/panel/ventas?desde=2026-10-20&hasta=2026-10-26';

  beforeEach(modeloVentasVacio);

  it('200 con indicadores { actual, anterior, variacion } y todas las secciones', async () => {
    reporteVentas.totales
      .mockResolvedValueOnce({ brutas: 12000, descuentos: 2000, netas: 10000, cantidad: 4, productos: 9 })
      .mockResolvedValueOnce({ brutas: 9000, descuentos: 1000, netas: 8000, cantidad: 4, productos: 8 });
    const res = await request(app).get(URL).set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(res.body.indicadores.ventas_netas).toEqual({ actual: 10000, anterior: 8000, variacion: 0.25 });
    expect(Object.keys(res.body)).toEqual(expect.arrayContaining([
      'periodo', 'indicadores', 'evolucion', 'por_dia_semana', 'por_hora',
      'medios_pago', 'por_zona', 'garzones', 'anulaciones',
    ]));
  });

  it('llama a totales dos veces: período actual y período anterior', async () => {
    const res = await request(app).get(URL).set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    const p = resolverPeriodo({ desde: '2026-10-20', hasta: '2026-10-26', ahora: ahoraChile() });
    expect(reporteVentas.totales).toHaveBeenCalledTimes(2);
    expect(reporteVentas.totales).toHaveBeenNthCalledWith(1, p.actual);
    expect(reporteVentas.totales).toHaveBeenNthCalledWith(2, p.anterior);
  });

  it('403 para garzón', async () => {
    const res = await request(app).get(URL).set('Authorization', GARZON());
    expect(res.status).toBe(403);
    expect(reporteVentas.totales).not.toHaveBeenCalled();
  });
});

// Deja el modelo de productos respondiendo un período sin datos y sin costos.
function modeloProductosVacio() {
  reporteProductos.productos.mockResolvedValue([]);
  reporteProductos.cantidadTotal.mockResolvedValue(0);
  reporteProductos.evolucionProductos.mockResolvedValue([]);
  reporteProductos.porCategoria.mockResolvedValue([]);
  reporteProductos.cmv.mockResolvedValue({ cmv: 0, netas_con_costo: 0, netas_total: 0 });
  reporteProductos.hayCostos.mockResolvedValue(false);
}

const prod = (id, cantidad, monto) => ({ producto_id: id, nombre: `P${id}`, categoria: 'Fondos', cantidad, monto });
const fila = (etiqueta, id, cantidad) => ({ etiqueta, producto_id: id, nombre: `P${id}`, cantidad });

describe('panelProductos (servicio)', () => {
  const AHORA = '2026-10-26 13:00:00';
  const FILTROS = { desde: '2026-10-20', hasta: '2026-10-26' };
  const ACTUAL = { inicio: '2026-10-20 00:00:00', fin: '2026-10-26 13:00:00' };

  beforeEach(modeloProductosVacio);

  it('con 7 productos las series son el Top 5 más "Otros", que suma los productos 6 y 7', async () => {
    reporteProductos.productos.mockResolvedValue([
      prod(1, 10, 1000), prod(2, 9, 900), prod(3, 8, 800), prod(4, 7, 700),
      prod(5, 6, 600), prod(6, 5, 500), prod(7, 4, 400),
    ]);
    reporteProductos.evolucionProductos.mockResolvedValue([
      fila('2026-10-20', 1, 6), fila('2026-10-20', 6, 2), fila('2026-10-20', 7, 1),
      { etiqueta: '2026-10-21', producto_id: null, nombre: null, cantidad: 0 },
      fila('2026-10-22', 1, 4), fila('2026-10-22', 2, 9), fila('2026-10-22', 3, 8),
      fila('2026-10-22', 4, 7), fila('2026-10-22', 5, 6), fila('2026-10-22', 6, 3), fila('2026-10-22', 7, 3),
    ]);
    const { evolucion_productos: ev } = await panelProductos(FILTROS, AHORA);
    expect(ev.etiquetas).toEqual(['2026-10-20', '2026-10-21', '2026-10-22']);
    expect(ev.series.map((x) => x.producto_id)).toEqual([1, 2, 3, 4, 5, null]);
    expect(ev.series[0]).toEqual({ producto_id: 1, nombre: 'P1', cantidades: [6, 0, 4], cantidad: 10, monto: 1000 });
    const otros = ev.series[5];
    expect(otros).toEqual({ producto_id: null, nombre: 'Otros', cantidades: [3, 0, 6], cantidad: 9, monto: 900 });
    const suma = (xs) => xs.reduce((a, b) => a + b, 0);
    expect(suma(otros.cantidades)).toBe(5 + 4);
    ev.series.forEach((x) => expect(x.cantidades).toHaveLength(ev.etiquetas.length));
  });

  it('con 5 productos o menos no se agrega "Otros"', async () => {
    reporteProductos.productos.mockResolvedValue([prod(1, 2, 200), prod(2, 1, 100)]);
    reporteProductos.evolucionProductos.mockResolvedValue([fila('2026-10-20', 1, 2), fila('2026-10-20', 2, 1)]);
    const { evolucion_productos: ev } = await panelProductos(FILTROS, AHORA);
    expect(ev.series.map((x) => x.producto_id)).toEqual([1, 2]);
  });

  it('con producto_ids=3,4 hay exactamente 2 series y ninguna "Otros"', async () => {
    reporteProductos.productos.mockResolvedValue([prod(1, 9, 900), prod(3, 5, 500), prod(4, 2, 200), prod(8, 1, 100)]);
    reporteProductos.evolucionProductos.mockResolvedValue([
      fila('2026-10-20', 3, 5), fila('2026-10-20', 4, 0),
      fila('2026-10-21', 3, 0), fila('2026-10-21', 4, 2),
    ]);
    const { evolucion_productos: ev } = await panelProductos({ ...FILTROS, productoIds: [3, 4] }, AHORA);
    expect(ev.series).toHaveLength(2);
    expect(ev.series.some((x) => x.producto_id === null)).toBe(false);
    expect(ev.series).toEqual([
      { producto_id: 3, nombre: 'P3', cantidades: [5, 0], cantidad: 5, monto: 500 },
      { producto_id: 4, nombre: 'P4', cantidades: [0, 2], cantidad: 2, monto: 200 },
    ]);
    expect(reporteProductos.evolucionProductos).toHaveBeenCalledWith(ACTUAL, 'dia', undefined, [3, 4]);
  });

  it('un producto elegido sin ventas en el período sale como serie en cero con su nombre', async () => {
    reporteProductos.evolucionProductos.mockResolvedValue([fila('2026-10-20', 9, 0), fila('2026-10-21', 9, 0)]);
    const { evolucion_productos: ev } = await panelProductos({ ...FILTROS, productoIds: [9] }, AHORA);
    expect(ev.series).toEqual([{ producto_id: 9, nombre: 'P9', cantidades: [0, 0], cantidad: 0, monto: 0 }]);
  });

  it('top3_porcentaje con montos [50, 30, 10, 10] es 0.9', async () => {
    reporteProductos.productos.mockResolvedValue([prod(1, 1, 10), prod(2, 5, 50), prod(3, 3, 30), prod(4, 2, 10)]);
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.indicadores.top3_porcentaje).toBeCloseTo(0.9);
  });

  it('con netas 0 top3_porcentaje es null y los porcentajes no son NaN', async () => {
    reporteProductos.productos.mockResolvedValue([prod(1, 1, 0)]);
    reporteProductos.porCategoria.mockResolvedValue([{ categoria_id: 1, categoria: 'Fondos', cantidad: 1, monto: 0 }]);
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.indicadores.top3_porcentaje).toBeNull();
    expect(r.productos[0].porcentaje).toBeNull();
    expect(r.por_categoria[0].porcentaje).toBeNull();
    expect(tieneNaN(r)).toBe(false);
  });

  it('productos y categorías llevan su porcentaje como fracción del total', async () => {
    reporteProductos.productos.mockResolvedValue([prod(1, 3, 750), prod(2, 1, 250)]);
    reporteProductos.porCategoria.mockResolvedValue([
      { categoria_id: 1, categoria: 'Fondos', cantidad: 3, monto: 600 },
      { categoria_id: null, categoria: 'Sin categoría', cantidad: 1, monto: 400 },
    ]);
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.productos[0]).toEqual({ ...prod(1, 3, 750), porcentaje: 0.75 });
    expect(r.productos.map((p) => p.porcentaje)).toEqual([0.75, 0.25]);
    expect(r.por_categoria.map((c) => c.porcentaje)).toEqual([0.6, 0.4]);
  });

  it('productos_vendidos compara la cantidad del período actual con la del anterior', async () => {
    reporteProductos.cantidadTotal.mockResolvedValueOnce(30).mockResolvedValueOnce(20);
    const r = await panelProductos({ ...FILTROS, categoriaId: 2 }, AHORA);
    expect(r.indicadores.productos_vendidos).toEqual({ actual: 30, anterior: 20, variacion: 0.5 });
    expect(reporteProductos.cantidadTotal).toHaveBeenNthCalledWith(1, r.periodo.actual, 2);
    expect(reporteProductos.cantidadTotal).toHaveBeenNthCalledWith(2, r.periodo.anterior, 2);
  });

  it('sin costos cargados el CMV va todo en null', async () => {
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.indicadores.cmv).toEqual({ hay_costos: false, monto: null, porcentaje_ventas: null, cobertura: null });
  });

  it('con costos pero sin líneas con costo en el período, cobertura 0 y monto 0', async () => {
    reporteProductos.hayCostos.mockResolvedValue(true);
    reporteProductos.cmv.mockResolvedValue({ cmv: 0, netas_con_costo: 0, netas_total: 10000 });
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.indicadores.cmv).toEqual({ hay_costos: true, monto: 0, porcentaje_ventas: 0, cobertura: 0 });
  });

  it('con costos parciales: % sobre ventas netas y cobertura como fracción', async () => {
    reporteProductos.hayCostos.mockResolvedValue(true);
    reporteProductos.cmv.mockResolvedValue({ cmv: 3000, netas_con_costo: 8000, netas_total: 10000 });
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.indicadores.cmv).toEqual({ hay_costos: true, monto: 3000, porcentaje_ventas: 0.3, cobertura: 0.8 });
  });

  it('con costos y sin ventas en el período, monto 0 y porcentajes null', async () => {
    reporteProductos.hayCostos.mockResolvedValue(true);
    const r = await panelProductos(FILTROS, AHORA);
    expect(r.indicadores.cmv).toEqual({ hay_costos: true, monto: 0, porcentaje_ventas: null, cobertura: null });
  });

  it('por_categoria ignora el filtro de categoría', async () => {
    await panelProductos({ ...FILTROS, categoriaId: 2 }, AHORA);
    expect(reporteProductos.porCategoria).toHaveBeenCalledWith(ACTUAL);
  });
});

describe('GET /api/reportes/panel/productos', () => {
  const URL = '/api/reportes/panel/productos?desde=2026-10-20&hasta=2026-10-26';

  beforeEach(modeloProductosVacio);

  it('200 con todas las secciones', async () => {
    const res = await request(app).get(URL).set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(expect.arrayContaining([
      'periodo', 'indicadores', 'productos', 'evolucion_productos', 'por_categoria',
    ]));
    expect(Object.keys(res.body.indicadores)).toEqual(['productos_vendidos', 'top3_porcentaje', 'cmv']);
    expect(res.body.evolucion_productos).toEqual({ etiquetas: [], series: [] });
  });

  it('?categoria_id=2 llega al modelo como categoriaId: 2', async () => {
    const res = await request(app).get(`${URL}&categoria_id=2`).set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    const p = resolverPeriodo({ desde: '2026-10-20', hasta: '2026-10-26', ahora: ahoraChile() });
    expect(reporteProductos.productos).toHaveBeenCalledWith(p.actual, 2);
    expect(reporteProductos.cantidadTotal).toHaveBeenCalledWith(p.actual, 2);
    expect(reporteProductos.cmv).toHaveBeenCalledWith(p.actual, 2);
    expect(reporteProductos.evolucionProductos).toHaveBeenCalledWith(p.actual, p.granularidad, 2, undefined);
  });

  it('?producto_ids=3,4 llega al modelo como lista de números', async () => {
    const res = await request(app).get(`${URL}&producto_ids=3,4`).set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(reporteProductos.evolucionProductos.mock.calls[0][3]).toEqual([3, 4]);
  });

  it('400 con categoria_id inválido', async () => {
    const res = await request(app).get(`${URL}&categoria_id=abc`).set('Authorization', ADMIN());
    expect(res.status).toBe(400);
    expect(reporteProductos.productos).not.toHaveBeenCalled();
  });

  it('403 para garzón', async () => {
    const res = await request(app).get(URL).set('Authorization', GARZON());
    expect(res.status).toBe(403);
    expect(reporteProductos.productos).not.toHaveBeenCalled();
  });
});

function modeloOperacionVacio() {
  reporteOperacion.preparacion.mockResolvedValue([]);
  reporteOperacion.preparacionPorDia.mockResolvedValue([]);
  reporteOperacion.propinasGarzon.mockResolvedValue([]);
  reporteOperacion.porTipoCliente.mockResolvedValue([]);
  reporteOperacion.insumos.mockResolvedValue([]);
  reporteOperacion.sesionesCerradas.mockResolvedValue([]);
}

describe('panelOperacion (servicio)', () => {
  const AHORA = '2026-10-26 13:00:00';
  const FILTROS = { desde: '2026-10-20', hasta: '2026-10-26' };
  const ACTUAL = { inicio: '2026-10-20 00:00:00', fin: '2026-10-26 13:00:00' };

  beforeEach(() => {
    jest.clearAllMocks();
    modeloOperacionVacio();
  });

  it('período vacío: todas las secciones vacías y sin NaN', async () => {
    const r = await panelOperacion(FILTROS, AHORA);
    expect(Object.keys(r)).toEqual(['periodo', 'preparacion', 'propinas_garzon', 'tipo_cliente', 'insumos', 'arqueos']);
    expect(r.preparacion).toEqual({ por_area: [], por_dia: [] });
    expect(r.arqueos).toEqual([]);
    expect(cajaService.arqueo).not.toHaveBeenCalled();
    expect(tieneNaN(r)).toBe(false);
    expect(reporteOperacion.preparacion).toHaveBeenCalledWith(ACTUAL);
  });

  it('llama arqueo una vez por sesión, mapea por_tipo más total y omite las sin conteo', async () => {
    reporteOperacion.sesionesCerradas.mockResolvedValue([
      { id: 1, cierre_at: 'a' }, { id: 2, cierre_at: 'b' }, { id: 3, cierre_at: 'c' },
    ]);
    cajaService.arqueo.mockImplementation(async (id) => ({
      diferencia: id === 2 ? null
        : { total: -500, por_tipo: { efectivo: -1000, tarjeta: 500, transferencia: 0 } },
    }));
    const { arqueos } = await panelOperacion(FILTROS, AHORA);
    expect(cajaService.arqueo).toHaveBeenCalledTimes(3);
    expect(arqueos).toEqual([
      { caja_sesion_id: 1, cierre_at: 'a', diferencia: { efectivo: -1000, tarjeta: 500, transferencia: 0, total: -500 } },
      { caja_sesion_id: 3, cierre_at: 'c', diferencia: { efectivo: -1000, tarjeta: 500, transferencia: 0, total: -500 } },
    ]);
  });
});

describe('GET /api/reportes/panel/operacion', () => {
  const URL = '/api/reportes/panel/operacion?desde=2026-10-20&hasta=2026-10-26';
  beforeEach(() => { jest.clearAllMocks(); modeloOperacionVacio(); });

  it('200 con todas las secciones', async () => {
    const res = await request(app).get(URL).set('Authorization', ADMIN());
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(expect.arrayContaining([
      'periodo', 'preparacion', 'propinas_garzon', 'tipo_cliente', 'insumos', 'arqueos',
    ]));
  });

  it('400 con rango inválido', async () => {
    const res = await request(app).get('/api/reportes/panel/operacion?desde=2026-10-26&hasta=2026-10-20').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('403 para garzón', async () => {
    const res = await request(app).get(URL).set('Authorization', GARZON());
    expect(res.status).toBe(403);
  });
});
