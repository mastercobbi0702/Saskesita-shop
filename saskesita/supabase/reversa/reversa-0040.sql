-- =============================================================================
-- Reversa de 0040_preventas_de_primera.sql (fase 5). Solo si el runbook decide
-- revertir, DESPUÉS del respaldo y DESPUÉS de revertir la tienda web (la de la
-- fase 5 llama preventa_resumen y las RPC del panel).
-- Conserva columnas y CHECK (no se pierde lo capturado; sin ellos nada los lee).
-- Conserva _disparar_avisame_preventa (puede ser de la fase 4) y NO toca
-- _avisame_comprable (es de la fase 4): sin preventa_resumen, su SQL dinámico
-- devuelve false para las preventas y no se manda ningún «se abrió» ni «se
-- liberó un lugar» (cruce de planes).
-- =============================================================================
begin;
set local lock_timeout = '5s';

drop trigger if exists trg_pedido_items_en_turno on public.pedido_items;
drop trigger if exists trg_pedido_items_preventa on public.pedido_items;
drop trigger if exists trg_pedidos_preventa on public.pedidos;
drop trigger if exists trg_productos_preventa on public.productos;

-- >>> crear_pedido de la 0036 §B (copia literal, sin la línea de la fase 5)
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
  -- fase 5: bloquear aquí los productos de preventa por id asc, antes del inventario.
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
-- <<< crear_pedido

drop function if exists public.panel_fila_preventa(uuid);
drop function if exists public.panel_preventas(uuid);
drop function if exists public.cancelar_preventa_producto(uuid, text);
drop function if exists public.cambiar_fecha_estimada(uuid, date, text);
drop function if exists public.saltar_en_fila(uuid, text);
drop function if exists public.vista_previa_llegada_producto(uuid, int);
drop function if exists public.registrar_llegada_producto(uuid, int, text);
drop function if exists public._preventa_items_cambio();
drop function if exists public._preventa_pedido_cambio();
drop function if exists public._preventa_producto_cambio();
drop function if exists public._preventa_en_turno();
drop function if exists public._repartir_sin_esperar(uuid);
drop function if exists public.repartir_fila(uuid, boolean, int, text);
drop function if exists public._fila_preventa(uuid, boolean);
drop function if exists public._apartar_preventas(jsonb, text, text);
drop function if exists public.preventa_resumen(uuid[]);
drop function if exists public._apartadas_preventa(uuid, text, text);

commit;
