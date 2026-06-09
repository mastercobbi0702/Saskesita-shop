-- ============================================================================
-- Saskesita · 0005 · Panel admin (RLS por rol) + cuenta de cliente + puntos
-- ----------------------------------------------------------------------------
-- - Acceso admin SIN service_role: política RLS basada en es_admin().
-- - Los pedidos de un cliente con sesión se enlazan a su `clientes.id`.
-- - Puntos: se ganan al comprar (1 punto por cada $100 = 1%); canje a saldo.
-- - Acciones admin atómicas: validar_pago, ajustar_inventario.
-- Aplicada en Supabase el 2026-06-09.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ¿El usuario actual es administrador activo? (SECURITY DEFINER: ignora RLS)
-- ----------------------------------------------------------------------------
create or replace function public.es_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from usuarios_admin ua
    where ua.auth_user_id = auth.uid() and ua.activo = true
  );
$$;
grant execute on function public.es_admin() to authenticated, anon;

-- ----------------------------------------------------------------------------
-- Cada usuario de Auth tiene una fila en `clientes` (se crea automáticamente).
-- ----------------------------------------------------------------------------
create or replace function public.crear_cliente_para_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into clientes (auth_user_id, email, nombre, proveedor_login)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'nombre', new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.raw_app_meta_data->>'provider'
  )
  on conflict (auth_user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_crear_cliente on auth.users;
create trigger trg_crear_cliente
  after insert on auth.users
  for each row execute function public.crear_cliente_para_usuario();

-- Backfill: usuarios de Auth existentes que aún no tengan fila en clientes.
insert into clientes (auth_user_id, email)
select u.id, u.email from auth.users u
where not exists (select 1 from clientes c where c.auth_user_id = u.id);

-- ----------------------------------------------------------------------------
-- Políticas RLS de administrador: acceso total a las tablas de gestión.
-- (Son aditivas: las políticas públicas/cliente existentes siguen vigentes.)
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'categorias','productos','variantes','inventario','movimientos_inventario',
    'clientes','direcciones','pedidos','pedido_items','pagos','comprobantes',
    'saldos_a_favor','usuarios_admin','configuracion','cuenta_puntos',
    'movimientos_puntos','promociones','cupones','reglas_descuento','membresias'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())',
      t || '_admin_all', t
    );
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Lecturas del cliente sobre sus propios puntos y saldos.
-- ----------------------------------------------------------------------------
drop policy if exists cuenta_puntos_select_propia on public.cuenta_puntos;
create policy cuenta_puntos_select_propia on public.cuenta_puntos
  for select to authenticated
  using (exists (select 1 from clientes c
                 where c.id = cuenta_puntos.cliente_id and c.auth_user_id = auth.uid()));

drop policy if exists movimientos_puntos_select_propios on public.movimientos_puntos;
create policy movimientos_puntos_select_propios on public.movimientos_puntos
  for select to authenticated
  using (exists (select 1 from clientes c
                 where c.id = movimientos_puntos.cliente_id and c.auth_user_id = auth.uid()));

drop policy if exists saldos_select_propios on public.saldos_a_favor;
create policy saldos_select_propios on public.saldos_a_favor
  for select to authenticated
  using (exists (select 1 from clientes c
                 where c.id = saldos_a_favor.cliente_id and c.auth_user_id = auth.uid()));

-- ----------------------------------------------------------------------------
-- crear_pedido (reemplazo): además de lo anterior, si hay sesión enlaza el
-- pedido al cliente y le otorga puntos (1 por cada $100 del subtotal).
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
  v_uid        uuid := auth.uid();
  v_cliente_id uuid;
  v_puntos     int;
begin
  if v_email = '' or position('@' in v_email) = 0 then raise exception 'EMAIL_INVALIDO'; end if;
  if v_nombre = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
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

  -- Si hay sesión, enlaza al cliente.
  if v_uid is not null then
    select id into v_cliente_id from clientes where auth_user_id = v_uid limit 1;
  end if;

  v_numero := 'SK-' || lpad(nextval('pedido_numero_seq')::text, 5, '0');
  insert into pedidos(numero, cliente_id, es_invitado, email, telefono,
                      estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio)
  values (v_numero, v_cliente_id, v_cliente_id is null, v_email, v_telefono,
          'pendiente_pago', 0, 0, 0, v_metodo, v_paqueteria, v_direccion)
  returning id into v_pedido_id;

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
    if not v_prod.es_preventa and v_prod.stock < v_cantidad then raise exception 'SIN_STOCK'; end if;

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

  select valor into v_tarifas from configuracion where clave = 'tarifas_envio';
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  v_envio := coalesce((v_tarifas->>(v_paqueteria::text))::numeric, 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) then v_envio := 0; end if;

  v_total := v_subtotal + v_envio;
  v_a_pagar := v_total - v_saldo_total;

  if v_metodo = 'transferencia_manual' then v_estado := 'por_validar';
  elsif v_tiene_preventa then v_estado := 'preventa_anticipo';
  else v_estado := 'pendiente_pago'; end if;

  update pedidos set subtotal = v_subtotal, envio_costo = v_envio, total = v_total, estado = v_estado
  where id = v_pedido_id;

  insert into pagos(pedido_id, tipo, monto, estado)
  values (v_pedido_id, v_metodo, v_a_pagar, 'pendiente');

  -- Puntos por compra (solo clientes con sesión): 1 punto por cada $100.
  if v_cliente_id is not null then
    v_puntos := floor(v_subtotal / 100);
    if v_puntos > 0 then
      insert into cuenta_puntos(cliente_id, puntos) values (v_cliente_id, v_puntos)
        on conflict (cliente_id) do update
          set puntos = cuenta_puntos.puntos + excluded.puntos, actualizado_en = now();
      insert into movimientos_puntos(cliente_id, delta, motivo, pedido_id)
        values (v_cliente_id, v_puntos, 'Compra ' || v_numero, v_pedido_id);
    end if;
  end if;

  return jsonb_build_object(
    'numero', v_numero, 'estado', v_estado, 'subtotal', v_subtotal,
    'envio', v_envio, 'total', v_total, 'a_pagar_hoy', v_a_pagar,
    'saldo_posterior', v_saldo_total, 'metodo_pago', v_metodo,
    'tiene_preventa', v_tiene_preventa, 'puntos_ganados', coalesce(v_puntos, 0)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Canjear puntos por saldo a favor (1 punto = $1). Para el cliente con sesión.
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

  select puntos into v_saldo from cuenta_puntos where cliente_id = v_cliente;
  if coalesce(v_saldo, 0) < p_puntos then raise exception 'PUNTOS_INSUFICIENTES'; end if;

  update cuenta_puntos set puntos = puntos - p_puntos, actualizado_en = now() where cliente_id = v_cliente;
  insert into movimientos_puntos(cliente_id, delta, motivo) values (v_cliente, -p_puntos, 'Canje por saldo a favor');
  insert into saldos_a_favor(cliente_id, monto, origen, estado) values (v_cliente, p_puntos, 'otro', 'disponible');

  return jsonb_build_object('puntos_restantes', coalesce(v_saldo, 0) - p_puntos, 'saldo_generado', p_puntos);
end;
$$;
grant execute on function public.canjear_puntos(int) to authenticated;

-- ----------------------------------------------------------------------------
-- Validar (aprobar/rechazar) un pago. Al aprobar descuenta inventario de los
-- renglones que NO son preventa y marca el pedido. Solo admin.
-- ----------------------------------------------------------------------------
create or replace function public.validar_pago(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_pedido uuid; r record;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO'; end if;
  select pedido_id into v_pedido from pagos where id = p_pago_id;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;

  if aprobar then
    update pagos set estado = 'aprobado' where id = p_pago_id;
    for r in select variante_id, cantidad from pedido_items
             where pedido_id = v_pedido and es_preventa = false and variante_id is not null
    loop
      update inventario set stock_actual = greatest(0, stock_actual - r.cantidad), actualizado_en = now()
        where variante_id = r.variante_id;
      insert into movimientos_inventario(variante_id, delta, motivo, pedido_id)
        values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
    end loop;
    update pedidos set estado = case
      when exists (select 1 from pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::estado_pedido
      else 'pagado'::estado_pedido end
    where id = v_pedido;
  else
    update pagos set estado = 'rechazado' where id = p_pago_id;
    update pedidos set estado = 'pendiente_pago' where id = v_pedido;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.validar_pago(uuid, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Ajuste rápido de inventario (suma/resta) con registro de movimiento. Solo admin.
-- ----------------------------------------------------------------------------
create or replace function public.ajustar_inventario(
  p_variante_id uuid, p_delta int, p_motivo text default 'ajuste', p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_nuevo int; v_admin uuid;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  update inventario set stock_actual = greatest(0, stock_actual + p_delta), actualizado_en = now()
    where variante_id = p_variante_id
    returning stock_actual into v_nuevo;
  if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;

  select id into v_admin from usuarios_admin where auth_user_id = auth.uid() limit 1;
  insert into movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, nota)
    values (p_variante_id, p_delta, p_motivo::motivo_movimiento, v_admin, p_nota);

  return jsonb_build_object('stock_actual', v_nuevo);
end;
$$;
grant execute on function public.ajustar_inventario(uuid, int, text, text) to authenticated;
