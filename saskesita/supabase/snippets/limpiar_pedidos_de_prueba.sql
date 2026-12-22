-- Limpieza de los pedidos de prueba, antes de la cadena «antes de encender» (B7-bis T9).
--
-- Quién y cuándo: la corre antes-de-encender.sh (con limpiar-pedidos.sh) en producción, con la tienda
-- APAGADA y antes de la 0045, solo si la persona escribe «BORRAR <n>» (n = los pedidos que listó).
-- Producción no tiene clientas: todo pedido allá es de demostración (#1001 a #1005 de 0003_seed.sql) o de
-- prueba (SK-…). Guía: docs/runbooks/antes-de-encender.md, «Limpieza de los pedidos de prueba».
-- Antes: el respaldo del día (limpiar-pedidos.sh respaldo).
--
-- Qué hace, en UNA transacción (o todo o nada):
--   1. Apaga los trg_impedir_borrado_* SOLO dentro de esta transacción (ALTER TABLE deja esas tablas sin
--      escrituras de nadie más hasta el commit) y revisa que haya exactamente los pedidos confirmados
--      (saskesita.limpiar_pedidos_n; si cambió, aborta con LIMPIEZA_CAMBIO).
--   2. Borra SOLO lo ligado a esos pedidos, con DELETE dirigidos (nunca TRUNCATE … CASCADE, que vacía
--      tablas enteras): compensaciones (con sus renglones y cuentas), devoluciones, avisos de esos pedidos,
--      comprobantes, accesos y códigos de «Mi pedido», incidencias de los procesos, pagos, el saldo a favor
--      nacido de esos pedidos, sus movimientos de puntos y los pedidos con sus renglones.
--   3. Recalcula lo que cuelga de ellos: los puntos de las cuentas afectadas (se les quita lo que esos
--      pedidos les dieron o quitaron), los usos de los cupones que usaron (recontados contra los pedidos que
--      quedan: ninguno) y el stock_reservado de las variantes que apartaban (lo que sostienen los pedidos que
--      quedan: ninguno). Los usos no se fían de credito_devuelto: _vencer_preventa y la revocación de
--      marcar_devolucion_recibida lo ponen en true sin restar el uso del cupón (B7-ter T4).
--   4. Vuelve a encender los trg_impedir_borrado_* y revisa, antes del commit, que no quede ningún pedido
--      ni nada que los nombre, que stock_reservado cuadre en todas las variantes y que los 5 candados estén
--      puestos (si no, LIMPIEZA_INCOMPLETA y no cambia nada).
-- Deja intactos el catálogo (productos, variantes, stock_actual y sus movimientos de inventario, que
-- quedan con pedido_id en null), las cuentas y la configuración: eso es el punto 7 de la Etapa B. La
-- bitácora (auditoria_pedidos) se queda: guarda también lo que esta limpieza borró.
-- Los archivos de los comprobantes en el almacenamiento no se tocan desde SQL (los cuenta la verificación).
-- Sirve en la base en 0044 (producción hoy) y con cualquier parte de la cadena ya aplicada (saldo_consumos
-- es de la 0046). No es re-ejecutable a ciegas: con 0 pedidos confirmados y 0 en la base no borra nada.

begin;
set local lock_timeout = '5s';

-- 1. Los candados contra el borrado, apagados solo dentro de esta transacción.
alter table public.pedidos disable trigger trg_impedir_borrado_pedidos;
alter table public.pagos disable trigger trg_impedir_borrado_pagos;
alter table public.comprobantes disable trigger trg_impedir_borrado_comprobantes;
alter table public.compensaciones disable trigger trg_impedir_borrado_compensaciones;
alter table public.devoluciones disable trigger trg_impedir_borrado_devoluciones;

do $limpiar$
declare
  v_n   int := nullif(current_setting('saskesita.limpiar_pedidos_n', true), '')::int;
  v_hay int;
begin
  select count(*) into v_hay from public.pedidos;
  if v_n is null or v_hay <> v_n then
    raise exception 'LIMPIEZA_CAMBIO: se confirmaron % pedido(s) y en la base hay %', coalesce(v_n::text, 'ninguno'), v_hay;
  end if;
end $limpiar$;

-- Lo que se va, tomado una sola vez (todas las filas de pedidos, que ya no pueden cambiar).
create temp table _lp_pedidos on commit drop as
  select id, cliente_id, cupon_id from public.pedidos;
create temp table _lp_variantes on commit drop as
  select distinct i.variante_id from public.pedido_items i
   where i.pedido_id in (select id from _lp_pedidos) and i.variante_id is not null;
create temp table _lp_puntos on commit drop as
  select m.cliente_id, sum(m.delta)::int as delta from public.movimientos_puntos m
   where m.pedido_id in (select id from _lp_pedidos) group by m.cliente_id;
create temp table _lp_saldos on commit drop as
  select s.id from public.saldos_a_favor s where s.pedido_origen_id in (select id from _lp_pedidos);
create temp table _lp_compensaciones on commit drop as
  select k.id from public.compensaciones k
   where k.pedido_id in (select id from _lp_pedidos) or k.saldo_id in (select id from _lp_saldos);
create temp table _lp_cupones on commit drop as
  select distinct cupon_id from _lp_pedidos where cupon_id is not null;

-- 2. Lo ligado a esos pedidos, de las hojas hacia los pedidos.
delete from public.compensacion_renglones
 where compensacion_id in (select id from _lp_compensaciones)
    or pedido_item_id in (select i.id from public.pedido_items i where i.pedido_id in (select id from _lp_pedidos));
delete from public.compensacion_cuentas where compensacion_id in (select id from _lp_compensaciones);
update public.devoluciones set compensacion_id = null
 where compensacion_id in (select id from _lp_compensaciones) or pedido_id in (select id from _lp_pedidos);
delete from public.compensaciones where id in (select id from _lp_compensaciones);
delete from public.devoluciones where pedido_id in (select id from _lp_pedidos);
delete from public.avisos where pedido_id in (select id from _lp_pedidos);
delete from public.comprobantes
 where pago_id in (select g.id from public.pagos g where g.pedido_id in (select id from _lp_pedidos));
delete from public.pedido_accesos where pedido_id in (select id from _lp_pedidos);
delete from public.codigos_acceso where pedido_id in (select id from _lp_pedidos);
delete from public.procesos_incidencias where pedido_id in (select id from _lp_pedidos);
do $limpiar$
begin
  if to_regclass('public.saldo_consumos') is not null then  -- 0046
    execute 'delete from public.saldo_consumos
              where pedido_id in (select id from _lp_pedidos) or saldo_id in (select id from _lp_saldos)';
  end if;
end $limpiar$;
delete from public.saldos_a_favor where id in (select id from _lp_saldos);
delete from public.movimientos_puntos where pedido_id in (select id from _lp_pedidos);
delete from public.pagos where pedido_id in (select id from _lp_pedidos);
-- Los renglones se van en cascada; los movimientos de inventario quedan con pedido_id en null.
delete from public.pedidos where id in (select id from _lp_pedidos);

-- 3. Lo que cuelga de ellos, recalculado.
update public.cuenta_puntos cp
   set puntos = cp.puntos - p.delta, actualizado_en = now()
  from _lp_puntos p
 where cp.cliente_id = p.cliente_id and p.delta <> 0;
-- usos_actuales solo cuenta pedidos: se recuenta contra los que quedan (ninguno; LIMPIEZA_CAMBIO lo asegura).
update public.cupones c
   set usos_actuales = (select count(*) from public.pedidos p where p.cupon_id = c.id)
 where c.id in (select cupon_id from _lp_cupones);
update public.inventario i
   set stock_reservado = d.esperado, actualizado_en = now()
  from public._descuadre_reservas((select coalesce(array_agg(variante_id), '{}') from _lp_variantes)) d
 where i.variante_id = d.variante_id;

-- 4. Los candados, otra vez puestos.
alter table public.pedidos enable trigger trg_impedir_borrado_pedidos;
alter table public.pagos enable trigger trg_impedir_borrado_pagos;
alter table public.comprobantes enable trigger trg_impedir_borrado_comprobantes;
alter table public.compensaciones enable trigger trg_impedir_borrado_compensaciones;
alter table public.devoluciones enable trigger trg_impedir_borrado_devoluciones;

do $limpiar$
declare
  v_quedan int;
  v_descuadre int;
  v_candados int;
begin
  select (select count(*) from public.pedidos)
       + (select count(*) from public.avisos where pedido_id is not null)
       + (select count(*) from public.saldos_a_favor where pedido_origen_id is not null)
       + (select count(*) from public.movimientos_puntos where pedido_id is not null)
    into v_quedan;
  -- Todas las variantes, no solo las de esos pedidos: sin pedidos, nada queda apartado.
  select count(*) into v_descuadre from public._descuadre_reservas();
  select count(*) into v_candados from pg_trigger
   where tgname like 'trg\_impedir\_borrado\_%' and not tgisinternal and tgenabled <> 'O';
  if v_quedan <> 0 or v_descuadre <> 0 or v_candados <> 0 then
    raise exception 'LIMPIEZA_INCOMPLETA: quedan % fila(s) de pedidos, % variante(s) con stock_reservado sin cuadrar y % candado(s) sin poner',
      v_quedan, v_descuadre, v_candados;
  end if;
end $limpiar$;

commit;
