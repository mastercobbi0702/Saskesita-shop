-- =============================================================================
-- 0036_previo.sql · SOLO LECTURA · Paso 0.2 del runbook de la fase 3 (spec §11)
--
-- Dónde: SQL Editor de PRODUCCIÓN, ANTES de aplicar 0036_pedido_confiable.sql.
-- Qué hace: un solo SELECT (el editor muestra solo el último resultado), con
-- una fila por chequeo. No escribe nada. Copia el resultado al runbook.
-- Qué mirar:
--   * las filas «choque_*» deben dar 0. Si una no da 0, la guarda de 0036
--     abortará; se corrige a mano, con la dueña, antes de aplicar;
--   * «postgres_lee_storage_objects» y «postgres_bypassrls» deben dar true;
--   * el resto es inventario para el informe y para avisar a la dueña.
-- Fuera de SQL: Supabase → Authentication → Sign In / Providers → «Confirm email».
-- =============================================================================
with
con_comp as (
  select distinct g.pedido_id
    from public.pagos g
    join public.comprobantes c on c.pago_id = g.id
   where g.estado = 'pendiente'
),
abiertas as (
  select p.numero, p.creado_en, (cc.pedido_id is not null) as con_comprobante
    from public.pedidos p
    left join con_comp cc on cc.pedido_id = p.id
   where p.estado in ('pendiente_pago', 'por_validar') and p.metodo_pago = 'transferencia_manual'
),
marcadas as (
  select pi.variante_id, sum(pi.cantidad)::int as necesita
    from public.pedido_items pi
    join public.pedidos p on p.id = pi.pedido_id
   where pi.es_preventa and pi.saldo_monto > 0 and pi.variante_id is not null
     and p.preventa_lista_en is not null
     and p.estado in ('preventa_anticipo', 'por_validar')
     and exists (select 1 from public.pagos g
                  where g.pedido_id = p.id and g.estado = 'aprobado' and g.concepto in ('completo', 'anticipo'))
   group by pi.variante_id
),
contado as (
  select pi.variante_id, sum(pi.cantidad)::int as u
    from public.pedido_items pi
    join public.pedidos p on p.id = pi.pedido_id
   where not pi.es_preventa and pi.variante_id is not null
     and ((p.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
           and not exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado in ('aprobado', 'rechazado')))
       or (p.metodo_pago = 'contra_entrega' and p.estado in ('en_preparacion', 'enviado', 'en_reparto')
           and not exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado = 'aprobado')))
   group by pi.variante_id
),
desc_res as (
  select i.variante_id, i.stock_reservado, coalesce(c.u, 0) as esperado
    from public.inventario i
    left join contado c on c.variante_id = i.variante_id
   where i.stock_reservado <> coalesce(c.u, 0)
),
renglones_abiertos as (
  select p.numero, pi.id,
         greatest(
           (make_date(extract(year from d.base)::int, extract(month from d.base)::int, 1)
              + interval '1 month' - interval '1 day')::date,
           (p.creado_en at time zone 'America/Mexico_City')::date) as llegada_prometida
    from public.pedido_items pi
    join public.pedidos p on p.id = pi.pedido_id
    left join public.variantes v on v.id = pi.variante_id
    left join public.productos pr on pr.id = v.producto_id
    cross join lateral (select coalesce(pr.fecha_estimada_llegada,
                                        (p.creado_en at time zone 'America/Mexico_City')::date + 60) as base) d
   where pi.es_preventa and p.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
)
select chequeo, valor
  from (values
    (1, 'postgres_version', current_setting('server_version')),
    (2, 'extensiones', (select string_agg(e.extname || ' ' || e.extversion, ', ' order by e.extname)
                          from pg_extension e
                         where e.extname in ('pg_cron', 'pg_net', 'pgcrypto', 'supabase_vault'))),
    (3, 'postgres_lee_storage_objects', has_table_privilege('postgres', 'storage.objects', 'select')::text),
    (4, 'postgres_bypassrls', (select r.rolbypassrls::text from pg_roles r where r.rolname = 'postgres')),
    (5, 'cron_jobs', (select string_agg(j.jobid || ':' || j.jobname || ':' || j.schedule || ':' || j.active, ' | ' order by j.jobid)
                        from cron.job j)),
    (6, '0034_aplicada', (select (count(*) = 1)::text from information_schema.columns
                           where table_schema = 'public' and table_name = 'pedidos' and column_name = 'credito_devuelto')),
    (7, '0035_aplicada', (pg_get_functiondef('public.liberar_reservas_vencidas()'::regprocedure) like '%48 hours%')::text),
    (10, 'choque_uq_pagos_inicial_pendiente',
         (select count(*)::text || coalesce(': ' || string_agg(s.x::text, ', '), '')
            from (select g.pedido_id as x from public.pagos g
                   where g.estado = 'pendiente' and g.concepto in ('completo', 'anticipo') and g.tipo = 'transferencia_manual'
                   group by g.pedido_id having count(*) > 1) s)),
    (11, 'choque_uq_pagos_referencia_aprobada',
         (select count(*)::text || coalesce(': ' || string_agg(s.x, ', '), '')
            from (select g.referencia_externa as x from public.pagos g
                   where g.tipo = 'transferencia_manual' and g.estado = 'aprobado' and g.referencia_externa is not null
                   group by g.referencia_externa having count(*) > 1) s)),
    (12, 'choque_uq_comprobantes_archivo',
         (select count(*)::text || coalesce(': ' || string_agg(s.x, ', '), '')
            from (select c.archivo_url as x from public.comprobantes c
                   group by c.archivo_url having count(*) > 1) s)),
    (13, 'choque_contado_con_anticipo_pct',
         (select count(*)::text from public.productos where not es_preventa and anticipo_pct is not null)),
    (14, 'choque_preventa_sin_anticipo',
         (select count(*)::text from public.productos where es_preventa and anticipo_pct is null)),
    (15, 'choque_renglones_anticipo_mayor_al_total',
         (select count(*)::text || coalesce(': ' || string_agg(pi.id::text, ', '), '')
            from public.pedido_items pi where pi.anticipo_monto > pi.precio_unitario * pi.cantidad)),
    (16, 'choque_concepto_fuera_de_dominio',
         (select count(*)::text from public.pagos where concepto not in ('completo', 'anticipo', 'saldo', 'envio_extra'))),
    (20, 'transferencias_abiertas_por_antiguedad',
         (select coalesce(string_agg(s.b || '=' || s.n, ', ' order by s.b), 'ninguna')
            from (select case when a.creado_en > now() - interval '24 hours' then '1) <24 h'
                              when a.creado_en > now() - interval '48 hours' then '2) 24-48 h'
                              else '3) >48 h' end
                         || case when a.con_comprobante then ' con comprobante' else ' sin comprobante' end as b,
                         count(*) as n
                    from abiertas a group by 1) s)),
    (21, 'cancelados_por_sistema_con_comprobante (tipo #1002)',
         (select count(*)::text || coalesce(': ' || string_agg(s.t, ', ') filter (where s.rn <= 50), '')
            from (select p.numero || ' (' || extract(day from now() - coalesce(p.cancelado_en, p.creado_en))::int || ' d)' as t,
                         row_number() over (order by p.creado_en desc) as rn
                    from public.pedidos p join con_comp cc on cc.pedido_id = p.id
                   where p.estado = 'cancelado' and p.cancelado_por is null) s)),
    (22, 'rechazos_de_legado',
         (select count(*)::text || ' pagos; pedidos abiertos: '
                 || coalesce(string_agg(distinct p.numero, ', ') filter (where p.estado <> 'cancelado'), 'ninguno')
            from public.pagos g join public.pedidos p on p.id = g.pedido_id
           where g.tipo = 'transferencia_manual' and g.estado = 'rechazado')),
    (23, 'preventas_marcadas_sin_pago_de_saldo',
         (select count(*)::text || coalesce(': ' || string_agg(p.numero, ', '), '')
            from public.pedidos p
           where p.estado = 'preventa_anticipo' and p.preventa_lista_en is not null
             and not exists (select 1 from public.pagos g
                              where g.pedido_id = p.id and g.concepto = 'saldo' and g.estado = 'pendiente'))),
    (24, 'saldos_en_por_validar_sin_comprobante',
         (select count(*)::text || coalesce(': ' || string_agg(p.numero, ', '), '')
            from public.pedidos p
            join public.pagos g on g.pedido_id = p.id and g.concepto = 'saldo' and g.estado = 'pendiente'
           where p.estado = 'por_validar'
             and not exists (select 1 from public.comprobantes c where c.pago_id = g.id))),
    (25, 'piezas_que_no_alcanzan_para_apartar',
         (select count(*)::text || coalesce(': ' || string_agg(left(m.variante_id::text, 8) || ' necesita ' || m.necesita
                                                               || ' hay ' || (i.stock_actual - i.stock_reservado), ', '), '')
            from marcadas m join public.inventario i on i.variante_id = m.variante_id
           where m.necesita > i.stock_actual - i.stock_reservado)),
    (26, 'pagos_de_cero_pendientes',
         (select count(*)::text || coalesce(': ' || string_agg(p.numero, ', '), '')
            from public.pagos g join public.pedidos p on p.id = g.pedido_id
           where g.estado = 'pendiente' and g.monto = 0)),
    (27, 'descuadre_de_reservas',
         (select count(*)::text || coalesce(': ' || string_agg(left(d.variante_id::text, 8) || ' reservado ' || d.stock_reservado
                                                               || ' esperado ' || d.esperado, ', '), '')
            from desc_res d)),
    (28, 'contra_entrega_fuera_de_pendiente_con_pago_pendiente (tipo #1005)',
         (select count(*)::text || coalesce(': ' || string_agg(p.numero || '=' || p.estado, ', '), '')
            from public.pedidos p
           where p.metodo_pago = 'contra_entrega' and p.estado not in ('pendiente_pago', 'cancelado')
             and exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado = 'pendiente'))),
    (29, 'preventas_activas_con_fecha_vencida',
         (select count(*)::text || coalesce(': ' || string_agg(pr.nombre || ' (' || pr.fecha_estimada_llegada || ')', ', '), '')
            from public.productos pr
           where pr.es_preventa and pr.estado = 'activo' and pr.fecha_estimada_llegada < current_date)),
    (30, 'preventas_activas_sin_fecha (bloquea el encendido)',
         (select count(*)::text || coalesce(': ' || string_agg(pr.nombre, ', '), '')
            from public.productos pr
           where pr.es_preventa and pr.estado = 'activo' and pr.fecha_estimada_llegada is null)),
    (31, 'llegada_prometida_por_renglon (hasta 50)',
         (select count(*)::text || coalesce(': ' || string_agg(r.numero || '→' || r.llegada_prometida, ', ')
                                                      filter (where r.rn <= 50), '')
            from (select ra.*, row_number() over (order by ra.numero) as rn from renglones_abiertos ra) r)),
    (32, 'requiere_reembolso',
         (select count(*)::text || coalesce(': ' || string_agg(p.numero, ', '), '')
            from public.pedidos p where p.requiere_reembolso)),
    (33, 'saldos_a_favor_de_legado',
         (select count(*)::text || ' filas, ' || count(pedido_origen_id) || ' con pedido, total $' || coalesce(sum(monto), 0)
            from public.saldos_a_favor)),
    (34, 'saldos_expira_en_no_nulos (H1: el relleno los deja en null)',
         (select count(*)::text from public.saldos_a_favor where expira_en is not null)),
    (35, 'numeros_de_pedido_sin_formato_SK',
         (select count(*)::text || coalesce(': ' || string_agg(p.numero, ', '), '')
            from public.pedidos p where p.numero !~ '^SK-\d+$'))
  ) as t(orden, chequeo, valor)
 order by orden;
