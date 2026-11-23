'use strict';

// Exportación a Excel de cada pestaña del panel de reportes. El "Resumen" sale de
// los indicadores del panel; el resto de las hojas son datos crudos desglosados
// por fecha (Ventas, Productos), una hoja por gráfico (Operación) o el listado
// abierto completo, sin paginar (Detalle).
const reporteVentas = require('../models/reporteVentas.model');
const reporteProductos = require('../models/reporteProductos.model');
const reporteModel = require('../models/reporte.model');
const categoriaModel = require('../models/categoria.model');
const { panelVentas, panelProductos, panelOperacion } = require('./reportePanel.service');
const { resolverPeriodo, ahoraChile, horaChile } = require('../utils/periodo');
const excel = require('../utils/excel');

const TODO = { page: 1, pageSize: 100000 };

// 'YYYY-MM-DD[ HH:MI...]' → 'dd/mm/aaaa'
const fechaCorta = (iso) => iso.slice(0, 10).split('-').reverse().join('/');
const rango = (desde, hasta) => `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
// 'YYYY-MM-DD HH:MI:SS' → 'dd/mm/aaaa hh:mm'
const generado = (ahora) => `${fechaCorta(ahora)} ${ahora.slice(11, 16)}`;
const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const sinDato = (v) => v ?? '—';
const local = (instante) => (instante ? horaChile(instante) : null);

// Columnas: [encabezado, key, tipo]. Los ids (comanda, sesión, mesa) van sin formato numérico.
const cols = (...defs) => defs.map(([header, key, tipo = 'texto']) => ({ header, key, tipo }));
// Totales: columnas de montos y conteos (nunca porcentajes, promedios, fechas ni ids).
const hoja = (libro, nombre, titulo, columnas, filas, totales = []) =>
  excel.agregarHoja(libro, { nombre, titulo, columnas, filas, totales });

const FECHA = ['Fecha', 'fecha', 'fecha'];

// ---------- Ventas ----------

function periodoComparado(periodo) {
  const { desde, hasta } = periodo.anterior;
  const tramo = periodo.incluyeHoy ? `, hasta las ${periodo.actual.fin.slice(11, 16)} del último día` : '';
  return `Período comparado: ${rango(desde, hasta)}${tramo}.`;
}

async function libroVentas(libro, filtros, ahora) {
  const periodo = resolverPeriodo({ desde: filtros.desde, hasta: filtros.hasta, ahora });
  const [panel, d] = await Promise.all([panelVentas(filtros, ahora), reporteVentas.desglose(periodo.actual)]);
  const k = panel.indicadores;
  const ind = (etiqueta, x, tipo = 'monto') => ({ etiqueta, valor: x.actual, variacion: x.variacion, tipo });

  excel.agregarResumen(libro, {
    indicadores: [
      ind('Ventas brutas', k.ventas_brutas),
      ind('Ventas netas', k.ventas_netas),
      ind('Descuentos', k.descuentos),
      ind('Cantidad de ventas', k.cantidad_ventas, 'entero'),
      ind('Promedio por venta', k.promedio_venta),
    ],
    notas: [periodoComparado(panel.periodo), 'La propina no se cuenta como venta.'],
  });

  hoja(libro, 'Evolución', 'Evolución de ventas',
    cols(FECHA, ['Día de la semana', 'fecha', 'dia_semana'], ['Hora', 'hora', 'hora'], ['Ventas', 'monto', 'monto'], ['Cantidad', 'cantidad', 'entero']),
    d.evolucion, ['monto', 'cantidad']);
  hoja(libro, 'Medios de pago', 'Medios de pago',
    cols(FECHA, ['Medio de pago', 'medio'], ['Monto', 'monto', 'monto'], ['Cantidad', 'cantidad', 'entero']),
    d.medios_pago.map((f) => ({ ...f, medio: capital(f.tipo_pago) })), ['monto', 'cantidad']);
  hoja(libro, 'Ventas por zona', 'Ventas por zona',
    cols(FECHA, ['Zona', 'zona'], ['Monto', 'monto', 'monto'], ['Cantidad', 'cantidad', 'entero']),
    d.zonas, ['monto', 'cantidad']);
  hoja(libro, 'Ranking de garzones', 'Ranking de garzones',
    cols(FECHA, ['Usuario', 'usuario'], ['Cant. productos', 'cantidad_productos', 'entero'], ['Ventas', 'monto', 'monto']),
    d.garzones, ['cantidad_productos', 'monto']);
  hoja(libro, 'Anulaciones', 'Anulaciones',
    cols(FECHA, ['Usuario', 'usuario'], ['Comanda', 'comanda_id'], ['Cant. productos', 'cantidad_productos', 'entero'], ['Monto', 'monto', 'monto']),
    d.anulaciones, ['cantidad_productos', 'monto']);
}

// ---------- Productos ----------

async function libroProductos(libro, filtros, ahora) {
  const periodo = resolverPeriodo({ desde: filtros.desde, hasta: filtros.hasta, ahora });
  const { categoriaId } = filtros;
  const [panel, detalle, categoria] = await Promise.all([
    panelProductos(filtros, ahora),
    reporteProductos.detallePorFecha(periodo.actual, categoriaId),
    categoriaId ? categoriaModel.buscarPorId(categoriaId) : null,
  ]);
  const { productos_vendidos: vendidos, top3_porcentaje: top3, cmv } = panel.indicadores;

  const notas = [periodoComparado(panel.periodo)];
  if (categoriaId) notas.push(`Categoría: ${categoria ? categoria.nombre : `#${categoriaId}`}`);
  if (!cmv.hay_costos) notas.push('Sin costos cargados en inventario.');
  notas.push('El monto por producto es neto por línea: con su descuento, sin prorratear el descuento por tipo de cliente.');

  excel.agregarResumen(libro, {
    indicadores: [
      { etiqueta: 'Productos vendidos', valor: vendidos.actual, variacion: vendidos.variacion, tipo: 'entero' },
      { etiqueta: '% de ingresos del Top 3', valor: top3, tipo: 'porcentaje' },
      { etiqueta: 'CMV', valor: cmv.monto, tipo: 'monto' },
      { etiqueta: 'CMV sobre ventas netas', valor: cmv.porcentaje_ventas, tipo: 'porcentaje' },
      { etiqueta: 'Cobertura del CMV', valor: cmv.cobertura, tipo: 'porcentaje' },
    ],
    notas,
  });

  hoja(libro, 'Detalle', 'Detalle de productos vendidos',
    cols(FECHA, ['Categoría', 'categoria'], ['Producto', 'producto'], ['Cantidad', 'cantidad', 'entero'], ['Monto', 'monto', 'monto'], ['Costo', 'costo', 'monto']),
    detalle, ['cantidad', 'monto', 'costo']);
  hoja(libro, 'Ranking del período', 'Ranking del período',
    cols(['Categoría', 'categoria'], ['Producto', 'nombre'], ['Cantidad', 'cantidad', 'entero'], ['Ingresos', 'monto', 'monto'], ['% del total', 'porcentaje', 'porcentaje']),
    panel.productos, ['cantidad', 'monto']);
}

// ---------- Operación ----------

async function libroOperacion(libro, filtros, ahora) {
  const panel = await panelOperacion(filtros, ahora);
  const { por_area: porArea, por_dia: porDia } = panel.preparacion;
  const totalPropinas = panel.propinas_garzon.reduce((a, f) => a + f.propinas, 0);

  const notas = [];
  if (!porArea.length) {
    notas.push('Sin tiempos de preparación en el período: la medición empieza cuando cocina y barra marcan listo en su pantalla.');
  }
  notas.push('La propina se asigna al garzón de la comanda.');

  excel.agregarResumen(libro, {
    indicadores: [
      ...porArea.map((a) => ({ etiqueta: `Preparación promedio ${capital(a.area)} (min)`, valor: a.promedio_min, tipo: 'decimal' })),
      { etiqueta: 'Total de propinas', valor: totalPropinas, tipo: 'monto' },
      { etiqueta: 'Arqueos del período', valor: panel.arqueos.length, tipo: 'entero' },
    ],
    notas,
  });

  hoja(libro, 'Preparación por área', 'Tiempo de preparación por área',
    cols(['Área', 'area'], ['Promedio (min)', 'promedio_min', 'decimal'], ['Percentil 90 (min)', 'p90_min', 'decimal'], ['Ítems', 'items', 'entero']),
    porArea.map((a) => ({ ...a, area: capital(a.area) })), ['items']);
  hoja(libro, 'Preparación por día', 'Tiempo de preparación por día',
    cols(FECHA, ['Área', 'area'], ['Promedio (min)', 'promedio_min', 'decimal']),
    porDia.map((f) => ({ fecha: f.etiqueta, area: capital(f.area), promedio_min: f.promedio_min })));
  hoja(libro, 'Propinas por garzón', 'Propinas por garzón',
    cols(['Usuario', 'usuario'], ['Propinas', 'propinas', 'monto'], ['Ventas', 'ventas', 'entero']),
    panel.propinas_garzon, ['propinas', 'ventas']);
  hoja(libro, 'Ventas por tipo de cliente', 'Ventas por tipo de cliente',
    cols(['Tipo de cliente', 'tipo_cliente'], ['Monto', 'monto', 'monto'], ['Cantidad', 'cantidad', 'entero']),
    panel.tipo_cliente, ['monto', 'cantidad']);
  // La cantidad mezcla unidades (kg, L, unidad): solo el costo se totaliza.
  hoja(libro, 'Consumo de insumos', 'Consumo de insumos',
    cols(['Materia prima', 'nombre'], ['Unidad', 'unidad_medida'], ['Cantidad', 'cantidad', 'decimal'], ['Costo', 'costo', 'monto']),
    panel.insumos, ['costo']);
  hoja(libro, 'Diferencias de arqueo', 'Diferencias de arqueo (contado − esperado)',
    cols(['Sesión', 'sesion'], ['Cierre', 'cierre', 'fecha_hora'], ['Efectivo', 'efectivo', 'monto'],
      ['Tarjeta', 'tarjeta', 'monto'], ['Transferencia', 'transferencia', 'monto'], ['Total', 'total', 'monto']),
    panel.arqueos.map((a) => ({ sesion: a.caja_sesion_id, cierre: local(a.cierre_at), ...a.diferencia })),
    ['efectivo', 'tarjeta', 'transferencia', 'total']);
}

// ---------- Detalle (listados) ----------

const LISTADOS = {
  ventas: {
    nombre: 'Ventas',
    titulo: 'Listado de ventas',
    cargar: (f) => reporteModel.ventas(f),
    columnas: cols(['Fecha', 'fecha', 'fecha_hora'], ['Mesa', 'mesa_numero'], ['Usuario', 'usuario'],
      ['Tipo cliente', 'tipo_cliente'], ['Total', 'total', 'monto'], ['Propina', 'propina', 'monto'], ['Pagos', 'tipos_pago']),
    fila: (v) => ({ ...v, fecha: local(v.fecha), tipo_cliente: sinDato(v.tipo_cliente), tipos_pago: sinDato(v.tipos_pago) }),
    totales: ['total', 'propina'],
  },
  stock: {
    nombre: 'Stock',
    titulo: 'Stock actual',
    cargar: (f) => reporteModel.stockActual(f),
    columnas: cols(['Producto', 'nombre'], ['Categoría', 'categoria'], ['Área', 'area'], ['Stock', 'stock', 'entero'],
      ['Mínimo', 'stock_minimo', 'entero'], ['Bajo mínimo', 'bajo_minimo']),
    fila: (s) => ({ ...s, categoria: sinDato(s.categoria), area: capital(s.area), bajo_minimo: s.bajo_minimo ? 'Sí' : 'No' }),
    totales: [],
  },
  movimientos: {
    nombre: 'Movimientos',
    titulo: 'Movimientos por usuario',
    cargar: (f) => reporteModel.movimientos(f),
    columnas: cols(['Fecha', 'created_at', 'fecha_hora'], ['Usuario', 'usuario'], ['Acción', 'accion'], ['Entidad', 'entidad'], ['Detalle', 'detalle']),
    fila: (m) => ({ ...m, created_at: local(m.created_at), usuario: sinDato(m.usuario) }),
    totales: [],
  },
};

function periodoDetalle(listado, desde, hasta, hoy) {
  if (listado === 'stock') return `Stock al ${fechaCorta(hoy)}`;
  if (desde && hasta) return `Período: ${rango(desde, hasta)}`;
  if (desde) return `Desde ${fechaCorta(desde)}`;
  if (hasta) return `Hasta ${fechaCorta(hasta)}`;
  return 'Período: todo el historial';
}

async function exportarDetalle(filtros, ahora) {
  const { listado, pestana, ...resto } = filtros;
  const def = LISTADOS[listado];
  const hoy = ahora.slice(0, 10);
  const desde = resto.desde && resto.desde.slice(0, 10);
  const hasta = resto.hasta && resto.hasta.slice(0, 10);

  const libro = excel.crearLibro({ periodoTexto: periodoDetalle(listado, desde, hasta, hoy), generado: generado(ahora) });
  const { data } = await def.cargar({ ...resto, ...TODO });
  hoja(libro, def.nombre, def.titulo, def.columnas, data.map(def.fila), def.totales);
  return { nombre: excel.nombreArchivo('detalle', desde, hasta || hoy, listado), buffer: await excel.aBuffer(libro) };
}

// ---------- Entrada ----------

const LIBROS = { ventas: libroVentas, productos: libroProductos, operacion: libroOperacion };

// Devuelve { nombre, buffer } con el .xlsx de la pestaña. filtros viene de validarExport.
async function exportar(pestana, filtros, ahora = ahoraChile()) {
  if (pestana === 'detalle') return exportarDetalle(filtros, ahora);
  const libro = excel.crearLibro({ periodoTexto: `Período: ${rango(filtros.desde, filtros.hasta)}`, generado: generado(ahora) });
  await LIBROS[pestana](libro, filtros, ahora);
  return { nombre: excel.nombreArchivo(pestana, filtros.desde, filtros.hasta), buffer: await excel.aBuffer(libro) };
}

module.exports = { exportar };
