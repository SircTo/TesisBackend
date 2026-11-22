'use strict';

// Paneles de reportes (pestañas Ventas, Productos, Operación). Cada panel resuelve
// el período (actual, anterior equivalente y granularidad) y arma la respuesta
// a partir del modelo de su pestaña.
const reporteVentas = require('../models/reporteVentas.model');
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

module.exports = { kpi, panelVentas };
