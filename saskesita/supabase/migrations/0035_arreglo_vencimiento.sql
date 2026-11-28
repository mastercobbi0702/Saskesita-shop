-- =============================================================================
-- 0035 · Arreglo urgente del vencimiento de pedidos (fase 1 de la reorganización)
-- =============================================================================
-- Problema (verificado en local, caso #1002): liberar_reservas_vencidas (0034)
-- cancelaba toda transferencia con más de 24 h sin pago aprobado AUNQUE la
-- clienta ya hubiera subido su comprobante, y no dejaba motivo ni fecha.
--
-- Regla nueva (docs/superpowers/specs/2026-11-27-pedido-confiable-design.md,
-- Anexo A.6):
--   * transferencia: vence a las 48 h, pero NUNCA si hay un comprobante en
--     revisión sobre un pago por transferencia pendiente del pedido (se vuelve
--     a revisar con el pedido bloqueado; en contra entrega el comprobante no
--     cuenta: el panel no lo muestra ni se puede validar);
--   * contra entrega: sigue venciendo a las 72 h;
--   * nunca se cancela un pedido con un pago aprobado (guarda de 0034);
--   * un pedido bloqueado por otra operación se deja para la siguiente corrida
--     (FOR UPDATE SKIP LOCKED);
--   * al vencer se guardan motivo_cancelacion y cancelado_en.
-- Solo redefine la función (misma firma y permisos); no toca datos.
-- Reversa: volver a ejecutar la definición de 0034 (guardada antes de aplicar).
-- =============================================================================

create or replace function public.liberar_reservas_vencidas()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido record;
  r_item   record;
  v_cont   int := 0;
begin
  for r_pedido in
    select p.id, p.metodo_pago
      from public.pedidos p
      where (
              (p.estado in ('pendiente_pago', 'por_validar')
               and p.metodo_pago <> 'contra_entrega'
               and p.creado_en < now() - interval '48 hours')
           or (p.estado = 'pendiente_pago'
               and p.metodo_pago = 'contra_entrega'
               and p.creado_en < now() - interval '72 hours')
            )
        -- 0034: NUNCA auto-cancelar un pedido con un pago YA aprobado.
        and not exists (select 1 from public.pagos pg
                         where pg.pedido_id = p.id and pg.estado = 'aprobado')
        -- 0035: NUNCA auto-cancelar si hay un comprobante esperando revisión.
        and not exists (select 1
                          from public.comprobantes c
                          join public.pagos pg on pg.id = c.pago_id
                         where pg.pedido_id = p.id and pg.estado = 'pendiente'
                           and pg.tipo = 'transferencia_manual')
      order by p.creado_en
      for update of p skip locked
  loop
    -- Con el pedido ya bloqueado se vuelve a mirar: un comprobante pudo llegar
    -- entre la búsqueda y el bloqueo.
    if exists (select 1
                 from public.comprobantes c
                 join public.pagos pg on pg.id = c.pago_id
                where pg.pedido_id = r_pedido.id and pg.estado = 'pendiente'
                  and pg.tipo = 'transferencia_manual') then
      continue;
    end if;

    if not exists (select 1 from public.pagos
                    where pedido_id = r_pedido.id
                      and estado in ('aprobado', 'rechazado')) then
      for r_item in
        select variante_id, cantidad
          from public.pedido_items
          where pedido_id = r_pedido.id and es_preventa = false and variante_id is not null
      loop
        perform 1 from public.inventario where variante_id = r_item.variante_id for update;
        update public.inventario
          set stock_reservado = greatest(0, stock_reservado - r_item.cantidad), actualizado_en = now()
          where variante_id = r_item.variante_id;
      end loop;
    end if;

    -- 0034: al auto-cancelar, devolver saldo a favor usado y uso de cupón.
    perform public.reponer_credito_pedido(r_pedido.id);

    update public.pedidos
       set estado = 'cancelado',
           motivo_cancelacion = case
             when r_pedido.metodo_pago = 'contra_entrega'
               then 'Venció el apartado de 72 h de contra entrega'
             else 'Venció el plazo de 48 h para subir el comprobante'
           end,
           cancelado_en = now()
     where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;

revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;
