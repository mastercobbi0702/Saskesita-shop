-- ============================================================================
-- Reversa de 0050_privacidad_boletin_encendido.sql (plan «antes de encender», B6).
-- Deja la base como estaba ANTES de la 0050:
-- - suscribir_boletin vuelve a su definición de la 0024 (0024_newsletter.sql
--   31-47, copia literal), con los permisos que tenía: la ejecutan anon,
--   authenticated y service_role (los de la 0024 más el que le daban los
--   privilegios por omisión del esquema). El pie viejo la llama como anónimo.
-- - Quita lo que la 0050 creó: baja_boletin(uuid) y
--   pendientes_aviso_privacidad(boolean) (§1 y §2), el índice
--   suscriptores_baja_token_key y la columna suscriptores.baja_token.
-- - No toca las políticas de `suscriptores` (suscriptores_lee_administradora y
--   suscriptores_borra_administradora son de la 0045 §1b) ni sus revokes.
-- Lo que la 0050 dejó en los datos se queda: las filas del boletín (pierden su
-- token: los enlaces «Darme de baja» que ya salieron dejan de servir, y si la
-- 0050 se vuelve a aplicar cada fila recibe uno nuevo; hay que descargar la
-- lista otra vez).
-- Sin la 0050, 0036_activar.sql bloquea el encendido con «aviso_privacidad: falta
-- aplicar la migración 0050».
-- No hay nada que la detenga: es la última de la cadena y no deja datos que las
-- funciones de antes cuenten mal. Orden: primero se revierte el código y después
-- esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0050
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- §2 · La compuerta del Aviso de privacidad (B6 T7).
drop function if exists public.pendientes_aviso_privacidad(boolean);

-- §1 · Boletín (B6 T1): la baja desde el enlace, el token y su índice.
drop function if exists public.baja_boletin(uuid);
drop index if exists public.suscriptores_baja_token_key;
alter table public.suscriptores drop column if exists baja_token;

-- suscribir_boletin, como en la 0024 (copia literal).
create or replace function public.suscribir_boletin(p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalido';
  end if;
  insert into suscriptores (email) values (v_email)
  on conflict (email) do update set activo = true;
  return 'ok';
end;
$$;

-- Los permisos de antes de la 0050, en el mismo orden (los de la 0024 y el de
-- service_role, que venía de los privilegios por omisión del esquema).
revoke all on function public.suscribir_boletin(text) from public, anon, authenticated, service_role;
grant execute on function public.suscribir_boletin(text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
