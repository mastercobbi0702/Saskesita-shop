-- ============================================================================
-- Reversa de 0048_postventa_dinero.sql (plan «antes de encender», B4).
-- Restaura la definición que era vigente ANTES de la 0048 (copia literal, con
-- los permisos que tenía) de las 24 funciones que la 0048 redefine:
-- - ajustar_inventario (0005:328-350): con el recorte a 0 y search_path public.
-- - cancelar_pedido (0034:565-637): cancelar en camino repone en seguida.
-- - De la 0036: _bolsa (1183-1206) y _compensaciones_tope (1214-1252), sin lo
--   recibido de un pago incompleto, sin lo retenido por daño y con la
--   bonificación dentro de la bolsa; _pagos_guarda (1432-1455); _vencer_preventa
--   (5169-5394), _cancelar_renglones_preventa (5602-5824) y
--   cancelar_preventa_renglones (5829-5846); solicitar_devolucion (6788-6857),
--   confirmar_recibido (6862-6899), registrar_devolucion_panel (6904-6972; la
--   de la 0048 devuelve jsonb desde B7-ter T1 y se borra antes de crearla),
--   marcar_devolucion_recibida (7019-7179) y rechazar_devolucion (7184-7220);
--   registrar_compensacion_manual (8051-8114; B4-bis T15, sin el tope de lo
--   recibido sin registrar; B4-bis T18, sin «repuesta»); _mi_pedido_cancelacion
--   (8161-8224; B4-bis T18, sin las reposiciones);
--   _mi_pedido_compensaciones (8128-8158; B4-bis T17, sin credito);
--   _render_aviso_pedido: el cuerpo de
--   _render_aviso (8441-8616), que la 0039 renombró sin tocarlo.
--   B7-ter T1: anunciar_enlaces_pedidos_abiertos (4481-4515),
--   marcar_devolucion_enviada (6979-7014) y marcar_compensacion_transferida
--   (7814-7894), sin el límite de la fecha de la compra ni el conteo exacto.
-- - De la 0037: _pedidos_escritura_directa (53-84; B7-ter T3), sin la guarda del
--   saldo de preventa por liquidar.
-- - De la 0046: _aplicar_eleccion (806-1018; B4-bis T16: el bloque del
--   retraso vuelve a correr también al cambiar de reembolso a saldo a favor).
-- - De la 0047: liberar_reservas_vencidas (278-458) y aprobar_revision
--   (792-987), que la 0048 tomó para T14.
-- Vuelve a crear las dos que la 0048 borró: cancelar_pedido_panel de 4
-- argumentos (0036:2535-2709, texto libre; antes borra la de 5) y
-- registrar_bonificacion (0036:7999-8045), con sus permisos de la 0036.
-- Quita lo que la 0048 creó: registrar_regreso_paquete, paquetes_por_volver,
-- _recibir_devolucion, recibir_devolucion_con_descuento,
-- marcar_existencia_entregada, registrar_bonificacion_pedido,
-- _recibido_de_pago, _recibido_sin_registrar, _compensar_recibido,
-- _pedido_reactivable, reponer_pieza (B4-bis T18), los triggers de comprobantes
-- con sus funciones (_comprobantes_recibido y _comprobantes_recibido_cancelado)
-- y el de pagos con la suya (_pagos_cerrado_recibido, B4-bis T15); la clave de
-- configuración «devoluciones».
-- Lo que tiene datos se queda (las funciones de antes no lo leen):
-- - las columnas nuevas se quitan solo si están vacías (pedidos.
--   existencia_entregada_en, comprobantes.recibido y compensaciones.
--   bonificacion_supuesto con su CHECK y su índice); regreso_pendiente_desde
--   y las del descuento por daño siempre lo están, por la guarda;
-- - compensaciones_causa_check y devoluciones_motivo_rechazo_check vuelven a
--   los de la 0036 solo si ninguna fila usa «bonificacion», «pago_incompleto»
--   o «no_procede»;
-- - el bucket «devoluciones» y su política se quitan solo si no tiene fotos;
-- - lo de la reposición (B4-bis T18: devoluciones.repuesta_en,
--   reposicion_piezas, reposicion_guia, reposicion_paqueteria y
--   chk_devoluciones_reposicion) se quita, y devoluciones_estado_check vuelve
--   al de la 0036, solo si ninguna reclamación quedó «repuesta». Si alguna
--   quedó, se queda todo eso: la reposición no movió dinero y su CHECK impide
--   que las funciones de antes la compensen o la rechacen además (la de un
--   paquete perdido con el pedido sin entregar detiene la reversa, abajo).
-- No corre:
-- - si la 0049 sigue aplicada (la cadena se revierte de la 0050 hacia atrás);
-- - con un paquete por volver: cancelar_pedido de antes ya habría repuesto la
--   pieza y nadie la registraría; primero «Ya volvió» o «No volvió» en el panel;
-- - con dinero registrado con la 0048: una bonificación o un «pago incompleto»
--   que no esté cancelado ni sin efecto, o una devolución con descuento por
--   daño. La bolsa de antes los cuenta distinto (la bonificación dentro de lo
--   devuelto; lo retenido, como si siguiera por devolver). No hay reversa con
--   ese dinero: se arregla hacia adelante;
-- - con lo recibido de un pago incompleto en un pedido sin cancelar
--   (comprobantes.recibido en un pago sin aprobar; B4-bis T15): la bolsa de
--   antes no lo cuenta y, al cancelar, nadie se lo ofrecería;
-- - con un paquete perdido ya repuesto en un pedido sin entregar (B4-bis T18b):
--   cancelar_pedido_panel de antes no conoce REPOSICION_HECHA y ofrecería
--   también el reembolso; primero, ya que llegue la pieza nueva, «Entregado»
--   (B5 T13: en un mixto que espera su preventa, todavía no se puede; se espera
--   a que la preventa salga y se entregue, o a que, cancelada la preventa, lo
--   de existencia quede «Entregado»);
-- - si con las funciones de antes la bolsa de algún pedido queda negativa (lo
--   recibido de un pago incompleto ya se ofreció en una cancelación).
-- Orden: primero se revierte el código (con él, la I9 de
-- supabase/snippets/invariantes_pedido_confiable.sql vuelve a la de antes) y
-- después esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0048
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  v_n int := 0;
begin
  -- La reversa va en orden inverso: la 0049 (B5) se revierte antes.
  if to_regprocedure('public.dar_plazo_nuevo_preventa(uuid,text,text)') is not null then
    raise exception 'La 0049 sigue aplicada (dar_plazo_nuevo_preventa): corre antes reversa-0049.sql';
  end if;

  -- Paquetes por volver (con la columna; si ya se quitó, no hay nada que revisar).
  if exists (select 1 from pg_attribute
              where attrelid = 'public.pedidos'::regclass and attname = 'regreso_pendiente_desde'
                and not attisdropped) then
    execute 'select count(*) from public.pedidos where regreso_pendiente_desde is not null' into v_n;
    if v_n > 0 then
      raise exception 'Hay % paquete(s) por volver (pedidos.regreso_pendiente_desde): regístralos desde el panel («Ya volvió» o «No volvió») antes de la reversa', v_n;
    end if;
  end if;

  -- Dinero registrado con la 0048.
  select count(*) into v_n from public.compensaciones
   where causa in ('bonificacion', 'pago_incompleto') and estado not in ('cancelada', 'sin_efecto');
  if v_n > 0 then
    raise exception 'Hay % compensación(es) de la 0048 (bonificación o pago incompleto) sin cancelar: la bolsa de antes las contaría mal. No hay reversa con dinero de la 0048: se arregla hacia adelante', v_n;
  end if;
  -- B4-bis T15: lo recibido de un pago incompleto de un pedido vivo todavía no se ofrece (se ofrece al
  -- cancelar o al cerrarse el cargo). La bolsa de antes no lo cuenta: nadie se lo devolvería.
  if exists (select 1 from pg_attribute
              where attrelid = 'public.comprobantes'::regclass and attname = 'recibido'
                and not attisdropped) then
    execute 'select count(distinct pe.id)
               from public.comprobantes c
               join public.pagos g on g.id = c.pago_id
               join public.pedidos pe on pe.id = g.pedido_id
              where c.recibido is not null and g.estado <> ''aprobado'' and pe.estado <> ''cancelado'''
       into v_n;
    if v_n > 0 then
      raise exception 'Hay % pedido(s) sin cancelar con lo recibido de un pago incompleto (comprobantes.recibido en un pago sin aprobar): con las funciones de antes nadie se lo devolvería. No hay reversa con dinero de la 0048: se arregla hacia adelante', v_n;
    end if;
  end if;
  -- B4-bis T18b: cancelar_pedido_panel de antes no conoce REPOSICION_HECHA. Con un paquete perdido ya
  -- repuesto y el pedido sin entregar, lo cancelaría por «paquete perdido» y ofrecería también el reembolso
  -- (T&C 7.3: la pieza nueva o el reembolso, no los dos). Entregado o cancelado, ya no se cancela.
  select count(distinct d.pedido_id) into v_n
    from public.devoluciones d join public.pedidos pe on pe.id = d.pedido_id
   where d.tipo = 'paquete_perdido' and d.estado = 'repuesta' and pe.estado not in ('cancelado', 'entregado');
  if v_n > 0 then
    -- B5 T13 (6): en un mixto que espera su preventa (lo de existencia salió aparte), «Entregado» todavía no
    -- se puede marcar: el mensaje dice la salida real para ese caso.
    raise exception 'Hay % paquete(s) perdido(s) ya repuesto(s) en un pedido sin entregar: cancelar_pedido_panel de antes no conoce REPOSICION_HECHA y ofrecería también el reembolso. Si el pedido va en camino, ya que llegue la pieza nueva, márcalo «Entregado» en el panel. Si sigue esperando su preventa (lo de existencia salió aparte), todavía no se puede marcar «Entregado»: la reversa espera a que la preventa salga y se entregue (o, si la preventa se cancela, a que lo de existencia quede «Entregado»)', v_n;
  end if;
  if exists (select 1 from pg_attribute
              where attrelid = 'public.devoluciones'::regclass and attname = 'descuento_dano'
                and not attisdropped) then
    execute 'select count(*) from public.devoluciones where descuento_dano is not null' into v_n;
    if v_n > 0 then
      raise exception 'Hay % devolución(es) con descuento por daño: la bolsa de antes no conoce lo retenido y lo volvería a devolver. No hay reversa con dinero de la 0048: se arregla hacia adelante', v_n;
    end if;
  end if;

  -- La bolsa de cada pedido con la fórmula de antes (_bolsa de la 0036:1183-1206).
  select count(*) into v_n
    from public.pedidos p
    cross join lateral (
      select coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                        where g.pedido_id = p.id and g.estado = 'aprobado'), 0)
           - coalesce((select sum(k.monto_de_pago) from public.compensaciones k
                        where k.pedido_id = p.id
                          and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0) as bp,
             coalesce(p.saldo_aplicado, 0)
           - coalesce((select sum(k.monto_de_saldo) from public.compensaciones k
                        where k.pedido_id = p.id
                          and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0)
           - coalesce((select sum(coalesce(sf.monto_original, sf.monto)) from public.saldos_a_favor sf
                        where sf.pedido_origen_id = p.id and sf.origen = 'otro'
                          and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id)), 0) as bs
    ) b
   where b.bp < 0 or b.bs < 0;
  if v_n > 0 then
    raise exception 'Hay % pedido(s) cuya bolsa quedaría negativa con las funciones de antes (lo recibido de un pago incompleto ya se ofreció). No hay reversa con dinero de la 0048: se arregla hacia adelante', v_n;
  end if;
end $$;

-- >>> ajustar_inventario · copia literal de 0005_admin_cuenta_puntos.sql:328-350
create or replace function public.ajustar_inventario(
  p_variante_id uuid, p_delta int, p_motivo text default 'ajuste', p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_nuevo int; v_admin uuid;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  update inventario set stock_actual = greatest(0, stock_actual + p_delta), actualizado_en = now()
    where variante_id = p_variante_id
    returning stock_actual into v_nuevo;
  if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;

  select id into v_admin from usuarios_admin where auth_user_id = auth.uid() limit 1;
  insert into movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, nota)
    values (p_variante_id, p_delta, p_motivo::motivo_movimiento, v_admin, p_nota);

  return jsonb_build_object('stock_actual', v_nuevo);
end;
$$;
revoke all on function public.ajustar_inventario(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.ajustar_inventario(uuid, int, text, text) to authenticated;

-- >>> cancelar_pedido · copia literal de 0034_endurecimiento_auditoria.sql:565-637
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado    public.estado_pedido;
  v_sostiene  boolean;
  v_cliente   uuid;
  v_saldo_ap  numeric;
  v_cupon     uuid;
  r           record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select estado, cliente_id, saldo_aplicado, cupon_id
    into v_estado, v_cliente, v_saldo_ap, v_cupon
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  v_sostiene := v_estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
    and not exists (select 1 from public.pagos
                     where pedido_id = p_pedido_id
                       and estado in ('aprobado', 'rechazado'));
  if v_sostiene then
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
        where variante_id = r.variante_id;
    end loop;
  end if;

  -- Repone SIEMPRE lo vendido (neto venta_web menos reposiciones previas).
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
        values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id, 'reposicion_cancelacion');
    end if;
  end loop;

  -- 0034: DEVOLVER el crédito que la clienta puso al crear el pedido (idempotente).
  perform public.reponer_credito_pedido(p_pedido_id);

  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now()
   where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cancelar_pedido(uuid, text) from public, anon, authenticated;
grant execute on function public.cancelar_pedido(uuid, text) to service_role;

-- >>> _bolsa · copia literal de 0036_pedido_confiable.sql:1183-1206
create or replace function public._bolsa(p_pedido_id uuid)
returns table (r numeric, s numeric, kp numeric, ks numeric, sr numeric, bp numeric, bs numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select
      coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                 where g.pedido_id = p_pedido_id and g.estado = 'aprobado'), 0) as r,
      coalesce((select pe.saldo_aplicado from public.pedidos pe where pe.id = p_pedido_id), 0) as s,
      coalesce((select sum(k.monto_de_pago) from public.compensaciones k
                 where k.pedido_id = p_pedido_id
                   and k.estado not in ('cancelada','sin_efecto','propuesta')), 0) as kp,
      coalesce((select sum(k.monto_de_saldo) from public.compensaciones k
                 where k.pedido_id = p_pedido_id
                   and k.estado not in ('cancelada','sin_efecto','propuesta')), 0) as ks,
      coalesce((select sum(coalesce(sf.monto_original, sf.monto)) from public.saldos_a_favor sf
                 where sf.pedido_origen_id = p_pedido_id and sf.origen = 'otro'
                   and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id)), 0) as sr
  )
  select v.r, v.s, v.kp, v.ks, v.sr, v.r - v.kp, v.s - v.ks - v.sr from v;
$$;
revoke all on function public._bolsa(uuid) from public, anon, authenticated, service_role;

-- >>> _compensaciones_tope · copia literal de 0036_pedido_confiable.sql:1214-1252
create or replace function public._compensaciones_tope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_viva   boolean := new.estado not in ('cancelada','sin_efecto','propuesta');
  v_r      numeric;
  v_s      numeric;
  v_kp     numeric;
  v_ks     numeric;
  v_transf numeric;
  v_sr     numeric;
begin
  perform 1 from public.pedidos where id = new.pedido_id for update;
  select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_r
    from public.pagos g where g.pedido_id = new.pedido_id and g.estado = 'aprobado';
  select coalesce(pe.saldo_aplicado, 0) into v_s from public.pedidos pe where pe.id = new.pedido_id;
  select coalesce(sum(k.monto_de_pago), 0) + case when v_viva then new.monto_de_pago else 0 end,
         coalesce(sum(k.monto_de_saldo), 0) + case when v_viva then new.monto_de_saldo else 0 end,
         coalesce(sum(k.monto_transferir - k.monto_bonificacion) filter (where k.estado = 'transferido'), 0)
           + case when new.estado = 'transferido'
                  then coalesce(new.monto_transferir, 0) - new.monto_bonificacion else 0 end
    into v_kp, v_ks, v_transf
    from public.compensaciones k
   where k.pedido_id = new.pedido_id and k.id <> new.id
     and k.estado not in ('cancelada','sin_efecto','propuesta');
  select coalesce(sum(coalesce(sf.monto_original, sf.monto)), 0) into v_sr
    from public.saldos_a_favor sf
   where sf.pedido_origen_id = new.pedido_id and sf.origen = 'otro'
     and sf.id is distinct from new.saldo_id
     and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id and k.id <> new.id);
  if v_kp > v_r or v_ks + v_sr > v_s or v_transf > v_kp then
    raise exception 'BOLSA_EXCEDIDA';
  end if;
  return new;
end;
$$;
revoke all on function public._compensaciones_tope() from public, anon, authenticated, service_role;

-- >>> _pagos_guarda · copia literal de 0036_pedido_confiable.sql:1432-1455
create or replace function public._pagos_guarda()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado is distinct from old.estado
     and (old.tipo = 'transferencia_manual' or new.tipo = 'transferencia_manual') then
    if old.estado = 'aprobado' then
      raise exception 'PAGO_APROBADO_INMUTABLE';
    end if;
    if new.estado = 'rechazado' then
      raise exception 'RECHAZO_SOLO_POR_COMPROBANTE';
    end if;
    if old.estado = 'pendiente' and new.estado = 'aprobado' and new.monto <> 0
       and not exists (select 1 from public.comprobantes c
                        where c.pago_id = new.id and c.estado_revision = 'en_revision') then
      raise exception 'PAGO_SIN_COMPROBANTE';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public._pagos_guarda() from public, anon, authenticated, service_role;

-- >>> cancelar_pedido_panel: la de 5 argumentos (0048 §3) se borra antes; si no, una llamada con 4
-- argumentos sería ambigua.
drop function if exists public.cancelar_pedido_panel(uuid, text, text, jsonb, text);

-- >>> cancelar_pedido_panel · copia literal de 0036_pedido_confiable.sql:2535-2709
create or replace function public.cancelar_pedido_panel(
  p_pedido_id uuid,
  p_motivo text,
  p_destino text default 'ofrecer_eleccion',
  p_constancia jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped      record;
  v_b        record;
  v_motivo   text := btrim(coalesce(p_motivo, ''));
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
  r          record;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if char_length(v_motivo) not between 5 and 500
     or p_destino is null
     or p_destino not in ('ofrecer_eleccion', 'reembolso', 'credito', 'fuera_del_sitio') then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.6): los pagos pendientes y luego el pedido.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  select id, estado, metodo_pago into v_ped
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;
  -- Un entregado solo se cancela al recibir la devolución (T20, 3e).
  if v_ped.estado = 'entregado' then raise exception 'PEDIDO_ESTADO_NO_VALIDABLE'; end if;
  if exists (select 1
               from public.comprobantes c
               join public.pagos pg on pg.id = c.pago_id
              where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente'
                and c.estado_revision = 'en_revision') then
    raise exception 'COMPROBANTE_POR_REVISAR';
  end if;

  -- Bp de la caída total (ofertas de retraso sin efecto y sin lo que retuvo L2).
  select * into v_b from public._bolsa_caida(p_pedido_id);
  if v_b.r > 0 and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select public.reembolso_por(p) into v_medio from public.pedidos p where p.id = p_pedido_id;  -- D12

  -- LFPC 92 (A.5, COH-21): reembolso o saldo a favor solo con la elección de la
  -- clienta registrada; sin ella, el único destino es ofrecer_eleccion.
  if v_b.bp > 0 and p_destino <> 'ofrecer_eleccion' then
    begin
      v_fecha := (v_c->>'fecha')::date;
    exception when others then
      v_fecha := null;
    end;
    v_eleccion := coalesce(v_c->>'medio', '') in ('whatsapp', 'correo')
      and v_fecha is not null and v_fecha <= v_hoy
      and v_c->'telefono_coincide' = 'true'::jsonb
      and char_length(v_nota) between 5 and 500;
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
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
  end if;

  perform public._caida_total(p_pedido_id, 'panel', v_motivo);

  if v_b.bp > 0 then
    -- Total (§9.6): monto_de_pago = Bp; el saldo aplicado ya lo devolvió la caída.
    v_comp := public._crear_compensacion(
      p_pedido_id, 'cancelacion_con_pago',
      case when v_ped.metodo_pago = 'contra_entrega'
           then array['reembolso', 'credito', 'efectivo']
           else array['reembolso', 'credito'] end,
      v_b.bp, 0, null, null, 'esperando_eleccion', v_motivo);

    if p_destino = 'ofrecer_eleccion' then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');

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
          jsonb_build_object('compensacion_id', v_comp),
          'credito_emitido:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
          now() + interval '7 days');
      else
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
          jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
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
        jsonb_build_object('compensacion_id', v_comp),
        'reembolso_registrado:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
        now() + interval '7 days');

    else -- fuera_del_sitio: la dueña ya le devolvió por fuera.
      update public.compensaciones
         set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             transferido_en = now(), transferido_por = auth.uid(),
             referencia = v_ref, nota = v_motivo || ' · ' || v_nota
       where id = v_comp;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', v_comp,
                            'destino', case when v_b.bp > 0 then p_destino end);
end;
$$;
revoke all on function public.cancelar_pedido_panel(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb) to authenticated;

-- >>> anunciar_enlaces_pedidos_abiertos · copia literal de 0036_pedido_confiable.sql:4481-4515 (B7-ter T1)
create or replace function public.anunciar_enlaces_pedidos_abiertos(p_desde timestamptz)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r   record;
  v_n int := 0;
begin
  perform public._solo_servidor();
  -- Apagada, el aviso nacería descartado y su clave bloquearía el anuncio real.
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'PEDIDO_CONFIABLE_INACTIVO';
  end if;
  for r in
    select pe.id, 'seg:' || pe.id || ':enlace_pedido:' || floor(extract(epoch from p_desde))::bigint as clave
      from public.pedidos pe
     where pe.creado_en >= p_desde
       and pe.eliminado_en is null
       and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado',
                         'en_preparacion', 'enviado', 'en_reparto')
     order by pe.creado_en
  loop
    -- _encolar_aviso devuelve el id existente si la clave ya estaba: se cuenta antes.
    continue when exists (select 1 from public.avisos av where av.clave_idem = r.clave);
    perform public._encolar_aviso(r.id, 'enlace_pedido', 'clienta', '{}'::jsonb, r.clave,
                                  now() + interval '24 hours');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.anunciar_enlaces_pedidos_abiertos(timestamptz) from public, anon, authenticated;
grant execute on function public.anunciar_enlaces_pedidos_abiertos(timestamptz) to service_role;

-- >>> _vencer_preventa · copia literal de 0036_pedido_confiable.sql:5169-5394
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

-- >>> _cancelar_renglones_preventa · copia literal de 0036_pedido_confiable.sql:5602-5824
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
    perform public._caida_total(p_pedido_id, p_causa, p_motivo);
    return jsonb_build_object('ok', true, 'total', true, 'compensacion_id', null, 'convertidas', 0);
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
    perform public._caida_total(p_pedido_id, p_causa, p_motivo);
    -- Bolsa de la caída total (3b, mapa §3.2): sin lo que retuvo L2. Después de _caida_total
    -- es idempotente (las ofertas de retraso ya quedaron sin efecto) y Bp no cambia.
    select * into b from public._bolsa_caida(p_pedido_id);
    if b.bp > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                  b.bp, 0, null, v_u, 'esperando_eleccion', p_motivo);
    end if;
  else
    if v_u is not null then
      select * into b from public._bolsa(p_pedido_id);
      v_dp := least(v_v, b.bp);
      v_ds := least(v_v - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_u, 'esperando_eleccion', p_motivo);
      end if;
    end if;

    if not exists (select 1 from public.pedido_items i
                    where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null) then
      -- T12: solo queda lo de existencia, que ya está pagado.
      update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema'
       where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null;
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
        -- Ya estaba lista: el saldo baja; si queda en 0, se liquida sola.
        update public.pagos set monto = v_saldo where id = v_pago;
        if v_saldo = 0 then
          perform public._aprobar_saldo_preventa(v_pago);
        end if;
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
revoke all on function public._cancelar_renglones_preventa(uuid, uuid[], text, text) from public, anon, authenticated, service_role;

-- >>> cancelar_preventa_renglones · copia literal de 0036_pedido_confiable.sql:5829-5846
create or replace function public.cancelar_preventa_renglones(
  p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_causa is null or p_causa not in ('proveedor', 'retraso')
     or char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  return public._cancelar_renglones_preventa(p_pedido_id, p_item_ids, p_causa, btrim(p_motivo));
end;
$$;
revoke all on function public.cancelar_preventa_renglones(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.cancelar_preventa_renglones(uuid, uuid[], text, text) to authenticated;

-- >>> solicitar_devolucion · copia literal de 0036_pedido_confiable.sql:6788-6857
create or replace function public.solicitar_devolucion(
  p_numero text, p_token text, p_auth_uid uuid, p_codigo text, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc     record;
  v         public.pedidos;
  v_dev     uuid;
  v_avisado timestamptz;
begin
  perform public._solo_servidor();
  p_item_ids := nullif(p_item_ids, '{}');
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  if v.estado not in ('enviado', 'en_reparto', 'entregado') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;

  select id into v_dev
    from public.devoluciones
   where pedido_id = v.id and tipo = 'revocacion' and estado in ('solicitada', 'recibida')
   order by solicitada_en desc
   limit 1;
  if found then
    return jsonb_build_object('ok', true, 'ya_solicitada', true, 'devolucion_id', v_dev);
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  if v_acc.por_sesion and p_codigo is null then
    v_avisado := now();
  else
    v_avisado := public._canjear_codigo_pedido(v.id, 'cancelar_compra', p_codigo, null);
    if v_avisado is null then
      return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
    end if;
  end if;

  -- Sin entregado_en la ventana sigue abierta (COH-08).
  if v.entregado_en is not null and v_avisado > public._devolver_hasta(v.entregado_en) then
    return jsonb_build_object('ok', false, 'error', 'FUERA_DE_PLAZO');
  end if;

  v_dev := gen_random_uuid();
  insert into public.devoluciones (id, pedido_id, tipo, pedido_item_ids, solicitada_en, avisado_en, origen_aviso)
  values (v_dev, v.id, 'revocacion', p_item_ids, now(), v_avisado, 'mi_pedido');

  perform public._encolar_aviso(v.id, 'devolucion_solicitada', 'clienta',
    jsonb_build_object('devolucion_id', v_dev), 'devolucion_solicitada:' || v_dev, now() + interval '7 days');
  -- Clave por devolución: con 'cancel:<pedido>' a secas callaban la 2.ª devolución y la cancelación total.
  perform public._encolar_aviso(v.id, 'tienda_cancelacion_clienta', 'tienda',
    jsonb_build_object('devolucion_id', v_dev), 'cancel:' || v.id || ':' || v_dev, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'devolucion_id', v_dev,
    'enviar_antes_de', public._mas_dias_habiles(v_avisado,
                         coalesce(public._plazo('devolucion_envio_dias_habiles'), 10)::int));
end;
$$;
revoke all on function public.solicitar_devolucion(text, text, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.solicitar_devolucion(text, text, uuid, text, uuid[]) to service_role;

-- >>> confirmar_recibido · copia literal de 0036_pedido_confiable.sql:6862-6899
create or replace function public.confirmar_recibido(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc record;
  v     public.pedidos;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  if v.estado = 'entregado' then
    if v.entregado_en is null then
      update public.pedidos set entregado_en = now() where id = v.id returning * into v;
    end if;
    return jsonb_build_object('ok', true, 'ya_entregado', true, 'entregado_en', v.entregado_en,
                              'devolver_hasta', public._devolver_hasta(v.entregado_en));
  end if;
  if v.estado not in ('enviado', 'en_reparto') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;
  if exists (select 1 from public.pagos
              where pedido_id = v.id and estado = 'pendiente' and monto > 0 and cerrado_en is null) then
    return jsonb_build_object('ok', false, 'error', 'ESTADO_NO_COBRABLE');
  end if;

  perform set_config('saskesita.aviso_especifico', 'on', true);
  update public.pedidos set estado = 'entregado' where id = v.id returning * into v;
  return jsonb_build_object('ok', true, 'entregado_en', v.entregado_en,
                            'devolver_hasta', public._devolver_hasta(v.entregado_en));
end;
$$;
revoke all on function public.confirmar_recibido(text, text, uuid) from public, anon, authenticated;
grant execute on function public.confirmar_recibido(text, text, uuid) to service_role;

-- >>> registrar_devolucion_panel: la de la 0048 devuelve jsonb (B7-ter T1, D-b) y create or replace no
--     cambia lo que devuelve una función: se borra antes. Si ya devuelve uuid (otra corrida), se queda.
do $$
begin
  if exists (select 1 from pg_proc
              where oid = to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')
                and prorettype = 'jsonb'::regtype) then
    drop function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text);
  end if;
end $$;

-- >>> registrar_devolucion_panel · copia literal de 0036_pedido_confiable.sql:6904-6972
create or replace function public.registrar_devolucion_panel(
  p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v     public.pedidos;
  v_dev uuid;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_tipo is null or p_tipo not in ('revocacion', 'defecto', 'faltante', 'distinto', 'paquete_perdido')
     or p_origen is null or p_origen not in ('correo', 'whatsapp') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if p_avisado_en is null or p_avisado_en > now() then
    raise exception 'AVISO_FUTURO';
  end if;
  p_item_ids := nullif(p_item_ids, '{}');

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  if v.estado not in ('enviado', 'en_reparto', 'entregado') then
    raise exception 'PEDIDO_CERRADO';
  end if;

  select id into v_dev
    from public.devoluciones
   where pedido_id = v.id and estado <> 'rechazada'
     and ((tipo = p_tipo and avisado_en = p_avisado_en)
          or (p_tipo = 'revocacion' and tipo = 'revocacion' and estado in ('solicitada', 'recibida')))
   order by solicitada_en desc
   limit 1;
  if found then
    return v_dev;
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  if p_tipo = 'revocacion' and v.entregado_en is not null
     and p_avisado_en > public._devolver_hasta(v.entregado_en) then
    raise exception 'FUERA_DE_PLAZO';
  end if;

  v_dev := gen_random_uuid();
  insert into public.devoluciones (id, pedido_id, tipo, pedido_item_ids, solicitada_en, avisado_en,
                                   origen_aviso, responder_antes_de, nota, evidencias, creado_por)
  values (v_dev, v.id, p_tipo, p_item_ids, p_avisado_en, p_avisado_en, p_origen,
          case when p_tipo <> 'revocacion' then p_avisado_en + interval '15 days' end,
          case when p_tipo = 'revocacion' then nullif(btrim(coalesce(p_nota, '')), '') end,
          case when p_tipo <> 'revocacion' then nullif(btrim(coalesce(p_nota, '')), '') end,
          auth.uid());

  if p_tipo = 'revocacion' then
    perform public._encolar_aviso(v.id, 'devolucion_solicitada', 'clienta',
      jsonb_build_object('devolucion_id', v_dev), 'devolucion_solicitada:' || v_dev, now() + interval '7 days');
  end if;
  return v_dev;
end;
$$;
revoke all on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text) from public, anon, authenticated;
grant execute on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text) to authenticated;

-- >>> marcar_devolucion_enviada · copia literal de 0036_pedido_confiable.sql:6979-7014 (B7-ter T1)
create or replace function public.marcar_devolucion_enviada(p_devolucion_id uuid, p_guia text, p_enviado_en timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  d     public.devoluciones;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_enviado_en is not null and p_enviado_en > now() then
    return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
  end if;
  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;
  perform public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;
  if d.estado <> 'solicitada' then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  update public.devoluciones
     set enviado_en = coalesce(p_enviado_en, now()),
         guia_regreso = nullif(btrim(coalesce(p_guia, '')), ''),
         medio_regreso = 'paqueteria'
   where id = d.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.marcar_devolucion_enviada(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.marcar_devolucion_enviada(uuid, text, timestamptz) to authenticated;

-- >>> marcar_devolucion_recibida · copia literal de 0036_pedido_confiable.sql:7019-7179
create or replace function public.marcar_devolucion_recibida(
  p_devolucion_id uuid, p_nota text, p_punto_entrega text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid    uuid;
  v        public.pedidos;
  d        public.devoluciones;
  v_items  uuid[];
  v_full   boolean;
  v_espera boolean;
  v_valor  numeric;
  v_dp     numeric;
  v_ds     numeric;
  v_extra  numeric := 0;
  v_comp   uuid;
  b        record;
  r        record;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_punto_entrega is not null and p_punto_entrega not in (
       'Walmart Las Palmas Diamante (Colosio)', 'Zócalo de Acapulco', 'Galerías Acapulco', 'Galerías Diana') then
    return jsonb_build_object('ok', false, 'error', 'PUNTO_INVALIDO');
  end if;
  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  v := public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;
  -- 'recibida' también en revocación: una pieza con Bp + Bs = 0 no genera compensación.
  if d.estado in ('compensada', 'recibida') then
    return jsonb_build_object('ok', true, 'ya_recibida', true, 'estado', d.estado,
                              'compensacion_id', d.compensacion_id);
  end if;
  -- H5 (n.º 3, T21): la reversa de la pena regresa el pedido a esperar la preventa
  -- (preventa_anticipo y, con el comprobante a tiempo, por_validar; después pagado o
  -- en_preparacion) con lo de existencia ya enviado. Una devolución abierta de esas piezas
  -- se recibe igual (A.3 sin excepción); la preventa, que no ha salido, queda fuera.
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if d.estado <> 'solicitada'
     or (d.tipo = 'revocacion'
         and not (v.estado in ('enviado', 'en_reparto', 'entregado') or v_espera)) then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  -- COH-09: si no avisó de la guía, cuenta el día en que la entregó.
  update public.devoluciones
     set estado = 'recibida',
         recibida_en = now(),
         enviado_en = coalesce(enviado_en, now()),
         medio_regreso = case when p_punto_entrega is not null then 'en_persona'
                              else coalesce(medio_regreso, 'paqueteria') end,
         punto_entrega = coalesce(p_punto_entrega, punto_entrega),
         nota = concat_ws(' · ', nota, nullif(btrim(coalesce(p_nota, '')), ''))
   where id = d.id;

  if d.tipo <> 'revocacion' then
    return jsonb_build_object('ok', true, 'estado', 'recibida', 'compensacion_id', null, 'total', false);
  end if;

  select coalesce(array_agg(i.id order by i.id), '{}') into v_items
    from public.pedido_items i
   where i.pedido_id = v.id and i.cancelado_en is null
     and (d.pedido_item_ids is null or i.id = any (d.pedido_item_ids))
     and (not v_espera or not i.es_preventa);
  -- Nada que reingresar (los renglones ya se habían cancelado): queda recibida, sin T20.
  if cardinality(v_items) = 0 then
    return jsonb_build_object('ok', true, 'estado', 'recibida', 'compensacion_id', null, 'total', false);
  end if;
  v_full := not v_espera
            and not exists (select 1 from public.pedido_items i
                             where i.pedido_id = v.id and i.cancelado_en is null
                               and not (i.id = any (v_items)));

  -- Reingreso de lo que volvió, en el libro del pedido con la nota de las cancelaciones:
  -- así una cancelación posterior (T21: la reversa de la pena deja el pedido vivo) netea
  -- esta pieza y no la repone dos veces (mismo criterio que el ajuste de §D al vencer).
  for r in select variante_id, sum(cantidad)::int as c
             from public.pedido_items
            where id = any (v_items) and variante_id is not null
            group by variante_id
            order by variante_id
  loop
    perform 1 from public.inventario where variante_id = r.variante_id for update;
    update public.inventario
       set stock_actual = stock_actual + r.c, actualizado_en = now()
     where variante_id = r.variante_id;
    insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, usuario_admin_id, nota)
    values (r.variante_id, r.c, 'ajuste', v.id,
            (select ua.id from public.usuarios_admin ua where ua.auth_user_id = auth.uid() limit 1),
            'reposicion_cancelacion');
  end loop;

  if v_full then
    -- Cancelación total (3b, mapa §3.2): sin lo que retuvo L2; se mide antes de cancelar.
    select * into b from public._bolsa_caida(v.id);
    -- L1 del maestro: el 100 % de lo pagado, envío de ida incluido (salvo la bandera del abogado).
    v_dp := greatest(b.bp, 0);
    -- A.1.1 (L1): el envío extra que sí se prestó no se devuelve (mismo criterio que _cancelacion_clienta).
    if v.existencia_enviada_en is not null then
      select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_extra
        from public.pagos g
       where g.pedido_id = v.id and g.concepto = 'envio_extra' and g.estado = 'aprobado';
      v_dp := greatest(v_dp - v_extra, 0);
    end if;
    if coalesce((public._config('banderas_legales') ->> 'revocacion_descuenta_envio')::boolean, false) then
      -- Solo el envío que sigue dentro de Bp: el original ya compensado (envio_no_prestado) no se descuenta dos veces.
      v_dp := greatest(v_dp - greatest(v.envio_costo - coalesce(
                (select sum(k.monto_de_pago) from public.compensaciones k
                  where k.pedido_id = v.id and k.causa = 'envio_no_prestado' and k.pago_id is null
                    and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0), 0), 0);
    end if;
    v_ds := greatest(b.bs, 0);
    perform set_config('saskesita.aviso_especifico', 'on', true);
    -- T20. También desde enviado/en_reparto: la pieza volvió aunque nadie marcó la entrega.
    update public.pedidos
       set estado = 'cancelado',
           cancelado_origen = 'clienta',
           cancelado_en = now(),
           cancelado_por = auth.uid(),
           credito_devuelto = true,
           motivo_cancelacion = 'Devolución recibida: la clienta canceló su compra'
     where id = v.id;
  else
    -- COH-06: parcial = solo esas piezas, sin envío, con el descuento del pedido prorrateado.
    select round(sum(i.precio_unitario * i.cantidad)
                 * coalesce(1 - coalesce(v.descuento, 0) / nullif(v.subtotal, 0), 1), 2)
      into v_valor
      from public.pedido_items i
     where i.id = any (v_items);
    select * into b from public._bolsa(v.id);
    v_dp := least(v_valor, greatest(b.bp, 0));
    v_ds := least(v_valor - v_dp, greatest(b.bs, 0));
    update public.pedido_items
       set cancelado_en = now(), cancelacion_causa = 'revocacion'
     where id = any (v_items);
  end if;

  if v_dp + v_ds > 0 then
    v_comp := public._crear_compensacion(v.id, 'revocacion', public._opciones_devolucion(v.id), v_dp, v_ds,
                                         null, case when v_full then null else v_items end);
    update public.compensaciones set devolucion_id = d.id where id = v_comp;
    update public.devoluciones set estado = 'compensada', compensacion_id = v_comp where id = d.id;
  end if;

  perform public._encolar_aviso(v.id, 'devolucion_recibida', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('devolucion_id', d.id, 'compensacion_id', v_comp)),
    'devolucion_recibida:' || d.id, now() + interval '7 days');

  return jsonb_build_object('ok', true, 'estado', case when v_comp is null then 'recibida' else 'compensada' end,
                            'compensacion_id', v_comp, 'total', v_full);
end;
$$;
revoke all on function public.marcar_devolucion_recibida(uuid, text, text) from public, anon, authenticated;
grant execute on function public.marcar_devolucion_recibida(uuid, text, text) to authenticated;

-- >>> rechazar_devolucion · copia literal de 0036_pedido_confiable.sql:7184-7220
create or replace function public.rechazar_devolucion(p_devolucion_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  d     public.devoluciones;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_motivo is null or p_motivo not in ('pieza_usada', 'incompleta', 'sin_empaque') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;
  perform public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;
  if d.estado = 'rechazada' then
    return jsonb_build_object('ok', true, 'ya_rechazada', true);
  end if;
  if d.estado not in ('solicitada', 'recibida') then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  update public.devoluciones
     set estado = 'rechazada',
         motivo_rechazo = p_motivo,
         nota = concat_ws(' · ', nota, nullif(btrim(coalesce(p_nota, '')), ''))
   where id = d.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.rechazar_devolucion(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rechazar_devolucion(uuid, text, text) to authenticated;

-- >>> marcar_compensacion_transferida · copia literal de 0036_pedido_confiable.sql:7814-7894 (B7-ter T1)
create or replace function public.marcar_compensacion_transferida(
  p_id uuid, p_referencia text, p_ruta text, p_medio text default 'transferencia',
  p_entregado_en timestamptz default null, p_punto_entrega text default null, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid   uuid;
  c       public.compensaciones;
  v_medio text := coalesce(p_medio, 'transferencia');
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'transferido' then
    return jsonb_build_object('ok', true, 'ya_transferida', true);
  end if;
  -- D12: el panel propone el medio guardado; entre transferencia y Mercado Pago puede cambiarlo
  -- (p. ej., si Mercado Pago ya no deja devolver), pero el efectivo solo se marca como efectivo.
  if c.estado <> 'por_transferir'
     or v_medio not in ('transferencia', 'efectivo', 'mercadopago')
     or (v_medio = 'efectivo') <> (coalesce(c.medio_devolucion, 'transferencia') = 'efectivo') then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;
  if c.disponible_desde is not null and now() < c.disponible_desde then
    return jsonb_build_object('ok', false, 'error', 'DISPONIBLE_DESDE_FUTURO');
  end if;

  if v_medio in ('transferencia', 'mercadopago') then  -- en Mercado Pago, la referencia es el folio del pago
    if char_length(btrim(coalesce(p_referencia, ''))) < 4 then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
    end if;
    if p_ruta is not null and (
         p_ruta !~ ('^' || c.id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|pdf)$')
         or not exists (select 1 from storage.objects o where o.bucket_id = 'reembolsos' and o.name = p_ruta)) then
      return jsonb_build_object('ok', false, 'error', 'RUTA_INVALIDA');
    end if;
  else
    if p_entregado_en is null or p_entregado_en > now() then
      return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
    end if;
    if p_punto_entrega is null or p_punto_entrega not in (
         'Walmart Las Palmas Diamante (Colosio)', 'Zócalo de Acapulco', 'Galerías Acapulco', 'Galerías Diana') then
      return jsonb_build_object('ok', false, 'error', 'PUNTO_INVALIDO');
    end if;
    if char_length(btrim(coalesce(p_nota, ''))) < 5 then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
    end if;
  end if;

  update public.compensaciones
     set estado = 'transferido',
         medio_devolucion = v_medio,
         transferido_en = case when v_medio = 'efectivo' then p_entregado_en else now() end,
         transferido_por = auth.uid(),
         referencia = nullif(btrim(coalesce(p_referencia, '')), ''),
         ruta_comprobante_transferencia = p_ruta,
         entregado_efectivo_en = case when v_medio = 'efectivo' then p_entregado_en end,
         punto_entrega = case when v_medio = 'efectivo' then p_punto_entrega end,
         nota = concat_ws(' · ', nota, nullif(btrim(coalesce(p_nota, '')), '')),
         actualizado_en = now()
   where id = c.id and estado = 'por_transferir';
  perform public._encolar_aviso(c.pedido_id, 'reembolso_transferido', 'clienta',
    jsonb_build_object('compensacion_id', c.id),
    'reembolso_transferido:' || c.id || ':' || floor(extract(epoch from now()))::bigint, now() + interval '7 days');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.marcar_compensacion_transferida(uuid, text, text, text, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.marcar_compensacion_transferida(uuid, text, text, text, timestamptz, text, text)
  to authenticated;

-- >>> _pedidos_escritura_directa · copia literal de 0037_pedido_confiable_cierre.sql:53-84 (B7-ter T3)
create or replace function public._pedidos_escritura_directa()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paso   text;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (to_jsonb(new) - array['estado','paqueteria','guia_tracking'])
     is distinct from (to_jsonb(old) - array['estado','paqueteria','guia_tracking']) then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  if new.estado is distinct from old.estado then
    v_paso := old.estado::text || '>' || new.estado::text;
    if v_paso = any (array['pagado>en_preparacion', 'pagado>enviado', 'en_preparacion>enviado',
                           'enviado>en_reparto', 'enviado>entregado', 'en_reparto>entregado']) then
      return new;
    end if;
    if new.metodo_pago = 'contra_entrega'
       and v_paso = any (array['pagado>entregado', 'en_preparacion>entregado']) then
      return new;
    end if;
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_escritura_directa() from public, anon, authenticated, service_role;

-- >>> registrar_bonificacion · copia literal de 0036_pedido_confiable.sql:7999-8045
create or replace function public.registrar_bonificacion(p_compensacion_id uuid, p_monto numeric, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid   uuid;
  c       public.compensaciones;
  v_monto numeric := round(p_monto, 2);
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if v_monto is null or v_monto <= 0 then
    return jsonb_build_object('ok', false, 'error', 'MONTO_INSUFICIENTE');
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_compensacion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_compensacion_id for update;
  if c.estado not in ('esperando_eleccion', 'por_transferir', 'transferido', 'credito_pendiente_cuenta') then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  update public.compensaciones
     set monto_bonificacion = monto_bonificacion + v_monto,
         monto_transferir = case when estado in ('por_transferir', 'transferido')
                                 then monto_transferir + v_monto else monto_transferir end,
         monto_credito = case when estado = 'credito_pendiente_cuenta' and monto_credito is not null
                              then monto_credito + v_monto else monto_credito end,
         nota = concat_ws(' · ', nota,
                  case when estado = 'transferido'
                       then format('Bonificación de $%s transferida aparte: %s', v_monto, btrim(p_nota))
                       else format('Bonificación de $%s: %s', v_monto, btrim(p_nota)) end),
         actualizado_en = now()
   where id = c.id;
  return jsonb_build_object('ok', true,
    'monto_bonificacion', (select monto_bonificacion from public.compensaciones where id = c.id));
end;
$$;
revoke all on function public.registrar_bonificacion(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.registrar_bonificacion(uuid, numeric, text) to authenticated;

-- >>> registrar_compensacion_manual · copia literal de 0036_pedido_confiable.sql:8051-8114
create or replace function public.registrar_compensacion_manual(
  p_pedido_id uuid, p_causa text, p_monto_de_pago numeric, p_opciones text[], p_nota text,
  p_reclamado_en timestamptz default null, p_devolucion_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v       public.pedidos;
  d       public.devoluciones;
  b       record;
  v_monto numeric := round(p_monto_de_pago, 2);
  v_comp  uuid;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_causa is null or p_causa not in ('defecto', 'paqueteria', 'cancelacion_con_pago') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_monto is null or v_monto <= 0 then
    raise exception 'MONTO_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'CONSTANCIA_REQUERIDA';
  end if;
  if p_causa in ('defecto', 'paqueteria') and (p_reclamado_en is null or p_reclamado_en > now()) then
    raise exception 'AVISO_FUTURO';
  end if;

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  if p_opciones is null or cardinality(p_opciones) = 0
     or not (p_opciones <@ public._opciones_devolucion(v.id)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  if p_devolucion_id is not null then
    select * into d from public.devoluciones where id = p_devolucion_id and pedido_id = v.id for update;
    if not found or d.tipo = 'revocacion' or d.estado in ('compensada', 'rechazada') then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
  end if;

  select * into b from public._bolsa(v.id);
  if v_monto > b.bp then
    raise exception 'BOLSA_EXCEDIDA';
  end if;

  v_comp := public._crear_compensacion(v.id, p_causa, p_opciones, v_monto, 0, null, null,
                                       'esperando_eleccion', btrim(p_nota));
  update public.compensaciones
     set reclamado_en = p_reclamado_en, devolucion_id = p_devolucion_id, creado_por = auth.uid()
   where id = v_comp;
  if p_devolucion_id is not null then
    update public.devoluciones set estado = 'compensada', compensacion_id = v_comp where id = p_devolucion_id;
  end if;
  perform public._encolar_aviso(v.id, 'compensacion_ofrecida', 'clienta',
    jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
  return v_comp;
end;
$$;
revoke all on function public.registrar_compensacion_manual(uuid, text, numeric, text[], text, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.registrar_compensacion_manual(uuid, text, numeric, text[], text, timestamptz, uuid)
  to authenticated;

-- >>> _mi_pedido_cancelacion · copia literal de 0036_pedido_confiable.sql:8161-8224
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
begin
  select * into v from public.pedidos where id = p_pedido_id;
  select * into d
    from public.devoluciones
   where pedido_id = p_pedido_id and tipo = 'revocacion'
   order by solicitada_en desc
   limit 1;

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
    'devolucion', case when d.id is not null then jsonb_build_object(
      'id', d.id,
      'estado', d.estado,
      'devolver_hasta', public._devolver_hasta(v.entregado_en),
      'enviar_antes_de', case when d.estado = 'solicitada' and d.enviado_en is null
                              then public._mas_dias_habiles(d.avisado_en,
                                     coalesce(public._plazo('devolucion_envio_dias_habiles'), 10)::int)
                         end)
    end);
end;
$$;
revoke all on function public._mi_pedido_cancelacion(uuid) from public, anon, authenticated, service_role;

-- >>> _mi_pedido_compensaciones · copia literal de 0036_pedido_confiable.sql:8128-8158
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
           'reembolso_por', (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id))
           order by c.creado_en, c.id), '[]'::jsonb)
    from public.compensaciones c
   where c.pedido_id = p_pedido_id
     and c.estado not in ('propuesta', 'cancelada', 'sin_efecto');
$$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;

-- >>> _render_aviso_pedido · cuerpo literal de _render_aviso, 0036_pedido_confiable.sql:8441-8616
-- (la 0039 la renombró a _render_aviso_pedido; solo cambia el nombre)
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
  if p_aviso.tipo = 'cancelaste_tu_compra' then
    v_comp_ids := coalesce(v_comp_ids, '{}') || coalesce((
      select array_agg(c.id) from public.compensaciones c
       where c.pedido_id = p_aviso.pedido_id and c.causa = 'envio_no_prestado'
         and c.creado_en = p_aviso.creado_en), '{}'::uuid[]);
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
               and exists (select 1 from public.pedido_items i where i.pedido_id = v_pe.id and not i.es_preventa))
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
         'saldo_expira_en', (select s.expira_en from public.saldos_a_favor s where s.id = c.saldo_id))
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
    'tiempos_entrega', public._config('tiempos_entrega'));
end;
$$;
revoke all on function public._render_aviso_pedido(public.avisos) from public, anon, authenticated, service_role;

-- >>> _aplicar_eleccion · copia literal de 0046_checkout_precios_saldo.sql:806-1018 (B4-bis T16)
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
  if c.causa = 'retraso' and p_opcion <> 'esperar' then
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

-- >>> liberar_reservas_vencidas · copia literal de 0047_pagos_comprobantes.sql:278-458
create or replace function public.liberar_reservas_vencidas()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido  record;
  r_item    record;
  v_cont    int := 0;
  v_pend    int;
  v_bloq    int;
  v_horas_t int := public._plazo('transferencia_horas')::int;
  v_horas_m int := public._plazo('mercadopago_horas')::int;
  -- 0047: espera después de vencer el plazo cuando la clienta ya no puede subir
  -- (D2), y lo que el aviso cuenta del pago inicial.
  v_espera   int := coalesce(public._plazo('sin_intentos_espera_horas'), 72)::int;
  v_pago_ini uuid;
  v_rech     int;
  v_sin      boolean;
  v_subio    boolean;
begin
  for r_pedido in
    select p.id, p.metodo_pago
      from public.pedidos p
     where p.estado in ('pendiente_pago', 'por_validar')
       -- 0034: nunca un pedido con un pago ya aprobado.
       and not exists (select 1 from public.pagos pg
                        where pg.pedido_id = p.id and pg.estado = 'aprobado')
       -- 0035/0036: nunca con una ronda abierta (I6).
       and not exists (select 1
                         from public.comprobantes c
                         join public.pagos pg on pg.id = c.pago_id
                        where pg.pedido_id = p.id and pg.estado = 'pendiente'
                          and pg.tipo = 'transferencia_manual'
                          and c.estado_revision = 'en_revision')
       and (
             -- (A) transferencia: pago inicial pendiente, con monto y sin cerrar, vencido…
             (p.metodo_pago = 'transferencia_manual'
              and (exists (select 1 from public.pagos pg
                            where pg.pedido_id = p.id and pg.estado = 'pendiente'
                              and pg.tipo = 'transferencia_manual'
                              and coalesce(pg.concepto, 'completo') in ('completo', 'anticipo')
                              and pg.monto > 0 and pg.cerrado_en is null
                              -- 0047: con la marca «Me escribió a tiempo» nunca vence solo (D3)…
                              and pg.clienta_escribio_en is null
                              -- 0047: …y sin intentos espera 72 h más tras el plazo (D2).
                              and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_t))
                                    + case when public._pago_sin_subida(pg.id)
                                           then make_interval(hours => v_espera)
                                           else interval '0' end < now())
                   -- …o legado: sin pago pendiente (rechazo de antes de la 0036).
                   or (not exists (select 1 from public.pagos pg
                                    where pg.pedido_id = p.id and pg.estado = 'pendiente')
                       and p.creado_en < now() - make_interval(hours => v_horas_t))))
             -- (B) Mercado Pago sin pagar (mapa §2.3: también con preventa).
          or (p.metodo_pago = 'mercadopago' and p.estado = 'pendiente_pago'
              and exists (select 1 from public.pagos pg
                           where pg.pedido_id = p.id and pg.estado = 'pendiente'
                             and pg.tipo = 'mercadopago'
                             and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_m)) < now()))
             -- (C) contra entrega: 72 h corridas (A.1.2).
          or (p.metodo_pago = 'contra_entrega' and p.estado = 'pendiente_pago'
              and exists (select 1 from public.pagos pg
                           where pg.pedido_id = p.id and pg.estado = 'pendiente'
                             and pg.tipo = 'contra_entrega'
                             and coalesce(pg.vence_en, public._vence_contra_entrega(p.creado_en)) < now()))
           )
     order by p.creado_en
     for update of p skip locked
  loop
    begin
      -- A.6: también se bloquea el pago pendiente. Si una subida lo tiene (el
      -- INSERT en comprobantes toma FOR KEY SHARE), el pedido queda para la
      -- siguiente corrida.
      select count(*) into v_pend
        from public.pagos where pedido_id = r_pedido.id and estado = 'pendiente';
      select count(*) into v_bloq
        from (select 1 from public.pagos
               where pedido_id = r_pedido.id and estado = 'pendiente'
               order by id
               for update skip locked) x;
      if v_bloq < v_pend then continue; end if;

      -- Con el pedido y sus pagos bloqueados se vuelve a mirar: pudo llegar un
      -- comprobante, una aprobación, una extensión o la marca después de la búsqueda.
      if exists (select 1 from public.pagos
                  where pedido_id = r_pedido.id and estado = 'aprobado')
         or exists (select 1
                      from public.comprobantes c
                      join public.pagos pg on pg.id = c.pago_id
                     where pg.pedido_id = r_pedido.id and pg.estado = 'pendiente'
                       and pg.tipo = 'transferencia_manual'
                       and c.estado_revision = 'en_revision')
         -- 0047: plazo vivo, la marca, o sin intentos y aún dentro de la espera (D2, D3).
         or exists (select 1 from public.pagos g
                     where g.pedido_id = r_pedido.id and g.estado = 'pendiente'
                       and (g.vence_en >= now() or g.clienta_escribio_en is not null
                            or (g.tipo = 'transferencia_manual' and g.vence_en is not null
                                and public._pago_sin_subida(g.id)
                                and g.vence_en + make_interval(hours => v_espera) >= now()))) then
        continue;
      end if;

      -- 0047: (A/H2) lo que cuenta el aviso, del pago inicial de transferencia
      -- (contado o anticipo, el más reciente): sus rondas rechazadas que gastan
      -- intento (no «monto incompleto»), si se quedó sin intentos y si subió
      -- algún comprobante, de cualquier estado (B3-bis T19). Se toma antes de cancelar.
      select g.id into v_pago_ini
        from public.pagos g
       where g.pedido_id = r_pedido.id and g.estado = 'pendiente'
         and g.tipo = 'transferencia_manual'
         and coalesce(g.concepto, 'completo') in ('completo', 'anticipo')
       order by g.creado_en desc, g.id desc
       limit 1;
      select count(distinct c.ronda) into v_rech
        from public.comprobantes c
       where c.pago_id = v_pago_ini and c.estado_revision = 'rechazado'
         and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto';
      v_sin := v_pago_ini is not null and public._pago_sin_subida(v_pago_ini);
      v_subio := exists (select 1 from public.comprobantes c where c.pago_id = v_pago_ini);

      -- Libera la reserva de contado solo si el pedido aún la sostiene (0033),
      -- en orden de variante_id (§3.1).
      if not exists (select 1 from public.pagos
                      where pedido_id = r_pedido.id
                        and estado in ('aprobado', 'rechazado')) then
        for r_item in
          select variante_id, sum(cantidad)::int as cantidad
            from public.pedido_items
           where pedido_id = r_pedido.id and es_preventa = false and variante_id is not null
           group by variante_id
           order by variante_id
        loop
          perform 1 from public.inventario where variante_id = r_item.variante_id for update;
          update public.inventario
             set stock_reservado = greatest(0, stock_reservado - r_item.cantidad), actualizado_en = now()
           where variante_id = r_item.variante_id;
        end loop;
      end if;

      -- 0034: devuelve el saldo a favor usado y el uso de cupón.
      perform public.reponer_credito_pedido(r_pedido.id);

      -- El aviso propio (cancelado_plazo) sustituye al genérico de 3f.
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = 'cancelado',
             cancelado_origen = 'plazo',
             motivo_cancelacion = case r_pedido.metodo_pago
               when 'contra_entrega' then 'Venció el apartado de 72 h de contra entrega'
               when 'mercadopago' then 'Venció el plazo de 24 h para pagar con Mercado Pago'
               else 'Venció el plazo de 48 h para subir el comprobante'
             end,
             cancelado_en = now()
       where id = r_pedido.id;
      perform set_config('saskesita.aviso_especifico', 'off', true);

      -- Mercado Pago no tiene pago tardío por comprobante: sin tardio_hasta.
      -- 0047: (A/H2) más rondas_rechazadas, sin_intentos y subio; si nunca subió
      -- nada, solo {tardio_hasta}, como antes.
      perform public._encolar_aviso(r_pedido.id, 'cancelado_plazo', 'clienta',
        jsonb_strip_nulls(jsonb_build_object(
          'tardio_hasta', case when r_pedido.metodo_pago <> 'mercadopago'
                               then now() + make_interval(days => public._plazo('tardio_dias')::int) end,
          'rondas_rechazadas', nullif(v_rech, 0),
          'sin_intentos', case when v_sin then true end,
          'subio', case when v_subio then true end)),
        'cancel_plazo:' || r_pedido.id, now() + interval '48 hours');

      v_cont := v_cont + 1;
    exception when others then
      -- Un pedido que falla no deshace la corrida (§3.1 «Cron»).
      insert into public.procesos_incidencias(proceso, pedido_id, error)
      values ('liberar_reservas_vencidas', r_pedido.id, sqlerrm);
    end;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;

-- >>> aprobar_revision · copia literal de 0047_pagos_comprobantes.sql:792-987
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
  select id, estado, cancelado_origen, cancelado_en, credito_devuelto, creado_en into v_ped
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
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      case when v_abierto then v_b.bp else least(v_recibido, v_b.bp) end,
      0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  -- ── surtir ──
  -- Guarda de reactivación (§3.6, I5).
  if not v_abierto and (
       v_ped.cancelado_origen is distinct from 'plazo'
       or v_ped.cancelado_en < now() - make_interval(days => public._plazo('tardio_dias')::int)
       or v_pago.concepto in ('saldo', 'envio_extra')
       or v_ped.credito_devuelto
       or exists (select 1 from public.compensaciones
                   where pedido_id = v_ped.id and estado not in ('cancelada', 'sin_efecto'))
       or exists (select 1 from public.pedido_items
                   where pedido_id = v_ped.id and cancelado_en is not null)) then
    raise exception 'NO_REACTIVABLE';
  end if;
  -- 0047 (A/H12, D5): reactivar un tardío (o compensarlo si ya no hay piezas) pide la fecha.
  if not v_abierto and v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;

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

  -- Pago de más (A.5, RL-23): se le avisa y elige; en un anticipo puede
  -- abonarlo al saldo (si cabe en lo que le falta pagar).
  v_sobra := v_recibido - v_pago.monto;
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

-- >>> Lo que creó la 0048. Ya nada lo llama: las de arriba son las de antes.
drop trigger if exists trg_pagos_cerrado_recibido on public.pagos;
drop function if exists public._pagos_cerrado_recibido();
drop function if exists public._pedido_reactivable(uuid, uuid);
drop trigger if exists trg_comprobantes_recibido_cancelado on public.comprobantes;
drop trigger if exists trg_comprobantes_recibido on public.comprobantes;
drop function if exists public._comprobantes_recibido_cancelado();
drop function if exists public._comprobantes_recibido();
drop function if exists public._compensar_recibido(uuid, uuid, text, boolean);
drop function if exists public._recibido_sin_registrar(uuid);
drop function if exists public._recibido_de_pago(uuid);
drop function if exists public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[]);
drop function if exists public.recibir_devolucion_con_descuento(uuid, numeric, text, text[], text, text, boolean);
drop function if exists public._recibir_devolucion(uuid, text, text, numeric, text, text[], boolean);
drop function if exists public.marcar_existencia_entregada(uuid);
drop function if exists public.paquetes_por_volver();
drop function if exists public.registrar_regreso_paquete(uuid, boolean, text);
drop function if exists public.reponer_pieza(uuid, jsonb, text, text);
delete from public.configuracion where clave = 'devoluciones';

-- >>> Columnas, CHECKs, índice y bucket: se quitan solo si están vacíos; lo que tiene datos se queda.
do $$
declare
  v_hay boolean;
begin
  -- La guarda ya exigió que no haya paquetes por volver ni descuentos por daño.
  alter table public.pedidos drop column if exists regreso_pendiente_desde;
  alter table public.devoluciones drop constraint if exists chk_devoluciones_descuento_completo;
  alter table public.devoluciones
    drop column if exists descuento_dano,
    drop column if exists descuento_motivo,
    drop column if exists fotos_dano,
    drop column if exists descuento_retenido_pago,
    drop column if exists descuento_retenido_saldo;

  -- Cuándo recibió la clienta lo de existencia de un mixto atrasado.
  if exists (select 1 from pg_attribute
              where attrelid = 'public.pedidos'::regclass and attname = 'existencia_entregada_en'
                and not attisdropped) then
    execute 'select exists (select 1 from public.pedidos where existencia_entregada_en is not null)' into v_hay;
    if not v_hay then
      alter table public.pedidos drop column existencia_entregada_en;
    end if;
  end if;

  -- Lo que llegó en una ronda de «monto incompleto».
  if exists (select 1 from pg_attribute
              where attrelid = 'public.comprobantes'::regclass and attname = 'recibido'
                and not attisdropped) then
    execute 'select exists (select 1 from public.comprobantes where recibido is not null)' into v_hay;
    if not v_hay then
      alter table public.comprobantes drop column recibido;
    end if;
  end if;

  -- La bonificación aparte: su supuesto, su CHECK y su índice van juntos.
  if not exists (select 1 from public.compensaciones where causa = 'bonificacion') then
    drop index if exists public.uq_compensaciones_bonificacion;
    alter table public.compensaciones drop constraint if exists chk_compensaciones_bonificacion;
    alter table public.compensaciones drop column if exists bonificacion_supuesto;
  end if;

  -- Las causas y los motivos de rechazo de la 0036 (0036:314-316 y 0036:301).
  if not exists (select 1 from public.compensaciones where causa in ('bonificacion', 'pago_incompleto')) then
    alter table public.compensaciones
      drop constraint if exists compensaciones_causa_check,
      add constraint compensaciones_causa_check
        check (causa in ('proveedor','retraso','no_liquidado','pago_tardio','cancelacion_con_pago','excedente',
                         'revocacion','defecto','paqueteria','envio_no_prestado'));
  end if;
  if not exists (select 1 from public.devoluciones where motivo_rechazo = 'no_procede') then
    alter table public.devoluciones
      drop constraint if exists devoluciones_motivo_rechazo_check,
      add constraint devoluciones_motivo_rechazo_check
        check (motivo_rechazo in ('pieza_usada','incompleta','sin_empaque'));
  end if;

  -- B4-bis T18: la reposición de una reclamación. Sin ninguna «repuesta», todo vuelve a la 0036
  -- (0036:290); con alguna, se queda (no movió dinero; su CHECK la protege de las funciones de antes).
  if exists (select 1 from pg_attribute
              where attrelid = 'public.devoluciones'::regclass and attname = 'repuesta_en'
                and not attisdropped) then
    execute 'select exists (select 1 from public.devoluciones where repuesta_en is not null or estado = ''repuesta'')'
       into v_hay;
    if not v_hay then
      alter table public.devoluciones drop constraint if exists chk_devoluciones_reposicion;
      alter table public.devoluciones
        drop column repuesta_en,
        drop column if exists reposicion_piezas,
        drop column if exists reposicion_guia,
        drop column if exists reposicion_paqueteria;
      alter table public.devoluciones
        drop constraint if exists devoluciones_estado_check,
        add constraint devoluciones_estado_check
          check (estado in ('solicitada','recibida','compensada','rechazada'));
    end if;
  end if;

  -- Las fotos del daño son la prueba: el bucket se queda si tiene alguna.
  if not exists (select 1 from storage.objects where bucket_id = 'devoluciones') then
    drop policy if exists devoluciones_select_administradora on storage.objects;
    -- Storage protege sus tablas de un delete directo; aquí no hay objetos que dejar huérfanos.
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.buckets where id = 'devoluciones';
    perform set_config('storage.allow_delete_query', 'false', true);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
