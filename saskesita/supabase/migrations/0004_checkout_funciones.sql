-- ============================================================================
-- Saskesita · 0004 · Funciones de checkout (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
-- Permiten el alta de pedidos de invitado SIN exponer la service_role.
-- Toda la lógica de precios/stock/tarifas se valida del lado del servidor;
-- NUNCA se confía en los importes que manda el cliente.
-- Aplicada en Supabase el 2026-06-09 (migración `checkout_funciones_seguras`).
-- ============================================================================

-- Secuencia para el número de pedido legible (SK-01001, SK-01002, ...)
create sequence if not exists public.pedido_numero_seq start 1001;

-- ----------------------------------------------------------------------------
-- Config pública: expone solo las claves seguras para la tienda/cliente.
-- ----------------------------------------------------------------------------
create or replace function public.obtener_config_publica()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(clave, valor), '{}'::jsonb)
  from configuracion
  where clave in ('tarifas_envio','umbral_envio_gratis','datos_bancarios','contacto');
$$;

-- ----------------------------------------------------------------------------
-- Crear pedido (invitado). Valida e inserta pedido + items + pago pendiente.
-- payload = {
--   email, nombre, telefono,
--   direccion: { nombre_destinatario, calle, ciudad, estado, cp, telefono },
--   paqueteria: 'estafeta'|'fedex'|'correos',
--   metodo_pago: 'mercadopago'|'spei_auto'|'transferencia_manual'|'contra_entrega',
--   items: [ { variante_id, cantidad } ]
-- }
-- ----------------------------------------------------------------------------
create or replace function public.crear_pedido(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email      text := lower(trim(coalesce(payload->>'email','')));
  v_nombre     text := trim(coalesce(payload->>'nombre',''));
  v_telefono   text := nullif(trim(coalesce(payload->>'telefono','')),'');
  v_direccion  jsonb := payload->'direccion';
  v_items      jsonb := payload->'items';
  v_paqueteria paqueteria;
  v_metodo     metodo_pago;
  v_item       jsonb;
  v_variante_id uuid;
  v_cantidad   int;
  v_precio     numeric;
  v_prod       record;
  v_item_total numeric;
  v_anticipo   numeric;
  v_saldo      numeric;
  v_subtotal   numeric := 0;
  v_saldo_total numeric := 0;
  v_envio      numeric := 0;
  v_total      numeric := 0;
  v_a_pagar    numeric := 0;
  v_tiene_preventa boolean := false;
  v_tarifas    jsonb;
  v_umbral     numeric;
  v_numero     text;
  v_pedido_id  uuid;
  v_estado     estado_pedido;
begin
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'EMAIL_INVALIDO';
  end if;
  if v_nombre = '' then
    raise exception 'NOMBRE_REQUERIDO';
  end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'CARRITO_VACIO';
  end if;

  begin v_paqueteria := (payload->>'paqueteria')::paqueteria;
  exception when others then raise exception 'PAQUETERIA_INVALIDA'; end;

  begin v_metodo := (payload->>'metodo_pago')::metodo_pago;
  exception when others then raise exception 'METODO_INVALIDO'; end;

  if v_direccion is null
     or coalesce(v_direccion->>'calle','') = ''
     or coalesce(v_direccion->>'ciudad','') = ''
     or coalesce(v_direccion->>'cp','') = '' then
    raise exception 'DIRECCION_REQUERIDA';
  end if;
  if coalesce(v_direccion->>'nombre_destinatario','') = '' then
    v_direccion := jsonb_set(v_direccion, '{nombre_destinatario}', to_jsonb(v_nombre));
  end if;

  -- Cabecera (se actualiza con los totales al final)
  v_numero := 'SK-' || lpad(nextval('pedido_numero_seq')::text, 5, '0');
  insert into pedidos(numero, cliente_id, es_invitado, email, telefono,
                      estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio)
  values (v_numero, null, true, v_email, v_telefono,
          'pendiente_pago', 0, 0, 0, v_metodo, v_paqueteria, v_direccion)
  returning id into v_pedido_id;

  -- Renglones (precio y stock validados contra la BD)
  for v_item in select * from jsonb_array_elements(v_items)
  loop
    v_variante_id := (v_item->>'variante_id')::uuid;
    v_cantidad := greatest(1, coalesce((v_item->>'cantidad')::int, 1));

    select p.nombre as nombre, p.precio_base as precio_base, p.es_preventa as es_preventa,
           p.anticipo_pct as anticipo_pct, p.estado as estado,
           v.precio_override as precio_override, v.talla as talla, v.color as color,
           coalesce(i.stock_actual, 0) as stock
    into v_prod
    from variantes v
    join productos p on p.id = v.producto_id
    left join inventario i on i.variante_id = v.id
    where v.id = v_variante_id and v.activo = true;

    if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;
    if v_prod.estado <> 'activo' then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;

    v_precio := coalesce(v_prod.precio_override, v_prod.precio_base);

    if not v_prod.es_preventa and v_prod.stock < v_cantidad then
      raise exception 'SIN_STOCK';
    end if;

    v_item_total := v_precio * v_cantidad;
    v_subtotal := v_subtotal + v_item_total;

    if v_prod.es_preventa then
      v_tiene_preventa := true;
      v_anticipo := round(v_item_total * coalesce(v_prod.anticipo_pct, 100) / 100.0, 2);
      v_saldo := v_item_total - v_anticipo;
    else
      v_anticipo := v_item_total;
      v_saldo := 0;
    end if;
    v_saldo_total := v_saldo_total + v_saldo;

    insert into pedido_items(pedido_id, variante_id, producto_nombre, variante_desc,
                             precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto)
    values (v_pedido_id, v_variante_id, v_prod.nombre,
            nullif(concat_ws(' · ', v_prod.talla, v_prod.color), ''),
            v_precio, v_cantidad, v_prod.es_preventa, v_anticipo, v_saldo);
  end loop;

  -- Envío
  select valor into v_tarifas from configuracion where clave = 'tarifas_envio';
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  v_envio := coalesce((v_tarifas->>(v_paqueteria::text))::numeric, 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) then
    v_envio := 0;
  end if;

  v_total := v_subtotal + v_envio;
  v_a_pagar := v_total - v_saldo_total;  -- el saldo de preventa se liquida después

  if v_metodo = 'transferencia_manual' then
    v_estado := 'por_validar';
  elsif v_tiene_preventa then
    v_estado := 'preventa_anticipo';
  else
    v_estado := 'pendiente_pago';
  end if;

  update pedidos
  set subtotal = v_subtotal, envio_costo = v_envio, total = v_total, estado = v_estado
  where id = v_pedido_id;

  insert into pagos(pedido_id, tipo, monto, estado)
  values (v_pedido_id, v_metodo, v_a_pagar, 'pendiente');

  return jsonb_build_object(
    'numero', v_numero,
    'estado', v_estado,
    'subtotal', v_subtotal,
    'envio', v_envio,
    'total', v_total,
    'a_pagar_hoy', v_a_pagar,
    'saldo_posterior', v_saldo_total,
    'metodo_pago', v_metodo,
    'tiene_preventa', v_tiene_preventa
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Lectura pública de un pedido por número + email (el email actúa de secreto,
-- evita enumeración). Devuelve null si no coincide.
-- ----------------------------------------------------------------------------
create or replace function public.obtener_pedido_publico(p_numero text, p_email text)
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select jsonb_build_object(
    'numero', pe.numero,
    'estado', pe.estado,
    'email', pe.email,
    'telefono', pe.telefono,
    'subtotal', pe.subtotal,
    'envio', pe.envio_costo,
    'total', pe.total,
    'metodo_pago', pe.metodo_pago,
    'paqueteria', pe.paqueteria,
    'direccion', pe.direccion_envio,
    'creado_en', pe.creado_en,
    'a_pagar_hoy', coalesce((select sum(monto) from pagos where pedido_id = pe.id), 0),
    'saldo_posterior', coalesce((select sum(saldo_monto) from pedido_items where pedido_id = pe.id), 0),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'producto_nombre', it.producto_nombre,
        'variante_desc', it.variante_desc,
        'precio_unitario', it.precio_unitario,
        'cantidad', it.cantidad,
        'es_preventa', it.es_preventa,
        'anticipo_monto', it.anticipo_monto,
        'saldo_monto', it.saldo_monto
      ))
      from pedido_items it where it.pedido_id = pe.id
    ), '[]'::jsonb)
  )
  from pedidos pe
  where pe.numero = p_numero
    and lower(pe.email) = lower(trim(p_email))
  limit 1;
$$;

-- Permisos: solo EXECUTE para anon/authenticated (no acceso directo a tablas).
revoke all on function public.crear_pedido(jsonb) from public;
revoke all on function public.obtener_pedido_publico(text, text) from public;
revoke all on function public.obtener_config_publica() from public;
grant execute on function public.crear_pedido(jsonb) to anon, authenticated;
grant execute on function public.obtener_pedido_publico(text, text) to anon, authenticated;
grant execute on function public.obtener_config_publica() to anon, authenticated;
