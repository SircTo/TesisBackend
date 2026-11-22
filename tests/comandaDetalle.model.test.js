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

  it('grabarCostos guarda el costo (producto, si no receta completa) solo de la comanda', async () => {
    query.mockResolvedValue({ rows: [] });
    await detalleModel.grabarCostos(7);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/COALESCE\(p\.costo/);
    expect(sql).toMatch(/bool_and\(mp\.costo_unitario IS NOT NULL\)/);
    expect(params).toEqual([7]);
  });

  it('marcarEntregado no toca listo_por_kds (entregar no es "listo por la pantalla")', async () => {
    query.mockResolvedValue({ rows: [] });
    await detalleModel.marcarEntregado(3);
    expect(query.mock.calls[0][0]).not.toMatch(/listo_por_kds/);
  });

  it('marcarTodosEntregados no toca listo_por_kds', async () => {
    query.mockResolvedValue({ rows: [] });
    await detalleModel.marcarTodosEntregados(3);
    expect(query.mock.calls[0][0]).not.toMatch(/listo_por_kds/);
  });
});
