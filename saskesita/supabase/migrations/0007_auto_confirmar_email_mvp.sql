-- ============================================================================
-- Saskesita · 0007 · Autoconfirmar correo al registrarse (MVP)
-- ----------------------------------------------------------------------------
-- Mientras no haya dominio + servicio de email (Resend), el registro confirma
-- el correo automáticamente para no bloquear a los clientes. Cuando se active
-- la confirmación real, basta con eliminar este trigger.
-- Aplicada en Supabase el 2026-06-09 (recuperada al repo el 2026-06-11).
-- ============================================================================

create or replace function public.auto_confirmar_email()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.email_confirmed_at is null then
    new.email_confirmed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_auto_confirmar on auth.users;
create trigger trg_auto_confirmar
  before insert on auth.users
  for each row execute function public.auto_confirmar_email();
