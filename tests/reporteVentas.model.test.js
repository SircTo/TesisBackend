'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const { query } = require('../src/config/db');
const reporteVentas = require('../src/models/reporteVentas.model');

const R = { inicio: '2026-10-20 00:00:00', fin: '2026-10-27 00:00:00' };
const EN_CHILE = /AT TIME ZONE 'America\/Santiago'/;

const ultimaConsulta = () => query.mock.calls[query.mock.calls.length - 1];

describe('reporteVentas.model', () => {
  it('totales filtra en hora de Chile con [inicio, fin] y devuelve números', async () => {
    query.mockResolvedValue({
      rows: [{ brutas: '12000', descuentos: '2000', netas: '10000', cantidad: 3, productos: '7' }],
    });
    const t = await reporteVentas.totales(R);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(EN_CHILE);
    expect(sql).toMatch(/< \$2::timestamp/);
    expect(params).toEqual([R.inicio, R.fin]);
    expect(t).toEqual({ brutas: 12000, descuentos: 2000, netas: 10000, cantidad: 3, productos: 7 });
  });

  it('totales agrega las líneas por comanda antes de unirlas a ventas (sin doble conteo)', async () => {
    query.mockResolvedValue({ rows: [{ brutas: '0', descuentos: '0', netas: '0', cantidad: 0, productos: '0' }] });
    await reporteVentas.totales(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/LATERAL/);
    expect(sql).toMatch(/v\.subtotal - v\.descuento_total/);
  });

  it('evolucion rellena con ceros vía generate_series y etiqueta por hora', async () => {
    query.mockResolvedValue({ rows: [{ etiqueta: '2026-10-20 13:00', monto: '5000', cantidad: 2 }] });
    const filas = await reporteVentas.evolucion(R, 'hora');
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/generate_series/);
    expect(sql).toMatch(/LEFT JOIN/);
    expect(sql).toMatch(EN_CHILE);
    expect(params).toEqual([R.inicio, R.fin, 'hour', '1 hour', 'YYYY-MM-DD HH24:00']);
    expect(filas).toEqual([{ etiqueta: '2026-10-20 13:00', monto: 5000, cantidad: 2 }]);
  });

  it.each([['dia', 'day'], ['semana', 'week'], ['mes', 'month']])('evolucion %s agrupa por %s con etiqueta YYYY-MM-DD', async (g, unidad) => {
    query.mockResolvedValue({ rows: [] });
    await reporteVentas.evolucion(R, g);
    expect(ultimaConsulta()[1]).toEqual([R.inicio, R.fin, unidad, `1 ${unidad}`, 'YYYY-MM-DD']);
  });

  it('evolucion no etiqueta el primer bucket antes del inicio del período (semana o mes)', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteVentas.evolucion(R, 'semana');
    expect(ultimaConsulta()[0]).toMatch(/to_char\(GREATEST\(s\.b, \$1::timestamp\), \$5::text\) AS etiqueta/);
  });

  it('porDiaSemana usa ISODOW sobre los 7 días', async () => {
    query.mockResolvedValue({ rows: [{ dia: 1, monto: '100', cantidad: 1 }] });
    const filas = await reporteVentas.porDiaSemana(R);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/ISODOW/);
    expect(sql).toMatch(/generate_series\(1, 7\)/);
    expect(params).toEqual([R.inicio, R.fin]);
    expect(filas[0].monto).toBe(100);
  });

  it('porHora cubre las 24 horas', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteVentas.porHora(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/generate_series\(0, 23\)/);
    expect(sql).toMatch(/EXTRACT\(HOUR FROM/);
  });

  it('mediosPago suma pagos.monto y cuenta ventas distintas', async () => {
    query.mockResolvedValue({ rows: [{ tipo_pago: 'efectivo', monto: '9000', cantidad: 2 }] });
    const filas = await reporteVentas.mediosPago(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/SUM\(p\.monto\)/);
    expect(sql).toMatch(/COUNT\(DISTINCT p\.venta_id\)/);
    expect(sql).toMatch(/AND p\.monto > 0/);
    expect(filas).toEqual([{ tipo_pago: 'efectivo', monto: 9000, cantidad: 2 }]);
  });

  it('porZona usa LEFT JOIN zonas y "Sin zona"', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteVentas.porZona(R);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/LEFT JOIN zonas/);
    expect(sql).toMatch(/COALESCE\(z\.nombre, 'Sin zona'\)/);
    expect(params).toEqual([R.inicio, R.fin]);
  });

  it('garzones agrupa por el garzón de la comanda con monto neto', async () => {
    query.mockResolvedValue({ rows: [{ usuario_id: 2, usuario: 'Ana', cantidad_productos: 5, monto: '8000' }] });
    const filas = await reporteVentas.garzones(R);
    const [sql] = ultimaConsulta();
    expect(sql).toMatch(/c\.usuario_id/);
    expect(sql).toMatch(/v\.subtotal - v\.descuento_total/);
    expect(filas).toEqual([{ usuario_id: 2, usuario: 'Ana', cantidad_productos: 5, monto: 8000 }]);
  });

  it('anulaciones sale de trazabilidad (anular/comandas) filtrando por t.created_at', async () => {
    query.mockResolvedValue({ rows: [{ usuario_id: 1, usuario: 'Admin', comandas: 2, cantidad_productos: 4, monto: '6000' }] });
    const filas = await reporteVentas.anulaciones(R);
    const [sql, params] = ultimaConsulta();
    expect(sql).toMatch(/t\.accion = 'anular'/);
    expect(sql).toMatch(/t\.entidad = 'comandas'/);
    expect(sql).toMatch(/\(t\.created_at AT TIME ZONE 'America\/Santiago'\) >= \$1::timestamp/);
    expect(params).toEqual([R.inicio, R.fin]);
    expect(filas[0].monto).toBe(6000);
  });
  it('anulaciones usa la fecha de la última anulación de cada comanda', async () => {
    query.mockResolvedValue({ rows: [] });
    await reporteVentas.anulaciones(R);
    expect(ultimaConsulta()[0]).toMatch(/DISTINCT ON \(t\.entidad_id\)/);
  });
});

describe('reporteVentas.desglose (export)', () => {
  const FECHA_LOCAL = /to_char\(\(v\.created_at AT TIME ZONE 'America\/Santiago'\), 'YYYY-MM-DD'\) AS fecha/;
  const consultaCon = (patron) => query.mock.calls.find(([sql]) => patron.test(sql));

  beforeEach(() => query.mockReset());

  it('hace cinco consultas con [inicio, fin], todas por fecha local de Chile', async () => {
    query.mockResolvedValue({ rows: [] });
    const d = await reporteVentas.desglose(R);
    expect(Object.keys(d)).toEqual(['evolucion', 'medios_pago', 'zonas', 'garzones', 'anulaciones']);
    expect(query).toHaveBeenCalledTimes(5);
    query.mock.calls.forEach(([sql, params]) => {
      expect(sql).toMatch(/AT TIME ZONE 'America\/Santiago'\) >= \$1::timestamp/);
      expect(sql).toMatch(/'YYYY-MM-DD'\) AS fecha/);
      expect(params).toEqual([R.inicio, R.fin]);
    });
  });

  it('evolucion por fecha y hora locales, con venta neta y solo ventas pagadas', async () => {
    query.mockImplementation(async (sql) => ({
      rows: /AS hora/.test(sql) ? [{ fecha: '2026-10-20', hora: 13, monto: '5000', cantidad: 2 }] : [],
    }));
    const d = await reporteVentas.desglose(R);
    const [sql] = consultaCon(/AS hora/);
    expect(sql).toMatch(FECHA_LOCAL);
    expect(sql).toMatch(/EXTRACT\(HOUR FROM \(v\.created_at AT TIME ZONE 'America\/Santiago'\)\)::int AS hora/);
    expect(sql).toMatch(/v\.subtotal - v\.descuento_total/);
    expect(sql).toMatch(/FROM ventas v/);
    expect(d.evolucion).toEqual([{ fecha: '2026-10-20', hora: 13, monto: 5000, cantidad: 2 }]);
  });

  it('medios de pago, zonas y garzones por día local con las reglas del panel', async () => {
    query.mockImplementation(async (sql) => {
      if (/p\.tipo_pago/.test(sql)) return { rows: [{ fecha: '2026-10-20', tipo_pago: 'efectivo', monto: '9000', cantidad: 2 }] };
      if (/AS zona/.test(sql)) return { rows: [{ fecha: '2026-10-20', zona: 'Sin zona', monto: '9000', cantidad: 2 }] };
      if (/c\.usuario_id/.test(sql)) return { rows: [{ fecha: '2026-10-20', usuario: 'Ana', cantidad_productos: 5, monto: '9000' }] };
      return { rows: [] };
    });
    const d = await reporteVentas.desglose(R);
    expect(consultaCon(/p\.tipo_pago/)[0]).toMatch(/COUNT\(DISTINCT p\.venta_id\)/);
    // Un pago con monto 0 (solo propina) no cuenta como uso del medio de pago.
    expect(consultaCon(/p\.tipo_pago/)[0]).toMatch(/AND p\.monto > 0/);
    expect(consultaCon(/AS zona/)[0]).toMatch(/COALESCE\(z\.nombre, 'Sin zona'\)/);
    const [sqlG] = consultaCon(/c\.usuario_id/);
    expect(sqlG).toMatch(FECHA_LOCAL);
    expect(sqlG).toMatch(/LATERAL/);
    expect(sqlG).toMatch(/v\.subtotal - v\.descuento_total/);
    expect(d.medios_pago).toEqual([{ fecha: '2026-10-20', tipo_pago: 'efectivo', monto: 9000, cantidad: 2 }]);
    expect(d.zonas[0].monto).toBe(9000);
    expect(d.garzones).toEqual([{ fecha: '2026-10-20', usuario: 'Ana', cantidad_productos: 5, monto: 9000 }]);
  });

  it('anulaciones: una fila por comanda, fechada por la anulación en trazabilidad', async () => {
    query.mockImplementation(async (sql) => ({
      rows: /trazabilidad/.test(sql)
        ? [{ fecha: '2026-10-21', usuario: 'Admin', comanda_id: 7, cantidad_productos: 2, monto: '3000' }]
        : [],
    }));
    const d = await reporteVentas.desglose(R);
    const [sql] = consultaCon(/trazabilidad/);
    expect(sql).toMatch(/t\.accion = 'anular'/);
    expect(sql).toMatch(/to_char\(\(a\.anulada_at AT TIME ZONE 'America\/Santiago'\), 'YYYY-MM-DD'\) AS fecha/);
    expect(sql).toMatch(/a\.comanda_id/);
    expect(sql).not.toMatch(/JOIN ventas/);
    expect(d.anulaciones).toEqual([{ fecha: '2026-10-21', usuario: 'Admin', comanda_id: 7, cantidad_productos: 2, monto: 3000 }]);
  });
});

