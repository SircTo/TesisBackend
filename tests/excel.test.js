const ExcelJS = require('exceljs');
const {
  crearLibro, agregarHoja, agregarResumen, aBuffer, nombreArchivo,
} = require('../src/utils/excel');

async function releer(libro) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await aBuffer(libro));
  return wb;
}

const columnas = [
  { header: 'Fecha', key: 'fecha', tipo: 'fecha' },
  { header: 'Día', key: 'fecha', tipo: 'dia_semana' },
  { header: 'Hora', key: 'hora', tipo: 'hora' },
  { header: 'Monto', key: 'monto', tipo: 'monto' },
  { header: 'Cantidad', key: 'cantidad', tipo: 'entero' },
];
const filas = [
  { fecha: '2026-10-20', hora: 13, monto: 10000, cantidad: 2 },
  { fecha: '2026-10-21', hora: 14, monto: 20000, cantidad: 3 },
  { fecha: '2026-10-22', hora: 21, monto: 5000, cantidad: 1 },
];

function nuevo() {
  return crearLibro({ periodoTexto: 'Período: 20/10/2026 – 26/10/2026', generado: '26/10/2026 10:30' });
}

describe('utils/excel', () => {
  test('encabezado de hoja y tabla', async () => {
    const libro = nuevo();
    agregarHoja(libro, { nombre: 'Evolución', titulo: 'Evolución de ventas', columnas, filas, totales: ['monto', 'cantidad'] });
    const ws = (await releer(libro)).getWorksheet('Evolución');
    expect(ws.getCell('A1').value).toBe('Sociedad Juan Martínez de Rozas');
    expect(ws.getCell('A2').value).toBe('Evolución de ventas');
    expect(ws.getCell('A2').font.bold).toBe(true);
    expect(ws.getCell('A3').value).toContain('26/10/2026 10:30');
    const h = ws.getCell('A5');
    expect(h.fill.fgColor.argb).toBe('FF1D3557');
    expect(h.font.color.argb).toBe('FFFFFFFF');
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 5 });
    expect(ws.autoFilter).toBe('A5:E8');
  });

  test('formatos de columna y fechas reales', async () => {
    const libro = nuevo();
    agregarHoja(libro, { nombre: 'E', titulo: 'E', columnas, filas });
    const ws = (await releer(libro)).getWorksheet('E');
    expect(ws.getCell('D6').numFmt).toBe('"$"#,##0');
    expect(ws.getCell('A6').numFmt).toBe('dd/mm/yyyy');
    expect(ws.getCell('B6').numFmt).toBe('dddd');
    expect(ws.getCell('A6').value.toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(ws.getCell('C6').value).toBe(13);
  });

  test('fila de totales con SUM', async () => {
    const libro = nuevo();
    agregarHoja(libro, { nombre: 'E', titulo: 'E', columnas, filas, totales: ['monto'] });
    const ws = (await releer(libro)).getWorksheet('E');
    expect(ws.getCell('A9').value).toBe('Total');
    expect(ws.getCell('A9').font.bold).toBe(true);
    expect(ws.getCell('D9').value.formula).toBe('SUM(D6:D8)');
    expect(ws.getCell('E9').value).toBeNull();
  });

  test('sin filas deja total en 0 sin lanzar', async () => {
    const libro = nuevo();
    agregarHoja(libro, { nombre: 'E', titulo: 'E', columnas, filas: [], totales: ['monto'] });
    const ws = (await releer(libro)).getWorksheet('E');
    expect(ws.getCell('A6').value).toBe('Total');
    expect(ws.getCell('D6').value).toBe(0);
  });

  test('nombres de hoja inválidos, vacíos y duplicados', () => {
    const libro = nuevo();
    const a = agregarHoja(libro, { nombre: 'Bebidas/Jugos', titulo: 't', columnas, filas: [] });
    expect(a.name).toBe('Bebidas-Jugos');
    const larga = 'Categoría muy larga '.repeat(2) + 'A';
    const b = agregarHoja(libro, { nombre: larga, titulo: 't', columnas, filas: [] });
    const c = agregarHoja(libro, { nombre: larga.slice(0, 35) + 'B', titulo: 't', columnas, filas: [] });
    expect(b.name).toHaveLength(31);
    expect(c.name).not.toBe(b.name);
    expect(c.name.length).toBeLessThanOrEqual(31);
    expect(agregarHoja(libro, { nombre: '', titulo: 't', columnas, filas: [] }).name).toBe('Hoja');
    expect(agregarHoja(libro, { nombre: '[*]', titulo: 't', columnas, filas: [] }).name).toBe('---');
  });

  test('encabezados legibles, día alineado a la izquierda y hora con formato', async () => {
    const libro = nuevo();
    agregarHoja(libro, { nombre: 'E', titulo: 'E', columnas, filas });
    const ws = (await releer(libro)).getWorksheet('E');
    expect(ws.getCell('C6').numFmt).toBe('0":00"');
    expect(ws.getCell('B6').alignment.horizontal).toBe('left');
    columnas.forEach((c, i) => expect(ws.getColumn(i + 1).width).toBeGreaterThanOrEqual(c.header.length + 7));
    expect(ws.getCell('D5').alignment).toMatchObject({ horizontal: 'right', indent: 2 });
    expect(ws.getCell('A5').alignment.indent || 0).toBe(0);
  });

  test('nombre de hoja truncado a 31', () => {
    const libro = nuevo();
    const ws = agregarHoja(libro, { nombre: 'x'.repeat(50), titulo: 't', columnas, filas: [] });
    expect(ws.name).toHaveLength(31);
  });

  test('Resumen primero y variación con color', async () => {
    const libro = nuevo();
    agregarHoja(libro, { nombre: 'E', titulo: 'E', columnas, filas });
    agregarResumen(libro, {
      indicadores: [
        { etiqueta: 'Ventas netas', valor: 100000, tipo: 'monto', variacion: -0.123 },
        { etiqueta: 'Comandas', valor: 40, tipo: 'entero', variacion: 0.05 },
        { etiqueta: 'Ticket', valor: 2500, tipo: 'monto', variacion: null },
      ],
      notas: ['Comparado con el período anterior'],
    });
    const wb = await releer(libro);
    expect(wb.worksheets[0].name).toBe('Resumen');
    const ws = wb.worksheets[0];
    expect(ws.getCell('A6').value).toBe('Ventas netas');
    expect(ws.getCell('B6').numFmt).toBe('"$"#,##0');
    expect(ws.getCell('C6').value).toBeCloseTo(-0.123);
    expect(ws.getCell('C6').numFmt).toBe('0.0%');
    expect(ws.getCell('C6').font.color.argb).toBe('FFE10717');
    expect(ws.getCell('C7').font.color.argb).toBe('FF15803D');
    expect(ws.getCell('C8').value).toBe('—');
  });

  test('nombreArchivo', () => {
    expect(nombreArchivo('ventas', '2026-10-20', '2026-10-26')).toBe('Reporte-Ventas_2026-10-20_2026-10-26.xlsx');
    expect(nombreArchivo('productos', '2026-10-20', '2026-10-26')).toBe('Reporte-Productos_2026-10-20_2026-10-26.xlsx');
    expect(nombreArchivo('operacion', '2026-10-20', '2026-10-26')).toBe('Reporte-Operacion_2026-10-20_2026-10-26.xlsx');
    expect(nombreArchivo('detalle', '2026-10-20', '2026-10-26', 'movimientos')).toBe('Reporte-Detalle-Movimientos_2026-10-20_2026-10-26.xlsx');
    expect(nombreArchivo('detalle', undefined, '2026-11-22', 'stock')).toBe('Reporte-Detalle-Stock_2026-11-22.xlsx');
  });
  test('fecha_hora: timestamp local como fecha real con hora', async () => {
    const libro = nuevo();
    agregarHoja(libro, {
      nombre: 'M', titulo: 'M',
      columnas: [{ header: 'Fecha', key: 'f', tipo: 'fecha_hora' }],
      filas: [{ f: '2026-10-20 23:30:00' }, { f: null }],
    });
    const ws = (await releer(libro)).getWorksheet('M');
    expect(ws.getCell('A6').value.toISOString()).toBe('2026-10-20T23:30:00.000Z');
    expect(ws.getCell('A6').numFmt).toBe('dd/mm/yyyy hh:mm');
    expect(ws.getCell('A7').value).toBeNull();
  });
});

