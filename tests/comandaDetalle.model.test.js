'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const detalleModel = require('../src/models/comandaDetalle.model');

describe('comandaDetalle.model', () => {
  it('listarPorComanda trae la hora del envío de cada producto (envio_created_at)', async () => {
    query.mockResolvedValue({ rows: [] });
    await detalleModel.listarPorComanda(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/e\.created_at AS envio_created_at/);
    expect(params).toEqual([1]);
  });
});
