-- ============================================================================
-- Saskesita · 0010 · Endurecimiento (advisors de seguridad y rendimiento)
-- Aplicada en Supabase el 2026-06-09.
-- ============================================================================

-- SEGURIDAD ------------------------------------------------------------------

-- 1) Bucket público `productos`: quitar la política amplia de SELECT que permite
--    LISTAR todos los archivos. Las URLs públicas siguen funcionando (el bucket
--    es público y se sirve por /storage/v1/object/public/...).
drop policy if exists "productos_img_lectura_publica" on storage.objects;

-- 2) Funciones-trigger: NO deben ser llamables como API REST. Revocar EXECUTE.
revoke execute on function public.auto_confirmar_email() from anon, authenticated, public;
revoke execute on function public.crear_cliente_para_usuario() from anon, authenticated, public;

-- 3) Privilegio mínimo en funciones: solo crear_pedido / obtener_pedido_publico
--    / obtener_config_publica deben ser públicas (checkout de invitado).
revoke execute on function public.es_admin() from public, anon;
grant execute on function public.es_admin() to authenticated;
revoke execute on function public.canjear_puntos(int) from public, anon;
revoke execute on function public.validar_pago(uuid, boolean) from public, anon;
revoke execute on function public.ajustar_inventario(uuid, int, text, text) from public, anon;
revoke execute on function public.confirmar_pago_externo(text, text) from public, anon, authenticated;
grant execute on function public.confirmar_pago_externo(text, text) to service_role;

-- RENDIMIENTO ----------------------------------------------------------------

-- 4) Índices en llaves foráneas sin cubrir.
create index if not exists idx_movimientos_puntos_cliente on public.movimientos_puntos(cliente_id);
create index if not exists idx_movimientos_puntos_pedido on public.movimientos_puntos(pedido_id);
create index if not exists idx_movimientos_inventario_usuario_admin on public.movimientos_inventario(usuario_admin_id);
create index if not exists idx_saldos_a_favor_pedido_origen on public.saldos_a_favor(pedido_origen_id);
create index if not exists idx_membresias_cliente on public.membresias(cliente_id);

-- 5) RLS: envolver auth.uid() en (select auth.uid()) para evaluarlo una vez por
--    consulta y no por fila.
drop policy if exists cuenta_puntos_select_propia on public.cuenta_puntos;
create policy cuenta_puntos_select_propia on public.cuenta_puntos
  for select to authenticated
  using (exists (select 1 from clientes c
                 where c.id = cuenta_puntos.cliente_id and c.auth_user_id = (select auth.uid())));

drop policy if exists movimientos_puntos_select_propios on public.movimientos_puntos;
create policy movimientos_puntos_select_propios on public.movimientos_puntos
  for select to authenticated
  using (exists (select 1 from clientes c
                 where c.id = movimientos_puntos.cliente_id and c.auth_user_id = (select auth.uid())));

drop policy if exists saldos_select_propios on public.saldos_a_favor;
create policy saldos_select_propios on public.saldos_a_favor
  for select to authenticated
  using (exists (select 1 from clientes c
                 where c.id = saldos_a_favor.cliente_id and c.auth_user_id = (select auth.uid())));
