-- ============================================================================
-- Saskesita · 0019 · Conciliación / trazabilidad del webhook de Mercado Pago
-- ----------------------------------------------------------------------------
-- PAY-02: bitácora APPEND-ONLY de cada notificación procesada por el webhook de
-- Mercado Pago (`/api/mercadopago/webhook`). Permite auditar qué decidió el
-- webhook en cada notificación (confirmado/ignorado/firma_invalida/moneda/
-- monto/error) y conciliar pagos aprobados en MP con el estado del pedido.
--
-- Escritura: SOLO el webhook con service_role (que OMITE RLS); por eso NO se dan
-- políticas de INSERT a anon/authenticated. Lectura: solo admin vía es_admin()
-- (mismo patrón que `auditoria_pedidos` en 0017 y las RLS de 0005). Idempotente.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Tabla append-only de eventos del webhook de Mercado Pago.
-- ----------------------------------------------------------------------------
create table if not exists public.mp_eventos_webhook (
  id           bigint generated always as identity primary key,
  payment_id   text,                            -- data.id reportado por MP
  tipo         text,                            -- tipo de notificación (p.ej. 'payment')
  referencia   text,                            -- número de pedido (info.referencia)
  resultado    text not null,                   -- confirmado | ignorado | firma_invalida | moneda_invalida | monto_insuficiente | error
  procesado_ok boolean not null default false,  -- true solo cuando el pago quedó confirmado
  detalle      jsonb,                            -- contexto extra (montos, moneda, error...)
  recibido_en  timestamptz not null default now()
);
comment on table public.mp_eventos_webhook is
  'Bitácora append-only de notificaciones del webhook de Mercado Pago (PAY-02). La escribe el webhook con service_role; solo lectura para admin.';
comment on column public.mp_eventos_webhook.resultado is
  'Desenlace de la notificación: confirmado | ignorado | firma_invalida | moneda_invalida | monto_insuficiente | error.';
comment on column public.mp_eventos_webhook.procesado_ok is
  'true únicamente cuando el pago quedó confirmado en la BD.';

create index if not exists idx_mp_eventos_payment_id on public.mp_eventos_webhook(payment_id);
create index if not exists idx_mp_eventos_recibido_en on public.mp_eventos_webhook(recibido_en desc);

-- RLS: habilitado; solo SELECT para admin. Sin políticas de INSERT/UPDATE/DELETE
-- para anon/authenticated → append-only desde fuera (la escribe el webhook con
-- service_role, que omite RLS). NO se aplica FORCE RLS, para no impedir esa
-- escritura del service_role.
alter table public.mp_eventos_webhook enable row level security;

drop policy if exists mp_eventos_webhook_select_admin on public.mp_eventos_webhook;
create policy mp_eventos_webhook_select_admin on public.mp_eventos_webhook
  for select to authenticated
  using (public.es_admin());

-- ----------------------------------------------------------------------------
-- Conciliación: pedidos con un pago de Mercado Pago APROBADO pero cuyo pedido
-- NO quedó en estado 'pagado' (descuadre a revisar manualmente).
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER con search_path vacío (todas las referencias calificadas),
-- igual que las funciones de 0012/0015/0017. EXECUTE solo para admin: se otorga
-- a `authenticated` pero VALIDA es_admin() y se revoca de anon/public.
create or replace function public.pagos_mp_sin_confirmar()
returns table (
  pedido_id      uuid,
  numero         text,
  estado_pedido  text,
  pago_id        uuid,
  monto          numeric,
  mp_payment_id  text,
  referencia_externa text,
  pago_creado_en timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  return query
    select
      pe.id,
      pe.numero,
      pe.estado::text,
      pg.id,
      pg.monto,
      pg.mp_payment_id,
      pg.referencia_externa,
      pg.creado_en
    from public.pagos pg
    join public.pedidos pe on pe.id = pg.pedido_id
    where pg.tipo = 'mercadopago'::public.metodo_pago
      and pg.estado = 'aprobado'::public.estado_pago
      and pe.estado <> 'pagado'::public.estado_pedido
    order by pg.creado_en desc;
end;
$$;
comment on function public.pagos_mp_sin_confirmar() is
  'Lista pedidos con un pago Mercado Pago aprobado cuyo pedido no quedó en pagado (descuadre de conciliación). Solo admin.';

revoke all on function public.pagos_mp_sin_confirmar() from public, anon;
grant execute on function public.pagos_mp_sin_confirmar() to authenticated;
