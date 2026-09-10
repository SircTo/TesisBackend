-- Marca si un ítem de la comanda ya fue entregado individualmente (entrega
-- parcial). No reemplaza el estado de la comanda: cuando el último ítem
-- pendiente se marca, la comanda completa pasa a 'entregada' (ver
-- comanda.service.js → entregarItem/cambiarEstado).
ALTER TABLE comanda_detalle ADD COLUMN entregado BOOLEAN NOT NULL DEFAULT false;
