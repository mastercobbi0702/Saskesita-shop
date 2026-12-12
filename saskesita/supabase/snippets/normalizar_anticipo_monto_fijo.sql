-- Reversa de la tienda web (runbook «Reversa · Tienda», punto 3; spec §11).
-- El formulario viejo de productos solo guarda anticipo de 30, 50 o 100 % y el carrito
-- viejo muestra 100 % si no hay porcentaje. Este archivo pasa cada preventa con monto fijo
-- (o con un porcentaje que el panel viejo no conoce) al porcentaje permitido inmediato
-- superior, para nunca cobrar de anticipo menos que el mínimo que pedía la ficha.
-- No toca los pedidos ya hechos (su anticipo quedó guardado en cada renglón).
-- shortcut: calcula el porcentaje con precio_base, no con el precio de cada variante;
-- si una variante cuesta distinto, el porcentaje puede quedar un escalón arriba o abajo
-- para esa variante. Revisa la tabla que devuelve antes de reabrir la venta.
-- Corre UNA vez, después de 0036_desactivar.sql. La tabla que devuelve es el informe.

update public.productos p
   set anticipo_pct = case
                        when x.pct is null then 100
                        when x.pct <= 30 then 30
                        when x.pct <= 50 then 50
                        else 100
                      end,
       anticipo_minimo_monto = null
  from (select q.id,
               case when q.anticipo_minimo_monto is not null
                    then ceil(100 * q.anticipo_minimo_monto / nullif(q.precio_base, 0))
                    else q.anticipo_pct
               end as pct,
               q.anticipo_pct as pct_antes,
               q.anticipo_minimo_monto as monto_antes
          from public.productos q
         where q.es_preventa
           and (q.anticipo_minimo_monto is not null or q.anticipo_pct not in (30, 50, 100))) x
 where p.id = x.id
returning p.id, p.nombre, p.precio_base, x.pct_antes, x.monto_antes, p.anticipo_pct as anticipo_pct_nuevo;
