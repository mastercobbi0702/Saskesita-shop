-- ============================================================================
-- Saskesita · 0023 · Requerimientos del cliente (catálogo)
-- CLI-B1: columna `marca` en productos (mostrar la marca del artículo).
-- CLI-B2: columna `atributos` (jsonb) en productos: ficha técnica flexible
--         (medidas/materiales para ropa, ingredientes para alimentos, etc.).
--         Forma: arreglo de objetos { "etiqueta": text, "valor": text }.
-- CLI-B3: columnas `icono` y `activo` en categorias (icono editable + ocultar).
-- CLI-B4: sembrar/renombrar las 8 categorías reales del cliente.
-- Todo es ADITIVO y compatible hacia atrás: la app en vivo ignora lo nuevo
-- hasta que se despliegue el código que lo usa.
-- ============================================================================

-- 1) Productos: marca + atributos --------------------------------------------
alter table productos add column if not exists marca text;
alter table productos
  add column if not exists atributos jsonb not null default '[]'::jsonb;

comment on column productos.marca is
  'Marca del producto (texto libre), mostrada en catálogo y ficha.';
comment on column productos.atributos is
  'Ficha técnica flexible: arreglo de { etiqueta, valor } '
  '(p. ej. medidas/materiales en ropa, ingredientes en alimentos).';

-- Garantiza que `atributos` siempre sea un arreglo JSON (no objeto ni escalar).
alter table productos drop constraint if exists productos_atributos_array_chk;
alter table productos
  add constraint productos_atributos_array_chk
  check (jsonb_typeof(atributos) = 'array');

-- 2) Categorías: icono + activo ----------------------------------------------
alter table categorias add column if not exists icono text;
alter table categorias
  add column if not exists activo boolean not null default true;

comment on column categorias.icono is
  'Emoji/ícono mostrado junto a la categoría en el catálogo.';
comment on column categorias.activo is
  'Si es false, la categoría se oculta del catálogo público.';

-- 3) Las 8 categorías del cliente --------------------------------------------
--    Se mantienen los slugs existentes (figuras/peluches/accesorios/mangas)
--    para NO romper las URLs `?categoria=...`; se agregan los 4 nuevos. El
--    upsert por slug actualiza nombre/orden/icono y reactiva la categoría.
insert into categorias (nombre, slug, orden, icono, activo) values
  ('Snacks japoneses',       'snacks',     1, '🍙', true),
  ('Figuras coleccionables', 'figuras',    2, '🎎', true),
  ('Ternurines',             'ternurines', 3, '🩷', true),
  ('Blind Box',              'blind-box',  4, '🎲', true),
  ('Ropa',                   'ropa',       5, '👕', true),
  ('Accesorios originales',  'accesorios', 6, '🎁', true),
  ('Peluches',               'peluches',   7, '🧸', true),
  ('Revistas y Mangas',      'mangas',     8, '📚', true)
on conflict (slug) do update set
  nombre = excluded.nombre,
  orden  = excluded.orden,
  icono  = excluded.icono,
  activo = true;
