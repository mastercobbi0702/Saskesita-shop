-- ============================================================================
-- Saskesita · 0054 · El mensaje como constancia
-- (diseño 2026-12-24 «chat entre clientas y la tienda», enmendado el 2026-12-28)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - La clienta puede pedir por un mensaje de la tienda web lo que hoy pide por
--   correo o WhatsApp. La dueña lo registra eligiendo ese mensaje y la base toma
--   su fecha y su hora (mensajes.creado_en): nadie las teclea (diseño 17).
-- - §1 devoluciones.mensaje_id (sin llave: el mensaje se borra a los 12 meses y
--   la devolución se queda); origen_aviso acepta 'chat' y un CHECK une los dos.
-- - §2 Las internas: _mensajes_constancia, la regla única de qué mensaje sirve,
--   y _constancia_chat, el id y la hora del mensaje elegido (o nulos).
-- - §3 mensajes_para_constancia_panel: la lista de «¿Cuál mensaje?» del panel.
-- - §4 Las cinco funciones de dinero aceptan «chat:<id>» en el argumento de hoy
--   (p_origen; en cancelar_pedido_panel, p_constancia.medio). Con un mensaje no
--   se registra una CLABE (REEMBOLSO_POR_MENSAJE), y cancelar_por_clienta_panel
--   deja su fila CANCELAR_POR_CLIENTA en la bitácora.
-- Redefine, con la misma firma, cancelar_pedido_panel, cancelar_solo_preventa_panel,
-- cancelar_por_clienta_panel y enviar_existencia_mixto (0049) y
-- registrar_devolucion_panel (0048). No hay datos que migrar.
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0054.sql
-- Guía: docs/runbooks/antes-de-encender.md §0054
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0053.
  if to_regclass('public.conversaciones') is null
     or to_regclass('public.mensajes') is null
     or to_regclass('public.mensajes_fotos') is null
     or to_regprocedure('public.mensajes_de_pedido_panel(uuid,integer)') is null then
    raise exception 'Falta la 0053 (chat): aplícala antes';
  end if;
  -- Lo que usan los cuerpos sin redefinir.
  if to_regprocedure('public._bloquear_pedido(uuid)') is null
     or to_regprocedure('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)') is null
     or to_regprocedure('public._cancelacion_ya_hecha(uuid,uuid[])') is null
     or to_regprocedure('public._crear_cargo_envio_extra(uuid)') is null
     or to_regprocedure('public._devolver_hasta(timestamptz)') is null
     or to_regprocedure('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)') is null then
    raise exception 'GUARDA_0054: falta _bloquear_pedido, _cancelacion_clienta, _cancelacion_ya_hecha, _crear_cargo_envio_extra, _devolver_hasta o aprobar_revision';
  end if;
  -- Las cinco que la 0054 redefine: que sean las de la cadena (contenido, no huella).
  if position('v_pv_viva' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)')), '')) = 0
     or position('SALDO_INCOMPLETO_SOLO_PREVENTA' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)')), '')) = 0
     or position('AVISO_ANTERIOR_AL_PEDIDO' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])')), '')) = 0
     or position('coalesce(p_avisado_en, now())' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)')), '')) = 0
     or position('ya_existia' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')), '')) = 0 then
    raise exception 'GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena (0048 y 0049)';
  end if;
end $$;

-- ── §1 · devoluciones.mensaje_id y sus CHECK
alter table public.devoluciones add column if not exists mensaje_id bigint;
comment on column public.devoluciones.mensaje_id is
  'Mensaje del chat con que la clienta la pidió (origen_aviso = chat). Sin llave: el mensaje se borra a los 12 meses y la devolución se queda.';
alter table public.devoluciones
  drop constraint if exists devoluciones_origen_aviso_check,
  add constraint devoluciones_origen_aviso_check
    check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp', 'chat')),
  drop constraint if exists devoluciones_mensaje_chat_check,
  add constraint devoluciones_mensaje_chat_check
    check ((origen_aviso = 'chat') = (mensaje_id is not null));

-- ── §2 · Internas de la constancia
-- La regla única de «qué mensaje sirve de constancia de este pedido».
create or replace function public._mensajes_constancia(p_pedido_id uuid)
returns setof public.mensajes
language sql stable security definer set search_path = ''
as $$
  select m.*
    from public.pedidos p
    join public.conversaciones c
      on (p.cliente_id is not null and c.cliente_id = p.cliente_id)
      or (p.cliente_id is null and c.pedido_id = p.id)
    join public.mensajes m on m.conversacion_id = c.id
   where p.id = p_pedido_id
     and m.autor = 'clienta'
     and (m.pedido_id is null or m.pedido_id = p.id)
     and m.creado_en >= date_trunc('minute', p.creado_en);
$$;
revoke all on function public._mensajes_constancia(uuid) from public, anon, authenticated, service_role;

-- Sin fila, regresa nulos. El case evita convertir a número un texto malo.
create or replace function public._constancia_chat(
  p_pedido_id uuid, p_origen text, out mensaje_id bigint, out creado_en timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.creado_en
    from public._mensajes_constancia(p_pedido_id) m
   where m.id = case when p_origen ~ '^chat:[1-9][0-9]{0,17}$'
                     then substr(p_origen, 6)::bigint end;
$$;
revoke all on function public._constancia_chat(uuid, text) from public, anon, authenticated, service_role;

-- ── §3 · mensajes_para_constancia_panel
create or replace function public.mensajes_para_constancia_panel(p_pedido_id uuid, p_limite int default 20)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'conversacion_id', m.conversacion_id, 'creado_en', m.creado_en,
             'texto', m.texto, 'sobre_este_pedido', m.pedido_id is not null,
             'fotos', (select count(*) from public.mensajes_fotos f where f.mensaje_id = m.id))
           order by m.id desc)
      from (select * from public._mensajes_constancia(p_pedido_id)
             order by id desc limit least(greatest(coalesce(p_limite, 20), 1), 50)) m), '[]'::jsonb);
end;
$$;
revoke all on function public.mensajes_para_constancia_panel(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.mensajes_para_constancia_panel(uuid, integer) to authenticated;

-- ── Cierre
notify pgrst, 'reload schema';
commit;
