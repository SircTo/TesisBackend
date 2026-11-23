'use strict';

const request = require('supertest');

jest.mock('../src/models/reporteVentas.model');
const reporteVentas = require('../src/models/reporteVentas.model');

const app = require('../src/app');
const { tokenPara } = require('./helpers');
const { resolverPeriodo, ahoraChile, horaChile } = require('../src/utils/periodo');
const { validarPanel, validarExport } = require('../src/validators/reporte.validator');
const ApiError = require('../src/utils/apiError');

const AHORA = '2026-10-26 13:00:00';

const sumarDias = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

describe('ahoraChile', () => {
  it('devuelve YYYY-MM-DD HH:MI:SS', () => {
    expect(ahoraChile()).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe('horaChile', () => {
  it('pasa un instante a la hora local de Santiago (verano UTC-3, invierno UTC-4)', () => {
    expect(horaChile(new Date('2026-10-21T02:30:00Z'))).toBe('2026-10-20 23:30:00');
    expect(horaChile('2026-06-15T12:00:00Z')).toBe('2026-06-15 08:00:00');
  });
});

describe('resolverPeriodo', () => {
  it('7 días que incluyen hoy comparan el mismo tramo transcurrido', () => {
    const p = resolverPeriodo({ desde: '2026-10-20', hasta: '2026-10-26', ahora: AHORA });
    expect(p.dias).toBe(7);
    expect(p.incluyeHoy).toBe(true);
    expect(p.granularidad).toBe('dia');
    expect(p.actual).toEqual({ inicio: '2026-10-20 00:00:00', fin: '2026-10-26 13:00:00' });
    expect(p.anterior).toMatchObject({
      inicio: '2026-10-13 00:00:00', fin: '2026-10-19 13:00:00', desde: '2026-10-13', hasta: '2026-10-19',
    });
  });

  it('hoy: granularidad hora, compara con ayer hasta la misma hora', () => {
    const p = resolverPeriodo({ desde: '2026-10-26', hasta: '2026-10-26', ahora: AHORA });
    expect(p.granularidad).toBe('hora');
    expect(p.anterior).toMatchObject({ inicio: '2026-10-25 00:00:00', fin: '2026-10-25 13:00:00' });
  });

  it('período cerrado usa días completos', () => {
    const p = resolverPeriodo({ desde: '2026-09-01', hasta: '2026-09-30', ahora: AHORA });
    expect(p.incluyeHoy).toBe(false);
    expect(p.actual).toEqual({ inicio: '2026-09-01 00:00:00', fin: '2026-10-01 00:00:00' });
    expect(p.anterior).toMatchObject({ desde: '2026-08-02', hasta: '2026-08-31' });
  });

  it('un día pasado también usa granularidad hora', () => {
    const p = resolverPeriodo({ desde: '2026-10-10', hasta: '2026-10-10', ahora: AHORA });
    expect(p.granularidad).toBe('hora');
    expect(p.actual.fin).toBe('2026-10-11 00:00:00');
  });

  it('hasta posterior a hoy se acota a hoy', () => {
    const p = resolverPeriodo({ desde: '2026-10-20', hasta: '2026-11-30', ahora: AHORA });
    expect(p.hasta).toBe('2026-10-26');
    expect(p.dias).toBe(7);
    expect(p.incluyeHoy).toBe(true);
  });

  it('desde posterior a hoy lanza 400', () => {
    let err;
    try {
      resolverPeriodo({ desde: '2026-12-01', hasta: '2026-12-05', ahora: AHORA });
    } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/posterior a hoy/);
  });

  it.each([[31, 'dia'], [32, 'semana'], [184, 'semana'], [185, 'mes']])('%i días → %s', (n, g) => {
    const hasta = '2026-09-30';
    const p = resolverPeriodo({ desde: sumarDias(hasta, -(n - 1)), hasta, ahora: AHORA });
    expect(p.dias).toBe(n);
    expect(p.granularidad).toBe(g);
  });
});

describe('validarPanel', () => {
  const base = { desde: '2026-10-01', hasta: '2026-10-10' };
  const falla = (q) => {
    try {
      validarPanel(q);
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect(e.status).toBe(400);
      return;
    }
    throw new Error('debió lanzar ApiError');
  };

  it('acepta un rango válido y parsea filtros', () => {
    expect(validarPanel({ ...base, categoria_id: '3', producto_ids: '1,2,3' })).toEqual({
      ...base, categoriaId: 3, productoIds: [1, 2, 3],
    });
    expect(validarPanel(base)).toEqual({ ...base, categoriaId: undefined, productoIds: undefined });
  });
  it('acepta exactamente 731 días', () => {
    expect(() => validarPanel({ desde: '2024-01-01', hasta: '2025-12-31' })).not.toThrow();
  });
  it('rechaza sin desde', () => falla({ hasta: '2026-10-10' }));
  it('rechaza sin hasta', () => falla({ desde: '2026-10-10' }));
  it('rechaza desde=2026-02-30', () => falla({ desde: '2026-02-30', hasta: '2026-10-10' }));
  it('rechaza hasta < desde', () => falla({ desde: '2026-10-10', hasta: '2026-10-09' }));
  it('rechaza 732 días', () => falla({ desde: '2024-01-01', hasta: '2026-01-01' }));
  it('rechaza producto_ids=1,abc', () => falla({ ...base, producto_ids: '1,abc' }));
  it('rechaza más de 10 producto_ids', () => falla({ ...base, producto_ids: '1,2,3,4,5,6,7,8,9,10,11' }));
  it('rechaza categoria_id inválida', () => falla({ ...base, categoria_id: '0' }));
});

describe('validarExport', () => {
  const base = { desde: '2026-10-01', hasta: '2026-10-10' };
  const status = (fn) => {
    try { fn(); } catch (e) { return e.status; }
    return null;
  };

  it('pestaña inválida da 400', () => {
    expect(status(() => validarExport('otra', base))).toBe(400);
  });
  it('ventas/productos/operacion aplican validarPanel', () => {
    ['ventas', 'productos', 'operacion'].forEach((p) => {
      expect(validarExport(p, base)).toMatchObject({ pestana: p, ...base });
      expect(status(() => validarExport(p, {}))).toBe(400);
    });
  });
  it('detalle exige listado válido', () => {
    expect(status(() => validarExport('detalle', base))).toBe(400);
    expect(status(() => validarExport('detalle', { ...base, listado: 'x' }))).toBe(400);
  });
  it('detalle devuelve filtros del listado sin paginar', () => {
    const r = validarExport('detalle', { listado: 'ventas', producto_id: '4', page: '2', pageSize: '10' });
    expect(r.pestana).toBe('detalle');
    expect(r.listado).toBe('ventas');
    expect(r.productoId).toBe(4);
    expect(r).not.toHaveProperty('page');
    expect(r).not.toHaveProperty('pageSize');
    const s = validarExport('detalle', { listado: 'stock', area: 'cocina', bajo_minimo: 'true' });
    expect(s).toMatchObject({ listado: 'stock', area: 'cocina', soloBajoMinimo: true });
    expect(validarExport('detalle', { listado: 'movimientos', usuario_id: '2' })).toMatchObject({ usuarioId: 2 });
  });
});

// El modelo está mockeado: si algo llega a consultarlo, el 400 no vino de la validación.
describe('GET /api/reportes/panel/ventas (validación)', () => {
  const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
  const pedir = (qs) => request(app).get(`/api/reportes/panel/ventas?${qs}`).set('Authorization', ADMIN());
  const espera400 = async (qs, mensaje) => {
    const res = await pedir(qs);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(mensaje);
    expect(reporteVentas.totales).not.toHaveBeenCalled();
  };

  it('400 sin desde', () => espera400('hasta=2026-10-10', /desde es obligatorio/));
  it('400 con desde=2026-02-30', () => espera400('desde=2026-02-30&hasta=2026-10-10', /desde debe ser una fecha válida/));
  it('400 con hasta < desde', () => espera400('desde=2026-10-10&hasta=2026-10-09', /hasta no puede ser anterior a desde/));
  it('400 con un rango de 732 días', () => espera400('desde=2024-01-01&hasta=2026-01-01', /731 días/));
  it('400 con producto_ids=1,abc', () => espera400('desde=2026-10-01&hasta=2026-10-10&producto_ids=1,abc', /producto_ids/));
  it('400 con desde posterior a hoy', () => espera400('desde=2099-01-01&hasta=2099-01-05', /posterior a hoy/));
});
