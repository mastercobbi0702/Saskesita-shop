-- ============================================================================
-- Reversa de 0049_preventas_avisame.sql (plan «antes de encender», B5).
-- Restaura la definición que era vigente ANTES de la 0049 (copia literal, con
-- los permisos que tenía) de las 23 funciones que la 0049 redefine:
-- - De la 0036: descartar_oferta_retraso (5957-6000; vuelve «Sí viene, con
--   fecha»), _revertir_pena_preventa (5454-5595; sin la bandera del plazo nuevo)
--   y _bolsa_caida (2432-2466; lo retenido por la pena L2 solo resta las
--   compensaciones ligadas a sus renglones).
-- - De la 0039: _avisame_por_inventario (140-155; encola aunque la pieza no se
--   pueda comprar). Su trigger trg_inventario_avisame es el mismo: se queda.
-- - De la 0042: tareas_hoy (36-329; sin la reclamación repuesta sin guía ni las
--   preventas pagadas sin pieza).
-- - De la 0048: _compensar_recibido (1956-2040), _cancelar_renglones_preventa
--   (2613-2919), _vencer_preventa (2930-3172), _render_aviso_pedido
--   (3701-3904), aprobar_revision (2316-2586), _aplicar_eleccion (3962-4176),
--   cancelar_pedido_panel de 5 argumentos (660-956) y _mi_pedido_compensaciones
--   (4195-4228): las que B5 T7, T12 y T13 tomaron de la 0048.
-- - B5-bis T14 (cancelar solo la preventa, T&C 8.1–8.3 y 7.4): _cancelacion_clienta
--   de la 0036 (6576-6687; solo cancela una parte en preventa_anticipo y nada
--   en camino) y, de la 0048, _mi_pedido_cancelacion (1714-1829),
--   registrar_regreso_paquete (511-578) y paquetes_por_volver (585-613; reponen
--   todo lo que salió: el pedido estaba cancelado entero). T14 también cambió
--   _cancelar_renglones_preventa y aprobar_revision, que ya vuelven a la 0048.
-- - B5-bis T15 (el cron de avisos barre «Avísame»): disparar_avisos de la 0036
--   (9140-9177; sin el barrido). T15 también cambió _revertir_pena_preventa y
--   dar_plazo_nuevo_preventa, que ya vuelven a la 0036 o se quitan.
-- - B6 T10 (detalles de la revisión de B5-bis): _avisame_encolar de la 0039
--   (103-136; sin el candado por suscripción) y cancelar_por_clienta_panel de la
--   0036 (6734-6780; acepta un aviso anterior a la compra). T10 también cambió
--   _avisame_por_inventario, _cancelacion_clienta, _cancelar_renglones_preventa,
--   _mi_pedido_compensaciones, registrar_regreso_paquete y disparar_avisos, que ya
--   vuelven a la 0036, 0039 o 0048, y cancelar_solo_preventa_panel y
--   dar_plazo_nuevo_preventa, que se quitan.
-- - B7 T0 (detalles de la revisión de B6): _disparar_avisame_preventa de la 0039
--   (168-191; sin el orden por id). T0 también cambió disparar_avisos (el tope de
--   200 por corrida del barrido), que ya vuelve a la 0036.
-- - B7-bis T1 (dinero y lo que ve la clienta): ventas_por_mes de la 0042 (346-392;
--   sin el cupón y con todo lo que no esté cancelado, aunque no esté vendido), con su
--   comentario. T1 también cambió _cancelar_renglones_preventa, _aplicar_eleccion,
--   cancelar_pedido_panel y _mi_pedido_cancelacion, que ya vuelven a la 0048.
-- - B7-quater T1 (lo que la dueña deja vacío lo pone la base): enviar_existencia_mixto
--   de la 0036 (6173-6203; un «Cuándo lo pidió» nulo es AVISO_FUTURO). T1 también
--   cambió aprobar_revision, _mi_pedido_compensaciones, cancelar_pedido_panel y
--   cancelar_por_clienta_panel, que ya vuelven a la 0036 o la 0048, y
--   cancelar_solo_preventa_panel, que se quita.
-- Quita lo que la 0049 creó: dar_plazo_nuevo_preventa, cancelar_solo_preventa_panel
-- (B5-bis T14) y los 3 triggers con sus
-- funciones (trg_productos_fecha_con_pedidos con _productos_fecha_con_pedidos,
-- trg_productos_avisame con _avisame_por_producto y trg_variantes_avisame con
-- _avisame_por_variante). compensaciones_descarte_motivo_check vuelve a los dos
-- valores de la 0036 ('ya_llego' y 'si_viene_con_fecha'): siempre cabe.
-- Lo que la 0049 dejó en los datos se queda, porque es válido con las funciones
-- de antes: los plazos nuevos dados (pagos.vence_en), sus avisos y su bitácora
-- (PLAZO_NUEVO_PREVENTA, SIN_PENA_PREVENTA, SALDO_A_TIEMPO_PREVENTA), las incidencias
-- PREVENTA_PAGADA_SIN_PIEZA, los pedidos que T12 dejó «entregado» desde «Ya las
-- recibí» y las compensaciones de una preventa cancelada con el saldo en
-- revisión (T12, 6) o, con B5-bis T14, después del saldo (con su constancia en
-- compensaciones.constancia y CANCELAR_SOLO_PREVENTA en la bitácora).
-- No corre:
-- - si la 0050 sigue aplicada (la cadena se revierte de la 0050 hacia atrás);
-- - con lo adelantado de una preventa ya devuelto «sin pena» (una compensación
--   «no_liquidado» viva que no está ligada a los renglones de la pena, en un
--   pedido con renglones «no_liquidado»: la de dar_plazo_nuevo_preventa o una de
--   legado). _bolsa_caida y _compensar_recibido de antes solo restan las ligadas:
--   en una caída posterior volverían a contar ese anticipo como retenido y la
--   clienta perdería lo de existencia y el envío de un mixto. No hay reversa con
--   ese dinero: se arregla hacia adelante;
-- - con un paquete por volver de un pedido que no está cancelado (B5-bis T14: la
--   preventa cancelada con su paquete en camino o de vuelta, 7.4).
--   registrar_regreso_paquete de antes repondría también lo de existencia, que
--   se queda con la clienta (y, desde B6 T10, no le ofrecería lo que pagó por la
--   preventa): antes se registra «Ya volvió» o «No volvió».
-- Orden: primero se revierte el código y después esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0049
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  v_n int := 0;
begin
  -- La reversa va en orden inverso: la 0050 (B6) se revierte antes.
  if to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is not null
     or to_regprocedure('public.baja_boletin(uuid)') is not null then
    raise exception 'La 0050 sigue aplicada (pendientes_aviso_privacidad, baja_boletin): corre antes reversa-0050.sql';
  end if;

  -- Lo devuelto «sin pena» (B5 T7, revisión): la cuenta de lo retenido de antes no lo ve.
  select count(distinct k.pedido_id) into v_n
    from public.compensaciones k
   where k.causa = 'no_liquidado'
     and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')
     and not exists (select 1 from public.compensacion_renglones cr
                       join public.pedido_items x on x.id = cr.pedido_item_id
                      where cr.compensacion_id = k.id and x.cancelacion_causa = 'no_liquidado')
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = k.pedido_id and i.cancelacion_causa = 'no_liquidado');
  if v_n > 0 then
    raise exception 'Hay % pedido(s) con lo adelantado de una preventa ya devuelto «sin pena» (una compensación no_liquidado sin renglones): _bolsa_caida y _compensar_recibido de antes lo restarían otra vez como retenido. No hay reversa con ese dinero: se arregla hacia adelante', v_n;
  end if;

  -- B5-bis T14 (7.4): el paquete de la preventa por volver en un pedido vivo. La función de antes
  -- repondría todo lo que salió, también lo de existencia que se queda con la clienta.
  select count(*) into v_n
    from public.pedidos
   where regreso_pendiente_desde is not null and estado <> 'cancelado';
  if v_n > 0 then
    raise exception 'Hay % pedido(s) sin cancelar con el paquete de la preventa por volver (B5-bis T14): registra antes «Ya volvió» o «No volvió» en «Paquetes por volver»; registrar_regreso_paquete de antes repondría también lo de existencia', v_n;
  end if;
end $$;

-- >>> Lo que la 0049 creó: los 3 triggers con sus funciones, «Dar plazo nuevo y avisarle» y
-- «Cancelar solo la preventa (la clienta lo pidió)» (B5-bis T14).
drop trigger if exists trg_productos_fecha_con_pedidos on public.productos;
drop trigger if exists trg_productos_avisame on public.productos;
drop trigger if exists trg_variantes_avisame on public.variantes;
drop function if exists public._productos_fecha_con_pedidos();
drop function if exists public._avisame_por_producto();
drop function if exists public._avisame_por_variante();
drop function if exists public.dar_plazo_nuevo_preventa(uuid, text, text);
drop function if exists public.cancelar_solo_preventa_panel(uuid, text, timestamptz, boolean, text, numeric, text, date);

-- >>> compensaciones_descarte_motivo_check · como en la 0036 (0036:349, el CHECK de la columna)
alter table public.compensaciones drop constraint if exists compensaciones_descarte_motivo_check;
alter table public.compensaciones add constraint compensaciones_descarte_motivo_check
  check (descarte_motivo in ('ya_llego','si_viene_con_fecha'));

-- >>> descartar_oferta_retraso · copia literal de 0036_pedido_confiable.sql:5957-6000
create or replace function public.descartar_oferta_retraso(p_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c     public.compensaciones;
  v_hoy date := (now() at time zone 'America/Mexico_City')::date;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_motivo is null or p_motivo not in ('ya_llego', 'si_viene_con_fecha')
     or char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  select * into c from public.compensaciones where id = p_id;
  if not found or c.causa <> 'retraso' then raise exception 'OFERTA_NO_DESCARTABLE'; end if;
  perform 1 from public.pedidos where id = c.pedido_id for update;
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'sin_efecto' then
    return jsonb_build_object('ok', true, 'ya_descartada', true);
  end if;
  if c.estado <> 'propuesta' then raise exception 'OFERTA_NO_DESCARTABLE'; end if;

  if p_motivo = 'si_viene_con_fecha'
     and exists (select 1
                   from public.pedido_items i
                   left join public.variantes v on v.id = i.variante_id
                   left join public.productos pr on pr.id = v.producto_id
                  where i.id = any (c.pedido_item_ids)
                    and (pr.fecha_estimada_llegada is null or pr.fecha_estimada_llegada < v_hoy
                         or public._fin_de_mes(pr.fecha_estimada_llegada) <= i.llegada_prometida)) then
    raise exception 'FECHA_NO_MOVIDA';
  end if;

  update public.compensaciones
     set estado = 'sin_efecto', descarte_motivo = p_motivo, nota = btrim(p_nota), actualizado_en = now()
   where id = p_id;
  delete from public.compensacion_renglones where compensacion_id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.descartar_oferta_retraso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.descartar_oferta_retraso(uuid, text, text) to authenticated;

-- >>> _avisame_por_inventario · copia literal de 0039_avisame.sql:140-155
create or replace function public._avisame_por_inventario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.stock_actual, 0) - coalesce(old.stock_reservado, 0) <= 0
     and new.stock_actual - new.stock_reservado > 0 then
    perform public._avisame_encolar(a.id)
       from public.avisame a
      where a.tipo = 'reposicion' and a.variante_id = new.variante_id and a.avisado_en is null;
  end if;
  return null;
end;
$$;
revoke all on function public._avisame_por_inventario() from public, anon, authenticated, service_role;

-- >>> _revertir_pena_preventa · copia literal de 0036_pedido_confiable.sql:5454-5595
create or replace function public._revertir_pena_preventa(p_pago_id uuid, p_fecha_transferencia date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pg      public.pagos;
  v_p       public.pedidos;
  v_items   uuid[];
  v_vend    uuid[];
  v_limite  date;
  v_pena    boolean;
  v_apartar boolean;
  v_prev    text;
  r         record;
begin
  select * into v_pg from public.pagos where id = p_pago_id for update;
  if not found or v_pg.concepto <> 'saldo' or v_pg.estado <> 'pendiente'
     or coalesce(v_pg.cerrado_motivo, '') not in ('preventa_vencida', 'mixto_vencido') then
    return null;
  end if;
  select * into v_p from public.pedidos where id = v_pg.pedido_id for update;

  -- ¿Se aplicó la pena? La regla APLICADA queda en el aviso del vencimiento (D5).
  v_pena := exists (select 1 from public.avisos a
                     where a.clave_idem = 'vencida:' || v_p.id and a.datos ->> 'regla' = 'retener');
  v_limite := ((v_pg.vence_en + make_interval(days => public._plazo('gracia_liquidar_dias')::int))
               at time zone 'America/Mexico_City')::date;

  if not v_pena or p_fecha_transferencia is null or p_fecha_transferencia > v_limite
     -- Logística ya usó el envío original, o la clienta ya eligió lo que nació al vencer.
     -- n.º 20: enviado, en reparto o entregado con la guía de lo de existencia: el envío
     -- original no se usó (A.3 sin excepción).
     or not (v_p.estado = 'pagado' or (v_p.estado = 'cancelado' and v_p.cancelado_origen = 'preventa_vencida')
             or (v_p.estado in ('enviado', 'en_reparto', 'entregado') and v_p.existencia_enviada_en is not null
                 and v_p.guia_tracking is not distinct from v_p.guia_existencia))
     or exists (select 1 from public.compensaciones k
                 where k.pedido_id = v_p.id
                   and (k.causa = 'no_liquidado' or (k.causa = 'envio_no_prestado' and k.pago_id is null))
                   and k.estado not in ('esperando_eleccion', 'cancelada', 'sin_efecto')) then
    -- Sin reversa. Con el pedido cancelado, el comprobante entra como tardío y la
    -- dueña devuelve lo transferido con «Registrar y compensar» (pago_tardio, A.5).
    if v_p.estado = 'cancelado' then
      update public.pagos set cerrado_en = null, cerrado_motivo = null where id = p_pago_id;
      return jsonb_build_object('ok', true, 'revertida', false, 'resultado', 'tardio');
    end if;
    return null;
  end if;

  select array_agg(i.id order by i.id) into v_items
    from public.pedido_items i
   where i.pedido_id = v_p.id and i.es_preventa and i.cancelacion_causa = 'no_liquidado';
  if v_items is null then return null; end if;
  -- Las preventas pagadas completas que _vencer_preventa ya vendió (D5): siguen activas
  -- y sin apartado. Se leen ANTES de reactivar los renglones de la pena.
  select array_agg(i.id order by i.id) into v_vend
    from public.pedido_items i
   where i.pedido_id = v_p.id and i.es_preventa and i.cancelado_en is null and i.variante_id is not null;

  -- Lo que nació al vencer ya no aplica: la clienta sí pagó a tiempo.
  with anuladas as (
    update public.compensaciones k
       set estado = 'cancelada', actualizado_en = now(),
           nota = concat_ws(' · ', k.nota, 'Se revirtió la pena: la transferencia fue a tiempo')
     where k.pedido_id = v_p.id and k.estado = 'esperando_eleccion'
       and (k.causa = 'no_liquidado' or (k.causa = 'envio_no_prestado' and k.pago_id is null))
    returning k.id)
  delete from public.compensacion_renglones cr using anuladas a where cr.compensacion_id = a.id;

  -- Inventario en orden. Se aparta solo si el disponible alcanza para todo; si no,
  -- al aprobar falta la pieza y la dueña usa «Registrar y compensar» (§10 caso 28).
  perform 1 from public.inventario inv
   where inv.variante_id in (select i.variante_id from public.pedido_items i
                              where i.id = any (v_items || coalesce(v_vend, '{}')))
   order by inv.variante_id
     for update;
  -- Lo vendido al vencer vuelve al inventario como apartado: la aprobación (D1) recorre
  -- todos los renglones activos y lo vende una sola vez. El ajuste con la nota de las
  -- cancelaciones netea la venta de ese libro, así que cancelar después no repone dos veces.
  if v_vend is not null then
    for r in
      select i.variante_id, sum(i.cantidad)::int as c
        from public.pedido_items i
       where i.id = any (v_vend)
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario
         set stock_actual = stock_actual + r.c, stock_reservado = stock_reservado + r.c, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, nota)
      values (r.variante_id, r.c, 'ajuste', v_p.id, 'reposicion_cancelacion');
    end loop;
    update public.pedido_items set piezas_apartadas = cantidad where id = any (v_vend);
  end if;
  v_apartar := not exists (
    select 1
      from (select i.variante_id, sum(i.cantidad) as c
              from public.pedido_items i
             where i.id = any (v_items) and i.variante_id is not null
             group by i.variante_id) n
      join public.inventario inv on inv.variante_id = n.variante_id
     where inv.stock_actual - inv.stock_reservado < n.c);
  if v_apartar then
    for r in
      select i.variante_id, sum(i.cantidad)::int as c
        from public.pedido_items i
       where i.id = any (v_items) and i.variante_id is not null
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario set stock_reservado = stock_reservado + r.c, actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
  end if;
  update public.pedido_items
     set cancelado_en = null, cancelacion_causa = null,
         piezas_apartadas = case when v_apartar then cantidad else 0 end,
         saldo_monto = round(precio_unitario * cantidad - anticipo_monto, 2)
   where id = any (v_items);

  -- Se reabre para que el comprobante del panel entre (3b lo inserta al volver).
  update public.pagos set cerrado_en = null, cerrado_motivo = null where id = p_pago_id;

  v_prev := current_setting('saskesita.aviso_especifico', true);
  perform set_config('saskesita.aviso_especifico', 'on', true);
  update public.pedidos
     set estado = 'preventa_anticipo', cancelado_en = null, cancelado_origen = null,
         motivo_cancelacion = null, cancelado_por = null, credito_devuelto = false,
         -- La guía de lo de existencia que puso el T14 del vencimiento: la preventa sale con la suya.
         guia_tracking = case when v_p.estado in ('enviado', 'en_reparto', 'entregado') then null
                              else guia_tracking end,
         -- El trigger 8 hace coalesce: sin esto, los 5 días hábiles (A.2) contarían desde la entrega vieja.
         entregado_en = null
   where id = v_p.id;
  perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);

  return jsonb_build_object('ok', true, 'revertida', true,
                            'resultado', case when v_apartar then 'entregar' else 'sin_pieza' end);
end;
$$;
revoke all on function public._revertir_pena_preventa(uuid, date) from public, anon, authenticated, service_role;

-- >>> _bolsa_caida · copia literal de 0036_pedido_confiable.sql:2432-2466
create or replace function public._bolsa_caida(p_pedido_id uuid)
returns table (r numeric, bp numeric, bs numeric, ks numeric, rs numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b     record;
  v_ret numeric;
  v_rp  numeric;
  v_rs  numeric;
begin
  perform public._ofertas_retraso_sin_efecto(
    array(select i.id from public.pedido_items i where i.pedido_id = p_pedido_id), null);
  select * into b from public._bolsa(p_pedido_id);
  select greatest(0,
           coalesce(sum(i.anticipo_monto), 0)
           - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                         from public.compensaciones k
                        where k.pedido_id = p_pedido_id
                          and k.estado not in ('cancelada','sin_efecto','propuesta')
                          and exists (select 1
                                        from public.compensacion_renglones cr
                                        join public.pedido_items x on x.id = cr.pedido_item_id
                                       where cr.compensacion_id = k.id
                                         and x.cancelacion_causa = 'no_liquidado')), 0))
    into v_ret
    from public.pedido_items i
   where i.pedido_id = p_pedido_id and i.cancelacion_causa = 'no_liquidado';
  v_rp := least(v_ret, b.bp);
  v_rs := least(v_ret - v_rp, b.bs);
  return query select b.r, b.bp - v_rp, b.bs - v_rs, b.ks, v_rs;
end;
$$;
revoke all on function public._bolsa_caida(uuid) from public, anon, authenticated, service_role;

-- >>> _compensar_recibido · copia literal de 0048_postventa_dinero.sql:1956-2040
create or replace function public._compensar_recibido(
  p_pedido_id uuid, p_pago_id uuid, p_nota text, p_avisar boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b      record;
  v_rec  numeric;
  v_comp uuid;
  v_viva record;
  v_pe   record;      -- 0048 (T15, ronda 2)
  v_tope numeric;     -- 0048 (T15, ronda 2)
begin
  v_rec := public._recibido_de_pago(p_pago_id)
         - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo) from public.compensaciones k
                      where k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
                        and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0);
  if v_rec <= 0 then
    return null;
  end if;
  select * into b from public._bolsa(p_pedido_id);
  v_tope := b.bp;
  -- 0048 (T15, ronda 2): ya cancelado, sin lo que la tienda se quedó al cancelar.
  select pe.estado, pe.cancelado_origen, pe.existencia_enviada_en into v_pe
    from public.pedidos pe where pe.id = p_pedido_id;
  if v_pe.estado = 'cancelado' then
    -- Lo retenido por L2: la consulta de _bolsa_caida (0036), igual.
    v_tope := v_tope - (
      select greatest(0,
               coalesce(sum(i.anticipo_monto), 0)
               - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                             from public.compensaciones k
                            where k.pedido_id = p_pedido_id
                              and k.estado not in ('cancelada','sin_efecto','propuesta')
                              and exists (select 1
                                            from public.compensacion_renglones cr
                                            join public.pedido_items x on x.id = cr.pedido_item_id
                                           where cr.compensacion_id = k.id
                                             and x.cancelacion_causa = 'no_liquidado')), 0))
        from public.pedido_items i
       where i.pedido_id = p_pedido_id and i.cancelacion_causa = 'no_liquidado');
    -- El envío aparte que sí se prestó, que la revocación total no devuelve (_cancelacion_clienta).
    if v_pe.cancelado_origen = 'clienta' and v_pe.existencia_enviada_en is not null then
      v_tope := v_tope - coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                                    where g.pedido_id = p_pedido_id and g.concepto = 'envio_extra'
                                      and g.estado = 'aprobado'), 0);
    end if;
  end if;
  v_rec := least(v_rec, v_tope);
  if v_rec <= 0 then
    return null;
  end if;
  select k.id, k.estado, k.monto_de_pago into v_viva
    from public.compensaciones k
   where k.pago_id = p_pago_id and k.causa = 'pago_incompleto' and k.estado not in ('cancelada', 'sin_efecto')
   for update;
  if v_viva.id is not null then
    if v_viva.estado <> 'esperando_eleccion' then
      return null;
    end if;
    v_comp := v_viva.id;
    update public.compensaciones
       set monto_de_pago = monto_de_pago + v_rec,
           nota = concat_ws(' · ', nota, p_nota),
           actualizado_en = now()
     where id = v_comp;
    if p_avisar then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp),
        'comp_of:' || v_comp || ':' || (v_viva.monto_de_pago + v_rec), now() + interval '7 days');
    end if;
    return v_comp;
  end if;
  v_comp := public._crear_compensacion(p_pedido_id, 'pago_incompleto',
              public._opciones_devolucion(p_pedido_id), v_rec, 0, p_pago_id, null,
              'esperando_eleccion', p_nota);
  if p_avisar then
    perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
  end if;
  return v_comp;
end;
$$;
revoke all on function public._compensar_recibido(uuid, uuid, text, boolean)
  from public, anon, authenticated, service_role;

-- >>> _vencer_preventa · copia literal de 0048_postventa_dinero.sql:2930-3172
create or replace function public._vencer_preventa(p_pedido_id uuid, p_pago_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p        public.pedidos;
  v_pg       public.pagos;
  v_gracia   int := public._plazo('gracia_liquidar_dias')::int;
  v_liquidar int := public._plazo('liquidar_dias')::int;
  v_pena     jsonb;
  v_faltan   text[];
  v_nuevo    timestamptz;
  v_n        int;
  v_retener  boolean;
  v_c        uuid[];
  v_r0       uuid[];
  v_v        numeric;
  v_exc      numeric;
  v_envio    numeric;
  v_monto    numeric;
  v_queda    boolean;
  v_salio    boolean;
  v_dp       numeric;
  v_ds       numeric;
  v_comp     uuid;
  v_comps    uuid[] := '{}';
  v_prev     text;
  b          record;
  r          record;
begin
  -- Orden de locks: pago → pedido. SKIP LOCKED: lo que otra operación tiene
  -- tomado (una subida de comprobante, una cancelación) queda para la siguiente corrida.
  if p_pago_id is not null then
    select * into v_pg from public.pagos where id = p_pago_id for update skip locked;
    if not found then return 'omitido'; end if;
  end if;
  -- Los demás pagos pendientes (el cargo envio_extra que cierra _cerrar_envio_extra)
  -- también van antes del pedido; si uno está tomado, queda para la siguiente corrida.
  select count(*) into v_n
    from public.pagos g
   where g.pedido_id = p_pedido_id and g.estado = 'pendiente' and g.id is distinct from p_pago_id;
  if v_n > (select count(*) from (select g.id from public.pagos g
                                   where g.pedido_id = p_pedido_id and g.estado = 'pendiente'
                                     and g.id is distinct from p_pago_id
                                   order by g.id
                                     for update skip locked) x) then
    return 'omitido';
  end if;
  select * into v_p from public.pedidos where id = p_pedido_id for update skip locked;
  if not found or v_p.estado <> 'preventa_anticipo' then return 'omitido'; end if;

  -- Revalida con todo bloqueado.
  if p_pago_id is not null then
    if v_pg.pedido_id <> p_pedido_id or v_pg.concepto <> 'saldo' or v_pg.estado <> 'pendiente'
       or v_pg.cerrado_en is not null or v_pg.vence_en is null
       or v_pg.vence_en + make_interval(days => v_gracia) >= now()
       or exists (select 1 from public.comprobantes c
                   where c.pago_id = p_pago_id and c.estado_revision = 'en_revision') then
      return 'omitido';
    end if;
  elsif v_p.preventa_lista_en is null
     or v_p.preventa_lista_en >= now() - make_interval(days => v_liquidar + v_gracia)
     or exists (select 1 from public.pagos g
                 where g.pedido_id = p_pedido_id and g.concepto = 'saldo'
                   and g.estado = 'pendiente' and g.cerrado_en is null) then
    return 'omitido';
  end if;

  v_pena := public._pena_preventa(p_pedido_id, p_pago_id);

  -- A.3, COH-02: si lo único que falla son los avisos, se recorre el plazo y no se cancela.
  if (v_pena ->> 'recorrer')::boolean then
    v_faltan := array(select jsonb_array_elements_text(v_pena -> 'faltan'));
    v_n := (v_pena ->> 'recorridos')::int + 1;
    v_nuevo := case when 'preventa_llego' = any (v_faltan)
                    then public._fin_de_dia(now() + make_interval(days => v_liquidar))
                    else public._fin_de_dia(now() + interval '48 hours') end;
    update public.pagos set vence_en = v_nuevo, recordatorio_en = null where id = p_pago_id;
    if 'preventa_llego' = any (v_faltan) then
      perform public._encolar_aviso(p_pedido_id, 'preventa_llego', 'clienta',
                jsonb_build_object('pago_id', p_pago_id), 'llego:' || p_pago_id || ':r' || v_n,
                now() + make_interval(days => v_liquidar));
    end if;
    -- Recordatorio y gracia del plazo nuevo (la clave del recordatorio es la de programar_recordatorios).
    perform public._encolar_aviso(p_pedido_id, 'recordatorio_liquidar', 'clienta',
              jsonb_build_object('pago_id', p_pago_id),
              'rec:' || p_pago_id || ':' || extract(epoch from v_nuevo)::bigint,
              v_nuevo,
              greatest(now(), v_nuevo - make_interval(hours => public._plazo('recordatorio_liquidar_horas_antes')::int)));
    perform public._encolar_aviso(p_pedido_id, 'gracia_liquidar', 'clienta',
              jsonb_build_object('pago_id', p_pago_id), 'gracia:' || p_pago_id || ':r' || v_n,
              v_nuevo + make_interval(days => v_gracia), v_nuevo);
    insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
    values ('vencer_anticipos_preventa', p_pedido_id,
            'AVISO_NO_ENTREGADO:' || array_to_string(v_faltan, ',') || ':' || p_pago_id, now());
    return 'recorrido';
  end if;

  v_retener := (v_pena ->> 'retener')::boolean;

  -- Renglones de preventa activos: con saldo se cancelan; pagados completos se venden.
  select array_agg(i.id order by i.id) filter (where i.saldo_monto > 0),
         array_agg(i.id order by i.id) filter (where i.saldo_monto = 0),
         coalesce(sum(i.anticipo_monto) filter (where i.saldo_monto > 0), 0),
         coalesce(sum(greatest(i.anticipo_monto - coalesce(i.anticipo_minimo, i.anticipo_monto), 0))
                    filter (where i.saldo_monto > 0), 0)
    into v_c, v_r0, v_v, v_exc
    from public.pedido_items i
   where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null;
  if v_c is null then return 'omitido'; end if;

  perform public._ofertas_retraso_sin_efecto(v_c, null);
  update public.pedido_items
     set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
   where id = any (v_c);
  perform public._soltar_apartados(v_c);
  -- fase 5: repartir_fila

  v_queda := v_r0 is not null
          or exists (select 1 from public.pedido_items i
                      where i.pedido_id = p_pedido_id and not i.es_preventa and i.cancelado_en is null);
  -- Lo de existencia sale con el envío original: el envío aparte ya no se presta (A.1.1).
  v_comps := v_comps || public._cerrar_envio_extra(p_pedido_id);
  -- Si lo de existencia ya salió con el envío extra y no queda preventa por enviar,
  -- el envío original tampoco se presta (COH-03) y ya no queda nada por mandar (T14 abajo).
  v_salio := v_queda and v_r0 is null and v_p.existencia_enviada_en is not null;
  v_envio := case when v_queda and not v_salio then 0 else coalesce(v_p.envio_costo, 0) end;

  -- 0048 (T14; T&C 8.3 y 9.2): lo que ya llegó del saldo en rondas de «monto incompleto» se le
  -- devuelve (reembolso o saldo a favor, a su elección): la pena de la 6.9 es sobre lo
  -- adelantado, y sin pena el saldo a favor que emite el sistema es solo lo adelantado.
  -- Va ANTES de leer la bolsa (revisión de T14): lo de abajo sale de Bp y luego de Bs; si lo
  -- recibido siguiera en Bp, lo adelantado saldría de ese dinero en vez del saldo a favor
  -- aplicado, y lo recibido quedaría topado por lo que sobra (se perdía el saldo a favor).
  -- Va en el mismo correo (compensacion_ids). Pregunta para el abogado en el runbook.
  if p_pago_id is not null then
    v_comp := public._compensar_recibido(p_pedido_id, p_pago_id,
                'Lo que llegó del saldo de la preventa antes de vencer', false);
    if v_comp is not null then
      v_comps := v_comps || v_comp;
    end if;
    v_comp := null;
  end if;

  select * into b from public._bolsa(p_pedido_id);
  if v_retener then
    -- Pena (decisión 1): se retiene lo adelantado; con el respaldo 'anticipo_minimo',
    -- lo pagado de más sobre el mínimo se compensa (A.3), sin bono.
    if (v_pena ->> 'tope') = 'anticipo_minimo' and v_exc > 0 then
      v_dp := least(v_exc, b.bp);
      v_ds := least(v_exc - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, 'no_liquidado', array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_c, 'esperando_eleccion', 'L2: excedente sobre el anticipo mínimo');
        v_comps := v_comps || v_comp;
        select * into b from public._bolsa(p_pedido_id);
      end if;
    end if;
    -- El envío nunca se retiene (COH-03).
    if v_envio > 0 then
      v_dp := least(v_envio, b.bp);
      v_ds := least(v_envio - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comps := v_comps || public._crear_compensacion(p_pedido_id, 'envio_no_prestado',
                     array['reembolso', 'credito'], v_dp, v_ds, null, null, 'esperando_eleccion',
                     'El envío no se prestó');
      end if;
    end if;
  else
    -- Sin pena: lo adelantado (y el envío, si ya no queda nada) va a saldo a favor
    -- que no caduca (RL-18). La clienta no lo eligió: lo emite el sistema.
    v_monto := v_v + v_envio;
    v_dp := least(v_monto, b.bp);
    v_ds := least(v_monto - v_dp, b.bs);
    if v_dp + v_ds > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, 'no_liquidado', array['credito'],
                  v_dp, v_ds, null, v_c, 'esperando_eleccion', 'L2: preventa no liquidada (saldo a favor)');
      update public.compensaciones
         set sin_caducidad = true, opcion_elegida = 'credito', monto_credito = v_dp + v_ds,
             elegido_en = now(), elegido_por = 'sistema', actualizado_en = now()
       where id = v_comp;
      perform public._emitir_credito(v_comp);
      v_comps := v_comps || v_comp;
    end if;
  end if;

  -- Preventas pagadas completas: se venden (consumen su apartado).
  if v_r0 is not null then
    for r in
      select i.variante_id, sum(i.cantidad)::int as c, sum(i.piezas_apartadas)::int as a
        from public.pedido_items i
       where i.id = any (v_r0) and i.variante_id is not null
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario
         set stock_actual = stock_actual - r.c,
             stock_reservado = greatest(0, stock_reservado - r.a),
             actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id)
      values (r.variante_id, -r.c, 'venta_web', p_pedido_id);
    end loop;
    update public.pedido_items set piezas_apartadas = 0 where id = any (v_r0);
  end if;

  if p_pago_id is not null then
    update public.pagos
       set cerrado_en = now(),
           cerrado_motivo = case when v_queda then 'mixto_vencido' else 'preventa_vencida' end
     where id = p_pago_id;
    -- 0048 (T14): lo que ya llegó de este saldo se ofreció arriba, antes de leer la bolsa.
  end if;

  v_prev := current_setting('saskesita.aviso_especifico', true);
  perform set_config('saskesita.aviso_especifico', 'on', true);
  if v_queda then
    update public.pedidos set estado = 'pagado' where id = p_pedido_id;
    -- T14 en la misma transacción: ya no queda nada por mandar (n.º 20); la guía es la de lo de existencia.
    if v_salio then
      update public.pedidos set estado = 'enviado', guia_tracking = coalesce(guia_tracking, guia_existencia)
       where id = p_pedido_id;
    end if;
  else
    update public.pedidos
       set estado = 'cancelado', cancelado_origen = 'preventa_vencida', cancelado_en = now(),
           motivo_cancelacion = 'No se liquidó la preventa a tiempo', credito_devuelto = true
     where id = p_pedido_id;
  end if;
  perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);

  -- existencia_enviada: 3f no dice «te enviamos lo de existencia» si ya salió.
  perform public._encolar_aviso(p_pedido_id,
            case when v_queda then 'preventa_vencida_envio' else 'preventa_vencida' end, 'clienta',
            jsonb_build_object('regla', case when v_retener then 'retener' else 'saldo_a_favor' end,
                               'compensacion_ids', to_jsonb(v_comps),
                               'existencia_enviada', v_p.existencia_enviada_en is not null),
            'vencida:' || p_pedido_id, now() + interval '48 hours');
  return 'vencido';
end;
$$;
revoke all on function public._vencer_preventa(uuid, uuid) from public, anon, authenticated, service_role;

-- >>> _cancelar_renglones_preventa · copia literal de 0048_postventa_dinero.sql:2613-2919
create or replace function public._cancelar_renglones_preventa(
  p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p     public.pedidos;
  v_ids   uuid[];
  v_u     uuid[];
  v_v     numeric;
  v_dp    numeric;
  v_ds    numeric;
  v_comp  uuid;
  v_conv  int := 0;
  v_total boolean;
  v_saldo numeric;
  v_pago  uuid;
  v_prev  text;
  v_env   uuid;
  b       record;
  k       record;
  v_rec   numeric;   -- 0048 (T14)
  v_exc   uuid;      -- 0048 (T14)
  v_cerr  uuid[];    -- 0048 (T14)
  v_sin_prev boolean;  -- 0048 (T14)
  v_marca text;        -- 0048 (T15, ronda 2)
  -- 0048 (T13): lo que lee la clienta en «Cancelamos tu pedido» es una etiqueta fija por causa
  -- (T&C 6.10 y 6.11); p_motivo es la nota interna del panel y solo va a la compensación.
  -- 0048 (T17): la del retraso es neutral; T&C 6.11 no dice que el proveedor no la surtió.
  v_etiqueta text := case p_causa
    when 'proveedor' then 'El proveedor canceló tu preventa.'
    when 'retraso'   then 'Tu preventa se retrasó más de 90 días de la fecha estimada.'
    else p_motivo end;
begin
  if p_causa is null or p_causa not in ('proveedor', 'retraso', 'revocacion') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_item_ids) as x where x is not null;
  if v_ids is null then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_INVALIDO');
  end if;

  -- Orden de locks (§3.1): pagos → pedido.
  perform 1 from public.pagos where pedido_id = p_pedido_id order by id for update;
  select * into v_p from public.pedidos where id = p_pedido_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'PEDIDO_INEXISTENTE'); end if;

  if exists (select 1 from unnest(v_ids) as x(id)
              where not exists (select 1 from public.pedido_items i
                                 where i.id = x.id and i.pedido_id = p_pedido_id and i.es_preventa)) then
    return jsonb_build_object('ok', false, 'error',
             case when p_causa = 'revocacion' then 'SOLO_PREVENTA_CANCELABLE' else 'RENGLON_INVALIDO' end);
  end if;

  -- Idempotente: los mismos renglones ya cancelados por la misma causa.
  if not exists (select 1 from public.pedido_items i where i.id = any (v_ids) and i.cancelado_en is null) then
    if not exists (select 1 from public.pedido_items i
                    where i.id = any (v_ids) and i.cancelacion_causa is distinct from p_causa) then
      return jsonb_build_object('ok', true, 'ya_cancelado', true, 'total', v_p.estado = 'cancelado',
               'compensacion_id', (select cr.compensacion_id from public.compensacion_renglones cr
                                    where cr.pedido_item_id = v_ids[1]),
               'convertidas', 0);
    end if;
    return jsonb_build_object('ok', false, 'error', 'RENGLON_INVALIDO');
  end if;
  if exists (select 1 from public.pedido_items i where i.id = any (v_ids) and i.cancelado_en is not null) then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_INVALIDO');
  end if;

  if v_p.estado = 'por_validar' then
    return jsonb_build_object('ok', false, 'error', 'HAY_COMPROBANTE_EN_REVISION');
  end if;
  if v_p.estado = 'pendiente_pago' then
    if p_causa = 'revocacion' then
      return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
    end if;
    -- §9.5: sin dinero recibido (R = 0) se cae el pedido entero y sin compensación;
    -- un comprobante tardío (≤ 7 días) se compensa después con esta causa.
    update public.pedido_items set cancelado_en = now(), cancelacion_causa = p_causa, saldo_monto = 0
     where id = any (v_ids);
    perform public._caida_total(p_pedido_id, p_causa, v_etiqueta);  -- 0048 (T13): la etiqueta, no la nota
    -- 0048 (T14; T&C 6.13 y 9.2): con lo recibido de un primer pago incompleto (R > 0 por
    -- _recibido_sin_registrar) se compensa como la caída total de abajo, sin renglones: sin el
    -- 10 % extra, igual que el comprobante tardío de este mismo caso (aprobar_revision).
    select * into b from public._bolsa_caida(p_pedido_id);
    if b.bp > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                  b.bp, 0, null, null, 'esperando_eleccion', p_motivo);
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    end if;
    return jsonb_build_object('ok', true, 'total', true, 'compensacion_id', v_comp, 'convertidas', 0);  -- 0048 (T14)
  end if;
  if v_p.estado <> 'preventa_anticipo' then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_YA_LLEGO');
  end if;
  if p_causa <> 'revocacion'
     and exists (select 1 from public.pedido_items i
                  where i.id = any (v_ids) and i.llegada_registrada_en is not null) then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_YA_LLEGO');
  end if;

  v_total := not exists (select 1 from public.pedido_items i
                          where i.pedido_id = p_pedido_id and i.cancelado_en is null
                            and not (i.id = any (v_ids)));
  if v_total and p_causa = 'revocacion' then
    -- La cancelación del pedido completo por la clienta es de 3e (_cancelar_pedido_interno).
    return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
  end if;

  -- Ofertas de retraso vivas sobre estos renglones (§9.5; A.2; COH-15).
  for k in
    select c.id,
           not exists (select 1 from public.compensacion_renglones cr2
                        where cr2.compensacion_id = c.id and not (cr2.pedido_item_id = any (v_ids))) as solo_estos
      from public.compensaciones c
     where c.pedido_id = p_pedido_id and c.causa = 'retraso'
       and c.estado in ('propuesta', 'esperando_eleccion')
       and exists (select 1 from public.compensacion_renglones cr
                    where cr.compensacion_id = c.id and cr.pedido_item_id = any (v_ids))
     order by c.id
  loop
    -- En una caída total por retraso tampoco se convierte: la oferta seguiría con causa
    -- 'retraso' y _caida_total (vía _bolsa_caida, 3b) la dejaría sin efecto con su aviso
    -- ya mandado. La compensación total de abajo cubre esos renglones.
    if p_causa = 'revocacion' or not k.solo_estos or (v_total and p_causa = 'retraso') then
      -- La revocación no lleva bono: la oferta queda sin efecto. Si cubría otros
      -- renglones, esos regresan al detector y estos se compensan abajo.
      update public.pedido_items i set retraso_ofrecido_en = null
        from public.compensacion_renglones cr
       where cr.compensacion_id = k.id and cr.pedido_item_id = i.id and not (i.id = any (v_ids));
      update public.compensaciones set estado = 'sin_efecto', actualizado_en = now() where id = k.id;
      delete from public.compensacion_renglones where compensacion_id = k.id;
    else
      -- §9.5: la oferta se CONVIERTE a esta causa (conserva montos y bono) y se ofrece ya.
      update public.compensaciones
         set causa = p_causa, opciones = array_remove(opciones, 'esperar'), estado = 'esperando_eleccion',
             nota = concat_ws(' · ', nota, p_motivo), actualizado_en = now()
       where id = k.id;
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', k.id), 'comp_of:' || k.id, now() + interval '7 days');
      v_conv := v_conv + 1;
    end if;
  end loop;

  update public.pedido_items set cancelado_en = now(), cancelacion_causa = p_causa, saldo_monto = 0
   where id = any (v_ids);
  perform public._soltar_apartados(v_ids);
  -- fase 5: repartir_fila

  -- Renglones sin compensación viva (las convertidas ya los cubren).
  delete from public.compensacion_renglones cr
   using public.compensaciones c
   where cr.compensacion_id = c.id and cr.pedido_item_id = any (v_ids)
     and c.estado in ('cancelada', 'sin_efecto');
  select array_agg(i.id order by i.id), coalesce(sum(i.anticipo_monto), 0) into v_u, v_v
    from public.pedido_items i
   where i.id = any (v_ids)
     and not exists (select 1 from public.compensacion_renglones cr where cr.pedido_item_id = i.id);

  if v_total then
    -- §9.5: no queda nada → caída total y compensación TOTAL que incluye el envío.
    -- pedido_item_ids = los renglones: el bono (si está activo) va solo sobre V (A.4).
    perform public._caida_total(p_pedido_id, p_causa, v_etiqueta);  -- 0048 (T13): la etiqueta, no la nota
    -- Bolsa de la caída total (3b, mapa §3.2): sin lo que retuvo L2. Después de _caida_total
    -- es idempotente (las ofertas de retraso ya quedaron sin efecto) y Bp no cambia.
    select * into b from public._bolsa_caida(p_pedido_id);
    if b.bp > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                  b.bp, 0, null, v_u, 'esperando_eleccion', p_motivo);
    end if;
  else
    -- 0048 (T14): ¿ya no queda preventa? Se sabe antes de compensar los renglones.
    v_sin_prev := not exists (select 1 from public.pedido_items i
                               where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null);
    if v_sin_prev then
      -- T12: solo queda lo de existencia, que ya está pagado: el saldo se cierra.
      -- 0048 (T14; T&C 8.3): lo que ya llegó de ese saldo en rondas de «monto incompleto» se le
      -- ofrece (reembolso o saldo a favor), con su propio correo. Va ANTES de compensar los
      -- renglones (revisión de T14): esos salen de Bp y luego de Bs, y si lo recibido siguiera en
      -- Bp lo adelantado saldría de ese dinero en vez del saldo a favor aplicado y lo recibido
      -- quedaría topado por lo que sobra.
      -- 0048 (T15): también el cargo del envío aparte que sigue pendiente y sin ronda abierta (lo
      -- mismo que cerraría _cerrar_envio_extra abajo, pero ANTES de compensar los renglones, por la
      -- misma razón). Lo que llegó de él lo ofrece trg_pagos_cerrado_recibido (§10.7) al cerrarlo, y
      -- también lo del saldo: el ciclo de abajo ya no encuentra nada nuevo (es idempotente).
      -- 0048 (T15, ronda 2): en la revocación, sin correo suelto por ese dinero: «Cancelaste tu
      -- compra» (_cancelacion_clienta, misma transacción) ya lo lista. La marca vale solo aquí.
      v_marca := current_setting('saskesita.recibido_sin_aviso', true);
      if p_causa = 'revocacion' then
        perform set_config('saskesita.recibido_sin_aviso', 'on', true);
      end if;
      with cerrados as (
        update public.pagos pg set cerrado_en = now(), cerrado_motivo = 'sistema'
         where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente' and pg.cerrado_en is null
           and (pg.concepto = 'saldo'
                or (pg.concepto = 'envio_extra'  -- 0048 (T15)
                    and not exists (select 1 from public.comprobantes c
                                     where c.pago_id = pg.id and c.estado_revision = 'en_revision')))
        returning pg.id, pg.concepto)
      select coalesce(array_agg(id order by id) filter (where concepto = 'saldo'), '{}') into v_cerr from cerrados;
      perform set_config('saskesita.recibido_sin_aviso', coalesce(v_marca, ''), true);  -- 0048 (T15, ronda 2)
      foreach v_pago in array v_cerr loop
        perform public._compensar_recibido(p_pedido_id, v_pago,
                  'Lo que llegó del saldo de una preventa que ya no se cobra',
                  p_causa <> 'revocacion');  -- 0048 (T15, ronda 2): ídem
      end loop;
      v_pago := null;
    end if;

    if v_u is not null then
      select * into b from public._bolsa(p_pedido_id);
      v_dp := least(v_v, b.bp);
      v_ds := least(v_v - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_u, 'esperando_eleccion', p_motivo);
      end if;
    end if;

    if v_sin_prev then  -- 0048 (T14): antes, la misma consulta de arriba
      -- T12: solo queda lo de existencia, que ya está pagado (el saldo se cerró arriba).
      perform public._cerrar_envio_extra(p_pedido_id);
      -- Lo de existencia ya salió con el envío extra: el envío original ya no se presta
      -- (COH-03), sin bono. También con la revocación (3e): lo único que no se devuelve
      -- es el envío extra que sí se prestó (A.1.1; _cerrar_envio_extra no lo toca).
      if v_p.existencia_enviada_en is not null then
        select * into b from public._bolsa(p_pedido_id);
        v_dp := least(coalesce(v_p.envio_costo, 0), b.bp);
        v_ds := least(coalesce(v_p.envio_costo, 0) - v_dp, b.bs);
        if v_dp + v_ds > 0 then
          v_env := public._crear_compensacion(p_pedido_id, 'envio_no_prestado', array['reembolso', 'credito'],
                     v_dp, v_ds, null, null, 'esperando_eleccion', 'El envío no se prestó');
          perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                    jsonb_build_object('compensacion_id', v_env), 'comp_of:' || v_env, now() + interval '7 days');
        end if;
      end if;
      -- Su aviso es compensacion_ofrecida (abajo): sin el genérico de 3f («liquidaste tu preventa»).
      v_prev := current_setting('saskesita.aviso_especifico', true);
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos set estado = 'pagado' where id = p_pedido_id;
      -- T14 en la misma transacción: ya no queda nada por mandar (n.º 20); la guía es la de lo de existencia.
      if v_p.existencia_enviada_en is not null then
        update public.pedidos set estado = 'enviado', guia_tracking = coalesce(guia_tracking, guia_existencia)
         where id = p_pedido_id;
      end if;
      perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);
    else
      select id into v_pago
        from public.pagos
       where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null
       order by creado_en desc
       limit 1;
      select coalesce(sum(saldo_monto), 0) into v_saldo
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa and cancelado_en is null;
      if v_pago is not null then
        -- 0048 (T14): lo que ya llegó de este saldo (ronda de «monto incompleto») no cambia al bajar.
        v_rec := public._recibido_de_pago(v_pago);
        if v_rec > 0 and v_rec >= v_saldo then
          -- 0048 (T14): lo que llegó ya cubre el saldo nuevo: se liquida con eso y lo de más es un
          -- excedente que ella elige cómo recibir (como aprobar_revision, A.5).
          update public.pagos set monto = v_saldo, monto_recibido = v_rec where id = v_pago;
          perform public._aprobar_saldo_preventa(v_pago);
          if v_rec > v_saldo then
            v_exc := public._crear_compensacion(p_pedido_id, 'excedente', array['reembolso', 'credito'],
                       v_rec - v_saldo, 0, v_pago, null, 'esperando_eleccion', null);
            perform public._encolar_aviso(p_pedido_id, 'pago_de_mas', 'clienta',
              jsonb_build_object('compensacion_id', v_exc, 'monto', v_rec - v_saldo),
              'excedente:' || v_exc, now() + interval '7 days');
          end if;
        else
        -- Ya estaba lista: el saldo baja; si queda en 0, se liquida sola.
        update public.pagos set monto = v_saldo where id = v_pago;
        -- 0048 (T14): lo que falta baja con el saldo (la ronda vigente de la regla única de
        -- B3-bis T23), así «Mi pedido» y los correos piden lo justo.
        if v_rec > 0 then
          update public.comprobantes c set faltante = v_saldo - v_rec
           where c.pago_id = v_pago and c.estado_revision = 'rechazado' and c.faltante > 0
             and c.ronda = (select c2.ronda from public.comprobantes c2
                             where c2.pago_id = v_pago and c2.estado_revision = 'rechazado'
                               and c2.faltante > 0
                             order by c2.ronda desc, c2.id desc
                             limit 1);
        end if;
        if v_saldo = 0 then
          perform public._aprobar_saldo_preventa(v_pago);
        end if;
        end if;  -- 0048 (T14)
      elsif v_p.preventa_lista_en is null
        and not exists (select 1 from public.pedido_items i
                         where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null
                           and i.llegada_registrada_en is null) then
        perform public._paso_lista(p_pedido_id);
      end if;
    end if;
  end if;

  if v_comp is not null and p_causa <> 'revocacion' then
    perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
              jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
  end if;
  return jsonb_build_object('ok', true, 'total', v_total, 'compensacion_id', v_comp, 'convertidas', v_conv);
end;
$$;
revoke all on function public._cancelar_renglones_preventa(uuid, uuid[], text, text)
  from public, anon, authenticated, service_role;

-- >>> _render_aviso_pedido · copia literal de 0048_postventa_dinero.sql:3701-3904
create or replace function public._render_aviso_pedido(p_aviso public.avisos)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pe        public.pedidos;
  v_para      text[];
  v_pago_id   uuid := nullif(p_aviso.datos->>'pago_id', '')::uuid;
  v_pago      jsonb;
  v_bancarios jsonb;
  v_preventa  jsonb;
  v_comp_ids  uuid[];
  v_gracia    int := public._plazo('gracia_liquidar_dias')::int;
  v_proveedor jsonb := coalesce(public._config('proveedor'), '{}'::jsonb);
  v_contacto  jsonb := coalesce(public._config('contacto'), '{}'::jsonb);
begin
  if p_aviso.pedido_id is not null then
    select * into v_pe from public.pedidos where id = p_aviso.pedido_id;
  end if;

  -- Destinatarios
  if p_aviso.para = 'tienda' then
    select array_agg(e) into v_para
      from jsonb_array_elements_text(coalesce(public._config('avisos')->'correos_tienda', '[]'::jsonb)) e;
    if coalesce(cardinality(v_para), 0) = 0 then
      -- Red de seguridad de §7: las administradoras activas.
      select array_agg(ua.email order by ua.email) into v_para
        from public.usuarios_admin ua
       where ua.activo and ua.rol = 'administradora' and ua.email is not null;
    end if;
  elsif p_aviso.datos ? 'saldo_id' then
    select array_remove(array[coalesce(cl.email, pe.email)], null) into v_para
      from public.saldos_a_favor s
      join public.clientes cl on cl.id = s.cliente_id
      left join public.pedidos pe on pe.id = s.pedido_origen_id
     where s.id = (p_aviso.datos->>'saldo_id')::uuid;
  elsif p_aviso.tipo = 'correo_corregido' then
    -- 3c: datos = {auditoria_id}; el correo ANTERIOR vive en la bitácora (avisos.datos
    -- no lleva datos personales). Sin fila, sin destinatario: el trabajador lo descarta.
    select array_remove(array[a.datos_antes->>'email'], null) into v_para
      from public.auditoria_pedidos a
     where a.id = nullif(p_aviso.datos->>'auditoria_id', '')::bigint
       and a.accion = 'CORREGIR_CORREO' and a.registro_id = p_aviso.pedido_id;
  else
    v_para := array_remove(array[v_pe.email], null);
  end if;
  v_para := coalesce(v_para, '{}');

  -- Pago: el del aviso o el pendiente más reciente (abierto primero).
  if v_pago_id is null and v_pe.id is not null then
    select pg.id into v_pago_id from public.pagos pg
     where pg.pedido_id = v_pe.id and pg.estado = 'pendiente'
     order by (pg.cerrado_en is null) desc, pg.creado_en desc
     limit 1;
  end if;
  if v_pago_id is not null then
    select jsonb_build_object(
             'concepto', pg.concepto, 'tipo', pg.tipo, 'monto', pg.monto, 'estado', pg.estado,
             'cerrado', pg.cerrado_en is not null,
             -- preventa_llego: el plazo arranca con el correo (§6); marcar_aviso lo fija con este valor.
             'vence_en', coalesce(pg.vence_en,
                           case when p_aviso.tipo = 'preventa_llego'
                                then public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int)) end))
      into v_pago
      from public.pagos pg where pg.id = v_pago_id;
    v_pago := v_pago || jsonb_build_object('gracia_hasta',
                (v_pago->>'vence_en')::timestamptz + make_interval(days => v_gracia));
    if v_pago->>'tipo' = 'transferencia_manual' and v_pago->>'estado' = 'pendiente'
       and not (v_pago->>'cerrado')::boolean then
      v_bancarios := public._config('datos_bancarios');
    end if;
  end if;

  -- Preventa: lo adelantado cuenta los renglones activos y los vencidos por no liquidar.
  -- Un renglón vencido ya tiene saldo_monto = 0 (_vencer_preventa): lo adelantado es su anticipo.
  if v_pe.id is not null and exists (select 1 from public.pedido_items i
                                      where i.pedido_id = v_pe.id and i.es_preventa) then
    select jsonb_build_object(
             'adelantado', coalesce(sum(case when i.cancelado_en is not null then i.anticipo_monto
                                             else i.precio_unitario * i.cantidad - i.saldo_monto end), 0),
             'saldo',      coalesce(sum(i.saldo_monto) filter (where i.cancelado_en is null), 0),
             'minimo',     coalesce(sum(coalesce(i.anticipo_minimo, i.anticipo_monto)), 0))
      into v_preventa
      from public.pedido_items i
     where i.pedido_id = v_pe.id and i.es_preventa
       and (i.cancelado_en is null or i.cancelacion_causa = 'no_liquidado');
    -- Lo que recibiría si cancela hoy: lo pagado por la preventa, más el envío si ya no
    -- queda nada por enviarle (borrador legal §3.6).
    v_preventa := v_preventa || jsonb_build_object('a_devolver',
      (v_preventa->>'adelantado')::numeric
      + case when exists (select 1 from public.pedido_items i
                           where i.pedido_id = v_pe.id and not i.es_preventa and i.cancelado_en is null)
             then 0 else v_pe.envio_costo end);
  end if;

  select array_agg(x::uuid) into v_comp_ids
    from jsonb_array_elements_text(coalesce(p_aviso.datos->'compensacion_ids', '[]'::jsonb)) x;
  if p_aviso.datos ? 'compensacion_id' then
    v_comp_ids := coalesce(v_comp_ids, '{}') || (p_aviso.datos->>'compensacion_id')::uuid;
  end if;
  -- Un solo correo con las dos compensaciones (revocación + envío que no se prestó): _premisa_aviso
  -- suprime la oferta suelta, que nace en la misma transacción (mismo creado_en).
  -- 0048 (T13, C/H10): «Cancelaste tu compra» y «Cancelamos tu pedido» listan TODO lo que nació
  -- con la cancelación (misma transacción, mismo creado_en): el envío que no se prestó, lo pagado
  -- (cancelacion_con_pago, proveedor…) y lo recibido de un pago incompleto (pago_incompleto, T14).
  -- La bonificación va en su propio correo; las propuestas aún no se ofrecen.
  if p_aviso.tipo in ('cancelaste_tu_compra', 'cancelado') then
    v_comp_ids := coalesce(v_comp_ids, '{}') || coalesce((
      select array_agg(c.id order by c.creado_en, c.id) from public.compensaciones c
       where c.pedido_id = p_aviso.pedido_id and c.creado_en = p_aviso.creado_en
         and c.causa <> 'bonificacion'
         and c.estado not in ('cancelada', 'sin_efecto', 'propuesta')), '{}'::uuid[]);
  end if;

  return jsonb_build_object(
    'v', 1,
    'tipo', p_aviso.tipo,
    'para', to_jsonb(v_para),
    'tienda', jsonb_build_object(
       'nombre',   coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
       'horario',  public._config('horario_atencion')->>'texto',
       'whatsapp', v_contacto->>'whatsapp',
       'correo',   coalesce(v_proveedor->>'correo', v_contacto->>'email')),
    'proveedor', v_proveedor,
    'datos', p_aviso.datos,
    'pedido', case when v_pe.id is null then null else jsonb_build_object(
       'id', v_pe.id, 'numero', v_pe.numero, 'estado', v_pe.estado, 'metodo_pago', v_pe.metodo_pago,
       'paqueteria', v_pe.paqueteria, 'guia', v_pe.guia_tracking, 'guia_existencia', v_pe.guia_existencia,
       'subtotal', v_pe.subtotal, 'descuento', v_pe.descuento, 'envio', v_pe.envio_costo,
       'total', v_pe.total, 'saldo_aplicado', v_pe.saldo_aplicado, 'creado_en', v_pe.creado_en,
       'motivo_cancelacion', v_pe.motivo_cancelacion, 'cancelado_origen', v_pe.cancelado_origen,
       'punto_entrega', v_pe.direccion_envio->>'punto_entrega',
       'version_terminos', v_pe.version_terminos,
       'terminos_publicado_en', (select tv.publicado_en from public.terminos_versiones tv
                                  where tv.version = v_pe.version_terminos),
       'regla', public._regla_no_liquidada_efectiva(v_pe.id),
       'pena_tope', coalesce(v_pe.pena_tope, 'todo_lo_adelantado'),
       'legado', not coalesce((select tv.incluye_pena_l2 from public.terminos_versiones tv
                                where tv.version = v_pe.version_terminos), false),
       'es_mixto', exists (select 1 from public.pedido_items i where i.pedido_id = v_pe.id and i.es_preventa)
               and exists (select 1 from public.pedido_items i where i.pedido_id = v_pe.id and not i.es_preventa),
       -- 0048 (T15): si un tardío todavía lo reactiva (_pedido_reactivable, §10.8, con la ventana
       -- del tardío): «compensacion_ofrecida» de lo recibido dice lo mismo que «Mi pedido».
       'reactivable', public._pedido_reactivable(v_pe.id, null))
     end,
    'terminos_vigentes', (select jsonb_build_object('version', tv.version, 'publicado_en', tv.publicado_en)
                            from public.terminos_versiones tv order by tv.publicado_en desc limit 1),
    'renglones', coalesce((select jsonb_agg(jsonb_build_object(
         'producto_nombre', i.producto_nombre, 'variante_desc', i.variante_desc, 'cantidad', i.cantidad,
         'precio_unitario', i.precio_unitario, 'es_preventa', i.es_preventa,
         'anticipo_monto', i.anticipo_monto, 'saldo_monto', i.saldo_monto,
         'anticipo_minimo', i.anticipo_minimo, 'detalles_empaque', i.detalles_empaque,
         'llegada_prometida', i.llegada_prometida, 'cancelado_en', i.cancelado_en,
         'cancelacion_causa', i.cancelacion_causa) order by i.es_preventa, i.producto_nombre)
       from public.pedido_items i where i.pedido_id = v_pe.id), '[]'::jsonb),
    'pago', v_pago,
    'datos_bancarios', v_bancarios,
    'preventa', v_preventa,
    'compensaciones', coalesce((select jsonb_agg(jsonb_build_object(
         'causa', c.causa, 'monto_base', c.monto_base, 'monto_de_pago', c.monto_de_pago,
         'monto_de_saldo', c.monto_de_saldo, 'bono_pct', c.bono_pct, 'opciones', to_jsonb(c.opciones),
         'estado', c.estado, 'opcion_elegida', c.opcion_elegida, 'monto_transferir', c.monto_transferir,
         'monto_credito', c.monto_credito, 'referencia', c.referencia,
         'transferir_antes_de', c.transferir_antes_de, 'medio_devolucion', c.medio_devolucion,
         'clabe_ultimos4', cc.clabe_ultimos4, 'motivo_devolucion', c.motivo_devolucion,
         'saldo_expira_en', (select s.expira_en from public.saldos_a_favor s where s.id = c.saldo_id),
         -- 0048 (T15): de qué pago es (lo recibido del envío aparte se nombra así en el correo) y
         -- por qué se cerró (el cargo del envío aparte que venció ya tiene uno nuevo).
         'pago_concepto', (select pg.concepto from public.pagos pg where pg.id = c.pago_id),
         'pago_cerrado_motivo', (select pg.cerrado_motivo from public.pagos pg where pg.id = c.pago_id),
         -- 0048 (T17): el supuesto de una bonificación; el recordatorio de los 7 y 21 días solo
         -- trae compensacion_id y su correo dice el motivo con esto.
         'bonificacion_supuesto', c.bonificacion_supuesto)
         order by c.creado_en, c.causa = 'envio_no_prestado', c.id)
       from public.compensaciones c
       left join public.compensacion_cuentas cc on cc.compensacion_id = c.id
      where c.id = any (v_comp_ids)), '[]'::jsonb),
    'devolucion', (select jsonb_build_object(
         'tipo', d.tipo, 'estado', d.estado, 'avisado_en', d.avisado_en,
         'enviar_antes_de', public._mas_dias_habiles(d.avisado_en,
                              public._plazo('devolucion_envio_dias_habiles')::int),
         'recibida_en', d.recibida_en, 'medio_regreso', d.medio_regreso, 'punto_entrega', d.punto_entrega)
       from public.devoluciones d where d.id = nullif(p_aviso.datos->>'devolucion_id', '')::uuid),
    'saldo', (select jsonb_build_object('monto', s.monto, 'expira_en', s.expira_en)
                from public.saldos_a_favor s where s.id = nullif(p_aviso.datos->>'saldo_id', '')::uuid),
    'tiempos_entrega', public._config('tiempos_entrega'))
    -- 0048 (T13, C/H9): el saldo a favor que se le regresó por este pedido (el que había usado al
    -- comprar; lo repone _reponer_saldo_usado) con su vigencia: null = no caduca. Mismo criterio que
    -- Sr de _bolsa: saldo «otro» del pedido sin compensación detrás (el de «saldo a favor» elegido
    -- ya va en compensaciones). Monto original: lo que se regresó, aunque ya haya usado parte.
    || case when p_aviso.tipo in ('cancelaste_tu_compra', 'cancelado', 'devolucion_recibida') then
         jsonb_build_object('saldos_devueltos', coalesce((select jsonb_agg(jsonb_build_object(
             'monto', coalesce(s.monto_original, s.monto), 'expira_en', s.expira_en)
             order by s.expira_en nulls first, s.creado_en, s.id)
           from public.saldos_a_favor s
          where p_aviso.pedido_id is not null and s.pedido_origen_id = p_aviso.pedido_id
            and s.origen = 'otro'
            and not exists (select 1 from public.compensaciones k where k.saldo_id = s.id)), '[]'::jsonb))
       else '{}'::jsonb end;
end;
$$;
revoke all on function public._render_aviso_pedido(public.avisos) from public, anon, authenticated, service_role;

-- >>> aprobar_revision · copia literal de 0048_postventa_dinero.sql:2316-2586
create or replace function public.aprobar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_monto_recibido numeric,
  p_referencia text,
  p_modo text default 'surtir',
  p_fecha_transferencia date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_ped       record;
  v_ronda     uuid[];
  v_recibido  numeric := round(p_monto_recibido, 2);
  v_ref       text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_hoy       date := (now() at time zone 'America/Mexico_City')::date;
  v_abierto   boolean;
  v_a_tiempo  boolean;
  v_res       jsonb;
  v_b         record;
  v_comp      uuid;
  v_excedente uuid;
  v_causa     text;
  v_origen    text;
  v_sobra     numeric;
  v_estado    public.estado_pedido;
  v_fecha     date;  -- 0047: la del panel o la guardada al adjuntar
  v_devuelto  numeric := 0;  -- 0048 (T14)
  v_ofrecido  numeric := 0;  -- 0048 (T14)
  v_anuladas  jsonb;         -- 0048 (T15)
  v_anulada   jsonb;         -- 0048 (T15)
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0047: la fecha futura ya no es MOTIVO_INVALIDO: la revisa FECHA_TRANSFERENCIA_INVALIDA (abajo).
  if p_modo is null or p_modo not in ('surtir', 'registrar_y_compensar')
     or p_monto_recibido is null or p_monto_recibido <> v_recibido
     or char_length(coalesce(v_ref, '')) > 120 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  -- 0047: también la fecha guardada al adjuntar y el día del pedido.
  select id, pedido_id, tipo, concepto, estado, monto, vence_en, fecha_transferencia into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select id, estado, cancelado_origen, cancelado_en, credito_devuelto, creado_en,
         existencia_enviada_en  -- 0048 (T16)
    into v_ped
    from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;

  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;
  if v_ronda is distinct from (select coalesce(array_agg(distinct x order by x), '{}')
                                 from unnest(p_comprobante_ids) x) then
    raise exception 'REVISION_CAMBIO';
  end if;
  if v_recibido < v_pago.monto then raise exception 'MONTO_INSUFICIENTE'; end if;
  -- uq_pagos_referencia_aprobada (3a) lo impediría al aprobar; se avisa antes.
  if v_ref is not null and exists (select 1 from public.pagos
                                    where tipo = 'transferencia_manual' and estado = 'aprobado'
                                      and referencia_externa = v_ref) then
    raise exception 'REFERENCIA_REPETIDA';
  end if;

  -- 0047 (A/H12, D5): vale la del panel o, si no, la que se guardó al adjuntar;
  -- va del día del pedido a hoy (hora del Centro).
  -- La guardada al adjuntar solo se revisa donde cuenta (tardío o compensar): así no
  -- traba «✓ Aprobar» de un pedido abierto, que no pide fecha ni deja corregirla.
  v_fecha := coalesce(p_fecha_transferencia, v_pago.fecha_transferencia);
  if (v_fecha > v_hoy or v_fecha < (v_ped.creado_en at time zone 'America/Mexico_City')::date)
     and (p_fecha_transferencia is not null or v_ped.estado = 'cancelado'
          or p_modo = 'registrar_y_compensar') then
    raise exception 'FECHA_TRANSFERENCIA_INVALIDA';
  end if;

  v_abierto := v_ped.estado <> 'cancelado';
  if p_modo = 'registrar_y_compensar' and v_abierto and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048 (T16; T&C 8.3: el 100 % «si todavía no enviamos tu pedido»): con el pedido abierto, compensar
  -- es una caída total (_caida_total) que devuelve todo. Con lo de existencia ya enviado o entregado (o
  -- el pedido ya en camino) la clienta conserva esas piezas y el pedido quedaba en «Paquete por volver»
  -- esperando un paquete que no vuelve: la misma guarda que cancelar_pedido_panel (§3.1).
  -- 0048 (T18b): las salidas que sí existen: aprobar el pago («surtir») y devolver la preventa con la
  -- revocación cuando se reciba (marcar_devolucion_recibida), o rechazar la ronda antes de que la
  -- clienta cancele.
  if p_modo = 'registrar_y_compensar' and v_abierto
     and (v_ped.estado in ('enviado', 'en_reparto', 'entregado')
          or (v_ped.existencia_enviada_en is not null
              and exists (select 1 from public.pedido_items i
                           where i.pedido_id = v_ped.id and i.cancelado_en is null and not i.es_preventa))) then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;
  -- A.5 (COH-27): solo hay fecha, sin hora; el mismo día del vencimiento cuenta a tiempo.
  -- 0047: con v_fecha (la del panel o la guardada al adjuntar).
  v_a_tiempo := v_fecha is not null and v_pago.vence_en is not null
    and v_fecha <= (v_pago.vence_en at time zone 'America/Mexico_City')::date;

  update public.pagos
     set monto_recibido = v_recibido,
         referencia_externa = coalesce(v_ref, referencia_externa),
         fecha_transferencia = v_fecha  -- 0047: ya trae la guardada si el panel no mandó otra
   where id = p_pago_id;

  -- ── registrar_y_compensar ──
  if p_modo = 'registrar_y_compensar' then
    -- 0047 (A/H12, D5): compensar (tardío o abierto) pide la fecha de la transferencia.
    if v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;
    if v_abierto then
      -- T18: se cae todo mientras el pago sigue pendiente, para que
      -- cancelar_pedido libere la reserva (0034:590-593).
      perform public._caida_total(v_ped.id, 'panel', 'Pago registrado y compensado desde el panel');
    end if;
    select cancelado_origen into v_origen from public.pedidos where id = v_ped.id;
    -- Se aprueba sin tocar el inventario; trg_pagos_sincroniza_comprobantes acepta la ronda.
    update public.pagos set estado = 'aprobado' where id = p_pago_id;
    update public.pedidos set requiere_reembolso = true where id = v_ped.id;
    v_causa := case
      when v_abierto then 'cancelacion_con_pago'
      when v_origen = 'proveedor' then 'proveedor'
      when v_origen = 'clienta' then 'revocacion'
      when v_origen = 'plazo' and v_a_tiempo then 'cancelacion_con_pago'
      else 'pago_tardio' end;
    select * into v_b from public._bolsa(v_ped.id);
    -- 0048 (T14): lo que ya se le ofreció de este pago («pago_incompleto», pagada o no) sigue
    -- y no se devuelve otra vez (con la pena de una preventa, Bp no lo topa).
    select coalesce(sum(k.monto_de_pago + k.monto_de_saldo), 0) into v_ofrecido
      from public.compensaciones k
     where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
       and k.estado not in ('cancelada', 'sin_efecto', 'propuesta');
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      case when v_abierto then v_b.bp else least(v_recibido - v_ofrecido, v_b.bp) end,  -- 0048 (T14)
      0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  -- ── surtir ──
  -- Guarda de reactivación (§3.6, I5).
  -- 0048 (T15): la misma de antes (con la excepción de T14: la «pago_incompleto» de este mismo pago
  -- no estorba), ahora en _pedido_reactivable (§10.8), que también dice al correo cancelado_plazo, a
  -- «compensacion_ofrecida» y a «Mi pedido» si elegir cierra la reactivación.
  if not v_abierto and not public._pedido_reactivable(v_ped.id, p_pago_id) then
    raise exception 'NO_REACTIVABLE';
  end if;
  -- 0047 (A/H12, D5): reactivar un tardío (o compensarlo si ya no hay piezas) pide la fecha.
  if not v_abierto and v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;
  -- 0048 (T14; T&C 4.7): lo que llegó antes de cancelar y ya se le devolvió (transferido o como
  -- saldo a favor) ya no es parte de este pago. Se aprueba si lo recibido en total menos lo
  -- devuelto cubre el pago (volvió a transferir el total); si no, se explica y el panel usa
  -- «Registrar el pago y compensar», que devuelve lo que falta (Bp). Vale al reactivar y también
  -- con el pedido abierto (tras revertir la pena de una preventa, revisión de T14).
  select coalesce(sum(k.monto_de_pago + k.monto_de_saldo), 0) into v_devuelto
    from public.compensaciones k
   where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
     and k.estado in ('transferido', 'credito_emitido');
  if v_recibido - v_devuelto < v_pago.monto then
    raise exception 'RECIBIDO_YA_DEVUELTO';
  end if;

  if v_pago.concepto = 'envio_extra' then
    -- A.1.1: el envío aparte de lo de existencia; el pedido sigue en preventa_anticipo.
    update public.pagos set estado = 'aprobado' where id = p_pago_id;
    perform set_config('saskesita.aviso_especifico', 'on', true);
    update public.pedidos
       set existencia_lista_envio_en = coalesce(existencia_lista_envio_en, now()),
           estado = case when estado = 'por_validar' then 'preventa_anticipo'::public.estado_pedido
                         else estado end
     where id = v_ped.id;
    perform set_config('saskesita.aviso_especifico', 'off', true);
  elsif v_pago.concepto = 'saldo' then
    v_res := public.validar_pago_saldo(p_pago_id, true);
  else
    v_res := public.validar_pago(p_pago_id, true);
  end if;

  if coalesce((v_res->>'requiere_reembolso')::boolean, false) then
    -- Cancelado sin piezas para reactivar: el dinero entró y se compensa.
    v_causa := case when v_a_tiempo then 'cancelacion_con_pago' else 'pago_tardio' end;
    select * into v_b from public._bolsa(v_ped.id);
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      least(v_recibido, v_b.bp), 0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'reactivado', false,
                              'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  if not v_abierto then
    -- T16: reactivado; deja de verse como cancelado.
    update public.pedidos
       set cancelado_origen = null, cancelado_en = null, cancelado_por = null, motivo_cancelacion = null
     where id = v_ped.id;
  end if;
  -- 0048 (T14): lo recibido de este pago pasa al pedido (reactivado, o abierto otra vez tras
  -- revertir la pena): su compensación sin pagar (aunque ya haya elegido reembolso) queda sin
  -- efecto; nada se cobra ni devuelve dos veces. El pedido ya está bloqueado (orden de locks de
  -- _compensaciones_tope).
  -- 0048 (T15): con rastro. Lo anulado (y en qué estado estaba) queda en la bitácora
  -- (ANULAR_RECIBIDO) y, si ya estaba «por transferir», la tienda recibe «no lo transfieras»
  -- (tienda_reembolso_por_transferir con datos.anulado): la dueña podía estar transfiriéndolo en el
  -- banco mientras la auxiliar aprobaba. La tarjeta del panel lo advierte antes de aprobar.
  with antes as (
    select k.id, k.estado, k.monto_de_pago + k.monto_de_saldo as monto
      from public.compensaciones k
     where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
       and k.estado in ('esperando_eleccion', 'por_transferir', 'credito_pendiente_cuenta')
     order by k.id
       for update),
  anuladas as (
    update public.compensaciones k
       set estado = 'cancelada',
           nota = concat_ws(' · ', k.nota, 'Sin efecto: el pago se completó y ese dinero pasó al pedido'),
           actualizado_en = now()
      from antes a
     where k.id = a.id
    returning a.id, a.estado, a.monto)
  select coalesce(jsonb_agg(jsonb_build_object('compensacion_id', x.id, 'estado', x.estado, 'monto', x.monto)
                            order by x.id), '[]'::jsonb)
    into v_anuladas
    from anuladas x;
  if jsonb_array_length(v_anuladas) > 0 then
    insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
    values ('pedidos', v_ped.id, 'ANULAR_RECIBIDO',
            jsonb_build_object('compensaciones', v_anuladas),
            jsonb_build_object('pago_id', p_pago_id, 'reactivado', not v_abierto,
                               'motivo', 'El pago se completó y ese dinero pasó al pedido'));
    for v_anulada in
      select x from jsonb_array_elements(v_anuladas) x where x->>'estado' = 'por_transferir'
    loop
      perform public._encolar_aviso(v_ped.id, 'tienda_reembolso_por_transferir', 'tienda',
        jsonb_build_object('compensacion_id', (v_anulada->>'compensacion_id')::uuid, 'anulado', true),
        'tienda_reemb_anulado:' || (v_anulada->>'compensacion_id'), now() + interval '7 days');
    end loop;
  end if;

  -- Pago de más (A.5, RL-23): se le avisa y elige; en un anticipo puede
  -- abonarlo al saldo (si cabe en lo que le falta pagar).
  -- 0048 (T14): sin lo que ya se le devolvió de este pago (no se devuelve dos veces).
  v_sobra := v_recibido - v_devuelto - v_pago.monto;
  if v_sobra > 0 then
    v_excedente := public._crear_compensacion(
      v_ped.id, 'excedente',
      case when v_pago.concepto = 'anticipo'
                and v_sobra <= (select coalesce(sum(saldo_monto), 0) from public.pedido_items
                                 where pedido_id = v_ped.id and es_preventa and cancelado_en is null)
           then array['abonar_saldo', 'reembolso', 'credito']
           else array['reembolso', 'credito'] end,
      v_sobra, 0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'pago_de_mas', 'clienta',
      jsonb_build_object('compensacion_id', v_excedente, 'monto', v_sobra),
      'excedente:' || v_excedente, now() + interval '7 days');
  end if;

  select estado into v_estado from public.pedidos where id = v_ped.id;
  return jsonb_build_object('ok', true, 'modo', p_modo, 'estado', v_estado,
                            'reactivado', not v_abierto, 'excedente_id', v_excedente);
end;
$$;
revoke all on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) from public, anon, authenticated;
grant execute on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) to authenticated;

-- >>> tareas_hoy · copia literal de 0042_panel_hoy.sql:36-329
create or replace function public.tareas_hoy()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rol     public.rol_admin;
  v_fin_hoy timestamptz := public._fin_de_dia(now());
  v_ini_hoy timestamptz := ((now() at time zone 'America/Mexico_City')::date)::timestamp
                           at time zone 'America/Mexico_City';
  v_hoy     date := (now() at time zone 'America/Mexico_City')::date;
  v_plazos  jsonb := coalesce(public._config('plazos'), '{}'::jsonb);
  v_gracia  int := coalesce((v_plazos ->> 'gracia_liquidar_dias')::int, 3);
  v_oferta  int := coalesce((v_plazos ->> 'retraso_oferta_dias_habiles')::int, 3);
  v_envio   int := coalesce((v_plazos ->> 'devolucion_envio_dias_habiles')::int, 10);
  v_colas   jsonb;
  v_avisame jsonb;
  v_resumen jsonb;
begin
  -- La misma puerta que el resto de las RPC del panel: es_admin() exige aal2 a las cuentas con
  -- 2FA enrolado (0034). Sin esta línea, quien tuviera la contraseña de una administradora abriría
  -- una sesión aal1 y leería por PostgREST los conteos, los números de pedido y los teléfonos.
  if not public.es_admin() then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- Ya dentro de la puerta, solo se lee QUÉ rol es para filtrar las colas.
  select ua.rol into v_rol
    from public.usuarios_admin ua
   where ua.auth_user_id = (select auth.uid()) and ua.activo;
  if v_rol is null then
    raise exception 'ROL_INSUFICIENTE';
  end if;

  with permisos (orden, clave, roles) as (
    values
      (1,  'comprobantes',          '{administradora,auxiliar}'::public.rol_admin[]),
      (2,  'pagos_tardios',         '{administradora,auxiliar}'),
      (3,  'cancelaciones_clienta', '{administradora,auxiliar}'),
      (4,  'contra_entrega',        '{administradora,auxiliar}'),
      (5,  'por_preparar',          '{administradora,auxiliar}'),
      (6,  'sin_guia',              '{administradora,auxiliar}'),
      (7,  'pagos_de_mas',          '{administradora}'),
      (8,  'reembolsos',            '{administradora}'),
      (9,  'reclamaciones',         '{administradora}'),
      (10, 'devoluciones',          '{administradora}'),
      (11, 'retrasos',              '{administradora}'),
      (12, 'esperando_eleccion',    '{administradora}'),
      (13, 'cierres_hoy',           '{administradora,auxiliar}'),
      (14, 'liquidaciones',         '{administradora,auxiliar}'),
      (15, 'preventas_atrasadas',   '{administradora,auxiliar}'),
      (16, 'avisos_sin_entregar',   '{administradora}'),
      (17, 'esperando_hoy',         '{administradora,auxiliar}'),
      (18, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (19, 'sin_foto',              '{administradora}'),
      (20, 'sin_pais',              '{administradora}'),
      (21, 'preventas_sin_fecha',   '{administradora}'),
      (22, 'stock_bajo',            '{administradora,almacen}')
  ),
  filas as (
    -- Comprobantes por revisar: ámbar > 24 h, rojo > 48 h (3i, semaforoRonda).
    select 'comprobantes'::text as clave, r.pedido_id as id, r.numero as etiqueta,
           r.ronda_desde as desde, null::timestamptz as vence, r.telefono,
           case when r.ronda_desde < now() - interval '48 hours' then 'rojo'
                when r.ronda_desde < now() - interval '24 hours' then 'ambar' end as sem,
           extract(epoch from r.ronda_desde) as orden
      from public.v_revisiones_por_revisar r
    union all
    -- Pagos tardíos por decidir (mismo semáforo).
    select 'pagos_tardios', t.pedido_id, t.numero, t.ronda_desde, null, t.telefono,
           case when t.ronda_desde < now() - interval '48 hours' then 'rojo'
                when t.ronda_desde < now() - interval '24 hours' then 'ambar' end,
           extract(epoch from t.ronda_desde)
      from public.v_pagos_tardios t
    union all
    -- La clienta canceló en las últimas 24 h: no enviar (Anexo A).
    select 'cancelaciones_clienta', pe.id, pe.numero, pe.cancelado_en, null, pe.telefono, 'rojo',
           extract(epoch from pe.cancelado_en)
      from public.pedidos pe
     where pe.estado = 'cancelado' and pe.cancelado_origen = 'clienta'
       and pe.cancelado_en >= now() - interval '24 hours'
    union all
    -- Contra entregas cuyo apartado de 72 h termina hoy (rojo) o mañana (ámbar).
    select 'contra_entrega', e.pedido_id, e.numero, null, e.vence_en, e.telefono,
           case when e.vence_en <= v_fin_hoy then 'rojo' else 'ambar' end,
           extract(epoch from e.vence_en)
      from public.v_pagos_esperando e
     where e.tipo = 'contra_entrega'
       and e.vence_en <= public._fin_de_dia(now() + interval '1 day')
    union all
    -- Pagados sin preparar.
    select 'por_preparar', pe.id, pe.numero, pe.creado_en, null, null, null, extract(epoch from pe.creado_en)
      from public.pedidos pe
     where pe.estado = 'pagado'
    union all
    -- Preparados sin guía.
    select 'sin_guia', pe.id, pe.numero, pe.creado_en, null, null, null, extract(epoch from pe.creado_en)
      from public.pedidos pe
     where pe.estado = 'en_preparacion' and nullif(btrim(pe.guia_tracking), '') is null
    union all
    -- Por transferir (A.5, COH-14): ámbar a los 3 hábiles oficiales, rojo pasado transferir_antes_de.
    select case when c.causa = 'excedente' then 'pagos_de_mas' else 'reembolsos' end,
           c.pedido_id, pe.numero, greatest(c.elegido_en, c.disponible_desde), c.transferir_antes_de, null,
           case when c.transferir_antes_de < now() then 'rojo'
                when now() >= public._mas_dias_habiles(greatest(c.elegido_en, c.disponible_desde), 3, true)
                              - interval '23 hours 59 minutes 59 seconds' then 'ambar' end,
           extract(epoch from coalesce(c.transferir_antes_de, c.creado_en))
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.estado = 'por_transferir'
    union all
    -- Reclamaciones (A.2, LFPC 93): ámbar a los 10 días, rojo pasado responder_antes_de.
    select 'reclamaciones', d.pedido_id, pe.numero, d.solicitada_en,
           coalesce(d.responder_antes_de, d.solicitada_en + interval '15 days'), null,
           case when now() > coalesce(d.responder_antes_de, d.solicitada_en + interval '15 days') then 'rojo'
                when now() - d.solicitada_en >= interval '10 days' then 'ambar' end,
           extract(epoch from d.solicitada_en)
      from public.devoluciones d
      join public.pedidos pe on pe.id = d.pedido_id
     where d.tipo <> 'revocacion' and d.estado in ('solicitada', 'recibida')
    union all
    -- Reclamaciones registradas como compensación sin devolución (defecto o paquetería).
    select 'reclamaciones', c.pedido_id, pe.numero, coalesce(c.reclamado_en, c.creado_en),
           coalesce(c.reclamado_en, c.creado_en) + interval '15 days', null,
           case when now() > coalesce(c.reclamado_en, c.creado_en) + interval '15 days' then 'rojo'
                when now() - coalesce(c.reclamado_en, c.creado_en) >= interval '10 days' then 'ambar' end,
           extract(epoch from coalesce(c.reclamado_en, c.creado_en))
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.causa in ('defecto', 'paqueteria') and c.estado in ('propuesta', 'esperando_eleccion')
       and c.devolucion_id is null
    union all
    -- Devoluciones por recibir (L1): ámbar si no hay guía de regreso pasados N hábiles (COH-09).
    select 'devoluciones', d.pedido_id, pe.numero, d.avisado_en, null, null,
           case when d.enviado_en is null and d.recibida_en is null
                 and now() >= public._mas_dias_habiles(d.avisado_en, v_envio + 1)
                              - interval '23 hours 59 minutes 59 seconds' then 'ambar' end,
           extract(epoch from d.avisado_en)
      from public.devoluciones d
      join public.pedidos pe on pe.id = d.pedido_id
     where d.tipo = 'revocacion' and d.estado = 'solicitada'
    union all
    -- Propuestas de retraso: salen solas a los N hábiles oficiales; ámbar el último día.
    select 'retrasos', c.pedido_id, pe.numero, coalesce(c.propuesta_en, c.creado_en),
           public._mas_dias_habiles(coalesce(c.propuesta_en, c.creado_en), v_oferta, true), null,
           case when public._mas_dias_habiles(coalesce(c.propuesta_en, c.creado_en), v_oferta, true)
                     < now() + interval '24 hours' then 'ambar' end,
           extract(epoch from coalesce(c.propuesta_en, c.creado_en))
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.estado = 'propuesta' and c.causa = 'retraso'
    union all
    -- Compensaciones esperando elección con más de 7 días.
    select 'esperando_eleccion', c.pedido_id, pe.numero, c.creado_en, null, null, 'ambar',
           extract(epoch from c.creado_en)
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.estado = 'esperando_eleccion' and c.creado_en < now() - interval '7 days'
    union all
    -- Preventas que cierran hoy (fase 5).
    select 'cierres_hoy', p.id, p.nombre, null, p.preventa_cierre_en, null, 'ambar',
           extract(epoch from p.preventa_cierre_en)
      from public.productos p
     where p.es_preventa and p.estado = 'activo'
       and p.preventa_cierre_en > now() and p.preventa_cierre_en <= v_fin_hoy
    union all
    -- Liquidaciones que vencen hoy (ámbar) o en gracia (rojo).
    select 'liquidaciones', pe.id, pe.numero, null, pg.vence_en, pe.telefono,
           case when pg.vence_en < now() then 'rojo' else 'ambar' end,
           extract(epoch from pg.vence_en)
      from public.pagos pg
      join public.pedidos pe on pe.id = pg.pedido_id
     where pg.concepto = 'saldo' and pg.estado = 'pendiente' and pg.cerrado_en is null
       and pe.estado = 'preventa_anticipo'
       and pg.vence_en <= v_fin_hoy
       and now() <= pg.vence_en + make_interval(days => v_gracia)
    union all
    -- Clientas que esperan piezas de una preventa cuya fecha estimada ya pasó (una fila por pedido).
    select 'preventas_atrasadas', pe.id, pe.numero,
           (min(p.fecha_estimada_llegada)::timestamp at time zone 'America/Mexico_City'), null, null, 'ambar',
           extract(epoch from min(p.fecha_estimada_llegada)::timestamp)
      from public.pedidos pe
      join public.pedido_items pi on pi.pedido_id = pe.id
      join public.variantes v on v.id = pi.variante_id
      join public.productos p on p.id = v.producto_id
     where pe.estado not in ('cancelado', 'entregado')
       and pi.es_preventa and pi.cancelado_en is null and pi.llegada_registrada_en is null
       and p.fecha_estimada_llegada < v_hoy
     group by pe.id, pe.numero
    union all
    -- Preventas con un aviso de liquidación sin entregar (3d deja la incidencia; A.3).
    select 'avisos_sin_entregar', i.pedido_id, pe.numero, i.creado_en, null, null, 'rojo',
           extract(epoch from i.creado_en)
      from public.procesos_incidencias i
      join public.pedidos pe on pe.id = i.pedido_id
     where i.error like 'AVISO_NO_ENTREGADO:%' and i.creado_en >= now() - interval '14 days'
    union all
    -- Esperando pago (transferencia) que vence hoy: rojo si quedan menos de 2 h.
    select 'esperando_hoy', e.pedido_id, e.numero, null, e.vence_en, e.telefono,
           case when e.vence_en < now() + interval '2 hours' then 'rojo' else 'ambar' end,
           extract(epoch from e.vence_en)
      from public.v_pagos_esperando e
     where e.tipo = 'transferencia_manual' and e.concepto in ('completo', 'anticipo')
       and e.vence_en <= v_fin_hoy
    union all
    -- Enviados hace más de 20 días hábiles sin entregar (la fecha de envío sale de la bitácora).
    select 'enviados_sin_entregar', pe.id, pe.numero, env.en, null, pe.telefono, 'ambar',
           extract(epoch from env.en)
      from public.pedidos pe
      join lateral (
        select max(a.creado_en) as en
          from public.auditoria_pedidos a
         where a.registro_id = pe.id and a.tabla = 'pedidos'
           and a.datos_despues ->> 'estado' = 'enviado'
           and a.datos_antes ->> 'estado' is distinct from 'enviado'
      ) env on true
     where pe.estado in ('enviado', 'en_reparto')
       and now() >= public._mas_dias_habiles(env.en, 21) - interval '23 hours 59 minutes 59 seconds'
    union all
    -- Catálogo: activos sin foto, sin país de origen (A.6), preventas sin fecha y stock bajo.
    select 'sin_foto', p.id, p.nombre, p.creado_en, null, null, null, extract(epoch from p.creado_en)
      from public.productos p
     where p.estado = 'activo' and cardinality(p.imagenes) = 0
    union all
    select 'sin_pais', p.id, p.nombre, p.creado_en, null, null, null, extract(epoch from p.creado_en)
      from public.productos p
     where p.estado = 'activo' and nullif(btrim(p.pais_origen), '') is null
    union all
    select 'preventas_sin_fecha', p.id, p.nombre, p.creado_en, null, null, null, extract(epoch from p.creado_en)
      from public.productos p
     where p.es_preventa and p.estado <> 'inactivo' and p.fecha_estimada_llegada is null
    union all
    -- 3 = UMBRAL_STOCK_BAJO (src/lib/constantes.ts).
    select 'stock_bajo', p.id, p.nombre, null, null, null, null, i.stock_actual::numeric
      from public.inventario i
      join public.variantes v on v.id = i.variante_id and v.activo
      join public.productos p on p.id = v.producto_id and p.estado = 'activo' and not p.es_preventa
     where i.stock_actual <= 3
  ),
  agregadas as (
    select f.clave,
           count(*)::int as total,
           (count(*) filter (where f.sem = 'rojo'))::int as rojos,
           (count(*) filter (where f.sem = 'ambar'))::int as ambar,
           (array_agg(jsonb_build_object('id', f.id, 'etiqueta', f.etiqueta, 'desde', f.desde,
                                         'vence', f.vence, 'telefono', f.telefono)
                      order by f.orden nulls last))[1] as caso
      from filas f
     group by f.clave
  )
  select coalesce(jsonb_agg(jsonb_build_object('clave', p.clave, 'total', coalesce(a.total, 0),
                                                'rojos', coalesce(a.rojos, 0), 'ambar', coalesce(a.ambar, 0),
                                                'caso', a.caso)
                            order by p.orden), '[]'::jsonb)
    into v_colas
    from permisos p
    left join agregadas a on a.clave = p.clave
   where v_rol = any (p.roles);

  -- «Avísame» (fase 4: public.avisame; el PR #68 y su espera_restock no se fusionan): cuenta a
  -- quien sigue sin aviso y espera algo que YA es comprable (_avisame_comprable: stock disponible
  -- en reposición; cierre y cupo en las preventas, que la fase 4 lee de la fase 5). Solo si la tabla
  -- existe, y por EXECUTE para que esta migración se aplique también en una base sin la fase 4.
  -- Va al final, con Catálogo (inventario).
  if v_rol in ('administradora', 'almacen') and to_regclass('public.avisame') is not null then
    execute $q$
      select jsonb_build_object('clave', 'avisame', 'total', count(*)::int, 'rojos', 0, 'ambar', 0,
               'caso', (array_agg(jsonb_build_object('id', p.id, 'etiqueta', p.nombre, 'desde', a.creado_en,
                                                     'vence', null, 'telefono', null)
                                  order by a.creado_en))[1])
        from public.avisame a
        left join public.variantes v on v.id = a.variante_id
        join public.productos p on p.id = coalesce(v.producto_id, a.producto_id)
       where a.avisado_en is null and public._avisame_comprable(a)
    $q$ into v_avisame;
    v_colas := v_colas || jsonb_build_array(v_avisame);
  end if;

  -- Resumen del estado vacío (spec §1): pedidos nuevos, comprobantes aprobados y envíos de hoy.
  if v_rol in ('administradora', 'auxiliar') then
    v_resumen := jsonb_build_object(
      'pedidos_nuevos', (select count(*) from public.pedidos where creado_en >= v_ini_hoy),
      'comprobantes_aprobados', (select count(*) from public.comprobantes
                                  where estado_revision = 'aceptado' and revisado_en >= v_ini_hoy),
      'envios', (select count(*) from public.auditoria_pedidos a
                  where a.tabla = 'pedidos' and a.creado_en >= v_ini_hoy
                    and a.datos_despues ->> 'estado' = 'enviado'
                    and a.datos_antes ->> 'estado' is distinct from 'enviado'));
  end if;

  return jsonb_build_object('colas', v_colas, 'resumen', v_resumen);
end;
$$;
revoke all on function public.tareas_hoy() from public, anon, authenticated;
grant execute on function public.tareas_hoy() to authenticated;

-- >>> ventas_por_mes · copia literal de 0042_panel_hoy.sql:346-392 (B7-bis T1, 5)
create or replace function public.ventas_por_mes(p_meses int default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meses int := greatest(least(coalesce(p_meses, 12), 36), 1);
  v_desde timestamptz := (date_trunc('month', now() at time zone 'America/Mexico_City')
                          - make_interval(months => v_meses - 1)) at time zone 'America/Mexico_City';
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return coalesce((
    with pasos as (
      select a.registro_id as pedido_id, min(a.creado_en) as en
        from public.auditoria_pedidos a
       where a.tabla = 'pedidos'
         and a.datos_despues ->> 'estado' in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
         and coalesce(a.datos_antes ->> 'estado', '') not in
             ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
       group by a.registro_id
    ),
    ventas as (
      select to_char(p.en at time zone 'America/Mexico_City', 'YYYY-MM') as mes,
             case when pi.es_preventa then 'preventa' else 'existencia' end as tipo,
             pi.pedido_id, pi.cantidad, pi.precio_unitario * pi.cantidad as monto
        from pasos p
        join public.pedidos pe on pe.id = p.pedido_id and pe.estado <> 'cancelado'
        join public.pedido_items pi on pi.pedido_id = pe.id and pi.cancelado_en is null
       where p.en >= v_desde
    )
    select jsonb_agg(jsonb_build_object('mes', x.mes, 'tipo', x.tipo, 'pedidos', x.pedidos,
                                        'piezas', x.piezas, 'monto', x.monto)
                     order by x.mes desc, x.tipo)
      from (select mes, tipo, count(distinct pedido_id)::int as pedidos, sum(cantidad)::int as piezas,
                   sum(monto) as monto
              from ventas group by mes, tipo) x
  ), '[]'::jsonb);
end;
$$;
comment on function public.ventas_por_mes(int) is
  'Reportes (fase 6): ventas por mes y por tipo según el paso a pagado de la bitácora, sin cancelados.';
revoke all on function public.ventas_por_mes(int) from public, anon, authenticated;
grant execute on function public.ventas_por_mes(int) to authenticated;

-- >>> _aplicar_eleccion · copia literal de 0048_postventa_dinero.sql:3962-4176
create or replace function public._aplicar_eleccion(
  p_comp_id uuid, p_opcion text, p_clabe text, p_titular text, p_banco text,
  p_elegido_por text, p_disponible_desde timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c             public.compensaciones;
  v_cliente     uuid;
  v_saldo       uuid;
  v_credito     numeric;
  v_resta       numeric;
  v_d           numeric;
  v_pago_saldo  uuid;
  v_monto_saldo numeric;
  r             record;
  v_epoch       text := floor(extract(epoch from now()))::bigint::text;
  v_r           jsonb;
  v_medio       text;
  v_caida_total boolean := false;
  b             record;
  v_env         uuid;
  v_sc          boolean := false;  -- 0046: algún tramo del saldo usado no caducaba
  v_exp         date;              -- 0046: la fecha más favorable del saldo usado
  v_hoy         date := (now() at time zone 'America/Mexico_City')::date;  -- 0046
begin
  select * into c from public.compensaciones where id = p_comp_id for update;
  select cliente_id into v_cliente from public.pedidos where id = c.pedido_id;

  -- §9.7 / decisión 12 (verificación cruzada): elegir compensación por retraso cancela esos
  -- renglones como §9.5. Parcial: el núcleo de 3d (convierte la oferta viva, no crea otra).
  -- Total: _cancelar_pedido_interno (sin es_admin; _caida_total lo exigiría desde el servidor).
  -- 0048 (T16; T&C 10.7): solo la PRIMERA elección (esperando_eleccion). Cambiar de reembolso a saldo a
  -- favor (por_transferir) ya no vuelve a cancelar: con el pedido entero ya cancelado exigía
  -- preventa_anticipo y respondía OPCION_NO_DISPONIBLE.
  if c.causa = 'retraso' and p_opcion <> 'esperar'
     and c.estado = 'esperando_eleccion' then  -- 0048 (T16)
    if exists (select 1 from public.pedido_items i
                where i.pedido_id = c.pedido_id and i.cancelado_en is null
                  and not (i.id = any (c.pedido_item_ids))) then
      v_r := public._cancelar_renglones_preventa(c.pedido_id, c.pedido_item_ids, 'retraso',
               'La clienta eligió compensación por el retraso');
      if not coalesce((v_r ->> 'ok')::boolean, false) then
        return v_r;
      end if;
    else
      if (select estado from public.pedidos where id = c.pedido_id) <> 'preventa_anticipo' then
        return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
      end if;
      update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'retraso', saldo_monto = 0
       where id = any (c.pedido_item_ids) and cancelado_en is null;
      perform public._soltar_apartados(c.pedido_item_ids);
      -- R15 (re-revisión de 3b): _cancelar_pedido_interno mide con _bolsa_caida, que deja sin efecto
      -- TODA oferta de retraso viva, también c. Se difiere hasta aplicar la elección (abajo): c sale
      -- de esperando_eleccion y _bolsa ya la cuenta en Kp.
      v_caida_total := true;
    end if;
    select * into c from public.compensaciones where id = p_comp_id;
  end if;

  if p_opcion in ('reembolso', 'efectivo') then
    -- D12 (mapa §3.2): lo cobrado por Mercado Pago vuelve por Mercado Pago aunque llegue una CLABE
    -- (no se guarda); la dueña lo pasa a transferencia al marcarlo, con la CLABE que ya tiene por WhatsApp.
    v_medio := case when p_opcion = 'efectivo' then 'efectivo'
                    when (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id) = 'mercadopago' then 'mercadopago'
                    else 'transferencia' end;
    if v_medio = 'transferencia' then
      insert into public.compensacion_cuentas (compensacion_id, clabe, clabe_ultimos4, titular, banco, purgada_en)
      values (c.id, p_clabe, right(p_clabe, 4), btrim(p_titular), nullif(btrim(coalesce(p_banco, '')), ''), null)
      on conflict (compensacion_id) do update
        set clabe = excluded.clabe, clabe_ultimos4 = excluded.clabe_ultimos4,
            titular = excluded.titular, banco = excluded.banco, purgada_en = null;
    end if;
    -- §9.6: lo pagado con saldo a favor vuelve como saldo a favor, sin bono, en la misma transacción.
    if c.monto_de_saldo > 0 and c.saldo_id is null and v_cliente is not null then
      -- 0046 (D/H03, D4): esa parte vuelve con lo más favorable de lo que se usó.
      select o_sin_caducidad, o_expira_en into v_sc, v_exp
        from public._asignar_saldo_usado(c.pedido_id, c.monto_de_saldo);
      if c.sin_caducidad or v_sc then  -- 0046: también si algún tramo no caducaba
        perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
      end if;
      insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id, expira_en)
      values (v_cliente, c.monto_de_saldo, 'otro', 'disponible', c.pedido_id, v_exp)  -- 0046: expira_en
      returning id into v_saldo;
      perform set_config('saskesita.saldo_sin_caducidad', 'off', true);
    end if;
    update public.compensaciones
       set estado = 'por_transferir',
           opcion_elegida = p_opcion,
           medio_devolucion = v_medio,
           monto_transferir = c.monto_de_pago + c.monto_bonificacion,
           saldo_id = coalesce(c.saldo_id, v_saldo),
           monto_credito = case when coalesce(c.saldo_id, v_saldo) is not null then c.monto_de_saldo end,
           elegido_en = now(),
           elegido_por = p_elegido_por,
           disponible_desde = p_disponible_desde,
           -- A.5 (COH-14): plazo de la tienda, solo con los días inhábiles fijos.
           transferir_antes_de = public._mas_dias_habiles(greatest(now(), p_disponible_desde),
                                   coalesce(public._plazo('reembolso_dias_habiles'), 5)::int, true),
           actualizado_en = now()
     where id = c.id and estado = c.estado;
    perform public._encolar_aviso(c.pedido_id, 'reembolso_registrado', 'clienta',
      jsonb_build_object('compensacion_id', c.id), 'reembolso_registrado:' || c.id || ':' || v_epoch,
      now() + interval '7 days');
    perform public._encolar_aviso(c.pedido_id, 'tienda_reembolso_por_transferir', 'tienda',
      jsonb_build_object('compensacion_id', c.id), 'tienda_reemb:' || c.id, now() + interval '7 days');

  elsif p_opcion = 'credito' then
    v_credito := public._credito_de(c.id);
    delete from public.compensacion_cuentas where compensacion_id = c.id;
    update public.compensaciones
       set opcion_elegida = 'credito', monto_credito = v_credito, monto_transferir = null,
           medio_devolucion = null, transferir_antes_de = null,
           elegido_en = now(), elegido_por = p_elegido_por, actualizado_en = now()
     where id = c.id;
    if c.saldo_id is not null then
      -- Ya había vuelto la parte pagada con saldo (un reembolso que cambia a saldo a favor):
      -- se completa ese mismo saldo, porque saldo_id es único. Si la clienta ya lo usó
      -- (crear_pedido lo deja 'usado' sin bajar monto) o caducó, solo la diferencia queda
      -- disponible: nunca se revive lo ya gastado (I7).
      update public.saldos_a_favor
         set monto = case when estado = 'disponible' then monto else 0 end
                     + (v_credito - coalesce(c.monto_credito, 0)),
             monto_original = monto_original + (v_credito - coalesce(c.monto_credito, 0)),
             estado = 'disponible',
             -- 0046 (D/H03): lo que se completa no nace vencido. Lo que no caducaba sigue
             -- sin caducar; con diferencia > 0, al menos un año desde hoy.
             expira_en = case when expira_en is null or (v_credito - coalesce(c.monto_credito, 0)) <= 0
                              then expira_en
                              else greatest(expira_en, (v_hoy + interval '1 year')::date) end
       where id = c.saldo_id;
      update public.compensaciones set estado = 'credito_emitido' where id = c.id;
    else
      perform public._emitir_credito(c.id);
    end if;
    if (select estado from public.compensaciones where id = c.id) = 'credito_emitido' then
      perform public._encolar_aviso(c.pedido_id, 'credito_emitido', 'clienta',
        jsonb_build_object('compensacion_id', c.id), 'credito_emitido:' || c.id || ':' || v_epoch,
        now() + interval '7 days');
    end if;

  elsif p_opcion = 'esperar' then
    update public.compensaciones
       set estado = 'sin_efecto', opcion_elegida = 'esperar', elegido_en = now(),
           elegido_por = p_elegido_por, actualizado_en = now()
     where id = c.id;
    delete from public.compensacion_renglones where compensacion_id = c.id;
    -- Decisión 12: quien eligió esperar ya no recibe otra oferta con bono.
    update public.pedido_items
       set espera_elegida_en = now()
     where id = any (c.pedido_item_ids) and espera_elegida_en is null;

  elsif p_opcion = 'abonar_saldo' then
    select id, monto into v_pago_saldo, v_monto_saldo
      from public.pagos
     where pedido_id = c.pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null;
    if v_pago_saldo is not null and exists (select 1 from public.comprobantes
                                             where pago_id = v_pago_saldo and estado_revision = 'en_revision') then
      return jsonb_build_object('ok', false, 'error', 'HAY_COMPROBANTE_EN_REVISION');
    end if;
    -- shortcut: si el abono liquidaría un pago de saldo ya creado, se ofrece reembolso o saldo a favor;
    -- liquidarlo aquí exigiría validar_pago_saldo (panel). Ampliar si la dueña lo pide.
    if v_pago_saldo is not null and v_monto_saldo <= c.monto_de_pago then
      return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
    end if;
    v_resta := c.monto_de_pago;
    for r in select id, saldo_monto
               from public.pedido_items
              where pedido_id = c.pedido_id and es_preventa and cancelado_en is null and saldo_monto > 0
              order by id
              for update
    loop
      v_d := least(v_resta, r.saldo_monto);
      update public.pedido_items
         set anticipo_monto = anticipo_monto + v_d, saldo_monto = saldo_monto - v_d
       where id = r.id;
      v_resta := v_resta - v_d;
      exit when v_resta = 0;
    end loop;
    if v_resta > 0 then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
    if v_pago_saldo is not null then
      update public.pagos set monto = monto - c.monto_de_pago where id = v_pago_saldo;
    end if;
    -- El dinero ya es parte del anticipo: deja de ser una devolución pendiente (sale de Kp).
    update public.compensaciones
       set estado = 'sin_efecto', opcion_elegida = 'abonar_saldo', elegido_en = now(),
           elegido_por = p_elegido_por, actualizado_en = now()
     where id = c.id;
    delete from public.compensacion_renglones where compensacion_id = c.id;
  end if;

  if v_caida_total then
    perform public._cancelar_pedido_interno(c.pedido_id, 'retraso',
              'La clienta eligió compensación por el retraso');
    -- fase 5: repartir_fila
    -- §9.5: en la caída total el envío no prestado se devuelve siempre (lo que quede de Bp,
    -- ya sin la oferta elegida).
    select * into b from public._bolsa(c.pedido_id);
    if b.bp > 0 then
      v_env := public._crear_compensacion(c.pedido_id, 'envio_no_prestado', array['reembolso', 'credito'],
                 b.bp, 0, null, null, 'esperando_eleccion',
                 'Envío no prestado: la preventa no llegó a tiempo');
      perform public._encolar_aviso(c.pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', v_env), 'comp_of:' || v_env, now() + interval '7 days');
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', c.id,
    'estado', (select estado from public.compensaciones where id = c.id));
end;
$$;
revoke all on function public._aplicar_eleccion(uuid, text, text, text, text, text, timestamptz)
  from public, anon, authenticated, service_role;

-- >>> cancelar_pedido_panel · copia literal de 0048_postventa_dinero.sql:660-956
create or replace function public.cancelar_pedido_panel(
  p_pedido_id uuid,
  p_motivo text,
  p_destino text default 'ofrecer_eleccion',
  p_constancia jsonb default null,
  p_nota_interna text default null)  -- 0048: argumento nuevo
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped      record;
  v_b        record;
  v_causa    text := btrim(coalesce(p_motivo, ''));  -- 0048: código cerrado (era v_motivo, texto libre)
  v_etiqueta text;                                    -- 0048: lo que llega a la clienta
  v_nota_int text := nullif(btrim(coalesce(p_nota_interna, '')), '');  -- 0048
  v_en_camino boolean;                                -- 0048
  v_ex_fuera boolean;                                 -- 0048 (T10)
  v_admin    uuid;                                    -- 0048
  v_actual   int;                                     -- 0048
  v_reserv   int;                                     -- 0048
  v_libera   int;                                     -- 0048
  v_baja     int;                                     -- 0048
  v_c        jsonb := coalesce(p_constancia, '{}'::jsonb);
  v_nota     text := btrim(coalesce(p_constancia->>'nota', ''));
  v_ref      text := btrim(coalesce(p_constancia->>'referencia', ''));
  v_clabe    text := btrim(coalesce(p_constancia->>'clabe', ''));
  v_hoy      date := (now() at time zone 'America/Mexico_City')::date;
  v_fecha    date;
  v_eleccion boolean;
  v_comp     uuid;
  v_disp     timestamptz;
  v_medio    text;
  v_parcial  numeric;                                 -- 0048: llegó en rondas de «monto incompleto»
  r          record;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0048: etiqueta fija por causa (D9); una causa desconocida no tiene etiqueta.
  v_etiqueta := case v_causa
    when 'danada_antes_envio' then 'Tu pieza se dañó o se perdió antes de enviártela.'
    when 'error_inventario'   then 'Tuvimos un error de inventario: la pieza ya no estaba disponible.'
    -- 0048 (T13): sin «elegiste el reembolso»; con ofrecer_eleccion ella elige después y
    -- con R = 0 (contra entrega sin cobro) no hay nada que reembolsar.
    when 'paquete_perdido'    then 'La paquetería perdió o dañó tu paquete y elegiste cancelar.'
    when 'paquete_regreso'    then 'Tu paquete regresó a la tienda y elegiste cancelar.'
  end;
  -- 0048: sustituye la regla de 5 a 500 caracteres del motivo libre; la nota interna, de 0 a 500.
  if v_etiqueta is null
     or p_destino is null
     or p_destino not in ('ofrecer_eleccion', 'reembolso', 'credito', 'fuera_del_sitio') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- 0048 (T13): la nota larga tiene su propio código (antes salía como MOTIVO_INVALIDO).
  if char_length(coalesce(v_nota_int, '')) > 500 then raise exception 'NOTA_INTERNA_LARGA'; end if;

  -- Locks (§3.6): los pagos pendientes y luego el pedido.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  select id, estado, metodo_pago,
         existencia_enviada_en, existencia_entregada_en  -- 0048 (T10)
    into v_ped
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;
  -- Un entregado solo se cancela al recibir la devolución (T20, 3e).
  if v_ped.estado = 'entregado' then raise exception 'PEDIDO_ESTADO_NO_VALIDABLE'; end if;

  -- 0048 (T10): lo de existencia que ya salió en un mixto que espera la preventa (el criterio
  --       de cancelar_pedido, §2.2). Ya entregado, como un entregado: va por la devolución.
  v_ex_fuera := v_ped.existencia_enviada_en is not null
    and v_ped.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
    and exists (select 1 from public.pedido_items i
                 where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa);
  if v_ex_fuera and v_ped.existencia_entregada_en is not null then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;

  -- 0048: cada causa vale solo en su momento (T&C 9.1 antes del envío; 7.3 y 7.4 en camino).
  -- 0048 (T10): lo de existencia en camino también es «en camino».
  v_en_camino := v_ped.estado in ('enviado', 'en_reparto') or v_ex_fuera;
  if v_en_camino <> (v_causa in ('paquete_perdido', 'paquete_regreso')) then
    raise exception 'CAUSA_NO_APLICA';
  end if;
  -- 0048: en camino solo la administradora, aunque no haya nada pagado (R = 0).
  if v_en_camino and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048 (T18b; T&C 7.3 «tú eliges: reposición de la pieza […] o reembolso»): un paquete perdido que ya
  --       se repuso con otra pieza (reponer_pieza, §13) no se cancela también por «paquete perdido». Si la
  --       pieza nueva también se perdió, la salida es la compensación manual con su constancia
  --       (registrar_compensacion_manual, a propósito libre).
  if v_causa = 'paquete_perdido'
     and exists (select 1 from public.devoluciones dv
                  where dv.pedido_id = p_pedido_id and dv.tipo = 'paquete_perdido'
                    and dv.estado = 'repuesta') then
    raise exception 'REPOSICION_HECHA';
  end if;
  -- 0048 (T10): una revocación de lo de existencia solicitada se resuelve antes (recibirla
  --       compensa esas piezas; cancelado el pedido ya no se podría recibir ni cerrar).
  --       El candado del pedido (arriba) la serializa con solicitar_devolucion.
  if v_ex_fuera and exists (select 1 from public.devoluciones dv
                             where dv.pedido_id = p_pedido_id and dv.tipo = 'revocacion'
                               and dv.estado = 'solicitada') then
    raise exception 'DEVOLUCION_ABIERTA';
  end if;

  if exists (select 1
               from public.comprobantes c
               join public.pagos pg on pg.id = c.pago_id
              where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente'
                and c.estado_revision = 'en_revision') then
    raise exception 'COMPROBANTE_POR_REVISAR';
  end if;

  -- 0048: la constancia (A.5, COH-21) se evalúa una vez; antes solo dentro del destino.
  begin
    v_fecha := (v_c->>'fecha')::date;
  exception when others then
    v_fecha := null;
  end;
  v_eleccion := coalesce(v_c->>'medio', '') in ('whatsapp', 'correo')
    and v_fecha is not null and v_fecha <= v_hoy
    and v_c->'telefono_coincide' = 'true'::jsonb
    and char_length(v_nota) between 5 and 500;
  -- 0048: en camino se cancela solo con lo que eligió la clienta (7.3 reembolso, 7.4 cancelar).
  if v_en_camino and not v_eleccion then
    raise exception 'CONSTANCIA_REQUERIDA';
  end if;

  -- 0048: lo que ya transfirió la clienta en un pago sin aprobar, según la regla
  -- única de «lo que falta» (src/lib/mi-pedido/reglas.ts, rondaConFaltante): por
  -- pago, la ronda rechazada más reciente con faltante; de ella, lo que llegó.
  -- 0048 (T14): la cuenta vive en _recibido_sin_registrar (§10.1: comprobantes.recibido,
  -- fijado al rechazar); va a la bitácora.
  v_parcial := public._recibido_sin_registrar(p_pedido_id);

  -- Bp de la caída total (ofertas de retraso sin efecto y sin lo que retuvo L2).
  -- 0048 (T14): R ya trae lo recibido de un pago incompleto (_bolsa, §5.1).
  select * into v_b from public._bolsa_caida(p_pedido_id);
  -- 0048: con dinero recibido (también el de un pago incompleto), solo la administradora.
  if (v_b.r > 0 or v_parcial > 0) and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select public.reembolso_por(p) into v_medio from public.pedidos p where p.id = p_pedido_id;  -- D12

  -- LFPC 92 (A.5, COH-21): reembolso o saldo a favor solo con la elección de la
  -- clienta registrada; sin ella, el único destino es ofrecer_eleccion.
  if v_b.bp > 0 and p_destino <> 'ofrecer_eleccion' then
    -- 0048: v_fecha y v_eleccion ya se calcularon arriba.
    if (p_destino = 'credito' and not v_eleccion)
       or (p_destino = 'reembolso'
           and not (v_eleccion
                    and (v_medio = 'mercadopago'  -- D12: se devuelve por Mercado Pago, sin CLABE
                         or (public._clabe_valida(v_clabe)
                             and char_length(btrim(coalesce(v_c->>'titular', ''))) between 3 and 120
                             and char_length(btrim(coalesce(v_c->>'banco', ''))) between 2 and 60))))
       or (p_destino = 'fuera_del_sitio'
           and not (char_length(v_nota) between 5 and 500 and char_length(v_ref) between 3 and 120)) then
      raise exception 'CONSTANCIA_REQUERIDA';
    end if;
  end if;

  -- Contra entrega de legado ya en logística y sin cobrar (#1005): cancelar_pedido
  -- solo libera la reserva en estados abiertos, así que se libera aquí.
  if v_ped.metodo_pago = 'contra_entrega'
     and v_ped.estado in ('en_preparacion', 'enviado', 'en_reparto')
     and not exists (select 1 from public.pagos
                      where pedido_id = p_pedido_id and estado = 'aprobado') then
    select ua.id into v_admin  -- 0048: quién dio la baja (bitácora del inventario)
      from public.usuarios_admin ua
     where ua.auth_user_id = (select auth.uid())
     limit 1;
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      -- 0048: se lee y se bloquea la fila (era perform … for update).
      select stock_actual, stock_reservado into v_actual, v_reserv
        from public.inventario where variante_id = r.variante_id for update;
      if not found then continue; end if;
      v_libera := least(r.cantidad, v_reserv);  -- igual que greatest(0, stock_reservado - cantidad)
      -- 0048 (T2 §3): en camino la pieza está fuera; deja de contar hasta que vuelva.
      -- Nunca por debajo de lo que sigue apartado para otros (chk de la 0017).
      v_baja := case when v_en_camino
                     then least(r.cantidad, v_actual - (v_reserv - v_libera)) else 0 end;
      update public.inventario
         set stock_reservado = v_reserv - v_libera,
             stock_actual = v_actual - v_baja,  -- 0048
             actualizado_en = now()
       where variante_id = r.variante_id;
      if v_baja > 0 then  -- 0048: la bitácora guarda lo aplicado
        insert into public.movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
        values (r.variante_id, -v_baja, 'ajuste', v_admin, p_pedido_id, 'en_camino_cancelado');
      end if;
    end loop;
  end if;

  perform public._caida_total(p_pedido_id, 'panel', v_etiqueta);  -- 0048: la etiqueta fija, no el texto libre

  -- 0048: la causa y la nota interna quedan en la bitácora; la nota nunca llega a la clienta.
  -- También la constancia de lo que eligió la clienta (D10; en camino siempre la hay) y lo
  -- que llegó en rondas de «monto incompleto» (0048, T14: la compensación ya lo incluye).
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'CANCELAR_PANEL',
          jsonb_build_object('estado', v_ped.estado),
          jsonb_build_object('causa', v_causa, 'nota_interna', v_nota_int,
                             'destino', case when v_b.bp > 0 then p_destino end)
          || case when v_eleccion
                  then jsonb_build_object('constancia',
                         jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                                            'telefono_coincide', true, 'nota', v_nota))
                  else '{}'::jsonb end
          || case when v_parcial > 0
                  then jsonb_build_object('recibido_sin_registrar', v_parcial)
                  else '{}'::jsonb end);

  if v_b.bp > 0 then
    -- Total (§9.6): monto_de_pago = Bp; el saldo aplicado ya lo devolvió la caída.
    v_comp := public._crear_compensacion(
      p_pedido_id, 'cancelacion_con_pago',
      case when v_ped.metodo_pago = 'contra_entrega'
           then array['reembolso', 'credito', 'efectivo']
           else array['reembolso', 'credito'] end,
      v_b.bp, 0, null, null, 'esperando_eleccion', v_etiqueta);  -- 0048: etiqueta

    if p_destino = 'ofrecer_eleccion' then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp,
                           'causa_cancelacion', v_causa),  -- 0048: para la línea de T&C 9.4
        'comp_of:' || v_comp, now() + interval '7 days');

    elsif p_destino = 'credito' then
      update public.compensaciones
         set opcion_elegida = 'credito', monto_credito = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             constancia = jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                                             'telefono_coincide', true, 'nota', v_nota)
       where id = v_comp;
      perform public._emitir_credito(v_comp);
      -- Quien llama a _emitir_credito encola el aviso (regla del mapa §3.2, como _aplicar_eleccion de 3e).
      -- Invitada → credito_pendiente_cuenta: su aviso es compensacion_ofrecida (la reclama con cuenta + código).
      if (select estado from public.compensaciones where id = v_comp) = 'credito_emitido' then
        perform public._encolar_aviso(p_pedido_id, 'credito_emitido', 'clienta',
          jsonb_build_object('compensacion_id', v_comp,
                             'causa_cancelacion', v_causa),  -- 0048: para la línea de la bonificación
          'credito_emitido:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
          now() + interval '7 days');
      else
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
          jsonb_build_object('compensacion_id', v_comp,
                             'causa_cancelacion', v_causa),  -- 0048
          'comp_of:' || v_comp, now() + interval '7 days');
      end if;

    elsif p_destino = 'reembolso' then
      v_disp := now() + interval '24 hours';
      update public.compensaciones
         set estado = 'por_transferir', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             medio_devolucion = v_medio,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             constancia = jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                                             'telefono_coincide', true, 'nota', v_nota),
             disponible_desde = v_disp,
             transferir_antes_de = public._mas_dias_habiles(
               v_disp, public._plazo('reembolso_dias_habiles')::int, true)
       where id = v_comp;
      if v_medio = 'transferencia' then
        insert into public.compensacion_cuentas(compensacion_id, clabe, clabe_ultimos4, titular, banco)
        values (v_comp, v_clabe, right(v_clabe, 4), btrim(v_c->>'titular'), btrim(v_c->>'banco'));
      end if;
      perform public._encolar_aviso(p_pedido_id, 'reembolso_registrado', 'clienta',
        jsonb_build_object('compensacion_id', v_comp,
                           'causa_cancelacion', v_causa),  -- 0048: para la línea de la bonificación
        'reembolso_registrado:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
        now() + interval '7 days');

    else -- fuera_del_sitio: la dueña ya le devolvió por fuera.
      update public.compensaciones
         set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             transferido_en = now(), transferido_por = auth.uid(),
             referencia = v_ref, nota = v_etiqueta || ' · ' || v_nota  -- 0048: etiqueta
       where id = v_comp;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', v_comp,
                            'destino', case when v_b.bp > 0 then p_destino end);
end;
$$;
revoke all on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) to authenticated;

-- >>> _mi_pedido_compensaciones · copia literal de 0048_postventa_dinero.sql:4195-4228
create or replace function public._mi_pedido_compensaciones(p_pedido_id uuid, p_por_sesion boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'causa', c.causa,
           'monto_de_pago', c.monto_de_pago,
           'monto_de_saldo', c.monto_de_saldo,
           'bono_pct', coalesce(c.bono_pct, 0),
           'opciones', to_jsonb(c.opciones),
           'estado', c.estado,
           'requiere_codigo', case
                                when c.estado = 'credito_pendiente_cuenta' then true
                                when c.estado in ('esperando_eleccion', 'por_transferir')
                                  then not coalesce(p_por_sesion, false)
                                else false
                              end,
           'requiere_sesion', c.estado = 'credito_pendiente_cuenta',
           'sin_caducidad', c.sin_caducidad,
           -- D12: cómo llega el reembolso; con 'mercadopago' la pantalla no pide CLABE (3g).
           'reembolso_por', (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id),
           -- 0048 (T17): de cuánto sería el saldo a favor (el mismo monto que pide el código).
           'credito', case when c.estado in ('credito_emitido', 'credito_pendiente_cuenta')
                             then coalesce(c.monto_credito, public._credito_de(c.id))
                           else public._credito_de(c.id) end)
           order by c.creado_en, c.id), '[]'::jsonb)
    from public.compensaciones c
   where c.pedido_id = p_pedido_id
     and c.estado not in ('propuesta', 'cancelada', 'sin_efecto');
$$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;

-- >>> _cancelacion_clienta · copia literal de 0036_pedido_confiable.sql:6576-6687
create or replace function public._cancelacion_clienta(
  p_pedido_id uuid, p_avisado_en timestamptz, p_item_ids uuid[], p_constancia jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.pedidos;
  v_limite timestamptz;
  v_total  boolean := p_item_ids is null;
  v_comp   uuid;
  v_res    jsonb;
  b        record;
  v_extra  numeric := 0;
  v_sufijo text := '';
begin
  select * into v from public.pedidos where id = p_pedido_id for update;
  if v.estado not in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado', 'en_preparacion') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;

  -- T&C 8.1: en preventa, el 100 % dura hasta el último día de gracia; después aplica L2.
  select max(pg.vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int))
    into v_limite
    from public.pagos pg
   where pg.pedido_id = p_pedido_id and pg.concepto = 'saldo' and pg.estado = 'pendiente'
     and pg.cerrado_en is null and pg.vence_en is not null;
  if v_limite is not null and p_avisado_en > v_limite then
    return jsonb_build_object('ok', false, 'error', 'FUERA_DE_PLAZO');
  end if;

  if not v_total then
    if exists (select 1 from unnest(p_item_ids) as x(id)
                where not exists (select 1 from public.pedido_items i
                                   where i.id = x.id and i.pedido_id = p_pedido_id
                                     and i.es_preventa and i.cancelado_en is null)) then
      return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
    end if;
    -- Si esos renglones son todo lo que queda activo, es la cancelación del pedido completo.
    v_total := not exists (select 1 from public.pedido_items i
                            where i.pedido_id = p_pedido_id and i.cancelado_en is null
                              and not (i.id = any (p_item_ids)));
    -- Antes del anticipo verificado, cancelar una parte exigiría rehacer el pago inicial.
    if not v_total and v.estado <> 'preventa_anticipo' then
      return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
    end if;
  end if;

  -- Decisión 7 (verificación cruzada): si lo de existencia ya salió, solo se cancela la
  -- preventa; esas piezas se devuelven con «Quiero devolverlo» cuando lleguen. Si ya se
  -- devolvió todo (o la reversa de la pena dejó el pedido en preventa_anticipo), solo quedan
  -- renglones de preventa y el pedido completo sí se cancela (H5, n.º 3).
  if v_total and v.existencia_enviada_en is not null
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa) then
    return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
  end if;

  if v_total then
    -- A.2: antes de la revocación, las ofertas de retraso vivas quedan sin efecto. En la parcial
    -- lo hace _cancelar_renglones_preventa (3d) con causa revocacion, que además devuelve al
    -- detector los otros renglones de una oferta compartida (retraso_ofrecido_en = null).
    with sin_efecto as (
      update public.compensaciones c
         set estado = 'sin_efecto',
             nota = concat_ws(' · ', c.nota, 'Sin efecto: la clienta canceló'),
             actualizado_en = now()
       where c.pedido_id = p_pedido_id and c.causa = 'retraso'
         and c.estado in ('propuesta', 'esperando_eleccion')
      returning c.id)
    delete from public.compensacion_renglones cr using sin_efecto s where cr.compensacion_id = s.id;
    perform public._cancelar_pedido_interno(p_pedido_id, 'clienta', 'La clienta canceló su compra');
    -- A.2 (COH-11): la cancelación cuenta desde el aviso, no desde el clic.
    update public.pedidos set cancelado_en = least(p_avisado_en, now()) where id = p_pedido_id;
    -- fase 5: repartir_fila
    -- Cancelación total (3b, mapa §3.2): sin lo que retuvo L2. Después de cancelar es
    -- idempotente: las ofertas ya están sin efecto y Sr ya trae lo que se repuso.
    select * into b from public._bolsa_caida(p_pedido_id);
    -- A.1.1 (L1): el envío extra que sí se prestó no se devuelve en una revocación posterior,
    -- aunque se haya devuelto lo de existencia y el pedido completo se cancele después.
    if v.existencia_enviada_en is not null then
      select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_extra
        from public.pagos g
       where g.pedido_id = p_pedido_id and g.concepto = 'envio_extra' and g.estado = 'aprobado';
    end if;
    if b.bp - v_extra > 0 or b.bs > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, 'revocacion', public._opciones_devolucion(p_pedido_id),
                                           greatest(b.bp - v_extra, 0), greatest(b.bs, 0));
    end if;
  else
    v_res := public._cancelacion_clienta_parcial(p_pedido_id, p_item_ids);
    v_comp := (v_res ->> 'compensacion_id')::uuid;
    v_sufijo := ':' || floor(extract(epoch from now()))::bigint;
  end if;

  if v_comp is not null and p_constancia is not null then
    update public.compensaciones set constancia = p_constancia where id = v_comp;
  end if;

  perform public._encolar_aviso(p_pedido_id, 'cancelaste_tu_compra', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp)),
    'cancelaste_tu_compra:' || p_pedido_id || v_sufijo, now() + interval '7 days');
  perform public._encolar_aviso(p_pedido_id, 'tienda_cancelacion_clienta', 'tienda',
    jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp)),
    'cancel:' || p_pedido_id || v_sufijo, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'total', v_total, 'compensacion_id', v_comp,
    'estado', (select estado from public.pedidos where id = p_pedido_id));
end;
$$;
revoke all on function public._cancelacion_clienta(uuid, timestamptz, uuid[], jsonb) from public, anon, authenticated, service_role;

-- >>> _mi_pedido_cancelacion · copia literal de 0048_postventa_dinero.sql:1714-1829
create or replace function public._mi_pedido_cancelacion(p_pedido_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v       public.pedidos;
  d       public.devoluciones;
  v_hasta timestamptz;
  v_puede boolean := false;
  v_espera boolean;  -- 0048 (T10)
  v_exist  uuid[];   -- 0048 (T10)
begin
  select * into v from public.pedidos where id = p_pedido_id;
  select * into d
    from public.devoluciones
   where pedido_id = p_pedido_id and tipo = 'revocacion'
   order by solicitada_en desc
   limit 1;
  -- 0048 (T10): lo de existencia ya salió y el pedido sigue esperando la preventa (§4.5).
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if v_espera then
    select coalesce(array_agg(i.id order by i.id), '{}') into v_exist
      from public.pedido_items i
     where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa;
  end if;

  if v.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado', 'en_preparacion') then
    -- T&C 8.1: el mismo límite que _cancelacion_clienta (fin de la gracia del saldo de preventa).
    select max(pg.vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int))
      into v_hasta
      from public.pagos pg
     where pg.pedido_id = p_pedido_id and pg.concepto = 'saldo' and pg.estado = 'pendiente'
       and pg.cerrado_en is null and pg.vence_en is not null;
    v_puede := v_hasta is null or now() <= v_hasta;
    -- Decisión 7 + guarda de la parcial: con lo de existencia ya enviado, cancelar_por_clienta solo
    -- deja cancelar la preventa y solo en preventa_anticipo. Fuera de ahí (p. ej. por_validar con el
    -- comprobante del saldo en revisión) rechaza el total y la parcial: no se ofrece lo que falla.
    if v.existencia_enviada_en is not null and v.estado <> 'preventa_anticipo'
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa) then
      v_puede := false;
    end if;
  elsif v.estado in ('enviado', 'en_reparto', 'entregado') then
    -- «Quiero devolverlo»: sin entregado_en la ventana sigue abierta (COH-08).
    v_hasta := public._devolver_hasta(v.entregado_en);
    v_puede := (v_hasta is null or now() <= v_hasta)
               and coalesce(d.estado not in ('solicitada', 'recibida'), true);
  end if;

  return jsonb_build_object(
    'puede_cancelar', v_puede,
    'solo_preventa', v_puede and v.estado = 'preventa_anticipo'
      and exists (select 1 from public.pedido_items i
                   where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null)
      and exists (select 1 from public.pedido_items i
                   where i.pedido_id = p_pedido_id and not i.es_preventa and i.cancelado_en is null),
    -- Decisión 7: con lo de existencia ya enviado, «Mi pedido» solo ofrece cancelar la preventa.
    'existencia_enviada', v.existencia_enviada_en is not null,
    'cancelar_hasta', v_hasta,
    -- 0048 (T15): si un comprobante tardío todavía reactiva el pedido (la guarda de aprobar_revision,
    --       _pedido_reactivable §10.8): solo así «Mi pedido» dice que elegir cierra la reactivación.
    'reactivable', public._pedido_reactivable(p_pedido_id, null),
    'devolucion', case when d.id is not null then jsonb_build_object(
      'id', d.id,
      'estado', d.estado,
      -- 0048 (T10): esperando la preventa, desde que recibió lo de existencia (D12).
      'devolver_hasta', public._devolver_hasta(case when v_espera then v.existencia_entregada_en
                                                    else v.entregado_en end),
      'enviar_antes_de', case when d.estado = 'solicitada' and d.enviado_en is null
                              then public._mas_dias_habiles(d.avisado_en,
                                     coalesce(public._plazo('devolucion_envio_dias_habiles'), 10)::int)
                         end,
      -- 0048 (T5, C/H3): el descuento por daño y su motivo (los dos o ninguno).
      -- 0048 (T6): lo que DE VERDAD se retuvo (con la bolsa corta, menos que lo pedido); sin
      --       nada retenido, sin descuento.
      'descuento_dano', nullif(coalesce(d.descuento_retenido_pago, 0) + coalesce(d.descuento_retenido_saldo, 0), 0),
      'descuento_motivo', case when coalesce(d.descuento_retenido_pago, 0) + coalesce(d.descuento_retenido_saldo, 0) > 0
                               then d.descuento_motivo end,
      -- 0048 (T6, C/H3): por qué no se aceptó; «Mi pedido» lo muestra.
      'motivo_rechazo', d.motivo_rechazo)
    end,
    -- 0048 (T10, C/H8; T&C 8.1, D12): «Tus piezas de existencia» de un mixto que espera la
    --       preventa. puede = dentro de los 5 días hábiles desde que las recibió (abierta sin
    --       fecha) y sin otra revocación abierta; item_ids son las que «Quiero devolverlas» manda.
    'devolver_existencia', case when v_espera and cardinality(v_exist) > 0 then jsonb_build_object(
      'puede', (v.existencia_entregada_en is null
                or now() <= public._devolver_hasta(v.existencia_entregada_en))
               and coalesce(d.estado not in ('solicitada', 'recibida'), true),
      'devolver_hasta', public._devolver_hasta(v.existencia_entregada_en),
      'entregada_en', v.existencia_entregada_en,
      'item_ids', to_jsonb(v_exist))
    end)
    -- 0048 (T18; T&C 7.3): «Te enviamos otra pieza» por cada reclamación repuesta (§13), con sus
    --       piezas y la guía si ya la hay. Sin reposiciones, la llave no va.
    || coalesce((select jsonb_build_object('reposiciones', jsonb_agg(jsonb_build_object(
           'id', dr.id,
           'tipo', dr.tipo,
           'repuesta_en', dr.repuesta_en,
           'guia', dr.reposicion_guia,
           'paqueteria', dr.reposicion_paqueteria,
           'piezas', (select coalesce(jsonb_agg(jsonb_build_object(
                               'producto_nombre', i.producto_nombre, 'variante_desc', i.variante_desc,
                               'cantidad', (x->>'cantidad')::int) order by i.producto_nombre, i.id), '[]'::jsonb)
                        from jsonb_array_elements(dr.reposicion_piezas) x
                        join public.pedido_items i on i.id = (x->>'item_id')::uuid))
           order by dr.repuesta_en, dr.id))
         from public.devoluciones dr
        where dr.pedido_id = p_pedido_id and dr.estado = 'repuesta'
       having count(*) > 0), '{}'::jsonb);
end;
$$;
revoke all on function public._mi_pedido_cancelacion(uuid) from public, anon, authenticated, service_role;

-- >>> registrar_regreso_paquete · copia literal de 0048_postventa_dinero.sql:511-578
create or replace function public.registrar_regreso_paquete(p_pedido_id uuid, p_volvio boolean, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota   text := btrim(coalesce(p_nota, ''));
  v_ped    public.pedidos;
  v_admin  uuid;
  v_piezas int := 0;
  r        record;
begin
  if not public.es_personal('{administradora,auxiliar,almacen}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_volvio is null then raise exception 'MOTIVO_INVALIDO'; end if;
  -- 0048 (T13, C/H15): la nota mal escrita tiene su propio código, que dice qué falta.
  if char_length(v_nota) not between 5 and 300 then raise exception 'NOTA_REGRESO_INVALIDA'; end if;

  v_ped := public._bloquear_pedido(p_pedido_id);
  if v_ped.id is null then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.regreso_pendiente_desde is null then
    if exists (select 1 from public.auditoria_pedidos a
                where a.tabla = 'pedidos' and a.registro_id = p_pedido_id and a.accion = 'REGRESO_PAQUETE') then
      return jsonb_build_object('ok', true, 'ya_registrado', true);
    end if;
    raise exception 'REGRESO_NO_PENDIENTE';
  end if;

  if p_volvio then
    select ua.id into v_admin
      from public.usuarios_admin ua
     where ua.auth_user_id = (select auth.uid())
     limit 1;
    -- La misma cuenta que paquetes_por_volver (§2.4).
    for r in
      select mi.variante_id,
             (- coalesce(sum(mi.delta) filter (where mi.motivo = 'venta_web'
                   or (mi.motivo = 'ajuste' and mi.nota = 'en_camino_cancelado')), 0)
              - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                   and mi.nota = 'reposicion_cancelacion'), 0))::int as a_reponer
        from public.movimientos_inventario mi
       where mi.pedido_id = p_pedido_id and mi.variante_id is not null
       group by mi.variante_id
       order by mi.variante_id
    loop
      continue when r.a_reponer <= 0;
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      continue when not found;
      update public.inventario
         set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
      values (r.variante_id, r.a_reponer, 'ajuste', v_admin, p_pedido_id, 'reposicion_cancelacion');
      v_piezas := v_piezas + r.a_reponer;
    end loop;
  end if;

  update public.pedidos set regreso_pendiente_desde = null where id = p_pedido_id;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'REGRESO_PAQUETE',
          jsonb_build_object('regreso_pendiente_desde', v_ped.regreso_pendiente_desde),
          jsonb_build_object('volvio', p_volvio, 'nota', v_nota, 'piezas', v_piezas));

  return jsonb_build_object('ok', true, 'ya_registrado', false, 'volvio', p_volvio, 'piezas', v_piezas);
end;
$$;
revoke all on function public.registrar_regreso_paquete(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.registrar_regreso_paquete(uuid, boolean, text) to authenticated;

-- >>> paquetes_por_volver · copia literal de 0048_postventa_dinero.sql:585-613
create or replace function public.paquetes_por_volver()
returns table(pedido_id uuid, numero text, cancelado_en timestamptz,
              regreso_pendiente_desde timestamptz, guia text, piezas int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar,almacen}') then raise exception 'ROL_INSUFICIENTE'; end if;
  return query
    select p.id, p.numero, p.cancelado_en, p.regreso_pendiente_desde,
           coalesce(p.guia_tracking, p.guia_existencia),  -- T10
           coalesce((select sum(x.a_reponer)
                       from (select (- coalesce(sum(mi.delta) filter (where mi.motivo = 'venta_web'
                                         or (mi.motivo = 'ajuste' and mi.nota = 'en_camino_cancelado')), 0)
                                     - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                                         and mi.nota = 'reposicion_cancelacion'), 0)) as a_reponer
                               from public.movimientos_inventario mi
                              where mi.pedido_id = p.id and mi.variante_id is not null
                              group by mi.variante_id) x
                      where x.a_reponer > 0), 0)::int
      from public.pedidos p
     where p.regreso_pendiente_desde is not null
     order by p.regreso_pendiente_desde, p.id;
end;
$$;
revoke all on function public.paquetes_por_volver() from public, anon, authenticated;
grant execute on function public.paquetes_por_volver() to authenticated;


-- >>> disparar_avisos · copia literal de 0036_pedido_confiable.sql:9140-9177
create or replace function public.disparar_avisos()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url     text;
  v_secreto text;
  v_id      bigint;
begin
  if coalesce((public._config('avisos')->>'pausado')::boolean, false) then return null; end if;
  if not exists (select 1 from public.avisos
                  where enviado_en is null and descartado_en is null
                    and enviar_desde <= now() and caduca_en > now()
                    and (tomado_en is null or tomado_en < now() - interval '10 minutes')) then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'saskesita_url_avisos';
  select decrypted_secret into v_secreto from vault.decrypted_secrets where name = 'saskesita_cron_secret';
  if v_url is null or v_secreto is null then
    insert into public.procesos_incidencias (proceso, error, creado_en)
    values ('disparar_avisos', 'FALTAN_SECRETOS_VAULT', now());
    return null;
  end if;
  -- La ruta corta a los 45 s; pg_net espera hasta 55 s antes de marcar timed_out.
  v_id := net.http_post(
            url := v_url,
            body := '{}'::jsonb,
            params := '{}'::jsonb,
            headers := jsonb_build_object('Authorization', 'Bearer ' || v_secreto,
                                          'Content-Type', 'application/json'),
            timeout_milliseconds := 55000);
  insert into public.avisos_disparos (request_id, creado_en) values (v_id, now());
  return v_id;
end;
$$;
revoke all on function public.disparar_avisos() from public, anon, authenticated, service_role;

-- >>> _avisame_encolar · copia literal de 0039_avisame.sql:103-136 (B6 T10, 4: sin el candado por suscripción)
create or replace function public._avisame_encolar(p_avisame_id uuid)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not exists (select 1 from public.avisame a where a.id = p_avisame_id and a.avisado_en is null) then
    return null;
  end if;
  if exists (select 1 from public.avisos av
              where av.tipo = 'avisame_disponible' and av.datos->>'avisame_id' = p_avisame_id::text
                and av.enviado_en is null and av.descartado_en is null) then
    return null;
  end if;
  -- La clave cambia en cada encolado (microsegundos de reloj, no txid_current): con la
  -- misma clave _encolar_aviso devolvería el aviso anterior (quizá descartado) en vez
  -- de crear otro, p. ej. dos subidas dentro de una misma transacción.
  v_id := public._encolar_aviso(
    null, 'avisame_disponible', 'clienta',
    jsonb_build_object('avisame_id', p_avisame_id),
    'avisame:' || p_avisame_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint,
    now() + interval '48 hours');
  -- Con la tienda apagada _encolar_aviso lo deja descartado: no cuenta como encolado.
  if exists (select 1 from public.avisos av where av.id = v_id and av.descartado_en is not null) then
    return null;
  end if;
  return v_id;
end;
$$;
revoke all on function public._avisame_encolar(uuid) from public, anon, authenticated, service_role;

-- >>> cancelar_por_clienta_panel · copia literal de 0036_pedido_confiable.sql:6734-6780 (B6 T10, 2: acepta un
-- aviso anterior a la compra)
create or replace function public.cancelar_por_clienta_panel(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean,
  p_nota text, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      public.pedidos;
  v_prev jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_origen is null or p_origen not in ('correo', 'whatsapp') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  if p_avisado_en is null or p_avisado_en > now() then
    return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
  end if;
  if not coalesce(p_telefono_coincide, false) then
    return jsonb_build_object('ok', false, 'error', 'TELEFONO_NO_COINCIDE');
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  p_item_ids := nullif(p_item_ids, '{}');

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  v_prev := public._cancelacion_ya_hecha(v.id, p_item_ids);
  if v_prev is not null then
    return v_prev;
  end if;

  return public._cancelacion_clienta(v.id, p_avisado_en, p_item_ids,
    jsonb_build_object('medio', p_origen, 'fecha', p_avisado_en, 'telefono_coincide', true,
                       'nota', btrim(p_nota), 'registrado_por', auth.uid()));
end;
$$;
revoke all on function public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[])
  to authenticated;

-- >>> _disparar_avisame_preventa · copia literal de 0039_avisame.sql:168-191 (B7 T0, 2: sin el orden por id)
create or replace function public._disparar_avisame_preventa(p_producto_id uuid)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_a public.avisame;
  v_n int := 0;
begin
  for v_a in
    select * from public.avisame a
     where a.producto_id = p_producto_id and a.avisado_en is null
       and a.tipo in ('preventa_lugar', 'preventa_reabre')
  loop
    if public._avisame_comprable(v_a) and public._avisame_encolar(v_a.id) is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke all on function public._disparar_avisame_preventa(uuid) from public, anon, authenticated, service_role;

-- >>> enviar_existencia_mixto · copia literal de 0036_pedido_confiable.sql:6173-6203 (B7-quater T1, [7]: sin
-- «vacío = ahora»: un aviso nulo es AVISO_FUTURO)
create or replace function public.enviar_existencia_mixto(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_origen is null or p_origen not in ('correo', 'whatsapp')
     or char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if p_avisado_en is null or p_avisado_en > now() then
    raise exception 'AVISO_FUTURO';
  end if;
  v_res := public._crear_cargo_envio_extra(p_pedido_id);
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, actor_auth_uid)
  values ('pedidos', p_pedido_id, 'PEDIR_ENVIO_EXISTENCIA', null,
          jsonb_build_object('origen', p_origen, 'avisado_en', p_avisado_en, 'nota', btrim(p_nota),
                             'pago_id', v_res ->> 'pago_id'),
          auth.uid());
  return v_res;
end;
$$;
revoke all on function public.enviar_existencia_mixto(uuid, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.enviar_existencia_mixto(uuid, text, timestamptz, text) to authenticated;

notify pgrst, 'reload schema';
commit;
