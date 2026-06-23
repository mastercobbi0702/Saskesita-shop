-- ============================================================================
-- Saskesita · 0026 · Alerta de stock bajo (Lote E · requerimiento cliente)
-- Función que lista las variantes activas cuyo stock DISPONIBLE
-- (stock_actual - stock_reservado) está en o por debajo del umbral. La consume
-- la ruta de cron `/api/cron/stock-bajo` (service_role) para enviar un correo
-- de aviso al equipo. Aditivo.
-- ============================================================================

create or replace function public.productos_stock_bajo(p_umbral int default 3)
returns table (producto text, variante text, disponible int)
language sql
security definer
set search_path = public
as $$
  select
    p.nombre,
    nullif(concat_ws(' · ', v.talla, v.color), ''),
    greatest(0, i.stock_actual - i.stock_reservado)
  from inventario i
  join variantes v on v.id = i.variante_id
  join productos p on p.id = v.producto_id
  where p.estado = 'activo'
    and v.activo = true
    and (i.stock_actual - i.stock_reservado) <= p_umbral
  order by (i.stock_actual - i.stock_reservado) asc, p.nombre;
$$;

-- Solo uso server-side de confianza (cron con service_role) o admin autenticado.
revoke all on function public.productos_stock_bajo(int) from public, anon;
grant execute on function public.productos_stock_bajo(int) to authenticated, service_role;
