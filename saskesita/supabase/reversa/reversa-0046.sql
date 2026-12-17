-- ============================================================================
-- Reversa de 0046_checkout_precios_saldo.sql (plan «antes de encender», B2).
-- Restaura la definición que era vigente ANTES de la 0046 (copia literal, con
-- los mismos revoke) de las 7 funciones que la 0046 redefine:
-- - crear_pedido (0040:193-455): sin PRECIO_CAMBIO, sin TELEFONO_REQUERIDO y
--   sin anotar el saldo usado. Sin revoke ni grant: create or replace conserva
--   el ACL (con la tienda apagada, anon, authenticated y service_role).
-- - reponer_credito_pedido (0034:642-672).
-- - _emitir_credito (0036:1297-1360), _caida_total (0036:2472-2514),
--   _cancelar_pedido_interno (0036:6423-6515), _aplicar_eleccion
--   (0036:7369-7570) y mantenimiento_diario (0036:9094-9138).
-- Y quita lo que la 0046 creó: el trigger trg_productos_pais_activo y su
-- función, _reponer_saldo_usado, _asignar_saldo_usado y la tabla
-- saldo_consumos (con sus índices).
-- Datos: los saldos que el mantenimiento de la 0046 ya pasó a 'expirado' se
-- quedan así (ya estaban vencidos). Sin saldo_consumos, el saldo de un pedido
-- que se cae vuelve como antes de la 0046: una fila a 1 año.
-- Orden: primero se revierte el código y después esta reversa. Si la 0047 sigue
-- aplicada, no corre (la 0047 usa saldo_consumos). Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0046
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- La reversa va en orden inverso: la 0047 (B3) se revierte antes.
  if to_regprocedure('public._pago_sin_subida(uuid)') is not null then
    raise exception 'La 0047 sigue aplicada (_pago_sin_subida): corre antes reversa-0047.sql';
  end if;
end $$;

-- >>> crear_pedido · copia literal de 0040_preventas_de_primera.sql:193-455
create or replace function public.crear_pedido(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(payload->>'email','')));
  v_nombre text := trim(coalesce(payload->>'nombre',''));
  v_telefono text := nullif(trim(coalesce(payload->>'telefono','')),'');
  v_direccion jsonb := payload->'direccion';
  v_items jsonb := payload->'items';
  v_paqueteria paqueteria; v_metodo metodo_pago; v_item jsonb;
  v_variante_id uuid; v_cantidad int; v_precio numeric; v_prod record;
  v_item_total numeric; v_anticipo numeric; v_saldo numeric;
  v_subtotal numeric := 0; v_saldo_total numeric := 0; v_envio numeric := 0;
  v_total numeric := 0; v_a_pagar numeric := 0; v_tiene_preventa boolean := false;
  v_umbral numeric; v_numero text; v_pedido_id uuid; v_estado estado_pedido;
  -- 0036 (b): con service_role el uid lo manda el servidor (sesión verificada
  -- con auth.getUser()); con anon o authenticated, el de la propia sesión.
  v_uid uuid := case when auth.role() = 'service_role'
                     then nullif(payload->>'auth_uid','')::uuid
                     else auth.uid() end;
  v_cliente_id uuid; v_puntos int;
  v_usar_saldo boolean := coalesce((payload->>'usar_saldo')::boolean, false);
  v_saldo_aplicado numeric := 0; r_saldo record;
  v_cp text := trim(coalesce(v_direccion->>'cp',''));
  v_stock_actual int; v_stock_reservado int;
  v_codigo_cupon text; v_cupon cupones%rowtype; v_descuento numeric := 0; v_cupon_id uuid;
  v_piezas_total int := 0; v_sin_pago int; v_abiertos int; v_vistas uuid[] := '{}';
  -- 0036
  v_hoy date := (now() at time zone 'America/Mexico_City')::date;
  v_minimo numeric;
  v_activo boolean := coalesce((public._config('pedido_confiable')->>'activo')::boolean, false);
  v_regla text := public._config('preventa_no_liquidada') #>> '{}';
  v_pena_tope text := public._config('plazos')->>'pena_preventa_tope';
  v_version text;
  v_acepta_terminos boolean := coalesce((payload->>'acepta_terminos')::boolean, false);
  v_acepta_pena boolean := coalesce((payload->>'acepta_pena_preventa')::boolean, false);
  v_pago_id uuid; v_vence timestamptz; v_token text;
begin
  -- 0036 (j): los avisos de creación son específicos; el genérico por cambio
  -- de estado (3f) no se dispara en esta transacción.
  perform set_config('saskesita.aviso_especifico', 'on', true);

  -- 0036 (c): mismo patrón que REGEX_CORREO (src/lib/validacion.ts:13).
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'EMAIL_INVALIDO'; end if;
  if v_nombre = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'CARRITO_VACIO'; end if;
  if jsonb_array_length(v_items) > 20 then raise exception 'LIMITE_PIEZAS_EXCEDIDO'; end if;
  -- 0036 (a): cada variante_id debe ser un uuid antes de ordenar por él.
  if exists (select 1 from jsonb_array_elements(v_items) x
              where coalesce(x.value->>'variante_id', '')
                    !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'VARIANTE_INEXISTENTE';
  end if;
  if not public.consumir_rate_limit('pedido:' || v_email, 10, 600) then
    raise exception 'DEMASIADOS_INTENTOS';
  end if;
  begin v_paqueteria := (payload->>'paqueteria')::paqueteria; exception when others then raise exception 'PAQUETERIA_INVALIDA'; end;
  begin v_metodo := (payload->>'metodo_pago')::metodo_pago; exception when others then raise exception 'METODO_INVALIDO'; end;
  -- 0036 (f): Mercado Pago solo con su bandera (cierra T3; mapa §2.3). El
  -- SPEI automático no está implementado.
  if v_metodo = 'spei_auto'
     or (v_metodo = 'mercadopago'
         and not coalesce((public._config('mercadopago')->>'activo')::boolean, false)) then
    raise exception 'METODO_NO_DISPONIBLE';
  end if;
  if v_direccion is null or coalesce(v_direccion->>'calle','') = '' or coalesce(v_direccion->>'ciudad','') = '' or coalesce(v_direccion->>'cp','') = '' then raise exception 'DIRECCION_REQUERIDA'; end if;
  if coalesce(v_direccion->>'nombre_destinatario','') = '' then v_direccion := jsonb_set(v_direccion, '{nombre_destinatario}', to_jsonb(v_nombre)); end if;

  if v_metodo = 'contra_entrega' and v_cp !~ '^39[3-9]\d{2}$' then
    raise exception 'CONTRA_ENTREGA_FUERA_ZONA';
  end if;

  if v_uid is not null then select id into v_cliente_id from clientes where auth_user_id = v_uid limit 1; end if;

  -- 0036 (e): topes por correo o teléfono, por estado (COH-39).
  -- consumir_rate_limit (arriba) va ANTES de este count: serializa las llamadas con el mismo correo. No moverlo.
  select count(*) filter (where p.estado = 'pendiente_pago'), count(*)
    into v_sin_pago, v_abiertos
    from pedidos p
   where p.estado in ('pendiente_pago','por_validar','preventa_anticipo')
     and (lower(p.email) = v_email
          or (v_telefono is not null and p.telefono = v_telefono));
  if v_sin_pago >= 3 then raise exception 'DEMASIADOS_PEDIDOS_SIN_PAGO'; end if;
  if v_abiertos >= 6 then raise exception 'DEMASIADOS_PEDIDOS_ABIERTOS'; end if;

  -- 0036 (f2): la versión vigente sale de la BD, nunca del payload (A.3).
  select tv.version into v_version from terminos_versiones tv
   order by tv.publicado_en desc, string_to_array(tv.version, '.')::int[] desc limit 1;

  v_numero := 'SK-' || lpad(nextval('pedido_numero_seq')::text, 5, '0');
  insert into pedidos(numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio,
                      regla_no_liquidada, pena_tope, version_terminos)
  values (v_numero, v_cliente_id, v_cliente_id is null, v_email, v_telefono, 'pendiente_pago', 0, 0, 0, v_metodo, v_paqueteria, v_direccion,
          v_regla, v_pena_tope, v_version)
  returning id into v_pedido_id;

  -- 0036 (a): renglones en orden de variante_id (orden de locks del inventario, §3.1).
  -- Fase 5 (spec preventas §2): cierre, cupo y límite; bloquea los productos de preventa por id asc.
  perform public._apartar_preventas(v_items, v_email, v_telefono);
  for v_item in select x.value from jsonb_array_elements(v_items) x order by (x.value->>'variante_id')::uuid
  loop
    v_variante_id := (v_item->>'variante_id')::uuid;
    if v_variante_id = any(v_vistas) then raise exception 'VARIANTE_DUPLICADA'; end if;
    v_vistas := v_vistas || v_variante_id;
    v_cantidad := greatest(1, coalesce((v_item->>'cantidad')::int, 1));
    if v_cantidad > 99 then raise exception 'CANTIDAD_EXCEDIDA'; end if;
    v_piezas_total := v_piezas_total + v_cantidad;
    if v_piezas_total > 20 then raise exception 'LIMITE_PIEZAS_EXCEDIDO'; end if;
    select p.nombre as nombre, p.precio_base as precio_base, p.es_preventa as es_preventa, p.anticipo_pct as anticipo_pct,
           p.anticipo_minimo_monto as anticipo_minimo_monto, p.fecha_estimada_llegada as fecha_estimada_llegada, p.estado as estado,
           v.precio_override as precio_override, v.talla as talla, v.color as color, v.detalles_empaque as detalles_empaque,
           coalesce(i.stock_actual, 0) as stock
    into v_prod from variantes v join productos p on p.id = v.producto_id left join inventario i on i.variante_id = v.id
    where v.id = v_variante_id and v.activo = true;
    if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;
    if v_prod.estado <> 'activo' then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
    v_precio := coalesce(v_prod.precio_override, v_prod.precio_base);

    if not v_prod.es_preventa then
      select stock_actual, stock_reservado
        into v_stock_actual, v_stock_reservado
        from inventario where variante_id = v_variante_id
        for update;
      if not found then raise exception 'SIN_STOCK'; end if;
      if (v_stock_actual - v_stock_reservado) < v_cantidad then raise exception 'SIN_STOCK'; end if;
      update inventario
        set stock_reservado = stock_reservado + v_cantidad, actualizado_en = now()
        where variante_id = v_variante_id;
    end if;

    v_item_total := v_precio * v_cantidad; v_subtotal := v_subtotal + v_item_total;
    if v_prod.es_preventa then
      v_tiene_preventa := true;
      -- 0036 (d): ninguna preventa sin fecha estimada (A.5, RL-14).
      if v_prod.fecha_estimada_llegada is null then raise exception 'PREVENTA_SIN_FECHA'; end if;
      v_minimo := case when v_prod.anticipo_minimo_monto is not null
                       then least(round(v_prod.anticipo_minimo_monto * v_cantidad, 2), v_item_total)
                       else round(v_item_total * coalesce(v_prod.anticipo_pct, 100) / 100.0, 2) end;
      -- 0036 (d): el anticipo viaja en pesos con centavos; null = el mínimo (§9.1).
      if jsonb_typeof(coalesce(v_item->'anticipo', 'null'::jsonb)) = 'null' then
        v_anticipo := v_minimo;
      elsif jsonb_typeof(v_item->'anticipo') <> 'number' then
        raise exception 'ANTICIPO_INVALIDO';
      else
        v_anticipo := (v_item->>'anticipo')::numeric;
        if v_anticipo <> round(v_anticipo, 2) then raise exception 'ANTICIPO_INVALIDO'; end if;
        if v_anticipo < v_minimo or v_anticipo > v_item_total then raise exception 'ANTICIPO_FUERA_DE_RANGO'; end if;
      end if;
      v_saldo := v_item_total - v_anticipo;
    else v_anticipo := v_item_total; v_saldo := 0; v_minimo := null; end if;
    v_saldo_total := v_saldo_total + v_saldo;
    insert into pedido_items(pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto,
                             anticipo_minimo, detalles_empaque, llegada_prometida)
    values (v_pedido_id, v_variante_id, v_prod.nombre, nullif(concat_ws(' · ', v_prod.talla, v_prod.color), ''), v_precio, v_cantidad, v_prod.es_preventa, v_anticipo, v_saldo,
            -- 0036 (d): llegada prometida = fin del mes estimado, nunca antes de hoy (COH-16).
            v_minimo, v_prod.detalles_empaque,
            case when v_prod.es_preventa then greatest(public._fin_de_mes(v_prod.fecha_estimada_llegada), v_hoy) end);
  end loop;

  if v_tiene_preventa and v_metodo = 'contra_entrega' then
    raise exception 'PREVENTA_SIN_CONTRA_ENTREGA';
  end if;

  v_codigo_cupon := upper(nullif(btrim(coalesce(payload->>'cupon','')), ''));
  if v_codigo_cupon is not null then
    if v_tiene_preventa then raise exception 'CUPON_NO_APLICA_PREVENTA'; end if;
    select * into v_cupon from cupones where upper(codigo) = v_codigo_cupon for update;
    if not found or not v_cupon.activo then raise exception 'CUPON_INVALIDO'; end if;
    if v_cupon.expira_en is not null and v_cupon.expira_en < current_date then raise exception 'CUPON_EXPIRADO'; end if;
    if v_cupon.usos_maximos is not null and v_cupon.usos_actuales >= v_cupon.usos_maximos then raise exception 'CUPON_AGOTADO'; end if;
    if v_subtotal < coalesce(v_cupon.minimo_compra, 0) then raise exception 'CUPON_MINIMO_NO_ALCANZADO'; end if;
    if v_cupon.tipo = 'porcentaje' then
      v_descuento := round(v_subtotal * coalesce(v_cupon.valor, 0) / 100.0, 2);
    else
      v_descuento := least(coalesce(v_cupon.valor, 0), v_subtotal);
    end if;
    update cupones set usos_actuales = usos_actuales + 1 where id = v_cupon.id;
    v_cupon_id := v_cupon.id;
  end if;

  -- 0036 (A.5, decisión 8): tarifa por piezas de todo el pedido; el umbral de
  -- envío gratis sigue igual y la contra entrega en Acapulco no paga envío.
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  -- _tarifa_envio devuelve null si la paquetería no tiene tarifa: 0, como 0034.
  v_envio := coalesce(public._tarifa_envio(v_paqueteria, v_piezas_total), 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) or v_metodo = 'contra_entrega' then v_envio := 0; end if;
  v_total := v_subtotal - v_descuento + v_envio; v_a_pagar := v_total - v_saldo_total;
  -- 0036 (f): toda compra nace esperando su pago (T1; la transferencia ya no
  -- nace en por_validar, 0034:220).
  v_estado := 'pendiente_pago';

  -- 0036 (f2): con la tienda activa, casillas de términos y de la pena (A.3).
  if v_activo and not v_acepta_terminos then raise exception 'FALTA_ACEPTAR_TERMINOS'; end if;
  if v_activo and v_regla = 'retener' and v_saldo_total > 0 and not v_acepta_pena then
    raise exception 'FALTA_ACEPTAR_PENA_PREVENTA';
  end if;

  if v_cliente_id is not null and v_usar_saldo and v_a_pagar > 0 then
    -- 0036 (A.5, decisión 5): solo saldo vigente, primero el que vence antes.
    for r_saldo in select id, monto from saldos_a_favor
        where cliente_id = v_cliente_id and estado = 'disponible'
          and (expira_en is null or expira_en >= v_hoy)
        order by expira_en nulls last, creado_en, id
        for update
    loop
      exit when v_saldo_aplicado >= v_a_pagar;
      if r_saldo.monto <= (v_a_pagar - v_saldo_aplicado) then
        update saldos_a_favor set estado = 'usado' where id = r_saldo.id;
        v_saldo_aplicado := v_saldo_aplicado + r_saldo.monto;
      else
        update saldos_a_favor set monto = monto - (v_a_pagar - v_saldo_aplicado) where id = r_saldo.id;
        v_saldo_aplicado := v_a_pagar;
      end if;
    end loop;
    v_a_pagar := v_a_pagar - v_saldo_aplicado;
  end if;

  update pedidos set subtotal = v_subtotal, envio_costo = v_envio, total = v_total, estado = v_estado,
    descuento = v_descuento, cupon_id = v_cupon_id, saldo_aplicado = v_saldo_aplicado,
    -- 0036 (f2): en la ventana de compatibilidad (tienda apagada) quedan null.
    acepto_terminos_en = case when v_activo and v_acepta_terminos then now() end,
    acepto_pena_preventa_en = case when v_activo and v_acepta_pena and v_saldo_total > 0 then now() end
    where id = v_pedido_id;

  -- 0036 (g): el plazo vive en el pago y se copia de `plazos` al crearlo.
  v_vence := case v_metodo
    when 'transferencia_manual' then now() + make_interval(hours => public._plazo('transferencia_horas')::int)
    when 'contra_entrega' then public._vence_contra_entrega(now())
    when 'mercadopago' then now() + make_interval(hours => public._plazo('mercadopago_horas')::int)
  end;
  insert into pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
  values (v_pedido_id, v_metodo, v_a_pagar, 'pendiente',
          case when v_tiene_preventa then 'anticipo' else 'completo' end, v_vence)
  returning id into v_pago_id;

  -- 0036 (h): el saldo a favor cubrió todo → aprobado al crearse (T2).
  if v_a_pagar = 0 then
    perform public._aprobar_pago_sin_monto(v_pago_id);
    select estado into v_estado from pedidos where id = v_pedido_id;
  end if;

  -- 0036 (i): token del enlace privado (30 días; solo se guarda su hash).
  v_token := public._emitir_acceso(v_pedido_id, 'checkout');

  -- 0036 (j): avisos de creación (§7; caducan a las 24 h).
  perform public._encolar_aviso(v_pedido_id, 'pedido_recibido', 'clienta', '{}'::jsonb,
                                'creado:' || v_pedido_id, now() + interval '24 hours');
  perform public._encolar_aviso(v_pedido_id, 'tienda_pedido_nuevo', 'tienda', '{}'::jsonb,
                                'tienda_creado:' || v_pedido_id, now() + interval '24 hours');

  if v_cliente_id is not null then v_puntos := floor(v_subtotal / 100); end if;

  return jsonb_build_object('numero', v_numero, 'estado', v_estado, 'subtotal', v_subtotal, 'envio', v_envio, 'total', v_total,
    'descuento', v_descuento, 'cupon', v_codigo_cupon,
    'a_pagar_hoy', v_a_pagar, 'saldo_posterior', v_saldo_total, 'saldo_aplicado', v_saldo_aplicado,
    'metodo_pago', v_metodo, 'tiene_preventa', v_tiene_preventa, 'puntos_por_ganar', coalesce(v_puntos, 0),
    -- 0036
    'token', v_token, 'pago_vence_en', v_vence, 'version_terminos', v_version, 'envio_piezas', v_piezas_total);
end;
$$;

-- >>> reponer_credito_pedido · copia literal de 0034_endurecimiento_auditoria.sql:642-672
create or replace function public.reponer_credito_pedido(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid; v_saldo numeric; v_cupon uuid; v_hecho boolean; v_reembolso boolean := false;
begin
  select cliente_id, saldo_aplicado, cupon_id, credito_devuelto
    into v_cliente, v_saldo, v_cupon, v_hecho
    from public.pedidos where id = p_pedido_id;
  if v_hecho then return; end if; -- ya se devolvió: no repetir

  if coalesce(v_saldo, 0) > 0 and v_cliente is not null then
    insert into public.saldos_a_favor(cliente_id, monto, origen, estado, pedido_origen_id)
      values (v_cliente, v_saldo, 'otro', 'disponible', p_pedido_id);
    v_reembolso := true;
  end if;
  if v_cupon is not null then
    update public.cupones set usos_actuales = greatest(0, usos_actuales - 1) where id = v_cupon;
    v_reembolso := true;
  end if;
  -- Solo marcamos credito_devuelto si DE VERDAD se devolvió algo: un pedido sin
  -- crédito queda con la bandera en false y SÍ puede reactivarse (pago tardío).
  if v_reembolso then
    update public.pedidos set credito_devuelto = true where id = p_pedido_id;
  end if;
end;
$$;
revoke all on function public.reponer_credito_pedido(uuid) from public, anon, authenticated;

-- >>> _emitir_credito · copia literal de 0036_pedido_confiable.sql:1297-1360
create or replace function public._emitir_credito(p_compensacion_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c         public.compensaciones;
  v_pedido  uuid;
  v_cliente uuid;
  v_v       numeric;
  v_monto   numeric;
  v_saldo   uuid;
  v_prev    text;
begin
  select k.pedido_id into v_pedido from public.compensaciones k where k.id = p_compensacion_id;
  if v_pedido is null then
    return null;
  end if;
  perform 1 from public.pedidos where id = v_pedido for update;        -- orden: pedido → compensación
  select * into c from public.compensaciones where id = p_compensacion_id for update;
  if c.saldo_id is not null then
    return c.saldo_id;
  end if;
  if c.estado not in ('esperando_eleccion','por_transferir','credito_pendiente_cuenta') then
    return null;
  end if;

  select pe.cliente_id into v_cliente from public.pedidos pe where pe.id = c.pedido_id;
  select coalesce(sum(pi.anticipo_monto), 0) into v_v
    from public.pedido_items pi where pi.id = any (coalesce(c.pedido_item_ids, '{}'::uuid[]));
  -- El bono solo va sobre V (lo pagado por los renglones cancelados), nunca sobre el envío.
  v_monto := coalesce(c.monto_credito,
                      round(c.monto_base + least(v_v, c.monto_base) * c.bono_pct / 100, 2) + c.monto_bonificacion);

  if v_cliente is null then
    update public.compensaciones
       set estado = 'credito_pendiente_cuenta', opcion_elegida = 'credito',
           monto_credito = v_monto, actualizado_en = now()
     where id = c.id;
    return null;
  end if;

  v_prev := coalesce(current_setting('saskesita.saldo_sin_caducidad', true), '');
  if c.sin_caducidad then
    perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
  end if;
  insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
  values (v_cliente, v_monto,
          (case when c.causa = 'no_liquidado' then 'anticipo_no_liquidado' else 'otro' end)::public.origen_saldo,
          'disponible', c.pedido_id)
  returning id into v_saldo;
  perform set_config('saskesita.saldo_sin_caducidad', v_prev, true);

  update public.compensaciones
     set estado = 'credito_emitido', opcion_elegida = coalesce(opcion_elegida, 'credito'),
         monto_credito = v_monto, saldo_id = v_saldo, elegido_en = coalesce(elegido_en, now()),
         actualizado_en = now()
   where id = c.id;
  return v_saldo;
end;
$$;
revoke all on function public._emitir_credito(uuid) from public, anon, authenticated, service_role;

-- >>> _caida_total · copia literal de 0036_pedido_confiable.sql:2472-2514
create or replace function public._caida_total(p_pedido_id uuid, p_origen text, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado  public.estado_pedido;
  v_cliente uuid;
  v_cupon   uuid;
  v_b       record;
begin
  select estado, cliente_id, cupon_id into v_estado, v_cliente, v_cupon
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_estado = 'cancelado' then return; end if;

  select * into v_b from public._bolsa_caida(p_pedido_id);
  -- Con saldo ya comprometido en compensaciones (Ks > 0) o retenido por L2 (rs > 0),
  -- reponer_credito_pedido no debe devolver S completo: se marca antes y aquí se
  -- repone lo que toca.
  if v_b.ks > 0 or v_b.rs > 0 then
    update public.pedidos set credito_devuelto = true where id = p_pedido_id;
  end if;
  perform public.cancelar_pedido(p_pedido_id, p_motivo);
  -- trg_pedidos_origen_cancelacion (3a, Tarea 8) solo respeta el origen que trae
  -- el UPDATE que cancela, y cancelar_pedido (intacta) no lo trae: con sesión
  -- deja 'panel'. Se fija después, sin tocar estado (el trigger no se repite).
  update public.pedidos set cancelado_origen = p_origen
   where id = p_pedido_id and cancelado_origen is distinct from p_origen;
  if v_b.ks > 0 or v_b.rs > 0 then
    -- Lo que reponer_credito_pedido ya no hizo: el uso del cupón y S − Ks − Sr − retenido.
    if v_cupon is not null then
      update public.cupones set usos_actuales = greatest(0, usos_actuales - 1) where id = v_cupon;
    end if;
    if v_b.bs > 0 and v_cliente is not null then
      insert into public.saldos_a_favor(cliente_id, monto, origen, estado, pedido_origen_id)
      values (v_cliente, v_b.bs, 'otro', 'disponible', p_pedido_id);
    end if;
  end if;
end;
$$;
revoke all on function public._caida_total(uuid, text, text) from public, anon, authenticated, service_role;

-- >>> _cancelar_pedido_interno · copia literal de 0036_pedido_confiable.sql:6423-6515
create or replace function public._cancelar_pedido_interno(p_pedido_id uuid, p_origen text, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v          public.pedidos;
  v_sostiene boolean;
  v_parcial  boolean;
  b          record;
  r          record;
begin
  select * into v from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  if v.estado = 'cancelado' then
    return;
  end if;

  -- Como _caida_total (3b): con saldo ya comprometido en compensaciones vivas (Ks > 0) o
  -- retenido por L2 (rs > 0), reponer_credito_pedido devolvería S completo. Se marca antes y
  -- abajo se repone a mano lo que reponer ya no hará: el uso del cupón y bs = S − Ks − Sr − rs.
  -- _bolsa_caida (3b, mapa §3.2) deja además sin efecto las ofertas de retraso vivas.
  select * into b from public._bolsa_caida(p_pedido_id);
  v_parcial := (b.ks > 0 or b.rs > 0) and not v.credito_devuelto;
  if v_parcial then
    update public.pedidos set credito_devuelto = true where id = p_pedido_id;
  end if;

  -- Reserva: la regla de 0034:590-593, más la contra entrega de legado en logística sin pago (I4).
  v_sostiene := (v.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
                 or (v.metodo_pago = 'contra_entrega' and v.estado in ('en_preparacion', 'enviado', 'en_reparto')))
                and not exists (select 1 from public.pagos
                                 where pedido_id = p_pedido_id and estado in ('aprobado', 'rechazado'));
  if v_sostiene then
    for r in select variante_id, sum(cantidad)::int as cantidad
               from public.pedido_items
              where pedido_id = p_pedido_id and not es_preventa and variante_id is not null
              group by variante_id
              order by variante_id
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
  end if;

  -- Repone lo vendido (neto venta_web menos reposiciones previas), como cancelar_pedido.
  for r in
    select mi.variante_id,
           -sum(mi.delta) filter (where mi.motivo = 'venta_web')
             - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                 and mi.nota = 'reposicion_cancelacion'), 0) as a_reponer
      from public.movimientos_inventario mi
     where mi.pedido_id = p_pedido_id and mi.variante_id is not null
     group by mi.variante_id
     order by mi.variante_id
  loop
    if coalesce(r.a_reponer, 0) > 0 then
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, nota)
      values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id, 'reposicion_cancelacion');
    end if;
  end loop;

  perform public.reponer_credito_pedido(p_pedido_id);
  if v_parcial then
    if v.cupon_id is not null then
      update public.cupones set usos_actuales = greatest(0, usos_actuales - 1) where id = v.cupon_id;
    end if;
    if b.bs > 0 and v.cliente_id is not null then
      insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
      values (v.cliente_id, b.bs, 'otro', 'disponible', p_pedido_id);
    end if;
  end if;

  perform set_config('saskesita.aviso_especifico', 'on', true);
  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now(),
         cancelado_origen = p_origen
   where id = p_pedido_id;
end;
$$;
revoke all on function public._cancelar_pedido_interno(uuid, text, text) from public, anon, authenticated, service_role;

-- >>> _aplicar_eleccion · copia literal de 0036_pedido_confiable.sql:7369-7570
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
      if c.sin_caducidad then
        perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
      end if;
      insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
      values (v_cliente, c.monto_de_saldo, 'otro', 'disponible', c.pedido_id)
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
             estado = 'disponible'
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

-- >>> mantenimiento_diario · copia literal de 0036_pedido_confiable.sql:9094-9138
create or replace function public.mantenimiento_diario()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigos int; v_accesos int; v_avisos int; v_disparos int; v_clabes int; v_cron int;
begin
  delete from public.codigos_acceso where creado_en < now() - interval '30 days';
  get diagnostics v_codigos = row_count;

  -- Los accesos con comprobantes que los citan se quedan (fk de comprobantes.acceso_id).
  delete from public.pedido_accesos a
   where a.expira_en < now() - interval '180 days'
     and not exists (select 1 from public.comprobantes c where c.acceso_id = a.id);
  get diagnostics v_accesos = row_count;

  delete from public.avisos av
   where (av.enviado_en < now() - interval '180 days' or av.descartado_en < now() - interval '180 days')
     and not exists (select 1 from public.pedido_accesos a where a.aviso_id = av.id);
  get diagnostics v_avisos = row_count;

  delete from public.avisos_disparos where creado_en < now() - interval '7 days';
  get diagnostics v_disparos = row_count;

  -- CLABE: 60 días después de transferir, salvo que se haya reabierto (ya no estaría en 'transferido').
  update public.compensacion_cuentas cc set clabe = null, purgada_en = now()
    from public.compensaciones c
   where c.id = cc.compensacion_id and cc.purgada_en is null
     and c.estado = 'transferido' and c.transferido_en < now() - interval '60 days';
  get diagnostics v_clabes = row_count;

  -- pg_cron no limpia su historial y la base Free es de 500 MB.
  delete from cron.job_run_details where end_time < now() - interval '14 days';
  get diagnostics v_cron = row_count;

  -- shortcut: comprobantes y comprobantes de reembolso no se purgan; se agrega cuando el abogado
  -- y el contador fijen la conservación (§3.7, p. ej. 10 años por el art. 49 del Código de Comercio).
  return jsonb_build_object('codigos', v_codigos, 'accesos', v_accesos, 'avisos', v_avisos,
           'disparos', v_disparos, 'clabes', v_clabes, 'cron_detalles', v_cron,
           'tamano_cron_detalles', pg_size_pretty(pg_total_relation_size('cron.job_run_details')));
end;
$$;
revoke all on function public.mantenimiento_diario() from public, anon, authenticated, service_role;

-- >>> Lo que creó la 0046. Ya nada lo llama: las 7 de arriba son las de antes.
drop trigger if exists trg_productos_pais_activo on public.productos;
drop function if exists public._productos_pais_activo();
drop function if exists public._reponer_saldo_usado(uuid, uuid, numeric);
drop function if exists public._asignar_saldo_usado(uuid, numeric);
drop table if exists public.saldo_consumos;

notify pgrst, 'reload schema';
commit;
