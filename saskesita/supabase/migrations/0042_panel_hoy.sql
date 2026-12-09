-- ============================================================================
-- Saskesita · 0042 · Panel «Hoy» (fase 6)
-- Migraciones: 0042_panel_hoy.sql (número fijado en el cruce de planes, después de la 0041 de la fase 5).
-- Spec: docs/superpowers/specs/2026-11-27-panel-hoy-design.md (§1 datos, §5 Portada; Anexo A).
-- Requiere: 0036/0037 (fase 3), M1 (fase 7a) y el script de preventas (fase 5).
-- Idempotente: create or replace, drop policy if exists y on conflict do nothing.
-- Secciones: §1 tareas_hoy · §2 ventas_por_mes · §3 portada.
-- ============================================================================
begin;
set local lock_timeout = '5s';

-- Guardas: sin las fases de las que depende, no se aplica nada.
do $$
begin
  if public.version_esquema() < 36 then
    raise exception 'Falta la 0036 de la fase 3 (version_esquema = %)', public.version_esquema();
  end if;
  if to_regclass('public.franquicias') is null then
    raise exception 'Falta M1 de la fase 7a (tabla franquicias)';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'productos'
                    and column_name = 'preventa_cierre_en') then
    raise exception 'Falta el script de preventas de la fase 5 (productos.preventa_cierre_en)';
  end if;
end $$;

-- >>> §1 tareas_hoy (Tarea 2)
-- «Hoy» (spec panel-hoy §1): las colas de la fase 3 en UNA consulta. Cada cola
-- trae su conteo, cuántas van en rojo y en ámbar, y su caso más viejo (o el que
-- vence antes). Las colas se filtran por rol con `permisos`, que copia
-- PERMISOS_POR_SECCION (src/lib/auth/permisos.ts; una prueba las compara) y va
-- en el orden de COLAS (src/lib/hoy/tareas.ts). «Van N días hábiles» se mide con
-- _mas_dias_habiles (now() >= fin del N-ésimo hábil − 23:59:59): dias_habiles_entre
-- rechaza al almacén.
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
      (17, 'esperando_hoy',         '{administradora,auxiliar}'),
      (18, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (19, 'sin_foto',              '{administradora}'),
      (20, 'sin_pais',              '{administradora}'),
      (21, 'preventas_sin_fecha',   '{administradora}'),
      (22, 'stock_bajo',            '{administradora,almacen}')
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
    select 'avisos_sin_entregar', i.pedido_id, pe.numero, i.creado_en, null, null, 'rojo',
           extract(epoch from i.creado_en)
      from public.procesos_incidencias i
      join public.pedidos pe on pe.id = i.pedido_id
     where i.error like 'AVISO_NO_ENTREGADO:%' and i.creado_en >= now() - interval '14 days'
    union all
    -- Esperando pago (transferencia) que vence hoy: rojo si quedan menos de 2 h.
    select 'esperando_hoy', e.pedido_id, e.numero, null, e.vence_en, e.telefono,
           case when e.vence_en < now() + interval '2 hours' then 'rojo' else 'ambar' end,
           extract(epoch from e.vence_en)
      from public.v_pagos_esperando e
     where e.tipo = 'transferencia_manual' and e.concepto in ('completo', 'anticipo')
       and e.vence_en <= v_fin_hoy
    union all
    -- Enviados hace más de 20 días hábiles sin entregar (la fecha de envío sale de la bitácora).
    select 'enviados_sin_entregar', pe.id, pe.numero, env.en, null, pe.telefono, 'ambar',
           extract(epoch from env.en)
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
-- <<< §1





-- >>> §2 ventas_por_mes (Tarea 6)
-- Reportes (spec panel-hoy §1, «Métricas»): cuenta como venta el pedido que pasó a
-- pagado, con la fecha de ese paso en la bitácora, sin los cancelados. Si el
-- pedido saltó «pagado» (contra entrega entregado de una vez), cuenta el primer
-- estado pagado al que entró. Monto = renglones no cancelados (sin envío ni
-- descuentos), separados en existencia y preventa.
create or replace function public.ventas_por_mes(p_meses int default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meses int := greatest(least(coalesce(p_meses, 12), 36), 1);
  v_desde timestamptz := (date_trunc('month', now() at time zone 'America/Mexico_City')
                          - make_interval(months => v_meses - 1)) at time zone 'America/Mexico_City';
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return coalesce((
    with pasos as (
      select a.registro_id as pedido_id, min(a.creado_en) as en
        from public.auditoria_pedidos a
       where a.tabla = 'pedidos'
         and a.datos_despues ->> 'estado' in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
         and coalesce(a.datos_antes ->> 'estado', '') not in
             ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
       group by a.registro_id
    ),
    ventas as (
      select to_char(p.en at time zone 'America/Mexico_City', 'YYYY-MM') as mes,
             case when pi.es_preventa then 'preventa' else 'existencia' end as tipo,
             pi.pedido_id, pi.cantidad, pi.precio_unitario * pi.cantidad as monto
        from pasos p
        join public.pedidos pe on pe.id = p.pedido_id and pe.estado <> 'cancelado'
        join public.pedido_items pi on pi.pedido_id = pe.id and pi.cancelado_en is null
       where p.en >= v_desde
    )
    select jsonb_agg(jsonb_build_object('mes', x.mes, 'tipo', x.tipo, 'pedidos', x.pedidos,
                                        'piezas', x.piezas, 'monto', x.monto)
                     order by x.mes desc, x.tipo)
      from (select mes, tipo, count(distinct pedido_id)::int as pedidos, sum(cantidad)::int as piezas,
                   sum(monto) as monto
              from ventas group by mes, tipo) x
  ), '[]'::jsonb);
end;
$$;
comment on function public.ventas_por_mes(int) is
  'Reportes (fase 6): ventas por mes y por tipo según el paso a pagado de la bitácora, sin cancelados.';
revoke all on function public.ventas_por_mes(int) from public, anon, authenticated;
grant execute on function public.ventas_por_mes(int) to authenticated;
-- <<< §2





-- >>> §3 portada (Tarea 9)
-- Portada (spec panel-hoy §5): la marquesina vive en configuracion.clave = 'portada'
-- ({"marquesina": [{texto, inicio_en, fin_en}]}; la forma la valida el panel).
-- No se siembra: sin fila, la tienda deja sus avisos de siempre. La tienda la lee
-- como anónima, igual que los legales (0030). Escribe solo la administradora
-- (configuracion_escribe_administradora, 0036): esta policy es solo de lectura.
drop policy if exists configuracion_select_portada_publica on public.configuracion;
create policy configuracion_select_portada_publica on public.configuracion
  for select to anon, authenticated
  using (clave = 'portada');
-- <<< §3

commit;
