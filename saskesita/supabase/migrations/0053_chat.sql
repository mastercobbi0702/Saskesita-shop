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

-- ── Cierre
notify pgrst, 'reload schema';

commit;
