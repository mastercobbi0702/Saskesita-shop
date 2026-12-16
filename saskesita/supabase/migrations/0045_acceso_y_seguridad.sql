-- ============================================================================
-- Saskesita · 0045 · Acceso y seguridad (plan «antes de encender», bloque B1)
-- ----------------------------------------------------------------------------
-- §1 · Qué lee y qué escribe cada rol del personal (FX-11/1-4, F10/7, P-14 y
-- Aviso de privacidad §8: «comprobantes… solo los ve el personal que revisa
-- pagos»). Hasta la 0044, las políticas `*_admin_all` de 0005, 0024 y 0038 y
-- las de Storage de 0009 usaban es_admin(): la auxiliar y el almacén podían,
-- por REST, crear cupones, subir puntos, cambiar precios y existencias, leer
-- los datos de todas las clientas, y el almacén leía pagos y comprobantes.
--   §1a Catálogo: lo LEE todo el personal (el almacén lo usa en Inventario) y
--       lo ESCRIBE solo la administradora.
--   §1b Cupones, promociones y membresías: solo la administradora. Boletín
--       (`suscriptores`): la administradora lee y borra; el alta va solo por la
--       RPC suscribir_boletin (SECURITY DEFINER), así que nadie inserta ni
--       cambia directo, y anon pierde todo permiso sobre la tabla.
--   §1c Datos personales y dinero de las clientas: solo los LEE la
--       administradora; nadie del personal escribe directo (RPC y triggers
--       SECURITY DEFINER).
--   §1d Pedidos y revisión de pagos: administradora y auxiliar. La única
--       escritura es UPDATE de pedidos, que _pedidos_escritura_directa (0037)
--       acota a estado en la matriz, paquetería y guía. Sin INSERT ni DELETE.
--   §1e Fotos del catálogo: sube, cambia y borra solo la administradora.
-- Se conservan los nombres `T_admin_all` (las pruebas los buscan por nombre).
-- No se redefine ninguna función; version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0045.sql
-- Guía: docs/runbooks/antes-de-encender.md §0045
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null then
    raise exception 'Falta la 0036: aplícala antes';
  end if;
  if to_regclass('public.fabricantes') is null then
    raise exception 'Falta la 0038: aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejaron la 0042 y la fase 5.
  if to_regprocedure('public.tareas_hoy()') is null then
    raise exception 'Falta la 0042 (tareas_hoy): aplícala antes';
  end if;
  if to_regprocedure('public.preventa_resumen(uuid[])') is null then
    raise exception 'Falta el script de la fase 5 (preventa_resumen)';
  end if;
end $$;

-- §1a · Catálogo: lo LEE todo el personal; lo ESCRIBE solo la administradora.
do $$ declare t text; begin
  foreach t in array array['categorias','productos','variantes','inventario','fabricantes','franquicias'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.es_admin()))',
      t || '_admin_all', t);
    execute format('drop policy if exists %I on public.%I', t || '_escribe_administradora', t);
    execute format(
      'create policy %I on public.%I for all to authenticated '
      'using ((select public.es_administradora())) with check ((select public.es_administradora()))',
      t || '_escribe_administradora', t);
  end loop;
end $$;

-- §1b · Promociones: solo la administradora (lee y escribe).
do $$ declare t text; begin
  foreach t in array array['cupones','promociones','reglas_descuento','membresias'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated '
      'using ((select public.es_administradora())) with check ((select public.es_administradora()))',
      t || '_admin_all', t);
  end loop;
end $$;

-- §1b · Boletín: la administradora lee y borra; el alta solo por suscribir_boletin.
drop policy if exists suscriptores_admin_all on public.suscriptores;
drop policy if exists suscriptores_lee_administradora on public.suscriptores;
create policy suscriptores_lee_administradora on public.suscriptores
  for select to authenticated using ((select public.es_administradora()));
drop policy if exists suscriptores_borra_administradora on public.suscriptores;
create policy suscriptores_borra_administradora on public.suscriptores
  for delete to authenticated using ((select public.es_administradora()));
revoke all on public.suscriptores from anon;
revoke insert, update on public.suscriptores from authenticated;

-- §1c · Datos personales y dinero de las clientas: solo los LEE la administradora.
do $$ declare t text; begin
  foreach t in array array['clientes','direcciones','cuenta_puntos','movimientos_puntos','saldos_a_favor'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.es_administradora()))',
      t || '_admin_all', t);
  end loop;
end $$;

-- §1d · Pedidos y revisión de pagos: administradora y auxiliar.
drop policy if exists pedidos_admin_all on public.pedidos;
create policy pedidos_admin_all on public.pedidos for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
drop policy if exists pedidos_update_personal on public.pedidos;
create policy pedidos_update_personal on public.pedidos for update to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])))
  with check ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
do $$ declare t text; begin
  foreach t in array array['pagos','pedido_items','comprobantes'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using ((select public.es_personal(''{administradora,auxiliar}''::public.rol_admin[])))',
      t || '_admin_all', t);
  end loop;
end $$;
drop policy if exists auditoria_pedidos_select_admin on public.auditoria_pedidos;
create policy auditoria_pedidos_select_admin on public.auditoria_pedidos for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
drop policy if exists mp_eventos_webhook_select_admin on public.mp_eventos_webhook;
create policy mp_eventos_webhook_select_admin on public.mp_eventos_webhook for select to authenticated
  using ((select public.es_administradora()));

-- §1e · Fotos del catálogo: sube, cambia y borra solo la administradora.
drop policy if exists "productos_img_admin_insert" on storage.objects;
create policy "productos_img_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'productos' and (select public.es_administradora()));
drop policy if exists "productos_img_admin_update" on storage.objects;
create policy "productos_img_admin_update" on storage.objects for update to authenticated
  using (bucket_id = 'productos' and (select public.es_administradora()))
  with check (bucket_id = 'productos' and (select public.es_administradora()));
drop policy if exists "productos_img_admin_delete" on storage.objects;
create policy "productos_img_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'productos' and (select public.es_administradora()));

notify pgrst, 'reload schema';
commit;
