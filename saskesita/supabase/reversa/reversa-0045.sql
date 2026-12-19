-- Reversa de 0045 (plan «antes de encender», B1). Devuelve las políticas y los
-- permisos que eran vigentes antes de la 0045:
-- - §1: las `*_admin_all` de 0005, 0024 y 0038 a FOR ALL con es_admin(); las de
--   0036 §1.7, 0017 y 0019 a SELECT con es_admin(); las de Storage a como las
--   dejó la 0009. Borra las `*_escribe_administradora` del catálogo,
--   `pedidos_update_personal` y las dos de `suscriptores`, y regresa los
--   permisos de `suscriptores` a anon y authenticated.
-- - §2: borra soy_personal() (no existía antes de la 0045).
-- - §3: borra el trigger trg_pedidos_guardar_direccion y su función. Las
--   direcciones ya guardadas se quedan: son datos de la clienta.
-- Primero se revierte el código y después esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0045
begin;
set local lock_timeout = '5s';

-- §1a y §1c (0005:64-79 y 0038:75,77): FOR ALL con es_admin().
do $$ declare t text; begin
  foreach t in array array[
    'categorias','productos','variantes','inventario','clientes','direcciones','pedidos',
    'cuenta_puntos','movimientos_puntos','promociones','cupones','reglas_descuento','membresias',
    'fabricantes','franquicias'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())',
      t || '_admin_all', t);
  end loop;
  foreach t in array array['categorias','productos','variantes','inventario','fabricantes','franquicias'] loop
    execute format('drop policy if exists %I on public.%I', t || '_escribe_administradora', t);
  end loop;
end $$;
drop policy if exists pedidos_update_personal on public.pedidos;

-- §1b · Boletín (0024:22-26).
drop policy if exists suscriptores_lee_administradora on public.suscriptores;
drop policy if exists suscriptores_borra_administradora on public.suscriptores;
drop policy if exists suscriptores_admin_all on public.suscriptores;
create policy suscriptores_admin_all on public.suscriptores
  for all to authenticated
  using (public.es_admin())
  with check (public.es_admin());
grant all on public.suscriptores to anon;
grant insert, update on public.suscriptores to authenticated;

-- §1c y §1d · Solo lectura con es_admin() (0036:574-585).
do $$ declare t text; begin
  foreach t in array array['pagos','pedido_items','saldos_a_favor','comprobantes'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.es_admin())',
      t || '_admin_all', t);
  end loop;
end $$;

-- 0017:209-212.
drop policy if exists auditoria_pedidos_select_admin on public.auditoria_pedidos;
create policy auditoria_pedidos_select_admin on public.auditoria_pedidos
  for select to authenticated
  using (public.es_admin());

-- 0019:43-46.
drop policy if exists mp_eventos_webhook_select_admin on public.mp_eventos_webhook;
create policy mp_eventos_webhook_select_admin on public.mp_eventos_webhook
  for select to authenticated
  using (public.es_admin());

-- §1e · Storage (0009:25-37).
drop policy if exists "productos_img_admin_insert" on storage.objects;
create policy "productos_img_admin_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and public.es_admin());
drop policy if exists "productos_img_admin_update" on storage.objects;
create policy "productos_img_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'productos' and public.es_admin())
  with check (bucket_id = 'productos' and public.es_admin());
drop policy if exists "productos_img_admin_delete" on storage.objects;
create policy "productos_img_admin_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and public.es_admin());

-- §2 · soy_personal() es nueva de la 0045.
drop function if exists public.soy_personal();

-- §3 · «Mis direcciones» es nueva de la 0045 (las filas guardadas se quedan).
drop trigger if exists trg_pedidos_guardar_direccion on public.pedidos;
drop function if exists public._pedidos_guardar_direccion();

notify pgrst, 'reload schema';
commit;
