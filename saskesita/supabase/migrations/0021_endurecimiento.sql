-- ============================================================================
-- Saskesita · 0021 · Endurecimiento (SEC-6.2: search_path en SECURITY DEFINER)
-- ----------------------------------------------------------------------------
-- Endurecimiento 6.2: las funciones SECURITY DEFINER deben fijar un search_path
-- DETERMINISTA para no resolver objetos contra un esquema controlado por el
-- llamante (riesgo de "search_path hijacking"). Aquí recreamos `es_admin()` con
-- `set search_path = ''` y referencias TOTALMENTE calificadas (public.*, auth.*),
-- de modo que la función deje de depender del search_path de la sesión.
--
-- Solo se toca `es_admin()`. `crear_pedido` ya fija `search_path = public` y las
-- demás funciones quedan fuera de alcance (reescribirlas es riesgoso). Los GRANTs
-- ya establecidos en 0010 (revoke de anon/public, grant a authenticated) se
-- mantienen: `create or replace` conserva privilegios, no los reescribimos.
--
-- Idempotente: `create or replace function` se puede reaplicar sin efectos.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ¿El usuario actual es administrador activo? (SECURITY DEFINER: ignora RLS)
-- search_path = '' + referencias calificadas para evitar hijacking de esquema.
-- ----------------------------------------------------------------------------
create or replace function public.es_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.usuarios_admin ua
    where ua.auth_user_id = auth.uid() and ua.activo = true
  );
$$;
