'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const op = require('../src/models/reporteOperacion.model');

const R = { inicio: '2026-10-20 00:00:00', fin: '2026-10-27 00:00:00' };
const ultimaConsulta = () => query.mock.calls[query.mock.calls.length - 1];
const enChile = (col) => new RegExp(`\\(${col.replace('.', '\\.')} AT TIME ZONE 'America\\/Santiago'\\) >= \\$1::timestamp`);

describe('reporteOperacion.model', () => {
  it('preparacion: solo ítems de KDS, fechados por el envío, con P90 y números', async () => {
    query.mockResolvedValue({ rows: [{ area: 'cocina', promedio_min: '12.5', p90_min: '20.0', items: 7 }] });
    const filas = await op.preparacion(R);
    const [sql, params] = ultimaConsulta();
    expect(sql).toContain('listo_por_kds = true');
    expect(sql).toMatch(/percentile_cont\(0\.9\) WITHIN GROUP/);
    expect(sql).toMatch(enChile('e.created_at'));
    expect(params).toEqual([R.inicio, R.fin]);
    expect(filas).toEqual([{ area: 'cocina', promedio_min: 12.5, p90_min: 20, items: 7 }]);
  });

  it('preparacionPorDia: agrupa por día local y área', async () => {
    query.mockResolvedValue({ rows: [{ etiqueta: '2026-10-20', area: 'barra', promedio_min: '3.2' }] });
    const filas = await op.preparacionPorDia(R);
    const [sql] = ultimaConsulta();
    expect(sql).toContain('listo_por_kds = true');
    expect(sql).toContain("'YYYY-MM-DD'");
    expect(filas).toEqual([{ etiqueta: '2026-10-20', area: 'barra', promedio_min: 3.2 }]);
  });

  it('propinasGarzon: por garzón de la comanda, fechado por la venta', async () => {
    query.mockResolvedValue({ rows: [{ usuario_id: 2, usuario: 'Ana', propinas: '5000', ventas: 3 }] });
    const filas = await op.propinasGarzon(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/JOIN comandas c ON c\.id = v\.comanda_id/);
    expect(sql).toMatch(/SUM\(v\.propina\)/);
    expect(sql).toMatch(enChile('v.created_at'));
    expect(filas).toEqual([{ usuario_id: 2, usuario: 'Ana', propinas: 5000, ventas: 3 }]);
  });

  it('porTipoCliente: "Sin tipo" cuando no hay tipo y monto neto', async () => {
    query.mockResolvedValue({ rows: [{ tipo_cliente: 'Sin tipo', monto: '9000', cantidad: 2 }] });
    const filas = await op.porTipoCliente(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/LEFT JOIN tipos_cliente tc/);
    expect(sql).toMatch(/COALESCE\(tc\.nombre, 'Sin tipo'\)/);
    expect(sql).toMatch(/v\.subtotal - v\.descuento_total/);
    expect(filas).toEqual([{ tipo_cliente: 'Sin tipo', monto: 9000, cantidad: 2 }]);
  });

  it('insumos: solo comandas pagadas, cantidad decimal y costo null sin costo unitario', async () => {
    query.mockResolvedValue({
      rows: [
        { materia_prima_id: 1, nombre: 'Harina', unidad_medida: 'kg', cantidad: '2.500', costo: '3000' },
        { materia_prima_id: 2, nombre: 'Sal', unidad_medida: 'kg', cantidad: '0.250', costo: null },
      ],
    });
    const filas = await op.insumos(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/JOIN ventas v/);
    expect(sql).toMatch(enChile('v.created_at'));
    expect(sql).toMatch(/ORDER BY cantidad DESC/);
    expect(filas).toEqual([
      { materia_prima_id: 1, nombre: 'Harina', unidad_medida: 'kg', cantidad: 2.5, costo: 3000 },
      { materia_prima_id: 2, nombre: 'Sal', unidad_medida: 'kg', cantidad: 0.25, costo: null },
    ]);
  });

  it('sesionesCerradas: cerradas con cierre dentro del período', async () => {
    query.mockResolvedValue({ rows: [{ id: 5, cierre_at: '2026-10-21T01:00:00Z' }] });
    const filas = await op.sesionesCerradas(R);
    const [sql] = ultimaConsulta();
    expect(sql).toContain("estado = 'cerrada'");
    expect(sql).toMatch(enChile('cierre_at'));
    expect(filas).toEqual([{ id: 5, cierre_at: '2026-10-21T01:00:00Z' }]);
  });
});
