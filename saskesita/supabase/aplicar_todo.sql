-- =============================================
-- Saskesita · aplicar TODO (esquema + RLS + seed)
-- Pega este archivo completo en el SQL Editor de Supabase y ejecuta.
-- =============================================


-- ======== migrations/0001_schema.sql ========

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

-- ======== migrations/0002_rls.sql ========

-- ============================================================================
-- Saskesita · 0002_rls.sql
-- Row Level Security (RLS) y políticas de acceso.
-- ----------------------------------------------------------------------------
-- Principios:
--   1) Catálogo: lectura PÚBLICA solo de lo que está 'activo'.
--   2) Datos del cliente: cada cliente ve/edita SOLO lo suyo
--      (vía clientes.auth_user_id = auth.uid()).
--   3) Operaciones de administración (escrituras de catálogo, gestión de
--      pedidos del lado admin, inventario, configuración, usuarios_admin):
--      NO se otorgan a los roles anon/authenticated. Se ejecutan desde el
--      servidor con la SERVICE ROLE KEY, que OMITE RLS por completo.
--      => Para esas tablas habilitamos RLS y NO creamos políticas para
--         anon/authenticated, de modo que quedan cerradas por defecto.
--   4) Pedidos de invitado (es_invitado = true, cliente_id null) NO son
--      accesibles por RLS de cliente; se gestionan desde el servidor
--      (service role) y por enlaces firmados / consulta puntual fuera de RLS.
--
-- NOTA: con RLS habilitado y sin políticas, una tabla queda totalmente
-- bloqueada para anon/authenticated. La service role key siempre omite RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Habilitar RLS en TODAS las tablas
-- ----------------------------------------------------------------------------
alter table categorias              enable row level security;
alter table productos               enable row level security;
alter table variantes               enable row level security;
alter table inventario              enable row level security;
alter table movimientos_inventario  enable row level security;
alter table clientes                enable row level security;
alter table direcciones             enable row level security;
alter table pedidos                 enable row level security;
alter table pedido_items            enable row level security;
alter table pagos                   enable row level security;
alter table comprobantes            enable row level security;
alter table saldos_a_favor          enable row level security;
alter table usuarios_admin          enable row level security;
alter table configuracion           enable row level security;

-- Tablas preparadas/inactivas: RLS habilitado, sin políticas (cerradas).
alter table promociones        enable row level security;
alter table cupones            enable row level security;
alter table reglas_descuento   enable row level security;
alter table cuenta_puntos      enable row level security;
alter table movimientos_puntos enable row level security;
alter table membresias         enable row level security;

-- ============================================================================
-- 1) CATÁLOGO — lectura pública solo de productos ACTIVOS
-- ============================================================================

-- Categorías: lectura pública (sirven para navegar el catálogo).
create policy "categorias_select_publico"
  on categorias for select
  to anon, authenticated
  using (true);

-- Productos: solo los 'activo' son visibles públicamente.
create policy "productos_select_activos"
  on productos for select
  to anon, authenticated
  using (estado = 'activo');

-- Variantes: visibles solo si su producto está activo.
create policy "variantes_select_de_productos_activos"
  on variantes for select
  to anon, authenticated
  using (
    exists (
      select 1 from productos p
      where p.id = variantes.producto_id
        and p.estado = 'activo'
    )
  );

-- Inventario: visible solo si la variante pertenece a un producto activo
-- (permite mostrar disponibilidad/stock en la ficha de producto).
create policy "inventario_select_de_productos_activos"
  on inventario for select
  to anon, authenticated
  using (
    exists (
      select 1
      from variantes v
      join productos p on p.id = v.producto_id
      where v.id = inventario.variante_id
        and p.estado = 'activo'
    )
  );

-- (Escrituras de catálogo: solo service role. Sin políticas de INSERT/UPDATE/DELETE.)

-- ============================================================================
-- 2) CLIENTE — cada quien ve/edita SOLO su propia fila
-- ============================================================================

-- clientes: el usuario autenticado ve/edita su propia fila.
create policy "clientes_select_propio"
  on clientes for select
  to authenticated
  using (auth_user_id = (select auth.uid()));

create policy "clientes_update_propio"
  on clientes for update
  to authenticated
  using (auth_user_id = (select auth.uid()))
  with check (auth_user_id = (select auth.uid()));

-- Permite que un usuario autenticado cree su propio registro de cliente.
create policy "clientes_insert_propio"
  on clientes for insert
  to authenticated
  with check (auth_user_id = (select auth.uid()));

-- ============================================================================
-- 3) DATOS DEL CLIENTE — direcciones, pedidos, items, pagos, comprobantes,
--    saldos a favor. Acceso solo a lo propio vía clientes.auth_user_id.
-- ============================================================================

-- Helper conceptual: "es mío" = existe un cliente con este id cuyo
-- auth_user_id coincide con auth.uid(). Se repite inline por claridad.

-- DIRECCIONES ---------------------------------------------------------------
create policy "direcciones_select_propias"
  on direcciones for select
  to authenticated
  using (
    exists (
      select 1 from clientes c
      where c.id = direcciones.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  );

create policy "direcciones_insert_propias"
  on direcciones for insert
  to authenticated
  with check (
    exists (
      select 1 from clientes c
      where c.id = direcciones.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  );

create policy "direcciones_update_propias"
  on direcciones for update
  to authenticated
  using (
    exists (
      select 1 from clientes c
      where c.id = direcciones.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from clientes c
      where c.id = direcciones.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  );

create policy "direcciones_delete_propias"
  on direcciones for delete
  to authenticated
  using (
    exists (
      select 1 from clientes c
      where c.id = direcciones.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  );

-- PEDIDOS -------------------------------------------------------------------
-- El cliente ve sus pedidos. Los pedidos de invitado (cliente_id null) NO
-- son accesibles por esta política. Las escrituras (crear/cambiar estado)
-- se hacen desde el servidor con service role.
create policy "pedidos_select_propios"
  on pedidos for select
  to authenticated
  using (
    cliente_id is not null
    and exists (
      select 1 from clientes c
      where c.id = pedidos.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  );

-- PEDIDO_ITEMS --------------------------------------------------------------
create policy "pedido_items_select_propios"
  on pedido_items for select
  to authenticated
  using (
    exists (
      select 1
      from pedidos pe
      join clientes c on c.id = pe.cliente_id
      where pe.id = pedido_items.pedido_id
        and c.auth_user_id = (select auth.uid())
    )
  );

-- PAGOS ---------------------------------------------------------------------
create policy "pagos_select_propios"
  on pagos for select
  to authenticated
  using (
    exists (
      select 1
      from pedidos pe
      join clientes c on c.id = pe.cliente_id
      where pe.id = pagos.pedido_id
        and c.auth_user_id = (select auth.uid())
    )
  );

-- COMPROBANTES --------------------------------------------------------------
-- El cliente puede ver y subir el comprobante de un pago de un pedido suyo
-- (el archivo en sí vive en Storage con su propia política de bucket).
create policy "comprobantes_select_propios"
  on comprobantes for select
  to authenticated
  using (
    exists (
      select 1
      from pagos pg
      join pedidos pe on pe.id = pg.pedido_id
      join clientes c on c.id = pe.cliente_id
      where pg.id = comprobantes.pago_id
        and c.auth_user_id = (select auth.uid())
    )
  );

create policy "comprobantes_insert_propios"
  on comprobantes for insert
  to authenticated
  with check (
    exists (
      select 1
      from pagos pg
      join pedidos pe on pe.id = pg.pedido_id
      join clientes c on c.id = pe.cliente_id
      where pg.id = comprobantes.pago_id
        and c.auth_user_id = (select auth.uid())
    )
  );

-- SALDOS A FAVOR ------------------------------------------------------------
-- Solo lectura para el cliente; la creación/uso se controla desde el servidor.
create policy "saldos_select_propios"
  on saldos_a_favor for select
  to authenticated
  using (
    exists (
      select 1 from clientes c
      where c.id = saldos_a_favor.cliente_id
        and c.auth_user_id = (select auth.uid())
    )
  );

-- ============================================================================
-- 4) SOLO SERVICE ROLE (sin políticas para anon/authenticated)
-- ----------------------------------------------------------------------------
-- Las siguientes tablas quedan con RLS habilitado y SIN políticas, por lo que
-- son inaccesibles para anon/authenticated. Toda operación se realiza desde
-- el servidor con la SERVICE ROLE KEY (omite RLS):
--   - usuarios_admin        (gestión del panel/RBAC)
--   - movimientos_inventario (auditoría de stock)
--   - configuracion         (tarifas, umbrales, CLABE, textos legales)
-- Asimismo, las ESCRITURAS de catálogo (categorias/productos/variantes/
-- inventario) y de pedidos/items/pagos del lado administrativo se hacen con
-- service role; no se otorgan políticas de INSERT/UPDATE/DELETE a roles
-- normales (salvo las del cliente sobre sus propios datos, arriba).
-- Las tablas preparadas/inactivas también quedan cerradas (sin políticas).
-- ============================================================================

-- ======== migrations/0003_seed.sql ========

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
  ('contacto', '{"whatsapp": "+52 744 000 0000", "email": "hola@saskesita.shop", "ciudad": "Acapulco, Guerrero"}'::jsonb)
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
