-- seed_productos_test.sql
-- Datos de prueba: ~10 productos por categoría existente, repartidos entre
-- área cocina (platos) y barra (bebestibles). Pensado para probar el catálogo
-- de la comanda, el inventario y las alertas de stock bajo.

-- Entradas (cocina)
INSERT INTO productos (nombre, categoria_id, precio, stock, stock_minimo, disponibilidad, area, estado) VALUES
('Empanada de pino',       1, 1900, 30, 5, true, 'cocina', 'activo'),
('Empanada de queso',      1, 1700, 30, 5, true, 'cocina', 'activo'),
('Papas fritas',           1, 3200, 25, 5, true, 'cocina', 'activo'),
('Papas bravas',           1, 3500, 25, 5, true, 'cocina', 'activo'),
('Tabla de quesos',        1, 8900, 12, 3, true, 'cocina', 'activo'),
('Ceviche de reineta',     1, 6500, 15, 3, true, 'cocina', 'activo'),
('Choripán',               1, 3900, 20, 5, true, 'cocina', 'activo'),
('Sopaipillas (3 unid.)',  1, 2200,  3, 5, true, 'cocina', 'activo'),
('Pan con palta',          1, 2500, 18, 5, true, 'cocina', 'activo'),
('Causa limeña',           1, 5200,  2, 5, true, 'cocina', 'activo');

-- Platos de fondo (cocina)
INSERT INTO productos (nombre, categoria_id, precio, stock, stock_minimo, disponibilidad, area, estado) VALUES
('Cazuela de vacuno',      2, 7200, 20, 5, true, 'cocina', 'activo'),
('Pastel de choclo',       2, 6800, 20, 5, true, 'cocina', 'activo'),
('Lomo a la pobre',        2, 8900, 15, 4, true, 'cocina', 'activo'),
('Chorrillana',            2, 9900, 15, 4, true, 'cocina', 'activo'),
('Pollo asado con papas',  2, 7500, 18, 5, true, 'cocina', 'activo'),
('Salmón a la plancha',    2, 9500, 10, 3, true, 'cocina', 'activo'),
('Charquicán',             2, 6200, 12, 4, true, 'cocina', 'activo'),
('Congrio frito',          2,10500,  4, 5, true, 'cocina', 'activo'),
('Arrollado huaso',        2, 7800, 14, 4, true, 'cocina', 'activo'),
('Corvina al horno',       2,10900,  1, 3, true, 'cocina', 'activo');

-- Bebestibles (barra)
INSERT INTO productos (nombre, categoria_id, precio, stock, stock_minimo, disponibilidad, area, estado) VALUES
('Coca-Cola 350ml',        3, 1500, 60, 10, true, 'barra', 'activo'),
('Sprite 350ml',           3, 1500, 50, 10, true, 'barra', 'activo'),
('Agua mineral',           3, 1200, 50, 10, true, 'barra', 'activo'),
('Jugo natural de naranja',3, 2500, 25,  5, true, 'barra', 'activo'),
('Limonada',               3, 2200, 25,  5, true, 'barra', 'activo'),
('Café americano',         3, 1800, 40,  8, true, 'barra', 'activo'),
('Té',                     3, 1500, 40,  8, true, 'barra', 'activo'),
('Cerveza Cristal',        3, 2800,  6, 10, true, 'barra', 'activo'),
('Pisco sour',             3, 4500, 20,  5, true, 'barra', 'activo'),
('Borgoña',                3, 4800,  3,  5, true, 'barra', 'activo');

-- Postres (cocina)
INSERT INTO productos (nombre, categoria_id, precio, stock, stock_minimo, disponibilidad, area, estado) VALUES
('Leche asada',            4, 3200, 20, 5, true, 'cocina', 'activo'),
('Mote con huesillo',      4, 2900, 20, 5, true, 'cocina', 'activo'),
('Torta tres leches',      4, 3800, 15, 4, true, 'cocina', 'activo'),
('Semifrío de mango',      4, 3600, 15, 4, true, 'cocina', 'activo'),
('Kuchen de manzana',      4, 3400, 12, 4, true, 'cocina', 'activo'),
('Flan de vainilla',       4, 2800, 18, 4, true, 'cocina', 'activo'),
('Helado (2 bolas)',       4, 3000, 25, 6, true, 'cocina', 'activo'),
('Brownie con helado',     4, 4200,  5, 5, true, 'cocina', 'activo'),
('Panqueques con manjar',  4, 3300, 14, 4, true, 'cocina', 'activo'),
('Copa de frutas',         4, 3100,  2, 4, true, 'cocina', 'activo');
