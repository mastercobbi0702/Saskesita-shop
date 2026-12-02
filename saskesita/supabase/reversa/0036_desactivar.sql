-- 0036 · Apagar «Pedido confiable»: reversa exacta de supabase/snippets/0036_activar.sql
-- (spec pedido confiable §2.2 y §11 «Reversa · Tienda»).
--
-- Orden si se vuelve a la tienda web vieja (runbook, «Reversa»):
--   1. Si la 0037 ya se aplicó: supabase/reversa/reversa-0037.sql (el panel viejo usa validar_pago).
--   2. Este archivo.
--   3. supabase/snippets/normalizar_anticipo_monto_fijo.sql.
--   4. Revertir el merge en main.
-- No toca los avisos ya encolados ni los datos: para detener los correos, la pausa del runbook.
-- Re-ejecutable.

do $$
begin
  grant execute on function public.crear_pedido(jsonb) to anon, authenticated;
  grant execute on function public.consumir_rate_limit(text, integer, integer) to anon, authenticated;
  grant execute on function public.obtener_pedido_publico(text, text) to anon, authenticated;
  grant execute on function public.crear_pago_saldo_preventa(uuid) to authenticated;

  -- Texto de 0002_rls.sql:223-249 (con nombres calificados).
  drop policy if exists comprobantes_select_propios on public.comprobantes;
  create policy comprobantes_select_propios
    on public.comprobantes for select
    to authenticated
    using (
      exists (
        select 1
        from public.pagos pg
        join public.pedidos pe on pe.id = pg.pedido_id
        join public.clientes c on c.id = pe.cliente_id
        where pg.id = comprobantes.pago_id
          and c.auth_user_id = (select auth.uid())
      )
    );

  drop policy if exists comprobantes_insert_propios on public.comprobantes;
  create policy comprobantes_insert_propios
    on public.comprobantes for insert
    to authenticated
    with check (
      exists (
        select 1
        from public.pagos pg
        join public.pedidos pe on pe.id = pg.pedido_id
        join public.clientes c on c.id = pe.cliente_id
        where pg.id = comprobantes.pago_id
          and c.auth_user_id = (select auth.uid())
      )
    );

  -- Texto de 0014_funcionalidad_preventa.sql:63-70.
  drop policy if exists comprobantes_insert_propio on storage.objects;
  create policy comprobantes_insert_propio on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'comprobantes'
      and (storage.foldername(name))[1] = auth.uid()::text
    );

  update public.configuracion
     set valor = valor || '{"activo": false}'::jsonb
   where clave = 'pedido_confiable';
  update public.configuracion
     set valor = valor || '{"bono_activo": false, "detector_retraso_activo": false}'::jsonb
   where clave = 'compensaciones_preventa';
end $$;

-- Informe (la última consulta).
select x.orden, x.chequeo, x.valor from (
  select 1 as orden, 'pedido_confiable' as chequeo,
         (select c.valor::text from public.configuracion c where c.clave = 'pedido_confiable') as valor
  union all
  select 2, 'compensaciones_preventa',
         (select c.valor::text from public.configuracion c where c.clave = 'compensaciones_preventa')
  union all
  select 3, 'permisos (anon | authenticated; crear_pago_saldo_preventa solo authenticated)',
         (select string_agg(f || ': ' || has_function_privilege('anon', f::regprocedure, 'execute')
                            || ' | ' || has_function_privilege('authenticated', f::regprocedure, 'execute'), '; ' order by f)
            from unnest(array['public.crear_pedido(jsonb)', 'public.consumir_rate_limit(text,integer,integer)',
                              'public.obtener_pedido_publico(text,text)', 'public.crear_pago_saldo_preventa(uuid)']) f)
  union all
  select 4, 'políticas viejas (deben ser 3)',
         (select count(*)::text from pg_policies p
           where p.policyname in ('comprobantes_insert_propios', 'comprobantes_select_propios', 'comprobantes_insert_propio'))
  union all
  select 5, 'cierre 0037 aplicado (si es true y vuelves a la tienda vieja, corre antes reversa-0037.sql)',
         (not has_function_privilege('authenticated', 'public.validar_pago(uuid,boolean)', 'execute'))::text
) x
order by x.orden;
