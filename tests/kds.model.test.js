'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const kdsModel = require('../src/models/kds.model');

describe('kds.model', () => {
  beforeEach(() => jest.clearAllMocks());

  it('marcarListo registra si el listo vino de la pantalla (listo_por_kds = $2)', async () => {
    query.mockResolvedValue({ rows: [] });
    await kdsModel.marcarListo(5, true);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/listo_por_kds = \$2/);
    expect(params).toEqual([5, true]);
  });

  it('marcarEnvioListo marca listo_por_kds = true', async () => {
    query.mockResolvedValue({ rowCount: 2 });
    await kdsModel.marcarEnvioListo(3, 'cocina');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/listo_por_kds = true/);
    expect(params).toEqual([3, 'cocina']);
  });
});
