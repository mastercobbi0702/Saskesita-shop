-- 0037 · Cierre de «Pedido confiable» (spec pedido confiable §2.3; mapa §4.2).
--
-- En producción se aplica en el Paso 8 del runbook docs/runbooks/0036-pedido-confiable.md,
-- a las 48–72 h de un encendido estable, con el respaldo del Paso 0.1 y la 2FA de quien revisa.
-- Reversa: supabase/reversa/reversa-0037.sql.
-- Re-ejecutable. Antes de cambiar nada comprueba I1; si falla, aborta y no cambia nada.
begin;
set local lock_timeout = '5s';

-- 1 · Aserción I1 (spec §1.7): un pedido está en por_validar ⟺ tiene un comprobante en
--     revisión sobre un pago pendiente sin cerrar. Los tardíos viven en pedidos cancelados.
--     El cargo envio_extra no cuenta: su comprobante deja al pedido en preventa_anticipo.
do $$
declare
  v_rotos text;
begin
  select string_agg(x.numero || ' (' || x.estado || ')', ', ' order by x.numero) into v_rotos
    from (select pe.numero, pe.estado::text as estado,
                 pe.estado = 'por_validar' as dice_en_revision,
                 exists (select 1
                           from public.comprobantes co
                           join public.pagos g on g.id = co.pago_id
                          where g.pedido_id = pe.id and g.estado = 'pendiente' and g.cerrado_en is null
                            and g.concepto <> 'envio_extra' -- nunca mueve al pedido a por_validar (0036)
                            and co.estado_revision = 'en_revision') as tiene_ronda
            from public.pedidos pe
           where pe.estado <> 'cancelado') x
   where x.dice_en_revision <> x.tiene_ronda;
  if v_rotos is not null then
    raise exception 'I1_ROTA: %', v_rotos
      using hint = 'Revisa esos pedidos con supabase/snippets/invariantes_pedido_confiable.sql, corrígelos y vuelve a aplicar.';
  end if;
end $$;

-- 2 · El panel solo llega a estas funciones por sus envoltorios con rol (aprobar_revision,
--     rechazar_revision, cancelar_pedido_panel, registrar_pago_contra_entrega…), que las
--     llaman como postgres.
revoke execute on function public.validar_pago(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.validar_pago_saldo(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.cancelar_pedido(uuid, text) from public, anon, authenticated;
revoke execute on function public.registrar_pago_efectivo(uuid) from public, anon, authenticated;

-- 3 · Almacén deja de leer comprobantes en Storage (antes: es_admin(), 0014:82-85).
drop policy if exists comprobantes_select_admin on storage.objects;
create policy comprobantes_select_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'comprobantes'
         and public.es_personal('{administradora,auxiliar}'::public.rol_admin[]));

-- 4 · Escritura directa sin la rama de compatibilidad (en_reparto → enviado, spec §1.1).
--     SECURITY INVOKER a propósito: mira current_user. Dentro de una RPC SECURITY DEFINER
--     current_user es postgres y el webhook entra como service_role: ninguno se ve afectado.
create or replace function public._pedidos_escritura_directa()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paso   text;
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
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_escritura_directa() from public, anon, authenticated, service_role;

commit;
