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
  end if;

  return jsonb_build_object('ok', true, 'mensaje_id', v_id);
end;
$$;
revoke all on function public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
comment on function public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint) is
  '0053: registra un mensaje de la clienta o de la tienda: texto, fotos, límite, marcas de la ronda y aviso al otro lado.';

-- ── Cierre
notify pgrst, 'reload schema';

commit;
