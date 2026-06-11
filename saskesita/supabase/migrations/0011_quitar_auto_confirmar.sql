-- ============================================================================
-- Saskesita · 0011 · Quitar autoconfirmación de correo (CUTOVER)
-- ----------------------------------------------------------------------------
-- Aplicar a la nube SOLO después de configurar SMTP en Supabase + activar
-- "Confirm email". Activa la confirmación real de correo en registro.
--
-- Elimina el trigger `trg_auto_confirmar` y la función `auto_confirmar_email()`
-- creados en `0007_auto_confirmar_email_mvp.sql`, que marcaban
-- `email_confirmed_at` automáticamente al insertar el usuario. Una vez
-- eliminados, Supabase exigirá que el cliente confirme su correo (cuando
-- `enable_confirmations` esté activo) antes de iniciar sesión.
-- ============================================================================

drop trigger if exists trg_auto_confirmar on auth.users;
drop function if exists public.auto_confirmar_email();
