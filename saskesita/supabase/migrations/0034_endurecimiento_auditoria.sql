-- ============================================================================
-- Saskesita · 0034 · Endurecimiento tras la auditoría de producción (2026-10-08)
--
-- Cierra los hallazgos de dinero, abuso y 2FA que la auditoría REPRODUJO contra
-- la base local (mismas funciones que producción tras la 0033). Fase 1: solo
-- transferencia + contra entrega (Mercado Pago es fase 2). No se toca el flujo
-- feliz; se añaden candados, topes y guardas de estado.
--
-- 1. es_admin(): exige 2FA (aal2) a las cuentas que YA enrolaron un factor.
--    Mientras no enrolen, siguen con contraseña (el panel las obliga a enrolar).
-- 2. crear_pedido(): topes anti-acaparamiento (20 piezas/pedido, 3 pedidos
--    abiertos por correo/teléfono, límite por correo) y arregla la CARRERA del
--    saldo a favor (se bloquea y se cobra solo lo realmente consumido).
-- 3. validar_pago() / validar_pago_saldo() / confirmar_pago_externo(): bloquean
--    el pedido y revisan su estado. Un pago tardío sobre un pedido cancelado se
--    REACTIVA si hay stock; si no, queda marcado para reembolso. Ya no reviven
--    pedidos a ciegas ni se comen la reserva de otra clienta.
-- 4. cancelar_pedido() / liberar_reservas_vencidas(): al cancelar se DEVUELVE el
--    saldo a favor usado y el uso del cupón.
-- 5. vencer_anticipos_preventa(): carrito mixto → repone el stock de contado y
--    abona a saldo TODO lo pagado (anticipo + contado); con lock de pedido.
-- 6. crear_pago_saldo_preventa(): lock + índice único → sin doble pago de saldo.
-- 7. productos_stock_bajo(): solo personal. puntos_segun_estado_pedido() y
--    consumir_rate_limit(): revocadas de anon/authenticated. usuarios_admin:
--    solo una administradora puede crear/editar/borrar (anti-autoascenso).
-- ============================================================================

-- ── Columnas de apoyo ───────────────────────────────────────────────────────
-- saldo_aplicado: cuánto saldo a favor consumió la clienta al crear el pedido
-- (para devolvérselo si se cancela/vence). requiere_reembolso: un pago entró
-- pero ya no hay stock para cumplir; el panel debe reembolsar.
alter table public.pedidos add column if not exists saldo_aplicado numeric(10,2) not null default 0;
alter table public.pedidos add column if not exists requiere_reembolso boolean not null default false;
-- credito_devuelto: ya se reembolsó el saldo a favor y/o el uso de cupón de este
-- pedido (al cancelarlo o vencerlo). Hace idempotente la devolución y, sobre
-- todo, impide REACTIVAR un pedido cancelado cuyo crédito ya se devolvió: si no,
-- la clienta se quedaría con el pedido surtido Y con el saldo reembolsado.
alter table public.pedidos add column if not exists credito_devuelto boolean not null default false;

-- Un pedido no puede tener dos pagos de saldo de preventa pendientes a la vez
-- (evita el doble pago por doble clic). Índice único parcial.
create unique index if not exists uq_pagos_saldo_pendiente
  on public.pagos (pedido_id)
  where concepto = 'saldo' and estado = 'pendiente';

-- ── 1. es_admin() con 2FA obligatorio para cuentas enroladas ────────────────
create or replace function public.es_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.usuarios_admin ua
    where ua.auth_user_id = (select auth.uid()) and ua.activo = true
  )
  and (
    -- La sesión alcanzó el segundo factor…
    coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    -- …o la cuenta todavía no enroló ningún factor (transición: el panel la
    -- obliga a enrolar; en cuanto lo haga, esta rama deja de aplicar y se exige
    -- aal2). Así no dejamos fuera a una admin que aún no configura su 2FA.
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    )
  );
$$;

-- ¿La sesión es de una ADMINISTRADORA (rol total)? Para proteger operaciones
-- que no debe hacer el personal de menor rango (p. ej. crear/editar admins).
create or replace function public.es_administradora()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select public.es_admin() and exists (
    select 1 from public.usuarios_admin ua
    where ua.auth_user_id = (select auth.uid())
      and ua.activo = true and ua.rol = 'administradora'
  );
$$;

-- ── 2. crear_pedido(): topes anti-acaparamiento + carrera de saldo ──────────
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
  v_saldo_aplicado numeric := 0; r_saldo record;
  v_cp text := trim(coalesce(v_direccion->>'cp',''));
  v_stock_actual int; v_stock_reservado int;
  v_codigo_cupon text; v_cupon cupones%rowtype; v_descuento numeric := 0; v_cupon_id uuid;
  v_piezas_total int := 0; v_abiertos int; v_vistas uuid[] := '{}';
begin
  if v_email = '' or position('@' in v_email) = 0 then raise exception 'EMAIL_INVALIDO'; end if;
  if v_nombre = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'CARRITO_VACIO'; end if;
  -- 0034: tope de renglones (defensa de tamaño del payload) y freno de abuso por
  -- correo (aunque la server action ya limita por IP, la RPC es pública).
  if jsonb_array_length(v_items) > 20 then raise exception 'LIMITE_PIEZAS_EXCEDIDO'; end if;
  if not public.consumir_rate_limit('pedido:' || v_email, 10, 600) then
    raise exception 'DEMASIADOS_INTENTOS';
  end if;
  begin v_paqueteria := (payload->>'paqueteria')::paqueteria; exception when others then raise exception 'PAQUETERIA_INVALIDA'; end;
  begin v_metodo := (payload->>'metodo_pago')::metodo_pago; exception when others then raise exception 'METODO_INVALIDO'; end;
  if v_direccion is null or coalesce(v_direccion->>'calle','') = '' or coalesce(v_direccion->>'ciudad','') = '' or coalesce(v_direccion->>'cp','') = '' then raise exception 'DIRECCION_REQUERIDA'; end if;
  if coalesce(v_direccion->>'nombre_destinatario','') = '' then v_direccion := jsonb_set(v_direccion, '{nombre_destinatario}', to_jsonb(v_nombre)); end if;

  if v_metodo = 'contra_entrega' and v_cp !~ '^39[3-9]\d{2}$' then
    raise exception 'CONTRA_ENTREGA_FUERA_ZONA';
  end if;

  if v_uid is not null then select id into v_cliente_id from clientes where auth_user_id = v_uid limit 1; end if;

  -- 0034: tope de pedidos ABIERTOS sin pagar por correo o teléfono. Un pedido
  -- sin pago registrado aparta stock; demasiados a la vez agotan el catálogo.
  select count(*) into v_abiertos
    from pedidos p
    where p.estado in ('pendiente_pago','por_validar','preventa_anticipo')
      and (lower(p.email) = v_email
           or (v_telefono is not null and p.telefono = v_telefono))
      and not exists (select 1 from pagos pg where pg.pedido_id = p.id and pg.estado = 'aprobado');
  if v_abiertos >= 3 then raise exception 'DEMASIADOS_PEDIDOS_ABIERTOS'; end if;

  v_numero := 'SK-' || lpad(nextval('pedido_numero_seq')::text, 5, '0');
  insert into pedidos(numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio)
  values (v_numero, v_cliente_id, v_cliente_id is null, v_email, v_telefono, 'pendiente_pago', 0, 0, 0, v_metodo, v_paqueteria, v_direccion)
  returning id into v_pedido_id;

  for v_item in select * from jsonb_array_elements(v_items)
  loop
    v_variante_id := (v_item->>'variante_id')::uuid;
    -- Una variante no puede repetirse en varios renglones del mismo pedido: si
    -- no, el conteo de reserva/stock por renglón se descuadra (y la reactivación
    -- de un cancelado podría sobrevender). El carrito ya la trata como clave única.
    if v_variante_id = any(v_vistas) then raise exception 'VARIANTE_DUPLICADA'; end if;
    v_vistas := v_vistas || v_variante_id;
    v_cantidad := greatest(1, coalesce((v_item->>'cantidad')::int, 1));
    if v_cantidad > 99 then raise exception 'CANTIDAD_EXCEDIDA'; end if;
    -- 0034: tope de PIEZAS por pedido (anti-acaparamiento). 20 cubre a la
    -- coleccionista que lleva varias piezas sin dejar vaciar el catálogo de golpe.
    v_piezas_total := v_piezas_total + v_cantidad;
    if v_piezas_total > 20 then raise exception 'LIMITE_PIEZAS_EXCEDIDO'; end if;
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

  select valor into v_tarifas from configuracion where clave = 'tarifas_envio';
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  v_envio := coalesce((v_tarifas->>(v_paqueteria::text))::numeric, 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) then v_envio := 0; end if;
  v_total := v_subtotal - v_descuento + v_envio; v_a_pagar := v_total - v_saldo_total;
  if v_metodo = 'transferencia_manual' then v_estado := 'por_validar';
  elsif v_tiene_preventa then v_estado := 'preventa_anticipo'; else v_estado := 'pendiente_pago'; end if;

  -- 0034: CARRERA DE SALDO. Antes se calculaba el monto a aplicar con un SUM sin
  -- lock y luego se consumían las filas; dos pedidos concurrentes descontaban el
  -- mismo saldo de ambos cobros consumiéndolo una sola vez (dinero gratis). Ahora
  -- bloqueamos las filas disponibles PRIMERO y aplicamos SOLO lo consumido: la
  -- segunda transacción encuentra las filas ya 'usado' (el FOR UPDATE reevalúa el
  -- WHERE tras el lock) y aplica 0.
  if v_cliente_id is not null and v_usar_saldo and v_a_pagar > 0 then
    for r_saldo in select id, monto from saldos_a_favor
        where cliente_id = v_cliente_id and estado = 'disponible'
        order by creado_en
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
    descuento = v_descuento, cupon_id = v_cupon_id, saldo_aplicado = v_saldo_aplicado
    where id = v_pedido_id;

  insert into pagos(pedido_id, tipo, monto, estado) values (v_pedido_id, v_metodo, v_a_pagar, 'pendiente');

  if v_cliente_id is not null then v_puntos := floor(v_subtotal / 100); end if;

  return jsonb_build_object('numero', v_numero, 'estado', v_estado, 'subtotal', v_subtotal, 'envio', v_envio, 'total', v_total,
    'descuento', v_descuento, 'cupon', v_codigo_cupon,
    'a_pagar_hoy', v_a_pagar, 'saldo_posterior', v_saldo_total, 'saldo_aplicado', v_saldo_aplicado,
    'metodo_pago', v_metodo, 'tiene_preventa', v_tiene_preventa, 'puntos_por_ganar', coalesce(v_puntos, 0));
end;
$$;
revoke all on function public.crear_pedido(jsonb) from public;
grant execute on function public.crear_pedido(jsonb) to anon, authenticated;

-- ── 3. validar_pago(): lock del pedido + guardas de estado + reactivación ───
create or replace function public.validar_pago(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido        uuid;
  v_tipo          public.metodo_pago;
  v_estado_pago   public.estado_pago;
  v_estado_pedido public.estado_pedido;
  v_sostiene      boolean;
  v_falta_stock   boolean := false;
  v_credito_dev   boolean := false;
  v_actual        int;
  v_reservado     int;
  r               record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select pedido_id, tipo, estado into v_pedido, v_tipo, v_estado_pago
    from public.pagos where id = p_pago_id for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;

  if v_tipo <> 'transferencia_manual' then
    raise exception 'METODO_NO_VALIDABLE_MANUALMENTE';
  end if;

  if aprobar then
    if v_estado_pago = 'aprobado' then
      return jsonb_build_object('ok', true, 'ya_aprobado', true);
    end if;
    -- Un pago rechazado es terminal: no se re-aprueba a ciegas (su reserva ya
    -- se liberó). Si fue un error, se gestiona creando un pedido nuevo.
    if v_estado_pago = 'rechazado' then raise exception 'PAGO_RECHAZADO_NO_APROBABLE'; end if;

    -- 0034: LOCK del pedido y guarda de estado. Antes no se miraba el estado del
    -- pedido: aprobar un pago sobre un pedido CANCELADO lo revivía y se comía la
    -- reserva de otra clienta.
    select estado, credito_devuelto into v_estado_pedido, v_credito_dev
      from public.pedidos where id = v_pedido for update;
    if v_estado_pedido not in ('pendiente_pago','por_validar','cancelado') then
      raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
    end if;
    -- ¿El pedido aún SOSTIENE su reserva? Si está abierto, sí (la reserva sigue
    -- puesta). Si está cancelado, no: su reserva ya se liberó y hay que tomar
    -- stock disponible fresco (reactivar si alcanza).
    v_sostiene := v_estado_pedido in ('pendiente_pago','por_validar');

    -- Paso 1: bloquear inventario y verificar que alcanza para TODOS los renglones.
    -- Se AGRUPA por variante (sum) para que, si una variante apareciera en varios
    -- renglones, se verifique la demanda TOTAL y no cada renglón contra el mismo
    -- snapshot (si no, la pasada 2 descontaría de más).
    for r in select variante_id, sum(cantidad) as cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = false and variante_id is not null
             group by variante_id
    loop
      select stock_actual, stock_reservado into v_actual, v_reservado
        from public.inventario where variante_id = r.variante_id for update;
      if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
      if v_sostiene then
        if v_actual < r.cantidad then raise exception 'SIN_STOCK'; end if;
      else
        -- Cancelado: la reserva ya no es nuestra; necesitamos DISPONIBLE libre.
        if (v_actual - v_reservado) < r.cantidad then v_falta_stock := true; end if;
      end if;
    end loop;

    update public.pagos set estado = 'aprobado' where id = p_pago_id;

    -- Pedido cancelado que NO se puede reactivar limpiamente: o ya no hay stock,
    -- o su crédito (saldo a favor / cupón) YA se devolvió al cancelarlo —
    -- reactivarlo regalaría ese crédito además del pedido. El dinero entró, así
    -- que se marca para reembolso manual y NO se reactiva.
    if (not v_sostiene) and (v_falta_stock or v_credito_dev) then
      update public.pedidos set requiere_reembolso = true where id = v_pedido;
      return jsonb_build_object('ok', false, 'requiere_reembolso', true);
    end if;

    -- Paso 2: materializar la venta. Si el pedido sostenía la reserva, además la
    -- liberamos; si estaba cancelado, solo descontamos el stock disponible.
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = false and variante_id is not null
    loop
      if v_sostiene then
        update public.inventario
          set stock_actual = stock_actual - r.cantidad,
              stock_reservado = greatest(0, stock_reservado - r.cantidad),
              actualizado_en = now()
          where variante_id = r.variante_id;
      else
        update public.inventario
          set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
          where variante_id = r.variante_id;
      end if;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
        values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
    end loop;

    update public.pedidos set estado = case
      when exists (select 1 from public.pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::public.estado_pedido
      else 'pagado'::public.estado_pedido end,
      requiere_reembolso = false
    where id = v_pedido;
  else
    -- Un pago YA aprobado no se "rechaza": revertiría el pedido a pendiente
    -- dejando el stock ya vendido y el estado inconsistente. El reembolso de un
    -- pago aprobado va por otra vía (revertir_pago_externo / reembolso manual).
    if v_estado_pago = 'aprobado' then raise exception 'PAGO_APROBADO_NO_RECHAZABLE'; end if;
    -- RECHAZO: solo libera la reserva si el pedido AÚN la sostiene (idempotencia
    -- y no comerse reservas ajenas en un pedido ya cancelado/pagado).
    select estado into v_estado_pedido from public.pedidos where id = v_pedido for update;
    v_sostiene := v_estado_pedido in ('pendiente_pago','por_validar')
      and not exists (select 1 from public.pagos where pedido_id = v_pedido and estado in ('aprobado','rechazado'));
    if v_sostiene then
      for r in select variante_id, cantidad from public.pedido_items
               where pedido_id = v_pedido and es_preventa = false and variante_id is not null
      loop
        perform 1 from public.inventario where variante_id = r.variante_id for update;
        update public.inventario
          set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
          where variante_id = r.variante_id;
      end loop;
    end if;
    update public.pagos set estado = 'rechazado' where id = p_pago_id;
    -- No revivimos un pedido cancelado al rechazar su pago.
    if v_estado_pedido <> 'cancelado' then
      update public.pedidos set estado = 'pendiente_pago' where id = v_pedido;
    end if;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- ── validar_pago_saldo(): mismo endurecimiento para la liquidación de preventa ─
create or replace function public.validar_pago_saldo(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido        uuid;
  v_concepto      text;
  v_estado_pago   public.estado_pago;
  v_estado_pedido public.estado_pedido;
  v_falta_stock   boolean := false;
  v_credito_dev   boolean := false;
  v_actual        int;
  v_reservado     int;
  r               record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select pedido_id, concepto, estado into v_pedido, v_concepto, v_estado_pago
    from public.pagos where id = p_pago_id for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_concepto <> 'saldo' then raise exception 'PAGO_NO_ES_SALDO'; end if;

  if aprobar then
    if v_estado_pago = 'aprobado' then
      return jsonb_build_object('ok', true, 'ya_aprobado', true);
    end if;
    if v_estado_pago = 'rechazado' then raise exception 'PAGO_RECHAZADO_NO_APROBABLE'; end if;

    -- 0034: lock + guarda. La liquidación de saldo descuenta stock de preventa;
    -- un pedido cancelado no debe revivirse a ciegas.
    select estado, credito_devuelto into v_estado_pedido, v_credito_dev
      from public.pedidos where id = v_pedido for update;
    if v_estado_pedido not in ('por_validar','preventa_anticipo','cancelado') then
      raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
    end if;

    for r in select variante_id, sum(cantidad) as cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = true and variante_id is not null
             group by variante_id
    loop
      select stock_actual, stock_reservado into v_actual, v_reservado
        from public.inventario where variante_id = r.variante_id for update;
      if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
      if v_actual < r.cantidad then v_falta_stock := true; end if;
    end loop;

    update public.pagos set estado = 'aprobado' where id = p_pago_id;

    -- Cancelado y no reactivable (sin stock o con crédito ya devuelto): reembolso.
    if v_estado_pedido = 'cancelado' and (v_falta_stock or v_credito_dev) then
      update public.pedidos set requiere_reembolso = true where id = v_pedido;
      return jsonb_build_object('ok', false, 'requiere_reembolso', true);
    end if;
    if v_falta_stock then raise exception 'SIN_STOCK'; end if;

    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = true and variante_id is not null
    loop
      update public.inventario
        set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
        where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
        values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
    end loop;

    update public.pedido_items set saldo_monto = 0
      where pedido_id = v_pedido and es_preventa = true;
    update public.pedidos set estado = 'pagado', requiere_reembolso = false where id = v_pedido;
  else
    if v_estado_pago = 'aprobado' then raise exception 'PAGO_APROBADO_NO_RECHAZABLE'; end if;
    -- 0034: lock del pedido ANTES de leer su estado (antes se leía sin lock y una
    -- cancelación concurrente podía ser pisada, resucitando el pedido).
    select estado into v_estado_pedido from public.pedidos where id = v_pedido for update;
    update public.pagos set estado = 'rechazado' where id = p_pago_id;
    if v_estado_pedido <> 'cancelado' then
      update public.pedidos set estado = 'preventa_anticipo' where id = v_pedido;
    end if;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- ── confirmar_pago_externo(): mismas guardas (higiene para la fase 2 / MP) ──
create or replace function public.confirmar_pago_externo(p_numero text, p_referencia text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido uuid; v_pago_id uuid; v_estado_pago estado_pago;
  v_estado_pedido estado_pedido; v_sostiene boolean; v_falta_stock boolean := false;
  v_credito_dev boolean := false; v_actual int; v_reservado int; r record;
begin
  select id into v_pedido from pedidos where numero = p_numero;
  if v_pedido is null then return jsonb_build_object('ok', false, 'error', 'PEDIDO_INEXISTENTE'); end if;

  select id, estado into v_pago_id, v_estado_pago
    from pagos
   where pedido_id = v_pedido and tipo = 'mercadopago'::metodo_pago
   order by (estado <> 'aprobado'::estado_pago) desc, creado_en desc
   limit 1
   for update;
  if v_pago_id is null then return jsonb_build_object('ok', false, 'error', 'SIN_PAGO'); end if;
  if v_estado_pago = 'aprobado' then return jsonb_build_object('ok', true, 'ya_aprobado', true); end if;

  -- 0034: lock + guarda de estado (igual que validar_pago).
  select estado, credito_devuelto into v_estado_pedido, v_credito_dev
    from pedidos where id = v_pedido for update;
  if v_estado_pedido not in ('pendiente_pago','por_validar','cancelado') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_ESTADO_NO_VALIDABLE');
  end if;
  v_sostiene := v_estado_pedido in ('pendiente_pago','por_validar');

  for r in select variante_id, sum(cantidad) as cantidad from pedido_items
           where pedido_id = v_pedido and es_preventa = false and variante_id is not null
           group by variante_id
  loop
    select stock_actual, stock_reservado into v_actual, v_reservado
      from inventario where variante_id = r.variante_id for update;
    if not found then continue; end if;
    if v_sostiene then
      if v_actual < r.cantidad then v_falta_stock := true; end if;
    else
      if (v_actual - v_reservado) < r.cantidad then v_falta_stock := true; end if;
    end if;
  end loop;

  update pagos set estado = 'aprobado', referencia_externa = coalesce(p_referencia, referencia_externa) where id = v_pago_id;

  -- No reactivar un cancelado sin stock o con crédito ya devuelto → reembolso.
  if v_falta_stock or ((not v_sostiene) and v_credito_dev) then
    update pedidos set requiere_reembolso = true where id = v_pedido;
    return jsonb_build_object('ok', false, 'requiere_reembolso', true);
  end if;

  for r in select variante_id, cantidad from pedido_items
           where pedido_id = v_pedido and es_preventa = false and variante_id is not null
  loop
    if v_sostiene then
      update inventario set stock_actual = stock_actual - r.cantidad,
        stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
        where variante_id = r.variante_id;
    else
      update inventario set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
        where variante_id = r.variante_id;
    end if;
    insert into movimientos_inventario(variante_id, delta, motivo, pedido_id) values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
  end loop;

  update pedidos set estado = case
    when exists (select 1 from pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::estado_pedido
    else 'pagado'::estado_pedido end,
    requiere_reembolso = false
  where id = v_pedido;

  return jsonb_build_object('ok', true);
end;
$$;

-- ── 4. cancelar_pedido(): devuelve saldo a favor y uso de cupón ─────────────
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado    public.estado_pedido;
  v_sostiene  boolean;
  v_cliente   uuid;
  v_saldo_ap  numeric;
  v_cupon     uuid;
  r           record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select estado, cliente_id, saldo_aplicado, cupon_id
    into v_estado, v_cliente, v_saldo_ap, v_cupon
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  v_sostiene := v_estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
    and not exists (select 1 from public.pagos
                     where pedido_id = p_pedido_id
                       and estado in ('aprobado', 'rechazado'));
  if v_sostiene then
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
        where variante_id = r.variante_id;
    end loop;
  end if;

  -- Repone SIEMPRE lo vendido (neto venta_web menos reposiciones previas).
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
        values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id, 'reposicion_cancelacion');
    end if;
  end loop;

  -- 0034: DEVOLVER el crédito que la clienta puso al crear el pedido (idempotente).
  perform public.reponer_credito_pedido(p_pedido_id);

  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now()
   where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- Helper: repone el saldo a favor usado y el uso de cupón de un pedido que se
-- cae (cancelado o vencido). IDEMPOTENTE: marca credito_devuelto y no reembolsa
-- dos veces. Lee del propio pedido (ya bloqueado por quien lo llama).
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

-- ── liberar_reservas_vencidas(): también devuelve crédito al auto-cancelar ──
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
    select id, cliente_id, saldo_aplicado, cupon_id
      from public.pedidos p
      where (
              (estado in ('pendiente_pago', 'por_validar')
               and metodo_pago <> 'contra_entrega'
               and creado_en < now() - interval '24 hours')
           or (estado = 'pendiente_pago'
               and metodo_pago = 'contra_entrega'
               and creado_en < now() - interval '72 hours')
            )
        -- 0034: NUNCA auto-cancelar un pedido con un pago YA aprobado. Un
        -- preventa con anticipo cobrado pasa a 'por_validar' al liquidar el
        -- saldo (crear_pago_saldo_preventa) con un creado_en viejo; sin esta
        -- guarda, el cron lo cancelaba al liquidar, perdiendo el anticipo y el
        -- stock de contado ya vendido. Esos pedidos los vence vencer_anticipos.
        and not exists (select 1 from public.pagos pg
                         where pg.pedido_id = p.id and pg.estado = 'aprobado')
      for update
  loop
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
          set stock_reservado = greatest(0, stock_reservado - r_item.cantidad), actualizado_en = now()
          where variante_id = r_item.variante_id;
      end loop;
    end if;

    -- 0034: al auto-cancelar, devolver saldo a favor usado y uso de cupón.
    perform public.reponer_credito_pedido(r_pedido.id);

    update public.pedidos set estado = 'cancelado' where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;

-- ── 5. vencer_anticipos_preventa(): carrito mixto + lock ────────────────────
create or replace function public.vencer_anticipos_preventa()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido record;
  r        record;
  v_pagado numeric;
  v_cont   int := 0;
begin
  for r_pedido in
    select id, cliente_id, saldo_aplicado, cupon_id
      from public.pedidos
      where estado = 'preventa_anticipo'
        and preventa_lista_en is not null
        and preventa_lista_en < now() - interval '7 days'
      for update
  loop
    -- 0034: repone el stock de contado que YA se vendió (al pagar el anticipo)
    -- y abona a saldo TODO lo que la clienta puso: lo pagado en dinero + el
    -- saldo a favor que usó al crear el pedido. Antes solo abonaba el anticipo
    -- de los renglones de preventa y nunca reponía las piezas de contado.
    for r in
      select mi.variante_id,
             -sum(mi.delta) filter (where mi.motivo = 'venta_web')
               - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                   and mi.nota = 'reposicion_cancelacion'), 0) as a_reponer
        from public.movimientos_inventario mi
        where mi.pedido_id = r_pedido.id and mi.variante_id is not null
        group by mi.variante_id
    loop
      if coalesce(r.a_reponer, 0) > 0 then
        perform 1 from public.inventario where variante_id = r.variante_id for update;
        update public.inventario
          set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
          where variante_id = r.variante_id;
        insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id, nota)
          values (r.variante_id, r.a_reponer, 'ajuste', r_pedido.id, 'reposicion_cancelacion');
      end if;
    end loop;

    if r_pedido.cliente_id is not null then
      select coalesce(sum(monto), 0) into v_pagado
        from public.pagos where pedido_id = r_pedido.id and estado = 'aprobado';
      if (v_pagado + coalesce(r_pedido.saldo_aplicado, 0)) > 0 then
        insert into public.saldos_a_favor(cliente_id, monto, origen, estado, pedido_origen_id)
          values (r_pedido.cliente_id, v_pagado + coalesce(r_pedido.saldo_aplicado, 0),
                  'anticipo_no_liquidado', 'disponible', r_pedido.id);
      end if;
    end if;
    -- Devuelve el uso de cupón (el saldo a favor ya quedó cubierto arriba).
    if r_pedido.cupon_id is not null then
      update public.cupones set usos_actuales = greatest(0, usos_actuales - 1) where id = r_pedido.cupon_id;
    end if;

    -- credito_devuelto=true: esta función ya reembolsó por su cuenta. Mantiene el
    -- invariante "crédito devuelto ⇒ credito_devuelto=true" universal, para que
    -- ningún camino de reactivación (validar_pago*/confirmar_pago_externo) pueda
    -- revivir este pedido y regalar el crédito.
    update public.pedidos set estado = 'cancelado', credito_devuelto = true where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.vencer_anticipos_preventa() from public, anon, authenticated;

-- ── 6. crear_pago_saldo_preventa(): lock del pedido (índice único arriba) ───
create or replace function public.crear_pago_saldo_preventa(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := auth.uid();
  v_cliente_id   uuid;
  v_estado       public.estado_pedido;
  v_lista_en     timestamptz;
  v_saldo        numeric;
  v_pago_id      uuid;
begin
  if v_uid is null then raise exception 'NO_AUTENTICADO'; end if;

  -- 0034: FOR UPDATE del pedido → serializa el doble clic. Con el índice único
  -- parcial uq_pagos_saldo_pendiente, dos pagos de saldo pendientes son imposibles.
  select pe.estado, pe.preventa_lista_en, pe.cliente_id
    into v_estado, v_lista_en, v_cliente_id
    from public.pedidos pe
    join public.clientes c on c.id = pe.cliente_id
    where pe.id = p_pedido_id and c.auth_user_id = v_uid
    for update of pe;
  if not found then raise exception 'PEDIDO_NO_PROPIO'; end if;

  if v_estado <> 'preventa_anticipo' then raise exception 'PEDIDO_NO_LIQUIDABLE'; end if;
  if v_lista_en is null then raise exception 'PREVENTA_NO_LISTA'; end if;

  select coalesce(sum(saldo_monto), 0) into v_saldo
    from public.pedido_items
    where pedido_id = p_pedido_id and es_preventa = true;
  if v_saldo <= 0 then raise exception 'SIN_SALDO_PENDIENTE'; end if;

  select id into v_pago_id from public.pagos
    where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente'
    order by creado_en desc limit 1;

  if v_pago_id is null then
    insert into public.pagos(pedido_id, tipo, monto, estado, concepto)
      values (p_pedido_id, 'transferencia_manual', v_saldo, 'pendiente', 'saldo')
      returning id into v_pago_id;
    update public.pedidos set estado = 'por_validar' where id = p_pedido_id;
  end if;

  return jsonb_build_object('ok', true, 'pago_id', v_pago_id, 'monto', v_saldo);
end;
$$;

-- ── 7. Endurecimiento de permisos de funciones y tabla usuarios_admin ───────
-- productos_stock_bajo: solo personal (antes cualquier usuaria con sesión veía
-- el inventario bajo). El cron la llama con service_role, que pasa el guard.
create or replace function public.productos_stock_bajo(p_umbral int default 3)
returns table(producto text, variante text, disponible int)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'service_role' and not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;
  return query
    select p.nombre,
           nullif(concat_ws(' · ', v.talla, v.color), ''),
           greatest(0, i.stock_actual - i.stock_reservado)
    from public.inventario i
    join public.variantes v on v.id = i.variante_id
    join public.productos p on p.id = v.producto_id
    where p.estado = 'activo' and v.activo = true
      and (i.stock_actual - i.stock_reservado) <= p_umbral
    order by (i.stock_actual - i.stock_reservado) asc, p.nombre;
end;
$$;
revoke all on function public.productos_stock_bajo(int) from public, anon;
grant execute on function public.productos_stock_bajo(int) to authenticated, service_role;

-- Función de trigger: fuera de la API pública (defensa en profundidad). NO se
-- toca consumir_rate_limit: el login/checkout de visitantes la invoca como anon
-- y revocarla rompería el rate limit (falla-cerrado = bloquearía el acceso).
revoke execute on function public.puntos_segun_estado_pedido() from anon, authenticated;

-- usuarios_admin: solo una ADMINISTRADORA puede crear/editar/borrar personal
-- (anti-autoascenso de un rol menor). La lectura sigue para todo el personal.
drop policy if exists usuarios_admin_admin_all on public.usuarios_admin;
create policy usuarios_admin_select on public.usuarios_admin
  for select to authenticated using (public.es_admin());
create policy usuarios_admin_escritura on public.usuarios_admin
  for all to authenticated
  using (public.es_administradora())
  with check (public.es_administradora());
