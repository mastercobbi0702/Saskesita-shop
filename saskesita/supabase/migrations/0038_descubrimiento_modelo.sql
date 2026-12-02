-- ============================================================================
-- Saskesita · 0038 · M1 · Modelo de descubrimiento (Sección 6, fase 7a)
-- ----------------------------------------------------------------------------
-- NÚMERO PROVISIONAL (maestro §9): se confirma contra origin/main al empezar
-- y antes del PR.
--
-- - public.normalizar_busqueda(text): minúsculas sin acentos, «1/7» → «1x7»,
--   «25cm» → «25 cm»; lo que no sea [a-z0-9] se vuelve un espacio.
-- - public.fabricantes y public.franquicias («Series» en la interfaz), con
--   otros nombres (alias), RLS en la misma transacción y lectura pública
--   (de las series, solo las activas).
-- - public.productos: fabricante_id, franquicia_id, escala, altura_cm,
--   material, pais_origen (si la expand 0036 de la fase 3 no la creó ya),
--   destacado_portada y la columna generada `busqueda`.
-- - Datos: fabricantes desde `marca`; escala, material y altura desde
--   `atributos`. NO modifica `marca` ni `atributos`.
--
-- Se aplica a mano en el SQL Editor, en una sola transacción. Si ya existen
-- fabricantes o franquicias, se detiene sin cambiar nada.
-- Guía: docs/runbooks/m1-descubrimiento-modelo.md
-- Reversa: docs/runbooks/m1-descubrimiento-modelo.reversa.sql
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regclass('public.fabricantes') is not null or to_regclass('public.franquicias') is not null then
    raise exception 'fabricantes/franquicias ya existen: revisar antes de aplicar';
  end if;
end $$;

create extension if not exists unaccent with schema extensions;

-- IMMUTABLE a propósito (unaccent es STABLE). La función y el diccionario van
-- calificados, así no dependen del search_path ni del restore de pg_dump.
-- Si esta función cambia: update public.productos set nombre = nombre; y
-- REINDEX de los índices que la usan.
create or replace function public.normalizar_busqueda(p_texto text) returns text
  language sql immutable strict parallel safe set search_path = ''
begin atomic
  select btrim(regexp_replace(regexp_replace(regexp_replace(
    lower(extensions.unaccent('extensions.unaccent'::regdictionary, left(p_texto, 500))),
    '([0-9]+)\s*[/:]\s*([0-9]+)', '\1x\2', 'g'),        -- 1/7 → 1x7 (escala como una sola palabra)
    '([0-9])(cm|mm|pzs?|pzas|ml|kg)\M', '\1 \2', 'g'),   -- 25cm → 25 cm (solo unidades conocidas)
    '[^a-z0-9]+', ' ', 'g'));
end;
-- Pura y sin acceso a tablas: no es SECURITY DEFINER. La ejecutan la columna
-- generada, los índices y buscar_catalogo (SECURITY INVOKER, fase 7b).
revoke all on function public.normalizar_busqueda(text) from public;
grant execute on function public.normalizar_busqueda(text) to anon, authenticated, service_role;

create table public.fabricantes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  alias text[] not null default '{}' check (cardinality(alias) <= 10),
  creado_en timestamptz not null default now());
create table public.franquicias (               -- en la interfaz: «Serie»
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  alias text[] not null default '{}' check (cardinality(alias) <= 10),
  activo boolean not null default true,
  en_portada boolean not null default false,
  orden int not null default 0,
  imagen text check (imagen is null or imagen ~ '^https://'),
  creado_en timestamptz not null default now());

-- RLS en la MISMA transacción. Por omisión anon recibe arwdDxtm en las tablas
-- nuevas de public (pg_default_acl, verificado en local).
alter table public.fabricantes enable row level security;
alter table public.franquicias enable row level security;
revoke insert, update, delete, truncate on public.fabricantes, public.franquicias from anon;
create policy fabricantes_select_publico on public.fabricantes for select to anon, authenticated using (true);
create policy fabricantes_admin_all on public.fabricantes for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy franquicias_select_publico on public.franquicias for select to anon, authenticated using (activo);
create policy franquicias_admin_all on public.franquicias for all to authenticated using (public.es_admin()) with check (public.es_admin());
-- Únicos por nombre normalizado, parciales: un nombre no latino normaliza a ''
-- y no debe chocar con otro igual.
create unique index fabricantes_nombre_norm_uq on public.fabricantes (public.normalizar_busqueda(nombre)) where public.normalizar_busqueda(nombre) <> '';
create unique index franquicias_nombre_norm_uq on public.franquicias (public.normalizar_busqueda(nombre)) where public.normalizar_busqueda(nombre) <> '';

alter table public.productos
  add column fabricante_id uuid references public.fabricantes(id) on delete set null,
  add column franquicia_id uuid references public.franquicias(id) on delete set null,
  add column escala text check (escala is null or length(btrim(escala)) between 1 and 20),
  add column altura_cm numeric(5,1) check (altura_cm is null or (altura_cm > 0 and altura_cm < 1000)),
  add column material text check (material is null or length(btrim(material)) between 1 and 80),
  add column if not exists pais_origen text check (pais_origen is null or length(btrim(pais_origen)) between 2 and 60),  -- sin default (A.6); ya la crea 0036 (fase 3)
  add column destacado_portada boolean not null default false;
create index idx_productos_fabricante on public.productos (fabricante_id) where fabricante_id is not null;
create index idx_productos_franquicia on public.productos (franquicia_id) where franquicia_id is not null;
create unique index productos_un_destacado on public.productos ((true)) where destacado_portada;

-- Datos. Es idempotente y NO modifica marca ni atributos.
-- <datos>
insert into public.fabricantes (nombre, slug)
select distinct on (n) m, regexp_replace(left(replace(n, ' ', '-'), 80), '-+$', '')
from (select left(btrim(marca), 80) m, public.normalizar_busqueda(left(btrim(marca), 80)) n, creado_en
      from public.productos where nullif(btrim(marca), '') is not null) x
where n <> '' order by n, creado_en
on conflict do nothing;
-- «<> ''»: una marca no latina normaliza a '' y no debe unirse a cualquier
-- fabricante que también normalice a '' (los índices únicos son parciales por eso).
update public.productos p set fabricante_id = f.id from public.fabricantes f
 where p.fabricante_id is null and nullif(btrim(p.marca), '') is not null
   and public.normalizar_busqueda(left(btrim(p.marca), 80)) <> ''
   and public.normalizar_busqueda(left(btrim(p.marca), 80)) = public.normalizar_busqueda(f.nombre);
update public.productos p set
  escala    = coalesce(p.escala, (select left(btrim(a->>'valor'), 20) from jsonb_array_elements(p.atributos) a
                where public.normalizar_busqueda(a->>'etiqueta') = 'escala' and btrim(a->>'valor') <> '' limit 1)),
  material  = coalesce(p.material, (select left(btrim(a->>'valor'), 80) from jsonb_array_elements(p.atributos) a
                where public.normalizar_busqueda(a->>'etiqueta') in ('material','materiales') and btrim(a->>'valor') <> '' limit 1)),
  -- nullif(…, 0): «0 cm» violaría el CHECK altura_cm > 0 y abortaría toda la migración.
  altura_cm = coalesce(p.altura_cm, (select nullif(replace((regexp_match(a->>'valor', '^\s*([0-9]{1,3}([.,][0-9])?)\s*cm\s*$', 'i'))[1], ',', '.')::numeric, 0)
                from jsonb_array_elements(p.atributos) a
                where public.normalizar_busqueda(a->>'etiqueta') in ('altura','alto','medida','tamano')
                  -- Solo etiquetas cuyo valor es «NN cm»: «Medida: grande» no tapa a «Altura: 25 cm».
                  and regexp_match(a->>'valor', '^\s*([0-9]{1,3}([.,][0-9])?)\s*cm\s*$', 'i') is not null limit 1))
 where jsonb_array_length(p.atributos) > 0;
-- </datos>

-- Documento de búsqueda. Se agrega al final para reescribir la tabla una sola vez.
alter table public.productos add column busqueda text generated always as (
  public.normalizar_busqueda(coalesce(nombre, '') || ' ' || coalesce(escala, '') || ' ' ||
    case when fabricante_id is null then coalesce(marca, '') else '' end)) stored;
commit;
