-- ============================================================================
-- Saskesita · 0044 · M3 · buscar_catalogo con preventas (Sección 6 §1.5, fase 7b)
-- ----------------------------------------------------------------------------
-- Número fijado en el cruce de planes (2026-11-30-fases4-8-cruce.md, maestro §9).
-- Va DESPUÉS de M2 y del script de la fase 5 (preventa_cierre_en,
-- preventa_cupo y preventa_resumen).
--
-- create or replace con la MISMA firma que M2 (no cambian grants ni tipos):
-- - Anexo A.4: una preventa cerrada (preventa_cierre_en <= now()) o con el
--   cupo lleno (preventa_resumen: lugares_restantes <= 0) se lista marcada y
--   al final, con motivo 'preventa_cerrada' o 'cupo_lleno'. No se filtra.
-- - orden 'cierre' (solo en Preventas: el cierre más cercano primero y los
--   que no tienen cierre al final) y cierre_dias (1..60): solo preventas
--   ABIERTAS que cierran en esa ventana («Preventas por cerrar»).
-- - Cada producto trae cierre_en (ISO) y lugares_restantes (null = sin cupo).
-- preventa_resumen devuelve vacío con más de 100 ids: se llama por lotes de
-- 100 y solo con las preventas que tienen cupo.
--
-- Guía: docs/runbooks/m2-m3-buscar-catalogo.md
-- Reversa: volver a aplicar M2 (0043_buscar_catalogo.sql), que redefine la
-- misma función.
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regprocedure('public.buscar_catalogo(jsonb)') is null then
    raise exception 'Falta M2 (buscar_catalogo): aplícala antes';
  end if;
  if to_regprocedure('public.preventa_resumen(uuid[])') is null then
    raise exception 'Falta el script de la fase 5 (preventa_resumen)';
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'productos'
         and column_name in ('preventa_cierre_en', 'preventa_cupo')) <> 2 then
    raise exception 'Faltan productos.preventa_cierre_en o preventa_cupo (fase 5)';
  end if;
end $$;

create or replace function public.buscar_catalogo(p_filtros jsonb)
  returns jsonb
  language sql stable security invoker
  set search_path = ''
begin atomic
  with
  cfg0 as (
    select
      public.normalizar_busqueda(left(case when jsonb_typeof(p_filtros -> 'q') = 'string'
                                           then p_filtros ->> 'q' else '' end, 80)) as qn,
      coalesce(p_filtros -> 'exacto' = 'true'::jsonb, false) as exacto_pedido,
      case p_filtros ->> 'tipo' when 'existencia' then 'existencia'
                                when 'preventa' then 'preventa' else 'todo' end as tipo,
      case when p_filtros ->> 'categoria' ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
            and length(p_filtros ->> 'categoria') <= 80 then p_filtros ->> 'categoria' end as categoria,
      case when p_filtros ->> 'franquicia' ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
            and length(p_filtros ->> 'franquicia') <= 80 then p_filtros ->> 'franquicia' end as franquicia,
      case when p_filtros ->> 'fabricante' ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
            and length(p_filtros ->> 'fabricante') <= 80 then p_filtros ->> 'fabricante' end as fabricante,
      case when p_filtros ->> 'stock_max' ~ '^[0-9]{1,6}$'
           then least(greatest((p_filtros ->> 'stock_max')::int, 1), 10) end as stock_max,
      coalesce(p_filtros -> 'destacado' = 'true'::jsonb, false) as destacado,
      case when p_filtros ->> 'excluir_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           then (p_filtros ->> 'excluir_id')::uuid end as excluir_id,
      p_filtros ->> 'orden' as orden_pedido,
      case when p_filtros ->> 'pagina' ~ '^[0-9]{1,6}$'
           then least(greatest((p_filtros ->> 'pagina')::int, 1), 500) else 1 end as pagina,
      case when p_filtros ->> 'por_pagina' ~ '^[0-9]{1,6}$'
           then least((p_filtros ->> 'por_pagina')::int, 48) else 24 end as por_pagina,
      coalesce(p_filtros -> 'facetas' = 'true'::jsonb, false) as facetas,
      coalesce(p_filtros -> 'incluir_agotados' <> 'false'::jsonb, true) as incluir_agotados,
      -- M3: ventana de «Preventas por cerrar», en días.
      case when p_filtros ->> 'cierre_dias' ~ '^[0-9]{1,6}$'
           then least(greatest((p_filtros ->> 'cierre_dias')::int, 1), 60) end as cierre_dias
  ),
  cfg as (
    select c.*,
      c.exacto_pedido and c.qn <> '' as exacto,
      case
        when c.orden_pedido = 'relevancia' and c.qn <> '' then 'relevancia'
        when c.orden_pedido in ('nuevos', 'precio_asc', 'precio_desc', 'ultimas') then c.orden_pedido
        when c.orden_pedido = 'llegada' and c.tipo = 'preventa' then 'llegada'
        -- M3: «Cierra pronto», solo en Preventas.
        when c.orden_pedido = 'cierre' and c.tipo = 'preventa' then 'cierre'
        when c.qn <> '' then 'relevancia'
        when c.tipo = 'preventa' then 'llegada'
        else 'nuevos'
      end as orden,
      array['de','del','la','las','el','los','y','e','o','u','con','para','en','un','una',
            'al','a','x','no','wo','ni','to','ga','wa']::text[] as vacias
    from cfg0 c
  ),
  -- Palabras de la q, sin repetir, en el orden en que llegaron.
  pal as (
    select u.t, min(u.ord) as ord
    from cfg cross join lateral unnest(string_to_array(cfg.qn, ' ')) with ordinality as u(t, ord)
    where cfg.qn <> '' and not cfg.exacto
    group by u.t
  ),
  -- Hasta 6, sin palabras vacías salvo que todas lo sean.
  tok as (
    select s.t, s.t ~ '[0-9]' as dig
    from (
      select pal.t, row_number() over (order by pal.ord) as rn
      from pal cross join cfg
      where not (pal.t = any (cfg.vacias))
         or not exists (select 1 from pal p2 where not (p2.t = any (cfg.vacias)))
    ) s
    where s.rn <= 6
  ),
  -- Fabricantes, series y categorías activas, con sus otros nombres.
  ent as (
    select 'fabricante'::text as tipo, f.id, f.slug, f.nombre,
           public.normalizar_busqueda(f.nombre || ' ' || array_to_string(f.alias, ' ')) as doc
      from public.fabricantes f
    union all
    select 'franquicia', fr.id, fr.slug, fr.nombre,
           public.normalizar_busqueda(fr.nombre || ' ' || array_to_string(fr.alias, ' '))
      from public.franquicias fr where fr.activo
    union all
    select 'categoria', c.id, c.slug, c.nombre, public.normalizar_busqueda(c.nombre)
      from public.categorias c where c.activo
  ),
  -- Entidades por palabra: exacta, prefijo o plural; nunca por similitud.
  tok_ent as (
    select tok.t, ent.id
    from tok join ent on
         strpos(' ' || ent.doc || ' ', ' ' || tok.t || ' ') > 0
      or (not tok.dig and (
           strpos(' ' || ent.doc, ' ' || tok.t) > 0
        or (length(tok.t) >= 5 and tok.t like '%s' and strpos(' ' || ent.doc, ' ' || left(tok.t, -1)) > 0)
        or (length(tok.t) >= 6 and tok.t like '%es' and strpos(' ' || ent.doc, ' ' || left(tok.t, -2)) > 0)))
  ),
  -- M3: productos visibles con el agregado de sus variantes, ANTES de decidir
  -- si se pueden comprar (eso depende del cupo, que se lee abajo).
  base0 as (
    select p.id, p.slug, p.nombre, p.imagenes, p.es_preventa, p.anticipo_pct,
           p.anticipo_minimo_monto, p.fecha_estimada_llegada, p.creado_en,
           p.categoria_id, p.fabricante_id, p.franquicia_id, p.marca,
           p.preventa_cierre_en, p.preventa_cupo,
           coalesce(p.busqueda, '') as d,
           v.precio_desde, v.stock
    from public.productos p
    cross join cfg
    cross join lateral (
      select coalesce(min(coalesce(va.precio_override, p.precio_base)), p.precio_base) as precio_desde,
             coalesce(sum(greatest(0, coalesce(i.stock_actual, 0) - coalesce(i.stock_reservado, 0))), 0)::int as stock
        from public.variantes va
        left join public.inventario i on i.variante_id = va.id
       where va.producto_id = p.id and va.activo
    ) v
    where p.estado = 'activo'
      and (cfg.tipo <> 'existencia' or (not p.es_preventa and v.stock > 0))
      and (cfg.tipo <> 'preventa' or p.es_preventa)
      and (cfg.stock_max is null or (not p.es_preventa and v.stock between 1 and cfg.stock_max))
      and (not cfg.destacado or p.destacado_portada)
      and (cfg.excluir_id is null or p.id <> cfg.excluir_id)
      and (cfg.cierre_dias is null
           or (p.es_preventa and p.preventa_cierre_en > now()
               and p.preventa_cierre_en <= now() + make_interval(days => cfg.cierre_dias)))
  ),
  -- M3: lugares que quedan (fase 5), por lotes de 100 ids y solo con cupo.
  cupos as (
    select r.producto_id, r.lugares_restantes
    from (
      select array_agg(x.id) as ids
      from (select b0.id, (row_number() over (order by b0.id) - 1) / 100 as lote
              from base0 b0
             where b0.es_preventa and b0.preventa_cupo is not null) x
      group by x.lote
    ) l
    cross join lateral public.preventa_resumen(l.ids) r
  ),
  -- M3: por qué no se puede comprar (null = sí se puede).
  base1 as (
    select b0.*, c.lugares_restantes,
      case
        when not b0.es_preventa then case when b0.stock <= 0 then 'agotado' end
        when b0.preventa_cierre_en is not null and b0.preventa_cierre_en <= now() then 'preventa_cerrada'
        when c.lugares_restantes is not null and c.lugares_restantes <= 0 then 'cupo_lleno'
      end as motivo
    from base0 b0
    left join cupos c on c.producto_id = b0.id
  ),
  -- Anexo A.4: lo no comprable se lista, salvo con el interruptor apagado o
  -- en «Preventas por cerrar» (cierre_dias), que solo trae las abiertas.
  base as (
    select b1.*, b1.motivo is null as comprable
    from base1 b1 cross join cfg
    where b1.motivo is null or (cfg.incluir_agotados and cfg.cierre_dias is null)
  ),
  -- Calidad de cada palabra en cada producto (contra el documento del nombre).
  m as (
    select b.id, tok.t, tok.dig,
      case when strpos(' ' || b.d || ' ', ' ' || tok.t || ' ') > 0 then 1.0
           when tok.dig then 0
           when strpos(' ' || b.d, ' ' || tok.t) > 0 then 0.9
           when length(tok.t) >= 5 and tok.t like '%s' and strpos(' ' || b.d, ' ' || left(tok.t, -1)) > 0 then 0.85
           when length(tok.t) >= 6 and tok.t like '%es' and strpos(' ' || b.d, ' ' || left(tok.t, -2)) > 0 then 0.85
           when length(tok.t) >= 6 and strpos(replace(b.d, ' ', ''), tok.t) > 0 then 0.85
           else 0 end as cal,
      exists (select 1 from tok_ent te
               where te.t = tok.t
                 and te.id in (b.categoria_id, b.fabricante_id, b.franquicia_id)) as ent
    from base b cross join tok
  ),
  -- Etapa 1 · estricta: todas las palabras coinciden.
  e1 as (
    select m.id, sum(greatest(m.cal, case when m.ent then 0.6 else 0 end)) as puntaje
    from m
    group by m.id
    having bool_and(m.cal > 0 or m.ent)
  ),
  -- Etapa 2 · parecida: solo si la estricta dio 0 y hay palabras de 4 letras o
  -- más sin dígito; esas pueden coincidir por similitud con el nombre.
  e2 as (
    select m.id,
           sum(case when m.cal > 0 or m.ent then greatest(m.cal, case when m.ent then 0.6 else 0 end)
                    when w.sim >= 0.6 then 0.7 * w.sim
                    else 0 end) as puntaje
    from m
    join base b on b.id = m.id
    cross join lateral (
      select case when not m.dig and length(m.t) >= 4 and m.cal = 0 and not m.ent
                  then public.word_similarity(m.t, b.d) else 0 end as sim
    ) w
    where not exists (select 1 from e1)
      and exists (select 1 from tok where not tok.dig and length(tok.t) >= 4)
    group by m.id
    having bool_and(m.cal > 0 or m.ent or w.sim >= 0.6)
  ),
  -- Etapa 3 · parcial: 3 palabras o más; las de dígito siempre, y ⌈2/3⌉ de las demás.
  e3 as (
    select m.id, sum(greatest(m.cal, case when m.ent then 0.6 else 0 end)) as puntaje
    from m
    where not exists (select 1 from e1)
      and not exists (select 1 from e2)
      and (select count(*) from tok) >= 3
    group by m.id
    having bool_and(not m.dig or m.cal > 0 or m.ent)
       and count(*) filter (where not m.dig and (m.cal > 0 or m.ent))
           >= ceil(2.0 * (select count(*) from tok where not tok.dig) / 3)
  ),
  -- Frase exacta (q entre comillas).
  ex as (
    select b.id, 1.0 as puntaje
    from base b cross join cfg
    where cfg.exacto and strpos(b.d, cfg.qn) > 0
  ),
  sel as (
    select id, puntaje from ex
    union all select id, puntaje from e1
    union all select id, puntaje from e2
    union all select id, puntaje from e3
  ),
  b as (
    select base.*, coalesce(sel.puntaje, 0) as puntaje
    from base
    cross join cfg
    left join sel on sel.id = base.id
    where cfg.qn = '' or sel.id is not null
  ),
  dim as (
    select
      (select c.id from public.categorias c where c.slug = cfg.categoria and c.activo) as cat_id,
      (select fr.id from public.franquicias fr where fr.slug = cfg.franquicia and fr.activo) as fra_id,
      (select fa.id from public.fabricantes fa where fa.slug = cfg.fabricante) as fab_id
    from cfg
  ),
  bf as (
    select b.*,
      (cfg.categoria is null or coalesce(b.categoria_id = dim.cat_id, false)) as m_cat,
      (cfg.franquicia is null or coalesce(b.franquicia_id = dim.fra_id, false)) as m_fra,
      (cfg.fabricante is null or coalesce(b.fabricante_id = dim.fab_id, false)) as m_fab
    from b cross join cfg cross join dim
  ),
  r as (
    select * from bf where m_cat and m_fra and m_fab
  ),
  -- Lo comprable primero (Anexo A.4); después el orden pedido; desempate estable.
  o as (
    select r.*, row_number() over (order by
             r.comprable desc,
             case when cfg.orden = 'relevancia' then r.puntaje end desc nulls last,
             case when cfg.orden = 'precio_asc' then r.precio_desde end asc nulls last,
             case when cfg.orden = 'precio_desc' then r.precio_desde end desc nulls last,
             case when cfg.orden = 'llegada' then r.fecha_estimada_llegada end asc nulls last,
             case when cfg.orden = 'ultimas' then r.stock end asc nulls last,
             -- M3: «Cierra pronto».
             case when cfg.orden = 'cierre' then r.preventa_cierre_en end asc nulls last,
             r.creado_en desc, r.id) as rn
    from r cross join cfg
  ),
  -- Facetas disyuntivas: cada dimensión cuenta con todos los filtros menos el suyo.
  f_cat as (
    select c.slug, c.nombre, count(*) as n, min(c.orden) as orden
    from bf join public.categorias c on c.id = bf.categoria_id and c.activo
    where bf.m_fra and bf.m_fab
    group by c.slug, c.nombre
  ),
  f_fra as (
    select fr.slug, fr.nombre, count(*) as n, fr.en_portada, fr.orden,
           coalesce(fr.imagen,
                    (array_agg(bf.imagenes[1] order by bf.creado_en desc)
                       filter (where bf.imagenes[1] is not null))[1]) as imagen
    from bf join public.franquicias fr on fr.id = bf.franquicia_id and fr.activo
    where bf.m_cat and bf.m_fab
    group by fr.id, fr.slug, fr.nombre, fr.en_portada, fr.orden, fr.imagen
  ),
  f_fab as (
    select fa.slug, fa.nombre, count(*) as n
    from bf join public.fabricantes fa on fa.id = bf.fabricante_id
    where bf.m_cat and bf.m_fra
    group by fa.id, fa.slug, fa.nombre
  ),
  -- Sugerencias (solo con q y 0 resultados): entidades con una palabra que
  -- empieza con las 3 primeras letras de una palabra buscada.
  sug_ent as (
    select e.tipo, e.slug, e.nombre,
           (select count(*) from base x
             where e.id in (x.categoria_id, x.fabricante_id, x.franquicia_id)) as n
    from ent e
    where exists (
      select 1
      from cfg cross join lateral unnest(string_to_array(cfg.qn, ' ')) as u(t)
      where length(u.t) >= 2 and u.t !~ '[0-9]' and not (u.t = any (cfg.vacias))
        and strpos(' ' || e.doc, ' ' || left(u.t, 3)) > 0)
  ),
  sug as (
    select s1.tipo, s1.slug, s1.nombre, s1.n
    from (select tipo, slug, nombre, n from sug_ent where n > 0
           order by n desc, nombre limit 6) s1
    union all
    select 'categoria', s2.slug, s2.nombre, s2.n
    from (select c.slug, c.nombre, count(*) as n
            from base x join public.categorias c on c.id = x.categoria_id and c.activo
           where not exists (select 1 from sug_ent where n > 0)
           group by c.slug, c.nombre
           order by count(*) desc, c.nombre limit 4) s2
  )
  select jsonb_build_object(
    'total', (select count(*) from r),
    'pagina', cfg.pagina,
    'por_pagina', cfg.por_pagina,
    'orden', cfg.orden,
    'modo', case when cfg.qn = '' then null
                 when cfg.exacto then 'exacta'
                 when exists (select 1 from e1) then 'estricta'
                 when exists (select 1 from e2) then 'parecida'
                 when exists (select 1 from e3) then 'parcial'
                 else 'estricta' end,
    'contexto', jsonb_build_object(
      'categoria', (select jsonb_build_object('slug', c.slug, 'nombre', c.nombre, 'icono', c.icono)
                      from public.categorias c cross join dim where c.id = dim.cat_id),
      'franquicia', (select jsonb_build_object('slug', fr.slug, 'nombre', fr.nombre)
                       from public.franquicias fr cross join dim where fr.id = dim.fra_id),
      'fabricante', (select jsonb_build_object('slug', fa.slug, 'nombre', fa.nombre)
                       from public.fabricantes fa cross join dim where fa.id = dim.fab_id)),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id,
               'slug', o.slug,
               'nombre', o.nombre,
               'imagen', o.imagenes[1],
               -- Segunda foto: la tarjeta de la fase 4 la muestra al pasar el cursor.
               'imagen2', o.imagenes[2],
               'precio_desde', o.precio_desde,
               'es_preventa', o.es_preventa,
               'anticipo_pct', o.anticipo_pct,
               -- Como el cobro de crear_pedido (0036): nunca más que el precio.
               'anticipo_desde', case when o.es_preventa then
                   least(coalesce(round(o.anticipo_minimo_monto, 2),
                                  round(o.precio_desde * o.anticipo_pct / 100.0, 2)),
                         o.precio_desde) end,
               'stock', o.stock,
               'comprable', o.comprable,
               -- M3: agotado, preventa_cerrada o cupo_lleno.
               'motivo_no_comprable', o.motivo,
               'llegada', o.fecha_estimada_llegada,
               -- M3: cierre y lugares de la preventa.
               'cierre_en', o.preventa_cierre_en,
               'lugares_restantes', o.lugares_restantes,
               'categoria', case when c.id is not null then
                   jsonb_build_object('nombre', c.nombre, 'slug', c.slug, 'icono', c.icono) end,
               'fabricante', case
                   when fa.id is not null then jsonb_build_object('nombre', fa.nombre, 'slug', fa.slug)
                   when nullif(btrim(o.marca), '') is not null then
                     jsonb_build_object('nombre', btrim(o.marca), 'slug', null::text) end,
               'franquicia', case when fr.id is not null then
                   jsonb_build_object('nombre', fr.nombre, 'slug', fr.slug) end)
             order by o.rn)
        from o
        left join public.categorias c on c.id = o.categoria_id and c.activo
        left join public.fabricantes fa on fa.id = o.fabricante_id
        left join public.franquicias fr on fr.id = o.franquicia_id and fr.activo
       where o.rn > (cfg.pagina - 1) * cfg.por_pagina
         and o.rn <= cfg.pagina * cfg.por_pagina), '[]'::jsonb),
    'facetas', case when cfg.facetas then jsonb_build_object(
      'categorias', coalesce((select jsonb_agg(jsonb_build_object('slug', slug, 'nombre', nombre, 'n', n)
                                               order by orden, nombre) from f_cat), '[]'::jsonb),
      'franquicias', coalesce((select jsonb_agg(jsonb_build_object('slug', slug, 'nombre', nombre, 'n', n,
                                                                   'imagen', imagen, 'en_portada', en_portada,
                                                                   'orden', orden)
                                                order by orden, nombre) from f_fra), '[]'::jsonb),
      'fabricantes', coalesce((select jsonb_agg(jsonb_build_object('slug', slug, 'nombre', nombre, 'n', n)
                                                order by n desc, nombre) from f_fab), '[]'::jsonb)) end,
    'sugerencias', case when cfg.qn <> '' and not exists (select 1 from r)
      then coalesce((select jsonb_agg(jsonb_build_object('tipo', tipo, 'slug', slug, 'nombre', nombre, 'n', n)
                                      order by n desc, nombre) from sug), '[]'::jsonb)
      else '[]'::jsonb end)
  from cfg;
end;

revoke all on function public.buscar_catalogo(jsonb) from public;
grant execute on function public.buscar_catalogo(jsonb) to anon, authenticated, service_role;
comment on function public.buscar_catalogo(jsonb) is
  'M3 · Sección 6 §1.4-§1.5: catálogo, búsqueda, facetas, sugerencias y estado de las preventas en una ida. SECURITY INVOKER.';

-- PostgREST recarga su caché de esquema al confirmar.
notify pgrst, 'reload schema';
commit;
