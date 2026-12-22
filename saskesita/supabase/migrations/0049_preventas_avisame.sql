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
-- - T12 (pendientes de B3 y B4 sobre preventas): el vencimiento ya no rompe el
--   inventario con una preventa pagada sin pieza apartada; lo de existencia
--   «ya recibido» queda entregado si la preventa se cae (T&C 8.1); a_devolver
--   cuenta lo recibido de un «monto incompleto»; «Registrar el pago y
--   compensar» del saldo con lo de existencia fuera cancela solo la preventa
--   (T&C 8.2 y 8.3); «Hoy» cuenta la reclamación repuesta sin guía.
-- - T13 (detalles de la revisión de B4-bis): tras un rebote, la nueva elección de
--   reembolso vuelve a avisar a la tienda; REPOSICION_HECHA mira el envío que se
--   da por perdido, no todo el pedido; en un mixto con lo de existencia enviado
--   aparte, el paquete de la preventa ya no cancela todo (EXISTENCIA_YA_ENVIADA);
--   «Mi pedido» recibe lo que se le devolvió y cuándo.
-- - T14 (B5-bis; T&C 8.1–8.3 y 7.4): cancelar solo la preventa con el saldo ya
--   aprobado («Mi pedido» y el panel), con el comprobante del saldo en revisión y
--   con su paquete de vuelta (solo el panel, con la constancia de que la clienta lo
--   pidió: cancelar_solo_preventa_panel, nueva); cuenta desde el aviso.
-- - T15 (B5-bis): al revertir la pena solo vuelve al inventario lo que el vencimiento vendió; el
--   correo del plazo nuevo sabe si ya no puede subir comprobantes (sin_subida); el cron de avisos
--   (disparar_avisos) barre las suscripciones de «Avísame» que una carrera dejó sin aviso.
-- - B6 T10 (detalles de la revisión de B5-bis): con el paquete de la preventa en camino (7.4/8.7) el
--   reembolso nace al registrar que el paquete volvió (o que no volvió), no al cancelar; la fecha del
--   aviso no puede ser anterior a la compra (AVISO_ANTERIOR_AL_PEDIDO, también en
--   cancelar_por_clienta_panel); sin lo de existencia vivo, SIN_EXISTENCIA_VIVA; «Avísame» no se
--   duplica (candado por suscripción en _avisame_encolar, el barrido se salta la que otro encola) y su
--   incidencia no se repite en la hora; el plazo nuevo dice por qué se devolvió (motivo, sin_pieza);
--   «Mi pedido» recibe el medio de la devolución (medio_devolucion).
-- - B7 T0 (detalles de la revisión de B6): el barrido de «Avísame» de disparar_avisos toma a lo más
--   200 suscripciones por corrida (cada una guarda su candado consultivo hasta el fin de la
--   transacción: con miles a la vez, al encender, agotaría la memoria de candados); el resto sale en
--   las siguientes. _disparar_avisame_preventa (0039, redefinida) recorre las suscripciones en orden
--   de id, como los otros disparos.
-- - B7-bis T1 (dinero y lo que ve la clienta): los puntos de lo que sigue vivo sin liquidar no se
--   quedan al cancelar renglones (_cancelar_renglones_preventa, como puntos_segun_estado_pedido); a la
--   invitada que elige saldo a favor por WhatsApp le sale su correo (_aplicar_eleccion); «Mi pedido»
--   recibe la compensación de la devolución (_mi_pedido_cancelacion); «Ventas por mes» descuenta el
--   cupón y cuenta solo lo vendido (ventas_por_mes, redefinida desde la 0042).
-- - B7-ter T1 (T&C 6.9): _revertir_pena_preventa y dar_plazo_nuevo_preventa leen la regla aplicada
--   de _regla_vencida_aplicada (0047), no del aviso que se purga a los 180 días (1); el saldo de una
--   preventa vencida en un mixto que sigue vivo con lo de existencia se reabre como tardío y
--   «Registrar el pago y compensar» (aprobar_revision) lo devuelve sin cancelar el pedido; si entró a
--   tiempo, sin pena (devuelve también lo adelantado que se retuvo, SIN_PENA_PREVENTA) (D-d); y la
--   fecha de la constancia de cancelar_pedido_panel no puede ser anterior a la compra
--   (FECHA_ANTERIOR_AL_PEDIDO, D-a). Revisión de B7-ter T1: la preventa «cayó» por su saldo
--   (_preventa_caida, 0047: otra preventa del mixto pagada al 100 % no lo impide), la fecha límite sale
--   del vencimiento con que se cerró el saldo (_limite_saldo_vencido, 0047), no de pagos.vence_en, y
--   «Dar plazo nuevo» (T&C 6.9) también vale con ese saldo reabierto como tardío en un mixto vivo.
--   Revisión 2 de B7-ter T1 (D-c): «Hoy» (tareas_hoy, avisos_sin_entregar) también cuenta el
--   recordatorio de un pago por transferencia que no salió (RECORDATORIO_NO_ENTREGADO, 0048).
-- - B7-quater T1 (textos que decían algo falso): con la regla «saldo a favor», el saldo de la preventa
--   caída que entró a tiempo se devuelve sin decir «sin pena» (SALDO_A_TIEMPO_PREVENTA; «sin pena» solo
--   cuando se devuelve lo retenido) y «Mi pedido» lo sabe (_mi_pedido_compensaciones, saldo_a_tiempo);
--   y lo que la dueña deja vacío en el panel («vacío = ahora», «vacía = hoy») llega nulo y lo pone la
--   base (cancelar_por_clienta_panel, cancelar_solo_preventa_panel, cancelar_pedido_panel y
--   enviar_existencia_mixto, redefinida desde la 0036).
-- Redefine (desde su definición vigente, copiada completa): las que cada
-- sección diga; la guarda de abajo pide las que el bloque toma de 0036, 0039,
-- 0040 y 0042. version_esquema() sigue en 36.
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
     or to_regprocedure('public.cambiar_fecha_estimada(uuid,date,text)') is null
     or to_regprocedure('public.tareas_hoy()') is null  -- 0049 (T12, 7): la redefine desde la 0042
     or to_regprocedure('public.ventas_por_mes(integer)') is null  -- 0049 (B7-bis T1, 5): desde la 0042
     -- 0049 (T14): lo que llama la cancelación de solo la preventa (0036 §E3).
     or to_regprocedure('public._cancelacion_clienta_parcial(uuid,uuid[])') is null
     or to_regprocedure('public._cancelacion_ya_hecha(uuid,uuid[])') is null
     -- 0049 (B5-bis T15, 5): el cron de avisos que se redefine (0036 §F).
     or to_regprocedure('public.disparar_avisos()') is null
     -- 0049 (B6 T10, 2 y 4): las que se redefinen desde 0036 y 0039.
     or to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])') is null
     or to_regprocedure('public._avisame_encolar(uuid)') is null
     -- 0049 (B7 T0, 2): el disparo de preventa de la 0039, que se redefine.
     or to_regprocedure('public._disparar_avisame_preventa(uuid)') is null
     -- 0049 (B7-quater T1, [7]): «Lo de existencia» del panel (0036 §D9), que se redefine.
     or to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)') is null then
    raise exception 'GUARDA_0049: faltan 0036/0039/0040/0042';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0048.
  if to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])') is null then
    raise exception 'Falta la 0048 (registrar_bonificacion_pedido): aplícala antes';
  end if;
  -- 0049 (B7-ter T1, 1): la regla aplicada de la preventa vencida (0047 §9) que leen
  -- _revertir_pena_preventa y dar_plazo_nuevo_preventa.
  if to_regprocedure('public._regla_vencida_aplicada(uuid)') is null then
    raise exception 'Falta la 0047 (_regla_vencida_aplicada): aplícala antes';
  end if;
  -- 0049 (revisión de B7-ter T1): la preventa caída y la fecha límite del saldo (0047 §9) que leen
  -- aprobar_revision, _revertir_pena_preventa y dar_plazo_nuevo_preventa.
  if to_regprocedure('public._preventa_caida(uuid)') is null
     or to_regprocedure('public._limite_saldo_vencido(uuid)') is null then
    raise exception 'Falta la 0047 (_preventa_caida y _limite_saldo_vencido): aplícala antes';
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

-- 0049 (B6 T10, 4): _avisame_encolar, copiada completa de 0039:103-136 (no la redefine ninguna de
-- 0040–0048), con un cambio marcado «-- 0049 (B6 T10, 4)»: un candado por suscripción antes de revisar
-- si ya hay un aviso vivo. Sin él, dos transacciones a la vez (un disparo y el barrido del cron, o dos
-- disparos) veían las dos que no había aviso vivo y encolaban dos con claves distintas: dos correos. La
-- segunda espera a que la primera termine y, con su propia foto de la tabla, ve el aviso ya vivo. Lo
-- llaman los tres disparos (en orden de id) y el barrido, que se salta la que otro tiene tomada
-- (disparar_avisos, abajo). Mismos permisos (ninguno).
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
  -- 0049 (B6 T10, 4): el candado va primero; dura hasta el fin de la transacción.
  perform pg_advisory_xact_lock(hashtext(p_avisame_id::text));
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

-- 0049 (B7 T0, 2): _disparar_avisame_preventa, copiada completa de 0039:168-191 (no la redefine
-- ninguna de 0040–0048: la 0040 solo crea su stub si no existe), con un cambio marcado
-- «-- 0049 (B7 T0, 2)»: recorre las suscripciones en orden de id, como los otros tres disparos y el
-- barrido, para que los candados de _avisame_encolar se tomen siempre en el mismo orden. Mismos
-- permisos (ninguno).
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
     order by a.id  -- 0049 (B7 T0, 2): los candados de _avisame_encolar, siempre en el mismo orden
  loop
    if public._avisame_comprable(v_a) and public._avisame_encolar(v_a.id) is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke all on function public._disparar_avisame_preventa(uuid) from public, anon, authenticated, service_role;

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
        and public._avisame_comprable(a)
      order by a.id;  -- 0049 (B6 T10, 4): los candados de _avisame_encolar, siempre en el mismo orden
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
      and public._avisame_comprable(a)
    order by a.id;  -- 0049 (B6 T10, 4): los candados de _avisame_encolar, siempre en el mismo orden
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
      and public._avisame_comprable(a)
    order by a.id;  -- 0049 (B6 T10, 4): los candados de _avisame_encolar, siempre en el mismo orden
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
-- 0037–0048), con cuatro cambios marcados «-- 0049:» (B6 T10, 11: decía «tres»):
-- - con la bandera de transacción saskesita.plazo_nuevo (solo la pone dar_plazo_nuevo_preventa)
--   la revierte sin fecha de transferencia;
-- - con esa bandera, si la reversa no aplica, no reabre el pago como tardío (regresa null);
-- - al revertir, la «pago_incompleto» sin pagar de ese saldo queda cancelada (revisión del
--   orquestador): lo que llegó en rondas de «monto incompleto» vuelve al pago;
-- - (B5-bis T15, 1) de las preventas pagadas completas que vendió el vencimiento vuelve solo lo
--   que de verdad se vendió (sus venta_web), no la cantidad entera.
-- - (B7-ter T1, 1) la regla aplicada sale de _regla_vencida_aplicada (0047 §9), no del aviso;
-- - (B7-ter T1, D-d) sin reversa, el pago se reabre como tardío también con el pedido vivo;
-- - (revisión de B7-ter T1) la fecha límite sale de _limite_saldo_vencido (0047 §9), no de vence_en.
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
  -- 0049 (B7-ter T1, 1): sin depender de ese aviso, que mantenimiento_diario borra a los 180 días
  -- (_regla_vencida_aplicada, 0047 §9).
  v_pena := public._regla_vencida_aplicada(v_p.id) = 'retener';
  -- 0049 (revisión de B7-ter T1): el vencimiento con que se cerró el saldo, de la bitácora (_limite_saldo_vencido,
  -- 0047 §9), la misma fecha que aprobar_revision; era vence_en + gracia.
  v_limite := public._limite_saldo_vencido(p_pago_id);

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
    -- 0049 (B7-ter T1, D-d; T&C 6.9): también con el pedido vivo (un mixto que sigue con lo de
    -- existencia: Logística ya usó el envío original o lo está preparando). Antes el pago seguía
    -- cerrado y el saldo que la clienta sí transfirió no se podía registrar ni devolver. Ahora entra
    -- como tardío y aprobar_revision («Registrar el pago y compensar») lo devuelve sin tocar el
    -- pedido; si fue a tiempo, además quita la pena (devuelve todo lo adelantado por la preventa).
    if not v_sin_pena then  -- 0049 (B7-ter T1, D-d): era «v_p.estado = 'cancelado' and not v_sin_pena»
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
      select i.variante_id, sum(i.cantidad)::int as c,
             -- 0049 (B5-bis T15, 1): lo que de verdad se vendió de esa variante con este pedido (sus
             -- venta_web menos lo ya repuesto). _vencer_preventa (T12, 3) vende menos que la cantidad
             -- si a una pagada completa le faltaba su pieza (legado): regresar la cantidad entera
             -- inventaba piezas que, al cancelar después, quedaban en el inventario.
             least(sum(i.cantidad)::int, greatest(0, coalesce((
               select - sum(mi.delta) filter (where mi.motivo = 'venta_web')
                      - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                                                         and mi.nota = 'reposicion_cancelacion'), 0)
                 from public.movimientos_inventario mi
                where mi.pedido_id = v_p.id and mi.variante_id = i.variante_id), 0)))::int as t
        from public.pedido_items i
       where i.id = any (v_vend)
       group by i.variante_id
       order by i.variante_id
    loop
      continue when r.t = 0;  -- 0049 (B5-bis T15, 1)
      update public.inventario
         set stock_actual = stock_actual + r.t, stock_reservado = stock_reservado + r.t, actualizado_en = now()  -- 0049 (B5-bis T15, 1): era r.c
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, nota)
      values (r.variante_id, r.t, 'ajuste', v_p.id, 'reposicion_cancelacion');  -- 0049 (B5-bis T15, 1): era r.c
      -- 0049 (B5-bis T15, 1): se apartan solo las piezas que volvieron, renglón por renglón (era
      -- piezas_apartadas = cantidad de todos). Lo que falte lo pide la aprobación del disponible
      -- (SIN_STOCK si no hay: «Registrar y compensar», §10 caso 28), como antes del vencimiento.
      update public.pedido_items x
         set piezas_apartadas = least(x.cantidad, greatest(0, r.t - y.previo))
        from (select i.id, coalesce(sum(i.cantidad) over (order by i.id rows between unbounded preceding
                                                          and 1 preceding), 0) as previo
                from public.pedido_items i
               where i.id = any (v_vend) and i.variante_id = r.variante_id) y
       where x.id = y.id;
    end loop;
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
  v_motivo text;     -- 0049 (B6 T10, 8): por qué se devuelve en vez de revertir la pena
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
  -- 0049 (revisión de B7-ter T1; T&C 6.9): también en un mixto que sigue vivo con lo de existencia cuya
  -- preventa cayó (_preventa_caida, 0047 §9): el panel ya lo reabrió como tardío (D-d). La falla nuestra o
  -- la fuerza mayor siguen valiendo; antes daba PEDIDO_CERRADO o PAGO_NO_PENDIENTE.
  v_tardio := ((v_p.estado = 'cancelado' and v_p.cancelado_origen = 'preventa_vencida')
               or public._preventa_caida(p_pedido_id))  -- 0049 (revisión de B7-ter T1)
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
    -- 0049 (B7-ter T1, 1): sin depender de ese aviso, que mantenimiento_diario borra a los 180 días
    -- (_regla_vencida_aplicada, 0047 §9): la caja «Cancelamos tu preventa» promete el plazo nuevo sin
    -- fecha de fin.
    if public._regla_vencida_aplicada(p_pedido_id) <> 'retener' then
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
      -- 0049 (revisión de B7-ter T1): con el pedido vivo, como un mixto ('mixto_vencido').
      update public.pagos
         set cerrado_en = now(),
             cerrado_motivo = case when v_p.estado = 'cancelado' then 'preventa_vencida' else 'mixto_vencido' end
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
    -- 0049 (B6 T10, 8): el panel dice lo que de verdad pasó (plazo-nuevo-preventa.tsx).
    v_motivo := case when v_pg.estado <> 'pendiente' then 'saldo_registrado'
                     when not v_hay then 'recibido_devuelto' end;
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
      if not v_hay then v_motivo := 'sin_pieza'; end if;  -- 0049 (B6 T10, 8)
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
                                 'monto', v_dp + v_ds,
                                 'motivo', coalesce(v_motivo, 'sin_reversa')));  -- 0049 (B6 T10, 8)
      -- 0049 (B6 T10, 8): sin_pieza solo cuando se revisó el inventario y la pieza ya no estaba.
      return jsonb_build_object('ok', true, 'resultado', 'devuelto', 'compensacion_id', v_comp,
                                'monto', v_dp + v_ds,
                                'motivo', coalesce(v_motivo, 'sin_reversa'),
                                'sin_pieza', v_motivo is not distinct from 'sin_pieza');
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
  -- 0049 (B5-bis T15, 2): sin_subida (3 rechazos u 8 comprobantes, _pago_sin_subida de la 0047,
  -- como en el aviso del rechazo): el correo le dice que mande su comprobante por WhatsApp.
  perform public._encolar_aviso(p_pedido_id, 'plazo_extendido', 'clienta',
            jsonb_strip_nulls(jsonb_build_object('pago_id', v_pg.id, 'vence_en', v_nuevo, 'plazo_nuevo', true,
                                                 'sin_subida', case when public._pago_sin_subida(v_pg.id) then true end)),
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

-- ── T12 · pendientes de B3 y B4 sobre preventas (B5 T12; plan b5-extra 2026-12-19) ──
-- Cinco funciones copiadas completas desde su versión vigente, con cada cambio marcado
-- «-- 0049 (T12, n)» (n = el punto del plan). Mismos permisos que su versión anterior.
-- (1) y (2) son de la pantalla y del correo (LoQueSigue.tsx, plantillas/pago.ts): sin SQL.
-- (3) _vencer_preventa (0048:2930-3173): una preventa pagada completa sin su pieza apartada (legado)
--     ya no rompe chk_inventario_reservado_lte_actual: vende lo apartado más lo libre y deja la
--     incidencia PREVENTA_PAGADA_SIN_PIEZA; lo apartado de los renglones vencidos se suelta igual.
-- (4) _vencer_preventa y _cancelar_renglones_preventa (0048:2613-2921): si lo de existencia ya salió
--     y la clienta ya pulsó «Ya las recibí», el pedido que se queda solo con eso pasa a «entregado»
--     con entregado_en = existencia_entregada_en (T&C 8.1: los 5 días hábiles desde esa fecha).
-- (5) _render_aviso_pedido (0048:3701-3905): a_devolver suma lo recibido sin registrar de rondas de
--     «monto incompleto» (como _bolsa), menos lo ya ofrecido de ese pago.
-- (6) aprobar_revision (0048:2316-2588). DECISIÓN (va al runbook §0049, T11): T&C 8.2 promete que,
--     con lo de existencia enviado y un comprobante en revisión, la clienta cancela su preventa
--     escribiéndonos, y 8.3 que se le devuelve lo que pagó por ella. No había salida (la clienta:
--     SOLO_PREVENTA_CANCELABLE; el proveedor: RENGLON_YA_LLEGO; «Registrar el pago y compensar»:
--     PEDIDO_ESTADO_NO_VALIDABLE). Ahora «Registrar el pago y compensar» del SALDO en ese caso
--     registra el pago y cancela solo la preventa (revocación): anticipo + lo recibido del saldo, más
--     el envío original que ya no se presta; lo de existencia se queda con ella. Fuera de ese caso la
--     guarda de la 0048 (T16) sigue igual. Revisión de T12: lo recibido del saldo se suma de Bp y lo
--     que falte de Bs (con saldo a favor aplicado, Bp ya se había ido en lo adelantado y el envío).
--     B5-bis T14 (abajo) cierra el hueco que quedaba: con el saldo ya aprobado y lo de existencia
--     fuera, «Mi pedido» y el panel cancelan solo la preventa, y esta rama solo se dispara con la
--     constancia de que la clienta lo pidió (la marca de cancelar_solo_preventa_panel).
-- (7) tareas_hoy (0042:36-333, la única definición): cuenta como reclamación la «repuesta» sin guía.
--     Revisión de T12 (3): también la cola nueva «preventas_sin_pieza» (la incidencia de (3), una por
--     pedido mientras sigue pagado o en preparación), en la tarjeta «Preventas» de «Hoy».
--     Revisión 2 de B7-ter T1 (D-c): «avisos_sin_entregar» también cuenta el recordatorio de un pago por
--     transferencia que no salió (RECORDATORIO_NO_ENTREGADO, que deja liberar_reservas_vencidas, 0048).
-- Para el cierre (T11): las cinco entran en reversa-0049 (regresan a la 0048 y tareas_hoy a la 0042)
-- y en la huella md5 del runbook §0049.

-- 0049 (T12, 3 y 4): _vencer_preventa, copiada completa de 0048 §10.5 (0048:2930-3173).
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
  v_t        int;  -- 0049 (T12, 3)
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
      -- 0049 (T12, 3): se vende lo apartado y, de lo que no tenga apartado, solo lo libre del
      -- inventario. Una preventa pagada completa sin su pieza apartada (legado: el relleno de la 0036
      -- solo apartó las que tenían saldo) restaba todo de stock_actual: sin pieza libre rompía
      -- chk_inventario_reservado_lte_actual y el vencimiento entero se deshacía en cada corrida, sin
      -- soltar lo apartado de los renglones vencidos. Lo que el inventario no tiene queda como
      -- incidencia para la dueña (la pieza se le debe a la clienta: ya la pagó); la ve en «Hoy»
      -- (cola preventas_sin_pieza de tareas_hoy, abajo) mientras el pedido no sale.
      select least(r.c, r.a + greatest(inv.stock_actual - inv.stock_reservado, 0)) into v_t
        from public.inventario inv
       where inv.variante_id = r.variante_id
         for update;
      v_t := coalesce(v_t, r.c);
      update public.inventario
         set stock_actual = stock_actual - v_t,  -- 0049 (T12, 3): era r.c
             stock_reservado = greatest(0, stock_reservado - r.a),
             actualizado_en = now()
       where variante_id = r.variante_id;
      if v_t > 0 then  -- 0049 (T12, 3)
        insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id)
        values (r.variante_id, -v_t, 'venta_web', p_pedido_id);  -- 0049 (T12, 3): era -r.c
      end if;
      if v_t < r.c then  -- 0049 (T12, 3)
        insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
        values ('vencer_anticipos_preventa', p_pedido_id,
                'PREVENTA_PAGADA_SIN_PIEZA:' || r.variante_id || ':' || (r.c - v_t), now());
      end if;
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
      -- 0049 (T12, 4; T&C 8.1): si ya pulsó «Ya las recibí», entregado desde entonces (los 5 días
      -- hábiles para devolver lo de existencia siguen contando desde esa fecha).
      if v_p.existencia_entregada_en is not null then
        update public.pedidos set estado = 'entregado', entregado_en = v_p.existencia_entregada_en
         where id = p_pedido_id;
      end if;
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

-- 0049 (T12, 4): _cancelar_renglones_preventa, copiada completa de 0048 §10.4 (0048:2613-2921).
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
  v_post  boolean := false;  -- 0049 (T14, 1)
  v_admin uuid;              -- 0049 (T14, 1)
  m       record;            -- 0049 (T14, 1)
  v_neto  int;               -- 0049 (T14, revisión)
  v_debe  int;               -- 0049 (T14, revisión)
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
  -- 0049 (T14, 1 y 4; T&C 8.2, 8.3 y 7.4): la revocación de la clienta también vale con el saldo ya
  -- aprobado (pagado o en preparación: la pieza, vendida, sigue en la tienda) y con el paquete de la
  -- preventa de vuelta (enviado o en reparto, con lo de existencia enviado aparte). Quién y cuándo ya
  -- lo revisó _cancelacion_clienta (en camino, solo el panel con su constancia).
  v_post := p_causa = 'revocacion'
            and (v_p.estado in ('pagado', 'en_preparacion')
                 or (v_p.estado in ('enviado', 'en_reparto') and v_p.existencia_enviada_en is not null));
  if v_p.estado <> 'preventa_anticipo' and not v_post then  -- 0049 (T14, 1)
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
  -- 0049 (T14, 1): ya pagado el saldo (o en camino), se cancela la preventa entera, todos sus renglones
  -- vivos: el saldo se pagó junto y no hay a quién bajárselo.
  if v_post and exists (select 1 from public.pedido_items i
                         where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null
                           and not (i.id = any (v_ids))) then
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
  -- 0049 (T14, 1 y 4): con el saldo aprobado la pieza ya se vendió (_aprobar_saldo_preventa, venta_web).
  -- Si sigue en la tienda, vuelve a la venta ahora (lo vendido de esas variantes en este pedido, sin lo ya
  -- repuesto; «Avísame» avisa). Si viene de regreso en el paquete (7.4), vuelve cuando se registra que
  -- volvió: «Paquete por volver» (registrar_regreso_paquete, que no cuenta lo que la clienta conserva).
  if v_post then
    if v_p.estado in ('enviado', 'en_reparto') then
      update public.pedidos set regreso_pendiente_desde = coalesce(regreso_pendiente_desde, now())
       where id = p_pedido_id;
    else
      select ua.id into v_admin
        from public.usuarios_admin ua
       where ua.auth_user_id = (select auth.uid())
       limit 1;
      for m in
        select i.variante_id,
               least(sum(i.cantidad),
                     coalesce((select - coalesce(sum(mi.delta) filter (where mi.motivo = 'venta_web'), 0)
                                      - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                                                                         and mi.nota = 'reposicion_cancelacion'), 0)
                                 from public.movimientos_inventario mi
                                where mi.pedido_id = p_pedido_id and mi.variante_id = i.variante_id), 0))::int as n
          from public.pedido_items i
         where i.id = any (v_ids) and i.variante_id is not null
         group by i.variante_id
         order by i.variante_id
      loop
        continue when m.n <= 0;
        perform 1 from public.inventario where variante_id = m.variante_id for update;
        continue when not found;
        update public.inventario
           set stock_actual = stock_actual + m.n, actualizado_en = now()
         where variante_id = m.variante_id;
        insert into public.movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
        values (m.variante_id, m.n, 'ajuste', v_admin, p_pedido_id, 'reposicion_cancelacion');
      end loop;
    end if;
  end if;

  -- Renglones sin compensación viva (las convertidas ya los cubren).
  delete from public.compensacion_renglones cr
   using public.compensaciones c
   where cr.compensacion_id = c.id and cr.pedido_item_id = any (v_ids)
     and c.estado in ('cancelada', 'sin_efecto');
  -- 0049 (T14, 1; T&C 8.3 «te devolvemos lo que pagaste por ella»): con el saldo ya aprobado, lo pagado
  -- por el renglón es su precio completo (anticipo + saldo; _aprobar_saldo_preventa dejó saldo_monto en 0).
  select array_agg(i.id order by i.id),
         coalesce(sum(case when v_post then i.precio_unitario * i.cantidad else i.anticipo_monto end), 0)
    into v_u, v_v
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

    -- 0049 (B6 T10, 1; T&C 8.7): con el paquete de la preventa en camino (7.4) no nace nada todavía: lo
    -- pagado por ella y el envío se ofrecen cuando se registra que el paquete volvió (o que no volvió:
    -- registrar_regreso_paquete). Hasta entonces el dinero sigue en la bolsa del pedido.
    if v_u is not null and not (v_post and v_p.estado in ('enviado', 'en_reparto')) then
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
      -- 0049 (B6 T10, 1): con el paquete de la preventa en camino, cuando vuelva (arriba).
      if v_p.existencia_enviada_en is not null and not (v_post and v_p.estado in ('enviado', 'en_reparto')) then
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
      -- 0049 (T14, 1): ya pagado, en preparación o en camino, el estado no retrocede a pagado.
      update public.pedidos set estado = 'pagado' where id = p_pedido_id and estado = 'preventa_anticipo';
      -- T14 en la misma transacción: ya no queda nada por mandar (n.º 20); la guía es la de lo de existencia.
      if v_p.existencia_enviada_en is not null then
        -- 0049 (T14, 4): en camino, la guía del pedido era la del paquete de la preventa, que regresa.
        update public.pedidos
           set estado = 'enviado',
               guia_tracking = case when v_p.estado in ('enviado', 'en_reparto') then guia_existencia
                                    else coalesce(guia_tracking, guia_existencia) end
         where id = p_pedido_id;
        -- 0049 (T12, 4; T&C 8.1): si ya pulsó «Ya las recibí», lo que queda (solo lo de existencia)
        -- ya está entregado desde entonces: los 5 días hábiles para devolverlo siguen contando desde
        -- esa fecha. Antes quedaba «enviado» sin entregado_en y la ventana se volvía a abrir.
        if v_p.existencia_entregada_en is not null then
          update public.pedidos set estado = 'entregado', entregado_en = v_p.existencia_entregada_en
           where id = p_pedido_id;
        end if;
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

  -- 0049 (T14, revisión): los renglones cancelados no suman puntos (0036 E7b). Con el saldo ya aprobado el
  -- pedido ganó al pasar a pagado los de la preventa (puntos_segun_estado_pedido), y el trigger solo los quita
  -- al cancelar el pedido completo: se quitan aquí los que sobran sobre lo que sigue vivo, como su rama de
  -- cancelado (movimiento negativo y cuenta_puntos). Sin puntos de más (antes del saldo) no hace nada.
  -- 0049 (B7-bis T1, 1): lo que le toca se mide con la misma condición que puntos_segun_estado_pedido
  -- (0036 E7b), sobre el pedido como quedó. Liquidado (pagado…entregado y sin pago pendiente con monto),
  -- lo vivo. Si no (de vuelta en preventa_anticipo tras la reversa de la pena, con los puntos que ganó
  -- al vencer), solo lo vivo y pagado completo (anticipo = precio): la preventa sin liquidar no gana
  -- puntos. Antes contaba la preventa viva y la clienta se quedaba con los puntos de una que no pagó.
  if v_p.cliente_id is not null then
    select coalesce(sum(mp.delta), 0)::int into v_neto
      from public.movimientos_puntos mp
     where mp.pedido_id = p_pedido_id;
    select case
             when pe.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
                  and not exists (select 1 from public.pagos pg
                                   where pg.pedido_id = pe.id and pg.estado = 'pendiente'
                                     and pg.monto > 0 and pg.cerrado_en is null)
               then floor(greatest(pe.subtotal - coalesce((select sum(i.precio_unitario * i.cantidad)
                                                             from public.pedido_items i
                                                            where i.pedido_id = pe.id and i.cancelado_en is not null), 0),
                                   0) / 100)::int
             -- 0049 (B7-bis T1, 1): sin liquidar, solo lo vivo y pagado completo.
             else floor(coalesce((select sum(i.precio_unitario * i.cantidad)
                                    from public.pedido_items i
                                   where i.pedido_id = pe.id and i.cancelado_en is null
                                     and i.anticipo_monto >= i.precio_unitario * i.cantidad), 0) / 100)::int
           end
      into v_debe
      from public.pedidos pe
     where pe.id = p_pedido_id;
    if v_neto > v_debe then
      update public.cuenta_puntos
         set puntos = puntos - (v_neto - v_debe), actualizado_en = now()
       where cliente_id = v_p.cliente_id;
      insert into public.movimientos_puntos(cliente_id, delta, motivo, pedido_id)
        values (v_p.cliente_id, v_debe - v_neto, 'Cancelación de preventa ' || v_p.numero, p_pedido_id);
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

-- 0049 (T12, 5): _render_aviso_pedido, copiada completa de 0048 §9.1 (0048:3701-3905).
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
             then 0 else v_pe.envio_costo end
      -- 0049 (T12, 5; T&C 8.3): más lo que ya llegó de un pago sin aprobar en rondas de «monto
      -- incompleto» (el saldo, o el cargo del envío aparte), menos lo que ya se le ofreció de ese
      -- pago («pago_incompleto»): al cancelar también se le devuelve (_bolsa, _compensar_recibido).
      + coalesce((select sum(greatest(public._recibido_de_pago(pg.id)
                                      - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                                                    from public.compensaciones k
                                                   where k.pago_id = pg.id and k.causa = 'pago_incompleto'
                                                     and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0),
                                      0))
                    from public.pagos pg
                   where pg.pedido_id = v_pe.id and pg.estado <> 'aprobado'), 0));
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

-- 0049 (T12, 6): aprobar_revision, copiada completa de 0048 §10.3 (0048:2316-2588).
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
  v_solo_prev boolean := false;  -- 0049 (T12, 6)
  v_items     uuid[];            -- 0049 (T12, 6)
  v_prev      text;              -- 0049 (T12, 6)
  v_dp        numeric;           -- 0049 (T12, 6; revisión)
  v_ds        numeric;           -- 0049 (T12, 6; revisión)
  v_marca     jsonb;             -- 0049 (T14, 2)
  v_caida     boolean := false;  -- 0049 (B7-ter T1, D-d)
  v_limite    date;              -- 0049 (B7-ter T1, D-d)
  v_ret       numeric;           -- 0049 (B7-ter T1, D-d)
  v_en_saldo  boolean;           -- 0049 (B7-quater T1, [3]): lo adelantado ya está en su saldo a favor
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
  -- 0049 (T12, 6; T&C 8.2 y 8.3): con lo de existencia ya fuera y el comprobante del SALDO en
  -- revisión, la clienta solo puede cancelar su preventa y debe escribirnos («mientras revisamos un
  -- comprobante, escríbenos»). «Registrar el pago y compensar» de ese saldo es esa cancelación:
  -- registra el pago y cancela solo los renglones de preventa vivos (abajo). Lo demás sigue igual.
  -- 0049 (T14, 2): solo con la constancia de que la clienta lo pidió. La marca de transacción
  -- saskesita.solo_preventa (el pedido) la pone únicamente cancelar_solo_preventa_panel, que ya revisó
  -- la constancia y tomó los candados pagos → pedido (§3.1). Sin ella, la guarda de abajo responde
  -- PEDIDO_ESTADO_NO_VALIDABLE sin tocar nada.
  v_marca := nullif(current_setting('saskesita.solo_preventa', true), '')::jsonb;
  v_solo_prev := p_modo = 'registrar_y_compensar' and v_abierto and v_pago.concepto = 'saldo'
                 and coalesce(v_marca->>'pedido_id' = v_ped.id::text, false)  -- 0049 (T14, 2)
                 and v_ped.estado in ('por_validar', 'preventa_anticipo')
                 and v_ped.existencia_enviada_en is not null
                 and exists (select 1 from public.pedido_items i
                              where i.pedido_id = v_ped.id and i.cancelado_en is null and not i.es_preventa)
                 and exists (select 1 from public.pedido_items i
                              where i.pedido_id = v_ped.id and i.cancelado_en is null and i.es_preventa);
  -- 0048 (T16; T&C 8.3: el 100 % «si todavía no enviamos tu pedido»): con el pedido abierto, compensar
  -- es una caída total (_caida_total) que devuelve todo. Con lo de existencia ya enviado o entregado (o
  -- el pedido ya en camino) la clienta conserva esas piezas y el pedido quedaba en «Paquete por volver»
  -- esperando un paquete que no vuelve: la misma guarda que cancelar_pedido_panel (§3.1).
  -- 0048 (T18b): las salidas que sí existen: aprobar el pago («surtir») y devolver la preventa con la
  -- revocación cuando se reciba (marcar_devolucion_recibida), o rechazar la ronda antes de que la
  -- clienta cancele.
  -- 0049 (B7-ter T1, D-d; T&C 6.9): el saldo de una preventa que venció en un mixto que sigue vivo con
  -- lo de existencia (_revertir_pena_preventa lo reabrió como tardío): ya no hay preventa que surtir.
  -- «Registrar el pago y compensar» lo registra y lo devuelve sin tocar el pedido (abajo).
  -- Revisión: por el saldo (_preventa_caida, 0047 §9); otra preventa del mixto pagada al 100 % sigue viva
  -- tras el vencimiento y no lo impide (antes el comprobante quedaba atorado o cancelaba el pedido entero).
  v_caida := v_abierto and v_pago.concepto = 'saldo' and public._preventa_caida(v_ped.id);
  if v_caida and p_modo = 'surtir' then raise exception 'PEDIDO_ESTADO_NO_VALIDABLE'; end if;
  if p_modo = 'registrar_y_compensar' and v_abierto
     and not v_solo_prev  -- 0049 (T12, 6)
     and not v_caida      -- 0049 (B7-ter T1, D-d)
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
    -- 0049 (T12, 6; T&C 8.3 «Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella»):
    -- se aprueba sin surtir (trg_pagos_sincroniza_comprobantes acepta la ronda), el pedido vuelve a
    -- preventa_anticipo sin correo genérico y se cancela solo la preventa con la revocación de la
    -- clienta (_cancelar_renglones_preventa): lo adelantado, el envío original que ya no se presta y
    -- el pedido enviado (o entregado) con lo de existencia. A la compensación de la revocación se le
    -- suma lo recibido de este saldo (menos lo que ya se le ofreció de él). Su correo es «Cancelaste
    -- tu compra», como cuando ella cancela (lleva las compensaciones que nacen aquí).
    if v_solo_prev then
      update public.pagos set estado = 'aprobado' where id = p_pago_id;
      v_prev := current_setting('saskesita.aviso_especifico', true);
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos set estado = 'preventa_anticipo'
       where id = v_ped.id and estado = 'por_validar';
      perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);
      select array_agg(i.id order by i.id) into v_items
        from public.pedido_items i
       where i.pedido_id = v_ped.id and i.es_preventa and i.cancelado_en is null;
      v_res := public._cancelar_renglones_preventa(v_ped.id, v_items, 'revocacion',
                 'La clienta canceló su preventa con el comprobante del saldo en revisión (T&C 8.2 y 8.3)');
      if not coalesce((v_res->>'ok')::boolean, false) then
        raise exception '%', coalesce(v_res->>'error', 'SOLO_PREVENTA_CANCELABLE');
      end if;
      v_comp := nullif(v_res->>'compensacion_id', '')::uuid;
      select coalesce(sum(k.monto_de_pago + k.monto_de_saldo), 0) into v_ofrecido
        from public.compensaciones k
       where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
         and k.estado not in ('cancelada', 'sin_efecto', 'propuesta');
      select * into v_b from public._bolsa(v_ped.id);
      -- 0049 (T12, 6; revisión): de Bp y lo que falte de Bs, como las demás compensaciones. Lo
      -- adelantado y el envío que no se prestó ya salieron primero de Bp: con el pedido pagado casi
      -- todo con saldo a favor, Bp se acababa y el tope solo de Bp dejaba sin devolver parte del saldo.
      v_sobra := greatest(v_recibido - v_ofrecido, 0);
      v_dp := least(v_sobra, v_b.bp);
      v_ds := least(v_sobra - v_dp, v_b.bs);
      if v_dp + v_ds > 0 then
        if v_comp is not null then
          -- El pedido ya está bloqueado (orden de locks de _compensaciones_tope).
          update public.compensaciones
             set monto_de_pago = monto_de_pago + v_dp,
                 monto_de_saldo = monto_de_saldo + v_ds,
                 nota = concat_ws(' · ', nota, 'Más lo que pagó del saldo'),
                 actualizado_en = now()
           where id = v_comp;
        else
          v_comp := public._crear_compensacion(v_ped.id, 'revocacion', array['reembolso', 'credito'],
                      v_dp, v_ds, p_pago_id, null, 'esperando_eleccion', 'Lo que pagó del saldo de la preventa');
        end if;
      end if;
      perform public._encolar_aviso(v_ped.id, 'cancelaste_tu_compra', 'clienta',
        jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp)),
        'cancelaste_tu_compra:' || v_ped.id || ':' || floor(extract(epoch from now()))::bigint,
        now() + interval '7 days');
      return jsonb_build_object('ok', true, 'modo', p_modo, 'solo_preventa', true,
                                'compensacion_id', v_comp, 'causa', 'revocacion');
    end if;
    -- 0049 (B7-ter T1, D-d; T&C 6.9 y el correo preventa_vencida: «Si ya habías transferido tu saldo
    -- antes del … escríbenos con él y lo revisamos»): el pedido sigue con lo de existencia; se aprueba
    -- sin surtir (trg_pagos_sincroniza_comprobantes acepta la ronda) y se devuelve lo que llegó (menos lo
    -- que ya se le ofreció de él). Si la transferencia fue a tiempo (la misma fecha límite de
    -- _revertir_pena_preventa: el vencimiento más los días de gracia), no hay pena: una sola
    -- compensación «no_liquidado» con todo lo adelantado por la preventa (lo retenido del anticipo más
    -- el saldo) y el correo «sin pena», como dar_plazo_nuevo_preventa; queda en la bitácora
    -- (SIN_PENA_PREVENTA). Si fue tarde, solo el saldo, como pago tardío.
    if v_caida then
      update public.pagos set estado = 'aprobado' where id = p_pago_id;
      -- Revisión: el vencimiento con que se cerró el saldo (_limite_saldo_vencido, 0047 §9), no vence_en:
      -- si algo lo recorrió con el pago reabierto, una transferencia tardía contaría como a tiempo.
      v_limite := public._limite_saldo_vencido(p_pago_id);
      select coalesce(sum(k.monto_de_pago + k.monto_de_saldo), 0) into v_ofrecido
        from public.compensaciones k
       where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
         and k.estado not in ('cancelada', 'sin_efecto', 'propuesta');
      v_sobra := greatest(v_recibido - v_ofrecido, 0);
      v_causa := 'pago_tardio';
      v_ret := 0;  -- 0049 (B7-quater T1, [3])
      if v_fecha <= v_limite then
        v_causa := 'no_liquidado';
        -- Lo retenido: el mismo cálculo que dar_plazo_nuevo_preventa (sin pena, D3).
        select greatest(coalesce(sum(i.anticipo_monto), 0)
                        - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                                      from public.compensaciones k
                                     where k.pedido_id = v_ped.id and k.causa = 'no_liquidado'
                                       and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0), 0)
          into v_ret
          from public.pedido_items i
         where i.pedido_id = v_ped.id and i.es_preventa and i.cancelacion_causa = 'no_liquidado';
        v_sobra := v_sobra + v_ret;
      end if;
      select * into v_b from public._bolsa(v_ped.id);
      v_dp := least(v_sobra, v_b.bp);
      v_ds := least(v_sobra - v_dp, v_b.bs);
      v_en_saldo := v_causa = 'no_liquidado' and v_ret = 0
                    and public._regla_vencida_aplicada(v_ped.id) = 'saldo_a_favor';  -- 0049 (B7-quater T1, [3])
      if v_dp + v_ds > 0 then
        -- 0049 (B7-quater T1, [3]): la nota que ve la dueña en Reembolsos dice «Sin pena» solo si se devuelve
        -- lo retenido.
        v_comp := public._crear_compensacion(v_ped.id, v_causa, array['reembolso', 'credito'], v_dp, v_ds,
                    case when v_causa = 'pago_tardio' then p_pago_id end, null, 'esperando_eleccion',
                    case when v_causa = 'no_liquidado' and v_ret > 0
                           then 'Sin pena (cláusula 6.9): la transferencia del saldo fue a tiempo'
                         when v_en_saldo
                           then 'El saldo se transfirió a tiempo: se le devuelve lo que transfirió; lo adelantado ya está en su saldo a favor.'
                         when v_causa = 'no_liquidado'
                           then 'El saldo se transfirió a tiempo: se le devuelve lo que transfirió.' end);
        -- 0049 (B7-quater T1, [3]): «sin pena» solo si de verdad se devuelve lo retenido (la regla
        -- «retener»). Con «saldo a favor» no hubo pena: lo adelantado ya está en su saldo a favor y solo se
        -- devuelve el saldo (saldo_a_tiempo; adelantado_en_saldo dice que lo adelantado está ahí, para el
        -- correo: si la pena ya se había quitado antes, lo adelantado ya se le ofreció aparte).
        perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
          jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp,
                                               'sin_pena', case when v_causa = 'no_liquidado' and v_ret > 0 then true end,
                                               'saldo_a_tiempo', case when v_causa = 'no_liquidado' and v_ret = 0 then true end,
                                               'adelantado_en_saldo', case when v_en_saldo then true end)),
          'comp_of:' || v_comp, now() + interval '7 days');
      end if;
      -- Con lo retenido devuelto, «Mi pedido» dice «sin pena» (SIN_PENA_PREVENTA). 0049 (B7-quater T1, [3]):
      -- sin nada retenido (regla «saldo a favor», o la pena ya se había quitado), SALDO_A_TIEMPO_PREVENTA:
      -- la regla se queda y «Mi pedido» dice que el saldo llegó a tiempo (_mi_pedido_compensaciones).
      if v_causa = 'no_liquidado' and v_ret > 0
         and not exists (select 1 from public.auditoria_pedidos a
                          where a.tabla = 'pagos' and a.registro_id = p_pago_id
                            and a.accion = 'SIN_PENA_PREVENTA') then
        insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
        values ('pagos', p_pago_id, 'SIN_PENA_PREVENTA',
                jsonb_build_object('tardio', true),
                jsonb_build_object('causa', 'saldo_a_tiempo', 'nota', 'Transferencia del ' || v_fecha,
                                   'compensacion_id', v_comp, 'monto', v_dp + v_ds, 'motivo', 'sin_reversa'));
      elsif v_causa = 'no_liquidado' and v_ret = 0 then  -- 0049 (B7-quater T1, [3])
        insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
        values ('pagos', p_pago_id, 'SALDO_A_TIEMPO_PREVENTA',
                jsonb_build_object('tardio', true),
                jsonb_build_object('causa', 'saldo_a_tiempo', 'nota', 'Transferencia del ' || v_fecha,
                                   'compensacion_id', v_comp, 'monto', v_dp + v_ds));
      end if;
      return jsonb_build_object('ok', true, 'modo', p_modo, 'compensacion_id', v_comp, 'causa', v_causa,
                                'sin_pena', v_causa = 'no_liquidado' and v_ret > 0);  -- 0049 (B7-quater T1, [3])
    end if;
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

-- 0049 (T12, 7): tareas_hoy, copiada completa de 0042 §1 (0042:36-333; ninguna de 0043–0048 la redefine).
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
      (17, 'preventas_sin_pieza',   '{administradora,auxiliar}'),  -- 0049 (T12, 3; revisión)
      (18, 'esperando_hoy',         '{administradora,auxiliar}'),
      (19, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (20, 'sin_foto',              '{administradora}'),
      (21, 'sin_pais',              '{administradora}'),
      (22, 'preventas_sin_fecha',   '{administradora}'),
      (23, 'stock_bajo',            '{administradora,almacen}')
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
    -- 0049 (T12, 7): la reclamación «repuesta» (reponer_pieza, 0048 §13) sin la guía de la pieza
    -- nueva: falta mandarla (la agrega reponer_pieza desde «Reembolsos»). Desde que se repuso.
    select 'reclamaciones', d.pedido_id, pe.numero, d.repuesta_en, null, null, null,
           extract(epoch from d.repuesta_en)
      from public.devoluciones d
      join public.pedidos pe on pe.id = d.pedido_id
     where d.estado = 'repuesta' and d.reposicion_guia is null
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
    -- 0049 (revisión 2 de B7-ter T1, D-c): y el recordatorio de un pago por transferencia que no salió, al
    -- que liberar_reservas_vencidas (0048) le recorrió el plazo: la misma regla que el de las preventas.
    select 'avisos_sin_entregar', i.pedido_id, pe.numero, i.creado_en, null, null, 'rojo',
           extract(epoch from i.creado_en)
      from public.procesos_incidencias i
      join public.pedidos pe on pe.id = i.pedido_id
     where (i.error like 'AVISO_NO_ENTREGADO:%' or i.error like 'RECORDATORIO_NO_ENTREGADO:%')
       and i.creado_en >= now() - interval '14 days'
    union all
    -- 0049 (T12, 3; revisión): una preventa pagada completa se quedó sin su pieza al vencer
    -- (_vencer_preventa deja PREVENTA_PAGADA_SIN_PIEZA; datos legados) y el pedido quedó listo para
    -- preparar: hay que conseguir la pieza antes de mandarlo. Una fila por pedido mientras no sale.
    select 'preventas_sin_pieza', pe.id, pe.numero, min(i.creado_en), null, null, 'rojo',
           extract(epoch from min(i.creado_en))
      from public.procesos_incidencias i
      join public.pedidos pe on pe.id = i.pedido_id
     where i.error like 'PREVENTA_PAGADA_SIN_PIEZA:%' and pe.estado in ('pagado', 'en_preparacion')
     group by pe.id, pe.numero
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
comment on function public.tareas_hoy() is
  'Panel «Hoy» (fase 6): conteo, semáforo y caso más viejo de cada cola del día, filtrados por rol. Una sola consulta.';
revoke all on function public.tareas_hoy() from public, anon, authenticated;
grant execute on function public.tareas_hoy() to authenticated;

-- ── B7-bis T1 (5; FX-07/3) · «Ventas por mes» cuadra con «Productos» de Reportes ──
-- ventas_por_mes, copiada completa de 0042 §2 (0042:346-392, la única definición; ninguna de 0043–0048
-- la redefine). Los cambios, marcados «-- 0049 (B7-bis T1, 5)»: cuenta solo los pedidos que siguen
-- vendidos (pagado a entregado, como «Total vendido»; antes, todo lo que no estuviera cancelado) y
-- descuenta el cupón: el monto de cada pedido y tipo es lo vivo × (subtotal − descuento) / subtotal,
-- redondeado al centavo, como «Productos» de Reportes (agregarVentas, src/lib/datos/reportes-admin.ts).
-- Antes sumaba precio × cantidad sin el cupón y las dos cifras no cuadraban. Mismos permisos.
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
             pi.pedido_id, pi.cantidad, pi.precio_unitario * pi.cantidad as monto,
             pe.subtotal, coalesce(pe.descuento, 0) as descuento  -- 0049 (B7-bis T1, 5)
        from pasos p
        join public.pedidos pe on pe.id = p.pedido_id
         and pe.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')  -- 0049 (B7-bis T1, 5)
        join public.pedido_items pi on pi.pedido_id = pe.id and pi.cancelado_en is null
       where p.en >= v_desde
    ),
    -- 0049 (B7-bis T1, 5): por pedido y tipo, con el cupón prorrateado y redondeado al centavo.
    por_pedido as (
      select mes, tipo, pedido_id, sum(cantidad)::int as piezas,
             round(coalesce(sum(monto) * (max(subtotal) - max(descuento)) / nullif(max(subtotal), 0),
                            sum(monto)), 2) as monto
        from ventas group by mes, tipo, pedido_id
    )
    select jsonb_agg(jsonb_build_object('mes', x.mes, 'tipo', x.tipo, 'pedidos', x.pedidos,
                                        'piezas', x.piezas, 'monto', x.monto)
                     order by x.mes desc, x.tipo)
      from (select mes, tipo, count(*)::int as pedidos, sum(piezas)::int as piezas,  -- 0049 (B7-bis T1, 5)
                   sum(monto) as monto
              from por_pedido group by mes, tipo) x
  ), '[]'::jsonb);
end;
$$;
comment on function public.ventas_por_mes(int) is
  'Reportes (fase 6): ventas por mes y por tipo según el paso a pagado de la bitácora: pedidos vendidos, renglones vivos, con el cupón.';
revoke all on function public.ventas_por_mes(int) from public, anon, authenticated;
grant execute on function public.ventas_por_mes(int) to authenticated;

-- ── T13 · detalles que dejó la revisión de B4-bis (B5 T13; plan b5-extra 2026-12-19) ──
-- Tres funciones copiadas completas desde su versión de la 0048, con cada cambio marcado
-- «-- 0049 (T13, n)» (n = el punto del plan). Mismos permisos que en la 0048.
-- (1) _aplicar_eleccion (0048 §11.1, 0048:3962-4178): la clave del aviso «Reembolso por transferir»
--     a la tienda distingue cada elección (rebote → «Reabrir» → otra CLABE: le llega otra vez).
-- (2) cancelar_pedido_panel (0048 §3, 0048:660-958): REPOSICION_HECHA mira las piezas del envío que
--     se da por perdido, no todo el pedido (mixto: lo de existencia repuesto no bloquea el paquete de
--     la preventa). La salida de siempre sigue: un paquete ya repuesto se compensa a mano.
--     Revisión de T13: en un mixto con lo de existencia enviado aparte y la preventa viva, cancelar
--     por «paquete perdido» o «paquete regresó» el paquete de la preventa era una caída total que
--     devolvía también lo de existencia (entregado, en camino o ya repuesto; lo primero ya pasaba en
--     la 0048). Ahora responde EXISTENCIA_YA_ENVIADA y la salida es la reclamación del paquete de la
--     preventa (reponer o compensar solo lo de ella). Si el paquete de la preventa regresó y la clienta
--     prefiere no recibirlo (T&C 7.4), la salida es cancelar_solo_preventa_panel (B5-bis T14, abajo).
-- (9, revisión) _mi_pedido_compensaciones (0048 §12, 0048:4195-4229): cada compensación lleva
--     monto_transferir y transferido_en, para que «Mi pedido» diga «Te devolvimos $… el …» (FX-01/12).
-- Los puntos (3) a (8) son de la pantalla y de las pruebas: sin SQL.
-- Para el cierre (T11): las tres entran en reversa-0049 (regresan a la 0048) y en la huella md5 del
-- runbook §0049.

-- 0049 (T13, 1): _aplicar_eleccion, copiada completa de 0048 §11.1 (0048:3962-4178).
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
    -- 0049 (T13, 1): la clave distingue cada elección (la hora en microsegundos). Con la fija
    -- 'tienda_reemb:<id>', tras un rebote («Reabrir») y otra elección con otra CLABE, la tienda no
    -- recibía el segundo «Reembolso por transferir».
    perform public._encolar_aviso(c.pedido_id, 'tienda_reembolso_por_transferir', 'tienda',
      jsonb_build_object('compensacion_id', c.id),
      'tienda_reemb:' || c.id || ':' || floor(extract(epoch from now()) * 1000000)::bigint,  -- 0049 (T13, 1)
      now() + interval '7 days');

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
    -- 0049 (B7-bis T1, 2): también la invitada (credito_pendiente_cuenta). Si la dueña registra su
    -- elección por WhatsApp no le salía ningún correo; credito_emitido le dice cómo reclamarlo.
    if (select estado from public.compensaciones where id = c.id) in ('credito_emitido', 'credito_pendiente_cuenta') then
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


-- 0049 (T13, 2): cancelar_pedido_panel (5 argumentos), copiada completa de 0048 §3 (0048:660-958).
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
  v_pv_viva  boolean;                                 -- 0049 (T13, 2)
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
         existencia_enviada_en, existencia_entregada_en,  -- 0048 (T10)
         creado_en                                        -- 0049 (B7-ter T1, D-a)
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
  -- 0049 (T13, 2): por ENVÍO, no por pedido. Solo bloquea si la reposición fue de piezas del envío
  --       que se da por perdido: con lo de existencia en camino (mixto que espera la preventa), esas
  --       piezas; con lo de existencia enviado aparte y la preventa viva, el paquete en camino es el
  --       de la preventa (sus piezas); si no, todas las piezas vivas. Antes, en un mixto cuya
  --       existencia se perdió y se repuso, perder después el paquete de la preventa daba
  --       REPOSICION_HECHA («Ese paquete ya se repuso»), que era falso.
  v_pv_viva := exists (select 1 from public.pedido_items i
                        where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null);
  if v_causa = 'paquete_perdido'
     and exists (select 1
                   from public.devoluciones dv
                   cross join lateral jsonb_array_elements(
                     case when jsonb_typeof(dv.reposicion_piezas) = 'array' then dv.reposicion_piezas
                          else '[]'::jsonb end) x
                   join public.pedido_items i on i.id = (x ->> 'item_id')::uuid
                  where dv.pedido_id = p_pedido_id and dv.tipo = 'paquete_perdido'
                    and dv.estado = 'repuesta'
                    and i.pedido_id = p_pedido_id and i.cancelado_en is null
                    and case when v_ex_fuera then not i.es_preventa
                             when v_ped.existencia_enviada_en is not null and v_pv_viva then i.es_preventa
                             else true end) then
    raise exception 'REPOSICION_HECHA';
  end if;
  -- 0049 (T13, 2; revisión; T&C 7.3 «la pieza nueva o el reembolso, no los dos»): con lo de existencia
  --       enviado aparte y la preventa viva, el paquete en camino es solo el de la preventa. Cancelar
  --       todo sería una caída total (_caida_total, _bolsa_caida) que devuelve también lo de existencia
  --       que la clienta ya tiene, va en camino o ya se le repuso (ya pasaba en la 0048 con lo de
  --       existencia entregado). Cancelar solo la preventa en camino aún no existe: se frena, y la
  --       salida es la reclamación del paquete de la preventa (reponer la pieza o
  --       registrar_compensacion_manual por lo de ella). Va después de REPOSICION_HECHA, que dice más.
  if v_en_camino and not v_ex_fuera and v_ped.existencia_enviada_en is not null and v_pv_viva
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa) then
    raise exception 'EXISTENCIA_YA_ENVIADA';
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
    -- 0049 (B7-quater T1, [8]): «Fecha del mensaje (vacío = hoy)»: con la constancia y la fecha nula, vacía
    --       o ausente, el día lo pone la base (hoy en la tienda, con su reloj), no el navegador ni Next.
    v_fecha := coalesce(nullif(btrim(v_c->>'fecha'), '')::date,
                        case when p_constancia is not null then v_hoy end);
  exception when others then
    v_fecha := null;
  end;
  -- 0049 (B7-ter T1, D-a): lo que eligió la clienta no puede ser de antes del día de la compra
  --       (hora del Centro). Sin otro límite más fino: la dueña puede registrar tarde lo que pasó.
  if v_fecha is not null and v_fecha < (v_ped.creado_en at time zone 'America/Mexico_City')::date then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;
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
      -- 0049 (B7-bis T1, 2; el comentario decía que su aviso era compensacion_ofrecida): invitada →
      -- credito_pendiente_cuenta. Esa compensacion_ofrecida no sale: la premisa (0047 §6) solo la deja
      -- salir con la compensación en esperando_eleccion. Su único correo es «Cancelamos tu pedido»
      -- (cancelado, de _caida_total), que ya dice cómo reclamarlo en «Mi pedido» (componer.ts).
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


-- 0049 (T13, 9; revisión): _mi_pedido_compensaciones, copiada completa de 0048 §12 (0048:4195-4229).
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
                           else public._credito_de(c.id) end,
           -- 0049 (T13, 9; revisión; FX-01/12): lo que se le devolvió y cuándo, para que «Mi pedido»
           -- diga «Te devolvimos $… el …» (antes solo «Tu pedido está cancelado.»).
           'monto_transferir', c.monto_transferir,  -- 0049 (T13, 9)
           'transferido_en', c.transferido_en,      -- 0049 (T13, 9)
           -- 0049 (B6 T10, 9): en efectivo (bonificación en tienda) «Mi pedido» dice «Te entregamos…».
           'medio_devolucion', c.medio_devolucion,
           -- 0049 (B7-quater T1, [3]): la que devuelve el saldo de una preventa caída que llegó a tiempo
           -- (aprobar_revision: SIN_PENA_PREVENTA o SALDO_A_TIEMPO_PREVENTA de ese saldo). «Mi pedido» ya no
           -- dice «porque no recibimos tu saldo… antes del …» y no la toma por la del vencimiento.
           'saldo_a_tiempo', c.causa = 'no_liquidado'
             and exists (select 1
                           from public.pagos pg
                           join public.auditoria_pedidos a on a.registro_id = pg.id and a.tabla = 'pagos'
                          where pg.pedido_id = c.pedido_id
                            and a.accion in ('SIN_PENA_PREVENTA', 'SALDO_A_TIEMPO_PREVENTA')
                            and a.datos_despues ->> 'causa' = 'saldo_a_tiempo'
                            and a.datos_despues ->> 'compensacion_id' = c.id::text))
           order by c.creado_en, c.id), '[]'::jsonb)
    from public.compensaciones c
   where c.pedido_id = p_pedido_id
     and c.estado not in ('propuesta', 'cancelada', 'sin_efecto');
$$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;


-- ── T14 · cancelar solo la preventa como prometen los T&C 8.1–8.3 y 7.4 (B5-bis T14) ──
-- 8.2: «Puedes cancelar todo el pedido o, si tu pedido trae piezas en existencia y ya verificamos tu
-- anticipo, solo tu preventa. Si ya te enviamos lo de existencia, en línea solo puedes cancelar la
-- preventa; mientras revisamos un comprobante, escríbenos por WhatsApp o correo.» y «Tu cancelación
-- cuenta desde que nos avisas o la pides, no desde que la confirmamos». 8.3: «Si cancelas solo tu
-- preventa, te devolvemos lo que pagaste por ella.» 7.4: «Si prefieres no recibirlo, puedes cancelar tu
-- compra (cláusula 8).» Cada cambio va marcado «-- 0049 (T14, n)» (n = el punto del plan B5-bis).
-- (1) Con el saldo ya aprobado y la preventa sin enviar (pagado o en preparación), «Mi pedido» y el panel
--     cancelan solo la preventa: se devuelve su precio completo (anticipo + saldo), la pieza vendida
--     vuelve a la venta y, si ya no queda nada por enviar, el envío que no se usa (como en T12). También
--     sin lo de existencia enviado: el anticipo ya está verificado (8.2). _cancelar_renglones_preventa
--     (arriba, T12) y _mi_pedido_cancelacion (0048 §4.9, copiada abajo); _cancelacion_clienta (0036 §E3,
--     copiada abajo).
-- (2) Panel, a nombre de la clienta y con constancia (medio, fecha y hora del aviso, teléfono o correo que
--     coincide y nota; los códigos de cancelar_por_clienta_panel): cancelar_solo_preventa_panel, nueva.
--     Sirve con el comprobante del saldo en revisión (registra el pago con aprobar_revision; su rama
--     «solo la preventa» de T12 ya no se dispara sin la marca de esta función), con el saldo aprobado y
--     con el paquete de la preventa de vuelta. La constancia queda en la compensación y en la bitácora
--     (CANCELAR_SOLO_PREVENTA). Candados: pagos (todos, por id) → pedido (§3.1), antes de aprobar_revision.
-- (3) La fecha del aviso decide si llegó a tiempo (FUERA_DE_PLAZO, como antes) y es la de cancelación
--     de los renglones, también en «Mi pedido» (la hora en que pidió el código).
-- (4) 7.4: el paquete de la preventa regresó (enviado o en reparto, lo de existencia enviado aparte):
--     solo el panel (la administradora). La pieza vuelve con «Paquete por volver»; registrar_regreso_paquete
--     y paquetes_por_volver (0048 §2.3 y §2.4, copiadas abajo) ya no cuentan lo que la clienta conserva en
--     un pedido que sigue vivo. Lo que siga en camino es lo de existencia (su guía).
-- (5) REPOSICION_HECHA y EXISTENCIA_YA_ENVIADA de cancelar_pedido_panel (T13) no cambian: este camino no
--     pasa por ella. El mensaje de EXISTENCIA_YA_ENVIADA ahora nombra esta salida (codigos.ts).
-- Para el cierre: las cuatro copiadas entran en reversa-0049 (regresan a la 0036 y la 0048) y
-- cancelar_solo_preventa_panel se borra; todas, en la huella md5 del runbook §0049.
-- Revisión de T14 (marcada «-- 0049 (T14, revisión)»): los puntos de la preventa cancelada se quitan
-- (_cancelar_renglones_preventa, arriba); la guía del paquete que regresa queda en la bitácora y
-- «Paquetes por volver» la muestra; el 7.4 solo con la marca de cancelar_solo_preventa_panel; si llegó
-- menos que el saldo, SALDO_INCOMPLETO_SOLO_PREVENTA dice la salida.

-- 0049 (T14, 1 y 3): _cancelacion_clienta, copiada completa de 0036 §E3 (0036:6576-6687; no la redefine
-- ninguna de 0037–0048). Mismos permisos (ninguno).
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
  v_al_volver boolean := false;  -- 0049 (B6 T10, 1)
begin
  select * into v from public.pedidos where id = p_pedido_id for update;
  if v.estado not in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado', 'en_preparacion')
     -- 0049 (T14, 4; T&C 7.4 «Si prefieres no recibirlo, puedes cancelar tu compra»): el paquete de la
     -- preventa regresó. Solo la preventa, solo desde el panel (con su constancia) y solo si lo de
     -- existencia salió aparte y ella lo conserva; en línea, ya enviado, es «Quiero devolverlo».
     -- 0049 (T14, revisión): «desde el panel» es cancelar_solo_preventa_panel, que pone la marca de
     -- transacción saskesita.solo_preventa (el pedido) tras revisar el comprobante en revisión y deja la
     -- bitácora; cancelar_por_clienta_panel (que también trae constancia) sigue en PEDIDO_CERRADO.
     and not (v.estado in ('enviado', 'en_reparto') and p_item_ids is not null and p_constancia is not null
              and coalesce(nullif(current_setting('saskesita.solo_preventa', true), '')::jsonb ->> 'pedido_id'
                             = p_pedido_id::text, false)
              and v.existencia_enviada_en is not null
              and exists (select 1 from public.pedido_items i
                           where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa)) then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;
  -- 0049 (T14, 4): en camino, solo la administradora (como cancelar_pedido_panel).
  if v.estado in ('enviado', 'en_reparto') and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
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
    -- 0049 (T14, 1; T&C 8.2 «si tu pedido trae piezas en existencia y ya verificamos tu anticipo, solo tu
    -- preventa»): también con el saldo ya aprobado (pagado o en preparación) y con el paquete de la
    -- preventa de vuelta (arriba). Con un comprobante en revisión (por_validar) sigue sin poderse:
    -- «escríbenos» (la tienda la registra con cancelar_solo_preventa_panel).
    if not v_total and v.estado not in ('preventa_anticipo', 'pagado', 'en_preparacion', 'enviado', 'en_reparto') then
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
    -- 0049 (B6 T10, 1; T&C 8.7 «si ya te habíamos enviado el pedido, de que recibamos las piezas»): con el
    -- paquete de la preventa en camino (7.4) lo pagado por ella y el envío se ofrecen cuando se registra
    -- que el paquete volvió (registrar_regreso_paquete); los dos correos lo dicen.
    v_al_volver := v.estado in ('enviado', 'en_reparto');
    -- 0049 (T14, 3; T&C 8.2 «Tu cancelación cuenta desde que nos avisas o la pides»): como el pedido
    -- completo (arriba), los renglones quedan cancelados desde el aviso, no desde el clic.
    update public.pedido_items set cancelado_en = least(p_avisado_en, now())
     where id = any (p_item_ids) and cancelacion_causa = 'revocacion';
    v_sufijo := ':' || floor(extract(epoch from now()))::bigint;
  end if;

  if v_comp is not null and p_constancia is not null then
    update public.compensaciones set constancia = p_constancia where id = v_comp;
  end if;

  perform public._encolar_aviso(p_pedido_id, 'cancelaste_tu_compra', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp,
                                         'reembolso_al_volver', case when v_al_volver then true end)),  -- 0049 (B6 T10, 1)
    'cancelaste_tu_compra:' || p_pedido_id || v_sufijo, now() + interval '7 days');
  perform public._encolar_aviso(p_pedido_id, 'tienda_cancelacion_clienta', 'tienda',
    jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp,
                                         'reembolso_al_volver', case when v_al_volver then true end)),  -- 0049 (B6 T10, 1)
    'cancel:' || p_pedido_id || v_sufijo, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'total', v_total, 'compensacion_id', v_comp,
    'estado', (select estado from public.pedidos where id = p_pedido_id))
    || case when v_al_volver then jsonb_build_object('reembolso_al_volver', true) else '{}'::jsonb end;  -- 0049 (B6 T10, 1)
end;
$$;
revoke all on function public._cancelacion_clienta(uuid, timestamptz, uuid[], jsonb) from public, anon, authenticated, service_role;

-- 0049 (T14, 1): _mi_pedido_cancelacion, copiada completa de 0048 §4.9 (0048:1714-1829). Mismos permisos.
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
    -- 0049 (T14, 1; T&C 8.2 «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la
    -- preventa; mientras revisamos un comprobante, escríbenos por WhatsApp o correo»): con el saldo ya
    -- aprobado (pagado o en preparación) también se cancela la preventa en línea; en por_validar, no.
    if v.existencia_enviada_en is not null
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa)
       and (v.estado not in ('preventa_anticipo', 'pagado', 'en_preparacion')
            or not exists (select 1 from public.pedido_items i
                            where i.pedido_id = p_pedido_id and i.cancelado_en is null and i.es_preventa)) then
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
    -- 0049 (T14, 1): también con el saldo ya aprobado (8.2: «ya verificamos tu anticipo»).
    'solo_preventa', v_puede and v.estado in ('preventa_anticipo', 'pagado', 'en_preparacion')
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
      'motivo_rechazo', d.motivo_rechazo,
      -- 0049 (B7-bis T1, 3): su compensación; con ella «Tu devolución» ya no dice «Tu reembolso está en
      -- proceso» cuando se le dio saldo a favor o ya se le transfirió.
      'compensacion_id', d.compensacion_id)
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

-- 0049 (T14, 4): registrar_regreso_paquete, copiada completa de 0048 §2.3 (0048:511-578). Mismos permisos.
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
  v_aud    jsonb;           -- 0049 (B6 T10, 1)
  v_u      uuid[];          -- 0049 (B6 T10, 1)
  v_v      numeric;         -- 0049 (B6 T10, 1)
  v_dp     numeric;         -- 0049 (B6 T10, 1)
  v_ds     numeric;         -- 0049 (B6 T10, 1)
  v_comp   uuid;            -- 0049 (B6 T10, 1)
  v_comps  uuid[] := '{}';  -- 0049 (B6 T10, 1)
  b        record;          -- 0049 (B6 T10, 1)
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
                   and mi.nota = 'reposicion_cancelacion'), 0)
              -- 0049 (T14, 4): en un pedido que sigue vivo (la clienta canceló solo la preventa y el
              -- paquete de la preventa regresó), lo que ella conserva no vuelve.
              - case when v_ped.estado <> 'cancelado'
                     then coalesce((select sum(i.cantidad) from public.pedido_items i
                                     where i.pedido_id = p_pedido_id and i.variante_id = mi.variante_id
                                       and i.cancelado_en is null), 0)
                     else 0 end)::int as a_reponer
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

  -- 0049 (B6 T10, 1; T&C 8.7 «si ya te habíamos enviado el pedido, de que recibamos las piezas»): la
  -- clienta canceló solo la preventa con su paquete en camino (cancelar_solo_preventa_panel, momento
  -- paquete_regreso) y _cancelar_renglones_preventa no ofreció nada todavía. Ahora se le ofrece lo que
  -- pagó por ella (anticipo + saldo, como 8.3) y el envío que ya no se usó, con su correo cada uno
  -- («Cancelaste tu compra» ya salió). «No volvió» sigue el camino del paquete perdido (7.3: «No tienes
  -- que esperar a que la paquetería nos pague»): se le ofrece igual. Lo mismo que habría ofrecido la
  -- cancelación, topado por la bolsa del pedido; con la constancia del aviso.
  select a.datos_despues into v_aud
    from public.auditoria_pedidos a
   where a.tabla = 'pedidos' and a.registro_id = p_pedido_id and a.accion = 'CANCELAR_SOLO_PREVENTA'
     and a.datos_despues ->> 'momento' = 'paquete_regreso'
   order by a.creado_en desc, a.id desc
   limit 1;
  if v_aud is not null then
    select array_agg(i.id order by i.id), coalesce(sum(i.precio_unitario * i.cantidad), 0)
      into v_u, v_v
      from public.pedido_items i
     where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelacion_causa = 'revocacion'
       and i.id in (select (x #>> '{}')::uuid from jsonb_array_elements(v_aud -> 'renglones') as x)
       and not exists (select 1 from public.compensacion_renglones cr where cr.pedido_item_id = i.id);
    if v_u is not null then
      select * into b from public._bolsa(p_pedido_id);
      v_dp := least(v_v, b.bp);
      v_ds := least(v_v - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, 'revocacion', array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_u, 'esperando_eleccion', 'La clienta canceló su preventa');
        update public.compensaciones set constancia = v_aud -> 'constancia' where id = v_comp;
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                  jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
        v_comps := v_comps || v_comp;
      end if;
      -- El envío original ya no se prestó (COH-03): lo de existencia salió aparte con el envío extra.
      if v_ped.existencia_enviada_en is not null
         and not exists (select 1 from public.compensaciones c
                          where c.pedido_id = p_pedido_id and c.causa = 'envio_no_prestado'
                            and c.estado not in ('cancelada', 'sin_efecto')) then
        select * into b from public._bolsa(p_pedido_id);
        v_dp := least(coalesce(v_ped.envio_costo, 0), b.bp);
        v_ds := least(coalesce(v_ped.envio_costo, 0) - v_dp, b.bs);
        if v_dp + v_ds > 0 then
          v_comp := public._crear_compensacion(p_pedido_id, 'envio_no_prestado', array['reembolso', 'credito'],
                      v_dp, v_ds, null, null, 'esperando_eleccion', 'El envío no se prestó');
          perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                    jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
          v_comps := v_comps || v_comp;
        end if;
      end if;
    end if;
  end if;

  update public.pedidos set regreso_pendiente_desde = null where id = p_pedido_id;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'REGRESO_PAQUETE',
          jsonb_build_object('regreso_pendiente_desde', v_ped.regreso_pendiente_desde),
          jsonb_build_object('volvio', p_volvio, 'nota', v_nota, 'piezas', v_piezas)
          -- 0049 (B6 T10, 1): las compensaciones que nacieron al registrarlo, si hubo.
          || case when cardinality(v_comps) > 0
                  then jsonb_build_object('compensacion_ids', to_jsonb(v_comps)) else '{}'::jsonb end);

  return jsonb_build_object('ok', true, 'ya_registrado', false, 'volvio', p_volvio, 'piezas', v_piezas)
         || case when cardinality(v_comps) > 0  -- 0049 (B6 T10, 1)
                 then jsonb_build_object('compensacion_ids', to_jsonb(v_comps)) else '{}'::jsonb end;
end;
$$;
revoke all on function public.registrar_regreso_paquete(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.registrar_regreso_paquete(uuid, boolean, text) to authenticated;

-- 0049 (T14, 4): paquetes_por_volver, copiada completa de 0048 §2.4 (0048:585-613). Mismos permisos.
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
           -- 0049 (T14, revisión): en un pedido que sigue vivo (7.4: se canceló solo la preventa), la guía es
           -- la del paquete que regresa, guardada en la bitácora de cancelar_solo_preventa_panel; la del
           -- pedido ya es la de lo de existencia, que la clienta conserva.
           coalesce(case when p.estado <> 'cancelado'
                         then (select a.datos_despues ->> 'guia_regreso'
                                 from public.auditoria_pedidos a
                                where a.tabla = 'pedidos' and a.registro_id = p.id
                                  and a.accion = 'CANCELAR_SOLO_PREVENTA'
                                order by a.id desc
                                limit 1) end,
                    p.guia_tracking, p.guia_existencia),  -- T10
           coalesce((select sum(x.a_reponer)
                       from (select (- coalesce(sum(mi.delta) filter (where mi.motivo = 'venta_web'
                                         or (mi.motivo = 'ajuste' and mi.nota = 'en_camino_cancelado')), 0)
                                     - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                                         and mi.nota = 'reposicion_cancelacion'), 0)
                                     -- 0049 (T14, 4): la misma cuenta que registrar_regreso_paquete.
                                     - case when p.estado <> 'cancelado'
                                            then coalesce((select sum(i.cantidad) from public.pedido_items i
                                                            where i.pedido_id = p.id and i.variante_id = mi.variante_id
                                                              and i.cancelado_en is null), 0)
                                            else 0 end) as a_reponer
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

-- 0049 (T14, 2): [P administradora o auxiliar] «Cancelar solo la preventa (la clienta lo pidió)». La
-- clienta avisó por correo o WhatsApp. Valida la constancia como cancelar_por_clienta_panel y:
-- - con el comprobante del saldo en revisión (lo de existencia fuera): la administradora registra lo que
--   llegó (p_monto_recibido, p_fecha_transferencia, p_referencia) con «Registrar el pago y compensar»
--   (aprobar_revision), que con la marca cancela solo la preventa; otro comprobante en revisión, o el del
--   saldo sin lo de existencia fuera: COMPROBANTE_POR_REVISAR (primero se revisa);
-- - si no: la revocación de la clienta (_cancelacion_clienta) con sus renglones de preventa vivos.
-- Después, los renglones quedan cancelados desde el aviso y la constancia en la compensación y en la
-- bitácora. Repetirlo responde ya_cancelado.
create or replace function public.cancelar_solo_preventa_panel(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean, p_nota text,
  p_monto_recibido numeric default null, p_referencia text default null, p_fecha_transferencia date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v         public.pedidos;
  v_items   uuid[];
  v_const   jsonb;
  v_pago    uuid;
  v_ronda   uuid[];
  v_res     jsonb;
  v_comp    uuid;
  v_momento text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_origen is null or p_origen not in ('correo', 'whatsapp') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  -- 0049 (B7-quater T1, [7]): «Cuándo avisó (vacío = ahora)»: nulo es ahora, con el reloj de la base (el
  --       de la computadora de la dueña, adelantado, daba AVISO_FUTURO).
  p_avisado_en := coalesce(p_avisado_en, now());
  if p_avisado_en is null or p_avisado_en > now() then
    return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
  end if;
  if not coalesce(p_telefono_coincide, false) then
    return jsonb_build_object('ok', false, 'error', 'TELEFONO_NO_COINCIDE');
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;

  -- Candados (§3.1): todos los pagos del pedido, por id, y luego el pedido.
  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0049 (B6 T10, 2): la fecha del aviso decide FUERA_DE_PLAZO y queda como fecha de cancelación; no
  -- puede ser anterior a la compra. Por minuto: el panel la manda sin segundos («Cuándo avisó»).
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    return jsonb_build_object('ok', false, 'error', 'AVISO_ANTERIOR_AL_PEDIDO');
  end if;

  select array_agg(i.id order by i.id) into v_items
    from public.pedido_items i
   where i.pedido_id = v.id and i.es_preventa and i.cancelado_en is null;
  if v_items is null then
    -- Idempotente: la preventa ya se canceló por la clienta.
    select array_agg(i.id order by i.id) into v_items
      from public.pedido_items i
     where i.pedido_id = v.id and i.es_preventa and i.cancelacion_causa = 'revocacion';
    v_res := public._cancelacion_ya_hecha(v.id, coalesce(v_items, '{}'));
    if v_res is not null then
      return v_res;
    end if;
    return jsonb_build_object('ok', false, 'error',
             case when v.estado = 'cancelado' then 'PEDIDO_CERRADO' else 'SOLO_PREVENTA_CANCELABLE' end);
  end if;
  -- 0049 (B6 T10, 3): sin lo de existencia vivo no queda nada que la clienta conserve: no es cancelar solo
  -- la preventa sino todo el pedido (antes se cancelaba todo y se anotaba como CANCELAR_SOLO_PREVENTA).
  if not exists (select 1 from public.pedido_items i
                  where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
    return jsonb_build_object('ok', false, 'error', 'SIN_EXISTENCIA_VIVA');
  end if;

  v_const := jsonb_build_object('medio', p_origen, 'fecha', p_avisado_en, 'telefono_coincide', true,
                                'nota', btrim(p_nota), 'registrado_por', auth.uid());

  select g.id into v_pago
    from public.pagos g
   where g.pedido_id = v.id and g.concepto = 'saldo' and g.estado = 'pendiente'
     and exists (select 1 from public.comprobantes c where c.pago_id = g.id and c.estado_revision = 'en_revision')
   order by g.creado_en desc
   limit 1;

  if v_pago is not null and v.existencia_enviada_en is not null
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
    -- «mientras revisamos un comprobante, escríbenos» (8.2): se registra lo que llegó y se cancela solo la
    -- preventa. Registrar dinero es de la administradora, como «Registrar el pago y compensar».
    v_momento := 'comprobante_en_revision';
    if not public.es_personal('{administradora}') then
      raise exception 'ROL_INSUFICIENTE';
    end if;
    -- 0049 (T14, revisión): si llegó menos que el saldo, aprobar_revision diría solo MONTO_INSUFICIENTE.
    -- El mensaje dice la salida: rechazar la ronda por lo que falta y luego cancelar solo la preventa
    -- (sin comprobante en revisión; lo que llegó se le devuelve con lo demás, _compensar_recibido).
    if p_monto_recibido is not null
       and round(p_monto_recibido, 2) < (select g.monto from public.pagos g where g.id = v_pago) then
      return jsonb_build_object('ok', false, 'error', 'SALDO_INCOMPLETO_SOLO_PREVENTA');
    end if;
    select array_agg(c.id order by c.id) into v_ronda
      from public.comprobantes c
     where c.pago_id = v_pago and c.estado_revision = 'en_revision';
    perform set_config('saskesita.solo_preventa', jsonb_build_object('pedido_id', v.id)::text, true);
    -- 0049 (B7-quater T1, [8]): «Fecha de la transferencia (vacío = hoy)»: nula es hoy en la tienda, con
    --       el reloj de la base (antes la ponía el servidor de Next, unos segundos delante de la base).
    v_res := public.aprobar_revision(v_pago, v_ronda, p_monto_recibido, p_referencia,
                                     'registrar_y_compensar',
                                     coalesce(p_fecha_transferencia, (now() at time zone 'America/Mexico_City')::date));
    perform set_config('saskesita.solo_preventa', '', true);
    if not coalesce((v_res ->> 'solo_preventa')::boolean, false) then
      -- No fue la cancelación de solo la preventa: se deshace todo.
      raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
    end if;
  elsif exists (select 1
                  from public.comprobantes c
                  join public.pagos pg on pg.id = c.pago_id
                 where pg.pedido_id = v.id and pg.estado = 'pendiente' and c.estado_revision = 'en_revision') then
    return jsonb_build_object('ok', false, 'error', 'COMPROBANTE_POR_REVISAR');
  else
    v_momento := case when v.estado in ('enviado', 'en_reparto') then 'paquete_regreso'
                      when v.estado in ('pagado', 'en_preparacion') then 'saldo_aprobado'
                      else 'antes_del_saldo' end;
    -- 0049 (T14, revisión): la marca le dice a _cancelacion_clienta que es esta acción (7.4, en camino).
    perform set_config('saskesita.solo_preventa', jsonb_build_object('pedido_id', v.id)::text, true);
    v_res := public._cancelacion_clienta(v.id, p_avisado_en, v_items, v_const);
    perform set_config('saskesita.solo_preventa', '', true);
    if not coalesce((v_res ->> 'ok')::boolean, false) then
      return v_res;
    end if;
  end if;

  -- «Tu cancelación cuenta desde que nos avisas» (8.2); la constancia, en la compensación y en la bitácora.
  update public.pedido_items set cancelado_en = least(p_avisado_en, now())
   where id = any (v_items) and cancelacion_causa = 'revocacion';
  v_comp := nullif(v_res ->> 'compensacion_id', '')::uuid;
  if v_comp is not null then
    update public.compensaciones set constancia = v_const where id = v_comp;
  end if;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', v.id, 'CANCELAR_SOLO_PREVENTA',
          jsonb_build_object('estado', v.estado),
          jsonb_build_object('momento', v_momento, 'renglones', to_jsonb(v_items),
                             'compensacion_id', v_comp, 'constancia', v_const)
          -- 0049 (T14, revisión): la guía del paquete que regresa (7.4). La del pedido pasa a ser la de lo
          -- de existencia, que la clienta conserva; «Paquetes por volver» lee esta (paquetes_por_volver).
          || case when v_momento = 'paquete_regreso'
                  then jsonb_strip_nulls(jsonb_build_object('guia_regreso', v.guia_tracking)) else '{}'::jsonb end);

  return v_res || jsonb_build_object('solo_preventa', true);
end;
$$;
revoke all on function public.cancelar_solo_preventa_panel(uuid, text, timestamptz, boolean, text, numeric, text, date)
  from public, anon, authenticated;
grant execute on function public.cancelar_solo_preventa_panel(uuid, text, timestamptz, boolean, text, numeric, text, date)
  to authenticated;

-- ── B6 T10 (2) · el aviso de la clienta no puede ser anterior a la compra ──
-- cancelar_por_clienta_panel, copiada completa de 0036:6734-6780 (no la redefine ninguna de 0037–0048),
-- con un cambio marcado «-- 0049 (B6 T10, 2)». Mismos permisos.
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
  -- 0049 (B7-quater T1, [7]): «Cuándo avisó (vacío = ahora)»: nulo es ahora, con el reloj de la base (el
  --       de la computadora de la dueña, adelantado, daba AVISO_FUTURO).
  p_avisado_en := coalesce(p_avisado_en, now());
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
  -- 0049 (B6 T10, 2): la fecha del aviso decide el plazo (FUERA_DE_PLAZO) y queda como fecha de
  -- cancelación; no puede ser anterior a la compra. Por minuto: el panel la manda sin segundos.
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    return jsonb_build_object('ok', false, 'error', 'AVISO_ANTERIOR_AL_PEDIDO');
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

-- ── B7-quater T1 ([7]) · «vacío = ahora» lo pone la base ──
-- enviar_existencia_mixto, copiada completa de 0036:6173-6203 (no la redefine ninguna de 0037–0048), con
-- un cambio marcado «-- 0049 (B7-quater T1, [7])»: «Cuándo lo pidió» vacío llega nulo y es now(). Mismos
-- permisos.
-- [P administradora, auxiliar] Lo pidió por correo o WhatsApp: la fecha del
-- mensaje (no futura) y la nota quedan en la bitácora.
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
  -- 0049 (B7-quater T1, [7]): «Cuándo lo pidió (vacío = ahora)»: nulo es ahora, con el reloj de la base
  --       (el de la computadora de la dueña, adelantado, daba AVISO_FUTURO).
  p_avisado_en := coalesce(p_avisado_en, now());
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

-- ── T15 · el cron de avisos barre «Avísame» (B5-bis T15, 5) ──
-- disparar_avisos, copiada completa de 0036:9140-9177 (no la redefine ninguna de 0037–0048), con el
-- barrido marcado «-- 0049 (B5-bis T15, 5)». La corre pg_cron cada 5 minutos (avisos-saskesita, del
-- snippet 0036_programar_avisos.sql). Mismos permisos (ninguno: solo postgres).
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
  r         record;  -- 0049 (B6 T10, 4)
  v_error   text;    -- 0049 (B6 T10, 4)
  v_tomadas int := 0;  -- 0049 (B7 T0, 2)
begin
  if coalesce((public._config('avisos')->>'pausado')::boolean, false) then return null; end if;
  -- 0049 (B5-bis T15, 5): barrido de «Avísame». Si la reactivación del producto (o la variante) y la
  -- reposición van en dos transacciones a la vez, ninguno de los dos disparos (B5 T5) ve la pieza
  -- comprable y nadie encola. Cada 5 minutos se encola a quien sigue sin avisar, ya puede comprar
  -- (_avisame_comprable, 0039) y no tiene un aviso vivo; _avisame_encolar no duplica. No vuelve a
  -- encolar tras un aviso caído por algo que no se arregla solo (sin plantilla, sin destinatario,
  -- 8 errores): solo tras la premisa, la caducidad o la tienda apagada. Con la tienda apagada no
  -- barre (_encolar_aviso dejaría un aviso descartado cada 5 minutos). Va en su propio bloque: si
  -- falla, se deshace solo el barrido, queda la incidencia y los demás avisos salen igual.
  -- 0049 (B6 T10, 4): la suscripción que otra transacción está encolando (tiene su candado,
  -- _avisame_encolar) se salta sin esperar: la siguiente pasada la ve ya con su aviso, o la toma. En
  -- orden de id, como los disparos. Y la misma incidencia no se repite cada 5 minutos: una por hora.
  -- 0049 (B7 T0, 2): cada suscripción tomada guarda su candado hasta el fin de la transacción; con miles
  -- a la vez (el rezago al encender) agotaría la memoria de candados y el barrido fallaría en cada
  -- corrida. A lo más 200 por corrida, en orden de id; las demás salen en las siguientes (ya encoladas,
  -- las primeras dejan de ser candidatas). Las que otro tiene tomadas no cuentan.
  if coalesce((public._config('pedido_confiable') ->> 'activo')::boolean, false) then
    begin
      for r in
        select a.id
          from public.avisame a
         where a.avisado_en is null
           and not exists (select 1 from public.avisos av
                            where av.tipo = 'avisame_disponible' and av.datos->>'avisame_id' = a.id::text
                              and ((av.enviado_en is null and av.descartado_en is null)
                                   or (av.descartado_en is not null
                                       and coalesce(av.ultimo_error, '') not in ('premisa', 'caducado', 'inactivo'))))
           and public._avisame_comprable(a)
         order by a.id
      loop
        if pg_try_advisory_xact_lock(hashtext(r.id::text)) then
          perform public._avisame_encolar(r.id);
          v_tomadas := v_tomadas + 1;          -- 0049 (B7 T0, 2)
          exit when v_tomadas >= 200;          -- 0049 (B7 T0, 2)
        end if;
      end loop;
    exception when others then
      v_error := left('BARRIDO_AVISAME: ' || sqlerrm, 300);
      insert into public.procesos_incidencias (proceso, error, creado_en)
      select 'disparar_avisos', v_error, now()
       where not exists (select 1 from public.procesos_incidencias pi
                          where pi.proceso = 'disparar_avisos' and pi.error = v_error
                            and pi.creado_en > now() - interval '1 hour');
    end;
  end if;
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

notify pgrst, 'reload schema';
commit;
