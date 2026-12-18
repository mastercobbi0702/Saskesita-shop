-- ============================================================================
-- Saskesita · 0048 · Postventa y dinero (plan «antes de encender», B4)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0048:`):
-- - §1 · Objetos nuevos: columnas pedidos.regreso_pendiente_desde y
--   pedidos.existencia_entregada_en; descuento por daño en devoluciones
--   (descuento_dano, descuento_motivo, fotos_dano); bonificación aparte en
--   compensaciones (causa «bonificacion», bonificacion_supuesto); motivo de
--   rechazo «no_procede»; clave de configuración «devoluciones» (tope del
--   descuento, D1) y bucket privado «devoluciones» para las fotos del daño.
-- - §2 · Inventario (FX-06, P9): ajustar_inventario no recorta en silencio y
--   la bitácora guarda lo que de verdad se aplicó (D14). Cancelar en camino ya
--   no repone: se repone al registrar que el paquete volvió o no volvió
--   (registrar_regreso_paquete, paquetes_por_volver; D11).
-- - §3 · C/H17: cancelar_pedido_panel con causas cerradas (D9); en camino
--   solo la administradora; la nota interna nunca llega al correo; paquete
--   perdido con reembolso (D10).
-- - §4 · C/H3 y C/H8: recibir una devolución con descuento por daño
--   demostrable con fotos (D1, D2, D4, D5, D6); rechazo con «no_procede» y
--   regreso de las piezas a cargo de la tienda (D3); devolver la existencia
--   de un pedido mixto atrasado (existencia_entregada_en, D12, D13).
-- - §5 · C/H5: la bonificación es un pago aparte, fuera de la bolsa, de al
--   menos el 20 % y como máximo el 100 % de lo pagado (D8).
-- - §9 · C/H9 y C/H10: los correos de cancelación dicen el saldo devuelto y
--   hasta cuándo vale (_render_aviso_pedido, saldos_devueltos).
-- Redefine (desde su definición vigente, copiada completa): ajustar_inventario
-- (0005), cancelar_pedido (0034), _bolsa, _compensaciones_tope,
-- solicitar_devolucion, confirmar_recibido, registrar_devolucion_panel,
-- marcar_devolucion_recibida, rechazar_devolucion, _mi_pedido_cancelacion
-- (0036) y _render_aviso_pedido (0036, renombrada en la 0039).
-- cancelar_pedido_panel cambia de firma (gana p_nota_interna) y
-- registrar_bonificacion se borra. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0048.sql
-- Guía: docs/runbooks/antes-de-encender.md §0048
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if public.version_esquema() < 36 then
    raise exception 'Falta la 0036 (version_esquema >= 36): aplícala antes';
  end if;
  -- El render de los avisos de pedido (0039 la renombró): §9 la redefine.
  if to_regprocedure('public._render_aviso_pedido(public.avisos)') is null then
    raise exception 'Falta _render_aviso_pedido (0039): aplícala antes';
  end if;
  -- La fila de preventas (0040): cancelar y devolver no la rompen.
  if to_regprocedure('public.repartir_fila(uuid,boolean,integer,text)') is null then
    raise exception 'Falta repartir_fila (0040): aplícala antes';
  end if;
  -- Las funciones que este bloque redefine con la misma firma.
  if to_regprocedure('public.ajustar_inventario(uuid,integer,text,text)') is null then
    raise exception 'Falta ajustar_inventario (0005): aplícala antes';
  end if;
  if to_regprocedure('public.cancelar_pedido(uuid,text)') is null then
    raise exception 'Falta cancelar_pedido (0034): aplícala antes';
  end if;
  if to_regprocedure('public._bolsa(uuid)') is null then
    raise exception 'Falta _bolsa (0036): aplícala antes';
  end if;
  if to_regprocedure('public._compensaciones_tope()') is null then
    raise exception 'Falta _compensaciones_tope (0036): aplícala antes';
  end if;
  if to_regprocedure('public.solicitar_devolucion(text,text,uuid,text,uuid[])') is null then
    raise exception 'Falta solicitar_devolucion (0036): aplícala antes';
  end if;
  if to_regprocedure('public.confirmar_recibido(text,text,uuid)') is null then
    raise exception 'Falta confirmar_recibido (0036): aplícala antes';
  end if;
  if to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamp with time zone,uuid[],text)') is null then
    raise exception 'Falta registrar_devolucion_panel (0036): aplícala antes';
  end if;
  if to_regprocedure('public.marcar_devolucion_recibida(uuid,text,text)') is null then
    raise exception 'Falta marcar_devolucion_recibida (0036): aplícala antes';
  end if;
  if to_regprocedure('public.rechazar_devolucion(uuid,text,text)') is null then
    raise exception 'Falta rechazar_devolucion (0036): aplícala antes';
  end if;
  if to_regprocedure('public._mi_pedido_cancelacion(uuid)') is null then
    raise exception 'Falta _mi_pedido_cancelacion (0036): aplícala antes';
  end if;
  -- cancelar_pedido_panel cambia de firma en §3: vale la de 4 argumentos
  -- (0036) o la de 5 (esta misma migración, si se corre otra vez).
  if to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)') is null
     and to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)') is null then
    raise exception 'Falta cancelar_pedido_panel (0036): aplícala antes';
  end if;
  -- Las que el bloque llama sin redefinir (B2 las dejó así).
  if to_regprocedure('public.reponer_credito_pedido(uuid)') is null then
    raise exception 'Falta reponer_credito_pedido (0046): aplícala antes';
  end if;
  if to_regprocedure('public._caida_total(uuid,text,text)') is null then
    raise exception 'Falta _caida_total (0046): aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0047.
  if to_regprocedure('public._pago_sin_subida(uuid)') is null then
    raise exception 'Falta la 0047 (_pago_sin_subida): aplícala antes';
  end if;
end $$;

-- >>> 0048 §1 · Columnas, CHECKs, índice, configuración y bucket

-- T2 (D11): el pedido se canceló con el paquete en camino; la pieza sigue fuera
-- hasta que alguien registre si volvió (registrar_regreso_paquete, §2.3). La
-- escritura directa del personal no la toca (lista blanca de
-- _pedidos_escritura_directa, 0037).
alter table public.pedidos add column if not exists regreso_pendiente_desde timestamptz;

-- <<< 0048 §1

-- >>> 0048 §2 · Inventario sin recorte y regreso del paquete (FX-06, D11, D14)

-- §2.1 · Ajuste de inventario (vigente en 0005:328). Antes recortaba con
--        greatest(0, …) y la bitácora guardaba el delta PEDIDO, no el aplicado;
--        bajar de lo apartado chocaba con chk_inventario_reservado_lte_actual
--        (0017) y daba un error genérico. Ahora no recorta: rechaza con un
--        código claro y la bitácora guarda exactamente lo que se aplicó.
--        Sigue abierta a todo el personal (es_admin): la llegada de preventas
--        la llama como auxiliar (registrar_llegada_producto → repartir_fila,
--        0040:527). La pantalla y su acción son solo de administradora y
--        almacén (D14).
create or replace function public.ajustar_inventario(
  p_variante_id uuid, p_delta int, p_motivo text default 'ajuste', p_nota text default null)
returns jsonb
language plpgsql
security definer
-- 0048: search_path vacío y nombres calificados (era `public`).
set search_path = ''
as $$
declare
  v_actual    int;
  v_reservado int;
  v_nuevo     int;
  v_admin     uuid;
  v_mov       uuid;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- 0048: motivos manuales cerrados; venta_web solo la mueve el cobro.
  if p_motivo is null or p_motivo not in ('ajuste', 'reabasto', 'merma', 'venta_bazar') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- 0048: distinto de cero, con tope, y el signo va con el motivo.
  if p_delta is null or p_delta = 0 or p_delta not between -9999 and 9999
     or (p_motivo = 'reabasto' and p_delta < 0)
     or (p_motivo in ('merma', 'venta_bazar') and p_delta > 0) then
    raise exception 'DELTA_INVALIDO';
  end if;

  -- 0048: se lee y se bloquea la fila antes de decidir (era un update directo).
  select i.stock_actual, i.stock_reservado into v_actual, v_reservado
    from public.inventario i
   where i.variante_id = p_variante_id
     for update;
  if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;

  -- 0048: sin recorte silencioso (era greatest(0, stock_actual + p_delta)).
  v_nuevo := v_actual + p_delta;
  if v_nuevo < 0 then raise exception 'STOCK_INSUFICIENTE'; end if;
  if v_nuevo < v_reservado then raise exception 'STOCK_APARTADO'; end if;

  update public.inventario
     set stock_actual = v_nuevo, actualizado_en = now()
   where variante_id = p_variante_id;

  select ua.id into v_admin
    from public.usuarios_admin ua
   where ua.auth_user_id = (select auth.uid())
   limit 1;
  -- 0048: la bitácora guarda el delta APLICADO y la nota limpia, de 300 como máximo.
  insert into public.movimientos_inventario (variante_id, delta, motivo, usuario_admin_id, nota)
  values (p_variante_id, p_delta, p_motivo::public.motivo_movimiento, v_admin,
          left(nullif(btrim(p_nota), ''), 300))
  returning id into v_mov;

  -- 0048: se conserva la llave stock_actual; se agregan ok, stock_reservado y movimiento_id.
  return jsonb_build_object(
    'ok', true,
    'stock_actual', v_nuevo,
    'stock_reservado', v_reservado,
    'movimiento_id', v_mov);
end;
$$;
revoke all on function public.ajustar_inventario(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.ajustar_inventario(uuid, int, text, text) to authenticated;

-- §2.2 · cancelar_pedido: copia COMPLETA de la 0034 (0034:565-635), con los
--        cambios marcados «-- 0048:». Antes reponía SIEMPRE lo vendido, también
--        con el paquete en camino: la pieza volvía a venderse (y «Avísame»
--        avisaba) mientras seguía en la paquetería. En enviado o en reparto ya
--        no repone: deja la marca regreso_pendiente_desde y se repone al
--        registrar que el paquete volvió (§2.3; D11). Solo la llama _caida_total
--        (0046), y en camino solo llega desde cancelar_pedido_panel (§3).
--        _cancelar_pedido_interno (0046) no se toca: sus llamadores (la clienta
--        antes del envío y el retraso de preventa) nunca ven estados en camino.
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado    public.estado_pedido;
  v_sostiene  boolean;
  v_en_camino boolean;  -- 0048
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

  -- 0048: con el paquete en camino la pieza está fuera; se repone cuando vuelva.
  v_en_camino := v_estado in ('enviado', 'en_reparto');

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

  -- Repone lo vendido (neto venta_web menos reposiciones previas).
  -- 0048: ya no SIEMPRE: en camino lo hace registrar_regreso_paquete (§2.3).
  if not v_en_camino then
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
  end if;  -- 0048

  -- 0034: DEVOLVER el crédito que la clienta puso al crear el pedido (idempotente).
  perform public.reponer_credito_pedido(p_pedido_id);

  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now(),
         -- 0048: el paquete por volver (en el mismo update que cancela).
         regreso_pendiente_desde = case when v_en_camino then now() else regreso_pendiente_desde end
   where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;
-- Igual que 0037:40: solo la llaman las funciones del servidor (como postgres).
revoke all on function public.cancelar_pedido(uuid, text) from public, anon, authenticated;
grant execute on function public.cancelar_pedido(uuid, text) to service_role;

-- §2.3 · registrar_regreso_paquete (nueva, D11): el personal que recibe el
--        paquete (administradora, auxiliar o almacén) registra si volvió.
--        - Volvió: por variante repone lo que salió con este pedido y no ha
--          vuelto: −(venta_web + baja «en_camino_cancelado» de contra entrega)
--          − lo ya repuesto («reposicion_cancelacion»). Movimiento «ajuste» con
--          quién lo registró; si el disponible pasa de 0, «Avísame» avisa
--          (trigger de la 0039).
--        - No volvió: no toca el inventario (si la pieza le llegó a la clienta,
--          el cobro va por fuera y la nota lo documenta).
--        En los dos casos borra la marca y deja REGRESO_PAQUETE en la bitácora.
--        Repetirlo responde ya_registrado sin reponer otra vez.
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
  if p_volvio is null or char_length(v_nota) not between 5 and 300 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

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

-- §2.4 · paquetes_por_volver (nueva): los pedidos cancelados en camino cuyo
--        regreso falta registrar, del más viejo al más nuevo. `piezas` es lo
--        que «Ya volvió» devolvería al inventario (la cuenta de §2.3).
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
    select p.id, p.numero, p.cancelado_en, p.regreso_pendiente_desde, p.guia_tracking,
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

-- <<< 0048 §2

-- >>> 0048 §3 · Cancelar desde el panel con causas cerradas (C/H17, D9, D10)

-- §3.1 · cancelar_pedido_panel: copia COMPLETA de la 0036 (0036:2535-2711),
--        con los cambios marcados «-- 0048:». Cambia de firma: gana
--        p_nota_interna, así que primero se borra la de 4 argumentos.
--        - p_motivo ya no es texto libre (salía tal cual en el correo
--          «Cancelamos tu pedido»): es una causa cerrada de T&C 9.1 o 7.3/7.4,
--          y al pedido y al correo llega una etiqueta fija (D9).
--        - Antes del envío: danada_antes_envio o error_inventario. En camino
--          (enviado, en_reparto): paquete_perdido (7.3, la clienta eligió el
--          reembolso; D10) o paquete_regreso (7.4). La causa del proveedor va
--          por la zona Preventa (cancelar_preventa_renglones).
--        - En camino cancela solo la administradora, aunque no haya pagos
--          (R = 0), y siempre con la constancia de lo que eligió la clienta.
--        - La nota interna va solo a auditoria_pedidos (CANCELAR_PANEL).
--        - compensacion_ofrecida lleva datos.causa_cancelacion (la plantilla
--          agrega la bonificación de T&C 9.4 según la causa).
--        - Contra entrega en camino sin cobro (T2 §3): además de soltar lo
--          apartado, la pieza que salió deja de contar en stock_actual
--          (ajuste «en_camino_cancelado»); vuelve al registrar el regreso.
--        - La constancia de lo que eligió la clienta queda en la bitácora
--          (datos_despues.constancia) siempre que se capturó, también sin
--          compensación (R = 0) y con «ofrecer_eleccion» (D10).
--        - Dinero de una ronda rechazada por «monto incompleto» en un pago sin
--          aprobar: no está en R (_bolsa solo suma pagos aprobados). Con él,
--          cancela solo la administradora y la bitácora anota cuánto llegó
--          (recibido_sin_registrar); devolverlo es de la tarea del dinero.
drop function if exists public.cancelar_pedido_panel(uuid, text, text, jsonb);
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
    when 'paquete_perdido'    then 'La paquetería perdió o dañó tu paquete y elegiste el reembolso.'
    when 'paquete_regreso'    then 'Tu paquete regresó a la tienda y elegiste cancelar.'
  end;
  -- 0048: sustituye la regla de 5 a 500 caracteres del motivo libre; la nota interna, de 0 a 500.
  if v_etiqueta is null
     or char_length(coalesce(v_nota_int, '')) > 500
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

  -- 0048: cada causa vale solo en su momento (T&C 9.1 antes del envío; 7.3 y 7.4 en camino).
  v_en_camino := v_ped.estado in ('enviado', 'en_reparto');
  if v_en_camino <> (v_causa in ('paquete_perdido', 'paquete_regreso')) then
    raise exception 'CAUSA_NO_APLICA';
  end if;
  -- 0048: en camino solo la administradora, aunque no haya nada pagado (R = 0).
  if v_en_camino and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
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
  -- pago, la ronda rechazada más reciente con faltante; llegó monto − faltante.
  select coalesce(sum(pg.monto - f.faltante), 0) into v_parcial
    from public.pagos pg
    cross join lateral (
      select c.faltante from public.comprobantes c
       where c.pago_id = pg.id and c.estado_revision = 'rechazado' and c.faltante > 0
       order by c.ronda desc, c.id desc
       limit 1) f
   where pg.pedido_id = p_pedido_id and pg.estado <> 'aprobado';

  -- Bp de la caída total (ofertas de retraso sin efecto y sin lo que retuvo L2).
  select * into v_b from public._bolsa_caida(p_pedido_id);
  -- 0048: con dinero recibido fuera de R, también solo la administradora.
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
  -- que llegó en rondas de «monto incompleto», que la compensación no cubre.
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

-- <<< 0048 §3

-- >>> 0048 §4 · Devoluciones: descuento por daño, rechazo y existencia (C/H3, C/H8)
-- <<< 0048 §4

-- >>> 0048 §5 · La bonificación como pago aparte (C/H5, D8)
-- <<< 0048 §5

-- >>> 0048 §9 · Saldo devuelto en los correos de cancelación (C/H9, C/H10)
-- <<< 0048 §9

notify pgrst, 'reload schema';
commit;
