-- ============================================================================
-- Saskesita · 0018 · Índices de rendimiento (PERF-01 / PERF-05 / PERF-11)
-- ----------------------------------------------------------------------------
-- Cierra hallazgos de rendimiento de la auditoría. TODOS idempotentes
-- (create index if not exists / create extension if not exists):
--
--   PERF-01 · Listados del panel admin (pedidos, productos, movimientos,
--             saldos) ordenan por fecha de creación descendente y filtran por
--             estado sin índice que lo cubra → seq scans + sort en cada carga.
--   PERF-05 · La búsqueda de productos por nombre hace ILIKE '%texto%', que no
--             usa los índices b-tree → índice GIN con pg_trgm.
--   PERF-11 · El listado de preventas filtra productos por es_preventa → índice
--             parcial pequeño solo sobre las filas de preventa.
--
-- APLICADA (local y producción); el header previo "NO APLICADA AÚN" quedó obsoleto.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PERF-01 · Orden y filtro por fecha/estado en los listados del panel
-- ----------------------------------------------------------------------------
-- Pedidos: order by creado_en desc (listado general) y filtro estado + orden.
create index if not exists idx_pedidos_creado_en on public.pedidos(creado_en desc);
create index if not exists idx_pedidos_estado_creado on public.pedidos(estado, creado_en desc);

-- Productos / movimientos de puntos / saldos: order by creado_en desc.
create index if not exists idx_productos_creado_en on public.productos(creado_en desc);
create index if not exists idx_movimientos_puntos_creado_en on public.movimientos_puntos(creado_en desc);
create index if not exists idx_saldos_creado_en on public.saldos_a_favor(creado_en desc);

-- ----------------------------------------------------------------------------
-- PERF-05 · Búsqueda por nombre de producto (ILIKE '%texto%') con trigramas
-- ----------------------------------------------------------------------------
-- pg_trgm habilita el índice GIN que SÍ acelera los patrones con comodín
-- inicial (%texto%), que un b-tree no puede usar.
create extension if not exists pg_trgm;
create index if not exists idx_productos_nombre_trgm
  on public.productos using gin (nombre gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- PERF-11 · Listado de preventas (filtro es_preventa)
-- ----------------------------------------------------------------------------
-- Índice PARCIAL: solo indexa las filas de preventa (la gran mayoría del
-- catálogo no lo es), por lo que es muy pequeño y resuelve el filtro de un golpe.
create index if not exists idx_productos_es_preventa
  on public.productos(es_preventa) where es_preventa;
