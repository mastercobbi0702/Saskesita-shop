-- ============================================================================
-- Saskesita · 0031 · Lista de espera de reabastecimiento ("avísame cuando vuelva")
--
-- PROBLEMA QUE RESUELVE: los productos de CONTADO sin stock se OCULTAN del
-- catálogo (regla de negocio deliberada, ver `listarProductos`). En una tienda
-- de coleccionables donde agotarse es lo normal, eso vuelve la demanda
-- INVISIBLE: no hay forma de saber qué querían los clientes ni qué conviene
-- reabastecer. Esta tabla captura ese interés.
--
-- Mismo patrón que el boletín (0024): tabla con RLS cerrada, gestión del admin
-- vía `es_admin()`, y alta pública por función SECURITY DEFINER para no abrir
-- INSERT directo a `anon`. Aditivo: no toca ninguna tabla existente.
-- ============================================================================

create table if not exists espera_restock (
  id           uuid primary key default gen_random_uuid(),
  variante_id  uuid not null references variantes (id) on delete cascade,
  email        text not null,
  -- Se marca al avisar, para no notificar dos veces a la misma persona.
  avisado_en   timestamptz,
  creado_en    timestamptz not null default now(),
  -- Una persona espera una variante una sola vez.
  unique (variante_id, email)
);

comment on table espera_restock is
  'Interés registrado en productos agotados ("avísame cuando vuelva"). Mide la demanda que el catálogo oculta al agotarse.';

-- Consultas del panel: por variante y por pendientes de avisar.
create index if not exists idx_espera_restock_variante
  on espera_restock (variante_id);
create index if not exists idx_espera_restock_pendientes
  on espera_restock (avisado_en) where avisado_en is null;

alter table espera_restock enable row level security;

-- Solo el personal administrativo lee/gestiona; el alta pública va por función.
drop policy if exists espera_restock_admin_all on espera_restock;
create policy espera_restock_admin_all on espera_restock
  for all to authenticated
  using (public.es_admin())
  with check (public.es_admin());

-- ── Alta pública ────────────────────────────────────────────────────────────
-- Valida y normaliza el correo, y exige que la variante EXISTA y esté activa.
-- Idempotente (si ya estaba, no duplica). ANTI-ENUMERACIÓN: devuelve 'ok'
-- tanto si es alta nueva como si ya existía, para no revelar si un correo ya
-- está registrado. Devuelve 'invalido' solo por correo mal formado y
-- 'no_disponible' si la variante no existe.
create or replace function public.suscribir_espera_restock(
  p_variante_id uuid,
  p_email       text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ok    boolean;
begin
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalido';
  end if;

  select true into v_ok
  from variantes v
  join productos p on p.id = v.producto_id
  where v.id = p_variante_id
    and v.activo is not false
    and p.estado = 'activo'
  limit 1;

  if v_ok is not true then
    return 'no_disponible';
  end if;

  insert into espera_restock (variante_id, email)
  values (p_variante_id, v_email)
  on conflict (variante_id, email) do nothing;

  return 'ok';
end;
$$;

revoke all on function public.suscribir_espera_restock(uuid, text) from public;
grant execute on function public.suscribir_espera_restock(uuid, text)
  to anon, authenticated;

-- ── Demanda agregada para el panel ──────────────────────────────────────────
-- Cuántas personas esperan cada producto agotado, para decidir reabastecimiento.
-- Solo para el personal: valida `es_admin()` dentro.
create or replace function public.demanda_en_espera()
returns table (
  variante_id     uuid,
  producto_id     uuid,
  producto        text,
  variante_desc   text,
  disponible      integer,
  en_espera       bigint,
  sin_avisar      bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  return query
  select
    e.variante_id,
    p.id,
    p.nombre,
    nullif(btrim(concat_ws(' · ', v.talla, v.color)), ''),
    coalesce(i.stock_actual, 0) - coalesce(i.stock_reservado, 0),
    count(*),
    count(*) filter (where e.avisado_en is null)
  from espera_restock e
  join variantes v  on v.id = e.variante_id
  join productos p  on p.id = v.producto_id
  left join inventario i on i.variante_id = e.variante_id
  group by e.variante_id, p.id, p.nombre, v.talla, v.color,
           i.stock_actual, i.stock_reservado
  order by count(*) filter (where e.avisado_en is null) desc, count(*) desc;
end;
$$;

revoke all on function public.demanda_en_espera() from public;
grant execute on function public.demanda_en_espera() to authenticated;
