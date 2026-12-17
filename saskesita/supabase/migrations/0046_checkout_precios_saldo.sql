-- ============================================================================
-- Saskesita · 0046 · Checkout, precios y saldo (plan «antes de encender», B2)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0046:`):
-- - A/H1 · PRECIO_CAMBIO: crear_pedido compara al centavo el precio, el
--   anticipo mínimo y los totales que vio la clienta (T&C 3.2: «no cambia»).
-- - A/H5 · TELEFONO_REQUERIDO: con contra entrega el WhatsApp (10 dígitos de
--   México) es obligatorio, con la tienda encendida.
-- - A/H13 · PAIS_ORIGEN_REQUERIDO: un producto no se guarda como activo sin
--   país de origen, con la tienda encendida (trg_productos_pais_activo).
-- - D/H03 · El saldo a favor usado en un pedido queda anotado por fila en
--   saldo_consumos; al cancelar, vencer o compensar se repone a la MISMA fila
--   con su caducidad (el que no caducaba sigue sin caducar; el que tenía fecha
--   la conserva, con piso de hoy + 30 días).
-- - FX-02 · mantenimiento_diario pasa a 'expirado' el saldo vencido.
-- Redefine (desde su definición vigente, copiada completa): crear_pedido
-- (0040), reponer_credito_pedido (0034), _caida_total, _cancelar_pedido_interno,
-- _emitir_credito, _aplicar_eleccion y mantenimiento_diario (0036).
-- crear_pedido NO recibe grants nuevos para anon ni authenticated: los quita
-- el activar de la 0036. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0046.sql
-- Guía: docs/runbooks/antes-de-encender.md §0046
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Las funciones que este bloque redefine o usa.
  if to_regprocedure('public.crear_pedido(jsonb)') is null then
    raise exception 'Falta crear_pedido (0040): aplícala antes';
  end if;
  if to_regprocedure('public._apartar_preventas(jsonb,text,text)') is null then
    raise exception 'Falta _apartar_preventas (0040): aplícala antes';
  end if;
  if to_regprocedure('public.reponer_credito_pedido(uuid)') is null then
    raise exception 'Falta reponer_credito_pedido (0034): aplícala antes';
  end if;
  if to_regprocedure('public._caida_total(uuid,text,text)') is null then
    raise exception 'Falta _caida_total (0036): aplícala antes';
  end if;
  if to_regprocedure('public._cancelar_pedido_interno(uuid,text,text)') is null then
    raise exception 'Falta _cancelar_pedido_interno (0036): aplícala antes';
  end if;
  if to_regprocedure('public._emitir_credito(uuid)') is null then
    raise exception 'Falta _emitir_credito (0036): aplícala antes';
  end if;
  if to_regprocedure('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)') is null then
    raise exception 'Falta _aplicar_eleccion (0036): aplícala antes';
  end if;
  if to_regprocedure('public.mantenimiento_diario()') is null then
    raise exception 'Falta mantenimiento_diario (0036): aplícala antes';
  end if;
  if to_regprocedure('public._config(text)') is null then
    raise exception 'Falta _config (0036): aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0045.
  if to_regprocedure('public.soy_personal()') is null then
    raise exception 'Falta la 0045 (soy_personal): aplícala antes';
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
