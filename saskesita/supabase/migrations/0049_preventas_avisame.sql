-- ============================================================================
-- Saskesita · 0049 · Preventas y «Avísame» (plan «antes de encender», B5)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo con su
-- sección; hay una sola redefinición de cada función, marcada con `-- 0049:`):
-- - D/H01 (T&C 6.12): la oferta por retraso solo termina cuando llega la pieza;
--   se quita «Sí viene, con fecha».
-- - B/PV-02 (T&C 6.1): con pedidos por llegar, la fecha estimada de una
--   preventa solo se mueve con «Cambiar fecha y avisar».
-- - bug:avisame-reactivar: «Avísame» también sale al reactivar el producto o
--   la variante, y al reponer como lo hace la dueña.
-- - B/PV-06 (T&C 6.9): plazo nuevo para liquidar una preventa cuando la clienta
--   no pudo pagar por una causa nuestra o por fuerza mayor.
-- Redefine (desde su definición vigente, copiada completa): las que cada
-- sección diga; la guarda de abajo pide las que el bloque toma de 0036, 0039
-- y 0040. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0049.sql
-- Guía: docs/runbooks/antes-de-encender.md §0049
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regprocedure('public._revertir_pena_preventa(uuid,date)') is null
     or to_regprocedure('public.descartar_oferta_retraso(uuid,text,text)') is null
     or to_regprocedure('public._avisame_por_inventario()') is null
     or to_regprocedure('public.cambiar_fecha_estimada(uuid,date,text)') is null then
    raise exception 'GUARDA_0049: faltan 0036/0039/0040';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0048.
  if to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])') is null then
    raise exception 'Falta la 0048 (registrar_bonificacion_pedido): aplícala antes';
  end if;
end $$;

-- ── H01 · la oferta por retraso solo termina con «ya llegó» (B5 T1; T&C 6.11 y 6.12) ──
-- «Si tu pieza llega antes de que elijas, la oferta termina» (6.12): la llegada es lo único
-- que la termina. Se quita «Sí viene, con fecha», que dejaba ocultarla sin que llegara.

-- 0049: el CHECK solo admite 'ya_llego'. NOT VALID primero (no recorre la tabla con el
-- candado tomado); se valida solo si no quedan filas viejas 'si_viene_con_fecha' (una base
-- local de corridas viejas puede traerlas). Las escrituras nuevas se revisan desde ya.
alter table public.compensaciones drop constraint if exists compensaciones_descarte_motivo_check;
alter table public.compensaciones add constraint compensaciones_descarte_motivo_check
  check (descarte_motivo = 'ya_llego') not valid;
do $$ begin
  if not exists (select 1 from public.compensaciones
                  where descarte_motivo is not null and descarte_motivo <> 'ya_llego') then
    alter table public.compensaciones validate constraint compensaciones_descarte_motivo_check;
  end if;
end $$;

-- [P administradora] «Ya llegó» solo descarta una propuesta cuya pieza ya se registró como
-- llegada. En la práctica, registrar_llegada ya la deja sin efecto (_ofertas_retraso_sin_efecto
-- con 'ya_llego'); aquí solo queda el camino idempotente.
-- Copiada completa de 0036 (no la redefine ninguna de 0037–0048).
create or replace function public.descartar_oferta_retraso(p_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c     public.compensaciones;
  -- 0049: sin v_hoy (solo lo usaba «sí viene, con fecha»).
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0049: el único motivo es 'ya_llego' (T&C 6.12).
  if p_motivo is distinct from 'ya_llego' or char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  select * into c from public.compensaciones where id = p_id;
  if not found or c.causa <> 'retraso' then raise exception 'OFERTA_NO_DESCARTABLE'; end if;
  perform 1 from public.pedidos where id = c.pedido_id for update;
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'sin_efecto' then
    return jsonb_build_object('ok', true, 'ya_descartada', true);
  end if;
  if c.estado <> 'propuesta' then raise exception 'OFERTA_NO_DESCARTABLE'; end if;

  -- 0049: sustituye a FECHA_NO_MOVIDA. Mientras una pieza viva de la oferta no tenga su
  -- llegada registrada, la oferta sigue en pie.
  if exists (select 1 from public.pedido_items i
              where i.id = any (c.pedido_item_ids) and i.cancelado_en is null
                and i.llegada_registrada_en is null) then
    raise exception 'LLEGADA_NO_REGISTRADA';
  end if;

  update public.compensaciones
     set estado = 'sin_efecto', descarte_motivo = p_motivo, nota = btrim(p_nota), actualizado_en = now()
   where id = p_id;
  delete from public.compensacion_renglones where compensacion_id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.descartar_oferta_retraso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.descartar_oferta_retraso(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
