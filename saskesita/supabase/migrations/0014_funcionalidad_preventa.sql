-- ============================================================================
-- Saskesita · 0014 · Funcionalidad de preventa (liquidación de saldo) +
--                    comprobantes en Storage + cancelación con reposición.
-- ----------------------------------------------------------------------------
-- Cierra el ciclo de la preventa con anticipo:
--
--   1) El admin marca la preventa "lista para liquidar" cuando la pieza llega
--      (`marcar_preventa_lista`) → fija `pedidos.preventa_lista_en`.
--   2) El cliente con sesión genera el pago del saldo
--      (`crear_pago_saldo_preventa`) → inserta un `pagos(concepto='saldo')`
--      pendiente y deja el pedido en `por_validar`.
--   3) El cliente sube su comprobante (el INSERT en `comprobantes` lo hace la
--      Server Action vía RLS; la subida del archivo al bucket la hace el cliente).
--   4) El admin valida ese pago de saldo (`validar_pago_saldo`): al aprobar
--      DESCUENTA el inventario de los renglones de PREVENTA (mismo patrón
--      anti-sobreventa de 0012), pone `saldo_monto=0` y el pedido en `pagado`.
--   5) Si pasan 7 días sin liquidar, `vencer_anticipos_preventa` (cron diario)
--      convierte el anticipo en saldo a favor y cancela el pedido.
--
-- Además, `cancelar_pedido` permite al admin cancelar un pedido REPONIENDO el
-- stock que se hubiera descontado (movimiento inverso con lock).
--
-- NO modifica `crear_pedido` ni `validar_pago` (ambas en producción).
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Columnas nuevas
-- ----------------------------------------------------------------------------

-- Cuándo el admin marcó la preventa como lista para liquidar (null = aún no).
alter table public.pedidos
  add column if not exists preventa_lista_en timestamptz;
comment on column public.pedidos.preventa_lista_en is
  'Marca de tiempo en que el admin declaró la preventa lista para liquidar el saldo. null si aún no llega.';

-- Concepto del pago: distingue el pago "completo"/"anticipo" del pago del
-- "saldo" de liquidación de una preventa. Los pagos existentes quedan en
-- 'completo' por el default (su semántica previa no cambia).
alter table public.pagos
  add column if not exists concepto text not null default 'completo';
comment on column public.pagos.concepto is
  'completo | anticipo | saldo. El pago de liquidación de preventa usa ''saldo''.';

-- ----------------------------------------------------------------------------
-- 2) Bucket PRIVADO `comprobantes` (Storage) + políticas
-- ----------------------------------------------------------------------------
-- La tabla `comprobantes` y sus RLS ya existen (0001/0002). Aquí falta el
-- bucket de Storage donde vive el archivo. Es PRIVADO: solo el dueño y el admin
-- pueden leerlo (no hay URL pública; se sirve con URL firmada o vía el admin).
-- Convención de ruta: el primer segmento de la carpeta es el auth.uid() del
-- cliente, p. ej. `<auth.uid()>/<pago_id>.jpg`. Así la política amarra el
-- archivo a su dueño.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 5242880,
        '{image/png,image/jpeg,image/jpg,image/webp,application/pdf}')
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- El cliente autenticado SUBE solo a su propia carpeta (primer segmento = su uid).
drop policy if exists "comprobantes_insert_propio" on storage.objects;
create policy "comprobantes_insert_propio" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'comprobantes'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- El cliente autenticado LEE solo los archivos de su propia carpeta.
drop policy if exists "comprobantes_select_propio" on storage.objects;
create policy "comprobantes_select_propio" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'comprobantes'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- El admin LEE cualquier comprobante (para validar el pago).
drop policy if exists "comprobantes_select_admin" on storage.objects;
create policy "comprobantes_select_admin" on storage.objects
  for select to authenticated
  using (bucket_id = 'comprobantes' and public.es_admin());

-- ----------------------------------------------------------------------------
-- 3) marcar_preventa_lista (admin): la pieza llegó, habilita liquidar el saldo.
-- ----------------------------------------------------------------------------
create or replace function public.marcar_preventa_lista(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existe boolean;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- Debe existir al menos un renglón de preventa con saldo pendiente; de lo
  -- contrario no hay nada que liquidar.
  select exists (
    select 1 from public.pedido_items
    where pedido_id = p_pedido_id and es_preventa = true and saldo_monto > 0
  ) into v_existe;
  if not v_existe then raise exception 'SIN_PREVENTA_PENDIENTE'; end if;

  update public.pedidos
    set preventa_lista_en = now()
    where id = p_pedido_id;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 4) crear_pago_saldo_preventa (cliente con sesión): genera el pago del saldo.
-- ----------------------------------------------------------------------------
-- Idempotente: si ya hay un pago de saldo pendiente para el pedido, lo devuelve
-- en lugar de duplicarlo.
create or replace function public.crear_pago_saldo_preventa(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := auth.uid();
  v_cliente_id   uuid;
  v_estado       public.estado_pedido;
  v_lista_en     timestamptz;
  v_saldo        numeric;
  v_pago_id      uuid;
begin
  if v_uid is null then raise exception 'NO_AUTENTICADO'; end if;

  -- El pedido debe ser del cliente con sesión.
  select pe.estado, pe.preventa_lista_en, pe.cliente_id
    into v_estado, v_lista_en, v_cliente_id
    from public.pedidos pe
    join public.clientes c on c.id = pe.cliente_id
    where pe.id = p_pedido_id and c.auth_user_id = v_uid;
  if not found then raise exception 'PEDIDO_NO_PROPIO'; end if;

  -- Solo se liquida una preventa con anticipo pagado y marcada lista.
  if v_estado <> 'preventa_anticipo' then raise exception 'PEDIDO_NO_LIQUIDABLE'; end if;
  if v_lista_en is null then raise exception 'PREVENTA_NO_LISTA'; end if;

  -- Saldo a liquidar = suma de los saldos pendientes de los renglones preventa.
  select coalesce(sum(saldo_monto), 0)
    into v_saldo
    from public.pedido_items
    where pedido_id = p_pedido_id and es_preventa = true;
  if v_saldo <= 0 then raise exception 'SIN_SALDO_PENDIENTE'; end if;

  -- Idempotencia: si ya existe un pago de saldo pendiente, devolverlo tal cual.
  select id into v_pago_id
    from public.pagos
    where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente'
    order by creado_en desc
    limit 1;

  if v_pago_id is null then
    insert into public.pagos(pedido_id, tipo, monto, estado, concepto)
      values (p_pedido_id, 'transferencia_manual', v_saldo, 'pendiente', 'saldo')
      returning id into v_pago_id;

    -- El pedido pasa a la bandeja de validación mientras se revisa el saldo.
    update public.pedidos set estado = 'por_validar' where id = p_pedido_id;
  end if;

  return jsonb_build_object('ok', true, 'pago_id', v_pago_id, 'monto', v_saldo);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5) validar_pago_saldo (admin): aprueba/rechaza el pago del SALDO de preventa.
-- ----------------------------------------------------------------------------
-- Al aprobar descuenta el inventario de los renglones de PREVENTA con el mismo
-- patrón anti-sobreventa de 0012 (FOR UPDATE + verificación de stock), pone
-- `saldo_monto=0` en esos renglones y deja el pedido en `pagado`.
create or replace function public.validar_pago_saldo(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido       uuid;
  v_concepto     text;
  v_estado_pago  public.estado_pago;
  v_stock        int;
  r              record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- Lock del pago para serializar aprobaciones concurrentes del mismo pago.
  select pedido_id, concepto, estado
    into v_pedido, v_concepto, v_estado_pago
    from public.pagos where id = p_pago_id
    for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;

  -- Esta función SOLO valida pagos de saldo de preventa.
  if v_concepto <> 'saldo' then raise exception 'PAGO_NO_ES_SALDO'; end if;

  if aprobar then
    -- IDEMPOTENCIA: si ya está aprobado, no volver a descontar inventario.
    if v_estado_pago = 'aprobado' then
      return jsonb_build_object('ok', true, 'ya_aprobado', true);
    end if;

    update public.pagos set estado = 'aprobado' where id = p_pago_id;

    -- Descuento de inventario de los renglones de PREVENTA, con lock y
    -- verificación de stock suficiente para evitar sobreventa por concurrencia.
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = true and variante_id is not null
    loop
      select stock_actual into v_stock
        from public.inventario where variante_id = r.variante_id
        for update;
      if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
      if v_stock < r.cantidad then raise exception 'SIN_STOCK'; end if;

      update public.inventario
        set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
        where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
        values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
    end loop;

    -- El saldo queda liquidado: cero en los renglones de preventa.
    update public.pedido_items
      set saldo_monto = 0
      where pedido_id = v_pedido and es_preventa = true;

    update public.pedidos set estado = 'pagado' where id = v_pedido;
  else
    update public.pagos set estado = 'rechazado' where id = p_pago_id;
    -- Vuelve a la espera de liquidación (la preventa sigue lista).
    update public.pedidos set estado = 'preventa_anticipo' where id = v_pedido;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6) vencer_anticipos_preventa (cron): preventas no liquidadas a tiempo.
-- ----------------------------------------------------------------------------
-- Por cada pedido en `preventa_anticipo` cuya preventa se marcó lista hace más
-- de 7 días: por cada renglón de preventa con saldo pendiente convierte el
-- ANTICIPO en saldo a favor (origen 'anticipo_no_liquidado') y cancela el
-- pedido. Devuelve el número de pedidos vencidos.
-- SECURITY DEFINER; se invoca SOLO desde el cron (no expuesta a anon/auth).
create or replace function public.vencer_anticipos_preventa()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido record;
  r_item   record;
  v_cont   int := 0;
begin
  for r_pedido in
    select id, cliente_id
      from public.pedidos
      where estado = 'preventa_anticipo'
        and preventa_lista_en is not null
        and preventa_lista_en < now() - interval '7 days'
  loop
    -- Solo se genera saldo a favor si hay un cliente registrado al que abonarlo.
    if r_pedido.cliente_id is not null then
      for r_item in
        select anticipo_monto
          from public.pedido_items
          where pedido_id = r_pedido.id and es_preventa = true and saldo_monto > 0
      loop
        insert into public.saldos_a_favor(cliente_id, monto, origen, estado, pedido_origen_id)
          values (r_pedido.cliente_id, r_item.anticipo_monto,
                  'anticipo_no_liquidado', 'disponible', r_pedido.id);
      end loop;
    end if;

    update public.pedidos set estado = 'cancelado' where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) cancelar_pedido (admin): cancela y REPONE el stock descontado.
-- ----------------------------------------------------------------------------
-- Busca movimientos `venta_web` del pedido que NO hayan sido revertidos (sin un
-- movimiento inverso 'ajuste' de reposición posterior) y repone ese stock con
-- lock. Idempotente: si el pedido ya está cancelado, no hace nada.
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  r        record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select estado into v_estado from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  -- IDEMPOTENCIA: si ya está cancelado, no repongas dos veces el stock.
  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  -- Reposición: por cada variante, suma de los movimientos 'venta_web' (negativos)
  -- menos las reposiciones ya hechas ('ajuste' con nota de cancelación). Si el
  -- neto vendido es positivo, lo devolvemos al stock.
  for r in
    select mi.variante_id,
           -sum(mi.delta) filter (where mi.motivo = 'venta_web')
             - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                 and mi.nota = 'reposicion_cancelacion'), 0) as a_reponer
      from public.movimientos_inventario mi
      where mi.pedido_id = p_pedido_id and mi.variante_id is not null
      group by mi.variante_id
  loop
    if coalesce(r.a_reponer, 0) > 0 then
      -- Lock de la fila de inventario antes de reponer.
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
        where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id, nota)
        values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id,
                'reposicion_cancelacion');
    end if;
  end loop;

  update public.pedidos set estado = 'cancelado' where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 8) GRANTs (privilegio mínimo)
-- ----------------------------------------------------------------------------
-- Funciones admin-only: se otorgan a `authenticated` pero VALIDAN es_admin().
revoke all on function public.marcar_preventa_lista(uuid) from public, anon;
grant execute on function public.marcar_preventa_lista(uuid) to authenticated;

revoke all on function public.validar_pago_saldo(uuid, boolean) from public, anon;
grant execute on function public.validar_pago_saldo(uuid, boolean) to authenticated;

revoke all on function public.cancelar_pedido(uuid, text) from public, anon;
grant execute on function public.cancelar_pedido(uuid, text) to authenticated;

-- Cliente con sesión: liquidación del saldo de su propia preventa.
revoke all on function public.crear_pago_saldo_preventa(uuid) from public, anon;
grant execute on function public.crear_pago_saldo_preventa(uuid) to authenticated;

-- Cron: NO expuesta a anon/authenticated. Solo postgres/service_role la corren.
revoke all on function public.vencer_anticipos_preventa() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9) Programación con pg_cron (idempotente)
-- ----------------------------------------------------------------------------
-- Corre todos los días a las 09:00 (hora del servidor de la BD). Si pg_cron no
-- estuviera disponible en este entorno, el bloque NO falla la migración: la
-- función queda creada y el coordinador puede programarla a mano.
do $$
begin
  create extension if not exists pg_cron;

  -- Si ya existe el job con este nombre, lo quitamos para reprogramar limpio.
  if exists (select 1 from cron.job where jobname = 'vencer-anticipos-saskesita') then
    perform cron.unschedule('vencer-anticipos-saskesita');
  end if;

  perform cron.schedule(
    'vencer-anticipos-saskesita',
    '0 9 * * *',
    $cron$select public.vencer_anticipos_preventa();$cron$
  );
exception when others then
  -- pg_cron no disponible (o sin permisos): no abortamos la migración.
  raise notice 'pg_cron no disponible: programa vencer_anticipos_preventa() manualmente. Detalle: %', sqlerrm;
end $$;
