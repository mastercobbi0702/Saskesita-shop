-- ============================================================================
-- Saskesita · 0031 · Los puntos se ganan al PAGAR, no al pedir
--
-- PROBLEMA (fuga de dinero): `crear_pedido` otorgaba floor(subtotal/100) puntos
-- en cuanto se CREABA el pedido, aunque nunca se pagara, y ninguna función de
-- cancelar, rechazar o vencer los revertía. `canjear_puntos` los convierte 1:1 en
-- saldo a favor. Resultado: cualquier clienta registrada podía fabricarse saldo
-- apartando pedidos que no pagaba (p. ej. una preventa de 99 piezas por
-- transferencia ≈ 1,188 puntos = $1,188), y repetirlo sin límite. Con una
-- llamada directa a la RPC ni siquiera había tope de cantidad.
--
-- ARREGLO
-- 1. `crear_pedido` ya no acredita puntos; solo informa cuántos ganará
--    (`puntos_por_ganar`). Y rechaza más de 99 piezas por renglón en el servidor.
-- 2. Un disparador sobre `pedidos` otorga los puntos cuando el pedido ENTRA por
--    primera vez a un estado posterior al pago (pagado, en_preparacion, enviado,
--    en_reparto, entregado) desde uno previo (pendiente_pago, por_validar,
--    preventa_anticipo), y los REVIERTE si el pedido se cancela.
--
-- POR QUÉ UN DISPARADOR Y NO TOCAR CADA FUNCIÓN: un pedido llega a esos estados
-- por varios caminos (validar_pago, el webhook de pago externo, la liquidación
-- de preventa y el `update` directo que hace el panel). En la tabla se cubren
-- todos, incluidos los que se escriban en el futuro. Es una señal confiable
-- porque la clienta NO puede cambiar el estado de su pedido (RLS): solo el
-- personal o una función que ya validó el pago.
--
-- IDEMPOTENCIA POR NETO: se mira la suma de `movimientos_puntos` del pedido. Se
-- otorga solo si el neto es 0 y se revierte solo si es > 0, así un pedido nunca
-- suma dos veces ni resta de más.
--
-- CONTRA ENTREGA: hoy un pedido contra entrega no puede pasar de pendiente_pago
-- a un estado posterior (solo puede cancelarse), así que no gana puntos hasta
-- que exista el flujo para registrar el cobro en efectivo. Cuando se construya,
-- basta con que mueva el pedido a `pagado` y este disparador hará el resto.
--
-- SALDO NEGATIVO: si una clienta ya canjeó puntos de un pedido que luego se
-- cancela, su saldo de puntos queda negativo (una deuda). Es lo correcto
-- contablemente, y `canjear_puntos` ya impide canjear con saldo insuficiente.
-- ============================================================================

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

-- ── Otorgar / revertir según el estado del pedido ──────────────────────────
create or replace function public.puntos_segun_estado_pedido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_neto   int;
  v_puntos int;
begin
  -- Invitadas no acumulan puntos; y si el estado no cambió, no hay nada que hacer.
  if new.cliente_id is null or new.estado is not distinct from old.estado then
    return new;
  end if;

  select coalesce(sum(delta), 0)::int into v_neto
    from movimientos_puntos
   where pedido_id = new.id;

  -- Otorgar: el dinero se confirmó (primera entrada a un estado posterior al pago).
  if new.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
     and old.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
     and v_neto = 0 then
    v_puntos := floor(new.subtotal / 100);
    if v_puntos > 0 then
      insert into cuenta_puntos(cliente_id, puntos)
        values (new.cliente_id, v_puntos)
        on conflict (cliente_id) do update
          set puntos = cuenta_puntos.puntos + excluded.puntos,
              actualizado_en = now();
      insert into movimientos_puntos(cliente_id, delta, motivo, pedido_id)
        values (new.cliente_id, v_puntos, 'Compra ' || new.numero, new.id);
    end if;

  -- Revertir: el pedido se canceló y le quedaban puntos otorgados.
  elsif new.estado = 'cancelado' and v_neto > 0 then
    update cuenta_puntos
       set puntos = puntos - v_neto, actualizado_en = now()
     where cliente_id = new.cliente_id;
    insert into movimientos_puntos(cliente_id, delta, motivo, pedido_id)
      values (new.cliente_id, -v_neto, 'Cancelación ' || new.numero, new.id);
  end if;

  return new;
end;
$$;

revoke all on function public.puntos_segun_estado_pedido() from public;

drop trigger if exists trg_puntos_segun_estado_pedido on pedidos;
create trigger trg_puntos_segun_estado_pedido
  after update of estado on pedidos
  for each row
  execute function public.puntos_segun_estado_pedido();

-- ── Reconciliación de lo ya otorgado ───────────────────────────────────────
-- Con la regla nueva, los pedidos abiertos se corrigen solos: si se pagan, el
-- neto ya es > 0 y no se vuelve a otorgar; si se cancelan, el disparador revierte.
-- Lo único que el disparador NO puede arreglar son los pedidos que YA estaban
-- cancelados antes de esta migración y conservan puntos: esos no volverán a
-- cambiar de estado. Se revierten aquí, una sola vez.
do $$
declare
  r record;
begin
  for r in
    select p.id, p.cliente_id, p.numero, sum(m.delta)::int as neto
      from pedidos p
      join movimientos_puntos m on m.pedido_id = p.id
     where p.estado = 'cancelado'
       and p.cliente_id is not null
     group by p.id, p.cliente_id, p.numero
    having sum(m.delta) > 0
  loop
    update cuenta_puntos
       set puntos = puntos - r.neto, actualizado_en = now()
     where cliente_id = r.cliente_id;
    insert into movimientos_puntos(cliente_id, delta, motivo, pedido_id)
      values (r.cliente_id, -r.neto, 'Ajuste: pedido cancelado ' || r.numero, r.id);
  end loop;
end;
$$;
