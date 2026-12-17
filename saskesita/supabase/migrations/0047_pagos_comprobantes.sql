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

notify pgrst, 'reload schema';
commit;
