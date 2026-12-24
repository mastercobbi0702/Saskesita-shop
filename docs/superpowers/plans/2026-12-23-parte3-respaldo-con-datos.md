# Parte 3 · Respaldo diario con datos en un segundo proyecto de Supabase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cambiar el respaldo diario de solo esquema (`backup-db.yml`) por uno con base y archivos, cifrado en el runner y guardado en un segundo proyecto gratis de Supabase («saskesita-respaldos»), con una prueba semanal de restauración y un script para revisar o restaurar de verdad, sin guardar ningún dato en GitHub.

**Architecture:** Scripts pequeños con una sola tarea cada uno, en `scripts/respaldo/` (bash y Node sin dependencias) más `scripts/respaldar-archivos.mjs` (Node + `@supabase/supabase-js`). Dos workflows los encadenan: `respaldo-diario.yml` (volcar → archivos → armar y cifrar → subir → comprobar → limpiar) y `probar-restauracion.yml` (bajar el último → levantar una Supabase local desechable → restaurar la base → restaurar los archivos → comparar). El usuario corre los mismos scripts, en copias fijadas con huella, con `.superpowers/scripts/restaurar-respaldo.sh` (sobre `lib-prod.sh`). Todo se prueba en local contra la pila de trabajo, usando un depósito de la misma pila como «proyecto de respaldos» y una segunda pila desechable (puertos 54340–54349) como destino.

**Tech Stack:** Supabase CLI 3.5.0 (`supabase db dump --remote`, `supabase start --workdir`), PostgreSQL 17 / psql, GnuPG (AES256 simétrico), Node 22 + `@supabase/supabase-js` 2.120.0, bash (3.2 en la Mac del usuario, 5 en el runner), GitHub Actions (`actions/checkout@v7`, `actions/setup-node@v7`, `supabase/setup-cli@v3`), Vitest (proyectos `unit` e `integracion`).

**Spec:** `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md` (Parte 3, líneas 139–220).

## Global Constraints

- Nunca leer, crear, copiar ni modificar archivos `.env*`.
- Nunca conectarse a producción ni al proyecto de respaldos (`hnhregqfoosabkworvgt`, `*.supabase.co`, pooler, `saskesitashop.com.mx`, `--linked`, `db push`): solo la pila local saskesita (API 54331, BD 54332 `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres"`, Mailpit 54334) y la pila desechable de esta parte (project_id `saskesita-restaurar`, API 54341, BD 54342, puertos 54340–54349).
- Nunca los puertos 54321/54322/55321/55322 (otro proyecto). Nunca `supabase stop --all` (no apagar mushimushi2 ni la pila de trabajo): la pila desechable se baja con `bash scripts/respaldo/pila-temporal.sh bajar DIR`.
- Nunca `npm run types:db` (`src/types/supabase.ts` se edita a mano; esta parte no lo toca). `saskesita/supabase/config.toml` no se edita ni se sube.
- La ejecución es en el worktree `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a`, rama `feat/panel-y-respaldo`. Los comandos se corren desde `saskesita/` de ese worktree (`cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita`); las rutas de **Files** son relativas a la raíz del worktree.
- Vitest: proyectos `unit`, `contract`, `integracion`, `rls` (`npm run test:unit` / `test:contract` / `test:db`). Pruebas nuevas con `--retry=0`. Esta parte no tiene E2E ni pantallas: no aplica Playwright.
- Datos de prueba con `MARCA` (`tests/helpers/entorno.ts`); depósitos de prueba `respaldos-${MARCA}…`; correos `@saskesita.test`. Las pruebas que copian un script para que encuentre `@supabase/supabase-js` lo copian en `saskesita/.respaldo-prueba-*` (ya está en `saskesita/.gitignore`).
- Commits: `git add <rutas explícitas>` (nunca `-A` ni `.`), mensaje en español terminado en una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. El repo es PÚBLICO: nada de secretos ni datos reales (las pruebas usan la frase `frase-de-prueba-no-es-secreta`).
- Los registros de GitHub son públicos: ningún paso ni script imprime datos, rutas de archivos de clientas, URLs de proyectos ni claves; solo cifras, tamaños, nombres de tablas y de depósitos. Lo derivado de un secreto se enmascara con `::add-mask::`.
- En GitHub no se guarda ningún dato: ni `upload-artifact`, ni `actions/cache`, ni `set -x` en los workflows de respaldo.
- Todo lo que se escribe en el proyecto de respaldos va cifrado (GPG AES256 con `BACKUP_PASS`, frase por un descriptor, nunca como argumento) y con nombre `.gpg`.
- CLI de Supabase fija en `3.5.0` en los dos workflows nuevos (la misma de `pruebas-bd.yml`), con `--remote` (no `--db-url`).
- Acciones de GitHub: `actions/checkout@v7`, `actions/setup-node@v7` (Node 22), `supabase/setup-cli@v3` (las del PR #120 `chore/dependencias`).
- `@supabase/supabase-js` exacta `2.120.0` (la del `saskesita/package-lock.json` y de `lib-prod.sh`), instalada con `--ignore-scripts` fuera del repositorio.
- Depósitos respaldados: `comprobantes`, `reembolsos`, `devoluciones`, `productos`. Depósito destino: `respaldos` (privado). Nombres: `base/AAAA-MM-DD-HHMM.tar.gz.gpg`, `indices/AAAA-MM-DD-HHMM.json.gpg`, `archivos/<sha256>.gpg` (hora UTC).
- Topes: `data.sql` de 2 KB o menos falla; paquete cifrado de más de 45 MiB (47185920 bytes) falla; limpieza a los 90 días; la prueba semanal falla si el último respaldo tiene más de 36 horas; aviso si el proyecto de respaldos pasa de 800 MiB (el plan gratis da 1 GB).
- `BACKUP_PASS` de 12 caracteres o más (igual que `lib-prod.sh`).
- Textos para la dueña y el usuario en español de México, sin anglicismos, «tienda web» (no «app»). Esta parte no agrega textos para la clienta; el texto futuro del Aviso de privacidad va en la lista para el abogado (al final).
- La matriz R15 (`/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`, fuera de git) se actualiza con python (`indent=2`, `ensure_ascii=False`) y `python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py` debe salir en 0.
- Los scripts de `.superpowers/` (fuera de git) siguen el estilo de `lib-prod.sh`: bash 3.2, `${1+"$@"}` para listas vacías con `set -u`, claves solo por entorno o `read -s`.

## Lo que ya se verificó al escribir este plan (2026-12-23)

- **Ruta real del script viejo:** `scripts/respaldar-comprobantes.mjs` está en la raíz del repositorio (no en `saskesita/scripts/`). Se queda: `lib-prod.sh` (`respaldar_archivos`) y las copias fijadas de `prod/0036` y `prod/0037` lo usan con su huella.
- **`supabase db dump` (CLI 3.5.0, `--dry-run` contra la pila local):**
  - El volcado de **datos** excluye `information_schema`, `pg_*`, `graphql*`, `pgsodium*`, `vault`, `extensions`, `realtime`, `_realtime`, `supabase_migrations`, `_analytics`, `_supavisor`, `pgbouncer` y las tablas `auth.schema_migrations`, `storage.migrations`, `supabase_functions.migrations`; **incluye** `auth` y `storage` (las filas de `storage.buckets` y `storage.objects`). Corre `pg_dump --data-only` con `--schema '*'`, que **no** vuelca los datos de las tablas de configuración de las extensiones ni los de sus tablas: **no trae `cron.job`** (las tareas de pg_cron) ni ninguna fila de `cron` o `net` (corregido en la Enmienda R, 2026-12-23: antes decía que incluía `cron` y `net`; comprobado con `--dry-run` y con un volcado de solo `cron,net,vault` de la pila local, sin ningún `COPY` de `cron` ni de `net`). Por eso las tareas de pg_cron van en `extras.sql` (Tarea 7). Empieza con `SET session_replication_role = replica;` y termina con `RESET ALL;`.
  - El volcado de **esquema** excluye `auth`, `storage`, `cron`, `net`, `extensions` y `supabase_migrations`, comenta la publicación `supabase_realtime`, los event triggers y los privilegios de `supabase_admin`, y reescribe a `CREATE TABLE IF NOT EXISTS` / `CREATE OR REPLACE FUNCTION|TRIGGER`. Sí trae `CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog"` y `"supabase_vault"` (el destino tiene `cron.schedule` y `vault.create_secret` antes de los extras). En el volcado de la pila local: 65 `CREATE POLICY`, todas de `public`; **ninguna** de `storage.objects` y **ningún** disparador sobre `auth.users`; `version_esquema()` sí viene (`… AS $$ select 36 $$;`).
  - En el catálogo local hay 8 políticas propias sobre `storage.objects` (0014, 0036, 0037, 0045, 0048) y el disparador propio `trg_crear_cliente` sobre `auth.users` (0005: `execute function public.crear_cliente_para_usuario()`). Por eso el respaldo agrega `extras.sql` (Tarea 7).
- **Documentación de Supabase «Backup and Restore using the CLI»:** volcar `roles.sql` (`--role-only`), `schema.sql` y `data.sql` (`--use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes`); restaurar con `psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command 'SET session_replication_role = replica' --file data.sql`; los cambios propios en `auth` y `storage` (disparadores, políticas de `storage.objects`) se recrean aparte; los archivos de Storage no viajan en el volcado (solo sus metadatos) y se suben después con `upsert: true`; errores conocidos: comentar `ALTER … OWNER TO "supabase_admin"` en `schema.sql` y el `GRANT "postgres" TO "cli_login_postgres" …` de `roles.sql`. No viajan: historial de migraciones, secretos de Vault, ajustes de Auth, llaves de la API, Realtime.
- **Pausa del plan gratis** (https://supabase.com/docs/guides/platform/free-project-pausing y https://supabase.com/kb/faqs/platform/free-project-pausing, leídas el 2026-12-23): un proyecto gratis se pausa si «no recibe suficiente actividad de base de datos de usuarios en la última semana» («normalmente unas pocas peticiones a la base cada día»); avisan por correo cerca de una semana antes; se puede reactivar durante un año. No dicen si Storage cuenta. **Decisión:** la corrida diaria ya hace decenas de peticiones a Storage (que consulta `storage.objects` en la base) y además manda un **pulso** mínimo a la base (`auth.admin.listUsers({ page: 1, perPage: 1 })`, Tarea 4) que solo avisa si falla. El runbook dice qué hacer si llega el correo de pausa.
- **`storage.objects` en la restauración:** las políticas de `comprobantes`, `reembolsos`, `devoluciones` y `productos` revisan la carpeta (`storage.foldername(name)`), no el `owner`; subir con la service role (owner nulo) no cambia quién puede leer.
- **Vault:** `disparar_avisos` lee `saskesita_url_avisos` y `saskesita_cron_secret` de Vault, que no viaja: va cifrado con una llave propia de cada proyecto (otro proyecto no lo podría abrir) y no queremos claves en el respaldo. El respaldo guarda solo sus **nombres** (comentarios `-- vault:` de `extras.sql`) y la restauración de verdad dice cómo crearlos a mano (Tareas 7, 8, 12 y 13). La cola de `pg_net` (`net.http_request_queue`) puede traer la clave del cron en sus cabeceras: se excluye del volcado para que una restauración nunca vuelva a mandar esas llamadas.
- **pg_cron (Enmienda R, 2026-12-23):** las tareas de `cron.job` viajan en `extras.sql` como `select cron.schedule(<nombre>, <horario>, <comando>);` (citados con `format('%L')`) y, si están pausadas, con su `cron.alter_job(…, active := false)`. Probado en la pila local en una transacción deshecha y en la pila desechable: vuelven idénticas (nombre, horario, comando, activa, base, usuario, nodo y puerto), también la de `$$` de `resumen-retrasos-saskesita`.
- **pg_cron siempre en pausa al restaurar (Enmienda R2, 2026-12-24):** `restaurar-base.sh` (Tarea 8) pausa todas las tareas restauradas antes del commit también en la restauración de verdad, compara con el inventario y solo después, sin `--pausar-cron` y si la base cuadra (salida 0 o 5), vuelve a activar las que el respaldo traía activas con el SQL de `inventario.mjs activar`, que sabe cuáles venían pausadas por `extras.cron_pausadas` (commit `7458426`). Comprobado en la pila desechable con un volcado de la pila local y dos tareas de prueba (una activa que cada segundo mete una fila en `public.procesos_incidencias` y una pausada): con el script anterior la comparación corrió con «6 activas» y, con un `psql` que tarda 1 s por llamada, salió con 4 (`✗ public.procesos_incidencias: inventario 0, restaurada 2`); con el nuevo, igual de lento, la comparación vio «0 activas», salió con 5 (las dos I4 de la semilla) y después la tarea de cada segundo corrió. Detalle en la Tarea 8.
- **Hallazgos menores del cierre (Enmienda M, 2026-12-24):** `restaurar-base.sh` rechaza un segundo argumento que no sea `--pausar-cron` (o uno de más) y sale con 1 si `psql` falla al ver si existe `cron.job` (Tarea 8, `c45c935`); `respaldar-archivos.mjs restaurar` solo dice «restaura primero la base» si Storage contesta «not found» (Tarea 9, `f21148d`); «Revisar los secretos…» de `respaldo-diario.yml` rechaza un `SUPABASE_DB_URL` del puerto 6543, el runbook dice lo que de verdad se ve en cada falla y las pruebas corren el bash de los pasos del workflow (Tareas 10, 11 y 13, `296090c`); el arnés revisa que la salida de «restaurar» no traiga claves ni la frase (Tarea 12, fuera de git). Las copias fijadas se volvieron a fijar y el arnés se volvió a correr.
- **La CLI y `SUPABASE_PROJECT_ID` (Enmienda R):** la CLI 3.5.0 toma `SUPABASE_PROJECT_ID` antes que el `config.toml`; con esa variable puesta, bajar la pila temporal por `--workdir` podía apagar y borrar la pila de la tienda o la de otro proyecto. `pila-temporal.sh` la borra al empezar y «bajar» usa `supabase stop --project-id saskesita-restaurar --no-backup` (commit `bd00c68`, con `saskesita/tests/unit/respaldo-pila-temporal.test.ts`).

## Mapa de archivos

| Archivo | Responsabilidad | Tarea |
|---|---|---|
| `scripts/respaldo/inventario.mjs` | Inventario del volcado (filas por `COPY`, `version_esquema`, extras, tareas de pg_cron (y cuáles venían pausadas) y nombres de Vault, archivos), su comparación y el SQL que vuelve a activar las tareas que venían activas; sin dependencias | 1, 7, R2 |
| `scripts/respaldo/armar-paquete.sh` | Inventario + `tar.gz` + cifrado + tope de 45 MiB; borra lo que queda en claro | 2 |
| `scripts/respaldar-archivos.mjs` | Todo lo que habla con Storage: archivos, comprobar, subir-base, bajar-base, pulso, limpiar, restaurar | 3, 4, 5, 9 |
| `scripts/respaldo/pila-temporal.sh` + `pila-restaurar.toml` | Supabase local desechable y vacía (54340–54349); no obedece `SUPABASE_PROJECT_ID` | 6, R |
| `scripts/respaldo/volcar-base.sh` + `consulta-extras.sql` | Volcado de solo lectura: roles, esquema, datos, extras (políticas y disparadores de auth y storage, tareas de pg_cron y nombres de Vault), última migración | 7 |
| `scripts/respaldo/restaurar-base.sh` | Restauración en una transacción (con las tareas de pg_cron, siempre pausadas mientras compara), comparación con el inventario, y solo sin `--pausar-cron`: volver a activar las tareas que venían activas (si cuadra) y el aviso de Vault | 8 |
| `.github/workflows/respaldo-diario.yml` (borra `backup-db.yml`) | Corrida diaria | 10 |
| `.github/workflows/probar-restauracion.yml` | Prueba semanal | 11 |
| `.superpowers/scripts/restaurar-respaldo.sh`, `fijar-respaldo.py`, `prod/respaldo/` y el arnés `pruebas/probar-restaurar-respaldo.sh` (fuera de git) | Revisar o restaurar, para el usuario, con copias fijadas por huella | 12 |
| `docs/runbooks/respaldo.md`, `saskesita/tests/README.md` | Runbook y tabla de pruebas que corren solas | 13 |
| `.superpowers/scripts/matriz/cierre-parte3-respaldo.py` y la matriz R15 (fuera de git) | FX-14, paso «Hay que restaurar…» (índice 1; `7/FX-14/2` en la numeración de `verificar-referencias.py`) cubierto, y dos pasos nuevos (`7/FX-14/3` respaldo diario, `7/FX-14/4` prueba semanal) | 14 |

Pruebas: `saskesita/tests/unit/respaldo-inventario.test.ts` (1, 7, R2), `saskesita/tests/unit/respaldo-paquete.test.ts` (2), `saskesita/tests/unit/respaldo-pila-temporal.test.ts` (R), `saskesita/tests/unit/respaldo-restaurar-base.test.ts` (M: 8, con un `psql` falso), `saskesita/tests/integracion/respaldar-archivos.test.ts` (3, 4), `saskesita/tests/integracion/respaldo-limpieza.test.ts` (5), `saskesita/tests/integracion/restaurar-respaldo.test.ts` (6–9, solo con `PRUEBA_RESTAURACION=1`), `saskesita/tests/unit/respaldo-workflow.test.ts` reescrita (10, 11, 13), arnés `.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh` (12).

---

### Task 1: Inventario del volcado (`scripts/respaldo/inventario.mjs`)

**Files:**
- Create: `scripts/respaldo/inventario.mjs`
- Test: `saskesita/tests/unit/respaldo-inventario.test.ts`

**Interfaces:**
- Consumes: nada (Node 22, sin dependencias).
- Produces (CLI; errores por stderr como `inventario.mjs <orden>: <mensaje>`; salidas 0 bien, 1 error, 4 filas que no cuadran):
  - `node scripts/respaldo/inventario.mjs armar CARPETA NOMBRE` → lee `CARPETA/{roles,schema,extras,data}.sql`, `CARPETA/archivos.json` (`{"archivos": {"<depósito>/<ruta>": {"sha256","bytes","tipo","huella"}}}`) y, si existe, `CARPETA/ultima-migracion.txt`; escribe `CARPETA/manifiesto.json` = `{ formato: 1, nombre, fecha (ISO), version_esquema: number, ultima_migracion: string|null, bytes: {"roles.sql","schema.sql","extras.sql","data.sql"}, extras: { politicas, disparadores }, tablas: {"esquema.tabla": filas} (ordenadas), archivos (ordenados) }`; imprime `Inventario NOMBRE: T tablas y F filas; P políticas y D disparadores de auth y storage; A archivos (B bytes); version_esquema V; última migración M.`
  - `… filtrar DATA_SQL SALIDA` → copia sin los bloques `COPY` de 0 filas; imprime `Datos: quité K bloques COPY vacíos (no traen filas).`
  - `… columnas DATA_SQL` → imprime un `do $columnas$ … $columnas$;` que hace `raise exception 'RESTAURAR_COLUMNAS_FALTAN: <esquema.tabla(columna), …>'` si en el catálogo del destino falta una columna de `auth` o `storage` que un `COPY` con filas llena (o `select 1 where false;` si no hay ninguna).
  - `… conteos MANIFIESTO` → imprime un `select '<tabla>' as tabla, case when to_regclass('"e"."t"') is null then -1 else … end as filas … union all … order by 1;`
  - `… comparar MANIFIESTO CONTEOS` → `CONTEOS` trae `tabla|filas` por renglón (`-1` = no existe); una tabla con 0 filas en el inventario que falta o sale en 0 cuenta como igual; imprime `Filas por tabla: N tablas y M filas, iguales al inventario.` o la lista `  ✗ <tabla>: inventario n, restaurada m|sin la tabla` y sale con 4.
  - `… campo MANIFIESTO ruta.punteada` → imprime el valor (o falla si no existe).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `saskesita/tests/unit/respaldo-inventario.test.ts`:

```ts
/**
 * Parte 3 · inventario del respaldo diario (scripts/respaldo/inventario.mjs). Cuenta las filas de
 * cada COPY del volcado sin otra consulta a producción, lee version_esquema del esquema y nunca
 * imprime datos (los registros de GitHub son públicos).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const INVENTARIO = fileURLToPath(new URL("../../../scripts/respaldo/inventario.mjs", import.meta.url));

const DATA = [
  "SET session_replication_role = replica;",
  "",
  "--",
  "-- Data for Name: users; Type: TABLE DATA; Schema: auth; Owner: supabase_auth_admin",
  "--",
  "",
  'COPY "auth"."users" ("instance_id", "id", "email") FROM stdin;',
  "\\N\t11111111-1111-1111-1111-111111111111\tana@saskesita.test",
  "\\N\t22222222-2222-2222-2222-222222222222\tbeto@saskesita.test",
  "\\.",
  "",
  'COPY "auth"."sessions" ("id", "user_id") FROM stdin;',
  "\\.",
  "",
  'COPY "public"."pedidos" ("id", "numero", "notas") FROM stdin;',
  "1\tSK-00001\tprimera línea\\nsegunda línea",
  "2\tSK-00002\t\\N",
  "3\tSK-00003\tdato-secreto-de-prueba",
  "\\.",
  "",
  'COPY "public"."notas" ("texto") FROM stdin;',
  'COPY "public"."falsa" ("id") FROM stdin;',
  "\\.",
  "",
  'COPY "public"."vacia" ("id") FROM stdin;',
  "\\.",
  "",
  'COPY "storage"."objects" ("id", "bucket_id", "name") FROM stdin;',
  "aaaaaaaa-0000-0000-0000-000000000001\tcomprobantes\tqa/ruta-secreta.png",
  "\\.",
  "",
  "RESET ALL;",
  "",
].join("\n");

const SCHEMA = [
  'CREATE OR REPLACE FUNCTION "public"."version_esquema"() RETURNS integer',
  '    LANGUAGE "sql" IMMUTABLE SECURITY DEFINER',
  "    SET \"search_path\" TO ''",
  "    AS $$ select 36 $$;",
  "",
].join("\n");

const EXTRAS = [
  "-- extras.sql",
  "drop policy if exists comprobantes_select_propio on storage.objects;",
  "create policy comprobantes_select_propio on storage.objects as permissive for select to authenticated using ((bucket_id = 'comprobantes'::text));",
  "drop trigger if exists trg_crear_cliente on auth.users;",
  "CREATE TRIGGER trg_crear_cliente AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.crear_cliente_para_usuario();",
  "",
].join("\n");

const ARCHIVOS = {
  archivos: {
    "comprobantes/qa/ruta-secreta.png": { sha256: "a".repeat(64), bytes: 8, tipo: "image/png", huella: "e|8|t" },
  },
};

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inventario-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Escribe la carpeta de un volcado (con reemplazos) y la devuelve. */
function carpeta(cambios: Record<string, string> = {}): string {
  const archivos: Record<string, string> = {
    "roles.sql": "-- roles\n",
    "schema.sql": SCHEMA,
    "data.sql": DATA,
    "extras.sql": EXTRAS,
    "archivos.json": JSON.stringify(ARCHIVOS),
    "ultima-migracion.txt": "0050\n",
    ...cambios,
  };
  for (const [n, t] of Object.entries(archivos)) writeFileSync(join(dir, n), t);
  return dir;
}

function correr(...args: string[]) {
  return spawnSync(process.execPath, [INVENTARIO, ...args], { encoding: "utf8" });
}

describe("Unit · inventario del respaldo (scripts/respaldo/inventario.mjs)", () => {
  it("armar cuenta las filas de cada COPY y no imprime datos", () => {
    const r = correr("armar", carpeta(), "2026-12-23-0800");
    expect(r.status, r.stderr).toBe(0);
    const m = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
    expect(m.formato).toBe(1);
    expect(m.nombre).toBe("2026-12-23-0800");
    expect(m.fecha).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    expect(m.version_esquema).toBe(36);
    expect(m.ultima_migracion).toBe("0050");
    expect(m.tablas).toEqual({
      "auth.sessions": 0,
      "auth.users": 2,
      "public.notas": 1,
      "public.pedidos": 3,
      "public.vacia": 0,
      "storage.objects": 1,
    });
    expect(Object.keys(m.tablas)).toEqual(Object.keys(m.tablas).sort());
    expect(m.extras).toEqual({ politicas: 1, disparadores: 1 });
    expect(m.archivos).toEqual(ARCHIVOS.archivos);
    expect(m.bytes["data.sql"]).toBe(Buffer.byteLength(DATA));
    expect(r.stdout.trim()).toBe(
      "Inventario 2026-12-23-0800: 6 tablas y 7 filas; 1 políticas y 1 disparadores de auth y storage; " +
        "1 archivos (8 bytes); version_esquema 36; última migración 0050.",
    );
    for (const secreto of ["ana@saskesita.test", "dato-secreto-de-prueba", "ruta-secreta"]) {
      expect(r.stdout + r.stderr).not.toContain(secreto);
    }
  });

  it("un COPY sin «\\.» (volcado cortado) falla sin imprimir datos", () => {
    const cortado = DATA.slice(0, DATA.indexOf("2\tSK-00002"));
    const r = correr("armar", carpeta({ "data.sql": cortado }), "2026-12-23-0800");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("el COPY de public.pedidos no termina (falta «\\.»): el volcado está cortado");
    expect(r.stderr).not.toContain("SK-00001");
  });

  it("sin version_esquema() o con un nombre que no es AAAA-MM-DD-HHMM, falla", () => {
    const sinVersion = correr("armar", carpeta({ "schema.sql": "-- nada\n" }), "2026-12-23-0800");
    expect(sinVersion.status).toBe(1);
    expect(sinVersion.stderr).toContain("no encontré public.version_esquema() en schema.sql");
    const malNombre = correr("armar", carpeta(), "ayer");
    expect(malNombre.status).toBe(1);
    expect(malNombre.stderr).toContain("el nombre «ayer» no es AAAA-MM-DD-HHMM");
  });

  it("filtrar quita solo los COPY sin filas", () => {
    carpeta();
    const r = correr("filtrar", join(dir, "data.sql"), join(dir, "filtrado.sql"));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe("Datos: quité 2 bloques COPY vacíos (no traen filas).");
    const f = readFileSync(join(dir, "filtrado.sql"), "utf8");
    expect(f).not.toContain('COPY "auth"."sessions"');
    expect(f).not.toContain('COPY "public"."vacia"');
    expect(f).toContain('COPY "auth"."users"');
    expect(f).toContain('COPY "public"."notas"');
  });

  it("columnas revisa en el catálogo las columnas de auth y storage que traen filas", () => {
    carpeta();
    const r = correr("columnas", join(dir, "data.sql"));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("RESTAURAR_COLUMNAS_FALTAN");
    expect(r.stdout).toContain("pg_catalog.pg_attribute");
    expect(r.stdout).toContain("('auth', 'users', 'email')");
    expect(r.stdout).toContain("('storage', 'objects', 'name')");
    expect(r.stdout).not.toContain("'pedidos'");
    expect(r.stdout).not.toContain("'sessions'");
    expect(r.stdout).not.toContain("ana@saskesita.test");
  });

  it("conteos y comparar: iguales sale 0; distintos o sin la tabla sale 4", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    const sql = correr("conteos", man);
    expect(sql.status, sql.stderr).toBe(0);
    expect(sql.stdout).toContain("select 'public.pedidos' as tabla");
    expect(sql.stdout).toContain(`to_regclass('"public"."pedidos"')`);
    expect(sql.stdout).toContain("union all");
    const iguales = "auth.sessions|-1\nauth.users|2\npublic.notas|1\npublic.pedidos|3\npublic.vacia|0\nstorage.objects|1\n";
    writeFileSync(join(dir, "c1.txt"), iguales);
    const ok = correr("comparar", man, join(dir, "c1.txt"));
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Filas por tabla: 6 tablas y 7 filas, iguales al inventario.");
    writeFileSync(
      join(dir, "c2.txt"),
      iguales.replace("public.pedidos|3", "public.pedidos|2").replace("public.notas|1", "public.notas|-1"),
    );
    const mal = correr("comparar", man, join(dir, "c2.txt"));
    expect(mal.status).toBe(4);
    expect(mal.stdout).toContain("✗ public.pedidos: inventario 3, restaurada 2");
    expect(mal.stdout).toContain("✗ public.notas: inventario 1, restaurada sin la tabla");
  });

  it("campo imprime un valor del inventario y falla si no existe", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    expect(correr("campo", man, "version_esquema").stdout.trim()).toBe("36");
    expect(correr("campo", man, "extras.politicas").stdout.trim()).toBe("1");
    const no = correr("campo", man, "no.existe");
    expect(no.status).toBe(1);
    expect(no.stderr).toContain("el inventario no trae «no.existe»");
  });
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-inventario.test.ts`
Expected: FAIL en las 7 pruebas: el proceso sale con 1 y `Cannot find module '…/scripts/respaldo/inventario.mjs'`.

- [ ] **Step 3: Escribir `scripts/respaldo/inventario.mjs`**

```js
#!/usr/bin/env node
/**
 * Respaldo diario (Parte 3) · inventario del volcado. Sin dependencias.
 * Lee los .sql de `supabase db dump` y NUNCA imprime datos: solo nombres de tablas y cifras
 * (los registros de GitHub Actions son públicos).
 *
 *   node inventario.mjs armar CARPETA NOMBRE        escribe CARPETA/manifiesto.json
 *   node inventario.mjs filtrar DATA_SQL SALIDA     copia DATA_SQL sin los COPY vacíos
 *   node inventario.mjs columnas DATA_SQL           SQL que revisa, en el catálogo del destino, las
 *                                                   columnas de auth y storage que el respaldo llena
 *   node inventario.mjs conteos MANIFIESTO          SQL que cuenta las filas de cada tabla
 *   node inventario.mjs comparar MANIFIESTO CONTEOS compara (CONTEOS: «tabla|filas» por renglón)
 *   node inventario.mjs campo MANIFIESTO a.b        imprime un campo del inventario
 *
 * Salidas: 0 bien; 1 error; 4 las filas no cuadran con el inventario.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NOMBRE = /^\d{4}-\d{2}-\d{2}-\d{4}$/;
const COPY = /^COPY "((?:[^"]|"")+)"\."((?:[^"]|"")+)"(?: \((.*)\))? FROM stdin;$/;
/** Esquemas cuyas tablas crea la plataforma (GoTrue y Storage), no el respaldo. */
const DE_PLATAFORMA = new Set(["auth", "storage"]);

class Falla extends Error {
  constructor(mensaje, codigo = 1) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`;
const ident = (s) => `"${String(s).replaceAll('"', '""')}"`;
const ordenar = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

function leer(ruta, que) {
  if (!existsSync(ruta)) throw new Falla(`falta ${que}`);
  return readFileSync(ruta, "utf8");
}

/**
 * Los COPY de un volcado, en orden: { tabla: "esquema.nombre", esquema, nombre, columnas, filas,
 * inicio, fin } (inicio y fin: renglón del COPY y de su «\.»). Dentro de un bloque cada renglón es
 * una fila (COPY escapa los saltos de línea como \n), así que un dato que parezca un COPY nunca
 * abre otro bloque.
 */
function bloquesCopy(texto) {
  const ls = texto.split("\n");
  const bloques = [];
  for (let i = 0; i < ls.length; i++) {
    const m = COPY.exec(ls[i]);
    if (!m) continue;
    const esquema = m[1].replaceAll('""', '"');
    const nombre = m[2].replaceAll('""', '"');
    const columnas = m[3] ? m[3].split(", ").map((c) => c.replace(/^"|"$/g, "").replaceAll('""', '"')) : [];
    let j = i + 1;
    while (j < ls.length && ls[j] !== "\\.") j++;
    if (j >= ls.length) throw new Falla(`el COPY de ${esquema}.${nombre} no termina (falta «\\.»): el volcado está cortado`);
    bloques.push({ tabla: `${esquema}.${nombre}`, esquema, nombre, columnas, filas: j - i - 1, inicio: i, fin: j });
    i = j;
  }
  return bloques;
}

function leerManifiesto(ruta) {
  let m;
  try {
    m = JSON.parse(leer(ruta, "el inventario (manifiesto.json)"));
  } catch (e) {
    if (e instanceof Falla) throw e;
    throw new Falla("el inventario no es un JSON válido");
  }
  if (m?.formato !== 1 || typeof m.tablas !== "object" || typeof m.archivos !== "object") {
    throw new Falla("el inventario no tiene el formato 1");
  }
  return m;
}

function armar(carpeta, nombre) {
  if (!carpeta || !NOMBRE.test(nombre ?? "")) throw new Falla(`el nombre «${nombre ?? ""}» no es AAAA-MM-DD-HHMM`);
  const ruta = (f) => join(carpeta, f);
  leer(ruta("roles.sql"), "roles.sql en la carpeta");
  const schema = leer(ruta("schema.sql"), "schema.sql en la carpeta");
  const data = leer(ruta("data.sql"), "data.sql en la carpeta");
  const extras = leer(ruta("extras.sql"), "extras.sql en la carpeta");
  let archivos;
  try {
    archivos = JSON.parse(leer(ruta("archivos.json"), "archivos.json en la carpeta")).archivos;
  } catch (e) {
    if (e instanceof Falla) throw e;
    throw new Falla("archivos.json no es un JSON válido");
  }
  if (!archivos || typeof archivos !== "object") throw new Falla("archivos.json no trae «archivos»");
  // version_esquema() es una función (0036): su número está en el esquema, no en los datos.
  const v = /FUNCTION "public"\."version_esquema"\(\)[\s\S]*?\$\$\s*select\s+(\d+)\s*;?\s*\$\$/i.exec(schema);
  if (!v) throw new Falla("no encontré public.version_esquema() en schema.sql");
  const ultima = existsSync(ruta("ultima-migracion.txt"))
    ? readFileSync(ruta("ultima-migracion.txt"), "utf8").trim() || null
    : null;
  const tablas = {};
  for (const b of bloquesCopy(data)) tablas[b.tabla] = (tablas[b.tabla] ?? 0) + b.filas;
  const renglones = extras.split("\n");
  const manifiesto = {
    formato: 1,
    nombre,
    fecha: new Date().toISOString(),
    version_esquema: Number(v[1]),
    ultima_migracion: ultima,
    bytes: Object.fromEntries(["roles.sql", "schema.sql", "extras.sql", "data.sql"].map((f) => [f, statSync(ruta(f)).size])),
    extras: {
      politicas: renglones.filter((l) => /^create policy /i.test(l)).length,
      disparadores: renglones.filter((l) => /^CREATE (CONSTRAINT )?TRIGGER /.test(l)).length,
    },
    tablas: ordenar(tablas),
    archivos: ordenar(archivos),
  };
  writeFileSync(ruta("manifiesto.json"), JSON.stringify(manifiesto, null, 1));
  const filas = Object.values(tablas).reduce((a, n) => a + n, 0);
  const bytesArchivos = Object.values(archivos).reduce((a, x) => a + (Number(x?.bytes) || 0), 0);
  console.log(
    `Inventario ${nombre}: ${Object.keys(tablas).length} tablas y ${filas} filas; ` +
      `${manifiesto.extras.politicas} políticas y ${manifiesto.extras.disparadores} disparadores de auth y storage; ` +
      `${Object.keys(archivos).length} archivos (${bytesArchivos} bytes); ` +
      `version_esquema ${manifiesto.version_esquema}; última migración ${ultima ?? "?"}.`,
  );
}

function filtrar(entrada, salida) {
  if (!entrada || !salida) throw new Falla("uso: inventario.mjs filtrar DATA_SQL SALIDA");
  const texto = leer(entrada, "el data.sql");
  const quitar = new Set();
  let n = 0;
  for (const b of bloquesCopy(texto)) {
    if (b.filas > 0) continue;
    for (let i = b.inicio; i <= b.fin; i++) quitar.add(i);
    n++;
  }
  writeFileSync(salida, texto.split("\n").filter((_, i) => !quitar.has(i)).join("\n"));
  console.log(`Datos: quité ${n} bloques COPY vacíos (no traen filas).`);
}

function columnas(entrada) {
  if (!entrada) throw new Falla("uso: inventario.mjs columnas DATA_SQL");
  const valores = [];
  for (const b of bloquesCopy(leer(entrada, "el data.sql"))) {
    if (!DE_PLATAFORMA.has(b.esquema) || b.filas === 0) continue;
    for (const c of b.columnas) valores.push(`(${lit(b.esquema)}, ${lit(b.nombre)}, ${lit(c)})`);
  }
  if (!valores.length) {
    console.log("select 1 where false;");
    return;
  }
  console.log(`do $columnas$
declare faltan text;
begin
  select string_agg(format('%s.%s(%s)', v.e, v.t, v.c), ', ' order by v.e, v.t, v.c) into faltan
    from (values
      ${valores.join(",\n      ")}
    ) as v(e, t, c)
   where not exists (
     select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class r on r.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = r.relnamespace
      where n.nspname = v.e and r.relname = v.t and a.attname = v.c and a.attnum > 0 and not a.attisdropped);
  if faltan is not null then
    raise exception 'RESTAURAR_COLUMNAS_FALTAN: %', left(faltan, 600);
  end if;
end $columnas$;`);
}

function conteos(manifiesto) {
  const m = leerManifiesto(manifiesto);
  const partes = Object.keys(m.tablas).map((t) => {
    const i = t.indexOf(".");
    const id = `${ident(t.slice(0, i))}.${ident(t.slice(i + 1))}`;
    return (
      `select ${lit(t)} as tabla, case when to_regclass(${lit(id)}) is null then -1 ` +
      `else (xpath('/row/c/text()', query_to_xml(${lit(`select count(*) as c from ${id}`)}, false, true, '')))[1]::text::bigint end as filas`
    );
  });
  console.log(partes.length ? `${partes.join("\nunion all\n")}\norder by 1;` : "select '' as tabla, 0 as filas where false;");
}

function comparar(manifiesto, archivo) {
  const m = leerManifiesto(manifiesto);
  const reales = new Map();
  for (const l of leer(archivo ?? "", "el archivo de conteos").split("\n")) {
    if (!l.trim()) continue;
    const i = l.lastIndexOf("|");
    reales.set(l.slice(0, i), Number(l.slice(i + 1)));
  }
  const malas = [];
  let filas = 0;
  for (const [t, n] of Object.entries(m.tablas)) {
    filas += n;
    const r = reales.get(t);
    if (n === 0 && (r === -1 || r === 0)) continue; // una tabla vacía que el destino no tiene no pierde nada
    if (r === undefined || r === -1) malas.push(`  ✗ ${t}: inventario ${n}, restaurada sin la tabla`);
    else if (r !== n) malas.push(`  ✗ ${t}: inventario ${n}, restaurada ${r}`);
  }
  const total = Object.keys(m.tablas).length;
  if (malas.length) {
    console.log(`Filas por tabla: ${malas.length} de ${total} tablas no cuadran con el inventario:`);
    console.log(malas.join("\n"));
    throw new Falla("las filas no cuadran con el inventario", 4);
  }
  console.log(`Filas por tabla: ${total} tablas y ${filas} filas, iguales al inventario.`);
}

function campo(manifiesto, ruta) {
  let v = leerManifiesto(manifiesto);
  for (const k of (ruta ?? "").split(".")) v = v?.[k];
  if (v === undefined || v === null) throw new Falla(`el inventario no trae «${ruta ?? ""}»`);
  console.log(typeof v === "object" ? JSON.stringify(v) : String(v));
}

const ORDENES = { armar, filtrar, columnas, conteos, comparar, campo };
const [orden, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(ORDENES, orden ?? "")) throw new Falla(`uso: inventario.mjs ${Object.keys(ORDENES).join("|")} …`);
  ORDENES[orden](...args);
} catch (e) {
  console.error(`inventario.mjs ${orden ?? ""}: ${e instanceof Falla ? e.message : `error inesperado (${e?.code ?? e?.name ?? "?"})`}`);
  process.exit(e instanceof Falla ? e.codigo : 1);
}
```

- [ ] **Step 4: Correrla y ver que pasa**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-inventario.test.ts`
Expected: PASS (7 pruebas).

- [ ] **Step 5: Commit**

```bash
git add ../scripts/respaldo/inventario.mjs tests/unit/respaldo-inventario.test.ts
git commit -m "feat(respaldo): inventario del volcado (filas por COPY, version_esquema, extras)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Paquete cifrado de la base (`scripts/respaldo/armar-paquete.sh`)

**Files:**
- Create: `scripts/respaldo/armar-paquete.sh`
- Test: `saskesita/tests/unit/respaldo-paquete.test.ts`

**Interfaces:**
- Consumes: `node scripts/respaldo/inventario.mjs armar CARPETA NOMBRE` (Tarea 1); `gpg`, `tar`.
- Produces: `BACKUP_PASS=… [LIMITE_BYTES=…] bash scripts/respaldo/armar-paquete.sh CARPETA AAAA-MM-DD-HHMM` → deja en `CARPETA` `paquete.tar.gz.gpg` (tar.gz de `roles.sql schema.sql extras.sql data.sql manifiesto.json`, cifrado AES256), `manifiesto.json.gpg` y `manifiesto.json` (en claro); borra `*.sql` y `paquete.tar.gz` también si falla. Imprime la línea del inventario y `Paquete NOMBRE: N bytes cifrados (índice: M bytes).` Sale con 1 y `armar-paquete: <motivo>` en stderr si falta algo, `data.sql` pesa 2 KB o menos, `BACKUP_PASS` falta o tiene menos de 12 caracteres, o el paquete pasa de `LIMITE_BYTES` (por omisión 47185920).

- [ ] **Step 1: Escribir la prueba que falla**

Crear `saskesita/tests/unit/respaldo-paquete.test.ts`:

```ts
/**
 * Parte 3 · paquete de la base del respaldo diario (scripts/respaldo/armar-paquete.sh): inventario,
 * tar.gz, GPG AES256 con BACKUP_PASS, tope de 45 MiB y nada en claro al terminar.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldo/armar-paquete.sh", import.meta.url));
const FRASE = "frase-de-prueba-no-es-secreta";
const PATH = `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const SCHEMA = 'CREATE OR REPLACE FUNCTION "public"."version_esquema"() RETURNS integer\n    AS $$ select 36 $$;\n';

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "paquete-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Una carpeta de volcado con `filas` renglones en public.relleno. */
function preparar(filas: number): string {
  const renglones = Array.from({ length: filas }, (_, i) => `${i}\tdato-de-prueba-${i}`);
  const data = ['COPY "public"."relleno" ("id", "texto") FROM stdin;', ...renglones, "\\.", ""].join("\n");
  writeFileSync(join(dir, "roles.sql"), "-- roles\n");
  writeFileSync(join(dir, "schema.sql"), SCHEMA);
  writeFileSync(join(dir, "extras.sql"), "-- sin extras\n");
  writeFileSync(join(dir, "data.sql"), data);
  writeFileSync(join(dir, "archivos.json"), JSON.stringify({ archivos: {} }));
  writeFileSync(join(dir, "ultima-migracion.txt"), "0050\n");
  return dir;
}

function correr(carpeta: string, nombre: string, extra: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT, carpeta, nombre], {
    env: { ...process.env, PATH, BACKUP_PASS: FRASE, ...extra },
    encoding: "utf8",
  });
}

describe("Unit · paquete cifrado de la base (scripts/respaldo/armar-paquete.sh)", () => {
  it("arma, cifra y deja solo el paquete, el índice y el inventario", () => {
    const r = correr(preparar(150), "2026-12-23-0800");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(
      "Inventario 2026-12-23-0800: 1 tablas y 150 filas; 0 políticas y 0 disparadores de auth y storage; " +
        "0 archivos (0 bytes); version_esquema 36; última migración 0050.",
    );
    expect(r.stdout).toMatch(/^Paquete 2026-12-23-0800: \d+ bytes cifrados \(índice: \d+ bytes\)\.$/m);
    expect(readdirSync(dir).sort()).toEqual([
      "archivos.json",
      "manifiesto.json",
      "manifiesto.json.gpg",
      "paquete.tar.gz.gpg",
      "ultima-migracion.txt",
    ]);
    const abrir = spawnSync(
      "bash",
      ["-c", 'printf "%s" "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 -d "$1" | tar tzf - | sort', "_", join(dir, "paquete.tar.gz.gpg")],
      { env: { ...process.env, PATH, FRASE }, encoding: "utf8" },
    );
    expect(abrir.stdout.split("\n").filter(Boolean)).toEqual(["data.sql", "extras.sql", "manifiesto.json", "roles.sql", "schema.sql"]);
    expect(readFileSync(join(dir, "manifiesto.json.gpg")).includes("relleno")).toBe(false);
    expect(r.stdout + r.stderr).not.toContain("dato-de-prueba");
  });

  it("si data.sql pesa 2 KB o menos, falla y borra lo que había en claro", () => {
    const r = correr(preparar(5), "2026-12-23-0800");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("armar-paquete: data.sql pesa 2 KB o menos: el respaldo no trae datos.");
    expect(readdirSync(dir)).not.toContain("data.sql");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
  });

  it("si el paquete pasa del tope, falla y no lo deja", () => {
    const r = correr(preparar(150), "2026-12-23-0800", { LIMITE_BYTES: "100" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("pasa del tope de 100 bytes");
    expect(r.stderr).toContain("Hay que partirlo: avísale a Claude.");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz");
  });

  it("si LIMITE_BYTES no es un número de bytes, falla y no arma nada (no se salta el tope)", () => {
    for (const limite of ["45M", "-1", " "]) {
      const r = correr(preparar(150), "2026-12-23-0800", { LIMITE_BYTES: limite });
      expect(r.status, `«${limite}»`).toBe(1);
      expect(r.stderr).toContain("armar-paquete: LIMITE_BYTES no es un número de bytes.");
      expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
      expect(readdirSync(dir).filter((f) => f.endsWith(".sql"))).toEqual([]);
    }
  });

  it("sin BACKUP_PASS o con una frase corta no arma nada", () => {
    const sin = correr(preparar(150), "2026-12-23-0800", { BACKUP_PASS: "" });
    expect(sin.status).toBe(1);
    expect(sin.stderr).toContain("falta BACKUP_PASS");
    const corta = correr(preparar(150), "2026-12-23-0800", { BACKUP_PASS: "corta" });
    expect(corta.status).toBe(1);
    expect(corta.stderr).toContain("BACKUP_PASS tiene menos de 12 caracteres.");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
  });

  it("si el inventario falla (nombre mal), no deja nada en claro", () => {
    const r = correr(preparar(150), "ayer");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("el nombre «ayer» no es AAAA-MM-DD-HHMM");
    expect(readdirSync(dir).filter((f) => f.endsWith(".sql"))).toEqual([]);
  });
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-paquete.test.ts`
Expected: FAIL en las 6 pruebas: `bash: …/scripts/respaldo/armar-paquete.sh: No such file or directory` (status 127). (Cierre, tarea M: la sexta, «si LIMITE_BYTES no es un número de bytes», se agregó después; sin el `case`, `[ "$bytes" -gt "45M" ]` fallaba dentro del `if` y el tope se saltaba con salida 0.)

- [ ] **Step 3: Escribir `scripts/respaldo/armar-paquete.sh`**

```bash
#!/usr/bin/env bash
# Respaldo diario (Parte 3) · arma y cifra el paquete de la base.
#   BACKUP_PASS=… bash scripts/respaldo/armar-paquete.sh CARPETA AAAA-MM-DD-HHMM
# CARPETA trae roles.sql, schema.sql, extras.sql, data.sql y archivos.json (y, si hay,
# ultima-migracion.txt). Deja:
#   paquete.tar.gz.gpg    roles, esquema, extras, datos e inventario, cifrados (GPG AES256)
#   manifiesto.json.gpg   el inventario cifrado (va a indices/ para la limpieza)
#   manifiesto.json       el inventario en claro (para comprobar; la carpeta es temporal)
# y borra los .sql y el tar.gz en claro, también si algo falla. La frase va por la entrada de
# gpg, nunca como argumento. Solo imprime cifras. LIMITE_BYTES cambia el tope (45 MiB).
# Salidas: 0 bien; 1 error.
set -euo pipefail
DIR=${1:-}; NOMBRE=${2:-}
falla() { echo "armar-paquete: $1" >&2; exit 1; }
[ -n "$DIR" ] && [ -n "$NOMBRE" ] || falla "uso: armar-paquete.sh CARPETA AAAA-MM-DD-HHMM"
[ -d "$DIR" ] || falla "no existe la carpeta."
AQUI=$(cd "$(dirname "$0")" && pwd)
LIMITE=${LIMITE_BYTES:-47185920}
limpiar() { rm -f "$DIR/paquete.tar.gz" "$DIR/roles.sql" "$DIR/schema.sql" "$DIR/extras.sql" "$DIR/data.sql"; }
trap limpiar EXIT
case $LIMITE in ''|*[!0-9]*) falla "LIMITE_BYTES no es un número de bytes." ;; esac
[ -n "${BACKUP_PASS:-}" ] || falla "falta BACKUP_PASS (la frase para cifrar)."
[ ${#BACKUP_PASS} -ge 12 ] || falla "BACKUP_PASS tiene menos de 12 caracteres."
command -v gpg >/dev/null || falla "no encuentro gpg."
for f in roles.sql schema.sql extras.sql data.sql archivos.json; do
  [ -f "$DIR/$f" ] || falla "falta $f en la carpeta."
done
peso() { wc -c <"$1" | tr -d ' '; }
[ "$(peso "$DIR/data.sql")" -gt 2048 ] || falla "data.sql pesa 2 KB o menos: el respaldo no trae datos."
node "$AQUI/inventario.mjs" armar "$DIR" "$NOMBRE" || falla "no pude armar el inventario."
tar czf "$DIR/paquete.tar.gz" -C "$DIR" roles.sql schema.sql extras.sql data.sql manifiesto.json
cifrar() {   # cifrar ENTRADA SALIDA
  printf '%s' "$BACKUP_PASS" | gpg --batch --yes --quiet --no-symkey-cache --pinentry-mode loopback \
    --passphrase-fd 0 --symmetric --cipher-algo AES256 -o "$2" "$1"
}
cifrar "$DIR/paquete.tar.gz" "$DIR/paquete.tar.gz.gpg" || falla "gpg no pudo cifrar el paquete."
cifrar "$DIR/manifiesto.json" "$DIR/manifiesto.json.gpg" || falla "gpg no pudo cifrar el inventario."
lista=$(printf '%s' "$BACKUP_PASS" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 \
  -d "$DIR/paquete.tar.gz.gpg" | tar tzf - | sort | tr '\n' ' ') || falla "el paquete cifrado no se pudo abrir de prueba."
[ "$lista" = "data.sql extras.sql manifiesto.json roles.sql schema.sql " ] || falla "el paquete cifrado no trae lo esperado."
bytes=$(peso "$DIR/paquete.tar.gz.gpg")
if [ "$bytes" -gt "$LIMITE" ]; then
  rm -f "$DIR/paquete.tar.gz.gpg" "$DIR/manifiesto.json.gpg"
  falla "el paquete cifrado pesa ${bytes} bytes y pasa del tope de ${LIMITE} bytes (45 MiB; el plan gratis acepta hasta 50 MB por archivo). Hay que partirlo: avísale a Claude."
fi
echo "Paquete ${NOMBRE}: ${bytes} bytes cifrados (índice: $(peso "$DIR/manifiesto.json.gpg") bytes)."
```

Después: `chmod +x ../scripts/respaldo/armar-paquete.sh` y `bash -n ../scripts/respaldo/armar-paquete.sh` (sin salida).

- [ ] **Step 4: Correrla y ver que pasa**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-paquete.test.ts tests/unit/respaldo-inventario.test.ts`
Expected: PASS (13 pruebas; 12 antes del cierre, tarea M).

- [ ] **Step 5: Commit**

```bash
git add ../scripts/respaldo/armar-paquete.sh tests/unit/respaldo-paquete.test.ts
git commit -m "feat(respaldo): paquete cifrado de la base con tope de 45 MiB y nada en claro

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Archivos de los cuatro depósitos, cifrados y sin repetir (`scripts/respaldar-archivos.mjs`: `archivos` y `comprobar`)

**Files:**
- Create: `scripts/respaldar-archivos.mjs`
- Test: `saskesita/tests/integracion/respaldar-archivos.test.ts`

**Interfaces:**
- Consumes: `@supabase/supabase-js` (la del `node_modules` junto al script: en las pruebas, la de `saskesita/`; en el workflow, 2.120.0 instalada en una carpeta temporal), `gpg`.
- Produces (CLI `node scripts/respaldar-archivos.mjs <orden> …`; errores por stderr como `respaldar-archivos.mjs <orden>: <mensaje>` sin URLs ni claves; salidas 0 bien, 1 error, 2 algunos archivos del origen no se pudieron bajar):
  - `archivos CARPETA` — entorno `ORIGEN_URL`, `ORIGEN_KEY`, `RESPALDO_URL`, `RESPALDO_KEY`, `RESPALDO_DEPOSITO` (por omisión `respaldos`), `BACKUP_PASS`, `PREFIJO` (solo pruebas). Crea el depósito privado si falta (`Creé el depósito privado «X» en el proyecto de respaldos.`); falla si es público; lista los depósitos `comprobantes`, `reembolsos`, `devoluciones`, `productos` (falla si alguno no existe en el origen); toma del índice más reciente el `sha256` de lo que no cambió (`huella` = `eTag|size|updated_at`) y baja lo demás; sube cada contenido nuevo como `archivos/<sha256>.gpg` (nunca pisa); escribe `CARPETA/archivos.json` = `{"archivos": {"<depósito>/<ruta>": {"sha256","bytes","tipo","huella"}}}`. Imprime `Depósito «X»: N archivos, B bytes.` por depósito y `Archivos: N en el inventario; bajados B, sin cambios S; subidos al respaldo U.`
  - `comprobar MANIFIESTO` — entorno `RESPALDO_*`. Imprime `Inventario: N archivos (D contenidos distintos); en el respaldo: E.`; falla con `faltan K archivos del inventario en archivos/ del respaldo`.
  - Funciones internas que usan las tareas 4, 5 y 9 (mismo archivo): `cliente(urlVar, keyVar): Promise<SupabaseClient>`, `cifrar(buf): Promise<Buffer>`, `descifrar(buf): Promise<Buffer>`, `sha256(buf): string`, `listarCarpeta(sb, carpeta): Promise<Map<nombre, bytes>>`, `asegurarDeposito(sb)`, `subirAlRespaldo(sb, ruta, cifrado): Promise<"subido"|"ya_estaba">` (único camino de escritura al respaldo; rechaza rutas que no terminan en `.gpg`), `bajar(sb, deposito, ruta): Promise<Buffer>`, `leerIndice(sb, archivo)`, `indiceMasReciente(sb)`, `leerManifiesto(ruta)`, constantes `DEPOSITOS`, `DEPOSITO`, `NOMBRE`, clase `Falla(mensaje, codigo)`, objeto `ORDENES`.

- [ ] **Step 1: Escribir la prueba que falla**

Crear `saskesita/tests/integracion/respaldar-archivos.test.ts`:

```ts
/**
 * Parte 3 · scripts/respaldar-archivos.mjs contra la Supabase LOCAL. Un depósito de la misma pila
 * (`respaldos-<MARCA>`) hace de «proyecto de respaldos». Solo lista lo de esta corrida
 * (PREFIJO = MARCA): otras suites suben y borran archivos en paralelo. Copia el script dentro de
 * saskesita/ para que encuentre @supabase/supabase-js.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";

const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldar-archivos.mjs", import.meta.url));
const FRASE = "frase-de-prueba-no-es-secreta";
const PATH = `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DEP = `respaldos-${MARCA}`;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const PDF = Buffer.from("%PDF-1.4\n%respaldo de prueba\n");
const WEBP = Buffer.from("RIFF0000WEBPVP8 prueba");
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 2, 3]);
const ORIGEN = [
  { dep: "comprobantes", ruta: `${MARCA}/respaldo/c.png`, buf: PNG, tipo: "image/png" },
  { dep: "reembolsos", ruta: `${MARCA}/respaldo/r.pdf`, buf: PDF, tipo: "application/pdf" },
  { dep: "devoluciones", ruta: `${MARCA}/respaldo/d.webp`, buf: WEBP, tipo: "image/webp" },
  { dep: "productos", ruta: `${MARCA}/respaldo/p1.jpg`, buf: JPG, tipo: "image/jpeg" },
  { dep: "productos", ruta: `${MARCA}/respaldo/p2.jpg`, buf: JPG, tipo: "image/jpeg" },
];

/** gpg con la frase de prueba (no es secreta: solo existe en estas pruebas). */
function gpg(args: string[], entrada: Buffer | string): Buffer {
  const r = spawnSync("gpg", ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase", FRASE, ...args], {
    input: entrada,
    env: { ...process.env, PATH },
  });
  if (r.status !== 0) throw new Error(`gpg: ${String(r.stderr)}`);
  return r.stdout;
}
const descifrar = (b: Buffer) => gpg(["-d"], b);

describe.skipIf(!credencialesPresentes())("scripts/respaldar-archivos.mjs (archivos al proyecto de respaldos)", () => {
  let trabajo = "";

  function correr(args: string[], extra: Record<string, string> = {}) {
    return spawnSync(process.execPath, [join(trabajo, "respaldar-archivos.mjs"), ...args], {
      env: {
        ...process.env,
        PATH,
        ORIGEN_URL: entorno.url,
        ORIGEN_KEY: entorno.serviceKey,
        RESPALDO_URL: entorno.url,
        RESPALDO_KEY: entorno.serviceKey,
        RESPALDO_DEPOSITO: DEP,
        BACKUP_PASS: FRASE,
        PREFIJO: MARCA,
        ...extra,
      },
      encoding: "utf8",
      timeout: 120_000,
    });
  }

  /** Nombres que hay en una carpeta del depósito de respaldos. */
  async function enRespaldo(carpeta: string): Promise<string[]> {
    const { data, error } = await admin().storage.from(DEP).list(carpeta, { limit: 1000 });
    if (error) throw new Error(error.message);
    return (data ?? []).filter((e) => e.id !== null).map((e) => e.name).sort();
  }

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    cpSync(SCRIPT, join(trabajo, "respaldar-archivos.mjs"));
    const a = admin();
    for (const o of ORIGEN) {
      const { error } = await a.storage.from(o.dep).upload(o.ruta, o.buf, { contentType: o.tipo, upsert: true });
      expect(error, error?.message).toBeNull();
    }
  }, 60_000);

  afterAll(async () => {
    const a = admin();
    for (const o of ORIGEN) await a.storage.from(o.dep).remove([o.ruta]);
    for (const d of [DEP, `${DEP}-publico`]) {
      await a.storage.emptyBucket(d);
      await a.storage.deleteBucket(d);
    }
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
  }, 60_000);

  it("la primera corrida crea el depósito privado, sube cada contenido una vez y escribe el inventario", async () => {
    const salida = join(trabajo, "c1");
    const r = correr(["archivos", salida]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`Creé el depósito privado «${DEP}» en el proyecto de respaldos.`);
    expect(r.stdout).toContain("Depósito «productos»: 2 archivos,");
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 4.");
    const inv = JSON.parse(readFileSync(join(salida, "archivos.json"), "utf8")).archivos;
    expect(Object.keys(inv).sort()).toEqual(ORIGEN.map((o) => `${o.dep}/${o.ruta}`).sort());
    for (const o of ORIGEN) {
      expect(inv[`${o.dep}/${o.ruta}`]).toMatchObject({ sha256: sha(o.buf), bytes: o.buf.length, tipo: o.tipo });
    }
    expect(await enRespaldo("archivos")).toEqual([...new Set(ORIGEN.map((o) => `${sha(o.buf)}.gpg`))].sort());
    const { data: dep } = await admin().storage.getBucket(DEP);
    expect(dep?.public).toBe(false);
    // Los registros de GitHub son públicos: ni rutas de archivos ni la URL del proyecto.
    expect(r.stdout + r.stderr).not.toContain("/respaldo/");
    expect(r.stdout + r.stderr).not.toContain(entorno.url);
  }, 150_000);

  it("cada .gpg se descifra igual al original y no trae el contenido en claro", async () => {
    for (const o of ORIGEN) {
      const { data, error } = await admin().storage.from(DEP).download(`archivos/${sha(o.buf)}.gpg`);
      expect(error).toBeNull();
      const cifrado = Buffer.from(await (data as Blob).arrayBuffer());
      expect(cifrado.includes(o.buf)).toBe(false);
      expect(descifrar(cifrado)).toEqual(o.buf);
    }
  }, 60_000);

  it("sin índice anterior vuelve a bajar todo, pero no sube lo que ya está", () => {
    const r = correr(["archivos", join(trabajo, "c2")]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 0.");
    expect(r.stdout).not.toContain("Creé el depósito");
  }, 150_000);

  it("comprobar encuentra cada sha256 del inventario en archivos/ y avisa si falta uno", async () => {
    const inv = JSON.parse(readFileSync(join(trabajo, "c2", "archivos.json"), "utf8")).archivos;
    const man = join(trabajo, "manifiesto-prueba.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: inv }));
    const ok = correr(["comprobar", man]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Inventario: 5 archivos (4 contenidos distintos); en el respaldo: 4.");
    await admin().storage.from(DEP).remove([`archivos/${sha(PDF)}.gpg`]);
    const mal = correr(["comprobar", man]);
    expect(mal.status).toBe(1);
    expect(mal.stderr).toContain("faltan 1 archivos del inventario en archivos/ del respaldo");
    const otra = correr(["archivos", join(trabajo, "c3")]);
    expect(otra.status, otra.stderr).toBe(0);
    expect(otra.stdout).toContain("subidos al respaldo 1.");
    expect(correr(["comprobar", man]).status).toBe(0);
  }, 300_000);

  it("se niega a usar un depósito de respaldos público", async () => {
    await admin().storage.createBucket(`${DEP}-publico`, { public: true });
    const r = correr(["archivos", join(trabajo, "c4")], { RESPALDO_DEPOSITO: `${DEP}-publico` });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`el depósito «${DEP}-publico» del proyecto de respaldos es público`);
  }, 60_000);

  it("sin BACKUP_PASS no baja nada", () => {
    const r = correr(["archivos", join(trabajo, "c5")], { BACKUP_PASS: "" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("faltan variables de entorno: BACKUP_PASS");
  });
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project integracion --retry=0 tests/integracion/respaldar-archivos.test.ts`
Expected: FAIL: `cpSync` no encuentra `…/scripts/respaldar-archivos.mjs` (`ENOENT`) en `beforeAll`; las 6 pruebas fallan.

- [ ] **Step 3: Escribir `scripts/respaldar-archivos.mjs`**

```js
#!/usr/bin/env node
/**
 * Respaldo diario (Parte 3) · archivos de los depósitos en el proyecto de respaldos.
 * Sucesor de respaldar-comprobantes.mjs (que se queda: lo usan los scripts de producción).
 *
 * Todo lo que escribe en el proyecto de respaldos va cifrado con GPG AES256 (BACKUP_PASS) y con
 * nombre .gpg, y pasa por subirAlRespaldo(). Solo imprime cifras y tamaños: nunca rutas de
 * archivos de clientas, URLs ni claves (los registros de GitHub Actions son públicos).
 *
 * Órdenes:
 *   archivos CARPETA            lista los 4 depósitos del origen; baja lo nuevo o cambiado (lo demás
 *                               lo toma del índice más reciente); sube cada contenido UNA vez como
 *                               archivos/<sha256>.gpg; escribe CARPETA/archivos.json
 *   comprobar MANIFIESTO        cada sha256 del inventario está en archivos/
 *   subir-base CARPETA NOMBRE   paquete.tar.gz.gpg → base/NOMBRE.tar.gz.gpg y manifiesto.json.gpg →
 *                               indices/NOMBRE.json.gpg (nunca pisa)
 *   bajar-base NOMBRE|ultimo CARPETA [--max-horas N]
 *                               baja un paquete a CARPETA/paquete.tar.gz.gpg (y CARPETA/nombre.txt)
 *   limpiar [--dias 90]         borra base/ e indices/ viejos y los archivos/ que ningún índice
 *                               vigente pide; el respaldo más reciente nunca se borra
 *   restaurar MANIFIESTO        sube los archivos del inventario al proyecto RESTAURAR_* (upsert)
 *                               y los lee de vuelta
 *   pulso                       una consulta mínima a la base del proyecto de respaldos
 *
 * Entorno: ORIGEN_URL y ORIGEN_KEY (producción); RESPALDO_URL, RESPALDO_KEY y RESPALDO_DEPOSITO
 * (por omisión «respaldos»); RESTAURAR_URL y RESTAURAR_KEY (destino de «restaurar»); BACKUP_PASS.
 * Solo en pruebas: PREFIJO (una carpeta de cada depósito) y AHORA (la hora actual, ISO).
 * Salidas: 0 bien; 1 error; 2 algunos archivos del origen no se pudieron bajar.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos"];
const DEPOSITO = process.env.RESPALDO_DEPOSITO || "respaldos";
const NOMBRE = /^\d{4}-\d{2}-\d{2}-\d{4}$/;

class Falla extends Error {
  constructor(mensaje, codigo = 1) {
    super(mensaje);
    this.codigo = codigo;
  }
}

function exigir(...nombres) {
  const faltan = nombres.filter((n) => !process.env[n]);
  if (faltan.length) throw new Falla(`faltan variables de entorno: ${faltan.join(", ")}`);
}

/** Quita de un texto las URLs y las claves del entorno. */
function tapar(texto) {
  let t = String(texto);
  for (const v of ["ORIGEN_URL", "RESPALDO_URL", "RESTAURAR_URL", "ORIGEN_KEY", "RESPALDO_KEY", "RESTAURAR_KEY", "BACKUP_PASS"]) {
    const valor = process.env[v];
    if (valor) t = t.replaceAll(valor, `<${v}>`);
  }
  return t.replace(/https?:\/\/[^\s"')]+/g, "<url>");
}

async function cliente(urlVar, keyVar) {
  exigir(urlVar, keyVar);
  if (typeof globalThis.WebSocket === "undefined") throw new Falla("hace falta Node 22 o más reciente");
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(process.env[urlVar], process.env[keyVar], {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const ordenar = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

/** gpg simétrico; la frase va por el descriptor 3 (nunca como argumento ni por el entorno de gpg). */
function gpg(args, entrada) {
  exigir("BACKUP_PASS");
  return new Promise((resolve, reject) => {
    const p = spawn(
      "gpg",
      ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase-fd", "3", ...args],
      { stdio: ["pipe", "pipe", "pipe", "pipe"] },
    );
    const salida = [];
    let error = "";
    p.stdout.on("data", (d) => salida.push(d));
    p.stderr.on("data", (d) => {
      error += d;
    });
    p.on("error", () => reject(new Falla("no encuentro gpg")));
    p.on("close", (codigo) =>
      codigo === 0
        ? resolve(Buffer.concat(salida))
        : reject(new Falla(`gpg falló (${error.trim().split("\n")[0] || `salida ${codigo}`})`)),
    );
    p.stdin.on("error", () => {});
    p.stdio[3].on("error", () => {});
    p.stdio[3].end(process.env.BACKUP_PASS);
    p.stdin.end(entrada);
  });
}
const cifrar = (buf) => gpg(["--symmetric", "--cipher-algo", "AES256", "--output", "-"], buf);
const descifrar = (buf) => gpg(["--decrypt"], buf);

/** Archivos de un depósito (recorre las carpetas): { ruta, bytes, tipo, huella }. */
async function listar(sb, deposito, prefijo = "") {
  const archivos = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await sb.storage
      .from(deposito)
      .list(prefijo, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Falla(`no pude listar el depósito «${deposito}» (${error.message})`);
    for (const e of data ?? []) {
      const ruta = prefijo ? `${prefijo}/${e.name}` : e.name;
      if (e.id === null) {
        archivos.push(...(await listar(sb, deposito, ruta)));
      } else {
        const m = e.metadata ?? {};
        archivos.push({
          ruta,
          bytes: Number(m.size) || 0,
          tipo: m.mimetype || "application/octet-stream",
          huella: `${m.eTag ?? ""}|${m.size ?? ""}|${e.updated_at ?? ""}`,
        });
      }
    }
    if ((data ?? []).length < 100) break;
  }
  return archivos;
}

/** Nombre → bytes de una carpeta (sin subcarpetas) del depósito de respaldos. */
async function listarCarpeta(sb, carpeta) {
  const hay = new Map();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage
      .from(DEPOSITO)
      .list(carpeta, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Falla(`no pude listar ${carpeta}/ en el respaldo (${error.message})`);
    for (const e of data ?? []) if (e.id !== null) hay.set(e.name, Number(e.metadata?.size) || 0);
    if ((data ?? []).length < 1000) break;
  }
  return hay;
}

/** Primera corrida: crea el depósito privado. Nunca usa uno público. */
async function asegurarDeposito(sb) {
  const { data, error } = await sb.storage.getBucket(DEPOSITO);
  if (error) {
    if (!/not found/i.test(error.message)) throw new Falla(`no pude revisar el depósito «${DEPOSITO}» (${error.message})`);
    const c = await sb.storage.createBucket(DEPOSITO, { public: false });
    if (c.error) throw new Falla(`no pude crear el depósito «${DEPOSITO}» (${c.error.message})`);
    console.log(`Creé el depósito privado «${DEPOSITO}» en el proyecto de respaldos.`);
    return;
  }
  if (data?.public) {
    throw new Falla(`el depósito «${DEPOSITO}» del proyecto de respaldos es público: ponlo privado en Supabase (Storage) antes de seguir`);
  }
}

/** El ÚNICO camino para escribir en el proyecto de respaldos: solo lo cifrado (.gpg) y sin pisar. */
async function subirAlRespaldo(sb, ruta, cifrado) {
  if (!ruta.endsWith(".gpg")) throw new Falla("solo se sube al respaldo lo cifrado (.gpg)");
  const { error } = await sb.storage.from(DEPOSITO).upload(ruta, cifrado, { contentType: "application/octet-stream", upsert: false });
  if (!error) return "subido";
  if (/already exists|duplicate/i.test(error.message)) return "ya_estaba";
  throw new Falla(`no pude subir al respaldo (${error.message})`);
}

async function bajar(sb, deposito, ruta) {
  const { data, error } = await sb.storage.from(deposito).download(ruta);
  if (error || !data) throw new Falla(`no pude bajar un archivo de «${deposito}» (${error?.message || "sin mensaje"})`);
  return Buffer.from(await data.arrayBuffer());
}

async function leerIndice(sb, archivo) {
  const claro = await descifrar(await bajar(sb, DEPOSITO, `indices/${archivo}`));
  try {
    return JSON.parse(claro.toString("utf8"));
  } catch {
    throw new Falla("un índice del respaldo no es un JSON válido");
  }
}

async function indiceMasReciente(sb) {
  const nombres = [...(await listarCarpeta(sb, "indices")).keys()]
    .filter((n) => NOMBRE.test(n.replace(/\.json\.gpg$/, "")) && n.endsWith(".json.gpg"))
    .sort();
  return nombres.length ? leerIndice(sb, nombres.at(-1)) : null;
}

function leerManifiesto(ruta) {
  let m;
  try {
    m = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    throw new Falla("no pude leer el inventario (manifiesto.json)");
  }
  if (m?.formato !== 1 || typeof m.archivos !== "object" || typeof m.tablas !== "object") {
    throw new Falla("el inventario no tiene el formato 1");
  }
  return m;
}

async function archivos(carpeta) {
  if (!carpeta) throw new Falla("uso: respaldar-archivos.mjs archivos CARPETA");
  exigir("BACKUP_PASS");
  const origen = await cliente("ORIGEN_URL", "ORIGEN_KEY");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  await asegurarDeposito(respaldo);
  const yaEnRespaldo = await listarCarpeta(respaldo, "archivos");
  const anterior = (await indiceMasReciente(respaldo))?.archivos ?? {};
  const inventario = {};
  let bajados = 0;
  let sinCambios = 0;
  let subidos = 0;
  let fallidos = 0;
  for (const dep of DEPOSITOS) {
    const { error } = await origen.storage.getBucket(dep);
    if (error) throw new Falla(`el depósito «${dep}» no existe en el origen (${error.message})`);
    const lista = await listar(origen, dep, process.env.PREFIJO || "");
    let bytes = 0;
    for (const a of lista) {
      const clave = `${dep}/${a.ruta}`;
      const previo = anterior[clave];
      let sha;
      if (previo && previo.huella === a.huella && yaEnRespaldo.has(`${previo.sha256}.gpg`)) {
        sha = previo.sha256;
        sinCambios++;
      } else {
        let buf;
        try {
          buf = await bajar(origen, dep, a.ruta);
        } catch (e) {
          fallidos++;
          console.error(`✗ un archivo de «${dep}» no se pudo bajar (${tapar(e.message)})`);
          continue;
        }
        sha = sha256(buf);
        bajados++;
        if (!yaEnRespaldo.has(`${sha}.gpg`)) {
          if ((await subirAlRespaldo(respaldo, `archivos/${sha}.gpg`, await cifrar(buf))) === "subido") subidos++;
          yaEnRespaldo.set(`${sha}.gpg`, buf.length);
        }
      }
      inventario[clave] = { sha256: sha, bytes: a.bytes, tipo: a.tipo, huella: a.huella };
      bytes += a.bytes;
    }
    console.log(`Depósito «${dep}»: ${lista.length} archivos, ${bytes} bytes.`);
  }
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "archivos.json"), JSON.stringify({ archivos: ordenar(inventario) }, null, 1));
  console.log(
    `Archivos: ${Object.keys(inventario).length} en el inventario; bajados ${bajados}, sin cambios ${sinCambios}; subidos al respaldo ${subidos}.`,
  );
  if (fallidos) throw new Falla(`${fallidos} archivos no se pudieron bajar del origen; el inventario va sin ellos`, 2);
}

async function comprobar(manifiesto) {
  if (!manifiesto) throw new Falla("uso: respaldar-archivos.mjs comprobar MANIFIESTO");
  const m = leerManifiesto(manifiesto);
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const hay = await listarCarpeta(respaldo, "archivos");
  const shas = new Set(Object.values(m.archivos).map((a) => a.sha256));
  const faltan = [...shas].filter((s) => !hay.has(`${s}.gpg`)).length;
  console.log(`Inventario: ${Object.keys(m.archivos).length} archivos (${shas.size} contenidos distintos); en el respaldo: ${shas.size - faltan}.`);
  if (faltan) throw new Falla(`faltan ${faltan} archivos del inventario en archivos/ del respaldo`);
}

// ── Órdenes disponibles ──
const ORDENES = {
  archivos,
  comprobar,
};

const [orden, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(ORDENES, orden ?? "")) throw new Falla(`uso: respaldar-archivos.mjs ${Object.keys(ORDENES).join("|")} …`);
  await ORDENES[orden](...args);
} catch (e) {
  const mensaje = e instanceof Falla ? e.message : `error inesperado (${e?.message ?? e})`;
  console.error(`respaldar-archivos.mjs ${orden ?? ""}: ${tapar(mensaje)}`);
  process.exit(e instanceof Falla ? e.codigo : 1);
}
```

- [ ] **Step 4: Correrla y ver que pasa**

Run: `npx vitest run --project integracion --retry=0 tests/integracion/respaldar-archivos.test.ts`
Expected: PASS (6 pruebas). Si «Depósito «devoluciones»» falla con un tipo no permitido, revisa que la pila tenga la 0048 (`allowed_mime_types` de `devoluciones`: png, jpeg, webp).

- [ ] **Step 5: Commit**

```bash
git add ../scripts/respaldar-archivos.mjs tests/integracion/respaldar-archivos.test.ts
git commit -m "feat(respaldo): archivos de los cuatro depósitos cifrados en el proyecto de respaldos, sin repetir

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Subir, bajar y el pulso (`subir-base`, `bajar-base`, `pulso`) + solo bajar lo cambiado

**Files:**
- Modify: `scripts/respaldar-archivos.mjs` (funciones nuevas antes de `// ── Órdenes disponibles ──` y tres entradas en `ORDENES`)
- Test: `saskesita/tests/integracion/respaldar-archivos.test.ts` (cuatro pruebas nuevas al final del `describe`)

**Interfaces:**
- Consumes: `cliente`, `asegurarDeposito`, `subirAlRespaldo`, `listarCarpeta`, `bajar`, `Falla`, `NOMBRE`, `DEPOSITO` (Tarea 3).
- Produces:
  - `subir-base CARPETA NOMBRE` — sube `CARPETA/manifiesto.json.gpg` como `indices/NOMBRE.json.gpg` y luego `CARPETA/paquete.tar.gz.gpg` como `base/NOMBRE.tar.gz.gpg` (el índice primero: si el paquete fallara, la limpieza no borraría archivos que ese paquete pide). Imprime `Subí el paquete NOMBRE (x bytes) y su índice (y bytes).`; falla con `ya había un paquete NOMBRE en el respaldo`.
  - `bajar-base NOMBRE|ultimo CARPETA [--max-horas N]` — escribe `CARPETA/paquete.tar.gz.gpg` y `CARPETA/nombre.txt` (`NOMBRE\n`); imprime `Paquete NOMBRE: x bytes, de hace h.h horas.`; con `--max-horas` falla si el elegido tiene más: `el respaldo más reciente (NOMBRE) tiene h.h horas: más de N. ¿Falló el respaldo diario? …`; falla con `no hay un paquete NOMBRE en el respaldo` y `el respaldo no tiene ningún paquete en base/`. La hora sale del nombre (UTC) contra `AHORA` o el reloj.
  - `pulso` — `auth.admin.listUsers({ page: 1, perPage: 1 })` contra `RESPALDO_*`; imprime `Pulso: el proyecto de respaldos respondió (cuenta como uso de su base).`
  - Funciones internas: `fechaDeNombre(nombre): number` (ms UTC), `ahora(): number`.

- [ ] **Step 1: Leer qué cuenta como uso para la pausa del plan gratis (sin credenciales)**

Con WebFetch, abrir https://supabase.com/docs/guides/platform/free-project-pausing y https://supabase.com/kb/faqs/platform/free-project-pausing y comprobar que siguen diciendo lo anotado arriba (pausa por falta de «actividad de base de datos» en 7 días; el aviso por correo). Si la página ahora dice que Storage cuenta, el pulso se queda igual (no estorba); si dice que hace falta otra cosa (p. ej. una petición a la API REST), anótalo en «Notas para quien ejecuta» y avísale al orquestador antes de seguir.

- [ ] **Step 2: Escribir las pruebas que fallan**

En `saskesita/tests/integracion/respaldar-archivos.test.ts`:

1. Cambiar el import de `node:fs` por:

```ts
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
```

2. Debajo de `const descifrar = (b: Buffer) => gpg(["-d"], b);` agregar:

```ts
const cifrar = (t: string) => gpg(["--symmetric", "--cipher-algo", "AES256", "-o", "-"], t);
```

3. Agregar al final del `describe` (antes del `});` que lo cierra):

```ts
  it("subir-base sube paquete e índice cifrados y se niega a pisar uno que ya existe", async () => {
    const c = join(trabajo, "paquete");
    mkdirSync(c, { recursive: true });
    writeFileSync(join(c, "paquete.tar.gz.gpg"), Buffer.from("paquete-falso-cifrado"));
    const inv = JSON.parse(readFileSync(join(trabajo, "c3", "archivos.json"), "utf8")).archivos;
    writeFileSync(join(c, "manifiesto.json.gpg"), cifrar(JSON.stringify({ formato: 1, tablas: {}, archivos: inv })));
    const indice = readFileSync(join(c, "manifiesto.json.gpg")).length;
    const r = correr(["subir-base", c, "2026-12-22-0800"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(`Subí el paquete 2026-12-22-0800 (21 bytes) y su índice (${indice} bytes).`);
    expect(await enRespaldo("base")).toEqual(["2026-12-22-0800.tar.gz.gpg"]);
    expect(await enRespaldo("indices")).toEqual(["2026-12-22-0800.json.gpg"]);
    const otra = correr(["subir-base", c, "2026-12-22-0800"]);
    expect(otra.status).toBe(1);
    expect(otra.stderr).toContain("ya había un paquete 2026-12-22-0800 en el respaldo");
  }, 60_000);

  it("con el índice anterior solo baja lo cambiado", async () => {
    const r = correr(["archivos", join(trabajo, "c6")]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 0, sin cambios 5; subidos al respaldo 0.");
    const nuevo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);
    const { error } = await admin().storage.from("comprobantes").upload(ORIGEN[0].ruta, nuevo, { contentType: "image/png", upsert: true });
    expect(error).toBeNull();
    const r2 = correr(["archivos", join(trabajo, "c7")]);
    expect(r2.status, r2.stderr).toBe(0);
    expect(r2.stdout).toContain("Archivos: 5 en el inventario; bajados 1, sin cambios 4; subidos al respaldo 1.");
    const inv = JSON.parse(readFileSync(join(trabajo, "c7", "archivos.json"), "utf8")).archivos;
    expect(inv[`comprobantes/${ORIGEN[0].ruta}`].sha256).toBe(sha(nuevo));
  }, 300_000);

  it("bajar-base: el último o uno por nombre, y falla si el último tiene más de 36 horas", () => {
    const c = join(trabajo, "paquete");
    writeFileSync(join(c, "paquete.tar.gz.gpg"), Buffer.from("otro-paquete-falso"));
    const s = correr(["subir-base", c, "2026-12-23-0800"]);
    expect(s.status, s.stderr).toBe(0);
    const b = join(trabajo, "bajada");
    const ok = correr(["bajar-base", "ultimo", b, "--max-horas", "36"], { AHORA: "2026-12-24T19:00:00Z" });
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Paquete 2026-12-23-0800: 18 bytes, de hace 35.0 horas.");
    expect(readFileSync(join(b, "paquete.tar.gz.gpg"), "utf8")).toBe("otro-paquete-falso");
    expect(readFileSync(join(b, "nombre.txt"), "utf8")).toBe("2026-12-23-0800\n");
    const viejo = correr(["bajar-base", "ultimo", b, "--max-horas", "36"], { AHORA: "2026-12-24T21:00:00Z" });
    expect(viejo.status).toBe(1);
    expect(viejo.stderr).toContain("el respaldo más reciente (2026-12-23-0800) tiene 37.0 horas: más de 36");
    const porNombre = correr(["bajar-base", "2026-12-22-0800", b], { AHORA: "2026-12-24T21:00:00Z" });
    expect(porNombre.status, porNombre.stderr).toBe(0);
    expect(readFileSync(join(b, "paquete.tar.gz.gpg"), "utf8")).toBe("paquete-falso-cifrado");
    const no = correr(["bajar-base", "2026-01-01-0000", b]);
    expect(no.status).toBe(1);
    expect(no.stderr).toContain("no hay un paquete 2026-01-01-0000 en el respaldo");
  }, 120_000);

  it("pulso: una consulta mínima a la base del proyecto de respaldos", () => {
    const r = correr(["pulso"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe("Pulso: el proyecto de respaldos respondió (cuenta como uso de su base).");
  });
```

- [ ] **Step 3: Correrlas y ver que fallan**

Run: `npx vitest run --project integracion --retry=0 tests/integracion/respaldar-archivos.test.ts`
Expected: las 6 de la Tarea 3 pasan; las 4 nuevas FAIL con `respaldar-archivos.mjs subir-base: uso: respaldar-archivos.mjs archivos|comprobar …` (y lo mismo con `bajar-base` y `pulso`); «solo baja lo cambiado» falla porque no hay índice: `bajados 5, sin cambios 0`.

- [ ] **Step 4: Implementar**

En `scripts/respaldar-archivos.mjs`, justo antes de la línea `// ── Órdenes disponibles ──`, agregar:

```js
/** Hora UTC (ms) de un nombre AAAA-MM-DD-HHMM. */
function fechaDeNombre(nombre) {
  const [, a, mes, d, h, mi] = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})$/.exec(nombre);
  return Date.UTC(Number(a), Number(mes) - 1, Number(d), Number(h), Number(mi));
}
function ahora() {
  if (!process.env.AHORA) return Date.now();
  const t = Date.parse(process.env.AHORA);
  // Con NaN el tope de horas no frenaría nada (horas > max sale falso).
  if (Number.isNaN(t)) throw new Falla("AHORA no es una fecha (AAAA-MM-DDTHH:MM:SSZ)");
  return t;
}

async function subirBase(carpeta, nombre) {
  if (!carpeta || !NOMBRE.test(nombre ?? "")) throw new Falla("uso: respaldar-archivos.mjs subir-base CARPETA AAAA-MM-DD-HHMM");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  await asegurarDeposito(respaldo);
  const indice = readFileSync(join(carpeta, "manifiesto.json.gpg"));
  const paquete = readFileSync(join(carpeta, "paquete.tar.gz.gpg"));
  // Primero el índice: si el paquete no llegara, la limpieza no borraría archivos que ese paquete pide.
  if ((await subirAlRespaldo(respaldo, `indices/${nombre}.json.gpg`, indice)) === "ya_estaba") {
    throw new Falla(`ya había un paquete ${nombre} en el respaldo`);
  }
  if ((await subirAlRespaldo(respaldo, `base/${nombre}.tar.gz.gpg`, paquete)) === "ya_estaba") {
    throw new Falla(`ya había un paquete ${nombre} en el respaldo`);
  }
  console.log(`Subí el paquete ${nombre} (${paquete.length} bytes) y su índice (${indice.length} bytes).`);
}

async function bajarBase(cual, carpeta, ...resto) {
  if (!cual || !carpeta) throw new Falla("uso: respaldar-archivos.mjs bajar-base AAAA-MM-DD-HHMM|ultimo CARPETA [--max-horas N]");
  const i = resto.indexOf("--max-horas");
  const max = i >= 0 ? Number(resto[i + 1]) : null;
  if (i >= 0 && !(max > 0)) throw new Falla("--max-horas necesita un número de horas");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const nombres = [...(await listarCarpeta(respaldo, "base")).keys()]
    .filter((n) => n.endsWith(".tar.gz.gpg"))
    .map((n) => n.replace(/\.tar\.gz\.gpg$/, ""))
    .filter((n) => NOMBRE.test(n))
    .sort();
  if (!nombres.length) throw new Falla("el respaldo no tiene ningún paquete en base/");
  const nombre = cual === "ultimo" ? nombres.at(-1) : cual;
  if (!nombres.includes(nombre)) throw new Falla(`no hay un paquete ${NOMBRE.test(nombre) ? nombre : "con ese nombre"} en el respaldo`);
  const horas = (ahora() - fechaDeNombre(nombre)) / 3_600_000;
  if (max !== null && horas > max) {
    throw new Falla(
      `el respaldo más reciente (${nombre}) tiene ${horas.toFixed(1)} horas: más de ${max}. ` +
        "¿Falló el respaldo diario? Revisa sus corridas en GitHub (Actions → «Respaldo diario»)",
    );
  }
  const buf = await bajar(respaldo, DEPOSITO, `base/${nombre}.tar.gz.gpg`);
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "paquete.tar.gz.gpg"), buf);
  writeFileSync(join(carpeta, "nombre.txt"), `${nombre}\n`);
  console.log(`Paquete ${nombre}: ${buf.length} bytes, de hace ${horas.toFixed(1)} horas.`);
}

/** El plan gratis pausa un proyecto sin actividad de base de datos en 7 días: una consulta mínima. */
async function pulso() {
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const { error } = await respaldo.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw new Falla(`el proyecto de respaldos no respondió (${error.message})`);
  console.log("Pulso: el proyecto de respaldos respondió (cuenta como uso de su base).");
}

```

Y en `ORDENES`, después de la línea `  comprobar,`, agregar:

```js
  "subir-base": subirBase,
  "bajar-base": bajarBase,
  pulso,
```

- [ ] **Step 5: Correrlas y ver que pasan**

Run: `npx vitest run --project integracion --retry=0 tests/integracion/respaldar-archivos.test.ts`
Expected: PASS (10 pruebas).

> **Cierre, tarea M (2026-12-24).** La revisión de esta tarea encontró tres caminos de error de la interfaz sin prueba (pulso que falla, `base/` sin paquetes, `base/NOMBRE` que ya existe sin su índice) y que un `AHORA` mal escrito daba `NaN` y el tope de horas no frenaba nada. Se agregaron cuatro pruebas al final del `describe`, cada una con su propio depósito (se pueden correr solas con `-t`), y `ahora()` falla con `AHORA no es una fecha (AAAA-MM-DDTHH:MM:SSZ)`. Con eso el archivo tiene 14 pruebas. Arriba de `enRespaldo`:

```ts
  /** Depósitos que crea una sola prueba para no depender de las anteriores (se borran al final). */
  const propios: string[] = [];
  async function depositoPropio(sufijo: string): Promise<string> {
    const d = `${DEP}-${sufijo}`;
    const { error } = await admin().storage.createBucket(d, { public: false });
    expect(error, error?.message).toBeNull();
    propios.push(d);
    return d;
  }
```

y en el `afterAll`, `for (const d of [DEP, `${DEP}-publico`, ...propios]) {` (el import de `node:fs` suma `existsSync`). Las pruebas:

```ts
  it("pulso: si el proyecto de respaldos no responde, sale con 1 y no muestra la clave", () => {
    const r = correr(["pulso"], { RESPALDO_KEY: "clave-que-no-sirve" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("respaldar-archivos.mjs pulso: el proyecto de respaldos no respondió (");
    expect(r.stdout).not.toContain("Pulso:");
    expect(r.stdout + r.stderr).not.toContain("clave-que-no-sirve");
  });

  it("bajar-base en un respaldo sin ningún paquete: lo dice y no baja nada", async () => {
    const dep = await depositoPropio("vacio");
    const b = join(trabajo, "bajada-vacia");
    const r = correr(["bajar-base", "ultimo", b], { RESPALDO_DEPOSITO: dep });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("el respaldo no tiene ningún paquete en base/");
    expect(existsSync(b)).toBe(false);
  }, 60_000);

  it("subir-base: si base/ ya tiene ese paquete aunque falte su índice, se niega y no lo pisa", async () => {
    const dep = await depositoPropio("pisar");
    const ya = Buffer.from("paquete-que-ya-estaba");
    const { error } = await admin().storage.from(dep).upload("base/2026-12-20-0800.tar.gz.gpg", ya);
    expect(error, error?.message).toBeNull();
    const c = join(trabajo, "paquete-pisar");
    mkdirSync(c, { recursive: true });
    writeFileSync(join(c, "paquete.tar.gz.gpg"), Buffer.from("paquete-nuevo"));
    writeFileSync(join(c, "manifiesto.json.gpg"), cifrar(JSON.stringify({ formato: 1, tablas: {}, archivos: {} })));
    const r = correr(["subir-base", c, "2026-12-20-0800"], { RESPALDO_DEPOSITO: dep });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("ya había un paquete 2026-12-20-0800 en el respaldo");
    const { data } = await admin().storage.from(dep).download("base/2026-12-20-0800.tar.gz.gpg");
    expect(Buffer.from(await (data as Blob).arrayBuffer())).toEqual(ya);
  }, 60_000);

  it("bajar-base con AHORA mal escrita falla en lugar de saltarse el tope de horas", async () => {
    const dep = await depositoPropio("ahora");
    const { error } = await admin().storage.from(dep).upload("base/2026-12-20-0800.tar.gz.gpg", Buffer.from("paquete"));
    expect(error, error?.message).toBeNull();
    const b = join(trabajo, "bajada-ahora");
    const r = correr(["bajar-base", "ultimo", b, "--max-horas", "36"], { RESPALDO_DEPOSITO: dep, AHORA: "ayer" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("respaldar-archivos.mjs bajar-base: AHORA no es una fecha (AAAA-MM-DDTHH:MM:SSZ)");
    expect(existsSync(b)).toBe(false);
  }, 60_000);
```

- [ ] **Step 6: Commit**

```bash
git add ../scripts/respaldar-archivos.mjs tests/integracion/respaldar-archivos.test.ts
git commit -m "feat(respaldo): subir y bajar el paquete de la base, tope de 36 h, pulso y solo bajar lo cambiado

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Limpieza a los 90 días (`limpiar`)

**Files:**
- Modify: `scripts/respaldar-archivos.mjs` (función `limpiar` antes de `// ── Órdenes disponibles ──` y su entrada en `ORDENES`)
- Test: `saskesita/tests/integracion/respaldo-limpieza.test.ts`

**Interfaces:**
- Consumes: `cliente`, `listarCarpeta`, `leerIndice`, `fechaDeNombre`, `ahora`, `exigir`, `Falla`, `NOMBRE`, `DEPOSITO` (tareas 3 y 4).
- Produces: `limpiar [--dias N]` (por omisión 90) — entorno `RESPALDO_*`, `BACKUP_PASS`, `AHORA` (pruebas). Viejo = nombre con hora UTC anterior a `ahora − N días`, salvo el más reciente (nunca se borra). Antes de borrar nada lee **todos** los índices vigentes (si uno no abre, sale con 1 sin borrar nada); borra `base/` e `indices/` viejos y los `archivos/` que ningún índice vigente pide (si no queda ningún índice vigente, no borra archivos). Imprime `Limpieza: borré X paquetes y Y índices de más de N días, y Z archivos que ya no pide ningún índice. Quedan P paquetes, A archivos y B bytes.` y, por encima de 800 MiB, `::warning::` (en GitHub) o `AVISO: ` (fuera) `el proyecto de respaldos ya usa M MiB de 1 GiB del plan gratis. Avísale a Claude.`

- [ ] **Step 1: Escribir la prueba que falla**

Crear `saskesita/tests/integracion/respaldo-limpieza.test.ts`:

```ts
/**
 * Parte 3 · limpieza del proyecto de respaldos (respaldar-archivos.mjs limpiar): borra lo de más de
 * 90 días, nunca el respaldo más reciente, y solo los archivos que ya no pide ningún índice vigente.
 * Un depósito de la pila local (`respaldos-<MARCA>-l`) hace de proyecto de respaldos; los índices
 * se cifran con la frase de prueba y los nombres de archivo son sha256 inventados.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";

const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldar-archivos.mjs", import.meta.url));
const FRASE = "frase-de-prueba-no-es-secreta";
const PATH = `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DEP = `respaldos-${MARCA}-l`;
/** Un segundo depósito, sin ningún índice. */
const DEP2 = `respaldos-${MARCA}-l2`;
const [X, Y, Z, W, V] = ["a", "b", "c", "d", "e"].map((c) => c.repeat(64));

function cifrar(texto: string): Buffer {
  const r = spawnSync("gpg", ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase", FRASE, "--symmetric", "--cipher-algo", "AES256", "-o", "-"], {
    input: texto,
    env: { ...process.env, PATH },
  });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
}

/** Un índice (manifiesto) que pide estos sha256. */
const indice = (...shas: string[]) =>
  cifrar(JSON.stringify({ formato: 1, tablas: {}, archivos: Object.fromEntries(shas.map((s, i) => [`comprobantes/q/${i}.png`, { sha256: s, bytes: 1, tipo: "image/png", huella: "" }])) }));

describe.skipIf(!credencialesPresentes())("respaldar-archivos.mjs limpiar (90 días)", () => {
  let trabajo = "";

  async function subir(ruta: string, buf: Buffer, dep = DEP) {
    const { error } = await admin().storage.from(dep).upload(ruta, buf, { contentType: "application/octet-stream", upsert: true });
    if (error) throw new Error(`${ruta}: ${error.message}`);
  }
  async function hay(carpeta: string, dep = DEP): Promise<string[]> {
    const { data, error } = await admin().storage.from(dep).list(carpeta, { limit: 1000 });
    if (error) throw new Error(error.message);
    return (data ?? []).filter((e) => e.id !== null).map((e) => e.name).sort();
  }
  function limpiar(ahora: string, dep = DEP) {
    return spawnSync(process.execPath, [join(trabajo, "respaldar-archivos.mjs"), "limpiar", "--dias", "90"], {
      env: { ...process.env, PATH, RESPALDO_URL: entorno.url, RESPALDO_KEY: entorno.serviceKey, RESPALDO_DEPOSITO: dep, BACKUP_PASS: FRASE, AHORA: ahora },
      encoding: "utf8",
      timeout: 120_000,
    });
  }

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    cpSync(SCRIPT, join(trabajo, "respaldar-archivos.mjs"));
    const { error } = await admin().storage.createBucket(DEP, { public: false });
    expect(error, error?.message).toBeNull();
    await subir("base/2026-09-01-0800.tar.gz.gpg", Buffer.from("paquete-viejo"));
    await subir("indices/2026-09-01-0800.json.gpg", indice(X, Y));
    await subir("base/2026-12-01-0800.tar.gz.gpg", Buffer.from("paquete-vigente"));
    await subir("indices/2026-12-01-0800.json.gpg", indice(Y, Z));
    for (const s of [X, Y, Z, W]) await subir(`archivos/${s}.gpg`, Buffer.from(`contenido-${s.slice(0, 1)}`));
  }, 120_000);

  afterAll(async () => {
    for (const d of [DEP, DEP2]) {
      await admin().storage.emptyBucket(d);
      await admin().storage.deleteBucket(d);
    }
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
  }, 60_000);

  it("borra lo de más de 90 días y los archivos que ya no pide ningún índice vigente", async () => {
    const r = limpiar("2026-12-23T12:00:00Z");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(
      /^Limpieza: borré 1 paquetes y 1 índices de más de 90 días, y 2 archivos que ya no pide ningún índice\. Quedan 1 paquetes, 2 archivos y \d+ bytes\.$/m,
    );
    expect(await hay("base")).toEqual(["2026-12-01-0800.tar.gz.gpg"]);
    expect(await hay("indices")).toEqual(["2026-12-01-0800.json.gpg"]);
    expect(await hay("archivos")).toEqual([`${Y}.gpg`, `${Z}.gpg`]);
  }, 120_000);

  it("el respaldo más reciente nunca se borra, aunque tenga más de 90 días", async () => {
    const r = limpiar("2027-12-31T00:00:00Z");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Limpieza: borré 0 paquetes y 0 índices de más de 90 días, y 0 archivos");
    expect(await hay("base")).toEqual(["2026-12-01-0800.tar.gz.gpg"]);
    expect(await hay("archivos")).toEqual([`${Y}.gpg`, `${Z}.gpg`]);
  }, 120_000);

  it("si un índice vigente no se abre, no borra nada", async () => {
    await subir("base/2026-12-20-0800.tar.gz.gpg", Buffer.from("paquete-nuevo"));
    await subir("indices/2026-12-20-0800.json.gpg", Buffer.from("esto no está cifrado"));
    await subir(`archivos/${V}.gpg`, Buffer.from("contenido-e"));
    // Corte el 2026-12-10: el 2026-12-01 ya es viejo y el 2026-12-20 (el del índice roto) es el más
    // reciente. Ni el viejo se borra: primero se leen todos los índices vigentes.
    const r = limpiar("2027-03-10T12:00:00Z");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("respaldar-archivos.mjs limpiar: gpg falló");
    expect(await hay("archivos")).toEqual([`${V}.gpg`, `${Y}.gpg`, `${Z}.gpg`].sort());
    expect(await hay("base")).toEqual(["2026-12-01-0800.tar.gz.gpg", "2026-12-20-0800.tar.gz.gpg"]);
    expect(await hay("indices")).toEqual(["2026-12-01-0800.json.gpg", "2026-12-20-0800.json.gpg"]);
  }, 120_000);

  it("si no queda ningún índice vigente, no borra ningún archivo", async () => {
    const { error } = await admin().storage.createBucket(DEP2, { public: false });
    expect(error, error?.message).toBeNull();
    await subir("base/2026-12-01-0800.tar.gz.gpg", Buffer.from("paquete-sin-indice"), DEP2);
    await subir(`archivos/${X}.gpg`, Buffer.from("contenido-a"), DEP2);
    const r = limpiar("2026-12-23T12:00:00Z", DEP2);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Limpieza: borré 0 paquetes y 0 índices de más de 90 días, y 0 archivos");
    expect(await hay("archivos", DEP2)).toEqual([`${X}.gpg`]);
    expect(await hay("base", DEP2)).toEqual(["2026-12-01-0800.tar.gz.gpg"]);
  }, 120_000);
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project integracion --retry=0 tests/integracion/respaldo-limpieza.test.ts`
Expected: FAIL en las 4: `respaldar-archivos.mjs limpiar: uso: respaldar-archivos.mjs archivos|comprobar|subir-base|bajar-base|pulso …` (salida 1). (Cierre, tarea M: «si un índice vigente no se abre» corre ahora con `AHORA` 2027-03-10, cuando el 2026-12-01 ya es viejo, y revisa también `indices/`: con la hora de antes no había nada viejo y no probaba que se leen los índices antes de borrar. La cuarta, «si no queda ningún índice vigente», cubre el `vigentes.length ? … : []`.)

- [ ] **Step 3: Implementar**

En `scripts/respaldar-archivos.mjs`, antes de `// ── Órdenes disponibles ──`:

```js
async function limpiar(...args) {
  const i = args.indexOf("--dias");
  const dias = i >= 0 ? Number(args[i + 1]) : 90;
  if (!(dias >= 1)) throw new Falla("--dias necesita un número de días");
  exigir("BACKUP_PASS");
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  const corte = ahora() - dias * 86_400_000;
  const nombreDe = (n) => n.replace(/\.(tar\.gz|json)\.gpg$/, "");
  const base = await listarCarpeta(respaldo, "base");
  const indices = await listarCarpeta(respaldo, "indices");
  const todos = [...new Set([...base.keys(), ...indices.keys()].map(nombreDe).filter((n) => NOMBRE.test(n)))].sort();
  const masNuevo = todos.at(-1);
  const viejos = new Set(todos.filter((n) => n !== masNuevo && fechaDeNombre(n) < corte));
  // Antes de borrar nada se leen TODOS los índices vigentes: si uno no abre, no se borra nada.
  const vigentes = [...indices.keys()].filter((n) => NOMBRE.test(nombreDe(n)) && !viejos.has(nombreDe(n)));
  const pedidos = new Set();
  for (const n of vigentes) {
    for (const a of Object.values((await leerIndice(respaldo, n))?.archivos ?? {})) pedidos.add(`${a.sha256}.gpg`);
  }
  const archivosHay = await listarCarpeta(respaldo, "archivos");
  const borrarArchivos = vigentes.length ? [...archivosHay.keys()].filter((n) => !pedidos.has(n)) : [];
  const borrarBase = [...base.keys()].filter((n) => viejos.has(nombreDe(n)));
  const borrarIndices = [...indices.keys()].filter((n) => viejos.has(nombreDe(n)));
  const rutas = [
    ...borrarBase.map((n) => `base/${n}`),
    ...borrarIndices.map((n) => `indices/${n}`),
    ...borrarArchivos.map((n) => `archivos/${n}`),
  ];
  for (let j = 0; j < rutas.length; j += 100) {
    const { error } = await respaldo.storage.from(DEPOSITO).remove(rutas.slice(j, j + 100));
    if (error) throw new Falla(`no pude borrar en el respaldo (${error.message})`);
  }
  const suma = (mapa, quitar) => [...mapa].filter(([n]) => !quitar.includes(n)).reduce((a, [, b]) => a + b, 0);
  const total = suma(base, borrarBase) + suma(indices, borrarIndices) + suma(archivosHay, borrarArchivos);
  console.log(
    `Limpieza: borré ${borrarBase.length} paquetes y ${borrarIndices.length} índices de más de ${dias} días, ` +
      `y ${borrarArchivos.length} archivos que ya no pide ningún índice. ` +
      `Quedan ${base.size - borrarBase.length} paquetes, ${archivosHay.size - borrarArchivos.length} archivos y ${total} bytes.`,
  );
  if (total > 800 * 1024 * 1024) {
    const prefijo = process.env.GITHUB_ACTIONS === "true" ? "::warning::" : "AVISO: ";
    console.log(`${prefijo}el proyecto de respaldos ya usa ${Math.round(total / 1048576)} MiB de 1 GiB del plan gratis. Avísale a Claude.`);
  }
}

```

Y en `ORDENES`, después de `  pulso,`:

```js
  limpiar,
```

- [ ] **Step 4: Correrla y ver que pasa**

Run: `npx vitest run --project integracion --retry=0 tests/integracion/respaldo-limpieza.test.ts tests/integracion/respaldar-archivos.test.ts`
Expected: PASS (18 pruebas: 4 y 14 después del cierre, tarea M; 13 antes).

- [ ] **Step 5: Commit**

```bash
git add ../scripts/respaldar-archivos.mjs tests/integracion/respaldo-limpieza.test.ts
git commit -m "feat(respaldo): limpieza a los 90 días sin borrar lo que pide un índice vigente

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Supabase local desechable para restaurar (`scripts/respaldo/pila-temporal.sh` + `pila-restaurar.toml`)

> **Enmienda R (2026-12-23, hecha en `bd00c68`).** La CLI 3.5.0 toma `SUPABASE_PROJECT_ID` antes que el `config.toml`: con esa variable puesta en el ambiente, `supabase stop --workdir DIR --no-backup` habría apagado y borrado la pila que nombra la variable (la de la tienda o la de mushimushi2). `pila-temporal.sh` ahora hace `unset SUPABASE_PROJECT_ID` justo después de `set -euo pipefail` y «bajar» usa `supabase stop --project-id "$PROYECTO_PILA" --no-backup`. Lo prueba `saskesita/tests/unit/respaldo-pila-temporal.test.ts` con un `supabase` falso en el PATH (no toca ninguna pila real) y, en la prueba de restauración, el `afterAll` solo borra la carpeta de la pila si «bajar» salió bien. El código de abajo ya es el de `bd00c68`; la prueba de restauración se corrió con `SUPABASE_PROJECT_ID=otro-proyecto` en el ambiente y la pila salió y bajó como `saskesita-restaurar` (sin tocar las otras dos pilas).

**Files:**
- Create: `scripts/respaldo/pila-temporal.sh`
- Create: `scripts/respaldo/pila-restaurar.toml`
- Test: `saskesita/tests/integracion/restaurar-respaldo.test.ts` (nuevo; corre solo con `PRUEBA_RESTAURACION=1`)
- Test (Enmienda R): `saskesita/tests/unit/respaldo-pila-temporal.test.ts` (siempre corre; `supabase` falso; desde el cierre, tarea M, revisa también que `levantar` deje `pila.env` con permisos 600 y sus 8 renglones)

**Interfaces:**
- Consumes: Supabase CLI (`supabase start --workdir`, `supabase status --workdir -o env`, `supabase stop --project-id saskesita-restaurar --no-backup`), Docker.
- Produces:
  - `bash scripts/respaldo/pila-temporal.sh levantar DIR` → copia `pila-restaurar.toml` a `DIR/supabase/config.toml`, levanta la pila `saskesita-restaurar` (API 54341, BD 54342, vacía) y escribe `DIR/pila.env` (600) con `RESTAURAR_URL=http://127.0.0.1:54341`, `RESTAURAR_KEY=<service role local>`, `PGHOST=127.0.0.1`, `PGPORT=54342`, `PGUSER=postgres`, `PGPASSWORD=postgres`, `PGDATABASE=postgres`, `PGSSLMODE=disable`. Imprime `Pila temporal lista: API en 54341 y base en 54342 (vacía).` Falla si 54341 o 54342 ya están ocupados (`el puerto N ya está ocupado: …`). En GitHub enmascara la clave.
  - `bash scripts/respaldo/pila-temporal.sh bajar DIR` → `supabase stop --project-id saskesita-restaurar --no-backup` (nunca `--all` ni `--workdir`; el script borra `SUPABASE_PROJECT_ID` al empezar); se niega si `DIR/supabase/config.toml` no es de `saskesita-restaurar` (`DIR no es una pila temporal de restauración: no la bajo.`). Imprime `Pila temporal detenida y sus datos borrados.`
  - En la prueba: el arnés completo del archivo (`correr`, `consultar`, `pilaEnv`, `beforeAll` que copia el script, sube dos archivos de prueba y levanta la pila; `afterAll` que la baja y limpia) que reusan las tareas 7, 8 y 9.

- [ ] **Step 1: Comprobar que Docker responde (sin tocar nada)**

Run: `docker info --format '{{.ServerVersion}}'`
Expected: una versión en menos de 30 s. Si no responde, detente y avísale al orquestador (al escribir este plan, un `supabase db dump` de prueba dejó a Docker Desktop sin responder: hay que revisarlo antes de levantar una segunda pila). Comprueba también que 54341 y 54342 están libres: `lsof -nP -iTCP:54341 -iTCP:54342 -sTCP:LISTEN` sin salida.

- [ ] **Step 2: Escribir la prueba que falla**

Crear `saskesita/tests/integracion/restaurar-respaldo.test.ts`:

```ts
/**
 * Parte 3 · restauración probada en local (sola, con PRUEBA_RESTAURACION=1). Vuelca la pila de
 * trabajo como el respaldo diario vuelca producción, arma y sube el paquete a un depósito de la
 * misma pila (el «proyecto de respaldos»), lo baja y lo restaura en una Supabase DESECHABLE aparte
 * (scripts/respaldo/pila-temporal.sh: project_id saskesita-restaurar, puertos 54340–54349; nunca
 * 54321/54322/55321/55322 ni la pila de trabajo). Compara con la pila de trabajo y restaura los
 * archivos. Tarda varios minutos (levanta una pila y vuelca la base). Necesita Docker, psql y gpg.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const S = (r: string) => join(RAIZ, "scripts", r);
const PATH = `${dirname(process.execPath)}:/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DESTINO_URL = "postgresql://postgres:postgres@127.0.0.1:54342/postgres";
const DEP = `respaldos-${MARCA}-r`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);
const PDF = Buffer.from("%PDF-1.4\n%restauración de prueba\n");
const ARCHIVOS = [
  { dep: "comprobantes", ruta: `${MARCA}/restaurar/c.png`, buf: PNG, tipo: "image/png" },
  { dep: "reembolsos", ruta: `${MARCA}/restaurar/r.pdf`, buf: PDF, tipo: "application/pdf" },
];
const conRestauracion = process.env.PRUEBA_RESTAURACION === "1" && credencialesPresentes();

function correr(cmd: string, args: string[], extra: Record<string, string> = {}, timeout = 900_000) {
  return spawnSync(cmd, args, { env: { ...process.env, PATH, ...extra }, encoding: "utf8", timeout });
}

async function consultar(url: string, sql: string, params: unknown[] = []) {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

describe.skipIf(!conRestauracion)("Restauración del respaldo en una Supabase local desechable", () => {
  let trabajo = ""; // dentro de saskesita/: ahí el script encuentra @supabase/supabase-js
  let pila = ""; // fuera del repositorio
  const js = () => join(trabajo, "respaldar-archivos.mjs");

  function pilaEnv(): Record<string, string> {
    return Object.fromEntries(
      readFileSync(join(pila, "pila.env"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
  }

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    cpSync(S("respaldar-archivos.mjs"), js());
    for (const f of ARCHIVOS) {
      const { error } = await admin().storage.from(f.dep).upload(f.ruta, f.buf, { contentType: f.tipo, upsert: true });
      expect(error, error?.message).toBeNull();
    }
    pila = mkdtempSync(join(tmpdir(), "pila-restaurar-"));
    const r = correr("bash", [S("respaldo/pila-temporal.sh"), "levantar", pila]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
  }, 900_000);

  afterAll(async () => {
    let bajar: ReturnType<typeof correr> | undefined;
    if (pila) {
      bajar = correr("bash", [S("respaldo/pila-temporal.sh"), "bajar", pila]);
      // La carpeta solo se borra si la pila bajó; si no, se queda (con su bajar.log) para bajarla a mano.
      if (bajar.status === 0) rmSync(pila, { recursive: true, force: true });
    }
    const a = admin();
    for (const f of ARCHIVOS) await a.storage.from(f.dep).remove([f.ruta]);
    await a.storage.emptyBucket(DEP);
    await a.storage.deleteBucket(DEP);
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
    expect(
      bajar?.status ?? 0,
      `no pude bajar la pila temporal; bájala con: bash scripts/respaldo/pila-temporal.sh bajar ${pila}\n${bajar?.stderr ?? ""}`,
    ).toBe(0);
  }, 300_000);

  it("la pila temporal queda en 54341/54342, vacía y con su propio project_id", async () => {
    const env = pilaEnv();
    expect(env.RESTAURAR_URL).toBe("http://127.0.0.1:54341");
    expect(env.PGPORT).toBe("54342");
    expect(readFileSync(join(pila, "supabase", "config.toml"), "utf8")).toContain('project_id = "saskesita-restaurar"');
    const [vacia] = await consultar(DESTINO_URL, "select count(*)::int as n from pg_catalog.pg_tables where schemaname = 'public'");
    expect(vacia.n).toBe(0);
    // La pila de trabajo sigue en su puerto, con sus tablas.
    expect(DB_URL).not.toContain(":54342/");
    const [deTrabajo] = await consultar(DB_URL, "select count(*)::int as n from pg_catalog.pg_tables where schemaname = 'public'");
    expect(deTrabajo.n).toBeGreaterThan(20);
  }, 60_000);

  it("no levanta otra encima y no baja una carpeta que no es de la pila temporal", () => {
    const otra = mkdtempSync(join(tmpdir(), "pila-otra-"));
    try {
      const r = correr("bash", [S("respaldo/pila-temporal.sh"), "levantar", otra]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("el puerto 54341 ya está ocupado");
      mkdirSync(join(otra, "supabase"), { recursive: true });
      writeFileSync(join(otra, "supabase", "config.toml"), 'project_id = "saskesita"\n');
      const b = correr("bash", [S("respaldo/pila-temporal.sh"), "bajar", otra]);
      expect(b.status).toBe(1);
      expect(b.stderr).toContain("no es una pila temporal de restauración: no la bajo.");
    } finally {
      rmSync(otra, { recursive: true, force: true });
    }
  }, 60_000);
});
```

- [ ] **Step 3: Correrla y ver que falla**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: FAIL en `beforeAll`: `bash: …/scripts/respaldo/pila-temporal.sh: No such file or directory` (status 127); las 2 pruebas fallan. Sin `PRUEBA_RESTAURACION=1` el archivo se salta (comprobar: `npx vitest run --project integracion tests/integracion/restaurar-respaldo.test.ts` → `2 skipped`).

- [ ] **Step 4: Escribir `scripts/respaldo/pila-restaurar.toml`**

```toml
# Supabase local DESECHABLE para probar la restauración del respaldo (scripts/respaldo/pila-temporal.sh).
# Puertos 54340–54349: nunca los de la pila de trabajo (54321–54329 en el repositorio, 54331–54334 en
# fase7a) ni los de otro proyecto (55321/55322). Sin migraciones ni semilla: la base empieza vacía y
# se llena con el respaldo. La versión de Postgres es la de producción.
project_id = "saskesita-restaurar"

[api]
enabled = true
port = 54341
schemas = ["public", "graphql_public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000

[db]
port = 54342
shadow_port = 54340
major_version = 17

[db.pooler]
enabled = false
port = 54349

[db.migrations]
enabled = false

[db.seed]
enabled = false

[realtime]
enabled = false

[studio]
enabled = false
port = 54343

[local_smtp]
enabled = false
port = 54344

[storage]
enabled = true
file_size_limit = "50MiB"

[auth]
enabled = true
site_url = "http://127.0.0.1:3000"

[edge_runtime]
enabled = false
inspector_port = 54346

[analytics]
enabled = false
port = 54347
```

- [ ] **Step 5: Escribir `scripts/respaldo/pila-temporal.sh`**

```bash
#!/usr/bin/env bash
# Respaldo (Parte 3) · una Supabase local DESECHABLE y vacía para restaurar un respaldo y revisarlo.
#   bash scripts/respaldo/pila-temporal.sh levantar DIR
#   bash scripts/respaldo/pila-temporal.sh bajar DIR
# project_id «saskesita-restaurar», puertos 54340–54349 (pila-restaurar.toml), sin migraciones ni
# semilla. Nunca toca la pila de trabajo (54331–54334) ni la de otro proyecto (54321/54322,
# 55321/55322): «bajar» solo detiene saskesita-restaurar (nunca --all) y borra sus datos.
# «levantar» deja DIR/pila.env (permisos 600) con RESTAURAR_URL, RESTAURAR_KEY y PGHOST, PGPORT,
# PGUSER, PGPASSWORD, PGDATABASE y PGSSLMODE de su base. Salidas: 0 bien; 1 error.
# La CLI (3.5.0) toma SUPABASE_PROJECT_ID antes que el config.toml: con esa variable puesta, «bajar»
# apagaría y borraría OTRA pila. Por eso se borra al empezar y «bajar» nombra su project_id.
set -euo pipefail
unset SUPABASE_PROJECT_ID
ORDEN=${1:-}; DIR=${2:-}
AQUI=$(cd "$(dirname "$0")" && pwd)
PROYECTO_PILA="saskesita-restaurar"
falla() { echo "pila-temporal: $1" >&2; exit 1; }
[ -n "$DIR" ] || falla "uso: pila-temporal.sh levantar|bajar DIR"
ocupado() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
case "$ORDEN" in
  levantar)
    for p in 54341 54342; do
      if ocupado "$p"; then
        falla "el puerto ${p} ya está ocupado: ¿quedó prendida otra pila de restauración? Bájala con: bash ${AQUI}/pila-temporal.sh bajar <su carpeta>"
      fi
    done
    mkdir -p "$DIR/supabase"
    cp "$AQUI/pila-restaurar.toml" "$DIR/supabase/config.toml"
    supabase start --workdir "$DIR" -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor \
      >"$DIR/levantar.log" 2>&1 || { tail -5 "$DIR/levantar.log" >&2; falla "supabase start no pudo levantar la pila temporal."; }
    ENV=$(supabase status --workdir "$DIR" -o env 2>/dev/null) || falla "supabase status no respondió."
    URL=$(printf '%s\n' "$ENV" | sed -n 's/^API_URL="\(.*\)"$/\1/p')
    KEY=$(printf '%s\n' "$ENV" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')
    [ -n "$URL" ] && [ -n "$KEY" ] || falla "no encontré la URL o la clave de la pila temporal."
    [ "$URL" = "http://127.0.0.1:54341" ] || falla "la pila temporal quedó en otra dirección."
    if [ "${GITHUB_ACTIONS:-}" = true ]; then echo "::add-mask::${KEY}"; fi
    umask 077
    {
      echo "RESTAURAR_URL=${URL}"
      echo "RESTAURAR_KEY=${KEY}"
      echo "PGHOST=127.0.0.1"
      echo "PGPORT=54342"
      echo "PGUSER=postgres"
      echo "PGPASSWORD=postgres"
      echo "PGDATABASE=postgres"
      echo "PGSSLMODE=disable"
    } >"$DIR/pila.env"
    echo "Pila temporal lista: API en 54341 y base en 54342 (vacía)."
    ;;
  bajar)
    if [ -f "$DIR/supabase/config.toml" ]; then
      grep -q "^project_id = \"${PROYECTO_PILA}\"$" "$DIR/supabase/config.toml" \
        || falla "${DIR} no es una pila temporal de restauración: no la bajo."
    else
      mkdir -p "$DIR"
    fi
    supabase stop --project-id "$PROYECTO_PILA" --no-backup >"$DIR/bajar.log" 2>&1 \
      || { tail -3 "$DIR/bajar.log" >&2; falla "supabase stop no pudo bajar la pila temporal."; }
    echo "Pila temporal detenida y sus datos borrados."
    ;;
  *) falla "uso: pila-temporal.sh levantar|bajar DIR" ;;
esac
```

Después: `chmod +x ../scripts/respaldo/pila-temporal.sh` y `bash -n ../scripts/respaldo/pila-temporal.sh`.

- [ ] **Step 6: Correrla y ver que pasa**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: PASS (2 pruebas). Al terminar: `lsof -nP -iTCP:54341 -sTCP:LISTEN` sin salida (la pila se bajó) y `docker ps --format '{{.Names}}' | grep -c saskesita-restaurar` da `0`. Si `supabase start` se queja de una llave de `pila-restaurar.toml`, compárala con la sección del mismo nombre de `saskesita/supabase/config.toml` (solo leer) y ajusta solo el `.toml` nuevo.

- [ ] **Step 7: Commit**

```bash
git add ../scripts/respaldo/pila-temporal.sh ../scripts/respaldo/pila-restaurar.toml tests/integracion/restaurar-respaldo.test.ts
git commit -m "feat(respaldo): Supabase local desechable (54340–54349) para probar la restauración

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Volcado de solo lectura con extras (`scripts/respaldo/volcar-base.sh` + `consulta-extras.sql`) y el inventario de pg_cron y Vault

> **Enmienda R (2026-12-23).** El primer intento de esta tarea se detuvo: `supabase db dump --data-only` (CLI 3.5.0) corre `pg_dump` con `--schema '*'`, que **no** vuelca los datos de las tablas de configuración de las extensiones: ni `cron.job` (las 5 tareas de pg_cron de la tienda: `liberar-reservas-saskesita`, `mantenimiento-saskesita`, `recordatorios-saskesita`, `resumen-retrasos-saskesita` y `vencer-anticipos-saskesita`; sus comandos son llamadas a funciones de `public`, sin claves) ni `vault.secrets` (`saskesita_url_avisos` y `saskesita_cron_secret`, que leen las funciones de avisos: `0036_pedido_confiable.sql:9158` y `0049_preventas_avisame.sql:4240`). Vault además va cifrado con una llave propia de cada proyecto: aunque viajara, otro proyecto no lo podría abrir, y no queremos claves en el respaldo. Decisión: `consulta-extras.sql` agrega cada tarea como `select cron.schedule(…)` armada con `format('%L', …)` (y su `cron.alter_job(…, active := false)` si estaba pausada) y solo los **nombres** de Vault como comentarios `-- vault: <nombre>`; el inventario anota los dos para que la restauración (Tarea 8) los compare y avise. Comprobado en la pila local el 2026-12-23 (en una transacción deshecha y en la pila desechable, sin dejar nada cambiado en la base de la tienda): `format('%L')` cita bien el comando con `$$` de `resumen-retrasos-saskesita` (y uno con comillas y diagonales invertidas, que sale como `E'…'`); `cron.schedule` con esos textos recrea cada tarea idéntica (nombre, horario, comando, activa, base, usuario, nodo y puerto); una pausada vuelve pausada; `cron.schedule` rechaza un nombre NULL (`job_name can not be NULL`), por eso una tarea sin nombre sale como `sin-nombre-<jobid>`. El esquema volcado trae `CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog"` y `"supabase_vault"`: en el destino, `cron.schedule` y `vault.create_secret` existen antes de los extras. Esta tarea reemplaza completo al intento anterior (que no llegó a commit).

**Files:**
- Create: `scripts/respaldo/volcar-base.sh`
- Create: `scripts/respaldo/consulta-extras.sql`
- Modify: `scripts/respaldo/inventario.mjs` (`armar` anota `extras.cron` y `extras.vault`; órdenes nuevas `cron` y `vault`)
- Modify: `saskesita/tests/unit/respaldo-inventario.test.ts` (fixture `EXTRAS`, la prueba de `armar` y dos pruebas)
- Modify: `saskesita/tests/integracion/restaurar-respaldo.test.ts` (import, constantes, limpieza de Vault en el `afterAll` y dos pruebas)

**Interfaces:**
- Consumes: Supabase CLI 3.5.0 (`supabase db dump --remote`), `psql`; `inventario.mjs` (T1), `armar-paquete.sh` (T2), `respaldar-archivos.mjs archivos|subir-base|bajar-base` (T3, T4), el arnés de la prueba (T6).
- Produces:
  - `DB_URL=… bash scripts/respaldo/volcar-base.sh CARPETA` → `CARPETA/roles.sql` (`--role-only`), `schema.sql`, `data.sql` (`--data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes -x cron.job -x cron.job_run_details -x net._http_response -x net.http_request_queue -x vault.secrets`: `cron.job` y `vault.secrets` ya no vienen por el `--schema '*'` y se excluyen también a mano por si una CLI futura los trajera, porque `cron.job` chocaría con los `cron.schedule` de `extras.sql` y Vault no debe viajar), `extras.sql` (2 renglones de comentario + la salida de `consulta-extras.sql`), `ultima-migracion.txt` (`NNNN` o vacío). Imprime `Volcado: roles R bytes, esquema S bytes, datos D bytes; extras: P políticas y T disparadores de auth y storage, C tareas de pg_cron y V nombres de Vault; última migración M.` Errores: `volcar-base: <motivo>` y las últimas 4 líneas del registro sin cadenas `postgres(ql)://…`.
  - `scripts/respaldo/consulta-extras.sql` — lectura (con `search_path = ''`) que da, por renglón y en este orden: (1) `drop policy if exists …;` + `create policy … ;` de cada política sobre tablas de `auth` y `storage`; (2) `drop trigger if exists …;` + `CREATE TRIGGER …;` (de `pg_get_triggerdef`) de cada disparador no interno sobre esas tablas cuya función está fuera de `auth` y `storage`; (3) por cada fila de `cron.job`, `select cron.schedule(<nombre>, <horario>, <comando>);` con `format('%L', …)` y, si `active = false`, `select cron.alter_job(job_id := (select jobid from cron.job where jobname = <nombre>), active := false);`; (4) por cada fila de `vault.secrets`, `-- vault: <nombre>` (un comentario que psql no ejecuta; nunca el valor ni nada de `vault.decrypted_secrets`). La usa también `restaurar-base.sh` (T8) para contar los del destino.
  - `inventario.mjs armar` → `manifiesto.json` con `extras: { politicas, disparadores, cron: [nombres, ordenados], vault: [nombres, ordenados] }` (la línea que imprime no cambia).
  - `inventario.mjs cron MANIFIESTO TAREAS` → `TAREAS` trae `nombre|t` o `nombre|f` por renglón (la salida de `psql -A -t -F '|' -c "select coalesce(jobname, ''), active from cron.job order by 1"`). Si son las mismas que las del inventario, por nombre, imprime `pg_cron: N tareas restauradas, las mismas del inventario; A activas.`; si falta o sobra alguna, imprime `pg_cron: las tareas no cuadran con el inventario (inventario N, restauradas M):` y un `  ✗ falta la tarea X` / `  ✗ sobra la tarea Y` por cada una, y sale con 4.
  - `inventario.mjs vault MANIFIESTO` → el aviso de los secretos de Vault que hay que crear a mano: por cada nombre, `  select vault.create_secret('<valor>', '<nombre>');` y `    <valor>: <de dónde sale>.` (`saskesita_cron_secret` → el mismo `CRON_SECRET` de Vercel; `saskesita_url_avisos` → la dirección de los avisos de la tienda web; cualquier otro → «no sé de dónde sale: pregúntale a Claude antes de crearlo»). Sin nombres: `Vault: el inventario no anota secretos de Vault; no hay que crear ninguno.` Nunca pide ni imprime valores (no los tiene).

- [ ] **Step 1: Releer la guía de respaldo de la CLI (sin credenciales)**

Con WebFetch, abrir https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore y confirmar los tres volcados (`--role-only`; sin opción; `--use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes`), que los disparadores y las políticas propias de `auth` y `storage` se recrean aparte, que los secretos de Vault no viajan y que los archivos se suben con `upsert`. Si la guía cambió, anótalo en «Notas para quien ejecuta» y avísale al orquestador.

- [ ] **Step 2: Escribir las pruebas del inventario que fallan**

En `saskesita/tests/unit/respaldo-inventario.test.ts`:

1. Reemplazar todo el bloque `const EXTRAS = [ … ].join("\n");` por:

```ts
const EXTRAS = [
  "-- extras.sql",
  "drop policy if exists comprobantes_select_propio on storage.objects;",
  "create policy comprobantes_select_propio on storage.objects as permissive for select to authenticated using ((bucket_id = 'comprobantes'::text));",
  "drop trigger if exists trg_crear_cliente on auth.users;",
  "CREATE TRIGGER trg_crear_cliente AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.crear_cliente_para_usuario();",
  "select cron.schedule('vencer-anticipos-saskesita', '0 9 * * *', 'select public.vencer_anticipos_preventa();');",
  "select cron.schedule('resumen-retrasos-saskesita', '0 14 * * *', 'do $$ begin perform public.resumen_diario_tienda(); end $$;');",
  "select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'resumen-retrasos-saskesita'), active := false);",
  "-- vault: saskesita_url_avisos",
  "-- vault: saskesita_cron_secret",
  "",
].join("\n");
```

2. En «armar cuenta las filas de cada COPY y no imprime datos», cambiar `expect(m.extras).toEqual({ politicas: 1, disparadores: 1 });` por:

```ts
    expect(m.extras).toEqual({
      politicas: 1,
      disparadores: 1,
      cron: ["resumen-retrasos-saskesita", "vencer-anticipos-saskesita"],
      vault: ["saskesita_cron_secret", "saskesita_url_avisos"],
    });
```

(La línea que imprime `armar` no cambia: siguen siendo 1 política y 1 disparador.)

3. Agregar al final del `describe` (antes del `});` que lo cierra):

```ts
  it("cron compara las tareas de pg_cron del destino por nombre: iguales sale 0; si falta o sobra una, 4", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    writeFileSync(join(dir, "t1.txt"), "resumen-retrasos-saskesita|f\nvencer-anticipos-saskesita|f\n");
    const ok = correr("cron", man, join(dir, "t1.txt"));
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("pg_cron: 2 tareas restauradas, las mismas del inventario; 0 activas.");
    writeFileSync(join(dir, "t2.txt"), "otra-tarea|t\nvencer-anticipos-saskesita|t\n");
    const mal = correr("cron", man, join(dir, "t2.txt"));
    expect(mal.status).toBe(4);
    expect(mal.stdout).toContain("pg_cron: las tareas no cuadran con el inventario (inventario 2, restauradas 2):");
    expect(mal.stdout).toContain("  ✗ falta la tarea resumen-retrasos-saskesita");
    expect(mal.stdout).toContain("  ✗ sobra la tarea otra-tarea");
    expect(mal.stderr).toContain("las tareas de pg_cron no cuadran con el inventario");
  });

  it("vault da el comando para crear a mano cada secreto y de dónde sale su valor, nunca el valor", () => {
    const extras = `${EXTRAS}-- vault: otro_secreto\n`;
    expect(correr("armar", carpeta({ "extras.sql": extras }), "2026-12-23-0800").status).toBe(0);
    const r = correr("vault", join(dir, "manifiesto.json"));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Vault: el respaldo trae solo los nombres de 3 secretos, nunca sus valores.");
    expect(r.stdout).toContain("  select vault.create_secret('<valor>', 'saskesita_cron_secret');");
    expect(r.stdout).toContain("<valor>: el mismo valor que CRON_SECRET en Vercel");
    expect(r.stdout).toContain("  select vault.create_secret('<valor>', 'saskesita_url_avisos');");
    expect(r.stdout).toContain("<valor>: la dirección de los avisos de la tienda web: https://<dominio de la tienda web>/api/avisos/procesar.");
    expect(r.stdout).toContain("  select vault.create_secret('<valor>', 'otro_secreto');");
    expect(r.stdout).toContain("<valor>: no sé de dónde sale: pregúntale a Claude antes de crearlo.");
    expect(correr("armar", carpeta({ "extras.sql": "-- sin extras\n" }), "2026-12-23-0800").status).toBe(0);
    expect(correr("vault", join(dir, "manifiesto.json")).stdout.trim()).toBe(
      "Vault: el inventario no anota secretos de Vault; no hay que crear ninguno.",
    );
  });
```

- [ ] **Step 3: Correrlas y ver que fallan**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-inventario.test.ts`
Expected: 6 pasan y 3 FAIL: «armar cuenta las filas…» (`expected { politicas: 1, disparadores: 1 } to deeply equal { politicas: 1, disparadores: 1, …(2) }`), «cron compara…» y «vault da el comando…» (`inventario.mjs cron: uso: inventario.mjs armar|filtrar|columnas|conteos|comparar|campo …`, status 1).

- [ ] **Step 4: El inventario anota las tareas de pg_cron y los nombres de Vault**

En `scripts/respaldo/inventario.mjs`:

1. En el comentario de arriba, debajo del renglón de `comparar`, agregar:

```js
 *   node inventario.mjs cron MANIFIESTO TAREAS      compara las tareas de pg_cron del destino (TAREAS:
 *                                                   «nombre|t|f» por renglón) con las del inventario
 *   node inventario.mjs vault MANIFIESTO            los secretos de Vault que hay que crear a mano
 *                                                   (solo nombres y de dónde sale cada valor)
```

y cambiar ` * Salidas: 0 bien; 1 error; 4 las filas no cuadran con el inventario.` por:

```js
 * Salidas: 0 bien; 1 error; 4 las filas o las tareas de pg_cron no cuadran con el inventario.
```

2. Debajo de `const DE_PLATAFORMA = new Set(["auth", "storage"]);` agregar:

```js
/** Renglones de extras.sql (consulta-extras.sql): la tarea de pg_cron, citada con format('%L'), y el nombre de Vault. */
const CRON = /^select cron\.schedule\((E?)'((?:[^']|'')*)', /;
const VAULT = /^-- vault: (.*)$/;
/** De dónde sale el valor de cada secreto de Vault de la tienda (el respaldo nunca lo trae). */
const ORIGEN_VAULT = {
  saskesita_cron_secret: "el mismo valor que CRON_SECRET en Vercel (Settings → Environment Variables, Production)",
  saskesita_url_avisos: "la dirección de los avisos de la tienda web: https://<dominio de la tienda web>/api/avisos/procesar",
};
```

3. Encima de `function leer(ruta, que) {` agregar:

```js
/** El nombre de la tarea de un renglón «select cron.schedule('nombre', …);» (o null). */
function nombreCron(renglon) {
  const m = CRON.exec(renglon);
  if (!m) return null;
  const n = m[2].replaceAll("''", "'");
  return m[1] ? n.replaceAll("\\\\", "\\") : n;
}
```

4. En `armar`, dentro de `extras: { … }`, debajo del renglón de `disparadores`, agregar:

```js
      cron: renglones.map(nombreCron).filter((n) => n !== null).sort(),
      vault: renglones.flatMap((l) => VAULT.exec(l)?.[1] ?? []).sort(),
```

5. Encima de `function campo(manifiesto, ruta) {` agregar:

```js
function cron(manifiesto, archivo) {
  const m = leerManifiesto(manifiesto);
  const esperadas = m.extras?.cron;
  if (!Array.isArray(esperadas)) throw new Falla("el inventario no trae «extras.cron»");
  const reales = new Map();
  for (const l of leer(archivo ?? "", "el archivo de tareas").split("\n")) {
    if (!l.trim()) continue;
    const i = l.lastIndexOf("|");
    reales.set(l.slice(0, i), l.slice(i + 1) === "t");
  }
  const malas = [
    ...esperadas.filter((n) => !reales.has(n)).map((n) => `  ✗ falta la tarea ${n}`),
    ...[...reales.keys()].filter((n) => !esperadas.includes(n)).map((n) => `  ✗ sobra la tarea ${n}`),
  ];
  if (malas.length) {
    console.log(`pg_cron: las tareas no cuadran con el inventario (inventario ${esperadas.length}, restauradas ${reales.size}):`);
    console.log(malas.join("\n"));
    throw new Falla("las tareas de pg_cron no cuadran con el inventario", 4);
  }
  const activas = [...reales.values()].filter(Boolean).length;
  console.log(`pg_cron: ${reales.size} tareas restauradas, las mismas del inventario; ${activas} activas.`);
}

function vault(manifiesto) {
  const nombres = leerManifiesto(manifiesto).extras?.vault;
  if (!Array.isArray(nombres)) throw new Falla("el inventario no trae «extras.vault»");
  if (!nombres.length) {
    console.log("Vault: el inventario no anota secretos de Vault; no hay que crear ninguno.");
    return;
  }
  console.log(
    `Vault: el respaldo trae solo los nombres de ${nombres.length} secretos, nunca sus valores. Créalos a mano en el ` +
      "SQL Editor del proyecto nuevo, uno por uno, con el valor en lugar de <valor> (y borra la consulta al terminar):",
  );
  for (const n of nombres) {
    const origen = Object.hasOwn(ORIGEN_VAULT, n) ? ORIGEN_VAULT[n] : "no sé de dónde sale: pregúntale a Claude antes de crearlo";
    console.log(`  select vault.create_secret('<valor>', ${lit(n)});`);
    console.log(`    <valor>: ${origen}.`);
  }
}
```

6. Cambiar `const ORDENES = { armar, filtrar, columnas, conteos, comparar, campo };` por:

```js
const ORDENES = { armar, filtrar, columnas, conteos, comparar, cron, vault, campo };
```

- [ ] **Step 5: Correrlas y ver que pasan**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-inventario.test.ts tests/unit/respaldo-paquete.test.ts`
Expected: PASS (9 + 5 pruebas; la del paquete no cambia porque la línea de `armar` es la misma).

- [ ] **Step 6: Escribir las pruebas de integración que fallan**

En `saskesita/tests/integracion/restaurar-respaldo.test.ts`:

1. Cambiar el import de `../helpers/entorno` por:

```ts
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
```

2. Debajo de `const DEP = \`respaldos-${MARCA}-r\`;` agregar:

```ts
const FRASE = "frase-de-prueba-no-es-secreta";
const NOMBRE = "2026-12-23-0800";
/** Un secreto de Vault de prueba: el respaldo lleva su NOMBRE y nunca su valor. */
const VAULT = { nombre: `${MARCA}_vault`, valor: "valor-de-prueba-no-es-secreto" };
```

3. Debajo de `const js = () => join(trabajo, "respaldar-archivos.mjs");` agregar:

```ts
  const volcado = () => join(trabajo, "volcado");
  const base = () => join(trabajo, "base");
  const entornoRespaldo = () => ({
    ORIGEN_URL: entorno.url,
    ORIGEN_KEY: entorno.serviceKey,
    RESPALDO_URL: entorno.url,
    RESPALDO_KEY: entorno.serviceKey,
    RESPALDO_DEPOSITO: DEP,
    BACKUP_PASS: FRASE,
    PREFIJO: MARCA,
  });
```

4. En el `afterAll`, debajo de `if (trabajo) rmSync(trabajo, { recursive: true, force: true });` (antes del `expect` de «bajar»), agregar:

```ts
    await consultar(DB_URL, "delete from vault.secrets where name = $1", [VAULT.nombre]);
```

5. Agregar al final del `describe` (antes del `});` que lo cierra):

```ts
  it("vuelca la pila de trabajo: los datos traen storage.objects; extras.sql, las tareas de pg_cron y solo el nombre de Vault", async () => {
    await consultar(DB_URL, "select vault.create_secret($1, $2)", [VAULT.valor, VAULT.nombre]);
    const r = correr("bash", [S("respaldo/volcar-base.sh"), volcado()], { DB_URL });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(
      /^Volcado: roles \d+ bytes, esquema \d+ bytes, datos \d+ bytes; extras: \d+ políticas y \d+ disparadores de auth y storage, \d+ tareas de pg_cron y \d+ nombres de Vault; última migración \d{4}\.$/m,
    );
    const data = readFileSync(join(volcado(), "data.sql"), "utf8");
    for (const t of ['"storage"."objects"', '"storage"."buckets"', '"auth"."users"', '"public"."pedidos"']) {
      expect(data).toContain(`COPY ${t} (`);
    }
    // Las filas de storage.objects SÍ viajan en data.sql (los archivos no: van aparte).
    expect(data).toContain(ARCHIVOS[0].ruta);
    // pg_dump con --schema '*' no vuelca las tablas de configuración de las extensiones (cron.job,
    // vault.secrets); igual se excluyen a mano, con las bitácoras y la cola de pg_net.
    for (const t of [
      '"cron"."job"',
      '"cron"."job_run_details"',
      '"net"."http_request_queue"',
      '"net"."_http_response"',
      '"vault"."secrets"',
      '"storage"."buckets_vectors"',
      '"storage"."vector_indexes"',
    ]) {
      expect(data).not.toContain(`COPY ${t} (`);
    }
    const extras = readFileSync(join(volcado(), "extras.sql"), "utf8");
    expect(extras).toContain("create policy comprobantes_select_propio on storage.objects ");
    expect(extras).toMatch(
      /^CREATE TRIGGER trg_crear_cliente AFTER INSERT ON auth\.users FOR EACH ROW EXECUTE FUNCTION public\.crear_cliente_para_usuario\(\);$/m,
    );
    // Cada tarea de pg_cron, lista para recrearse con cron.schedule (textos citados con format('%L')).
    const tareas = await consultar(DB_URL, "select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) as l from cron.job");
    expect(tareas.length).toBeGreaterThan(0);
    for (const t of tareas) expect(extras.split("\n")).toContain(t.l);
    expect(extras.match(/^select cron\.schedule\(/gm)).toHaveLength(tareas.length);
    // De Vault, solo el nombre, en un comentario que no se ejecuta; el valor no está en ningún archivo.
    expect(extras).toContain(`\n-- vault: ${VAULT.nombre}\n`);
    for (const f of ["roles.sql", "schema.sql", "data.sql", "extras.sql"]) {
      expect(readFileSync(join(volcado(), f), "utf8")).not.toContain(VAULT.valor);
    }
    const [m] = await consultar(DB_URL, "select max(version) as v from supabase_migrations.schema_migrations where version ~ '^[0-9]{4}$'");
    expect(readFileSync(join(volcado(), "ultima-migracion.txt"), "utf8").trim()).toBe(m.v);
    expect(r.stdout + r.stderr).not.toContain("postgres:postgres@");
  }, 900_000);

  it("arma el paquete con su inventario, lo sube cifrado y lo vuelve a bajar igual", async () => {
    const a = correr(process.execPath, [js(), "archivos", volcado()], entornoRespaldo(), 300_000);
    expect(a.status, a.stderr).toBe(0);
    expect(a.stdout).toContain("Archivos: 2 en el inventario; bajados 2, sin cambios 0; subidos al respaldo 2.");
    const p = correr("bash", [S("respaldo/armar-paquete.sh"), volcado(), NOMBRE], { BACKUP_PASS: FRASE });
    expect(p.status, p.stderr).toBe(0);
    const s = correr(process.execPath, [js(), "subir-base", volcado(), NOMBRE], entornoRespaldo());
    expect(s.status, s.stderr).toBe(0);
    const bajada = join(trabajo, "bajada");
    const b = correr(process.execPath, [js(), "bajar-base", "ultimo", bajada], entornoRespaldo());
    expect(b.status, b.stderr).toBe(0);
    expect(readFileSync(join(bajada, "paquete.tar.gz.gpg"))).toEqual(readFileSync(join(volcado(), "paquete.tar.gz.gpg")));
    mkdirSync(base(), { recursive: true });
    const abrir = correr(
      "bash",
      ["-c", 'printf "%s" "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 -d "$1" | tar xzf - -C "$2"', "_", join(bajada, "paquete.tar.gz.gpg"), base()],
      { FRASE },
    );
    expect(abrir.status, abrir.stderr).toBe(0);
    const m = JSON.parse(readFileSync(join(base(), "manifiesto.json"), "utf8"));
    const [f] = await consultar(
      DB_URL,
      `select (select count(*)::int from public.pedidos) as pedidos,
              (select count(*)::int from auth.users) as usuarios,
              (select count(*)::int from storage.objects where bucket_id <> $1) as objetos,
              (select coalesce(array_agg(jobname), '{}') from cron.job) as tareas,
              public.version_esquema() as version`,
      [DEP],
    );
    expect(m.tablas["public.pedidos"]).toBe(f.pedidos);
    expect(m.tablas["auth.users"]).toBe(f.usuarios);
    expect(m.tablas["storage.objects"]).toBe(f.objetos);
    // Las tareas de pg_cron y los nombres de Vault van en extras (el volcado de datos no trae cron.job).
    expect(m.tablas["cron.job"]).toBeUndefined();
    expect(m.extras.cron).toEqual([...f.tareas].sort());
    expect(m.extras.vault).toContain(VAULT.nombre);
    expect(m.version_esquema).toBe(f.version);
    expect(Object.keys(m.archivos).sort()).toEqual(ARCHIVOS.map((x) => `${x.dep}/${x.ruta}`).sort());
  }, 900_000);
```

- [ ] **Step 7: Correrlas y ver que fallan**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: las 2 de la Tarea 6 pasan; «vuelca la pila de trabajo» FAIL con `bash: …/scripts/respaldo/volcar-base.sh: No such file or directory` (status 127); «arma el paquete» FAIL porque `volcado/` no tiene los `.sql` (`armar-paquete: falta roles.sql en la carpeta.` o el inventario sin archivos).

- [ ] **Step 8: Escribir `scripts/respaldo/consulta-extras.sql`**

```sql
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
```

Comprobar a mano (solo lectura, pila local; desde `saskesita/`):

```bash
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -X -q -A -t -c "set default_transaction_read_only = on" -c "set search_path = ''" -f ../scripts/respaldo/consulta-extras.sql > "${TMPDIR:-/tmp}/extras-local.sql"
grep -c '^create policy ' "${TMPDIR:-/tmp}/extras-local.sql"          # 8
grep '^CREATE TRIGGER' "${TMPDIR:-/tmp}/extras-local.sql"            # la de trg_crear_cliente
grep -c '^select cron\.schedule(' "${TMPDIR:-/tmp}/extras-local.sql"  # 5 (las de cron.job de la pila local)
grep -c '^-- vault: ' "${TMPDIR:-/tmp}/extras-local.sql"              # 0 (la pila local no tiene secretos de Vault)
rm "${TMPDIR:-/tmp}/extras-local.sql"
```

La línea de `resumen-retrasos-saskesita` sale tal cual: `select cron.schedule('resumen-retrasos-saskesita', '0 14 * * *', 'do $$ begin perform public.detectar_preventas_retrasadas(); perform public.resumen_diario_tienda(); end $$;');`.

- [ ] **Step 9: Escribir `scripts/respaldo/volcar-base.sh`**

```bash
#!/usr/bin/env bash
# Respaldo diario (Parte 3) · vuelca la base de DB_URL en CARPETA, en solo lectura.
#   DB_URL=… bash scripts/respaldo/volcar-base.sh CARPETA     (DB_URL nunca se imprime)
# Deja:
#   roles.sql             supabase db dump --role-only
#   schema.sql            supabase db dump (esquema; excluye auth, storage, cron, net…)
#   data.sql              supabase db dump --data-only --use-copy. pg_dump corre con --schema '*', que
#                         no vuelca las tablas de configuración de las extensiones: no trae cron.job ni
#                         vault.secrets (se excluyen también a mano, por si una CLI futura los trajera),
#                         ni bitácoras ni la cola de pg_net (una restauración nunca debe volver a mandar
#                         esas llamadas)
#   extras.sql            consulta-extras.sql: políticas y disparadores propios sobre auth y storage, las
#                         tareas de pg_cron (cron.schedule) y solo los NOMBRES de Vault (comentarios)
#   ultima-migracion.txt  la versión más alta del historial de migraciones (informativa: el
#                         historial no viaja en el respaldo)
# Solo imprime tamaños y cifras. Necesita Docker (supabase db dump) y psql. Salidas: 0 bien; 1 error.
set -euo pipefail
DIR=${1:-}
[ -n "$DIR" ] || { echo "uso: volcar-base.sh CARPETA" >&2; exit 1; }
[ -n "${DB_URL:-}" ] || { echo "volcar-base: falta DB_URL." >&2; exit 1; }
AQUI=$(cd "$(dirname "$0")" && pwd)
export PGAPPNAME=saskesita-respaldo-diario PGCONNECT_TIMEOUT=15
mkdir -p "$DIR"
LOG=$(mktemp)
trap 'rm -f "$LOG"' EXIT
tapar() { sed -E 's#postgres(ql)?://[^[:space:]"]*#<cadena oculta>#g'; }
falla() { echo "volcar-base: $1" >&2; tail -4 "$LOG" | tapar >&2; exit 1; }
peso() { wc -c <"$DIR/$1" | tr -d ' '; }
volcar() {   # volcar ARCHIVO [opciones de supabase db dump…]
  local f=$1; shift
  supabase db dump --remote="$DB_URL" ${1+"$@"} -f "$DIR/$f" >"$LOG" 2>&1 || falla "supabase db dump (${f}) falló:"
}
volcar roles.sql --role-only
volcar schema.sql
volcar data.sql --data-only --use-copy \
  -x storage.buckets_vectors -x storage.vector_indexes \
  -x cron.job -x cron.job_run_details -x net._http_response -x net.http_request_queue -x vault.secrets
{
  echo "-- extras.sql (volcar-base.sh): políticas y disparadores propios de auth y storage, tareas de pg_cron"
  echo "-- y solo los nombres de los secretos de Vault. Va después de los datos (restaurar-base.sh)."
  psql "$DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
    -c "set default_transaction_read_only = on" -c "set search_path = ''" -f "$AQUI/consulta-extras.sql"
} >"$DIR/extras.sql" 2>"$LOG" || falla "no pude leer las políticas, los disparadores, las tareas de pg_cron y los nombres de Vault:"
psql "$DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -f - \
  >"$DIR/ultima-migracion.txt" 2>"$LOG" <<'SQL' || falla "no pude leer la última migración:"
select coalesce((
  select (xpath('/row/m/text()', query_to_xml(
            'select max(version) as m from supabase_migrations.schema_migrations where version ~ ''^[0-9]{4}$''',
            false, true, '')))[1]::text
   where to_regclass('supabase_migrations.schema_migrations') is not null), '');
SQL
pol=$(grep -c '^create policy ' "$DIR/extras.sql" || true)
dis=$(grep -cE '^CREATE (CONSTRAINT )?TRIGGER ' "$DIR/extras.sql" || true)
cro=$(grep -c '^select cron\.schedule(' "$DIR/extras.sql" || true)
vau=$(grep -c '^-- vault: ' "$DIR/extras.sql" || true)
ult=$(tr -d '[:space:]' <"$DIR/ultima-migracion.txt")
echo "Volcado: roles $(peso roles.sql) bytes, esquema $(peso schema.sql) bytes, datos $(peso data.sql) bytes; extras: ${pol} políticas y ${dis} disparadores de auth y storage, ${cro} tareas de pg_cron y ${vau} nombres de Vault; última migración ${ult:-?}."
```

Después: `chmod +x ../scripts/respaldo/volcar-base.sh` y `bash -n ../scripts/respaldo/volcar-base.sh`.

- [ ] **Step 10: Correrlas y ver que pasan**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: PASS (4 pruebas). El volcado de la pila local tarda segundos (≈ 2.5 MB de datos el 2026-12-23); si en 10 minutos no termina, detente (no repitas en bucle), revisa `docker ps` con `timeout 30` y avísale al orquestador. Al terminar, el secreto de prueba ya no está: `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -X -A -t -c "select count(*) from vault.secrets where name like 'qa0%'"` → `0`, y las 5 tareas de `cron.job` de la pila local siguen iguales y activas.

- [ ] **Step 11: Commit**

```bash
git add ../scripts/respaldo/volcar-base.sh ../scripts/respaldo/consulta-extras.sql ../scripts/respaldo/inventario.mjs tests/unit/respaldo-inventario.test.ts tests/integracion/restaurar-respaldo.test.ts
git commit -m "feat(respaldo): volcado de solo lectura con extras (auth y storage, tareas de pg_cron y nombres de Vault)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Restaurar la base y compararla con el inventario (`scripts/respaldo/restaurar-base.sh`)

> **Enmienda R (2026-12-23).** `extras.sql` va **después de los datos** (trae las tareas de pg_cron como `cron.schedule`, que necesitan el `CREATE EXTENSION pg_cron` del esquema, y conviene que corran ya en `origin`); con `--pausar-cron` el cierre pausa **todas** las tareas dentro de la misma transacción, así ninguna llega a estar activa ni a llamar a nada; la comparación revisa que las tareas sean las mismas, por nombre, que dice el inventario (`inventario.mjs cron`, salida 4 si falta o sobra alguna); y la restauración de verdad (sin `--pausar-cron`) termina con el aviso de los secretos de Vault que hay que crear a mano (`inventario.mjs vault`). Todo esto se probó el 2026-12-23 con copias de prueba en la pila desechable: con `--pausar-cron`, `pg_cron: 5 tareas restauradas, las mismas del inventario; 0 activas.` y las 5 idénticas a las de la pila local; sin él, `5 activas` y el aviso de Vault; las dos salieron con 5 por las dos I4 de la semilla.

> **Enmienda R2 (2026-12-24).** La revisión de la Enmienda R encontró un hueco en la restauración de verdad (sin `--pausar-cron`): las tareas de pg_cron quedaban activas desde el commit y la comparación con el inventario corría segundos después. Si una tarea metía o quitaba filas en ese hueco (`liberar-reservas-saskesita` a la hora en punto, `recordatorios-saskesita` al minuto 15 y, en producción, `avisos-saskesita` cada 5 minutos, que sin los secretos de Vault mete una fila `FALTAN_SECRETOS_VAULT` en `public.procesos_incidencias`), la restauración salía con 4 aunque estuviera bien, `restaurar-respaldo.sh` decía «alto» y la usuaria se quedaba sin los archivos en plena emergencia. Decisión del orquestador: (1) el cierre de la transacción pausa **siempre** todas las tareas restauradas (antes, solo con `--pausar-cron`); (2) se compara con el inventario; (3) solo sin `--pausar-cron` y con la base cuadrando, vuelve a activar las que el respaldo traía activas con el SQL de `inventario.mjs activar` (las pausadas salen de los renglones `cron.alter_job(…, active := false)` de `extras.sql`, en `extras.cron_pausadas`; commit `7458426`, con su prueba); (4) si no cuadra, se quedan todas pausadas y la salida lo dice. «Cuadra» es salida 0 o 5: las invariantes no son parte del inventario (la salida 5 es «así estaban los datos de la tienda») y la Enmienda R ya restauraba las tareas activas con la salida 5. Si `activar` o su SQL fallan, las tareas también se quedan pausadas y la salida lo dice, sin cambiar la salida (no deja a la usuaria sin los archivos). Comprobado el 2026-12-24 en la pila desechable, con un volcado de la pila local y una copia de los extras con dos tareas de prueba (una activa que cada segundo mete una fila en `procesos_incidencias` y una pausada), con prototipos del script de antes y de este: con el de antes, la comparación corrió con «6 activas», y con un `psql` que tarda 1 s por llamada salió con 4 (`✗ public.procesos_incidencias: inventario 0, restaurada 2`); con este, igual de lento, salió con 5 (las dos I4 de la semilla) con `pg_cron: 7 tareas restauradas, las mismas del inventario; 0 activas.` y luego `pg_cron: volví a activar 6 tareas, las que el respaldo traía activas; 1 siguen pausadas, como venían.`, las 5 de la pila local idénticas (nombre, horario, comando, activa, base y usuario) y la de cada segundo corriendo ≈1 s después; con el inventario alterado salió con 4 y las 7 pausadas, sin ninguna fila; con `--pausar-cron`, 5 y las 7 pausadas; con un inventario sin `cron_pausadas`, 5, el aviso `pg_cron: no pude volver a activar…` y las 7 pausadas; y la revisión de `activar` se detiene (`RESTAURAR_CRON_ACTIVAS`, sin cambiar nada) si queda activa una tarea que el respaldo traía pausada. Las pruebas de abajo se ensayaron una vez contra ese prototipo, sin commit: 9 en verde en 51 s (la pila temporal se baja y se levanta en ≈10 s); con el script de antes, las 2 nuevas fallan («6 activas» donde debe decir «0 activas»). **Si sale con 1 después del commit** (ya imprimió `Base restaurada en una sola transacción…` y luego no pudo terminar de comparar: leer `version_esquema`, contar filas, leer los extras o pg_cron, correr las invariantes, o un `node inventario.mjs` que falla con `set -e`), la base ya quedó restaurada y **todas** las tareas se quedan pausadas: el paso 5 no corre. El script no agrega nada (solo su `restaurar-base: …` o el error de `inventario.mjs`); quien lo llama sin `--pausar-cron` (`restaurar_base`, Tarea 12) lo reconoce por el renglón `Base restaurada…` y lo dice. Comprobado el 2026-12-24 en la pila desechable, sin `--pausar-cron`, con unas invariantes rotas (`restaurar-base: no pude correr las invariantes.`) y con un inventario sin `version_esquema` (`inventario.mjs campo: el inventario no trae «version_esquema»`): las dos salieron con 1, con la base restaurada (en la primera, 39 tablas en `public`) y las 7 tareas en `cron.job`, todas pausadas.

> **Enmienda M (cierre, 2026-12-24).** Dos validaciones sueltas que encontró la revisión de la Tarea 8, ya en el código de abajo: (1) el segundo argumento solo puede ser `--pausar-cron` y no se aceptan más de dos (`--pausar_cron` o un tercero salían sin aviso por la restauración de verdad: volvía a activar las tareas de pg_cron e imprimía el aviso de Vault); ahora salen con 1 y `restaurar-base: uso: restaurar-base.sh CARPETA [--pausar-cron]` antes de tocar nada. (2) La consulta de si existe `cron.job` guarda su respuesta en `HAY_CRON` y revisa si `psql` falló, como el resto del paso 4: con `set -e`, una sustitución que falla dentro de `[ ]` no detiene el script, que seguía con `cron.txt` vacío y salía con 4 («✗ falta la tarea …» para todas) en lugar de 1 («no pude leer las tareas de pg_cron del destino.»), el contrato de «no pudo terminar de comparar». Lo prueba `saskesita/tests/unit/respaldo-restaurar-base.test.ts` con un `psql` falso (no toca ninguna base; corre siempre); antes del cambio, sus 3 casos nuevos fallaban (salida 0 con `--pausar_cron` y 4 con la consulta caída).

**Files:**
- Create: `scripts/respaldo/restaurar-base.sh`
- Modify: `saskesita/tests/integracion/restaurar-respaldo.test.ts` (import, dos constantes, dos ayudas y cinco pruebas)
- Create (Enmienda M): `saskesita/tests/unit/respaldo-restaurar-base.test.ts` (los argumentos y `psql` caído al leer pg_cron, con un `psql` falso)

**Interfaces:**
- Consumes: `inventario.mjs filtrar|columnas|conteos|comparar|cron|activar|vault|campo` (T1, T7, R2: `activar`), `consulta-extras.sql` (T7), `saskesita/supabase/snippets/invariantes_pedido_confiable.sql`, `psql`, `node`.
- Produces: `PGHOST=… PGPORT=… PGUSER=… PGPASSWORD=… PGDATABASE=… [PGSSLMODE=…] [INVARIANTES=…] bash scripts/respaldo/restaurar-base.sh CARPETA [--pausar-cron]`. Salidas: 0 todo cuadra; 1 error o destino con tablas en `public` (si ya imprimió `Base restaurada en una sola transacción…`, la base quedó restaurada y con todas las tareas de pg_cron pausadas: no pudo terminar de comparar); 3 faltan columnas de `auth`/`storage` (`RESTAURAR_COLUMNAS_FALTAN: …` en stderr, sin tocar nada); 4 `version_esquema`, filas, extras o tareas de pg_cron no cuadran; 5 las invariantes no salen vacías. Orden de la transacción: roles → esquema → datos (`replica`) → extras (`origin`) → cierre (siempre, desde la Enmienda R2: todas las tareas inactivas antes del commit). Imprime, en orden: `Datos: quité K bloques COPY vacíos (no traen filas).` (lo imprime `inventario.mjs filtrar`), `Columnas: el destino tiene todas las de auth y storage que el respaldo llena.`, `Base restaurada en una sola transacción (roles, esquema, datos y extras).`, `version_esquema V, igual al inventario.`, `Filas por tabla: …`, `Extras: P políticas y D disparadores de auth y storage, iguales al inventario.`, `pg_cron: N tareas restauradas, las mismas del inventario; 0 activas.` (siempre 0: se compara con todas pausadas; o la lista `✗ falta/sobra la tarea …`), `Invariantes I1–I9: vacías.` o `Invariantes: I4 2; …`, `Restauración de la base: todo cuadra con el inventario.` si sale 0 y, solo sin `--pausar-cron`: con salida 0 o 5, `pg_cron: volví a activar A tareas, las que el respaldo traía activas; P siguen pausadas, como venían.` (lo imprime el SQL de `inventario.mjs activar`; si el respaldo no trae tareas, `pg_cron: el respaldo no trae tareas; no hay nada que volver a activar.`); con salida 4, `pg_cron: las tareas se quedan pausadas porque la base no cuadra con el inventario (…). No las actives: mándale a Claude esta salida.`; si `activar` o su SQL fallan, `pg_cron: no pude volver a activar las tareas: siguen pausadas (…)` (la salida no cambia); y luego un renglón en blanco y el aviso `Vault: …` de `inventario.mjs vault` (nombres y de dónde sale cada valor; nunca valores).

- [ ] **Step 1: Escribir las pruebas que fallan**

En `saskesita/tests/integracion/restaurar-respaldo.test.ts`:

1. Cambiar el import de `node:fs` por:

```ts
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
```

2. Debajo de la constante `VAULT` (el secreto de Vault de prueba) agregar (Enmienda R2):

```ts
/** Tareas de pg_cron de prueba que baseConTareas agrega a una copia del respaldo (Enmienda R2). */
const CADA_SEGUNDO = `${MARCA}-cada-segundo`;
const PAUSADA = `${MARCA}-pausada`;
```

3. Dentro del `describe`, debajo de la función `pilaEnv()`, agregar (Enmienda R2):

```ts
  /** Baja la pila temporal y la vuelve a levantar vacía, para otra restauración (≈ 10 s). */
  function pilaVacia() {
    const b = correr("bash", [S("respaldo/pila-temporal.sh"), "bajar", pila]);
    expect(b.status, b.stderr + b.stdout).toBe(0);
    const l = correr("bash", [S("respaldo/pila-temporal.sh"), "levantar", pila]);
    expect(l.status, l.stderr + l.stdout).toBe(0);
  }

  /**
   * Copia de base() con dos tareas de pg_cron de prueba en extras.sql, escritas como las escribe
   * consulta-extras.sql (Enmienda R2): CADA_SEGUNDO, activa, mete una fila en public.procesos_incidencias
   * cada segundo (como avisos-saskesita sin los secretos de Vault), y PAUSADA. El inventario se rehace con
   * «inventario.mjs armar» (anota la pausada en extras.cron_pausadas); `cambiar` lo toca ya armado.
   */
  function baseConTareas(nombre: string, cambiar?: (m: { tablas: Record<string, number> }) => void): string {
    const dir = join(trabajo, nombre);
    cpSync(base(), dir, { recursive: true });
    const original = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
    writeFileSync(join(dir, "archivos.json"), JSON.stringify({ archivos: original.archivos }));
    appendFileSync(
      join(dir, "extras.sql"),
      [
        "",
        `select cron.schedule('${CADA_SEGUNDO}', '1 seconds', 'insert into public.procesos_incidencias (proceso, error, creado_en) values (''${CADA_SEGUNDO}'', ''CADA_SEGUNDO'', now())');`,
        `select cron.schedule('${PAUSADA}', '0 0 1 1 *', 'select 1');`,
        `select cron.alter_job(job_id := (select jobid from cron.job where jobname = '${PAUSADA}'), active := false);`,
        "",
      ].join("\n"),
    );
    const a = correr(process.execPath, [S("respaldo/inventario.mjs"), "armar", dir, NOMBRE]);
    expect(a.status, a.stderr).toBe(0);
    if (cambiar) {
      const m = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
      cambiar(m);
      writeFileSync(join(dir, "manifiesto.json"), JSON.stringify(m));
    }
    return dir;
  }
```

4. Agregar al final del `describe` (las dos últimas son de la Enmienda R2; van al final porque cada una baja y vuelve a levantar la pila temporal, y la Tarea 9 usa la base que deja la última, la restauración de verdad):

```ts
  it("restaura roles, esquema, extras y datos en la pila temporal y todo cuadra con el inventario", async () => {
    const invariantes = await consultar(DB_URL, readFileSync(join(SASKESITA, "supabase/snippets/invariantes_pedido_confiable.sql"), "utf8"));
    const porCodigo = new Map<string, number>();
    for (const f of invariantes) porCodigo.set(f.invariante, (porCodigo.get(f.invariante) ?? 0) + 1);
    const [fuente] = await consultar(DB_URL, "select public.version_esquema() as v, (select count(*)::int from cron.job) as jobs, (select count(*)::int from public.clientes) as clientas");

    const r = correr("bash", [S("respaldo/restaurar-base.sh"), base(), "--pausar-cron"], pilaEnv());
    // Con invariantes en la fuente (la semilla local trae dos I4), la restauración las trae iguales y sale con 5.
    expect(r.status, r.stdout + r.stderr).toBe(porCodigo.size ? 5 : 0);
    expect(r.stdout).toContain("Base restaurada en una sola transacción (roles, esquema, datos y extras).");
    expect(r.stdout).toContain(`version_esquema ${fuente.v}, igual al inventario.`);
    expect(r.stdout).toMatch(/^Filas por tabla: \d+ tablas y \d+ filas, iguales al inventario\.$/m);
    expect(r.stdout).toMatch(/^Extras: \d+ políticas y \d+ disparadores de auth y storage, iguales al inventario\.$/m);
    expect(r.stdout).toContain(`pg_cron: ${fuente.jobs} tareas restauradas, las mismas del inventario; 0 activas.`);
    // El aviso de Vault es solo para la restauración de verdad (sin --pausar-cron).
    expect(r.stdout).not.toContain("vault.create_secret");
    // Con --pausar-cron nada se vuelve a activar (Enmienda R2).
    expect(r.stdout).not.toContain("volví a activar");
    if (porCodigo.size) {
      const texto = [...porCodigo.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, n]) => `${k} ${n}`)
        .join("; ");
      expect(r.stdout).toContain(`Invariantes: ${texto}.`);
    } else {
      expect(r.stdout).toContain("Invariantes I1–I9: vacías.");
    }
    // trg_crear_cliente no corrió al cargar auth.users (replica): las mismas clientas que en la fuente.
    const [copia] = await consultar(DESTINO_URL, "select count(*)::int as clientas from public.clientes");
    expect(copia.clientas).toBe(fuente.clientas);
    const [ultimo] = await consultar(DB_URL, "select id::text as id, numero from public.pedidos order by creado_en desc, id desc limit 1");
    if (ultimo) {
      const [igual] = await consultar(DESTINO_URL, "select numero from public.pedidos where id = $1", [ultimo.id]);
      expect(igual.numero).toBe(ultimo.numero);
    }
    // Las políticas propias de storage.objects quedaron en el destino.
    const [pol] = await consultar(DESTINO_URL, "select count(*)::int as n from pg_policies where schemaname = 'storage' and policyname = 'comprobantes_select_propio'");
    expect(pol.n).toBe(1);
    // Las tareas de pg_cron volvieron idénticas (nombre, horario, comando, base y usuario), todas pausadas.
    const tareas = "select jobname, schedule, command, database, username from cron.job order by jobname";
    expect(await consultar(DESTINO_URL, tareas)).toEqual(await consultar(DB_URL, tareas));
    const [activas] = await consultar(DESTINO_URL, "select count(*)::int as n from cron.job where active");
    expect(activas.n).toBe(0);
    // De Vault no viaja ningún secreto (ni el de prueba).
    const [secretos] = await consultar(DESTINO_URL, "select count(*)::int as n from vault.secrets where name = $1", [VAULT.nombre]);
    expect(secretos.n).toBe(0);
  }, 900_000);

  it("se niega a restaurar encima de una base con datos", () => {
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), base()], pilaEnv());
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/la base destino no está vacía \(public tiene \d+ tablas\)/);
  }, 120_000);

  it("si el destino no tiene una columna de auth que el respaldo llena, se detiene antes de tocar nada (salida 3)", () => {
    const raro = join(trabajo, "base-rara");
    cpSync(base(), raro, { recursive: true });
    appendFileSync(
      join(raro, "data.sql"),
      '\nCOPY "auth"."users" ("id", "columna_que_no_existe") FROM stdin;\n00000000-0000-0000-0000-000000000001\tx\n\\.\n',
    );
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), raro], pilaEnv());
    expect(r.status).toBe(3);
    expect(r.stderr).toContain("RESTAURAR_COLUMNAS_FALTAN: auth.users(columna_que_no_existe)");
  }, 120_000);

  it("sin --pausar-cron, si la base no cuadra con el inventario, las tareas de pg_cron se quedan pausadas y lo dice (salida 4)", async () => {
    pilaVacia();
    const mala = baseConTareas("base-no-cuadra", (m) => {
      m.tablas["public.productos"] += 1;
    });
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), mala], pilaEnv());
    expect(r.status, r.stdout + r.stderr).toBe(4);
    expect(r.stdout).toMatch(/^ {2}✗ public\.productos: inventario \d+, restaurada \d+$/m);
    expect(r.stdout).toMatch(/^pg_cron: \d+ tareas restauradas, las mismas del inventario; 0 activas\.$/m);
    expect(r.stdout).toContain("pg_cron: las tareas se quedan pausadas porque la base no cuadra con el inventario");
    expect(r.stdout).not.toContain("volví a activar");
    // Ninguna se activó: tampoco la de cada segundo, que no metió ninguna fila.
    await new Promise((listo) => setTimeout(listo, 3000));
    const [c] = await consultar(
      DESTINO_URL,
      "select (select count(*)::int from cron.job where active) as activas, (select count(*)::int from public.procesos_incidencias where proceso = $1) as filas",
      [CADA_SEGUNDO],
    );
    expect(c).toEqual({ activas: 0, filas: 0 });
  }, 900_000);

  it("sin --pausar-cron (restauración de verdad): compara con todas las tareas pausadas y luego vuelve a activar solo las que venían activas", async () => {
    pilaVacia();
    const conTareas = baseConTareas("base-con-tareas");
    const [fuente] = await consultar(DB_URL, "select count(*)::int as jobs, (count(*) filter (where active))::int as activas from cron.job");
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), conTareas], pilaEnv());
    // Con invariantes en la fuente (la semilla local trae dos I4) sale con 5; nunca con 4: mientras se compara
    // ninguna tarea está activa, así la de cada segundo no mete filas en procesos_incidencias.
    expect([0, 5], r.stdout + r.stderr).toContain(r.status);
    const comparo = `pg_cron: ${fuente.jobs + 2} tareas restauradas, las mismas del inventario; 0 activas.`;
    const activo = `pg_cron: volví a activar ${fuente.activas + 1} tareas, las que el respaldo traía activas; ${fuente.jobs - fuente.activas + 1} siguen pausadas, como venían.`;
    expect(r.stdout).toContain(comparo);
    expect(r.stdout).toMatch(/^Filas por tabla: \d+ tablas y \d+ filas, iguales al inventario\.$/m);
    expect(r.stdout).toContain(activo);
    expect(r.stdout.indexOf(comparo)).toBeLessThan(r.stdout.indexOf(activo));
    expect(r.stdout.indexOf(activo)).toBeLessThan(r.stdout.indexOf("Vault: "));
    expect(r.stdout).toContain(`select vault.create_secret('<valor>', '${VAULT.nombre}');`);
    expect(r.stdout).not.toContain(VAULT.valor);
    // Las de la pila de trabajo vuelven idénticas, activas como estaban; las de prueba, como venían.
    const tareas = "select jobname, schedule, command, active from cron.job where jobname not in ($1, $2) order by jobname";
    expect(await consultar(DESTINO_URL, tareas, [CADA_SEGUNDO, PAUSADA])).toEqual(await consultar(DB_URL, tareas, [CADA_SEGUNDO, PAUSADA]));
    expect(
      await consultar(DESTINO_URL, "select jobname, active from cron.job where jobname in ($1, $2) order by jobname", [CADA_SEGUNDO, PAUSADA]),
    ).toEqual([
      { jobname: CADA_SEGUNDO, active: true },
      { jobname: PAUSADA, active: false },
    ]);
    // Ya activa, pg_cron la corre de verdad (tarda unos segundos en tomarla).
    let filas = 0;
    for (let i = 0; i < 30 && filas === 0; i++) {
      await new Promise((listo) => setTimeout(listo, 1000));
      [{ filas }] = await consultar(DESTINO_URL, "select count(*)::int as filas from public.procesos_incidencias where proceso = $1", [CADA_SEGUNDO]);
    }
    expect(filas).toBeGreaterThan(0);
  }, 900_000);
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: las 4 anteriores pasan; las 5 nuevas FAIL con status 127 (`…/scripts/respaldo/restaurar-base.sh: No such file or directory`); las dos de la Enmienda R2 bajan y levantan antes la pila temporal (≈10 s cada vez).

- [ ] **Step 3: Escribir `scripts/respaldo/restaurar-base.sh`**

```bash
#!/usr/bin/env bash
# Respaldo (Parte 3) · restaura un paquete de la base y lo compara con su inventario.
#   PGHOST=… PGPORT=… PGUSER=… PGPASSWORD=… PGDATABASE=… [PGSSLMODE=…] \
#     bash scripts/respaldo/restaurar-base.sh CARPETA [--pausar-cron]
# CARPETA: roles.sql, schema.sql, extras.sql, data.sql y manifiesto.json ya descifrados.
# La base destino debe estar VACÍA (un proyecto nuevo de Supabase o la pila temporal): nunca se
# restaura encima de datos.
#
# Orden y por qué:
#   1. Columnas: las tablas de auth y storage las crea la plataforma, no el respaldo. Si el destino
#      es de una versión sin alguna columna que los datos llenan, se detiene antes de tocar nada.
#      Los COPY sin filas se quitan antes (no traen nada y pueden ser de tablas que el destino no tiene).
#   2. Vacío: public no debe tener tablas.
#   3. UNA transacción (--single-transaction, ON_ERROR_STOP): roles → esquema (crea pg_cron y Vault)
#      → datos con session_replication_role = replica (sin disparadores ni llaves foráneas: el volcado
#      no viene en orden de dependencias y trg_crear_cliente no debe duplicar clientas) → extras, ya en
#      origin: políticas y disparadores de auth y storage (llaman a funciones del esquema), las tareas
#      de pg_cron (cron.schedule; el volcado de datos no trae cron.job) y los nombres de Vault (solo
#      comentarios) → cierre: pausa TODAS las tareas antes del commit, también en la restauración de
#      verdad, así ninguna corre, llama a nada ni cambia filas mientras se compara. Los datos traen las
#      filas de storage.buckets y storage.objects; los archivos se suben después con
#      «respaldar-archivos.mjs restaurar» (upsert).
#   4. Compara: version_esquema, filas por tabla, extras, las tareas de pg_cron (por nombre) e invariantes.
#   5. Sin --pausar-cron (restauración de verdad), ya comparada: si la base cuadra con el inventario
#      (salida 0 o 5), vuelve a activar las tareas que el respaldo traía activas («inventario.mjs
#      activar»; las que venían pausadas siguen así); si no cuadra (4), se quedan TODAS pausadas y lo
#      dice. Al final dice qué secretos de Vault crear a mano (solo nombres y de dónde sale cada valor:
#      el respaldo nunca trae valores). Con --pausar-cron («revisar» y la prueba semanal) se quedan
#      todas pausadas.
# Solo imprime cifras: un error en los datos sale solo con su SQLSTATE (nunca el renglón).
# Salidas: 0 bien; 1 error o destino con datos; 3 faltan columnas; 4 no cuadra con el inventario;
# 5 las invariantes I1–I9 no salen vacías.
set -euo pipefail
falla() { echo "restaurar-base: $1" >&2; exit "${2:-1}"; }
# Un segundo argumento distinto de --pausar-cron (o uno de más) se rechaza: si no, restauraría de verdad.
USO="uso: restaurar-base.sh CARPETA [--pausar-cron]"
DIR=${1:-}; PAUSAR=false
[ $# -le 2 ] || falla "$USO"
case "${2:-}" in
  "") ;;
  --pausar-cron) PAUSAR=true ;;
  *) falla "$USO" ;;
esac
[ -n "$DIR" ] || falla "$USO"
AQUI=$(cd "$(dirname "$0")" && pwd)
INVENTARIO="$AQUI/inventario.mjs"
INVARIANTES=${INVARIANTES:-$AQUI/../../saskesita/supabase/snippets/invariantes_pedido_confiable.sql}
export PGAPPNAME=saskesita-restaurar PGCONNECT_TIMEOUT=15
for f in roles.sql schema.sql extras.sql data.sql manifiesto.json; do
  [ -f "$DIR/$f" ] || falla "falta $f en la carpeta."
done
[ -f "$INVARIANTES" ] || falla "no encuentro las invariantes (invariantes_pedido_confiable.sql)."
[ -n "${PGHOST:-}" ] && [ -n "${PGPORT:-}" ] || falla "faltan PGHOST y PGPORT de la base destino."
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
q() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

# 1. Columnas de auth y storage (sin tocar nada)
node "$INVENTARIO" filtrar "$DIR/data.sql" "$T/data.sql"
node "$INVENTARIO" columnas "$T/data.sql" >"$T/columnas.sql"
if ! q -f "$T/columnas.sql" >/dev/null 2>"$T/err"; then
  if grep -q RESTAURAR_COLUMNAS_FALTAN "$T/err"; then
    grep -o 'RESTAURAR_COLUMNAS_FALTAN: .*' "$T/err" | head -1 >&2
    falla "el destino no tiene columnas de auth o storage que el respaldo llena: su versión de Supabase es más vieja que la del respaldo. No se restauró nada." 3
  fi
  head -3 "$T/err" >&2
  falla "no me pude conectar a la base destino (o no pude revisar sus columnas)."
fi
echo "Columnas: el destino tiene todas las de auth y storage que el respaldo llena."

# 2. Destino vacío
n=$(q -c "select count(*) from pg_catalog.pg_tables where schemaname = 'public'" 2>"$T/err") \
  || { head -3 "$T/err" >&2; falla "no me pude conectar a la base destino."; }
[ "$n" = 0 ] || falla "la base destino no está vacía (public tiene ${n} tablas). Restaura solo en un proyecto nuevo."

# 3. Una sola transacción
sed -E '/cli_login_postgres/ s/^/-- (restaurar-base) /' "$DIR/roles.sql" >"$T/roles.sql"
sed -E 's/^(ALTER .* OWNER TO "supabase_admin";)$/-- (restaurar-base) \1/' "$DIR/schema.sql" >"$T/schema.sql"
cat >"$T/cierre.sql" <<'SQL'
-- Todas las tareas de pg_cron quedan inactivas antes del commit: ninguna corre ni cambia filas mientras
-- se compara con el inventario. Sin --pausar-cron, el paso 5 vuelve a activar las que venían activas.
do $cierre$
begin
  if to_regclass('cron.job') is not null then
    perform cron.alter_job(j.jobid, active := false) from cron.job j;
  end if;
end $cierre$;
SQL
if ! psql -X -q -v ON_ERROR_STOP=1 --single-transaction -P pager=off \
    -f "$T/roles.sql" -f "$T/schema.sql" \
    -c '\set VERBOSITY sqlstate' -c '\set SHOW_CONTEXT never' \
    -c 'set session_replication_role = replica' -f "$T/data.sql" \
    -c '\set VERBOSITY default' -c 'set session_replication_role = origin' \
    -f "$DIR/extras.sql" -f "$T/cierre.sql" >"$T/salida" 2>"$T/err"; then
  grep -E 'ERROR|FATAL' "$T/err" | head -3 >&2 || true
  falla "psql falló al restaurar; como era una sola transacción, el destino quedó como estaba."
fi
echo "Base restaurada en una sola transacción (roles, esquema, datos y extras)."

# 4. Comparar con el inventario
cod=0
ESP=$(node "$INVENTARIO" campo "$DIR/manifiesto.json" version_esquema)
V=$(q -c "select public.version_esquema()" 2>"$T/err") || { head -3 "$T/err" >&2; falla "no pude leer version_esquema() en el destino."; }
if [ "$V" = "$ESP" ]; then
  echo "version_esquema ${V}, igual al inventario."
else
  echo "  ✗ version_esquema: inventario ${ESP}, restaurada ${V}"; cod=4
fi
node "$INVENTARIO" conteos "$DIR/manifiesto.json" >"$T/conteos.sql"
q -F '|' -f "$T/conteos.sql" >"$T/conteos.txt" 2>"$T/err" || { head -3 "$T/err" >&2; falla "no pude contar las filas del destino."; }
rc=0
node "$INVENTARIO" comparar "$DIR/manifiesto.json" "$T/conteos.txt" || rc=$?
case "$rc" in 0) ;; 4) cod=4 ;; *) falla "no pude comparar las filas con el inventario." ;; esac
ESP_P=$(node "$INVENTARIO" campo "$DIR/manifiesto.json" extras.politicas)
ESP_D=$(node "$INVENTARIO" campo "$DIR/manifiesto.json" extras.disparadores)
q -c "set search_path = ''" -f "$AQUI/consulta-extras.sql" >"$T/extras-destino.sql" 2>"$T/err" \
  || { head -3 "$T/err" >&2; falla "no pude leer las políticas y los disparadores del destino."; }
P=$(grep -c '^create policy ' "$T/extras-destino.sql" || true)
D=$(grep -cE '^CREATE (CONSTRAINT )?TRIGGER ' "$T/extras-destino.sql" || true)
if [ "$P" = "$ESP_P" ] && [ "$D" = "$ESP_D" ]; then
  echo "Extras: ${P} políticas y ${D} disparadores de auth y storage, iguales al inventario."
else
  echo "  ✗ extras: inventario ${ESP_P} políticas y ${ESP_D} disparadores; restaurada ${P} y ${D}"; cod=4
fi
HAY_CRON=$(q -c "select to_regclass('cron.job') is not null" 2>"$T/err") \
  || { head -3 "$T/err" >&2; falla "no pude leer las tareas de pg_cron del destino."; }
if [ "$HAY_CRON" = t ]; then
  q -F '|' -c "select coalesce(jobname, ''), active from cron.job order by 1" >"$T/cron.txt" 2>"$T/err" \
    || { head -3 "$T/err" >&2; falla "no pude leer las tareas de pg_cron del destino."; }
else
  : >"$T/cron.txt"
fi
rc=0
node "$INVENTARIO" cron "$DIR/manifiesto.json" "$T/cron.txt" || rc=$?
case "$rc" in 0) ;; 4) cod=4 ;; *) falla "no pude comparar las tareas de pg_cron con el inventario." ;; esac
q -F '|' -f "$INVARIANTES" >"$T/inv.txt" 2>"$T/err" || { head -3 "$T/err" >&2; falla "no pude correr las invariantes."; }
if [ -s "$T/inv.txt" ]; then
  echo "Invariantes: $(cut -d'|' -f1 "$T/inv.txt" | sort | uniq -c | awk '{printf "%s%s %s", (NR > 1 ? "; " : ""), $2, $1}')."
  if [ "$cod" = 0 ]; then cod=5; fi
else
  echo "Invariantes I1–I9: vacías."
fi
if [ "$cod" = 0 ]; then echo "Restauración de la base: todo cuadra con el inventario."; fi

# 5. Restauración de verdad: con la base ya comparada (con las tareas pausadas), vuelven a correr las que
#    el respaldo traía activas; si no cuadra, se quedan pausadas. Los secretos de Vault se crean a mano.
if [ "$PAUSAR" = false ]; then
  if [ "$cod" = 4 ]; then
    echo "pg_cron: las tareas se quedan pausadas porque la base no cuadra con el inventario (así no corren sobre esos datos). No las actives: mándale a Claude esta salida."
  elif node "$INVENTARIO" activar "$DIR/manifiesto.json" >"$T/activar.sql" 2>"$T/err" \
      && q --single-transaction -f "$T/activar.sql" >"$T/activar.txt" 2>>"$T/err"; then
    cat "$T/activar.txt"
  else
    grep -E 'ERROR|inventario\.mjs' "$T/err" | head -3 >&2 || true
    echo "pg_cron: no pude volver a activar las tareas: siguen pausadas (la base sí cuadra con el inventario). No las actives a mano: mándale a Claude esta salida."
  fi
  echo
  node "$INVENTARIO" vault "$DIR/manifiesto.json" \
    || echo "Vault: no pude leer los nombres del inventario; mira docs/runbooks/respaldo.md («Después de restaurar»)."
fi
exit "$cod"
```

Después: `chmod +x ../scripts/respaldo/restaurar-base.sh`, `bash -n ../scripts/respaldo/restaurar-base.sh` y `/bin/bash -n ../scripts/respaldo/restaurar-base.sh` (la Mac de la usuaria lo corre con bash 3.2 desde `restaurar-respaldo.sh`).

- [ ] **Step 4: Correrlas y ver que pasan**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: PASS (9 pruebas; ≈1 min el 2026-12-24). Si la transacción falla, mira la primera línea `ERROR` que imprime (en el esquema y en los extras sale el mensaje completo; en los datos solo el SQLSTATE): `42501` en `schema.sql` → otro `ALTER … OWNER` que falta comentar; `42P07` → el destino no estaba vacío; `23505` en los datos → una tabla de auth o storage que la plataforma llena al arrancar (anótala en «Notas para quien ejecuta» y avísale al orquestador antes de excluirla); `job_name can not be NULL` o `schema "cron" does not exist` en los extras → el esquema no creó pg_cron o una tarea salió sin nombre (revisa `consulta-extras.sql`; no la quites de los extras sin avisar); `RESTAURAR_CRON_ACTIVAS` después de comparar → las tareas activas no son las que el inventario dice (revisa `extras.cron_pausadas` en `manifiesto.json` contra los `cron.alter_job(…, active := false)` de `extras.sql`; no quites la revisión sin avisar). Si la de cada segundo no corre en 30 s después de `volví a activar`, mira `cron.job_run_details` en la pila temporal (54342) antes de tocar el script. Al terminar, en la pila de trabajo `cron.job` sigue con sus 5 tareas activas (las pruebas solo la leen); las tareas `qa0…-cada-segundo` y `qa0…-pausada` solo existieron en las copias del respaldo y en la pila temporal, que se baja al final.

- [ ] **Step 5: Commit**

```bash
git add ../scripts/respaldo/restaurar-base.sh tests/integracion/restaurar-respaldo.test.ts
git commit -m "feat(respaldo): restaurar la base en una transacción, con las tareas de pg_cron pausadas hasta compararla con el inventario

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Restaurar los archivos (`respaldar-archivos.mjs restaurar`)

> **Enmienda M (cierre, 2026-12-24).** La revisión de esta tarea encontró que cualquier error de `getBucket(dep)` en el destino salía como «el depósito «X» no existe en el destino: restaura primero la base», también con una clave `service_role` mal pegada o una falla de red: en la restauración de verdad (`restaurar_archivos`, Tarea 12), la base se acaba de restaurar y el mensaje mandaba a la usuaria a hacerlo otra vez. Ahora, como `asegurarDeposito`, solo `/not found/i` da ese mensaje; lo demás sale como `no pude revisar el depósito «X» del destino (<mensaje de Storage>)` (pasa por `tapar()`). Comprobado en la pila local: un depósito que no existe da `Bucket not found`; una clave cualquiera, `Invalid Compact JWS`; una firma cambiada, `signature verification failed`; un puerto cerrado, `fetch failed`. Las pruebas suman tres cosas que no estaban fijadas: el tipo de cada archivo restaurado (`metadata->>'mimetype'`; sin `contentType`, supabase-js lo subiría como `text/plain`), la clave mala del destino y la rama «no coincide con su sha256 al descifrarlo» (un `archivos/<sha>.gpg` de otro contenido: sale con 1 sin subir nada). Con el script de antes y dos mutaciones (sin revisar el sha256 y con `image/jpeg` en lugar de `image/png`), las tres fallaron; con el de abajo, 14 en verde en 58 s.

**Files:**
- Modify: `scripts/respaldar-archivos.mjs` (función `restaurar` antes de `// ── Órdenes disponibles ──` y su entrada en `ORDENES`)
- Modify: `saskesita/tests/integracion/restaurar-respaldo.test.ts` (import y tres pruebas)

**Interfaces:**
- Consumes: `cliente`, `leerManifiesto`, `bajar`, `descifrar`, `sha256`, `exigir`, `Falla`, `DEPOSITO` (T3); la base ya restaurada en el destino (T8: trae `storage.buckets` y las filas de `storage.objects`; desde la Enmienda R2 es la de su última prueba, la restauración de verdad, con las mismas filas de `storage` que `base()`). Ojo: en esa base las tareas de pg_cron están activas (la de prueba `…-cada-segundo` corre cada segundo y escribe en `public.procesos_incidencias` hasta que se baja la pila); las pruebas de esta tarea solo miran `storage` y ninguna tarea toca `storage.objects`, pero una prueba que compare filas de `public` debe correr antes de las dos de la Enmienda R2 o pausar las tareas primero.
- Produces: `restaurar MANIFIESTO` — entorno `RESPALDO_*`, `RESTAURAR_URL`, `RESTAURAR_KEY`, `BACKUP_PASS`. Falla si `RESTAURAR_URL` es igual a `RESPALDO_URL` (`el destino de la restauración es el proyecto de respaldos: ahí no se restaura`) o si falta un depósito en el destino (`el depósito «X» no existe en el destino: restaura primero la base (trae storage.buckets)`; solo si Storage dice «not found»: desde la Enmienda M, otra falla de `getBucket` —una clave mal pegada, un 401/403 o la red— dice `no pude revisar el depósito «X» del destino (…)`). Por cada contenido: baja `archivos/<sha>.gpg`, lo descifra, revisa su sha256 y lo sube a cada `depósito/ruta` que lo usa con `upsert: true` y su `tipo`; luego lee de vuelta cada uno y revisa su sha256. Imprime `Archivos: N del inventario (D contenidos distintos, B bytes) restaurados; L leídos de vuelta con su sha256.`

- [ ] **Step 1: Escribir las pruebas que fallan**

En `saskesita/tests/integracion/restaurar-respaldo.test.ts`:

1. Debajo de `import { fileURLToPath } from "node:url";` agregar:

```ts
import { createClient } from "@supabase/supabase-js";
```

2. Agregar al final del `describe`:

```ts
  it("la base restaurada trae las filas de storage.objects, pero todavía no el contenido", async () => {
    const env = pilaEnv();
    const [fila] = await consultar(DESTINO_URL, "select count(*)::int as n from storage.objects where bucket_id = 'comprobantes' and name = $1", [ARCHIVOS[0].ruta]);
    expect(fila.n).toBe(1);
    const objetivo = createClient(env.RESTAURAR_URL, env.RESTAURAR_KEY, { auth: { persistSession: false } });
    const { error } = await objetivo.storage.from("comprobantes").download(ARCHIVOS[0].ruta);
    expect(error).not.toBeNull();
  }, 60_000);

  it("restaurar sube cada archivo con upsert sobre su fila y lo lee de vuelta con su sha256", async () => {
    const env = pilaEnv();
    const r = correr(
      process.execPath,
      [js(), "restaurar", join(base(), "manifiesto.json")],
      { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: env.RESTAURAR_KEY },
      300_000,
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(
      `Archivos: 2 del inventario (2 contenidos distintos, ${PNG.length + PDF.length} bytes) restaurados; 2 leídos de vuelta con su sha256.`,
    );
    const objetivo = createClient(env.RESTAURAR_URL, env.RESTAURAR_KEY, { auth: { persistSession: false } });
    for (const f of ARCHIVOS) {
      const { data, error } = await objetivo.storage.from(f.dep).download(f.ruta);
      expect(error).toBeNull();
      expect(Buffer.from(await (data as Blob).arrayBuffer())).toEqual(f.buf);
    }
    // Cada archivo vuelve con su tipo (contentType: x.tipo); sin él, supabase-js lo subiría como text/plain.
    const tipos = await consultar(
      DESTINO_URL,
      "select bucket_id || '/' || name as clave, metadata->>'mimetype' as tipo from storage.objects where name = any($1) order by 1",
      [ARCHIVOS.map((f) => f.ruta)],
    );
    expect(tipos).toEqual(ARCHIVOS.map((f) => ({ clave: `${f.dep}/${f.ruta}`, tipo: f.tipo })).sort((a, b) => (a.clave < b.clave ? -1 : 1)));
    expect(r.stdout + r.stderr).not.toContain("/restaurar/");
  }, 300_000);

  it("restaurar se detiene si el destino no tiene el depósito o si el destino es el proyecto de respaldos", () => {
    const env = pilaEnv();
    const man = join(trabajo, "manifiesto-sin-deposito.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: { "no-existe/x.png": { sha256: "f".repeat(64), bytes: 1, tipo: "image/png", huella: "" } } }));
    const sinDep = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: env.RESTAURAR_KEY });
    expect(sinDep.status).toBe(1);
    expect(sinDep.stderr).toContain("el depósito «no-existe» no existe en el destino: restaura primero la base");
    const alRespaldo = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: entorno.url, RESTAURAR_KEY: entorno.serviceKey });
    expect(alRespaldo.status).toBe(1);
    expect(alRespaldo.stderr).toContain("el destino de la restauración es el proyecto de respaldos: ahí no se restaura");
  }, 120_000);

  it("restaurar no culpa a la base si la clave del destino no sirve: dice que no pudo revisar el depósito", () => {
    const env = pilaEnv();
    const mala = env.RESTAURAR_KEY.slice(0, -4) + (env.RESTAURAR_KEY.endsWith("AAAA") ? "BBBB" : "AAAA");
    const man = join(trabajo, "manifiesto-clave-mala.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: { "comprobantes/x.png": { sha256: "f".repeat(64), bytes: 1, tipo: "image/png", huella: "" } } }));
    const r = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: mala });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no pude revisar el depósito «comprobantes» del destino (");
    expect(r.stderr).not.toContain("restaura primero la base");
    expect(r.stderr).not.toContain(mala);
  }, 120_000);

  it("restaurar se detiene si un archivo del respaldo no coincide con su sha256 al descifrarlo, sin subir nada", async () => {
    const env = pilaEnv();
    const sha = "e".repeat(64);
    const ruta = `${MARCA}/restaurar/sha-que-no-cuadra.png`;
    const claro = join(trabajo, "sha-que-no-cuadra.bin");
    const cifrado = `${claro}.gpg`;
    writeFileSync(claro, Buffer.concat([PNG, Buffer.from("otro contenido")]));
    const g = correr(
      "bash",
      ["-c", 'printf "%s" "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o "$2" "$1"', "_", claro, cifrado],
      { FRASE },
    );
    expect(g.status, g.stderr).toBe(0);
    const { error: subir } = await admin().storage.from(DEP).upload(`archivos/${sha}.gpg`, readFileSync(cifrado), { contentType: "application/octet-stream", upsert: true });
    expect(subir, subir?.message).toBeNull();
    const man = join(trabajo, "manifiesto-sha-malo.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: { [`comprobantes/${ruta}`]: { sha256: sha, bytes: 24, tipo: "image/png", huella: "" } } }));
    const r = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: env.RESTAURAR_KEY });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("un archivo del respaldo no coincide con su sha256 al descifrarlo");
    const [fila] = await consultar(DESTINO_URL, "select count(*)::int as n from storage.objects where name = $1", [ruta]);
    expect(fila.n).toBe(0);
  }, 120_000);
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: las 9 anteriores y «la base restaurada trae las filas de storage.objects» pasan; las otras 2 FAIL con `respaldar-archivos.mjs restaurar: uso: respaldar-archivos.mjs archivos|comprobar|subir-base|bajar-base|pulso|limpiar …`.

- [ ] **Step 3: Implementar**

En `scripts/respaldar-archivos.mjs`, antes de `// ── Órdenes disponibles ──`:

```js
async function restaurar(manifiesto) {
  if (!manifiesto) throw new Falla("uso: respaldar-archivos.mjs restaurar MANIFIESTO");
  const m = leerManifiesto(manifiesto);
  exigir("BACKUP_PASS", "RESTAURAR_URL", "RESTAURAR_KEY");
  if (process.env.RESTAURAR_URL === process.env.RESPALDO_URL) {
    throw new Falla("el destino de la restauración es el proyecto de respaldos: ahí no se restaura");
  }
  const respaldo = await cliente("RESPALDO_URL", "RESPALDO_KEY");
  // El destino de una restauración (un proyecto nuevo o la pila temporal), nunca el respaldo.
  const objetivo = await cliente("RESTAURAR_URL", "RESTAURAR_KEY");
  const porSha = new Map();
  for (const [clave, a] of Object.entries(m.archivos)) {
    const i = clave.indexOf("/");
    if (i < 1) throw new Falla("el inventario trae un archivo sin depósito");
    if (!porSha.has(a.sha256)) porSha.set(a.sha256, []);
    porSha.get(a.sha256).push({ deposito: clave.slice(0, i), ruta: clave.slice(i + 1), tipo: a.tipo || "application/octet-stream" });
  }
  for (const dep of new Set([...porSha.values()].flat().map((x) => x.deposito))) {
    const { error } = await objetivo.storage.getBucket(dep);
    if (error) {
      // Solo «no existe» manda a restaurar la base; una clave mal pegada o una falla de red se dicen tal cual.
      if (!/not found/i.test(error.message)) throw new Falla(`no pude revisar el depósito «${dep}» del destino (${error.message})`);
      throw new Falla(`el depósito «${dep}» no existe en el destino: restaura primero la base (trae storage.buckets)`);
    }
  }
  let restaurados = 0;
  let bytes = 0;
  let leidos = 0;
  for (const [sha, items] of porSha) {
    const buf = await descifrar(await bajar(respaldo, DEPOSITO, `archivos/${sha}.gpg`));
    if (sha256(buf) !== sha) throw new Falla("un archivo del respaldo no coincide con su sha256 al descifrarlo");
    for (const x of items) {
      // upsert: la fila de storage.objects ya llegó con la base; sin upsert la subida dice «ya existe».
      const { error } = await objetivo.storage.from(x.deposito).upload(x.ruta, buf, { contentType: x.tipo, upsert: true });
      if (error) throw new Falla(`no pude subir un archivo a «${x.deposito}» del destino (${error.message})`);
      restaurados++;
      bytes += buf.length;
    }
  }
  for (const [sha, items] of porSha) {
    for (const x of items) {
      if (sha256(await bajar(objetivo, x.deposito, x.ruta)) !== sha) {
        throw new Falla(`un archivo de «${x.deposito}» no se lee igual en el destino`);
      }
      leidos++;
    }
  }
  console.log(
    `Archivos: ${restaurados} del inventario (${porSha.size} contenidos distintos, ${bytes} bytes) restaurados; ${leidos} leídos de vuelta con su sha256.`,
  );
}

```

Y en `ORDENES`, después de `  limpiar,`:

```js
  restaurar,
```

- [ ] **Step 4: Correrlas y ver que pasan**

Run: `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts`
Expected: PASS (12 pruebas). Si la subida con `upsert` sobre la fila restaurada falla en Storage, NO cambies a borrar filas de `storage.objects` por tu cuenta: anota el error en «Notas para quien ejecuta» y avísale al orquestador (la guía de Supabase usa justo `upsert: true`).

- [ ] **Step 5: Commit**

```bash
git add ../scripts/respaldar-archivos.mjs tests/integracion/restaurar-respaldo.test.ts
git commit -m "feat(respaldo): restaurar los archivos sobre la base restaurada y leerlos de vuelta

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Workflow diario (`respaldo-diario.yml`), adiós a `backup-db.yml` y su prueba reescrita

> **Enmienda M (cierre, 2026-12-24).** (1) «Revisar los secretos…» saca el puerto de `SUPABASE_DB_URL` y se detiene si es 6543 («Transaction pooler»): `volcar-base.sh` necesita que `set search_path = ''` y `set default_transaction_read_only = on` sigan en la misma sesión entre los `-c` de `psql`, y ese pooler puede mandar cada uno a otra conexión (`extras.sql` saldría con nombres sin esquema). `restaurar-respaldo.sh` ya lo rechazaba. El workflow de abajo ya lo trae. (2) La prueba de esta tarea (abajo, como se escribió) no fijaba lo que pasa cuando faltan archivos: quitando todo el paso «¿Faltaron archivos?» o haciendo que «Archivos…» ignore cualquier salida, seguía en verde. Desde la Enmienda M, `saskesita/tests/unit/respaldo-workflow.test.ts` trae una ayuda `paso(yml, nombre)` que saca el `if:` y el `run:` de un paso, y `correrPaso` lo corre con `bash --noprofile --norc -eo pipefail` (como GitHub) y un ambiente limpio. Con eso, tres pruebas nuevas en el `describe` del diario: la salida 2 de «archivos» anota `ARCHIVOS_INCOMPLETOS=1` y sigue, la 0 no anota nada y la 1 detiene el paso, y «¿Faltaron archivos?» (`if: env.ARCHIVOS_INCOMPLETOS == '1'`, después de «Limpiar…») sale en rojo; «Borrar la carpeta de trabajo» es el último paso, con `if: always()`, y borra la carpeta que anota «Revisar los secretos…»; y el puerto 6543 (con `/postgres`, con `?sslmode=require` o solo) sale con 1 sin escribir en `$GITHUB_ENV` ni mostrar la contraseña, mientras que 5432 o sin puerto siguen. «comprueba lo subido…» revisa además la lista exacta del tar. Cada una se vio fallar con su mutación del workflow (y la del 6543, antes del cambio). El archivo de pruebas es la fuente: el bloque de abajo es el de la Tarea 10 como se escribió.

**Files:**
- Create: `.github/workflows/respaldo-diario.yml`
- Delete: `.github/workflows/backup-db.yml`
- Modify (reescribir completo): `saskesita/tests/unit/respaldo-workflow.test.ts` (Enmienda M: más las ayudas `paso`, `correrPaso` y `enCarpeta` y tres pruebas que corren el bash de los pasos)

**Interfaces:**
- Consumes: `scripts/respaldo/volcar-base.sh` (T7), `scripts/respaldo/armar-paquete.sh` (T2), `scripts/respaldar-archivos.mjs pulso|archivos|subir-base|bajar-base|comprobar|limpiar` (T3–T5). Secretos: `SUPABASE_DB_URL`, `BACKUP_PASS`, `PROD_SUPABASE_URL`, `PROD_SUPABASE_SERVICE_ROLE_KEY`, `RESPALDO_SUPABASE_URL`, `RESPALDO_SUPABASE_SERVICE_ROLE_KEY`.
- Produces: el workflow «Respaldo diario» (cron `0 8 * * *` + `workflow_dispatch`, `contents: read`, concurrencia `respaldo-diario` sin cancelar) que deja, por corrida, `base/AAAA-MM-DD-HHMM.tar.gz.gpg`, `indices/AAAA-MM-DD-HHMM.json.gpg` y los `archivos/<sha256>.gpg` nuevos en el depósito `respaldos`. Variables entre pasos (`$GITHUB_ENV`): `TRABAJO`, `NOMBRE`, `ARCHIVOS_INCOMPLETOS`.

- [ ] **Step 1: Reescribir la prueba (falla)**

Reemplazar todo `saskesita/tests/unit/respaldo-workflow.test.ts` por:

```ts
/**
 * Parte 3 · El respaldo diario guarda base y archivos CIFRADOS en un segundo proyecto de Supabase
 * («saskesita-respaldos») y no guarda ningún dato en GitHub: el repositorio es público y cualquiera
 * con cuenta puede bajar los artefactos de Actions. Reemplaza a backup-db.yml (solo esquema).
 * Diseño: docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md (Parte 3).
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const raiz = (r: string) => fileURLToPath(new URL(`../../../${r}`, import.meta.url));
const leer = (r: string) => readFileSync(raiz(r), "utf8");
/** Solo las líneas que se ejecutan (sin comentarios de YAML ni de bash). */
const activo = (t: string) =>
  t
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");

const DIARIO = activo(leer(".github/workflows/respaldo-diario.yml"));
const SCRIPT = leer("scripts/respaldar-archivos.mjs");
const VOLCAR = leer("scripts/respaldo/volcar-base.sh");
const LOCK = JSON.parse(leer("saskesita/package-lock.json"));

describe("Unit · respaldo diario (respaldo-diario.yml)", () => {
  it("reemplaza a backup-db.yml: corre a diario y a mano, solo lee el código y una corrida a la vez", () => {
    expect(existsSync(raiz(".github/workflows/backup-db.yml"))).toBe(false);
    expect(DIARIO).toMatch(/schedule:\s*\n\s*- cron: "0 8 \* \* \*"/);
    expect(DIARIO).toContain("workflow_dispatch:");
    expect(DIARIO).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(DIARIO).toMatch(/concurrency:\s*\n\s*group: respaldo-diario\s*\n\s*cancel-in-progress: false/);
  });

  it("no guarda nada en GitHub: ni artefactos, ni caché, ni trazas del shell", () => {
    expect(DIARIO).not.toContain("upload-artifact");
    expect(DIARIO).not.toContain("actions/cache");
    expect(DIARIO).not.toMatch(/cache:\s*npm/);
    expect(DIARIO).not.toMatch(/set -x|set -o xtrace/);
  });

  it("vuelca roles, esquema y datos con la CLI fija 3.5.0, sin bitácoras ni la cola de pg_net", () => {
    expect(DIARIO).toMatch(/uses: supabase\/setup-cli@v3\s*\n\s*with:\s*\n\s*version: 3\.5\.0/);
    expect(activo(leer(".github/workflows/pruebas-bd.yml"))).toMatch(/version: 3\.5\.0/);
    expect(DIARIO).toContain('bash scripts/respaldo/volcar-base.sh "$TRABAJO/base"');
    expect(VOLCAR).toContain('--remote="$DB_URL"');
    expect(VOLCAR).toContain("--role-only");
    expect(VOLCAR).toContain("--data-only --use-copy");
    for (const t of ["storage.buckets_vectors", "storage.vector_indexes", "cron.job_run_details", "net._http_response", "net.http_request_queue", "vault.secrets"]) {
      expect(VOLCAR).toContain(`-x ${t}`);
    }
    // Las tareas de pg_cron viajan en extras.sql (cron.schedule), nunca como filas de cron.job.
    expect(VOLCAR).toMatch(/-x cron\.job\s/);
  });

  it("todo lo que escribe en el proyecto de respaldos pasa por subirAlRespaldo y lleva .gpg", () => {
    expect(SCRIPT.match(/\.upload\(/g)).toHaveLength(2);
    expect(SCRIPT).toContain('if (!ruta.endsWith(".gpg"))');
    expect(SCRIPT).toContain('.from(DEPOSITO).upload(ruta, cifrado, { contentType: "application/octet-stream", upsert: false })');
    // La otra subida es la de «restaurar», hacia el DESTINO de una restauración (nunca al respaldo).
    expect(SCRIPT).toContain("objetivo.storage.from(x.deposito).upload(x.ruta, buf, { contentType: x.tipo, upsert: true })");
    expect(SCRIPT).toContain('const objetivo = await cliente("RESTAURAR_URL", "RESTAURAR_KEY");');
    const rutas = [...SCRIPT.matchAll(/subirAlRespaldo\(respaldo, `([^`]+)`/g)].map((m) => m[1]);
    expect(rutas).toHaveLength(3);
    for (const r of rutas) expect(r).toMatch(/\.gpg$/);
    expect(SCRIPT).toContain("createBucket(DEPOSITO, { public: false })");
  });

  it("respalda los cuatro depósitos y limpia a los 90 días", () => {
    expect(SCRIPT).toContain('const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos"];');
    expect(DIARIO).toContain('respaldar-archivos.mjs" archivos "$TRABAJO/base"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" limpiar --dias 90');
  });

  it("comprueba lo subido: lo vuelve a bajar, lo descifra, lista el tar y busca cada archivo", () => {
    expect(DIARIO).toContain('bash scripts/respaldo/armar-paquete.sh "$TRABAJO/base" "$NOMBRE"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" subir-base "$TRABAJO/base" "$NOMBRE"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" bajar-base "$NOMBRE" "$TRABAJO/comprobar"');
    expect(DIARIO).toContain("cmp -s");
    expect(DIARIO).toContain("tar tzf");
    expect(DIARIO).toContain('respaldar-archivos.mjs" comprobar "$TRABAJO/comprobar/manifiesto.json"');
  });

  it("usa los seis secretos, los revisa antes de empezar y enmascara lo que se deriva de ellos", () => {
    for (const s of ["SUPABASE_DB_URL", "BACKUP_PASS", "PROD_SUPABASE_URL", "PROD_SUPABASE_SERVICE_ROLE_KEY", "RESPALDO_SUPABASE_URL", "RESPALDO_SUPABASE_SERVICE_ROLE_KEY"]) {
      expect(DIARIO).toContain(`secrets.${s}`);
    }
    expect(DIARIO).toContain("::add-mask::");
    expect(DIARIO).toContain("${#BACKUP_PASS} -lt 12");
    expect(DIARIO).toContain('"$PROD_SUPABASE_URL" = "$RESPALDO_SUPABASE_URL"');
  });

  it("instala la misma @supabase/supabase-js que la tienda web, sin scripts de instalación", () => {
    expect(DIARIO).toContain(`SUPABASE_JS: "${LOCK.packages["node_modules/@supabase/supabase-js"].version}"`);
    expect(DIARIO).toContain("npm install --ignore-scripts");
  });

  it("el pulso solo avisa si falla (no tumba el respaldo)", () => {
    expect(DIARIO).toContain('respaldar-archivos.mjs" pulso || echo "::warning::');
  });
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-workflow.test.ts`
Expected: FAIL al cargar el archivo: `ENOENT: no such file or directory, open '…/.github/workflows/respaldo-diario.yml'`.

- [ ] **Step 3: Escribir `.github/workflows/respaldo-diario.yml` y borrar `backup-db.yml`**

```yaml
# Respaldo diario de la tienda web (Parte 3; docs/runbooks/respaldo.md). Reemplaza a backup-db.yml.
#
# Base (roles, esquema, extras y datos) y archivos de los depósitos comprobantes, reembolsos,
# devoluciones y productos, CIFRADOS en el runner (GPG AES256 con BACKUP_PASS) y guardados en el
# depósito privado «respaldos» del proyecto «saskesita-respaldos» (un segundo proyecto gratis de
# Supabase). En GitHub no se guarda NINGÚN dato: no hay artefactos ni caché, y los registros solo
# muestran cifras y tamaños (el repositorio es público). Cada archivo se guarda una sola vez
# (archivos/<sha256>.gpg) y la limpieza borra lo de más de 90 días.
#
# Secretos (los pone el usuario; ver el runbook): SUPABASE_DB_URL, BACKUP_PASS, PROD_SUPABASE_URL,
# PROD_SUPABASE_SERVICE_ROLE_KEY, RESPALDO_SUPABASE_URL y RESPALDO_SUPABASE_SERVICE_ROLE_KEY.
# Si falla, GitHub manda un correo; el runbook dice qué hacer en cada paso.
name: Respaldo diario

on:
  schedule:
    - cron: "0 8 * * *" # ≈02:00 CDMX
  workflow_dispatch: {}

permissions:
  contents: read

concurrency:
  group: respaldo-diario
  cancel-in-progress: false

defaults:
  run:
    shell: bash

jobs:
  respaldo:
    name: Base y archivos al proyecto de respaldos (cifrados)
    runs-on: ubuntu-latest
    timeout-minutes: 60
    env:
      SUPABASE_JS: "2.120.0" # la del saskesita/package-lock.json (lo revisa tests/unit/respaldo-workflow.test.ts)

    steps:
      - name: Descargar el código
        uses: actions/checkout@v7

      - name: Configurar Node.js 22
        uses: actions/setup-node@v7
        with:
          node-version: "22"

      - name: Instalar Supabase CLI
        uses: supabase/setup-cli@v3
        with:
          # Versión FIJA, la misma de pruebas-bd.yml y probar-restauracion.yml.
          version: 3.5.0

      - name: Revisar los secretos y preparar la carpeta de trabajo
        env:
          SUPABASE_DB_URL: ${{ secrets.SUPABASE_DB_URL }}
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
          PROD_SUPABASE_URL: ${{ secrets.PROD_SUPABASE_URL }}
          PROD_SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.PROD_SUPABASE_SERVICE_ROLE_KEY }}
          RESPALDO_SUPABASE_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
        run: |
          falta=""
          for v in SUPABASE_DB_URL BACKUP_PASS PROD_SUPABASE_URL PROD_SUPABASE_SERVICE_ROLE_KEY RESPALDO_SUPABASE_URL RESPALDO_SUPABASE_SERVICE_ROLE_KEY; do
            [ -n "${!v}" ] || falta="$falta $v"
          done
          if [ -n "$falta" ]; then echo "Faltan secretos en GitHub:$falta (ver docs/runbooks/respaldo.md)." >&2; exit 1; fi
          if [ ${#BACKUP_PASS} -lt 12 ]; then echo "BACKUP_PASS tiene menos de 12 caracteres." >&2; exit 1; fi
          if [ "$PROD_SUPABASE_URL" = "$RESPALDO_SUPABASE_URL" ]; then
            echo "PROD_SUPABASE_URL y RESPALDO_SUPABASE_URL son el mismo proyecto: los respaldos van a otro." >&2; exit 1
          fi
          # Lo que se deriva de un secreto no se enmascara solo: servidores, referencias y la contraseña.
          for u in "$PROD_SUPABASE_URL" "$RESPALDO_SUPABASE_URL"; do
            h=${u#*://}; h=${h%%/*}
            echo "::add-mask::$h"
            echo "::add-mask::${h%%.*}"
          done
          resto=${SUPABASE_DB_URL#*://}
          usuario=${resto%%@*}
          servidor=${resto#*@}; servidor=${servidor%%[:/?]*}
          echo "::add-mask::$servidor"
          if [ "${usuario#*:}" != "$usuario" ]; then echo "::add-mask::${usuario#*:}"; fi
          # volcar-base.sh necesita que sus «set» sigan en la misma sesión: el «Transaction pooler» (6543) puede
          # mandar cada -c de psql a otra conexión. Cierre, tarea M.
          puerto=${resto#*@}; puerto=${puerto#*:}; puerto=${puerto%%[/?]*}
          if [ "$puerto" = 6543 ]; then
            echo "SUPABASE_DB_URL es el de «Transaction pooler» (puerto 6543): pon el de «Session pooler» (puerto 5432; ver docs/runbooks/respaldo.md)." >&2; exit 1
          fi
          echo "TRABAJO=$RUNNER_TEMP/respaldo" >> "$GITHUB_ENV"
          echo "NOMBRE=$(date -u +%Y-%m-%d-%H%M)" >> "$GITHUB_ENV"

      - name: Preparar los scripts con @supabase/supabase-js (fuera del repositorio)
        run: |
          mkdir -p "$TRABAJO/js" "$TRABAJO/base"
          chmod 700 "$TRABAJO"
          cp scripts/respaldar-archivos.mjs "$TRABAJO/js/"
          cd "$TRABAJO/js"
          echo '{"private": true}' > package.json
          npm install --ignore-scripts --no-save --no-audit --no-fund --silent "@supabase/supabase-js@${SUPABASE_JS}"

      # El plan gratis pausa un proyecto sin actividad de base de datos en una semana
      # (https://supabase.com/docs/guides/platform/free-project-pausing): una consulta mínima.
      - name: Pulso al proyecto de respaldos (para que el plan gratis no lo pause)
        env:
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
        run: node "$TRABAJO/js/respaldar-archivos.mjs" pulso || echo "::warning::El pulso al proyecto de respaldos falló; el respaldo sigue."

      - name: Volcar la base de producción (roles, esquema, extras y datos; solo lectura)
        env:
          DB_URL: ${{ secrets.SUPABASE_DB_URL }}
        run: bash scripts/respaldo/volcar-base.sh "$TRABAJO/base"

      - name: Archivos de los cuatro depósitos (cifrados; solo sube lo nuevo)
        env:
          ORIGEN_URL: ${{ secrets.PROD_SUPABASE_URL }}
          ORIGEN_KEY: ${{ secrets.PROD_SUPABASE_SERVICE_ROLE_KEY }}
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
        run: |
          rc=0
          node "$TRABAJO/js/respaldar-archivos.mjs" archivos "$TRABAJO/base" || rc=$?
          if [ "$rc" = 2 ]; then
            echo "ARCHIVOS_INCOMPLETOS=1" >> "$GITHUB_ENV"
            echo "::warning::Algunos archivos no se pudieron bajar; sigo con la base y al final el respaldo sale en rojo."
          elif [ "$rc" != 0 ]; then
            exit "$rc"
          fi

      - name: Armar y cifrar el paquete de la base
        env:
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
        run: bash scripts/respaldo/armar-paquete.sh "$TRABAJO/base" "$NOMBRE"

      - name: Subir el paquete y su índice
        env:
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
        run: node "$TRABAJO/js/respaldar-archivos.mjs" subir-base "$TRABAJO/base" "$NOMBRE"

      - name: Comprobar lo subido (bajarlo, descifrarlo, listarlo y buscar cada archivo)
        env:
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
        run: |
          mkdir -p "$TRABAJO/comprobar"
          node "$TRABAJO/js/respaldar-archivos.mjs" bajar-base "$NOMBRE" "$TRABAJO/comprobar"
          cmp -s "$TRABAJO/base/paquete.tar.gz.gpg" "$TRABAJO/comprobar/paquete.tar.gz.gpg" \
            || { echo "El paquete bajado no es igual al que se subió." >&2; exit 1; }
          printf '%s' "$BACKUP_PASS" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 \
            -d "$TRABAJO/comprobar/paquete.tar.gz.gpg" > "$TRABAJO/comprobar/paquete.tar.gz"
          lista=$(tar tzf "$TRABAJO/comprobar/paquete.tar.gz" | sort | tr '\n' ' ')
          [ "$lista" = "data.sql extras.sql manifiesto.json roles.sql schema.sql " ] \
            || { echo "El paquete no trae lo esperado: $lista" >&2; exit 1; }
          tar xzf "$TRABAJO/comprobar/paquete.tar.gz" -C "$TRABAJO/comprobar" manifiesto.json
          node "$TRABAJO/js/respaldar-archivos.mjs" comprobar "$TRABAJO/comprobar/manifiesto.json"
          echo "Paquete $NOMBRE comprobado: se descifra y trae $lista"

      - name: Limpiar lo de más de 90 días
        env:
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
        run: node "$TRABAJO/js/respaldar-archivos.mjs" limpiar --dias 90

      - name: ¿Faltaron archivos?
        if: env.ARCHIVOS_INCOMPLETOS == '1'
        run: |
          echo "Algunos archivos de los depósitos no se pudieron bajar hoy (ver el paso «Archivos»). La base sí quedó respaldada." >&2
          exit 1

      - name: Borrar la carpeta de trabajo
        if: always()
        run: rm -rf "$RUNNER_TEMP/respaldo"
```

Luego:

```bash
git rm ../.github/workflows/backup-db.yml
python3 -c "import sys, yaml; yaml.safe_load(open(sys.argv[1])); print('ok')" ../.github/workflows/respaldo-diario.yml
```

Expected: `rm '.github/workflows/backup-db.yml'` y `ok`.

- [ ] **Step 4: Correrla y ver que pasa**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-workflow.test.ts`
Expected: PASS (9 pruebas).

- [ ] **Step 5: Commit**

```bash
git add ../.github/workflows/respaldo-diario.yml tests/unit/respaldo-workflow.test.ts
git commit -m "feat(respaldo): respaldo diario con datos y archivos cifrados en el proyecto de respaldos (reemplaza backup-db.yml)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(El `git rm` del paso 3 ya dejó el borrado preparado; este commit lo lleva.)

---

### Task 11: Prueba semanal de restauración (`probar-restauracion.yml`)

> **Enmienda M (cierre, 2026-12-24).** El `describe` de abajo no revisaba tres cosas que el workflow cumple y que su «Produces» promete. Desde la Enmienda M, una prueba más al final de ese `describe` («nunca recibe secretos de producción; una corrida a la vez y el servidor del proyecto de respaldos enmascarado»): los únicos secretos son `BACKUP_PASS`, `RESPALDO_SUPABASE_URL` y `RESPALDO_SUPABASE_SERVICE_ROLE_KEY` (ni `SUPABASE_DB_URL` ni `PROD_SUPABASE_*`: la prueba semanal no puede tocar producción), la concurrencia `probar-restauracion` sin cancelar, y su «Revisar los secretos…», corrido con `correrPaso` (Tarea 10, Enmienda M), enmascara el servidor y la referencia del proyecto de respaldos y anota `TRABAJO=$RUNNER_TEMP/restaurar`. Se vio fallar con cada mutación (un secreto de producción de más, sin concurrencia, sin el `::add-mask::` del servidor). El workflow no cambia.

**Files:**
- Create: `.github/workflows/probar-restauracion.yml`
- Modify: `saskesita/tests/unit/respaldo-workflow.test.ts` (constantes y un `describe` nuevo al final)

**Interfaces:**
- Consumes: `respaldar-archivos.mjs bajar-base|restaurar` (T4, T9), `pila-temporal.sh` (T6), `restaurar-base.sh` (T8). Secretos: `BACKUP_PASS`, `RESPALDO_SUPABASE_URL`, `RESPALDO_SUPABASE_SERVICE_ROLE_KEY`.
- Produces: el workflow «Probar restauración» (cron `0 11 * * 1` + `workflow_dispatch`, `contents: read`, concurrencia `probar-restauracion`). Falla (y GitHub manda el correo) si el último respaldo tiene más de 36 horas, si la base no cuadra (salida 3/4 de `restaurar-base.sh`, también si falta una tarea de pg_cron), si las invariantes no salen vacías (salida 5) o si un archivo no se restaura o no se lee igual. Restaura con `--pausar-cron` (ninguna tarea de pg_cron corre en el runner: el cierre de la transacción las pausa todas y, con `--pausar-cron`, `restaurar-base.sh` no las vuelve a activar; Enmienda R2) y pone en el resumen de la corrida (`$GITHUB_STEP_SUMMARY`) la línea `pg_cron: N tareas restauradas, …` (Enmienda R).

- [ ] **Step 1: Escribir la prueba que falla**

En `saskesita/tests/unit/respaldo-workflow.test.ts`, debajo de `const LOCK = …;` agregar:

```ts
const PROBAR = activo(leer(".github/workflows/probar-restauracion.yml"));
const RESTAURAR_BASE = leer("scripts/respaldo/restaurar-base.sh");
```

y al final del archivo:

```ts
describe("Unit · prueba semanal de restauración (probar-restauracion.yml)", () => {
  it("corre una vez por semana y a mano, solo lee el código y no guarda nada en GitHub", () => {
    const cron = /- cron: "([^"]+)"/.exec(PROBAR)?.[1] ?? "";
    const [, , diaDelMes, mes, diaDeLaSemana] = cron.split(" ");
    expect(diaDelMes).toBe("*");
    expect(mes).toBe("*");
    expect(diaDeLaSemana).toMatch(/^[0-6]$/);
    expect(PROBAR).toContain("workflow_dispatch:");
    expect(PROBAR).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(PROBAR).not.toContain("upload-artifact");
    expect(PROBAR).not.toContain("actions/cache");
    expect(PROBAR).not.toMatch(/set -x|set -o xtrace/);
  });

  it("baja el respaldo más reciente y falla si tiene más de 36 horas", () => {
    expect(PROBAR).toContain('respaldar-archivos.mjs" bajar-base ultimo "$TRABAJO/paquete" --max-horas 36');
  });

  it("restaura en una Supabase local desechable con la misma CLI fija", () => {
    expect(PROBAR).toMatch(/uses: supabase\/setup-cli@v3\s*\n\s*with:\s*\n\s*version: 3\.5\.0/);
    expect(PROBAR).toContain('bash scripts/respaldo/pila-temporal.sh levantar "$TRABAJO/pila"');
    expect(PROBAR).toContain("bash scripts/respaldo/pila-temporal.sh bajar");
    expect(PROBAR).toContain('bash scripts/respaldo/restaurar-base.sh "$TRABAJO/base" --pausar-cron');
    expect(PROBAR).toContain('respaldar-archivos.mjs" restaurar "$TRABAJO/base/manifiesto.json"');
  });

  it("compara filas, version_esquema, extras e invariantes, con los datos en replica y en una transacción", () => {
    expect(RESTAURAR_BASE).toContain("saskesita/supabase/snippets/invariantes_pedido_confiable.sql");
    expect(RESTAURAR_BASE).toContain("set session_replication_role = replica");
    expect(RESTAURAR_BASE).toContain("--single-transaction");
    expect(RESTAURAR_BASE).toContain('"$INVENTARIO" comparar');
    expect(RESTAURAR_BASE).toContain("select public.version_esquema()");
    // Un error en los datos sale solo con su SQLSTATE: nunca el renglón (los registros son públicos).
    expect(RESTAURAR_BASE).toContain("\\set VERBOSITY sqlstate");
    expect(RESTAURAR_BASE).toContain("\\set SHOW_CONTEXT never");
  });

  it("pausa las tareas de pg_cron restauradas antes de que corran y reporta cuántas", () => {
    // Dentro de la misma transacción: ninguna tarea restaurada llega a estar activa en el runner.
    expect(RESTAURAR_BASE).toContain("perform cron.alter_job(j.jobid, active := false) from cron.job j;");
    expect(RESTAURAR_BASE).toContain('node "$INVENTARIO" cron "$DIR/manifiesto.json"');
    expect(PROBAR).toContain('bash scripts/respaldo/restaurar-base.sh "$TRABAJO/base" --pausar-cron | tee "$TRABAJO/base.log"');
    expect(PROBAR).toContain(`grep '^pg_cron: ' "$TRABAJO/base.log" >>"$GITHUB_STEP_SUMMARY"`);
    // Siempre con --pausar-cron: sin él, restaurar-base.sh vuelve a activar las tareas después de comparar (Enmienda R2).
    expect(PROBAR.match(/restaurar-base\.sh[^\n]*/g)).toEqual(['restaurar-base.sh "$TRABAJO/base" --pausar-cron | tee "$TRABAJO/base.log"']);
    expect(RESTAURAR_BASE).toContain('node "$INVENTARIO" activar "$DIR/manifiesto.json"');
  });
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-workflow.test.ts`
Expected: FAIL al cargar: `ENOENT … .github/workflows/probar-restauracion.yml`.

- [ ] **Step 3: Escribir `.github/workflows/probar-restauracion.yml`**

```yaml
# Prueba semanal de restauración (Parte 3; docs/runbooks/respaldo.md).
#
# Baja el respaldo más reciente del proyecto de respaldos (falla si tiene más de 36 horas: el
# respaldo diario no está corriendo), lo descifra, levanta en el runner una Supabase local VACÍA y
# desechable (scripts/respaldo/pila-temporal.sh, con la misma CLI fija), restaura roles, esquema,
# datos y extras (los datos con session_replication_role = replica; los extras traen las tareas de
# pg_cron, que quedan PAUSADAS antes del commit: no corren en el runner) y compara filas por tabla,
# version_esquema, extras, tareas de pg_cron e invariantes (deben salir vacías) contra el inventario;
# luego restaura los archivos y los lee de vuelta. Solo imprime cifras. Si algo falla, GitHub manda
# un correo.
name: Probar restauración

on:
  schedule:
    - cron: "0 11 * * 1" # lunes ≈05:00 CDMX, después del respaldo de las 08:00 UTC
  workflow_dispatch: {}

permissions:
  contents: read

concurrency:
  group: probar-restauracion
  cancel-in-progress: false

defaults:
  run:
    shell: bash

jobs:
  restaurar:
    name: Restaurar el último respaldo en una Supabase local y compararlo
    runs-on: ubuntu-latest
    timeout-minutes: 60
    env:
      SUPABASE_JS: "2.120.0"

    steps:
      - name: Descargar el código
        uses: actions/checkout@v7

      - name: Configurar Node.js 22
        uses: actions/setup-node@v7
        with:
          node-version: "22"

      - name: Instalar Supabase CLI
        uses: supabase/setup-cli@v3
        with:
          # Versión FIJA, la misma de respaldo-diario.yml y pruebas-bd.yml.
          version: 3.5.0

      - name: Revisar los secretos y preparar la carpeta de trabajo
        env:
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
          RESPALDO_SUPABASE_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
        run: |
          falta=""
          for v in BACKUP_PASS RESPALDO_SUPABASE_URL RESPALDO_SUPABASE_SERVICE_ROLE_KEY; do
            [ -n "${!v}" ] || falta="$falta $v"
          done
          if [ -n "$falta" ]; then echo "Faltan secretos en GitHub:$falta (ver docs/runbooks/respaldo.md)." >&2; exit 1; fi
          h=${RESPALDO_SUPABASE_URL#*://}; h=${h%%/*}
          echo "::add-mask::$h"
          echo "::add-mask::${h%%.*}"
          echo "TRABAJO=$RUNNER_TEMP/restaurar" >> "$GITHUB_ENV"

      - name: Preparar los scripts con @supabase/supabase-js (fuera del repositorio)
        run: |
          mkdir -p "$TRABAJO/js" "$TRABAJO/base"
          chmod 700 "$TRABAJO"
          cp scripts/respaldar-archivos.mjs "$TRABAJO/js/"
          cd "$TRABAJO/js"
          echo '{"private": true}' > package.json
          npm install --ignore-scripts --no-save --no-audit --no-fund --silent "@supabase/supabase-js@${SUPABASE_JS}"

      - name: Bajar el respaldo más reciente (falla si tiene más de 36 horas)
        env:
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
        run: node "$TRABAJO/js/respaldar-archivos.mjs" bajar-base ultimo "$TRABAJO/paquete" --max-horas 36

      - name: Descifrar y abrir el paquete
        env:
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
        run: |
          printf '%s' "$BACKUP_PASS" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 \
            -d "$TRABAJO/paquete/paquete.tar.gz.gpg" | tar xzf - -C "$TRABAJO/base"
          echo "Paquete $(cat "$TRABAJO/paquete/nombre.txt") abierto: $(ls "$TRABAJO/base" | sort | tr '\n' ' ')"

      - name: Levantar una Supabase local vacía (puertos 54340–54349)
        run: bash scripts/respaldo/pila-temporal.sh levantar "$TRABAJO/pila"

      - name: Restaurar la base y compararla con el inventario
        run: |
          set -a; . "$TRABAJO/pila/pila.env"; set +a
          # shell: bash corre con -eo pipefail: si restaurar-base.sh falla (1, 3, 4 o 5), el paso falla.
          bash scripts/respaldo/restaurar-base.sh "$TRABAJO/base" --pausar-cron | tee "$TRABAJO/base.log"
          # El resumen de la corrida dice cuántas tareas de pg_cron se restauraron (solo cifras).
          grep '^pg_cron: ' "$TRABAJO/base.log" >>"$GITHUB_STEP_SUMMARY"

      - name: Restaurar los archivos y leerlos de vuelta
        env:
          RESPALDO_URL: ${{ secrets.RESPALDO_SUPABASE_URL }}
          RESPALDO_KEY: ${{ secrets.RESPALDO_SUPABASE_SERVICE_ROLE_KEY }}
          BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
        run: |
          set -a; . "$TRABAJO/pila/pila.env"; set +a
          node "$TRABAJO/js/respaldar-archivos.mjs" restaurar "$TRABAJO/base/manifiesto.json"

      - name: Bajar la Supabase local y borrar la carpeta de trabajo
        if: always()
        run: |
          bash scripts/respaldo/pila-temporal.sh bajar "${TRABAJO:-$RUNNER_TEMP/restaurar}/pila" || true
          rm -rf "${TRABAJO:-$RUNNER_TEMP/restaurar}"
```

Luego: `python3 -c "import sys, yaml; yaml.safe_load(open(sys.argv[1])); print('ok')" ../.github/workflows/probar-restauracion.yml` → `ok`.

- [ ] **Step 4: Correrla y ver que pasa**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-workflow.test.ts`
Expected: PASS (14 pruebas: 9 de la Tarea 10 y 5 de esta).

- [ ] **Step 5: Commit**

```bash
git add ../.github/workflows/probar-restauracion.yml tests/unit/respaldo-workflow.test.ts
git commit -m "feat(respaldo): prueba semanal de restauración en una Supabase local desechable (falla con más de 36 h)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Revisar o restaurar desde la Mac (`.superpowers/scripts/restaurar-respaldo.sh`) y su arnés

Todo esto vive **fuera de git** (`.superpowers/` está en `.git/info/exclude`): no hay commit. Lo corre la usuaria en su Mac (con la clave del proyecto de respaldos, que Claude nunca usa); Claude solo lo prueba con `DESTINO=local` contra la pila local.

> **Enmienda R (2026-12-23).** `revisar` sigue pasando `--pausar-cron` y `restaurar` no; los dos dicen cuántas tareas de pg_cron se restauraron (`restaurar_base`). `restaurar` muestra el aviso de Vault que imprime `restaurar-base.sh` y «Lo que el respaldo NO trae…» ya no pide recrear tareas (vuelven solas). El arnés crea un secreto de Vault de prueba para comprobar que viaja solo su nombre. `pila-temporal.sh` cambió en `bd00c68` e `inventario.mjs` cambia en la Tarea 7: como las copias fijadas se crean en el paso 5 de esta tarea (después de las Tareas 1–9), no hay nada que volver a fijar antes.

> **Enmienda R2 (2026-12-24).** `restaurar-base.sh` (Tarea 8) compara siempre con todas las tareas de pg_cron pausadas y, solo sin `--pausar-cron` y si la base cuadra (salida 0 o 5), vuelve a activar las que el respaldo traía activas (`pg_cron: volví a activar A tareas…`); si no cuadra, se quedan pausadas. Por eso: en `restaurar`, `restaurar_base` dice cuántas volvió a activar (o que el respaldo no trae tareas, sin aviso falso) o avisa (`ojo`) si se quedaron pausadas; el `alto` de la salida 4 dice que se quedaron pausadas; si `restaurar-base.sh` sale con otro código después del renglón `Base restaurada en una sola transacción…` (no pudo terminar de comparar), el `alto` dice que la base sí quedó restaurada y con las tareas pausadas, no «falló» a secas; «Lo que el respaldo NO trae…» dice qué hacer con las tareas en cada caso; y el arnés revisa en la prueba 1 que `revisar` no vuelva a activar nada y, en la prueba 5, que la comparación vio «0 activas» y que después se volvieron a activar las de la pila local. Con esto el «restaurar» de verdad (la prueba 5) ya no puede salir con 4 al azar por una tarea de pg_cron que corra mientras se compara: el hueco de la Enmienda R se cerró. `inventario.mjs` cambió en `7458426` (antes de fijar las copias en el paso 5: no hay nada que volver a fijar).

> **Enmienda M (cierre, 2026-12-24).** La prueba 1 revisa que la salida de «revisar» no traiga la clave ni la frase, pero la 5 no lo revisaba para «restaurar», el camino que más imprime (el aviso de Vault, el recuadro de RESTAURAR y la reactivación de pg_cron). Ahora, después de las de Vault, la prueba 5 revisa que `o5` no traiga `$KEY`, `$DKEY` ni `$FRASE` (en el arnés de abajo y en el de `.superpowers/scripts/pruebas/`). Como la Enmienda M cambió `restaurar-base.sh` (`c45c935`) y `respaldar-archivos.mjs` (`f21148d`), se volvió a correr `fijar-respaldo.py fijar` y el arnés: `Resultado: 30 de 30 bien.` (≈1 min; al terminar, sin pila temporal, el Vault de la pila local vacío y sus 5 tareas de pg_cron activas). La revisión nueva se vio fallar con una copia de `o5` a la que se le agregó cada una de las tres (y pasar con la `o5` real).

**Files:**
- Create: `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh`
- Create: `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/fijar-respaldo.py`
- Create: `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh`
- Create (lo hace `fijar-respaldo.py fijar`): `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/prod/respaldo/` con `respaldar-archivos.mjs`, `inventario.mjs`, `restaurar-base.sh`, `consulta-extras.sql`, `pila-temporal.sh`, `pila-restaurar.toml`, `invariantes_pedido_confiable.sql` y `ORIGEN.txt`

**Interfaces:**
- Consumes: `lib-prod.sh` (`MODO`, `TMP`, `ERR`, `PROD`, `ESTADO`, `GANCHO_SALIDA`, `PROYECTO`, `SUPABASE_JS`, `alto`, `paso`, `bien`, `ojo`, `ocultar`, `pista`, `leer_oculto`, `leer_linea`, `preguntar_seguir`, `partir_uri` (pone `URI`, `CLAVE`, `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGSSLMODE`), `verificar_huella`, `marca`, `mostrar_marcas`, `node22`); de la rama (copias fijadas): `respaldar-archivos.mjs bajar-base|restaurar` (T4, T9), `restaurar-base.sh` (T8; salidas 0/1/3/4/5), `pila-temporal.sh levantar|bajar` (T6; `pila.env`), `inventario.mjs`, `consulta-extras.sql`, `pila-restaurar.toml`, `invariantes_pedido_confiable.sql`.
- Produces:
  - `bash restaurar-respaldo.sh revisar [AAAA-MM-DD-HHMM]` → baja (`ultimo` por omisión), descifra, levanta la pila temporal, `restaurar-base.sh --pausar-cron` (las tareas de pg_cron quedan pausadas; dice cuántas se restauraron), `respaldar-archivos.mjs restaurar`, baja la pila; marca `respaldo-revisado` (`paquete=NOMBRE`); última línea `✔ El respaldo NOMBRE se restauró completo en una Supabase de prueba y cuadra con su inventario. No se tocó la tienda web ni el respaldo.`
  - `bash restaurar-respaldo.sh restaurar [AAAA-MM-DD-HHMM]` → destino nuevo y vacío (se niega si es el proyecto de respaldos, si `public` tiene tablas o, en local, si el puerto es 54321/54322/54331/54332/55321/55322), confirmación escribiendo `RESTAURAR`, restaura base (las tareas de pg_cron se comparan pausadas y, si la base cuadra, vuelven a activarse las que estaban activas en la tienda; dice cuántas o avisa si se quedaron pausadas) y archivos; marca `respaldo-restaurado` (`paquete=…`, `api=…`); muestra el aviso `Vault: …` de `restaurar-base.sh` (los comandos `vault.create_secret('<valor>', …)` y de dónde sale cada valor) e imprime «Lo que el respaldo NO trae…».
  - `estado` (marcas `respaldo-*`) y `ayuda`. Sin argumentos hace `revisar` (el modo por omisión del diseño).
  - `python3 fijar-respaldo.py fijar|revisar` → copia los 7 archivos desde `.worktrees/fase7a` (con todo en commit) y reescribe la línea `HUELLAS="…"   # lo llena fijar-respaldo.py`; `revisar` sale con 1 si algo no es igual a la rama.

- [ ] **Step 1: Escribir el arnés (la prueba que falla)**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh`:

```bash
#!/bin/bash
# probar-restaurar-respaldo.sh · Pruebas de restaurar-respaldo.sh (Parte 3), SOLO contra la pila local.
# Arma un respaldo de verdad de la base local (54332) y de sus depósitos (API 54331) con los scripts de la rama
# (fase7a), lo guarda cifrado en un depósito «respaldos-arnes-<hora>» de la MISMA pila local (hace de proyecto de
# respaldos) y prueba restaurar-respaldo.sh con DESTINO=local. Nunca habla con producción ni con el proyecto de
# respaldos; nunca usa los puertos 54321/54322/55321/55322.
#
# Antes: la pila local saskesita levantada (54331/54332) y Docker con lugar para la pila temporal (54340–54349
# libres). Tarda varios minutos (levanta y baja la pila temporal tres veces). Al final borra el depósito de prueba
# y baja la pila temporal. Con CONSERVAR=1 deja las salidas (o0, o1, …) en la carpeta temporal.
#
# Pruebas:
#   0. Arma el respaldo con volcar-base, archivos, armar-paquete y subir-base.
#   1. «revisar» lo restaura en la pila temporal, la base y los archivos cuadran, las tareas de pg_cron quedan
#      pausadas (no vuelve a activar ninguna), no hay aviso de Vault, deja la marca y baja la pila; la salida no
#      trae la clave ni la frase.
#   2. Una copia fijada alterada (PROD_PRUEBA) da ALTO por la huella y no levanta nada.
#   3. «restaurar» sin escribir RESTAURAR da ALTO y el destino sigue vacío.
#   4. «restaurar» hacia la base 54332 (la pila de trabajo) da ALTO antes de conectarse.
#   5. «restaurar» hacia otra pila temporal vacía restaura base y archivos, deja la marca y las cuentas cuadran;
#      las tareas de pg_cron se comparan pausadas («0 activas») y luego vuelven iguales y activas como en la pila
#      local (Enmienda R2: ya no puede salir con 4 al azar por pg_cron), y de Vault solo viaja el nombre del
#      secreto de prueba (sale en el aviso, sin su valor; el Vault del destino queda vacío); la salida no trae
#      las claves ni la frase (cierre, tarea M).
#   6. Un segundo «restaurar» al mismo destino da ALTO: no está vacía.
#   7. No queda la pila temporal ni el depósito de prueba.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
DB_DESTINO="postgresql://postgres:postgres@127.0.0.1:54342/postgres"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SC="${SP}/scripts"
WT="/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a"
SK="${WT}/saskesita"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-respaldo.XXXXXX")
DEP="respaldos-arnes-$(date +%Y%m%d%H%M%S)"
VAULT="arnes_vault_$(date +%Y%m%d%H%M%S)"   # un secreto de Vault de prueba en la pila local: viaja solo su nombre
VALOR_VAULT="valor-del-arnes-no-es-secreto"
FRASE="frase-del-arnes-no-es-secreta"
NOMBRE=$(date -u +%Y-%m-%d-%H%M)
API=""; KEY=""; DKEY=""
FALLAS=0; N=0
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
libre() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
cuenta() { psql "$1" -X -q -A -t -c "$2"; }
# node con los datos del «proyecto de respaldos» (la pila local) y la frase del arnés.
js() {
  ( cd "$T/js" && env ORIGEN_URL="$API" ORIGEN_KEY="$KEY" RESPALDO_URL="$API" RESPALDO_KEY="$KEY" \
      RESPALDO_DEPOSITO="$DEP" BACKUP_PASS="$FRASE" node "$@" )
}
# correr SALIDA [VAR=valor …] -- SUBCOMANDO [ARGS…]   (restaurar-respaldo.sh en el ensayo local)
correr() {
  local out=$1 extra
  extra=()
  shift
  while [ "$1" != "--" ]; do extra+=("$1"); shift; done
  shift
  env DESTINO=local MARCAS_LOCAL="$T/marcas" RESPALDO_URL_LOCAL="$API" RESPALDO_KEY_LOCAL="$KEY" \
      RESPALDO_DEPOSITO_LOCAL="$DEP" CLAVE_CIFRADO_LOCAL="$FRASE" NODE_MODULES_LOCAL="${SK}/node_modules" \
      ${extra[@]+"${extra[@]}"} bash "${SC}/restaurar-respaldo.sh" "$@" >"$out" 2>&1 </dev/null
}
limpiar() {
  bash "${WT}/scripts/respaldo/pila-temporal.sh" bajar "$T/destino" >/dev/null 2>&1 || true
  psql "$DB" -X -q -c "delete from vault.secrets where name = '${VAULT}'" >/dev/null 2>&1 \
    || echo "  (no pude borrar el secreto de prueba ${VAULT} del Vault de la pila local)"
  if [ -n "$KEY" ] && [ -f "$T/js/borrar-deposito.mjs" ]; then
    js borrar-deposito.mjs >/dev/null 2>&1 || echo "  (no pude borrar el depósito ${DEP} de la pila local)"
  fi
  if [ "${CONSERVAR:-}" = 1 ]; then echo "(salidas en ${T})"; else rm -rf "$T"; fi
}
trap limpiar EXIT

[ -f "${SC}/restaurar-respaldo.sh" ] || { echo "Falta ${SC}/restaurar-respaldo.sh"; exit 1; }
psql "$DB" -X -q -A -t -c "select 1" >/dev/null 2>&1 || { echo "La base local (54332) no responde."; exit 1; }
{ libre 54341 && libre 54342; } || { echo "54341 o 54342 ocupados: baja antes la pila temporal (pila-temporal.sh bajar)."; exit 1; }
ENV_LOCAL=$(cd "$SK" && supabase status -o env 2>/dev/null) || { echo "supabase status no respondió en ${SK}."; exit 1; }
API=$(printf '%s\n' "$ENV_LOCAL" | sed -n 's/^API_URL="\(.*\)"$/\1/p')
KEY=$(printf '%s\n' "$ENV_LOCAL" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')
if [ "$API" != "http://127.0.0.1:54331" ] || [ -z "$KEY" ]; then KEY=""; echo "La pila local no está en 54331 (salió «${API}»): no sigo."; exit 1; fi

mkdir -p "$T/js" "$T/base" "$T/marcas"
cp "${WT}/scripts/respaldar-archivos.mjs" "$T/js/"
ln -s "${SK}/node_modules" "$T/js/node_modules"
cat >"$T/js/borrar-deposito.mjs" <<'EOF'
import { createClient } from "@supabase/supabase-js";
const sb = createClient(process.env.RESPALDO_URL, process.env.RESPALDO_KEY, { auth: { persistSession: false } });
const dep = process.env.RESPALDO_DEPOSITO;
for (const carpeta of ["base", "indices", "archivos"]) {
  for (;;) {
    const { data, error } = await sb.storage.from(dep).list(carpeta, { limit: 1000 });
    if (error || !data) break;
    const rutas = data.filter((e) => e.id !== null).map((e) => `${carpeta}/${e.name}`);
    if (rutas.length === 0) break;
    const r = await sb.storage.from(dep).remove(rutas);
    if (r.error) throw new Error(r.error.message);
  }
}
const borrar = await sb.storage.deleteBucket(dep);
if (borrar.error && !/not found/i.test(borrar.error.message)) throw new Error(borrar.error.message);
const { data } = await sb.storage.getBucket(dep);
console.log(data ? "sigue" : "borrado");
EOF

# ── 0 ──────────────────────────────────────────────────────────────────────────
prueba "0 · un respaldo de la pila local, con los scripts de la rama, en el depósito ${DEP}"
psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 -c "select vault.create_secret('${VALOR_VAULT}', '${VAULT}')" >/dev/null \
  || { mal "no pude crear el secreto de prueba ${VAULT} en el Vault de la pila local"; exit 1; }
DB_URL="$DB" bash "${WT}/scripts/respaldo/volcar-base.sh" "$T/base" >"$T/o0" 2>&1 \
  && js respaldar-archivos.mjs archivos "$T/base" >>"$T/o0" 2>&1 \
  && BACKUP_PASS="$FRASE" bash "${WT}/scripts/respaldo/armar-paquete.sh" "$T/base" "$NOMBRE" >>"$T/o0" 2>&1 \
  && js respaldar-archivos.mjs subir-base "$T/base" "$NOMBRE" >>"$T/o0" 2>&1
rc=$?
if [ "$rc" = 0 ] && contiene "$T/o0" "Subí el paquete ${NOMBRE}"; then ok "respaldo ${NOMBRE} armado y subido"
else mal "no pude armar el respaldo (rc ${rc}): $(tail -4 "$T/o0")"; exit 1; fi

# ── 1 ──────────────────────────────────────────────────────────────────────────
prueba "1 · «revisar» restaura el respaldo en la pila temporal y cuadra"
correr "$T/o1" -- revisar; rc=$?
if [ "$rc" = 0 ] && contiene "$T/o1" "filas, iguales al inventario." && contiene "$T/o1" "Archivos: " \
   && contiene "$T/o1" "El respaldo ${NOMBRE} se restauró completo"; then ok "revisar: base y archivos cuadran"
else mal "revisar falló (rc ${rc}): $(tail -8 "$T/o1")"; fi
grep -q "^paquete=${NOMBRE}$" "$T/marcas/respaldo-revisado" 2>/dev/null \
  && ok "marca respaldo-revisado con el paquete" || mal "sin la marca respaldo-revisado"
{ libre 54341 && libre 54342; } && ok "la pila temporal quedó abajo" || mal "la pila temporal sigue arriba"
if contiene "$T/o1" "$KEY" || contiene "$T/o1" "$FRASE"; then mal "la salida trae la clave o la frase"; else ok "la salida no trae la clave ni la frase"; fi
contiene "$T/o1" "tareas restauradas, las mismas del inventario; 0 activas." \
  && ok "revisar: las tareas de pg_cron se restauraron pausadas" || mal "revisar: sin «pg_cron: … 0 activas.»"
if contiene "$T/o1" "vault.create_secret"; then mal "revisar trae el aviso de Vault (es solo para restaurar)"; else ok "revisar: sin aviso de Vault"; fi
if contiene "$T/o1" "volví a activar"; then mal "revisar volvió a activar tareas de pg_cron (con --pausar-cron se quedan pausadas)"; else ok "revisar: no volvió a activar ninguna tarea de pg_cron"; fi

# ── 2 ──────────────────────────────────────────────────────────────────────────
prueba "2 · una copia fijada alterada da ALTO por la huella"
mkdir -p "$T/prod" && cp -R "${SP}/prod/respaldo" "$T/prod/respaldo"
printf '\n# una línea de más\n' >>"$T/prod/respaldo/restaurar-base.sh"
correr "$T/o2" PROD_PRUEBA="$T/prod" -- revisar; rc=$?
[ "$rc" != 0 ] && contiene "$T/o2" "la huella SHA-256 de restaurar-base.sh no coincide" \
  && ok "ALTO por la huella" || mal "no se detuvo por la huella (rc ${rc}): $(tail -4 "$T/o2")"
libre 54341 && ok "no levantó la pila temporal" || mal "levantó la pila temporal"

# ── 3 a 6 ──────────────────────────────────────────────────────────────────────
prueba "3 a 6 · «restaurar» hacia otra pila temporal vacía (hace de proyecto nuevo)"
bash "${WT}/scripts/respaldo/pila-temporal.sh" levantar "$T/destino" >"$T/o3p" 2>&1 \
  || { mal "no pude levantar la pila destino: $(tail -3 "$T/o3p")"; exit 1; }
DKEY=$(sed -n 's/^RESTAURAR_KEY=//p' "$T/destino/pila.env")
DEST=(DB_URL_LOCAL="$DB_DESTINO" DESTINO_URL_LOCAL="http://127.0.0.1:54341" DESTINO_KEY_LOCAL="$DKEY")

correr "$T/o3" "${DEST[@]}" CONFIRMAR_LOCAL=NO -- restaurar; rc=$?
[ "$rc" != 0 ] && contiene "$T/o3" "cancelaste (no escribiste RESTAURAR)" \
  && ok "3 · sin RESTAURAR: ALTO" || mal "3 · no se detuvo (rc ${rc}): $(tail -4 "$T/o3")"
[ "$(cuenta "$DB_DESTINO" "select count(*) from pg_catalog.pg_tables where schemaname = 'public'")" = 0 ] \
  && ok "3 · el destino sigue vacío" || mal "3 · el destino cambió"

correr "$T/o4" DB_URL_LOCAL="$DB" DESTINO_URL_LOCAL="http://127.0.0.1:54341" DESTINO_KEY_LOCAL="$DKEY" \
  CONFIRMAR_LOCAL=RESTAURAR -- restaurar; rc=$?
[ "$rc" != 0 ] && contiene "$T/o4" "el puerto 54332 es de una pila de trabajo" \
  && ok "4 · la base 54332: ALTO" || mal "4 · no se detuvo por el puerto (rc ${rc}): $(tail -4 "$T/o4")"

correr "$T/o5" "${DEST[@]}" CONFIRMAR_LOCAL=RESTAURAR -- restaurar; rc=$?
if [ "$rc" = 0 ] && contiene "$T/o5" "filas, iguales al inventario." && contiene "$T/o5" "Archivos: " \
   && contiene "$T/o5" "Lo que el respaldo NO trae"; then ok "5 · restaurar: base y archivos"
else mal "5 · restaurar falló (rc ${rc}): $(tail -8 "$T/o5")"; fi
grep -q "^paquete=${NOMBRE}$" "$T/marcas/respaldo-restaurado" 2>/dev/null \
  && ok "5 · marca respaldo-restaurado" || mal "5 · sin la marca respaldo-restaurado"
for t in public.productos public.clientes public.pedidos auth.users; do
  a=$(cuenta "$DB" "select count(*) from ${t}"); b=$(cuenta "$DB_DESTINO" "select count(*) from ${t}")
  [ "$a" = "$b" ] && ok "5 · ${t}: ${a} filas en las dos" || mal "5 · ${t}: origen ${a}, destino ${b}"
done
# storage.objects solo de los cuatro depósitos: el depósito ${DEP} se llenó DESPUÉS del volcado.
CUATRO="select count(*) from storage.objects where bucket_id in ('comprobantes', 'reembolsos', 'devoluciones', 'productos')"
a=$(cuenta "$DB" "$CUATRO"); b=$(cuenta "$DB_DESTINO" "$CUATRO")
[ "$a" = "$b" ] && ok "5 · storage.objects de los cuatro depósitos: ${a} en los dos" || mal "5 · storage.objects: origen ${a}, destino ${b}"
# Enmienda R2: compara con todas las tareas pausadas y luego vuelve a activar las que venían activas; así el
# «restaurar» de verdad ya no puede salir con 4 al azar porque una tarea corrió mientras se comparaba.
contiene "$T/o5" "tareas restauradas, las mismas del inventario; 0 activas." \
  && ok "5 · pg_cron: comparó con todas las tareas pausadas" || mal "5 · sin «pg_cron: … 0 activas.» (debe comparar con las tareas pausadas)"
ACT=$(cuenta "$DB" "select count(*) from cron.job where active")
contiene "$T/o5" "pg_cron: volví a activar ${ACT} tareas, las que el respaldo traía activas;" \
  && ok "5 · pg_cron: volvió a activar las ${ACT} activas de la pila local" || mal "5 · sin «pg_cron: volví a activar ${ACT} tareas…»"
TAREAS="select string_agg(jobname || '|' || schedule || '|' || command || '|' || active, E'\n' order by jobname) from cron.job"
[ "$(cuenta "$DB" "$TAREAS")" = "$(cuenta "$DB_DESTINO" "$TAREAS")" ] \
  && ok "5 · pg_cron: mismas tareas (nombre, horario, comando y activa)" || mal "5 · pg_cron: las tareas del destino no son las de la pila local"
contiene "$T/o5" "select vault.create_secret('<valor>', '${VAULT}');" \
  && ok "5 · aviso de Vault con el nombre del secreto" || mal "5 · sin el aviso de Vault para ${VAULT}"
if contiene "$T/o5" "$VALOR_VAULT"; then mal "5 · la salida trae el valor del secreto"; else ok "5 · la salida no trae el valor del secreto"; fi
[ "$(cuenta "$DB_DESTINO" "select count(*) from vault.secrets")" = 0 ] \
  && ok "5 · el Vault del destino quedó vacío (los valores no viajan)" || mal "5 · el Vault del destino tiene secretos"
# El camino que más imprime (Vault, el recuadro de RESTAURAR, pg_cron): tampoco trae claves ni la frase.
if contiene "$T/o5" "$KEY" || contiene "$T/o5" "$DKEY" || contiene "$T/o5" "$FRASE"; then mal "5 · la salida trae una clave o la frase"
else ok "5 · la salida no trae claves ni la frase"; fi

correr "$T/o6" "${DEST[@]}" CONFIRMAR_LOCAL=RESTAURAR -- restaurar; rc=$?
[ "$rc" != 0 ] && contiene "$T/o6" "la base destino no está vacía" \
  && ok "6 · segundo restaurar: ALTO (no está vacía)" || mal "6 · no se detuvo (rc ${rc}): $(tail -4 "$T/o6")"

# ── 7 ──────────────────────────────────────────────────────────────────────────
prueba "7 · limpieza"
bash "${WT}/scripts/respaldo/pila-temporal.sh" bajar "$T/destino" >"$T/o7" 2>&1
{ libre 54341 && libre 54342; } && ok "la pila destino quedó abajo" || mal "la pila destino sigue arriba: $(tail -3 "$T/o7")"
[ "$(js borrar-deposito.mjs 2>&1)" = borrado ] && ok "el depósito ${DEP} quedó borrado" || mal "el depósito ${DEP} sigue"

echo; echo "Resultado: $((N - FALLAS)) de ${N} bien."
[ "$FALLAS" = 0 ]
```

Luego: `chmod +x /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh && bash -n /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh`

- [ ] **Step 2: Correrlo y ver que falla**

Run: `bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh`
Expected: FAIL, sale con 1 y dice `Falta /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh`.

- [ ] **Step 3: Escribir `fijar-respaldo.py`**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/fijar-respaldo.py`:

```python
#!/usr/bin/env python3
"""fijar-respaldo.py · Fija en .superpowers/prod/respaldo/ las copias que usa restaurar-respaldo.sh (Parte 3)
y pone sus huellas SHA-256 en la línea HUELLAS de ese script.
  python3 fijar-respaldo.py fijar     copia desde la rama (todo en commit) y reescribe HUELLAS y ORIGEN.txt
  python3 fijar-respaldo.py revisar   dice si alguna copia o huella ya no es igual a la rama (sale con 1)
"""
import hashlib
import re
import shutil
import subprocess
import sys
from pathlib import Path

RAIZ = Path("/Users/charlycn/Desktop/Proyectos/saskesitashop")
WT = RAIZ / ".worktrees/fase7a"
SP = RAIZ / ".superpowers"
DEST = SP / "prod/respaldo"
SCRIPT = SP / "scripts/restaurar-respaldo.sh"
ORIGENES = {
    "respaldar-archivos.mjs": "scripts/respaldar-archivos.mjs",
    "inventario.mjs": "scripts/respaldo/inventario.mjs",
    "restaurar-base.sh": "scripts/respaldo/restaurar-base.sh",
    "consulta-extras.sql": "scripts/respaldo/consulta-extras.sql",
    "pila-temporal.sh": "scripts/respaldo/pila-temporal.sh",
    "pila-restaurar.toml": "scripts/respaldo/pila-restaurar.toml",
    "invariantes_pedido_confiable.sql": "saskesita/supabase/snippets/invariantes_pedido_confiable.sql",
}
PATRON = re.compile(r'^HUELLAS="[^"]*"   # lo llena fijar-respaldo\.py$', re.M)


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(WT), *args], check=True, capture_output=True, text=True).stdout.strip()


def main() -> None:
    modo = sys.argv[1] if len(sys.argv) > 1 else "revisar"
    if modo not in ("fijar", "revisar"):
        sys.exit("uso: fijar-respaldo.py fijar|revisar")
    texto = SCRIPT.read_text(encoding="utf-8")
    if len(PATRON.findall(texto)) != 1:
        sys.exit(f'{SCRIPT.name}: no encontré una sola línea HUELLAS="…"   # lo llena fijar-respaldo.py')
    problemas = 0
    lineas, origen = [], []
    for nombre, ruta in ORIGENES.items():
        src = WT / ruta
        if not src.is_file():
            sys.exit(f"no existe {ruta} en la rama")
        if git("status", "--porcelain", "--", ruta):
            if modo == "fijar":
                sys.exit(f"{ruta} tiene cambios sin commit: haz el commit antes de fijar.")
            print(f"sin commit {ruta}")
            problemas += 1
        commit = git("log", "-1", "--format=%H", "--", ruta)
        if not commit:
            sys.exit(f"{ruta} no tiene commits en la rama.")
        dst = DEST / nombre
        if modo == "fijar":
            DEST.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
        elif not dst.is_file() or sha(dst) != sha(src):
            print(f"distinta {nombre} (la copia fijada no es igual a {ruta})")
            problemas += 1
        lineas.append(f"{nombre}|{sha(src)}")
        origen.append(f"{nombre}  {ruta}  {commit}")
    nuevo = 'HUELLAS="' + "\n".join(lineas) + '"   # lo llena fijar-respaldo.py'
    if modo == "fijar":
        SCRIPT.write_text(PATRON.sub(lambda _m: nuevo, texto), encoding="utf-8")
        (DEST / "ORIGEN.txt").write_text("\n".join(origen) + "\n", encoding="utf-8")
        print(f"Fijé {len(lineas)} copias en {DEST} y sus huellas en {SCRIPT.name}.")
        return
    if PATRON.search(texto).group(0) != nuevo:
        print(f"las huellas de {SCRIPT.name} no son las de la rama")
        problemas += 1
    print("Copias y huellas iguales a la rama." if problemas == 0 else f"{problemas} problemas.")
    sys.exit(1 if problemas else 0)


main()
```

- [ ] **Step 4: Escribir `restaurar-respaldo.sh`**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh` (bash 3.2: sin arreglos asociativos ni `${v,,}`):

```bash
#!/bin/bash
# restaurar-respaldo.sh · Revisa o restaura el respaldo diario de la tienda web (Parte 3).
# Runbook: docs/runbooks/respaldo.md («Revisar un respaldo en tu Mac» y «Restaurar de verdad»).
#
#   bash restaurar-respaldo.sh [revisar] [AAAA-MM-DD-HHMM]      (sin argumentos: revisar el más reciente)
#       Baja el respaldo (el más reciente, o el de esa fecha y hora UTC) del proyecto «saskesita-respaldos», lo
#       descifra en una carpeta temporal, levanta en tu Mac una Supabase de prueba VACÍA (Docker, puertos
#       54340–54349), restaura ahí la base y los archivos, compara todo con el inventario del respaldo, imprime
#       cifras y baja la Supabase de prueba. No toca la tienda web ni el respaldo.
#   bash restaurar-respaldo.sh restaurar [AAAA-MM-DD-HHMM]
#       Lo mismo, pero hacia un proyecto de Supabase NUEVO y vacío (el día que de verdad haga falta). Pide
#       escribir RESTAURAR y al final dice lo que hay que hacer a mano.
#   bash restaurar-respaldo.sh estado      las marcas (respaldo-revisado, respaldo-restaurado)
#   bash restaurar-respaldo.sh ayuda
#
# Usa copias fijadas (huella SHA-256 en HUELLAS) de los scripts de la rama, en .superpowers/prod/respaldo/ (las
# pone fijar-respaldo.py). Las claves y la contraseña de los respaldos se leen sin eco y viajan por el entorno.
#
# Ensayo local (solo para las pruebas de Claude: pruebas/probar-restaurar-respaldo.sh): DESTINO=local con
# RESPALDO_URL_LOCAL, RESPALDO_KEY_LOCAL, RESPALDO_DEPOSITO_LOCAL, CLAVE_CIFRADO_LOCAL y NODE_MODULES_LOCAL; para
# «restaurar», además DB_URL_LOCAL, DESTINO_URL_LOCAL, DESTINO_KEY_LOCAL y CONFIRMAR_LOCAL (la respuesta a
# «RESTAURAR»). Nunca acepta los puertos de las pilas de trabajo (54321/54322, 54331/54332, 55321/55322).
if [ $# -eq 0 ]; then set -- revisar; fi   # el diseño: «revisar» es el modo por omisión
ID="respaldo"
TITULO="Respaldo diario: revisar o restaurar"
RUNBOOK="docs/runbooks/respaldo.md"
RESPALDO_PROD="${HOME}/Desktop"   # lib-prod.sh la pide; este script no deja respaldos en ninguna carpeta
HUELLAS=""   # lo llena fijar-respaldo.py
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"

if [ "$MODO" = produccion ]; then
  # Nada automático fuera del ensayo local.
  unset RESPALDO_URL_LOCAL RESPALDO_KEY_LOCAL RESPALDO_DEPOSITO_LOCAL DESTINO_URL_LOCAL DESTINO_KEY_LOCAL
fi
COPIAS="${TMP}/copias"
FIJADOS="respaldar-archivos.mjs inventario.mjs restaurar-base.sh consulta-extras.sql pila-temporal.sh pila-restaurar.toml invariantes_pedido_confiable.sql"
PUERTOS_DE_TRABAJO="54321 54322 54331 54332 55321 55322"
R_URL=""; R_KEY=""; R_DEP="respaldos"; FRASE=""; D_URL=""; D_KEY=""; NODO=""; PAQUETE=""; PILA=""

tapar() {   # tapar "texto"  -> sin cadenas de conexión ni las claves de este script
  local t; t=$(ocultar "$1")
  if [ -n "$R_KEY" ]; then t=${t//"$R_KEY"/<oculto>}; fi
  if [ -n "$D_KEY" ]; then t=${t//"$D_KEY"/<oculto>}; fi
  if [ -n "$FRASE" ]; then t=${t//"$FRASE"/<oculto>}; fi
  printf '%s' "$t"
}
ref_de() { local h=${1#*://}; h=${h%%/*}; printf '%s' "${h%%.*}"; }   # https://REF.supabase.co -> REF

herramientas() {
  paso "Herramientas"
  NODO=$(node22) || alto "necesito Node 22 o más reciente y no lo encontré. Instálalo con: brew install node   y vuelve a correr."
  command -v gpg >/dev/null || alto "no encuentro gpg. Instálalo con: brew install gnupg   y vuelve a correr."
  command -v psql >/dev/null || alto "no encuentro psql. Instálalo con: brew install libpq   y vuelve a correr."
  bien "Node $("$NODO" --version), gpg y psql"
}
herramientas_pila() {
  command -v supabase >/dev/null || alto "no encuentro la CLI de Supabase. Instálala con: brew install supabase/tap/supabase"
  docker info >/dev/null 2>&1 || alto "Docker no está abierto (la Supabase de prueba corre en Docker). Abre Docker Desktop, espera a que diga «running» y vuelve a correr."
  bien "CLI de Supabase $(supabase --version 2>/dev/null | head -1) y Docker abierto"
}
preparar_copias() {
  local n
  mkdir -p "$COPIAS"
  for n in $FIJADOS; do
    [ -f "${PROD}/${n}" ] || alto "no encuentro la copia fijada ${PROD}/${n}. Avísale a Claude."
    cp "${PROD}/${n}" "${COPIAS}/${n}"
    verificar_huella "${COPIAS}/${n}"
  done
  bien "Copias fijadas revisadas (huella SHA-256)."
}
preparar_js() {
  if [ "$MODO" = local ] && [ -n "${NODE_MODULES_LOCAL:-}" ]; then
    ln -s "$NODE_MODULES_LOCAL" "${COPIAS}/node_modules"
  else
    echo "… instalando @supabase/supabase-js@${SUPABASE_JS} en una carpeta temporal (fuera del repositorio)"
    ( cd "$COPIAS" && echo '{"private": true}' >package.json \
      && env -u PGPASSWORD -u PGUSER -u PGHOST -u PGPORT -u PGDATABASE -u PGSSLMODE PATH="$(dirname "$NODO"):$PATH" \
         npm install --ignore-scripts --no-save --no-audit --no-fund --silent "@supabase/supabase-js@${SUPABASE_JS}" ) \
      >"${TMP}/npm.log" 2>&1 || alto "npm no pudo instalar @supabase/supabase-js: $(tail -3 "${TMP}/npm.log")"
  fi
}
pedir_respaldo() {
  paso "Proyecto de respaldos"
  if [ "$MODO" = local ]; then
    R_URL=${RESPALDO_URL_LOCAL:-}; R_KEY=${RESPALDO_KEY_LOCAL:-}; R_DEP=${RESPALDO_DEPOSITO_LOCAL:-respaldos}
    FRASE=${CLAVE_CIFRADO_LOCAL:-}
    [ -n "$R_URL" ] && [ -n "$R_KEY" ] && [ -n "$FRASE" ] \
      || alto "con DESTINO=local hacen falta RESPALDO_URL_LOCAL, RESPALDO_KEY_LOCAL y CLAVE_CIFRADO_LOCAL."
    case "$R_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) alto "con DESTINO=local el respaldo debe estar en 127.0.0.1." ;; esac
  else
    cat <<EOF
Necesito tres datos del proyecto «saskesita-respaldos» (NO el de la tienda web):
 1. Abre https://supabase.com/dashboard/projects y entra a «saskesita-respaldos».
 2. Su Project URL es https://<referencia>.supabase.co: la referencia es lo que sigue a /project/ en la
    dirección del navegador.
 3. Su clave «service_role» está en Project Settings → API Keys (pestaña «Legacy»; o una «Secret key» sb_secret_…).
 4. Ten a la mano la contraseña de los respaldos (BACKUP_PASS, la de tu gestor de contraseñas).
EOF
    leer_linea R_URL 'Pega la Project URL de «saskesita-respaldos» y pulsa Enter: '
    R_URL=$(printf '%s' "$R_URL" | tr -d '\r\n '); R_URL=${R_URL%/}
    case "$R_URL" in https://*.supabase.co) ;; *) alto "eso no parece una Project URL (https://….supabase.co)." ;; esac
    [ "$(ref_de "$R_URL")" != "$PROYECTO" ] || alto "esa es la URL de la tienda web, no la de «saskesita-respaldos»."
    leer_oculto R_KEY 'Pega la clave service_role de «saskesita-respaldos» y pulsa Enter (no se verá nada): ' || alto "no pude leer la clave."
    [ -n "$R_KEY" ] || alto "no pegaste la clave."
    leer_oculto FRASE 'Escribe la contraseña de los respaldos (BACKUP_PASS) y pulsa Enter (no se verá nada): ' || alto "no pude leer la contraseña."
    [ ${#FRASE} -ge 12 ] || alto "esa contraseña tiene menos de 12 caracteres: no es la de los respaldos."
  fi
  bien "Datos del proyecto de respaldos listos (la clave y la contraseña no se muestran)."
}
correr_js() {   # correr_js ORDEN [ARGS…]   -> muestra la salida tapada; devuelve el código de node
  local rc=0
  ( cd "$COPIAS" && env -u PGPASSWORD -u PGUSER -u PGHOST -u PGPORT -u PGDATABASE -u PGSSLMODE \
      RESPALDO_URL="$R_URL" RESPALDO_KEY="$R_KEY" RESPALDO_DEPOSITO="$R_DEP" BACKUP_PASS="$FRASE" \
      RESTAURAR_URL="$D_URL" RESTAURAR_KEY="$D_KEY" "$NODO" respaldar-archivos.mjs "$@" ) >"${TMP}/js.log" 2>&1 || rc=$?
  tapar "$(cat "${TMP}/js.log")" | sed 's/^/    /'; echo
  return $rc
}
bajar_y_abrir() {   # bajar_y_abrir NOMBRE|ultimo
  local f
  paso "Bajar y descifrar el respaldo"
  mkdir -p "${TMP}/paquete" "${TMP}/base"
  correr_js bajar-base "$1" "${TMP}/paquete" || alto "no pude bajar el respaldo «$1» (arriba dice por qué)."
  PAQUETE=$(cat "${TMP}/paquete/nombre.txt")
  printf '%s' "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 \
      -d "${TMP}/paquete/paquete.tar.gz.gpg" 2>"$ERR" | tar xzf - -C "${TMP}/base" 2>>"$ERR" \
    || alto "no pude descifrar o abrir el paquete ${PAQUETE}: ¿es la contraseña de los respaldos (BACKUP_PASS)?"
  for f in roles.sql schema.sql extras.sql data.sql manifiesto.json; do
    [ -f "${TMP}/base/${f}" ] || alto "el paquete ${PAQUETE} no trae ${f}."
  done
  bien "Paquete ${PAQUETE} descifrado en una carpeta temporal (se borra al terminar)."
}
bajar_pila() {
  if [ -n "$PILA" ]; then
    if bash "${COPIAS}/pila-temporal.sh" bajar "$PILA" >"${TMP}/bajar.log" 2>&1; then
      echo "🧹 Bajé la Supabase de prueba (y borré sus datos)."
    else
      echo "⚠️  No pude bajar la Supabase de prueba: $(tail -2 "${TMP}/bajar.log"). Bájala con: supabase stop --project-id saskesita-restaurar --no-backup" >&2
    fi
    PILA=""
  fi
}
cargar_pila() {
  paso "Supabase de prueba en tu Mac (vacía; puertos 54340–54349)"
  herramientas_pila
  PILA="${TMP}/pila"
  GANCHO_SALIDA=bajar_pila
  bash "${COPIAS}/pila-temporal.sh" levantar "$PILA" >"${TMP}/pila.log" 2>&1 \
    || alto "no pude levantar la Supabase de prueba: $(tail -3 "${TMP}/pila.log")"
  sed 's/^/    /' "${TMP}/pila.log"
  D_URL=$(sed -n 's/^RESTAURAR_URL=//p' "${PILA}/pila.env")
  D_KEY=$(sed -n 's/^RESTAURAR_KEY=//p' "${PILA}/pila.env")
  export PGHOST=127.0.0.1 PGPORT=54342 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres PGSSLMODE=disable
}
restaurar_base() {   # restaurar_base [--pausar-cron]
  local rc=0 cron="" activas=""
  paso "Restaurar la base y compararla con el inventario"
  INVARIANTES="${COPIAS}/invariantes_pedido_confiable.sql" PATH="$(dirname "$NODO"):$PATH" \
    bash "${COPIAS}/restaurar-base.sh" "${TMP}/base" ${1+"$1"} >"${TMP}/base.log" 2>&1 || rc=$?
  tapar "$(cat "${TMP}/base.log")" | sed 's/^/    /'; echo
  case "$rc" in
    0) bien "La base cuadra con el inventario del paquete ${PAQUETE}." ;;
    5) ojo "La base cuadra, pero las invariantes I1–I9 no salen vacías: así estaban los datos cuando se hizo el respaldo. Mándale a Claude las líneas «Invariantes» de arriba." ;;
    3) alto "el destino es de una versión de Supabase más vieja que la del respaldo (le faltan columnas de auth o storage). No se restauró nada." ;;
    4) alto "la base restaurada NO cuadra con el inventario (arriba dice qué; las tareas de pg_cron se quedaron pausadas). No sigas con los archivos: mándale a Claude lo de arriba." ;;
    *) # Enmienda R2: si falló después del commit (al comparar), la base ya está restaurada y con las tareas pausadas.
       if grep -qF 'Base restaurada en una sola transacción' "${TMP}/base.log"; then
         alto "la base SÍ quedó restaurada, pero no se pudo terminar de compararla con el inventario (código ${rc}; arriba dice por qué) y las tareas de pg_cron se quedaron pausadas. No sigas con los archivos ni actives las tareas: mándale a Claude lo de arriba."
       fi
       alto "la restauración de la base falló (código ${rc}; arriba dice por qué)." ;;
  esac
  cron=$(sed -n 's/^pg_cron: \([0-9]*\) tareas restauradas, las mismas del inventario; \([0-9]*\) activas\.$/\1 tareas de pg_cron restauradas, las mismas del inventario (\2 activas al compararlas)/p' "${TMP}/base.log")
  if [ -n "$cron" ]; then bien "${cron}."; else ojo "no vi cuántas tareas de pg_cron se restauraron (arriba dice por qué)."; fi
  if [ "${1:-}" != "--pausar-cron" ]; then
    # Enmienda R2: ya comparada la base, restaurar-base.sh vuelve a activar las que estaban activas en la tienda
    # (o dice que el respaldo no trae tareas).
    activas=$(sed -n \
      -e 's/^pg_cron: volví a activar \([0-9]*\) tareas, las que el respaldo traía activas; \([0-9]*\) siguen pausadas, como venían\.$/Volví a activar \1 tareas de pg_cron (las que estaban activas en la tienda); \2 siguen pausadas, como venían/p' \
      -e 's/^pg_cron: el respaldo no trae tareas; no hay nada que volver a activar\.$/El respaldo no trae tareas de pg_cron: no hay nada que volver a activar/p' \
      "${TMP}/base.log")
    if [ -n "$activas" ]; then bien "${activas}."
    else ojo "las tareas de pg_cron se quedaron PAUSADAS (arriba dice por qué). La base y los archivos sí se restauran; no actives las tareas por tu cuenta: avísale a Claude."; fi
  fi
}
restaurar_archivos() {
  paso "Restaurar los archivos y leerlos de vuelta"
  correr_js restaurar "${TMP}/base/manifiesto.json" || alto "no se pudieron restaurar los archivos (arriba dice por qué)."
  grep -q '^Archivos: ' "${TMP}/js.log" || alto "no vi la línea «Archivos: …» de la restauración de archivos."
  bien "Archivos restaurados y leídos de vuelta."
}
pedir_destino() {
  local p puerto n
  paso "Proyecto destino (NUEVO y vacío)"
  if [ "$MODO" = local ]; then
    [ -n "${DB_URL_LOCAL:-}" ] && [ -n "${DESTINO_URL_LOCAL:-}" ] && [ -n "${DESTINO_KEY_LOCAL:-}" ] \
      || alto "con DESTINO=local hacen falta DB_URL_LOCAL, DESTINO_URL_LOCAL y DESTINO_KEY_LOCAL."
    URI_PEGADO=$DB_URL_LOCAL
    partir_uri "$URI_PEGADO"
    case "$PGHOST" in localhost|127.0.0.1) ;; *) alto "con DESTINO=local solo acepto una base en 127.0.0.1." ;; esac
    D_URL=$DESTINO_URL_LOCAL; D_KEY=$DESTINO_KEY_LOCAL
    case "$D_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) alto "con DESTINO=local la API destino debe estar en 127.0.0.1." ;; esac
    puerto=${D_URL##*:}; puerto=${puerto%%/*}
    for p in $PUERTOS_DE_TRABAJO; do
      if [ "$PGPORT" = "$p" ] || [ "$puerto" = "$p" ]; then
        alto "el puerto ${p} es de una pila de trabajo (la de la tienda web o la de otro proyecto): ahí no se restaura."
      fi
    done
    [ -n "$CLAVE" ] || CLAVE=postgres
    [ -n "$PGSSLMODE" ] || PGSSLMODE=disable
  else
    { stty -echo </dev/tty; } 2>/dev/null || true
    cat <<EOF
Ahora el proyecto de Supabase NUEVO donde va la tienda web restaurada (debe estar vacío):
 1. Abre https://supabase.com/dashboard/projects y entra al proyecto nuevo.
 2. Botón «Connect» de arriba → «Connection String» → «Session pooler»: copia el URI (empieza con postgresql://).
    Déjalo con [YOUR-PASSWORD] tal cual: te pido la contraseña aparte.
 3. Su Project URL es https://<referencia>.supabase.co (la referencia es lo que sigue a /project/ en la dirección).
 4. Su clave «service_role» está en Project Settings → API Keys.
EOF
    leer_oculto URI_PEGADO 'Pega el URI y pulsa Enter (no se verá nada al pegar; es normal): ' || alto "no pude leer lo que pegaste."
    partir_uri "$URI_PEGADO"
    case "$PGHOST" in localhost|127.0.0.1) alto "esa cadena apunta a tu computadora, no a un proyecto de Supabase." ;; esac
    [ "$PGPORT" != 6543 ] || alto "pegaste el URI de «Transaction pooler» (puerto 6543). Copia el de «Session pooler» (puerto 5432)."
    case "$URI" in *"$(ref_de "$R_URL")"*) alto "esa base es la del proyecto de respaldos: ahí no se restaura." ;; esac
    if [ -z "$CLAVE" ] || [ "$CLAVE" = "[YOUR-PASSWORD]" ]; then
      leer_oculto CLAVE 'Escribe o pega la contraseña de la base del proyecto nuevo y pulsa Enter (no se verá nada): ' \
        || alto "no pude leer la contraseña."
      [ -n "$CLAVE" ] || alto "no escribiste la contraseña."
    fi
    [ -n "$PGSSLMODE" ] || PGSSLMODE=require
    leer_linea D_URL 'Pega la Project URL del proyecto nuevo y pulsa Enter: '
    D_URL=$(printf '%s' "$D_URL" | tr -d '\r\n '); D_URL=${D_URL%/}
    case "$D_URL" in https://*.supabase.co) ;; *) alto "eso no parece una Project URL (https://….supabase.co)." ;; esac
    case "$URI" in *"$(ref_de "$D_URL")"*) ;; *) alto "el URI de la base y la Project URL no son del mismo proyecto." ;; esac
    leer_oculto D_KEY 'Pega la clave service_role del proyecto nuevo y pulsa Enter (no se verá nada): ' || alto "no pude leer la clave."
    [ -n "$D_KEY" ] || alto "no pegaste la clave."
    if [ "$(ref_de "$D_URL")" = "$PROYECTO" ]; then
      preguntar_seguir "el destino es el proyecto de la tienda web (${PROYECTO}). Solo tiene sentido si su base quedó VACÍA; si tiene datos, el script se va a detener."
    fi
  fi
  [ "$D_URL" != "$R_URL" ] || alto "el destino es el proyecto de respaldos: ahí no se restaura."
  export PGHOST PGPORT PGUSER PGDATABASE PGSSLMODE
  export PGPASSWORD="$CLAVE"
  unset PGSERVICE PGSERVICEFILE PGOPTIONS
  n=$(psql -X -q -A -t -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" \
        -c "select count(*) from pg_catalog.pg_tables where schemaname = 'public'" 2>"$ERR") \
    || alto "no me pude conectar a la base destino. $(pista)"
  [ "$n" = 0 ] || alto "la base destino no está vacía (public tiene ${n} tablas). Solo se restaura en un proyecto nuevo, sin nada."
  bien "Base destino en ${PGHOST} (puerto ${PGPORT}): vacía. La contraseña no se muestra."
}
confirmar_restaurar() {
  local RESP=""
  cat <<EOF

  ############################################################
  ##   RESTAURAR el respaldo ${PAQUETE}
  ##   en la base ${PGHOST} (puerto ${PGPORT})
  ##   y en la API ${D_URL}
  ############################################################
Se van a crear las tablas, cargar los datos y subir los archivos del respaldo en ese proyecto.
La base va en una sola transacción: si algo falla, queda como estaba (vacía).
EOF
  if [ "$MODO" = local ] && [ -n "${CONFIRMAR_LOCAL:-}" ]; then
    RESP=$CONFIRMAR_LOCAL; echo "(ensayo local: respuesta automática «${RESP}»)"
  else
    leer_linea RESP 'Para seguir escribe RESTAURAR (en mayúsculas) y pulsa Enter. Cualquier otra cosa cancela: '
  fi
  [ "$RESP" = "RESTAURAR" ] || alto "cancelaste (no escribiste RESTAURAR). No se cambió nada."
}
despues_de_restaurar() {
  cat <<EOF

Lo que el respaldo NO trae y hay que hacer a mano (docs/runbooks/respaldo.md, «Después de restaurar»):
 • Los secretos de Vault (saskesita_url_avisos y saskesita_cron_secret): arriba, en «Vault: …», están los
   comandos exactos para crearlos en el SQL Editor del proyecto nuevo y de dónde sale cada valor. Hasta
   crearlos, los avisos automáticos no salen.
 • Las tareas de pg_cron: si arriba dice «Volví a activar…» (o que el respaldo no trae tareas), NO hay que
   tocarlas (se restauraron pausadas, se compararon con el inventario y volvieron a activarse las que estaban
   activas). Si dice que se quedaron pausadas, avísale a Claude antes de activarlas.
 • La configuración de Auth (URL del sitio, redirecciones, correo SMTP y plantillas).
 • En Vercel: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY del
   proyecto nuevo, y volver a publicar.
 • En GitHub: SUPABASE_DB_URL, PROD_SUPABASE_URL y PROD_SUPABASE_SERVICE_ROLE_KEY del proyecto nuevo (el
   respaldo diario).
 • El historial de migraciones no viaja: avísale a Claude antes de la próxima migración.
EOF
}
nombre_valido() {
  case "$1" in
    ultimo|[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9][0-9][0-9]) ;;
    *) alto "«$1» no es un nombre de respaldo: usa AAAA-MM-DD-HHMM (hora UTC, p. ej. 2026-12-23-0800) o nada para el más reciente." ;;
  esac
}

cmd_revisar() {
  nombre_valido "$1"
  echo "Revisar el respaldo «$1»: se restaura en una Supabase de prueba en tu Mac. No toca la tienda web ni el respaldo."
  herramientas; preparar_copias; preparar_js; pedir_respaldo; bajar_y_abrir "$1"
  cargar_pila
  restaurar_base --pausar-cron
  restaurar_archivos
  bajar_pila; GANCHO_SALIDA=""
  marca respaldo-revisado "paquete=${PAQUETE}"
  echo; bien "El respaldo ${PAQUETE} se restauró completo en una Supabase de prueba y cuadra con su inventario. No se tocó la tienda web ni el respaldo."
}
cmd_restaurar() {
  nombre_valido "$1"
  herramientas; preparar_copias; preparar_js; pedir_respaldo; pedir_destino; bajar_y_abrir "$1"
  confirmar_restaurar
  restaurar_base
  restaurar_archivos
  marca respaldo-restaurado "paquete=${PAQUETE}" "api=${D_URL}"
  echo; bien "El respaldo ${PAQUETE} quedó restaurado en el proyecto nuevo y cuadra con su inventario."
  despues_de_restaurar
}
cmd_ayuda() {
  cat <<EOF
${TITULO}   (runbook: ${RUNBOOK})
  bash ${YO} revisar [AAAA-MM-DD-HHMM]     restaura el respaldo en una Supabase de prueba en tu Mac y lo compara
  bash ${YO} restaurar [AAAA-MM-DD-HHMM]   lo restaura en un proyecto de Supabase NUEVO y vacío (pide RESTAURAR)
  bash ${YO} estado                        las marcas
Sin fecha usa el respaldo más reciente. Necesitas Docker abierto (para «revisar»), la Project URL y la clave
service_role de «saskesita-respaldos» y la contraseña de los respaldos (BACKUP_PASS).
EOF
}

case "$1" in
  revisar)         cmd_revisar "${2:-ultimo}" ;;
  restaurar)       cmd_restaurar "${2:-ultimo}" ;;
  estado)          mostrar_marcas ;;
  ayuda|-h|--help) cmd_ayuda ;;
  *)               echo "No conozco «$1»." >&2; cmd_ayuda; exit 1 ;;
esac
```

Luego: `chmod +x /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh && bash -n /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh && /bin/bash --version | head -1` (el `bash` de macOS es 3.2: el script debe pasar `bash -n` con él).

- [ ] **Step 5: Fijar las copias y sus huellas**

Las Tareas 1–9 ya están en commit en `.worktrees/fase7a` (si no, `fijar` se niega). Correr:

```bash
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/fijar-respaldo.py fijar
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/fijar-respaldo.py revisar
grep -c '|' /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh
```

Expected: `Fijé 7 copias en …/.superpowers/prod/respaldo y sus huellas en restaurar-respaldo.sh.`, luego `Copias y huellas iguales a la rama.` (sale con 0). El `grep -c` cuenta líneas con `|` (las 7 huellas y otras del script): debe ser mayor que 7. `bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh ayuda` imprime la ayuda sin pedir nada.

- [ ] **Step 6: Correr el arnés y ver que pasa**

Run (en segundo plano: levanta la pila temporal tres veces; hasta 20 minutos): `bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh`
Expected: todas las líneas con `✓` y al final `Resultado: N de N bien.` (sale con 0). El «restaurar» de verdad (la prueba 5, sin `--pausar-cron`) ya no puede salir con 4 al azar por pg_cron (Enmienda R2): `restaurar-base.sh` compara con todas las tareas pausadas y solo después vuelve a activar las que venían activas. Si la prueba 5 sale con 4, algo de verdad no cuadra: mira qué tabla o qué tarea dice el `✗` (no la repitas esperando otra hora). Al terminar, el secreto `arnes_vault_…` ya no está en el Vault de la pila local (`select count(*) from vault.secrets` → `0`) y `cron.job` sigue con sus 5 tareas activas. Si la prueba 1 da salida 3 de `restaurar-base.sh` (faltan columnas de `auth`/`storage`), la CLI de la Mac (`/opt/homebrew/bin/supabase`) es más vieja que la que hizo el volcado: anota su versión y avísale al orquestador (no la actualices sin preguntar). Si Docker deja de responder (`docker info` no vuelve en 1 minuto), detén el arnés, no reinicies Docker por tu cuenta y avísale al orquestador.

- [ ] **Step 7: Sin commit**

Los cuatro archivos y `prod/respaldo/` están fuera de git (`.superpowers/` está en `.git/info/exclude`). Comprobar: `git -C /Users/charlycn/Desktop/Proyectos/saskesitashop check-ignore -q .superpowers/scripts/restaurar-respaldo.sh && echo fuera-de-git` → `fuera-de-git`. Cada vez que cambie uno de los 7 orígenes en la rama: commit, `fijar-respaldo.py fijar` y volver a correr el arnés.

---

### Task 13: Runbook del respaldo y la fila de la prueba que corre sola

> **Enmienda M (cierre, 2026-12-24).** La revisión de esta tarea encontró cuatro frases del runbook que no dicen lo que de verdad pasa, ya corregidas en el texto de abajo (y en `docs/runbooks/respaldo.md`, `296090c`): (1) «Después de restaurar» decía que el panel muestra la incidencia `FALTAN_SECRETOS_VAULT`; no la muestra por su nombre: `alertas_panel()` (solo la versión de la 0036) avisa «Hay correos sin enviar desde hace más de 30 minutos.» y `salud_procesos()` no la llama ninguna página; ahora lo dice así, con la consulta a `public.procesos_incidencias` que lo confirma. (2) Con «saskesita-respaldos» pausado o su clave mal, el primer paso en rojo es «Archivos de los cuatro depósitos…» (`archivos` llama antes a `asegurarDeposito` y falla con «no pude revisar el depósito «respaldos»»), no «Subir…»: ese punto ahora lo dice, con el aviso amarillo de «Pulso…». (3) En «Subir…», también el espacio lleno (1 GiB) y «si no es eso, avísale a Claude». (4) El aviso de los 800 MiB sale en amarillo en «Limpiar…» y no deja la corrida en rojo (GitHub no manda correo por él); hacerlo notar es otro cambio (Tarea 5 o 10), no de este runbook. Además, «Restaurar de verdad» avisa que el plan gratis no deja un tercer proyecto si el de la tienda sigue en pie (nunca pausar ni borrar «saskesita-respaldos») y «Revisar los secretos…» nombra el puerto 6543 (Tarea 10, Enmienda M). La prueba nueva del runbook va al final del bloque de abajo.

**Files:**
- Create: `docs/runbooks/respaldo.md`
- Modify: `saskesita/tests/README.md` (tabla «Pruebas que corren solas (fase 3)»: una fila al final)

**Interfaces:**
- Consumes: los nombres exactos de las Tareas 1–12 (workflows, pasos, secretos, salidas 3/4/5, `restaurar-respaldo.sh revisar|restaurar`) y las Enmiendas R y R2: las tareas de pg_cron se restauran solas (pausadas mientras se compara; en la restauración de verdad, si cuadra, vuelven a activarse las que estaban activas; si no, se quedan pausadas); los 2 secretos de Vault se crean a mano (comandos exactos, sin valores).
- Produces: `docs/runbooks/respaldo.md` con las secciones `## Qué se respalda, dónde y cuándo`, `## Cómo te enteras si algo falla`, `## Los secretos`, `## Si «Respaldo diario» sale en rojo`, `## Si «Probar restauración» sale en rojo`, `## Revisar un respaldo en tu Mac`, `## Restaurar de verdad`, `## Después de restaurar`, `## Límites del plan gratis`, `## Riesgos aceptados`, `## Aviso de privacidad` (las cita `restaurar-respaldo.sh` y la matriz, Tarea 14).

- [ ] **Step 1: Escribir la prueba que falla**

En `saskesita/tests/unit/respaldo-workflow.test.ts`, al final:

```ts
describe("Unit · runbook del respaldo (docs/runbooks/respaldo.md)", () => {
  const RUNBOOK = leer("docs/runbooks/respaldo.md");

  it("tiene las secciones que citan los scripts y la matriz", () => {
    for (const s of [
      "## Qué se respalda, dónde y cuándo",
      "## Cómo te enteras si algo falla",
      "## Los secretos",
      "## Si «Respaldo diario» sale en rojo",
      "## Si «Probar restauración» sale en rojo",
      "## Revisar un respaldo en tu Mac",
      "## Restaurar de verdad",
      "## Después de restaurar",
      "## Límites del plan gratis",
      "## Riesgos aceptados",
      "## Aviso de privacidad",
    ]) {
      expect(RUNBOOK).toContain(s);
    }
  });

  it("nombra los seis secretos y no trae ninguna clave", () => {
    for (const s of ["SUPABASE_DB_URL", "BACKUP_PASS", "PROD_SUPABASE_URL", "PROD_SUPABASE_SERVICE_ROLE_KEY", "RESPALDO_SUPABASE_URL", "RESPALDO_SUPABASE_SERVICE_ROLE_KEY"]) {
      expect(RUNBOOK).toContain(`\`${s}\``);
    }
    expect(RUNBOOK).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9]|postgres(ql)?:\/\/[^\s`]*@/);
  });

  it("dice que las tareas de pg_cron vuelven solas y da los comandos de Vault, sin valores", () => {
    expect(RUNBOOK).toContain("se restauran solas");
    expect(RUNBOOK).toContain("se quedaron pausadas");
    expect(RUNBOOK).toContain("select vault.create_secret('<valor>', 'saskesita_cron_secret');");
    expect(RUNBOOK).toContain("select vault.create_secret('<valor>', 'saskesita_url_avisos');");
    expect(RUNBOOK).toContain("`CRON_SECRET`");
    expect(RUNBOOK).toContain("/api/avisos/procesar");
  });

  it("dice lo que de verdad se ve en cada falla: el panel, el paso en rojo y el plan gratis (cierre, tarea M)", () => {
    /** Un punto de una lista del runbook, desde su inicio hasta el siguiente, en un solo renglón. */
    const punto = (inicio: string, siguiente = "\n- ") => {
      const i = RUNBOOK.indexOf(inicio);
      expect(i, inicio).toBeGreaterThan(-1);
      const fin = RUNBOOK.indexOf(siguiente, i + inicio.length);
      return RUNBOOK.slice(i, fin < 0 ? undefined : fin).replace(/\s+/g, " ");
    };
    // El panel no muestra FALTAN_SECRETOS_VAULT por su nombre: alertas_panel() (0036) solo avisa de correos sin enviar.
    expect(RUNBOOK).not.toContain("el panel muestra la incidencia");
    expect(leer("saskesita/supabase/migrations/0036_pedido_confiable.sql")).toContain("'Hay correos sin enviar desde hace más de 30 minutos.'");
    const vault = punto("- **Los dos secretos de Vault.**");
    expect(vault).toContain("«Hay correos sin enviar desde hace más de 30 minutos.»");
    expect(vault).toContain("select creado_en from public.procesos_incidencias where error = 'FALTAN_SECRETOS_VAULT' order by 1 desc limit 5;");
    // «Revisar los secretos…» también se detiene con el «Transaction pooler».
    expect(punto("- **Revisar los secretos…**")).toContain("«Transaction pooler» (puerto 6543");
    // Con el proyecto de respaldos pausado o su clave mal, el primer paso en rojo es «Archivos…» (asegurarDeposito).
    expect(SCRIPT).toContain('process.env.RESPALDO_DEPOSITO || "respaldos"');
    const archivos = punto("- **Archivos de los cuatro depósitos…**");
    for (const t of ["depósito «respaldos»", "`RESPALDO_SUPABASE_URL`", "no esté pausado", "«Pulso…»", "`PROD_SUPABASE_SERVICE_ROLE_KEY`"]) {
      expect(archivos).toContain(t);
    }
    const subir = punto("- **Subir el paquete…**");
    expect(subir).toContain("1 GiB");
    expect(subir).toContain("avísale a Claude");
    // El aviso de los 800 MiB no deja la corrida en rojo ni manda correo.
    expect(punto("- **Limpiar lo de más de 90 días**", "\n\n")).toContain("no deja la corrida en rojo");
    // Con la tienda web todavía en pie, el plan gratis no deja un tercer proyecto: nunca pausar el de respaldos.
    expect(punto("1. Crea un proyecto **nuevo**", "\n2. ")).toContain("NO pauses ni borres «saskesita-respaldos»");
  });
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-workflow.test.ts`
Expected: FAIL: `ENOENT … docs/runbooks/respaldo.md` (las 14 anteriores no llegan a correr porque el `describe` nuevo lee al cargarse; al crear el runbook, pasan las 17).

- [ ] **Step 3: Escribir `docs/runbooks/respaldo.md`**

````markdown
# Respaldo diario con datos (Parte 3)

Diseño: `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md` (Parte 3). Reemplaza a
`backup-db.yml`, que solo guardaba el esquema (sin datos).

## Qué se respalda, dónde y cuándo

- **Todos los días a las 08:00 UTC** (≈ 2:00 a. m. de la Ciudad de México) corre en GitHub Actions
  **«Respaldo diario»** (`.github/workflows/respaldo-diario.yml`).
- Todo va **cifrado** con la contraseña `BACKUP_PASS` (GPG AES256) **antes de salir** del servidor de GitHub, al
  depósito privado `respaldos` del proyecto de Supabase **«saskesita-respaldos»** (un segundo proyecto gratis,
  aparte del de la tienda web):
  - `base/AAAA-MM-DD-HHMM.tar.gz.gpg`: la base completa (roles, esquema, políticas y disparadores de `auth` y
    `storage`, las tareas de pg_cron, y datos: también las cuentas de Auth y las filas de Storage) con su
    inventario (`manifiesto.json`: filas por tabla, `version_esquema`, las tareas de pg_cron, los nombres de los
    secretos de Vault y la lista de archivos con su sha256). De Vault **solo** se guardan los nombres, nunca los
    valores.
  - `indices/AAAA-MM-DD-HHMM.json.gpg`: el mismo inventario, aparte.
  - `archivos/<sha256>.gpg`: cada archivo de los depósitos `comprobantes`, `reembolsos`, `devoluciones` y
    `productos`, **una sola vez** (si no cambia, no se vuelve a subir).
- En GitHub **no se guarda ningún dato**: ni artefactos ni caché. Los registros (que son públicos) solo muestran
  cifras y tamaños.
- Al final se borra lo de **más de 90 días** (el respaldo más reciente nunca se borra) y los archivos que ya no
  pide ningún respaldo vigente.
- **Los lunes a las 11:00 UTC** corre **«Probar restauración»** (`.github/workflows/probar-restauracion.yml`): baja
  el respaldo más reciente, lo restaura en una Supabase vacía dentro de GitHub (las tareas de pg_cron quedan
  pausadas: ahí no corren), compara filas, `version_esquema`, políticas, disparadores, tareas de pg_cron e
  invariantes, restaura los archivos y los lee de vuelta. El resumen de la corrida dice cuántas tareas de pg_cron
  se restauraron.
- Cada corrida hace además una consulta mínima al proyecto de respaldos (el «pulso»): el plan gratis pausa un
  proyecto que pasa una semana sin uso de su base.

## Cómo te enteras si algo falla

GitHub manda un correo a la cuenta dueña del repositorio cuando una de estas corridas sale en rojo. Abre el
enlace del correo y mándaselo a Claude. Para correrlas a mano: en GitHub, pestaña **Actions** → elige
«Respaldo diario» o «Probar restauración» → **Run workflow**.

## Los secretos

En GitHub → **Settings → Secrets and variables → Actions**:

| Secreto | Qué es | Cuidado |
| --- | --- | --- |
| `SUPABASE_DB_URL` | La cadena de conexión de la base de la tienda web («Session pooler», con la contraseña) | Si cambias la contraseña de la base, actualízala aquí el mismo día |
| `BACKUP_PASS` | La contraseña con la que se cifra todo (12 caracteres o más) | **No la cambies.** Los archivos ya guardados se reutilizan; con otra contraseña no se podrían abrir. Si hay que cambiarla, avísale a Claude antes |
| `PROD_SUPABASE_URL` | La Project URL de la tienda web (`https://<referencia>.supabase.co`) | |
| `PROD_SUPABASE_SERVICE_ROLE_KEY` | La clave `service_role` de la tienda web (solo lee los cuatro depósitos) | |
| `RESPALDO_SUPABASE_URL` | La Project URL de «saskesita-respaldos» | Nunca la misma que la de la tienda web (el respaldo se niega) |
| `RESPALDO_SUPABASE_SERVICE_ROLE_KEY` | La clave `service_role` de «saskesita-respaldos» | |

Guarda `BACKUP_PASS` también en tu gestor de contraseñas: sin ella ningún respaldo se puede abrir.

## Si «Respaldo diario» sale en rojo

Mira qué paso quedó en rojo:

- **Revisar los secretos…**: falta un secreto, `BACKUP_PASS` es corta, las dos Project URL son la misma o
  `SUPABASE_DB_URL` es el de «Transaction pooler» (puerto 6543; va el de «Session pooler», puerto 5432). El mensaje
  dice cuál; corrígelo en GitHub y córrelo a mano.
- **Volcar la base de producción…**: casi siempre es la contraseña de `SUPABASE_DB_URL` (¿cambió?) o un problema
  de Supabase. Córrelo a mano una vez; si vuelve a fallar, avísale a Claude.
- **Archivos de los cuatro depósitos…**: si el mensaje habla del depósito «respaldos» o de «el respaldo», el
  problema es del proyecto de respaldos: revisa `RESPALDO_SUPABASE_URL` y su clave, y que «saskesita-respaldos» no
  esté pausado (en su página de Supabase sale el botón para reanudarlo); el paso «Pulso…» lo avisa antes, en
  amarillo. Si dice que otro depósito no existe en el origen o que la clave no sirve, revisa
  `PROD_SUPABASE_SERVICE_ROLE_KEY`. Si solo «algunos archivos no se pudieron bajar», la base sí quedó respaldada
  y el paso «¿Faltaron archivos?» sale en rojo al final: córrelo a mano; si se repite, avísale a Claude.
- **Armar y cifrar el paquete…**: «pesa 2 KB o menos» (el volcado salió vacío) o «pasa de 47185920 bytes» (el
  paquete ya no cabe en el límite de 50 MB por archivo del plan gratis): avísale a Claude.
- **Subir el paquete…** o **Comprobar lo subido…**: revisa `RESPALDO_SUPABASE_URL` y su clave, y que el proyecto
  «saskesita-respaldos» no esté pausado (en su página de Supabase sale un botón para reanudarlo). También puede
  ser que el proyecto de respaldos se quedó sin espacio (1 GiB del plan gratis). Si no es nada de eso, avísale a
  Claude: este paso también falla si el paquete bajado no es igual al que se subió, si `BACKUP_PASS` no lo abre o
  si faltan archivos en el respaldo.
- **Limpiar lo de más de 90 días**: si sale en rojo, avísale a Claude. El aviso de que ya usa más de 800 MiB de
  1 GiB sale en amarillo en este paso y no deja la corrida en rojo (GitHub no manda correo por él): si lo ves al
  abrir una corrida, avísale a Claude.

## Si «Probar restauración» sale en rojo

- **«el respaldo más reciente (…) tiene … horas: más de 36»**: el respaldo diario no está corriendo. Mira la
  pestaña Actions: si «Respaldo diario» está en rojo, sigue la sección anterior; si dice que está desactivado,
  actívalo (GitHub apaga los programados de un repositorio público tras 60 días sin actividad).
- **Restaurar la base…** con **salida 3** («faltan columnas de auth o storage»): la Supabase de prueba es más
  vieja que la de producción; hay que subir la versión fija de la CLI (3.5.0) en los workflows. Avísale a Claude.
- **Salida 4** («no cuadra con el inventario»): el respaldo está incompleto o la restauración perdió algo
  (también si dice «✗ falta la tarea …» de pg_cron). Avísale a Claude **ese mismo día**.
- **Salida 5** («Invariantes: …»): la restauración cuadra, pero los datos de la tienda web ya traían un pedido
  descuadrado. Avísale a Claude con las líneas «Invariantes».
- **Restaurar los archivos…**: falta un archivo en el respaldo o no se lee igual. Avísale a Claude.

## Revisar un respaldo en tu Mac

Para ver con tus ojos que un respaldo sirve (Docker Desktop abierto):

```bash
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh revisar
```

Te pide la Project URL y la clave `service_role` de «saskesita-respaldos» y la contraseña de los respaldos.
Restaura el más reciente en una Supabase de prueba en tu Mac (con las tareas de pg_cron pausadas), imprime
cifras, la baja y borra todo lo temporal. No toca la tienda web. Para uno anterior agrega su nombre (hora UTC): `… revisar 2026-12-23-0800`.

## Restaurar de verdad

Solo si la base de la tienda web se perdió o se dañó. **Antes, habla con Claude.**

1. Crea un proyecto **nuevo** en Supabase (misma región), sin nada. Si el proyecto de la tienda web todavía
   existe, el plan gratis no deja crear un tercero: NO pauses ni borres «saskesita-respaldos» (de ahí sale el
   respaldo); Claude te dice si conviene pasar a Pro un mes o dejar vacío el de la tienda.
2. Corre:

   ```bash
   bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh restaurar
   ```

   Pide los datos del proyecto de respaldos, el URI («Session pooler») y la contraseña de la base del proyecto
   nuevo, su Project URL y su clave `service_role`. Se niega si el destino tiene tablas o si es el proyecto de
   respaldos. Escribe `RESTAURAR` para seguir. La base va en una sola transacción, con las tareas de pg_cron
   pausadas mientras se compara con el inventario; si cuadra, vuelven a activarse las que estaban activas en la
   tienda. Luego se suben los archivos. Al final imprime, en «Vault: …», los comandos para crear los secretos de
   Vault.
3. Haz lo de la sección siguiente.

## Después de restaurar

Las **tareas de pg_cron** de la tienda (liberar reservas, recordatorios, avisos, resumen de retrasos,
mantenimiento, vencer anticipos y las que haya) **se restauran solas**: llegan pausadas, se comparan con el
inventario y, si todo cuadra, se vuelven a activar las que estaban activas (la salida dice «Volví a activar…»).
No hay que hacer nada con ellas. Si la salida dice que **se quedaron pausadas** (la base no cuadró, no se pudo
terminar de comparar o no se pudieron activar), no las actives por tu cuenta: avísale a Claude con esa salida.

Lo que el respaldo **no** trae:

- **Los dos secretos de Vault.** Vault guarda sus valores cifrados con una llave propia de cada proyecto: aunque
  viajaran, el proyecto nuevo no los podría abrir, y el respaldo no guarda claves. En el SQL Editor del proyecto
  nuevo, en una consulta nueva, pon cada valor en lugar de `<valor>` y ejecuta (son los mismos comandos que
  imprime `restaurar-respaldo.sh restaurar` en «Vault: …»):

  ```sql
  select vault.create_secret('<valor>', 'saskesita_cron_secret');
  select vault.create_secret('<valor>', 'saskesita_url_avisos');
  ```

  - `saskesita_cron_secret`: el mismo valor que `CRON_SECRET` en Vercel (Settings → Environment Variables,
    Production; también está en tu gestor de contraseñas).
  - `saskesita_url_avisos`: la dirección de los avisos de la tienda web,
    `https://<dominio de la tienda web>/api/avisos/procesar`.

  Después borra la consulta del editor (los valores no deben quedar guardados). Para revisar, sin ver valores:
  `select name from vault.secrets order by name;` debe mostrar los dos nombres. Hasta crearlos, los avisos
  automáticos no salen: si hay correos pendientes, a la media hora el panel avisa
  «Hay correos sin enviar desde hace más de 30 minutos.». Para confirmar que es por los secretos, en el SQL Editor:
  `select creado_en from public.procesos_incidencias where error = 'FALTAN_SECRETOS_VAULT' order by 1 desc limit 5;`
  (si salen renglones de los últimos minutos, todavía faltan).
- La configuración de Auth (URL del sitio, redirecciones, correo SMTP y plantillas).
- Las claves del proyecto nuevo en Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y
  `SUPABASE_SERVICE_ROLE_KEY`) y volver a publicar.
- Los secretos `SUPABASE_DB_URL`, `PROD_SUPABASE_URL` y `PROD_SUPABASE_SERVICE_ROLE_KEY` de GitHub, con los del
  proyecto nuevo.
- El historial de migraciones (`supabase_migrations`): avísale a Claude antes de la próxima migración.

## Límites del plan gratis

- 1 GB de almacenamiento por proyecto y 50 MB por archivo: el paquete de la base se detiene antes de 45 MiB y la
  limpieza avisa al pasar de 800 MiB.
- Un proyecto gratis se pausa tras una semana sin uso de su base: el pulso diario lo evita. Si llega un correo de
  Supabase diciendo que lo va a pausar, avísale a Claude.
- Cada cuenta tiene 2 proyectos gratis: la tienda web y «saskesita-respaldos».

## Riesgos aceptados

- El respaldo vive con el mismo proveedor (Supabase), en otro proyecto: si se pierde la cuenta, se pierden los
  dos. Está cifrado, y la contraseña solo la tienes tú y GitHub.
- Hasta 24 horas de datos se pueden perder (un respaldo al día).
- Si cambia `BACKUP_PASS` sin avisar, los respaldos viejos ya no se pueden abrir con la nueva.

## Aviso de privacidad

Después de dos semanas en verde de los dos workflows, el Aviso de privacidad puede decir (texto para el abogado):
«Guardamos copias de seguridad cifradas de la información de la tienda, en un proyecto aparte del mismo
proveedor; se borran a los 90 días.»
````

- [ ] **Step 4: Agregar la fila de la prueba que corre sola**

En `saskesita/tests/README.md`, debajo de la última fila de la tabla «Pruebas que corren solas (fase 3)» (la de `PRUEBA_SIMULACION=1 …`), agregar:

```markdown
| `PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts` | El respaldo de punta a punta contra la pila local (Parte 3): vuelca la base (roles, esquema, datos y extras: políticas y disparadores de auth y storage, tareas de pg_cron y solo los nombres de Vault), arma y cifra el paquete, lo sube y lo baja de un depósito de prueba, levanta una Supabase desechable (`scripts/respaldo/pila-temporal.sh`, puertos 54340–54349) y restaura ahí la base en una transacción con las tareas de pg_cron pausadas, la compara con el inventario (filas, `version_esquema`, extras, tareas de pg_cron e invariantes) y restaura los archivos; en otras dos restauraciones sin `--pausar-cron` (la pila se baja y se vuelve a levantar), revisa que las tareas se queden pausadas si no cuadra y que, si cuadra, vuelvan a activarse solo las que venían activas. Necesita Docker con lugar para la segunda pila; la baja al terminar |
```

- [ ] **Step 5: Correr la prueba y ver que pasa**

Run: `npx vitest run --project unit --retry=0 tests/unit/respaldo-workflow.test.ts`
Expected: PASS (17 pruebas).

- [ ] **Step 6: Commit**

```bash
git add ../docs/runbooks/respaldo.md tests/README.md tests/unit/respaldo-workflow.test.ts
git commit -m "docs(respaldo): runbook del respaldo diario, la prueba semanal y la restauración

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Matriz R15 y verificación completa

La matriz numera los pasos desde 1 (`verificar-referencias.py` y los `cierre-*.py` usan `ia/FX-14/i+1`): el paso de restaurar es `7/FX-14/2` (índice 1 de la lista; el diseño lo llama «FX-14/1» contando desde 0). Los dos pasos nuevos quedan como `7/FX-14/3` y `7/FX-14/4`.

**Files:**
- Create: `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-parte3-respaldo.py` (fuera de git)
- Modify: `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json` (fuera de git, con el script)

**Interfaces:**
- Consumes: `aplicar.py` (`resolver(ruta, texto)` → `ruta:línea` de la única línea que declara una prueba y contiene `texto`; `MATRIZ`), los títulos de las pruebas de las Tareas 1–11.
- Produces: `7/FX-14/2` en `cubierto` (sin `decision`), `7/FX-14/3` y `7/FX-14/4` nuevos en `cubierto`, y `resumen` recontado. `python3 cierre-parte3-respaldo.py [--escribir]`, re-ejecutable.

- [ ] **Step 1: Escribir el script de la matriz**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-parte3-respaldo.py`:

```python
#!/usr/bin/env python3
"""Parte 3 (respaldo con datos): el paso de restaurar de FX-14 queda cubierto y se agregan el respaldo diario
y la prueba semanal; recuenta el resumen.

Uso: python3 cierre-parte3-respaldo.py [--escribir]. Re-ejecutable: no duplica pasos ni referencias.
"""
import json, os, sys
D = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(D, 'aplicar.py')).read().replace('\nmain()\n', '\n')
A = {'__file__': os.path.join(D, 'aplicar.py')}; exec(compile(src, 'aplicar', 'exec'), A)
resolver, MATRIZ = A['resolver'], A['MATRIZ']
T = 'tests/'
RI, RP, RW = T + 'unit/respaldo-inventario.test.ts', T + 'unit/respaldo-paquete.test.ts', T + 'unit/respaldo-workflow.test.ts'
RA, RL = T + 'integracion/respaldar-archivos.test.ts', T + 'integracion/respaldo-limpieza.test.ts'
RR = T + 'integracion/restaurar-respaldo.test.ts'

RESTAURAR = {
    'pantalla': '.superpowers/scripts/restaurar-respaldo.sh (revisar y restaurar) y .github/workflows/probar-restauracion.yml',
    'pruebas': [(RR, 'restaura roles, esquema, extras y datos en la pila temporal'),
                (RR, 'se niega a restaurar encima de una base con datos'),
                (RR, 'si el destino no tiene una columna de auth que el respaldo llena'),
                (RR, 'las tareas de pg_cron se quedan pausadas y lo dice'),
                (RR, 'compara con todas las tareas pausadas y luego vuelve a activar'),
                (RR, 'restaurar sube cada archivo con upsert sobre su fila'),
                (RR, 'restaurar se detiene si el destino no tiene el depósito'),
                (RI, 'cron compara las tareas de pg_cron del destino por nombre'),
                (RI, 'armar anota qué tareas de pg_cron venían pausadas'),
                (RI, 'activar vuelve a activar solo las tareas que el respaldo traía activas'),
                (RI, 'vault da el comando para crear a mano cada secreto'),
                (RW, 'compara filas, version_esquema, extras e invariantes')],
    'nota': 'restaurar-respaldo.sh (revisar en una Supabase de prueba en la Mac; restaurar hacia un proyecto nuevo, '
            'escribiendo RESTAURAR) lo prueba el arnés .superpowers/scripts/pruebas/probar-restaurar-respaldo.sh contra la '
            'pila local. Las tareas de pg_cron viajan en extras.sql y se restauran solas (pausadas mientras se compara; en '
            'la restauración de verdad, si cuadra, vuelven a activarse las que venían activas); lo que no viaja (los valores de '
            'Vault, que se crean a mano con los comandos del runbook, Auth, claves, historial de migraciones) está en '
            'docs/runbooks/respaldo.md, «Después de restaurar».',
}
NUEVOS = [
    {'paso': 'Cada día se respaldan la base con datos y los archivos de comprobantes, reembolsos, devoluciones y productos, '
             'cifrados, en el proyecto de respaldos, y se borra lo de más de 90 días',
     'pantalla': '.github/workflows/respaldo-diario.yml',
     'pruebas': [(RI, 'armar cuenta las filas de cada COPY y no imprime datos'),
                 (RP, 'arma, cifra y deja solo el paquete, el índice y el inventario'),
                 (RA, 'la primera corrida crea el depósito privado'),
                 (RA, 'con el índice anterior solo baja lo cambiado'),
                 (RA, 'subir-base sube paquete e índice cifrados'),
                 (RL, 'borra lo de más de 90 días y los archivos que ya no pide'),
                 (RR, 'vuelca la pila de trabajo: los datos traen storage.objects'),
                 (RW, 'no guarda nada en GitHub: ni artefactos'),
                 (RW, 'todo lo que escribe en el proyecto de respaldos pasa por subirAlRespaldo')],
     'nota': 'En GitHub no queda ningún dato (sin artefactos ni caché). La primera corrida contra producción la lanza la '
             'dueña (pasos del usuario de la Parte 3).'},
    {'paso': 'Cada semana se restaura el respaldo más reciente en una Supabase vacía y se compara con su inventario; '
             'falla si el respaldo tiene más de 36 horas',
     'pantalla': '.github/workflows/probar-restauracion.yml',
     'pruebas': [(RA, 'bajar-base: el último o uno por nombre, y falla si el último tiene más de 36 horas'),
                 (RR, 'la pila temporal queda en 54341/54342'),
                 (RR, 'restaura roles, esquema, extras y datos en la pila temporal'),
                 (RW, 'baja el respaldo más reciente y falla si tiene más de 36 horas'),
                 (RW, 'restaura en una Supabase local desechable con la misma CLI fija'),
                 (RW, 'pausa las tareas de pg_cron restauradas antes de que corran')],
     'nota': 'Si falla, GitHub manda un correo; qué hacer según la salida (3, 4 o 5) está en docs/runbooks/respaldo.md.'},
]


def refs(lista):
    return [resolver(r, t) for r, t in lista]


def main():
    escribir = '--escribir' in sys.argv
    m = json.load(open(MATRIZ))
    area = m['areas'][7]
    if area['area'] != 'faltantes':
        raise SystemExit('el área 7 no es «faltantes»')
    fx = next(f for f in area['flujos'] if f['id'] == 'FX-14')
    p = fx['pasos'][1]
    if not p['paso'].startswith('Hay que restaurar la base y los comprobantes'):
        raise SystemExit('FX-14 índice 1 no es el paso de restaurar: ' + p['paso'][:80])
    p.update({'pantalla': RESTAURAR['pantalla'], 'estado': 'cubierto', 'pruebas': refs(RESTAURAR['pruebas']),
              'falta': '', 'nota': RESTAURAR['nota']})
    p.pop('decision', None)
    for n in NUEVOS:
        datos = {'paso': n['paso'], 'pantalla': n['pantalla'], 'estado': 'cubierto', 'pruebas': refs(n['pruebas']),
                 'falta': '', 'nota': n['nota']}
        hay = next((q for q in fx['pasos'] if q['paso'] == n['paso']), None)
        if hay is None:
            fx['pasos'].append(datos)
        else:
            hay.clear(); hay.update(datos)
    c = {'cubierto': 0, 'parcial': 0, 'sin_prueba': 0}
    total = 0
    for a in m['areas']:
        for f in a['flujos']:
            for q in f['pasos']:
                c[q['estado']] += 1; total += 1
    m['resumen'] = {'pasos': total, 'cubiertos': c['cubierto'], 'parciales': c['parcial'], 'sin_prueba': c['sin_prueba']}
    print(f"FX-14: {len(fx['pasos'])} pasos; resumen {m['resumen']}")
    if escribir:
        json.dump(m, open(MATRIZ, 'w'), ensure_ascii=False, indent=2)
        print('Matriz escrita.')


main()
```

- [ ] **Step 2: Ver qué cambiaría y escribirlo**

Run:

```bash
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-parte3-respaldo.py
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-parte3-respaldo.py --escribir
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-parte3-respaldo.py --escribir
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py; echo "salida $?"
```

Expected: la primera imprime `FX-14: 4 pasos; resumen {…}` sin escribir; la segunda y la tercera, lo mismo y `Matriz escrita.` (la tercera no duplica: sigue en 4 pasos). Si antes el resumen era `{'pasos': 776, 'cubiertos': 751, 'parciales': 15, 'sin_prueba': 10}`, queda `{'pasos': 778, 'cubiertos': 754, 'parciales': 15, 'sin_prueba': 9}`. `verificar-referencias.py` termina con `salida 0`. Si `resolver` dice `DECISIÓN sin línea única`, el título de esa prueba cambió al implementarla: usa en el script un pedazo del título real que sea único (no cambies la prueba para que cuadre).

- [ ] **Step 3: Verificación completa (desde `saskesita/` del worktree fase7a)**

```bash
npx tsc --noEmit
npm run lint
npm run test:ci
npx vitest run --project integracion --retry=0 tests/integracion/respaldar-archivos.test.ts tests/integracion/respaldo-limpieza.test.ts
PRUEBA_RESTAURACION=1 npx vitest run --project integracion --retry=0 tests/integracion/restaurar-respaldo.test.ts
python3 -c "import sys, yaml; [yaml.safe_load(open(f)) for f in sys.argv[1:]]; print('yaml ok')" ../.github/workflows/respaldo-diario.yml ../.github/workflows/probar-restauracion.yml
bash -n ../scripts/respaldo/armar-paquete.sh ../scripts/respaldo/volcar-base.sh ../scripts/respaldo/restaurar-base.sh ../scripts/respaldo/pila-temporal.sh && echo "bash ok"
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/fijar-respaldo.py revisar
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-restaurar-respaldo.sh
git -C .. grep -nE 'eyJ[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9]{8,}|hnhregqfoosabkworvgt' -- scripts/respaldo scripts/respaldar-archivos.mjs .github/workflows/respaldo-diario.yml .github/workflows/probar-restauracion.yml docs/runbooks/respaldo.md saskesita/tests/unit/respaldo-*.test.ts saskesita/tests/integracion/respaldar-archivos.test.ts saskesita/tests/integracion/respaldo-limpieza.test.ts saskesita/tests/integracion/restaurar-respaldo.test.ts; echo "grep $?"
```

Expected: `tsc` y `lint` sin errores; `test:ci` en verde (incluye `respaldo-inventario` (11 pruebas), `respaldo-paquete`, `respaldo-pila-temporal` (3) y `respaldo-workflow` (17), y `pruebas-sin-produccion`); las dos de integración en verde (14 + 4 pruebas; eran 10 + 3 antes del cierre, tarea M); la de restauración en verde (12 pruebas); `yaml ok`; `bash ok`; `Copias y huellas iguales a la rama.`; el arnés `Resultado: N de N bien.`; y el `git grep` sin coincidencias (`grep 1`). La de restauración y el arnés levantan la pila temporal: córrelos uno después del otro, nunca a la vez (los dos usan 54341/54342).

- [ ] **Step 4: Sin commit**

La matriz y su script están fuera de git. Si en el paso 3 algo falló y se corrigió, el arreglo va en su propio commit con `git add <rutas explícitas>` y se repite el paso 3 completo.

---

### Task 15: Lo que hace el usuario (el orquestador se lo pasa en el chat, por tandas)

Nada de esto lo hace Claude: son los pasos con cuentas del usuario. El orquestador copia el texto de cada tanda en el chat tal cual (sin documentos de guía) y espera la respuesta antes de la siguiente. No hay commit.

**Files:** ninguno.

**Interfaces:**
- Consumes: la rama `feat/panel-y-respaldo` en un PR (la tanda 3 va después de que el usuario fusione ese PR; Claude nunca fusiona) y, antes, el PR #120 `chore/dependencias` fusionado o el conflicto de `backup-db.yml` resuelto (ver «Notas para quien ejecuta»).
- Produces: el proyecto «saskesita-respaldos», los 4 secretos nuevos, `BACKUP_PASS` confirmada y las dos primeras corridas en verde (o el enlace de la que salió en rojo).

- [ ] **Step 1: Tanda 1 · crear el proyecto de respaldos**

> 1. Abre https://supabase.com/dashboard/projects y pulsa **New project**.
> 2. Organización: la misma de la tienda web. Nombre: `saskesita-respaldos`. Contraseña de la base: pulsa **Generate a password** y guárdala en tu gestor de contraseñas (no se pone en GitHub). Región: la misma de la tienda web (la ves en https://supabase.com/dashboard/project/hnhregqfoosabkworvgt/settings/general, en «Region»). Plan: **Free**.
> 3. Pulsa **Create new project** y espera a que diga que está listo (un par de minutos).
> 4. Si Supabase dice que ya tienes 2 proyectos gratis activos, **detente** y avísame: no pauses ni borres nada.
> 5. Cuando esté listo, avísame con un «listo».

- [ ] **Step 2: Tanda 2 · los secretos de GitHub**

> 1. En el proyecto nuevo, la **Project URL** es `https://<referencia>.supabase.co`: la referencia es lo que sigue a `/project/` en la dirección del navegador. Anótala aparte (no me la mandes).
> 2. Su clave: Project Settings → **API Keys** → pestaña **Legacy API Keys** → `service_role` → **Reveal** → copiar.
> 3. Abre https://github.com/mastercobbi0702/Saskesita-shop/settings/secrets/actions y, con **New repository secret**, crea estos 4 (nombre exacto, valor pegado, **Add secret**):
>    - `PROD_SUPABASE_URL` = `https://hnhregqfoosabkworvgt.supabase.co`
>    - `PROD_SUPABASE_SERVICE_ROLE_KEY` = la clave `service_role` de la tienda web, de https://supabase.com/dashboard/project/hnhregqfoosabkworvgt/settings/api-keys (pestaña **Legacy API Keys**, **Reveal**, copiar)
>    - `RESPALDO_SUPABASE_URL` = la Project URL de `saskesita-respaldos`
>    - `RESPALDO_SUPABASE_SERVICE_ROLE_KEY` = la clave `service_role` de `saskesita-respaldos`
> 4. En esa misma página confirma que ya están `BACKUP_PASS` y `SUPABASE_DB_URL` (no los toques).
> 5. ¿Tienes guardada en tu gestor de contraseñas la contraseña que pusiste en `BACKUP_PASS`? GitHub no deja volver a verla, y sin ella ningún respaldo se puede abrir. Si **no** la tienes: inventa una nueva de 12 caracteres o más, guárdala en tu gestor y ponla en `BACKUP_PASS` con el lápiz (**Update secret**). Hoy todavía no hay respaldos con datos, así que cambiarla ahora no rompe nada; después ya no se cambia.
> 6. Avísame «listo» y si tuviste que cambiar `BACKUP_PASS` (sin decirme cuál es).

- [ ] **Step 3: Tanda 3 · las dos primeras corridas (después de fusionar el PR)**

> 1. Abre https://github.com/mastercobbi0702/Saskesita-shop/actions/workflows/respaldo-diario.yml, pulsa **Run workflow** y otra vez **Run workflow** (rama `main`).
> 2. Espera a que termine (unos 5 a 10 minutos) y dime si salió en verde o en rojo; si salió en rojo, mándame el enlace de la corrida.
> 3. Ya en verde, haz lo mismo en https://github.com/mastercobbi0702/Saskesita-shop/actions/workflows/probar-restauracion.yml (tarda unos 10 a 15 minutos) y dime cómo salió.
> 4. Para que te llegue el correo si un día falla: abre https://github.com/settings/notifications, busca **Actions** y deja marcado **Email** con **Only notify for failed workflows**.

Para el orquestador (Enmienda M, no es texto para el usuario): si la primera corrida sale en rojo en «Revisar los secretos…» con `SUPABASE_DB_URL es el de «Transaction pooler» (puerto 6543)`, el secreto que se puso para `backup-db.yml` es el de ese pooler. Pásale al usuario, en el chat y paso a paso, cómo copiar el URI de **Session pooler** (botón **Connect** del proyecto de la tienda web, con la contraseña de la base en lugar de `[YOUR-PASSWORD]`) y ponerlo en `SUPABASE_DB_URL` con el lápiz (**Update secret**); luego, otra vez el punto 1.

- [ ] **Step 4: Tanda 4 (opcional) · revisar un respaldo en tu Mac**

> Con Docker Desktop abierto, pega en la Terminal:
>
> ```bash
> bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh revisar
> ```
>
> Te pide la Project URL y la clave `service_role` de `saskesita-respaldos` y la contraseña de los respaldos. Al final debe decir «El respaldo … se restauró completo en una Supabase de prueba y cuadra con su inventario». Mándame las últimas 15 líneas.

---

## Textos para el abogado

Esta parte no cambia ningún texto que vea la clienta en la tienda web. Queda pendiente, para cuando «Probar restauración» salga en verde dos semanas seguidas (Etapa B, `pendientes_aviso_privacidad(p_respaldo_con_datos)` de la 0050):

1. Aviso de privacidad, punto de copias de seguridad: «Guardamos copias de seguridad cifradas de la información de la tienda, en un proyecto aparte del mismo proveedor; se borran a los 90 días.»

Los mensajes de `restaurar-respaldo.sh` y del runbook son para la dueña, no para la clienta.

## Revisión propia

**Cobertura del diseño (Parte 3):**

| Diseño | Tarea |
|---|---|
| Destino: segundo proyecto gratis «saskesita-respaldos», depósito privado `respaldos`, cifrado en el runner | 3 (`asegurarDeposito`, `subirAlRespaldo`), 10, 15 |
| Nada en GitHub; registros solo con cifras | 10, 11 (sin artefactos, caché ni `set -x`; `::add-mask::`), pruebas de la 10 y la 11 |
| Seis secretos | 10, 11, 13, 15 |
| Diario + `workflow_dispatch`, `contents: read`, concurrencia, CLI 3.5.0 con `--remote` | 7, 10 |
| Base: roles, esquema, datos `--data-only --use-copy`; falla con 2 KB o menos | 7, 2 |
| Inventario: fecha, `version_esquema`, filas por `COPY`, archivos | 1 |
| Archivos de los cuatro depósitos con sha256; solo sube lo nuevo; `archivos/<sha256>.gpg` | 3, 4 |
| Paquete `base/AAAA-MM-DD-HHMM.tar.gz.gpg`; tope de 45 MiB; índice aparte en `indices/` | 2, 4 |
| Comprobación: bajar, descifrar, listar el tar; cada sha256 en `archivos/` | 3 (`comprobar`), 10 |
| Limpieza a los 90 días por índices | 5, 10 |
| Que el proyecto gratis no se pause (verificado en la documentación) | 4 (paso de lectura y `pulso`), 10 |
| Primera corrida crea el depósito privado | 3 |
| Prueba semanal: más de 36 h falla; misma CLI; roles, esquema y datos en `replica`; filas, `version_esquema`, invariantes vacías; archivos con `upsert` y lectura | 4, 6, 8, 9, 11 |
| (Enmienda R) Tareas de pg_cron y secretos de Vault, que el volcado de datos no trae | 7 (`extras.sql`, inventario), 8 (restaura, pausa y compara; aviso de Vault), 11, 12, 13 |
| (Enmienda R2) La restauración de verdad compara con todas las tareas de pg_cron pausadas y solo después vuelve a activar las que venían activas; si no cuadra, se quedan pausadas | R2 (`inventario.mjs`: `extras.cron_pausadas` y `activar`, `7458426`), 8, 9, 11, 12, 13, 14 |
| `restaurar-respaldo.sh` bash 3.2, `revisar` (por omisión) y `restaurar` (URI, service role y frase sin eco; `RESTAURAR`), `lib-prod.sh`, probado solo en local | 12 |
| `respaldo-workflow.test.ts` reescrita (sin `upload-artifact`, `.gpg`, cuatro depósitos, 90 días, CLI fija, 36 h) | 10, 11 |
| Integración local de `respaldar-archivos.mjs` (solo lo nuevo, descifra igual, la limpieza respeta índices) | 3, 4, 5 |
| Restauración en un destino desechable en otro puerto, nunca los de otros proyectos | 6, 8, 9, 12 |
| Runbook `docs/runbooks/respaldo.md` | 13 |
| Aviso de privacidad tras dos semanas en verde (texto para el abogado) | 13, «Textos para el abogado» |
| Pasos del usuario | 15 |
| Matriz FX-14 | 14 |

**Desvíos del diseño (con su razón):**
- `version_esquema` se lee de `schema.sql`, no de `data.sql`: es una función (`select 36`), no una fila.
- Se agrega `extras.sql` (políticas de `storage.objects` y el disparador `trg_crear_cliente` de `auth.users`): el volcado de esquema no trae `auth` ni `storage` y la guía de Supabase dice recrearlos aparte.
- (Enmienda R) `extras.sql` también trae las tareas de pg_cron (`cron.schedule`, citadas con `format('%L')`) y solo los nombres de Vault (comentarios): el volcado de datos (`pg_dump` con `--schema '*'`) no vuelca `cron.job` ni `vault.secrets`, y Vault va cifrado con una llave de cada proyecto. El inventario anota los dos; la restauración compara las tareas por nombre y, la de verdad, dice qué secretos crear a mano. `extras.sql` se aplica después de los datos.
- El volcado de datos excluye además `cron.job`, `cron.job_run_details`, `net._http_response`, `net.http_request_queue` y `vault.secrets` (las tareas van en `extras.sql`; bitácoras y la cola de `pg_net`, que puede traer la clave del cron; Vault no viaja). `cron.job` y `vault.secrets` ya no venían por el `--schema '*'`: se excluyen a mano por si una CLI futura los trajera.
- El destino de las pruebas de restauración no es un Postgres suelto sino una Supabase local desechable (project_id `saskesita-restaurar`, 54340–54349): la restauración necesita los esquemas `auth` y `storage` y la API de Storage para subir los archivos.
- Los archivos se bajan con un caché por huella (`eTag|size|updated_at`) del índice anterior para no bajar de producción, cada día, lo que no cambió.
- Si algunos archivos no se pudieron bajar, la base igual se sube y el workflow sale en rojo al final (`ARCHIVOS_INCOMPLETOS`).
- (Enmienda R2) El cierre de la transacción pausa siempre todas las tareas de pg_cron restauradas: ninguna corre ni cambia filas mientras se compara con el inventario. `revisar` y la prueba semanal (`--pausar-cron`) las dejan así; `restaurar` (la tienda restaurada debe seguir sus procesos), ya comparada la base y si cuadra (salida 0 o 5), vuelve a activar las que el respaldo traía activas; si no cuadra o no se pudo terminar de comparar (salida 1 después del commit), se quedan pausadas. Antes (Enmienda R), `restaurar` no las pausaba y la comparación podía salir con 4 al azar.
- `scripts/respaldar-comprobantes.mjs` no se borra: `lib-prod.sh` y las copias fijadas de `prod/0036` y `prod/0037` lo usan.

**Marcadores:** revisado: ningún «TBD», «TODO», «similar a la tarea N» ni prueba sin código. Las URLs con `<referencia>` de la Tarea 15 y del runbook son instrucciones para el usuario (la referencia la ve en su navegador), no huecos del plan.

**Nombres:** `subirAlRespaldo`, `asegurarDeposito`, `DEPOSITO`/`RESPALDO_DEPOSITO`, `RESTAURAR_URL`/`RESTAURAR_KEY`, `pila.env`, `paquete.tar.gz.gpg`, `nombre.txt`, `manifiesto.json`, `archivos.json`, salidas 3/4/5 y los textos `Filas por tabla: … iguales al inventario.`, `pg_cron: N tareas restauradas, las mismas del inventario; A activas.`, `pg_cron: volví a activar A tareas, las que el respaldo traía activas; P siguen pausadas, como venían.`, `extras.cron_pausadas`, `inventario.mjs activar`, `Vault: …`, `Archivos: …`, `Pulso: …` se usan igual en las Tareas 1–14. El orden de salida de `restaurar-base.sh` (Tarea 8) es `Datos: quité…` y luego `Columnas: …`.

## Notas para quien ejecuta

- **PR #120 (`chore/dependencias`) primero.** Este plan usa `actions/checkout@v7`, `actions/setup-node@v7` y `supabase/setup-cli@v3` (las de #120). Si #120 se fusiona antes, al actualizar esta rama habrá un conflicto «modify/delete» en `.github/workflows/backup-db.yml`: se resuelve **borrándolo** (`git rm .github/workflows/backup-db.yml`). Si esta rama se fusionara antes que #120, `pruebas-bd.yml` seguiría con `setup-cli@v1` (no se toca aquí para no chocar con #120).
- **No se editan** las menciones viejas a `backup-db.yml` en `docs/runbooks/antes-de-encender.md` (≈ línea 2367), `docs/runbooks/0036-pedido-confiable.md` (≈ líneas 33–35) ni el comentario de `pruebas-bd.yml` (≈ línea 75): hay pruebas que leen esos runbooks y #120 toca `pruebas-bd.yml`. Quedan como pendiente menor para después de fusionar.
- **El worktree `fase7a` estaba en `test/huecos-e2e`** cuando se escribió este plan: antes de la Tarea 1, `git -C /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a status` y cambiar a `feat/panel-y-respaldo` solo si no hay cambios sin commit (si los hay, avisar al orquestador).
- **Docker:** al escribir el plan, un `supabase db dump` de solo lectura contra la pila local no terminó y Docker Desktop dejó de responder. Antes de las Tareas 6–9 y 12 revisa `docker info` (si no vuelve en un minuto, avisa al orquestador; no reinicies Docker por tu cuenta: hay otra pila, mushimushi2). Si un comando de Docker o de la CLI pasa de 10 minutos, detenlo y avisa.
- **Pila temporal:** solo una a la vez (54341/54342 fijos). Nunca `supabase stop --all`; para bajarla, `bash ../scripts/respaldo/pila-temporal.sh bajar <su carpeta>` o, si se borró la carpeta, `supabase stop --project-id saskesita-restaurar --no-backup`. La CLI 3.5.0 toma `SUPABASE_PROJECT_ID` antes que el `config.toml`: `pila-temporal.sh` la borra al empezar (Enmienda R), pero si corres la CLI a mano revisa antes que `echo "${SUPABASE_PROJECT_ID-}"` salga vacío.
- **Copias fijadas:** cada vez que cambie en la rama uno de los 7 archivos que usa `restaurar-respaldo.sh` (`respaldar-archivos.mjs`, `inventario.mjs`, `restaurar-base.sh`, `consulta-extras.sql`, `pila-temporal.sh`, `pila-restaurar.toml`, `invariantes_pedido_confiable.sql`): commit, `python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/fijar-respaldo.py fijar` y volver a correr el arnés. La Enmienda R cambió `pila-temporal.sh` (`bd00c68`) y la Tarea 7 y la Enmienda R2 (`7458426`) cambiaron `inventario.mjs`: no hay que volver a fijar nada porque las copias se fijan por primera vez en la Tarea 12 (paso 5), cuando ya están en commit. La Enmienda M cambió `restaurar-base.sh` (`c45c935`) y `respaldar-archivos.mjs` (`f21148d`): se volvieron a fijar y el arnés se volvió a correr.
- **pg_cron en la restauración de verdad (Enmienda R2, 2026-12-24; antes, riesgo aceptado de la Enmienda R):** antes, sin `--pausar-cron`, las tareas quedaban activas desde el commit y la comparación con el inventario corría unos segundos después. Si en ese hueco pasaba una hora en punto (`liberar-reservas-saskesita`), el minuto 15 (`recordatorios-saskesita`) o, en producción, cualquier múltiplo de 5 minutos (`avisos-saskesita`, `*/5 * * * *`, programada a mano con `saskesita/supabase/snippets/0036_programar_avisos.sql`: no está en la pila local; sin los secretos de Vault, que la restauración no trae, mete una fila `FALTAN_SECRETOS_VAULT` en `public.procesos_incidencias` cada vez que hay avisos pendientes, y antes puede encolar avisos de «avísame»), una tarea podía meter o quitar filas (reservas, avisos, incidencias), la restauración salía con 4 aunque estuviera bien y `restaurar-respaldo.sh` se detenía sin restaurar los archivos. **Ahora** `restaurar-base.sh` pausa siempre todas las tareas antes del commit, compara y solo después, sin `--pausar-cron` y si la base cuadra (salida 0 o 5), vuelve a activar las que el respaldo traía activas (`inventario.mjs activar`; las pausadas, de `extras.cron_pausadas`). Si no cuadra (4), se quedan todas pausadas y la salida lo dice; si no pudo terminar de comparar (sale con 1 después de `Base restaurada en una sola transacción…`), también se quedan pausadas y `restaurar_base` dice que la base sí quedó restaurada; si no se pudieron activar, también lo dice, la salida sigue en 0 o 5 y `restaurar-respaldo.sh` sigue con los archivos, con un aviso. Así el «restaurar» de verdad (y la prueba 5 del arnés) ya no puede salir con 4 al azar por pg_cron: si sale con 4, algo de verdad no cuadra. Ya activas, `avisos-saskesita` vuelve a correr cada 5 minutos y, hasta crear los secretos de Vault, mete filas `FALTAN_SECRETOS_VAULT`: eso pasa después de comparar y es lo que dice el runbook («Después de restaurar»).
  - **Si sale con 4 de verdad, o con 1 después de `Base restaurada en una sola transacción…` (no pudo terminar de comparar: la base ya está restaurada):** `restaurar-respaldo.sh` se detiene con «No sigas con los archivos», las tareas de pg_cron se quedan pausadas y un segundo `restaurar` al mismo proyecto se niega (ya no está vacío). Claude revisa con la usuaria qué no cuadra (o por qué no se pudo comparar) antes de seguir. Si deciden usar esa base, hoy no hay una orden para restaurar solo los archivos; con la usuaria, paso a paso en el chat y con las claves que ella pega (Claude nunca las usa): bajar el mismo paquete (`respaldar-archivos.mjs bajar-base NOMBRE CARPETA`, con `RESPALDO_URL`/`RESPALDO_KEY`), sacar solo el inventario (`gpg -d CARPETA/paquete.tar.gz.gpg | tar xzf - -C CARPETA manifiesto.json`, con la contraseña de los respaldos) y correr `respaldar-archivos.mjs restaurar CARPETA/manifiesto.json` con `RESPALDO_*`, `RESTAURAR_URL`/`RESTAURAR_KEY` del proyecto nuevo y `BACKUP_PASS`; al final, borrar `CARPETA`. Para las tareas de pg_cron (y también si la salida dice «no pude volver a activar las tareas»), Claude le pasa el SQL que imprime `node inventario.mjs activar CARPETA/manifiesto.json` (solo nombres de tareas; vuelve a activar las que venían activas y revisa que queden así) para pegarlo en el SQL Editor del proyecto nuevo.
- **Riesgos que solo se ven en producción:** (1) si GoTrue o Storage de producción tienen columnas que la CLI 3.5.0 no crea, la prueba semanal sale con la salida 3: hay que subir la versión fija de la CLI en los dos workflows (y en `pruebas-bd.yml`); (2) si las invariantes de producción no salen vacías, la prueba semanal sale con la salida 5 aunque la restauración esté bien; (3) GitHub desactiva los workflows programados de un repositorio público tras 60 días sin actividad (el runbook lo dice); (4) el usuario puede no tener lugar para un segundo proyecto gratis (la Tarea 15 lo detiene).
- **Claude nunca** usa las claves del proyecto de respaldos ni de producción, nunca corre `restaurar-respaldo.sh` sin `DESTINO=local` y nunca lanza los workflows: eso es la Tarea 15, del usuario.
