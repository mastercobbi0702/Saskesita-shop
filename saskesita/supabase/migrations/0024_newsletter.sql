-- ============================================================================
-- Saskesita · 0024 · Newsletter (captación de correos)
-- CLI-C1: tabla `suscriptores` del boletín de la tienda.
-- CLI-C2: función SECURITY DEFINER `suscribir_boletin(email)` para el alta
--         pública (anon) sin abrir INSERT directo sobre la tabla.
-- Aditivo y compatible hacia atrás.
-- ============================================================================

create table if not exists suscriptores (
  id        uuid primary key default gen_random_uuid(),
  email     text not null unique,
  activo    boolean not null default true,
  creado_en timestamptz not null default now()
);

comment on table suscriptores is
  'Correos suscritos al boletín de la tienda (captados desde el pie del sitio).';

alter table suscriptores enable row level security;

-- El admin gestiona (lee/borra) vía es_admin(); el alta pública va por la función.
drop policy if exists suscriptores_admin_all on suscriptores;
create policy suscriptores_admin_all on suscriptores
  for all to authenticated
  using (public.es_admin())
  with check (public.es_admin());

-- Alta pública del boletín: valida el correo, lo normaliza e inserta de forma
-- idempotente (reactiva si ya existía). SECURITY DEFINER para no exponer INSERT
-- directo a `anon`. Devuelve 'ok' o 'invalido'.
create or replace function public.suscribir_boletin(p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalido';
  end if;
  insert into suscriptores (email) values (v_email)
  on conflict (email) do update set activo = true;
  return 'ok';
end;
$$;

revoke all on function public.suscribir_boletin(text) from public;
grant execute on function public.suscribir_boletin(text) to anon, authenticated;
