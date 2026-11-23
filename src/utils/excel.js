const ExcelJS = require('exceljs');

const RESTAURANTE = 'Sociedad Juan Martínez de Rozas';
const NAVY = 'FF1D3557';
const BANDA = 'FFF8FAFC';
const BORDE = 'FFE2E8F0';
const GRIS = 'FF64748B';
const ROJO = 'FFE10717';
const VERDE = 'FF15803D';
const FILA_TABLA = 5;

const FORMATOS = {
  entero: '#,##0',
  decimal: '#,##0.00',
  monto: '"$"#,##0',
  porcentaje: '0.0%',
  fecha: 'dd/mm/yyyy',
  fecha_hora: 'dd/mm/yyyy hh:mm',
  dia_semana: 'dddd',
  hora: '0":00"',
};
const NUMERICOS = ['entero', 'decimal', 'monto', 'porcentaje', 'hora'];

const bordeFino = { style: 'thin', color: { argb: BORDE } };
const relleno = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function crearLibro({ periodoTexto, generado }) {
  const libro = new ExcelJS.Workbook();
  libro.creator = RESTAURANTE;
  libro.created = new Date();
  libro.reporteMeta = { periodoTexto, generado };
  return libro;
}

function fechaUtc(valor) {
  if (valor instanceof Date) return valor;
  const [a, m, d] = String(valor).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

// 'YYYY-MM-DD HH:MI[:SS]' local: se guarda tal cual, sin desplazarlo por zona horaria.
function fechaHoraUtc(valor) {
  if (valor instanceof Date) return valor;
  const [a, m, d, h = 0, min = 0, s = 0] = String(valor).split(/[-T: ]/).map(Number);
  return new Date(Date.UTC(a, m - 1, d, h, min, s));
}

function valorCelda(tipo, v) {
  if (v === null || v === undefined || v === '') return null;
  if (tipo === 'fecha' || tipo === 'dia_semana') return fechaUtc(v);
  if (tipo === 'fecha_hora') return fechaHoraUtc(v);
  if (NUMERICOS.includes(tipo)) return Number(v);
  return v;
}

function longitud(v, fmt) {
  if (v === null || v === undefined) return 0;
  if (v instanceof Date) return fmt === FORMATOS.fecha_hora ? 16 : 10;
  if (typeof v === 'number') {
    const largo = String(Math.round(v)).length;
    return fmt === FORMATOS.monto ? largo + 3 : largo + 2;
  }
  return String(v).length;
}

function encabezadoHoja(ws, libro, titulo) {
  const { periodoTexto, generado } = libro.reporteMeta || {};
  ws.getCell('A1').value = RESTAURANTE;
  ws.getCell('A1').font = { size: 9, color: { argb: GRIS } };
  ws.getCell('A2').value = titulo;
  ws.getCell('A2').font = { size: 14, bold: true };
  ws.getCell('A3').value = [periodoTexto, generado && `Generado ${generado}`].filter(Boolean).join(' · ');
  ws.getCell('A3').font = { size: 10, color: { argb: GRIS } };
  ws.getRow(2).height = 22;
  ws.getRow(4).height = 8;
}

function estiloEncabezadoTabla(ws, encabezados, derechaDesde) {
  const fila = ws.getRow(FILA_TABLA);
  fila.values = encabezados;
  fila.height = 24;
  encabezados.forEach((_, i) => {
    const cel = fila.getCell(i + 1);
    cel.fill = relleno(NAVY);
    cel.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cel.alignment = { vertical: 'middle', horizontal: derechaDesde(i) ? 'right' : 'left' };
  });
}

function anchoFinal(w) {
  return Math.min(45, Math.max(10, Math.ceil(w) + 3));
}

// Reserva espacio para el botón del autofiltro, que tapa el final del encabezado.
function anchoColumna(encabezado, contenido) {
  return Math.min(45, Math.max(12, encabezado.length + 7, Math.ceil(contenido) + 3));
}

function nombreHojaValido(libro, nombre) {
  let base = String(nombre || '').replace(/[:\\/?*[\]]/g, '-').replace(/^'+|'+$/g, '').trim().slice(0, 31).trim();
  if (!base) base = 'Hoja';
  const usados = new Set(libro.worksheets.map((h) => h.name.toLowerCase()));
  let candidato = base;
  for (let n = 2; usados.has(candidato.toLowerCase()); n += 1) {
    const sufijo = ` (${n})`;
    candidato = base.slice(0, 31 - sufijo.length).trim() + sufijo;
  }
  return candidato;
}

function agregarHoja(libro, { nombre, titulo, columnas, filas, totales = [] }) {
  const ws = libro.addWorksheet(nombreHojaValido(libro, nombre), {
    views: [{ state: 'frozen', ySplit: FILA_TABLA }],
  });
  encabezadoHoja(ws, libro, titulo);

  const esNum = (i) => NUMERICOS.includes(columnas[i].tipo);
  const anchos = columnas.map(() => 0);
  estiloEncabezadoTabla(ws, columnas.map((c) => c.header), esNum);
  // El botón del autofiltro se dibuja al borde derecho: sangría para que no tape el texto.
  columnas.forEach((_, i) => {
    if (esNum(i)) ws.getRow(FILA_TABLA).getCell(i + 1).alignment = { vertical: 'middle', horizontal: 'right', indent: 2 };
  });

  filas.forEach((datos, idx) => {
    const fila = ws.getRow(FILA_TABLA + 1 + idx);
    columnas.forEach((c, i) => {
      const cel = fila.getCell(i + 1);
      const v = valorCelda(c.tipo, datos[c.key]);
      const fmt = FORMATOS[c.tipo];
      cel.value = v;
      if (fmt) cel.numFmt = fmt;
      if (esNum(i)) cel.alignment = { horizontal: 'right' };
      else if (c.tipo === 'dia_semana') cel.alignment = { horizontal: 'left' };
      cel.border = { bottom: bordeFino };
      if (idx % 2 === 1) cel.fill = relleno(BANDA);
      anchos[i] = Math.max(anchos[i], c.tipo === 'dia_semana' ? 10 : longitud(v, fmt));
    });
  });

  const primera = FILA_TABLA + 1;
  const ultima = FILA_TABLA + filas.length;
  if (totales.length) {
    const fTot = ws.getRow(ultima + 1);
    columnas.forEach((c, i) => {
      const cel = fTot.getCell(i + 1);
      cel.font = { bold: true };
      cel.border = { top: { style: 'thin', color: { argb: NAVY } } };
      if (i === 0) cel.value = 'Total';
      if (totales.includes(c.key) && esNum(i)) {
        const letra = ws.getColumn(i + 1).letter;
        cel.value = filas.length ? { formula: `SUM(${letra}${primera}:${letra}${ultima})` } : 0;
        cel.numFmt = FORMATOS[c.tipo];
        cel.alignment = { horizontal: 'right' };
        anchos[i] = Math.max(anchos[i], 12);
      }
    });
  }

  ws.autoFilter = {
    from: { row: FILA_TABLA, column: 1 },
    to: { row: Math.max(FILA_TABLA, ultima), column: columnas.length },
  };
  columnas.forEach((c, i) => { ws.getColumn(i + 1).width = c.width || anchoColumna(c.header, anchos[i]); });
  return ws;
}

function agregarResumen(libro, { indicadores, notas = [] }) {
  const ws = libro.addWorksheet('Resumen', { views: [{ state: 'frozen', ySplit: FILA_TABLA }] });
  ws.orderNo = -1; // exceljs ordena las hojas por orderNo: Resumen siempre primero
  encabezadoHoja(ws, libro, 'Resumen');
  estiloEncabezadoTabla(ws, ['Indicador', 'Valor', 'Variación'], (i) => i > 0);

  let anchoEtiqueta = 'Indicador'.length;
  let anchoValor = 12;
  indicadores.forEach((ind, idx) => {
    const fila = ws.getRow(FILA_TABLA + 1 + idx);
    const [a, b, c] = [fila.getCell(1), fila.getCell(2), fila.getCell(3)];
    const fmt = FORMATOS[ind.tipo];
    a.value = ind.etiqueta;
    b.value = valorCelda(ind.tipo, ind.valor);
    if (fmt) b.numFmt = fmt;
    if (ind.variacion === null || ind.variacion === undefined) {
      c.value = '—';
      c.font = { color: { argb: GRIS } };
    } else {
      c.value = ind.variacion;
      c.numFmt = FORMATOS.porcentaje;
      if (ind.variacion < 0) c.font = { color: { argb: ROJO } };
      else if (ind.variacion > 0) c.font = { color: { argb: VERDE } };
    }
    b.alignment = { horizontal: 'right' };
    c.alignment = { horizontal: 'right' };
    [a, b, c].forEach((cel) => {
      cel.border = { bottom: bordeFino };
      if (idx % 2 === 1) cel.fill = relleno(BANDA);
    });
    anchoEtiqueta = Math.max(anchoEtiqueta, String(ind.etiqueta).length);
    anchoValor = Math.max(anchoValor, longitud(b.value, fmt));
  });

  const finTabla = FILA_TABLA + indicadores.length;
  notas.forEach((txt, i) => {
    const cel = ws.getCell(finTabla + 2 + i, 1);
    cel.value = txt;
    cel.font = { size: 10, italic: true, color: { argb: GRIS } };
  });

  ws.getColumn(1).width = Math.max(24, anchoFinal(anchoEtiqueta));
  ws.getColumn(2).width = anchoFinal(anchoValor);
  ws.getColumn(3).width = 14;
  return ws;
}

async function aBuffer(libro) {
  return Buffer.from(await libro.xlsx.writeBuffer());
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

function nombreArchivo(pestana, desde, hasta, listado) {
  let base = `Reporte-${capital(pestana)}`;
  if (listado) base += `-${capital(listado)}`;
  const fin = hasta || new Date().toISOString().slice(0, 10);
  return desde ? `${base}_${desde}_${fin}.xlsx` : `${base}_${fin}.xlsx`;
}

module.exports = { crearLibro, agregarHoja, agregarResumen, aBuffer, nombreArchivo };
