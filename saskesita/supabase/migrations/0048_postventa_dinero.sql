-- ============================================================================
-- Saskesita · 0048 · Postventa y dinero (plan «antes de encender», B4)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0048:`):
-- - §1 · Objetos nuevos: columnas pedidos.regreso_pendiente_desde y
--   pedidos.existencia_entregada_en; descuento por daño en devoluciones
--   (descuento_dano, descuento_motivo, fotos_dano); bonificación aparte en
--   compensaciones (causa «bonificacion», bonificacion_supuesto); motivo de
--   rechazo «no_procede»; clave de configuración «devoluciones» (tope del
--   descuento, D1) y bucket privado «devoluciones» para las fotos del daño.
-- - §2 · Inventario (FX-06, P9): ajustar_inventario no recorta en silencio y
--   la bitácora guarda lo que de verdad se aplicó (D14). Cancelar en camino ya
--   no repone: se repone al registrar que el paquete volvió o no volvió
--   (registrar_regreso_paquete, paquetes_por_volver; D11).
-- - §3 · C/H17: cancelar_pedido_panel con causas cerradas (D9); en camino
--   solo la administradora; la nota interna nunca llega al correo; paquete
--   perdido con reembolso (D10).
-- - §4 · C/H3 y C/H8: recibir una devolución con descuento por daño
--   demostrable con fotos (D1, D2, D4, D5, D6); rechazo con «no_procede» y
--   regreso de las piezas a cargo de la tienda (D3); devolver la existencia
--   de un pedido mixto atrasado (existencia_entregada_en, D12, D13).
-- - §5 · C/H5: la bonificación es un pago aparte, fuera de la bolsa, de al
--   menos el 20 % y como máximo el 100 % de lo pagado (D8).
-- - §9 · C/H9 y C/H10: los correos de cancelación dicen el saldo devuelto y
--   hasta cuándo vale (_render_aviso_pedido, saldos_devueltos).
-- Redefine (desde su definición vigente, copiada completa): ajustar_inventario
-- (0005), cancelar_pedido (0034), _bolsa, _compensaciones_tope,
-- solicitar_devolucion, confirmar_recibido, registrar_devolucion_panel,
-- marcar_devolucion_recibida, rechazar_devolucion, _mi_pedido_cancelacion
-- (0036) y _render_aviso_pedido (0036, renombrada en la 0039).
-- cancelar_pedido_panel cambia de firma (gana p_nota_interna) y
-- registrar_bonificacion se borra. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0048.sql
-- Guía: docs/runbooks/antes-de-encender.md §0048
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if public.version_esquema() < 36 then
    raise exception 'Falta la 0036 (version_esquema >= 36): aplícala antes';
  end if;
  -- El render de los avisos de pedido (0039 la renombró): §9 la redefine.
  if to_regprocedure('public._render_aviso_pedido(public.avisos)') is null then
    raise exception 'Falta _render_aviso_pedido (0039): aplícala antes';
  end if;
  -- La fila de preventas (0040): cancelar y devolver no la rompen.
  if to_regprocedure('public.repartir_fila(uuid,boolean,integer,text)') is null then
    raise exception 'Falta repartir_fila (0040): aplícala antes';
  end if;
  -- Las funciones que este bloque redefine con la misma firma.
  if to_regprocedure('public.ajustar_inventario(uuid,integer,text,text)') is null then
    raise exception 'Falta ajustar_inventario (0005): aplícala antes';
  end if;
  if to_regprocedure('public.cancelar_pedido(uuid,text)') is null then
    raise exception 'Falta cancelar_pedido (0034): aplícala antes';
  end if;
  if to_regprocedure('public._bolsa(uuid)') is null then
    raise exception 'Falta _bolsa (0036): aplícala antes';
  end if;
  if to_regprocedure('public._compensaciones_tope()') is null then
    raise exception 'Falta _compensaciones_tope (0036): aplícala antes';
  end if;
  if to_regprocedure('public.solicitar_devolucion(text,text,uuid,text,uuid[])') is null then
    raise exception 'Falta solicitar_devolucion (0036): aplícala antes';
  end if;
  if to_regprocedure('public.confirmar_recibido(text,text,uuid)') is null then
    raise exception 'Falta confirmar_recibido (0036): aplícala antes';
  end if;
  if to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamp with time zone,uuid[],text)') is null then
    raise exception 'Falta registrar_devolucion_panel (0036): aplícala antes';
  end if;
  if to_regprocedure('public.marcar_devolucion_recibida(uuid,text,text)') is null then
    raise exception 'Falta marcar_devolucion_recibida (0036): aplícala antes';
  end if;
  if to_regprocedure('public.rechazar_devolucion(uuid,text,text)') is null then
    raise exception 'Falta rechazar_devolucion (0036): aplícala antes';
  end if;
  if to_regprocedure('public._mi_pedido_cancelacion(uuid)') is null then
    raise exception 'Falta _mi_pedido_cancelacion (0036): aplícala antes';
  end if;
  -- cancelar_pedido_panel cambia de firma en §3: vale la de 4 argumentos
  -- (0036) o la de 5 (esta misma migración, si se corre otra vez).
  if to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)') is null
     and to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)') is null then
    raise exception 'Falta cancelar_pedido_panel (0036): aplícala antes';
  end if;
  -- Las que el bloque llama sin redefinir (B2 las dejó así).
  if to_regprocedure('public.reponer_credito_pedido(uuid)') is null then
    raise exception 'Falta reponer_credito_pedido (0046): aplícala antes';
  end if;
  if to_regprocedure('public._caida_total(uuid,text,text)') is null then
    raise exception 'Falta _caida_total (0046): aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0047.
  if to_regprocedure('public._pago_sin_subida(uuid)') is null then
    raise exception 'Falta la 0047 (_pago_sin_subida): aplícala antes';
  end if;
end $$;

-- >>> 0048 §1 · Columnas, CHECKs, índice, configuración y bucket
-- <<< 0048 §1

-- >>> 0048 §2 · Inventario sin recorte y regreso del paquete (FX-06, D11, D14)

-- §2.1 · Ajuste de inventario (vigente en 0005:328). Antes recortaba con
--        greatest(0, …) y la bitácora guardaba el delta PEDIDO, no el aplicado;
--        bajar de lo apartado chocaba con chk_inventario_reservado_lte_actual
--        (0017) y daba un error genérico. Ahora no recorta: rechaza con un
--        código claro y la bitácora guarda exactamente lo que se aplicó.
--        Sigue abierta a todo el personal (es_admin): la llegada de preventas
--        la llama como auxiliar (registrar_llegada_producto → repartir_fila,
--        0040:527). La pantalla y su acción son solo de administradora y
--        almacén (D14).
create or replace function public.ajustar_inventario(
  p_variante_id uuid, p_delta int, p_motivo text default 'ajuste', p_nota text default null)
returns jsonb
language plpgsql
security definer
-- 0048: search_path vacío y nombres calificados (era `public`).
set search_path = ''
as $$
declare
  v_actual    int;
  v_reservado int;
  v_nuevo     int;
  v_admin     uuid;
  v_mov       uuid;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- 0048: motivos manuales cerrados; venta_web solo la mueve el cobro.
  if p_motivo is null or p_motivo not in ('ajuste', 'reabasto', 'merma', 'venta_bazar') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- 0048: distinto de cero, con tope, y el signo va con el motivo.
  if p_delta is null or p_delta = 0 or p_delta not between -9999 and 9999
     or (p_motivo = 'reabasto' and p_delta < 0)
     or (p_motivo in ('merma', 'venta_bazar') and p_delta > 0) then
    raise exception 'DELTA_INVALIDO';
  end if;

  -- 0048: se lee y se bloquea la fila antes de decidir (era un update directo).
  select i.stock_actual, i.stock_reservado into v_actual, v_reservado
    from public.inventario i
   where i.variante_id = p_variante_id
     for update;
  if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;

  -- 0048: sin recorte silencioso (era greatest(0, stock_actual + p_delta)).
  v_nuevo := v_actual + p_delta;
  if v_nuevo < 0 then raise exception 'STOCK_INSUFICIENTE'; end if;
  if v_nuevo < v_reservado then raise exception 'STOCK_APARTADO'; end if;

  update public.inventario
     set stock_actual = v_nuevo, actualizado_en = now()
   where variante_id = p_variante_id;

  select ua.id into v_admin
    from public.usuarios_admin ua
   where ua.auth_user_id = (select auth.uid())
   limit 1;
  -- 0048: la bitácora guarda el delta APLICADO y la nota limpia, de 300 como máximo.
  insert into public.movimientos_inventario (variante_id, delta, motivo, usuario_admin_id, nota)
  values (p_variante_id, p_delta, p_motivo::public.motivo_movimiento, v_admin,
          left(nullif(btrim(p_nota), ''), 300))
  returning id into v_mov;

  -- 0048: se conserva la llave stock_actual; se agregan ok, stock_reservado y movimiento_id.
  return jsonb_build_object(
    'ok', true,
    'stock_actual', v_nuevo,
    'stock_reservado', v_reservado,
    'movimiento_id', v_mov);
end;
$$;
revoke all on function public.ajustar_inventario(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.ajustar_inventario(uuid, int, text, text) to authenticated;

-- <<< 0048 §2

-- >>> 0048 §3 · Cancelar desde el panel con causas cerradas (C/H17, D9, D10)
-- <<< 0048 §3

-- >>> 0048 §4 · Devoluciones: descuento por daño, rechazo y existencia (C/H3, C/H8)
-- <<< 0048 §4

-- >>> 0048 §5 · La bonificación como pago aparte (C/H5, D8)
-- <<< 0048 §5

-- >>> 0048 §9 · Saldo devuelto en los correos de cancelación (C/H9, C/H10)
-- <<< 0048 §9

notify pgrst, 'reload schema';
commit;
