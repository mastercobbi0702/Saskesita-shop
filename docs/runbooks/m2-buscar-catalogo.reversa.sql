-- ============================================================================
-- Reversa de M2 · buscar_catalogo (fase 7b)
-- ----------------------------------------------------------------------------
-- En producción: SOLO con el código anterior ya publicado (primero se revierte
-- el PR). En local sirve para volver a aplicar M2 desde cero.
-- Si M3 está aplicada, basta con esto: M3 redefine la misma función.
-- ============================================================================
begin;
set local lock_timeout = '5s';
drop function if exists public.buscar_catalogo(jsonb);
notify pgrst, 'reload schema';
commit;
