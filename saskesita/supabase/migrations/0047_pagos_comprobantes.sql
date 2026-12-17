-- ============================================================================
-- Saskesita · 0047 · Pagos por transferencia y comprobantes (plan «antes de
-- encender», B3)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0047:`):
-- - §1 · A/H3 (cimientos de «sin intentos», T&C 4.5): la marca «Me escribió a
--   tiempo» (pagos.clienta_escribio_en, D3), la espera tras el último rechazo
--   antes de cancelar sola (plazos.sin_intentos_espera_horas = 72, D2) y
--   _pago_sin_subida, que dice si la clienta ya no puede subir otro
--   comprobante a ese pago.
-- version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0047.sql
-- Guía: docs/runbooks/antes-de-encender.md §0047
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if public.version_esquema() < 36 then
    raise exception 'Falta la 0036 (version_esquema >= 36): aplícala antes';
  end if;
  -- La premisa de los avisos de pedido (0039 la renombró): B3 la redefine.
  if to_regprocedure('public._premisa_aviso_pedido(public.avisos)') is null then
    raise exception 'Falta _premisa_aviso_pedido (0039): aplícala antes';
  end if;
  if to_regprocedure('public._plazo(text)') is null then
    raise exception 'Falta _plazo (0036): aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0046.
  if to_regclass('public.saldo_consumos') is null then
    raise exception 'Falta la 0046 (saldo_consumos): aplícala antes';
  end if;
end $$;

-- >>> 0047 §1 · Marca, espera y _pago_sin_subida (A/H3)
-- La marca «Me escribió a tiempo» (D3): hora del mensaje de la clienta, anterior
-- al plazo. Con ella el pedido no se cancela solo. La pone el panel con
-- registrar_clienta_escribio (§3); nace null.
alter table public.pagos add column if not exists clienta_escribio_en timestamptz;
comment on column public.pagos.clienta_escribio_en is
  'Marca «Me escribió a tiempo» (0047, D3): hora en que la clienta escribió antes del plazo; con ella no se cancela sola.';

-- D2: tras el último rechazo la tienda espera 72 h más antes de cancelar sola.
-- No pisa un valor ya ajustado. Todo uso lleva coalesce(…, 72): _plazo da null
-- si falta la clave.
update public.configuracion
   set valor = valor || '{"sin_intentos_espera_horas": 72}'::jsonb
 where clave = 'plazos' and not (valor ? 'sin_intentos_espera_horas');

-- ¿La clienta ya no puede subir otro comprobante a este pago? Espejo del
-- LIMITE_COMPROBANTES de _pago_subible (0036): 8 comprobantes en total, o 3
-- rondas rechazadas que no son «monto incompleto». Sin la clave en plazos,
-- _pago_subible no pone límite; aquí lo mismo da false.
create or replace function public._pago_sin_subida(p_pago_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           count(*) >= public._plazo('max_comprobantes')
           or count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                                and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto')
              >= public._plazo('max_rechazos'),
           false)
    from public.comprobantes c
   where c.pago_id = p_pago_id;
$$;
revoke all on function public._pago_sin_subida(uuid) from public, anon, authenticated, service_role;
-- <<< 0047 §1

notify pgrst, 'reload schema';
commit;
