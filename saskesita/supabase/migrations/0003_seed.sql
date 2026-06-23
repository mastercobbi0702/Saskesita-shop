-- ============================================================================
-- Saskesita · 0003_seed.sql
-- Datos de prueba para desarrollo local. UUIDs fijos para poder referenciarlos.
-- ----------------------------------------------------------------------------
-- IMPORTANTE:
--   - NO se insertan filas en auth.users (las gestiona Supabase Auth). Por eso
--     clientes.auth_user_id y usuarios_admin.auth_user_id quedan en NULL aquí.
--     En desarrollo real: crea los usuarios en Auth y luego actualiza el campo
--     auth_user_id con su UUID correspondiente.
--   - Idempotencia básica vía ON CONFLICT DO NOTHING por las PK/uniques.
-- ============================================================================

-- ============================================================================
-- CONFIGURACIÓN (tarifas de envío, umbral de envío gratis, CLABE, etc.)
-- ============================================================================
insert into configuracion (clave, valor) values
  ('tarifas_envio', '{"estafeta": 250, "fedex": 300, "correos": 100}'::jsonb),
  ('umbral_envio_gratis', '{"monto": 5000}'::jsonb),
  ('datos_bancarios', '{"banco": "BBVA", "clabe": "012180001234567890", "titular": "Saskesita Shop"}'::jsonb),
  ('textos_legales', '{"aviso_privacidad": "Pendiente.", "terminos": "Pendiente.", "politica_preventa": "Los anticipos no son reembolsables en efectivo; se convierten en saldo a favor."}'::jsonb),
  ('contacto', '{"whatsapp": "+52 744 337 0833", "email": "saskesiita@gmail.com", "ciudad": "Acapulco, Guerrero", "facebook": "https://www.facebook.com/Saskesita/", "instagram": "https://www.instagram.com/saskesiita/"}'::jsonb)
on conflict (clave) do nothing;

-- ============================================================================
-- CATEGORÍAS
-- ============================================================================
insert into categorias (id, nombre, slug, orden) values
  ('a1000000-0000-0000-0000-000000000001', 'Figuras',     'figuras',     1),
  ('a1000000-0000-0000-0000-000000000002', 'Peluches',    'peluches',    2),
  ('a1000000-0000-0000-0000-000000000003', 'Accesorios',  'accesorios',  3),
  ('a1000000-0000-0000-0000-000000000004', 'Mangas',      'mangas',      4)
on conflict (id) do nothing;

-- ============================================================================
-- USUARIOS ADMIN (RBAC) — auth_user_id en NULL (ver nota de arriba)
-- ============================================================================
insert into usuarios_admin (id, auth_user_id, nombre, email, rol, activo) values
  ('ad000000-0000-0000-0000-000000000001', null, 'Saskia (dueña)', 'admin@saskesita.shop',   'administradora', true),
  ('ad000000-0000-0000-0000-000000000002', null, 'Auxiliar Ventas','auxiliar@saskesita.shop','auxiliar',       true),
  ('ad000000-0000-0000-0000-000000000003', null, 'Almacén',        'almacen@saskesita.shop', 'almacen',        true)
on conflict (id) do nothing;

-- ============================================================================
-- PRODUCTOS
--   - Varios activos de contado.
--   - 2 en preventa (anticipo 50% y 30%).
-- ============================================================================
insert into productos
  (id, nombre, slug, descripcion, categoria_id, precio_base, estado, es_preventa, anticipo_pct, fecha_estimada_llegada) values
  -- Contado
  ('b1000000-0000-0000-0000-000000000001', 'Figura Nendoroid Sakura',  'figura-nendoroid-sakura',
     'Figura articulada coleccionable de 10 cm.', 'a1000000-0000-0000-0000-000000000001', 850.00,  'activo', false, null, null),
  ('b1000000-0000-0000-0000-000000000002', 'Figura Scale 1/7 Rem',     'figura-scale-rem',
     'Figura escala 1/7 edición coleccionista.',  'a1000000-0000-0000-0000-000000000001', 3200.00, 'activo', false, null, null),
  ('b1000000-0000-0000-0000-000000000003', 'Peluche Pikachu 30cm',     'peluche-pikachu-30cm',
     'Peluche oficial suave de 30 cm.',           'a1000000-0000-0000-0000-000000000002', 650.00,  'activo', false, null, null),
  ('b1000000-0000-0000-0000-000000000004', 'Peluche Totoro Mediano',   'peluche-totoro-mediano',
     'Peluche Totoro de Studio Ghibli.',          'a1000000-0000-0000-0000-000000000002', 720.00,  'activo', false, null, null),
  ('b1000000-0000-0000-0000-000000000005', 'Llavero Acrílico Chibi',   'llavero-acrilico-chibi',
     'Llavero de acrílico doble cara.',           'a1000000-0000-0000-0000-000000000003', 120.00,  'activo', false, null, null),
  ('b1000000-0000-0000-0000-000000000006', 'Manga Vol. 1 (ESP)',       'manga-vol-1-esp',
     'Tomo 1 en español, edición estándar.',      'a1000000-0000-0000-0000-000000000004', 199.00,  'activo', false, null, null),
  -- Preventa
  ('b1000000-0000-0000-0000-000000000007', 'Figura Premium Edición Limitada', 'figura-premium-edicion-limitada',
     'Preventa: figura premium de edición limitada.', 'a1000000-0000-0000-0000-000000000001', 4500.00, 'activo', true, 50, date '2026-09-30'),
  ('b1000000-0000-0000-0000-000000000008', 'Peluche Gigante Exclusivo','peluche-gigante-exclusivo',
     'Preventa: peluche gigante exclusivo de 80 cm.', 'a1000000-0000-0000-0000-000000000002', 1800.00, 'activo', true, 30, date '2026-08-15'),
  -- Un producto inactivo/borrador para probar RLS de catálogo
  ('b1000000-0000-0000-0000-000000000009', 'Producto en borrador',     'producto-en-borrador',
     'No debe ser visible públicamente.',         'a1000000-0000-0000-0000-000000000001', 999.00,  'borrador', false, null, null)
on conflict (id) do nothing;

-- ============================================================================
-- VARIANTES
-- ============================================================================
insert into variantes (id, producto_id, talla, color, sku, precio_override, activo) values
  -- Sakura (única)
  ('c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', null, null, 'NEN-SAK-01', null, true),
  -- Rem (única)
  ('c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000002', null, null, 'SCL-REM-01', null, true),
  -- Pikachu (única)
  ('c1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000003', '30cm', null, 'PLU-PIK-30', null, true),
  -- Totoro (dos colores)
  ('c1000000-0000-0000-0000-000000000004', 'b1000000-0000-0000-0000-000000000004', 'M', 'gris',  'PLU-TOT-M-GR', null, true),
  ('c1000000-0000-0000-0000-000000000005', 'b1000000-0000-0000-0000-000000000004', 'M', 'azul',  'PLU-TOT-M-AZ', 740.00, true),
  -- Llavero (tres diseños)
  ('c1000000-0000-0000-0000-000000000006', 'b1000000-0000-0000-0000-000000000005', null, 'rojo',  'LLA-CHI-RJ', null, true),
  ('c1000000-0000-0000-0000-000000000007', 'b1000000-0000-0000-0000-000000000005', null, 'verde', 'LLA-CHI-VE', null, true),
  -- Manga (única)
  ('c1000000-0000-0000-0000-000000000008', 'b1000000-0000-0000-0000-000000000006', null, null, 'MNG-V1-ESP', null, true),
  -- Preventa figura premium (única)
  ('c1000000-0000-0000-0000-000000000009', 'b1000000-0000-0000-0000-000000000007', null, null, 'PRE-FIG-LTD', null, true),
  -- Preventa peluche gigante (única)
  ('c1000000-0000-0000-0000-000000000010', 'b1000000-0000-0000-0000-000000000008', '80cm', null, 'PRE-PLU-80', null, true),
  -- Variante del producto en borrador
  ('c1000000-0000-0000-0000-000000000011', 'b1000000-0000-0000-0000-000000000009', null, null, 'BORRADOR-01', null, true)
on conflict (id) do nothing;

-- ============================================================================
-- INVENTARIO (algunos con stock bajo; preventa con stock 0)
-- ============================================================================
insert into inventario (variante_id, stock_actual) values
  ('c1000000-0000-0000-0000-000000000001', 12),
  ('c1000000-0000-0000-0000-000000000002', 3),    -- stock bajo
  ('c1000000-0000-0000-0000-000000000003', 8),
  ('c1000000-0000-0000-0000-000000000004', 2),    -- stock bajo
  ('c1000000-0000-0000-0000-000000000005', 0),    -- agotado
  ('c1000000-0000-0000-0000-000000000006', 40),
  ('c1000000-0000-0000-0000-000000000007', 1),    -- stock bajo
  ('c1000000-0000-0000-0000-000000000008', 25),
  ('c1000000-0000-0000-0000-000000000009', 0),    -- preventa: sin stock físico aún
  ('c1000000-0000-0000-0000-000000000010', 0),    -- preventa: sin stock físico aún
  ('c1000000-0000-0000-0000-000000000011', 5)
on conflict (variante_id) do nothing;

-- ============================================================================
-- CLIENTES (auth_user_id en NULL; ver nota inicial)
-- ============================================================================
insert into clientes (id, auth_user_id, nombre, email, telefono, proveedor_login) values
  ('d1000000-0000-0000-0000-000000000001', null, 'Ana López',    'ana@example.com',    '7441112233', 'email'),
  ('d1000000-0000-0000-0000-000000000002', null, 'Beto Ramírez', 'beto@example.com',   '7444445566', 'google')
on conflict (id) do nothing;

-- ============================================================================
-- DIRECCIONES
-- ============================================================================
insert into direcciones
  (id, cliente_id, nombre_destinatario, calle, ciudad, estado, cp, telefono, es_principal) values
  ('e1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001',
     'Ana López', 'Av. Costera 123', 'Acapulco', 'Guerrero', '39300', '7441112233', true),
  ('e1000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000002',
     'Beto Ramírez', 'Calle Hidalgo 45', 'Acapulco', 'Guerrero', '39350', '7444445566', true)
on conflict (id) do nothing;

-- ============================================================================
-- PEDIDOS (varios estados) + ITEMS + PAGOS
-- ============================================================================

-- ---- Pedido #1001: PAGADO (Mercado Pago) ----------------------------------
insert into pedidos
  (id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio) values
  ('f1000000-0000-0000-0000-000000000001', '#1001', 'd1000000-0000-0000-0000-000000000001', false,
     'ana@example.com', '7441112233', 'pagado', 1500.00, 250.00, 1750.00, 'mercadopago', null, null,
     '{"nombre_destinatario":"Ana López","calle":"Av. Costera 123","ciudad":"Acapulco","estado":"Guerrero","cp":"39300"}'::jsonb)
on conflict (id) do nothing;

insert into pedido_items
  (id, pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto) values
  ('19000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001',
     'Figura Nendoroid Sakura', null, 850.00, 1, false, 0, 0),
  ('19000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003',
     'Peluche Pikachu 30cm', '30cm', 650.00, 1, false, 0, 0)
on conflict (id) do nothing;

insert into pagos (id, pedido_id, tipo, monto, estado, referencia_externa, mp_payment_id) values
  ('17000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'mercadopago', 1750.00, 'aprobado', null, 'MP-123456789')
on conflict (id) do nothing;

-- ---- Pedido #1002: POR_VALIDAR (transferencia manual con comprobante) ------
insert into pedidos
  (id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio) values
  ('f1000000-0000-0000-0000-000000000002', '#1002', 'd1000000-0000-0000-0000-000000000002', false,
     'beto@example.com', '7444445566', 'por_validar', 3200.00, 300.00, 3500.00, 'transferencia_manual', null, null,
     '{"nombre_destinatario":"Beto Ramírez","calle":"Calle Hidalgo 45","ciudad":"Acapulco","estado":"Guerrero","cp":"39350"}'::jsonb)
on conflict (id) do nothing;

insert into pedido_items
  (id, pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto) values
  ('19000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002',
     'Figura Scale 1/7 Rem', null, 3200.00, 1, false, 0, 0)
on conflict (id) do nothing;

insert into pagos (id, pedido_id, tipo, monto, estado, referencia_externa, mp_payment_id) values
  ('17000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002', 'transferencia_manual', 3500.00, 'pendiente', 'REF-TRANSFER-0002', null)
on conflict (id) do nothing;

-- Comprobante pendiente de validar (archivo en bucket privado 'comprobantes').
insert into comprobantes (id, pago_id, archivo_url) values
  ('16000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-000000000002', 'comprobantes/1002/transferencia-0002.jpg')
on conflict (id) do nothing;

-- ---- Pedido #1003: PREVENTA_ANTICIPO (anticipo 50% pagado, falta saldo) ----
insert into pedidos
  (id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio) values
  ('f1000000-0000-0000-0000-000000000003', '#1003', 'd1000000-0000-0000-0000-000000000001', false,
     'ana@example.com', '7441112233', 'preventa_anticipo', 4500.00, 0.00, 4500.00, 'mercadopago', null, null,
     '{"nombre_destinatario":"Ana López","calle":"Av. Costera 123","ciudad":"Acapulco","estado":"Guerrero","cp":"39300"}'::jsonb)
on conflict (id) do nothing;

insert into pedido_items
  (id, pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto) values
  ('19000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000009',
     'Figura Premium Edición Limitada', null, 4500.00, 1, true, 2250.00, 2250.00)
on conflict (id) do nothing;

-- Pago del anticipo (50%) aprobado.
insert into pagos (id, pedido_id, tipo, monto, estado, referencia_externa, mp_payment_id) values
  ('17000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000003', 'mercadopago', 2250.00, 'aprobado', null, 'MP-PREVENTA-0003')
on conflict (id) do nothing;

-- ---- Pedido #1004: ENVIADO (Estafeta, con guía) ----------------------------
insert into pedidos
  (id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio) values
  ('f1000000-0000-0000-0000-000000000004', '#1004', 'd1000000-0000-0000-0000-000000000002', false,
     'beto@example.com', '7444445566', 'enviado', 720.00, 250.00, 970.00, 'mercadopago', 'estafeta', 'EST-7788990011',
     '{"nombre_destinatario":"Beto Ramírez","calle":"Calle Hidalgo 45","ciudad":"Acapulco","estado":"Guerrero","cp":"39350"}'::jsonb)
on conflict (id) do nothing;

insert into pedido_items
  (id, pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto) values
  ('19000000-0000-0000-0000-000000000005', 'f1000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000004',
     'Peluche Totoro Mediano', 'M / gris', 720.00, 1, false, 0, 0)
on conflict (id) do nothing;

insert into pagos (id, pedido_id, tipo, monto, estado, referencia_externa, mp_payment_id) values
  ('17000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000004', 'mercadopago', 970.00, 'aprobado', null, 'MP-ENVIADO-0004')
on conflict (id) do nothing;

-- ---- Pedido #1005: EN_REPARTO (contra entrega) — pedido de INVITADO --------
insert into pedidos
  (id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio) values
  ('f1000000-0000-0000-0000-000000000005', '#1005', null, true,
     'invitado@example.com', '7449998877', 'en_reparto', 199.00, 100.00, 299.00, 'contra_entrega', 'correos', 'COR-5566778899',
     '{"nombre_destinatario":"Cliente Invitado","calle":"Av. Cuauhtémoc 200","ciudad":"Acapulco","estado":"Guerrero","cp":"39670"}'::jsonb)
on conflict (id) do nothing;

insert into pedido_items
  (id, pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto) values
  ('19000000-0000-0000-0000-000000000006', 'f1000000-0000-0000-0000-000000000005', 'c1000000-0000-0000-0000-000000000008',
     'Manga Vol. 1 (ESP)', null, 199.00, 1, false, 0, 0)
on conflict (id) do nothing;

insert into pagos (id, pedido_id, tipo, monto, estado, referencia_externa, mp_payment_id) values
  ('17000000-0000-0000-0000-000000000005', 'f1000000-0000-0000-0000-000000000005', 'contra_entrega', 299.00, 'pendiente', null, null)
on conflict (id) do nothing;

-- ============================================================================
-- MOVIMIENTOS DE INVENTARIO (auditoría de algunas salidas/entradas)
-- ============================================================================
insert into movimientos_inventario (id, variante_id, delta, motivo, usuario_admin_id, pedido_id, nota) values
  ('15000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', -1, 'venta_web', null, 'f1000000-0000-0000-0000-000000000001', 'Salida por pedido #1001'),
  ('15000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000003', -1, 'venta_web', null, 'f1000000-0000-0000-0000-000000000001', 'Salida por pedido #1001'),
  ('15000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000004', -1, 'venta_web', null, 'f1000000-0000-0000-0000-000000000004', 'Salida por pedido #1004'),
  ('15000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000002', 5, 'reabasto', 'ad000000-0000-0000-0000-000000000003', null, 'Reabasto inicial'),
  ('15000000-0000-0000-0000-000000000005', 'c1000000-0000-0000-0000-000000000005', -1, 'merma', 'ad000000-0000-0000-0000-000000000003', null, 'Peluche dañado en almacén')
on conflict (id) do nothing;

-- ============================================================================
-- SALDO A FAVOR (ejemplo: anticipo no liquidado convertido en crédito)
-- ============================================================================
insert into saldos_a_favor (id, cliente_id, monto, origen, estado, pedido_origen_id, expira_en) values
  ('14000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 500.00,
     'anticipo_no_liquidado', 'disponible', null, date '2026-12-31')
on conflict (id) do nothing;
