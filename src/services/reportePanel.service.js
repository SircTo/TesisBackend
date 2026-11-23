'use strict';

// Paneles de reportes (pestañas Ventas, Productos, Operación). Cada panel resuelve
// el período (actual, anterior equivalente y granularidad) y arma la respuesta
// a partir del modelo de su pestaña.
const reporteVentas = require('../models/reporteVentas.model');
const reporteProductos = require('../models/reporteProductos.model');
const reporteOperacion = require('../models/reporteOperacion.model');
const cajaService = require('./caja.service');
const { resolverPeriodo, ahoraChile } = require('../utils/periodo');

// Indicador con su variación contra el período anterior (null si no hay base).
function kpi(actual, anterior) {
  const variacion = anterior ? (actual - anterior) / anterior : null;
  return { actual, anterior, variacion };
}

const promedioVenta = (t) => (t.cantidad > 0 ? Math.round(t.netas / t.cantidad) : 0);

async function panelVentas(filtros, ahora = ahoraChile()) {
  const periodo = resolverPeriodo({ desde: filtros.desde, hasta: filtros.hasta, ahora });
  const r = periodo.actual;

  const [actual, anterior, evolucion, porDiaSemana, porHora, mediosPago, porZona, garzones, anulaciones] =
    await Promise.all([
      reporteVentas.totales(periodo.actual),
      reporteVentas.totales(periodo.anterior),
      reporteVentas.evolucion(r, periodo.granularidad),
      reporteVentas.porDiaSemana(r),
      reporteVentas.porHora(r),
      reporteVentas.mediosPago(r),
      reporteVentas.porZona(r),
      reporteVentas.garzones(r),
      reporteVentas.anulaciones(r),
    ]);

  return {
    periodo,
    indicadores: {
      ventas_brutas: kpi(actual.brutas, anterior.brutas),
      ventas_netas: kpi(actual.netas, anterior.netas),
      descuentos: kpi(actual.descuentos, anterior.descuentos),
      cantidad_ventas: kpi(actual.cantidad, anterior.cantidad),
      promedio_venta: kpi(promedioVenta(actual), promedioVenta(anterior)),
    },
    evolucion,
    por_dia_semana: porDiaSemana,
    por_hora: porHora,
    medios_pago: mediosPago,
    por_zona: porZona,
    garzones,
    anulaciones,
  };
}

// Fracción 0..1 de parte sobre total (null si el total es 0).
const fraccion = (parte, total) => (total ? parte / total : null);
const sumar = (xs, campo) => xs.reduce((a, x) => a + x[campo], 0);
const conPorcentaje = (filas) => {
  const total = sumar(filas, 'monto');
  return filas.map((f) => ({ ...f, porcentaje: fraccion(f.monto, total) }));
};

const TOP_SERIES = 5;

// Arma las series de la evolución por producto a partir de las filas largas del
// modelo. Sin productoIds: Top 5 por cantidad (orden de `productos`) más "Otros"
// con el resto, solo si hay más de 5. Con productoIds: exactamente esos productos.
function seriesEvolucion(filas, productos, productoIds) {
  const etiquetas = [...new Set(filas.map((f) => f.etiqueta))];
  const indice = new Map(etiquetas.map((e, i) => [e, i]));
  const vendidos = new Map(productos.map((p) => [p.producto_id, p]));
  const nombres = new Map(filas.filter((f) => f.producto_id !== null).map((f) => [f.producto_id, f.nombre]));

  const serie = (producto_id, nombre, incluye, monto) => {
    const cantidades = etiquetas.map(() => 0);
    filas.forEach((f) => {
      if (f.producto_id !== null && incluye(f.producto_id)) cantidades[indice.get(f.etiqueta)] += f.cantidad;
    });
    return { producto_id, nombre, cantidades, cantidad: cantidades.reduce((a, b) => a + b, 0), monto };
  };
  const deProducto = (id) => {
    const p = vendidos.get(id);
    return serie(id, p ? p.nombre : nombres.get(id), (x) => x === id, p ? p.monto : 0);
  };

  if (productoIds && productoIds.length) {
    const ids = productoIds.filter((id) => vendidos.has(id) || nombres.has(id));
    return { etiquetas, series: ids.map(deProducto) };
  }

  const top = productos.slice(0, TOP_SERIES);
  const resto = productos.slice(TOP_SERIES);
  const series = top.map((p) => deProducto(p.producto_id));
  if (resto.length) {
    const idsResto = new Set(resto.map((p) => p.producto_id));
    series.push(serie(null, 'Otros', (id) => idsResto.has(id), sumar(resto, 'monto')));
  }
  return { etiquetas, series };
}

// Participación en la venta neta de los 3 productos con más ingresos.
function top3Porcentaje(productos) {
  const montos = productos.map((p) => p.monto).sort((a, b) => b - a);
  return fraccion(montos.slice(0, 3).reduce((a, b) => a + b, 0), montos.reduce((a, b) => a + b, 0));
}

// CMV: sin ningún costo cargado no se calcula (la UI muestra el aviso).
function indicadorCmv(hay, c) {
  if (!hay) return { hay_costos: false, monto: null, porcentaje_ventas: null, cobertura: null };
  return {
    hay_costos: true,
    monto: c.cmv,
    porcentaje_ventas: fraccion(c.cmv, c.netas_total),
    cobertura: fraccion(c.netas_con_costo, c.netas_total),
  };
}

async function panelProductos(filtros, ahora = ahoraChile()) {
  const periodo = resolverPeriodo({ desde: filtros.desde, hasta: filtros.hasta, ahora });
  const r = periodo.actual;
  const { categoriaId, productoIds } = filtros;

  const [productos, cantidadActual, cantidadAnterior, evolucion, porCategoria, cmv, hayCostos] =
    await Promise.all([
      reporteProductos.productos(r, categoriaId),
      reporteProductos.cantidadTotal(periodo.actual, categoriaId),
      reporteProductos.cantidadTotal(periodo.anterior, categoriaId),
      reporteProductos.evolucionProductos(r, periodo.granularidad, categoriaId, productoIds),
      reporteProductos.porCategoria(r),
      reporteProductos.cmv(r, categoriaId),
      reporteProductos.hayCostos(),
    ]);

  return {
    periodo,
    indicadores: {
      productos_vendidos: kpi(cantidadActual, cantidadAnterior),
      top3_porcentaje: top3Porcentaje(productos),
      cmv: indicadorCmv(hayCostos, cmv),
    },
    productos: conPorcentaje(productos),
    evolucion_productos: seriesEvolucion(evolucion, productos, productoIds),
    por_categoria: conPorcentaje(porCategoria),
  };
}

// Diferencia de caja de cada sesión cerrada del período. Las sesiones sin conteo
// (diferencia null) no tienen qué comparar y se omiten.
async function arqueosCerrados(sesiones) {
  const arqueos = await Promise.all(sesiones.map((s) => cajaService.arqueo(s.id)));
  return sesiones.flatMap((s, i) => {
    const d = arqueos[i].diferencia;
    if (!d) return [];
    const { efectivo, tarjeta, transferencia } = d.por_tipo;
    return [{
      caja_sesion_id: s.id,
      cierre_at: s.cierre_at,
      diferencia: { efectivo, tarjeta, transferencia, total: d.total },
    }];
  });
}

async function panelOperacion(filtros, ahora = ahoraChile()) {
  const periodo = resolverPeriodo({ desde: filtros.desde, hasta: filtros.hasta, ahora });
  const r = periodo.actual;

  const [porArea, porDia, propinas, tipoCliente, insumos, sesiones] = await Promise.all([
    reporteOperacion.preparacion(r),
    reporteOperacion.preparacionPorDia(r),
    reporteOperacion.propinasGarzon(r),
    reporteOperacion.porTipoCliente(r),
    reporteOperacion.insumos(r),
    reporteOperacion.sesionesCerradas(r),
  ]);

  return {
    periodo,
    preparacion: { por_area: porArea, por_dia: porDia },
    propinas_garzon: propinas,
    tipo_cliente: tipoCliente,
    insumos,
    arqueos: await arqueosCerrados(sesiones),
  };
}

module.exports = { kpi, panelVentas, panelProductos, panelOperacion };
