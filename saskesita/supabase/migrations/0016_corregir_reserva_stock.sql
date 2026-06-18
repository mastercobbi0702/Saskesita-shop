-- ============================================================================
-- Saskesita · 0016 · PAY-01 (CRÍTICO) · confirmar_pago_externo libera la reserva
-- ----------------------------------------------------------------------------
-- BUG (PAY-01): tras 0015 (reserva temporal de stock), `confirmar_pago_externo`
-- —la función que el webhook de Mercado Pago / SPEI llama con service_role al
-- aprobar un pago externo— quedó DESINCRONIZADA con el modelo de reserva. Su
-- versión viva (0008) solo descuenta `stock_actual` pero NO libera la reserva:
--
--     update inventario set stock_actual = greatest(0, stock_actual - r.cantidad), ...
--
-- Como al CREAR el pedido (crear_pedido, 0015) se incrementa `stock_reservado`
-- y aquí NUNCA se decrementaba, la unidad quedaba contada DOS VECES: una como
-- vendida (stock_actual baja) y otra como reservada (stock_reservado no baja).
-- El stock DISPONIBLE = stock_actual - stock_reservado caía el DOBLE de lo
-- debido y la reserva quedaba "colgada" para siempre, bloqueando ventas futuras
-- de esa variante. validar_pago (0015) sí lo hace bien; confirmar_pago_externo
-- se quedó atrás.
--
-- CORRECCIÓN: el UPDATE de inventario del loop de renglones NO preventa pasa a
-- MATERIALIZAR la reserva igual que validar_pago (0015): descuenta stock_actual
-- Y libera stock_reservado en la MISMA transacción (greatest(0, ...) para no
-- quedar negativo). Todo lo demás IDÉNTICO a la versión viva (0008):
--   · corto-circuito idempotente (si el pago ya está 'aprobado' → ya_aprobado)
--     ANTES del loop, para no descontar inventario dos veces;
--   · security definer, set search_path = public;
--   · el revoke/grant a service_role al final.
--
-- Al final, un bloque de SANEAMIENTO COMENTADO (no se ejecuta) que recalcula el
-- stock_reservado REAL a partir de las reservas legítimas aún sin materializar,
-- para corregir las reservas ya colgadas por este bug.
--
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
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
    -- PAY-01: la unidad RESERVADA al crear el pedido pasa a VENDIDA: descontamos
    -- stock_actual Y liberamos stock_reservado en la misma transacción, igual que
    -- validar_pago (0015). Sin esto la reserva quedaba colgada (doble conteo).
    update inventario set stock_actual = greatest(0, stock_actual - r.cantidad),
      stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
      where variante_id = r.variante_id;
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

-- ----------------------------------------------------------------------------
-- SANEAMIENTO (COMENTADO — NO se ejecuta automáticamente)
-- ----------------------------------------------------------------------------
-- Las aprobaciones de pago externo ocurridas ANTES de este fix dejaron reservas
-- colgadas (stock_reservado inflado): la venta se materializó en stock_actual
-- pero la reserva nunca se liberó. Este bloque RECALCULA stock_reservado para
-- TODAS las variantes como la SUMA de las reservas LEGÍTIMAS aún sin
-- materializar — es decir, las cantidades de pedido_items NO preventa de pedidos
-- todavía SIN pagar (estados 'pendiente_pago', 'por_validar', 'preventa_anticipo').
-- Cualquier reserva que NO corresponda a un pedido vivo en esos estados se borra.
--
-- IMPORTANTE: revisar en STAGING antes de correrlo en producción y, de
-- preferencia, ejecutarlo en una ventana sin checkouts en curso (toma lock de
-- las filas de inventario). Es seguro y NO altera stock_actual ni el historial:
-- solo reescribe el contador de reserva al valor real.
--
-- do $$
-- begin
--   update public.inventario inv
--      set stock_reservado = coalesce(res.reservado, 0),
--          actualizado_en  = now()
--     from (
--       select v.id as variante_id,
--              coalesce(sum(pi.cantidad) filter (
--                where pe.estado in ('pendiente_pago','por_validar','preventa_anticipo')
--                  and pi.es_preventa = false
--              ), 0) as reservado
--         from public.variantes v
--         left join public.pedido_items pi on pi.variante_id = v.id
--         left join public.pedidos pe       on pe.id = pi.pedido_id
--        group by v.id
--     ) res
--    where inv.variante_id = res.variante_id
--      and inv.stock_reservado is distinct from coalesce(res.reservado, 0);
--
--   -- Tras recalcular, ninguna variante debería violar el invariante
--   -- stock_reservado <= stock_actual; si alguna lo hiciera, revisar a mano.
--   raise notice 'Saneamiento de stock_reservado completado.';
-- end $$;
