-- =============================================================================
-- 0040_preventas_de_primera.sql · Fase 5 «Preventas de primera» · EXPAND
--
-- Spec: docs/superpowers/specs/2026-11-27-preventas-design.md (su Anexo A
-- prevalece). Parte de la 0036 y la 0037 (fase 3) aplicadas; plan:
-- docs/superpowers/plans/2026-11-30-fase5-preventas.md.
--
-- Re-ejecutable: add column if not exists, drop … if exists antes de cada
-- constraint y trigger, create or replace. Sin cambios a tipos enum. En
-- producción lo pega la usuaria en el SQL Editor (runbook 0040-preventas).
-- Su cierre (VALIDATE del CHECK de la fecha) es 0041_preventas_cierre.sql.
-- =============================================================================
begin;
set local lock_timeout = '5s';

-- >>> P0 guardas
do $$
declare
  v_n     int;
  v_lista text;
begin
  if to_regprocedure('public._registrar_llegada(uuid, uuid[])') is null
     or to_regprocedure('public._cancelar_renglones_preventa(uuid, uuid[], text, text)') is null then
    raise exception 'GUARDA_FASE5: falta la 0036 (fase 3); aplícala antes';
  end if;
  -- Spec §1, condición previa: ninguna preventa sin fecha estimada (LFPC 53 fr. IV).
  select count(*), left(string_agg(nombre || ' (' || id || ')', ', '), 1000) into v_n, v_lista
    from public.productos where es_preventa and fecha_estimada_llegada is null;
  if v_n > 0 then
    raise exception 'GUARDA_FASE5 fecha: % preventa(s) sin fecha estimada. La dueña la captura en el panel antes de aplicar: %',
      v_n, v_lista;
  end if;
end $$;
-- <<< P0

-- >>> P1 esquema (spec §1)
alter table public.productos
  add column if not exists preventa_cierre_en timestamptz,
  add column if not exists preventa_cupo int,
  add column if not exists preventa_limite_por_persona int,
  add column if not exists preventa_cancelada_en timestamptz;
comment on column public.productos.preventa_cierre_en is 'Fase 5: después de esta hora ya no se aparta. null = sin cierre.';
comment on column public.productos.preventa_cupo is 'Fase 5: piezas máximas en preventa (todas las variantes). null = sin límite.';
comment on column public.productos.preventa_limite_por_persona is 'Fase 5: piezas máximas por clienta (mismo correo o teléfono), sumando sus pedidos.';

alter table public.productos drop constraint if exists chk_productos_preventa_cupo;
alter table public.productos add constraint chk_productos_preventa_cupo
  check (preventa_cupo is null or preventa_cupo > 0);
alter table public.productos drop constraint if exists chk_productos_preventa_limite;
alter table public.productos add constraint chk_productos_preventa_limite
  check (preventa_limite_por_persona is null or preventa_limite_por_persona > 0);

-- Fecha obligatoria en preventa: NOT VALID aquí (se exige en todo INSERT/UPDATE
-- desde ya); la valida 0041. Solo se crea si no existe, para que re-aplicar esta
-- migración no quite la validación que hizo el cierre.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'chk_productos_preventa_fecha' and conrelid = 'public.productos'::regclass) then
    alter table public.productos add constraint chk_productos_preventa_fecha
      check (not es_preventa or fecha_estimada_llegada is not null) not valid;
  end if;
end $$;

-- D6: la clienta saltada a mano conserva su lugar para la próxima llegada.
alter table public.pedido_items add column if not exists saltado_en timestamptz;
comment on column public.pedido_items.saltado_en is 'Fase 5 (D6): la dueña la saltó en la fila; la siguiente llegada con piezas nuevas la regresa.';

-- La fila y el cupo leen los renglones de preventa por variante.
create index if not exists idx_items_preventa_variante on public.pedido_items(variante_id) where es_preventa;
-- <<< P1

-- >>> P2 cupo y resumen (Tarea 2)
-- Piezas que ocupan cupo (spec §1 «Qué cuenta»; supuesto 1 del plan): renglón de
-- preventa activo, pedido no cancelado y anticipo aprobado, o pago inicial pendiente
-- y vigente, o con un comprobante en revisión (con comprobante el pedido ya no
-- vence). Con correo o teléfono, solo los de esa persona (límite por persona).
create or replace function public._apartadas_preventa(
  p_producto_id uuid, p_email text default null, p_telefono text default null)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(i.cantidad), 0)::int
    from public.pedido_items i
    join public.variantes v on v.id = i.variante_id
    join public.pedidos pe on pe.id = i.pedido_id
   where v.producto_id = p_producto_id
     and i.es_preventa and i.cancelado_en is null
     and pe.estado <> 'cancelado'
     and ((p_email is null and p_telefono is null)
          or lower(pe.email) = p_email
          or (p_telefono is not null and pe.telefono = p_telefono))
     and exists (select 1
                   from public.pagos g
                  where g.pedido_id = pe.id and g.concepto in ('anticipo', 'completo')
                    and (g.estado = 'aprobado'
                         or (g.estado = 'pendiente' and g.cerrado_en is null
                             and (g.vence_en > now()
                                  or exists (select 1 from public.comprobantes c
                                              where c.pago_id = g.id and c.estado_revision = 'en_revision')))));
$$;
revoke all on function public._apartadas_preventa(uuid, text, text) from public, anon, authenticated, service_role;

-- Contadores públicos (spec §1): sin pedidos ni clientas. La tienda web los cachea
-- 60 s con la etiqueta `productos`; la verdad la decide crear_pedido.
create or replace function public.preventa_resumen(p_producto_ids uuid[])
returns table (producto_id uuid, piezas_apartadas int, cupo int, lugares_restantes int)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, a.n, pr.preventa_cupo,
         case when pr.preventa_cupo is null then null else greatest(pr.preventa_cupo - a.n, 0) end
    from public.productos pr
    cross join lateral (select public._apartadas_preventa(pr.id) as n) a
   where pr.id = any (p_producto_ids)
     and coalesce(cardinality(p_producto_ids), 0) <= 100
     and pr.es_preventa and pr.estado = 'activo';
$$;
revoke all on function public.preventa_resumen(uuid[]) from public;
grant execute on function public.preventa_resumen(uuid[]) to anon, authenticated, service_role;
-- <<< P2

-- >>> P3 reglas al apartar (Tarea 2)
-- Spec §2: dentro de crear_pedido, antes del inventario. Bloquea los productos de
-- preventa del carrito por id asc (orden de locks §3.1) y revisa, con los valores
-- releídos después del bloqueo, el cierre, el cupo y el límite por persona.
-- `variantes` en el detail deja que el checkout ajuste el carrito.
create or replace function public._apartar_preventas(p_items jsonb, p_email text, p_telefono text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r      record;
  v_ya   int;
  v_mias int;
begin
  perform 1
     from public.productos pr
    where pr.es_preventa
      and pr.id in (select v.producto_id from public.variantes v
                     where v.id in (select (x.value ->> 'variante_id')::uuid from jsonb_array_elements(p_items) x))
    order by pr.id
      for update;

  for r in
    select pr.id, pr.nombre, pr.preventa_cierre_en, pr.preventa_cupo, pr.preventa_limite_por_persona,
           sum(greatest(1, coalesce((x.value ->> 'cantidad')::int, 1)))::int as cantidad,
           jsonb_agg(v.id order by v.id) as variantes
      from jsonb_array_elements(p_items) x
      join public.variantes v on v.id = (x.value ->> 'variante_id')::uuid
      join public.productos pr on pr.id = v.producto_id
     where pr.es_preventa
     group by pr.id
     order by pr.id
  loop
    if r.preventa_cierre_en is not null and now() >= r.preventa_cierre_en then
      raise exception 'PREVENTA_CERRADA'
        using detail = jsonb_build_object('producto', r.nombre, 'variantes', r.variantes)::text;
    end if;
    if r.preventa_cupo is not null then
      v_ya := public._apartadas_preventa(r.id);
      if v_ya + r.cantidad > r.preventa_cupo then
        raise exception 'PREVENTA_SIN_CUPO'
          using detail = jsonb_build_object('producto', r.nombre, 'variantes', r.variantes,
                                            'lugares', greatest(r.preventa_cupo - v_ya, 0))::text;
      end if;
    end if;
    if r.preventa_limite_por_persona is not null then
      v_mias := public._apartadas_preventa(r.id, p_email, p_telefono);
      if v_mias + r.cantidad > r.preventa_limite_por_persona then
        raise exception 'PREVENTA_LIMITE_PERSONA'
          using detail = jsonb_build_object('producto', r.nombre, 'variantes', r.variantes,
                                            'limite', r.preventa_limite_por_persona, 'ya', v_mias)::text;
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function public._apartar_preventas(jsonb, text, text) from public, anon, authenticated, service_role;
-- <<< P3

-- >>> P4 crear_pedido (Tarea 2)
-- Copia LITERAL de crear_pedido de la 0036 §B (3b). Única diferencia: la línea
-- «fase 5» llama a _apartar_preventas (spec §2). Sin revoke/grant: create or
-- replace conserva los permisos (desde 0036_activar, solo service_role).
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
-- <<< P4

-- >>> P5 fila y reparto (Tareas 3 y 4)
-- Quién está en la fila de una variante (D6): pedidos con el anticipo aprobado y un renglón
-- de preventa de esa variante sin llegada ni cancelar, en orden de compra. Con
-- p_con_saltadas (la llegada con piezas nuevas) también los saltados: recuperan su lugar.
-- Solo lee: quien la usa para bloquear (repartir_fila, saltar_en_fila) relee con todo bloqueado.
create or replace function public._fila_preventa(p_variante_id uuid, p_con_saltadas boolean default false)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(pe.id order by pe.creado_en, pe.id), '{}')
    from public.pedidos pe
   where pe.estado = 'preventa_anticipo'
     and exists (select 1 from public.pagos g
                  where g.pedido_id = pe.id and g.concepto in ('anticipo', 'completo') and g.estado = 'aprobado')
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = pe.id and i.variante_id = p_variante_id and i.es_preventa
                    and i.cancelado_en is null and i.llegada_registrada_en is null
                    and (i.saltado_en is null or p_con_saltadas));
$$;
revoke all on function public._fila_preventa(uuid, boolean) from public, anon, authenticated, service_role;

-- D6 (spec §3): reparte el disponible de una variante en ORDEN ESTRICTO de compra
-- (pedidos.creado_en, id) entre los pedidos con el anticipo aprobado. A la que toca
-- se le completa lo que alcance; si no alcanza, se le guardan las piezas y nadie se
-- le adelanta. Con p_llegaron > 0 (solo la llegada del panel) suma las piezas con
-- ajustar_inventario ('reabasto') y las saltadas recuperan su lugar. Con
-- p_esperar = false (triggers) no espera ningún bloqueo: falla con
-- lock_not_available y quien llama lo deja para «Repartir».
create or replace function public.repartir_fila(
  p_variante_id uuid, p_esperar boolean default true, p_llegaron int default 0, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fila    uuid[];
  v_id      uuid;
  v_disp    int;
  v_n       int;
  v_res     jsonb;
  v_reparto jsonb := '[]'::jsonb;
  r         record;
begin
  v_fila := public._fila_preventa(p_variante_id, p_llegaron > 0);

  -- Orden de locks (§3.1): por pedido de la fila, pagos pendientes → pedido; al final, el inventario.
  foreach v_id in array v_fila loop
    if p_esperar then
      perform 1 from public.pagos where pedido_id = v_id and estado = 'pendiente' order by id for update;
      perform 1 from public.pedidos where id = v_id for update;
    else
      perform 1 from public.pagos where pedido_id = v_id and estado = 'pendiente' order by id for update nowait;
      perform 1 from public.pedidos where id = v_id for update nowait;
    end if;
  end loop;
  if p_esperar then
    perform 1 from public.inventario where variante_id = p_variante_id for update;
  else
    perform 1 from public.inventario where variante_id = p_variante_id for update nowait;
  end if;
  if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;

  if p_llegaron > 0 then
    update public.pedido_items set saltado_en = null
     where variante_id = p_variante_id and saltado_en is not null and pedido_id = any (v_fila);
    perform public.ajustar_inventario(p_variante_id, p_llegaron, 'reabasto',
              concat_ws(' · ', 'llegada de preventa', nullif(btrim(coalesce(p_nota, '')), '')));
  end if;
  select stock_actual - stock_reservado into v_disp from public.inventario where variante_id = p_variante_id;

  -- Se relee con todo bloqueado: lo cancelado o llegado mientras se esperaba ya no cuenta.
  for r in
    select i.id, i.pedido_id, pe.numero, i.cantidad - i.piezas_apartadas as falta
      from public.pedido_items i
      join public.pedidos pe on pe.id = i.pedido_id
     where pe.id = any (v_fila) and pe.estado = 'preventa_anticipo'
       and i.variante_id = p_variante_id and i.es_preventa and i.cancelado_en is null
       and i.llegada_registrada_en is null and i.saltado_en is null
     order by pe.creado_en, pe.id
  loop
    exit when v_disp <= 0;
    v_n := least(v_disp, r.falta);
    v_res := null;
    if v_n = r.falta then
      -- Completa con la lógica de la fase 3: aparta, marca la llegada, ofertas de retraso
      -- sin efecto y, si ya llegó todo el pedido, «¡Llegó!» (_paso_lista).
      v_res := public._registrar_llegada(r.pedido_id, array[r.id]);
    else
      update public.inventario set stock_reservado = stock_reservado + v_n, actualizado_en = now()
       where variante_id = p_variante_id;
      update public.pedido_items set piezas_apartadas = piezas_apartadas + v_n where id = r.id;
    end if;
    v_disp := v_disp - v_n;
    v_reparto := v_reparto || jsonb_build_array(jsonb_build_object(
      'pedido_id', r.pedido_id, 'numero', r.numero, 'item_id', r.id, 'piezas', v_n,
      'estado', case when v_n < r.falta then 'guardadas'
                     when coalesce((v_res ->> 'lista')::boolean, false) then 'lista'
                     else 'completa' end));
    exit when v_n < r.falta;  -- D6: se le guardan; nadie se le adelanta
  end loop;

  return jsonb_build_object('ok', true, 'reparto', v_reparto, 'disponible', greatest(v_disp, 0));
end;
$$;
revoke all on function public.repartir_fila(uuid, boolean, int, text) from public, anon, authenticated, service_role;

-- D6: registrar la llegada de un renglón con un pedido más viejo de esa variante
-- esperando (anticipo aprobado, sin llegada, sin salto) es FUERA_DE_TURNO. Rige para
-- registrar_llegada, marcar_preventa_lista y cualquier vía nueva. repartir_fila
-- siempre completa en orden, así que nunca lo dispara.
create or replace function public._preventa_en_turno()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from public.pedidos yo
      join public.pedido_items j on j.variante_id = new.variante_id and j.id <> new.id
      join public.pedidos pj on pj.id = j.pedido_id
     where yo.id = new.pedido_id
       and j.es_preventa and j.cancelado_en is null and j.llegada_registrada_en is null and j.saltado_en is null
       and pj.estado = 'preventa_anticipo'
       and exists (select 1 from public.pagos g
                    where g.pedido_id = pj.id and g.concepto in ('anticipo', 'completo') and g.estado = 'aprobado')
       and (pj.creado_en, pj.id) < (yo.creado_en, yo.id)) then
    raise exception 'FUERA_DE_TURNO';
  end if;
  return new;
end;
$$;
revoke all on function public._preventa_en_turno() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedido_items_en_turno on public.pedido_items;
create trigger trg_pedido_items_en_turno
  before update of llegada_registrada_en on public.pedido_items
  for each row
  when (new.es_preventa and old.llegada_registrada_en is null and new.llegada_registrada_en is not null
        and new.piezas_apartadas > old.piezas_apartadas)
  execute function public._preventa_en_turno();
-- Reparto desde un trigger (supuesto 5 del plan): sin esperar bloqueos y sin tumbar
-- a quien lo llamó (una cancelación o un vencimiento).
create or replace function public._repartir_sin_esperar(p_variante_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- cancelar_preventa_producto lo apaga: lo liberado no pasa a pedidos que cancela la misma corrida.
  if coalesce(current_setting('saskesita.sin_reparto', true), '') = 'on'
     or not exists (select 1 from public.inventario
                     where variante_id = p_variante_id and stock_actual > stock_reservado) then
    return;
  end if;
  begin
    perform public.repartir_fila(p_variante_id, false);
  exception
    when lock_not_available or deadlock_detected then
      null;  -- otro proceso tiene un pedido de la fila: el panel lo muestra «por repartir»
    when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('repartir_fila', null, p_variante_id || ': ' || sqlerrm, now());
  end;
end;
$$;
revoke all on function public._repartir_sin_esperar(uuid) from public, anon, authenticated, service_role;

-- Gancho de «Avísame» (fase 4, look-and-feel §7: preventa_lugar y preventa_reabre).
-- La fase 5 lo llama cuando se libera cupo o se mueve el cierre; la fase 4 trae el real.
-- Solo se crea el stub si no existe, para no pisar a la fase 4.
do $$
begin
  if to_regprocedure('public._disparar_avisame_preventa(uuid)') is null then
    create function public._disparar_avisame_preventa(p_producto_id uuid)
    returns int language sql stable security definer set search_path = '' as 'select 0';
    revoke all on function public._disparar_avisame_preventa(uuid) from public, anon, authenticated, service_role;
  end if;
end $$;

-- La premisa «sigue comprable» (`_avisame_comprable`) es SOLO de la fase 4 (su S22): ya pide,
-- para preventa_lugar y preventa_reabre, cierre nulo o futuro y lugares_restantes > 0 de
-- preventa_resumen, con SQL dinámico (vale en cualquier orden). Aquí NO se redefine (cruce
-- de planes): esta fase solo pone los nombres que lee (preventa_cierre_en, preventa_cupo y
-- preventa_resumen) y llama al gancho desde los triggers de abajo.

-- Renglón de preventa: (a) cancelado → cupo liberado; (b) piezas devueltas al
-- inventario por la cancelación del renglón o del pedido → pasan a la siguiente
-- (D6). Una venta (saldo aprobado) baja piezas sin cancelar: no dispara nada.
create or replace function public._preventa_items_cambio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.cancelado_en is null and new.cancelado_en is not null then
    perform public._disparar_avisame_preventa(v.producto_id) from public.variantes v where v.id = new.variante_id;
  end if;
  if new.piezas_apartadas < old.piezas_apartadas and new.variante_id is not null
     and (new.cancelado_en is not null
          or exists (select 1 from public.pedidos pe where pe.id = new.pedido_id and pe.estado = 'cancelado')) then
    perform public._repartir_sin_esperar(new.variante_id);
  end if;
  return null;
end;
$$;
revoke all on function public._preventa_items_cambio() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedido_items_preventa on public.pedido_items;
create trigger trg_pedido_items_preventa
  after update of cancelado_en, piezas_apartadas on public.pedido_items
  for each row when (new.es_preventa)
  execute function public._preventa_items_cambio();

-- Pedido cancelado → cupo liberado («Avísame»). Las piezas las devuelve el trigger 9
-- de 3a y las reparte trg_pedido_items_preventa. Un anticipo verificado NO reparte
-- solo (supuesto 6): lo disponible lo reparte la dueña con «Repartir», con vista previa.
create or replace function public._preventa_pedido_cambio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select distinct v.producto_id
      from public.pedido_items i
      join public.variantes v on v.id = i.variante_id
     where i.pedido_id = new.id and i.es_preventa
     order by 1
  loop
    perform public._disparar_avisame_preventa(r.producto_id);
  end loop;
  return null;
end;
$$;
revoke all on function public._preventa_pedido_cambio() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedidos_preventa on public.pedidos;
create trigger trg_pedidos_preventa
  after update of estado on public.pedidos
  for each row
  when (old.estado is distinct from new.estado and new.estado = 'cancelado')
  execute function public._preventa_pedido_cambio();

-- Producto: se movió el cierre o el cupo → puede haber lugar otra vez («Avísame»).
create or replace function public._preventa_producto_cambio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._disparar_avisame_preventa(new.id);
  return null;
end;
$$;
revoke all on function public._preventa_producto_cambio() from public, anon, authenticated, service_role;
drop trigger if exists trg_productos_preventa on public.productos;
create trigger trg_productos_preventa
  after update of preventa_cierre_en, preventa_cupo on public.productos
  for each row
  when (new.es_preventa and (old.preventa_cierre_en is distinct from new.preventa_cierre_en
                             or old.preventa_cupo is distinct from new.preventa_cupo))
  execute function public._preventa_producto_cambio();
-- <<< P5

-- >>> P6 producto y panel (Tareas 5 y 6)
-- [P administradora, auxiliar] Llegada por producto (spec §3): suma las piezas
-- (movimiento 'reabasto') y las reparte en orden estricto. Con 0 piezas solo
-- reparte lo disponible («Repartir» del panel).
create or replace function public.registrar_llegada_producto(
  p_variante_id uuid, p_piezas_llegaron int, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_es  boolean;
  v_res jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_piezas_llegaron is null or p_piezas_llegaron not between 0 and 999 then
    raise exception 'PIEZAS_INVALIDAS';
  end if;
  -- Orden de locks (§3.1): el producto primero; repartir_fila sigue con la fila y el inventario.
  select pr.es_preventa into v_es
    from public.productos pr
    join public.variantes v on v.producto_id = pr.id
   where v.id = p_variante_id
     for update of pr;
  if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;
  if not v_es then raise exception 'NO_ES_PREVENTA'; end if;

  v_res := public.repartir_fila(p_variante_id, true, p_piezas_llegaron, p_nota);
  return v_res || jsonb_build_object(
    'variante_id', p_variante_id,
    'piezas_llegaron', p_piezas_llegaron,
    -- COH-17: un anticipo con comprobante en revisión aún no tiene lugar; la dueña lo revisa primero.
    'revisar_primero', (select coalesce(jsonb_agg(distinct pe.numero), '[]'::jsonb)
                          from public.pedido_items i
                          join public.pedidos pe on pe.id = i.pedido_id
                         where i.variante_id = p_variante_id and i.es_preventa and i.cancelado_en is null
                           and i.llegada_registrada_en is null
                           and pe.estado in ('pendiente_pago', 'por_validar')
                           and exists (select 1
                                         from public.pagos g
                                         join public.comprobantes c on c.pago_id = g.id
                                        where g.pedido_id = pe.id and g.concepto in ('anticipo', 'completo')
                                          and c.estado_revision = 'en_revision')));
end;
$$;
revoke all on function public.registrar_llegada_producto(uuid, int, text) from public, anon, authenticated;
grant execute on function public.registrar_llegada_producto(uuid, int, text) to authenticated;

-- [P administradora, auxiliar] Vista previa (spec §3: «no hay sorpresas»): corre la
-- llegada de verdad y la deshace con una excepción propia. Mismo código, mismo reparto.
create or replace function public.vista_previa_llegada_producto(p_variante_id uuid, p_piezas_llegaron int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  begin
    v_res := public.registrar_llegada_producto(p_variante_id, p_piezas_llegaron, null);
    raise exception 'VISTA_PREVIA';
  exception when raise_exception then
    if sqlerrm <> 'VISTA_PREVIA' then raise; end if;
  end;
  return v_res || jsonb_build_object('vista_previa', true);
end;
$$;
revoke all on function public.vista_previa_llegada_producto(uuid, int) from public, anon, authenticated;
grant execute on function public.vista_previa_llegada_producto(uuid, int) to authenticated;
-- [P administradora] D6: la dueña salta a la siguiente de la fila; lo que tenía
-- guardado pasa a las siguientes y ella conserva su lugar para la próxima llegada.
create or replace function public.saltar_en_fila(p_item_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i    public.pedido_items;
  v_prod uuid;
  v_lock uuid[];
  v_id   uuid;
  v_res  jsonb;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- (Dos lecturas: mezclar un registro y un escalar en un mismo `into` es frágil en plpgsql.)
  select v.producto_id into v_prod
    from public.pedido_items i join public.variantes v on v.id = i.variante_id
   where i.id = p_item_id and i.es_preventa;
  if not found then raise exception 'RENGLON_INVALIDO'; end if;
  select * into v_i from public.pedido_items where id = p_item_id;

  -- Orden de locks (§3.1): producto → [pagos → pedido] de TODA la fila, en orden de compra →
  -- inventario. repartir_fila espera esos mismos bloqueos, así que se toman ANTES de tocar el
  -- inventario: si no, una cancelación o un vencimiento que ya tiene su pedido y pide el
  -- inventario se interbloquearía con este salto (40P01). El pedido de este renglón se bloquea
  -- siempre, aunque ya no esté en la fila (para poder responder NO_ESTA_EN_FILA con todo quieto).
  -- shortcut: un anticipo que se verifique entre este bloqueo y el reparto se bloquea después del
  -- inventario; verificar un anticipo no toca el inventario de una preventa (supuesto 6), así que
  -- no puede formar un ciclo. Revisar si eso cambia.
  perform 1 from public.productos where id = v_prod for update;
  select array_agg(pe.id order by pe.creado_en, pe.id) into v_lock
    from public.pedidos pe
   where pe.id = v_i.pedido_id or pe.id = any (public._fila_preventa(v_i.variante_id, false));
  foreach v_id in array v_lock loop
    perform 1 from public.pagos where pedido_id = v_id and estado = 'pendiente' order by id for update;
    perform 1 from public.pedidos where id = v_id for update;
  end loop;
  select * into v_i from public.pedido_items where id = p_item_id;
  if v_i.cancelado_en is not null or v_i.llegada_registrada_en is not null or v_i.saltado_en is not null
     or not exists (select 1 from public.pedidos pe
                     where pe.id = v_i.pedido_id and pe.estado = 'preventa_anticipo')
     or not exists (select 1 from public.pagos g
                     where g.pedido_id = v_i.pedido_id and g.concepto in ('anticipo', 'completo')
                       and g.estado = 'aprobado') then
    raise exception 'NO_ESTA_EN_FILA';
  end if;
  perform 1 from public.inventario where variante_id = v_i.variante_id for update;

  if v_i.piezas_apartadas > 0 then
    update public.inventario
       set stock_reservado = greatest(0, stock_reservado - v_i.piezas_apartadas), actualizado_en = now()
     where variante_id = v_i.variante_id;
  end if;
  update public.pedido_items set saltado_en = now(), piezas_apartadas = 0 where id = p_item_id;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedido_items', p_item_id, 'SALTAR_EN_FILA',
          jsonb_build_object('piezas_apartadas', v_i.piezas_apartadas),
          jsonb_build_object('motivo', btrim(p_motivo), 'pedido_id', v_i.pedido_id));

  v_res := public.repartir_fila(v_i.variante_id, true);
  return jsonb_build_object('ok', true, 'piezas_liberadas', v_i.piezas_apartadas, 'reparto', v_res -> 'reparto');
end;
$$;
revoke all on function public.saltar_en_fila(uuid, text) from public, anon, authenticated;
grant execute on function public.saltar_en_fila(uuid, text) to authenticated;

-- [P administradora] Spec §4: cambia la fecha estimada y avisa a cada pedido con
-- renglones abiertos de este producto («Nueva fecha estimada», docs/legal §3.7).
-- NO mueve llegada_prometida: los 90 días cuentan desde la promesa al comprar.
-- Reabre el detector de retraso para los renglones cuya oferta ya terminó, salvo
-- los de quien eligió «Prefiero esperar» (decisión 12).
create or replace function public.cambiar_fecha_estimada(p_producto_id uuid, p_fecha date, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prod public.productos;
  v_hoy  date := (now() at time zone 'America/Mexico_City')::date;
  v_n    int := 0;
  v_re   int;
  r      record;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_fecha is null or p_fecha <= v_hoy then raise exception 'FECHA_INVALIDA'; end if;
  select * into v_prod from public.productos where id = p_producto_id for update;
  if not found or not v_prod.es_preventa then raise exception 'NO_ES_PREVENTA'; end if;
  if v_prod.fecha_estimada_llegada = p_fecha then
    return jsonb_build_object('ok', true, 'sin_cambio', true, 'avisadas', 0, 'reabiertos', 0);
  end if;

  update public.productos set fecha_estimada_llegada = p_fecha where id = p_producto_id;

  update public.pedido_items i
     set retraso_ofrecido_en = null
    from public.variantes v
   where v.id = i.variante_id and v.producto_id = p_producto_id
     and i.es_preventa and i.cancelado_en is null and i.llegada_registrada_en is null
     and i.retraso_ofrecido_en is not null and i.espera_elegida_en is null
     and not exists (select 1 from public.compensacion_renglones cr where cr.pedido_item_id = i.id);
  get diagnostics v_re = row_count;

  -- shortcut: si el pedido se cancela antes de que salga este correo, sale igual
  -- (_premisa_aviso de 3f no filtra este tipo); ventana de minutos. Agregarlo a su lista si molesta.
  for r in
    select distinct pe.id
      from public.pedido_items i
      join public.variantes v on v.id = i.variante_id
      join public.pedidos pe on pe.id = i.pedido_id
     where v.producto_id = p_producto_id and i.es_preventa and i.cancelado_en is null
       and i.llegada_registrada_en is null
       and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
  loop
    perform public._encolar_aviso(r.id, 'preventa_nueva_fecha', 'clienta',
              jsonb_build_object('producto_id', p_producto_id, 'producto', v_prod.nombre, 'fecha_estimada', p_fecha),
              'fecha:' || r.id || ':' || p_producto_id || ':' || p_fecha, now() + interval '7 days');
    v_n := v_n + 1;
  end loop;

  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('productos', p_producto_id, 'CAMBIAR_FECHA_ESTIMADA',
          jsonb_build_object('fecha_estimada_llegada', v_prod.fecha_estimada_llegada),
          jsonb_build_object('fecha_estimada_llegada', p_fecha, 'nota', nullif(btrim(coalesce(p_nota, '')), ''),
                             'avisadas', v_n, 'reabiertos', v_re));
  return jsonb_build_object('ok', true, 'avisadas', v_n, 'reabiertos', v_re);
end;
$$;
revoke all on function public.cambiar_fecha_estimada(uuid, date, text) from public, anon, authenticated;
grant execute on function public.cambiar_fecha_estimada(uuid, date, text) to authenticated;

-- [P administradora] Spec §5: el proveedor canceló el producto. Cancela en cada
-- pedido los renglones que aún no llegan (núcleo de 3d, causa 'proveedor': oferta
-- de reembolso o saldo a favor + bono si bono_activo; pendiente_pago cae sin
-- compensación). Los pedidos con comprobante en revisión NO se tocan: van en
-- «revísalos primero» y se puede volver a correr. Lo que libera no se reparte
-- (supuesto 10): queda como existencia para «Pasar a existencia».
create or replace function public.cancelar_preventa_producto(p_producto_id uuid, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prod    public.productos;
  v_res     jsonb;
  v_ok      int := 0;
  v_revisar jsonb := '[]'::jsonb;
  v_errores jsonb := '[]'::jsonb;
  r         record;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then raise exception 'MOTIVO_INVALIDO'; end if;
  -- Orden de locks (§3.1): el producto primero; el núcleo bloquea cada pedido (pagos → pedido).
  select * into v_prod from public.productos where id = p_producto_id for update;
  if not found or not v_prod.es_preventa then raise exception 'NO_ES_PREVENTA'; end if;

  perform set_config('saskesita.sin_reparto', 'on', true);
  for r in
    select pe.id, pe.numero, array_agg(i.id order by i.id) as items,
           (pe.estado = 'por_validar'
            or exists (select 1 from public.pagos g join public.comprobantes c on c.pago_id = g.id
                        where g.pedido_id = pe.id and c.estado_revision = 'en_revision')) as en_revision
      from public.pedido_items i
      join public.variantes v on v.id = i.variante_id
      join public.pedidos pe on pe.id = i.pedido_id
     where v.producto_id = p_producto_id and i.es_preventa and i.cancelado_en is null
       and i.llegada_registrada_en is null
       and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
     group by pe.id
     order by pe.creado_en, pe.id
  loop
    if r.en_revision then
      v_revisar := v_revisar || to_jsonb(r.numero);
      continue;
    end if;
    begin
      v_res := public._cancelar_renglones_preventa(r.id, r.items, 'proveedor', btrim(p_nota));
      if coalesce((v_res ->> 'ok')::boolean, false) then
        v_ok := v_ok + 1;
      else
        v_errores := v_errores || jsonb_build_array(jsonb_build_object('numero', r.numero, 'error', v_res ->> 'error'));
      end if;
    exception when others then
      -- Un pedido que falla no detiene a los demás; se reporta y se puede volver a correr.
      v_errores := v_errores || jsonb_build_array(jsonb_build_object('numero', r.numero, 'error', sqlerrm));
    end;
  end loop;
  perform set_config('saskesita.sin_reparto', '', true);

  update public.productos
     set preventa_cancelada_en = coalesce(preventa_cancelada_en, now()), estado = 'inactivo'
   where id = p_producto_id;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('productos', p_producto_id, 'CANCELAR_PREVENTA_PROVEEDOR',
          jsonb_build_object('estado', v_prod.estado, 'preventa_cancelada_en', v_prod.preventa_cancelada_en),
          jsonb_build_object('nota', btrim(p_nota), 'cancelados', v_ok, 'revisar_primero', v_revisar, 'errores', v_errores));
  return jsonb_build_object('ok', true, 'cancelados', v_ok, 'revisar_primero', v_revisar, 'errores', v_errores);
end;
$$;
revoke all on function public.cancelar_preventa_producto(uuid, text) from public, anon, authenticated;
grant execute on function public.cancelar_preventa_producto(uuid, text) to authenticated;

-- [P administradora, auxiliar] Lista «Preventas» (spec §6): conteos en piezas y
-- estado derivado (spec §1; sin columna). Con p_producto_id, solo ese producto.
create or replace function public.panel_preventas(p_producto_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by (x.cancelada_en is not null), x.cierre_en nulls last, x.nombre)
      from (
        select pr.id as producto_id, pr.nombre, pr.slug, pr.imagenes[1] as foto,
               pr.preventa_cierre_en as cierre_en, pr.preventa_cupo as cupo,
               pr.preventa_limite_por_persona as limite, pr.fecha_estimada_llegada as fecha_estimada,
               pr.preventa_cancelada_en as cancelada_en,
               ap.n as apartadas,
               coalesce(c.pagadas, 0) as pagadas, coalesce(c.por_liquidar, 0) as por_liquidar,
               coalesce(c.en_gracia, 0) as en_gracia, coalesce(c.llegadas, 0) as llegadas,
               coalesce(c.canceladas, 0) as canceladas, coalesce(c.esperando, 0) as esperando,
               coalesce(c.abiertos, 0) as abiertos, coalesce(d.disponible, 0) as disponible,
               case
                 when pr.preventa_cancelada_en is not null then 'cancelada'
                 when coalesce(c.llegadas, 0) > 0 and coalesce(c.abiertos, 0) > 0 then 'llegando'
                 when pr.preventa_cierre_en is not null and now() >= pr.preventa_cierre_en
                   then case when coalesce(c.abiertos, 0) > 0 then 'cerrada' else 'terminada' end
                 when pr.preventa_cupo is not null and ap.n >= pr.preventa_cupo then 'cupo_lleno'
                 else 'abierta'
               end as estado
          from public.productos pr
          cross join lateral (select public._apartadas_preventa(pr.id) as n) ap
          left join lateral (
            select sum(i.cantidad) filter (where i.cancelado_en is null and pe.estado not in ('cancelado', 'pendiente_pago', 'por_validar')
                                             and i.saldo_monto = 0)::int as pagadas,
                   sum(i.cantidad) filter (where i.cancelado_en is null and pe.estado <> 'cancelado'
                                             and i.llegada_registrada_en is not null and i.saldo_monto > 0
                                             and (s.vence_en is null or s.vence_en >= now()))::int as por_liquidar,
                   sum(i.cantidad) filter (where i.cancelado_en is null and pe.estado <> 'cancelado'
                                             and i.llegada_registrada_en is not null and i.saldo_monto > 0
                                             and s.vence_en < now())::int as en_gracia,
                   sum(i.cantidad) filter (where i.cancelado_en is null and pe.estado <> 'cancelado'
                                             and i.llegada_registrada_en is not null)::int as llegadas,
                   sum(i.cantidad) filter (where i.cancelado_en is not null)::int as canceladas,
                   sum(i.cantidad) filter (where i.cancelado_en is null and pe.estado = 'preventa_anticipo'
                                             and i.llegada_registrada_en is null and i.saltado_en is null)::int as esperando,
                   sum(i.cantidad) filter (where i.cancelado_en is null and i.llegada_registrada_en is null
                                             and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo'))::int as abiertos
              from public.pedido_items i
              join public.variantes v on v.id = i.variante_id
              join public.pedidos pe on pe.id = i.pedido_id
              left join lateral (select g.vence_en from public.pagos g
                                  where g.pedido_id = pe.id and g.concepto = 'saldo' and g.estado = 'pendiente'
                                    and g.cerrado_en is null
                                  order by g.creado_en desc limit 1) s on true
             where v.producto_id = pr.id and i.es_preventa) c on true
          left join lateral (
            select sum(greatest(inv.stock_actual - inv.stock_reservado, 0))::int as disponible
              from public.variantes v join public.inventario inv on inv.variante_id = v.id
             where v.producto_id = pr.id) d on true
         where (pr.es_preventa or pr.preventa_cancelada_en is not null)
           and (p_producto_id is null or pr.id = p_producto_id)
      ) x), '[]'::jsonb);
end;
$$;
revoke all on function public.panel_preventas(uuid) from public, anon, authenticated;
grant execute on function public.panel_preventas(uuid) to authenticated;

-- [P administradora, auxiliar] Detalle «Preventas» (spec §6): la fila en orden de
-- compra (sin cancelados ni entregados) y lo disponible por variante.
create or replace function public.panel_fila_preventa(p_producto_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return jsonb_build_object(
    'producto', public.panel_preventas(p_producto_id) -> 0,
    'variantes', (select coalesce(jsonb_agg(jsonb_build_object(
                           'id', v.id,
                           'descripcion', nullif(concat_ws(' · ', v.talla, v.color), ''),
                           'disponible', greatest(coalesce(inv.stock_actual - inv.stock_reservado, 0), 0))
                         order by v.creado_en, v.id), '[]'::jsonb)
                    from public.variantes v
                    left join public.inventario inv on inv.variante_id = v.id
                   where v.producto_id = p_producto_id and v.activo),
    'fila', (select coalesce(jsonb_agg(jsonb_build_object(
                      'item_id', i.id, 'pedido_id', pe.id, 'numero', pe.numero,
                      'clienta', pe.direccion_envio ->> 'nombre_destinatario',
                      'variante_id', i.variante_id, 'variante_desc', i.variante_desc,
                      'cantidad', i.cantidad, 'piezas_apartadas', i.piezas_apartadas,
                      'anticipo', i.anticipo_monto, 'saldo', i.saldo_monto, 'pedido_estado', pe.estado,
                      'verificado', exists (select 1 from public.pagos g
                                             where g.pedido_id = pe.id and g.concepto in ('anticipo', 'completo')
                                               and g.estado = 'aprobado'),
                      'en_revision', exists (select 1 from public.pagos g
                                               join public.comprobantes c on c.pago_id = g.id
                                              where g.pedido_id = pe.id and c.estado_revision = 'en_revision'),
                      'llegada_registrada_en', i.llegada_registrada_en, 'saltado_en', i.saltado_en,
                      'saldo_vence', (select g.vence_en from public.pagos g
                                       where g.pedido_id = pe.id and g.concepto = 'saldo' and g.estado = 'pendiente'
                                         and g.cerrado_en is null
                                       order by g.creado_en desc limit 1))
                    order by pe.creado_en, pe.id), '[]'::jsonb)
               from public.pedido_items i
               join public.variantes v on v.id = i.variante_id
               join public.pedidos pe on pe.id = i.pedido_id
              where v.producto_id = p_producto_id and i.es_preventa and i.cancelado_en is null
                and pe.estado not in ('cancelado', 'entregado')));
end;
$$;
revoke all on function public.panel_fila_preventa(uuid) from public, anon, authenticated;
grant execute on function public.panel_fila_preventa(uuid) to authenticated;

-- <<< P6

commit;
