-- 0036 · Programar el job de avisos (runbook Paso 2). Se corre UNA vez, en el SQL
-- Editor, DESPUÉS de crear los dos secretos de Vault (los valores nunca entran al repo):
--   select vault.create_secret('<mismo valor que CRON_SECRET>', 'saskesita_cron_secret');
--   select vault.create_secret('https://saskesitashop.com.mx/api/avisos/procesar', 'saskesita_url_avisos');
-- Si se rota CRON_SECRET: vault.update_secret y repetir la prueba de correo programada.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'saskesita_cron_secret')
     or not exists (select 1 from vault.decrypted_secrets where name = 'saskesita_url_avisos') then
    raise exception 'FALTAN_SECRETOS_VAULT: crea saskesita_cron_secret y saskesita_url_avisos antes (runbook Paso 2)';
  end if;
  perform cron.schedule('avisos-saskesita', '*/5 * * * *', 'select public.disparar_avisos();');
end $$;

select jobid, jobname, schedule, command, active
  from cron.job
 where jobname = 'avisos-saskesita';
