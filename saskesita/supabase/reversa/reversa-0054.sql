-- ============================================================================
-- Reversa de 0054_constancia_chat.sql (diseño 2026-12-24 «chat entre clientas
-- y la tienda», 16.11 y 17).
-- Deja la base como estaba ANTES de la 0054:
-- - cancelar_pedido_panel, cancelar_solo_preventa_panel, cancelar_por_clienta_panel
--   y enviar_existencia_mixto vuelven a sus cuerpos de la 0049, y
--   registrar_devolucion_panel al de la 0048 (copias literales, con sus permisos);
-- - se van _mensajes_constancia, _constancia_chat y mensajes_para_constancia_panel;
-- - sin devoluciones «chat», se van devoluciones_mensaje_chat_check y
--   devoluciones.mensaje_id, y el CHECK de origen_aviso vuelve a sus tres valores.
--   Con alguna, esas dos cosas se quedan: es inofensivo, las funciones de antes
--   no la usan (como el CHECK de motivo_rechazo en reversa-0048.sql).
-- Lo que la 0054 dejó en los datos se queda: las constancias «chat» de las
-- compensaciones y de la bitácora, y las filas CANCELAR_POR_CLIENTA.
-- Nada la detiene. Orden: primero se revierte el código, después esta reversa
-- y después reversa-0053.sql. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0054
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ── 1 · Las cinco funciones, como las dejó la cadena (copias literales)

-- 0049_preventas_avisame.sql:3014-3354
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

-- 0049_preventas_avisame.sql:3918-4069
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

-- 0049_preventas_avisame.sql:4074-4128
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

-- 0049_preventas_avisame.sql:4136-4169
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

-- 0048_postventa_dinero.sql:1578-1681
create or replace function public.registrar_devolucion_panel(
  p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)
returns jsonb  -- 0048 (B7-ter T1, D-b): era uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.pedidos;
  v_dev    uuid;
  v_espera boolean;  -- 0048 (T10)
  v_exist  uuid[];   -- 0048 (T10)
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
  -- 0048 (revisión de B7-ter T1, D-a): la hora del mensaje decide FUERA_DE_PLAZO (abajo); una anterior
  -- al minuto de la compra es un error de captura. Sin otro límite más fino.
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;
  -- 0048 (T10): el mismo criterio de §4.5.
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if v.estado not in ('enviado', 'en_reparto', 'entregado') and not v_espera then
    if v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and i.es_preventa)
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
      raise exception 'EXISTENCIA_NO_ENVIADA';  -- 0048 (T10)
    end if;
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
    return jsonb_build_object('devolucion_id', v_dev, 'ya_existia', true);  -- 0048 (B7-ter T1, D-b)
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  -- 0048 (T10): esperando la preventa, solo lo de existencia; sin piezas elegidas, todo eso.
  if v_espera then
    select coalesce(array_agg(i.id order by i.id), '{}') into v_exist
      from public.pedido_items i
     where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa;
    if cardinality(v_exist) = 0 or (p_item_ids is not null and not (p_item_ids <@ v_exist)) then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
    p_item_ids := coalesce(p_item_ids, v_exist);
  end if;
  -- 0048 (T10): esperando la preventa, la ventana corre desde existencia_entregada_en (D12).
  if p_tipo = 'revocacion'
     and ((not v_espera and v.entregado_en is not null
           and p_avisado_en > public._devolver_hasta(v.entregado_en))
          or (v_espera and v.existencia_entregada_en is not null
              and p_avisado_en > public._devolver_hasta(v.existencia_entregada_en))) then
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
  return jsonb_build_object('devolucion_id', v_dev, 'ya_existia', false);  -- 0048 (B7-ter T1, D-b)
end;
$$;
revoke all on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  to authenticated;

-- ── 2 · Lo nuevo de la 0054
drop function if exists public.mensajes_para_constancia_panel(uuid, integer);
drop function if exists public._constancia_chat(uuid, text);
drop function if exists public._mensajes_constancia(uuid);

-- ── 3 · devoluciones
do $$ begin
  if exists (select 1 from public.devoluciones where origen_aviso = 'chat') then
    raise notice 'reversa-0054: hay devoluciones por chat; se quedan mensaje_id y el CHECK con chat';
  else
    alter table public.devoluciones drop constraint if exists devoluciones_mensaje_chat_check;
    alter table public.devoluciones drop column if exists mensaje_id;
    alter table public.devoluciones
      drop constraint if exists devoluciones_origen_aviso_check,
      add constraint devoluciones_origen_aviso_check
        check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'));
  end if;
end $$;

-- ── 4 · Comprobación: los cinco cuerpos son los de antes de la 0054 (md5 de la tabla 5.6 del contrato)
do $$
declare
  v text;
begin
  select string_agg(p.proname || '=' || md5(p.prosrc), ',' order by p.proname) into v
    from pg_proc p
   where p.oid in (to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)'),
                   to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)'),
                   to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])'),
                   to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)'),
                   to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)'));
  if v is distinct from 'cancelar_pedido_panel=baf429901d27ce3b5f27eac218d706f9,cancelar_por_clienta_panel=cbefb689d9f067ba25fc30765ca144c5,cancelar_solo_preventa_panel=2948e30383f62915bf4b82fbd408b658,enviar_existencia_mixto=cb0a42208a0d8b71820e4a419511c673,registrar_devolucion_panel=12e485939137b8c44c2493e70060897b' then
    raise exception 'reversa-0054: las cinco funciones no quedaron como antes de la 0054: %', v;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
