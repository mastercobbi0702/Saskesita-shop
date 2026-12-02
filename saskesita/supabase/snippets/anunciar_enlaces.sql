-- 0036 · Anunciar el enlace privado a los pedidos abiertos (spec §11, Paso 6).
-- Solo si hay pedidos REALES abiertos de antes del encendido. Lo corre la usuaria en el
-- SQL Editor de producción DESPUÉS de 0036_activar.sql.
--
-- Antes de correrlo:
--   1. Elige el corte (fecha y hora desde la que se crearon los pedidos a anunciar).
--   2. Con la consulta de vista previa del runbook (Paso 6), apunta los números de los
--      pedidos de DEMOSTRACIÓN: esos no reciben correo.
--   3. Edita las dos líneas marcadas «EDITA» y corre todo el archivo.
-- Es idempotente: con el mismo corte, repetirlo no duplica correos.

do $$
declare
  v_corte   timestamptz := null;   -- EDITA: p. ej. '2026-12-05 00:00:00-06'
  v_excluir text[]      := '{}';   -- EDITA: números de demostración, p. ej. '{SK-01001,SK-01002}'
  v_n       int;
  v_desc    int;
begin
  if v_corte is null then
    raise exception 'FALTA_CORTE: escribe la fecha de corte en v_corte (línea marcada EDITA)';
  end if;
  if not coalesce((public._config('pedido_confiable') ->> 'activo')::boolean, false) then
    raise exception 'TIENDA_APAGADA: corre antes 0036_activar.sql (con la tienda apagada los avisos nacen descartados)';
  end if;

  v_n := public.anunciar_enlaces_pedidos_abiertos(v_corte);

  -- Misma transacción: el job de avisos nunca ve los de demostración pendientes.
  update public.avisos a
     set descartado_en = now(), ultimo_error = 'demostracion'
   where a.tipo = 'enlace_pedido'
     and a.enviado_en is null and a.descartado_en is null
     and a.clave_idem = 'seg:' || a.pedido_id || ':enlace_pedido:' || floor(extract(epoch from v_corte))::bigint
     and a.pedido_id in (select pe.id from public.pedidos pe where pe.numero = any (v_excluir));
  get diagnostics v_desc = row_count;

  -- 3c cuenta solo los que encoló ahora: con el mismo corte, la segunda corrida da 0.
  raise notice 'Enlaces encolados ahora: %. Descartados por demostración: %.', v_n, v_desc;
end $$;

-- Informe (la última consulta): cómo quedaron los enlaces de este anuncio.
select pe.numero, pe.estado, a.creado_en, a.enviado_en, a.descartado_en, a.ultimo_error
  from public.avisos a
  join public.pedidos pe on pe.id = a.pedido_id
 where a.tipo = 'enlace_pedido' and a.clave_idem like 'seg:%:enlace_pedido:%'
 order by a.creado_en desc
 limit 200;
