# 0036 · Bandeja de avisos, procesos y correos (fragmento de 3f)

Este fragmento lo une 3k al runbook `docs/runbooks/0036-pedido-confiable.md`. **No se corre solo.** Cada bloque dice en qué paso de §11 va. Todo lo marcado «solo lectura» es un SELECT; lo demás lo ejecuta la usuaria en el SQL Editor de producción (Supabase → SQL Editor → New query), nunca un agente.

Con `pedido_confiable.activo = false`, todo lo de 3f queda instalado pero **no manda nada**: los avisos nacen descartados («inactivo»), salvo el de prueba.

**Respaldo:** los únicos pasos de este fragmento que escriben en producción son el Paso 2 (dos secretos de Vault y un job) y, si hace falta, «Si algo sale mal». No empieces el Paso 2 sin el respaldo verde del Paso 0.1 del runbook general (3k). Cada escritura tiene su reversa en «Si algo sale mal».

## Paso 0.3 · Antes (fuera del repo)

1. En Vercel → Project → Settings → Environment Variables (**Production**):
   - `CRON_SECRET`: si no existe, créalo (`openssl rand -base64 32`). Guarda el valor en tu gestor de contraseñas: lo vas a pegar en Vault en el Paso 2.
   - `SK_SECRETO_ENLACES`: créalo con `openssl rand -base64 32`. **No** lo compartas ni lo pegues en ningún chat.
   - `LIMPIEZA_HUERFANOS`: **no la crees todavía** (la limpieza queda apagada hasta que el respaldo del bucket corra con datos).
2. Revisa que **Preview** no tenga `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` ni `SK_SECRETO_ENLACES` de producción.

**Solo lectura** (SQL Editor):

```sql
select extname, extversion from pg_extension
 where extname in ('pg_cron', 'pg_net', 'supabase_vault') order by extname;
select count(*) as secretos_ya_creados from vault.decrypted_secrets
 where name in ('saskesita_cron_secret', 'saskesita_url_avisos');
select jobid, jobname, schedule, active from cron.job order by jobid;
```

Esperado: tres extensiones; `secretos_ya_creados = 0`; solo `1 | vencer-anticipos-saskesita` y `2 | liberar-reservas-saskesita`. Si ya existe algún job `*-saskesita` distinto, **detente** y avisa.

## Paso 1 · Después de aplicar la 0036 (solo lectura)

**a) Funciones y permisos de 3f**

```sql
select f,
       has_function_privilege('anon', f::regprocedure, 'execute')          as anon,
       has_function_privilege('authenticated', f::regprocedure, 'execute') as autenticado,
       has_function_privilege('service_role', f::regprocedure, 'execute')  as servidor
  from unnest(array[
    'public.tomar_avisos(integer,uuid)', 'public.marcar_aviso(bigint,text,text)',
    'public.programar_recordatorios()',
    'public.salud_procesos()', 'public.alertas_panel()',
    'public.enviar_aviso_prueba(boolean)', 'public.marcar_aviso_rebotado(bigint,text)',
    'public.resumen_diario_tienda()', 'public.mantenimiento_diario()', 'public.disparar_avisos()',
    'public._aviso_por_cambio()', 'public._premisa_aviso(public.avisos)', 'public._render_aviso(public.avisos)',
    'public._regla_no_liquidada_efectiva(uuid)', 'public._cuota_subidas()'
  ]) f;
```

Esperado: `anon = false` en las 15. `autenticado = true` **solo** en `salud_procesos`, `alertas_panel`, `enviar_aviso_prueba` y `marcar_aviso_rebotado`. `servidor = true` **solo** en esas cuatro (privilegio por defecto de Supabase; revisan el rol adentro) y en `tomar_avisos`, `marcar_aviso` y `programar_recordatorios` (su `grant`); `servidor = false` en las otras ocho (las internas y de cron). Si algo no coincide, **detente** y avisa: no lo corrijas a mano.

**b) Trigger y jobs**

```sql
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.pedidos'::regclass and tgname = 'trg_pedidos_avisos';
select jobid, jobname, schedule, active from cron.job where jobname like '%-saskesita' order by jobid;
```

Esperado: `trg_pedidos_avisos | O`. Los jobid 1 y 2 sin cambios, más `recordatorios-saskesita` (`15 * * * *`), `resumen-retrasos-saskesita` (`0 14 * * *`) y `mantenimiento-saskesita` (`30 10 * * *`), los tres `active = true`. **Todavía no** existe `avisos-saskesita`.

**c) La bandeja descarta mientras la tienda está apagada** (después de que alguien cambie el estado de un pedido o de la primera corrida de `recordatorios-saskesita`):

```sql
select tipo, count(*) from public.avisos
 where descartado_en is not null and ultimo_error = 'inactivo'
 group by tipo order by tipo;
select count(*) as pendientes from public.avisos where enviado_en is null and descartado_en is null;
```

Esperado: solo filas «inactivo»; `pendientes = 0`.

## Paso 2 · Vault y job de avisos

1. En una consulta nueva, pega **tu** valor de `CRON_SECRET` (el mismo de Vercel) y ejecuta:

   ```sql
   select vault.create_secret('<mismo valor que CRON_SECRET>', 'saskesita_cron_secret');
   select vault.create_secret('https://saskesitashop.com.mx/api/avisos/procesar', 'saskesita_url_avisos');
   ```

   Después borra la consulta del editor (el valor no debe quedar guardado como «snippet»).
2. Abre `saskesita/supabase/snippets/0036_programar_avisos.sql` del PR, pega todo su contenido en una consulta nueva y pulsa **Run**. Si responde `FALTAN_SECRETOS_VAULT`, repite el punto 1.

**Verificar (solo lectura):**

```sql
select jobid, jobname, schedule, command, active from cron.job where jobname = 'avisos-saskesita';
select count(*) from vault.decrypted_secrets where name in ('saskesita_cron_secret', 'saskesita_url_avisos');
```

Esperado: una fila `avisos-saskesita | */5 * * * * | select public.disparar_avisos(); | t`; el conteo da `2`.

Diez minutos después:

```sql
select status, return_message, start_time from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'avisos-saskesita')
 order by start_time desc limit 3;
select proceso, error, creado_en from public.procesos_incidencias
 where proceso = 'disparar_avisos' order by creado_en desc limit 5;
```

Esperado: `succeeded`; ninguna incidencia `FALTAN_SECRETOS_VAULT` posterior al punto 2. Mientras no haya avisos pendientes, el job no llama a la tienda web (no aparece nada nuevo en `avisos_disparos`): eso es correcto antes del despliegue.

**Si rotas `CRON_SECRET`** (en Vercel), actualiza Vault con el mismo valor y repite la prueba del Paso 5.1:

```sql
select vault.update_secret((select id from vault.secrets where name = 'saskesita_cron_secret'), '<nuevo valor>');
```

## Paso 4 · Después del despliegue (solo lectura, desde tu terminal)

```bash
read -s CRON_SECRET   # pega el valor y Enter; no queda en el historial
curl -s -o /dev/null -w '%{http_code}\n' https://saskesitashop.com.mx/api/avisos/procesar
curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/avisos/procesar
curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/cron/revalidar-config
unset CRON_SECRET
```

Esperado: `401`; `{"ok":true,"enviados":0,"fallidos":0}`; `{"ok":true}`. Un `503` significa que falta `CRON_SECRET` en Vercel (Production).

`/api/cron/revalidar-config` es la forma de «invalidar la etiqueta `config`» que piden los Pasos 1.5 y 5.2. Antes del despliegue esa ruta no existe: en el Paso 1 se invalida guardando de nuevo la Configuración en el panel.

## Paso 5.1 · Prueba de correo (compuerta del encendido)

1. En el panel → Configuración, pulsa «Enviar prueba» (inmediata) y luego «Enviar prueba programada». Llegan a los correos de `avisos.correos_tienda`.
2. **Solo lectura**, hasta 10 minutos después:

   ```sql
   select id, datos->>'programado' as programado, creado_en, enviado_en, intentos, ultimo_error, descartado_en
     from public.avisos where tipo = 'prueba' order by id desc limit 2;
   select d.request_id, d.creado_en, r.status_code, r.timed_out, r.error_msg
     from public.avisos_disparos d
     left join net._http_response r on r.id = d.request_id
    order by d.creado_en desc limit 3;
   ```

   Esperado: las dos filas con `enviado_en` no nulo, a ≤ 10 minutos de `creado_en`, y `descartado_en` nulo; el disparo más reciente posterior a la prueba programada con `status_code = 200` y `timed_out = false`. Si `status_code = 401`, el secreto de Vault no coincide con `CRON_SECRET`; si es `503`, falta en Vercel; si `enviado_en` sigue nulo con `ultimo_error` de Resend, revisa el dominio verificado.
3. **No** sigas al `0036_activar.sql` sin las dos pruebas enviadas.

## Paso 7 · Observar (solo lectura)

```sql
select tipo, count(*) filter (where enviado_en is not null) as enviados,
       count(*) filter (where descartado_en is not null and ultimo_error <> 'inactivo') as descartados,
       count(*) filter (where enviado_en is null and descartado_en is null) as pendientes
  from public.avisos where creado_en > now() - interval '24 hours'
 group by tipo order by tipo;
select ultimo_error, count(*) from public.avisos
 where descartado_en > now() - interval '24 hours' and ultimo_error <> 'inactivo'
 group by ultimo_error order by 2 desc;
select proceso, error, count(*) from public.procesos_incidencias
 where creado_en > now() - interval '24 hours' group by proceso, error;
```

Esperado: `pendientes` cerca de 0; descartes solo por `caducado`, `premisa` o `agrupado:…`; ninguna incidencia repetida. El panel muestra lo mismo en «Salud de procesos» y en el banner de alertas.

## Si algo sale mal

**Detener los correos sin tocar nada más** (se puede deshacer):

```sql
update public.configuracion set valor = jsonb_set(valor, '{pausado}', 'true') where clave = 'avisos';
```

Con la pausa, nadie toma avisos y la caducidad sigue corriendo. Para reanudar, el mismo `update` con `'false'`.

**Detener los procesos nuevos de la 0036** (sin tocar los jobid 1 y 2; no da error si el job de avisos todavía no existe):

```sql
select cron.unschedule(jobname) from cron.job where jobname = 'avisos-saskesita';
select cron.alter_job(jobid, active := false) from cron.job
 where jobname in ('recordatorios-saskesita', 'resumen-retrasos-saskesita', 'mantenimiento-saskesita');
```

Para reactivarlos:

```sql
select cron.alter_job(jobid, active := true) from cron.job
 where jobname in ('recordatorios-saskesita', 'resumen-retrasos-saskesita', 'mantenimiento-saskesita');
```

y vuelve a correr el snippet del Paso 2 (crea otra vez `avisos-saskesita`).

**Quitar 3f por completo** es solo un último recurso de los anexos del runbook de 3k (spec §11: se corrige hacia adelante con una 0036a). Las funciones de 3f son nuevas y no hay cuerpos viejos que restaurar:

```sql
select cron.unschedule(jobname) from cron.job
 where jobname in ('avisos-saskesita', 'recordatorios-saskesita', 'resumen-retrasos-saskesita', 'mantenimiento-saskesita');
drop trigger if exists trg_pedidos_avisos on public.pedidos;
drop function if exists
  public.tomar_avisos(int, uuid), public.marcar_aviso(bigint, text, text),
  public.programar_recordatorios(), public.resumen_diario_tienda(), public.mantenimiento_diario(),
  public.disparar_avisos(), public.salud_procesos(), public.alertas_panel(),
  public.enviar_aviso_prueba(boolean), public.marcar_aviso_rebotado(bigint, text),
  public._aviso_por_cambio(), public._premisa_aviso(public.avisos), public._render_aviso(public.avisos),
  public._regla_no_liquidada_efectiva(uuid), public._cuota_subidas();
```

Los secretos de Vault se pueden dejar: sin el job no se usan.
