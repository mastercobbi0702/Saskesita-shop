-- =============================================================================
-- respaldo_funciones_pre_0036.sql · SOLO LECTURA · Paso 0.1 del runbook (§11)
--
-- Genera en UNA celda el SQL que devuelve a su estado actual lo que 0036
-- redefine: funciones, CHECK que cambian y las 5 políticas que pasan a solo
-- SELECT. Copia la celda completa a `respaldo_pre_0036.sql` en tu equipo y
-- guárdalo cifrado junto con el respaldo de datos.
-- Ojo (spec §11, «Reversa»): liberar_reservas_vencidas, vencer_anticipos_preventa,
-- validar_pago_saldo y marcar_preventa_lista NO se restauran, porque volverían
-- a meter el defecto de #1002; se corrige hacia adelante. El respaldo sirve de
-- referencia y para restaurar crear_pedido u obtener_config_publica, que sí
-- son compatibles.
-- =============================================================================
select string_agg(s.sql, E'\n\n' order by s.orden, s.sub, s.sql) as respaldo
  from (
    select 0 as orden, 0 as sub, '-- Respaldo previo a 0036 · ' || now()::text as sql
    union all
    select 1, 0, '-- [1] FUNCIONES que 0036 redefine. Solo referencia: NO restaurar liberar_reservas_vencidas, '
                 || 'vencer_anticipos_preventa, validar_pago_saldo ni marcar_preventa_lista (traen el defecto de #1002).'
    union all
    select 2, 0, '-- [2] CHECK que 0036 cambia. Solo referencia: los nuevos aceptan todo lo que aceptaban los viejos, '
                 || 'y con datos nuevos el CHECK viejo podría fallar. La reversa NO los restaura.'
    union all
    select 3, 0, '-- [3] POLÍTICAS que 0036 deja en solo lectura. Esta es la sección que pega la reversa.'
    union all
    select 1, 1, pg_get_functiondef(p.oid) || ';'
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('crear_pedido', 'liberar_reservas_vencidas', 'vencer_anticipos_preventa',
                         'marcar_preventa_lista', 'validar_pago_saldo', 'crear_pago_saldo_preventa',
                         'puntos_segun_estado_pedido', 'obtener_config_publica',
                         'confirmar_pago_externo')  -- 3b la redefine por D11 (mapa §10)
    union all
    select 2, 1, format('alter table %s drop constraint if exists %I;%salter table %s add constraint %I %s;',
                     c.conrelid::regclass, c.conname, E'\n', c.conrelid::regclass, c.conname, pg_get_constraintdef(c.oid))
      from pg_constraint c
     where c.conrelid in ('public.pagos'::regclass, 'public.productos'::regclass)
       and c.conname in ('chk_pagos_concepto_dominio', 'chk_anticipo_pct', 'chk_preventa_anticipo')
    union all
    select 3, 1, format('drop policy if exists %I on %I.%I;%screate policy %I on %I.%I for %s to %s using (%s)%s;',
                     pol.policyname, pol.schemaname, pol.tablename, E'\n',
                     pol.policyname, pol.schemaname, pol.tablename, pol.cmd,
                     array_to_string(pol.roles, ', '), pol.qual,
                     coalesce(' with check (' || pol.with_check || ')', ''))
      from pg_policies pol
     where pol.schemaname = 'public'
       and pol.policyname in ('pagos_admin_all', 'pedido_items_admin_all', 'saldos_a_favor_admin_all',
                              'comprobantes_admin_all', 'movimientos_inventario_admin_all')
  ) s;
