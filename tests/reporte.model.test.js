'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const reporte = require('../src/models/reporte.model');

const EN_CHILE = /AT TIME ZONE 'America\/Santiago'/;

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValueOnce({ rows: [{ total: 0 }] }).mockResolvedValueOnce({ rows: [] });
});

describe('reporte.model (listados de Detalle)', () => {
  it('ventas filtra desde/hasta en hora de Chile', async () => {
    await reporte.ventas({ desde: '2026-10-20', hasta: '2026-10-26T23:59:59.999' });
    for (const [sql, params] of query.mock.calls) {
      expect(sql).toMatch(EN_CHILE);
      expect(sql).toMatch(/\(v\.created_at AT TIME ZONE 'America\/Santiago'\) >= \$1::timestamp/);
      expect(sql).toMatch(/\(v\.created_at AT TIME ZONE 'America\/Santiago'\) <= \$2::timestamp/);
      expect(params.slice(0, 2)).toEqual(['2026-10-20', '2026-10-26T23:59:59.999']);
    }
  });

  it('movimientos filtra desde/hasta en hora de Chile', async () => {
    await reporte.movimientos({ usuarioId: 3, desde: '2026-10-20', hasta: '2026-10-26T23:59:59.999' });
    for (const [sql, params] of query.mock.calls) {
      expect(sql).toMatch(/\(t\.created_at AT TIME ZONE 'America\/Santiago'\) >= \$2::timestamp/);
      expect(sql).toMatch(/\(t\.created_at AT TIME ZONE 'America\/Santiago'\) <= \$3::timestamp/);
      expect(params.slice(0, 3)).toEqual([3, '2026-10-20', '2026-10-26T23:59:59.999']);
    }
  });

  it('sin fechas no agrega filtro de zona horaria', async () => {
    await reporte.ventas({});
    expect(query.mock.calls[0][0]).not.toMatch(EN_CHILE);
  });
});
