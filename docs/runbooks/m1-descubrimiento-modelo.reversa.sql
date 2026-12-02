-- ============================================================================
-- Reversa de M1 · descubrimiento_modelo (fase 7a)
-- ----------------------------------------------------------------------------
-- En producción: SOLO con el código anterior ya publicado (primero se revierte
-- el PR) y después de exportar lo capturado (guía m1-descubrimiento-modelo.md,
-- sección 7). En local sirve para volver a aplicar M1 desde cero.
-- Nunca CASCADE: si algo más depende de estos objetos, falla y no cambia nada.
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.productos
  drop column if exists busqueda,
  drop column if exists destacado_portada,
  drop column if exists fabricante_id,
  drop column if exists franquicia_id,
  drop column if exists escala,
  drop column if exists altura_cm,
  drop column if exists material;
-- pais_origen NO se quita aquí: también es de la expand 0036 (fase 3).
-- Solo si M0 (consulta 1f de la guía) mostró que NO existía antes de M1 y la
-- fase 3 todavía no se aplicó, quítala aparte:
--   alter table public.productos drop column if exists pais_origen;

drop table if exists public.franquicias;
drop table if exists public.fabricantes;
drop function if exists public.normalizar_busqueda(text);
-- La extensión unaccent se deja instalada: no estorba y la usará M2.
commit;
