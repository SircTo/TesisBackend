'use strict';

const { withTransaction } = require('../config/db');
const comandaModel = require('../models/comanda.model');
const detalleModel = require('../models/comandaDetalle.model');
const envioModel = require('../models/comandaEnvio.model');
const mesaModel = require('../models/mesa.model');
const productoModel = require('../models/producto.model');
const tipoClienteModel = require('../models/tipoCliente.model');
const movimientoModel = require('../models/movimientoStock.model');
const cajaModel = require('../models/caja.model');
const avisoService = require('./avisoStock.service');
const trazabilidad = require('../models/trazabilidad.model');
const materiaPrimaModel = require('../models/materiaPrima.model');
const recetaProductoModel = require('../models/recetaProducto.model');
const movimientoMateriaPrimaModel = require('../models/movimientoMateriaPrima.model');
const recetaComandaDescuentoModel = require('../models/recetaComandaDescuento.model');
const configuracionMateriaPrimaModel = require('../models/configuracionMateriaPrima.model');
const avisoServiceMP = require('./avisoStockMateriaPrima.service');
const ApiError = require('../utils/apiError');

const UNIQUE_VIOLATION = '23505';

// Transición manual permitida por PATCH /estado (RF_09). El paso a
// 'en_preparacion' ocurre al enviar(); 'pagada' en ventas; 'anulada' vía anular().
const TRANSICIONES = {
  en_preparacion: ['entregada'],
};

// Estados en los que el garzón puede seguir agregando productos y enviarlos.
const ESTADOS_EDITABLES = ['abierta', 'en_preparacion', 'entregada'];

// Deduplica por id, quedándose con la última ocurrencia (ya refleja el stock final).
function porIdUnico(lista) {
  const mapa = new Map();
  for (const item of lista) mapa.set(item.id, item);
  return [...mapa.values()];
}

// Copia de los ítems ordenada por producto_id (orden estable de locks sobre productos).
function porProductoId(items) {
  return [...items].sort((a, b) => a.producto_id - b.producto_id);
}

/** Calcula subtotal, descuento por tipo de cliente y total (en pesos, enteros). */
function calcularResumen(comanda, items) {
  let subtotal = 0;
  for (const it of items) {
    const bruto = it.precio_unitario * it.cantidad;
    const desc = Math.round((bruto * Number(it.descuento_porcentaje)) / 100);
    subtotal += bruto - desc;
  }
  const pct = Number(comanda.descuento_tipo_cliente_porcentaje) || 0;
  const descuentoTipoCliente = Math.round((subtotal * pct) / 100);
  return { subtotal, descuento_tipo_cliente: descuentoTipoCliente, total: subtotal - descuentoTipoCliente };
}

async function obtener(id) {
  const comanda = await comandaModel.buscarPorId(id);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  const items = await detalleModel.listarPorComanda(id);
  return { ...comanda, items, resumen: calcularResumen(comanda, items) };
}

async function listar(filtros) {
  return comandaModel.listar(filtros);
}

async function crear(datos, actorId) {
  const cajaAbierta = await cajaModel.buscarSesionAbierta();
  if (!cajaAbierta) {
    throw new ApiError(409, 'Debe haber una caja abierta para tomar pedidos.');
  }

  const mesa = await mesaModel.buscarPorId(datos.mesaId);
  if (!mesa) throw new ApiError(404, 'La mesa indicada no existe.');

  let descuentoPct = null;
  if (datos.tipoClienteId) {
    const tc = await tipoClienteModel.buscarPorId(datos.tipoClienteId);
    if (!tc) throw new ApiError(400, 'El tipo de cliente indicado no existe.');
    descuentoPct = tc.porcentaje_descuento;
  }

  let comanda;
  try {
    comanda = await withTransaction(async (client) => {
      const exec = (t, p) => client.query(t, p);
      const c = await comandaModel.crear(
        {
          mesaId: datos.mesaId,
          tipoClienteId: datos.tipoClienteId,
          usuarioId: actorId,
          descuentoTipoClientePorcentaje: descuentoPct,
          observaciones: datos.observaciones,
        },
        exec
      );
      await mesaModel.cambiarEstado(datos.mesaId, 'ocupada', exec);
      return c;
    });
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) throw new ApiError(409, 'La mesa ya tiene una comanda activa.');
    throw err;
  }

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'crear', entidad: 'comandas', entidadId: comanda.id,
    detalle: `Creó comanda en la mesa ${comanda.mesa_id}`,
  });
  return obtener(comanda.id);
}

async function agregarItem(comandaId, datos, actorId) {
  const comanda = await comandaModel.buscarPorId(comandaId);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (!ESTADOS_EDITABLES.includes(comanda.estado)) {
    throw new ApiError(409, `No se pueden agregar productos a una comanda ${comanda.estado}.`);
  }

  const producto = await productoModel.buscarPorId(datos.productoId);
  if (!producto) throw new ApiError(404, 'Producto no encontrado.');
  if (!producto.disponibilidad || producto.estado !== 'activo') {
    throw new ApiError(409, 'El producto no está disponible.');
  }
  // Una línea por producto entre los no enviados: si ya está por enviar, se suma la cantidad.
  const existente = await detalleModel.buscarEnComandaPorProducto(comandaId, datos.productoId);
  const cantidadTotal = (existente ? existente.cantidad : 0) + datos.cantidad;
  if (producto.stock < cantidadTotal) {
    throw new ApiError(409, 'Stock insuficiente para el producto.');
  }

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Mismo orden de lock que enviar()/entregarItem(): comanda primero, luego
    // comanda_detalle. Cierra la carrera con un envío concurrente que ya haya
    // hecho pasar la comanda a un estado no editable.
    const bloqueada = await comandaModel.bloquearPorId(comandaId, exec);
    if (!bloqueada || !ESTADOS_EDITABLES.includes(bloqueada.estado)) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se agregaba el producto; volvé a intentarlo.');
    }
    if (existente) {
      // Guard adicional en la fila (envio_id IS NULL): si un envío concurrente
      // ya asignó este ítem a un envío, el UPDATE no afecta filas.
      const actualizado = await detalleModel.actualizarCantidad(existente.id, cantidadTotal, exec);
      if (!actualizado) {
        throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
      }
    } else {
      await detalleModel.agregar(
        {
          comandaId,
          productoId: datos.productoId,
          cantidad: datos.cantidad,
          precioUnitario: producto.precio, // precio "foto"
          descuentoPorcentaje: datos.descuentoPorcentaje,
          observaciones: datos.observaciones,
        },
        exec
      );
    }
    // Una comanda entregada con productos nuevos vuelve a estar en preparación
    // (y la mesa deja de estar "pagando"): no se puede cobrar lo no enviado.
    if (bloqueada.estado === 'entregada') {
      const actualizada = await comandaModel.cambiarEstado(comandaId, 'en_preparacion', exec, 'entregada');
      if (!actualizada) {
        throw new ApiError(409, 'La comanda cambió de estado mientras se agregaba el producto; volvé a intentarlo.');
      }
      await mesaModel.cambiarEstado(comanda.mesa_id, 'ocupada', exec);
    }
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'agregar_item', entidad: 'comandas', entidadId: comandaId,
    detalle: `Agregó ${datos.cantidad}x "${producto.nombre}" a la comanda #${comandaId}`,
  });
  return obtener(comandaId);
}

// Fija la cantidad de un ítem (para los botones − / +). cantidad >= 1.
async function actualizarCantidadItem(comandaId, itemId, cantidad, actorId) {
  const comanda = await comandaModel.buscarPorId(comandaId);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (!ESTADOS_EDITABLES.includes(comanda.estado)) {
    throw new ApiError(409, `No se puede modificar una comanda ${comanda.estado}.`);
  }
  const item = await detalleModel.buscarPorId(itemId);
  if (!item || item.comanda_id !== comandaId) {
    throw new ApiError(404, 'Ítem no encontrado en la comanda.');
  }
  if (item.envio_id !== null && item.envio_id !== undefined) {
    throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
  }
  const producto = await productoModel.buscarPorId(item.producto_id);
  if (producto && producto.stock < cantidad) {
    throw new ApiError(409, 'Stock insuficiente para el producto.');
  }

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Mismo orden de lock que enviar()/agregarItem(): comanda primero, luego
    // comanda_detalle. Re-lee el ítem bajo el lock: un envío concurrente pudo
    // asignarlo a un envío entre las lecturas de arriba y este punto.
    const bloqueada = await comandaModel.bloquearPorId(comandaId, exec);
    if (!bloqueada || !ESTADOS_EDITABLES.includes(bloqueada.estado)) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se modificaba el ítem; volvé a intentarlo.');
    }
    const itemActual = await detalleModel.buscarPorId(itemId, exec);
    if (!itemActual || itemActual.comanda_id !== comandaId) {
      throw new ApiError(404, 'Ítem no encontrado en la comanda.');
    }
    if (itemActual.envio_id !== null && itemActual.envio_id !== undefined) {
      throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
    }
    // Guard adicional en la fila (envio_id IS NULL): defensa en profundidad si,
    // pese a todo lo anterior, el UPDATE no afecta filas.
    const actualizado = await detalleModel.actualizarCantidad(itemId, cantidad, exec);
    if (!actualizado) {
      throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
    }
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'modificar', entidad: 'comandas', entidadId: comandaId,
    detalle: `Ajustó la cantidad de un ítem de la comanda #${comandaId} a ${cantidad}`,
  });
  return obtener(comandaId);
}

// Cambia la observación de un ítem por enviar ('' la quita).
async function actualizarObservacionesItem(comandaId, itemId, observaciones, actorId) {
  const comanda = await comandaModel.buscarPorId(comandaId);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (!ESTADOS_EDITABLES.includes(comanda.estado)) {
    throw new ApiError(409, `No se puede modificar una comanda ${comanda.estado}.`);
  }
  const item = await detalleModel.buscarPorId(itemId);
  if (!item || item.comanda_id !== comandaId) {
    throw new ApiError(404, 'Ítem no encontrado en la comanda.');
  }
  if (item.envio_id !== null && item.envio_id !== undefined) {
    throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
  }

  let sinCambio = false;
  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Mismo orden de lock que actualizarCantidadItem(): comanda primero y re-lectura
    // del ítem bajo el lock (un envío concurrente pudo asignarlo a un envío).
    const bloqueada = await comandaModel.bloquearPorId(comandaId, exec);
    if (!bloqueada || !ESTADOS_EDITABLES.includes(bloqueada.estado)) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se modificaba el ítem; volvé a intentarlo.');
    }
    const itemActual = await detalleModel.buscarPorId(itemId, exec);
    if (!itemActual || itemActual.comanda_id !== comandaId) {
      throw new ApiError(404, 'Ítem no encontrado en la comanda.');
    }
    if (itemActual.envio_id !== null && itemActual.envio_id !== undefined) {
      throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
    }
    // El autoguardado reenvía el mismo texto: no se escribe ni se registra de nuevo.
    if ((itemActual.observaciones ?? '') === observaciones) {
      sinCambio = true;
      return;
    }
    const actualizado = await detalleModel.actualizarObservaciones(itemId, observaciones, exec);
    if (!actualizado) {
      throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
    }
  });

  if (sinCambio) return obtener(comandaId);
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'modificar', entidad: 'comandas', entidadId: comandaId,
    detalle: `Cambió la observación de un ítem de la comanda #${comandaId}`,
  });
  return obtener(comandaId);
}

async function eliminarItem(comandaId, itemId, actorId) {
  const comanda = await comandaModel.buscarPorId(comandaId);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (!ESTADOS_EDITABLES.includes(comanda.estado)) {
    throw new ApiError(409, `No se puede modificar una comanda ${comanda.estado}.`);
  }
  const item = await detalleModel.buscarPorId(itemId);
  if (!item || item.comanda_id !== comandaId) {
    throw new ApiError(404, 'Ítem no encontrado en la comanda.');
  }
  if (item.envio_id !== null && item.envio_id !== undefined) {
    throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
  }

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Mismo orden de lock que enviar()/agregarItem(): comanda primero, luego
    // comanda_detalle. Re-lee el ítem bajo el lock: un envío concurrente pudo
    // asignarlo a un envío entre las lecturas de arriba y este punto.
    const bloqueada = await comandaModel.bloquearPorId(comandaId, exec);
    if (!bloqueada || !ESTADOS_EDITABLES.includes(bloqueada.estado)) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se quitaba el ítem; volvé a intentarlo.');
    }
    const itemActual = await detalleModel.buscarPorId(itemId, exec);
    if (!itemActual || itemActual.comanda_id !== comandaId) {
      throw new ApiError(404, 'Ítem no encontrado en la comanda.');
    }
    if (itemActual.envio_id !== null && itemActual.envio_id !== undefined) {
      throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
    }
    // Guard adicional en la fila (envio_id IS NULL): defensa en profundidad si,
    // pese a todo lo anterior, el DELETE no afecta filas.
    const eliminado = await detalleModel.eliminar(itemId, exec);
    if (!eliminado) {
      throw new ApiError(409, 'Ese producto ya se envió; no se puede modificar.');
    }
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'quitar_item', entidad: 'comandas', entidadId: comandaId,
    detalle: `Quitó un ítem de la comanda #${comandaId}`,
  });
  return obtener(comandaId);
}

// Entrega parcial (por ítem): marca un ítem como entregado; si era el último
// pendiente, la comanda completa pasa a 'entregada' automáticamente.
async function entregarItem(comandaId, itemId, actorId) {
  const comanda = await comandaModel.buscarPorId(comandaId);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (comanda.estado !== 'en_preparacion') {
    throw new ApiError(409, 'Solo se pueden entregar ítems de una comanda en preparación.');
  }
  const item = await detalleModel.buscarPorId(itemId);
  if (!item || item.comanda_id !== comandaId) {
    throw new ApiError(404, 'Ítem no encontrado en la comanda.');
  }
  if (item.entregado) {
    throw new ApiError(409, 'El ítem ya fue entregado.');
  }
  if (item.envio_id === null) {
    throw new ApiError(409, 'Ese producto aún no se envía.');
  }

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Re-validar bajo el lock: el estado pudo cambiar (ej. anulación concurrente)
    // entre las lecturas de arriba y este punto.
    // Mismo orden de lock que enviar(): primero la fila de la comanda
    // (bloquearPorId) y recién después comanda_detalle. enviar() bloquea sus
    // ítems con FOR UPDATE OF cd (listarSinEnviar) ya teniendo el lock de la
    // comanda, así que ambas operaciones se serializan en la comanda y no
    // pueden cruzarse sobre las filas de comanda_detalle.
    const bloqueada = await comandaModel.bloquearPorId(comandaId, exec);
    if (!bloqueada || bloqueada.estado !== 'en_preparacion') {
      throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba la entrega; volvé a intentarlo.');
    }
    const itemActual = await detalleModel.buscarPorId(itemId, exec);
    if (!itemActual || itemActual.entregado) {
      throw new ApiError(409, 'El ítem ya fue entregado.');
    }
    await detalleModel.marcarEntregado(itemId, exec);
    const todos = await detalleModel.todosEntregados(comandaId, exec);
    if (todos) {
      const actualizada = await comandaModel.cambiarEstado(comandaId, 'entregada', exec, bloqueada.estado);
      if (!actualizada) {
        throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba la entrega; volvé a intentarlo.');
      }
    }
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'entregar_item', entidad: 'comandas', entidadId: comandaId,
    detalle: `Entregó un ítem de la comanda #${comandaId}`,
  });
  return obtener(comandaId);
}

// Editar comanda (solo abierta, RF_12): tipo de cliente y/o observaciones.
async function actualizar(id, cambios, actorId) {
  const comanda = await comandaModel.buscarPorId(id);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (comanda.estado !== 'abierta') {
    throw new ApiError(409, 'Solo se puede editar una comanda abierta.');
  }

  let tipoClienteId = comanda.tipo_cliente_id;
  let descuentoPct = comanda.descuento_tipo_cliente_porcentaje;
  if (cambios.tipoClienteId !== undefined) {
    if (cambios.tipoClienteId === null) {
      tipoClienteId = null;
      descuentoPct = null;
    } else {
      const tc = await tipoClienteModel.buscarPorId(cambios.tipoClienteId);
      if (!tc) throw new ApiError(400, 'El tipo de cliente indicado no existe.');
      tipoClienteId = cambios.tipoClienteId;
      descuentoPct = tc.porcentaje_descuento;
    }
  }
  const observaciones = cambios.observaciones !== undefined ? cambios.observaciones : comanda.observaciones;

  await comandaModel.actualizar(id, { tipoClienteId, descuentoTipoClientePorcentaje: descuentoPct, observaciones });
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'modificar', entidad: 'comandas', entidadId: id,
    detalle: `Modificó la comanda #${id}`,
  });
  return obtener(id);
}

// Enviar (RF_09/10/11): manda a cocina/barra los productos aún no enviados como un
// envío nuevo, descuenta su stock (y materia prima según la configuración) y deja
// la comanda en preparación. Todo bajo el lock de la comanda: un doble toque no
// crea dos envíos ni descuenta dos veces.
async function enviar(id, actorId) {
  const comanda = await comandaModel.buscarPorId(id);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (!ESTADOS_EDITABLES.includes(comanda.estado)) {
    throw new ApiError(409, `No se puede enviar una comanda ${comanda.estado}.`);
  }

  // Ausencia de configuración se trata como "apagado", nunca como error.
  const config = await configuracionMateriaPrimaModel.obtener();
  const descuentaAutomatico = config?.descuenta_automatico ?? false;
  const productosAfectados = [];
  const materiasPrimasAfectadas = [];

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    const bloqueada = await comandaModel.bloquearPorId(id, exec);
    if (!bloqueada || !ESTADOS_EDITABLES.includes(bloqueada.estado)) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se enviaba; volvé a intentarlo.');
    }
    const items = await detalleModel.listarSinEnviar(id, exec);
    if (items.length === 0) throw new ApiError(409, 'No hay productos por enviar.');

    const recetasPorProducto = new Map();
    if (descuentaAutomatico) {
      const productoIds = [...new Set(items.map((it) => it.producto_id))];
      const todasLasRecetas = (await recetaProductoModel.listarPorProductos(productoIds, exec)) || [];
      for (const linea of todasLasRecetas) {
        if (!recetasPorProducto.has(linea.producto_id)) recetasPorProducto.set(linea.producto_id, []);
        recetasPorProducto.get(linea.producto_id).push(linea);
      }
    }

    // Siempre en orden de producto_id: dos envíos concurrentes de comandas
    // distintas que comparten productos bloquean sus filas en el mismo orden
    // y no pueden caer en un deadlock.
    for (const it of porProductoId(items)) {
      const prod = await productoModel.ajustarStock(it.producto_id, -it.cantidad, exec);
      if (!prod) throw new ApiError(409, `Stock insuficiente para "${it.producto_nombre}".`);
      await movimientoModel.registrar(
        { productoId: it.producto_id, usuarioId: actorId, tipo: 'venta', cantidad: -it.cantidad, motivo: `Comanda #${id}` },
        exec
      );
      productosAfectados.push(prod);

      if (descuentaAutomatico) {
        const receta = recetasPorProducto.get(it.producto_id) || [];
        for (const linea of receta) {
          const cantidadConsumida = Math.round(linea.cantidad * it.cantidad * 1000) / 1000;
          const mp = await materiaPrimaModel.ajustarStock(linea.materia_prima_id, -cantidadConsumida, exec);
          await movimientoMateriaPrimaModel.registrar(
            {
              materiaPrimaId: linea.materia_prima_id,
              usuarioId: actorId,
              tipo: 'consumo',
              cantidad: -cantidadConsumida,
              motivo: `Comanda #${id}`,
            },
            exec
          );
          await recetaComandaDescuentoModel.registrar(
            { comandaDetalleId: it.id, materiaPrimaId: linea.materia_prima_id, cantidad: cantidadConsumida },
            exec
          );
          if (mp) materiasPrimasAfectadas.push(mp);
        }
      }
    }

    const envio = await envioModel.crear({ comandaId: id, usuarioId: actorId }, exec);
    await detalleModel.asignarEnvio(id, envio.id, exec);
    if (bloqueada.estado !== 'en_preparacion') {
      const actualizada = await comandaModel.cambiarEstado(id, 'en_preparacion', exec, bloqueada.estado);
      if (!actualizada) {
        throw new ApiError(409, 'La comanda cambió de estado mientras se enviaba; volvé a intentarlo.');
      }
    }
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'enviar', entidad: 'comandas', entidadId: id,
    detalle: `Envió productos de la comanda #${id} a cocina/barra`,
  });
  for (const p of productosAfectados) await avisoService.evaluar(p);
  for (const mp of porIdUnico(materiasPrimasAfectadas)) await avisoServiceMP.evaluar(mp);
  return obtener(id);
}

// Cambio de estado manual (RF_09): solo en_preparacion → entregada, que marca
// entregados todos los productos enviados. Exige que no quede nada por enviar.
async function cambiarEstado(id, nuevoEstado, actorId) {
  const comanda = await comandaModel.buscarPorId(id);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  const permitidas = TRANSICIONES[comanda.estado] || [];
  if (!permitidas.includes(nuevoEstado)) {
    throw new ApiError(409, `No se puede pasar de "${comanda.estado}" a "${nuevoEstado}".`);
  }

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Mismo orden de lock que enviar()/entregarItem(): comanda primero, luego
    // comanda_detalle. Cierra la carrera con un agregarItem concurrente que
    // inserte un ítem sin enviar justo antes de esta transición.
    const bloqueada = await comandaModel.bloquearPorId(id, exec);
    if (!bloqueada || bloqueada.estado !== comanda.estado) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba; volvé a intentarlo.');
    }
    if (await detalleModel.hayPorEnviar(id, exec)) {
      throw new ApiError(409, 'Hay productos por enviar; envíalos o quítalos antes de marcar la comanda como entregada.');
    }
    const actualizada = await comandaModel.cambiarEstado(id, nuevoEstado, exec, comanda.estado);
    if (!actualizada) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba; volvé a intentarlo.');
    }
    await detalleModel.marcarTodosEntregados(id, exec);
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'cambiar_estado', entidad: 'comandas', entidadId: id,
    detalle: `Comanda #${id}: ${comanda.estado} → ${nuevoEstado}`,
  });
  return obtener(id);
}

// Anular (solo admin, RF_13): si el stock ya fue descontado, se devuelve; libera la mesa.
async function anular(id, actorId) {
  const comanda = await comandaModel.buscarPorId(id);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (comanda.estado === 'pagada' || comanda.estado === 'anulada') {
    throw new ApiError(409, `No se puede anular una comanda en estado "${comanda.estado}".`);
  }

  const productosAfectados = [];
  const materiasPrimasAfectadas = [];

  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Mismo orden de lock que enviar()/entregarItem(): comanda primero, luego
    // comanda_detalle. Lee los ítems ya bajo el lock: si un segundo envío se
    // coló justo antes (no cambia el estado de la comanda), igual queda
    // incluido, y su stock se revierte correctamente.
    const bloqueada = await comandaModel.bloquearPorId(id, exec);
    if (!bloqueada || bloqueada.estado === 'pagada' || bloqueada.estado === 'anulada') {
      throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba la anulación; volvé a intentarlo.');
    }
    const stockDescontado = bloqueada.estado === 'en_preparacion' || bloqueada.estado === 'entregada';
    // Solo lo enviado descontó stock: lo que seguía "por enviar" no se devuelve.
    const items = stockDescontado
      ? (await detalleModel.listarPorComanda(id, exec)).filter((it) => it.envio_id !== null)
      : [];

    // Trae TODOS los snapshots necesarios en una sola consulta (evita N+1) y los
    // agrupa por comanda_detalle_id en memoria.
    const descuentosPorDetalle = new Map();
    if (items.length > 0) {
      const detalleIds = items.map((it) => it.id);
      const todosLosDescuentos = (await recetaComandaDescuentoModel.listarPorComandaDetalleIds(detalleIds, exec)) || [];
      for (const d of todosLosDescuentos) {
        if (!descuentosPorDetalle.has(d.comanda_detalle_id)) descuentosPorDetalle.set(d.comanda_detalle_id, []);
        descuentosPorDetalle.get(d.comanda_detalle_id).push(d);
      }
    }

    // Mismo orden de producto_id que enviar() (evita deadlocks entre ambas).
    for (const it of porProductoId(items)) {
      const prod = await productoModel.ajustarStock(it.producto_id, it.cantidad, exec);
      await movimientoModel.registrar(
        { productoId: it.producto_id, usuarioId: actorId, tipo: 'ingreso', cantidad: it.cantidad, motivo: `Anulación comanda #${id}` },
        exec
      );
      if (prod) productosAfectados.push(prod);

      // Revierte exactamente lo que se descontó al enviar (snapshot), sin
      // volver a leer la receta actual: es correcto aunque la receta o el
      // interruptor global hayan cambiado desde el envío.
      const descuentos = descuentosPorDetalle.get(it.id) || [];
      for (const d of descuentos) {
        const mp = await materiaPrimaModel.ajustarStock(d.materia_prima_id, d.cantidad, exec);
        await movimientoMateriaPrimaModel.registrar(
          {
            materiaPrimaId: d.materia_prima_id,
            usuarioId: actorId,
            tipo: 'ingreso',
            cantidad: d.cantidad,
            motivo: `Anulación comanda #${id}`,
          },
          exec
        );
        if (mp) materiasPrimasAfectadas.push(mp);
      }
    }
    const actualizada = await comandaModel.cambiarEstado(id, 'anulada', exec, bloqueada.estado);
    if (!actualizada) {
      throw new ApiError(409, 'La comanda cambió de estado mientras se procesaba la anulación; volvé a intentarlo.');
    }
    await mesaModel.cambiarEstado(comanda.mesa_id, 'libre', exec);
  });

  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'anular', entidad: 'comandas', entidadId: id,
    detalle: `Anuló la comanda #${id}`,
  });
  for (const p of productosAfectados) await avisoService.evaluar(p);
  for (const mp of porIdUnico(materiasPrimasAfectadas)) await avisoServiceMP.evaluar(mp);
  return obtener(id);
}

// Solicitar la cuenta (RF_04): marca la mesa como "pagando" para una comanda entregada.
async function solicitarCuenta(id, actorId) {
  const comanda = await comandaModel.buscarPorId(id);
  if (!comanda) throw new ApiError(404, 'Comanda no encontrada.');
  if (comanda.estado !== 'entregada') {
    throw new ApiError(409, 'Solo se puede solicitar la cuenta de una comanda entregada.');
  }
  await withTransaction(async (client) => {
    const exec = (t, p) => client.query(t, p);
    // Re-chequear bajo el lock de la comanda: un envío concurrente pudo
    // devolverla a en_preparacion después de la lectura de arriba.
    const bloqueada = await comandaModel.bloquearPorId(id, exec);
    if (!bloqueada || bloqueada.estado !== 'entregada') {
      throw new ApiError(409, 'La comanda cambió de estado mientras se solicitaba la cuenta; volvé a intentarlo.');
    }
    await mesaModel.cambiarEstado(comanda.mesa_id, 'pagando', exec);
  });
  await trazabilidad.registrar({
    usuarioId: actorId, accion: 'solicitar_cuenta', entidad: 'comandas', entidadId: id,
    detalle: `Solicitó la cuenta de la comanda #${id}`,
  });
  return obtener(id);
}

module.exports = { obtener, listar, crear, agregarItem, actualizarCantidadItem, actualizarObservacionesItem, eliminarItem, entregarItem, actualizar, enviar, cambiarEstado, anular, solicitarCuenta };
