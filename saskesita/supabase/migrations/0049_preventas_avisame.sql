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

notify pgrst, 'reload schema';
commit;
