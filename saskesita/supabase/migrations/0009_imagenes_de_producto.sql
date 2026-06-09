-- ============================================================================
-- Saskesita · 0009 · Imágenes de producto
-- ----------------------------------------------------------------------------
-- - Columna `imagenes text[]` en productos (URLs públicas; la 1ª es la principal).
-- - Bucket de Storage `productos` (lectura pública; subida/edición/borrado solo admin).
-- Aplicada en Supabase el 2026-06-09.
-- ============================================================================

alter table public.productos add column if not exists imagenes text[] not null default '{}';

-- Bucket público para imágenes de producto (hasta 5 MB, solo imágenes).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 5242880,
        '{image/png,image/jpeg,image/jpg,image/webp,image/avif,image/gif}')
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Políticas del bucket: cualquiera lee; solo el admin sube/edita/borra.
drop policy if exists "productos_img_lectura_publica" on storage.objects;
create policy "productos_img_lectura_publica" on storage.objects
  for select to public using (bucket_id = 'productos');

drop policy if exists "productos_img_admin_insert" on storage.objects;
create policy "productos_img_admin_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and public.es_admin());

drop policy if exists "productos_img_admin_update" on storage.objects;
create policy "productos_img_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'productos' and public.es_admin())
  with check (bucket_id = 'productos' and public.es_admin());

drop policy if exists "productos_img_admin_delete" on storage.objects;
create policy "productos_img_admin_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and public.es_admin());
