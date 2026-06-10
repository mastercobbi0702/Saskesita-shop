-- ============================================================================
-- Saskesita · 0008 · Confirmar pago externo (Mercado Pago / SPEI)
-- ----------------------------------------------------------------------------
-- La llama SOLO el servidor con service_role, tras verificar el pago contra la
-- API de Mercado Pago (webhook). Idempotente: si el pago ya está aprobado, no
-- vuelve a descontar inventario. EXECUTE concedido únicamente a service_role.
-- Aplicada en Supabase el 2026-06-09 (recuperada al repo el 2026-06-11).
-- ============================================================================

create or replace function public.confirmar_pago_externo(p_numero text, p_referencia text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_pedido uuid; v_pago_id uuid; v_estado_pago estado_pago; r record;
begin
  select id into v_pedido from pedidos where numero = p_numero;
  if v_pedido is null then return jsonb_build_object('ok', false, 'error', 'PEDIDO_INEXISTENTE'); end if;

  select id, estado into v_pago_id, v_estado_pago from pagos where pedido_id = v_pedido order by creado_en desc limit 1;
  if v_pago_id is null then return jsonb_build_object('ok', false, 'error', 'SIN_PAGO'); end if;
  if v_estado_pago = 'aprobado' then return jsonb_build_object('ok', true, 'ya_aprobado', true); end if;

  update pagos set estado = 'aprobado', referencia_externa = coalesce(p_referencia, referencia_externa) where id = v_pago_id;

  for r in select variante_id, cantidad from pedido_items
           where pedido_id = v_pedido and es_preventa = false and variante_id is not null
  loop
    update inventario set stock_actual = greatest(0, stock_actual - r.cantidad), actualizado_en = now() where variante_id = r.variante_id;
    insert into movimientos_inventario(variante_id, delta, motivo, pedido_id) values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
  end loop;

  update pedidos set estado = case
    when exists (select 1 from pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::estado_pedido
    else 'pagado'::estado_pedido end
  where id = v_pedido;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.confirmar_pago_externo(text, text) from public;
grant execute on function public.confirmar_pago_externo(text, text) to service_role;
