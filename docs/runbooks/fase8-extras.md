# Fase 8 · Extras: guía de operación

Pasos que **no** son código y que hace la usuaria. Contra producción solo se hacen GET y SELECT; el único script (M4-A, §4) se pega en el SQL Editor con respaldo antes.

Cada pieza de la fase 8 es condicional: se programa y se fusiona solo si se cumple su compuerta. **Empieza ya las mediciones de §2, §3 y §4:** la sonda y el índice necesitan 7 días.

**Tráfico mínimo:** E7 (§3) y la medición con visitas reales (§1) solo valen con visitas. El mínimo es **300 visitantes en 7 días**, que se leen en Vercel → Analytics → Visitors (solo cuenta a quien aceptó las cookies). Sin él, la proyección de E7 saldría casi en cero y la aprobaría sin medir nada.

**Al fusionar el PR de la fase 8, elige «Create a merge commit»**, nunca «Squash and merge» ni «Rebase and merge»: squash junta todas las piezas en un solo commit (el `git revert` de §1 y §3 quitaría todo, no solo una pieza) y rebase cambia los SHA que anotas en §0.

## 0. Registro de compuertas

| Pieza | Compuerta | Fecha | Resultado | Commit |
|---|---|---|---|---|
| Medición con visitas reales (§1) | Aviso automático activo y Aviso de privacidad al día; al cierre del mes, 300 visitantes por semana en promedio | 2026-12-03 | se hace (código listo); antes de fusionar: pendiente de confirmar el aviso automático y el Aviso de privacidad, y activar Speed Insights en Vercel | — |
| Indicador de navegación pendiente | Sin compuerta | — | — | — |
| Proxy liviano, E8 (§2) | Sonda de `/panel`: algún día con más de 2 respuestas lentas | 2026-12-03 | pendiente: falta correr la sonda 7 días | — |
| Precarga por intención, E7 (§3) | Ningún cupo de Hobby proyectado arriba del 50 % y 300 visitantes en esos 7 días (antes y después de fusionar) | 2026-12-03 | pendiente: sin tráfico para medir (menos de 300 visitantes en 7 días) | — |
| Retiro de la compatibilidad de la búsqueda (§4) | 7b fusionada, M2 aplicada en producción y `/api/health` como anon sin avisos 7 días | 2026-12-03 | pendiente: falta llevar la 7b y M2 a producción y 7 días de `/api/health` sin avisos | — |
| M4-A (§4) | Compatibilidad retirada **y desplegada**; `idx_scan` quieto 7 días contados desde ese despliegue | 2026-12-03 | pendiente: falta desplegar el retiro de la compatibilidad | — |
| M4-B (§4) | Media > 30 ms, máximo > 300 ms o más de 2 000 activos | 2026-12-03 | no se cumple | — |

En «Resultado» va «se hace», «no hace falta», «no se activa» o «pendiente» (con lo que falta). En «Commit» va el SHA corto con el que entró la pieza: lo usan los `git revert` de §1 y §3. Esta tabla la escribe la Tarea 8 del plan en un commit de documentación aparte: los commits de las piezas no la tocan, para que su `git revert` no choque con ella.

## 1. Medición con visitas reales (Speed Insights, un mes; decisión S6-7)

**Antes de fusionar (compuerta):**
1. El aviso automático de cron-job.org ya corre (guía `fase2-velocidad.md` §3): la medición va «después del aviso automático» (spec de la Sección 6, A.5).
2. El Aviso de privacidad publicado menciona la medición de visitas con consentimiento (Vercel Analytics y Speed Insights), o el abogado dijo que no hace falta. Hoy el aviso dice «No utilizamos cookies ni tecnologías de rastreo no esenciales».

**Al fusionar:**
1. Vercel → el proyecto → **Speed Insights** → **Enable**, antes del merge: las rutas `/_vercel/speed-insights/*` aparecen en el siguiente despliegue.
   - Es gratis en Hobby: 10 000 eventos en 30 días móviles, compartidos por el equipo.
   - Si se pasa del cupo, Vercel pausa la recolección al menos 14 días y no cobra.
   - En Hobby solo muestra el puntaje RES (Real Experience Score) por ruta, en vistas de 24 h y 7 días.
2. Haz el merge con **«Create a merge commit»** (arriba: nunca squash ni rebase).
3. Anota en §0 la fecha y el SHA del commit `feat(medicion): …`, tal como aparece en `main` (`git log origin/main --oneline --grep='feat(medicion)'`).
4. Solo se mide a quien acepta las cookies analíticas, y nunca las páginas de pedido, cuenta, pago, acceso ni panel.

**Al cumplir un mes:**
1. Anota en §0 el RES de `/`, `/catalogo` y `/producto/[slug]` (vista de 7 días) y los visitantes del mes (Vercel → Analytics → Visitors, 30 días).
2. **Tráfico mínimo:** si el promedio es menor de 300 visitantes por semana (el mes juntó menos de unos 1 300), la muestra es chica: anótalo en §0, **no retires** Speed Insights, no uses ese RES para decidir las sugerencias (P17) y repite el paso 1 al mes siguiente. Con 300 o más, compártelo: sirve para decidir las sugerencias mientras se escribe (P17).
3. Retira la medición (cambia `<SHA>` por el de §0):

   ```bash
   cd /RUTA/saskesitashop
   git fetch origin && git switch -c chore/retirar-speed-insights origin/main
   git show --stat --format='%h %s' <SHA>
   ```

   Ese commit debe listar solo `package.json`, `package-lock.json`, `src/components/AnalyticsConsentido.tsx`, `src/lib/medicion/rutas-medidas.ts` y dos pruebas. Si lista más archivos (el PR se fusionó con squash), **no sigas** y avisa. Si todo coincide:

   ```bash
   git revert --no-edit <SHA> || git revert --abort
   cd saskesita && npm ci && npm run build && npm run perf:presupuesto
   ```

   Si `git revert` dice `CONFLICT`, el `--abort` deja todo como estaba: avisa a quien mantiene el código. A mano se quita así:
   - En `src/components/AnalyticsConsentido.tsx`, borra `<SpeedInsights beforeSend={sinRutasPrivadas} />`, los `import("@vercel/speed-insights/next")` e `import("@/lib/medicion/rutas-medidas")`, y sus nombres (`{ SpeedInsights }` y `{ sinRutasPrivadas }`) en el `.then` de `Medicion`.
   - Borra `src/lib/medicion/rutas-medidas.ts`, `tests/unit/rutas-medidas.test.ts` y `tests/medicion-visitas.publico.spec.ts`.
   - Después corre `npm uninstall @vercel/speed-insights`.

   Abre el PR, espera el CI en verde y haz el merge (con «Create a merge commit»).
4. Ya con el revert en producción: Vercel → Speed Insights → **Disable**.

## 2. Sonda del proxy (compuerta de E8)

Sin sesión, `/panel` responde un 307 a `/login` desde el proxy, sin renderizar ninguna página. Su tiempo hasta el primer byte (columna 4) es el tramo del proxy.

Desde una computadora **en México**, con el aviso automático ya activo:

```bash
crontab -e
```

y agrega (cambia la ruta):

```cron
SHELL=/bin/bash
0 1,5,9,13,17,21 * * * sleep $((RANDOM \% 3600)); cd /RUTA/saskesita && scripts/perf/sonda-fria.sh /panel / /catalogo >> $HOME/sonda-proxy.tsv
```

Son 6 horas al azar por día. A los 7 días:

```bash
awk -F'\t' '$2 == "/panel" && ($3 == "000" || $4 > 1.0) { split($1, d, "T"); n[d[1]]++ } END { for (k in n) if (n[k] > 2) print k, n[k] }' $HOME/sonda-proxy.tsv | sort
```

- **Imprime al menos un día** → el proxy pasa de 1 s más de 2 veces al día (spec §3.10): **E8 se hace**.
- **No imprime nada** → E8 no hace falta. Anótalo en §0.
- En `/panel` la columna 3 debe decir `307` (o `000` si no respondió) y la 6, `si`.
- Al terminar, quita la línea del crontab.

## 3. Uso de Vercel (compuerta de E7)

En Vercel → Usage, la proyección de un cupo es `uso de los últimos 7 días ÷ 7 × 30`. Lee el uso al inicio (día 0) y al final (día 7) y resta.

| Cupo de Hobby | 50 % |
|---|---|
| Invocaciones (1M) | 500 000 |
| Active CPU (4 h) | 2 h |
| Memoria (360 GB-h) | 180 GB-h |
| CDN (1M) | 500 000 |
| Runtime Cache, escrituras (200K) | 100 000 |

**Tráfico mínimo en cada revisión:** lee también Vercel → Analytics → Visitors de esos mismos 7 días. Con menos de **300 visitantes**, la proyección no mide nada (sale casi en cero con cualquier cosa): no la uses para aprobar ni para descartar.

**Antes de programar E7:** proyecta los 7 días anteriores y lee los visitantes.
- Menos de 300 visitantes → E7 no se programa todavía: anótalo en §0 como «pendiente: sin tráfico» y repite cuando la tienda empiece a vender.
- Algún cupo ya pasa del 50 % → E7 no se activa: anótalo en §0.

**Después de fusionar E7:** repite la proyección con los 7 días siguientes al despliegue (y haz el merge con «Create a merge commit»; ver arriba).
- Menos de 300 visitantes en esos 7 días → la revisión no cuenta: anota «en vigilancia» en §0 y repítela cada 7 días hasta que una semana junte 300.
- Algún cupo pasa del 50 % → apágala (cambia `<SHA>` por el de §0):

```bash
cd /RUTA/saskesitashop
git fetch origin && git switch -c chore/apagar-precarga-intencion origin/main
git show --stat --format='%h %s' <SHA>
```

Ese commit debe listar solo `src/components/tienda/EnlaceIntencion.tsx`, `src/components/tienda/TarjetaProducto.tsx` y `tests/precarga-intencion.publico.spec.ts`. Si lista más archivos (el PR se fusionó con squash), **no sigas** y avisa. Si coincide:

```bash
git revert --no-edit <SHA> || git revert --abort
cd saskesita && npm run build && npm run perf:presupuesto
```

Si `git revert` dice `CONFLICT`, el `--abort` deja todo como estaba: avisa a quien mantiene el código. Apagarla a mano es un cambio de una línea: en `src/components/tienda/EnlaceIntencion.tsx`, `prefetch={intencion}` pasa a `prefetch={false}`.

Abre el PR, espera el CI en verde y haz el merge (con «Create a merge commit»). Anota en §0 el resultado de los 7 días, se quede o se apague.

## 4. Búsqueda (M4)

**Cada mes, en el SQL Editor de producción (solo lectura):**

```sql
-- 1. ¿Alguien usa todavía el índice viejo de nombre?
select idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) as tamano
  from pg_catalog.pg_stat_user_indexes
 where indexrelname = 'idx_productos_nombre_trgm';

-- 2. ¿Cuánto tarda buscar_catalogo?
select calls, round(mean_exec_time::numeric, 1) as media_ms, round(max_exec_time::numeric, 1) as max_ms
  from extensions.pg_stat_statements
 where query ilike '%buscar_catalogo%'
 order by calls desc
 limit 5;

-- 3. ¿Cuántos productos activos hay?
select count(*) as activos from public.productos where estado = 'activo';
```

**Antes de M4-A: retirar la compatibilidad de la búsqueda (spec §5, paso 4).** La 7b deja en el código una versión de compatibilidad que, si falta M2, cae a la consulta vieja (`ilike("nombre", …)`), y esa consulta es la que usa `idx_productos_nombre_trgm`. Hay que quitarla antes de borrar el índice. Compuerta (las tres):
1. La 7b está fusionada y M2 está aplicada en producción (con su verificación como anon, ya hecha en el ciclo de M2).
2. `/api/health` como anon dice `ok` en la búsqueda (cambia `<dominio>`):

   ```bash
   curl -s https://<dominio>/api/health | grep -o 'busqueda_catalogo[^,}]*'
   ```

   Debe imprimir `busqueda_catalogo":"ok"`.
3. En cron-job.org, el historial del aviso automático no muestra fallos en los últimos 7 días (un 503 de `/api/health` llega como correo).

Con las tres, el plan corre su Tarea 6. Cuando ese PR llegue a producción, **anota la fecha del despliegue** (Vercel → Deployments): de ahí se cuentan los 7 días de M4-A.

**Compuerta de M4-A (borrar `idx_productos_nombre_trgm`):**
1. La compatibilidad ya se retiró y **ya está desplegada en producción** (la consulta vieja `ilike("nombre", …)` ya no está en `src/lib/datos/catalogo.ts`).
2. La consulta 1 da el mismo `idx_scan` en dos lecturas separadas por 7 días o más, y **las dos lecturas son posteriores a ese despliegue**. Si la segunda es **menor**, las estadísticas se reiniciaron: vuelve a empezar los 7 días.

**Aplicar M4-A** (solo si la compuerta se cumplió y el PR trae el script; el archivo es la 0045 del cruce de planes, o el número que diga el PR):
1. Respaldo, desde tu equipo, en `saskesita/` y con la CLI enlazada al proyecto de producción. Los archivos van **fuera del repositorio** (traen datos personales):

   ```bash
   mkdir -p ~/respaldos-saskesita
   supabase db dump --linked -f ~/respaldos-saskesita/respaldo-esquema-$(date +%Y%m%d).sql
   supabase db dump --linked --role-only -f ~/respaldos-saskesita/respaldo-roles-$(date +%Y%m%d).sql
   supabase db dump --linked --data-only --use-copy -f ~/respaldos-saskesita/respaldo-datos-$(date +%Y%m%d).sql
   ls -lh ~/respaldos-saskesita
   ```

   Guárdalos cifrados.
2. Pega en el SQL Editor el archivo `saskesita/supabase/migrations/0045_m4_quitar_indice_nombre_trgm.sql` del PR (o el número que diga el PR, si la 0045 ya estaba ocupada) y ejecútalo. Es lo primero; el merge va después.
3. Verifica (solo lectura); debe dar `true`:

   ```sql
   select to_regclass('public.idx_productos_nombre_trgm') is null as quitado;
   ```

4. Registro (opcional, solo si existe `supabase_migrations.schema_migrations`):

   ```sql
   insert into supabase_migrations.schema_migrations (version, name)
   values ('0045', 'm4_quitar_indice_nombre_trgm') on conflict do nothing;
   ```

5. Haz el merge del PR.

**Reversa de M4-A** (vuelve a crear el índice como lo dejó la 0018):

```sql
create index if not exists idx_productos_nombre_trgm
  on public.productos using gin (nombre gin_trgm_ops);
```

**Compuerta de M4-B:** la consulta 2 da una media de más de 30 ms o un máximo de más de 300 ms, o la 3 da más de 2 000 productos activos. Si se cumple, avisa: se escribe un plan corto para el índice trigram sobre `busqueda` (spec de la Sección 6, §1.6). Mientras no se cumpla, no se hace nada.
