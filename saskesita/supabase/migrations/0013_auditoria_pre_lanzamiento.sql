-- ============================================================================
-- Saskesita · 0013 · Auditoría pre-lanzamiento (endurecimiento de funciones)
-- ----------------------------------------------------------------------------
-- Cierra tres huecos detectados en la auditoría previa al lanzamiento, todos en
-- funciones SECURITY DEFINER del checkout/puntos:
--
--   1) CONTRA ENTREGA FUERA DE ZONA (crear_pedido): el pago contra entrega solo
--      está disponible en Acapulco, pero el servidor no lo validaba (solo el
--      formulario, que el cliente puede saltarse). Ahora `crear_pedido` aborta
--      si `metodo_pago='contra_entrega'` y el CP del destino NO es de Acapulco.
--      El criterio replica EXACTAMENTE `esCpAcapulco` del formulario:
--      CP en el rango 393xx–399xx → regex ^39[3-9]\d{2}$.
--
--   2) DOBLE GASTO DEL SALDO A FAVOR (crear_pedido): al aplicar el saldo a favor
--      del cliente, el loop FIFO que consume los saldos `disponible` toma ahora
--      `FOR UPDATE` sobre esas filas, de modo que dos checkouts concurrentes del
--      mismo cliente no puedan gastar dos veces el mismo saldo. La lógica de
--      cálculo `least(saldo_disp, a_pagar)` se conserva intacta.
--
--   3) CARRERA EN canjear_puntos: el SELECT del saldo de puntos del cliente toma
--      ahora `FOR UPDATE` sobre la fila de `cuenta_puntos` ANTES de validar y
--      restar, igual que el patrón FOR UPDATE de `validar_pago` (0012). Así dos
--      canjes simultáneos no pueden gastar el mismo saldo de puntos.
--
-- Se reescriben `crear_pedido` y `canjear_puntos` completas (create or replace),
-- partiendo del cuerpo VIGENTE (crear_pedido: 0006; canjear_puntos: 0005) sin
-- perder nada (saldo a favor, preventa, puntos, etc.). Se reponen los GRANTs
-- equivalentes a 0004/0005/0010.
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- crear_pedido: + validación contra entrega en Acapulco
--               + lock FOR UPDATE al consumir el saldo a favor (anti doble gasto)
-- ----------------------------------------------------------------------------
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
begin
  if v_email = '' or position('@' in v_email) = 0 then raise exception 'EMAIL_INVALIDO'; end if;
  if v_nombre = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'CARRITO_VACIO'; end if;
  begin v_paqueteria := (payload->>'paqueteria')::paqueteria; exception when others then raise exception 'PAQUETERIA_INVALIDA'; end;
  begin v_metodo := (payload->>'metodo_pago')::metodo_pago; exception when others then raise exception 'METODO_INVALIDO'; end;
  if v_direccion is null or coalesce(v_direccion->>'calle','') = '' or coalesce(v_direccion->>'ciudad','') = '' or coalesce(v_direccion->>'cp','') = '' then raise exception 'DIRECCION_REQUERIDA'; end if;
  if coalesce(v_direccion->>'nombre_destinatario','') = '' then v_direccion := jsonb_set(v_direccion, '{nombre_destinatario}', to_jsonb(v_nombre)); end if;

  -- El pago contra entrega solo se ofrece en Acapulco. Validamos el CP del
  -- destino en el servidor con el MISMO criterio que el formulario (esCpAcapulco):
  -- CP en el rango 393xx–399xx. El cliente no puede saltarse esta verificación.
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
    if not v_prod.es_preventa and v_prod.stock < v_cantidad then raise exception 'SIN_STOCK'; end if;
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

  select valor into v_tarifas from configuracion where clave = 'tarifas_envio';
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  v_envio := coalesce((v_tarifas->>(v_paqueteria::text))::numeric, 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) then v_envio := 0; end if;
  v_total := v_subtotal + v_envio; v_a_pagar := v_total - v_saldo_total;
  if v_metodo = 'transferencia_manual' then v_estado := 'por_validar';
  elsif v_tiene_preventa then v_estado := 'preventa_anticipo'; else v_estado := 'pendiente_pago'; end if;
  update pedidos set subtotal = v_subtotal, envio_costo = v_envio, total = v_total, estado = v_estado where id = v_pedido_id;

  -- Aplicar saldo a favor del cliente (si lo pidió) sobre el importe a pagar hoy.
  if v_cliente_id is not null and v_usar_saldo and v_a_pagar > 0 then
    select coalesce(sum(monto), 0) into v_saldo_disp from saldos_a_favor
      where cliente_id = v_cliente_id and estado = 'disponible';
    v_saldo_aplicado := least(v_saldo_disp, v_a_pagar);
    if v_saldo_aplicado > 0 then
      v_restante := v_saldo_aplicado;
      -- FOR UPDATE: bloquea las filas de saldo `disponible` que vamos a consumir
      -- hasta el commit, de modo que dos checkouts concurrentes del mismo cliente
      -- no puedan gastar dos veces el mismo saldo a favor.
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
    'a_pagar_hoy', v_a_pagar, 'saldo_posterior', v_saldo_total, 'saldo_aplicado', v_saldo_aplicado,
    'metodo_pago', v_metodo, 'tiene_preventa', v_tiene_preventa, 'puntos_ganados', coalesce(v_puntos, 0));
end;
$$;

-- GRANTs equivalentes a 0004/0010: la ejecuta el invitado y el cliente con sesión.
revoke all on function public.crear_pedido(jsonb) from public;
grant execute on function public.crear_pedido(jsonb) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- canjear_puntos: + lock FOR UPDATE sobre la fila de puntos antes de validar/restar
-- ----------------------------------------------------------------------------
create or replace function public.canjear_puntos(p_puntos int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_cliente uuid; v_saldo int;
begin
  if v_uid is null then raise exception 'NO_AUTENTICADO'; end if;
  select id into v_cliente from clientes where auth_user_id = v_uid limit 1;
  if v_cliente is null then raise exception 'SIN_CLIENTE'; end if;
  if p_puntos is null or p_puntos <= 0 then raise exception 'PUNTOS_INVALIDOS'; end if;

  -- FOR UPDATE: bloqueamos la fila de puntos del cliente ANTES de validar y
  -- restar, para que dos canjes concurrentes no gasten el mismo saldo (igual que
  -- el patrón FOR UPDATE de validar_pago en 0012).
  select puntos into v_saldo from cuenta_puntos where cliente_id = v_cliente for update;
  if coalesce(v_saldo, 0) < p_puntos then raise exception 'PUNTOS_INSUFICIENTES'; end if;

  update cuenta_puntos set puntos = puntos - p_puntos, actualizado_en = now() where cliente_id = v_cliente;
  insert into movimientos_puntos(cliente_id, delta, motivo) values (v_cliente, -p_puntos, 'Canje por saldo a favor');
  insert into saldos_a_favor(cliente_id, monto, origen, estado) values (v_cliente, p_puntos, 'otro', 'disponible');

  return jsonb_build_object('puntos_restantes', coalesce(v_saldo, 0) - p_puntos, 'saldo_generado', p_puntos);
end;
$$;

-- GRANTs equivalentes a 0005/0010: solo el cliente autenticado puede ejecutarla.
revoke execute on function public.canjear_puntos(int) from public, anon;
grant execute on function public.canjear_puntos(int) to authenticated;
