-- ============================================================================
-- Saskesita · Reversa de la 0053 · Chat entre clientas y la tienda
-- ----------------------------------------------------------------------------
-- Deja la base como antes de la 0053 (diseño 16.6):
-- - Se niega mientras la 0054 siga aplicada (_constancia_chat): primero su reversa.
-- - Descarta los avisos del chat que no han salido (ultimo_error = 'reversa_0053').
-- - Devuelve _premisa_aviso y _render_aviso (0039), mantenimiento_diario (0046)
--   y tareas_hoy (0051) con el texto literal de su última versión y sus permisos.
-- - Quita las 22 funciones nuevas.
-- - Las tablas, sus políticas, el depósito mensajes y su política se quedan si
--   tienen algo, sin error (como el depósito devoluciones en reversa-0048.sql);
--   vacíos, se quitan. Con las tablas se queda _mensajes_inmutables: su
--   disparador depende de ella.
-- - Al final comprueba el md5 de las cuatro funciones devueltas.
-- Re-ejecutable. Guía: docs/runbooks/antes-de-encender.md §0053.
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regprocedure('public._constancia_chat(uuid,text)') is not null then
    raise exception 'Primero la reversa de la 0054: la 0054 sigue aplicada (_constancia_chat); corre antes reversa-0054.sql';
  end if;
end $$;

-- 1) Los avisos del chat que no han salido: sin la rama de la 0053 no tienen premisa ni render.
update public.avisos
   set descartado_en = now(), ultimo_error = 'reversa_0053'
 where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')
   and enviado_en is null and descartado_en is null;

-- 2) Las cuatro funciones, como antes de la 0053.
-- _premisa_aviso y _render_aviso: 0039_avisame.sql:227-243 y :245-288.
create or replace function public._premisa_aviso(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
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
begin
  if p_aviso.tipo <> 'avisame_disponible' then
    return public._render_aviso_pedido(p_aviso);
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

-- mantenimiento_diario: 0046_checkout_precios_saldo.sql:1026-1090.
create or replace function public.mantenimiento_diario()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigos int; v_accesos int; v_avisos int; v_disparos int; v_clabes int; v_cron int;
  v_saldos int; v_avisame int; v_rate int;  -- 0046
begin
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
           'tamano_cron_detalles', pg_size_pretty(pg_total_relation_size('cron.job_run_details')));
end;
$$;
revoke all on function public.mantenimiento_diario() from public, anon, authenticated, service_role;

-- tareas_hoy: 0051_buscador_panel.sql:356-666, con su comentario y sus permisos. service_role la sigue
-- ejecutando, como antes de la 0053: ese revoke no la nombra.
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

-- 3) Las funciones nuevas (menos _mensajes_inmutables, que va con las tablas).
drop function if exists public._chat_texto(text);
drop function if exists public._chat_crear_conversacion(uuid, uuid);
drop function if exists public._chat_conversacion_clienta(text, text, uuid, boolean);
drop function if exists public._chat_fotos_vivas(uuid);
drop function if exists public._chat_sin_leer_desde(uuid, text, bigint);
drop function if exists public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint);
drop function if exists public.mensajes_clienta(text, text, uuid, bigint, bigint);
drop function if exists public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint);
drop function if exists public.autorizar_foto_clienta(text, text, uuid, text, integer);
drop function if exists public.registrar_foto_clienta(text, text, uuid, text, text);
drop function if exists public.marcar_leida_clienta(text, text, uuid, bigint);
drop function if exists public.foto_clienta(text, text, uuid, uuid);
drop function if exists public.bandeja_mensajes_panel(text, text, integer);
drop function if exists public.conversacion_panel(uuid, bigint, bigint);
drop function if exists public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint);
drop function if exists public.abrir_conversacion_panel(uuid, uuid);
drop function if exists public.marcar_leida_panel(uuid, bigint);
drop function if exists public.resolver_conversacion_panel(uuid);
drop function if exists public.autorizar_foto_panel(uuid, text, integer);
drop function if exists public.registrar_foto_panel(uuid, text, text);
drop function if exists public.mensajes_de_pedido_panel(uuid, integer);
drop function if exists public.fotos_mensajes_por_borrar(integer);

-- 4) Las tablas y el depósito, solo si están vacíos (las tres tablas van juntas: sus llaves se citan).
do $$
declare
  v_vacias boolean;
begin
  if to_regclass('public.conversaciones') is not null then
    execute 'select not exists (select 1 from public.conversaciones)
                and not exists (select 1 from public.mensajes)
                and not exists (select 1 from public.mensajes_fotos)'
       into v_vacias;
    if v_vacias then
      drop table public.mensajes_fotos, public.mensajes, public.conversaciones;
      drop function if exists public._mensajes_inmutables();
    end if;
  end if;
  if exists (select 1 from storage.buckets where id = 'mensajes')
     and not exists (select 1 from storage.objects where bucket_id = 'mensajes') then
    drop policy if exists mensajes_select_personal on storage.objects;
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.buckets where id = 'mensajes';
    perform set_config('storage.allow_delete_query', 'false', true);
  end if;
end $$;

-- 5) Comprobación: las cuatro quedaron como antes de la 0053 (md5 crudo, contrato 5.4).
do $$
declare
  v_mal text;
begin
  select string_agg(e.firma, ', ' order by e.firma) into v_mal
    from (values
      ('public._premisa_aviso(public.avisos)', 'ea733be4cbc4f80b3bd3be7b4f940edb'),
      ('public._render_aviso(public.avisos)', '5c549105940d30c1104bbb980ab24d0a'),
      ('public.mantenimiento_diario()', '8ba4aedf95b9f474779bd391948f4d3c'),
      ('public.tareas_hoy()', 'cbc2fd2f26a5c01cc76e0f0d350ef5ae')
    ) as e(firma, md5)
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
   where p.oid is null or md5(p.prosrc) <> e.md5;
  if v_mal is not null then
    raise exception 'La reversa de la 0053 no dejó como antes: %', v_mal;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
