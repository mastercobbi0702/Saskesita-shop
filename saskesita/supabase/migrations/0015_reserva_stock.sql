-- ============================================================================
-- Saskesita · 0015 · Reserva temporal de stock (anti-sobreventa entre crear y pagar)
-- ----------------------------------------------------------------------------
-- PROBLEMA: hoy el stock SOLO se descuenta al VALIDAR el pago. Entre crear el
-- pedido y pagarlo (transferencia/contra entrega), dos clientes podían comprar
-- la última unidad: ambos checkouts pasaban la validación `stock_actual >=
-- cantidad` porque ninguno había descontado todavía. Resultado: sobreventa.
--
-- SOLUCIÓN: una RESERVA temporal. Al CREAR el pedido reservamos el stock de los
-- renglones NO preventa; al PAGAR la reserva se materializa en venta; si no se
-- paga (rechazo, cancelación sin pago, o vencimiento a 24h) se LIBERA la reserva.
-- El stock DISPONIBLE para vender pasa a ser `stock_actual - stock_reservado`.
--
-- ----------------------------------------------------------------------------
-- INVARIANTE CRÍTICO (una unidad NUNCA se cuenta dos veces):
--
--   crear (no preventa)                 → stock_reservado += cantidad
--   pagar (validar_pago aprobar)        → stock_actual    -= cantidad
--                                         stock_reservado -= cantidad   (se materializa)
--   rechazar (validar_pago !aprobar)    → stock_reservado -= cantidad   (se libera)
--   cancelar pedido NO pagado           → stock_reservado -= cantidad   (se libera)
--   vencer reserva (>24h sin pagar)     → stock_reservado -= cantidad + cancelar
--   cancelar pedido YA pagado           → stock_actual    += cantidad   (reposición)
--
-- Reglas de oro:
--   · La preventa NO reserva (no hay stock al momento; el stock se descuenta al
--     liquidar el saldo en validar_pago_saldo, que NO toca stock_reservado).
--   · stock_reservado JAMÁS queda negativo: toda resta usa greatest(0, ...).
--   · Al pagar se hace actual-=c Y reservado-=c en la MISMA transacción: la
--     unidad sale de "reservada" y entra en "vendida" sin doble conteo.
--   · Cancelar un pedido NO pagado solo libera la reserva (nunca se descontó
--     stock_actual). Cancelar uno YA pagado repone stock_actual (la reserva ya
--     se había liberado al pagar) y NO toca stock_reservado.
--
-- Se reescriben (create or replace) partiendo del cuerpo VIGENTE de cada una,
-- sin perder NADA de lo existente:
--   · crear_pedido        (vigente: 0013)  → + reserva al crear
--   · validar_pago        (vigente: 0012)  → + materializa/libera reserva
--   · cancelar_pedido     (vigente: 0014)  → libera reserva o repone según estado
--   · validar_pago_saldo  (vigente: 0014)  → CONFIRMADO sin cambios funcionales
--                                            (preventa no reserva; no toca reservado)
-- Se crea liberar_reservas_vencidas() (cron horario). Se reponen los GRANTs.
-- YA APLICADA EN PRODUCCIÓN (verificado: la columna inventario.stock_reservado
-- existe en la nube). Las migraciones 0016+ parten de este estado vivo.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Columna inventario.stock_reservado
-- ----------------------------------------------------------------------------
-- Unidades comprometidas por pedidos creados pero aún SIN pagar. El stock
-- DISPONIBLE para vender = stock_actual - stock_reservado. Nunca negativo.
alter table public.inventario
  add column if not exists stock_reservado int not null default 0;

comment on column public.inventario.stock_reservado is
  'Unidades comprometidas por pedidos sin pagar (reserva temporal). El stock DISPONIBLE para vender = stock_actual - stock_reservado. Se incrementa al crear el pedido (renglones no preventa) y se libera al pagar/rechazar/cancelar/vencer. Nunca negativo.';

-- Constraint idempotente: stock_reservado >= 0.
do $$
begin
  alter table public.inventario
    add constraint chk_stock_reservado_no_negativo check (stock_reservado >= 0);
exception when duplicate_object then
  null; -- el constraint ya existe; no es error.
end $$;

-- ----------------------------------------------------------------------------
-- 2) crear_pedido (partiendo de 0013): + RESERVA del stock de renglones NO preventa
-- ----------------------------------------------------------------------------
-- Cambios respecto a 0013 (TODO lo demás IDÉNTICO):
--   · Para cada renglón NO preventa: FOR UPDATE sobre inventario, valida contra
--     el DISPONIBLE (stock_actual - stock_reservado) >= cantidad → si no,
--     'SIN_STOCK'; e incrementa stock_reservado += cantidad.
--   · Los renglones de preventa NO reservan (no hay stock al momento).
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

    -- RESERVA: solo los renglones NO preventa reservan stock (la preventa no
    -- tiene stock al momento; su descuento ocurre al liquidar el saldo). Tomamos
    -- FOR UPDATE la fila de inventario, validamos contra el DISPONIBLE
    -- (stock_actual - stock_reservado) — no contra el actual — y reservamos.
    if not v_prod.es_preventa then
      select stock_actual, stock_reservado
        into v_stock_actual, v_stock_reservado
        from inventario where variante_id = v_variante_id
        for update;
      -- Si no hay fila de inventario, no hay stock disponible que reservar.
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

-- GRANTs equivalentes a 0013: la ejecuta el invitado y el cliente con sesión.
revoke all on function public.crear_pedido(jsonb) from public;
grant execute on function public.crear_pedido(jsonb) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) validar_pago (partiendo de 0012): la reserva se MATERIALIZA o se LIBERA
-- ----------------------------------------------------------------------------
-- Cambios respecto a 0012 (TODO lo demás IDÉNTICO):
--   · APROBAR (y NO idempotente-ya-aprobado): por cada renglón NO preventa, con
--     FOR UPDATE: stock_actual -= cantidad Y stock_reservado = greatest(0,
--     stock_reservado - cantidad). La unidad pasa de "reservada" a "vendida":
--     no se doble-cuenta. Conserva movimiento 'venta_web', verificación de
--     stock, idempotencia y estados.
--   · RECHAZAR: libera la reserva → por cada renglón NO preventa, FOR UPDATE,
--     stock_reservado = greatest(0, stock_reservado - cantidad). El pedido a
--     'pendiente_pago' como ya hacía. IDEMPOTENCIA: solo libera si el pago NO
--     estaba ya 'rechazado' (evita re-liberar dos veces la misma reserva).
create or replace function public.validar_pago(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido       uuid;
  v_tipo         public.metodo_pago;
  v_estado_pago  public.estado_pago;
  v_stock        int;
  r              record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- Tomamos el pago con lock para serializar aprobaciones concurrentes del
  -- mismo pago (evita carreras entre dos validaciones simultáneas).
  select pedido_id, tipo, estado
    into v_pedido, v_tipo, v_estado_pago
    from public.pagos where id = p_pago_id
    for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;

  -- Esta bandeja solo valida transferencias manuales. El resto se confirma por
  -- otra vía (webhook / contra entrega) y no debe descontar stock aquí.
  if v_tipo <> 'transferencia_manual' then
    raise exception 'METODO_NO_VALIDABLE_MANUALMENTE';
  end if;

  if aprobar then
    -- IDEMPOTENCIA: si ya está aprobado, no volver a descontar inventario.
    if v_estado_pago = 'aprobado' then
      return jsonb_build_object('ok', true, 'ya_aprobado', true);
    end if;

    update public.pagos set estado = 'aprobado' where id = p_pago_id;

    -- Materialización de la reserva en venta para los renglones que NO son
    -- preventa, con lock y verificación de stock suficiente. La unidad que
    -- estaba RESERVADA pasa a VENDIDA: descontamos stock_actual Y liberamos
    -- stock_reservado en la misma transacción (no se cuenta dos veces).
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = v_pedido and es_preventa = false and variante_id is not null
    loop
      -- FOR UPDATE: bloquea la fila de inventario hasta el commit; cualquier otra
      -- aprobación/ajuste que toque esta variante espera su turno.
      select stock_actual into v_stock
        from public.inventario where variante_id = r.variante_id
        for update;
      if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
      if v_stock < r.cantidad then raise exception 'SIN_STOCK'; end if;

      update public.inventario
        set stock_actual = stock_actual - r.cantidad,
            stock_reservado = greatest(0, stock_reservado - r.cantidad),
            actualizado_en = now()
        where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
        values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
    end loop;

    update public.pedidos set estado = case
      when exists (select 1 from public.pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::public.estado_pedido
      else 'pagado'::public.estado_pedido end
    where id = v_pedido;
  else
    -- RECHAZO: liberamos la reserva tomada al crear el pedido. IDEMPOTENCIA:
    -- solo si el pago NO estaba ya 'rechazado' (de lo contrario re-liberaríamos
    -- una reserva ya liberada y descuadraríamos stock_reservado).
    if v_estado_pago <> 'rechazado' then
      for r in select variante_id, cantidad from public.pedido_items
               where pedido_id = v_pedido and es_preventa = false and variante_id is not null
      loop
        perform 1 from public.inventario where variante_id = r.variante_id for update;
        update public.inventario
          set stock_reservado = greatest(0, stock_reservado - r.cantidad),
              actualizado_en = now()
          where variante_id = r.variante_id;
      end loop;
    end if;

    update public.pagos set estado = 'rechazado' where id = p_pago_id;
    update public.pedidos set estado = 'pendiente_pago' where id = v_pedido;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- GRANTs equivalentes a 0012: solo el admin autenticado puede ejecutarla.
revoke execute on function public.validar_pago(uuid, boolean) from public, anon;
grant execute on function public.validar_pago(uuid, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 4) cancelar_pedido (partiendo de 0014): libera reserva o repone según estado
-- ----------------------------------------------------------------------------
-- Cambios respecto a 0014: ANTES de cambiar nada capturamos el estado del pedido
-- y bifurcamos:
--   · NO pagado (pendiente_pago, por_validar, preventa_anticipo): la reserva
--     sigue activa → liberamos la reserva de cada renglón NO preventa
--     (stock_reservado = greatest(0, ...)). NO se repone stock_actual: nunca se
--     descontó. (preventa_anticipo: solo el anticipo está pagado; el stock de
--     los renglones de preventa NUNCA se reservó ni descontó — su descuento
--     ocurre al liquidar el saldo; y aquí no hay renglones no-preventa pagados.)
--   · YA pagado / en flujo de envío (pagado, en_preparacion, enviado,
--     en_reparto): el stock_actual ya se descontó y la reserva ya se liberó al
--     pagar → reponemos stock_actual con el mecanismo existente de 0014
--     (movimiento inverso de 'venta_web' no revertido). NO tocamos
--     stock_reservado.
-- Idempotencia: si ya está 'cancelado', return sin hacer nada.
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  r        record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- Capturamos el estado ANTES de tocar nada: decide si liberamos la reserva
  -- (pedido sin pagar) o reponemos stock_actual (pedido ya pagado/en envío).
  select estado into v_estado from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  -- IDEMPOTENCIA: si ya está cancelado, no repongas/liberes dos veces.
  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  if v_estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo') then
    -- Pedido NO pagado: la reserva del stock sigue activa. Solo la LIBERAMOS;
    -- NO reponemos stock_actual porque nunca se descontó.
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r.cantidad),
            actualizado_en = now()
        where variante_id = r.variante_id;
    end loop;
  else
    -- Pedido YA pagado / en flujo de envío: el stock_actual ya se descontó al
    -- pagar (y la reserva se liberó entonces). REPONEMOS stock_actual con el
    -- mecanismo de 0014 y NO tocamos stock_reservado.
    --
    -- Reposición: por cada variante, suma de los movimientos 'venta_web'
    -- (negativos) menos las reposiciones ya hechas ('ajuste' con nota de
    -- cancelación). Si el neto vendido es positivo, lo devolvemos al stock.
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
        -- Lock de la fila de inventario antes de reponer.
        perform 1 from public.inventario where variante_id = r.variante_id for update;
        update public.inventario
          set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
          where variante_id = r.variante_id;
        insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id, nota)
          values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id,
                  'reposicion_cancelacion');
      end if;
    end loop;
  end if;

  update public.pedidos set estado = 'cancelado' where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- GRANTs equivalentes a 0014: solo el admin autenticado puede ejecutarla.
revoke all on function public.cancelar_pedido(uuid, text) from public, anon;
grant execute on function public.cancelar_pedido(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5) liberar_reservas_vencidas() (NUEVA): libera reservas de pedidos sin pagar
-- ----------------------------------------------------------------------------
-- Por cada pedido en 'pendiente_pago' o 'por_validar' creado hace más de 24h:
-- por cada renglón NO preventa libera la reserva (stock_reservado = greatest(0,
-- stock_reservado - cantidad) con FOR UPDATE) y deja el pedido en 'cancelado'.
-- Devuelve el número de pedidos liberados. No toca 'preventa_anticipo' (ese
-- ciclo lo cierra vencer_anticipos_preventa a 7 días, y la preventa no reserva).
-- SECURITY DEFINER; NO expuesta a anon/authenticated (solo el cron la corre).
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
      where estado in ('pendiente_pago', 'por_validar')
        and creado_en < now() - interval '24 hours'
      for update
  loop
    -- Libera la reserva de cada renglón NO preventa de este pedido.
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

    update public.pedidos set estado = 'cancelado' where id = r_pedido.id;
    v_cont := v_cont + 1;
  end loop;

  return v_cont;
end;
$$;

-- Cron: NO expuesta a anon/authenticated. Solo postgres/service_role la corren.
revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) validar_pago_saldo: CONFIRMADO sin cambios funcionales
-- ----------------------------------------------------------------------------
-- La preventa NO reserva (no hay stock al crear el pedido), así que al liquidar
-- el saldo se descuenta stock_actual SIN tocar stock_reservado — que ya es lo
-- que hace la versión vigente de 0014. NO se reescribe aquí: confirmamos que
-- 0014 sigue siendo correcta bajo el modelo de reserva. Si en el futuro se
-- reescribiera, debe quedar idéntica salvo seguir SIN tocar stock_reservado.

-- ----------------------------------------------------------------------------
-- 7) Programación con pg_cron (idempotente) — CADA HORA
-- ----------------------------------------------------------------------------
-- Corre cada hora en el minuto 0 ('0 * * * *'). Mismo patrón try/exception que
-- 0014: si pg_cron no estuviera disponible, el bloque NO falla la migración (la
-- función queda creada y el coordinador puede programarla a mano).
do $$
begin
  create extension if not exists pg_cron;

  -- Si ya existe el job con este nombre, lo quitamos para reprogramar limpio.
  if exists (select 1 from cron.job where jobname = 'liberar-reservas-saskesita') then
    perform cron.unschedule('liberar-reservas-saskesita');
  end if;

  perform cron.schedule(
    'liberar-reservas-saskesita',
    '0 * * * *',
    $cron$select public.liberar_reservas_vencidas();$cron$
  );
exception when others then
  -- pg_cron no disponible (o sin permisos): no abortamos la migración.
  raise notice 'pg_cron no disponible: programa liberar_reservas_vencidas() manualmente. Detalle: %', sqlerrm;
end $$;
