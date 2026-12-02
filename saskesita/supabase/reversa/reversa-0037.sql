-- Reversa de 0037 (spec pedido confiable §11 «Reversa · 0037»): devuelve los permisos, la
-- política de Storage anterior y la rama de compatibilidad de la escritura directa.
-- Solo con el respaldo del Paso 0.1 a la mano. Si además se vuelve a la tienda web vieja,
-- después va supabase/reversa/0036_desactivar.sql (runbook, «Reversa»). Re-ejecutable.
begin;
set local lock_timeout = '5s';

grant execute on function public.validar_pago(uuid, boolean) to authenticated;
grant execute on function public.validar_pago_saldo(uuid, boolean) to authenticated;
grant execute on function public.cancelar_pedido(uuid, text) to authenticated;
grant execute on function public.registrar_pago_efectivo(uuid) to authenticated;

-- Texto de 0014_funcionalidad_preventa.sql:82-85.
drop policy if exists comprobantes_select_admin on storage.objects;
create policy comprobantes_select_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'comprobantes' and public.es_admin());

-- Definición de 0036_pedido_confiable.sql (3a), copiada byte a byte.
create or replace function public._pedidos_escritura_directa()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paso   text;
  v_activo boolean;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (to_jsonb(new) - array['estado','paqueteria','guia_tracking'])
     is distinct from (to_jsonb(old) - array['estado','paqueteria','guia_tracking']) then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  if new.estado is distinct from old.estado then
    v_paso := old.estado::text || '>' || new.estado::text;
    if v_paso = any (array['pagado>en_preparacion', 'pagado>enviado', 'en_preparacion>enviado',
                           'enviado>en_reparto', 'enviado>entregado', 'en_reparto>entregado']) then
      return new;
    end if;
    if new.metodo_pago = 'contra_entrega'
       and v_paso = any (array['pagado>entregado', 'en_preparacion>entregado']) then
      return new;
    end if;
    -- Compatibilidad con el formulario viejo de guía (acciones-envios.ts:148-155),
    -- solo con la tienda apagada; la quita 0037. El personal lee configuracion por RLS.
    select coalesce((c.valor ->> 'activo')::boolean, false) into v_activo
      from public.configuracion c where c.clave = 'pedido_confiable';
    if v_paso = 'en_reparto>enviado' and not coalesce(v_activo, false) then
      return new;
    end if;
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_escritura_directa() from public, anon, authenticated, service_role;

commit;
