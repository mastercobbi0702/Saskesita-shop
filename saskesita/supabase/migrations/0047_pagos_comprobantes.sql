-- ============================================================================
-- Saskesita · 0047 · Pagos por transferencia y comprobantes (plan «antes de
-- encender», B3)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0047:`):
-- - §1 · A/H3 (cimientos de «sin intentos», T&C 4.5): la marca «Me escribió a
--   tiempo» (pagos.clienta_escribio_en, D3), la espera después de vencer el
--   plazo, cuando ya no le quedan intentos, antes de cancelar sola
--   (plazos.sin_intentos_espera_horas = 72, D2) y _pago_sin_subida, que dice
--   si la clienta ya no puede subir otro comprobante a ese pago.
-- - §2 · A/H3 (V4): tras 3 rechazos u 8 comprobantes la clienta ya no puede
--   subir, pero la administradora adjunta desde el panel el comprobante bueno
--   (T&C 4.5). El tope de 3 en revisión sigue para todos.
--   B7-ter T1 (D-d): el panel también adjunta el saldo de una preventa que se
--   canceló por no liquidarse en un mixto que sigue vivo con lo de existencia
--   (ya enviado o en preparación), para registrarlo y compensarlo (0049).
--   Revisión de B7-ter T1: «cayó» se mide por el saldo (_preventa_caida, §9):
--   otra preventa del mismo mixto pagada al 100 % no lo impide.
-- - §3 · A/H3 (D3): registrar_clienta_escribio, la RPC del panel que pone la
--   marca «Me escribió a tiempo» en el pago inicial sin intentos.
-- - §4 · A/H3 y A/H2: liberar_reservas_vencidas no cancela un pedido con la
--   marca, espera 72 h después de vencer el plazo si la clienta ya no puede
--   subir, y cancelado_plazo dice cuántas rondas se rechazaron, si se quedó sin
--   intentos y si subió algún comprobante.
-- - §5 · A/H2 (V3, V6): «Cerrar sin aviso» solo en tardíos y con «duplicado» o
--   «no_corresponde»; el rechazo de un tardío avisa con su ventana de 7 días, no
--   con el plazo vencido, dice si la clienta ya no puede subir (sin_subida) y
--   el rechazo que la deja sin intentos encola el recordatorio «escríbenos».
--   El faltante de «monto incompleto» es menor que el monto del pago (B3-bis T22).
--   Revisión de B7-ter T1: el rechazo del saldo de una preventa caída en un mixto
--   vivo (reabierto como tardío) no recorre el plazo ni le pide otro comprobante:
--   el aviso va sin vence_en y con preventa_caida («escríbenos por WhatsApp»).
-- - §6 · A/H3 (V6, D6): la premisa de los avisos de pedido no deja salir el
--   «súbelo» ni «Te dimos más tiempo» a quien ya no puede subir (salvo el plazo
--   nuevo de preventa, datos.plazo_nuevo), ni recordatorio con la marca.
-- - §7 · A/H12 (V8, D5): aprobar_revision pide la fecha de la transferencia
--   para reactivar o compensar un tardío y para compensar un pedido abierto;
--   vale la del panel o la guardada al adjuntar, del día del pedido a hoy.
-- - §8 · A/H3: la vista «Esperando pago» (v_pagos_esperando) lleva la marca
--   clienta_escribio_en y sin_subida, para que el panel señale los pagos sin
--   intentos. Sigue con security_invoker.
-- - §9 · B3-bis T21 (§4.6 «Monto incompleto»): mi_pedido lleva el faltante de
--   cada ronda previa, para que «Mi pedido» diga cuánto falta como el correo.
--   B7-ter T1 (1): _regla_vencida_aplicada, nueva e interna, da la regla de la
--   preventa vencida que se aplicó sin depender del aviso que se purga; la leen
--   mi_pedido y, en la 0049, _revertir_pena_preventa y dar_plazo_nuevo_preventa.
--   Revisión de B7-ter T1: _preventa_caida (la preventa del pedido vivo cayó por
--   no liquidarse y no queda otra con saldo) y _limite_saldo_vencido (la fecha
--   límite del saldo: el vencimiento con que se cerró, de la bitácora, más la
--   gracia), nuevas e internas; las leen §2, §5 y, en la 0049, aprobar_revision,
--   _revertir_pena_preventa y dar_plazo_nuevo_preventa.
-- - §10 · B7-ter T1 (D-a): adjuntar_comprobante_panel (de la 0036) no acepta una
--   fecha de la transferencia anterior a la compra (FECHA_TRANSFERENCIA_INVALIDA):
--   esa fecha decide si se quita la pena de una preventa.
-- version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0047.sql
-- Guía: docs/runbooks/antes-de-encender.md §0047
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if public.version_esquema() < 36 then
    raise exception 'Falta la 0036 (version_esquema >= 36): aplícala antes';
  end if;
  -- La premisa de los avisos de pedido (0039 la renombró): B3 la redefine.
  if to_regprocedure('public._premisa_aviso_pedido(public.avisos)') is null then
    raise exception 'Falta _premisa_aviso_pedido (0039): aplícala antes';
  end if;
  if to_regprocedure('public._plazo(text)') is null then
    raise exception 'Falta _plazo (0036): aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0046.
  if to_regclass('public.saldo_consumos') is null then
    raise exception 'Falta la 0046 (saldo_consumos): aplícala antes';
  end if;
end $$;

-- >>> 0047 §1 · Marca, espera y _pago_sin_subida (A/H3)
-- La marca «Me escribió a tiempo» (D3): hora del mensaje de la clienta, anterior
-- al plazo. Con ella el pedido no se cancela solo. La pone el panel con
-- registrar_clienta_escribio (§3); nace null.
alter table public.pagos add column if not exists clienta_escribio_en timestamptz;
comment on column public.pagos.clienta_escribio_en is
  'Marca «Me escribió a tiempo» (0047, D3): hora en que la clienta escribió antes del plazo; con ella no se cancela sola.';

-- D2: cuando la clienta ya no puede subir, la tienda espera 72 h después de
-- vencer el plazo (vence_en + 72 h, §4) antes de cancelar sola; no cuenta desde
-- el último rechazo. No pisa un valor ya ajustado. Todo uso lleva
-- coalesce(…, 72): _plazo da null si falta la clave.
update public.configuracion
   set valor = valor || '{"sin_intentos_espera_horas": 72}'::jsonb
 where clave = 'plazos' and not (valor ? 'sin_intentos_espera_horas');

-- ¿La clienta ya no puede subir otro comprobante a este pago? Espejo del
-- LIMITE_COMPROBANTES de _pago_subible (0036): 8 comprobantes en total, o 3
-- rondas rechazadas que no son «monto incompleto». Sin la clave en plazos,
-- _pago_subible no pone límite; aquí lo mismo da false.
create or replace function public._pago_sin_subida(p_pago_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           count(*) >= public._plazo('max_comprobantes')
           or count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                                and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto')
              >= public._plazo('max_rechazos'),
           false)
    from public.comprobantes c
   where c.pago_id = p_pago_id;
$$;
revoke all on function public._pago_sin_subida(uuid) from public, anon, authenticated, service_role;
-- <<< 0047 §1

-- >>> 0047 §2 · El panel adjunta tras los 3 rechazos (A/H3, V4)
-- Copia completa de la 0036 (Tarea 10, trigger 1); solo cambia el tope
-- (`-- 0047:`). Los triggers no se recrean: llaman a la función por su nombre.
create or replace function public._comprobantes_antes_insertar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago    record;
  v_ped     record;
  v_vieja   boolean := coalesce(current_setting('saskesita.via_rpc', true), '') <> 'on'
                       and coalesce(auth.role(), '') in ('authenticated', 'anon');
  v_en_rev  int;
  v_total   int;
  v_rech    int;
  v_ultima  smallint;
  v_cerrada boolean;
begin
  select g.id, g.pedido_id, g.estado, g.tipo, g.cerrado_en,
         g.concepto  -- 0047 (B7-ter T1, D-d)
    into v_pago
    from public.pagos g where g.id = new.pago_id for update;
  if not found then
    raise exception 'PAGO_NO_ACEPTA_COMPROBANTE';
  end if;
  select p.estado, p.cancelado_origen, p.cancelado_en into v_ped
    from public.pedidos p where p.id = v_pago.pedido_id for update;
  if v_pago.estado <> 'pendiente' or v_pago.tipo <> 'transferencia_manual' or v_pago.cerrado_en is not null then
    raise exception 'PAGO_NO_ACEPTA_COMPROBANTE';
  end if;

  if v_vieja then
    -- Vía vieja (cuenta, 0002 + 0014), viva hasta la activación (3k).
    new.origen := 'cuenta';
    new.subido_por := auth.uid();
    new.subido_en := now();
    new.nota := null;
    new.sha256 := null;
    new.mime := null;
    new.tamano_bytes := null;
    new.acceso_id := null;
    if new.archivo_url is null or auth.uid() is null
       or new.archivo_url not like auth.uid()::text || '/%'
       or not exists (select 1 from storage.objects o
                       where o.bucket_id = 'comprobantes' and o.name = new.archivo_url) then
      raise exception 'RUTA_INVALIDA';
    end if;
  end if;
  new.estado_revision := 'en_revision';
  new.motivo_rechazo := null;
  new.tipo_rechazo := null;
  new.faltante := null;
  new.revisado_por := null;
  new.revisado_en := null;

  if v_ped.estado = 'cancelado' then
    if new.origen = 'panel' then
      null;  -- el panel adjunta en cualquier cancelado (v_pagos_tardios, 3b)
    elsif v_ped.cancelado_origen = any (case when v_vieja then array['plazo']
                                             else array['plazo','proveedor','clienta'] end)
          and v_ped.cancelado_en >= now() - make_interval(days => public._plazo('tardio_dias')::int) then
      null;  -- comprobante tardío
    else
      raise exception 'PEDIDO_CERRADO';
    end if;
  elsif v_ped.estado not in ('pendiente_pago','por_validar','preventa_anticipo')
        -- 0047 (B7-ter T1, D-d): el panel adjunta el saldo de una preventa que venció en un mixto que
        -- sigue vivo con lo de existencia (_revertir_pena_preventa lo reabrió como tardío, 0049).
        -- Revisión: con el criterio de aprobar_revision (_preventa_caida, §9), por el saldo.
        and not (new.origen = 'panel' and v_pago.concepto = 'saldo'
                 and public._preventa_caida(v_pago.pedido_id)) then
    raise exception 'PEDIDO_CERRADO';
  end if;

  -- §1.3: topes por pago, bajo el lock del pago.
  select count(*) filter (where c.estado_revision = 'en_revision'),
         count(*),
         count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                           and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto'),
         max(c.ronda)
    into v_en_rev, v_total, v_rech, v_ultima
    from public.comprobantes c where c.pago_id = new.pago_id;
  -- 0047: (A/H3) el panel adjunta el comprobante bueno tras hablar con la clienta
  -- (T&C 4.5), aunque ella ya gastó sus 3 intentos o llegó a 8 comprobantes. El
  -- tope de 3 en revisión sigue para todos. `is distinct from`, no `<>`: con un
  -- origen nulo, `<>` daría null y dejaría pasar la inserción. Nadie se hace pasar
  -- por el panel: la vía vieja fuerza origen 'cuenta' (arriba).
  if v_en_rev >= public._plazo('max_en_revision')
     or (new.origen is distinct from 'panel'
         and (v_total >= public._plazo('max_comprobantes') or v_rech >= public._plazo('max_rechazos'))) then
    raise exception 'LIMITE_COMPROBANTES';
  end if;
  -- La ronda sigue abierta mientras nada de ella se haya resuelto.
  select exists (select 1 from public.comprobantes c
                  where c.pago_id = new.pago_id and c.ronda = v_ultima
                    and c.estado_revision in ('aceptado','rechazado','archivado'))
    into v_cerrada;
  new.ronda := case when v_ultima is null then 1 when v_cerrada then v_ultima + 1 else v_ultima end;
  return new;
end;
$$;
revoke all on function public._comprobantes_antes_insertar() from public, anon, authenticated, service_role;
-- <<< 0047 §2

-- >>> 0047 §3 · «Me escribió a tiempo»: registrar_clienta_escribio (A/H3, D3)
-- La administradora o la auxiliar marca que la clienta, ya sin intentos (3
-- rechazos u 8 comprobantes), le escribió antes de que venciera su plazo. Con la
-- marca el pedido no se cancela solo. Solo el pago inicial (contado o anticipo);
-- el saldo de preventa queda fuera. Sin correo: «Mi pedido» lo dice. pagos es de
-- solo lectura para el personal (0036): la marca solo entra por aquí. Lo que se
-- repite no cambia la hora ni deja otra fila en la bitácora. La marca no se
-- quita: una hora anterior al pedido (error de captura) se rechaza.
create or replace function public.registrar_clienta_escribio(p_pago_id uuid, p_escribio_en timestamptz, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_creado timestamptz;
  v_nota   text := btrim(coalesce(p_nota, ''));
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_escribio_en is null or char_length(v_nota) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- §3.1: orden de locks pago → pedido.
  select id, pedido_id, tipo, concepto, estado, vence_en, cerrado_en, clienta_escribio_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then
    raise exception 'PAGO_INEXISTENTE';
  end if;
  select estado, creado_en into v_estado, v_creado from public.pedidos where id = v_pago.pedido_id for update;
  if v_estado = 'cancelado' then
    raise exception 'PEDIDO_CERRADO';
  end if;
  if v_pago.tipo <> 'transferencia_manual' or v_pago.estado <> 'pendiente' or v_pago.cerrado_en is not null
     or v_pago.vence_en is null or v_pago.concepto not in ('completo','anticipo') or v_estado <> 'pendiente_pago' then
    raise exception 'PAGO_NO_PENDIENTE';
  end if;
  if v_pago.clienta_escribio_en is not null then
    return jsonb_build_object('ok', true, 'ya_marcado', true, 'clienta_escribio_en', v_pago.clienta_escribio_en);
  end if;
  -- Con intentos, la clienta sube su comprobante desde el sitio.
  if not public._pago_sin_subida(p_pago_id) then
    raise exception 'PAGO_CON_INTENTOS';
  end if;
  -- La hora del mensaje: antes del plazo y no en el futuro (5 min de holgura de reloj).
  if p_escribio_en > now() + interval '5 minutes' or p_escribio_en > v_pago.vence_en then
    raise exception 'ESCRIBIO_FUERA_DE_PLAZO';
  end if;
  -- …y no antes del pedido (misma holgura): 2025 por 2026 no deja una marca que no se quita.
  if p_escribio_en < v_creado - interval '5 minutes' then
    raise exception 'ESCRIBIO_ANTES_DEL_PEDIDO';
  end if;
  update public.pagos set clienta_escribio_en = p_escribio_en where id = p_pago_id;
  -- actor_auth_uid toma auth.uid() por omisión (0017).
  insert into public.auditoria_pedidos(tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pagos', p_pago_id, 'CLIENTA_ESCRIBIO', null,
          jsonb_build_object('escribio_en', p_escribio_en, 'nota', v_nota));
  return jsonb_build_object('ok', true, 'clienta_escribio_en', p_escribio_en);
end;
$$;
revoke all on function public.registrar_clienta_escribio(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.registrar_clienta_escribio(uuid, timestamptz, text) to authenticated;
-- <<< 0047 §3

-- >>> 0047 §4 · El proceso automático respeta la marca y la espera (A/H3, A/H2)
-- Copia completa de la 0036 (B4); los cambios van marcados con `-- 0047:`.
-- - Con la marca «Me escribió a tiempo» el pedido nunca se cancela solo (D3).
-- - Si la clienta ya no puede subir (3 rechazos u 8 comprobantes), espera
--   plazos.sin_intentos_espera_horas (72 h) después de vencer el plazo antes de
--   cancelar (D2).
-- - cancelado_plazo dice cuántas rondas se rechazaron, si se quedó sin intentos
--   y si subió algún comprobante (subio; B3-bis T19), para que el correo no
--   diga «no recibimos tu comprobante» (A/H2). Si nunca subió nada, datos
--   sigue siendo solo {tardio_hasta}.
create or replace function public.liberar_reservas_vencidas()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido  record;
  r_item    record;
  v_cont    int := 0;
  v_pend    int;
  v_bloq    int;
  v_horas_t int := public._plazo('transferencia_horas')::int;
  v_horas_m int := public._plazo('mercadopago_horas')::int;
  -- 0047: espera después de vencer el plazo cuando la clienta ya no puede subir
  -- (D2), y lo que el aviso cuenta del pago inicial.
  v_espera   int := coalesce(public._plazo('sin_intentos_espera_horas'), 72)::int;
  v_pago_ini uuid;
  v_rech     int;
  v_sin      boolean;
  v_subio    boolean;
begin
  for r_pedido in
    select p.id, p.metodo_pago
      from public.pedidos p
     where p.estado in ('pendiente_pago', 'por_validar')
       -- 0034: nunca un pedido con un pago ya aprobado.
       and not exists (select 1 from public.pagos pg
                        where pg.pedido_id = p.id and pg.estado = 'aprobado')
       -- 0035/0036: nunca con una ronda abierta (I6).
       and not exists (select 1
                         from public.comprobantes c
                         join public.pagos pg on pg.id = c.pago_id
                        where pg.pedido_id = p.id and pg.estado = 'pendiente'
                          and pg.tipo = 'transferencia_manual'
                          and c.estado_revision = 'en_revision')
       and (
             -- (A) transferencia: pago inicial pendiente, con monto y sin cerrar, vencido…
             (p.metodo_pago = 'transferencia_manual'
              and (exists (select 1 from public.pagos pg
                            where pg.pedido_id = p.id and pg.estado = 'pendiente'
                              and pg.tipo = 'transferencia_manual'
                              and coalesce(pg.concepto, 'completo') in ('completo', 'anticipo')
                              and pg.monto > 0 and pg.cerrado_en is null
                              -- 0047: con la marca «Me escribió a tiempo» nunca vence solo (D3)…
                              and pg.clienta_escribio_en is null
                              -- 0047: …y sin intentos espera 72 h más tras el plazo (D2).
                              and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_t))
                                    + case when public._pago_sin_subida(pg.id)
                                           then make_interval(hours => v_espera)
                                           else interval '0' end < now())
                   -- …o legado: sin pago pendiente (rechazo de antes de la 0036).
                   or (not exists (select 1 from public.pagos pg
                                    where pg.pedido_id = p.id and pg.estado = 'pendiente')
                       and p.creado_en < now() - make_interval(hours => v_horas_t))))
             -- (B) Mercado Pago sin pagar (mapa §2.3: también con preventa).
          or (p.metodo_pago = 'mercadopago' and p.estado = 'pendiente_pago'
              and exists (select 1 from public.pagos pg
                           where pg.pedido_id = p.id and pg.estado = 'pendiente'
                             and pg.tipo = 'mercadopago'
                             and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_m)) < now()))
             -- (C) contra entrega: 72 h corridas (A.1.2).
          or (p.metodo_pago = 'contra_entrega' and p.estado = 'pendiente_pago'
              and exists (select 1 from public.pagos pg
                           where pg.pedido_id = p.id and pg.estado = 'pendiente'
                             and pg.tipo = 'contra_entrega'
                             and coalesce(pg.vence_en, public._vence_contra_entrega(p.creado_en)) < now()))
           )
     order by p.creado_en
     for update of p skip locked
  loop
    begin
      -- A.6: también se bloquea el pago pendiente. Si una subida lo tiene (el
      -- INSERT en comprobantes toma FOR KEY SHARE), el pedido queda para la
      -- siguiente corrida.
      select count(*) into v_pend
        from public.pagos where pedido_id = r_pedido.id and estado = 'pendiente';
      select count(*) into v_bloq
        from (select 1 from public.pagos
               where pedido_id = r_pedido.id and estado = 'pendiente'
               order by id
               for update skip locked) x;
      if v_bloq < v_pend then continue; end if;

      -- Con el pedido y sus pagos bloqueados se vuelve a mirar: pudo llegar un
      -- comprobante, una aprobación, una extensión o la marca después de la búsqueda.
      if exists (select 1 from public.pagos
                  where pedido_id = r_pedido.id and estado = 'aprobado')
         or exists (select 1
                      from public.comprobantes c
                      join public.pagos pg on pg.id = c.pago_id
                     where pg.pedido_id = r_pedido.id and pg.estado = 'pendiente'
                       and pg.tipo = 'transferencia_manual'
                       and c.estado_revision = 'en_revision')
         -- 0047: plazo vivo, la marca, o sin intentos y aún dentro de la espera (D2, D3).
         or exists (select 1 from public.pagos g
                     where g.pedido_id = r_pedido.id and g.estado = 'pendiente'
                       and (g.vence_en >= now() or g.clienta_escribio_en is not null
                            or (g.tipo = 'transferencia_manual' and g.vence_en is not null
                                and public._pago_sin_subida(g.id)
                                and g.vence_en + make_interval(hours => v_espera) >= now()))) then
        continue;
      end if;

      -- 0047: (A/H2) lo que cuenta el aviso, del pago inicial de transferencia
      -- (contado o anticipo, el más reciente): sus rondas rechazadas que gastan
      -- intento (no «monto incompleto»), si se quedó sin intentos y si subió
      -- algún comprobante, de cualquier estado (B3-bis T19). Se toma antes de cancelar.
      select g.id into v_pago_ini
        from public.pagos g
       where g.pedido_id = r_pedido.id and g.estado = 'pendiente'
         and g.tipo = 'transferencia_manual'
         and coalesce(g.concepto, 'completo') in ('completo', 'anticipo')
       order by g.creado_en desc, g.id desc
       limit 1;
      select count(distinct c.ronda) into v_rech
        from public.comprobantes c
       where c.pago_id = v_pago_ini and c.estado_revision = 'rechazado'
         and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto';
      v_sin := v_pago_ini is not null and public._pago_sin_subida(v_pago_ini);
      v_subio := exists (select 1 from public.comprobantes c where c.pago_id = v_pago_ini);

      -- Libera la reserva de contado solo si el pedido aún la sostiene (0033),
      -- en orden de variante_id (§3.1).
      if not exists (select 1 from public.pagos
                      where pedido_id = r_pedido.id
                        and estado in ('aprobado', 'rechazado')) then
        for r_item in
          select variante_id, sum(cantidad)::int as cantidad
            from public.pedido_items
           where pedido_id = r_pedido.id and es_preventa = false and variante_id is not null
           group by variante_id
           order by variante_id
        loop
          perform 1 from public.inventario where variante_id = r_item.variante_id for update;
          update public.inventario
             set stock_reservado = greatest(0, stock_reservado - r_item.cantidad), actualizado_en = now()
           where variante_id = r_item.variante_id;
        end loop;
      end if;

      -- 0034: devuelve el saldo a favor usado y el uso de cupón.
      perform public.reponer_credito_pedido(r_pedido.id);

      -- El aviso propio (cancelado_plazo) sustituye al genérico de 3f.
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = 'cancelado',
             cancelado_origen = 'plazo',
             motivo_cancelacion = case r_pedido.metodo_pago
               when 'contra_entrega' then 'Venció el apartado de 72 h de contra entrega'
               when 'mercadopago' then 'Venció el plazo de 24 h para pagar con Mercado Pago'
               else 'Venció el plazo de 48 h para subir el comprobante'
             end,
             cancelado_en = now()
       where id = r_pedido.id;
      perform set_config('saskesita.aviso_especifico', 'off', true);

      -- Mercado Pago no tiene pago tardío por comprobante: sin tardio_hasta.
      -- 0047: (A/H2) más rondas_rechazadas, sin_intentos y subio; si nunca subió
      -- nada, solo {tardio_hasta}, como antes.
      perform public._encolar_aviso(r_pedido.id, 'cancelado_plazo', 'clienta',
        jsonb_strip_nulls(jsonb_build_object(
          'tardio_hasta', case when r_pedido.metodo_pago <> 'mercadopago'
                               then now() + make_interval(days => public._plazo('tardio_dias')::int) end,
          'rondas_rechazadas', nullif(v_rech, 0),
          'sin_intentos', case when v_sin then true end,
          'subio', case when v_subio then true end)),
        'cancel_plazo:' || r_pedido.id, now() + interval '48 hours');

      v_cont := v_cont + 1;
    exception when others then
      -- Un pedido que falla no deshace la corrida (§3.1 «Cron»).
      insert into public.procesos_incidencias(proceso, pedido_id, error)
      values ('liberar_reservas_vencidas', r_pedido.id, sqlerrm);
    end;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;
-- <<< 0047 §4

-- >>> 0047 §5 · «Cerrar sin aviso» solo en tardíos; el rechazo dice la verdad (A/H2, V3, V6)
-- Copias completas de la 0036 §G (G1 y G2); los cambios van marcados con `-- 0047:`.
-- - rechazar_revision: en un tardío el aviso lleva la ventana de 7 días
--   (tardio, tardio_hasta) y no el plazo ya vencido (D8); en un pedido cancelado
--   nunca lleva vence_en. Si con este rechazo la clienta ya no puede subir (3
--   rechazos u 8 comprobantes), el aviso lo dice (sin_subida; B3-bis T19) y se
--   encola el recordatorio «escríbenos» (datos.sin_subida) 24 h antes del plazo.
--   El faltante de «monto incompleto» debe ser menor que el monto del pago
--   (FALTANTE_INVALIDO; B3-bis T22).
-- - cerrar_revision_sin_aviso: solo en un pedido ya cancelado (SOLO_TARDIOS) y
--   solo con «duplicado» o «no_corresponde» (D1). «No aparece en mi estado de
--   cuenta» se rechaza: la clienta recibe el motivo y 48 h más (T&C 4.5).
create or replace function public.rechazar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_motivo text,
  p_tipo text default 'otro',
  p_faltante numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_estado    public.estado_pedido;
  v_lista     timestamptz;
  v_ronda     uuid[];
  v_num       smallint;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_faltante  numeric := case when p_tipo = 'monto_incompleto' then round(p_faltante, 2) end;
  v_vence     timestamptz;
  v_restantes int;
  -- 0047: el tardío se avisa con su ventana de 7 días, no con el plazo vencido.
  v_origen       text;
  v_cancelado_en timestamptz;
  v_tardio_hasta timestamptz;
  v_caida        boolean;  -- 0047 (B7-ter T1, revisión)
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if char_length(v_motivo) not between 5 and 500
     or p_tipo is null or p_tipo not in ('otro', 'monto_incompleto')
     or (p_tipo = 'monto_incompleto' and coalesce(p_faltante, 0) <= 0) then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  -- 0047: también el monto, para revisar el faltante (B3-bis T22).
  select id, pedido_id, tipo, concepto, estado, vence_en, monto into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  -- 0047: lo que falta va de más de 0 a menos que el total del pago (B3-bis T22):
  -- «Recibimos $X; faltan $Y» no tiene sentido si falta todo el pago o más.
  if v_faltante is not null and (v_faltante <= 0 or v_faltante >= v_pago.monto) then
    raise exception 'FALTANTE_INVALIDO';
  end if;
  -- 0047: también el origen y la hora de la cancelación (ventana del tardío).
  select estado, preventa_lista_en, cancelado_origen, cancelado_en
    into v_estado, v_lista, v_origen, v_cancelado_en
    from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;

  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;
  if v_ronda is distinct from (select coalesce(array_agg(distinct x order by x), '{}')
                                 from unnest(p_comprobante_ids) x) then
    raise exception 'REVISION_CAMBIO';
  end if;

  select max(ronda) into v_num from public.comprobantes where id = any(v_ronda);
  update public.comprobantes
     set estado_revision = 'rechazado', motivo_rechazo = v_motivo, tipo_rechazo = p_tipo,
         faltante = v_faltante, revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- 3i · Un cargo de envío extra que ya no se puede pagar se cierra en vez de pedir otro
  -- comprobante: la preventa ya llegó (el saldo toma su lugar; MIXTO_NO_ATRASADO) o el pedido
  -- salió de preventa_anticipo. Sin plazo nuevo, sin aviso «comprobante_rechazado» y sin tocar
  -- el estado del pedido; deja libre uq_pagos_envio_extra_pendiente.
  if v_pago.concepto = 'envio_extra' and (v_lista is not null or v_estado <> 'preventa_anticipo') then
    update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = p_pago_id;
    return jsonb_build_object('ok', true, 'vence_en', null, 'cerrado', true);
  end if;

  v_vence := v_pago.vence_en;
  -- 0047 (B7-ter T1, revisión; T&C 6.9): el saldo de una preventa que cayó por no liquidarse en un mixto
  -- que sigue vivo con lo de existencia (el panel lo adjuntó y _revertir_pena_preventa, 0049, lo reabrió
  -- como tardío). Es el tardío del pedido cancelado: ese plazo ya venció y no se recorre (con un plazo
  -- nuevo, otro comprobante tardío contaría como a tiempo y la pena se devolvería), el pedido no cambia
  -- de estado y el aviso no lleva vence_en ni le pide otro comprobante: ella ya no puede subir
  -- (_pago_subible) y ese saldo ya no se debe; si sí lo transfirió, nos escribe (preventa_caida).
  v_caida := v_estado <> 'cancelado' and v_pago.concepto = 'saldo' and public._preventa_caida(v_pago.pedido_id);
  if v_estado <> 'cancelado' and not v_caida then  -- 0047 (B7-ter T1, revisión): era «v_estado <> 'cancelado'»
    -- Plazo nuevo de al menos 48 h (§6); el recordatorio se rearma solo si
    -- queda ventana para él más 12 h.
    v_vence := greatest(coalesce(v_pago.vence_en, now()),
                        now() + make_interval(hours => public._plazo('reintento_horas')::int));
    update public.pagos
       set vence_en = v_vence,
           recordatorio_en = case
             when v_vence - now() > make_interval(hours => public._plazo('recordatorio_horas_antes')::int + 12)
               then null else recordatorio_en end
     where id = p_pago_id;
    if v_estado = 'por_validar' then
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                           else 'pendiente_pago'::public.estado_pedido end
       where id = v_pago.pedido_id;
      perform set_config('saskesita.aviso_especifico', 'off', true);
    end if;
  -- 0047: tardío (las mismas condiciones de _pago_subible, 0036): la clienta puede
  -- subir otro hasta cancelado_en + tardio_dias.
  elsif v_origen in ('plazo', 'proveedor', 'clienta')
        and v_cancelado_en is not null
        and v_cancelado_en >= now() - make_interval(days => public._plazo('tardio_dias')::int)
        and v_pago.concepto in ('completo', 'anticipo')
        and not exists (select 1 from public.pagos a
                         where a.pedido_id = v_pago.pedido_id and a.estado = 'aprobado') then
    v_tardio_hasta := v_cancelado_en + make_interval(days => public._plazo('tardio_dias')::int);
  end if;

  -- Tope de 3 rondas rechazadas; las de monto incompleto no cuentan (A.5).
  select greatest(0, public._plazo('max_rechazos')::int - count(distinct ronda)::int) into v_restantes
    from public.comprobantes
   where pago_id = p_pago_id and estado_revision = 'rechazado'
     and coalesce(tipo_rechazo, 'otro') <> 'monto_incompleto';

  -- 0047: en un pedido cancelado el aviso no lleva vence_en (ya venció); si es
  -- tardío lleva la ventana (tardio, tardio_hasta) para subir otro. sin_subida:
  -- ya no puede subir aunque le queden intentos (8 comprobantes); el correo no le
  -- pide subir otro (B3-bis T19).
  perform public._encolar_aviso(v_pago.pedido_id, 'comprobante_rechazado', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('pago_id', p_pago_id, 'motivo', v_motivo,
                                         -- 0047 (B7-ter T1, revisión): ni en el saldo de una preventa caída.
                                         'vence_en', case when v_estado <> 'cancelado' and not v_caida then v_vence end,
                                         'preventa_caida', case when v_caida then true end,
                                         'intentos_restantes', v_restantes, 'faltante', v_faltante,
                                         'tardio', case when v_tardio_hasta is not null then true end,
                                         'tardio_hasta', v_tardio_hasta,
                                         'sin_subida', case when public._pago_sin_subida(p_pago_id) then true end)),
    'rech:' || p_pago_id || ':' || v_num, now() + interval '48 hours');

  -- 0047 (V6): con este rechazo la clienta ya no puede subir (3 rechazos u 8
  -- comprobantes): el recordatorio de 24 h dice «escríbenos» en vez de «súbelo».
  -- Misma clave que programar_recordatorios: ese ya no encola otro para este plazo.
  if v_estado <> 'cancelado' and v_pago.concepto in ('completo', 'anticipo')
     and public._pago_sin_subida(p_pago_id) then
    perform public._encolar_aviso(v_pago.pedido_id, 'recordatorio_pago', 'clienta',
      jsonb_build_object('pago_id', p_pago_id, 'sin_subida', true),
      'rec:' || p_pago_id || ':' || extract(epoch from v_vence)::bigint, v_vence,
      v_vence - make_interval(hours => public._plazo('recordatorio_horas_antes')::int));
  end if;

  -- 0047 (B7-ter T1, revisión): sin plazo que mostrar en el saldo de una preventa caída.
  return jsonb_build_object('ok', true, 'vence_en', case when not v_caida then v_vence end,
                            'intentos_restantes', v_restantes);
end;
$$;
revoke all on function public.rechazar_revision(uuid, uuid[], text, text, numeric) from public, anon, authenticated;
grant execute on function public.rechazar_revision(uuid, uuid[], text, text, numeric) to authenticated;

create or replace function public.cerrar_revision_sin_aviso(p_pago_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_lista  timestamptz;
  v_ronda  uuid[];
  v_nota   text := btrim(coalesce(p_nota, ''));
begin
  if not public.es_personal('{administradora}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0047 (D1): sin «sin_deposito_en_estado_de_cuenta»; eso se rechaza con aviso.
  if p_motivo is null
     or p_motivo not in ('no_corresponde', 'duplicado')
     or char_length(v_nota) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  select id, pedido_id, tipo, concepto, estado into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado, preventa_lista_en into v_estado, v_lista from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;
  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;
  -- 0047 (A/H2, D1): solo en pagos tardíos. En un pedido abierto se rechaza: la
  -- clienta recibe el motivo y 48 h más (T&C 4.5).
  if v_estado <> 'cancelado' then raise exception 'SOLO_TARDIOS'; end if;

  -- La bitácora de comprobantes (3a) guarda quién y cuándo; el motivo queda en la fila.
  update public.comprobantes
     set estado_revision = 'archivado', motivo_rechazo = p_motivo || ' · ' || v_nota,
         revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- 0047: se quitó el regreso de por_validar a pendiente_pago (I1): con el pedido
  -- cancelado ya no aplica.

  -- Mismo criterio que G1: un cargo de envío extra que ya no se puede pagar se cierra; si no,
  -- queda pendiente y vivo en v_pagos_esperando (_cerrar_envio_extra ya corrió en la llegada).
  if v_pago.concepto = 'envio_extra' and (v_lista is not null or v_estado <> 'preventa_anticipo') then
    update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = p_pago_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cerrar_revision_sin_aviso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cerrar_revision_sin_aviso(uuid, text, text) to authenticated;
-- <<< 0047 §5

-- >>> 0047 §6 · La premisa no manda «súbelo» a quien ya no puede subir (A/H3, V6, D6)
-- Copia completa de la 0036 (F, «Premisa al enviar»), con el nombre que le dio la
-- 0039 (_premisa_aviso_pedido; _premisa_aviso la envuelve). Los cambios van
-- marcados con `-- 0047:`. B3 es la única dueña de esta función (§1.3-2).
-- - recordatorio_pago: con la marca no sale; el «súbelo» normal solo con
--   intentos y el «escríbenos» (datos.sin_subida) solo sin ellos.
-- - plazo_extendido: no sale sin intentos, salvo datos.plazo_nuevo = true.
create or replace function public._premisa_aviso_pedido(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  v_pg     public.pagos;
  v_hoy    date := (now() at time zone 'America/Mexico_City')::date;
begin
  if p_aviso.pedido_id is not null then
    select pe.estado into v_estado from public.pedidos pe where pe.id = p_aviso.pedido_id;
    if v_estado is null then return false; end if;
    if p_aviso.tipo = 'cancelado' and v_estado <> 'cancelado' then return false; end if;
    -- Pedido cancelado: no salen los avisos que no son de cancelación.
    if v_estado = 'cancelado' and p_aviso.tipo = any (array[
         'pedido_recibido','tienda_pedido_nuevo','recordatorio_pago','comprobante_recibido',
         'tienda_comprobante','plazo_extendido','apartado','pago_verificado','preventa_liquidada',
         'pago_recibido_contra_entrega','pedido_reactivado','preparando','enviado','guia_actualizada',
         'en_camino','entregado','entregado_contra_entrega','preventa_llego','preventa_llego_pagada',
         'recordatorio_liquidar','gracia_liquidar','envio_extra_pendiente','existencia_enviada',
         'mixto_atrasado','preventa_vencida_envio']) then
      return false;
    end if;
    -- Reversa de la pena (n.º 23): el pedido volvió a preventa_anticipo antes de que saliera el
    -- aviso de vencimiento; decirle «venció» a quien ya la recuperó sería falso.
    if p_aviso.tipo in ('preventa_vencida', 'preventa_vencida_envio') and v_estado = 'preventa_anticipo' then
      return false;
    end if;
  end if;

  -- registrar_acceso_aviso (3c) valida el hash solo en el primer registro: si el enlace propio de
  -- este aviso ya se revocó (rotación o corrección de correo), el reintento llevaría un enlace muerto.
  if exists (select 1 from public.pedido_accesos pa
              where pa.aviso_id = p_aviso.id and pa.revocado_en is not null) then
    return false;
  end if;

  if p_aviso.tipo in ('recordatorio_pago', 'recordatorio_liquidar', 'gracia_liquidar') then
    select * into v_pg from public.pagos where id = (p_aviso.datos->>'pago_id')::uuid;
    if v_pg.id is null or v_pg.estado <> 'pendiente' or v_pg.cerrado_en is not null
       or v_pg.vence_en is null
       or exists (select 1 from public.comprobantes c
                   where c.pago_id = v_pg.id and c.estado_revision = 'en_revision') then
      return false;
    end if;
    -- 0047 (V6, D6): el recordatorio del pago inicial dice la verdad. Con la marca «Me escribió a
    -- tiempo» no sale ninguno; sin intentos solo sale el «escríbenos» (datos.sin_subida, que encola
    -- rechazar_revision en el 3.er rechazo) y con intentos solo el «súbelo» normal.
    if p_aviso.tipo = 'recordatorio_pago' then
      if v_pg.clienta_escribio_en is not null then return false; end if;
      if public._pago_sin_subida(v_pg.id) is distinct from coalesce((p_aviso.datos->>'sin_subida')::boolean, false) then
        return false;
      end if;
    end if;
    if p_aviso.tipo = 'gracia_liquidar' then
      return now() < v_pg.vence_en + make_interval(days => public._plazo('gracia_liquidar_dias')::int);
    end if;
    -- El recordatorio es del plazo con el que se encoló (rec:<pago>:<epoch>).
    return v_pg.vence_en > now()
       and extract(epoch from v_pg.vence_en)::bigint::text = split_part(p_aviso.clave_idem, ':', 3);
  elsif p_aviso.tipo = 'mixto_atrasado' then
    return exists (select 1 from public.pedidos pe
                    where pe.id = p_aviso.pedido_id and pe.estado = 'preventa_anticipo'
                      and pe.existencia_lista_envio_en is null and pe.existencia_enviada_en is null);
  elsif p_aviso.tipo in ('compensacion_ofrecida', 'compensacion_recordatorio') then
    return exists (select 1 from public.compensaciones c
                    where c.id = (p_aviso.datos->>'compensacion_id')::uuid
                      and c.estado = 'esperando_eleccion')
       -- Lo de existencia ya enviado + revocación: la oferta del envío que no se prestó nace en la
       -- misma transacción que cancelaste_tu_compra y ese correo ya lleva las dos compensaciones.
       and not (p_aviso.tipo = 'compensacion_ofrecida'
                and exists (select 1 from public.compensaciones c
                             where c.id = (p_aviso.datos->>'compensacion_id')::uuid
                               and c.causa = 'envio_no_prestado')
                and exists (select 1 from public.avisos o
                             where o.pedido_id = p_aviso.pedido_id and o.tipo = 'cancelaste_tu_compra'
                               and o.creado_en = p_aviso.creado_en and o.descartado_en is null));
  elsif p_aviso.tipo = 'preventa_llego' then
    -- «Ya le avisé» (3d) encola llego:<pago>:wa<epoch> aunque llego:<pago> siga en cola: sale un
    -- solo «¡Llegó!». El recorrido llego:<pago>:r<n> pasa cuando el anterior rebotó o se descartó.
    return not exists (select 1 from public.avisos o
                        where o.tipo = 'preventa_llego' and o.id < p_aviso.id
                          and o.datos->>'pago_id' = p_aviso.datos->>'pago_id'
                          and o.descartado_en is null and o.rebotado_en is null);
  elsif p_aviso.tipo = 'saldo_por_vencer' then
    return exists (select 1 from public.saldos_a_favor s
                    where s.id = (p_aviso.datos->>'saldo_id')::uuid
                      and s.monto > 0 and s.estado = 'disponible' and s.expira_en >= v_hoy);
  -- 0047 (V6, D6): «Ahora puedes subir…» no sale a quien ya no puede subir (3 rechazos u 8
  -- comprobantes), salvo el plazo nuevo del saldo de preventa (datos.plazo_nuevo, B5 T7; §1.3-2).
  elsif p_aviso.tipo = 'plazo_extendido' then
    return coalesce((p_aviso.datos->>'plazo_nuevo')::boolean, false)
        or not coalesce(public._pago_sin_subida((p_aviso.datos->>'pago_id')::uuid), false);
  end if;
  return true;
end;
$$;
revoke all on function public._premisa_aviso_pedido(public.avisos) from public, anon, authenticated, service_role;
-- <<< 0047 §6

-- >>> 0047 §7 · Fecha de la transferencia obligatoria en tardíos y compensaciones (A/H12, V8, D5)
-- Copia completa de la 0036 (B7, 2752-2931). Los cambios van marcados con `-- 0047:`.
-- - La fecha que vale es la que manda el panel o, si no, la que se guardó al
--   adjuntar (pagos.fecha_transferencia). Debe ir del día del pedido a hoy.
-- - Es obligatoria para reactivar o compensar un tardío y para compensar un
--   pedido abierto (T&C 4.7 y 4.8: la fecha decide si entró a tiempo).
-- - Aprobar («surtir») un pedido abierto sigue sin pedirla.
create or replace function public.aprobar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_monto_recibido numeric,
  p_referencia text,
  p_modo text default 'surtir',
  p_fecha_transferencia date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_ped       record;
  v_ronda     uuid[];
  v_recibido  numeric := round(p_monto_recibido, 2);
  v_ref       text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_hoy       date := (now() at time zone 'America/Mexico_City')::date;
  v_abierto   boolean;
  v_a_tiempo  boolean;
  v_res       jsonb;
  v_b         record;
  v_comp      uuid;
  v_excedente uuid;
  v_causa     text;
  v_origen    text;
  v_sobra     numeric;
  v_estado    public.estado_pedido;
  v_fecha     date;  -- 0047: la del panel o la guardada al adjuntar
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0047: la fecha futura ya no es MOTIVO_INVALIDO: la revisa FECHA_TRANSFERENCIA_INVALIDA (abajo).
  if p_modo is null or p_modo not in ('surtir', 'registrar_y_compensar')
     or p_monto_recibido is null or p_monto_recibido <> v_recibido
     or char_length(coalesce(v_ref, '')) > 120 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  -- 0047: también la fecha guardada al adjuntar y el día del pedido.
  select id, pedido_id, tipo, concepto, estado, monto, vence_en, fecha_transferencia into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select id, estado, cancelado_origen, cancelado_en, credito_devuelto, creado_en into v_ped
    from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;

  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;
  if v_ronda is distinct from (select coalesce(array_agg(distinct x order by x), '{}')
                                 from unnest(p_comprobante_ids) x) then
    raise exception 'REVISION_CAMBIO';
  end if;
  if v_recibido < v_pago.monto then raise exception 'MONTO_INSUFICIENTE'; end if;
  -- uq_pagos_referencia_aprobada (3a) lo impediría al aprobar; se avisa antes.
  if v_ref is not null and exists (select 1 from public.pagos
                                    where tipo = 'transferencia_manual' and estado = 'aprobado'
                                      and referencia_externa = v_ref) then
    raise exception 'REFERENCIA_REPETIDA';
  end if;

  -- 0047 (A/H12, D5): vale la del panel o, si no, la que se guardó al adjuntar;
  -- va del día del pedido a hoy (hora del Centro).
  -- La guardada al adjuntar solo se revisa donde cuenta (tardío o compensar): así no
  -- traba «✓ Aprobar» de un pedido abierto, que no pide fecha ni deja corregirla.
  v_fecha := coalesce(p_fecha_transferencia, v_pago.fecha_transferencia);
  if (v_fecha > v_hoy or v_fecha < (v_ped.creado_en at time zone 'America/Mexico_City')::date)
     and (p_fecha_transferencia is not null or v_ped.estado = 'cancelado'
          or p_modo = 'registrar_y_compensar') then
    raise exception 'FECHA_TRANSFERENCIA_INVALIDA';
  end if;

  v_abierto := v_ped.estado <> 'cancelado';
  if p_modo = 'registrar_y_compensar' and v_abierto and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- A.5 (COH-27): solo hay fecha, sin hora; el mismo día del vencimiento cuenta a tiempo.
  -- 0047: con v_fecha (la del panel o la guardada al adjuntar).
  v_a_tiempo := v_fecha is not null and v_pago.vence_en is not null
    and v_fecha <= (v_pago.vence_en at time zone 'America/Mexico_City')::date;

  update public.pagos
     set monto_recibido = v_recibido,
         referencia_externa = coalesce(v_ref, referencia_externa),
         fecha_transferencia = v_fecha  -- 0047: ya trae la guardada si el panel no mandó otra
   where id = p_pago_id;

  -- ── registrar_y_compensar ──
  if p_modo = 'registrar_y_compensar' then
    -- 0047 (A/H12, D5): compensar (tardío o abierto) pide la fecha de la transferencia.
    if v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;
    if v_abierto then
      -- T18: se cae todo mientras el pago sigue pendiente, para que
      -- cancelar_pedido libere la reserva (0034:590-593).
      perform public._caida_total(v_ped.id, 'panel', 'Pago registrado y compensado desde el panel');
    end if;
    select cancelado_origen into v_origen from public.pedidos where id = v_ped.id;
    -- Se aprueba sin tocar el inventario; trg_pagos_sincroniza_comprobantes acepta la ronda.
    update public.pagos set estado = 'aprobado' where id = p_pago_id;
    update public.pedidos set requiere_reembolso = true where id = v_ped.id;
    v_causa := case
      when v_abierto then 'cancelacion_con_pago'
      when v_origen = 'proveedor' then 'proveedor'
      when v_origen = 'clienta' then 'revocacion'
      when v_origen = 'plazo' and v_a_tiempo then 'cancelacion_con_pago'
      else 'pago_tardio' end;
    select * into v_b from public._bolsa(v_ped.id);
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      case when v_abierto then v_b.bp else least(v_recibido, v_b.bp) end,
      0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  -- ── surtir ──
  -- Guarda de reactivación (§3.6, I5).
  if not v_abierto and (
       v_ped.cancelado_origen is distinct from 'plazo'
       or v_ped.cancelado_en < now() - make_interval(days => public._plazo('tardio_dias')::int)
       or v_pago.concepto in ('saldo', 'envio_extra')
       or v_ped.credito_devuelto
       or exists (select 1 from public.compensaciones
                   where pedido_id = v_ped.id and estado not in ('cancelada', 'sin_efecto'))
       or exists (select 1 from public.pedido_items
                   where pedido_id = v_ped.id and cancelado_en is not null)) then
    raise exception 'NO_REACTIVABLE';
  end if;
  -- 0047 (A/H12, D5): reactivar un tardío (o compensarlo si ya no hay piezas) pide la fecha.
  if not v_abierto and v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;

  if v_pago.concepto = 'envio_extra' then
    -- A.1.1: el envío aparte de lo de existencia; el pedido sigue en preventa_anticipo.
    update public.pagos set estado = 'aprobado' where id = p_pago_id;
    perform set_config('saskesita.aviso_especifico', 'on', true);
    update public.pedidos
       set existencia_lista_envio_en = coalesce(existencia_lista_envio_en, now()),
           estado = case when estado = 'por_validar' then 'preventa_anticipo'::public.estado_pedido
                         else estado end
     where id = v_ped.id;
    perform set_config('saskesita.aviso_especifico', 'off', true);
  elsif v_pago.concepto = 'saldo' then
    v_res := public.validar_pago_saldo(p_pago_id, true);
  else
    v_res := public.validar_pago(p_pago_id, true);
  end if;

  if coalesce((v_res->>'requiere_reembolso')::boolean, false) then
    -- Cancelado sin piezas para reactivar: el dinero entró y se compensa.
    v_causa := case when v_a_tiempo then 'cancelacion_con_pago' else 'pago_tardio' end;
    select * into v_b from public._bolsa(v_ped.id);
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      least(v_recibido, v_b.bp), 0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'reactivado', false,
                              'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  if not v_abierto then
    -- T16: reactivado; deja de verse como cancelado.
    update public.pedidos
       set cancelado_origen = null, cancelado_en = null, cancelado_por = null, motivo_cancelacion = null
     where id = v_ped.id;
  end if;

  -- Pago de más (A.5, RL-23): se le avisa y elige; en un anticipo puede
  -- abonarlo al saldo (si cabe en lo que le falta pagar).
  v_sobra := v_recibido - v_pago.monto;
  if v_sobra > 0 then
    v_excedente := public._crear_compensacion(
      v_ped.id, 'excedente',
      case when v_pago.concepto = 'anticipo'
                and v_sobra <= (select coalesce(sum(saldo_monto), 0) from public.pedido_items
                                 where pedido_id = v_ped.id and es_preventa and cancelado_en is null)
           then array['abonar_saldo', 'reembolso', 'credito']
           else array['reembolso', 'credito'] end,
      v_sobra, 0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'pago_de_mas', 'clienta',
      jsonb_build_object('compensacion_id', v_excedente, 'monto', v_sobra),
      'excedente:' || v_excedente, now() + interval '7 days');
  end if;

  select estado into v_estado from public.pedidos where id = v_ped.id;
  return jsonb_build_object('ok', true, 'modo', p_modo, 'estado', v_estado,
                            'reactivado', not v_abierto, 'excedente_id', v_excedente);
end;
$$;
revoke all on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) from public, anon, authenticated;
grant execute on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) to authenticated;
-- <<< 0047 §7

-- >>> 0047 §8 · «Esperando pago» lleva la marca y el «sin intentos» (A/H3)
-- Copia de v_pagos_esperando (0036:2002-2026; permisos en 2028-2033): mismas
-- columnas en el mismo orden, mismo FROM y WHERE; dos columnas nuevas al final.
-- security_invoker = on: sin él la vista correría con los permisos del dueño y
-- se saltaría la RLS (almacén y las clientas deben ver 0 filas).
-- sin_subida repite en línea a _pago_sin_subida (§1): esa función no tiene
-- permiso de ejecución para nadie, y en una vista security_invoker la llamaría
-- con los de quien lee.
create or replace view public.v_pagos_esperando with (security_invoker = on) as
select pg.id as pago_id,
       pe.id as pedido_id, pe.numero, pe.email, pe.telefono,
       pe.direccion_envio->>'nombre_destinatario' as destinatario,
       pe.es_invitado, pe.estado as pedido_estado, pe.total, pe.metodo_pago,
       pg.tipo, pg.concepto, pg.monto, pg.vence_en, pg.recordatorio_en,
       (pg.vence_en is null) as esperando_aviso,
       (select c.motivo_rechazo
          from public.comprobantes c
         where c.pago_id = pg.id and c.estado_revision = 'rechazado'
         order by c.revisado_en desc nulls last
         limit 1) as ultimo_rechazo,
       (select count(distinct c2.ronda)::int
          from public.comprobantes c2
         where c2.pago_id = pg.id and c2.estado_revision = 'rechazado'
           and coalesce(c2.tipo_rechazo, 'otro') <> 'monto_incompleto') as rondas_rechazadas,
       -- 0047: la marca «Me escribió a tiempo» (D3).
       pg.clienta_escribio_en,
       -- 0047: la clienta ya no puede subir (3 rondas rechazadas que no son «monto
       -- incompleto», u 8 comprobantes). Sin la clave en plazos da false, como
       -- _pago_sin_subida.
       coalesce(
         (select count(distinct c3.ronda) from public.comprobantes c3
           where c3.pago_id = pg.id and c3.estado_revision = 'rechazado'
             and coalesce(c3.tipo_rechazo, 'otro') <> 'monto_incompleto')
           >= (select (cf.valor->>'max_rechazos')::int from public.configuracion cf where cf.clave = 'plazos')
         or (select count(*) from public.comprobantes c4 where c4.pago_id = pg.id)
           >= (select (cf.valor->>'max_comprobantes')::int from public.configuracion cf where cf.clave = 'plazos'),
         false) as sin_subida
  from public.pagos pg
  join public.pedidos pe on pe.id = pg.pedido_id
 where pg.estado = 'pendiente'
   and pg.cerrado_en is null
   and ((pe.estado = 'pendiente_pago' and pg.concepto in ('completo', 'anticipo'))
        or (pe.estado = 'preventa_anticipo' and pg.concepto in ('saldo', 'envio_extra')))
   and not exists (select 1 from public.comprobantes c
                    where c.pago_id = pg.id and c.estado_revision = 'en_revision')
   and public.es_personal('{administradora,auxiliar}');

revoke all on public.v_pagos_esperando from public, anon, authenticated;
grant select on public.v_pagos_esperando to authenticated;
-- <<< 0047 §8

-- >>> 0047 §9 · «Mi pedido» dice cuánto falta (B3-bis T21; §4.6 «Monto incompleto»)
-- 0047 (B7-ter T1, 1): la regla de la preventa vencida que se APLICÓ, sin depender del aviso
-- `vencida:<pedido>` que mantenimiento_diario (0046) borra a los 180 días (aviso de privacidad §5).
-- Primero el aviso (D5 de la 0036); sin él, lo que no se purga: el saldo a favor sin pena lo emite el
-- sistema (compensación no_liquidado viva con elegido_por 'sistema': _vencer_preventa y el legado B10
-- de la 0036), y si no está, se aplicó la pena. La misma regla que tenía mi_pedido (B7-bis T1, ronda
-- 2); la leen también _revertir_pena_preventa y dar_plazo_nuevo_preventa (0049): pasados los 180
-- días la dueña todavía puede quitar la pena (T&C 6.9, aviso 4 de §3.6). Solo tiene sentido con un
-- renglón 'no_liquidado'. Nadie de fuera la ejecuta.
create or replace function public._regla_vencida_aplicada(p_pedido_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.datos ->> 'regla' from public.avisos a
                    where a.clave_idem = 'vencida:' || p_pedido_id),
                  case when exists (select 1 from public.compensaciones k
                                     where k.pedido_id = p_pedido_id and k.causa = 'no_liquidado'
                                       and k.elegido_por = 'sistema'
                                       and k.estado not in ('propuesta', 'cancelada', 'sin_efecto'))
                       then 'saldo_a_favor' else 'retener' end);
$$;
revoke all on function public._regla_vencida_aplicada(uuid) from public, anon, authenticated, service_role;

-- 0047 (revisión de B7-ter T1, D-d; T&C 6.9): ¿la preventa de este pedido VIVO cayó por no liquidarse?
-- Algún renglón de preventa cancelado por eso ('no_liquidado') y ninguna preventa viva con saldo por
-- pagar. Se mide por el saldo: _vencer_preventa cancela las que tienen saldo y deja vivas, sin saldo, las
-- pagadas al 100 %, que no impiden registrar el saldo que sí cayó. Es el criterio del panel adjuntando el
-- saldo (§2), del rechazo (§5) y, en la 0049, de aprobar_revision y dar_plazo_nuevo_preventa; con el
-- pedido cancelado es el tardío de siempre. Nadie de fuera la ejecuta.
create or replace function public._preventa_caida(p_pedido_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.pedidos p where p.id = p_pedido_id and p.estado <> 'cancelado')
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelacion_causa = 'no_liquidado')
     and not exists (select 1 from public.pedido_items i
                      where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null
                        and i.saldo_monto > 0);
$$;
revoke all on function public._preventa_caida(uuid) from public, anon, authenticated, service_role;

-- 0047 (revisión de B7-ter T1, D-d; T&C 6.9): la fecha límite del saldo de una preventa vencida, en hora
-- del Centro: el vencimiento con que el saldo se cerró por última vez como 'preventa_vencida' o
-- 'mixto_vencido' (la bitácora del pago, trg_audit_pagos de la 0017, que no se purga) más los días de
-- gracia. No pagos.vence_en: si algo lo recorre con el pago reabierto como tardío, una transferencia
-- tardía contaría como a tiempo y la tienda devolvería la pena. Sin esa fila (un saldo que nunca se
-- cerró así), pagos.vence_en. La leen _revertir_pena_preventa y aprobar_revision (0049). Nadie de fuera
-- la ejecuta.
create or replace function public._limite_saldo_vencido(p_pago_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select ((coalesce((select (a.datos_despues ->> 'vence_en')::timestamptz
                       from public.auditoria_pedidos a
                      where a.tabla = 'pagos' and a.registro_id = p_pago_id and a.accion = 'UPDATE'
                        and a.datos_despues ->> 'cerrado_motivo' in ('preventa_vencida', 'mixto_vencido')
                        and a.datos_antes ->> 'cerrado_motivo' is distinct from a.datos_despues ->> 'cerrado_motivo'
                      order by a.id desc
                      limit 1),
                    g.vence_en)
           + make_interval(days => public._plazo('gracia_liquidar_dias')::int))
          at time zone 'America/Mexico_City')::date
    from public.pagos g
   where g.id = p_pago_id;
$$;
revoke all on function public._limite_saldo_vencido(uuid) from public, anon, authenticated, service_role;

-- Copia completa de mi_pedido (0036:4240-4442, su definición vigente; R1). El
-- único cambio: cada ronda previa lleva faltante, para que «Mi pedido» diga
-- «Recibimos $X; faltan $Y.» como el correo comprobante_rechazado cuando la
-- clienta ya no puede subir. Mismos permisos: solo service_role.
-- Lectura de la clienta (mapa §3.8). Sin acceso: null. Nunca lleva el id del
-- pago; el id de un comprobante solo si es propio; la calle solo con sesión.
create or replace function public.mi_pedido(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc              record;
  v_p                public.pedidos%rowtype;
  v_pago             public.pagos%rowtype;
  v_sub              record;
  v_tipo             text;
  v_paso             text;
  v_puede_subir      boolean := false;
  v_puede_reemplazar boolean := false;
  v_motivo           text;
  v_en_revision      int := 0;
  v_rech             int := 0;
  v_pago_json        jsonb;
  v_banco            jsonb;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return null;
  end if;
  select * into v_p from public.pedidos pe where pe.id = v_acc.pedido_id;

  select case
           when v_p.metodo_pago = 'contra_entrega' then 'contra_entrega'
           when count(*) filter (where i.es_preventa) = 0 then 'contado'
           when count(*) filter (where not i.es_preventa) = 0 then 'preventa'
           else 'mixto'
         end
    into v_tipo
    from public.pedido_items i
   where i.pedido_id = v_p.id;

  select * into v_pago from public.pagos pg where pg.id = public._pago_vigente(v_p.id);
  if v_pago.id is not null then
    select * into v_sub from public._pago_subible(v_p.id);
    select count(*) filter (where c.estado_revision = 'en_revision'),
           count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                             and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto')
      into v_en_revision, v_rech
      from public.comprobantes c
     where c.pago_id = v_pago.id;
    v_puede_subir := v_sub.pago_id is not distinct from v_pago.id and v_sub.motivo is null
                     and v_en_revision < public._plazo('max_en_revision');
    v_puede_reemplazar := v_sub.pago_id is not distinct from v_pago.id and v_sub.motivo is null
                          and exists (select 1 from public.comprobantes c
                                       where c.pago_id = v_pago.id and c.estado_revision = 'en_revision'
                                         and public._comprobante_propio(c.id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid));
    v_motivo := case when v_puede_subir then null else coalesce(v_sub.motivo, 'LIMITE_COMPROBANTES') end;
    v_pago_json := jsonb_build_object(
      'concepto', v_pago.concepto,
      'tipo', v_pago.tipo,
      'monto', v_pago.monto,
      'vence_en', v_pago.vence_en,
      'puede_subir', v_puede_subir,
      'motivo_no_subir', v_motivo,
      'puede_reemplazar', v_puede_reemplazar,
      'intentos_restantes', greatest(public._plazo('max_rechazos')::int - v_rech, 0),
      'ronda', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', case when r.propio then r.id end,
                 'subido_en', r.subido_en,
                 'estado', r.estado_revision,
                 'propio', r.propio) order by r.subido_en, r.id)
          from (select c.id, c.subido_en, c.estado_revision,
                       public._comprobante_propio(c.id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid) as propio
                  from public.comprobantes c
                 where c.pago_id = v_pago.id and c.estado_revision = 'en_revision') r), '[]'::jsonb),
      'rondas_previas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'ronda', r.ronda,
                 'estado', r.estado,
                 'motivo_rechazo', r.motivo_rechazo,
                 'revisado_en', r.revisado_en,
                 -- 0047: lo que faltó en un rechazo de «monto incompleto» (null en los demás).
                 'faltante', r.faltante) order by r.ronda)
          from (select c.ronda,
                       (array_agg(c.estado_revision order by c.revisado_en desc nulls last))[1] as estado,
                       max(c.motivo_rechazo) as motivo_rechazo,
                       max(c.revisado_en) as revisado_en,
                       -- 0047: rechazar_revision pone el mismo faltante a toda la ronda.
                       max(c.faltante) as faltante
                  from public.comprobantes c
                 where c.pago_id = v_pago.id
                   and c.estado_revision in ('rechazado', 'archivado', 'aceptado')
                 group by c.ronda) r), '[]'::jsonb));
  end if;

  if v_puede_subir then
    v_banco := public._config('datos_bancarios');
    v_banco := jsonb_build_object('banco', v_banco->>'banco', 'clabe', v_banco->>'clabe',
                                  'titular', v_banco->>'titular');
  end if;

  -- Paso de la clienta (spec §1.6).
  v_paso := case v_p.estado
    when 'cancelado' then 'cancelado'
    when 'entregado' then 'entregado'
    when 'enviado' then 'enviado'
    when 'en_reparto' then 'enviado'
    when 'en_preparacion' then 'preparando'
    when 'pagado' then 'pago_verificado'
    when 'por_validar' then 'comprobante_recibido'
    when 'preventa_anticipo' then
      case when v_p.preventa_lista_en is null then 'apartado'
           when v_pago.id is null or v_pago.concepto <> 'saldo' then 'apartado'
           when v_pago.vence_en is null then 'llego'
           when v_pago.vence_en > now() then 'liquidar'
           else 'liquidar_vencido' end
    when 'pendiente_pago' then
      case when v_p.metodo_pago = 'contra_entrega' then 'pagas_al_recibir'
           when v_pago.id is not null and v_pago.concepto in ('completo', 'anticipo') then 'esperando_pago'
           else 'pago_no_aceptado' end
  end;

  return jsonb_build_object(
    'numero', v_p.numero,
    'estado', v_p.estado,
    'paso', v_paso,
    'tipo', v_tipo,
    'metodo_pago', v_p.metodo_pago,
    'creado_en', v_p.creado_en,
    'linea', coalesce((
      select jsonb_agg(jsonb_build_object('paso', e.paso, 'fecha', e.fecha) order by e.fecha, e.orden)
        from (select 'creado'::text as paso, v_p.creado_en as fecha, 0::bigint as orden
              union all
              select a.datos_despues->>'estado', a.creado_en, a.id
                from public.auditoria_pedidos a
               where a.tabla = 'pedidos' and a.registro_id = v_p.id and a.accion = 'UPDATE'
                 and a.datos_antes->>'estado' is distinct from a.datos_despues->>'estado'
              union all
              select 'llego', v_p.preventa_lista_en, 0
               where v_p.preventa_lista_en is not null) e), '[]'::jsonb),
    'renglones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id,
               'producto_nombre', i.producto_nombre,
               'variante_desc', i.variante_desc,
               'cantidad', i.cantidad,
               'precio_unitario', i.precio_unitario,
               'es_preventa', i.es_preventa,
               'anticipo_monto', i.anticipo_monto,
               'saldo_monto', i.saldo_monto,
               'llegada_prometida', i.llegada_prometida,
               'llegada_registrada_en', i.llegada_registrada_en,
               'cancelado_en', i.cancelado_en,
               'cancelacion_causa', i.cancelacion_causa,
               'detalles_empaque', i.detalles_empaque) order by i.producto_nombre, i.id)
        from public.pedido_items i
       where i.pedido_id = v_p.id), '[]'::jsonb),
    'totales', jsonb_build_object(
      'subtotal', v_p.subtotal,
      'descuento', v_p.descuento,
      'envio', v_p.envio_costo,
      'total', v_p.total,
      'saldo_aplicado', v_p.saldo_aplicado,
      'pagado', (select coalesce(sum(coalesce(pg.monto_recibido, pg.monto)), 0)
                   from public.pagos pg
                  where pg.pedido_id = v_p.id and pg.estado = 'aprobado'),
      'por_pagar_ahora', case when v_pago.id is not null and (v_p.estado <> 'cancelado' or v_puede_subir)
                              then v_pago.monto else 0 end),
    'pago', v_pago_json,
    'datos_bancarios', v_banco,
    'envio', jsonb_build_object(
      'destinatario', v_p.direccion_envio->>'nombre_destinatario',
      'calle', case when v_acc.por_sesion then v_p.direccion_envio->>'calle' end,
      'colonia', v_p.direccion_envio->>'colonia',
      'ciudad', v_p.direccion_envio->>'ciudad',
      'cp', v_p.direccion_envio->>'cp',
      'punto_entrega', v_p.direccion_envio->>'punto_entrega',
      'paqueteria', v_p.paqueteria,
      'guia', v_p.guia_tracking,
      'guia_existencia', v_p.guia_existencia),
    'cancelacion', case when v_p.estado = 'cancelado' then jsonb_build_object(
      'motivo', v_p.motivo_cancelacion,
      'cancelado_en', v_p.cancelado_en,
      'origen', v_p.cancelado_origen,
      'tardio_hasta', case when v_p.cancelado_origen in ('plazo', 'proveedor', 'clienta')
                           then v_p.cancelado_en + make_interval(days => public._plazo('tardio_dias')::int) end)
      end,
    'compensaciones', public._mi_pedido_compensaciones(v_p.id, v_acc.por_sesion),
    'cancelar', public._mi_pedido_cancelacion(v_p.id),
    'mixto_atrasado', public._mi_pedido_mixto(v_p.id),
    'terminos', jsonb_build_object('version', v_p.version_terminos, 'aceptados_en', v_p.acepto_terminos_en),
    -- A.3: la regla efectiva (la misma de _regla_no_liquidada_efectiva, 3f): «o pierdes tu anticipo» solo en retener.
    'regla_no_liquidada', case
      when coalesce((select tv.incluye_pena_l2 from public.terminos_versiones tv
                     where tv.version = v_p.version_terminos), false)
        then case when v_p.regla_no_liquidada = 'retener' and v_p.acepto_pena_preventa_en is not null
                  then 'retener' else 'saldo_a_favor' end
      else coalesce(public._config('preventa_no_liquidada_legado') #>> '{}', 'saldo_a_favor')
    end,
    -- 0047 (B7-bis T1, 4; borrador legal §3.6 aviso 4, T&C 6.9): la preventa que se canceló por no
    -- liquidarse (renglones 'no_liquidado', que solo pone _vencer_preventa y quita la reversa de la
    -- pena). Antes «Mi pedido» solo decía «Tu pedido está cancelado.», sin el motivo del correo
    -- preventa_vencida. regla = la que se APLICÓ (la del aviso del vencimiento, D5); productos,
    -- adelantado y mínimo cuentan solo las preventas que se cayeron (§3.6: «nombra solo esas»).
    'preventa_vencida', case when exists (select 1 from public.pedido_items i
                                           where i.pedido_id = v_p.id and i.es_preventa
                                             and i.cancelacion_causa = 'no_liquidado') then
      jsonb_build_object(
        'productos', (select jsonb_agg(i.producto_nombre order by i.producto_nombre, i.id)
                        from public.pedido_items i
                       where i.pedido_id = v_p.id and i.es_preventa and i.cancelacion_causa = 'no_liquidado'),
        'gracia_hasta', (select pg.vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int)
                           from public.pagos pg
                          where pg.pedido_id = v_p.id and pg.concepto = 'saldo' and pg.vence_en is not null
                          order by pg.creado_en desc, pg.id
                          limit 1),
        -- Revisión de T1 (ronda 2): mantenimiento_diario (0046) borra el aviso a los 180 días (aviso de
        -- privacidad §5); sin él, la regla sale de lo que no se purga: el saldo a favor sin pena lo emite
        -- el sistema (compensación no_liquidado con elegido_por 'sistema': _vencer_preventa y el legado
        -- B10 de la 0036); si no está, se aplicó la pena. 'sin_pena': después, la dueña ya no aplicó la
        -- pena y devolvió lo adelantado (dar_plazo_nuevo_preventa sin pieza: SIN_PENA_PREVENTA en la
        -- bitácora del pago, 0049); antes la caja seguía diciendo que no se devuelve.
        'regla', case
          when exists (select 1 from public.pagos pg
                         join public.auditoria_pedidos a
                           on a.registro_id = pg.id and a.tabla = 'pagos' and a.accion = 'SIN_PENA_PREVENTA'
                        where pg.pedido_id = v_p.id) then 'sin_pena'
          -- 0047 (B7-ter T1, 1): la misma regla, ahora en _regla_vencida_aplicada (arriba).
          else public._regla_vencida_aplicada(v_p.id)
        end,
        'pena_tope', coalesce(v_p.pena_tope, 'todo_lo_adelantado'),
        'adelantado', (select coalesce(sum(i.anticipo_monto), 0) from public.pedido_items i
                        where i.pedido_id = v_p.id and i.es_preventa and i.cancelacion_causa = 'no_liquidado'),
        'minimo', (select coalesce(sum(coalesce(i.anticipo_minimo, i.anticipo_monto)), 0) from public.pedido_items i
                    where i.pedido_id = v_p.id and i.es_preventa and i.cancelacion_causa = 'no_liquidado'))
    end,
    'contacto', jsonb_build_object(
      'correo_enmascarado', public._enmascarar_correo(v_p.email),
      'telefono_ultimos4', nullif(right(regexp_replace(coalesce(v_p.telefono, ''), '[^0-9]', '', 'g'), 4), ''),
      'horario', public._config('horario_atencion')->>'texto'),
    'por_sesion', coalesce(v_acc.por_sesion, false));
end;
$$;
revoke all on function public.mi_pedido(text, text, uuid) from public, anon, authenticated;
grant execute on function public.mi_pedido(text, text, uuid) to service_role;
-- <<< 0047 §9

-- >>> 0047 §10 · La fecha de la transferencia no puede ser anterior a la compra (B7-ter T1, D-a)
-- adjuntar_comprobante_panel, copia completa de la 0036 (0036:2949-3017, su definición vigente: no la
-- redefine ninguna de 0037–0046; R1), con el cambio marcado «-- 0047 (B7-ter T1, D-a)»: la fecha que
-- escribe la dueña (la del estado de cuenta) decide si _revertir_pena_preventa (0049) quita la pena de
-- una preventa; una anterior al día de la compra (hora del Centro) es un error de captura y responde
-- FECHA_TRANSFERENCIA_INVALIDA, la de aprobar_revision (§7). La futura sigue siendo MOTIVO_INVALIDO.
-- Sin otro límite más fino. Mismos permisos.
create or replace function public.adjuntar_comprobante_panel(
  p_pago_id uuid,
  p_ruta text,
  p_nota text,
  p_sha256 text,
  p_fecha_transferencia date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago  record;
  v_id    uuid;
  v_dueno uuid;
  v_ronda smallint;
  v_pena  jsonb;
  v_ruta  text := nullif(btrim(coalesce(p_ruta, '')), '');
  v_nota  text := nullif(btrim(coalesce(p_nota, '')), '');
  v_creado timestamptz;  -- 0047 (B7-ter T1, D-a)
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if (v_ruta is null and char_length(coalesce(v_nota, '')) < 5)
     or char_length(coalesce(v_nota, '')) > 500
     or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_fecha_transferencia > (now() at time zone 'America/Mexico_City')::date then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_ruta like '/%' or v_ruta like '%..%' or char_length(v_ruta) > 300 then
    raise exception 'RUTA_INVALIDA';
  end if;

  -- Locks (§3.1): pago → pedido; el trigger BEFORE de 3a los vuelve a tomar en el mismo orden.
  select id, pedido_id, tipo, estado, cerrado_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select creado_en into v_creado from public.pedidos where id = v_pago.pedido_id for update;  -- 0047 (B7-ter T1, D-a): era «perform 1»
  -- 0047 (B7-ter T1, D-a): no antes del día de la compra (hora del Centro).
  if p_fecha_transferencia < (v_creado at time zone 'America/Mexico_City')::date then
    raise exception 'FECHA_TRANSFERENCIA_INVALIDA';
  end if;

  -- Idempotencia por ruta (uq_comprobantes_archivo).
  if v_ruta is not null then
    select id, pago_id into v_id, v_dueno from public.comprobantes where archivo_url = v_ruta;
    if found then
      if v_dueno <> p_pago_id then raise exception 'RUTA_INVALIDA'; end if;
      return jsonb_build_object('ok', true, 'ya_registrado', true, 'comprobante_id', v_id);
    end if;
  end if;
  if v_pago.estado <> 'pendiente' then raise exception 'PAGO_NO_PENDIENTE'; end if;

  -- Un pago cerrado (saldo de una preventa vencida, A.3) solo acepta el
  -- comprobante si 3d revierte la pena y lo reabre.
  if v_pago.cerrado_en is not null then
    v_pena := public._revertir_pena_preventa(p_pago_id, p_fecha_transferencia);
  end if;

  update public.pagos
     set fecha_transferencia = coalesce(p_fecha_transferencia, fecha_transferencia)
   where id = p_pago_id;

  perform set_config('saskesita.via_rpc', 'on', true);
  insert into public.comprobantes(pago_id, archivo_url, origen, subido_por, sha256, nota)
  values (p_pago_id, v_ruta, 'panel', auth.uid(), p_sha256, v_nota)
  returning id, ronda into v_id, v_ronda;
  perform set_config('saskesita.via_rpc', 'off', true);

  return jsonb_build_object('ok', true, 'comprobante_id', v_id, 'ronda', v_ronda, 'pena', v_pena);
end;
$$;
revoke all on function public.adjuntar_comprobante_panel(uuid, text, text, text, date) from public, anon, authenticated;
grant execute on function public.adjuntar_comprobante_panel(uuid, text, text, text, date) to authenticated;
-- <<< 0047 §10

notify pgrst, 'reload schema';
commit;
