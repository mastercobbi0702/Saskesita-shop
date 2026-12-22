-- Invariantes I1–I9 de «Pedido confiable» (spec pedido confiable §1.7). SOLO LECTURA.
-- Debe salir VACÍO. Cada fila es un pedido (o una variante, en I4) que rompe una regla:
-- es una tarea para revisar con la dueña, no algo que se borre.
-- I8 e I9 solo revisan lo creado desde el encendido (pedido_confiable.activado_en): el legado
-- anterior puede no cumplirlas. Con la tienda apagada no revisan nada. Las pruebas fijan su
-- propio corte con set_config('saskesita.invariantes_desde', '<instante>', false).
-- Se usa en el runbook (Pasos 7 y 8) y en la prueba de carga (PRUEBA_CARGA=1).
with desde as (
  select coalesce(nullif(current_setting('saskesita.invariantes_desde', true), '')::timestamptz,
                  (select (c.valor ->> 'activado_en')::timestamptz
                     from public.configuracion c where c.clave = 'pedido_confiable'),
                  'infinity'::timestamptz) as t
),
ronda_abierta as (
  select g.pedido_id,
         -- 0047 (B7-ter T1, D-d): el saldo de una preventa que cayó por no liquidarse (algún renglón
         -- 'no_liquidado' y ninguna preventa viva con saldo por pagar; el criterio de _preventa_caida, en
         -- línea para no depender de la 0047).
         g.concepto = 'saldo'
           and exists (select 1 from public.pedido_items i
                        where i.pedido_id = g.pedido_id and i.es_preventa and i.cancelacion_causa = 'no_liquidado')
           and not exists (select 1 from public.pedido_items i
                            where i.pedido_id = g.pedido_id and i.es_preventa and i.cancelado_en is null
                              and i.saldo_monto > 0) as saldo_caido
    from public.comprobantes co
    join public.pagos g on g.id = co.pago_id
   where co.estado_revision = 'en_revision' and g.estado = 'pendiente' and g.cerrado_en is null
     and g.concepto <> 'envio_extra' -- ese cargo nunca mueve al pedido a por_validar (0036)
)
-- I1: por_validar ⟺ hay un comprobante en revisión sobre un pago pendiente sin cerrar (el cargo
--     envio_extra no cuenta: su comprobante deja al pedido en preventa_anticipo).
--     0047 (B7-ter T1, D-d): salvo el saldo de una preventa caída en un pedido vivo (un mixto que siguió
--     con lo de existencia: pagado, en preparación, enviado…). El panel lo adjunta para registrarlo y
--     devolverlo, y _comprobantes_despues_insertar solo pasa a por_validar desde pendiente_pago o
--     preventa_anticipo: el pedido se queda como está mientras su ronda espera revisión. Esa ronda no
--     cuenta para «<estado> con un comprobante en revisión»; sí para que un por_validar tenga la suya.
select 'I1' as invariante, pe.numero as clave, 'por_validar sin comprobante en revisión' as detalle
  from public.pedidos pe
 where pe.estado = 'por_validar' and pe.id not in (select ra.pedido_id from ronda_abierta ra)
union all
select 'I1', pe.numero, pe.estado::text || ' con un comprobante en revisión'
  from public.pedidos pe
 where pe.estado not in ('por_validar', 'cancelado')
   and pe.id in (select ra.pedido_id from ronda_abierta ra where not ra.saldo_caido)
union all
-- I2: a lo sumo un pago inicial de transferencia y un pago de saldo pendientes por pedido.
select 'I2', pe.numero, count(*) || ' pagos ' || x.grupo || ' pendientes'
  from (select g.pedido_id,
               case when g.concepto = 'saldo' then 'de saldo' else 'iniciales de transferencia' end as grupo
          from public.pagos g
         where g.estado = 'pendiente' and g.cerrado_en is null
           and ((g.tipo = 'transferencia_manual' and g.concepto in ('completo', 'anticipo')) or g.concepto = 'saldo')) x
  join public.pedidos pe on pe.id = x.pedido_id
 group by pe.numero, x.grupo
having count(*) > 1
union all
-- I3: a lo sumo 3 comprobantes en revisión y 8 de la clienta por pago. Desde la 0047 (§2) el
--     panel adjunta sin el tope de 8: los de origen 'panel' no cuentan para ese tope.
select 'I3', pe.numero, 'pago ' || left(g.id::text, 8) || ': '
       || count(*) filter (where co.estado_revision = 'en_revision') || ' en revisión y '
       || count(*) filter (where co.origen is distinct from 'panel') || ' de la clienta'
  from public.comprobantes co
  join public.pagos g on g.id = co.pago_id
  join public.pedidos pe on pe.id = g.pedido_id
 group by pe.numero, g.id
having count(*) filter (where co.estado_revision = 'en_revision') > 3
    or count(*) filter (where co.origen is distinct from 'panel') > 8
union all
-- I4: stock_reservado = lo que sostienen los pedidos + las piezas apartadas.
select 'I4', d.variante_id::text, 'reservado ' || d.reservado || ', esperado ' || d.esperado
  from public._descuadre_reservas() d
union all
-- I5: con credito_devuelto, el pedido nunca se reactiva.
select 'I5', pe.numero, 'credito_devuelto y en ' || pe.estado::text
  from public.pedidos pe
 where pe.credito_devuelto and pe.estado <> 'cancelado'
union all
-- I6: ningún pedido cancelado por un proceso tenía un comprobante en revisión al cancelarse.
select 'I6', pe.numero, 'cancelado por ' || pe.cancelado_origen || ' con un comprobante en revisión'
  from public.pedidos pe
 where pe.estado = 'cancelado' and pe.cancelado_origen in ('plazo', 'preventa_vencida', 'sistema')
   and exists (select 1
                 from public.comprobantes co
                 join public.pagos g on g.id = co.pago_id
                where g.pedido_id = pe.id
                  and co.subido_en < pe.cancelado_en
                  and (co.revisado_en is null or co.revisado_en > pe.cancelado_en))
union all
-- I7: nada se devuelve dos veces (la bonificación va fuera de la bolsa).
-- 0048 (C/H5): la bonificación es su propia compensación (causa 'bonificacion'),
-- que _bolsa no cuenta; transferida suma igual en los dos lados (monto_transferir
-- = monto_de_pago), así que la comparación de abajo queda cuadrada sin cambiarla.
select 'I7', pe.numero, 'bolsa: bp ' || b.bp || ', bs ' || b.bs
  from public.pedidos pe
 cross join lateral public._bolsa(pe.id) b
 where b.bp < 0 or b.bs < 0
    or (select coalesce(sum(c.monto_transferir - c.monto_bonificacion), 0)
          from public.compensaciones c where c.pedido_id = pe.id and c.estado = 'transferido')
     > (select coalesce(sum(c.monto_de_pago), 0)
          from public.compensaciones c
         where c.pedido_id = pe.id and c.estado not in ('cancelada', 'sin_efecto', 'propuesta'))
union all
-- I8: nada pasa a logística con un renglón de preventa activo que no ha llegado.
select 'I8', pe.numero, pe.estado::text || ' con un renglón de preventa sin llegar'
  from public.pedidos pe, desde
 where pe.creado_en >= desde.t
   and pe.estado in ('en_preparacion', 'enviado', 'en_reparto', 'entregado')
   and exists (select 1 from public.pedido_items i
                where i.pedido_id = pe.id and i.es_preventa
                  and i.cancelado_en is null and i.llegada_registrada_en is null)
union all
-- I9: ninguna transferencia con monto > 0 queda aprobada sin un comprobante aceptado.
--     0048 (T14, §10.4 y §10.6): salvo la que se liquidó con lo que ya llegó en su ronda vigente
--     de «monto incompleto» (la más reciente con faltante, regla única de B3-bis T23): una
--     revocación parcial bajó el saldo y lo recibido (comprobantes.recibido) lo cubre. Es la
--     misma regla con la que _pagos_guarda deja aprobarla sin ronda abierta.
select 'I9', pe.numero, 'pago ' || left(g.id::text, 8) || ' aprobado sin comprobante aceptado'
  from public.pagos g
  join public.pedidos pe on pe.id = g.pedido_id, desde
 where g.creado_en >= desde.t
   and g.tipo = 'transferencia_manual' and g.estado = 'aprobado' and g.monto > 0
   and not exists (select 1 from public.comprobantes co
                    where co.pago_id = g.id and co.estado_revision = 'aceptado')
   and coalesce((select co.recibido from public.comprobantes co
                  where co.pago_id = g.id and co.estado_revision = 'rechazado' and co.faltante > 0
                  order by co.ronda desc, co.id desc
                  limit 1), 0) < g.monto
order by 1, 2;
