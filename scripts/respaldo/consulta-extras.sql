-- Lo que `supabase db dump` no trae y la restauración recrea aparte, como renglones listos para psql.
-- SOLO LECTURA: volcar-base.sh y restaurar-base.sh la corren con search_path = '' para que las
-- expresiones salgan con su esquema. En orden:
--   1. Políticas PROPIAS sobre tablas de auth y storage (el volcado de esquema excluye esos esquemas
--      y la guía de respaldo de Supabase pide recrearlas aparte).
--   2. Disparadores sobre tablas de auth y storage que llaman a una función fuera de auth y storage
--      (p. ej. trg_crear_cliente de la 0005); los de la plataforma ya vienen en cualquier proyecto.
--   3. Las tareas de pg_cron: el volcado de datos corre pg_dump con --schema '*', que no trae las
--      tablas de configuración de las extensiones (cron.job). Cada tarea sale como
--      cron.schedule(nombre, horario, comando) y, si estaba pausada, con su cron.alter_job(…, active := false).
--      cron.schedule la crea con la base y el usuario de quien restaura (postgres), los mismos de la tienda.
--      No acepta un nombre NULL («job_name can not be NULL»): una tarea sin nombre sale como sin-nombre-<jobid>.
--   4. Solo los NOMBRES de los secretos de Vault, como comentarios que no se ejecutan («-- vault: …»).
--      Sus valores nunca viajan (van cifrados con una llave propia de cada proyecto): se crean a mano.
select s.sentencia
  from (
    select 1 as grupo, p.schemaname::text as esquema, p.tablename::text as tabla, p.policyname::text as nombre, 1 as orden,
           format('drop policy if exists %I on %I.%I;', p.policyname, p.schemaname, p.tablename) as sentencia
      from pg_catalog.pg_policies p
     where p.schemaname in ('auth', 'storage')
    union all
    select 1, p.schemaname::text, p.tablename::text, p.policyname::text, 2,
           format('create policy %I on %I.%I as %s for %s to %s%s%s;',
                  p.policyname, p.schemaname, p.tablename, lower(p.permissive), lower(p.cmd),
                  (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ')
                     from unnest(p.roles) as r),
                  coalesce(' using (' || p.qual || ')', ''),
                  coalesce(' with check (' || p.with_check || ')', ''))
      from pg_catalog.pg_policies p
     where p.schemaname in ('auth', 'storage')
    union all
    select 2, n.nspname::text, c.relname::text, t.tgname::text, 1,
           format('drop trigger if exists %I on %I.%I;', t.tgname, n.nspname, c.relname)
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_proc f on f.oid = t.tgfoid
      join pg_catalog.pg_namespace fn on fn.oid = f.pronamespace
     where not t.tgisinternal and n.nspname in ('auth', 'storage') and fn.nspname not in ('auth', 'storage')
    union all
    select 2, n.nspname::text, c.relname::text, t.tgname::text, 2,
           pg_catalog.pg_get_triggerdef(t.oid) || ';'
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_proc f on f.oid = t.tgfoid
      join pg_catalog.pg_namespace fn on fn.oid = f.pronamespace
     where not t.tgisinternal and n.nspname in ('auth', 'storage') and fn.nspname not in ('auth', 'storage')
    union all
    select 3, 'cron', 'job', coalesce(j.jobname, 'sin-nombre-' || j.jobid), 1,
           format('select cron.schedule(%L, %L, %L);', coalesce(j.jobname, 'sin-nombre-' || j.jobid), j.schedule, j.command)
      from cron.job j
    union all
    select 3, 'cron', 'job', coalesce(j.jobname, 'sin-nombre-' || j.jobid), 2,
           format('select cron.alter_job(job_id := (select jobid from cron.job where jobname = %L), active := false);',
                  coalesce(j.jobname, 'sin-nombre-' || j.jobid))
      from cron.job j
     where not j.active
    union all
    select 4, 'vault', 'secrets', v.name::text, 1,
           '-- vault: ' || regexp_replace(v.name, '[[:cntrl:]]', ' ', 'g')
      from vault.secrets v
  ) as s
 order by s.grupo, s.esquema, s.tabla, s.nombre, s.orden;
