-- Solo para la base LOCAL: la CLI lo corre antes de las migraciones en
-- `supabase start` y `supabase db reset`; `db push` no lo aplica (salvo con
-- `--include-roles`).
--
-- Desde la CLI v2.115 (y en la v3) la pila local ya no instala `pg_net`
-- (solo con `[experimental.webhooks]`, que además activaría los webhooks en el
-- proyecto remoto con `config push`). Producción sí lo tiene, igual que la
-- 2.105 en local. Fuente: https://github.com/supabase/cli/issues/6943
create extension if not exists pg_net schema extensions;
