-- ============================================================================
-- Saskesita · 0051 · Buscador del panel y ficha de clienta
-- (diseño docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md, Parte 1)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (inventario R15, FX-04/0, /1 y /3: hoy la dueña pasa páginas de
-- /panel/pedidos hasta dar con el pedido de quien le escribe por WhatsApp, y no hay
-- forma de ver todo lo que ha comprado una clienta):
-- - §1 · buscar_pedidos_panel(p_q, p_limite): pedidos por número (las mismas formas
--   que _pedido_por_numero: «SK-00042», «sk42», «#42», «42»), por teléfono (7 o más
--   dígitos con espacios, guiones, paréntesis, punto o +52; compara los últimos 10) o
--   por texto (cada palabra, sin acentos ni mayúsculas, como prefijo de una palabra del
--   número, el correo o el nombre de quien recibe; si eso no da nada, una segunda pasada
--   tolerante con word_similarity >= 0.6 para palabras de 4 letras o más, como
--   buscar_catalogo). Sin los eliminados; los más recientes primero; tope 30 (1 a 100).
-- - §2 · buscar_clientas_panel(p_q, p_limite): clientas por teléfono o por texto (nombre
--   y correo), con su número de pedidos (los de su cuenta, sin los eliminados).
-- - §3 · pedidos_de_clienta_panel(p_cliente_id): los pedidos de su cuenta y los de
--   invitada (sin cuenta) con su mismo correo (sin importar mayúsculas) o los mismos
--   últimos 10 dígitos de teléfono, marcados como_invitada. No se juntan en la base.
-- Las tres son SECURITY INVOKER (la RLS de la 0045 decide qué filas lee cada quien) y
-- además piden el rol: la RLS sola dejaría a la clienta ver sus propios pedidos y su
-- fila de clientes, y a la auxiliar su propia fila de clientes. Pedidos: administradora
-- y auxiliar (es_personal); clientas y ficha: solo la administradora (es_administradora).
-- Normalizan en línea (lower + unaccent + todo lo que no es letra o dígito a espacio),
-- sin llamar a normalizar_busqueda por fila: con su `set search_path` no se puede poner
-- en línea y cuesta ~0.2 ms por llamada (5,000 pedidos → 1 s). Es la misma
-- normalización menos las dos reglas del catálogo (1/7 → 1x7 y 25cm → 25 cm).
-- Cuerpo entre $$ (no `begin atomic`): la huella por función del runbook compara
-- md5(prosrc), que con `begin atomic` queda vacío.
-- Sin índices nuevos: con la RLS, LIKE, strpos y word_similarity no son «leakproof» y
-- Postgres no puede usar un índice de expresión para ellos (la prueba de costo,
-- tests/integracion/buscador-panel-costo.test.ts, pide 150 ms o menos con 5,000
-- pedidos y 2,000 clientas). Nuevas: las tres. No redefine ninguna. No toca tablas,
-- índices ni políticas. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0051.sql
-- Guía: docs/runbooks/antes-de-encender.md §0051
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0050.
  if to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is null then
    raise exception 'Falta la 0050 (pendientes_aviso_privacidad): aplícala antes';
  end if;
  -- Lo que las tres funciones usan sin redefinir.
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public.es_administradora()') is null
     or to_regprocedure('public.word_similarity(text,text)') is null
     or to_regprocedure('extensions.unaccent(regdictionary,text)') is null
     or not exists (select 1 from pg_ts_dict d
                     where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace)
     or not exists (select 1 from pg_attribute a
                     where a.attrelid = 'public.pedidos'::regclass and a.attname = 'eliminado_en'
                       and not a.attisdropped) then
    raise exception 'GUARDA_0051: falta es_personal (0036), es_administradora (0034), pg_trgm, unaccent o pedidos.eliminado_en (0017)';
  end if;
end $$;

-- ── §1 · Buscar pedidos (administradora y auxiliar) ─────────────────────────
create or replace function public.buscar_pedidos_panel(p_q text, p_limite integer default 30)
returns table (
  id uuid,
  numero text,
  nombre_destinatario text,
  email text,
  telefono text,
  estado public.estado_pedido,
  metodo_pago public.metodo_pago,
  total numeric,
  creado_en timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with entrada as (
    select btrim(left(coalesce(p_q, ''), 200)) as crudo
     where (select public.es_personal('{administradora,auxiliar}'::public.rol_admin[]))
  ),
  q as (
    select upper(e.crudo) as exacto,
           upper(e.crudo) ~ '^(SK-?|#)?[0-9]+$' as es_numero,
           nullif(ltrim(regexp_replace(e.crudo, '[^0-9]', '', 'g'), '0'), '') as digitos,
           case when e.crudo ~ '^[0-9[:space:]().+-]+$'
                 and length(regexp_replace(e.crudo, '[^0-9]', '', 'g')) >= 7
                then right(regexp_replace(e.crudo, '[^0-9]', '', 'g'), 10) end as tel,
           btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, e.crudo)),
                                '[^a-z0-9]+', ' ', 'g')) as norm
      from entrada e
  ),
  palabras as (
    select array_agg(x.t order by x.o) as toks
      from (select u.t, min(u.o) as o
              from q, unnest(string_to_array(q.norm, ' ')) with ordinality as u(t, o)
             where u.t <> ''
             group by u.t
             order by min(u.o)
             limit 6) x
  ),
  docs as materialized (
    select p.id,
           ' ' || btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                    concat_ws(' ', p.numero, p.email, p.direccion_envio ->> 'nombre_destinatario'))),
                    '[^a-z0-9]+', ' ', 'g')) as d
      from public.pedidos p, q
     where not q.es_numero and q.tel is null and length(replace(q.norm, ' ', '')) >= 2
       and p.eliminado_en is null
  ),
  estricta as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from unnest(w.toks) as k(t) where strpos(d.d, ' ' || k.t) = 0)
  ),
  tolerante as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from estricta)
       and not exists (
         select 1 from unnest(w.toks) as k(t)
          where strpos(d.d, ' ' || k.t) = 0
            and not (length(k.t) >= 4 and k.t !~ '[0-9]' and public.word_similarity(k.t, d.d) >= 0.6))
  ),
  cand as (
    select p.id
      from public.pedidos p, q
     where q.es_numero and q.digitos is not null and p.eliminado_en is null
       and p.numero in (q.exacto, 'SK-' || lpad(q.digitos, greatest(5, length(q.digitos)), '0'), '#' || q.digitos)
    union
    select p.id
      from public.pedidos p, q
     where q.tel is not null and p.eliminado_en is null and p.telefono is not null
       and right(regexp_replace(p.telefono, '[^0-9]', '', 'g'), 10) like ('%' || q.tel)
    union
    select e.id from estricta e
    union
    select t.id from tolerante t
  )
  select p.id, p.numero, p.direccion_envio ->> 'nombre_destinatario', p.email, p.telefono,
         p.estado, p.metodo_pago, p.total, p.creado_en
    from public.pedidos p
   where p.id in (select c.id from cand c)
   order by p.creado_en desc, p.id desc
   limit least(greatest(coalesce(p_limite, 30), 1), 100);
$$;
comment on function public.buscar_pedidos_panel(text, integer) is
  'Buscador del panel (0051): pedidos por número, teléfono o texto (prefijo; si no, word_similarity >= 0.6). Administradora y auxiliar; sin los eliminados; los más recientes primero.';
revoke all on function public.buscar_pedidos_panel(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.buscar_pedidos_panel(text, integer) to authenticated;

-- ── §2 · Buscar clientas (solo la administradora) ───────────────────────────
create or replace function public.buscar_clientas_panel(p_q text, p_limite integer default 30)
returns table (
  id uuid,
  nombre text,
  email text,
  telefono text,
  creado_en timestamptz,
  pedidos bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with entrada as (
    select btrim(left(coalesce(p_q, ''), 200)) as crudo
     where (select public.es_administradora())
  ),
  q as (
    select upper(e.crudo) ~ '^(SK-?|#)?[0-9]+$' as es_numero,
           case when e.crudo ~ '^[0-9[:space:]().+-]+$'
                 and length(regexp_replace(e.crudo, '[^0-9]', '', 'g')) >= 7
                then right(regexp_replace(e.crudo, '[^0-9]', '', 'g'), 10) end as tel,
           btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, e.crudo)),
                                '[^a-z0-9]+', ' ', 'g')) as norm
      from entrada e
  ),
  palabras as (
    select array_agg(x.t order by x.o) as toks
      from (select u.t, min(u.o) as o
              from q, unnest(string_to_array(q.norm, ' ')) with ordinality as u(t, o)
             where u.t <> ''
             group by u.t
             order by min(u.o)
             limit 6) x
  ),
  docs as materialized (
    select c.id,
           ' ' || btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                    concat_ws(' ', c.nombre, c.email))), '[^a-z0-9]+', ' ', 'g')) as d
      from public.clientes c, q
     where not q.es_numero and q.tel is null and length(replace(q.norm, ' ', '')) >= 2
  ),
  estricta as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from unnest(w.toks) as k(t) where strpos(d.d, ' ' || k.t) = 0)
  ),
  tolerante as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from estricta)
       and not exists (
         select 1 from unnest(w.toks) as k(t)
          where strpos(d.d, ' ' || k.t) = 0
            and not (length(k.t) >= 4 and k.t !~ '[0-9]' and public.word_similarity(k.t, d.d) >= 0.6))
  ),
  cand as (
    select c.id
      from public.clientes c, q
     where q.tel is not null and c.telefono is not null
       and right(regexp_replace(c.telefono, '[^0-9]', '', 'g'), 10) like ('%' || q.tel)
    union
    select e.id from estricta e
    union
    select t.id from tolerante t
  )
  select c.id, c.nombre, c.email, c.telefono, c.creado_en,
         (select count(*) from public.pedidos p where p.cliente_id = c.id and p.eliminado_en is null)
    from public.clientes c
   where c.id in (select x.id from cand x)
   order by c.creado_en desc, c.id desc
   limit least(greatest(coalesce(p_limite, 30), 1), 100);
$$;
comment on function public.buscar_clientas_panel(text, integer) is
  'Buscador del panel (0051): clientas por teléfono o texto (nombre y correo), con su número de pedidos. Solo la administradora.';
revoke all on function public.buscar_clientas_panel(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.buscar_clientas_panel(text, integer) to authenticated;

-- ── §3 · Los pedidos de una clienta, para su ficha (solo la administradora) ─
create or replace function public.pedidos_de_clienta_panel(p_cliente_id uuid)
returns table (
  id uuid,
  numero text,
  nombre_destinatario text,
  email text,
  telefono text,
  estado public.estado_pedido,
  metodo_pago public.metodo_pago,
  total numeric,
  creado_en timestamptz,
  como_invitada boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with c as (
    select cl.id,
           nullif(lower(btrim(cl.email)), '') as email,
           case when length(regexp_replace(coalesce(cl.telefono, ''), '[^0-9]', '', 'g')) >= 10
                then right(regexp_replace(cl.telefono, '[^0-9]', '', 'g'), 10) end as tel10
      from public.clientes cl
     where cl.id = p_cliente_id
       and (select public.es_administradora())
  )
  select p.id, p.numero, p.direccion_envio ->> 'nombre_destinatario', p.email, p.telefono,
         p.estado, p.metodo_pago, p.total, p.creado_en, p.cliente_id is null
    from public.pedidos p, c
   where p.eliminado_en is null
     and (p.cliente_id = c.id
          or (p.cliente_id is null
              and ((c.email is not null and lower(btrim(p.email)) = c.email)
                   or (c.tel10 is not null and p.telefono is not null
                       and right(regexp_replace(p.telefono, '[^0-9]', '', 'g'), 10) = c.tel10))))
   order by p.creado_en desc, p.id desc;
$$;
comment on function public.pedidos_de_clienta_panel(uuid) is
  'Ficha de clienta (0051): los pedidos de su cuenta y los de invitada con su mismo correo o los mismos últimos 10 dígitos de teléfono (como_invitada). Solo la administradora.';
revoke all on function public.pedidos_de_clienta_panel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.pedidos_de_clienta_panel(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
