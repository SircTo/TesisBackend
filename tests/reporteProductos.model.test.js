'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const reporteProductos = require('../src/models/reporteProductos.model');

const R = { inicio: '2026-10-20 00:00:00', fin: '2026-10-27 00:00:00' };
const EN_CHILE = /\(v\.created_at AT TIME ZONE 'America\/Santiago'\) >= \$1::timestamp/;
const NETO_LINEA = /cd\.cantidad \* cd\.precio_unitario - ROUND\(cd\.cantidad \* cd\.precio_unitario \* cd\.descuento_porcentaje \/ 100\)/;
const FILTRO_CATEGORIA = /\(\$3::int IS NULL OR p\.categoria_id = \$3::int\)/;

const ultimaConsulta = () => query.mock.calls[query.mock.calls.length - 1];

describe('reporteProductos.model', () => {
  it('productos: solo comandas pagadas, neto por línea, "Sin categoría" y montos numéricos', async () => {
    query.mockResolvedValue({
      rows: [{ producto_id: 4, nombre: 'Lomo', categoria: 'Sin categoría', cantidad: 3, monto: '27000' }],
    });
    const filas = await reporteProductos.productos(R, 2);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/FROM ventas v\s+JOIN comanda_detalle cd ON cd\.comanda_id = v\.comanda_id/);
    expect(sql).toMatch(EN_CHILE);
    expect(sql).toMatch(NETO_LINEA);
    expect(sql).toMatch(/LEFT JOIN categorias cat ON cat\.id = p\.categoria_id/);
    expect(sql).toMatch(/COALESCE\(cat\.nombre, 'Sin categoría'\)/);
    expect(sql).toMatch(FILTRO_CATEGORIA);
    expect(params).toEqual([R.inicio, R.fin, 2]);
    expect(filas).toEqual([{ producto_id: 4, nombre: 'Lomo', categoria: 'Sin categoría', cantidad: 3, monto: 27000 }]);
  });

  it('sin categoriaId el filtro recibe null (todas las categorías)', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteProductos.productos(R);
    expect(ultimaConsulta()[1]).toEqual([R.inicio, R.fin, null]);
  });

  it('cantidadTotal suma cantidades del período y devuelve número', async () => {
    query.mockResolvedValue({ rows: [{ cantidad: '42' }] });
    const total = await reporteProductos.cantidadTotal(R, 5);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/COALESCE\(SUM\(cd\.cantidad\), 0\)/);
    expect(sql).toMatch(EN_CHILE);
    expect(sql).toMatch(FILTRO_CATEGORIA);
    expect(params).toEqual([R.inicio, R.fin, 5]);
    expect(total).toBe(42);
  });

  it('evolucionProductos sin productoIds: serie rellenada, etiqueta acotada al inicio y filtro de categoría en $6', async () => {
    query.mockResolvedValue({ rows: [{ etiqueta: '2026-10-20', producto_id: 4, nombre: 'Lomo', cantidad: 2 }] });
    const filas = await reporteProductos.evolucionProductos(R, 'semana', 2);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/generate_series/);
    expect(sql).toMatch(/FROM serie s\s+LEFT JOIN datos d ON d\.b = s\.b/);
    expect(sql).toMatch(/to_char\(GREATEST\(s\.b, \$1::timestamp\), \$5::text\) AS etiqueta/);
    expect(sql).toMatch(/\(\$6::int IS NULL OR p\.categoria_id = \$6::int\)/);
    expect(sql).not.toMatch(/\$7/);
    expect(params).toEqual([R.inicio, R.fin, 'week', '1 week', 'YYYY-MM-DD', 2]);
    expect(filas).toEqual([{ etiqueta: '2026-10-20', producto_id: 4, nombre: 'Lomo', cantidad: 2 }]);
  });

  it('evolucionProductos con productoIds: grilla de esos productos por bucket ($7)', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteProductos.evolucionProductos(R, 'dia', undefined, [3, 4]);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/CROSS JOIN productos p/);
    expect(sql).toMatch(/p\.id = ANY\(\$7::int\[\]\)/);
    expect(sql).toMatch(/cd\.producto_id = ANY\(\$7::int\[\]\)/);
    expect(params).toEqual([R.inicio, R.fin, 'day', '1 day', 'YYYY-MM-DD', null, [3, 4]]);
  });

  it('porCategoria ignora la categoría filtrada e incluye "Sin categoría"', async () => {
    query.mockResolvedValue({ rows: [{ categoria_id: null, categoria: 'Sin categoría', cantidad: 2, monto: '5000' }] });
    const filas = await reporteProductos.porCategoria(R);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/LEFT JOIN categorias cat ON cat\.id = p\.categoria_id/);
    expect(sql).toMatch(/COALESCE\(cat\.nombre, 'Sin categoría'\)/);
    expect(sql).toMatch(NETO_LINEA);
    expect(sql).not.toMatch(/\$3/);
    expect(params).toEqual([R.inicio, R.fin]);
    expect(filas).toEqual([{ categoria_id: null, categoria: 'Sin categoría', cantidad: 2, monto: 5000 }]);
  });

  it('cmv suma cantidad × costo_unitario solo de líneas con costo y separa las netas con costo', async () => {
    query.mockResolvedValue({ rows: [{ cmv: '3000', netas_con_costo: '8000', netas_total: '10000' }] });
    const c = await reporteProductos.cmv(R, 1);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/SUM\(cd\.cantidad::bigint \* cd\.costo_unitario\) FILTER \(WHERE cd\.costo_unitario IS NOT NULL\)/);
    expect(sql).toMatch(NETO_LINEA);
    expect(sql).toMatch(FILTRO_CATEGORIA);
    expect(params).toEqual([R.inicio, R.fin, 1]);
    expect(c).toEqual({ cmv: 3000, netas_con_costo: 8000, netas_total: 10000 });
  });

  it('hayCostos mira productos.costo y materias_primas.costo_unitario', async () => {
    query.mockResolvedValue({ rows: [{ hay: false }] });
    const hay = await reporteProductos.hayCostos();
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/FROM productos WHERE costo IS NOT NULL/);
    expect(sql).toMatch(/FROM materias_primas WHERE costo_unitario IS NOT NULL/);
    expect(hay).toBe(false);
  });
  it('detallePorFecha: por día local, categoría y producto, con costo de las líneas que lo tienen', async () => {
    query.mockResolvedValue({
      rows: [
        { fecha: '2026-10-20', categoria: 'Fondos', producto: 'Lomo', cantidad: 3, monto: '27000', costo: '9000' },
        { fecha: '2026-10-20', categoria: 'Sin categoría', producto: 'Agua', cantidad: 1, monto: '1500', costo: null },
      ],
    });
    const filas = await reporteProductos.detallePorFecha(R, 2);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/FROM ventas v\s+JOIN comanda_detalle cd ON cd\.comanda_id = v\.comanda_id/);
    expect(sql).toMatch(EN_CHILE);
    expect(sql).toMatch(/to_char\(\(v\.created_at AT TIME ZONE 'America\/Santiago'\), 'YYYY-MM-DD'\) AS fecha/);
    expect(sql).toMatch(NETO_LINEA);
    expect(sql).toMatch(/cd\.cantidad::bigint \* cd\.costo_unitario/);
    expect(sql).toMatch(/COALESCE\(cat\.nombre, 'Sin categoría'\)/);
    expect(sql).toMatch(FILTRO_CATEGORIA);
    expect(params).toEqual([R.inicio, R.fin, 2]);
    expect(filas).toEqual([
      { fecha: '2026-10-20', categoria: 'Fondos', producto: 'Lomo', cantidad: 3, monto: 27000, costo: 9000 },
      { fecha: '2026-10-20', categoria: 'Sin categoría', producto: 'Agua', cantidad: 1, monto: 1500, costo: null },
    ]);
  });

  it('detallePorFecha sin categoría pasa null', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteProductos.detallePorFecha(R);
    expect(ultimaConsulta()[1]).toEqual([R.inicio, R.fin, null]);
  });
});

