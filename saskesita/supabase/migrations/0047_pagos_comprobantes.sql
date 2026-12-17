-- ============================================================================
-- Saskesita · 0047 · Pagos por transferencia y comprobantes (plan «antes de
-- encender», B3)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0047:`):
-- - §1 · A/H3 (cimientos de «sin intentos», T&C 4.5): la marca «Me escribió a
--   tiempo» (pagos.clienta_escribio_en, D3), la espera tras el último rechazo
--   antes de cancelar sola (plazos.sin_intentos_espera_horas = 72, D2) y
--   _pago_sin_subida, que dice si la clienta ya no puede subir otro
--   comprobante a ese pago.
-- - §2 · A/H3 (V4): tras 3 rechazos u 8 comprobantes la clienta ya no puede
--   subir, pero la administradora adjunta desde el panel el comprobante bueno
--   (T&C 4.5). El tope de 3 en revisión sigue para todos.
-- - §3 · A/H3 (D3): registrar_clienta_escribio, la RPC del panel que pone la
--   marca «Me escribió a tiempo» en el pago inicial sin intentos.
-- - §4 · A/H3 y A/H2: liberar_reservas_vencidas no cancela un pedido con la
--   marca, espera 72 h tras el plazo si la clienta ya no puede subir, y
--   cancelado_plazo dice cuántas rondas se rechazaron y si se quedó sin intentos.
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

-- D2: tras el último rechazo la tienda espera 72 h más antes de cancelar sola.
-- No pisa un valor ya ajustado. Todo uso lleva coalesce(…, 72): _plazo da null
-- si falta la clave.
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
  select g.id, g.pedido_id, g.estado, g.tipo, g.cerrado_en into v_pago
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
  elsif v_ped.estado not in ('pendiente_pago','por_validar','preventa_anticipo') then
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
--   plazos.sin_intentos_espera_horas (72 h) tras el plazo antes de cancelar (D2).
-- - cancelado_plazo dice cuántas rondas se rechazaron y si se quedó sin intentos
--   (A/H2): sin rechazos, datos sigue siendo solo {tardio_hasta}.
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
  -- 0047: espera tras el plazo cuando la clienta ya no puede subir (D2), y lo
  -- que el aviso cuenta del pago inicial.
  v_espera   int := coalesce(public._plazo('sin_intentos_espera_horas'), 72)::int;
  v_pago_ini uuid;
  v_rech     int;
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
      -- intento (no «monto incompleto»). Se toma antes de cancelar.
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
      -- 0047: (A/H2) más rondas_rechazadas y sin_intentos; sin rechazos, solo
      -- {tardio_hasta}, como antes.
      perform public._encolar_aviso(r_pedido.id, 'cancelado_plazo', 'clienta',
        jsonb_strip_nulls(jsonb_build_object(
          'tardio_hasta', case when r_pedido.metodo_pago <> 'mercadopago'
                               then now() + make_interval(days => public._plazo('tardio_dias')::int) end,
          'rondas_rechazadas', nullif(v_rech, 0),
          'sin_intentos', case when v_pago_ini is not null and public._pago_sin_subida(v_pago_ini) then true end)),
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

notify pgrst, 'reload schema';
commit;
