-- ============================================================================
-- 0027 · C-002: cerrojo contra el doble descuento de inventario en
--        confirmar_pago_externo (hallazgo de auditoría, severidad alta)
-- ============================================================================
-- PROBLEMA: la versión de 0022 leía el pago a confirmar SIN `for update`. El
-- corto-circuito idempotente `if v_estado_pago = 'aprobado' then return` es un
-- check-then-act: bajo READ COMMITTED, dos notificaciones/reintentos concurrentes
-- de Mercado Pago para el mismo pago leen ambos `estado = 'pendiente'`, pasan el
-- check y descuentan el inventario DOS veces (e insertan dos movimientos
-- 'venta_web'), corrompiendo el stock y la auditoría append-only (0017).
--
-- FIX: tomar el lock de la fila del pago con `for update` ANTES del check, igual
-- que hace validar_pago. La segunda transacción concurrente espera al commit de
-- la primera, luego relee `estado = 'aprobado'` y devuelve `ya_aprobado` sin
-- volver a descontar. Cuerpo idéntico al de 0022 salvo esa única línea.
--
-- Nota: `for update` es compatible con `order by ... limit 1` (bloquea la fila
-- efectivamente seleccionada). No cambia la firma ni los GRANTs.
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

  -- PAY-04: el webhook es de Mercado Pago → confirmamos el pago de MP, no "el
  -- último por fecha" (que en preventa multi-pago podía ser el equivocado).
  -- Preferimos un pago MP aún no aprobado; si todos están aprobados, el corto-
  -- circuito idempotente de abajo devuelve ya_aprobado.
  -- C-002: `for update` serializa las notificaciones concurrentes del mismo pago.
  select id, estado into v_pago_id, v_estado_pago
    from pagos
   where pedido_id = v_pedido and tipo = 'mercadopago'::metodo_pago
   order by (estado <> 'aprobado'::estado_pago) desc, creado_en desc
   limit 1
   for update;
  if v_pago_id is null then return jsonb_build_object('ok', false, 'error', 'SIN_PAGO'); end if;
  if v_estado_pago = 'aprobado' then return jsonb_build_object('ok', true, 'ya_aprobado', true); end if;

  update pagos set estado = 'aprobado', referencia_externa = coalesce(p_referencia, referencia_externa) where id = v_pago_id;

  for r in select variante_id, cantidad from pedido_items
           where pedido_id = v_pedido and es_preventa = false and variante_id is not null
  loop
    -- PAY-01: la unidad RESERVADA al crear el pedido pasa a VENDIDA.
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
