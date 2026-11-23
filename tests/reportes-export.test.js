'use strict';

const request = require('supertest');
const ExcelJS = require('exceljs');

jest.mock('../src/models/reporteVentas.model');
const reporteVentas = require('../src/models/reporteVentas.model');
jest.mock('../src/models/reporteProductos.model');
const reporteProductos = require('../src/models/reporteProductos.model');
jest.mock('../src/models/reporteOperacion.model');
const reporteOperacion = require('../src/models/reporteOperacion.model');
jest.mock('../src/models/reporte.model');
const reporteModel = require('../src/models/reporte.model');
jest.mock('../src/models/categoria.model');
const categoriaModel = require('../src/models/categoria.model');
jest.mock('../src/services/caja.service');
const cajaService = require('../src/services/caja.service');

const app = require('../src/app');
const { exportar } = require('../src/services/reporteExport.service');
const { tokenPara } = require('./helpers');

const ADMIN = () => `Bearer ${tokenPara('administrador')}`;
const GARZON = () => `Bearer ${tokenPara('garzon')}`;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const RANGO = 'desde=2026-10-20&hasta=2026-10-26';
const AHORA = '2026-10-26 13:05:00';

const TOTALES_VACIOS = { brutas: 0, descuentos: 0, netas: 0, cantidad: 0, productos: 0 };

// Todos los modelos responden un período sin datos.
function modelosVacios() {
  ['evolucion', 'porDiaSemana', 'porHora', 'mediosPago', 'porZona', 'garzones', 'anulaciones']
    .forEach((fn) => reporteVentas[fn].mockResolvedValue([]));
  reporteVentas.totales.mockResolvedValue(TOTALES_VACIOS);
  reporteVentas.desglose.mockResolvedValue({ evolucion: [], medios_pago: [], zonas: [], garzones: [], anulaciones: [] });

  ['productos', 'evolucionProductos', 'porCategoria', 'detallePorFecha']
    .forEach((fn) => reporteProductos[fn].mockResolvedValue([]));
  reporteProductos.cantidadTotal.mockResolvedValue(0);
  reporteProductos.cmv.mockResolvedValue({ cmv: 0, netas_con_costo: 0, netas_total: 0 });
  reporteProductos.hayCostos.mockResolvedValue(false);

  ['preparacion', 'preparacionPorDia', 'propinasGarzon', 'porTipoCliente', 'insumos', 'sesionesCerradas']
    .forEach((fn) => reporteOperacion[fn].mockResolvedValue([]));

  reporteModel.ventas.mockResolvedValue({ data: [], total: 0 });
  reporteModel.stockActual.mockResolvedValue({ data: [], total: 0 });
  reporteModel.movimientos.mockResolvedValue({ data: [], total: 0 });
}

beforeEach(modelosVacios);

// Lee la respuesta binaria completa (supertest no bufferiza tipos desconocidos).
const binario = (res, cb) => {
  const partes = [];
  res.on('data', (c) => partes.push(c));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};

const descargar = (url, auth = ADMIN()) =>
  request(app).get(url).set('Authorization', auth).buffer(true).parse(binario);

async function leer(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

const nombresHojas = (wb) => wb.worksheets.map((h) => h.name);

// Filas de la tabla (desde la fila 6) hasta la fila de totales, como arreglos.
function filasTabla(ws) {
  const filas = [];
  for (let i = 6; i <= ws.rowCount; i += 1) filas.push(ws.getRow(i).values.slice(1));
  return filas;
}

const valorResumen = (ws, etiqueta) => {
  for (let i = 6; i <= ws.rowCount; i += 1) {
    if (ws.getCell(i, 1).value === etiqueta) return { valor: ws.getCell(i, 2).value, variacion: ws.getCell(i, 3).value };
  }
  return undefined;
};

const textos = (ws) => {
  const t = [];
  ws.eachRow((fila) => fila.eachCell((c) => { if (typeof c.value === 'string') t.push(c.value); }));
  return t;
};

describe('GET /api/reportes/export/:pestana', () => {
  it('ventas: 200, xlsx descargable con nombre y las hojas del spec', async () => {
    const res = await descargar(`/api/reportes/export/ventas?${RANGO}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX);
    expect(res.headers['content-disposition'])
      .toBe('attachment; filename="Reporte-Ventas_2026-10-20_2026-10-26.xlsx"');
    expect(res.headers['access-control-expose-headers']).toMatch(/Content-Disposition/);
    const wb = await leer(res.body);
    expect(nombresHojas(wb)).toEqual(['Resumen', 'Evolución', 'Medios de pago', 'Ventas por zona', 'Ranking de garzones', 'Anulaciones']);
  });

  it('productos: hojas Resumen, Detalle y Ranking del período', async () => {
    const res = await descargar(`/api/reportes/export/productos?${RANGO}`);
    expect(res.status).toBe(200);
    expect(nombresHojas(await leer(res.body))).toEqual(['Resumen', 'Detalle', 'Ranking del período']);
  });

  it('operación: Resumen y una hoja por gráfico', async () => {
    const res = await descargar(`/api/reportes/export/operacion?${RANGO}`);
    expect(res.status).toBe(200);
    expect(nombresHojas(await leer(res.body))).toEqual([
      'Resumen', 'Preparación por área', 'Preparación por día', 'Propinas por garzón',
      'Ventas por tipo de cliente', 'Consumo de insumos', 'Diferencias de arqueo',
    ]);
  });

  it('detalle?listado=stock trae una sola hoja, sin paginar y con nombre por la fecha de hoy', async () => {
    const res = await descargar('/api/reportes/export/detalle?listado=stock&area=barra');
    expect(res.status).toBe(200);
    expect(nombresHojas(await leer(res.body))).toEqual(['Stock']);
    expect(reporteModel.stockActual).toHaveBeenCalledWith(expect.objectContaining({ area: 'barra', page: 1, pageSize: 100000 }));
    expect(res.headers['content-disposition']).toMatch(/filename="Reporte-Detalle-Stock_\d{4}-\d{2}-\d{2}\.xlsx"/);
  });

  it('detalle?listado=ventas respeta los filtros del listado', async () => {
    const res = await descargar('/api/reportes/export/detalle?listado=ventas&desde=2026-10-01&hasta=2026-10-26&usuario_id=3');
    expect(res.status).toBe(200);
    expect(nombresHojas(await leer(res.body))).toEqual(['Ventas']);
    expect(reporteModel.ventas).toHaveBeenCalledWith(expect.objectContaining({
      desde: '2026-10-01', usuarioId: 3, page: 1, pageSize: 100000,
    }));
    expect(res.headers['content-disposition']).toBe('attachment; filename="Reporte-Detalle-Ventas_2026-10-01_2026-10-26.xlsx"');
  });

  it('pestaña desconocida: 400', async () => {
    const res = await request(app).get(`/api/reportes/export/xyz?${RANGO}`).set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('detalle con listado desconocido: 400', async () => {
    const res = await request(app).get('/api/reportes/export/detalle?listado=xyz').set('Authorization', ADMIN());
    expect(res.status).toBe(400);
  });

  it('403 para garzón', async () => {
    const res = await request(app).get(`/api/reportes/export/ventas?${RANGO}`).set('Authorization', GARZON());
    expect(res.status).toBe(403);
    expect(reporteVentas.desglose).not.toHaveBeenCalled();
  });

  it('con listas vacías responde 200 y cada hoja trae encabezados y totales en 0', async () => {
    const res = await descargar(`/api/reportes/export/ventas?${RANGO}`);
    expect(res.status).toBe(200);
    const ws = (await leer(res.body)).getWorksheet('Evolución');
    expect(ws.getRow(5).values.slice(1)).toEqual(['Fecha', 'Día de la semana', 'Hora', 'Ventas', 'Cantidad']);
    expect(ws.getCell('A6').value).toBe('Total');
    expect(ws.getCell('D6').value).toBe(0);
    expect(ws.getCell('E6').value).toBe(0);
  });
});

describe('exportar (servicio)', () => {
  it('ventas: Resumen con indicadores, variación y período comparado', async () => {
    reporteVentas.totales
      .mockResolvedValueOnce({ brutas: 12000, descuentos: 2000, netas: 10000, cantidad: 4, productos: 9 })
      .mockResolvedValueOnce({ brutas: 9000, descuentos: 1000, netas: 8000, cantidad: 4, productos: 8 });
    const { nombre, buffer } = await exportar('ventas', { desde: '2026-10-20', hasta: '2026-10-26' }, AHORA);
    expect(nombre).toBe('Reporte-Ventas_2026-10-20_2026-10-26.xlsx');
    const ws = (await leer(buffer)).getWorksheet('Resumen');
    expect(ws.getCell('A3').value).toBe('Período: 20/10/2026 – 26/10/2026 · Generado 26/10/2026 13:05');
    expect(valorResumen(ws, 'Ventas brutas')).toEqual({ valor: 12000, variacion: (12000 - 9000) / 9000 });
    expect(valorResumen(ws, 'Ventas netas')).toEqual({ valor: 10000, variacion: 0.25 });
    expect(valorResumen(ws, 'Descuentos')).toEqual({ valor: 2000, variacion: 1 });
    expect(valorResumen(ws, 'Cantidad de ventas')).toEqual({ valor: 4, variacion: 0 });
    expect(valorResumen(ws, 'Promedio por venta')).toEqual({ valor: 2500, variacion: 0.25 });
    expect(textos(ws)).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Período comparado: 13\/10\/2026 – 19\/10\/2026/),
      'La propina no se cuenta como venta.',
    ]));
  });

  it('ventas: hojas desglosadas por fecha con totales SUM de montos y cantidades', async () => {
    reporteVentas.desglose.mockResolvedValue({
      evolucion: [
        { fecha: '2026-10-20', hora: 13, monto: 10000, cantidad: 2 },
        { fecha: '2026-10-21', hora: 20, monto: 5000, cantidad: 1 },
      ],
      medios_pago: [{ fecha: '2026-10-20', tipo_pago: 'efectivo', monto: 10000, cantidad: 2 }],
      zonas: [{ fecha: '2026-10-20', zona: 'Terraza', monto: 10000, cantidad: 2 }],
      garzones: [{ fecha: '2026-10-20', usuario: 'Ana', cantidad_productos: 5, monto: 10000 }],
      anulaciones: [{ fecha: '2026-10-21', usuario: 'Admin', comanda_id: 77, cantidad_productos: 2, monto: 3000 }],
    });
    const wb = await leer((await exportar('ventas', { desde: '2026-10-20', hasta: '2026-10-26' }, AHORA)).buffer);

    const evo = wb.getWorksheet('Evolución');
    expect(evo.getCell('A6').value.toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(evo.getCell('C6').value).toBe(13);
    expect(evo.getCell('D6').value).toBe(10000);
    expect(evo.getCell('D8').value).toMatchObject({ formula: 'SUM(D6:D7)' });
    expect(evo.getCell('E8').value).toMatchObject({ formula: 'SUM(E6:E7)' });

    expect(wb.getWorksheet('Medios de pago').getRow(5).values.slice(1)).toEqual(['Fecha', 'Medio de pago', 'Monto', 'Cantidad']);
    expect(wb.getWorksheet('Medios de pago').getCell('B6').value).toBe('Efectivo');
    expect(wb.getWorksheet('Ventas por zona').getRow(5).values.slice(1)).toEqual(['Fecha', 'Zona', 'Monto', 'Cantidad']);
    expect(wb.getWorksheet('Ranking de garzones').getRow(5).values.slice(1)).toEqual(['Fecha', 'Usuario', 'Cant. productos', 'Ventas']);

    const anul = wb.getWorksheet('Anulaciones');
    expect(anul.getRow(5).values.slice(1)).toEqual(['Fecha', 'Usuario', 'Comanda', 'Cant. productos', 'Monto']);
    expect(anul.getCell('C6').value).toBe(77);
    expect(anul.getCell('C7').value).toBeNull(); // el n° de comanda no se suma
    expect(anul.getCell('E7').value).toMatchObject({ formula: 'SUM(E6:E6)' });
  });

  it('productos: CMV sin costos queda vacío con nota, y se informa la categoría filtrada', async () => {
    categoriaModel.buscarPorId.mockResolvedValue({ id: 2, nombre: 'Bebidas' });
    reporteProductos.cantidadTotal.mockResolvedValueOnce(30).mockResolvedValueOnce(20);
    reporteProductos.productos.mockResolvedValue([
      { producto_id: 1, nombre: 'Bebida', categoria: 'Bebidas', cantidad: 20, monto: 40000 },
      { producto_id: 2, nombre: 'Jugo', categoria: 'Bebidas', cantidad: 10, monto: 10000 },
    ]);
    reporteProductos.detallePorFecha.mockResolvedValue([
      { fecha: '2026-10-20', categoria: 'Bebidas', producto: 'Bebida', cantidad: 20, monto: 40000, costo: null },
    ]);
    const { nombre, buffer } = await exportar('productos', { desde: '2026-10-20', hasta: '2026-10-26', categoriaId: 2 }, AHORA);
    expect(nombre).toBe('Reporte-Productos_2026-10-20_2026-10-26.xlsx');
    expect(reporteProductos.detallePorFecha).toHaveBeenCalledWith({ inicio: '2026-10-20 00:00:00', fin: AHORA }, 2);
    const wb = await leer(buffer);

    const res = wb.getWorksheet('Resumen');
    expect(valorResumen(res, 'Productos vendidos')).toEqual({ valor: 30, variacion: 0.5 });
    expect(valorResumen(res, '% de ingresos del Top 3')).toEqual({ valor: 1, variacion: '—' });
    expect(valorResumen(res, 'CMV').valor).toBeNull();
    expect(textos(res)).toEqual(expect.arrayContaining(['Categoría: Bebidas', 'Sin costos cargados en inventario.']));

    const det = wb.getWorksheet('Detalle');
    expect(det.getRow(5).values.slice(1)).toEqual(['Fecha', 'Categoría', 'Producto', 'Cantidad', 'Monto', 'Costo']);
    expect(det.getCell('F6').value).toBeNull();

    const rank = wb.getWorksheet('Ranking del período');
    expect(rank.getRow(5).values.slice(1)).toEqual(['Categoría', 'Producto', 'Cantidad', 'Ingresos', '% del total']);
    expect(filasTabla(rank)[0]).toEqual(['Bebidas', 'Bebida', 20, 40000, 0.8]);
    expect(rank.getCell('E8').value).toBeNull(); // los porcentajes no se suman
  });

  it('productos: con costos informa CMV y su cobertura', async () => {
    reporteProductos.hayCostos.mockResolvedValue(true);
    reporteProductos.cmv.mockResolvedValue({ cmv: 4000, netas_con_costo: 8000, netas_total: 10000 });
    const wb = await leer((await exportar('productos', { desde: '2026-10-20', hasta: '2026-10-26' }, AHORA)).buffer);
    const res = wb.getWorksheet('Resumen');
    expect(valorResumen(res, 'CMV').valor).toBe(4000);
    expect(valorResumen(res, 'Cobertura del CMV').valor).toBe(0.8);
    expect(textos(res)).not.toContain('Sin costos cargados en inventario.');
    expect(categoriaModel.buscarPorId).not.toHaveBeenCalled();
  });

  it('operación: resumen y hojas con los datos del panel', async () => {
    reporteOperacion.preparacion.mockResolvedValue([
      { area: 'cocina', promedio_min: 12.5, p90_min: 20.1, items: 40 },
      { area: 'barra', promedio_min: 3.2, p90_min: 5, items: 10 },
    ]);
    reporteOperacion.preparacionPorDia.mockResolvedValue([{ etiqueta: '2026-10-20', area: 'cocina', promedio_min: 12.5 }]);
    reporteOperacion.propinasGarzon.mockResolvedValue([
      { usuario_id: 2, usuario: 'Ana', propinas: 5000, ventas: 3 },
      { usuario_id: 3, usuario: 'Luis', propinas: 2000, ventas: 1 },
    ]);
    reporteOperacion.sesionesCerradas.mockResolvedValue([{ id: 9, cierre_at: new Date('2026-10-21T02:30:00Z') }]);
    cajaService.arqueo.mockResolvedValue({
      diferencia: { por_tipo: { efectivo: -500, tarjeta: 0, transferencia: 0 }, total: -500 },
    });
    const wb = await leer((await exportar('operacion', { desde: '2026-10-20', hasta: '2026-10-26' }, AHORA)).buffer);

    const res = wb.getWorksheet('Resumen');
    expect(valorResumen(res, 'Preparación promedio Cocina (min)').valor).toBe(12.5);
    expect(valorResumen(res, 'Preparación promedio Barra (min)').valor).toBe(3.2);
    expect(valorResumen(res, 'Total de propinas').valor).toBe(7000);
    expect(valorResumen(res, 'Arqueos del período').valor).toBe(1);

    const arq = wb.getWorksheet('Diferencias de arqueo');
    expect(arq.getRow(5).values.slice(1)).toEqual(['Sesión', 'Cierre', 'Efectivo', 'Tarjeta', 'Transferencia', 'Total']);
    // 02:30 UTC del 21 es el 20 a las 23:30 en Chile (horario de verano, UTC-3).
    expect(arq.getCell('B6').value.toISOString()).toBe('2026-10-20T23:30:00.000Z');
    expect(arq.getCell('F7').value).toMatchObject({ formula: 'SUM(F6:F6)' });

    const prop = wb.getWorksheet('Propinas por garzón');
    expect(prop.getCell('B8').value).toMatchObject({ formula: 'SUM(B6:B7)' });
  });

  it('detalle de movimientos: fecha y hora local, sin paginar', async () => {
    reporteModel.movimientos.mockResolvedValue({
      data: [{ id: 1, usuario: null, accion: 'anular', entidad: 'comandas', entidad_id: 7, detalle: 'Comanda 7', created_at: new Date('2026-10-21T02:30:00Z') }],
      total: 1,
    });
    const { nombre, buffer } = await exportar('detalle', { listado: 'movimientos', desde: '2026-10-20', hasta: '2026-10-26T23:59:59.999' }, AHORA);
    expect(nombre).toBe('Reporte-Detalle-Movimientos_2026-10-20_2026-10-26.xlsx');
    expect(reporteModel.movimientos).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 100000 }));
    const ws = (await leer(buffer)).getWorksheet('Movimientos');
    expect(ws.getRow(5).values.slice(1)).toEqual(['Fecha', 'Usuario', 'Acción', 'Entidad', 'Detalle']);
    expect(ws.getCell('A6').value.toISOString()).toBe('2026-10-20T23:30:00.000Z');
    expect(ws.getCell('A6').numFmt).toBe('dd/mm/yyyy hh:mm');
    expect(ws.getCell('B6').value).toBe('—');
  });

  it('detalle de stock: Sí/No en bajo mínimo y área legible', async () => {
    reporteModel.stockActual.mockResolvedValue({
      data: [{ id: 1, nombre: 'Coca-Cola', categoria: null, stock: 2, stock_minimo: 5, area: 'barra', bajo_minimo: true }],
      total: 1,
    });
    const { nombre, buffer } = await exportar('detalle', { listado: 'stock' }, AHORA);
    expect(nombre).toBe('Reporte-Detalle-Stock_2026-10-26.xlsx');
    const ws = (await leer(buffer)).getWorksheet('Stock');
    expect(ws.getRow(5).values.slice(1)).toEqual(['Producto', 'Categoría', 'Área', 'Stock', 'Mínimo', 'Bajo mínimo']);
    expect(ws.getRow(6).values.slice(1)).toEqual(['Coca-Cola', '—', 'Barra', 2, 5, 'Sí']);
  });
});
