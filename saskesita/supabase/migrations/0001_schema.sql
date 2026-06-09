-- ============================================================================
-- Saskesita · 0001_schema.sql
-- Esquema base del e-commerce de coleccionables japoneses (Acapulco, México).
-- Postgres / Supabase. Todos los nombres y comentarios en español.
-- ----------------------------------------------------------------------------
-- Convenciones:
--   - PK uuid con default gen_random_uuid() (extensión pgcrypto, ya disponible
--     en Supabase).
--   - Marca de tiempo de creación: creado_en timestamptz default now().
--   - Enums nativos de Postgres para los estados/tipos cerrados.
--   - Comentarios COMMENT ON en español para documentar tablas y columnas.
-- ============================================================================

-- gen_random_uuid() está disponible en Supabase vía pgcrypto.
create extension if not exists pgcrypto;

-- ============================================================================
-- ENUMS
-- ============================================================================

-- Estado de publicación de un producto en el catálogo.
create type estado_producto as enum ('borrador', 'activo', 'inactivo');

-- Motivo de cada movimiento de inventario (auditoría).
create type motivo_movimiento as enum (
  'venta_web',     -- salida por venta en la tienda online
  'venta_bazar',   -- salida por venta presencial en bazares
  'reabasto',      -- entrada por compra/reabasto a proveedor
  'merma',         -- pérdida (daño, robo, caducidad)
  'ajuste'         -- corrección manual de conteo
);

-- Estados del ciclo de vida de un pedido.
create type estado_pedido as enum (
  'pendiente_pago',     -- creado, aún sin pago
  'por_validar',        -- pago manual (transferencia) en espera de validación
  'pagado',             -- pago confirmado (contado)
  'preventa_anticipo',  -- preventa con anticipo pagado, falta liquidar saldo
  'en_preparacion',     -- empaquetando
  'enviado',            -- entregado a la paquetería
  'en_reparto',         -- en ruta de entrega
  'entregado',          -- recibido por el cliente
  'cancelado'           -- cancelado
);

-- Método de pago empleado en un pedido / pago.
create type metodo_pago as enum (
  'mercadopago',          -- tarjeta / wallet vía Mercado Pago
  'spei_auto',            -- SPEI automatizado (CLABE dinámica)
  'transferencia_manual', -- transferencia bancaria con comprobante subido
  'contra_entrega'        -- pago al recibir
);

-- Paqueterías disponibles para el envío.
create type paqueteria as enum ('estafeta', 'fedex', 'correos');

-- Estado de un pago individual.
create type estado_pago as enum ('pendiente', 'aprobado', 'rechazado');

-- Origen de un saldo a favor (crédito interno).
create type origen_saldo as enum (
  'anticipo_no_liquidado', -- preventa cuyo saldo no se liquidó: el anticipo se vuelve crédito
  'otro'
);

-- Estado de un saldo a favor.
create type estado_saldo as enum ('disponible', 'usado', 'expirado');

-- Rol de un usuario del panel administrativo (RBAC).
create type rol_admin as enum (
  'administradora', -- acceso total
  'auxiliar',       -- gestión de pedidos/atención, sin configuración crítica
  'almacen'         -- inventario y preparación de pedidos
);

-- ============================================================================
-- CATÁLOGO
-- ============================================================================

create table categorias (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  slug        text not null unique,
  orden       int  not null default 0,
  creado_en   timestamptz not null default now()
);
comment on table  categorias is 'Categorías del catálogo (figuras, peluches, accesorios, etc.).';
comment on column categorias.slug  is 'Identificador legible en URL, único.';
comment on column categorias.orden is 'Orden de aparición en menús/listados (menor primero).';

create table productos (
  id                    uuid primary key default gen_random_uuid(),
  nombre                text not null,
  slug                  text not null unique,
  descripcion           text,
  categoria_id          uuid references categorias(id) on delete set null,
  precio_base           numeric(10,2) not null default 0,
  estado                estado_producto not null default 'borrador',
  es_preventa           boolean not null default false,
  anticipo_pct          int,            -- 30 / 50 / 100; null si no es preventa
  fecha_estimada_llegada date,          -- null si no es preventa
  creado_en             timestamptz not null default now(),
  -- El porcentaje de anticipo solo es válido en preventa y debe ser 30, 50 o 100.
  constraint chk_anticipo_pct check (
    anticipo_pct is null or anticipo_pct in (30, 50, 100)
  ),
  -- Coherencia: si es preventa debe tener anticipo_pct; si no, debe ser null.
  constraint chk_preventa_anticipo check (
    (es_preventa = true  and anticipo_pct is not null) or
    (es_preventa = false and anticipo_pct is null)
  )
);
comment on table  productos is 'Productos del catálogo. El stock vive en inventario por variante.';
comment on column productos.precio_base is 'Precio base; cada variante puede sobrescribirlo con precio_override.';
comment on column productos.estado is 'borrador | activo | inactivo. Solo los activos son públicos.';
comment on column productos.es_preventa is 'true si el producto se vende por preventa con anticipo.';
comment on column productos.anticipo_pct is 'Porcentaje de anticipo (30/50/100). null si no es preventa.';
comment on column productos.fecha_estimada_llegada is 'Fecha estimada de llegada del producto en preventa.';

create table variantes (
  id              uuid primary key default gen_random_uuid(),
  producto_id     uuid not null references productos(id) on delete cascade,
  talla           text,
  color           text,
  sku             text unique,            -- puede ser null hasta asignarse
  precio_override numeric(10,2),          -- null = usar productos.precio_base
  activo          boolean not null default true,
  creado_en       timestamptz not null default now()
);
comment on table  variantes is 'Variantes (talla/color) de un producto. Un producto tiene N variantes.';
comment on column variantes.sku is 'Código único de inventario; null si aún no se asigna.';
comment on column variantes.precio_override is 'Precio específico de la variante; null para usar el del producto.';

-- Inventario 1:1 con la variante: fuente ÚNICA de stock (web + bazares).
create table inventario (
  variante_id  uuid primary key references variantes(id) on delete cascade,
  stock_actual int not null default 0,
  actualizado_en timestamptz not null default now()
);
comment on table  inventario is 'Stock actual por variante. Fuente única para venta web y bazares.';
comment on column inventario.stock_actual is 'Existencias actuales. Se ajusta vía movimientos_inventario.';

-- ============================================================================
-- CLIENTES Y DIRECCIONES
-- ============================================================================

create table clientes (
  id              uuid primary key default gen_random_uuid(),
  auth_user_id    uuid unique references auth.users(id) on delete set null,
  nombre          text,
  email           text,
  telefono        text,
  proveedor_login text,                   -- p.ej. 'google', 'email'
  creado_en       timestamptz not null default now()
);
comment on table  clientes is 'Clientes registrados, vinculados a auth.users de Supabase.';
comment on column clientes.auth_user_id is 'FK a auth.users; null para registros sin cuenta de auth.';
comment on column clientes.proveedor_login is 'Proveedor de inicio de sesión usado (google, email, etc.).';

create table direcciones (
  id                 uuid primary key default gen_random_uuid(),
  cliente_id         uuid not null references clientes(id) on delete cascade,
  nombre_destinatario text not null,
  calle              text not null,
  ciudad             text not null,
  estado             text not null,
  cp                 text not null,
  telefono           text,
  es_principal       boolean not null default false,
  creado_en          timestamptz not null default now()
);
comment on table  direcciones is 'Direcciones de envío de cada cliente.';
comment on column direcciones.es_principal is 'true para la dirección preferida del cliente.';

-- ============================================================================
-- PEDIDOS
-- ============================================================================

create table pedidos (
  id              uuid primary key default gen_random_uuid(),
  numero          text not null unique,   -- legible, p.ej. '#1042'
  cliente_id      uuid references clientes(id) on delete set null, -- null si invitado
  es_invitado     boolean not null default false,
  email           text not null,
  telefono        text,
  estado          estado_pedido not null default 'pendiente_pago',
  subtotal        numeric(10,2) not null default 0,
  envio_costo     numeric(10,2) not null default 0,
  total           numeric(10,2) not null default 0,
  metodo_pago     metodo_pago,
  paqueteria      paqueteria,             -- null hasta que se asigna envío
  guia_tracking   text,
  direccion_envio jsonb,                  -- snapshot de la dirección al momento del pedido
  creado_en       timestamptz not null default now()
);
comment on table  pedidos is 'Pedidos de la tienda. Soporta cliente registrado o invitado.';
comment on column pedidos.numero is 'Número legible y único del pedido (p.ej. #1042).';
comment on column pedidos.cliente_id is 'FK a clientes; null en pedidos de invitado.';
comment on column pedidos.direccion_envio is 'Snapshot JSON de la dirección de envío (inmutable).';

create table pedido_items (
  id              uuid primary key default gen_random_uuid(),
  pedido_id       uuid not null references pedidos(id) on delete cascade,
  variante_id     uuid references variantes(id) on delete set null, -- null si la variante se elimina
  producto_nombre text not null,          -- snapshot
  variante_desc   text,                   -- snapshot (talla/color)
  precio_unitario numeric(10,2) not null, -- snapshot
  cantidad        int not null default 1,
  es_preventa     boolean not null default false,
  anticipo_monto  numeric(10,2) not null default 0,
  saldo_monto     numeric(10,2) not null default 0,
  constraint chk_cantidad_positiva check (cantidad > 0)
);
comment on table  pedido_items is 'Renglones de un pedido. Guarda snapshots de nombre/precio.';
comment on column pedido_items.anticipo_monto is 'Monto del anticipo cobrado (preventa).';
comment on column pedido_items.saldo_monto is 'Saldo pendiente por liquidar (preventa).';

-- ============================================================================
-- PAGOS Y COMPROBANTES
-- ============================================================================

create table pagos (
  id                 uuid primary key default gen_random_uuid(),
  pedido_id          uuid not null references pedidos(id) on delete cascade,
  tipo               metodo_pago not null,  -- mismo enum que metodo_pago del pedido
  monto              numeric(10,2) not null,
  estado             estado_pago not null default 'pendiente',
  referencia_externa text,                  -- referencia bancaria/SPEI
  mp_payment_id      text,                  -- id de pago de Mercado Pago
  creado_en          timestamptz not null default now()
);
comment on table  pagos is 'Pagos asociados a un pedido (puede haber varios: anticipo + saldo).';
comment on column pagos.tipo is 'Método de pago; usa el mismo enum que pedidos.metodo_pago.';
comment on column pagos.mp_payment_id is 'Identificador del pago en Mercado Pago, si aplica.';

create table comprobantes (
  id          uuid primary key default gen_random_uuid(),
  pago_id     uuid not null references pagos(id) on delete cascade,
  archivo_url text not null,               -- ruta en Supabase Storage (bucket privado 'comprobantes')
  subido_en   timestamptz not null default now()
);
comment on table  comprobantes is 'Comprobantes de transferencia manual (imagen/PDF en Storage).';
comment on column comprobantes.archivo_url is 'Ruta del archivo en el bucket privado comprobantes de Storage.';

-- ============================================================================
-- SALDOS A FAVOR (crédito interno; NO reembolso en efectivo)
-- ============================================================================

create table saldos_a_favor (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references clientes(id) on delete cascade,
  monto            numeric(10,2) not null,
  origen           origen_saldo not null default 'anticipo_no_liquidado',
  estado           estado_saldo not null default 'disponible',
  pedido_origen_id uuid references pedidos(id) on delete set null,
  expira_en        date,
  creado_en        timestamptz not null default now()
);
comment on table  saldos_a_favor is 'Crédito a favor del cliente (p.ej. anticipo de preventa no liquidado). Nunca es reembolso en efectivo.';
comment on column saldos_a_favor.origen is 'anticipo_no_liquidado | otro.';
comment on column saldos_a_favor.pedido_origen_id is 'Pedido que originó el crédito.';

-- ============================================================================
-- ADMINISTRACIÓN (RBAC) Y CONFIGURACIÓN
-- ============================================================================

create table usuarios_admin (
  id           uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  nombre       text not null,
  email        text not null,
  rol          rol_admin not null default 'auxiliar',
  activo       boolean not null default true,
  creado_en    timestamptz not null default now()
);
comment on table  usuarios_admin is 'Usuarios del panel administrativo y su rol (RBAC).';
comment on column usuarios_admin.rol is 'administradora | auxiliar | almacen.';

create table configuracion (
  clave text primary key,
  valor jsonb not null
);
comment on table  configuracion is 'Configuración clave/valor: tarifas de envío, umbral de envío gratis, CLABE, textos legales, etc.';

create table movimientos_inventario (
  id              uuid primary key default gen_random_uuid(),
  variante_id     uuid not null references variantes(id) on delete cascade,
  delta           int not null,            -- +entrada / -salida
  motivo          motivo_movimiento not null,
  usuario_admin_id uuid references usuarios_admin(id) on delete set null,
  pedido_id       uuid references pedidos(id) on delete set null,
  nota            text,
  creado_en       timestamptz not null default now()
);
comment on table  movimientos_inventario is 'Auditoría de cada cambio de stock (venta web/bazar, reabasto, merma, ajuste).';
comment on column movimientos_inventario.delta is 'Cambio aplicado al stock: positivo entrada, negativo salida.';

-- ============================================================================
-- TABLAS PREPARADAS, INACTIVAS EN EL MVP
-- (estructura mínima para no rehacer la arquitectura más adelante)
-- ============================================================================

-- preparada, inactiva en MVP
create table promociones (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null,
  activa    boolean not null default false,
  inicio    timestamptz,
  fin       timestamptz,
  config    jsonb,
  creado_en timestamptz not null default now()
);
comment on table promociones is 'preparada, inactiva en MVP. Campañas promocionales.';

-- preparada, inactiva en MVP
create table cupones (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique,
  tipo          text,           -- 'porcentaje' | 'monto' (se formalizará al activar)
  valor         numeric(10,2),
  activo        boolean not null default false,
  usos_maximos  int,
  usos_actuales int not null default 0,
  expira_en     date,
  creado_en     timestamptz not null default now()
);
comment on table cupones is 'preparada, inactiva en MVP. Cupones de descuento.';

-- preparada, inactiva en MVP
create table reglas_descuento (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null,
  config    jsonb,
  activa    boolean not null default false,
  creado_en timestamptz not null default now()
);
comment on table reglas_descuento is 'preparada, inactiva en MVP. Reglas de descuento automáticas.';

-- preparada, inactiva en MVP
create table cuenta_puntos (
  cliente_id uuid primary key references clientes(id) on delete cascade,
  puntos     int not null default 0,
  actualizado_en timestamptz not null default now()
);
comment on table cuenta_puntos is 'preparada, inactiva en MVP. Saldo de puntos por cliente.';

-- preparada, inactiva en MVP
create table movimientos_puntos (
  id         uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  delta      int not null,
  motivo     text,
  pedido_id  uuid references pedidos(id) on delete set null,
  creado_en  timestamptz not null default now()
);
comment on table movimientos_puntos is 'preparada, inactiva en MVP. Auditoría de puntos.';

-- preparada, inactiva en MVP
create table membresias (
  id         uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  nivel      text,
  inicio     date,
  fin        date,
  activa     boolean not null default false,
  creado_en  timestamptz not null default now()
);
comment on table membresias is 'preparada, inactiva en MVP. Membresías/niveles de cliente.';

-- ============================================================================
-- ÍNDICES ÚTILES
-- ============================================================================

-- Catálogo
create index idx_productos_categoria on productos(categoria_id);
create index idx_productos_estado    on productos(estado);
create index idx_variantes_producto  on variantes(producto_id);

-- Clientes / direcciones
create index idx_clientes_auth_user   on clientes(auth_user_id);
create index idx_direcciones_cliente  on direcciones(cliente_id);

-- Pedidos
create index idx_pedidos_cliente on pedidos(cliente_id);
create index idx_pedidos_estado  on pedidos(estado);
create index idx_pedido_items_pedido   on pedido_items(pedido_id);
create index idx_pedido_items_variante on pedido_items(variante_id);

-- Pagos / comprobantes
create index idx_pagos_pedido       on pagos(pedido_id);
create index idx_pagos_estado       on pagos(estado);
create index idx_comprobantes_pago  on comprobantes(pago_id);

-- Saldos a favor
create index idx_saldos_cliente on saldos_a_favor(cliente_id);
create index idx_saldos_estado  on saldos_a_favor(estado);

-- Inventario / auditoría
create index idx_mov_inv_variante on movimientos_inventario(variante_id);
create index idx_mov_inv_pedido   on movimientos_inventario(pedido_id);

-- Admin
create index idx_usuarios_admin_auth on usuarios_admin(auth_user_id);
