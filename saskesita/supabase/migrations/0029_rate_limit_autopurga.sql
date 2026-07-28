-- ============================================================================
-- 0029 · C-019: la tabla `rate_limits` crecía sin acotar (no purgaba las
--        ventanas viejas del propio control de seguridad).
-- ============================================================================
-- FIX: la RPC `consumir_rate_limit` borra, en la misma llamada, las ventanas
-- ANTERIORES de la MISMA clave. Así la tabla queda acotada a ~una fila por clave
-- activa (la ventana en curso), sin necesidad de un cron aparte. El DELETE es
-- barato: filtra por (clave, ventana_inicio) que es justo la PK.
-- Cuerpo idéntico al de 0020 salvo el DELETE añadido.
-- ============================================================================

create or replace function public.consumir_rate_limit(p_clave text, p_max integer, p_ventana_seg integer)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_inicio  timestamptz;
  v_conteo  int;
begin
  -- Inicio de la ventana fija: redondea el epoch actual hacia abajo al múltiplo
  -- de `p_ventana_seg`. Todas las requests del mismo intervalo comparten fila.
  v_inicio := to_timestamp(
    floor(extract(epoch from now()) / p_ventana_seg) * p_ventana_seg
  );

  -- UPSERT atómico: inserta la fila con conteo 1 o incrementa la existente, y
  -- devuelve el conteo resultante. Una sola sentencia → seguro ante concurrencia.
  insert into public.rate_limits (clave, ventana_inicio, conteo)
  values (p_clave, v_inicio, 1)
  on conflict (clave, ventana_inicio)
  do update set conteo = public.rate_limits.conteo + 1
  returning conteo into v_conteo;

  -- C-019: autopurga. Borra las ventanas viejas de ESTA clave (todo lo anterior
  -- a la ventana en curso), acotando la tabla sin un job externo.
  delete from public.rate_limits
   where clave = p_clave and ventana_inicio < v_inicio;

  return v_conteo <= p_max;
end;
$function$;
