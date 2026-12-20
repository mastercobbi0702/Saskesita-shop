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
-- - §2 · Compuerta del Aviso de privacidad (T7; D/H07, E/P-14, D9 y D10):
--   pendientes_aviso_privacidad(p_respaldo_con_datos), nueva y de solo lectura,
--   dice qué le falta al aviso publicado (`legal_aviso_privacidad`) para
--   encender: que exista (sin él la tienda muestra el aviso viejo, que dice que
--   no hay cookies y promete «Backups»), que no tenga corchetes del borrador,
--   que diga «Vigente desde el {fecha}» con la fecha que citan los Términos
--   vigentes (cláusula 15.1) y que no prometa copias de seguridad mientras el
--   respaldo con datos no exista (#83). La usan supabase/snippets/0036_activar.sql
--   (compuerta `aviso_privacidad`) y /panel/legales.
-- Redefine (desde su definición vigente, copiada completa): suscribir_boletin
-- (0024). Nuevas: baja_boletin y pendientes_aviso_privacidad. Usa sin
-- redefinir: _solo_servidor y _config (0036). version_esquema() sigue en 36.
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

-- ── §2 · Compuerta del Aviso de privacidad (B6 T7) ──────────────────────────

-- Qué le falta al Aviso de privacidad publicado para encender la tienda. Devuelve
-- '{}' si está listo; cada falta lleva el prefijo `aviso_privacidad: ` (así la
-- junta 0036_activar.sql con las demás). Con p_respaldo_con_datos => true deja
-- pasar la línea de copias de seguridad (D10: cuando el #83 esté activo).
-- Los corchetes se revisan con el mismo criterio que los Términos en el encendido
-- y que pendientesDelBorrador (src/lib/config/fase3.ts). La fecha se compara con
-- mayúsculas y espacios normalizados (un salto de línea no la cambia).
-- B7 T0 (6): la fecha se compara sobre el texto sin el mini-formato del panel
-- (src/lib/legales/formato.ts: negritas `**`, subtítulos `## ` y viñetas `- `), en el
-- aviso y en los Términos. Cada falta dice en palabras qué falta y qué hacer, sin
-- referencias internas: la lee la dueña en /panel/legales.
create or replace function public.pendientes_aviso_privacidad(p_respaldo_con_datos boolean default false)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Sin espacios ni saltos de línea en las orillas: un aviso de puros blancos no está publicado.
  v_aviso    text := btrim(coalesce(public._config('legal_aviso_privacidad') ->> 'contenido', ''), E' \t\r\n');
  v_plano    text;  -- 0050 (B7 T0, 6): el aviso sin el mini-formato del panel
  v_terminos text;
  v_fecha    text;
  v_pend     text;
  v_faltan   text[] := '{}';
begin
  if v_aviso = '' then
    return array['aviso_privacidad: falta publicar el aviso nuevo: pégalo en Textos legales → Aviso de Privacidad y guárdalo (mientras, la tienda muestra el aviso viejo)'];
  end if;

  select m[1] into v_pend
    from regexp_matches(v_aviso, '\[[^\]\n]{1,200}\]?', 'g') as m
   where m[1] ~ '[A-ZÁÉÍÓÚÜÑ]{3,}'
      or m[1] ~* 'abogad|dueñ|variante|validar|b[oó]rr|se quita|criterio'
   limit 1;
  if v_pend is not null then
    v_faltan := array_append(v_faltan, 'aviso_privacidad: tiene texto entre corchetes del borrador: '
                                       || left(v_pend, 60) || '. Cámbialo por el texto final o bórralo y guárdalo');
  end if;

  -- Los Términos vigentes: mismo orden que la compuerta `terminos` de 0036_activar.sql.
  select t.texto into v_terminos
    from public.terminos_versiones t
   order by t.publicado_en desc, string_to_array(t.version, '.')::int[] desc
   limit 1;
  -- Cláusula 15.1: «…conforme a nuestro Aviso de privacidad, versión del 15 de enero de 2027.»
  v_fecha := substring(regexp_replace(lower(replace(coalesce(v_terminos, ''), '**', '')), '\s+', ' ', 'g')
                       from 'aviso de privacidad,? versión del ([0-9]{1,2} de [a-z]+ de [0-9]{4})');
  -- 0050 (B7 T0, 6): sin negritas y sin las marcas de subtítulo y viñeta al inicio de cada línea.
  v_plano := regexp_replace(replace(v_aviso, '**', ''), '^[ \t]*(##|-)[ \t]+', '', 'gn');
  if v_fecha is null then
    v_faltan := array_append(v_faltan, 'aviso_privacidad: los Términos vigentes no dicen la fecha del Aviso de privacidad '
                                       || '(cláusula 15.1): antes de encender hay que publicar los Términos con esa fecha');
  elsif strpos(regexp_replace(lower(v_plano), '\s+', ' ', 'g'), 'vigente desde el ' || v_fecha) = 0 then
    v_faltan := array_append(v_faltan,
      'aviso_privacidad: debe decir «Vigente desde el ' || v_fecha || '», la fecha que citan los Términos: '
      || 'corrige la fecha del aviso y guárdalo');
  end if;

  -- E/P-14: «un documento que lo respalde» no es un respaldo (\m y \M: palabra completa).
  if not coalesce(p_respaldo_con_datos, false)
     and v_aviso ~* '\mcopias? de seguridad\M|\mbackups?\M|\mrespaldos?\M' then
    v_faltan := array_append(v_faltan,
      'aviso_privacidad: menciona copias de seguridad (o respaldos) y la tienda todavía no guarda copias de los '
      || 'datos: quita esa línea del aviso y guárdalo');
  end if;

  return v_faltan;
end;
$$;
-- La lee /panel/legales con la sesión de la administradora; el anónimo no.
revoke all on function public.pendientes_aviso_privacidad(boolean) from public, anon, authenticated, service_role;
grant execute on function public.pendientes_aviso_privacidad(boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
