-- ============================================================================
-- Saskesita · 0012 · Pago seguro (endurecimiento de validar_pago)
-- ----------------------------------------------------------------------------
-- Endurece la aprobación manual de pagos (transferencia bancaria) para cerrar
-- tres huecos detectados en auditoría:
--
--   1) IDEMPOTENCIA: si el pago YA está aprobado no se vuelve a descontar
--      inventario. Evita el doble descuento si coincide con confirmar_pago_externo
--      (webhook de Mercado Pago) o con un doble clic en el panel.
--   2) SOLO TRANSFERENCIA MANUAL: esta función solo aprueba pagos
--      `transferencia_manual`. Los de Mercado Pago los confirma el webhook y los
--      de contra entrega se confirman al entregar; aprobarlos aquí descontaría
--      stock antes de cobrar.
--   3) ANTI-SOBREVENTA: al descontar se toma `FOR UPDATE` sobre la fila de
--      inventario y se verifica que haya stock suficiente CON el lock tomado;
--      si no alcanza, aborta la transacción (no deja stock negativo en silencio).
--
-- Conserva el chequeo `es_admin()` y los GRANTs equivalentes a 0005/0010.
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
-- ============================================================================

create or replace function public.validar_pago(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido       uuid;
  v_tipo         public.metodo_pago;
  v_estado_pago  public.estado_pago;
  v_stock        int;
  r              record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- Tomamos el pago con lock para serializar aprobaciones concurrentes del
  -- mismo pago (evita carreras entre dos validaciones simultáneas).
  select pedido_id, tipo, estado
    into v_pedido, v_tipo, v_estado_pago
    from public.pagos where id = p_pago_id
    for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;

  -- Esta bandeja solo valida transferencias manuales. El resto se confirma por
  -- otra vía (webhook / contra entrega) y no debe descontar stock aquí.
  if v_tipo <> 'transferencia_manual' then
    raise exception 'METODO_NO_VALIDABLE_MANUALMENTE';
  end if;

  if aprobar then
    -- IDEMPOTENCIA: si ya está aprobado, no volver a descontar inventario.
    if v_estado_pago = 'aprobado' then
      return jsonb_build_object('ok', true, 'ya_aprobado', true);
    end if;

    update public.pagos set estado = 'aprobado' where id = p_pago_id;

    -- Descuento de inventario de los renglones que NO son preventa, con lock y
    -- verificación de stock suficiente para evitar sobreventa por concurrencia.
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = false and variante_id is not null
    loop
      -- FOR UPDATE: bloquea la fila de inventario hasta el commit; cualquier otra
      -- aprobación/ajuste que toque esta variante espera su turno.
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

    update public.pedidos set estado = case
      when exists (select 1 from public.pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::public.estado_pedido
      else 'pagado'::public.estado_pedido end
    where id = v_pedido;
  else
    update public.pagos set estado = 'rechazado' where id = p_pago_id;
    update public.pedidos set estado = 'pendiente_pago' where id = v_pedido;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- GRANTs equivalentes a 0005/0010: solo el admin autenticado puede ejecutarla.
revoke execute on function public.validar_pago(uuid, boolean) from public, anon;
grant execute on function public.validar_pago(uuid, boolean) to authenticated;
