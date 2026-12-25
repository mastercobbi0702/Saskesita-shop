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
-- Las tres del buscador son SECURITY INVOKER (la RLS de la 0045 decide qué filas lee cada quien) y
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
-- pedidos y 2,000 clientas).
-- «Enviados sin entregar» con una sola regla (decisión del usuario del 2026-12-23, D3 del
-- cierre de feat/panel-y-respaldo): el botón «Ver» de esa tarjeta de «Hoy» llevaba a toda la
-- bandeja de /panel/envios; ahora abre solo los atorados (/panel/envios?estado=sin_entregar).
-- Para que la lista y la tarjeta cuenten lo mismo, la regla sale de tareas_hoy() a una
-- función y las dos la leen:
-- - §4 · _enviados_sin_entregar(): enviados o en reparto cuya última entrada «→ enviado» de
--   auditoria_pedidos es de hace más de 20 días hábiles (20 = DIAS_HABILES_SIN_ENTREGAR de
--   src/lib/hoy/tareas.ts: cuenta desde el inicio del día hábil 21, _mas_dias_habiles(en, 21)
--   menos 23:59:59). Es la consulta que tenía tareas_hoy (0042, copiada en la 0049), sin
--   cambios. Interna: no la ejecutan authenticated ni service_role, como _mas_dias_habiles.
-- - §5 · enviados_sin_entregar_panel(): la lista del filtro de Envíos (pedido_id y
--   enviado_en), del envío más viejo al más reciente; el id desempata. SECURITY DEFINER (lee
--   la bitácora y _mas_dias_habiles) con la puerta de Envíos: es_personal de administradora o
--   auxiliar (es_admin, con la 2FA de la 0034); si no, ROL_INSUFICIENTE. Como las del
--   buscador, solo authenticated la ejecuta (ni anon ni service_role).
-- - §6 · tareas_hoy(), copiada completa de la 0049 (0049:2381-2700; la 0050 no la
--   redefine): su cola enviados_sin_entregar lee §4. Nada más cambia.
-- Nuevas: las cinco (§1 a §5). Redefine: tareas_hoy (§6). No toca tablas, índices ni
-- políticas. version_esquema() sigue en 36.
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
  -- Lo que las tres funciones del buscador (§1 a §3) usan sin redefinir.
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
  -- §4 a §6: lo que usan sin redefinir, y la tareas_hoy que §6 reemplaza (la de la 0049, la
  -- única con la cola preventas_sin_pieza).
  if to_regprocedure('public.tareas_hoy()') is null
     or to_regprocedure('public._mas_dias_habiles(timestamptz,integer,boolean)') is null then
    raise exception 'GUARDA_0051: falta tareas_hoy (0042) o _mas_dias_habiles (0036)';
  end if;
  if position('preventas_sin_pieza' in (select p.prosrc from pg_proc p
                                         where p.oid = 'public.tareas_hoy()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0051: tareas_hoy no es la de la 0049 (sin la cola preventas_sin_pieza)';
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

-- ── §4 · «Enviados sin entregar»: la regla (interna) ───────────────────────
create or replace function public._enviados_sin_entregar()
returns table (pedido_id uuid, numero text, telefono text, enviado_en timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  -- La fecha de envío sale de la bitácora: la última vez que el pedido pasó a «enviado».
  select pe.id, pe.numero, pe.telefono, env.en
    from public.pedidos pe
    join lateral (
      select max(a.creado_en) as en
        from public.auditoria_pedidos a
       where a.registro_id = pe.id and a.tabla = 'pedidos'
         and a.datos_despues ->> 'estado' = 'enviado'
         and a.datos_antes ->> 'estado' is distinct from 'enviado'
    ) env on true
   where pe.estado in ('enviado', 'en_reparto')
     and now() >= public._mas_dias_habiles(env.en, 21) - interval '23 hours 59 minutes 59 seconds'
$$;
comment on function public._enviados_sin_entregar() is
  'Regla única de «Enviados sin entregar» (más de 20 días hábiles desde el último paso a enviado): la leen tareas_hoy() y enviados_sin_entregar_panel().';
revoke all on function public._enviados_sin_entregar() from public, anon, authenticated, service_role;

-- ── §5 · La lista del filtro de Envíos (administradora y auxiliar) ──────────
create or replace function public.enviados_sin_entregar_panel()
returns table (pedido_id uuid, enviado_en timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return query
    select s.pedido_id, s.enviado_en
      from public._enviados_sin_entregar() s
     order by s.enviado_en, s.pedido_id;
end;
$$;
comment on function public.enviados_sin_entregar_panel() is
  'Envíos, filtro «Enviados sin entregar»: los atorados de la cola de «Hoy», del envío más viejo al más reciente.';
revoke all on function public.enviados_sin_entregar_panel() from public, anon, authenticated, service_role;
grant execute on function public.enviados_sin_entregar_panel() to authenticated;

-- ── §6 · tareas_hoy, copiada completa de la 0049 (0049:2381-2700) ───────────
-- Solo cambia la cola enviados_sin_entregar: ahora lee §4.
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
      (2,  'pagos_tardios',         '{administradora,auxiliar}'),
      (3,  'cancelaciones_clienta', '{administradora,auxiliar}'),
      (4,  'contra_entrega',        '{administradora,auxiliar}'),
      (5,  'por_preparar',          '{administradora,auxiliar}'),
      (6,  'sin_guia',              '{administradora,auxiliar}'),
      (7,  'pagos_de_mas',          '{administradora}'),
      (8,  'reembolsos',            '{administradora}'),
      (9,  'reclamaciones',         '{administradora}'),
      (10, 'devoluciones',          '{administradora}'),
      (11, 'retrasos',              '{administradora}'),
      (12, 'esperando_eleccion',    '{administradora}'),
      (13, 'cierres_hoy',           '{administradora,auxiliar}'),
      (14, 'liquidaciones',         '{administradora,auxiliar}'),
      (15, 'preventas_atrasadas',   '{administradora,auxiliar}'),
      (16, 'avisos_sin_entregar',   '{administradora}'),
      (17, 'preventas_sin_pieza',   '{administradora,auxiliar}'),  -- 0049 (T12, 3; revisión)
      (18, 'esperando_hoy',         '{administradora,auxiliar}'),
      (19, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (20, 'sin_foto',              '{administradora}'),
      (21, 'sin_pais',              '{administradora}'),
      (22, 'preventas_sin_fecha',   '{administradora}'),
      (23, 'stock_bajo',            '{administradora,almacen}')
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
revoke all on function public.tareas_hoy() from public, anon, authenticated;
grant execute on function public.tareas_hoy() to authenticated;

notify pgrst, 'reload schema';
commit;
