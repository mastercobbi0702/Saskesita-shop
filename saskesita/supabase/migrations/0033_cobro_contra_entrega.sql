-- ============================================================================
-- Saskesita · 0033 · Cobro en efectivo (contra entrega) de punta a punta
--
-- PROBLEMA: un pedido contra entrega no se podía cerrar. `validar_pago` rechaza
-- a propósito todo lo que no sea transferencia ("contra entrega se confirma por
-- otra vía"), pero esa otra vía nunca existió: el pedido se quedaba en
-- pendiente_pago y la única salida del panel era cancelarlo. Peor: la tarea de
-- 24 h (`liberar_reservas_vencidas`, activa cada hora en producción) cancelaba
-- TODO pedido en pendiente_pago con más de un día, así que cualquier contra
-- entrega se caía solo antes de poder quedar con la clienta.
--
-- ARREGLO
-- 1. `registrar_pago_efectivo(pedido)`: el botón "Pagado" del panel. Aprueba el
--    cobro, convierte la reserva en venta (igual que una transferencia aprobada)
--    y pasa el pedido a `pagado`. Desde ahí siguen los flujos normales:
--    preparación, envío/entrega y, por el disparador de la 0031, los puntos.
--    Es idempotente y NUNCA revive un pedido cancelado.
-- 2. `liberar_reservas_vencidas`: contra entrega aparta 7 días en vez de 24 h.
-- 3. `crear_pedido`: rechaza preventa + contra entrega (las preventas se pagan
--    por transferencia; términos, sección A: no se aparta sin pago registrado).
-- 4. `vencer_anticipos_preventa`: solo abona como saldo a favor un anticipo que
--    SÍ se cobró. Antes lo abonaba siempre: una preventa nacida sin pago (contra
--    entrega o Mercado Pago sin pagar) le regalaba el anticipo a la clienta.
-- 5. `cancelar_pedido` y el vencimiento dejan de liberar una reserva dos veces.
--    Decidían por el ESTADO si un pedido estaba pagado; ahora deciden por sus
--    PAGOS. Antes, cancelar una compra pagada que mezclaba preventa y stock
--    liberaba otra vez su reserva (comiéndose la de otra clienta: sobreventa) y
--    nunca reponía sus piezas; lo mismo con una transferencia rechazada que luego
--    se cancelaba o vencía. Lo encontró la invariante fuerte de reservas del arnés.
-- ============================================================================

-- ── 1. Cobro en efectivo ────────────────────────────────────────────────────
create or replace function public.registrar_pago_efectivo(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_metodo public.metodo_pago;
  v_estado public.estado_pedido;
  v_stock  int;
  r        record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- Lock del pedido: serializa dos clics seguidos, o dos personas del equipo
  -- presionando "Pagado" a la vez.
  select metodo_pago, estado into v_metodo, v_estado
    from public.pedidos
   where id = p_pedido_id
   for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  if v_metodo <> 'contra_entrega' then raise exception 'METODO_NO_ES_EFECTIVO'; end if;

  -- Un pedido cancelado NO se revive: su reserva ya se liberó y la pieza pudo
  -- venderse a otra clienta.
  if v_estado = 'cancelado' then raise exception 'PEDIDO_CANCELADO'; end if;

  -- IDEMPOTENCIA: si ya se cobró (o ya avanzó), no se descuenta nada otra vez.
  if v_estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado') then
    return jsonb_build_object('ok', true, 'ya_pagado', true);
  end if;

  -- Contra entrega es solo para contado. Defensa por si quedara algún pedido
  -- anterior a la regla de este archivo.
  if exists (select 1 from public.pedido_items
              where pedido_id = p_pedido_id and es_preventa) then
    raise exception 'PREVENTA_SIN_CONTRA_ENTREGA';
  end if;

  if v_estado <> 'pendiente_pago' then raise exception 'ESTADO_NO_COBRABLE'; end if;

  -- El cobro en efectivo queda aprobado.
  update public.pagos
     set estado = 'aprobado'
   where pedido_id = p_pedido_id
     and tipo = 'contra_entrega'
     and estado = 'pendiente';

  -- La reserva se convierte en venta, igual que validar_pago con una
  -- transferencia: baja stock_actual y se libera stock_reservado, con lock.
  for r in select variante_id, cantidad
             from public.pedido_items
            where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
  loop
    select stock_actual into v_stock
      from public.inventario
     where variante_id = r.variante_id
     for update;
    if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
    if v_stock < r.cantidad then raise exception 'SIN_STOCK'; end if;

    update public.inventario
       set stock_actual = stock_actual - r.cantidad,
           stock_reservado = greatest(0, stock_reservado - r.cantidad),
           actualizado_en = now()
     where variante_id = r.variante_id;
    insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
      values (r.variante_id, -r.cantidad, 'venta_web', p_pedido_id);
  end loop;

  -- Pagado. Desde aquí siguen los flujos normales, y el disparador de la 0031
  -- otorga los puntos a la clienta.
  update public.pedidos set estado = 'pagado' where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.registrar_pago_efectivo(uuid) from public, anon;
grant execute on function public.registrar_pago_efectivo(uuid) to authenticated;

-- ── 2. Vencimiento de reservas: contra entrega aparta 7 días ────────────────
create or replace function public.liberar_reservas_vencidas()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido record;
  r_item   record;
  v_cont   int := 0;
begin
  for r_pedido in
    select id
      from public.pedidos
      -- 0033: contra entrega se cobra en persona, así que aparta 7 días (tiempo
      -- para coordinar día y punto de entrega). El resto, 24 h como siempre.
      where (estado in ('pendiente_pago', 'por_validar')
             and metodo_pago <> 'contra_entrega'
             and creado_en < now() - interval '24 hours')
         or (estado = 'pendiente_pago'
             and metodo_pago = 'contra_entrega'
             and creado_en < now() - interval '7 days')
      for update
  loop
    -- Libera la reserva de cada renglón NO preventa, SOLO si el pedido la sigue
    -- sosteniendo (0033): una transferencia rechazada vuelve a pendiente_pago
    -- con la reserva ya liberada, y liberarla otra vez se comía la de otra clienta.
    if not exists (select 1 from public.pagos
                    where pedido_id = r_pedido.id
                      and estado in ('aprobado', 'rechazado')) then
    for r_item in
      select variante_id, cantidad
        from public.pedido_items
        where pedido_id = r_pedido.id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r_item.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r_item.cantidad),
            actualizado_en = now()
        where variante_id = r_item.variante_id;
    end loop;
    end if;

    update public.pedidos set estado = 'cancelado' where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;

-- ── 3. Crear pedido: las preventas no admiten contra entrega ──────────────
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
    -- 0031: tope en el servidor. Antes solo existía en el carrito del navegador,
    -- y una llamada directa a la RPC podía pedir miles de piezas de una preventa.
    if v_cantidad > 99 then raise exception 'CANTIDAD_EXCEDIDA'; end if;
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

  -- 0033: las preventas se pagan por transferencia. Los términos (sección A)
  -- dicen que no se aparta una preventa sin pago registrado, y contra entrega
  -- no deja ningún pago previo: se cobraría todo hasta la entrega.
  if v_tiene_preventa and v_metodo = 'contra_entrega' then
    raise exception 'PREVENTA_SIN_CONTRA_ENTREGA';
  end if;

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

  -- 0031: los puntos YA NO se otorgan aquí. Se otorgan cuando el pago se
  -- confirma (disparador trg_puntos_segun_estado_pedido). Solo se informa cuántos
  -- ganará la clienta, sin acreditarlos.
  if v_cliente_id is not null then v_puntos := floor(v_subtotal / 100); end if;

  return jsonb_build_object('numero', v_numero, 'estado', v_estado, 'subtotal', v_subtotal, 'envio', v_envio, 'total', v_total,
    'descuento', v_descuento, 'cupon', v_codigo_cupon,
    'a_pagar_hoy', v_a_pagar, 'saldo_posterior', v_saldo_total, 'saldo_aplicado', v_saldo_aplicado,
    'metodo_pago', v_metodo, 'tiene_preventa', v_tiene_preventa, 'puntos_por_ganar', coalesce(v_puntos, 0));
end;
$$;
revoke all on function public.crear_pedido(jsonb) from public;
grant execute on function public.crear_pedido(jsonb) to anon, authenticated;

-- ── 4. Vencer anticipos: solo se abona lo que de verdad se cobró ──────────
create or replace function public.vencer_anticipos_preventa()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido record;
  r_item   record;
  v_cont   int := 0;
begin
  for r_pedido in
    select id, cliente_id
      from public.pedidos
      where estado = 'preventa_anticipo'
        and preventa_lista_en is not null
        and preventa_lista_en < now() - interval '7 days'
  loop
    -- Solo se genera saldo a favor si hay un cliente registrado al que abonarlo.
    -- 0033: solo se abona el anticipo si de verdad se COBRÓ (hay un pago
    -- aprobado). Antes se abonaba siempre, y una preventa nacida sin pago (contra
    -- entrega o Mercado Pago sin pagar) le regalaba el anticipo a la clienta.
    if r_pedido.cliente_id is not null
       and exists (select 1 from public.pagos
                    where pedido_id = r_pedido.id and estado = 'aprobado') then
      for r_item in
        select anticipo_monto
          from public.pedido_items
          where pedido_id = r_pedido.id and es_preventa = true and saldo_monto > 0
      loop
        insert into public.saldos_a_favor(cliente_id, monto, origen, estado, pedido_origen_id)
          values (r_pedido.cliente_id, r_item.anticipo_monto,
                  'anticipo_no_liquidado', 'disponible', r_pedido.id);
      end loop;
    end if;

    update public.pedidos set estado = 'cancelado' where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.vencer_anticipos_preventa() from public, anon, authenticated;

-- ── 5. Cancelar sin liberar dos veces ni perder piezas vendidas ──────────
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado   public.estado_pedido;
  v_sostiene boolean;
  r          record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select estado into v_estado from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  -- IDEMPOTENCIA: si ya está cancelado, no repongas/liberes dos veces.
  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  -- 0033: ¿el pedido SIGUE sosteniendo su reserva? No basta con su estado: un
  -- carrito que mezcla preventa y stock queda en preventa_anticipo YA pagado (sus
  -- piezas de stock ya se vendieron), y una transferencia rechazada vuelve a
  -- pendiente_pago con la reserva YA liberada. En ambos casos liberar otra vez se
  -- comía la reserva de otra clienta (sobreventa). La regla mira los PAGOS: solo
  -- sostiene la reserva si está abierto y ningún pago suyo se aprobó ni rechazó.
  v_sostiene := v_estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
    and not exists (select 1 from public.pagos
                     where pedido_id = p_pedido_id
                       and estado in ('aprobado', 'rechazado'));
  if v_sostiene then
    -- Pedido NO pagado: la reserva sigue activa. Solo la LIBERAMOS.
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r.cantidad),
            actualizado_en = now()
        where variante_id = r.variante_id;
    end loop;
  end if;

  -- 0033: SIEMPRE se repone lo que se VENDIÓ, por sus movimientos (neto de
  -- venta_web menos reposiciones previas). Antes solo se hacía si el ESTADO decía
  -- "pagado", así que la compra mixta con preventa nunca recuperaba sus piezas.
  -- En un pedido sin vender no hay movimientos y esto no hace nada.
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
          values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id,
                  'reposicion_cancelacion');
      end if;
    end loop;

  -- SEC-03: persistimos el motivo (vacío → null), el actor y la fecha de baja.
  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now()
   where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cancelar_pedido(uuid, text) from public, anon;
grant execute on function public.cancelar_pedido(uuid, text) to authenticated;
