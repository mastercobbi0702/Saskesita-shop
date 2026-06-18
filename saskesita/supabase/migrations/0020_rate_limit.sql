-- ============================================================================
-- Saskesita · 0020 · Rate limiting de aplicación en la BD (SEC-6.7)
-- ----------------------------------------------------------------------------
-- En serverless (Vercel) NO hay estado en memoria compartido entre invocaciones:
-- un contador por proceso es inútil porque cada request puede caer en un lambda
-- distinto. La fuente de verdad compartida es la BD. Esta migración añade un
-- limitador por VENTANA FIJA ("fixed window"):
--
--   1) Tabla `rate_limits` con (clave, ventana_inicio) como PK. Cada clave
--      (p. ej. "login:1.2.3.4") tiene una fila por ventana temporal y su conteo.
--   2) Función `consumir_rate_limit(clave, max, ventana_seg)` ATÓMICA: redondea
--      `now()` al inicio de la ventana, hace UPSERT incrementando el conteo en la
--      MISMA sentencia (insert ... on conflict do update) y devuelve si el conteo
--      resultante sigue dentro del límite. Al ser una sola sentencia es segura
--      ante concurrencia sin locks explícitos.
--   3) SECURITY DEFINER + `search_path` vacío: la tabla tiene RLS sin políticas
--      para anon/authenticated, así que NADIE la lee/escribe directo; solo se
--      toca a través de la función, cuyo EXECUTE sí se concede.
--
-- Idempotente (create table/function if not exists / or replace, revoke+grant).
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Tabla del contador por ventana fija
-- ----------------------------------------------------------------------------
create table if not exists public.rate_limits (
  clave           text        not null,
  ventana_inicio  timestamptz not null,
  conteo          int         not null default 0,
  primary key (clave, ventana_inicio)
);

-- RLS ACTIVA SIN POLÍTICAS: bloquea todo acceso directo de anon/authenticated.
-- El único camino a esta tabla es la función SECURITY DEFINER de abajo.
alter table public.rate_limits enable row level security;

-- ----------------------------------------------------------------------------
-- 2) Función atómica para consumir una unidad del límite
-- ----------------------------------------------------------------------------
-- Devuelve TRUE si el consumo está PERMITIDO (conteo de la ventana <= max),
-- FALSE si se excedió. El llamador decide qué hacer ante FALSE.
create or replace function public.consumir_rate_limit(
  p_clave text,
  p_max int,
  p_ventana_seg int
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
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

  return v_conteo <= p_max;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3) Privilegios: solo se concede EXECUTE de la función a anon/authenticated.
-- ----------------------------------------------------------------------------
revoke all on function public.consumir_rate_limit(text, int, int)
  from public, anon, authenticated;
grant execute on function public.consumir_rate_limit(text, int, int)
  to anon, authenticated;
