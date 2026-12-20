-- ============================================================================
-- Saskesita · 0050 · Privacidad: boletín y compuerta del Aviso de privacidad
-- (plan «antes de encender», bloque B6)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo con su
-- sección; hay una sola redefinición de cada función, marcada con `-- 0050:`):
-- - §1 · Boletín (T1; E/P-07, inv:faltantes/FX-09/5 y la auditoría «RPC
--   públicas sin rate limit»):
--   - cada suscriptora tiene su `baja_token` (uuid único), para el enlace
--     «Darme de baja» de cada boletín (Aviso de privacidad: «Boletín: hasta que
--     te das de baja»);
--   - suscribir_boletin ya no la llama el anónimo ni la cliente (cualquiera
--     podía apuntar correos ajenos, sin origen ni límite): solo el servidor, que
--     pone los límites y la regla S21 (sin la tienda encendida no se recogen
--     correos). También rechaza correos de más de 254 caracteres;
--   - baja_boletin(token), nueva y solo del servidor: borra el correo (D2, no lo
--     deja inactivo) y devuelve si había algo que borrar. Mismo patrón que
--     baja_avisame (0039).
--   Las políticas de `suscriptores` (solo la administradora lee y borra) y los
--   revokes de la tabla ya están en la 0045 §1b: aquí no se repiten.
-- Redefine (desde su definición vigente, copiada completa): suscribir_boletin
-- (0024). Nuevas: baja_boletin. Usa sin redefinir: _solo_servidor (0036).
-- version_esquema() sigue en 36.
--
-- Al agregar la columna con `default gen_random_uuid()` (volátil), Postgres
-- reescribe la tabla y cada fila existente recibe su propio token.
--
-- Reversa: supabase/reversa/reversa-0050.sql
-- Guía: docs/runbooks/antes-de-encender.md §0050
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regclass('public.suscriptores') is null
     or to_regprocedure('public.suscribir_boletin(text)') is null then
    raise exception 'GUARDA_0050: falta el boletín de la 0024 (suscriptores, suscribir_boletin)';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0049 y el candado de servidor de la 0036.
  if to_regprocedure('public.dar_plazo_nuevo_preventa(uuid,text,text)') is null
     or to_regprocedure('public._solo_servidor()') is null then
    raise exception 'Falta la 0049 (dar_plazo_nuevo_preventa) o _solo_servidor (0036): aplícalas antes';
  end if;
end $$;

-- ── §1 · Boletín: token de baja, alta y baja solo del servidor (B6 T1) ──────

-- 0050: el token del enlace «Darme de baja». Volátil: cada fila existente recibe el suyo.
alter table public.suscriptores
  add column if not exists baja_token uuid not null default gen_random_uuid();
create unique index if not exists suscriptores_baja_token_key
  on public.suscriptores (baja_token);
comment on column public.suscriptores.baja_token is
  'Token del enlace «Darme de baja» de cada boletín (baja_boletin). Único; se renueva si la persona se suscribe de nuevo tras darse de baja.';

-- Alta del boletín: valida el correo, lo normaliza e inserta de forma
-- idempotente (reactiva si ya existía, con el mismo token). Devuelve 'ok' o
-- 'invalido'. Solo el servidor (la acción del pie, con sus límites y la S21).
create or replace function public.suscribir_boletin(p_email text)
returns text
language plpgsql
volatile                                   -- 0050: explícita
security definer
set search_path = ''                       -- 0050: antes `public`; todo va calificado
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform public._solo_servidor();         -- 0050: solo el servidor
  -- 0050: más de 254 caracteres tampoco es un correo (RFC 5321).
  if length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalido';
  end if;
  insert into public.suscriptores (email) values (v_email)
  on conflict (email) do update set activo = true;
  return 'ok';
end;
$$;
-- 0050: antes anon y authenticated; ahora solo service_role.
revoke all on function public.suscribir_boletin(text) from public, anon, authenticated;
grant execute on function public.suscribir_boletin(text) to service_role;

-- Baja desde el enlace del boletín: borra el correo (D2) y devuelve si había
-- algo que borrar. Mismo patrón que baja_avisame (0039).
create or replace function public.baja_boletin(p_token uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public._solo_servidor();
  delete from public.suscriptores where baja_token = p_token;
  return found;
end;
$$;
revoke all on function public.baja_boletin(uuid) from public, anon, authenticated;
grant execute on function public.baja_boletin(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
