-- ============================================================================
-- Reversa de 0052_corregir_envio.sql (diseño 2026-12-23, Parte 2).
-- Deja la base como estaba ANTES de la 0052:
-- - quita public.corregir_envio_pedido(uuid, jsonb, text);
-- - el comentario de pedidos.direccion_envio vuelve al de la 0001
--   (0001_schema.sql, copia literal).
-- Lo que la 0052 dejó en los datos se queda: las direcciones y los teléfonos ya
-- corregidos (así se entregan esos pedidos), sus filas CORREGIR_ENVIO de
-- auditoria_pedidos y los avisos envio_corregido. Con el código ya revertido,
-- un envio_corregido pendiente se descarta solo («sin_plantilla»).
-- Nada la detiene: es la última de la cadena. Orden: primero se revierte el
-- código y después esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0052
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

drop function if exists public.corregir_envio_pedido(uuid, jsonb, text);

comment on column public.pedidos.direccion_envio is 'Snapshot JSON de la dirección de envío (inmutable).';

notify pgrst, 'reload schema';
commit;
