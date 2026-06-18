-- ============================================================================
-- Saskesita · 0017 · Integridad de datos + inmutabilidad legal + auditoría (BD)
-- ----------------------------------------------------------------------------
-- Cierra tres hallazgos de la auditoría, en la capa de base de datos:
--
--   SEC-04 · INTEGRIDAD DE DATOS: CHECKs de no-negatividad en montos y stock, y
--            de dominio en pagos.concepto. La app valida en el servidor, pero la
--            BD debe ser la última línea de defensa: un INSERT/UPDATE con monto
--            negativo o stock inconsistente NUNCA debe pasar, venga de donde venga.
--
--   SEC-03 · INMUTABILIDAD DE REGISTROS LEGALES: pedidos, pagos y comprobantes
--            son documentos contables/legales. Se IMPIDE su DELETE físico con un
--            trigger BEFORE DELETE. Las bajas se hacen por SOFT-DELETE
--            (pedidos.eliminado_en) y los pagos/comprobantes se conservan siempre.
--
--   SEC-02 · ENDURECIMIENTO RLS + BITÁCORA: FORCE RLS en las tablas con datos de
--            clientes/operación (que el owner no se las salte por accidente) y
--            una bitácora append-only `auditoria_pedidos` poblada por trigger
--            sobre pedidos y pagos.
--
-- TODO es IDEMPOTENTE (if not exists / do$$…duplicate_object / create or replace
-- / drop trigger if exists). NO se aplica aquí: la aplica el coordinador.
--
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
-- ============================================================================

-- ============================================================================
-- a) SEC-04 · CHECKs de no-negatividad y de dominio (idempotentes)
-- ----------------------------------------------------------------------------
-- Patrón idempotente: cada constraint se añade dentro de un do$$ que captura
-- duplicate_object, igual que chk_stock_reservado_no_negativo en 0015. Así
-- re-aplicar la migración no falla si el constraint ya existe.
-- ============================================================================

-- pagos.monto >= 0
do $$ begin
  alter table public.pagos add constraint chk_pagos_monto_no_negativo check (monto >= 0);
exception when duplicate_object then null; end $$;

-- pedidos: subtotal / envio_costo / total >= 0
do $$ begin
  alter table public.pedidos add constraint chk_pedidos_subtotal_no_negativo check (subtotal >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedidos add constraint chk_pedidos_envio_no_negativo check (envio_costo >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedidos add constraint chk_pedidos_total_no_negativo check (total >= 0);
exception when duplicate_object then null; end $$;

-- pedido_items: precio_unitario / anticipo_monto / saldo_monto >= 0
do $$ begin
  alter table public.pedido_items add constraint chk_pedido_items_precio_no_negativo check (precio_unitario >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedido_items add constraint chk_pedido_items_anticipo_no_negativo check (anticipo_monto >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedido_items add constraint chk_pedido_items_saldo_no_negativo check (saldo_monto >= 0);
exception when duplicate_object then null; end $$;

-- productos.precio_base >= 0
do $$ begin
  alter table public.productos add constraint chk_productos_precio_base_no_negativo check (precio_base >= 0);
exception when duplicate_object then null; end $$;

-- inventario: stock_actual >= 0, stock_reservado >= 0 y stock_reservado <= stock_actual.
-- (chk_stock_reservado_no_negativo ya lo creó 0015; aquí reforzamos lo demás.)
do $$ begin
  alter table public.inventario add constraint chk_inventario_stock_actual_no_negativo check (stock_actual >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.inventario add constraint chk_inventario_stock_reservado_no_negativo check (stock_reservado >= 0);
exception when duplicate_object then null; end $$;
-- INVARIANTE del modelo de reserva (0015): no se puede reservar más de lo que hay.
do $$ begin
  alter table public.inventario add constraint chk_inventario_reservado_lte_actual check (stock_reservado <= stock_actual);
exception when duplicate_object then null; end $$;

-- saldos_a_favor.monto >= 0
do $$ begin
  alter table public.saldos_a_favor add constraint chk_saldos_monto_no_negativo check (monto >= 0);
exception when duplicate_object then null; end $$;

-- pagos.concepto in ('completo','anticipo','saldo') — dominio del concepto de pago.
-- La columna pagos.concepto se añadió en 0014 (preventa) como `text not null
-- default 'completo'`. La re-declaramos con `add column if not exists` (idéntica
-- a 0014) por seguridad/idempotencia, antes de imponer el dominio con el CHECK.
do $$ begin
  alter table public.pagos add column if not exists concepto text not null default 'completo';
exception when others then null; end $$;
do $$ begin
  alter table public.pagos add constraint chk_pagos_concepto_dominio
    check (concepto in ('completo','anticipo','saldo'));
exception when duplicate_object then null; end $$;

-- ============================================================================
-- b) SEC-03 · INMUTABILIDAD de registros legales (BEFORE DELETE)
-- ----------------------------------------------------------------------------
-- pedidos, pagos y comprobantes son documentos legales/contables: se PROHÍBE su
-- borrado físico. Convive con el SOFT-DELETE (pedidos.eliminado_en, sección c):
-- "dar de baja" un pedido es marcar eliminado_en, NUNCA un DELETE. Los pagos y
-- comprobantes no se borran jamás (queda el historial de pago).
-- ============================================================================
create or replace function public.impedir_borrado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'REGISTRO_LEGAL_INMUTABLE';
end;
$$;
comment on function public.impedir_borrado() is
  'Trigger BEFORE DELETE: impide el borrado físico de registros legales (pedidos, pagos, comprobantes). Las bajas se hacen por soft-delete (pedidos.eliminado_en); pagos y comprobantes se conservan siempre.';

-- No expuesta como API REST: es una función-trigger (igual que audit_pedido).
-- Se revoca EXECUTE de los roles públicos para no exponerla en /rest/v1/rpc.
revoke execute on function public.impedir_borrado() from public, anon, authenticated;

drop trigger if exists trg_impedir_borrado_pedidos on public.pedidos;
create trigger trg_impedir_borrado_pedidos
  before delete on public.pedidos
  for each row execute function public.impedir_borrado();

drop trigger if exists trg_impedir_borrado_pagos on public.pagos;
create trigger trg_impedir_borrado_pagos
  before delete on public.pagos
  for each row execute function public.impedir_borrado();

drop trigger if exists trg_impedir_borrado_comprobantes on public.comprobantes;
create trigger trg_impedir_borrado_comprobantes
  before delete on public.comprobantes
  for each row execute function public.impedir_borrado();

-- ============================================================================
-- c) SOFT-DELETE de pedidos
-- ----------------------------------------------------------------------------
-- Marca de baja lógica. null = vigente; timestamp = dado de baja (sin perder el
-- registro legal). Convive con el trigger de inmutabilidad de la sección b.
-- ============================================================================
alter table public.pedidos add column if not exists eliminado_en timestamptz;
comment on column public.pedidos.eliminado_en is
  'Soft-delete: null = pedido vigente; timestamp = dado de baja lógicamente. El borrado físico está prohibido (trigger impedir_borrado).';

-- ============================================================================
-- d) SEC-02 · FORCE RLS en tablas con datos de clientes/operación
-- ----------------------------------------------------------------------------
-- `enable row level security` (0002) NO aplica RLS al OWNER de la tabla;
-- `force row level security` SÍ. Esto cierra el hueco de que una conexión que
-- actúe como owner (no service_role, que omite RLS por ser BYPASSRLS) se salte
-- las políticas.
--
-- ⚠️  ADVERTENCIA — PROBAR EN STAGING ANTES DE PRODUCCIÓN:
--   Las funciones SECURITY DEFINER que ESCRIBEN en estas tablas (crear_pedido,
--   validar_pago, cancelar_pedido, confirmar_pago_externo, canjear_puntos,
--   ajustar_inventario, liberar_reservas_vencidas, …) corren con los privilegios
--   del OWNER de la función. Con FORCE RLS activo, el owner DEJA de saltarse las
--   políticas, así que esas escrituras podrían empezar a fallar si la tabla no
--   tiene una política que las permita para el rol owner. Hay que VERIFICAR en
--   staging que todo el flujo (checkout, validación de pago, webhook, cancelación,
--   puntos, ajuste de inventario, cron de reservas) sigue funcionando, y si algo
--   se rompe, añadir las políticas necesarias para el rol owner (o marcar la
--   función como dueña de un rol BYPASSRLS dedicado). Se deja la sentencia, pero
--   ADVERTIDA: NO aplicar a ciegas en producción.
do $$
declare t text;
begin
  foreach t in array array[
    'clientes','direcciones','pedidos','pedido_items','pagos','comprobantes',
    'saldos_a_favor','cuenta_puntos','movimientos_puntos'
  ]
  loop
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- ============================================================================
-- e) SEC-02 · BITÁCORA append-only `auditoria_pedidos`
-- ----------------------------------------------------------------------------
-- Registra cada insert/update/delete sobre pedidos y pagos con el snapshot
-- antes/después (jsonb) y el actor (auth.uid()). Append-only: RLS solo concede
-- SELECT al admin; no hay políticas de INSERT/UPDATE/DELETE para roles normales,
-- y la escritura la hace EXCLUSIVAMENTE el trigger SECURITY DEFINER (que omite
-- RLS de la tabla porque corre como owner; nota: esta tabla NO lleva FORCE RLS,
-- justamente para que el trigger pueda insertar).
-- ============================================================================
create table if not exists public.auditoria_pedidos (
  id             bigint generated always as identity primary key,
  tabla          text not null,
  registro_id    uuid,
  accion         text not null,           -- INSERT | UPDATE | DELETE
  datos_antes    jsonb,
  datos_despues  jsonb,
  actor_auth_uid uuid default auth.uid(),
  creado_en      timestamptz not null default now()
);
comment on table public.auditoria_pedidos is
  'Bitácora append-only de cambios en pedidos y pagos (snapshot antes/después + actor). Solo lectura para admin; la escribe el trigger audit_pedido().';

create index if not exists idx_auditoria_pedidos_registro on public.auditoria_pedidos(registro_id);
create index if not exists idx_auditoria_pedidos_creado_en on public.auditoria_pedidos(creado_en desc);

-- RLS: habilitado; solo SELECT para admin. Sin políticas de escritura para
-- anon/authenticated → append-only desde fuera del trigger.
alter table public.auditoria_pedidos enable row level security;

drop policy if exists auditoria_pedidos_select_admin on public.auditoria_pedidos;
create policy auditoria_pedidos_select_admin on public.auditoria_pedidos
  for select to authenticated
  using (public.es_admin());

-- Función-trigger que escribe la bitácora. SECURITY DEFINER con search_path=''
-- (todas las referencias calificadas), igual que las funciones de 0012/0015.
create or replace function public.audit_pedido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT') then
    insert into public.auditoria_pedidos(tabla, registro_id, accion, datos_antes, datos_despues)
      values (tg_table_name, new.id, tg_op, null, to_jsonb(new));
    return new;
  elsif (tg_op = 'UPDATE') then
    insert into public.auditoria_pedidos(tabla, registro_id, accion, datos_antes, datos_despues)
      values (tg_table_name, new.id, tg_op, to_jsonb(old), to_jsonb(new));
    return new;
  elsif (tg_op = 'DELETE') then
    insert into public.auditoria_pedidos(tabla, registro_id, accion, datos_antes, datos_despues)
      values (tg_table_name, old.id, tg_op, to_jsonb(old), null);
    return old;
  end if;
  return null;
end;
$$;
comment on function public.audit_pedido() is
  'Trigger AFTER insert/update/delete: registra el cambio en auditoria_pedidos con snapshot antes/después. SECURITY DEFINER para poder escribir la bitácora append-only.';

-- No expuesta como API REST: es una función-trigger.
revoke execute on function public.audit_pedido() from anon, authenticated, public;

drop trigger if exists trg_audit_pedidos on public.pedidos;
create trigger trg_audit_pedidos
  after insert or update or delete on public.pedidos
  for each row execute function public.audit_pedido();

drop trigger if exists trg_audit_pagos on public.pagos;
create trigger trg_audit_pagos
  after insert or update or delete on public.pagos
  for each row execute function public.audit_pedido();
