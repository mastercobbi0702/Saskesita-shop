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
