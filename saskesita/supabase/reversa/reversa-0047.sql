-- ============================================================================
-- Reversa de 0047_pagos_comprobantes.sql (plan «antes de encender», B3).
-- Restaura la definición que era vigente ANTES de la 0047 (copia literal de la
-- 0036, con los mismos revoke y grant) de las 8 funciones que la 0047 redefine:
-- - rechazar_revision (0036:9360-9460, G1) y cerrar_revision_sin_aviso
--   (0036:9464-9524, G2): «Cerrar sin aviso» en cualquier ronda y el rechazo
--   de un tardío con el plazo vencido.
-- - aprobar_revision (0036:2752-2931): la fecha de la transferencia, opcional.
-- - _comprobantes_antes_insertar (0036:9947-10035): el tope de 3 rechazos y 8
--   comprobantes también para el panel.
-- - liberar_reservas_vencidas (0036:2188-2329): cancela en cuanto vence el plazo.
-- - _premisa_aviso_pedido: el cuerpo de _premisa_aviso (0036:8351-8437), que la
--   0039 renombró a _premisa_aviso_pedido sin tocarlo.
-- - mi_pedido (0036:4240-4442): las rondas previas sin el faltante.
-- - adjuntar_comprobante_panel (0036:2949-3017): sin el piso de la fecha de la
--   transferencia en el día de la compra (B7-ter T1, revisión).
-- La vista v_pagos_esperando vuelve a la de la 0036 (0036:2002-2026, permisos
-- de 2028-2033): drop y create, porque create or replace no quita columnas.
-- Y quita lo que la 0047 creó: registrar_clienta_escribio, _pago_sin_subida,
-- _regla_vencida_aplicada (B7-ter T1; el mi_pedido de la 0036 no la usa),
-- _preventa_caida y _limite_saldo_vencido (B7-ter T1, revisión; solo los usan la
-- 0047 y la 0049, que ya se revirtió), la
-- columna pagos.clienta_escribio_en y la clave plazos.sin_intentos_espera_horas.
-- No corre:
-- - si la 0048 sigue aplicada (la cadena se revierte de la 0050 hacia atrás);
-- - si hay un pago pendiente con la marca «Me escribió a tiempo»: sin la 0047,
--   el proceso de cada hora lo cancelaría al vencer y la marca se perdería.
--   Primero se resuelve ese pedido desde el panel.
-- Datos: los comprobantes que el panel adjuntó tras 3 rechazos y los pedidos ya
-- cancelados se quedan; la auditoría de cada marca sigue en auditoria_pedidos.
-- Orden: primero se revierte el código y después esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0047
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  v_marcas int := 0;
begin
  -- La reversa va en orden inverso: la 0048 (B4) se revierte antes.
  if to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])') is not null then
    raise exception 'La 0048 sigue aplicada (registrar_bonificacion_pedido): corre antes reversa-0048.sql';
  end if;
  -- Marcas vivas: con la columna (si ya se quitó, no hay nada que revisar).
  if exists (select 1 from pg_attribute
              where attrelid = 'public.pagos'::regclass and attname = 'clienta_escribio_en'
                and not attisdropped) then
    execute 'select count(*) from public.pagos
              where estado = ''pendiente'' and clienta_escribio_en is not null'
       into v_marcas;
    if v_marcas > 0 then
      raise exception 'Hay % pago(s) pendiente(s) con clienta_escribio_en («Me escribió a tiempo»): resuélvelos desde el panel antes de la reversa', v_marcas;
    end if;
  end if;
end $$;

-- >>> rechazar_revision · copia literal de 0036_pedido_confiable.sql:9360-9460 (G1)
create or replace function public.rechazar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_motivo text,
  p_tipo text default 'otro',
  p_faltante numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_estado    public.estado_pedido;
  v_lista     timestamptz;
  v_ronda     uuid[];
  v_num       smallint;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_faltante  numeric := case when p_tipo = 'monto_incompleto' then round(p_faltante, 2) end;
  v_vence     timestamptz;
  v_restantes int;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if char_length(v_motivo) not between 5 and 500
     or p_tipo is null or p_tipo not in ('otro', 'monto_incompleto')
     or (p_tipo = 'monto_incompleto' and coalesce(p_faltante, 0) <= 0) then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  select id, pedido_id, tipo, concepto, estado, vence_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado, preventa_lista_en into v_estado, v_lista from public.pedidos where id = v_pago.pedido_id for update;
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

  select max(ronda) into v_num from public.comprobantes where id = any(v_ronda);
  update public.comprobantes
     set estado_revision = 'rechazado', motivo_rechazo = v_motivo, tipo_rechazo = p_tipo,
         faltante = v_faltante, revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- 3i · Un cargo de envío extra que ya no se puede pagar se cierra en vez de pedir otro
  -- comprobante: la preventa ya llegó (el saldo toma su lugar; MIXTO_NO_ATRASADO) o el pedido
  -- salió de preventa_anticipo. Sin plazo nuevo, sin aviso «comprobante_rechazado» y sin tocar
  -- el estado del pedido; deja libre uq_pagos_envio_extra_pendiente.
  if v_pago.concepto = 'envio_extra' and (v_lista is not null or v_estado <> 'preventa_anticipo') then
    update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = p_pago_id;
    return jsonb_build_object('ok', true, 'vence_en', null, 'cerrado', true);
  end if;

  v_vence := v_pago.vence_en;
  if v_estado <> 'cancelado' then
    -- Plazo nuevo de al menos 48 h (§6); el recordatorio se rearma solo si
    -- queda ventana para él más 12 h.
    v_vence := greatest(coalesce(v_pago.vence_en, now()),
                        now() + make_interval(hours => public._plazo('reintento_horas')::int));
    update public.pagos
       set vence_en = v_vence,
           recordatorio_en = case
             when v_vence - now() > make_interval(hours => public._plazo('recordatorio_horas_antes')::int + 12)
               then null else recordatorio_en end
     where id = p_pago_id;
    if v_estado = 'por_validar' then
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                           else 'pendiente_pago'::public.estado_pedido end
       where id = v_pago.pedido_id;
      perform set_config('saskesita.aviso_especifico', 'off', true);
    end if;
  end if;

  -- Tope de 3 rondas rechazadas; las de monto incompleto no cuentan (A.5).
  select greatest(0, public._plazo('max_rechazos')::int - count(distinct ronda)::int) into v_restantes
    from public.comprobantes
   where pago_id = p_pago_id and estado_revision = 'rechazado'
     and coalesce(tipo_rechazo, 'otro') <> 'monto_incompleto';

  perform public._encolar_aviso(v_pago.pedido_id, 'comprobante_rechazado', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('pago_id', p_pago_id, 'motivo', v_motivo, 'vence_en', v_vence,
                                         'intentos_restantes', v_restantes, 'faltante', v_faltante)),
    'rech:' || p_pago_id || ':' || v_num, now() + interval '48 hours');

  return jsonb_build_object('ok', true, 'vence_en', v_vence, 'intentos_restantes', v_restantes);
end;
$$;
revoke all on function public.rechazar_revision(uuid, uuid[], text, text, numeric) from public, anon, authenticated;
grant execute on function public.rechazar_revision(uuid, uuid[], text, text, numeric) to authenticated;

-- >>> cerrar_revision_sin_aviso · copia literal de 0036_pedido_confiable.sql:9464-9524 (G2)
create or replace function public.cerrar_revision_sin_aviso(p_pago_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_lista  timestamptz;
  v_ronda  uuid[];
  v_nota   text := btrim(coalesce(p_nota, ''));
begin
  if not public.es_personal('{administradora}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_motivo is null
     or p_motivo not in ('no_corresponde', 'duplicado', 'sin_deposito_en_estado_de_cuenta')
     or char_length(v_nota) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  select id, pedido_id, tipo, concepto, estado into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado, preventa_lista_en into v_estado, v_lista from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;
  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;

  -- La bitácora de comprobantes (3a) guarda quién y cuándo; el motivo queda en la fila.
  update public.comprobantes
     set estado_revision = 'archivado', motivo_rechazo = p_motivo || ' · ' || v_nota,
         revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- I1: sin ronda abierta, el pedido deja de estar en por_validar. El cargo envio_extra nunca lo
  -- movió a por_validar (_comprobantes_despues_insertar), así que cerrarlo no lo devuelve: con la
  -- ronda del saldo aún en revisión, bajarlo a pendiente_pago dejaría el saldo sin aprobar.
  if v_estado = 'por_validar' and v_pago.concepto <> 'envio_extra' then
    perform set_config('saskesita.aviso_especifico', 'on', true);
    update public.pedidos
       set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                         else 'pendiente_pago'::public.estado_pedido end
     where id = v_pago.pedido_id;
    perform set_config('saskesita.aviso_especifico', 'off', true);
  end if;

  -- Mismo criterio que G1: un cargo de envío extra que ya no se puede pagar se cierra; si no,
  -- queda pendiente y vivo en v_pagos_esperando (_cerrar_envio_extra ya corrió en la llegada).
  if v_pago.concepto = 'envio_extra' and (v_lista is not null or v_estado <> 'preventa_anticipo') then
    update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = p_pago_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cerrar_revision_sin_aviso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cerrar_revision_sin_aviso(uuid, text, text) to authenticated;

-- >>> aprobar_revision · copia literal de 0036_pedido_confiable.sql:2752-2931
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
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_modo is null or p_modo not in ('surtir', 'registrar_y_compensar')
     or p_monto_recibido is null or p_monto_recibido <> v_recibido
     or char_length(coalesce(v_ref, '')) > 120
     or p_fecha_transferencia > v_hoy then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  select id, pedido_id, tipo, concepto, estado, monto, vence_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select id, estado, cancelado_origen, cancelado_en, credito_devuelto into v_ped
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

  v_abierto := v_ped.estado <> 'cancelado';
  if p_modo = 'registrar_y_compensar' and v_abierto and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- A.5 (COH-27): solo hay fecha, sin hora; el mismo día del vencimiento cuenta a tiempo.
  v_a_tiempo := p_fecha_transferencia is not null and v_pago.vence_en is not null
    and p_fecha_transferencia <= (v_pago.vence_en at time zone 'America/Mexico_City')::date;

  update public.pagos
     set monto_recibido = v_recibido,
         referencia_externa = coalesce(v_ref, referencia_externa),
         fecha_transferencia = coalesce(p_fecha_transferencia, fecha_transferencia)
   where id = p_pago_id;

  -- ── registrar_y_compensar ──
  if p_modo = 'registrar_y_compensar' then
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

-- >>> _comprobantes_antes_insertar · copia literal de 0036_pedido_confiable.sql:9947-10035
-- Los triggers no se recrean: llaman a la función por su nombre.
create or replace function public._comprobantes_antes_insertar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago    record;
  v_ped     record;
  v_vieja   boolean := coalesce(current_setting('saskesita.via_rpc', true), '') <> 'on'
                       and coalesce(auth.role(), '') in ('authenticated', 'anon');
  v_en_rev  int;
  v_total   int;
  v_rech    int;
  v_ultima  smallint;
  v_cerrada boolean;
begin
  select g.id, g.pedido_id, g.estado, g.tipo, g.cerrado_en into v_pago
    from public.pagos g where g.id = new.pago_id for update;
  if not found then
    raise exception 'PAGO_NO_ACEPTA_COMPROBANTE';
  end if;
  select p.estado, p.cancelado_origen, p.cancelado_en into v_ped
    from public.pedidos p where p.id = v_pago.pedido_id for update;
  if v_pago.estado <> 'pendiente' or v_pago.tipo <> 'transferencia_manual' or v_pago.cerrado_en is not null then
    raise exception 'PAGO_NO_ACEPTA_COMPROBANTE';
  end if;

  if v_vieja then
    -- Vía vieja (cuenta, 0002 + 0014), viva hasta la activación (3k).
    new.origen := 'cuenta';
    new.subido_por := auth.uid();
    new.subido_en := now();
    new.nota := null;
    new.sha256 := null;
    new.mime := null;
    new.tamano_bytes := null;
    new.acceso_id := null;
    if new.archivo_url is null or auth.uid() is null
       or new.archivo_url not like auth.uid()::text || '/%'
       or not exists (select 1 from storage.objects o
                       where o.bucket_id = 'comprobantes' and o.name = new.archivo_url) then
      raise exception 'RUTA_INVALIDA';
    end if;
  end if;
  new.estado_revision := 'en_revision';
  new.motivo_rechazo := null;
  new.tipo_rechazo := null;
  new.faltante := null;
  new.revisado_por := null;
  new.revisado_en := null;

  if v_ped.estado = 'cancelado' then
    if new.origen = 'panel' then
      null;  -- el panel adjunta en cualquier cancelado (v_pagos_tardios, 3b)
    elsif v_ped.cancelado_origen = any (case when v_vieja then array['plazo']
                                             else array['plazo','proveedor','clienta'] end)
          and v_ped.cancelado_en >= now() - make_interval(days => public._plazo('tardio_dias')::int) then
      null;  -- comprobante tardío
    else
      raise exception 'PEDIDO_CERRADO';
    end if;
  elsif v_ped.estado not in ('pendiente_pago','por_validar','preventa_anticipo') then
    raise exception 'PEDIDO_CERRADO';
  end if;

  -- §1.3: topes por pago, bajo el lock del pago.
  select count(*) filter (where c.estado_revision = 'en_revision'),
         count(*),
         count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                           and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto'),
         max(c.ronda)
    into v_en_rev, v_total, v_rech, v_ultima
    from public.comprobantes c where c.pago_id = new.pago_id;
  if v_en_rev >= public._plazo('max_en_revision')
     or v_total >= public._plazo('max_comprobantes')
     or v_rech >= public._plazo('max_rechazos') then
    raise exception 'LIMITE_COMPROBANTES';
  end if;
  -- La ronda sigue abierta mientras nada de ella se haya resuelto.
  select exists (select 1 from public.comprobantes c
                  where c.pago_id = new.pago_id and c.ronda = v_ultima
                    and c.estado_revision in ('aceptado','rechazado','archivado'))
    into v_cerrada;
  new.ronda := case when v_ultima is null then 1 when v_cerrada then v_ultima + 1 else v_ultima end;
  return new;
end;
$$;
revoke all on function public._comprobantes_antes_insertar() from public, anon, authenticated, service_role;

-- >>> liberar_reservas_vencidas · copia literal de 0036_pedido_confiable.sql:2188-2329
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
                              and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_t)) < now())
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
      -- comprobante, una aprobación o una extensión después de la búsqueda.
      if exists (select 1 from public.pagos
                  where pedido_id = r_pedido.id and estado = 'aprobado')
         or exists (select 1
                      from public.comprobantes c
                      join public.pagos pg on pg.id = c.pago_id
                     where pg.pedido_id = r_pedido.id and pg.estado = 'pendiente'
                       and pg.tipo = 'transferencia_manual'
                       and c.estado_revision = 'en_revision')
         or exists (select 1 from public.pagos
                     where pedido_id = r_pedido.id and estado = 'pendiente'
                       and vence_en >= now()) then
        continue;
      end if;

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
      perform public._encolar_aviso(r_pedido.id, 'cancelado_plazo', 'clienta',
        jsonb_strip_nulls(jsonb_build_object('tardio_hasta',
          case when r_pedido.metodo_pago <> 'mercadopago'
               then now() + make_interval(days => public._plazo('tardio_dias')::int) end)),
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

-- >>> _premisa_aviso_pedido · cuerpo literal de _premisa_aviso, 0036_pedido_confiable.sql:8351-8437
-- (la 0039 la renombró a _premisa_aviso_pedido; solo cambia el nombre).
create or replace function public._premisa_aviso_pedido(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  v_pg     public.pagos;
  v_hoy    date := (now() at time zone 'America/Mexico_City')::date;
begin
  if p_aviso.pedido_id is not null then
    select pe.estado into v_estado from public.pedidos pe where pe.id = p_aviso.pedido_id;
    if v_estado is null then return false; end if;
    if p_aviso.tipo = 'cancelado' and v_estado <> 'cancelado' then return false; end if;
    -- Pedido cancelado: no salen los avisos que no son de cancelación.
    if v_estado = 'cancelado' and p_aviso.tipo = any (array[
         'pedido_recibido','tienda_pedido_nuevo','recordatorio_pago','comprobante_recibido',
         'tienda_comprobante','plazo_extendido','apartado','pago_verificado','preventa_liquidada',
         'pago_recibido_contra_entrega','pedido_reactivado','preparando','enviado','guia_actualizada',
         'en_camino','entregado','entregado_contra_entrega','preventa_llego','preventa_llego_pagada',
         'recordatorio_liquidar','gracia_liquidar','envio_extra_pendiente','existencia_enviada',
         'mixto_atrasado','preventa_vencida_envio']) then
      return false;
    end if;
    -- Reversa de la pena (n.º 23): el pedido volvió a preventa_anticipo antes de que saliera el
    -- aviso de vencimiento; decirle «venció» a quien ya la recuperó sería falso.
    if p_aviso.tipo in ('preventa_vencida', 'preventa_vencida_envio') and v_estado = 'preventa_anticipo' then
      return false;
    end if;
  end if;

  -- registrar_acceso_aviso (3c) valida el hash solo en el primer registro: si el enlace propio de
  -- este aviso ya se revocó (rotación o corrección de correo), el reintento llevaría un enlace muerto.
  if exists (select 1 from public.pedido_accesos pa
              where pa.aviso_id = p_aviso.id and pa.revocado_en is not null) then
    return false;
  end if;

  if p_aviso.tipo in ('recordatorio_pago', 'recordatorio_liquidar', 'gracia_liquidar') then
    select * into v_pg from public.pagos where id = (p_aviso.datos->>'pago_id')::uuid;
    if v_pg.id is null or v_pg.estado <> 'pendiente' or v_pg.cerrado_en is not null
       or v_pg.vence_en is null
       or exists (select 1 from public.comprobantes c
                   where c.pago_id = v_pg.id and c.estado_revision = 'en_revision') then
      return false;
    end if;
    if p_aviso.tipo = 'gracia_liquidar' then
      return now() < v_pg.vence_en + make_interval(days => public._plazo('gracia_liquidar_dias')::int);
    end if;
    -- El recordatorio es del plazo con el que se encoló (rec:<pago>:<epoch>).
    return v_pg.vence_en > now()
       and extract(epoch from v_pg.vence_en)::bigint::text = split_part(p_aviso.clave_idem, ':', 3);
  elsif p_aviso.tipo = 'mixto_atrasado' then
    return exists (select 1 from public.pedidos pe
                    where pe.id = p_aviso.pedido_id and pe.estado = 'preventa_anticipo'
                      and pe.existencia_lista_envio_en is null and pe.existencia_enviada_en is null);
  elsif p_aviso.tipo in ('compensacion_ofrecida', 'compensacion_recordatorio') then
    return exists (select 1 from public.compensaciones c
                    where c.id = (p_aviso.datos->>'compensacion_id')::uuid
                      and c.estado = 'esperando_eleccion')
       -- Lo de existencia ya enviado + revocación: la oferta del envío que no se prestó nace en la
       -- misma transacción que cancelaste_tu_compra y ese correo ya lleva las dos compensaciones.
       and not (p_aviso.tipo = 'compensacion_ofrecida'
                and exists (select 1 from public.compensaciones c
                             where c.id = (p_aviso.datos->>'compensacion_id')::uuid
                               and c.causa = 'envio_no_prestado')
                and exists (select 1 from public.avisos o
                             where o.pedido_id = p_aviso.pedido_id and o.tipo = 'cancelaste_tu_compra'
                               and o.creado_en = p_aviso.creado_en and o.descartado_en is null));
  elsif p_aviso.tipo = 'preventa_llego' then
    -- «Ya le avisé» (3d) encola llego:<pago>:wa<epoch> aunque llego:<pago> siga en cola: sale un
    -- solo «¡Llegó!». El recorrido llego:<pago>:r<n> pasa cuando el anterior rebotó o se descartó.
    return not exists (select 1 from public.avisos o
                        where o.tipo = 'preventa_llego' and o.id < p_aviso.id
                          and o.datos->>'pago_id' = p_aviso.datos->>'pago_id'
                          and o.descartado_en is null and o.rebotado_en is null);
  elsif p_aviso.tipo = 'saldo_por_vencer' then
    return exists (select 1 from public.saldos_a_favor s
                    where s.id = (p_aviso.datos->>'saldo_id')::uuid
                      and s.monto > 0 and s.estado = 'disponible' and s.expira_en >= v_hoy);
  end if;
  return true;
end;
$$;
revoke all on function public._premisa_aviso_pedido(public.avisos) from public, anon, authenticated, service_role;

-- >>> mi_pedido · copia literal de 0036_pedido_confiable.sql:4240-4442 (sin el
-- faltante de cada ronda previa que agregó la 0047 §9)
create or replace function public.mi_pedido(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc              record;
  v_p                public.pedidos%rowtype;
  v_pago             public.pagos%rowtype;
  v_sub              record;
  v_tipo             text;
  v_paso             text;
  v_puede_subir      boolean := false;
  v_puede_reemplazar boolean := false;
  v_motivo           text;
  v_en_revision      int := 0;
  v_rech             int := 0;
  v_pago_json        jsonb;
  v_banco            jsonb;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return null;
  end if;
  select * into v_p from public.pedidos pe where pe.id = v_acc.pedido_id;

  select case
           when v_p.metodo_pago = 'contra_entrega' then 'contra_entrega'
           when count(*) filter (where i.es_preventa) = 0 then 'contado'
           when count(*) filter (where not i.es_preventa) = 0 then 'preventa'
           else 'mixto'
         end
    into v_tipo
    from public.pedido_items i
   where i.pedido_id = v_p.id;

  select * into v_pago from public.pagos pg where pg.id = public._pago_vigente(v_p.id);
  if v_pago.id is not null then
    select * into v_sub from public._pago_subible(v_p.id);
    select count(*) filter (where c.estado_revision = 'en_revision'),
           count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                             and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto')
      into v_en_revision, v_rech
      from public.comprobantes c
     where c.pago_id = v_pago.id;
    v_puede_subir := v_sub.pago_id is not distinct from v_pago.id and v_sub.motivo is null
                     and v_en_revision < public._plazo('max_en_revision');
    v_puede_reemplazar := v_sub.pago_id is not distinct from v_pago.id and v_sub.motivo is null
                          and exists (select 1 from public.comprobantes c
                                       where c.pago_id = v_pago.id and c.estado_revision = 'en_revision'
                                         and public._comprobante_propio(c.id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid));
    v_motivo := case when v_puede_subir then null else coalesce(v_sub.motivo, 'LIMITE_COMPROBANTES') end;
    v_pago_json := jsonb_build_object(
      'concepto', v_pago.concepto,
      'tipo', v_pago.tipo,
      'monto', v_pago.monto,
      'vence_en', v_pago.vence_en,
      'puede_subir', v_puede_subir,
      'motivo_no_subir', v_motivo,
      'puede_reemplazar', v_puede_reemplazar,
      'intentos_restantes', greatest(public._plazo('max_rechazos')::int - v_rech, 0),
      'ronda', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', case when r.propio then r.id end,
                 'subido_en', r.subido_en,
                 'estado', r.estado_revision,
                 'propio', r.propio) order by r.subido_en, r.id)
          from (select c.id, c.subido_en, c.estado_revision,
                       public._comprobante_propio(c.id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid) as propio
                  from public.comprobantes c
                 where c.pago_id = v_pago.id and c.estado_revision = 'en_revision') r), '[]'::jsonb),
      'rondas_previas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'ronda', r.ronda,
                 'estado', r.estado,
                 'motivo_rechazo', r.motivo_rechazo,
                 'revisado_en', r.revisado_en) order by r.ronda)
          from (select c.ronda,
                       (array_agg(c.estado_revision order by c.revisado_en desc nulls last))[1] as estado,
                       max(c.motivo_rechazo) as motivo_rechazo,
                       max(c.revisado_en) as revisado_en
                  from public.comprobantes c
                 where c.pago_id = v_pago.id
                   and c.estado_revision in ('rechazado', 'archivado', 'aceptado')
                 group by c.ronda) r), '[]'::jsonb));
  end if;

  if v_puede_subir then
    v_banco := public._config('datos_bancarios');
    v_banco := jsonb_build_object('banco', v_banco->>'banco', 'clabe', v_banco->>'clabe',
                                  'titular', v_banco->>'titular');
  end if;

  -- Paso de la clienta (spec §1.6).
  v_paso := case v_p.estado
    when 'cancelado' then 'cancelado'
    when 'entregado' then 'entregado'
    when 'enviado' then 'enviado'
    when 'en_reparto' then 'enviado'
    when 'en_preparacion' then 'preparando'
    when 'pagado' then 'pago_verificado'
    when 'por_validar' then 'comprobante_recibido'
    when 'preventa_anticipo' then
      case when v_p.preventa_lista_en is null then 'apartado'
           when v_pago.id is null or v_pago.concepto <> 'saldo' then 'apartado'
           when v_pago.vence_en is null then 'llego'
           when v_pago.vence_en > now() then 'liquidar'
           else 'liquidar_vencido' end
    when 'pendiente_pago' then
      case when v_p.metodo_pago = 'contra_entrega' then 'pagas_al_recibir'
           when v_pago.id is not null and v_pago.concepto in ('completo', 'anticipo') then 'esperando_pago'
           else 'pago_no_aceptado' end
  end;

  return jsonb_build_object(
    'numero', v_p.numero,
    'estado', v_p.estado,
    'paso', v_paso,
    'tipo', v_tipo,
    'metodo_pago', v_p.metodo_pago,
    'creado_en', v_p.creado_en,
    'linea', coalesce((
      select jsonb_agg(jsonb_build_object('paso', e.paso, 'fecha', e.fecha) order by e.fecha, e.orden)
        from (select 'creado'::text as paso, v_p.creado_en as fecha, 0::bigint as orden
              union all
              select a.datos_despues->>'estado', a.creado_en, a.id
                from public.auditoria_pedidos a
               where a.tabla = 'pedidos' and a.registro_id = v_p.id and a.accion = 'UPDATE'
                 and a.datos_antes->>'estado' is distinct from a.datos_despues->>'estado'
              union all
              select 'llego', v_p.preventa_lista_en, 0
               where v_p.preventa_lista_en is not null) e), '[]'::jsonb),
    'renglones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id,
               'producto_nombre', i.producto_nombre,
               'variante_desc', i.variante_desc,
               'cantidad', i.cantidad,
               'precio_unitario', i.precio_unitario,
               'es_preventa', i.es_preventa,
               'anticipo_monto', i.anticipo_monto,
               'saldo_monto', i.saldo_monto,
               'llegada_prometida', i.llegada_prometida,
               'llegada_registrada_en', i.llegada_registrada_en,
               'cancelado_en', i.cancelado_en,
               'cancelacion_causa', i.cancelacion_causa,
               'detalles_empaque', i.detalles_empaque) order by i.producto_nombre, i.id)
        from public.pedido_items i
       where i.pedido_id = v_p.id), '[]'::jsonb),
    'totales', jsonb_build_object(
      'subtotal', v_p.subtotal,
      'descuento', v_p.descuento,
      'envio', v_p.envio_costo,
      'total', v_p.total,
      'saldo_aplicado', v_p.saldo_aplicado,
      'pagado', (select coalesce(sum(coalesce(pg.monto_recibido, pg.monto)), 0)
                   from public.pagos pg
                  where pg.pedido_id = v_p.id and pg.estado = 'aprobado'),
      'por_pagar_ahora', case when v_pago.id is not null and (v_p.estado <> 'cancelado' or v_puede_subir)
                              then v_pago.monto else 0 end),
    'pago', v_pago_json,
    'datos_bancarios', v_banco,
    'envio', jsonb_build_object(
      'destinatario', v_p.direccion_envio->>'nombre_destinatario',
      'calle', case when v_acc.por_sesion then v_p.direccion_envio->>'calle' end,
      'colonia', v_p.direccion_envio->>'colonia',
      'ciudad', v_p.direccion_envio->>'ciudad',
      'cp', v_p.direccion_envio->>'cp',
      'punto_entrega', v_p.direccion_envio->>'punto_entrega',
      'paqueteria', v_p.paqueteria,
      'guia', v_p.guia_tracking,
      'guia_existencia', v_p.guia_existencia),
    'cancelacion', case when v_p.estado = 'cancelado' then jsonb_build_object(
      'motivo', v_p.motivo_cancelacion,
      'cancelado_en', v_p.cancelado_en,
      'origen', v_p.cancelado_origen,
      'tardio_hasta', case when v_p.cancelado_origen in ('plazo', 'proveedor', 'clienta')
                           then v_p.cancelado_en + make_interval(days => public._plazo('tardio_dias')::int) end)
      end,
    'compensaciones', public._mi_pedido_compensaciones(v_p.id, v_acc.por_sesion),
    'cancelar', public._mi_pedido_cancelacion(v_p.id),
    'mixto_atrasado', public._mi_pedido_mixto(v_p.id),
    'terminos', jsonb_build_object('version', v_p.version_terminos, 'aceptados_en', v_p.acepto_terminos_en),
    -- A.3: la regla efectiva (la misma de _regla_no_liquidada_efectiva, 3f): «o pierdes tu anticipo» solo en retener.
    'regla_no_liquidada', case
      when coalesce((select tv.incluye_pena_l2 from public.terminos_versiones tv
                     where tv.version = v_p.version_terminos), false)
        then case when v_p.regla_no_liquidada = 'retener' and v_p.acepto_pena_preventa_en is not null
                  then 'retener' else 'saldo_a_favor' end
      else coalesce(public._config('preventa_no_liquidada_legado') #>> '{}', 'saldo_a_favor')
    end,
    'contacto', jsonb_build_object(
      'correo_enmascarado', public._enmascarar_correo(v_p.email),
      'telefono_ultimos4', nullif(right(regexp_replace(coalesce(v_p.telefono, ''), '[^0-9]', '', 'g'), 4), ''),
      'horario', public._config('horario_atencion')->>'texto'),
    'por_sesion', coalesce(v_acc.por_sesion, false));
end;
$$;
revoke all on function public.mi_pedido(text, text, uuid) from public, anon, authenticated;
grant execute on function public.mi_pedido(text, text, uuid) to service_role;

-- >>> v_pagos_esperando · copia literal de 0036_pedido_confiable.sql:2002-2026,
-- con los permisos de 2028-2033 (solo los de esta vista).
drop view if exists public.v_pagos_esperando;
create view public.v_pagos_esperando with (security_invoker = on) as
select pg.id as pago_id,
       pe.id as pedido_id, pe.numero, pe.email, pe.telefono,
       pe.direccion_envio->>'nombre_destinatario' as destinatario,
       pe.es_invitado, pe.estado as pedido_estado, pe.total, pe.metodo_pago,
       pg.tipo, pg.concepto, pg.monto, pg.vence_en, pg.recordatorio_en,
       (pg.vence_en is null) as esperando_aviso,
       (select c.motivo_rechazo
          from public.comprobantes c
         where c.pago_id = pg.id and c.estado_revision = 'rechazado'
         order by c.revisado_en desc nulls last
         limit 1) as ultimo_rechazo,
       (select count(distinct c2.ronda)::int
          from public.comprobantes c2
         where c2.pago_id = pg.id and c2.estado_revision = 'rechazado'
           and coalesce(c2.tipo_rechazo, 'otro') <> 'monto_incompleto') as rondas_rechazadas
  from public.pagos pg
  join public.pedidos pe on pe.id = pg.pedido_id
 where pg.estado = 'pendiente'
   and pg.cerrado_en is null
   and ((pe.estado = 'pendiente_pago' and pg.concepto in ('completo', 'anticipo'))
        or (pe.estado = 'preventa_anticipo' and pg.concepto in ('saldo', 'envio_extra')))
   and not exists (select 1 from public.comprobantes c
                    where c.pago_id = pg.id and c.estado_revision = 'en_revision')
   and public.es_personal('{administradora,auxiliar}');
revoke all on public.v_pagos_esperando from public, anon, authenticated;
grant select on public.v_pagos_esperando to authenticated;

-- >>> adjuntar_comprobante_panel · copia literal de 0036_pedido_confiable.sql:2949-3017
create or replace function public.adjuntar_comprobante_panel(
  p_pago_id uuid,
  p_ruta text,
  p_nota text,
  p_sha256 text,
  p_fecha_transferencia date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago  record;
  v_id    uuid;
  v_dueno uuid;
  v_ronda smallint;
  v_pena  jsonb;
  v_ruta  text := nullif(btrim(coalesce(p_ruta, '')), '');
  v_nota  text := nullif(btrim(coalesce(p_nota, '')), '');
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if (v_ruta is null and char_length(coalesce(v_nota, '')) < 5)
     or char_length(coalesce(v_nota, '')) > 500
     or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_fecha_transferencia > (now() at time zone 'America/Mexico_City')::date then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_ruta like '/%' or v_ruta like '%..%' or char_length(v_ruta) > 300 then
    raise exception 'RUTA_INVALIDA';
  end if;

  -- Locks (§3.1): pago → pedido; el trigger BEFORE de 3a los vuelve a tomar en el mismo orden.
  select id, pedido_id, tipo, estado, cerrado_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  perform 1 from public.pedidos where id = v_pago.pedido_id for update;

  -- Idempotencia por ruta (uq_comprobantes_archivo).
  if v_ruta is not null then
    select id, pago_id into v_id, v_dueno from public.comprobantes where archivo_url = v_ruta;
    if found then
      if v_dueno <> p_pago_id then raise exception 'RUTA_INVALIDA'; end if;
      return jsonb_build_object('ok', true, 'ya_registrado', true, 'comprobante_id', v_id);
    end if;
  end if;
  if v_pago.estado <> 'pendiente' then raise exception 'PAGO_NO_PENDIENTE'; end if;

  -- Un pago cerrado (saldo de una preventa vencida, A.3) solo acepta el
  -- comprobante si 3d revierte la pena y lo reabre.
  if v_pago.cerrado_en is not null then
    v_pena := public._revertir_pena_preventa(p_pago_id, p_fecha_transferencia);
  end if;

  update public.pagos
     set fecha_transferencia = coalesce(p_fecha_transferencia, fecha_transferencia)
   where id = p_pago_id;

  perform set_config('saskesita.via_rpc', 'on', true);
  insert into public.comprobantes(pago_id, archivo_url, origen, subido_por, sha256, nota)
  values (p_pago_id, v_ruta, 'panel', auth.uid(), p_sha256, v_nota)
  returning id, ronda into v_id, v_ronda;
  perform set_config('saskesita.via_rpc', 'off', true);

  return jsonb_build_object('ok', true, 'comprobante_id', v_id, 'ronda', v_ronda, 'pena', v_pena);
end;
$$;
revoke all on function public.adjuntar_comprobante_panel(uuid, text, text, text, date) from public, anon, authenticated;
grant execute on function public.adjuntar_comprobante_panel(uuid, text, text, text, date) to authenticated;

-- >>> Lo que creó la 0047. Ya nada lo llama: las 8 de arriba y la vista son las de antes.
drop function if exists public.registrar_clienta_escribio(uuid, timestamptz, text);
drop function if exists public._pago_sin_subida(uuid);
drop function if exists public._regla_vencida_aplicada(uuid);
drop function if exists public._preventa_caida(uuid);
drop function if exists public._limite_saldo_vencido(uuid);
alter table public.pagos drop column if exists clienta_escribio_en;
update public.configuracion
   set valor = valor - 'sin_intentos_espera_horas'
 where clave = 'plazos' and valor ? 'sin_intentos_espera_horas';

notify pgrst, 'reload schema';
commit;
