# Aplicar 0042 · Panel «Hoy» (fase 6)

Crea dos funciones de **solo lectura** para el panel: `tareas_hoy` (la pantalla «Hoy») y `ventas_por_mes` (las ventas por mes de «Reportes»). Además deja que la tienda web lea **una** clave de configuración, `portada` (la marquesina de avisos), igual que ya lee los textos legales. **No cambia datos ni tablas.**

**Antes de todo:** esta fase va después de la fase 3 completa (0037), de M1 (fase 7a) y del script de preventas (fase 5). Compruébalo en el SQL Editor de producción, solo lectura:

```sql
select public.version_esquema() as esquema,
       to_regclass('public.franquicias') is not null as m1,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'productos'
                  and column_name = 'preventa_cierre_en') as preventas,
       has_function_privilege('authenticated', 'public.validar_pago(uuid,boolean)'::regprocedure, 'execute') as validar_pago_abierto,
       to_regclass('public.avisame') is not null as avisame;
```

Esperado: `esquema` 36 o más, `m1` true, `preventas` true y `validar_pago_abierto` false. Si algo no cuadra, **detente**: falta una fase anterior. `avisame` (la tabla de la 0039, fase 4) debe salir `true`, porque la 0039 se aplica antes que la 0040. Si sale `false`, falta la fase 4: no bloquea esta guía (con `false`, «Hoy» solo no muestra la cola «Avísame» en «Catálogo», y la función la agrega sola cuando la tabla existe, sin volver a aplicar nada), pero avísale al usuario.

**Orden:** primero el SQL en producción, después el merge del PR. Si el merge llegara antes, «Hoy» y «Reportes» muestran un aviso de error (falta la función) y la tienda web sigue igual.

Archivo: `saskesita/supabase/migrations/0042_panel_hoy.sql` (usa el número final que diga el PR).

## 0. Respaldo (obligatorio: el plan Free no guarda respaldos de datos)

Desde tu equipo, en `saskesita/` y con la CLI enlazada al proyecto de producción. Los archivos van a `~/respaldos-saskesita/`, **fuera del repositorio** (traen datos personales):

```bash
mkdir -p ~/respaldos-saskesita
supabase db dump --linked -f ~/respaldos-saskesita/respaldo-esquema-$(date +%Y%m%d).sql
supabase db dump --linked --role-only -f ~/respaldos-saskesita/respaldo-roles-$(date +%Y%m%d).sql
supabase db dump --linked --data-only --use-copy -f ~/respaldos-saskesita/respaldo-datos-$(date +%Y%m%d).sql
ls -lh ~/respaldos-saskesita   # los 3 archivos, el de datos con más de 0 bytes
```

Guárdalos cifrados.

## 1. Lecturas previas: solo SELECT

```sql
select to_regprocedure('public.tareas_hoy()') hoy, to_regprocedure('public.ventas_por_mes(integer)') ventas;
```

Esperado: las dos vacías. Si salen con valor, el script ya se aplicó: se puede volver a correr sin daño (es idempotente).

```sql
select policyname from pg_policies where schemaname = 'public' and tablename = 'configuracion' order by 1;
```

Anota la lista: después debe salir la misma más `configuracion_select_portada_publica`.

## 2. Aplicar

1. Abre el archivo de la migración del PR.
2. Copia **todo** su contenido (empieza con un comentario, sigue con `begin;` y termina con `commit;`) en una consulta nueva y pulsa **Run**.

Esperado: «Success. No rows returned». Todo va en una transacción: si sale un error, **no se cambió nada**.
- `Falta la 0036…`, `Falta M1…` o `Falta el script de preventas…`: falta una fase anterior; avisa.
- `canceling statement due to lock timeout`: alguien usaba la tabla; espera 5 minutos y vuelve a pulsar **Run**.
- Cualquier otro error: copia el mensaje completo y avisa.

## 3. Verificar: solo lectura

```sql
select p.oid::regprocedure as funcion, p.prosecdef as definer, p.proconfig as config
  from pg_proc p
 where p.oid in ('public.tareas_hoy()'::regprocedure, 'public.ventas_por_mes(integer)'::regprocedure);
```

Esperado: 2 filas, `definer` true y `config` `{search_path=""}`.

```sql
select has_function_privilege('anon', 'public.tareas_hoy()', 'execute') as anon_hoy,
       has_function_privilege('authenticated', 'public.tareas_hoy()', 'execute') as personal_hoy,
       has_function_privilege('anon', 'public.ventas_por_mes(integer)', 'execute') as anon_ventas,
       has_function_privilege('authenticated', 'public.ventas_por_mes(integer)', 'execute') as personal_ventas;
```

Esperado: `false | true | false | true`. (Adentro, cada función entra por la misma puerta que el resto del panel, que exige el segundo factor a las cuentas que lo tienen, y revisa el rol: una clienta con sesión, o una sesión sin su segundo factor, recibe `ROL_INSUFICIENTE`.)

```sql
select policyname, roles, cmd, qual from pg_policies
 where schemaname = 'public' and tablename = 'configuracion' and policyname = 'configuracion_select_portada_publica';
```

Esperado: 1 fila, `{anon,authenticated}`, `SELECT`, `(clave = 'portada'::text)`.

```sql
begin;
set local role anon;
select count(*) from public.configuracion where clave = 'portada';
rollback;
```

Esperado: «Success. No rows returned» (el editor solo muestra el `rollback`; si la lectura fallara, saldría el error).

## 4. Registrar la migración en el historial (opcional)

Solo si existe la tabla (`select to_regclass('supabase_migrations.schema_migrations');` no vacío):

```sql
insert into supabase_migrations.schema_migrations (version, name) values ('0042', 'panel_hoy') on conflict do nothing;
```

El 0042 lo fijó el cruce de planes; si el PR dice otro número, usa el del PR.

## 5. Después

1. Haz merge del PR y espera a que Vercel publique.
2. Entra al panel **desde el celular**: debe abrir «Hoy» con la barra de abajo (Hoy · Comprobantes · Pedidos · Preventas · Más).
3. «Reportes» → «Ventas por mes» con datos; «Portada» abre sin error.
4. Si «Hoy» dice que no pudo leer las tareas: `notify pgrst, 'reload schema';` en el SQL Editor y recarga.

## 6. Si algo sale mal (reversa)

**Primero el código, después la base:**

1. Revierte el PR (`git revert` del merge y merge del revert). Si usas *Instant Rollback* de Vercel, después haz «Undo rollback» o `vercel promote` del despliegue bueno (en Hobby solo vuelve un paso).
2. Si la dueña ya guardó la marquesina, expórtala a CSV:

```sql
select clave, valor from public.configuracion where clave in ('portada', 'mostrar_agotados');
```

3. Pega esto y pulsa **Run**:

```sql
begin;
drop policy if exists configuracion_select_portada_publica on public.configuracion;
drop function if exists public.tareas_hoy();
drop function if exists public.ventas_por_mes(int);
commit;
```

La fila `portada` puede quedarse: sin la policy, la tienda ya no la lee.

4. Verifica: `select to_regprocedure('public.tareas_hoy()'), to_regprocedure('public.ventas_por_mes(integer)');` → las dos vacías.
