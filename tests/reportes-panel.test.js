'use strict';

const request = require('supertest');

jest.mock('../src/models/reporteVentas.model');
const reporteVentas = require('../src/models/reporteVentas.model');

const app = require('../src/app');
const { kpi, panelVentas } = require('../src/services/reportePanel.service');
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
