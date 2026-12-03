# Aplicar M2 y M3 · Búsqueda del catálogo (fase 7b)

**M2** crea una sola función de lectura, `buscar_catalogo`. La tienda web la usa para el catálogo, la búsqueda, la portada y los productos relacionados. **M3** la reemplaza por una versión que además marca las preventas cerradas o sin lugares. Ninguna de las dos **cambia ni borra datos**: solo crean o reemplazan esa función.

**Orden:** primero **todo** el SQL que traiga el PR y después el merge del PR. Si el merge llegara antes, la tienda web sigue funcionando con la consulta anterior y `/api/health` responde 503, que el aviso automático convierte en correo.

**Si el PR trae M2 y M3** (el caso normal: la fase 5 ya está en producción), se aplican **las dos antes del merge** (pasos 2 a 5). Con solo M2 aplicada y el código nuevo publicado, M2 ignora `cierre_dias` y convierte el orden «Cierra pronto» en «Llegada»: el catálogo ordenaría por llegada sin avisar y `/api/health` no lo detecta. El código tiene una guarda para la portada (solo anuncia «Preventas por cerrar» las que traen su cierre), pero no hay que depender de ella.

**Antes de todo:**
- M1 (fase 7a) ya está en producción y su PR está fusionado.
- Para M3: el script de la fase 5 (preventas) ya está en producción. Si no lo está, el PR **no** trae M3 (va en un segundo PR, paso 7).

Archivos (si el PR dice otros números, usa esos):
- M2: `saskesita/supabase/migrations/0043_buscar_catalogo.sql`
- M3: `saskesita/supabase/migrations/0044_buscar_catalogo_preventas.sql`

## 0. Respaldo (obligatorio: el plan Free no guarda respaldos de datos)

Desde tu equipo, en `saskesita/` y con la CLI enlazada al proyecto de producción. Los archivos van a `~/respaldos-saskesita/`, **fuera del repositorio**, porque traen datos personales:

```bash
mkdir -p ~/respaldos-saskesita
supabase db dump --linked -f ~/respaldos-saskesita/respaldo-esquema-$(date +%Y%m%d).sql
supabase db dump --linked --role-only -f ~/respaldos-saskesita/respaldo-roles-$(date +%Y%m%d).sql
supabase db dump --linked --data-only --use-copy -f ~/respaldos-saskesita/respaldo-datos-$(date +%Y%m%d).sql
ls -lh ~/respaldos-saskesita   # los 3 archivos, el de datos con más de 0 bytes
```

Guárdalos cifrados.

## 1. Lecturas previas: solo SELECT

En el SQL Editor de producción (Supabase → SQL Editor → New query). Anota cada resultado con la fecha de hoy.

**a) M1 y la expand de la fase 3 ya están; M2 todavía no**

```sql
select to_regprocedure('public.normalizar_busqueda(text)') is not null as m1,
       to_regprocedure('public.buscar_catalogo(jsonb)') is null as sin_m2,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'productos'
                  and column_name = 'anticipo_minimo_monto') as expand_fase3;
```

Esperado: `true | true | true`. Si `m1` o `expand_fase3` salen `false`, **detente**: falta una fase anterior. Si `sin_m2` sale `false`, M2 ya estaba: salta al paso 3 para verificarla.

**b) Dónde está pg_trgm**

```sql
select extnamespace::regnamespace from pg_extension where extname = 'pg_trgm';
```

Esperado: `public`. Si sale otro esquema, **detente** y avisa: M2 se ajusta antes de aplicarla.

**c) La similitud que usa la búsqueda «parecida»**

```sql
select public.word_similarity('miku', public.normalizar_busqueda('x Figura Mikasa'));
```

Esperado: `0.6`. Anota la cifra; si es otra, avisa antes de seguir.

**d) Cuántos productos activos hay (para comparar en el paso 3)**

```sql
select count(*) from public.productos where estado = 'activo';
```

## 2. Aplicar M2

1. Abre el archivo de M2 del PR.
2. Copia **todo** su contenido (empieza con un comentario, sigue con `begin;` y termina con `commit;`) en una consulta nueva y pulsa **Run**.

Esperado: «Success. No rows returned». Todo va en una sola transacción: si sale un error, **no se cambió nada**.
- `Falta M1…`, `Falta la expand 0036…` o `pg_trgm no está en public…`: detente y avisa.
- `canceling statement due to lock timeout`: espera 5 minutos y vuelve a pulsar **Run**.
- Cualquier otro error: copia el mensaje completo y avisa.

## 3. Verificar como postgres: solo lectura

```sql
select prosecdef, provolatile, proconfig,
       has_function_privilege('anon', oid, 'execute') as anon
  from pg_proc where oid = 'public.buscar_catalogo(jsonb)'::regprocedure;
```

Esperado: `false | s | {search_path=""} | true`.

```sql
select (public.buscar_catalogo('{"por_pagina":0}') ->> 'total')::int as total;
```

Esperado: el mismo número que en el paso 1d. Por omisión también se listan los agotados, marcados.

## 4. Verificar como anónimo (lo que ve la tienda web): solo lectura

```sql
begin;
set local role anon;
select public.buscar_catalogo('{"q":"sakura","por_pagina":3}');
select public.buscar_catalogo('{"por_pagina":1,"facetas":true}');
rollback;
```

Esperado: «Success. No rows returned». El editor solo muestra la **última** sentencia (`rollback`); si una de las consultas fallara (por ejemplo, `permission denied`), saldría el error en su lugar.

## 5. Aplicar M3 (solo si el PR la trae; va ANTES del merge)

Si el PR no trae el archivo de M3, salta al paso 6: M3 va en un segundo PR (paso 7).

```sql
select to_regprocedure('public.preventa_resumen(uuid[])') is not null as fase5;
```

Esperado: `true`. Si sale `false`, **detente**: el PR no debería traer M3 todavía. Avisa.

1. Pega **todo** el archivo de M3 y pulsa **Run**. Esperado: «Success. No rows returned». Si sale `Falta M2…` o `Falta el script de la fase 5…`, detente y avisa.
2. Verifica:

```sql
select public.buscar_catalogo('{"tipo":"preventa","orden":"cierre","por_pagina":1}') ->> 'orden';
```

Esperado: `cierre`. Si sale `llegada`, M3 no quedó aplicada: **no hagas el merge**.

3. Repite el paso 4 (como anónimo).

## 6. Merge y comprobación

1. Haz merge del PR.
2. Cuando Vercel publique, abre `https://saskesitashop.com.mx/api/health`. Esperado: `"status":"ok"` y `"busqueda_catalogo":"ok"`.
3. Si dice `"busqueda_catalogo":"fail"` o la tienda muestra un error de esquema (PGRST202), recarga el esquema de la API en el SQL Editor y vuelve a abrir el enlace:

```sql
notify pgrst, 'reload schema';
```

4. En el celular: abre `/catalogo`, toca «Filtros», elige una categoría y busca «pokemon».
5. Si el PR traía M3: en la portada, «Preventas por cerrar» solo aparece con tarjetas que dicen «Cierra el …» (si ninguna cierra en 7 días, se ve «En preventa»), y en `/catalogo?preventa=1`, el orden «Cierra pronto» pone primero la que cierra antes. Si algo de eso no se ve así, repite la consulta de verificación del paso 5 (debe dar `cierre`) y avisa.
6. Al día siguiente: Supabase → Database → Query Performance, busca `buscar_catalogo`. Criterio: media de 30 ms o menos y máximo de 300 ms o menos. Si se pasa, avisa: se adelanta M4 (fase 8).

## 7. M3 en un segundo PR (solo si la fase 5 llegó a producción después del primer PR)

Aquí M2 ya está en producción y el código de M3 todavía no se publicó, así que el orden sigue siendo: primero el SQL y después el merge.

1. Repite la consulta `fase5` del paso 5. Esperado: `true`; si sale `false`, **espera**: M3 va después del script de la fase 5.
2. Pega **todo** el archivo de M3 y pulsa **Run**. Esperado: «Success. No rows returned».
3. Verifica con las dos consultas del paso 5 (la del orden `cierre` y la de anónimo del paso 4).
4. Haz merge del PR de M3. `/api/health` debe seguir en `"busqueda_catalogo":"ok"`.

## 8. Registrar las migraciones en el historial (opcional)

Solo si existe la tabla del historial (`select to_regclass('supabase_migrations.schema_migrations');` no vacío):

```sql
insert into supabase_migrations.schema_migrations (version, name) values ('0043', 'buscar_catalogo') on conflict do nothing;
insert into supabase_migrations.schema_migrations (version, name) values ('0044', 'buscar_catalogo_preventas') on conflict do nothing;
```

Usa los números finales del PR. Nunca registres números provisionales.

## 9. Si algo sale mal (reversa)

**Primero el código, después la base:**

1. Revierte el PR (`git revert` del merge y merge del revert). Si usas *Instant Rollback* de Vercel, después haz «Undo rollback» o `vercel promote` del despliegue bueno: en Hobby solo vuelve un paso y apaga la asignación automática de dominios.
2. Base:
   - **M3:** pega otra vez **todo** el archivo de M2. Redefine la función sin lo de preventas.
   - **M2:** solo con el código anterior ya publicado, pega `docs/runbooks/m2-buscar-catalogo.reversa.sql`.
3. Verifica: `select to_regprocedure('public.buscar_catalogo(jsonb)');` queda vacío tras revertir M2.

**Regla para cambios futuros:** nunca `CASCADE`. Antes de quitar o cambiar una columna que usa `buscar_catalogo` (por ejemplo `anticipo_pct`, `marca`, `preventa_cierre_en` o `preventa_cupo`) o la función `preventa_resumen`, se redefine `buscar_catalogo` en la misma transacción.

## 10. Después

Cuando `/api/health` lleve **7 días seguidos** en verde (sin correos del aviso de cron-job.org) y Sentry no tenga eventos `catalogo.migracion_faltante`, se abre el PR que retira la consulta anterior (fase 7b, Tarea 20).
