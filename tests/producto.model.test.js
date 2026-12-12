'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const productoModel = require('../src/models/producto.model');

describe('producto.model.actualizar', () => {
  beforeEach(() => query.mockReset().mockResolvedValue({ rows: [{ id: 1 }] }));

  const sqlYParametros = () => query.mock.calls[0];

  it('sin categoriaId deja la categoría como está', async () => {
    await productoModel.actualizar(1, { nombre: 'Agua' });
    const [sql, params] = sqlYParametros();
    expect(sql).toMatch(/categoria_id\s+= CASE WHEN \$12 THEN \$13 ELSE categoria_id END/);
    expect(params).toHaveLength(13);
    expect(params[11]).toBe(false);
    expect(params[12]).toBeNull();
  });

  it('con categoriaId null quita la categoría', async () => {
    await productoModel.actualizar(1, { categoriaId: null });
    const [, params] = sqlYParametros();
    expect(params[11]).toBe(true);
    expect(params[12]).toBeNull();
  });

  it('con categoriaId la cambia', async () => {
    await productoModel.actualizar(1, { categoriaId: 4 });
    const [, params] = sqlYParametros();
    expect(params[11]).toBe(true);
    expect(params[12]).toBe(4);
  });
});
