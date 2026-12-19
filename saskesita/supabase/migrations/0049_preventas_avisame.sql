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

-- ── PV-02 · la fecha con pedidos por llegar solo se mueve avisando (B5 T2; T&C 6.1) ──
-- Con pedidos por llegar, la fecha estimada solo cambia con «Cambiar fecha y avisar»
-- (cambiar_fecha_estimada, 0040), que manda el correo de la nueva fecha. Mismo modismo que
-- _inventario_reservado_directo (0036): security invoker, así que bloquea el update directo de
-- la sesión del panel (authenticated/anon) y deja pasar cualquier RPC security definer (corre
-- como su dueño), service_role y postgres. Los estados son los mismos que los de los correos
-- de cambiar_fecha_estimada. Bajo RLS la consulta corre como quien edita: solo llega aquí
-- quien ya escribe productos (la administradora), y ella ve todos los pedidos y renglones.
-- cambiar_fecha_estimada NO se redefine.
create or replace function public._productos_fecha_con_pedidos()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and exists (select 1
                   from public.pedido_items i
                   join public.variantes v on v.id = i.variante_id
                   join public.pedidos pe on pe.id = i.pedido_id
                  where v.producto_id = new.id and i.es_preventa and i.cancelado_en is null
                    and i.llegada_registrada_en is null
                    and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')) then
    raise exception 'FECHA_CON_PEDIDOS';
  end if;
  return new;
end;
$$;
revoke all on function public._productos_fecha_con_pedidos() from public, anon, authenticated, service_role;
drop trigger if exists trg_productos_fecha_con_pedidos on public.productos;
create trigger trg_productos_fecha_con_pedidos
  before update of fecha_estimada_llegada on public.productos
  for each row when (old.fecha_estimada_llegada is distinct from new.fecha_estimada_llegada)
  execute function public._productos_fecha_con_pedidos();

-- ── Avísame · no se pierde al reactivar el producto o la variante (B5 T5; bug:avisame-reactivar, D7) ──
-- Antes solo había un disparo, por inventario, y encolaba aunque la pieza no se pudiera
-- comprar (producto o variante inactivos): tomar_avisos lo descartaba por la premisa y la
-- clienta se quedaba sin su aviso. Ahora el aviso se encola solo cuando la pieza se puede
-- comprar (_avisame_comprable, 0039) y también al reactivar el producto o la variante.
-- _avisame_encolar (0039) sigue garantizando un aviso vivo por persona, y con la tienda
-- apagada lo deja descartado ('inactivo'), como siempre.

-- Copiada completa de 0039:140-160 (no la redefine ninguna de 0040–0048).
create or replace function public._avisame_por_inventario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.stock_actual, 0) - coalesce(old.stock_reservado, 0) <= 0
     and new.stock_actual - new.stock_reservado > 0 then
    perform public._avisame_encolar(a.id)
       from public.avisame a
      where a.tipo = 'reposicion' and a.variante_id = new.variante_id and a.avisado_en is null
        -- 0049: solo si se puede comprar (producto y variante activos, no en preventa).
        and public._avisame_comprable(a);
  end if;
  return null;
end;
$$;
revoke all on function public._avisame_por_inventario() from public, anon, authenticated, service_role;
drop trigger if exists trg_inventario_avisame on public.inventario;
create trigger trg_inventario_avisame
  after update of stock_actual, stock_reservado on public.inventario
  for each row execute function public._avisame_por_inventario();

-- 0049: el producto vuelve a activo (o cambia entre preventa y existencia estando activo):
-- reposición de sus variantes con piezas, y preventa por el gancho de la fase 5
-- (_disparar_avisame_preventa, 0039, que ya revisa cierre y cupo con _avisame_comprable).
create or replace function public._avisame_por_producto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._avisame_encolar(a.id)
     from public.avisame a
     join public.variantes v on v.id = a.variante_id
    where v.producto_id = new.id and a.tipo = 'reposicion' and a.avisado_en is null
      and public._avisame_comprable(a);
  perform public._disparar_avisame_preventa(new.id);
  return null;
end;
$$;
revoke all on function public._avisame_por_producto() from public, anon, authenticated, service_role;
drop trigger if exists trg_productos_avisame on public.productos;
create trigger trg_productos_avisame
  after update of estado, es_preventa on public.productos
  for each row
  when (new.estado = 'activo'
        and (old.estado is distinct from new.estado or old.es_preventa is distinct from new.es_preventa))
  execute function public._avisame_por_producto();

-- 0049: la variante vuelve a activa: reposición de esa variante, si tiene piezas.
create or replace function public._avisame_por_variante()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._avisame_encolar(a.id)
     from public.avisame a
    where a.variante_id = new.id and a.tipo = 'reposicion' and a.avisado_en is null
      and public._avisame_comprable(a);
  return null;
end;
$$;
revoke all on function public._avisame_por_variante() from public, anon, authenticated, service_role;
drop trigger if exists trg_variantes_avisame on public.variantes;
create trigger trg_variantes_avisame
  after update of activo on public.variantes
  for each row when (new.activo and not old.activo)
  execute function public._avisame_por_variante();

notify pgrst, 'reload schema';
commit;
