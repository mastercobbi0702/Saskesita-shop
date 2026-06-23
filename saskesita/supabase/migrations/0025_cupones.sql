-- ============================================================================
-- Saskesita · 0025 · Cupones de descuento con código (Lote D · requerimiento cliente)
-- - Completa el stub `cupones` con `minimo_compra` + check de `tipo`.
-- - `pedidos`: snapshot `descuento` + `cupon_id`.
-- - `previsualizar_cupon`: valida/calcula el descuento SIN consumir usos (carrito).
-- - `crear_pedido` v3: bloque de cupón ADITIVO. Sin código de cupón el cálculo
--   es IDÉNTICO a 0015. El cupón solo aplica a pedidos SIN preventa (para no
--   enredar el reparto anticipo/saldo de la preventa).
-- ============================================================================

-- 1) cupones: mínimo de compra + dominio del tipo ----------------------------
alter table cupones add column if not exists minimo_compra numeric(10,2) not null default 0;
alter table cupones drop constraint if exists cupones_tipo_chk;
alter table cupones add constraint cupones_tipo_chk
  check (tipo is null or tipo in ('porcentaje', 'monto'));
comment on column cupones.minimo_compra is
  'Subtotal mínimo para poder usar el cupón (0 = sin mínimo).';

-- 2) pedidos: descuento aplicado + cupón usado (snapshot inmutable) -----------
alter table pedidos add column if not exists descuento numeric(10,2) not null default 0;
alter table pedidos
  add column if not exists cupon_id uuid references cupones(id) on delete set null;
comment on column pedidos.descuento is
  'Descuento por cupón aplicado al subtotal (snapshot al crear el pedido).';

-- 3) Previsualización de cupón para el carrito (NO consume usos) --------------
create or replace function public.previsualizar_cupon(
  p_codigo text,
  p_subtotal numeric,
  p_tiene_preventa boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c cupones%rowtype;
  v_desc numeric;
begin
  if coalesce(p_tiene_preventa, false) then
    return jsonb_build_object('ok', false,
      'motivo', 'Los cupones no aplican a pedidos con preventa.');
  end if;

  select * into v_c from cupones
    where upper(codigo) = upper(btrim(coalesce(p_codigo, '')));

  if not found or not v_c.activo then
    return jsonb_build_object('ok', false, 'motivo', 'Cupón no válido.');
  end if;
  if v_c.expira_en is not null and v_c.expira_en < current_date then
    return jsonb_build_object('ok', false, 'motivo', 'El cupón ya expiró.');
  end if;
  if v_c.usos_maximos is not null and v_c.usos_actuales >= v_c.usos_maximos then
    return jsonb_build_object('ok', false, 'motivo', 'El cupón llegó a su límite de usos.');
  end if;
  if coalesce(p_subtotal, 0) < coalesce(v_c.minimo_compra, 0) then
    return jsonb_build_object('ok', false, 'motivo',
      'Compra mínima de $' || to_char(v_c.minimo_compra, 'FM999990.00') || ' para este cupón.');
  end if;

  if v_c.tipo = 'porcentaje' then
    v_desc := round(coalesce(p_subtotal, 0) * coalesce(v_c.valor, 0) / 100.0, 2);
  else
    v_desc := least(coalesce(v_c.valor, 0), coalesce(p_subtotal, 0));
  end if;

  return jsonb_build_object('ok', true, 'codigo', upper(v_c.codigo), 'descuento', v_desc);
end;
$$;
revoke all on function public.previsualizar_cupon(text, numeric, boolean) from public;
grant execute on function public.previsualizar_cupon(text, numeric, boolean) to anon, authenticated;

-- 4) crear_pedido v3: igual que 0015 + bloque de cupón aditivo ----------------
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
  v_tarifas jsonb; v_umbral numeric; v_numero text; v_pedido_id uuid; v_estado estado_pedido;
  v_uid uuid := auth.uid(); v_cliente_id uuid; v_puntos int;
  v_usar_saldo boolean := coalesce((payload->>'usar_saldo')::boolean, false);
  v_saldo_disp numeric; v_saldo_aplicado numeric := 0; v_restante numeric; r_saldo record;
  v_cp text := trim(coalesce(v_direccion->>'cp',''));
  v_stock_actual int; v_stock_reservado int; -- reserva: lectura con lock del inventario
  -- Cupón (0025): opcional, aditivo. Sin código, todo lo de abajo queda en 0.
  v_codigo_cupon text; v_cupon cupones%rowtype; v_descuento numeric := 0; v_cupon_id uuid;
begin
  if v_email = '' or position('@' in v_email) = 0 then raise exception 'EMAIL_INVALIDO'; end if;
  if v_nombre = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'CARRITO_VACIO'; end if;
  begin v_paqueteria := (payload->>'paqueteria')::paqueteria; exception when others then raise exception 'PAQUETERIA_INVALIDA'; end;
  begin v_metodo := (payload->>'metodo_pago')::metodo_pago; exception when others then raise exception 'METODO_INVALIDO'; end;
  if v_direccion is null or coalesce(v_direccion->>'calle','') = '' or coalesce(v_direccion->>'ciudad','') = '' or coalesce(v_direccion->>'cp','') = '' then raise exception 'DIRECCION_REQUERIDA'; end if;
  if coalesce(v_direccion->>'nombre_destinatario','') = '' then v_direccion := jsonb_set(v_direccion, '{nombre_destinatario}', to_jsonb(v_nombre)); end if;

  if v_metodo = 'contra_entrega' and v_cp !~ '^39[3-9]\d{2}$' then
    raise exception 'CONTRA_ENTREGA_FUERA_ZONA';
  end if;

  if v_uid is not null then select id into v_cliente_id from clientes where auth_user_id = v_uid limit 1; end if;

  v_numero := 'SK-' || lpad(nextval('pedido_numero_seq')::text, 5, '0');
  insert into pedidos(numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio)
  values (v_numero, v_cliente_id, v_cliente_id is null, v_email, v_telefono, 'pendiente_pago', 0, 0, 0, v_metodo, v_paqueteria, v_direccion)
  returning id into v_pedido_id;

  for v_item in select * from jsonb_array_elements(v_items)
  loop
    v_variante_id := (v_item->>'variante_id')::uuid;
    v_cantidad := greatest(1, coalesce((v_item->>'cantidad')::int, 1));
    select p.nombre as nombre, p.precio_base as precio_base, p.es_preventa as es_preventa, p.anticipo_pct as anticipo_pct, p.estado as estado,
           v.precio_override as precio_override, v.talla as talla, v.color as color, coalesce(i.stock_actual, 0) as stock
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
      v_anticipo := round(v_item_total * coalesce(v_prod.anticipo_pct, 100) / 100.0, 2);
      v_saldo := v_item_total - v_anticipo;
    else v_anticipo := v_item_total; v_saldo := 0; end if;
    v_saldo_total := v_saldo_total + v_saldo;
    insert into pedido_items(pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto)
    values (v_pedido_id, v_variante_id, v_prod.nombre, nullif(concat_ws(' · ', v_prod.talla, v_prod.color), ''), v_precio, v_cantidad, v_prod.es_preventa, v_anticipo, v_saldo);
  end loop;

  -- CUPÓN (0025): opcional y ADITIVO. Solo para pedidos SIN preventa. Valida,
  -- calcula el descuento sobre el subtotal, consume un uso (con lock) y guarda
  -- el snapshot. Sin código de cupón, v_descuento queda en 0 y nada cambia.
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

  select valor into v_tarifas from configuracion where clave = 'tarifas_envio';
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  v_envio := coalesce((v_tarifas->>(v_paqueteria::text))::numeric, 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) then v_envio := 0; end if;
  -- El descuento del cupón resta del subtotal (0 si no hubo cupón).
  v_total := v_subtotal - v_descuento + v_envio; v_a_pagar := v_total - v_saldo_total;
  if v_metodo = 'transferencia_manual' then v_estado := 'por_validar';
  elsif v_tiene_preventa then v_estado := 'preventa_anticipo'; else v_estado := 'pendiente_pago'; end if;
  update pedidos set subtotal = v_subtotal, envio_costo = v_envio, total = v_total, estado = v_estado,
    descuento = v_descuento, cupon_id = v_cupon_id where id = v_pedido_id;

  if v_cliente_id is not null and v_usar_saldo and v_a_pagar > 0 then
    select coalesce(sum(monto), 0) into v_saldo_disp from saldos_a_favor
      where cliente_id = v_cliente_id and estado = 'disponible';
    v_saldo_aplicado := least(v_saldo_disp, v_a_pagar);
    if v_saldo_aplicado > 0 then
      v_restante := v_saldo_aplicado;
      for r_saldo in select id, monto from saldos_a_favor
          where cliente_id = v_cliente_id and estado = 'disponible' order by creado_en
          for update
      loop
        exit when v_restante <= 0;
        if r_saldo.monto <= v_restante then
          update saldos_a_favor set estado = 'usado' where id = r_saldo.id;
          v_restante := v_restante - r_saldo.monto;
        else
          update saldos_a_favor set monto = monto - v_restante where id = r_saldo.id;
          v_restante := 0;
        end if;
      end loop;
      v_a_pagar := v_a_pagar - v_saldo_aplicado;
    end if;
  end if;

  insert into pagos(pedido_id, tipo, monto, estado) values (v_pedido_id, v_metodo, v_a_pagar, 'pendiente');

  if v_cliente_id is not null then
    v_puntos := floor(v_subtotal / 100);
    if v_puntos > 0 then
      insert into cuenta_puntos(cliente_id, puntos) values (v_cliente_id, v_puntos)
        on conflict (cliente_id) do update set puntos = cuenta_puntos.puntos + excluded.puntos, actualizado_en = now();
      insert into movimientos_puntos(cliente_id, delta, motivo, pedido_id) values (v_cliente_id, v_puntos, 'Compra ' || v_numero, v_pedido_id);
    end if;
  end if;

  return jsonb_build_object('numero', v_numero, 'estado', v_estado, 'subtotal', v_subtotal, 'envio', v_envio, 'total', v_total,
    'descuento', v_descuento, 'cupon', v_codigo_cupon,
    'a_pagar_hoy', v_a_pagar, 'saldo_posterior', v_saldo_total, 'saldo_aplicado', v_saldo_aplicado,
    'metodo_pago', v_metodo, 'tiene_preventa', v_tiene_preventa, 'puntos_ganados', coalesce(v_puntos, 0));
end;
$$;
revoke all on function public.crear_pedido(jsonb) from public;
grant execute on function public.crear_pedido(jsonb) to anon, authenticated;
