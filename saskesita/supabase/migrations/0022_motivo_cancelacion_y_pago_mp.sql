-- ============================================================================
-- Saskesita · 0022 · SEC-03 (persistir motivo de cancelación) + PAY-04
-- ----------------------------------------------------------------------------
-- SEC-03: `cancelar_pedido` recibía `p_motivo` pero lo DESCARTABA. Ahora se
--   persiste el motivo + el actor (auth.uid()) + la fecha, para trazabilidad
--   legal de las bajas. Idéntica a 0015 en lo demás (libera reserva o repone).
--
-- PAY-04: `confirmar_pago_externo` (lo llama el webhook de Mercado Pago) elegía
--   "el último pago por fecha" SIN distinguir método. En preventa con varios
--   pagos (anticipo + saldo) podía tocar el pago equivocado y `pagos_mp_sin_
--   confirmar()` dar falsos positivos. Ahora acota la selección al pago de
--   Mercado Pago, prefiriendo el que esté pendiente. Conserva INTACTA la
--   corrección PAY-01 (al pagar, baja stock_actual Y libera stock_reservado).
--
-- Todo idempotente y NO destructivo. Aplica el coordinador en local y prod.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) SEC-03 · columnas de baja lógica en pedidos (idempotentes)
-- ----------------------------------------------------------------------------
alter table public.pedidos add column if not exists motivo_cancelacion text;
alter table public.pedidos add column if not exists cancelado_por uuid;
alter table public.pedidos add column if not exists cancelado_en timestamptz;
comment on column public.pedidos.motivo_cancelacion is
  'Motivo registrado al cancelar el pedido (SEC-03).';
comment on column public.pedidos.cancelado_por is
  'auth.uid() del administrador que canceló el pedido (SEC-03).';

-- ----------------------------------------------------------------------------
-- 2) cancelar_pedido: igual que 0015 pero PERSISTE motivo + actor + fecha
-- ----------------------------------------------------------------------------
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  r        record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select estado into v_estado from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  -- IDEMPOTENCIA: si ya está cancelado, no repongas/liberes dos veces.
  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  if v_estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo') then
    -- Pedido NO pagado: la reserva sigue activa. Solo la LIBERAMOS.
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r.cantidad),
            actualizado_en = now()
        where variante_id = r.variante_id;
    end loop;
  else
    -- Pedido YA pagado / en envío: el stock_actual ya se descontó. REPONEMOS.
    for r in
      select mi.variante_id,
             -sum(mi.delta) filter (where mi.motivo = 'venta_web')
               - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                   and mi.nota = 'reposicion_cancelacion'), 0) as a_reponer
        from public.movimientos_inventario mi
        where mi.pedido_id = p_pedido_id and mi.variante_id is not null
        group by mi.variante_id
    loop
      if coalesce(r.a_reponer, 0) > 0 then
        perform 1 from public.inventario where variante_id = r.variante_id for update;
        update public.inventario
          set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
          where variante_id = r.variante_id;
        insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id, nota)
          values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id,
                  'reposicion_cancelacion');
      end if;
    end loop;
  end if;

  -- SEC-03: persistimos el motivo (vacío → null), el actor y la fecha de baja.
  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now()
   where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.cancelar_pedido(uuid, text) from public, anon;
grant execute on function public.cancelar_pedido(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3) PAY-04 · confirmar_pago_externo acota la selección al pago de Mercado Pago
--    (prefiere el pendiente). Conserva la corrección PAY-01.
-- ----------------------------------------------------------------------------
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
  select id, estado into v_pago_id, v_estado_pago
    from pagos
   where pedido_id = v_pedido and tipo = 'mercadopago'::metodo_pago
   order by (estado <> 'aprobado'::estado_pago) desc, creado_en desc
   limit 1;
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
