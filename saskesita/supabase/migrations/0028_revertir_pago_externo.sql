-- ============================================================================
-- 0028 · C-008: reversión de un pago de Mercado Pago reembolsado / con
--        contracargo / cancelado (hallazgo de auditoría, severidad alta)
-- ============================================================================
-- PROBLEMA: el webhook solo reaccionaba a `status = approved`. Cuando MP
-- notificaba un reembolso, contracargo o cancelación (mismo paymentId, otro
-- status), el pedido quedaba 'pagado' y el stock descontado: mercancía perdida.
--
-- FIX: función SECURITY DEFINER que revierte un pago YA APROBADO — la llama el
-- webhook (service_role). Reusa el MISMO patrón idempotente de reposición de
-- stock que `cancelar_pedido` (motivo 'ajuste', restando reposiciones previas
-- para no reponer dos veces), marca el pago 'rechazado' y el pedido 'cancelado'.
--
-- IDEMPOTENCIA: solo actúa si el pago está 'aprobado' y el pedido no está ya
-- 'cancelado'. Una segunda notificación del mismo reembolso es un no-op. El
-- `for update` serializa notificaciones concurrentes.
--
-- ALCANCE: reversión TOTAL (reembolso completo, contracargo, cancelación). El
-- reembolso PARCIAL lo filtra el webhook y NO llega aquí (requiere criterio de
-- negocio); se marca para revisión manual.
-- ============================================================================

create or replace function public.revertir_pago_externo(p_numero text, p_referencia text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido uuid;
  v_estado_pedido estado_pedido;
  v_pago_id uuid;
  v_estado_pago estado_pago;
  r record;
begin
  select id, estado into v_pedido, v_estado_pedido from pedidos where numero = p_numero;
  if v_pedido is null then return jsonb_build_object('ok', false, 'error', 'PEDIDO_INEXISTENTE'); end if;

  -- Pago de Mercado Pago del pedido, con lock para serializar reintentos.
  select id, estado into v_pago_id, v_estado_pago
    from pagos
   where pedido_id = v_pedido and tipo = 'mercadopago'::metodo_pago
   order by creado_en desc
   limit 1
   for update;
  if v_pago_id is null then return jsonb_build_object('ok', false, 'error', 'SIN_PAGO'); end if;

  -- IDEMPOTENCIA: solo se revierte un pago APROBADO cuyo pedido no esté ya
  -- cancelado. Cualquier otra cosa (ya revertido) es un no-op.
  if v_estado_pago <> 'aprobado' or v_estado_pedido = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_revertido', true);
  end if;

  update pagos set estado = 'rechazado' where id = v_pago_id;

  -- Repone el stock vendido: lo descontado por 'venta_web' menos lo ya repuesto
  -- por ajustes previos (de una cancelación o de otra reversión), para no
  -- reponer dos veces. Mismo cálculo que cancelar_pedido.
  for r in
    select mi.variante_id,
           -sum(mi.delta) filter (where mi.motivo = 'venta_web')
             - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                 and mi.nota in ('reposicion_cancelacion', 'reposicion_reembolso')), 0) as a_reponer
      from movimientos_inventario mi
      where mi.pedido_id = v_pedido and mi.variante_id is not null
      group by mi.variante_id
  loop
    if coalesce(r.a_reponer, 0) > 0 then
      perform 1 from inventario where variante_id = r.variante_id for update;
      update inventario set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
        where variante_id = r.variante_id;
      insert into movimientos_inventario(variante_id, delta, motivo, pedido_id, nota)
        values (r.variante_id, r.a_reponer, 'ajuste', v_pedido, 'reposicion_reembolso');
    end if;
  end loop;

  update pedidos
     set estado = 'cancelado',
         motivo_cancelacion = 'Reembolso/contracargo de Mercado Pago',
         cancelado_en = now()
   where id = v_pedido;

  return jsonb_build_object('ok', true, 'referencia', p_referencia);
end;
$$;

revoke all on function public.revertir_pago_externo(text, text) from public, anon, authenticated;
grant execute on function public.revertir_pago_externo(text, text) to service_role;
