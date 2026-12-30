-- ============================================================================
-- Saskesita · 0053 · Chat entre clientas y la tienda
-- (diseño 2026-12-24 «chat entre clientas y la tienda», enmendado el 2026-12-28)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - §1 Tablas conversaciones, mensajes y mensajes_fotos, con sus índices, el
--   disparador mensajes_inmutables y RLS: solo el personal lee y nadie escribe
--   directo; todo pasa por las funciones.
-- - §2 Depósito privado «mensajes» (5 MB; jpeg, png y webp) y su política de
--   lectura para la administradora y la auxiliar.
-- - §3 Las internas del chat: texto, conversación, mensaje, fotos vivas y
--   sin leer.
-- - §4 Las seis de la clienta (solo service role).
-- - §5 Las nueve del personal (authenticated; el rol se revisa adentro).
-- - §6 fotos_mensajes_por_borrar: las fotos sin fila que borra el cron.
-- - §7 _premisa_aviso y _render_aviso: tienda_mensaje_nuevo, te_contestamos
--   y con_cuenta en la rama de pedido.
-- - §8 mantenimiento_diario: borra lo del chat de más de 12 meses, primero.
-- - §9 tareas_hoy: la cola mensajes_sin_contestar.
-- Redefine tareas_hoy (0051), mantenimiento_diario (0046), _premisa_aviso y
-- _render_aviso (0039). No hay datos que migrar.
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0053.sql
-- Guía: docs/runbooks/antes-de-encender.md §0053
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0052.
  if to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null then
    raise exception 'Falta la 0052 (corregir_envio_pedido): aplícala antes';
  end if;
  -- Lo que la 0053 usa sin redefinir.
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)') is null
     or to_regprocedure('public._acceso_pedido(text,text,uuid)') is null
     or to_regprocedure('public.consumir_rate_limit(text,integer,integer)') is null
     or to_regprocedure('public._solo_servidor()') is null
     or to_regprocedure('extensions.unaccent(regdictionary,text)') is null
     or not exists (select 1 from pg_ts_dict d
                     where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace) then
    raise exception 'GUARDA_0053: falta es_personal, _encolar_aviso, _acceso_pedido, consumir_rate_limit o _solo_servidor (0036), o extensions.unaccent con su diccionario';
  end if;
  -- Las cuatro que la 0053 redefine: que existan y que sean las de la cadena (contenido, no huella).
  if to_regprocedure('public.tareas_hoy()') is null
     or to_regprocedure('public.mantenimiento_diario()') is null
     or to_regprocedure('public._premisa_aviso(public.avisos)') is null
     or to_regprocedure('public._render_aviso(public.avisos)') is null then
    raise exception 'GUARDA_0053: falta tareas_hoy, mantenimiento_diario, _premisa_aviso o _render_aviso';
  end if;
  if position('_enviados_sin_entregar()' in (select p.prosrc from pg_proc p
                                              where p.oid = 'public.tareas_hoy()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: tareas_hoy no es la de la 0051 (sin _enviados_sin_entregar)';
  end if;
  if position('rate_limits' in (select p.prosrc from pg_proc p
                                 where p.oid = 'public.mantenimiento_diario()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: mantenimiento_diario no es la de la 0046 (sin rate_limits)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._premisa_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _premisa_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._render_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _render_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
end $$;

-- ── §1 · Tablas, índices, disparador y RLS
create table if not exists public.conversaciones (
  id                     uuid primary key default gen_random_uuid(),
  cliente_id             uuid unique references public.clientes(id) on delete cascade,  -- con cuenta
  pedido_id              uuid unique references public.pedidos(id) on delete cascade,   -- invitada
  estado                 text not null default 'abierta' check (estado in ('abierta','resuelta')),
  resuelta_en            timestamptz,
  resuelta_por           uuid references public.usuarios_admin(id) on delete set null,
  creada_en              timestamptz not null default now(),
  ultimo_mensaje_en      timestamptz,             -- nulo = todavía sin mensajes
  ultimo_autor           text check (ultimo_autor in ('clienta','tienda')),
  esperando_desde        timestamptz,             -- «sin contestar» desde
  tienda_leyo_hasta      bigint not null default 0,
  tienda_sin_leer_desde  timestamptz,             -- «sin leer por la tienda» desde (menú)
  clienta_leyo_hasta     bigint not null default 0,
  clienta_sin_leer_desde timestamptz,
  check (num_nonnulls(cliente_id, pedido_id) = 1)
);

create table if not exists public.mensajes (
  id              bigint generated always as identity primary key,
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  autor           text not null check (autor in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,  -- quién contestó
  acceso_id       uuid references public.pedido_accesos(id) on delete set null,  -- con qué enlace entró
  pedido_id       uuid references public.pedidos(id) on delete set null,         -- «Sobre el pedido…»
  texto           text not null                                                  -- '' = solo fotos (decisión 16)
                  check (char_length(texto) <= 2000
                         and texto !~ '[\x01-\x08\x0B-\x1F\x7F-\x9F]'
                         and texto !~ '^[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]|[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]$'),
  creado_en       timestamptz not null default now(),
  check (autor = 'tienda' or personal_id is null)
);

create table if not exists public.mensajes_fotos (
  id              uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  mensaje_id      bigint references public.mensajes(id) on delete cascade,  -- nulo = pendiente, sin mandar
  ruta            text not null unique,
  sha256          text check (sha256 ~ '^[0-9a-f]{64}$'),                   -- nulo = autorizada, sin confirmar
  mime            text not null check (mime in ('image/jpeg','image/png','image/webp')),
  tamano_bytes    int not null check (tamano_bytes between 1 and 5242880),  -- autorizada: 5242880; confirmada: el real
  subida_por      text not null check (subida_por in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,
  subida_en       timestamptz not null default now(),                        -- cuando se autorizó
  check (ruta ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
         and split_part(ruta, '/', 1) = conversacion_id::text),
  check (mensaje_id is null or sha256 is not null)                           -- solo se manda una confirmada
);

create or replace function public._mensajes_inmutables() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  -- Columna por columna: el «on delete set null» de personal_id, acceso_id y pedido_id es un UPDATE y debe pasar.
  if new.id is distinct from old.id
     or new.texto is distinct from old.texto
     or new.autor is distinct from old.autor
     or new.conversacion_id is distinct from old.conversacion_id
     or new.creado_en is distinct from old.creado_en then
    raise exception 'MENSAJE_INMUTABLE';
  end if;
  return new;
end;
$$;
revoke all on function public._mensajes_inmutables() from public, anon, authenticated, service_role;
drop trigger if exists mensajes_inmutables on public.mensajes;
create trigger mensajes_inmutables before update on public.mensajes
  for each row execute function public._mensajes_inmutables();
comment on function public._mensajes_inmutables() is
  '0053: disparador mensajes_inmutables; un mensaje no cambia de id, texto, autor, conversación ni fecha (el set null de sus llaves sí pasa).';

create index if not exists idx_conversaciones_esperando on public.conversaciones (esperando_desde) where esperando_desde is not null;
create index if not exists idx_conversaciones_sin_leer on public.conversaciones (tienda_sin_leer_desde) where tienda_sin_leer_desde is not null;
create index if not exists idx_conversaciones_ultimo on public.conversaciones (ultimo_mensaje_en desc);
create index if not exists idx_mensajes_conversacion on public.mensajes (conversacion_id, id);
create index if not exists idx_mensajes_pedido on public.mensajes (pedido_id, id) where pedido_id is not null;
create index if not exists idx_mensajes_creado_en on public.mensajes (creado_en);
create index if not exists idx_mensajes_acceso on public.mensajes (acceso_id) where acceso_id is not null;
create index if not exists idx_mensajes_fotos_conversacion on public.mensajes_fotos (conversacion_id);
create index if not exists idx_mensajes_fotos_mensaje on public.mensajes_fotos (mensaje_id) where mensaje_id is not null;
create index if not exists idx_mensajes_fotos_subida on public.mensajes_fotos (subida_en);

alter table public.conversaciones enable row level security;
alter table public.mensajes enable row level security;
alter table public.mensajes_fotos enable row level security;
revoke all on public.conversaciones, public.mensajes, public.mensajes_fotos from anon, authenticated, service_role;
grant select on public.conversaciones, public.mensajes, public.mensajes_fotos to authenticated;
drop policy if exists conversaciones_lee_personal on public.conversaciones;
create policy conversaciones_lee_personal on public.conversaciones for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
drop policy if exists mensajes_lee_personal on public.mensajes;
create policy mensajes_lee_personal on public.mensajes for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
drop policy if exists mensajes_fotos_lee_personal on public.mensajes_fotos;
create policy mensajes_fotos_lee_personal on public.mensajes_fotos for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));

-- ── §2 · Depósito mensajes y su política
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mensajes', 'mensajes', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists mensajes_select_personal on storage.objects;
create policy mensajes_select_personal on storage.objects
  for select to authenticated
  using (bucket_id = 'mensajes'
         and (select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));

-- ── §3 · Internas del chat
create or replace function public._chat_texto(p_texto text) returns text
  language sql immutable parallel safe set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(replace(coalesce(p_texto, ''), E'\r\n', E'\n'),
                          '[\x01-\x08\x0B-\x1F\x7F-\x9F]', '', 'g'),
           '^[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
           '', 'g');
$$;
revoke all on function public._chat_texto(text) from public, anon, authenticated, service_role;
comment on function public._chat_texto(text) is
  '0053: normaliza el texto de un mensaje (CRLF, controles y orillas); gemela de normalizarTextoChat.';

create or replace function public._chat_crear_conversacion(p_cliente_id uuid, p_pedido_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- Recibe uno de los dos, como el CHECK de la tabla.
  if num_nonnulls(p_cliente_id, p_pedido_id) <> 1 then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  -- on conflict: si dos crean a la vez, el segundo espera al primero y usa la misma (7.1).
  if p_cliente_id is not null then
    insert into public.conversaciones (cliente_id) values (p_cliente_id)
    on conflict (cliente_id) do nothing
    returning id into v_id;
    if v_id is null then
      select c.id into v_id from public.conversaciones c where c.cliente_id = p_cliente_id;
    end if;
  else
    insert into public.conversaciones (pedido_id) values (p_pedido_id)
    on conflict (pedido_id) do nothing
    returning id into v_id;
    if v_id is null then
      select c.id into v_id from public.conversaciones c where c.pedido_id = p_pedido_id;
    end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public._chat_crear_conversacion(uuid, uuid) from public, anon, authenticated, service_role;
comment on function public._chat_crear_conversacion(uuid, uuid) is
  '0053: la única que crea conversaciones; la de una cuenta o la de un pedido, sin chocar si dos la crean a la vez.';

create or replace function public._chat_conversacion_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                             p_crear boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
  v_pedido  uuid;
  v_acceso  uuid;
  v_conv    uuid;
begin
  if p_numero is null then
    -- La conversación de la cuenta: la fila de clientes de esa sesión.
    if p_auth_uid is not null then
      select cl.id into v_cliente from public.clientes cl where cl.auth_user_id = p_auth_uid limit 1;
    end if;
    if v_cliente is null then
      return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
    end if;
    select c.id into v_conv from public.conversaciones c where c.cliente_id = v_cliente;
  else
    -- La de una invitada: el acceso al pedido (enlace o sesión), y que el pedido no sea de una cuenta.
    select a.pedido_id, a.acceso_id into v_pedido, v_acceso
      from public._acceso_pedido(p_numero, p_token, p_auth_uid) a;
    if v_pedido is null then
      return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
    end if;
    if exists (select 1 from public.pedidos pe where pe.id = v_pedido and pe.cliente_id is not null) then
      return jsonb_build_object('ok', false, 'error', 'CHAT_EN_TU_CUENTA');
    end if;
    select c.id into v_conv from public.conversaciones c where c.pedido_id = v_pedido;
  end if;
  if v_conv is null and p_crear then
    v_conv := public._chat_crear_conversacion(v_cliente, v_pedido);
  end if;
  return jsonb_build_object('ok', true, 'conversacion_id', v_conv, 'cliente_id', v_cliente,
                            'pedido_id', v_pedido, 'acceso_id', v_acceso);
end;
$$;
revoke all on function public._chat_conversacion_clienta(text, text, uuid, boolean)
  from public, anon, authenticated, service_role;
comment on function public._chat_conversacion_clienta(text, text, uuid, boolean) is
  '0053: resuelve el acceso de la clienta (cuenta por sesión o pedido de invitada) y, si se pide, crea su conversación.';

create or replace function public._chat_fotos_vivas(p_conversacion_id uuid) returns integer
  language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.mensajes_fotos f
   where f.conversacion_id = p_conversacion_id
     and (f.mensaje_id is not null or f.subida_en >= now() - interval '24 hours');
$$;
revoke all on function public._chat_fotos_vivas(uuid) from public, anon, authenticated, service_role;
comment on function public._chat_fotos_vivas(uuid) is
  '0053: fotos vivas de una conversación: las de sus mensajes más las pendientes de menos de 24 h, de los dos lados.';

create or replace function public._chat_sin_leer_desde(p_conversacion_id uuid, p_autor text, p_leido_hasta bigint)
returns timestamptz
  language sql stable security definer set search_path = ''
as $$
  select m.creado_en from public.mensajes m
   where m.conversacion_id = p_conversacion_id and m.autor = p_autor and m.id > p_leido_hasta
   order by m.id limit 1;
$$;
revoke all on function public._chat_sin_leer_desde(uuid, text, bigint) from public, anon, authenticated, service_role;
comment on function public._chat_sin_leer_desde(uuid, text, bigint) is
  '0053: el creado_en del primer mensaje de p_autor después de p_leido_hasta, o nulo (regla de lo leído, 6.2).';

create or replace function public._chat_registrar_mensaje(p_conversacion_id uuid, p_autor text, p_personal_id uuid,
                                                          p_acceso_id uuid, p_pedido_id uuid, p_texto text,
                                                          p_fotos uuid[], p_visto_hasta bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c       public.conversaciones%rowtype;
  v_texto   text;
  v_fotos   uuid[] := coalesce(p_fotos, '{}'::uuid[]);
  v_n       integer := coalesce(cardinality(p_fotos), 0);
  v_validas integer;
  v_max     bigint;
  v_leyo    bigint;
  v_id      bigint;
begin
  -- 1. Bloquea la conversación, en una sentencia aparte (6.2, «Candados»).
  select c.* into v_c from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_EXISTE');
  end if;

  -- 2 a 4. El texto ya normalizado: largo, fotos y vacío.
  v_texto := public._chat_texto(p_texto);
  if char_length(v_texto) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_TEXTO_LARGO');
  end if;
  if v_n > 3 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTOS_MAXIMO');
  end if;
  if v_texto = '' and v_n = 0 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_MENSAJE_VACIO');
  end if;

  -- 5. Las fotos: pendientes, confirmadas, de esta conversación, de este lado y de menos de 24 h.
  --    Una nula o repetida no sirve. Todo o nada.
  if v_n > 0 then
    if (select count(distinct x) from unnest(v_fotos) x) <> v_n then
      return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
    end if;
    select count(*) into v_validas
      from (select f.id
              from public.mensajes_fotos f
             where f.id = any(v_fotos)
               and f.conversacion_id = p_conversacion_id
               and f.subida_por = p_autor
               and f.mensaje_id is null
               and f.sha256 is not null
               and f.subida_en >= now() - interval '24 hours'
               for update) s;
    if v_validas <> v_n then
      return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
    end if;
  end if;

  -- 6. El límite de la clienta: 20 cada 10 minutos por conversación. Se regresa, no se lanza:
  --    el contador de consumir_rate_limit queda guardado.
  if p_autor = 'clienta' and not public.consumir_rate_limit('chat:' || p_conversacion_id, 20, 600) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_ESPERA');
  end if;

  -- 7. El mensaje y sus fotos. El id máximo de antes es el tope de lo leído del que manda.
  select max(m.id) into v_max from public.mensajes m where m.conversacion_id = p_conversacion_id;
  insert into public.mensajes (conversacion_id, autor, personal_id, acceso_id, pedido_id, texto)
  values (p_conversacion_id, p_autor, p_personal_id, p_acceso_id, p_pedido_id, v_texto)
  returning id into v_id;
  if v_n > 0 then
    update public.mensajes_fotos f set mensaje_id = v_id where f.id = any(v_fotos);
    get diagnostics v_validas = row_count;
    if v_validas <> v_n then
      raise exception 'CHAT_FOTO_VENCIDA';
    end if;
  end if;

  -- 8. Las marcas de 6.2 y, si empieza una ronda del otro lado, su aviso (sección 9).
  if p_autor = 'clienta' then
    v_leyo := greatest(v_c.clienta_leyo_hasta, least(coalesce(p_visto_hasta, 0), coalesce(v_max, 0)));
    update public.conversaciones c
       set esperando_desde = coalesce(c.esperando_desde, now()),
           estado = 'abierta',
           resuelta_en = null,
           resuelta_por = null,
           clienta_leyo_hasta = v_leyo,
           clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda', v_leyo),
           tienda_sin_leer_desde = coalesce(c.tienda_sin_leer_desde, now()),
           ultimo_mensaje_en = now(),
           ultimo_autor = 'clienta'
     where c.id = p_conversacion_id;
    if v_c.tienda_sin_leer_desde is null then
      perform public._encolar_aviso(coalesce(v_c.pedido_id, p_pedido_id), 'tienda_mensaje_nuevo', 'tienda',
                                    jsonb_build_object('conversacion_id', v_c.id, 'mensaje_id', v_id),
                                    'chat:tienda:' || v_id, now() + interval '7 days', now() + interval '15 minutes');
    end if;
    -- Si su marca subió y le quedó algo de la tienda sin leer (p_visto_hasta a medias), el primero lleva su
    -- aviso: el mismo de la ronda y con la misma clave, a los 15 minutos de ese mensaje (sección 9).
    if v_leyo > v_c.clienta_leyo_hasta then
      perform public._encolar_aviso(v_c.pedido_id, 'te_contestamos', 'clienta',
                                    jsonb_build_object('conversacion_id', v_c.id, 'mensaje_id', u.id),
                                    'chat:clienta:' || u.id, now() + interval '7 days',
                                    greatest(now(), u.creado_en + interval '15 minutes'))
         from (select m.id, m.creado_en from public.mensajes m
                where m.conversacion_id = p_conversacion_id and m.autor = 'tienda' and m.id > v_leyo
                order by m.id limit 1) u;
    end if;
  else
    v_leyo := greatest(v_c.tienda_leyo_hasta, least(coalesce(p_visto_hasta, 0), coalesce(v_max, 0)));
    update public.conversaciones c
       set esperando_desde = null,
           tienda_leyo_hasta = v_leyo,
           tienda_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'clienta', v_leyo),
           clienta_sin_leer_desde = coalesce(c.clienta_sin_leer_desde, now()),
           ultimo_mensaje_en = now(),
           ultimo_autor = 'tienda'
     where c.id = p_conversacion_id;
    if v_c.clienta_sin_leer_desde is null then
      perform public._encolar_aviso(v_c.pedido_id, 'te_contestamos', 'clienta',
                                    jsonb_build_object('conversacion_id', v_c.id, 'mensaje_id', v_id),
                                    'chat:clienta:' || v_id, now() + interval '7 days', now() + interval '15 minutes');
    end if;
    -- El espejo: lo de la clienta que la tienda no vio al contestar.
    if v_leyo > v_c.tienda_leyo_hasta then
      perform public._encolar_aviso(coalesce(v_c.pedido_id, u.pedido_id), 'tienda_mensaje_nuevo', 'tienda',
                                    jsonb_build_object('conversacion_id', v_c.id, 'mensaje_id', u.id),
                                    'chat:tienda:' || u.id, now() + interval '7 days',
                                    greatest(now(), u.creado_en + interval '15 minutes'))
         from (select m.id, m.pedido_id, m.creado_en from public.mensajes m
                where m.conversacion_id = p_conversacion_id and m.autor = 'clienta' and m.id > v_leyo
                order by m.id limit 1) u;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'mensaje_id', v_id);
end;
$$;
revoke all on function public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
comment on function public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint) is
  '0053: registra un mensaje de la clienta o de la tienda: texto, fotos, límite, marcas de la ronda y aviso al otro lado (y al que manda, si le quedó algo sin leer).';

-- ── §4 · Funciones de la clienta
create or replace function public.mensajes_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                   p_desde_id bigint default null, p_antes_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_c    public.conversaciones%rowtype;
  v_ids  bigint[];
  v_hay  boolean := false;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', true, 'conversacion', null, 'mensajes', '[]'::jsonb, 'hay_anteriores', false);
  end if;
  select c.* into v_c from public.conversaciones c where c.id = v_conv;

  -- Páginas de 50 en orden ascendente; si llegan los dos, gana p_desde_id.
  if p_desde_id is not null then
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = v_conv and m.id > p_desde_id
             order by m.id limit 50) x;
  else
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = v_conv and (p_antes_id is null or m.id < p_antes_id)
             order by m.id desc limit 50) x;
    v_hay := cardinality(v_ids) > 0
             and exists (select 1 from public.mensajes m where m.conversacion_id = v_conv and m.id < v_ids[1]);
  end if;

  return jsonb_build_object(
    'ok', true,
    'conversacion', jsonb_build_object(
      'id', v_c.id,
      'estado', v_c.estado,
      'sin_leer', (select count(*)::int from public.mensajes m
                    where m.conversacion_id = v_conv and m.autor = 'tienda' and m.id > v_c.clienta_leyo_hasta),
      'fotos_usadas', public._chat_fotos_vivas(v_conv),
      'clienta_escribio', exists (select 1 from public.mensajes m
                                   where m.conversacion_id = v_conv and m.autor = 'clienta')),
    'mensajes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'autor', m.autor,
               'firma', case when m.autor = 'tienda' then 'Saskesita' end,
               'texto', m.texto,
               'creado_en', m.creado_en,
               'pedido_numero', pe.numero,
               'fotos', coalesce((select jsonb_agg(f.id order by f.subida_en, f.id)
                                    from public.mensajes_fotos f where f.mensaje_id = m.id), '[]'::jsonb))
             order by m.id)
        from public.mensajes m
        left join public.pedidos pe on pe.id = m.pedido_id
       where m.conversacion_id = v_conv and m.id = any(v_ids)), '[]'::jsonb),
    'hay_anteriores', v_hay);
end;
$$;
revoke all on function public.mensajes_clienta(text, text, uuid, bigint, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.mensajes_clienta(text, text, uuid, bigint, bigint) to service_role;
comment on function public.mensajes_clienta(text, text, uuid, bigint, bigint) is
  '0053: la conversación de la clienta y una página de 50 mensajes, con la firma de la tienda y sin el personal.';

create or replace function public.enviar_mensaje_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                         p_pedido_numero text, p_texto text, p_fotos uuid[],
                                                         p_visto_hasta bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc    jsonb;
  v_conv   uuid;
  v_pedido uuid;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  -- Sin fotos crea la conversación; con fotos ya debe existir (las autorizó autorizar_foto_clienta).
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, coalesce(cardinality(p_fotos), 0) = 0);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
  end if;

  -- El pedido marcado: de la cuenta y sin borrar, o el de la invitada. Nulo o '' es «ninguno».
  if coalesce(p_pedido_numero, '') <> '' then
    if v_acc->>'cliente_id' is not null then
      select pe.id into v_pedido from public.pedidos pe
       where pe.numero = p_pedido_numero
         and pe.cliente_id = (v_acc->>'cliente_id')::uuid
         and pe.eliminado_en is null;
    else
      select pe.id into v_pedido from public.pedidos pe
       where pe.numero = p_pedido_numero and pe.id = (v_acc->>'pedido_id')::uuid;
    end if;
    if v_pedido is null then
      return jsonb_build_object('ok', false, 'error', 'CHAT_PEDIDO_AJENO');
    end if;
  end if;

  return public._chat_registrar_mensaje(v_conv, 'clienta', null, (v_acc->>'acceso_id')::uuid, v_pedido,
                                        p_texto, p_fotos, p_visto_hasta);
end;
$$;
revoke all on function public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint) to service_role;
comment on function public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint) is
  '0053: la clienta manda un mensaje: crea su conversación si no la tiene, revisa el pedido marcado y lo registra.';

create or replace function public.autorizar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                         p_mime text, p_tamano integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_ruta text;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  -- 1. Tipo y tamaño.
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'image/webp')
     or p_tamano is null or p_tamano not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_INVALIDA');
  end if;
  -- 2. Acceso; crea la conversación si no la tiene.
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, true);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  -- 3. Bloquea la conversación, en una sentencia aparte.
  perform 1 from public.conversaciones c where c.id = v_conv for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_EXISTE');
  end if;
  -- 4. Tope de 50 fotos vivas, de los dos lados.
  if public._chat_fotos_vivas(v_conv) >= 50 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTOS_TOPE');
  end if;
  -- 5. Cuota en MB de todas las clientas desde las 00:00 del Centro; cada autorizada cuenta 5 MB.
  if (select coalesce(sum(f.tamano_bytes), 0) from public.mensajes_fotos f
       where f.subida_por = 'clienta'
         and f.subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City')
                             at time zone 'America/Mexico_City')) + 5242880 > 157286400 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_CUOTA_DIARIA');
  end if;
  -- 6. Cuota en fotos de toda la tienda web: 200 al día. Se regresa: el contador queda guardado.
  if not public.consumir_rate_limit('chat_fotos:global', 200, 86400) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_CUOTA_DIARIA');
  end if;
  -- 7. La foto autorizada: la ruta la pone la base.
  v_ruta := v_conv || '/' || gen_random_uuid() || '.'
            || case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
  insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por)
  values (v_conv, v_ruta, p_mime, 5242880, 'clienta');
  return jsonb_build_object('ok', true, 'ruta', v_ruta);
end;
$$;
revoke all on function public.autorizar_foto_clienta(text, text, uuid, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.autorizar_foto_clienta(text, text, uuid, text, integer) to service_role;
comment on function public.autorizar_foto_clienta(text, text, uuid, text, integer) is
  '0053: autoriza una foto de la clienta (tipo, tamaño, tope de 50 y cuotas del día) y regresa la ruta donde subirla.';

create or replace function public.registrar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                         p_ruta text, p_sha256 text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_foto public.mensajes_fotos%rowtype;
  v_obj  record;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  -- 1. Acceso, sin crear: sin conversación no hay foto autorizada.
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
  end if;
  -- 2. La huella.
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_INVALIDA');
  end if;
  -- 3. La foto autorizada, suya, sin confirmar, sin mandar y de menos de 24 h.
  select f.* into v_foto
    from public.mensajes_fotos f
   where f.ruta = p_ruta
     and f.conversacion_id = v_conv
     and f.subida_por = 'clienta'
     and f.sha256 is null
     and f.mensaje_id is null
     and f.subida_en >= now() - interval '24 hours'
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
  end if;
  -- 4. El archivo en el depósito, como registrar_comprobante (0036).
  select o.metadata->>'mimetype' as mime, (o.metadata->>'size')::bigint as tamano
    into v_obj
    from storage.objects o
   where o.bucket_id = 'mensajes' and o.name = p_ruta;
  if not found or v_obj.mime is distinct from v_foto.mime
     or v_obj.tamano is null or v_obj.tamano not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_INVALIDA');
  end if;
  -- 5. Confirmada, con su tamaño real.
  update public.mensajes_fotos f set sha256 = p_sha256, tamano_bytes = v_obj.tamano where f.id = v_foto.id;
  return jsonb_build_object('ok', true, 'foto_id', v_foto.id);
end;
$$;
revoke all on function public.registrar_foto_clienta(text, text, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_foto_clienta(text, text, uuid, text, text) to service_role;
comment on function public.registrar_foto_clienta(text, text, uuid, text, text) is
  '0053: confirma una foto autorizada de la clienta con su huella, si el archivo del depósito es del tipo y tamaño correctos.';

create or replace function public.marcar_leida_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                       p_hasta_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc   jsonb;
  v_conv  uuid;
  v_antes bigint;
  v_leyo  bigint;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', true);
  end if;
  select c.clienta_leyo_hasta into v_antes from public.conversaciones c where c.id = v_conv for update;
  if not found then
    return jsonb_build_object('ok', true);
  end if;
  v_leyo := greatest(v_antes, least(coalesce(p_hasta_id, 0),
                                    coalesce((select max(m.id) from public.mensajes m
                                               where m.conversacion_id = v_conv), 0)));
  update public.conversaciones c
     set clienta_leyo_hasta = v_leyo,
         clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda', v_leyo)
   where c.id = v_conv;
  -- Una lectura a medias deja la ronda abierta: el primer mensaje que quedó sin leer lleva su aviso, el mismo
  -- de la ronda y con la misma clave, a los 15 minutos de ese mensaje (sección 9).
  if v_leyo > v_antes then
    perform public._encolar_aviso(c.pedido_id, 'te_contestamos', 'clienta',
                                  jsonb_build_object('conversacion_id', c.id, 'mensaje_id', u.id),
                                  'chat:clienta:' || u.id, now() + interval '7 days',
                                  greatest(now(), u.creado_en + interval '15 minutes'))
       from public.conversaciones c
       join lateral (select m.id, m.creado_en from public.mensajes m
                      where m.conversacion_id = c.id and m.autor = 'tienda' and m.id > v_leyo
                      order by m.id limit 1) u on true
      where c.id = v_conv;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.marcar_leida_clienta(text, text, uuid, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.marcar_leida_clienta(text, text, uuid, bigint) to service_role;
comment on function public.marcar_leida_clienta(text, text, uuid, bigint) is
  '0053: mueve el lado de la clienta de lo leído (6.2), sin retroceder ni pasar del último mensaje; si le queda algo sin leer, encola su aviso (9).';

create or replace function public.foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_foto_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_ruta text;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  -- De su conversación: mandada por cualquiera de los dos, o suya, pendiente y confirmada.
  select f.ruta into v_ruta
    from public.mensajes_fotos f
   where f.id = p_foto_id
     and f.conversacion_id = (v_acc->>'conversacion_id')::uuid
     and (f.mensaje_id is not null or (f.subida_por = 'clienta' and f.sha256 is not null));
  if v_ruta is null then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  return jsonb_build_object('ok', true, 'ruta', v_ruta);
end;
$$;
revoke all on function public.foto_clienta(text, text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.foto_clienta(text, text, uuid, uuid) to service_role;
comment on function public.foto_clienta(text, text, uuid, uuid) is
  '0053: la ruta de una foto que la clienta puede ver; la tienda web la firma con el service role.';

-- ── §5 · Funciones del personal
create or replace function public.bandeja_mensajes_panel(p_filtro text default 'todas', p_q text default null,
                                                         p_pagina integer default 1)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_filtro  text := case when p_filtro in ('sin_contestar', 'resueltas') then p_filtro else 'todas' end;
  v_q       text := btrim(coalesce(p_q, ''));
  v_desde   integer := (greatest(coalesce(p_pagina, 1), 1) - 1) * 25;
  v_toks    text[] := '{}';
  v_exacto  text;
  v_digitos text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if v_q <> '' then
    -- Las palabras, como buscar_pedidos_panel (0051 §1): minúsculas, sin acentos y lo demás a espacio.
    v_toks := array_remove(string_to_array(
                btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, v_q)),
                                     '[^a-z0-9]+', ' ', 'g')), ' '), '');
    -- Un número de pedido, con la regla de _acceso_pedido: en mayúsculas y sin espacios.
    v_exacto := upper(regexp_replace(v_q, '\s+', '', 'g'));
    if v_exacto ~ '^(SK-?|#)?[0-9]+$' then
      v_digitos := nullif(ltrim(regexp_replace(v_exacto, '[^0-9]', '', 'g'), '0'), '');
    end if;
  end if;

  return (
    with base as (
      select c.id, c.cliente_id, c.pedido_id, c.estado, c.ultimo_autor, c.ultimo_mensaje_en, c.esperando_desde,
             c.tienda_sin_leer_desde,
             case when c.cliente_id is not null then nullif(btrim(cl.nombre), '')
                  else nullif(btrim(pinv.direccion_envio->>'nombre_destinatario'), '') end as nombre,
             coalesce(cl.email, pinv.email) as email,
             pinv.numero as numero_invitada
        from public.conversaciones c
        left join public.clientes cl on cl.id = c.cliente_id
        left join public.pedidos pinv on pinv.id = c.pedido_id
       where c.ultimo_mensaje_en is not null
         and case v_filtro
               when 'sin_contestar' then c.esperando_desde is not null
               when 'resueltas' then c.estado = 'resuelta'
               else true
             end
    ),
    elegidas as (
      select b.*
        from base b
       where v_q = ''
          -- Cada palabra, al principio de una palabra del nombre o del correo.
          or (cardinality(v_toks) > 0
              and not exists (
                select 1 from unnest(v_toks) as k(t)
                 where strpos(' ' || btrim(regexp_replace(
                                lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                                                          concat_ws(' ', b.nombre, b.email))),
                                '[^a-z0-9]+', ' ', 'g')),
                              ' ' || k.t) = 0))
          -- Un número: la conversación de esa invitada o la de la cuenta dueña del pedido.
          or (v_digitos is not null and exists (
                select 1 from public.pedidos pe
                 where pe.eliminado_en is null
                   and pe.numero in (v_exacto,
                                     'SK-' || lpad(v_digitos, greatest(5, length(v_digitos)), '0'),
                                     '#' || v_digitos)
                   and (pe.id = b.pedido_id or pe.cliente_id = b.cliente_id)))
    ),
    numeradas as (
      select e.*,
             row_number() over (
               order by case when v_filtro <> 'resueltas' then e.esperando_desde is null end,
                        case when v_filtro <> 'resueltas' then e.esperando_desde end,
                        case when v_filtro <> 'sin_contestar' then e.ultimo_mensaje_en end desc,
                        e.id) as n
        from elegidas e
    )
    select jsonb_build_object(
             'total', (select count(*)::int from numeradas),
             'filas', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', x.id,
                        'nombre', x.nombre,
                        'invitada', x.pedido_id is not null,
                        'pedido_numero', coalesce(x.numero_invitada, (
                          select pe.numero
                            from public.mensajes m join public.pedidos pe on pe.id = m.pedido_id
                           where m.conversacion_id = x.id and m.pedido_id is not null
                           order by m.id desc limit 1)),
                        'extracto', coalesce(left(u.texto, 80), ''),
                        'fotos', (select count(*)::int from public.mensajes_fotos f where f.mensaje_id = u.id),
                        'ultimo_autor', x.ultimo_autor,
                        'ultimo_mensaje_en', x.ultimo_mensaje_en,
                        'esperando_desde', x.esperando_desde,
                        'sin_leer', x.tienda_sin_leer_desde is not null,
                        'estado', x.estado)
                      order by x.n)
                 from numeradas x
                 left join lateral (select m.id, m.texto from public.mensajes m
                                     where m.conversacion_id = x.id order by m.id desc limit 1) u on true
                where x.n > v_desde and x.n <= v_desde + 25), '[]'::jsonb))
  );
end;
$$;
revoke all on function public.bandeja_mensajes_panel(text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.bandeja_mensajes_panel(text, text, integer) to authenticated;
comment on function public.bandeja_mensajes_panel(text, text, integer) is
  '0053: la bandeja de mensajes del panel: filtro, orden, búsqueda por nombre, correo o número y páginas de 25.';

create or replace function public.conversacion_panel(p_id uuid, p_desde_id bigint default null,
                                                     p_antes_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c   public.conversaciones%rowtype;
  v_ids bigint[];
  v_hay boolean := false;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select c.* into v_c from public.conversaciones c where c.id = p_id;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;

  -- Las páginas de mensajes_clienta: 50, ascendentes; gana p_desde_id.
  if p_desde_id is not null then
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = p_id and m.id > p_desde_id
             order by m.id limit 50) x;
  else
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = p_id and (p_antes_id is null or m.id < p_antes_id)
             order by m.id desc limit 50) x;
    v_hay := cardinality(v_ids) > 0
             and exists (select 1 from public.mensajes m where m.conversacion_id = p_id and m.id < v_ids[1]);
  end if;

  return jsonb_build_object(
    'conversacion', jsonb_build_object(
      'id', v_c.id,
      'estado', v_c.estado,
      'resuelta_en', v_c.resuelta_en,
      'resuelta_por_nombre', (select ua.nombre from public.usuarios_admin ua where ua.id = v_c.resuelta_por),
      'creada_en', v_c.creada_en,
      'ultimo_mensaje_en', v_c.ultimo_mensaje_en,
      'ultimo_autor', v_c.ultimo_autor,
      'esperando_desde', v_c.esperando_desde,
      'sin_leer', v_c.tienda_sin_leer_desde is not null,
      'tienda_leyo_hasta', v_c.tienda_leyo_hasta,
      'fotos_usadas', public._chat_fotos_vivas(v_c.id)),
    'clienta', case
      when v_c.cliente_id is not null then
        (select jsonb_build_object('nombre', nullif(btrim(cl.nombre), ''), 'email', cl.email,
                                   'telefono', cl.telefono, 'cliente_id', cl.id, 'invitada', false)
           from public.clientes cl where cl.id = v_c.cliente_id)
      else
        (select jsonb_build_object('nombre', nullif(btrim(pe.direccion_envio->>'nombre_destinatario'), ''),
                                   'email', pe.email, 'telefono', pe.telefono, 'cliente_id', null,
                                   'invitada', true)
           from public.pedidos pe where pe.id = v_c.pedido_id)
    end,
    'pedidos', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'estado', x.estado,
                                          'creado_en', x.creado_en)
                       order by x.creado_en desc, x.id desc)
        from (select pe.id, pe.numero, pe.estado, pe.creado_en
                from public.pedidos pe
               where (v_c.cliente_id is not null and pe.cliente_id = v_c.cliente_id and pe.eliminado_en is null)
                  or (v_c.pedido_id is not null and pe.id = v_c.pedido_id)
               order by pe.creado_en desc, pe.id desc
               limit 10) x), '[]'::jsonb),
    'mensajes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'autor', m.autor,
               'personal_nombre', ua.nombre,
               'texto', m.texto,
               'creado_en', m.creado_en,
               'pedido_id', m.pedido_id,
               'pedido_numero', pe.numero,
               'fotos', coalesce((select jsonb_agg(f.id order by f.subida_en, f.id)
                                    from public.mensajes_fotos f where f.mensaje_id = m.id), '[]'::jsonb))
             order by m.id)
        from public.mensajes m
        left join public.usuarios_admin ua on ua.id = m.personal_id
        left join public.pedidos pe on pe.id = m.pedido_id
       where m.conversacion_id = p_id and m.id = any(v_ids)), '[]'::jsonb),
    'hay_anteriores', v_hay);
end;
$$;
revoke all on function public.conversacion_panel(uuid, bigint, bigint) from public, anon, authenticated, service_role;
grant execute on function public.conversacion_panel(uuid, bigint, bigint) to authenticated;
comment on function public.conversacion_panel(uuid, bigint, bigint) is
  '0053: una conversación para el panel: la clienta, sus pedidos y una página de mensajes; no marca leído.';

create or replace function public.enviar_mensaje_panel(p_conversacion_id uuid, p_pedido_id uuid, p_texto text,
                                                       p_fotos uuid[], p_visto_hasta bigint)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype;
  v_r jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  select c.* into v_c from public.conversaciones c where c.id = p_conversacion_id;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  -- El pedido marcado: de esa cuenta y sin borrar, o el de la invitada.
  if p_pedido_id is not null and not exists (
       select 1 from public.pedidos pe
        where pe.id = p_pedido_id
          and ((v_c.cliente_id is not null and pe.cliente_id = v_c.cliente_id and pe.eliminado_en is null)
               or (v_c.pedido_id is not null and pe.id = v_c.pedido_id))) then
    raise exception 'CHAT_PEDIDO_AJENO';
  end if;
  v_r := public._chat_registrar_mensaje(
           p_conversacion_id, 'tienda',
           (select ua.id from public.usuarios_admin ua
             where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1),
           null, p_pedido_id, p_texto, p_fotos, p_visto_hasta);
  if not (v_r->>'ok')::boolean then
    raise exception '%', v_r->>'error';
  end if;
  return (v_r->>'mensaje_id')::bigint;
end;
$$;
revoke all on function public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint) to authenticated;
comment on function public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint) is
  '0053: la tienda contesta: revisa el pedido marcado y registra el mensaje con la persona que escribe.';

create or replace function public.abrir_conversacion_panel(p_cliente_id uuid, p_pedido_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  if p_pedido_id is not null then
    select pe.cliente_id into v_cliente from public.pedidos pe where pe.id = p_pedido_id and pe.eliminado_en is null;
    if not found then
      raise exception 'PEDIDO_INEXISTENTE';
    end if;
    if v_cliente is not null then
      -- De cuenta: la conversación de su cuenta.
      if p_cliente_id is not null and p_cliente_id <> v_cliente then
        raise exception 'CHAT_PEDIDO_AJENO';
      end if;
      return public._chat_crear_conversacion(v_cliente, null);
    end if;
    -- De invitada: la del pedido.
    if p_cliente_id is not null then
      raise exception 'CHAT_PEDIDO_AJENO';
    end if;
    return public._chat_crear_conversacion(null, p_pedido_id);
  end if;
  if p_cliente_id is null or not exists (select 1 from public.clientes cl where cl.id = p_cliente_id) then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  return public._chat_crear_conversacion(p_cliente_id, null);
end;
$$;
revoke all on function public.abrir_conversacion_panel(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.abrir_conversacion_panel(uuid, uuid) to authenticated;
comment on function public.abrir_conversacion_panel(uuid, uuid) is
  '0053: la conversación de una cuenta o de un pedido de invitada para «Escribirle a la clienta»; la crea si no existe.';

create or replace function public.marcar_leida_panel(p_conversacion_id uuid, p_hasta_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_antes bigint;
  v_leyo  bigint;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select c.tienda_leyo_hasta into v_antes from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    return;
  end if;
  v_leyo := greatest(v_antes, least(coalesce(p_hasta_id, 0),
                                    coalesce((select max(m.id) from public.mensajes m
                                               where m.conversacion_id = p_conversacion_id), 0)));
  update public.conversaciones c
     set tienda_leyo_hasta = v_leyo,
         tienda_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'clienta', v_leyo)
   where c.id = p_conversacion_id;
  -- El espejo de marcar_leida_clienta: lo primero de la clienta que quedó sin leer lleva su aviso (sección 9).
  if v_leyo > v_antes then
    perform public._encolar_aviso(coalesce(c.pedido_id, u.pedido_id), 'tienda_mensaje_nuevo', 'tienda',
                                  jsonb_build_object('conversacion_id', c.id, 'mensaje_id', u.id),
                                  'chat:tienda:' || u.id, now() + interval '7 days',
                                  greatest(now(), u.creado_en + interval '15 minutes'))
       from public.conversaciones c
       join lateral (select m.id, m.pedido_id, m.creado_en from public.mensajes m
                      where m.conversacion_id = c.id and m.autor = 'clienta' and m.id > v_leyo
                      order by m.id limit 1) u on true
      where c.id = p_conversacion_id;
  end if;
end;
$$;
revoke all on function public.marcar_leida_panel(uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.marcar_leida_panel(uuid, bigint) to authenticated;
comment on function public.marcar_leida_panel(uuid, bigint) is
  '0053: mueve el lado de la tienda de lo leído (6.2) y, si le queda algo sin leer, encola su aviso (9); con la tienda apagada también.';

create or replace function public.resolver_conversacion_panel(p_conversacion_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estado text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select c.estado into v_estado from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  if v_estado = 'resuelta' then
    return;
  end if;
  update public.conversaciones c
     set estado = 'resuelta',
         resuelta_en = now(),
         resuelta_por = (select ua.id from public.usuarios_admin ua
                          where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1),
         esperando_desde = null
   where c.id = p_conversacion_id;
end;
$$;
revoke all on function public.resolver_conversacion_panel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.resolver_conversacion_panel(uuid) to authenticated;
comment on function public.resolver_conversacion_panel(uuid) is
  '0053: marca una conversación como resuelta (6.2); un mensaje nuevo de la clienta la reabre.';

create or replace function public.autorizar_foto_panel(p_conversacion_id uuid, p_mime text, p_tamano integer)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ruta text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'image/webp')
     or p_tamano is null or p_tamano not between 1 and 5242880 then
    raise exception 'CHAT_FOTO_INVALIDA';
  end if;
  perform 1 from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  if public._chat_fotos_vivas(p_conversacion_id) >= 50 then
    raise exception 'CHAT_FOTOS_TOPE';
  end if;
  -- Sin cuota diaria: la de la sección 10 es de las clientas.
  v_ruta := p_conversacion_id || '/' || gen_random_uuid() || '.'
            || case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
  insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por, personal_id)
  values (p_conversacion_id, v_ruta, p_mime, 5242880, 'tienda',
          (select ua.id from public.usuarios_admin ua
            where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1));
  return v_ruta;
end;
$$;
revoke all on function public.autorizar_foto_panel(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.autorizar_foto_panel(uuid, text, integer) to authenticated;
comment on function public.autorizar_foto_panel(uuid, text, integer) is
  '0053: autoriza una foto de la tienda (tipo, tamaño y tope de 50) y regresa la ruta donde subirla.';

create or replace function public.registrar_foto_panel(p_conversacion_id uuid, p_ruta text, p_sha256 text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_foto public.mensajes_fotos%rowtype;
  v_obj  record;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'CHAT_FOTO_INVALIDA';
  end if;
  select f.* into v_foto
    from public.mensajes_fotos f
   where f.ruta = p_ruta
     and f.conversacion_id = p_conversacion_id
     and f.subida_por = 'tienda'
     and f.sha256 is null
     and f.mensaje_id is null
     and f.subida_en >= now() - interval '24 hours'
     for update;
  if not found then
    raise exception 'CHAT_FOTO_VENCIDA';
  end if;
  select o.metadata->>'mimetype' as mime, (o.metadata->>'size')::bigint as tamano
    into v_obj
    from storage.objects o
   where o.bucket_id = 'mensajes' and o.name = p_ruta;
  if not found or v_obj.mime is distinct from v_foto.mime
     or v_obj.tamano is null or v_obj.tamano not between 1 and 5242880 then
    raise exception 'CHAT_FOTO_INVALIDA';
  end if;
  update public.mensajes_fotos f set sha256 = p_sha256, tamano_bytes = v_obj.tamano where f.id = v_foto.id;
  return v_foto.id;
end;
$$;
revoke all on function public.registrar_foto_panel(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_foto_panel(uuid, text, text) to authenticated;
comment on function public.registrar_foto_panel(uuid, text, text) is
  '0053: confirma una foto autorizada de la tienda con su huella, si el archivo del depósito es correcto.';

create or replace function public.mensajes_de_pedido_panel(p_pedido_id uuid, p_limite integer default 5)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cliente  uuid;
  v_existe boolean;
  v_conv   uuid;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select true, pe.cliente_id into v_existe, v_cliente from public.pedidos pe where pe.id = p_pedido_id;
  if v_existe then
    if v_cliente is not null then
      select c.id into v_conv from public.conversaciones c where c.cliente_id = v_cliente;
    else
      select c.id into v_conv from public.conversaciones c where c.pedido_id = p_pedido_id;
    end if;
  end if;
  if v_conv is null then
    return jsonb_build_object('conversacion_id', null, 'mensajes', '[]'::jsonb);
  end if;
  -- De cuenta, solo los marcados con este pedido; de invitada, todos los de su conversación.
  return jsonb_build_object(
    'conversacion_id', v_conv,
    'mensajes', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'autor', x.autor, 'personal_nombre', x.personal_nombre,
                                          'texto', x.texto, 'creado_en', x.creado_en, 'fotos', x.fotos)
                       order by x.id desc)
        from (select m.id, m.autor, ua.nombre as personal_nombre, m.texto, m.creado_en,
                     (select count(*)::int from public.mensajes_fotos f where f.mensaje_id = m.id) as fotos
                from public.mensajes m
                left join public.usuarios_admin ua on ua.id = m.personal_id
               where m.conversacion_id = v_conv
                 and (v_cliente is null or m.pedido_id = p_pedido_id)
               order by m.id desc
               limit least(greatest(coalesce(p_limite, 5), 1), 20)) x), '[]'::jsonb));
end;
$$;
revoke all on function public.mensajes_de_pedido_panel(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.mensajes_de_pedido_panel(uuid, integer) to authenticated;
comment on function public.mensajes_de_pedido_panel(uuid, integer) is
  '0053: los últimos mensajes sobre un pedido para su ficha del panel: de cuenta, los marcados; de invitada, todos.';

-- ── §6 · fotos_mensajes_por_borrar
-- Los archivos del depósito mensajes sin fila en mensajes_fotos y con más de 24 h. Los borra el
-- cron diario de Vercel con la API de Storage (diseño 12): un objeto no se borra con SQL. Gemela de
-- subidas_huerfanas (0036:4448-4476): con más del tope no regresa ninguno y alerta (D28).
create or replace function public.fotos_mensajes_por_borrar(p_tope integer default 1000)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rutas text[];
begin
  perform public._solo_servidor();
  select coalesce(array_agg(o.name order by o.name), '{}')
    into v_rutas
    from storage.objects o
   where o.bucket_id = 'mensajes'
     and o.created_at < now() - interval '24 hours'
     and not exists (select 1 from public.mensajes_fotos f where f.ruta = o.name);
  if cardinality(v_rutas) > coalesce(p_tope, 1000) then
    return jsonb_build_object(
      'rutas', '[]'::jsonb,
      'alerta', format('Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.',
                       cardinality(v_rutas), coalesce(p_tope, 1000)));
  end if;
  return jsonb_build_object('rutas', to_jsonb(v_rutas), 'alerta', null);
end;
$$;
revoke all on function public.fotos_mensajes_por_borrar(integer) from public, anon, authenticated, service_role;
grant execute on function public.fotos_mensajes_por_borrar(integer) to service_role;
comment on function public.fotos_mensajes_por_borrar(integer) is
  '0053: las rutas del depósito mensajes sin fila en mensajes_fotos y con más de 24 h, para que el cron las borre con la API de Storage; con más del tope, ninguna y una alerta.';

-- ── §7 · _premisa_aviso y _render_aviso
-- Copiadas completas de la 0039 (0039_avisame.sql:227-288). 0053: la rama de los dos avisos del chat
-- (diseño 9; contrato 5.5) y con_cuenta en la rama de pedido.
create or replace function public._premisa_aviso(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- 0053: el mensaje y su conversación existen y el otro lado no lo ha leído (diseño 9).
  if p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') then
    return exists (
             select 1
               from public.mensajes m
               join public.conversaciones c on c.id = m.conversacion_id
              where m.id = nullif(p_aviso.datos->>'mensaje_id', '')::bigint
                and c.id = nullif(p_aviso.datos->>'conversacion_id', '')::uuid
                and m.id > case when p_aviso.tipo = 'tienda_mensaje_nuevo'
                                then c.tienda_leyo_hasta else c.clienta_leyo_hasta end)
       and public._premisa_aviso_pedido(p_aviso);  -- pedido y enlace propio (0047:753-758); sin pedido, true (0047:817)
  end if;
  if p_aviso.tipo = 'avisame_disponible' then
    return coalesce((select a.avisado_en is null and public._avisame_comprable(a)
                       from public.avisame a
                      where a.id = nullif(p_aviso.datos->>'avisame_id', '')::uuid), false);
  end if;
  return public._premisa_aviso_pedido(p_aviso);
end;
$$;
revoke all on function public._premisa_aviso(public.avisos) from public, anon, authenticated, service_role;

create or replace function public._render_aviso(p_aviso public.avisos)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_proveedor jsonb := coalesce(public._config('proveedor'), '{}'::jsonb);
  v_contacto  jsonb := coalesce(public._config('contacto'), '{}'::jsonb);
  v_render    jsonb;
  v_conv      public.conversaciones;  -- 0053
  v_pedido    public.pedidos;         -- 0053: el del aviso; vacío si no tiene
  v_para      text[];                 -- 0053
  v_nombre    text;                   -- 0053
begin
  -- 0053: los avisos del chat (diseño 9; contrato 5.5). Nunca llevan el texto ni las fotos.
  if p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') then
    select * into v_conv
      from public.conversaciones c
     where c.id = nullif(p_aviso.datos->>'conversacion_id', '')::uuid;
    if v_conv.id is null then
      return null;
    end if;
    if p_aviso.pedido_id is not null then
      select * into v_pedido from public.pedidos pe where pe.id = p_aviso.pedido_id;
    end if;
    if p_aviso.tipo = 'tienda_mensaje_nuevo' then
      -- La regla de _render_aviso_pedido (0049:1739-1747): «Correos de la tienda» y, si está vacío,
      -- las administradoras activas.
      select array_agg(e) into v_para
        from jsonb_array_elements_text(coalesce(public._config('avisos')->'correos_tienda', '[]'::jsonb)) e;
      if coalesce(cardinality(v_para), 0) = 0 then
        select array_agg(ua.email order by ua.email) into v_para
          from public.usuarios_admin ua
         where ua.activo and ua.rol = 'administradora' and ua.email is not null;
      end if;
    elsif v_conv.cliente_id is not null then
      select array_remove(array[cl.email], null) into v_para
        from public.clientes cl where cl.id = v_conv.cliente_id;
    else
      select array_remove(array[pe.email], null) into v_para
        from public.pedidos pe where pe.id = v_conv.pedido_id;
    end if;
    v_para := coalesce(v_para, '{}');
    if v_conv.cliente_id is not null then
      select nullif(btrim(cl.nombre), '') into v_nombre
        from public.clientes cl where cl.id = v_conv.cliente_id;
    else
      select nullif(btrim(pe.direccion_envio->>'nombre_destinatario'), '') into v_nombre
        from public.pedidos pe where pe.id = v_conv.pedido_id;
    end if;
    return jsonb_build_object(
             'v', 1,
             'tipo', p_aviso.tipo,
             'para', to_jsonb(v_para),
             'tienda', jsonb_build_object(
                'nombre', coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
                'horario', public._config('horario_atencion')->>'texto',
                -- Como «Avísame»: sin línea de WhatsApp en el pie (diseño 9).
                'whatsapp', null,
                'correo', coalesce(v_proveedor->>'correo', v_contacto->>'email')),
             'proveedor', v_proveedor,
             'datos', p_aviso.datos || jsonb_build_object(
                'nombre', v_nombre,
                'pedido_numero', v_pedido.numero,
                'ruta', case when p_aviso.tipo = 'tienda_mensaje_nuevo' then '/panel/mensajes/' || v_conv.id::text
                             when v_conv.cliente_id is not null then '/cuenta/mensajes' end,
                'tienda_primero', p_aviso.tipo = 'te_contestamos' and not exists (
                   select 1 from public.mensajes m
                    where m.conversacion_id = v_conv.id and m.autor = 'clienta'
                      and m.id < nullif(p_aviso.datos->>'mensaje_id', '')::bigint)),
             'pedido', case when v_pedido.id is not null
                            then jsonb_build_object('id', v_pedido.id, 'numero', v_pedido.numero) end,
             'con_cuenta', v_conv.cliente_id is not null,
             'terminos_vigentes', null, 'pago', null, 'datos_bancarios', null, 'preventa', null,
             'devolucion', null, 'saldo', null, 'tiempos_entrega', null,
             'renglones', '[]'::jsonb, 'compensaciones', '[]'::jsonb);
  end if;
  if p_aviso.tipo <> 'avisame_disponible' then
    -- 0053: con_cuenta (diseño 9): el botón del chat de un pedido de una cuenta va a Mi cuenta → Mensajes.
    return public._render_aviso_pedido(p_aviso)
        || jsonb_build_object('con_cuenta', exists (
             select 1 from public.pedidos pe
              where pe.id = p_aviso.pedido_id and pe.cliente_id is not null));
  end if;
  select jsonb_build_object(
           'v', 1,
           'tipo', p_aviso.tipo,
           'para', jsonb_build_array(a.email),
           'tienda', jsonb_build_object(
              'nombre', coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
              'horario', public._config('horario_atencion')->>'texto',
              -- Sin pedido no hay mensaje de WhatsApp prellenado que tenga sentido.
              'whatsapp', null,
              'correo', coalesce(v_proveedor->>'correo', v_contacto->>'email')),
           'proveedor', v_proveedor,
           'datos', p_aviso.datos || jsonb_build_object(
              'tipo_avisame', a.tipo,
              'producto', p.nombre,
              'slug', p.slug,
              'variante', nullif(btrim(concat_ws(' · ', v.talla, v.color)), ''),
              'baja_token', a.baja_token),
           'pedido', null, 'terminos_vigentes', null, 'renglones', '[]'::jsonb, 'pago', null,
           'datos_bancarios', null, 'preventa', null, 'compensaciones', '[]'::jsonb,
           'devolucion', null, 'saldo', null, 'tiempos_entrega', null)
    into v_render
    from public.avisame a
    left join public.variantes v on v.id = a.variante_id
    join public.productos p on p.id = coalesce(a.producto_id, v.producto_id)
   where a.id = nullif(p_aviso.datos->>'avisame_id', '')::uuid;
  return v_render;
end;
$$;
revoke all on function public._render_aviso(public.avisos) from public, anon, authenticated, service_role;

-- ── §8 · mantenimiento_diario
-- Copiada completa de la 0046 (0046_checkout_precios_saldo.sql:1026-1090). 0053: el bloque del chat
-- (diseño 12, literal) va AL PRINCIPIO, por el orden de los candados: _chat_registrar_mensaje bloquea
-- la conversación y luego consume rate_limits; si aquí se borrara antes rate_limits y después se
-- esperara una conversación, cada uno esperaría al otro. El jsonb suma sus seis contadores al final.
create or replace function public.mantenimiento_diario()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigos int; v_accesos int; v_avisos int; v_disparos int; v_clabes int; v_cron int;
  v_saldos int; v_avisame int; v_rate int;  -- 0046
  v_corte timestamptz := now() - interval '12 months';  -- 0053
  v_conv uuid[];
  v_chat_mensajes int; v_chat_fotos int; v_chat_pendientes int;
  v_chat_conversaciones int; v_chat_vacias int; v_chat_recalculadas int;
begin
  -- 0053 (diseño 12): cada mensaje se borra con sus fotos 12 meses después de mandado.
  -- 1) Fotos de los mensajes vencidos (primero, para contarlas) y los mensajes.
  delete from public.mensajes_fotos f
   using public.mensajes m
   where f.mensaje_id = m.id and m.creado_en < v_corte;
  get diagnostics v_chat_fotos = row_count;

  with borrados as (
    delete from public.mensajes m where m.creado_en < v_corte
    returning m.conversacion_id)
  select count(*), coalesce(array_agg(distinct b.conversacion_id), '{}')
    into v_chat_mensajes, v_conv
    from borrados b;

  -- 2) Candado en su propia sentencia: las que perdieron mensajes y las vacías viejas.
  perform 1 from public.conversaciones c
   where c.id = any (v_conv)
      or (c.ultimo_mensaje_en is null and c.creada_en < now() - interval '7 days')
   order by c.id
   for update;

  -- 3) Fotos autorizadas (confirmadas o no) y no mandadas en 24 h.
  delete from public.mensajes_fotos
   where mensaje_id is null and subida_en < now() - interval '24 hours';
  get diagnostics v_chat_pendientes = row_count;

  -- 4) Se quedaron sin mensajes. Una foto recién subida (< 24 h) la salva hoy.
  delete from public.conversaciones c
   where c.id = any (v_conv)
     and not exists (select 1 from public.mensajes m where m.conversacion_id = c.id)
     and not exists (select 1 from public.mensajes_fotos f where f.conversacion_id = c.id);
  get diagnostics v_chat_conversaciones = row_count;

  -- 5) Vacías de más de 7 días: las que dejó una foto sin mensaje o un «Escribirle a la clienta»
  --    que no se mandó (y las del paso 4 que salvó una foto en otra corrida).
  delete from public.conversaciones c
   where c.ultimo_mensaje_en is null and c.creada_en < now() - interval '7 days'
     and not exists (select 1 from public.mensajes m where m.conversacion_id = c.id)
     and not exists (select 1 from public.mensajes_fotos f where f.conversacion_id = c.id);
  get diagnostics v_chat_vacias = row_count;

  -- 6) Las que siguen: se recalculan las marcas que apuntaban a un mensaje borrado (6.2).
  update public.conversaciones c
     set (ultimo_mensaje_en, ultimo_autor) =
           (select m.creado_en, m.autor from public.mensajes m
             where m.conversacion_id = c.id order by m.id desc limit 1),
         esperando_desde = case when c.esperando_desde is not null then
           (select min(m.creado_en) from public.mensajes m
             where m.conversacion_id = c.id and m.autor = 'clienta'
               and m.creado_en >= c.esperando_desde) end,
         tienda_sin_leer_desde  = public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta),
         clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda',  c.clienta_leyo_hasta)
   where c.id = any (v_conv);
  get diagnostics v_chat_recalculadas = row_count;

  delete from public.codigos_acceso where creado_en < now() - interval '30 days';
  get diagnostics v_codigos = row_count;

  -- Los accesos con comprobantes que los citan se quedan (fk de comprobantes.acceso_id).
  delete from public.pedido_accesos a
   where a.expira_en < now() - interval '180 days'
     and not exists (select 1 from public.comprobantes c where c.acceso_id = a.id);
  get diagnostics v_accesos = row_count;

  delete from public.avisos av
   where (av.enviado_en < now() - interval '180 days' or av.descartado_en < now() - interval '180 days')
     and not exists (select 1 from public.pedido_accesos a where a.aviso_id = av.id);
  get diagnostics v_avisos = row_count;

  delete from public.avisos_disparos where creado_en < now() - interval '7 days';
  get diagnostics v_disparos = row_count;

  -- CLABE: 60 días después de transferir, salvo que se haya reabierto (ya no estaría en 'transferido').
  update public.compensacion_cuentas cc set clabe = null, purgada_en = now()
    from public.compensaciones c
   where c.id = cc.compensacion_id and cc.purgada_en is null
     and c.estado = 'transferido' and c.transferido_en < now() - interval '60 days';
  get diagnostics v_clabes = row_count;

  -- pg_cron no limpia su historial y la base Free es de 500 MB.
  delete from cron.job_run_details where end_time < now() - interval '14 days';
  get diagnostics v_cron = row_count;

  -- 0046 (FX-02): el saldo vencido deja de estar 'disponible'. Vence al final
  -- del día de expira_en en hora del Centro (D11); crear_pedido ya no lo toma.
  update public.saldos_a_favor set estado = 'expirado'
   where estado = 'disponible' and expira_en is not null
     and expira_en < (now() at time zone 'America/Mexico_City')::date;
  get diagnostics v_saldos = row_count;

  -- 0046 (E/P-12): «Avísame» avisado hace más de 90 días, o pendiente desde hace más de 12 meses.
  delete from public.avisame
   where avisado_en < now() - interval '90 days'
      or (avisado_en is null and creado_en < now() - interval '12 months');
  get diagnostics v_avisame = row_count;

  -- 0046 (E/P-12): ventanas de rate_limits de más de 1 día (la más larga en uso es de 1 día).
  delete from public.rate_limits where ventana_inicio < now() - interval '1 day';
  get diagnostics v_rate = row_count;

  -- shortcut: comprobantes y comprobantes de reembolso no se purgan; se agrega cuando el abogado
  -- y el contador fijen la conservación (§3.7, p. ej. 10 años por el art. 49 del Código de Comercio).
  return jsonb_build_object('codigos', v_codigos, 'accesos', v_accesos, 'avisos', v_avisos,
           'disparos', v_disparos, 'clabes', v_clabes, 'cron_detalles', v_cron,
           'saldos_expirados', v_saldos,                                      -- 0046
           'avisame_borrados', v_avisame, 'rate_limits_borrados', v_rate,     -- 0046
           'tamano_cron_detalles', pg_size_pretty(pg_total_relation_size('cron.job_run_details')),
           'chat_mensajes', v_chat_mensajes, 'chat_fotos', v_chat_fotos,                       -- 0053
           'chat_fotos_pendientes', v_chat_pendientes, 'chat_conversaciones', v_chat_conversaciones,
           'chat_vacias', v_chat_vacias, 'chat_recalculadas', v_chat_recalculadas);
end;
$$;
revoke all on function public.mantenimiento_diario() from public, anon, authenticated, service_role;

-- ── §9 · tareas_hoy
-- Copiada completa de la 0051 (0051_buscador_panel.sql:356-666). 0053: la cola mensajes_sin_contestar en el
-- orden 2 (D8; las de hoy del 2 al 23 pasan al 3 a 24, con su clave y sus roles), su rama en filas y los
-- permisos de G5 (los de hoy: authenticated y service_role).
create or replace function public.tareas_hoy()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rol     public.rol_admin;
  v_fin_hoy timestamptz := public._fin_de_dia(now());
  v_ini_hoy timestamptz := ((now() at time zone 'America/Mexico_City')::date)::timestamp
                           at time zone 'America/Mexico_City';
  v_hoy     date := (now() at time zone 'America/Mexico_City')::date;
  v_plazos  jsonb := coalesce(public._config('plazos'), '{}'::jsonb);
  v_gracia  int := coalesce((v_plazos ->> 'gracia_liquidar_dias')::int, 3);
  v_oferta  int := coalesce((v_plazos ->> 'retraso_oferta_dias_habiles')::int, 3);
  v_envio   int := coalesce((v_plazos ->> 'devolucion_envio_dias_habiles')::int, 10);
  v_colas   jsonb;
  v_avisame jsonb;
  v_resumen jsonb;
begin
  -- La misma puerta que el resto de las RPC del panel: es_admin() exige aal2 a las cuentas con
  -- 2FA enrolado (0034). Sin esta línea, quien tuviera la contraseña de una administradora abriría
  -- una sesión aal1 y leería por PostgREST los conteos, los números de pedido y los teléfonos.
  if not public.es_admin() then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- Ya dentro de la puerta, solo se lee QUÉ rol es para filtrar las colas.
  select ua.rol into v_rol
    from public.usuarios_admin ua
   where ua.auth_user_id = (select auth.uid()) and ua.activo;
  if v_rol is null then
    raise exception 'ROL_INSUFICIENTE';
  end if;

  with permisos (orden, clave, roles) as (
    values
      (1,  'comprobantes',          '{administradora,auxiliar}'::public.rol_admin[]),
      (2,  'mensajes_sin_contestar', '{administradora,auxiliar}'),  -- 0053 (D8): la segunda tarjeta de «Hoy»
      (3,  'pagos_tardios',         '{administradora,auxiliar}'),
      (4,  'cancelaciones_clienta', '{administradora,auxiliar}'),
      (5,  'contra_entrega',        '{administradora,auxiliar}'),
      (6,  'por_preparar',          '{administradora,auxiliar}'),
      (7,  'sin_guia',              '{administradora,auxiliar}'),
      (8,  'pagos_de_mas',          '{administradora}'),
      (9,  'reembolsos',            '{administradora}'),
      (10, 'reclamaciones',         '{administradora}'),
      (11, 'devoluciones',          '{administradora}'),
      (12, 'retrasos',              '{administradora}'),
      (13, 'esperando_eleccion',    '{administradora}'),
      (14, 'cierres_hoy',           '{administradora,auxiliar}'),
      (15, 'liquidaciones',         '{administradora,auxiliar}'),
      (16, 'preventas_atrasadas',   '{administradora,auxiliar}'),
      (17, 'avisos_sin_entregar',   '{administradora}'),
      (18, 'preventas_sin_pieza',   '{administradora,auxiliar}'),  -- 0049 (T12, 3; revisión)
      (19, 'esperando_hoy',         '{administradora,auxiliar}'),
      (20, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (21, 'sin_foto',              '{administradora}'),
      (22, 'sin_pais',              '{administradora}'),
      (23, 'preventas_sin_fecha',   '{administradora}'),
      (24, 'stock_bajo',            '{administradora,almacen}')
  ),
  filas as (
    -- Comprobantes por revisar: ámbar > 24 h, rojo > 48 h (3i, semaforoRonda).
    select 'comprobantes'::text as clave, r.pedido_id as id, r.numero as etiqueta,
           r.ronda_desde as desde, null::timestamptz as vence, r.telefono,
           case when r.ronda_desde < now() - interval '48 hours' then 'rojo'
                when r.ronda_desde < now() - interval '24 hours' then 'ambar' end as sem,
           extract(epoch from r.ronda_desde) as orden
      from public.v_revisiones_por_revisar r
    union all
    -- 0053: mensajes sin contestar (diseño 11): el mismo semáforo que los comprobantes; sin nombre ni teléfono.
    select 'mensajes_sin_contestar', c.id, null, c.esperando_desde, null, null,
           case when c.esperando_desde < now() - interval '48 hours' then 'rojo'
                when c.esperando_desde < now() - interval '24 hours' then 'ambar' end,
           extract(epoch from c.esperando_desde)
      from public.conversaciones c
     where c.esperando_desde is not null
    union all
    -- Pagos tardíos por decidir (mismo semáforo).
    select 'pagos_tardios', t.pedido_id, t.numero, t.ronda_desde, null, t.telefono,
           case when t.ronda_desde < now() - interval '48 hours' then 'rojo'
                when t.ronda_desde < now() - interval '24 hours' then 'ambar' end,
           extract(epoch from t.ronda_desde)
      from public.v_pagos_tardios t
    union all
    -- La clienta canceló en las últimas 24 h: no enviar (Anexo A).
    select 'cancelaciones_clienta', pe.id, pe.numero, pe.cancelado_en, null, pe.telefono, 'rojo',
           extract(epoch from pe.cancelado_en)
      from public.pedidos pe
     where pe.estado = 'cancelado' and pe.cancelado_origen = 'clienta'
       and pe.cancelado_en >= now() - interval '24 hours'
    union all
    -- Contra entregas cuyo apartado de 72 h termina hoy (rojo) o mañana (ámbar).
    select 'contra_entrega', e.pedido_id, e.numero, null, e.vence_en, e.telefono,
           case when e.vence_en <= v_fin_hoy then 'rojo' else 'ambar' end,
           extract(epoch from e.vence_en)
      from public.v_pagos_esperando e
     where e.tipo = 'contra_entrega'
       and e.vence_en <= public._fin_de_dia(now() + interval '1 day')
    union all
    -- Pagados sin preparar.
    select 'por_preparar', pe.id, pe.numero, pe.creado_en, null, null, null, extract(epoch from pe.creado_en)
      from public.pedidos pe
     where pe.estado = 'pagado'
    union all
    -- Preparados sin guía.
    select 'sin_guia', pe.id, pe.numero, pe.creado_en, null, null, null, extract(epoch from pe.creado_en)
      from public.pedidos pe
     where pe.estado = 'en_preparacion' and nullif(btrim(pe.guia_tracking), '') is null
    union all
    -- Por transferir (A.5, COH-14): ámbar a los 3 hábiles oficiales, rojo pasado transferir_antes_de.
    select case when c.causa = 'excedente' then 'pagos_de_mas' else 'reembolsos' end,
           c.pedido_id, pe.numero, greatest(c.elegido_en, c.disponible_desde), c.transferir_antes_de, null,
           case when c.transferir_antes_de < now() then 'rojo'
                when now() >= public._mas_dias_habiles(greatest(c.elegido_en, c.disponible_desde), 3, true)
                              - interval '23 hours 59 minutes 59 seconds' then 'ambar' end,
           extract(epoch from coalesce(c.transferir_antes_de, c.creado_en))
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.estado = 'por_transferir'
    union all
    -- Reclamaciones (A.2, LFPC 93): ámbar a los 10 días, rojo pasado responder_antes_de.
    select 'reclamaciones', d.pedido_id, pe.numero, d.solicitada_en,
           coalesce(d.responder_antes_de, d.solicitada_en + interval '15 days'), null,
           case when now() > coalesce(d.responder_antes_de, d.solicitada_en + interval '15 days') then 'rojo'
                when now() - d.solicitada_en >= interval '10 days' then 'ambar' end,
           extract(epoch from d.solicitada_en)
      from public.devoluciones d
      join public.pedidos pe on pe.id = d.pedido_id
     where d.tipo <> 'revocacion' and d.estado in ('solicitada', 'recibida')
    union all
    -- 0049 (T12, 7): la reclamación «repuesta» (reponer_pieza, 0048 §13) sin la guía de la pieza
    -- nueva: falta mandarla (la agrega reponer_pieza desde «Reembolsos»). Desde que se repuso.
    select 'reclamaciones', d.pedido_id, pe.numero, d.repuesta_en, null, null, null,
           extract(epoch from d.repuesta_en)
      from public.devoluciones d
      join public.pedidos pe on pe.id = d.pedido_id
     where d.estado = 'repuesta' and d.reposicion_guia is null
    union all
    -- Reclamaciones registradas como compensación sin devolución (defecto o paquetería).
    select 'reclamaciones', c.pedido_id, pe.numero, coalesce(c.reclamado_en, c.creado_en),
           coalesce(c.reclamado_en, c.creado_en) + interval '15 days', null,
           case when now() > coalesce(c.reclamado_en, c.creado_en) + interval '15 days' then 'rojo'
                when now() - coalesce(c.reclamado_en, c.creado_en) >= interval '10 days' then 'ambar' end,
           extract(epoch from coalesce(c.reclamado_en, c.creado_en))
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.causa in ('defecto', 'paqueteria') and c.estado in ('propuesta', 'esperando_eleccion')
       and c.devolucion_id is null
    union all
    -- Devoluciones por recibir (L1): ámbar si no hay guía de regreso pasados N hábiles (COH-09).
    select 'devoluciones', d.pedido_id, pe.numero, d.avisado_en, null, null,
           case when d.enviado_en is null and d.recibida_en is null
                 and now() >= public._mas_dias_habiles(d.avisado_en, v_envio + 1)
                              - interval '23 hours 59 minutes 59 seconds' then 'ambar' end,
           extract(epoch from d.avisado_en)
      from public.devoluciones d
      join public.pedidos pe on pe.id = d.pedido_id
     where d.tipo = 'revocacion' and d.estado = 'solicitada'
    union all
    -- Propuestas de retraso: salen solas a los N hábiles oficiales; ámbar el último día.
    select 'retrasos', c.pedido_id, pe.numero, coalesce(c.propuesta_en, c.creado_en),
           public._mas_dias_habiles(coalesce(c.propuesta_en, c.creado_en), v_oferta, true), null,
           case when public._mas_dias_habiles(coalesce(c.propuesta_en, c.creado_en), v_oferta, true)
                     < now() + interval '24 hours' then 'ambar' end,
           extract(epoch from coalesce(c.propuesta_en, c.creado_en))
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.estado = 'propuesta' and c.causa = 'retraso'
    union all
    -- Compensaciones esperando elección con más de 7 días.
    select 'esperando_eleccion', c.pedido_id, pe.numero, c.creado_en, null, null, 'ambar',
           extract(epoch from c.creado_en)
      from public.compensaciones c
      join public.pedidos pe on pe.id = c.pedido_id
     where c.estado = 'esperando_eleccion' and c.creado_en < now() - interval '7 days'
    union all
    -- Preventas que cierran hoy (fase 5).
    select 'cierres_hoy', p.id, p.nombre, null, p.preventa_cierre_en, null, 'ambar',
           extract(epoch from p.preventa_cierre_en)
      from public.productos p
     where p.es_preventa and p.estado = 'activo'
       and p.preventa_cierre_en > now() and p.preventa_cierre_en <= v_fin_hoy
    union all
    -- Liquidaciones que vencen hoy (ámbar) o en gracia (rojo).
    select 'liquidaciones', pe.id, pe.numero, null, pg.vence_en, pe.telefono,
           case when pg.vence_en < now() then 'rojo' else 'ambar' end,
           extract(epoch from pg.vence_en)
      from public.pagos pg
      join public.pedidos pe on pe.id = pg.pedido_id
     where pg.concepto = 'saldo' and pg.estado = 'pendiente' and pg.cerrado_en is null
       and pe.estado = 'preventa_anticipo'
       and pg.vence_en <= v_fin_hoy
       and now() <= pg.vence_en + make_interval(days => v_gracia)
    union all
    -- Clientas que esperan piezas de una preventa cuya fecha estimada ya pasó (una fila por pedido).
    select 'preventas_atrasadas', pe.id, pe.numero,
           (min(p.fecha_estimada_llegada)::timestamp at time zone 'America/Mexico_City'), null, null, 'ambar',
           extract(epoch from min(p.fecha_estimada_llegada)::timestamp)
      from public.pedidos pe
      join public.pedido_items pi on pi.pedido_id = pe.id
      join public.variantes v on v.id = pi.variante_id
      join public.productos p on p.id = v.producto_id
     where pe.estado not in ('cancelado', 'entregado')
       and pi.es_preventa and pi.cancelado_en is null and pi.llegada_registrada_en is null
       and p.fecha_estimada_llegada < v_hoy
     group by pe.id, pe.numero
    union all
    -- Preventas con un aviso de liquidación sin entregar (3d deja la incidencia; A.3).
    -- 0049 (revisión 2 de B7-ter T1, D-c): y el recordatorio de un pago por transferencia que no salió, al
    -- que liberar_reservas_vencidas (0048) le recorrió el plazo: la misma regla que el de las preventas.
    select 'avisos_sin_entregar', i.pedido_id, pe.numero, i.creado_en, null, null, 'rojo',
           extract(epoch from i.creado_en)
      from public.procesos_incidencias i
      join public.pedidos pe on pe.id = i.pedido_id
     where (i.error like 'AVISO_NO_ENTREGADO:%' or i.error like 'RECORDATORIO_NO_ENTREGADO:%')
       and i.creado_en >= now() - interval '14 days'
    union all
    -- 0049 (T12, 3; revisión): una preventa pagada completa se quedó sin su pieza al vencer
    -- (_vencer_preventa deja PREVENTA_PAGADA_SIN_PIEZA; datos legados) y el pedido quedó listo para
    -- preparar: hay que conseguir la pieza antes de mandarlo. Una fila por pedido mientras no sale.
    select 'preventas_sin_pieza', pe.id, pe.numero, min(i.creado_en), null, null, 'rojo',
           extract(epoch from min(i.creado_en))
      from public.procesos_incidencias i
      join public.pedidos pe on pe.id = i.pedido_id
     where i.error like 'PREVENTA_PAGADA_SIN_PIEZA:%' and pe.estado in ('pagado', 'en_preparacion')
     group by pe.id, pe.numero
    union all
    -- Esperando pago (transferencia) que vence hoy: rojo si quedan menos de 2 h.
    select 'esperando_hoy', e.pedido_id, e.numero, null, e.vence_en, e.telefono,
           case when e.vence_en < now() + interval '2 hours' then 'rojo' else 'ambar' end,
           extract(epoch from e.vence_en)
      from public.v_pagos_esperando e
     where e.tipo = 'transferencia_manual' and e.concepto in ('completo', 'anticipo')
       and e.vence_en <= v_fin_hoy
    union all
    -- Enviados hace más de 20 días hábiles sin entregar: la regla de §4, la misma que lee Envíos (§5).
    select 'enviados_sin_entregar', s.pedido_id, s.numero, s.enviado_en, null, s.telefono, 'ambar',
           extract(epoch from s.enviado_en)
      from public._enviados_sin_entregar() s
    union all
    -- Catálogo: activos sin foto, sin país de origen (A.6), preventas sin fecha y stock bajo.
    select 'sin_foto', p.id, p.nombre, p.creado_en, null, null, null, extract(epoch from p.creado_en)
      from public.productos p
     where p.estado = 'activo' and cardinality(p.imagenes) = 0
    union all
    select 'sin_pais', p.id, p.nombre, p.creado_en, null, null, null, extract(epoch from p.creado_en)
      from public.productos p
     where p.estado = 'activo' and nullif(btrim(p.pais_origen), '') is null
    union all
    select 'preventas_sin_fecha', p.id, p.nombre, p.creado_en, null, null, null, extract(epoch from p.creado_en)
      from public.productos p
     where p.es_preventa and p.estado <> 'inactivo' and p.fecha_estimada_llegada is null
    union all
    -- 3 = UMBRAL_STOCK_BAJO (src/lib/constantes.ts).
    select 'stock_bajo', p.id, p.nombre, null, null, null, null, i.stock_actual::numeric
      from public.inventario i
      join public.variantes v on v.id = i.variante_id and v.activo
      join public.productos p on p.id = v.producto_id and p.estado = 'activo' and not p.es_preventa
     where i.stock_actual <= 3
  ),
  agregadas as (
    select f.clave,
           count(*)::int as total,
           (count(*) filter (where f.sem = 'rojo'))::int as rojos,
           (count(*) filter (where f.sem = 'ambar'))::int as ambar,
           (array_agg(jsonb_build_object('id', f.id, 'etiqueta', f.etiqueta, 'desde', f.desde,
                                         'vence', f.vence, 'telefono', f.telefono)
                      order by f.orden nulls last))[1] as caso
      from filas f
     group by f.clave
  )
  select coalesce(jsonb_agg(jsonb_build_object('clave', p.clave, 'total', coalesce(a.total, 0),
                                                'rojos', coalesce(a.rojos, 0), 'ambar', coalesce(a.ambar, 0),
                                                'caso', a.caso)
                            order by p.orden), '[]'::jsonb)
    into v_colas
    from permisos p
    left join agregadas a on a.clave = p.clave
   where v_rol = any (p.roles);

  -- «Avísame» (fase 4: public.avisame; el PR #68 y su espera_restock no se fusionan): cuenta a
  -- quien sigue sin aviso y espera algo que YA es comprable (_avisame_comprable: stock disponible
  -- en reposición; cierre y cupo en las preventas, que la fase 4 lee de la fase 5). Solo si la tabla
  -- existe, y por EXECUTE para que esta migración se aplique también en una base sin la fase 4.
  -- Va al final, con Catálogo (inventario).
  if v_rol in ('administradora', 'almacen') and to_regclass('public.avisame') is not null then
    execute $q$
      select jsonb_build_object('clave', 'avisame', 'total', count(*)::int, 'rojos', 0, 'ambar', 0,
               'caso', (array_agg(jsonb_build_object('id', p.id, 'etiqueta', p.nombre, 'desde', a.creado_en,
                                                     'vence', null, 'telefono', null)
                                  order by a.creado_en))[1])
        from public.avisame a
        left join public.variantes v on v.id = a.variante_id
        join public.productos p on p.id = coalesce(v.producto_id, a.producto_id)
       where a.avisado_en is null and public._avisame_comprable(a)
    $q$ into v_avisame;
    v_colas := v_colas || jsonb_build_array(v_avisame);
  end if;

  -- Resumen del estado vacío (spec §1): pedidos nuevos, comprobantes aprobados y envíos de hoy.
  if v_rol in ('administradora', 'auxiliar') then
    v_resumen := jsonb_build_object(
      'pedidos_nuevos', (select count(*) from public.pedidos where creado_en >= v_ini_hoy),
      'comprobantes_aprobados', (select count(*) from public.comprobantes
                                  where estado_revision = 'aceptado' and revisado_en >= v_ini_hoy),
      'envios', (select count(*) from public.auditoria_pedidos a
                  where a.tabla = 'pedidos' and a.creado_en >= v_ini_hoy
                    and a.datos_despues ->> 'estado' = 'enviado'
                    and a.datos_antes ->> 'estado' is distinct from 'enviado'));
  end if;

  return jsonb_build_object('colas', v_colas, 'resumen', v_resumen);
end;
$$;
comment on function public.tareas_hoy() is
  'Panel «Hoy» (fase 6): conteo, semáforo y caso más viejo de cada cola del día, filtrados por rol. Una sola consulta.';
revoke all on function public.tareas_hoy() from public, anon, authenticated, service_role;
grant execute on function public.tareas_hoy() to authenticated, service_role;

-- ── Cierre
notify pgrst, 'reload schema';

commit;
