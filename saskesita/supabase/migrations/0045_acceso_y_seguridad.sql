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
-- §2 · soy_personal() (F2/9): ¿la sesión es del personal activo? Decide a
-- dónde va alguien al entrar (/panel o /cuenta) sin mirar el nivel aal; antes
-- se leía usuarios_admin con RLS es_admin(), que en aal1 con factor da falso y
-- mandaba al personal con 2FA a /cuenta. Nunca da permisos.
-- §3 · «Mis direcciones» (FX-12/1-2, F8/5, PANT-CUENTA/5): «Mis datos» decía
-- «Se guardarán al usarlas en tu próxima compra», pero nada escribía en
-- `direcciones`. El trigger trg_pedidos_guardar_direccion guarda el domicilio
-- de cada compra con cuenta (no los puntos de entrega), sin duplicados y hasta
-- 10; la clienta lo quita con «Quitar» (RLS direcciones_delete_propias, 0002).
-- No se redefine ninguna función existente; version_esquema() sigue en 36.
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

-- §2 · ¿La sesión es de alguien del personal activo? Sin mirar el nivel aal:
--      sirve para decidir a dónde mandar a alguien al entrar, nunca para dar
--      permisos. Las políticas siguen con es_admin/es_personal, que sí exigen
--      aal2 cuando hay factor.
create or replace function public.soy_personal()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.usuarios_admin ua
                     where ua.auth_user_id = (select auth.uid()) and ua.activo) $$;
revoke all on function public.soy_personal() from public, anon, authenticated, service_role;
grant execute on function public.soy_personal() to authenticated, service_role;

-- §3 · «Mis direcciones»: una compra con cuenta guarda su domicilio (no los
--      puntos de entrega). Sin duplicados (calle sin mayúsculas ni espacios de
--      sobra, y cp), máximo 10, la primera queda como principal. Nunca tumba una
--      compra: si falta un dato, no guarda (los NOT NULL de `direcciones`,
--      0001:160-171, quedan cubiertos; no tiene CHECK). No toca crear_pedido y
--      no rellena pedidos viejos. Dos compras simultáneas de la misma clienta
--      pueden dejar un duplicado: es inofensivo y se acepta.
--      Llaves de `pedidos.direccion_envio` que lee, tal como las arma
--      crear_pedido (vigente en 0040: `payload->'direccion'` en la línea 203;
--      exige calle, ciudad y cp y rellena nombre_destinatario en 261-262) con
--      lo que manda crearPedidoAction (src/lib/datos/acciones-pedido.ts):
--        nombre_destinatario, calle, ciudad, estado, cp, telefono y punto_entrega.
--      Si un bloque posterior (B2) cambia esas llaves, debe redefinir esta
--      función en su migración, partiendo de esta definición.
create or replace function public._pedidos_guardar_direccion()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  d jsonb := new.direccion_envio;
  v_calle  text := btrim(coalesce(d->>'calle', ''));
  v_ciudad text := btrim(coalesce(d->>'ciudad', ''));
  v_estado text := btrim(coalesce(d->>'estado', ''));
  v_cp     text := btrim(coalesce(d->>'cp', ''));
  v_nombre text := btrim(coalesce(d->>'nombre_destinatario', ''));
  v_total  int;
begin
  if jsonb_typeof(d) is distinct from 'object' or btrim(coalesce(d->>'punto_entrega', '')) <> ''
     or v_calle = '' or v_ciudad = '' or v_estado = '' or v_cp = '' or v_nombre = '' then
    return null;
  end if;
  if exists (select 1 from public.direcciones x
              where x.cliente_id = new.cliente_id
                and lower(btrim(x.calle)) = lower(v_calle) and btrim(x.cp) = v_cp) then
    return null;
  end if;
  select count(*) into v_total from public.direcciones x where x.cliente_id = new.cliente_id;
  if v_total >= 10 then
    return null;
  end if;
  insert into public.direcciones (cliente_id, nombre_destinatario, calle, ciudad, estado, cp, telefono, es_principal)
  values (new.cliente_id, v_nombre, v_calle, v_ciudad, v_estado, v_cp,
          nullif(btrim(coalesce(d->>'telefono', '')), ''), v_total = 0);
  return null;
end;
$$;
revoke all on function public._pedidos_guardar_direccion() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedidos_guardar_direccion on public.pedidos;
create trigger trg_pedidos_guardar_direccion after insert on public.pedidos
  for each row when (new.cliente_id is not null and new.direccion_envio is not null)
  execute function public._pedidos_guardar_direccion();

notify pgrst, 'reload schema';
commit;
