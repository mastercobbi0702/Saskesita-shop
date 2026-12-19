-- ============================================================================
-- Saskesita · 0049 · Preventas y «Avísame» (plan «antes de encender», B5)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo con su
-- sección; hay una sola redefinición de cada función, marcada con `-- 0049:`):
-- - D/H01 (T&C 6.12): la oferta por retraso solo termina cuando llega la pieza;
--   se quita «Sí viene, con fecha».
-- - B/PV-02 (T&C 6.1): con pedidos por llegar, la fecha estimada de una
--   preventa solo se mueve con «Cambiar fecha y avisar».
-- - bug:avisame-reactivar: «Avísame» también sale al reactivar el producto o
--   la variante, y al reponer como lo hace la dueña.
-- - B/PV-06 (T&C 6.9): plazo nuevo para liquidar una preventa cuando la clienta
--   no pudo pagar por una causa nuestra o por fuerza mayor. Al revertir la pena,
--   lo que llegó del saldo en rondas de «monto incompleto» vuelve al pago (su
--   «pago_incompleto» sin pagar queda cancelada, con rastro). Lo devuelto «sin
--   pena» ya no se resta como retenido por L2 en una caída posterior
--   (_bolsa_caida y _compensar_recibido).
-- Redefine (desde su definición vigente, copiada completa): las que cada
-- sección diga; la guarda de abajo pide las que el bloque toma de 0036, 0039
-- y 0040. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0049.sql
-- Guía: docs/runbooks/antes-de-encender.md §0049
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regprocedure('public._revertir_pena_preventa(uuid,date)') is null
     or to_regprocedure('public.descartar_oferta_retraso(uuid,text,text)') is null
     or to_regprocedure('public._avisame_por_inventario()') is null
     or to_regprocedure('public.cambiar_fecha_estimada(uuid,date,text)') is null then
    raise exception 'GUARDA_0049: faltan 0036/0039/0040';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0048.
  if to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])') is null then
    raise exception 'Falta la 0048 (registrar_bonificacion_pedido): aplícala antes';
  end if;
end $$;

-- ── H01 · la oferta por retraso solo termina con «ya llegó» (B5 T1; T&C 6.11 y 6.12) ──
-- «Si tu pieza llega antes de que elijas, la oferta termina» (6.12): la llegada es lo único
-- que la termina. Se quita «Sí viene, con fecha», que dejaba ocultarla sin que llegara.

-- 0049: el CHECK solo admite 'ya_llego'. NOT VALID primero (no recorre la tabla con el
-- candado tomado); se valida solo si no quedan filas viejas 'si_viene_con_fecha' (una base
-- local de corridas viejas puede traerlas). Las escrituras nuevas se revisan desde ya.
alter table public.compensaciones drop constraint if exists compensaciones_descarte_motivo_check;
alter table public.compensaciones add constraint compensaciones_descarte_motivo_check
  check (descarte_motivo = 'ya_llego') not valid;
do $$ begin
  if not exists (select 1 from public.compensaciones
                  where descarte_motivo is not null and descarte_motivo <> 'ya_llego') then
    alter table public.compensaciones validate constraint compensaciones_descarte_motivo_check;
  end if;
end $$;

-- [P administradora] «Ya llegó» solo descarta una propuesta cuya pieza ya se registró como
-- llegada. En la práctica, registrar_llegada ya la deja sin efecto (_ofertas_retraso_sin_efecto
-- con 'ya_llego'); aquí solo queda el camino idempotente.
-- Copiada completa de 0036 (no la redefine ninguna de 0037–0048).
create or replace function public.descartar_oferta_retraso(p_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c     public.compensaciones;
  -- 0049: sin v_hoy (solo lo usaba «sí viene, con fecha»).
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0049: el único motivo es 'ya_llego' (T&C 6.12).
  if p_motivo is distinct from 'ya_llego' or char_length(btrim(coalesce(p_nota, ''))) < 5 then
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

  -- 0049: sustituye a FECHA_NO_MOVIDA. Mientras una pieza viva de la oferta no tenga su
  -- llegada registrada, la oferta sigue en pie.
  if exists (select 1 from public.pedido_items i
              where i.id = any (c.pedido_item_ids) and i.cancelado_en is null
                and i.llegada_registrada_en is null) then
    raise exception 'LLEGADA_NO_REGISTRADA';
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

-- ── PV-02 · la fecha con pedidos por llegar solo se mueve avisando (B5 T2; T&C 6.1) ──
-- Con pedidos por llegar, la fecha estimada solo cambia con «Cambiar fecha y avisar»
-- (cambiar_fecha_estimada, 0040), que manda el correo de la nueva fecha. Mismo modismo que
-- _inventario_reservado_directo (0036): security invoker, así que bloquea el update directo de
-- la sesión del panel (authenticated/anon) y deja pasar cualquier RPC security definer (corre
-- como su dueño), service_role y postgres. Los estados son los mismos que los de los correos
-- de cambiar_fecha_estimada. Bajo RLS la consulta corre como quien edita: solo llega aquí
-- quien ya escribe productos (la administradora), y ella ve todos los pedidos y renglones.
-- cambiar_fecha_estimada NO se redefine.
create or replace function public._productos_fecha_con_pedidos()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and exists (select 1
                   from public.pedido_items i
                   join public.variantes v on v.id = i.variante_id
                   join public.pedidos pe on pe.id = i.pedido_id
                  where v.producto_id = new.id and i.es_preventa and i.cancelado_en is null
                    and i.llegada_registrada_en is null
                    and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')) then
    raise exception 'FECHA_CON_PEDIDOS';
  end if;
  return new;
end;
$$;
revoke all on function public._productos_fecha_con_pedidos() from public, anon, authenticated, service_role;
drop trigger if exists trg_productos_fecha_con_pedidos on public.productos;
create trigger trg_productos_fecha_con_pedidos
  before update of fecha_estimada_llegada on public.productos
  for each row when (old.fecha_estimada_llegada is distinct from new.fecha_estimada_llegada)
  execute function public._productos_fecha_con_pedidos();

-- ── Avísame · no se pierde al reactivar el producto o la variante (B5 T5; bug:avisame-reactivar, D7) ──
-- Antes solo había un disparo, por inventario, y encolaba aunque la pieza no se pudiera
-- comprar (producto o variante inactivos): tomar_avisos lo descartaba por la premisa y la
-- clienta se quedaba sin su aviso. Ahora el aviso se encola solo cuando la pieza se puede
-- comprar (_avisame_comprable, 0039) y también al reactivar el producto o la variante.
-- _avisame_encolar (0039) sigue garantizando un aviso vivo por persona, y con la tienda
-- apagada lo deja descartado ('inactivo'), como siempre.

-- Copiada completa de 0039:140-160 (no la redefine ninguna de 0040–0048).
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
      where a.tipo = 'reposicion' and a.variante_id = new.variante_id and a.avisado_en is null
        -- 0049: solo si se puede comprar (producto y variante activos, no en preventa).
        and public._avisame_comprable(a);
  end if;
  return null;
end;
$$;
revoke all on function public._avisame_por_inventario() from public, anon, authenticated, service_role;
drop trigger if exists trg_inventario_avisame on public.inventario;
create trigger trg_inventario_avisame
  after update of stock_actual, stock_reservado on public.inventario
  for each row execute function public._avisame_por_inventario();

-- 0049: el producto vuelve a activo (o cambia entre preventa y existencia estando activo):
-- reposición de sus variantes con piezas, y preventa por el gancho de la fase 5
-- (_disparar_avisame_preventa, 0039, que ya revisa cierre y cupo con _avisame_comprable).
create or replace function public._avisame_por_producto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._avisame_encolar(a.id)
     from public.avisame a
     join public.variantes v on v.id = a.variante_id
    where v.producto_id = new.id and a.tipo = 'reposicion' and a.avisado_en is null
      and public._avisame_comprable(a);
  perform public._disparar_avisame_preventa(new.id);
  return null;
end;
$$;
revoke all on function public._avisame_por_producto() from public, anon, authenticated, service_role;
drop trigger if exists trg_productos_avisame on public.productos;
create trigger trg_productos_avisame
  after update of estado, es_preventa on public.productos
  for each row
  when (new.estado = 'activo'
        and (old.estado is distinct from new.estado or old.es_preventa is distinct from new.es_preventa))
  execute function public._avisame_por_producto();

-- 0049: la variante vuelve a activa: reposición de esa variante, si tiene piezas.
create or replace function public._avisame_por_variante()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._avisame_encolar(a.id)
     from public.avisame a
    where a.variante_id = new.id and a.tipo = 'reposicion' and a.avisado_en is null
      and public._avisame_comprable(a);
  return null;
end;
$$;
revoke all on function public._avisame_por_variante() from public, anon, authenticated, service_role;
drop trigger if exists trg_variantes_avisame on public.variantes;
create trigger trg_variantes_avisame
  after update of activo on public.variantes
  for each row when (new.activo and not old.activo)
  execute function public._avisame_por_variante();

-- ── PV-06 · plazo nuevo para liquidar una preventa (B5 T7; B/PV-06, T&C 6.9) ──
-- 6.9, viñeta «No aplicamos esta pena…»: si la clienta no pudo pagar ni cancelar por una falla
-- nuestra o por caso fortuito o fuerza mayor, no hay pena y se le da un plazo nuevo (aviso 4,
-- «Siempre», de §3.6 del texto legal). Lo da solo la administradora, con causa y nota, y queda en
-- la bitácora (D4). Antes de la pena: 7 días desde hoy más 3 de gracia (D2). Después de la pena,
-- si la pieza sigue: se revierte la pena y plazo nuevo. Si ya no está: no hay pena y se le ofrece
-- todo lo adelantado por esa preventa (reembolso o saldo a favor, D3). Con la regla «saldo a
-- favor» no hubo pena: SIN_PENA (D9).

-- 0049: _revertir_pena_preventa, copiada completa de 0036:5454-5597 (no la redefine ninguna de
-- 0037–0048), con tres cambios marcados «-- 0049:»:
-- - con la bandera de transacción saskesita.plazo_nuevo (solo la pone dar_plazo_nuevo_preventa)
--   la revierte sin fecha de transferencia;
-- - con esa bandera, si la reversa no aplica, no reabre el pago como tardío (regresa null);
-- - al revertir, la «pago_incompleto» sin pagar de ese saldo queda cancelada (revisión del
--   orquestador): lo que llegó en rondas de «monto incompleto» vuelve al pago.
-- La llaman adjuntar_comprobante_panel (0036, con la fecha del estado de cuenta) y
-- dar_plazo_nuevo_preventa (abajo, con la bandera). Mismos permisos (ninguno).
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
  -- 0049: «plazo nuevo» (dar_plazo_nuevo_preventa, T&C 6.9): la pena se revierte sin fecha de
  -- transferencia, y si no aplica no se reabre como tardío.
  v_sin_pena boolean := coalesce(current_setting('saskesita.plazo_nuevo', true), '') = 'on';
  v_anuladas jsonb;   -- 0049: lo recibido que vuelve al pago (abajo)
  v_anulada  jsonb;   -- 0049: ídem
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

  -- 0049: con la bandera del plazo nuevo no se mira la fecha de la transferencia.
  if not v_pena or (not v_sin_pena and (p_fecha_transferencia is null or p_fecha_transferencia > v_limite))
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
    -- 0049: con la bandera del plazo nuevo no se reabre como tardío (dar_plazo_nuevo_preventa
    -- devuelve entonces lo adelantado).
    if v_p.estado = 'cancelado' and not v_sin_pena then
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

  -- 0049: (revisión del orquestador; T&C 4.6, 4.7 y 9.2) lo que llegó de este saldo en rondas de
  -- «monto incompleto» nació al vencer como «pago_incompleto» (_vencer_preventa, 0048 §10.5). Con
  -- la pena revertida el saldo se vuelve a cobrar y ese dinero vuelve al pago (solo le falta lo que
  -- faltaba): su compensación sin pagar (por elegir, reembolso por transferir o saldo pendiente de
  -- cuenta) queda cancelada, o la tienda pagaría dos veces. Lo ya pagado (transferido o saldo a
  -- favor emitido) se queda: al aprobar, aprobar_revision lo descuenta (RECIBIDO_YA_DEVUELTO).
  -- Mismo patrón que aprobar_revision (0048 §10.3): rastro en la bitácora (ANULAR_RECIBIDO) y, si
  -- ya estaba «por transferir», la tienda recibe «no lo transfieras». El pedido ya está bloqueado.
  with antes as (
    select k.id, k.estado, k.monto_de_pago + k.monto_de_saldo as monto
      from public.compensaciones k
     where k.pedido_id = v_p.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
       and k.estado in ('esperando_eleccion', 'por_transferir', 'credito_pendiente_cuenta')
     order by k.id
       for update),
  anuladas as (
    update public.compensaciones k
       set estado = 'cancelada',
           nota = concat_ws(' · ', k.nota, 'Sin efecto: se revirtió la pena y ese dinero vuelve al saldo de la preventa'),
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
    values ('pedidos', v_p.id, 'ANULAR_RECIBIDO',
            jsonb_build_object('compensaciones', v_anuladas),
            jsonb_build_object('pago_id', p_pago_id, 'revertida', true, 'plazo_nuevo', v_sin_pena,
                               'motivo', 'Se revirtió la pena: lo que llegó del saldo vuelve al pago'));
    for v_anulada in
      select x from jsonb_array_elements(v_anuladas) x where x->>'estado' = 'por_transferir'
    loop
      perform public._encolar_aviso(v_p.id, 'tienda_reembolso_por_transferir', 'tienda',
        jsonb_build_object('compensacion_id', (v_anulada->>'compensacion_id')::uuid, 'anulado', true,
                           'pena_revertida', true),
        'tienda_reemb_anulado:' || (v_anulada->>'compensacion_id'), now() + interval '7 days');
    end loop;
  end if;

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

-- 0049: (revisión de T7) lo que retuvo la pena L2 = Σ anticipo de los renglones 'no_liquidado' menos
-- lo que una compensación viva ya devolvió de ellos. Antes solo contaban las LIGADAS a esos renglones
-- (compensacion_renglones). La de «sin pena» de dar_plazo_nuevo_preventa (abajo) nace sin renglones
-- (con el tope 'anticipo_minimo' el renglón ya está ligado al excedente: la PK es pedido_item_id), así
-- que una caída posterior (cancelar_pedido_panel, _cancelacion_clienta, _caida_total,
-- _cancelar_renglones_preventa, la devolución total) restaba el anticipo como retenido aunque ya se
-- había devuelto: la clienta perdía lo de existencia y el envío de un mixto. Ahora también cuentan las
-- «no_liquidado» sin renglones (la de «sin pena» y las de legado del relleno de la 0036, que ya
-- devolvieron todo). Las dos copias de esa cuenta se cambian igual.

-- 0049: _bolsa_caida, copiada completa de 0036:2432-2467 (no la redefine ninguna de 0037–0048; la 0048
-- solo redefinió _bolsa, que esta llama), con el cambio marcado «-- 0049:». Mismos permisos (ninguno).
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
                          -- 0049: también las «no_liquidado» sin renglones (la de «sin pena» de
                          -- dar_plazo_nuevo_preventa; las de legado): ya devolvieron lo adelantado.
                          and (k.causa = 'no_liquidado'
                               or exists (select 1
                                            from public.compensacion_renglones cr
                                            join public.pedido_items x on x.id = cr.pedido_item_id
                                           where cr.compensacion_id = k.id
                                             and x.cancelacion_causa = 'no_liquidado'))), 0))
    into v_ret
    from public.pedido_items i
   where i.pedido_id = p_pedido_id and i.cancelacion_causa = 'no_liquidado';
  v_rp := least(v_ret, b.bp);
  v_rs := least(v_ret - v_rp, b.bs);
  return query select b.r, b.bp - v_rp, b.bs - v_rs, b.ks, v_rs;
end;
$$;
revoke all on function public._bolsa_caida(uuid) from public, anon, authenticated, service_role;

-- 0049: _compensar_recibido, copiada completa de 0048 §10.1b (0048:1956-2042), con el cambio marcado
-- «-- 0049:» en el tope del pedido ya cancelado (la misma cuenta de _bolsa_caida). Mismos permisos.
-- Excepción a §1.1 del plan (su dueño es B4): sin ella se restaría dos veces lo ya devuelto. Para el
-- cierre (T11): reversa-0049 regresa esta a la de la 0048 y _bolsa_caida a la de la 0036, y las dos
-- entran en la huella md5 del runbook §0049 y en sus previas.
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
    -- Lo retenido por L2: la consulta de _bolsa_caida (0049: ya con las «no_liquidado» sin renglones), igual.
    v_tope := v_tope - (
      select greatest(0,
               coalesce(sum(i.anticipo_monto), 0)
               - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                             from public.compensaciones k
                            where k.pedido_id = p_pedido_id
                              and k.estado not in ('cancelada','sin_efecto','propuesta')
                              -- 0049: igual que en _bolsa_caida: también las «no_liquidado» sin renglones.
                              and (k.causa = 'no_liquidado'
                                   or exists (select 1
                                                from public.compensacion_renglones cr
                                                join public.pedido_items x on x.id = cr.pedido_item_id
                                               where cr.compensacion_id = k.id
                                                 and x.cancelacion_causa = 'no_liquidado'))), 0))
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

-- 0049: [P administradora] «Dar plazo nuevo y avisarle». Locks (§3.1): pago → pedido → inventario.
-- Por qué basta con mover vence_en: _pena_preventa (0036:5095) cuenta el «¡Llegó!» ya entregado, el
-- rec:<pago>:<epoch(vence_en)> del plazo vigente y una gracia enviada después de vence_en; con el
-- plazo nuevo, la pena solo procede si esos avisos salen en el plazo nuevo. programar_recordatorios
-- no duplica: la clave rec: coincide y la gracia solo nace si no existe gracia:<pago> (0036:8797).
-- No se abre un saldo nuevo: chocaría con uq_pagos_saldo_pendiente (0034), con la clave
-- llego:<pago> y con la premisa de preventa_llego.
-- Revisión de T7: (1) si el panel ya adjuntó el comprobante como tardío (_revertir_pena_preventa
-- reabrió el pago con el pedido cancelado) o además lo registró y compensó, la 6.9 vale igual: va
-- por la rama B. (2) Si lo que llegó del saldo en rondas de «monto incompleto» ya se le devolvió
-- (transferido o saldo a favor), no se revierte: el plazo nuevo le pediría solo «lo que falta» y
-- aprobar_revision exige otra vez el saldo completo (RECIBIDO_YA_DEVUELTO); se devuelve lo adelantado.
create or replace function public.dar_plazo_nuevo_preventa(p_pedido_id uuid, p_causa text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota  text := btrim(coalesce(p_nota, ''));
  v_pg    public.pagos;
  v_p     public.pedidos;
  v_nuevo timestamptz;
  v_epoch bigint;
  v_rev   jsonb;
  v_items uuid[];
  v_hay   boolean;
  v_monto numeric;
  v_dp    numeric;
  v_ds    numeric;
  v_comp  uuid;
  b       record;
  v_tardio boolean;  -- 0049: (revisión de T7) el panel ya lo adjuntó como tardío
begin
  if not public.es_personal('{administradora}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_causa is null or p_causa not in ('falla_nuestra', 'fuerza_mayor')
     or char_length(v_nota) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → inventario.
  select * into v_pg from public.pagos
   where pedido_id = p_pedido_id and concepto = 'saldo'
   order by creado_en desc limit 1
   for update;
  if not found then raise exception 'SIN_SALDO_PREVENTA'; end if;
  select * into v_p from public.pedidos where id = p_pedido_id for update;
  v_nuevo := public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int));
  -- Revisión de T7: venció con el pedido cancelado (todo preventa) y el panel lo adjuntó con fecha
  -- tardía: el pago quedó reabierto (o ya aprobado con «registrar y compensar») sin cerrado_motivo.
  v_tardio := v_p.estado = 'cancelado' and v_p.cancelado_origen = 'preventa_vencida'
              and v_pg.cerrado_motivo is null
              and (v_pg.estado = 'aprobado' or (v_pg.estado = 'pendiente' and v_pg.cerrado_en is null));

  if v_pg.estado = 'pendiente' and v_pg.cerrado_en is null and not v_tardio then
    -- A · Antes de la pena: el plazo sigue abierto (o en gracia).
    if exists (select 1 from public.comprobantes c
                where c.pago_id = v_pg.id and c.estado_revision = 'en_revision') then
      raise exception 'COMPROBANTE_EN_REVISION';
    end if;
    if v_p.estado <> 'preventa_anticipo' then raise exception 'PEDIDO_CERRADO'; end if;
    if v_pg.vence_en is null then raise exception 'PLAZO_SIN_EMPEZAR'; end if;
    if v_nuevo <= v_pg.vence_en then
      return jsonb_build_object('ok', true, 'resultado', 'sin_cambio', 'vence_en', v_pg.vence_en);
    end if;
  elsif v_tardio or (v_pg.estado = 'pendiente' and v_pg.cerrado_motivo in ('preventa_vencida', 'mixto_vencido')) then
    -- B · Después de la pena: solo si se retuvo (la regla aplicada vive en el aviso, D5 de 0036).
    if not exists (select 1 from public.avisos a
                    where a.clave_idem = 'vencida:' || p_pedido_id and a.datos ->> 'regla' = 'retener') then
      raise exception 'SIN_PENA';
    end if;
    if exists (select 1 from public.auditoria_pedidos a
                where a.tabla = 'pagos' and a.registro_id = v_pg.id and a.accion = 'SIN_PENA_PREVENTA') then
      return jsonb_build_object('ok', true, 'ya_aplicado', true);
    end if;
    if v_tardio and v_pg.estado = 'pendiente' then
      -- Revisión de T7: la ronda tardía se decide antes (aprobarla con «registrar y compensar» la
      -- devuelve; rechazarla deja revertir la pena aquí).
      if exists (select 1 from public.comprobantes c
                  where c.pago_id = v_pg.id and c.estado_revision = 'en_revision') then
        raise exception 'COMPROBANTE_EN_REVISION';
      end if;
      -- Se vuelve a cerrar como lo dejó el vencimiento (pedido cancelado: todo era preventa).
      update public.pagos set cerrado_en = now(), cerrado_motivo = 'preventa_vencida'
       where id = v_pg.id
      returning * into v_pg;
    end if;
    select array_agg(i.id order by i.id) into v_items
      from public.pedido_items i
     where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelacion_causa = 'no_liquidado';
    if v_items is null then raise exception 'SIN_PENA'; end if;

    -- ¿Sigue la pieza? Mismo cálculo que v_apartar de _revertir_pena_preventa (0036:5552-5559).
    -- Revisión de T7: solo con el saldo sin cobrar (un tardío ya registrado y compensado no se reabre)
    -- y si nada de lo que llegó del saldo se le devolvió ya (ver arriba); si no, se devuelve lo adelantado.
    v_hay := v_pg.estado = 'pendiente'
             and not exists (select 1 from public.compensaciones k
                              where k.pago_id = v_pg.id and k.causa = 'pago_incompleto'
                                and k.estado in ('transferido', 'credito_emitido'));
    if v_hay then
      -- Revisión de T7 (ronda 2): un solo orden de candados. Se toman de una vez, en orden, todas las
      -- variantes que bloqueará _revertir_pena_preventa: las de la pena (v_items) y las de las
      -- preventas pagadas completas que el vencimiento vendió (su v_vend). Con solo las de la pena,
      -- se tomaría su variante antes que la de una pagada con id menor (deadlock con quien va en orden).
      perform 1 from public.inventario inv
       where inv.variante_id in (select i.variante_id from public.pedido_items i
                                  where i.pedido_id = p_pedido_id and i.es_preventa
                                    and (i.id = any (v_items)
                                         or (i.cancelado_en is null and i.variante_id is not null)))
       order by inv.variante_id for update;
      v_hay := not exists (
        select 1
          from (select i.variante_id, sum(i.cantidad) as c from public.pedido_items i
                 where i.id = any (v_items) and i.variante_id is not null group by i.variante_id) n
          join public.inventario inv on inv.variante_id = n.variante_id
         where inv.stock_actual - inv.stock_reservado < n.c);
    end if;
    if v_hay then
      perform set_config('saskesita.plazo_nuevo', 'on', true);
      v_rev := public._revertir_pena_preventa(v_pg.id, null);
      perform set_config('saskesita.plazo_nuevo', '', true);
      if v_rev is not null and v_rev ->> 'resultado' <> 'entregar' then
        raise exception 'SIN_PIEZA_REVERSA';  -- no debe pasar con el inventario bloqueado
      end if;
    end if;

    if v_rev is null then
      -- Sin pieza (o sin reversa posible): no hay pena y se devuelve todo lo adelantado (D3).
      -- Lo que llegó del saldo en rondas de «monto incompleto» ya se ofreció aparte al vencer
      -- («pago_incompleto», _vencer_preventa 0048 §10.5) y sigue: está en Kp, fuera de Bp.
      select coalesce(sum(i.anticipo_monto), 0) into v_monto from public.pedido_items i where i.id = any (v_items);
      v_monto := greatest(v_monto - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                                                from public.compensaciones k
                                               where k.pedido_id = p_pedido_id and k.causa = 'no_liquidado'
                                                 and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0), 0);
      select * into b from public._bolsa(p_pedido_id);
      v_dp := least(v_monto, b.bp);
      v_ds := least(v_monto - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, 'no_liquidado', array['reembolso', 'credito'],
                    v_dp, v_ds, null, null, 'esperando_eleccion',
                    'Sin pena (cláusula 6.9): ' || p_causa || ' · ' || v_nota);
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                  jsonb_build_object('compensacion_id', v_comp, 'sin_pena', true),
                  'comp_of:' || v_comp, now() + interval '7 days');
      end if;
      insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
      values ('pagos', v_pg.id, 'SIN_PENA_PREVENTA',
              jsonb_build_object('cerrado_motivo', v_pg.cerrado_motivo, 'tardio', v_tardio),
              jsonb_build_object('causa', p_causa, 'nota', v_nota, 'compensacion_id', v_comp,
                                 'monto', v_dp + v_ds));
      return jsonb_build_object('ok', true, 'resultado', 'devuelto', 'compensacion_id', v_comp,
                                'monto', v_dp + v_ds);
    end if;
  else
    raise exception 'PAGO_NO_PENDIENTE';
  end if;

  -- Plazo nuevo (A, o B ya revertida): como el «recorrer» de _vencer_preventa (0048 §10.5).
  update public.pagos set vence_en = v_nuevo, recordatorio_en = null where id = v_pg.id;
  update public.avisos
     set descartado_en = now(), ultimo_error = 'plazo_nuevo'
   where tipo in ('recordatorio_liquidar', 'gracia_liquidar')
     and datos ->> 'pago_id' = v_pg.id::text and enviado_en is null and descartado_en is null;
  v_epoch := extract(epoch from v_nuevo)::bigint;
  perform public._encolar_aviso(p_pedido_id, 'plazo_extendido', 'clienta',
            jsonb_build_object('pago_id', v_pg.id, 'vence_en', v_nuevo, 'plazo_nuevo', true),
            'plazo_nuevo:' || v_pg.id || ':' || v_epoch, v_nuevo);
  perform public._encolar_aviso(p_pedido_id, 'recordatorio_liquidar', 'clienta',
            jsonb_build_object('pago_id', v_pg.id), 'rec:' || v_pg.id || ':' || v_epoch, v_nuevo,
            greatest(now(), v_nuevo - make_interval(hours => public._plazo('recordatorio_liquidar_horas_antes')::int)));
  perform public._encolar_aviso(p_pedido_id, 'gracia_liquidar', 'clienta',
            jsonb_build_object('pago_id', v_pg.id),
            case when exists (select 1 from public.avisos a where a.clave_idem = 'gracia:' || v_pg.id)
                 then 'gracia:' || v_pg.id || ':pn' || v_epoch else 'gracia:' || v_pg.id end,
            v_nuevo + make_interval(days => public._plazo('gracia_liquidar_dias')::int), v_nuevo);
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pagos', v_pg.id, 'PLAZO_NUEVO_PREVENTA',
          jsonb_build_object('vence_en', v_pg.vence_en, 'cerrado_motivo', v_pg.cerrado_motivo, 'tardio', v_tardio),
          jsonb_build_object('vence_en', v_nuevo, 'causa', p_causa, 'nota', v_nota,
                             'revertida', v_rev is not null));
  return jsonb_build_object('ok', true, 'resultado', 'plazo_nuevo', 'vence_en', v_nuevo,
                            'revertida', v_rev is not null);
end;
$$;
revoke all on function public.dar_plazo_nuevo_preventa(uuid, text, text) from public, anon, authenticated;
grant execute on function public.dar_plazo_nuevo_preventa(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
