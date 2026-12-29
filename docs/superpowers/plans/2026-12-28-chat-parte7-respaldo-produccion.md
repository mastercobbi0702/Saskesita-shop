# Parte 7 · Respaldo, WhatsApp de punta a punta, invariantes y producción Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar el PR del chat: el respaldo diario copia el depósito `mensajes`, la Etapa B del runbook suma lo del chat, una E2E prueba que WhatsApp sale de «Mi pedido» y «Mi cuenta» y se queda donde debe, la simulación del día revisa C1 a C6, y los scripts de producción (fuera de git) llevan la 0053 y la 0054 a producción con su cadena `chat.sh`, sus ensayos locales y la matriz R15.

**Architecture:** Las Tareas 1 a 4 cambian archivos del repositorio, con TDD y un commit cada una. Las Tareas 5 a 8 viven en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/` (fuera de git, sin commit): copian `aplicar-0052.sh` y `mejoras-panel.sh`, suman la 0053 y la 0054 a `lecturas.mjs` y `fijar.mjs`, y se prueban con ensayos que solo hablan con la pila local y con el `gh` y el `curl` falsos. La Tarea 9 rehace la pila desde cero, corre la regresión completa y abre el PR en borrador.

**Tech Stack:** Next.js 16, Supabase (Postgres 15, Storage), Vitest, Playwright con `@axe-core/playwright`, Node 22 (`scripts/respaldar-archivos.mjs`), Bash (`lib-prod.sh`, `lib-cadena.sh`), Python 3 (matriz R15), `gh` y `jq`.

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`: secciones 1 a 3 (alcance y decisiones), 2b (excepciones de WhatsApp), 13.1 y 13.2 (lo que sale de «Mi pedido»), 14 (respaldo), 15.2-5 (la E2E de WhatsApp), 15.3 (C1 a C6), 16.1, 16.2, 16.4, 16.8, 16.9 y 16.12 (producción y Etapa B), 19 (fuera del alcance y los dos arreglos aparte) y 20 (riesgos).

**Contrato:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/plans/2026-12-28-chat-00-contrato.md`: sección 2 (P7, Tareas 1 a 9), 4 (G1 a G30), 5.12 a 5.14 y las decisiones D25, D38 y D39.

## Global Constraints

- **G1 · Definición vigente (R1).** Antes de redefinir una función se busca su última definición: `grep -n "function public.<nombre>(" saskesita/supabase/migrations/00*.sql | tail -1`, y se compara con `pg_get_functiondef` en la base local.
  - Se copia **completa** con `create or replace function public.<nombre>(`, escrito así, literal: las pruebas de los runbooks buscan esa forma.
  - Cada cambio se marca con `-- 0053:` o `-- 0054:`.
- **G2 · Una dueña por función.** La tabla de 5.2 (y la de 5.6 para la 0054) dice qué tarea escribe cada función. Ninguna otra la toca.
- **G3 · Forma de la migración (R2).**
  - Cabecera como `0052_corregir_envio.sql:1-24`.
  - `begin;` y `commit;`, cada uno en su línea; `set local lock_timeout = '5s';` y `set local statement_timeout = '60s';`.
  - La guarda va primero, en un bloque que empieza con la línea `do $$ begin` y termina con la línea `end $$;`.
  - Re-ejecutable: `create … if not exists`, `create or replace`, `drop … if exists` antes de `create policy` y de `create trigger`, y `on conflict` en el depósito.
  - `notify pgrst, 'reload schema';` antes del `commit;`.
  - Cuerpos entre `$$`, nunca `begin atomic`.
- **G4 · Guarda de cadena.** La 0053 se niega sin la 0052 y la 0054 sin la 0053, con los textos exactos de 5.1 y 5.6.
- **G5 · Permisos explícitos (R3).** Toda función nueva o redefinida lleva `revoke all on function … from public, anon, authenticated, service_role;` y después su `grant execute` de 5.2 o 5.6. Al redefinir se repiten los permisos de hoy.
- **G6 · Nada se enciende.** `version_esquema()` sigue en 36. Ninguna migración ni prueba deja la tienda encendida fuera de una transacción que se deshace o de la compuerta de las specs encendidas.
- **G7 · Tipos a mano (R4).**
  - `src/types/supabase.ts` se edita a mano, en las anclas de 5.8. Prohibido `npm run types:db`.
  - Para comparar: `npx supabase gen types typescript --local > <scratchpad de la sesión>/tipos.ts`, sin sobrescribir nada del repo.
  - Las funciones de disparador no van en los tipos.
- **G8 · Nunca producción (R5).**
  - Solo la pila local del worktree: API 54331, base 54332, Mailpit 54334. Antes de una prueba de base se confirma con `npx supabase status`.
  - Nunca los puertos 54321, 54322, 55321 ni 55322; nunca `--linked`, `db push`, `hnhregqfoosabkworvgt`, `*.supabase.co`, `saskesitashop.com.mx` ni Vercel.
  - Nunca se leen, crean ni cambian archivos `.env*`.
- **G9 · Cómo se aplica en local (R6).**
  - Antes de `psql`, `node` o `npx`: `export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH`.
  - Desde `saskesita/`: `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql`, **dos veces seguidas** (lo mismo con la 0054).
- **G10 · Comandos de prueba.** Desde `saskesita/`:
  - `npx vitest run --project unit <ruta>`, y lo mismo con `--project contract`, `--project integracion` o `--project rls`;
  - lo que quita o redefine funciones (reversas, guardas y bloques «tras la reversa»): `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism <ruta>`, sola;
  - tipos: `npx tsc --noEmit`; estilo: `npx eslint <rutas>`.
- **G11 · Playwright (R7).**
  - Siempre con `-c playwright.fase7a.config.ts`: puerto 3100, no versionado, y construye solo salvo `PW_YA_CONSTRUIDO=1`.
  - Specs encendidas: `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 <spec>`. Con `--project encendido-movil` para las del celular (con las mismas variables) y `--project admin` para las del panel sin encender. Las reglas de esas órdenes y de las pruebas que apagan la tienda están en 5.12 («E2E con la tienda encendida y apagada»).
  - Para correr varias seguidas: `NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build` una vez y luego `PW_YA_CONSTRUIDO=1`.
- **G12 · Reversas y runbook únicos (R8).** `saskesita/supabase/reversa/reversa-0053.sql` y `reversa-0054.sql`; un solo runbook, `docs/runbooks/antes-de-encender.md`.
- **G13 · Scripts de producción (R9).** Solo P7·T5 a P7·T8 escriben en `.superpowers/`. Ninguna otra tarea lo toca.
- **G14 · SQL completo.**
  - Todo bloque de SQL de un plan va entero, sin «…».
  - `set search_path = ''` y nombres con su esquema (`public.`, `storage.`, `extensions.`, `auth.`).
  - Los códigos de error van literales, `raise exception 'CHAT_…'` o `'error', 'CHAT_…'`, para que `errores-codigos-sql.test.ts` los lea.
  - El texto de una guarda lleva espacios, para que esa prueba no lo tome por código.
- **G15 · Cierre de cada parte (R6).** Desde `saskesita/`:
  1. `npx supabase db reset`;
  2. `node scripts/sembrar-qa.mjs`;
  3. `npx playwright test -c playwright.fase7a.config.ts --project setup`;
  4. la regresión: `npx tsc --noEmit`, `npm run lint`, `npm run test:ci`, `npm run test:db`, las de `PRUEBA_ENCENDIDO=1` que toque la parte (P2, P6 y P7 corren todas las `reversa-*`, `guarda-*` y `runbook-*`) y las E2E de la parte.

  Solo hace commit si algo cambió.
- **G16 · Caché (R10).** El chat no tiene caché: ninguna acción del chat llama a `updateTag` ni a `revalidateTag`. Las acciones que ya existen y se tocan (P6·T7) conservan sus `updateTag`.
- **G17 · Códigos (R11).** Cada código nuevo va en `codigos.ts`, con el texto exacto de 5.7, y en `DEL_CONTRATO` de `tests/unit/errores-codigos.test.ts`, en la misma tarea que lo lanza por primera vez.
- **G18 · Textos (R12).**
  - Español de México. «tienda web», nunca «app»; «código», no «token», en lo que se ve.
  - «WhatsApp» es nombre propio.
  - Lo que viene del documento legal se copia, sin parafrasear.
  - Ningún texto de `codigos.ts` lleva «app», «crédito», «garantía» ni «depósito» (`errores-codigos.test.ts`).
- **G19 · Commits (R13).**
  - Un commit por tarea, en español, con los prefijos de la sección 1 y `git add` de rutas explícitas (nunca `-A` ni `.`).
  - El mensaje termina con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Solo P7·T9 hace push y abre el PR en borrador. Nadie fusiona. Nada de secretos: el repo es público por ahora.
- **G20 · Sesiones de prueba (R14).** No se enrolan factores en la administradora compartida (`tests/.auth/admin.json`). Las E2E nuevas usan `ipDePrueba()` y sus propias usuarias (`crearUsuario`, `crearAdmin`).
- **G21 · Matriz (R15).** Solo P7·T8, con `.superpowers/scripts/matriz/cierre-chat.py`.
- **G22 · Datos de prueba.**
  - Lo sembrado lleva `MARCA` (`tests/helpers/entorno.ts`) y se limpia con `limpiarPorMarca` o `limpiarTodo`.
  - Las fotos subidas al depósito `mensajes` se borran con `borrarFotosChatDePrueba()` (5.12).
  - Nunca se vacían las tablas del chat de la base compartida fuera de una transacción que se deshace.
- **G23 · Sin `router.refresh` en el panel (bug de Next #86055).** Las acciones del panel terminan con `useAccionPanel().ejecutar` (recarga dura) o con `window.location.assign`. `Conversacion` nunca recarga ni llama a `router.refresh`: guarda su propio estado y lee con sus acciones.
- **G24 · Service role solo en el servidor.** `crearClienteAdmin()` solo en archivos `"use server"`, en rutas y en módulos con `import "server-only"`. Las seis funciones de la clienta solo se llaman desde `acciones-chat.ts`, `src/lib/chat/leer.ts` y las dos rutas de foto de la clienta.
- **G25 · RPC con nombre literal.** Las llamadas del chat se escriben `.rpc("nombre", { … })`, con el nombre literal: `rpc-revocadas.test.ts` las busca así. Nada de `llamar(fn)` con el nombre en una variable.
- **G26 · Anclas de texto.** Los Modify llevan la línea exacta que se busca (sección 6). Los números de línea son solo una ayuda.
- **G27 · Huellas al día.** Los md5 y los atributos de los runbooks §0053 y §0054 salen del archivo final. Quien cambie después el SQL de una de las dos migraciones vuelve a sacarlos y actualiza el runbook y sus pruebas en la misma tarea.
- **G28 · Lo aceptado.** Se construye con los cinco puntos del principio de este contrato. No se hace nada de «Si no se aceptan las excepciones». Nunca se registra una CLABE por mensaje. El riesgo 16 queda fuera. No hay botón para borrar la cuenta.
- **G29 · Textos para el abogado.** Todo texto nuevo que ve la clienta va en «Textos nuevos para el abogado» del plan, y P2·T7 y P6·T5 lo juntan en el runbook.
- **G30 · Accesibilidad.** Cada pantalla nueva pasa axe dentro de su spec (`@axe-core/playwright`, como `tests/hoy-colas.admin.spec.ts`). Las fotos llevan `alt`, los botones nombre y los íconos decorativos `aria-hidden`.

**Las de esta parte:**
- **P7-1 · Fuera de git.** Las Tareas 5 a 8 escriben solo en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/` (G13): no tienen commit y terminan con un paso «sin commit». Nunca se corre `chat.sh`, `aplicar-0053.sh` ni `aplicar-0054.sh` sin `DESTINO=local`: los ensayos lo ponen solos.
- **P7-2 · Base de los ensayos.** Los ensayos piden la base local en 0052 (`npx supabase db reset --version 0052`, desde `saskesita/`) y dejan la pila en otro estado. Después de los tres, la pila vuelve con el cierre de G15 (Tarea 9). Mientras corren, nadie más usa la pila 54331/54332.
- **P7-3 · Orden.** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9. La 5 lee el runbook que deja la 2 (las ORIGEN anotan su commit). La 8 resuelve los títulos de las pruebas de las Tareas 1 a 4 y de las Partes 1 a 6, que ya tienen que estar en el árbol.
- **P7-4 · Prefijos.** `feat(chat):` (Tarea 1), `docs(chat):` (Tarea 2) y `test(chat):` (Tareas 3 y 4); el commit de cierre, si hace falta, `test(chat):`.
- **P7-5 · Nada de `tests/MATRIZ-DE-PRUEBAS.md`.** No está en el contrato: no se toca (la matriz R15 es la de `.superpowers/`, Tarea 8).

## Mapa de archivos

| Archivo | Tarea | Qué |
|---|---|---|
| `scripts/respaldar-archivos.mjs` | 1 | `DEPOSITOS` suma `"mensajes"` (`:35`); el texto de `:11` dice 5 |
| `.github/workflows/respaldo-diario.yml` | 1 | El comentario de `:4` y el nombre del paso de `:114` |
| `docs/runbooks/respaldo.md` | 1 | `:19-20`, `:48` y `:63` dicen cinco; la frase del depósito «mensajes» que no existe |
| `saskesita/tests/unit/respaldo-workflow.test.ts` | 1 | `:127-128`, `:167` y `:372`, y un caso nuevo de los textos |
| `saskesita/tests/integracion/respaldar-archivos.test.ts` | 1 | Un archivo en `mensajes` y las cuentas de `:110-111`, `:138`, `:148`, `:192` y `:198` |
| `docs/runbooks/antes-de-encender.md` | 2 | «Etapa B»: el punto nuevo del chat antes de encender y el humo después |
| `saskesita/tests/integracion/runbook-0053.test.ts` | 2 | Un `describe` nuevo al final |
| `saskesita/tests/chat-whatsapp.encendido.spec.ts` | 3 | Crear: 15.2-5 |
| `saskesita/tests/helpers/simulacion-bd.ts` | 4 | `invariantesDelDia` suma `violacionesChat()` de la corrida |
| `saskesita/tests/integracion/chat-conservacion.test.ts` | 4 | El caso nuevo al final de «Invariantes del chat C1 a C6» |
| `.superpowers/scripts/aplicar-0053.sh` | 5 | Crear (fuera de git) |
| `.superpowers/scripts/aplicar-0052.sh` | 5 | `SIGUIENTE="0053"` |
| `.superpowers/scripts/mejoras-panel.sh` | 5 | El freno de la reversa (contrato 5.14: T5) |
| `.superpowers/scripts/cadena/lecturas.mjs` | 5, 6 | `MANIFIESTO` y `HUELLA` de la 0053 y la 0054 |
| `.superpowers/scripts/cadena/fijar.mjs` | 5, 6, 7 | `RAMA_DE`, el ciclo y el bloque de `prod/chat/` |
| `.superpowers/prod/0053/` | 5 | Lo escriben `lecturas.mjs generar` y `fijar.mjs fijar` |
| `.superpowers/scripts/pruebas/probar-aplicar-0053.sh` | 5 | Crear: casos 1 a 8 |
| `.superpowers/scripts/aplicar-0054.sh` | 6 | Crear |
| `.superpowers/prod/0054/` | 6 | Lo escriben `lecturas.mjs` y `fijar.mjs` |
| `.superpowers/scripts/pruebas/probar-aplicar-0054.sh` | 6 | Crear: casos 1 a 7 |
| `.superpowers/scripts/chat.sh` | 7 | Crear: copia de `mejoras-panel.sh` |
| `.superpowers/prod/chat/` | 7 | `respaldar-comprobantes.mjs` y `ORIGEN.txt` |
| `.superpowers/scripts/pruebas/probar-chat.sh` | 7 | Crear: casos 1 a 8 |
| `.superpowers/scripts/matriz/cierre-chat.py` | 8 | Crear |
| `.superpowers/reorganizacion/inventario-flujos-2026-12-16.json` | 8 | Lo escribe `cierre-chat.py --escribir` |

## Interfaces que comparte todo el plan

Copia de las secciones 5.12 (lo que usa esta parte), 5.13 y 5.14 del contrato.

### 5.12 Ayudantes de prueba (lo que usa esta parte)

**`tests/helpers/chat-e2e.ts`** (Playwright). P3·T6 lo crea; P4·T10 (Step 3) y P5·T7 agregan al final. Las firmas de P4·T10 son fijas: P5·T7 las usa tal cual.
```ts
// P3·T6
/** La región de la conversación: «Mensajes con la tienda» en «Mi pedido» o la de «Mi cuenta → Mensajes». */
export function seccionMensajes(page: Page): Locator;
export async function escribirYEnviar(page: Page, texto: string): Promise<void>;
export async function adjuntar(page: Page, archivos: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void>;
/** _chat_registrar_mensaje como postgres, del lado de la tienda: el mismo efecto que contestar en el panel. */
export async function contestarDesdeLaBase(o: { conversacionId: string; texto: string; personalId?: string | null }): Promise<number>;
export async function conversacionDe(o: { clienteId?: string; pedidoId?: string }): Promise<string | null>;
// P5·T7
/**
 * Pone `enviar_desde` en el pasado a los avisos pendientes de esa conversación, quita la pausa de la bandeja
 * (como abrirBandejaDe), llama POST /api/avisos/procesar con `Bearer ${process.env.CRON_SECRET}` hasta que no
 * quede ninguno pendiente de ella (cinco vueltas como máximo) y vuelve a pausar (como cerrarBandeja).
 */
export async function adelantarAvisosChat(request: APIRequestContext, conversacionId: string): Promise<void>;
```

**`tests/helpers/chat.ts`** (D23; lo que usa la Tarea 4). Todo lo que siembra lo hace como `postgres` (con `c` si llega, como `consultaPg`):
```ts
// P1·T1
export async function sembrarConversacion(o: { clienteId?: string; pedidoId?: string; creadaEn?: Date }, c?: Client): Promise<string>;
/** Solo la fila (no mueve marcas ni encola avisos). */
export async function sembrarMensaje(
  o: {
    conversacionId: string;
    autor: "clienta" | "tienda";
    texto?: string;
    personalId?: string | null;
    pedidoId?: string | null;
    accesoId?: string | null;
    creadoEn?: Date;
  },
  c?: Client,
): Promise<number>;
export interface MarcasConversacion {
  estado?: "abierta" | "resuelta";
  esperando_desde?: Date | null;
  tienda_leyo_hasta?: number;
  clienta_leyo_hasta?: number;
  tienda_sin_leer_desde?: Date | null;
  clienta_sin_leer_desde?: Date | null;
  ultimo_mensaje_en?: Date | null;
  ultimo_autor?: "clienta" | "tienda" | null;
}
export async function fijarMarcas(id: string, marcas: MarcasConversacion, c?: Client): Promise<void>;
```

**`tests/helpers/invariantes.ts`** (P2·T3):
```ts
export const SQL_INVARIANTES_CHAT = readFileSync(resolve(process.cwd(), "supabase/snippets/invariantes_chat.sql"), "utf8");
/** C1 a C6 (diseño 15.3) en toda la base. `clave` es siempre el id de la conversación. */
export async function violacionesChat(c?: Client): Promise<Violacion[]>;
```
`supabase/snippets/invariantes_chat.sql` regresa las columnas `invariante` (`'C1'` a `'C6'`), `clave` (`conversacion_id::text`) y `detalle` (con el id del mensaje cuando aplica). Quien la usa en la base compartida filtra por sus conversaciones.

**`tests/helpers/simulacion-bd.ts`** (P7·T4): `invariantesDelDia` suma las de `violacionesChat()` cuya `clave` es una conversación de la corrida (de una clienta o un pedido con `email like o.patron`), con el texto `${v.invariante} ${v.clave}: ${v.detalle}`. Va inmediatamente antes de la línea `  return rotas;` de esa función.

**E2E con la tienda encendida y apagada.**
- Toda prueba que llame a `apagarTienda()` (`tests/helpers/encendido.ts`) para comprobar algo «apagado» lleva `test.skip(TIENDA_ENCENDIDA, …)` (`tests/helpers/entorno.ts`). Sin eso, la corrida nocturna (`TIENDA_ENCENDIDA=1`) la rompe, porque `apagarTienda` regresa a la configuración del globalSetup, que ya está encendida.
- Toda orden que corre los proyectos `encendido` o `encendido-movil` lleva `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=` (G11), y su «Esperado» pide «ninguna saltada». `CRON_SECRET=desechable-chat` es el único valor desechable de todos los planes: no dispara gitleaks.
- Toda orden con `TIENDA_ENCENDIDA=1` (la pasada encendida de cualquier proyecto, como `compra-topes.dinero.spec.ts` en P3·T8 y P3·T10) lleva también `--workers 1` y `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`. Sin ellas, el globalSetup (`tests/global-encendida.ts`, que llama a `revisarOrdenEncendida` de `tests/helpers/guardas-encendida.ts`) se niega con «No se encendió nada.» y la orden falla.

**La simulación de 10,000 operaciones con el chat** (15.3; problema 3 de la sección 8 y D38) queda **fuera de este PR**: va en la simulación general de la tienda web, que el usuario pidió para después del chat. Ahí se revisan, además de C1 a C6, que una clienta nunca lea la conversación de otra, que cada ronda sin leer de más de 15 minutos tenga exactamente un aviso y que ninguna foto quede sin fila. En este PR, `simulacion-mes.test.ts` ya revisa C1 a C6 cada día por `invariantesDelDia` (P7·T4).

### 5.13 Runbook y lecturas de la cadena

**Dónde van** (`docs/runbooks/antes-de-encender.md`, D25):
- §0053 (P2·T7) se inserta inmediatamente antes de la línea `## Etapa B · lo que falta para encender`, y termina con una línea `---` y una línea en blanco. §0054 (P6·T5) va igual, después de §0053.
- Encabezados: `## §0053 · Chat entre clientas y la tienda` y `## §0054 · El mensaje como constancia`. Debajo, como §0052, la línea de «Archivos:» y «Diseño:», y las partes `### Qué hace`, `### Previas (solo lectura)`, `### Aplicar`, `### Verificación (solo lectura)`, `### Reversa`, `### Ensayo en local` y `### Textos nuevos para el abogado`.
- En `### Reversa`, antes de sus consultas, las líneas `**Previas de la reversa (solo lectura).**` y `**Verificación tras la reversa.**`, cada una antes de las suyas.
- La frase de §0051 (P2·T7): la línea que hoy es ``**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0051, y sus atributos (como en la §0045): las cinco nuevas y `tareas_hoy`. Esperado: **ninguna fila**.`` pasa a llevar, justo antes de «Esperado», la frase `Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección.` (con un espacio antes y otro después). Nada más de §0051 cambia.

**Las marcas.** Cada una es el principio de una línea en negritas, una sola vez en su sección, seguida de su bloque ```` ```sql ````. Los «Esperado» van en el formato de `psql -A -t -F '|'`:

| Sección | Carpeta y archivo | Marca | Esperado |
|---|---|---|---|
| §0053 | `previas/10-necesita` | `**a) Lo que la 0053 necesita.**` | ninguna fila |
| §0053 | `previas/11-sin-aplicar` | `**b) Todavía no se aplicó.**` | `t\|f\|0052\|20261003004736` |
| §0053 | `previas/12-funciones-de-antes` | `**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.**` | ninguna fila |
| §0053 | `previas/13-sin-chat` | `**d) Nada del chat existe todavía.**` | ninguna fila |
| §0053 | `previas/14-avisos` | `**e) La tarea de avisos.**` | informativa |
| §0053 | `verificar/10-objetos` | `**1. Tablas, depósito, políticas y funciones.**` | ninguna fila |
| §0053 | `verificar/11-permisos` | `**2. Permisos de las funciones y de las tablas.**` | ninguna fila |
| §0053 | `verificar/12-huella` | `**3. Huella por función.**` | ninguna fila (27 renglones) |
| §0053 | `verificar/13-apagada` | `**4. Nada se encendió.**` | `36\|f` |
| §0053 | `reversa-previas/10-lo-que-hay` | `**i) Lo que hay en el chat.**` | informativa |
| §0053 | `reversa-verificar/10-lo-nuevo` | `**i) Las funciones nuevas ya no están.**` | ninguna fila |
| §0053 | `reversa-verificar/11-funciones` | `**ii) Las cuatro funciones, como antes de la 0053.**` | ninguna fila |
| §0053 | `reversa-verificar/12-se-quedo` | `**iii) Lo que se quedó porque tenía datos.**` | informativa |
| §0054 | `previas/10-necesita` | `**a) Lo que la 0054 necesita.**` | ninguna fila |
| §0054 | `previas/11-sin-aplicar` | `**b) Todavía no se aplicó.**` | `t\|f\|0053\|20261003004736` |
| §0054 | `previas/12-funciones-de-antes` | `**c) Las cinco, como las dejó la cadena.**` | ninguna fila |
| §0054 | `previas/13-checks` | ``**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.**`` | `CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))\|f` |
| §0054 | `verificar/10-objetos` | `**1. Lo nuevo.**` | ninguna fila |
| §0054 | `verificar/11-permisos` | `**2. Permisos.**` | ninguna fila |
| §0054 | `verificar/12-huella` | `**3. Huella por función.**` | ninguna fila (8 renglones) |
| §0054 | `verificar/13-apagada` | `**4. Nada se encendió.**` | `36\|f` |
| §0054 | `reversa-previas/10-por-chat` | `**i) Lo que quedó «por chat».**` | informativa |
| §0054 | `reversa-verificar/10-lo-nuevo` | `**i) Lo nuevo ya no está.**` | ninguna fila |
| §0054 | `reversa-verificar/11-funciones` | `**ii) Las cinco funciones, como antes de la 0054.**` | ninguna fila |
| §0054 | `reversa-verificar/12-devoluciones` | ``**iii) `devoluciones`.**`` | informativa |

- Lo que pide cada consulta es lo del diseño 16.6 y 16.7, con las reglas de 16.11 (comentarios, deriva de formato, historial, cron y Vault, Storage, datos y nombres de los CHECK).
- La huella (verificación 3) usa la forma de la verificación 3 de §0052: `md5(p.prosrc)` y los atributos con `concat_ws`, con los valores del archivo final (G27). La previa c compara el md5 sin espacios de 5.4 (§0053) y 5.6 (§0054).
- `runbook-0053.test.ts` y `runbook-0054.test.ts` buscan estas marcas con la forma de `runbook-0052.test.ts` (`seccion()` desde el encabezado hasta el siguiente `\n## `, y `consulta(marca)`, que falla si una marca sale dos veces).

**`.superpowers/scripts/cadena/lecturas.mjs`** (P7·T5 y P7·T6):
- En `MANIFIESTO`, inmediatamente antes de la línea del comentario `  // B7-bis T9: la limpieza de los pedidos de prueba (limpiar-pedidos.sh). …`, las entradas `"0053"` (P7·T5) y, debajo, `"0054"` (P7·T6), cada una con un comentario de una línea y un renglón por fila de la tabla de arriba: `["previas", "10-necesita", "**a) Lo que la 0053 necesita.**", NADA]`, …; informativa = `INFO`, ninguna fila = `NADA`.
- En `HUELLA`, inmediatamente después de `  "0052": "**3. Huella por función.**",`, los renglones `  "0053": "**3. Huella por función.**",` (P7·T5) y `  "0054": "**3. Huella por función.**",` (P7·T6).
- `DE_ANTES`, `CADENA` y `ENCABEZADO` no cambian.

### 5.14 Producción (fuera de git; P7·T5 a P7·T8, G13)

**Scripts nuevos**, copias con los valores del diseño 16.8, literal:
- `.superpowers/scripts/aplicar-0053.sh` (P7·T5), copia de `aplicar-0052.sh`: `ID="0053"`, `MIGRACION="0053_chat.sql"`, `NOMBRE="chat"`, `REVERSA="reversa-0053.sql"`, `ANTERIOR="0052"`, `SIGUIENTE="0054"`, `RAMA_CADENA="feat/chat"`, `PUBLICADA_CADENA="chat-publicada"`, y su `TITULO`, `RUNBOOK` («docs/runbooks/antes-de-encender.md §0053»), `QUE_HACE` y las `HUELLAS` que llena `fijar.mjs`.
- `.superpowers/scripts/aplicar-0054.sh` (P7·T6): `ID="0054"`, `MIGRACION="0054_constancia_chat.sql"`, `NOMBRE="constancia_chat"`, `REVERSA="reversa-0054.sql"`, `ANTERIOR="0053"`, `SIGUIENTE=""`, las mismas `RAMA_CADENA` y `PUBLICADA_CADENA`, y en su `QUE_HACE` la frase «Es la última de la cadena: después de su verificación, chat.sh fusiona el PR».
- `.superpowers/scripts/chat.sh` (P7·T7), copia de `mejoras-panel.sh` con los cinco renglones de valores del diseño 16.8 y los cambios de esa sección: `pr_de_la_rama` con `select(.headRefName == "feat/chat")`, `exige_marca mejoras-panel-publicada` al entrar, «5 depósitos» y «la 0053 y la 0054» en los textos, el ALTO de la última sin verificar con la 0054, la reversa con un solo LISTO (la 0054 y luego la 0053) y las marcas `chat-respaldo` y `chat-publicada`.
- Ensayos (diseño 16.9): `pruebas/probar-aplicar-0053.sh` (P7·T5), `pruebas/probar-aplicar-0054.sh` (P7·T6) y `pruebas/probar-chat.sh` (P7·T7), con sus casos 1 a 8, 1 a 7 y 1 a 8.

**Cambios en scripts que ya existen:**
- `aplicar-0052.sh` (P7·T5): la línea `SIGUIENTE=""` pasa a `SIGUIENTE="0053"   # la 0053 (cadena del chat) va encima: su reversa va antes que la de esta`.
- `mejoras-panel.sh` (P7·T5, porque lo necesita el caso 5 de `probar-aplicar-0053.sh`): inmediatamente después de las dos líneas `# ── reversa: primero el código, con un solo LISTO para las 2 ────────────────` y `if [ "$1" = reversa ]; then`, el freno del diseño 16.8, literal, con la forma de `antes-de-encender.sh:370-373`:
  ```bash
    # La 0053 (cadena del chat) va encima de la 0052: su reversa va antes que la de esta cadena.
    if tiene_marca 0053-aplicada || tiene_marca 0053-verificada; then
      alto "la 0053 sigue aplicada: primero bash ${S}/chat.sh reversa"
    fi
  ```
- `cadena/fijar.mjs`:
  - (P7·T5) `const RAMA_DE = (id) => (id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");` pasa a `const RAMA_DE = (id) => (id >= "0053" ? "feat/chat" : id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");`;
  - (P7·T5 suma `"0053"`, P7·T6 suma `"0054"`) `for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052"]) {` termina en `"0052", "0053", "0054"]) {`;
  - (P7·T7) inmediatamente antes de la línea `if (modo === "revisar") {`, un bloque como el de «Parte 2 (0052)» que copia `scripts/respaldar-comprobantes.mjs` a `prod/chat/`, escribe su `ORIGEN.txt` (`feat/chat@<commit>`) y llena las `HUELLAS` de `chat.sh`.
- `antes-de-encender.sh`, `aplicar-0036.sh` y `reversa-0052.sql` no cambian (diseño 16.8).

**Carpetas** (las arma `fijar.mjs fijar` después de `lecturas.mjs generar`): `prod/0053/`, `prod/0054/` y `prod/chat/`, con lo que lista el diseño 16.8.

**Lo que este plan no hace.** «Claude revisa la cabeza del PR» (diseño 16.2, paso 2: `fijar.mjs revisar` y la línea `<N>|feat/chat|<sha>` en `.superpowers/estado/cadena-revisada.txt`) se hace cuando el usuario va a correr `chat.sh`, con la cabeza final del PR. P7·T9 lo deja escrito en el cuerpo del PR. Los ensayos lo prueban con su propio estado.


---

### Task 1: Respaldo con cinco depósitos

**Files:**
- Modify: `scripts/respaldar-archivos.mjs:11` y `:35`
- Modify: `.github/workflows/respaldo-diario.yml:4` y `:114`
- Modify: `docs/runbooks/respaldo.md:19-20`, `:48`, `:63` y `:67`
- Test: `saskesita/tests/unit/respaldo-workflow.test.ts:127-128`, `:167` y `:372-375`
- Test: `saskesita/tests/integracion/respaldar-archivos.test.ts:26-32`, `:110-111`, `:138`, `:148`, `:192` y `:198`

**Interfaces:**
- Consumes: el depósito `mensajes` de la 0053 (P1·T1: privado, 5 MB, jpeg, png y webp), ya creado en la pila local; `paso(yml, nombre)`, `leer(ruta)`, `SCRIPT`, `DIARIO`, `DIARIO_YML` y, dentro de su `describe`, `RUNBOOK` y `punto(inicio)` de `respaldo-workflow.test.ts`; `ORIGEN`, `correr(args)` y `enRespaldo(carpeta)` de `respaldar-archivos.test.ts`.
- Produces: `const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos", "mensajes"];` y el paso `Archivos de los cinco depósitos (cifrados; solo sube lo nuevo)`. La Tarea 8 resuelve los títulos `respalda los cinco depósitos y limpia a los 90 días` y `la primera corrida crea el depósito privado`.

- [ ] **Step 1: Las pruebas unitarias piden cinco depósitos (fallan)**

En `saskesita/tests/unit/respaldo-workflow.test.ts`, el caso de `:127-131`:

```ts
  it("respalda los cuatro depósitos y limpia a los 90 días", () => {
    expect(SCRIPT).toContain('const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos"];');
    expect(DIARIO).toContain('respaldar-archivos.mjs" archivos "$TRABAJO/base"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" limpiar --dias 90');
  });
```

queda:

```ts
  it("respalda los cinco depósitos y limpia a los 90 días", () => {
    expect(SCRIPT).toContain('const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos", "mensajes"];');
    expect(DIARIO).toContain('respaldar-archivos.mjs" archivos "$TRABAJO/base"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" limpiar --dias 90');
  });

  it("los textos del script, del workflow y del runbook dicen cinco depósitos (0053: mensajes)", () => {
    const runbook = leer("docs/runbooks/respaldo.md");
    expect(SCRIPT).toContain("lista los 5 depósitos del origen");
    expect(DIARIO_YML).toContain("# devoluciones, productos y mensajes, CIFRADOS en el runner");
    expect(runbook.replace(/\s+/g, " ")).toContain(
      "`comprobantes`, `reembolsos`, `devoluciones`, `productos` y `mensajes` (las fotos del chat), **una sola vez**",
    );
    expect(runbook).toContain("(solo lee los cinco depósitos)");
    for (const t of [SCRIPT, DIARIO_YML, runbook]) expect(t).not.toMatch(/cuatro depósitos|4 depósitos/);
  });
```

En `:167`, la línea

```ts
      const archivos = paso(DIARIO_YML, "Archivos de los cuatro depósitos (cifrados; solo sube lo nuevo)");
```

queda:

```ts
      const archivos = paso(DIARIO_YML, "Archivos de los cinco depósitos (cifrados; solo sube lo nuevo)");
```

Y las líneas de `:372-375`

```ts
    const archivos = punto("- **Archivos de los cuatro depósitos…**");
    for (const t of ["depósito «respaldos»", "`RESPALDO_SUPABASE_URL`", "no esté pausado", "«Pulso…»", "`PROD_SUPABASE_SERVICE_ROLE_KEY`"]) {
      expect(archivos).toContain(t);
    }
```

quedan:

```ts
    const archivos = punto("- **Archivos de los cinco depósitos…**");
    for (const t of [
      "depósito «respaldos»",
      "`RESPALDO_SUPABASE_URL`",
      "no esté pausado",
      "«Pulso…»",
      "`PROD_SUPABASE_SERVICE_ROLE_KEY`",
      // 0053: el código del chat publicado sin la 0053 deja el respaldo sin el depósito «mensajes».
      "el depósito «mensajes» no existe en el origen, el código del chat se publicó sin la 0053",
    ]) {
      expect(archivos).toContain(t);
    }
```

- [ ] **Step 2: Verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/respaldo-workflow.test.ts
```

Esperado: FALLAN 4: `respalda los cinco depósitos…` (el script trae los cuatro), `los textos del script…` (`lista los 4 depósitos`), el de la salida 2 de «archivos» (`paso` no encuentra el paso «Archivos de los cinco depósitos…») y el del runbook (`punto` no encuentra «Archivos de los cinco depósitos…»). Los demás, en verde.

- [ ] **Step 3: El arnés siembra un archivo en `mensajes` (falla)**

En `saskesita/tests/integracion/respaldar-archivos.test.ts`:

1. Después de la línea `const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 2, 3]);` va:

```ts
/** Una foto del chat (0053): bytes distintos de JPG, para que sea un contenido más en el respaldo. */
const JPG_CHAT = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 7, 7]);
```

2. En `ORIGEN`, después de la línea `  { dep: "productos", ruta: \`${MARCA}/respaldo/p2.jpg\`, buf: JPG, tipo: "image/jpeg" },` va:

```ts
  { dep: "mensajes", ruta: `${MARCA}/respaldo/m.jpg`, buf: JPG_CHAT, tipo: "image/jpeg" },
```

3. En «la primera corrida crea el depósito privado…», las líneas

```ts
    expect(r.stdout).toContain("Depósito «productos»: 2 archivos,");
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 4.");
```

quedan:

```ts
    expect(r.stdout).toContain("Depósito «productos»: 2 archivos,");
    expect(r.stdout).toContain("Depósito «mensajes»: 1 archivos,");
    expect(r.stdout).toContain("Archivos: 6 en el inventario; bajados 6, sin cambios 0; subidos al respaldo 5.");
```

4. En «sin índice anterior vuelve a bajar todo…», la línea

```ts
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 0.");
```

queda:

```ts
    expect(r.stdout).toContain("Archivos: 6 en el inventario; bajados 6, sin cambios 0; subidos al respaldo 0.");
```

5. En «comprobar encuentra cada sha256…», la línea

```ts
    expect(ok.stdout.trim()).toBe("Inventario: 5 archivos (4 contenidos distintos); en el respaldo: 4.");
```

queda:

```ts
    expect(ok.stdout.trim()).toBe("Inventario: 6 archivos (5 contenidos distintos); en el respaldo: 5.");
```

6. En «con el índice anterior solo baja lo cambiado», las líneas

```ts
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 0, sin cambios 5; subidos al respaldo 0.");
```

y

```ts
    expect(r2.stdout).toContain("Archivos: 5 en el inventario; bajados 1, sin cambios 4; subidos al respaldo 1.");
```

quedan:

```ts
    expect(r.stdout).toContain("Archivos: 6 en el inventario; bajados 0, sin cambios 6; subidos al respaldo 0.");
```

y

```ts
    expect(r2.stdout).toContain("Archivos: 6 en el inventario; bajados 1, sin cambios 5; subidos al respaldo 1.");
```

El `beforeAll` sube cada fila de `ORIGEN` a su depósito y el `afterAll` la borra: no cambian. Los demás casos usan `ORIGEN` entero, así que la foto del chat entra sola en el inventario y en «cada .gpg se descifra igual al original».

- [ ] **Step 4: Verlo fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status | grep -E "54331|54332"
npx vitest run --project integracion tests/integracion/respaldar-archivos.test.ts
```

Esperado: `status` muestra la API en 54331 y la base en 54332 (G8). FALLA «la primera corrida…» (`Depósito «mensajes»` no sale: el script no lista ese depósito, y dice `Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 4.`); fallan también los que cuentan 6 o comparan el inventario con `ORIGEN`. Si el `beforeAll` falla con «Bucket not found», la pila no tiene la 0053: detente (falta la Parte 1).

- [ ] **Step 5: El script, el workflow y el runbook con cinco depósitos**

En `scripts/respaldar-archivos.mjs`, la línea `:11`

```js
 *   archivos CARPETA            lista los 4 depósitos del origen; baja lo nuevo o cambiado (lo demás
```

queda:

```js
 *   archivos CARPETA            lista los 5 depósitos del origen; baja lo nuevo o cambiado (lo demás
```

y la línea `:35`

```js
const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos"];
```

queda:

```js
const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos", "mensajes"];
```

En `.github/workflows/respaldo-diario.yml`, la línea `:4`

```yaml
# devoluciones y productos, CIFRADOS en el runner (GPG AES256 con BACKUP_PASS) y guardados en el
```

queda:

```yaml
# devoluciones, productos y mensajes, CIFRADOS en el runner (GPG AES256 con BACKUP_PASS) y guardados en el
```

y la línea `:114`

```yaml
      - name: Archivos de los cuatro depósitos (cifrados; solo sube lo nuevo)
```

queda:

```yaml
      - name: Archivos de los cinco depósitos (cifrados; solo sube lo nuevo)
```

En `docs/runbooks/respaldo.md`, las líneas `:19-20`

```markdown
  - `archivos/<sha256>.gpg`: cada archivo de los depósitos `comprobantes`, `reembolsos`, `devoluciones` y
    `productos`, **una sola vez** (si no cambia, no se vuelve a subir).
```

quedan:

```markdown
  - `archivos/<sha256>.gpg`: cada archivo de los depósitos `comprobantes`, `reembolsos`, `devoluciones`,
    `productos` y `mensajes` (las fotos del chat), **una sola vez** (si no cambia, no se vuelve a subir).
```

la línea `:48`

```markdown
| `PROD_SUPABASE_SERVICE_ROLE_KEY` | La clave `service_role` de la tienda web (solo lee los cuatro depósitos) | |
```

queda:

```markdown
| `PROD_SUPABASE_SERVICE_ROLE_KEY` | La clave `service_role` de la tienda web (solo lee los cinco depósitos) | |
```

la línea `:63`

```markdown
- **Archivos de los cuatro depósitos…**: si el mensaje habla del depósito «respaldos» o de «el respaldo», el
```

queda:

```markdown
- **Archivos de los cinco depósitos…**: si el mensaje habla del depósito «respaldos» o de «el respaldo», el
```

y la línea `:67`

```markdown
  `PROD_SUPABASE_SERVICE_ROLE_KEY`. Si solo «algunos archivos no se pudieron bajar», la base sí quedó respaldada
```

queda (dos líneas):

```markdown
  `PROD_SUPABASE_SERVICE_ROLE_KEY`. Si dice que el depósito «mensajes» no existe en el origen, el código del chat se
  publicó sin la 0053: no lo vuelvas a correr y avísale a Claude. Si solo «algunos archivos no se pudieron bajar», la base sí quedó respaldada
```

`restaurar` no cambia: solo revisa los depósitos que traen archivos en el inventario (`respaldar-archivos.mjs:395-401`), así que un respaldo de antes del chat se restaura igual (diseño 14).

- [ ] **Step 6: Verlas pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/respaldo-workflow.test.ts
npx vitest run --project integracion tests/integracion/respaldar-archivos.test.ts tests/integracion/respaldo-buckets.test.ts tests/integracion/restaurar-respaldo.test.ts
npx eslint tests/unit/respaldo-workflow.test.ts tests/integracion/respaldar-archivos.test.ts
cd .. && grep -rn "cuatro depósitos\|4 depósitos" scripts .github docs/runbooks saskesita/tests/unit saskesita/tests/integracion
```

Esperado: todo en verde; en el arnés, «la primera corrida» imprime `Depósito «mensajes»: 1 archivos, 6 bytes.` y `Archivos: 6 en el inventario; bajados 6, sin cambios 0; subidos al respaldo 5.`. `respaldo-buckets.test.ts` (el de `BUCKETS` de `respaldar-comprobantes.mjs`) y `restaurar-respaldo.test.ts` siguen igual: ese script no cambia y `restaurar` solo revisa los depósitos del inventario (diseño 14). El `grep` no imprime nada. `eslint` no revisa `../scripts/` (queda fuera de la ruta base de `saskesita/eslint.config.mjs`): el script lo cubren las dos pruebas.

- [ ] **Step 7: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add scripts/respaldar-archivos.mjs .github/workflows/respaldo-diario.yml docs/runbooks/respaldo.md saskesita/tests/unit/respaldo-workflow.test.ts saskesita/tests/integracion/respaldar-archivos.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): el respaldo diario copia los cinco depósitos (con mensajes)

DEPOSITOS suma «mensajes» (las fotos del chat, 0053); el workflow, el
runbook y sus pruebas dicen cinco. El arnés siembra una foto en mensajes y
revisa que vuelva igual (diseño 14).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


### Task 2: La Etapa B suma el chat

**Files:**
- Modify: `docs/runbooks/antes-de-encender.md`, dentro de `## Etapa B · lo que falta para encender` (hoy `:2840`): el punto 11 de hoy (`11. **\`bash aplicar-0036.sh encender\`.**`) pasa a ser el 12, el 12 de hoy (`12. **Cuando el repositorio vuelva a ser privado…`) pasa a ser el 14, y entran el 11 (el chat, antes de encender) y el 13 (el humo, después).
- Test: `saskesita/tests/integracion/runbook-0053.test.ts`: un `describe` nuevo al final del archivo, después de su último `});`.
- Test (sin cambios, se corre): `saskesita/tests/integracion/runbook-0050.test.ts:214-262` (los textos y el orden de la Etapa B).

**Interfaces:**
- Consumes: `RUNBOOK` y `seccion(encabezado)` de `runbook-0053.test.ts` (P2·T7: `seccion()` corta desde el encabezado hasta el siguiente `\n## `); `describe`, `expect` e `it`, ya importados.
- Produces: el título `la Etapa B suma el chat antes de encender y el humo con un iPhone real después` (la Tarea 8 lo resuelve); los puntos 11 a 14 de la Etapa B, que la Tarea 9 cita en el cuerpo del PR.

- [ ] **Step 1: La prueba que falla**

Al final de `saskesita/tests/integracion/runbook-0053.test.ts`, después de su último `});`:

```ts

describe("Runbook · la Etapa B con el chat (diseño 16.12 y sección 19)", () => {
  const etapaB = seccion("## Etapa B · lo que falta para encender");
  const plano = etapaB.replace(/\s+/g, " ");

  it("la Etapa B suma el chat antes de encender y el humo con un iPhone real después", () => {
    for (const t of [
      "**El chat (§0053 y §0054), antes de encender:**",
      "`bash chat.sh` terminada: las marcas `0053-verificada`, `0054-verificada` y `chat-publicada`",
      "`avisos-saskesita` activa: la previa e de §0053 la muestra",
      "El Aviso de privacidad publicado con «mensajes con la tienda» (12 meses por mensaje y, si se activan, hasta 90 días en las copias de seguridad)",
      "el aviso simplificado `mensajes` revisado por el abogado",
      "Los textos nuevos de «Mi pedido», de los correos (13.3 del diseño del chat, filas 1 a 9) y de las constancias por mensaje, revisados por el abogado y publicados",
      "Las filas 10 y 11 de 13.3 (la bonificación), con la versión del abogado, en un PR aparte que cambia juntos",
      "`saskesita/src/lib/avisos/plantillas/componer.ts:331-334`",
      "`saskesita/src/lib/avisos/plantillas/dinero.ts:99-102`",
      "`saskesita/src/lib/legales/politica-fase3.ts:76`",
      "esos dos correos siguen con «Ver mi pedido», sin `botonChat`",
      "Dos arreglos aparte, después del PR del chat y antes de encender",
      "la cuota en MB de los comprobantes",
      "borrar desde el panel la cuenta que una clienta pide cancelar",
      "**Humo del chat en producción (con la tienda ya encendida):**",
      "una cuenta de prueba de la dueña y un iPhone real",
      "escribir como invitada, desde el enlace de un pedido de prueba, y con la cuenta",
      "mandar solo una foto del carrete",
      "responder desde el panel",
      "«Cancelar» ofrece «Por mensaje en la tienda web» con ese mensaje, **sin registrar nada**",
    ]) {
      expect(plano, t).toContain(t);
    }
    const chat = etapaB.indexOf("11. **El chat (§0053 y §0054), antes de encender:**");
    const encender = etapaB.indexOf("12. **`bash aplicar-0036.sh encender`.**");
    const humo = etapaB.indexOf("13. **Humo del chat en producción (con la tienda ya encendida):**");
    const privado = etapaB.indexOf("14. **Cuando el repositorio vuelva a ser privado");
    expect(chat).toBeGreaterThan(etapaB.indexOf("10. **`0036_programar_avisos.sql`**"));
    expect(encender).toBeGreaterThan(chat);
    expect(humo).toBeGreaterThan(encender);
    expect(privado).toBeGreaterThan(humo);
  });
});
```

- [ ] **Step 2: Verla fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/runbook-0053.test.ts -t "la Etapa B suma el chat"
```

Esperado: FALLA con `**El chat (§0053 y §0054), antes de encender:**` en el mensaje (la Etapa B todavía no lo trae).

- [ ] **Step 3: Los puntos nuevos de la Etapa B**

En `docs/runbooks/antes-de-encender.md`, dentro de `## Etapa B · lo que falta para encender`, las líneas desde `11. **\`bash aplicar-0036.sh encender\`.**` hasta la que termina en `(§0050, D10).` (el punto 12 de hoy, la última antes de la línea en blanco y de `---`):

```markdown
11. **`bash aplicar-0036.sh encender`.**
   - Exige las seis verificadas, de `0045-verificada` a `0050-verificada`, y `antes-de-encender-publicada`.
   - Además de las de la 0036, tiene estas compuertas: `productos_sin_pais`, `aviso_privacidad`, `contacto_proveedor` y `festivos`.
   - Sus copias de `0036_activar.sql` y de `invariantes_pedido_confiable.sql` (la versión de la 0048) se volvieron a fijar en B7 T10, con su sha256 en `HUELLAS` y en `ORIGEN.txt`.
12. **Cuando el repositorio vuelva a ser privado y funcione el respaldo con datos (#83):** publicar el aviso con la línea de las copias de seguridad (§0050, D10).
```

quedan:

```markdown
11. **El chat (§0053 y §0054), antes de encender:**
   - `bash chat.sh` terminada: las marcas `0053-verificada`, `0054-verificada` y `chat-publicada` (la cadena aplica la 0053 y la 0054 con la tienda apagada y después fusiona el PR de `feat/chat`).
   - `avisos-saskesita` activa: la previa e de §0053 la muestra. Si no sale activa, detente y avísale a Claude.
   - El Aviso de privacidad publicado con «mensajes con la tienda» (12 meses por mensaje y, si se activan, hasta 90 días en las copias de seguridad), y el aviso simplificado `mensajes` revisado por el abogado.
   - Los textos nuevos de «Mi pedido», de los correos (13.3 del diseño del chat, filas 1 a 9) y de las constancias por mensaje, revisados por el abogado y publicados (§0053 y §0054, «Textos nuevos para el abogado»).
   - Las filas 10 y 11 de 13.3 (la bonificación), con la versión del abogado, en un PR aparte que cambia juntos `saskesita/src/lib/avisos/plantillas/componer.ts:331-334`, `saskesita/src/lib/avisos/plantillas/dinero.ts:99-102`, `saskesita/src/lib/legales/politica-fase3.ts:76` y los Términos y Condiciones publicados. Mientras, esos dos correos siguen con «Ver mi pedido», sin `botonChat`.
   - Dos arreglos aparte, después del PR del chat y antes de encender (diseño del chat, sección 19): la cuota en MB de los comprobantes, que hoy solo suma lo registrado, y una forma de borrar desde el panel la cuenta que una clienta pide cancelar (con ella se va su conversación).
12. **`bash aplicar-0036.sh encender`.**
   - Exige las seis verificadas, de `0045-verificada` a `0050-verificada`, y `antes-de-encender-publicada`.
   - Además de las de la 0036, tiene estas compuertas: `productos_sin_pais`, `aviso_privacidad`, `contacto_proveedor` y `festivos`.
   - Sus copias de `0036_activar.sql` y de `invariantes_pedido_confiable.sql` (la versión de la 0048) se volvieron a fijar en B7 T10, con su sha256 en `HUELLAS` y en `ORIGEN.txt`.
13. **Humo del chat en producción (con la tienda ya encendida):** con una cuenta de prueba de la dueña y un iPhone real:
   - escribir como invitada, desde el enlace de un pedido de prueba, y con la cuenta;
   - mandar solo una foto del carrete (el iPhone la guarda en HEIC: la tienda web la manda como JPEG; si dice que no puede, avísale a Claude);
   - responder desde el panel y ver la respuesta en el iPhone sin recargar;
   - en un pedido de prueba con un mensaje, ver que «Cancelar» ofrece «Por mensaje en la tienda web» con ese mensaje, **sin registrar nada**.
14. **Cuando el repositorio vuelva a ser privado y funcione el respaldo con datos (#83):** publicar el aviso con la línea de las copias de seguridad (§0050, D10).
```

Ninguna prueba cuenta los números de la Etapa B (`grep -rn "Etapa B" saskesita/tests/integracion/runbook-00*.test.ts` solo da textos y el orden de «Borrar los datos de prueba» y del merge del #107 antes de encender, que no cambian).

- [ ] **Step 4: Verla pasar, con las demás del runbook**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/runbook-0053.test.ts tests/integracion/runbook-0050.test.ts tests/integracion/runbook-0054.test.ts
npx eslint tests/integracion/runbook-0053.test.ts
```

Esperado: todo en verde (los bloques «tras la reversa» se saltan sin `PRUEBA_ENCENDIDO=1`; la Tarea 9 los corre). En `runbook-0053.test.ts`, «tiene sus partes, sus 13 marcas una vez cada una y termina antes de la Etapa B» sigue en verde: la Etapa B no trae ninguna marca de §0053.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add docs/runbooks/antes-de-encender.md saskesita/tests/integracion/runbook-0053.test.ts
git commit -m "$(cat <<'MSG'
docs(chat): la Etapa B suma el chat antes de encender y su humo después

Punto 11: chat.sh terminada, avisos-saskesita activa, el Aviso de
privacidad y los textos con el abogado, las filas 10 y 11 de 13.3 en un PR
aparte y los dos arreglos de la sección 19. Punto 13: el humo con un iPhone
real. El encendido pasa a ser el 12 (diseño 16.12).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


### Task 3: WhatsApp de punta a punta

**Files:**
- Create: `saskesita/tests/chat-whatsapp.encendido.spec.ts`

**Interfaces:**
- Consumes:
  - `seccionMensajes(page)` (P3·T6, `tests/helpers/chat-e2e.ts`);
  - `crearUsuario()` y `crearAdmin()` → `UsuarioPrueba` (`email`, `password`, `sb`), `entrarPorPantalla(page, email, password)`, `nuevoContexto(browser)`;
  - `pedidoConToken({ sb? })` → `{ id, numero, email, pagoId, token }`, `conComprobante(pagoId)` → id del comprobante, `consultaPg(sql, params)`;
  - `encenderTienda()`, `apagarTienda()` (guardan y regresan `pedido_confiable`, `proveedor`, `tiempos_entrega`, `tarifas_envio_desde_4` y `avisos`; no tocan `contacto`), `revalidarConfig()`;
  - `correosPara(para)` → `{ ID, Subject }[]`, `textoDe(id)`, `borrarCorreosPara(para)`; `cerrarBandeja()`;
  - `asegurarConfig()`, `crearVariante({ precio, stock })` → `{ productoId, varianteId, precio }`, `limpiarTodo()`;
  - lo que pintan P3·T8, P5 y P6: en «Mi pedido» con el chat, el enlace «escríbenos un mensaje» de `CancelarCompra` (`hrefConBorrador(chat.href, "cancelar")`), el enlace «Escribir un mensaje» del tercer rechazo a `/pedido/SK…#mensajes`, y el correo del tercer rechazo con «Escríbenos un mensaje antes del {fecha}» y la línea `Escribir un mensaje: <sitio>/p/skp_…#mensajes`; con la tienda apagada, `/cuenta/mensajes` dice «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.» con su enlace.
- Produces: los títulos que la Tarea 8 resuelve: `«Mi pedido» y «Mi cuenta» sin wa.me dentro de main`, `tercer rechazo: el correo dice «Escríbenos un mensaje»`, `producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp` y `con la tienda apagada, WhatsApp sigue como hoy`.

Comprobado en esta rama (lo que la E2E busca y no cambia, contrato 1.1 «sin cambio»):
- `saskesita/src/app/(tienda)/layout.tsx:18`: `<main id="contenido" …>`; `<Footer />` va fuera, después.
- `saskesita/src/components/tienda/Footer.tsx:198-203`: el enlace `aria-label="WhatsApp de Saskesita"` con `enlaceWhatsApp(config.contacto?.whatsapp)`.
- `saskesita/src/components/tienda/TicketCompra.tsx:164`: `` ` · WhatsApp ${config.contacto.whatsapp}` ``; `PortalImpresion.tsx` lo monta como hijo directo de `<body>` después de hidratar (`VistaMiPedido.tsx:235-237`).
- `saskesita/src/app/(tienda)/contacto/page.tsx:52`: «Escríbenos por WhatsApp»; `ayuda/page.tsx:61`: «¿Dudas? Escríbenos por WhatsApp»; `producto/[slug]/page.tsx:118` y `:502`: «Preguntar por WhatsApp»; `saskesita/src/components/pedido/FormularioRecuperar.tsx:181`: «Escríbenos por WhatsApp con tu número de pedido».
- `saskesita/src/lib/contacto.ts:16-23`: `enlaceWhatsApp` da `https://wa.me/<dígitos>` y nulo con el marcador `527440000000`. En la pila local el contacto trae `+52 744 337 0833`; la prueba pone `+52 744 000 1234` para no depender de la semilla y lo regresa al final.
- `saskesita/src/lib/avisos/plantillas/pago.ts:192-196`: el asunto del tercer rechazo es `Revisamos tu comprobante · ${numero}` (no pide otro).

- [ ] **Step 1: Escribir la E2E**

Crear `saskesita/tests/chat-whatsapp.encendido.spec.ts`:

```ts
/**
 * P7·T3 · Diseño 15.2-5: WhatsApp de punta a punta con la tienda encendida (decisión 15 y 2b).
 *  1. En «Mi pedido» (por el enlace y en la cuenta) y en las páginas de «Mi cuenta» no queda ningún wa.me
 *     dentro de main#contenido: el chat toma su lugar, también en «Cancelar», cuyo «escríbenos un mensaje»
 *     abre la caja con «Quiero cancelar mi pedido SK-…». El pie (fuera de main) y el ticket (hijo de <body>)
 *     conservan su WhatsApp.
 *  2. El tercer rechazo: el correo (Mailpit) dice «Escríbenos un mensaje» y su botón abre «Mi pedido» en
 *     #mensajes.
 *  3. Producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp.
 *  4. Con la tienda apagada, WhatsApp sigue como hoy.
 * El WhatsApp de Configuración → Contacto se fija en +52 744 000 1234 y vuelve al final. Corre con la
 * tienda encendida en la base LOCAL y los correos a Mailpit:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-whatsapp.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { seccionMensajes } from "./helpers/chat-e2e";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { borrarCorreosPara, correosPara, textoDe } from "./helpers/mailpit";
import { conComprobante, consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { cerrarBandeja } from "./helpers/simulacion";

test.describe.configure({ mode: "serial" });

const WHATSAPP = "+52 744 000 1234";
const WA = "https://wa.me/527440001234";
const PAGINAS_DE_LA_CUENTA = ["/cuenta", "/cuenta/pedidos", "/cuenta/datos", "/cuenta/puntos", "/cuenta/preventas", "/cuenta/mensajes"];

/** «por_validar» con lo de existencia ya enviado: «Cancelar» ya no deja cancelar y ofrece escribir (17.7). */
async function enRevisionConExistenciaEnviada(p: { id: string; pagoId: string }): Promise<void> {
  await conComprobante(p.pagoId);
  await consultaPg("update public.pedidos set existencia_enviada_en = now() where id = $1", [p.id]);
}

/** Dentro de main#contenido, ningún enlace a wa.me. */
async function sinWhatsAppEnMain(page: Page): Promise<void> {
  await expect(page.locator("main#contenido")).toBeVisible();
  await expect(page.locator('main#contenido a[href*="wa.me"]')).toHaveCount(0);
}

/** El pie conserva su WhatsApp, fuera de main#contenido. */
async function pieConWhatsApp(page: Page): Promise<void> {
  const pie = page.getByRole("link", { name: "WhatsApp de Saskesita" });
  await expect(pie).toHaveAttribute("href", WA);
  expect(await pie.evaluate((e) => e.closest("main#contenido") === null)).toBe(true);
}

/** El ticket imprimible (hijo directo de <body>, fuera de main) conserva « · WhatsApp <número>». */
async function ticketConWhatsApp(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        (numero) =>
          [...document.body.children].some(
            (e) => !e.querySelector("main#contenido") && (e.textContent ?? "").includes(`WhatsApp ${numero}`),
          ),
        WHATSAPP,
      ),
    )
    .toBe(true);
}

const abrirBandeja = () =>
  consultaPg(`update public.configuracion set valor = valor || '{"pausado": false}'::jsonb where clave = 'avisos'`);

/**
 * Lo que hace pg_net cada 5 minutos: saca avisos de la bandeja hasta que llega a `para` un correo con
 * `asunto` cuyo texto trae `frase`. Los rechazos 1 y 2 llevan el mismo asunto: la frase elige el tercero.
 */
async function correoCon(request: APIRequestContext, para: string, asunto: string, frase: string): Promise<string> {
  let texto = "";
  await expect
    .poll(
      async () => {
        const r = await request.post("/api/avisos/procesar", {
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        });
        expect(r.status()).toBe(200);
        for (const c of (await correosPara(para)).filter((m) => m.Subject === asunto)) {
          const t = await textoDe(c.ID);
          if (t.includes(frase)) {
            texto = t;
            return true;
          }
        }
        return false;
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe(true);
  return texto;
}

let contactoAntes: unknown = null;
let ana: UsuarioPrueba;
let pedidoDeAna = "";

test.describe("E2E · WhatsApp sale de «Mi pedido» y «Mi cuenta» con el chat (15.2-5)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    const [fila] = await consultaPg<{ valor: unknown }>("select valor from public.configuracion where clave = 'contacto'");
    contactoAntes = fila.valor;
    await consultaPg(
      `update public.configuracion set valor = valor || jsonb_build_object('whatsapp', $1::text) where clave = 'contacto'`,
      [WHATSAPP],
    );
    await encenderTienda(); // también revalida la configuración, con el contacto nuevo
  });
  test.afterAll(async () => {
    await cerrarBandeja();
    await consultaPg("update public.configuracion set valor = $1::jsonb where clave = 'contacto'", [
      JSON.stringify(contactoAntes),
    ]);
    await apagarTienda(); // revalida: el contacto de antes vuelve a las páginas
    await limpiarTodo();
  });

  test("«Mi pedido» y «Mi cuenta» sin wa.me dentro de main; el pie y el ticket conservan su WhatsApp; «escríbenos un mensaje» de Cancelar llena la caja", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    await test.step("1. «Mi pedido» por el enlace (invitada)", async () => {
      const p = await pedidoConToken();
      await enRevisionConExistenciaEnviada(p);
      const contexto = await nuevoContexto(browser);
      const page = await contexto.newPage();
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await sinWhatsAppEnMain(page);
      await pieConWhatsApp(page);
      await ticketConWhatsApp(page);
      const escribir = page.locator("main#contenido").getByRole("link", { name: "escríbenos un mensaje", exact: true });
      await expect(escribir).toHaveAttribute("href", `/pedido/${p.numero}?escribir=cancelar#mensajes`);
      await escribir.click();
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}\\?escribir=cancelar#mensajes$`));
      await expect(seccionMensajes(page).getByRole("textbox", { name: "Tu mensaje" })).toHaveValue(
        `Quiero cancelar mi pedido ${p.numero}.`,
      );
      await contexto.close();
    });

    await test.step("2. «Mi cuenta» y «Mi pedido» en la cuenta (Ana)", async () => {
      ana = await crearUsuario();
      const p = await pedidoConToken({ sb: ana.sb });
      pedidoDeAna = p.numero;
      await enRevisionConExistenciaEnviada(p);
      const contexto = await nuevoContexto(browser);
      const page = await contexto.newPage();
      await entrarPorPantalla(page, ana.email, ana.password);
      for (const ruta of PAGINAS_DE_LA_CUENTA) {
        await page.goto(ruta);
        await sinWhatsAppEnMain(page);
      }
      await page.goto(`/cuenta/pedidos/${encodeURIComponent(p.numero)}`);
      await sinWhatsAppEnMain(page);
      await pieConWhatsApp(page);
      await ticketConWhatsApp(page);
      await expect(page.getByRole("link", { name: "Escríbenos sobre este pedido" })).toHaveAttribute(
        "href",
        `/cuenta/mensajes?pedido=${p.numero}`,
      );
      const escribir = page.locator("main#contenido").getByRole("link", { name: "escríbenos un mensaje", exact: true });
      await expect(escribir).toHaveAttribute("href", `/cuenta/mensajes?pedido=${p.numero}&escribir=cancelar`);
      await escribir.click();
      await expect(page).toHaveURL(new RegExp(`/cuenta/mensajes\\?pedido=${p.numero}&escribir=cancelar$`));
      await expect(seccionMensajes(page).getByRole("textbox", { name: "Tu mensaje" })).toHaveValue(
        `Quiero cancelar mi pedido ${p.numero}.`,
      );
      await contexto.close();
    });
  });

  test("tercer rechazo: el correo dice «Escríbenos un mensaje» y su botón abre «Mi pedido» en #mensajes", async ({
    browser,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(180_000);
    const jefa = await crearAdmin();
    const p = await pedidoConToken();
    await borrarCorreosPara(p.email);
    for (let ronda = 1; ronda <= 3; ronda++) {
      const comprobante = await conComprobante(p.pagoId);
      const r = await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: [comprobante],
        p_motivo: "La imagen no se lee bien",
        p_tipo: "otro",
      });
      expect(r.error, `rechazo ${ronda}: ${r.error?.message}`).toBeNull();
    }

    await abrirBandeja();
    const texto = await correoCon(
      request,
      p.email,
      `Revisamos tu comprobante · ${p.numero}`,
      "Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del",
    );
    await cerrarBandeja();
    expect(texto).not.toContain("Escríbenos por WhatsApp antes del");
    const href = texto.match(/Escribir un mensaje: (\S+)/)?.[1] ?? "";
    expect(href).toMatch(/^https?:\/\/[^/\s]+\/p\/skp_[A-Za-z0-9_-]+#mensajes$/);

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    const u = new URL(href);
    await page.goto(`${u.pathname}${u.hash}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}#mensajes$`));
    await expect(seccionMensajes(page)).toBeInViewport();
    await sinWhatsAppEnMain(page);
    await expect(
      page.locator("main#contenido").getByRole("link", { name: "Escribir un mensaje", exact: true }),
    ).toHaveAttribute("href", `/pedido/${p.numero}#mensajes`);
    await contexto.close();
  });

  test("producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp", async ({ browser }) => {
    const v = await crearVariante({ precio: 350, stock: 3 });
    const [producto] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [v.productoId]);
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();

    await page.goto(`/producto/${producto.slug}`);
    await expect(page.getByRole("link", { name: /Preguntar por WhatsApp/ })).toHaveAttribute("href", WA);
    await pieConWhatsApp(page);

    await page.goto("/contacto");
    await expect(page.getByRole("link", { name: /Escríbenos por WhatsApp/ })).toHaveAttribute("href", WA);

    await page.goto("/ayuda");
    await expect(page.locator("main#contenido")).toContainText("¿Dudas? Escríbenos por WhatsApp");

    await page.goto("/pedido/recuperar");
    await expect(page.getByRole("link", { name: "Escríbenos por WhatsApp con tu número de pedido" })).toHaveAttribute(
      "href",
      new RegExp(`^${WA.replace(/[.]/g, "\\.")}(\\?text=.*)?$`),
    );
    await contexto.close();
  });

  test("con la tienda apagada, WhatsApp sigue como hoy", async ({ browser }) => {
    // Con la suite encendida (TIENDA_ENCENDIDA=1, B7 T2), apagarTienda regresa a la configuración del
    // globalSetup, que ya está encendida: este caso solo vale con la tienda apagada de verdad.
    test.skip(TIENDA_ENCENDIDA, "con la suite encendida no se puede apagar la tienda a media corrida");
    expect(pedidoDeAna, "el primer caso deja el pedido de Ana").not.toBe("");
    await apagarTienda();
    try {
      const contexto = await nuevoContexto(browser);
      const page = await contexto.newPage();
      await entrarPorPantalla(page, ana.email, ana.password);

      await page.goto("/cuenta");
      await expect(page.getByRole("link", { name: "Mensajes", exact: true })).toHaveCount(0);

      await page.goto("/cuenta/mensajes");
      const main = page.locator("main#contenido");
      await expect(main).toContainText("Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.");
      await expect(main.locator(`a[href^="${WA}"]`).first()).toBeVisible();
      await expect(seccionMensajes(page).getByRole("textbox", { name: "Tu mensaje" })).toHaveCount(0);

      await page.goto(`/cuenta/pedidos/${encodeURIComponent(pedidoDeAna)}`);
      await expect(page.getByRole("link", { name: "Escríbenos sobre este pedido" })).toHaveCount(0);
      await expect(main.locator('a[href^="/cuenta/mensajes"]')).toHaveCount(0);
      await pieConWhatsApp(page);
      await contexto.close();
    } finally {
      await encenderTienda(); // el afterAll la vuelve a apagar con la configuración de antes
    }
  });
});
```

- [ ] **Step 2: Correrla**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status | grep -E "54331|54332|54334"
PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-whatsapp.encendido.spec.ts
```

Esperado: 4 en verde. Esta prueba no tiene una fase «roja» propia: revisa lo que ya construyeron P3·T8, P5 y P6 (contrato: P7·T3 comprueba). Si una falla, **no se arregla la prueba para que pase**: el código de esa parte no cumple 15.2-5; se corrige ahí, con su prueba, y esta se vuelve a correr. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`). Las fallas posibles y qué dicen:
- un `wa.me` dentro de `main#contenido`: algo de 13.1 o 13.2 sigue con WhatsApp (busca el `href` en el mensaje de Playwright);
- el pie o el ticket sin el número: alguien quitó una excepción de 2b;
- `escríbenos un mensaje` sin el `href` esperado: `hrefConBorrador` o `ctx.chat` (5.9);
- el correo sin «Escríbenos un mensaje antes del»: la frase de `pago.ts:104` (P3·T8);
- «Muy pronto podrás escribirnos aquí…» no aparece: `/cuenta/mensajes` con la tienda apagada (P3·T7).

- [ ] **Step 3: Estilo y tipos**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx eslint tests/chat-whatsapp.encendido.spec.ts
npx tsc --noEmit
```

Esperado: sin errores.

- [ ] **Step 4: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/tests/chat-whatsapp.encendido.spec.ts
git commit -m "$(cat <<'MSG'
test(chat): WhatsApp de punta a punta con la tienda encendida (15.2-5)

En «Mi pedido» y «Mi cuenta» no queda ningún wa.me dentro de main; el pie
y el ticket conservan su WhatsApp; «escríbenos un mensaje» de Cancelar
llena la caja; el correo del tercer rechazo lleva a #mensajes; producto,
contacto, ayuda y recuperar siguen con WhatsApp, y con la tienda apagada
todo queda como hoy.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


### Task 4: Invariantes del chat en la simulación del día

**Files:**
- Modify: `saskesita/tests/helpers/simulacion-bd.ts`: el `import` de `:16`, el comentario de `invariantesDelDia` (`:451-464`) y, inmediatamente antes de la línea `  return rotas;` de esa función (hoy `:583`), el bloque del chat.
- Test: `saskesita/tests/integracion/chat-conservacion.test.ts`: dos líneas de su bloque de `import` y un caso nuevo al final del `describe` «Invariantes del chat C1 a C6 (diseño 15.3)», inmediatamente antes de su `});` de cierre (el último del archivo).

**Interfaces:**
- Consumes: `violacionesChat(c?: Client): Promise<Violacion[]>` (P2·T3, `tests/helpers/invariantes.ts`; `clave` es el id de la conversación); `sembrarConversacion({ clienteId?, pedidoId? })`, `sembrarMensaje({ conversacionId, autor, texto?, creadoEn? })` y `fijarMarcas(id, marcas)` (P1·T1, `tests/helpers/chat.ts`; sin `c` cometen); `sembrarPedido(c, o?)` → `{ id, … }` (`tests/helpers/avisos-sql.ts:74`); `DB_URL` (`tests/helpers/limpieza.ts`); `consultaPg`; `limpiarTodo()`; `MARCA`.
- Produces: `invariantesDelDia(o)` con la misma firma (`{ patron, desde, variantes, cupones }` → `Promise<string[]>`) que además reporta `${v.invariante} ${v.clave}: ${v.detalle}` de cada C1 a C6 de una conversación de la corrida (contrato 5.12, D38); `simulacion-mes.test.ts` la usa sin cambios. El título `invariantesDelDia reporta C1 a C6 solo de las conversaciones de la corrida (D38)` (la Tarea 8 lo resuelve).

- [ ] **Step 1: La prueba que falla**

En `saskesita/tests/integracion/chat-conservacion.test.ts`, el bloque de `import` que dejó P2·T3 trae estas dos líneas:

```ts
import type { Client } from "pg";
```

y

```ts
import { limpiarTodo } from "../helpers/siembra";
```

La primera queda:

```ts
import { Client } from "pg";
```

y la segunda queda:

```ts
import { DB_URL } from "../helpers/limpieza";
import { limpiarTodo } from "../helpers/siembra";
import { invariantesDelDia } from "../helpers/simulacion-bd";
```

En la línea de `../helpers/pedido-confiable`, `comoPostgres, comoUsuario, enTransaccion, errorSql` pasa a `comoPostgres, comoUsuario, consultaPg, enTransaccion, errorSql`.

Y dentro de `describe.skipIf(!HAY_DB)("Invariantes del chat C1 a C6 (diseño 15.3)", () => {`, inmediatamente antes de su `});` de cierre (el último del archivo):

```ts

  // P7·T4 (D38): la simulación del día suma C1 a C6, pero solo de las conversaciones de la corrida (de una
  // clienta o de un pedido con email like patron). Lo sembrado se comete (invariantesDelDia lee con su
  // propia conexión) y se borra al final con limpiarTodo (MARCA).
  it("invariantesDelDia reporta C1 a C6 solo de las conversaciones de la corrida (D38)", async () => {
    const patron = `${MARCA}-simchat-%`;
    const delChat = (rotas: string[]) => rotas.filter((r) => /^C[1-6] /.test(r));
    const dia = async () => delChat(await invariantesDelDia({ patron, desde: new Date(), variantes: [], cupones: [] }));
    const clientaCon = async (email: string) =>
      (
        await consultaPg<{ id: string }>(
          "insert into public.clientes (nombre, email) values ('QA Chat simulación', $1) returning id",
          [email],
        )
      )[0].id;
    const alDia = async (conv: string) => {
      const [{ f }] = await consultaPg<{ f: Date }>("select now() - interval '1 hour' as f");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: f });
      await fijarMarcas(conv, { ultimo_mensaje_en: f, ultimo_autor: "clienta", esperando_desde: f, tienda_sin_leer_desde: f });
    };
    try {
      // De la corrida: una conversación de cuenta y una de pedido, al día.
      const deCuenta = await sembrarConversacion({ clienteId: await clientaCon(`${MARCA}-simchat-1@saskesita.test`) });
      const c = new Client({ connectionString: DB_URL });
      await c.connect();
      let pedidoId = "";
      try {
        const p = await sembrarPedido(c);
        await c.query("update public.pedidos set email = $1 where id = $2", [`${MARCA}-simchat-p@saskesita.test`, p.id]);
        pedidoId = p.id;
      } finally {
        await c.end();
      }
      const dePedido = await sembrarConversacion({ pedidoId });
      await alDia(deCuenta);
      await alDia(dePedido);
      // De fuera de la corrida (otro correo, también con MARCA para que se limpie): rompe C1.
      const ajena = await sembrarConversacion({ clienteId: await clientaCon(`${MARCA}-otra-1@saskesita.test`) });
      const mAjeno = await sembrarMensaje({ conversacionId: ajena, autor: "clienta", texto: "" });

      expect(await dia(), "sin violaciones en la corrida, nada del chat").toEqual([]);

      // C1 en las dos de la corrida: un mensaje sin texto y sin fotos.
      const m1 = await sembrarMensaje({ conversacionId: deCuenta, autor: "clienta", texto: "" });
      const m2 = await sembrarMensaje({ conversacionId: dePedido, autor: "clienta", texto: "" });
      const rotas = await dia();
      expect(rotas).toContain(`C1 ${deCuenta}: mensaje ${m1} sin texto y sin fotos`);
      expect(rotas).toContain(`C1 ${dePedido}: mensaje ${m2} sin texto y sin fotos`);
      for (const r of rotas) expect(r).toMatch(new RegExp(`^C[1-6] (${deCuenta}|${dePedido}): `));
      expect(rotas.join("\n")).not.toContain(ajena);
      expect(rotas.join("\n")).not.toContain(`mensaje ${mAjeno} `);
    } finally {
      await limpiarTodo();
    }
  }, 120_000);
```

- [ ] **Step 2: Verla fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-conservacion.test.ts -t "invariantesDelDia reporta"
```

Esperado: FALLA en `expect(rotas).toContain(\`C1 …: mensaje … sin texto y sin fotos\`)`: `invariantesDelDia` todavía no lee C1 a C6 (la primera comprobación, «nada del chat», pasa).

- [ ] **Step 3: `invariantesDelDia` suma C1 a C6 de la corrida**

En `saskesita/tests/helpers/simulacion-bd.ts`:

1. La línea `:16`

```ts
import { violacionesInvariantes } from "./invariantes";
```

queda:

```ts
import { violacionesChat, violacionesInvariantes } from "./invariantes";
```

2. En el comentario de arriba de `invariantesDelDia`, después de la línea

```ts
 *  - ninguna fila nueva en `procesos_incidencias` de lo de esta corrida (o sin pedido).
```

va:

```ts
 *  - C1 a C6 del chat (diseño 15.3; supabase/snippets/invariantes_chat.sql) en las conversaciones de
 *    la corrida: las de una clienta o de un pedido con `email like patron` (D38).
```

3. Inmediatamente antes de la línea `  return rotas;` de `invariantesDelDia` (la que sigue al ciclo de `procesos_incidencias`):

```ts
  // Chat (0053; diseño 15.3 y D38): C1 a C6 solo de las conversaciones de la corrida. `clave` es el id
  // de la conversación; la base local trae las de otras suites.
  const conversaciones = new Set(
    (
      await consultaPg<{ id: string }>(
        `select v.id::text as id
           from public.conversaciones v
          where v.cliente_id in (select c.id from public.clientes c where c.email like $1)
             or v.pedido_id in (select p.id from public.pedidos p where p.email like $1)`,
        [o.patron],
      )
    ).map((v) => v.id),
  );
  for (const v of await violacionesChat()) {
    if (conversaciones.has(v.clave)) rotas.push(`${v.invariante} ${v.clave}: ${v.detalle}`);
  }
```

- [ ] **Step 4: Verla pasar, con la simulación del mes**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-conservacion.test.ts
# Sola y con su variable (cabecera de simulacion-mes.test.ts:34-35): sin PRUEBA_SIMULACION=1 se salta entera.
PRUEBA_SIMULACION=1 SEMILLA=1 npx vitest run --project integracion tests/integracion/simulacion-mes.test.ts
npx eslint tests/helpers/simulacion-bd.ts tests/integracion/chat-conservacion.test.ts
npx tsc --noEmit
```

Esperado: `chat-conservacion.test.ts` con 14 casos en verde (los 13 de P2 y este). `simulacion-mes.test.ts` en verde y **sin saltarse** (si Vitest dice «skipped», faltó `PRUEBA_SIMULACION=1`): sus corridas no siembran conversaciones, así que el bloque nuevo no agrega nada (y si alguna se cuela con su patrón y rompe C1 a C6, la simulación la reporta, que es lo que se quiere). `eslint` y `tsc` sin errores.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/tests/helpers/simulacion-bd.ts saskesita/tests/integracion/chat-conservacion.test.ts
git commit -m "$(cat <<'MSG'
test(chat): la simulación del día revisa C1 a C6 de sus conversaciones

invariantesDelDia suma violacionesChat() de las conversaciones de la
corrida (de una clienta o de un pedido con email like patron), con el
texto «C1 <id>: <detalle>» (contrato 5.12 y D38).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


### Task 5: Producción de la 0053 (fuera de git)

Todo vive en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/` (G13, P7-1): no hay commit. El ensayo usa `DESTINO=local` sobre la pila del worktree (base 54332, API 54331), el `gh` y el `curl` falsos (`PATH_PRUEBA`) y marcas en una carpeta temporal. Nunca se conecta a producción.

**Files:**
- Modify (fuera de git): `.superpowers/scripts/aplicar-0052.sh:18` (`SIGUIENTE`)
- Modify (fuera de git): `.superpowers/scripts/mejoras-panel.sh`, inmediatamente después de `:245-246` (el freno de la reversa, contrato 5.14: lo necesita el caso 5 de `probar-aplicar-0053.sh`)
- Create (fuera de git): `.superpowers/scripts/aplicar-0053.sh`
- Modify (fuera de git): `.superpowers/scripts/cadena/lecturas.mjs` (`MANIFIESTO["0053"]` y `HUELLA["0053"]`)
- Modify (fuera de git): `.superpowers/scripts/cadena/fijar.mjs` (`RAMA_DE`, el ciclo y el comentario de arriba)
- Create (fuera de git, lo escriben `lecturas.mjs` y `fijar.mjs`): `.superpowers/prod/0053/` (`0053_chat.sql`, `reversa-0053.sql`, `funciones.md5` con 27 renglones, `ORIGEN.txt`, `previas/10-14`, `verificar/10-13`, `reversa-previas/10` y `reversa-verificar/10-12`)
- Create (fuera de git): `.superpowers/scripts/pruebas/probar-aplicar-0053.sh`

**Interfaces:**
- Consumes: `lib-prod.sh` (`exige_marca`, `tiene_marca`, `alto`, `marca`, `retirar_marca`, `PROD_PRUEBA`) y `lib-cadena.sh` (`principal`, `candados`, `cmd_reversa` con `SIGUIENTE`, `RAMA_CADENA` y `PUBLICADA_CADENA`); la §0053 del runbook con sus 13 marcas (P2·T7, contrato 5.13); `saskesita/supabase/migrations/0053_chat.sql` y `saskesita/supabase/reversa/reversa-0053.sql` con su commit en `feat/chat`; `pruebas/base-como-produccion.sql` y `pruebas/falsos/gh`.
- Produces: `aplicar-0053.sh` (`ID="0053"`, `ANTERIOR="0052"`, `SIGUIENTE="0054"`, `RAMA_CADENA="feat/chat"`, `PUBLICADA_CADENA="chat-publicada"`; marcas `0053-respaldo`, `0053-previas`, `0053-aplicada`, `0053-verificada`), que usan `aplicar-0054.sh` (Tarea 6) y `chat.sh` (Tarea 7); `prod/0053/`; `RAMA_DE` con `feat/chat` desde la 0053.

- [ ] **Step 1: Lo que tiene que estar antes**

```bash
SP=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers
WT=/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
ls "$SP/scripts/aplicar-0052.sh" "$SP/scripts/mejoras-panel.sh" "$SP/prod/0052/funciones.md5" "$SP/estado/0052-verificada" "$SP/estado/mejoras-panel-publicada"
grep -n "^## §0052\|^## §0053\|^## §0054\|^## Etapa B" "$WT/docs/runbooks/antes-de-encender.md"
git -C "$WT" status --porcelain -- saskesita/supabase/migrations/0053_chat.sql saskesita/supabase/reversa/reversa-0053.sql docs/runbooks/antes-de-encender.md
grep -n '^SIGUIENTE=' "$SP/scripts/aplicar-0052.sh"
grep -n '# ── reversa: primero el código, con un solo LISTO para las 2' -A1 "$SP/scripts/mejoras-panel.sh"
cd "$SP/scripts/cadena" && node lecturas.mjs revisar; node fijar.mjs revisar
```

Esperado: existen los cinco; el runbook trae `## §0052`, `## §0053`, `## §0054` y `## Etapa B` en ese orden; el `git status` no imprime nada (todo con commit); `SIGUIENTE=""` en la línea 18; el ancla de `mejoras-panel.sh` en `:245` y `if [ "$1" = reversa ]; then` en `:246`. `lecturas.mjs revisar` sale en 0 (todavía no revisa la 0053). `fijar.mjs revisar` puede decir `distinto prod/00NN/ORIGEN.txt` de la 0045 a la 0052: la línea de `funciones.md5` anota el último commit del runbook, que ahora es el de la Etapa B (Tarea 2); se arregla en el Step 6. Si falta `§0053` o algo tiene cambios sin commit, **detente**: primero van P2·T7 y las Tareas 1 a 4.

- [ ] **Step 2: `aplicar-0052.sh` sabe que la 0053 va encima**

En `$SP/scripts/aplicar-0052.sh`, la línea

```bash
SIGUIENTE=""
```

queda:

```bash
SIGUIENTE="0053"   # la 0053 (cadena del chat) va encima: su reversa va antes que la de esta
```

Las `HUELLAS` no cambian (son de las copias, no del script) ni `reversa-0052.sql` (diseño 16.8, punto 1). El comentario de arriba («Es la última de la cadena: después de su verificación, mejoras-panel.sh fusiona el PR») sigue siendo cierto para su cadena: no cambia.

- [ ] **Step 3: El freno de `mejoras-panel.sh`**

En `$SP/scripts/mejoras-panel.sh`, inmediatamente después de las dos líneas

```bash
# ── reversa: primero el código, con un solo LISTO para las 2 ────────────────
if [ "$1" = reversa ]; then
```

van (contrato 5.14, literal):

```bash
  # La 0053 (cadena del chat) va encima de la 0052: su reversa va antes que la de esta cadena.
  if tiene_marca 0053-aplicada || tiene_marca 0053-verificada; then
    alto "la 0053 sigue aplicada: primero bash ${S}/chat.sh reversa"
  fi
```

Así la reversa de esta cadena se detiene antes de pedir el LISTO del código. `chat.sh` lo crea la Tarea 7; mientras, el mensaje solo nombra el script.

- [ ] **Step 4: Escribir `aplicar-0053.sh`**

Crear `$SP/scripts/aplicar-0053.sh` (las huellas en ceros las llena `fijar.mjs` en el Step 6; mientras estén en ceros, `aplicar` se detiene en la revisión de huellas):

```bash
#!/bin/bash
# Lleva a producción la 0053 «Chat entre clientas y la tienda» (cadena del chat), según
# docs/runbooks/antes-de-encender.md §0053. Lo corre chat.sh; también suelto.
# Subcomandos: respaldo, previas, aplicar (verifica solo), verificar, reversa, estado.
# Candado: exige la 0052 verificada, la tienda apagada y el PR de feat/chat sin fusionar. Después va la 0054
# (aplicar-0054.sh): su reversa va antes que la de esta.
ID="0053"
TITULO="0053 · Chat entre clientas y la tienda"
RUNBOOK="docs/runbooks/antes-de-encender.md §0053"
RESPALDO_PROD="${HOME}/respaldos-saskesita"
HUELLAS="0053_chat.sql|0000000000000000000000000000000000000000000000000000000000000000
reversa-0053.sql|0000000000000000000000000000000000000000000000000000000000000000
funciones.md5|0000000000000000000000000000000000000000000000000000000000000000"   # lo llena cadena/fijar.mjs
MIGRACION="0053_chat.sql"
NOMBRE="chat"
REVERSA="reversa-0053.sql"
ANTERIOR="0052"
SIGUIENTE="0054"
RAMA_CADENA="feat/chat"
PUBLICADA_CADENA="chat-publicada"
QUE_HACE="  • Crea el chat entre clientas y la tienda: las tablas conversaciones, mensajes y mensajes_fotos, el
    depósito privado «mensajes» (fotos de hasta 5 MB) y sus funciones (27 en la huella).
  • Redefine mantenimiento_diario (borra cada mensaje a los 12 meses y las fotos sin mandar a las 24 h),
    tareas_hoy («Mensajes sin contestar») y _premisa_aviso y _render_aviso (los dos correos del chat).
  • Con la tienda apagada nadie escribe: las funciones de la clienta y las del panel que escriben responden
    CHAT_NO_DISPONIBLE.
  • Con el código viejo todavía publicado no cambia nada: nadie llama a las funciones nuevas."
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"
. "$(cd "$(dirname "$0")" && pwd)/lib-cadena.sh"
principal "$@"
```

```bash
chmod +x "$SP/scripts/aplicar-0053.sh"
```

- [ ] **Step 5: Las lecturas de la 0053, copiadas del runbook**

En `$SP/scripts/cadena/lecturas.mjs`:

1. Inmediatamente antes de la línea `  // B7-bis T9: la limpieza de los pedidos de prueba (limpiar-pedidos.sh). La verificación agrega además la`:

```js
  // Cadena del chat (feat/chat): la 0053.
  "0053": [
    ["previas", "10-necesita", "**a) Lo que la 0053 necesita.**", NADA],
    ["previas", "11-sin-aplicar", "**b) Todavía no se aplicó.**", "t|f|0052|20261003004736"],
    ["previas", "12-funciones-de-antes", "**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.**", NADA],
    ["previas", "13-sin-chat", "**d) Nada del chat existe todavía.**", NADA],
    ["previas", "14-avisos", "**e) La tarea de avisos.**", INFO],
    ["verificar", "10-objetos", "**1. Tablas, depósito, políticas y funciones.**", NADA],
    ["verificar", "11-permisos", "**2. Permisos de las funciones y de las tablas.**", NADA],
    ["verificar", "12-huella", "**3. Huella por función.**", NADA],
    ["verificar", "13-apagada", "**4. Nada se encendió.**", "36|f"],
    ["reversa-previas", "10-lo-que-hay", "**i) Lo que hay en el chat.**", INFO],
    ["reversa-verificar", "10-lo-nuevo", "**i) Las funciones nuevas ya no están.**", NADA],
    ["reversa-verificar", "11-funciones", "**ii) Las cuatro funciones, como antes de la 0053.**", NADA],
    ["reversa-verificar", "12-se-quedo", "**iii) Lo que se quedó porque tenía datos.**", INFO],
  ],
```

2. En `const HUELLA = {`, inmediatamente después de la línea `  "0052": "**3. Huella por función.**",`:

```js
  "0053": "**3. Huella por función.**",
```

`DE_ANTES`, `CADENA` y `ENCABEZADO` no cambian (contrato 5.13).

Después:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
node lecturas.mjs generar
node lecturas.mjs revisar
grep -vc '^#' ../../prod/0053/funciones.md5
cat ../../prod/0053/previas/11-sin-aplicar.esperado ../../prod/0053/verificar/13-apagada.esperado
ls ../../prod/0053/previas ../../prod/0053/verificar ../../prod/0053/reversa-previas ../../prod/0053/reversa-verificar
```

Esperado: `generar` escribe (`falta …`) las 13 lecturas de `prod/0053/` con sus `.esperado` (las informativas, `14-avisos`, `10-lo-que-hay` y `12-se-quedo`, sin `.esperado`) y `funciones.md5`; `revisar` termina con «… son iguales al runbook.» y sale en 0. `funciones.md5` trae **27** renglones de datos (`firma|md5|atributos`, uno por función de la huella de §0053). Los `.esperado`: `t|f|0052|20261003004736` y `36|f`. Si `generar` dice «no trae su consulta» o «tiene dos veces», el runbook tiene la marca repetida o una negrita antes de su bloque `sql`: se corrige el runbook (P2·T7, con su commit `docs(chat): …` y G27), no el manifiesto.

- [ ] **Step 6: Fijar las copias de la 0053 y sus huellas**

En `$SP/scripts/cadena/fijar.mjs`:

1. En el comentario de arriba, `//   - prod/0045 … 0052: la migración, su reversa y funciones.md5 (este lo arma lecturas.mjs); HUELLAS de` pasa a `//   - prod/0045 … 0054: la migración, su reversa y funciones.md5 (este lo arma lecturas.mjs); HUELLAS de`.

2. Las tres líneas

```js
// La rama de cada migración, para ORIGEN.txt: la cadena «antes de encender» (0045 a 0050) o la de las mejoras del
// panel (0051 y 0052, feat/panel-y-respaldo).
const RAMA_DE = (id) => (id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");
```

quedan:

```js
// La rama de cada migración, para ORIGEN.txt: la cadena «antes de encender» (0045 a 0050), la de las mejoras del
// panel (0051 y 0052, feat/panel-y-respaldo) o la del chat (0053 y 0054, feat/chat).
const RAMA_DE = (id) => (id >= "0053" ? "feat/chat" : id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");
```

3. La línea del ciclo

```js
for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052"]) {
```

queda:

```js
for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052", "0053"]) {
```

Después:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
node fijar.mjs fijar
node fijar.mjs revisar
grep -c '|0000000000000000' ../aplicar-0053.sh
cat ../../prod/0053/ORIGEN.txt
```

Esperado: `fijar` escribe `fijada prod/0053/0053_chat.sql`, `fijada prod/0053/reversa-0053.sql`, `escrito prod/0053/ORIGEN.txt` y `escrito scripts/aplicar-0053.sh`, y los `ORIGEN.txt` de la 0045 a la 0052 (solo cambia el commit de la línea de `funciones.md5`, porque el runbook cambió; ni el sha ni las `HUELLAS` de sus scripts, diseño 16.8). `revisar`: «Las copias fijadas y sus huellas están al día con la rama.». El `grep -c` da `0`. `ORIGEN.txt` dice `feat/chat@<commit>` en sus 3 líneas.

- [ ] **Step 7: Sintaxis y ayuda**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts
bash -n aplicar-0052.sh && bash -n aplicar-0053.sh && bash -n mejoras-panel.sh && echo sintaxis-ok
DESTINO=local DB_URL_LOCAL=postgresql://postgres:postgres@127.0.0.1:54332/postgres MARCAS_LOCAL="$(mktemp -d)" bash aplicar-0053.sh estado
```

Esperado: `sintaxis-ok`; la ayuda dice `0053 · Chat entre clientas y la tienda`, `Candado: exige 0052-verificada, la tienda apagada y el PR de feat/chat sin fusionar.` y «(ninguna todavía)».

- [ ] **Step 8: Escribir el ensayo**

Crear `$SP/scripts/pruebas/probar-aplicar-0053.sh`:

```bash
#!/bin/bash
# probar-aplicar-0053.sh · Ensayo de aplicar-0053.sh (cadena del chat) SOLO contra la pila local, con el gh falso
# (PATH_PRUEBA) y marcas en una carpeta temporal. Nunca habla con producción ni con GitHub; la foto del caso 7 va a
# la API local (127.0.0.1:54331) con la clave de la pila local.
# Antes: la base local en 0052, como producción:
#   cd .worktrees/fase7a/saskesita && npx supabase db reset --version 0052
# Casos (diseño 16.9):
#   1. Candados: sin 0052-verificada, con la tienda encendida o con el PR de feat/chat fusionado → ALTO.
#   2. Respaldo y previas de hoy; un byte cambiado en la copia fijada → ALTO por HUELLAS, sin aplicar nada.
#   3. Aplicar: las previas a–d cuadraron y la e es informativa; la verificación sale bien, con la huella de 27.
#   4. Aplicar otra vez no aplica nada; con psql directo, la 0053 corre dos veces sin error.
#   5. aplicar-0052.sh reversa y mejoras-panel.sh reversa se detienen (la 0053 va encima), antes del LISTO.
#   6. Reversa con las tablas vacías → la huella por función y el historial de antes.
#   7. Reversa con datos (una conversación, un mensaje y una foto en «mensajes»): se quedan las tablas, el depósito
#      y _mensajes_inmutables; las cuatro funciones vuelven; la iii lo informa.
#   8. Vuelta hacia adelante: la 0053 otra vez, verificada y con la misma huella.
# Al terminar la base queda con la 0053: para volver a la pila de pruebas, npx supabase db reset,
# node scripts/sembrar-qa.mjs y el setup de Playwright.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
API="http://127.0.0.1:54331"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SK="/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita"
SC="${SP}/scripts"
P="${SC}/pruebas"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-0053.XXXXXX")
if [ "${CONSERVAR:-}" = 1 ]; then trap 'echo "(salidas en ${T})"' EXIT; else trap 'rm -rf "$T"' EXIT; fi
FALLAS=0; N=0
psqlq() { psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
ultima() { psqlq -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}\$'"; }
historial() { psqlq -c "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations"; }
# La huella por función de todo public: firma, md5 de pg_get_functiondef y permisos (ordenados).
huella() {
  psqlq -c "select p.oid::regprocedure::text || '|' || md5(pg_get_functiondef(p.oid)) || '|'
                   || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
             order by 1" >"$1"
}
hay() { psqlq -c "select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is not null"; }
tienda() {   # tienda true|false: pedido_confiable.activo en la base local
  psqlq -c "update public.configuracion set valor = jsonb_set(valor, '{activo}', '$1'::jsonb) where clave = 'pedido_confiable'" >/dev/null
}
pr_en() { jq --arg e "$1" '.state = $e' "$G/pr-140.json" >"$G/x" && mv "$G/x" "$G/pr-140.json"; }
corre() {   # corre SCRIPT SUBCOMANDO SALIDA  -> el código de salida
  bash "${SC}/$1" "$2" >"$3" 2>&1
}

echo "Ensayo de aplicar-0053.sh (base local ${DB#*@})"
chmod +x "${P}/falsos/gh" "${P}/falsos/curl"
[ "$(ultima)" = 0052 ] || { echo "La base local no está en 0052 (está en $(ultima)). Corre: npx supabase db reset --version 0052"; exit 2; }
SR=$(cd "$SK" && npx supabase status -o env 2>/dev/null | sed -n 's/^SERVICE_ROLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
[ -n "$SR" ] || { echo "No pude leer la clave service_role de la pila local (npx supabase status -o env)."; exit 2; }
psqlq -f "${P}/base-como-produccion.sql" >/dev/null || { echo "No pude dejar el historial como el de producción."; exit 2; }
[ "$(psqlq -c "select coalesce((public._config('pedido_confiable')->>'activo')::boolean, false)")" = f ] \
  || { echo "La tienda local está encendida: apágala antes del ensayo."; exit 2; }
huella "${T}/h0"; SM0=$(historial)
M="${T}/marcas"; G="${T}/github"
mkdir -p "$M" "$G" "${T}/curl"; : >"$G/log"; : >"${T}/curl/log"
printf 'fecha_local=%s\ndestino=local\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/0052-verificada"
printf 'fecha_local=%s\ndestino=local\npr=126\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/mejoras-panel-publicada"
printf '%s\n' feat/chat >"$G/ramas"
jq -n '{number: 140, state: "OPEN", isDraft: true, baseRefName: "main", headRefName: "feat/chat"}' >"$G/pr-140.json"
export DESTINO=local DB_URL_LOCAL="$DB" MARCAS_LOCAL="$M" GH_FALSO="$G" CURL_FALSO="${T}/curl" \
  CONFIRMAR_LOCAL=APLICAR LISTO_LOCAL=1 SIN_DUMP_LOCAL=1 PATH_PRUEBA="${P}/falsos" EXIGIR_PR_LOCAL=1
unset PROD_PRUEBA SALIDA_LOCAL API_URL_LOCAL SERVICE_ROLE_LOCAL CADENA_CODIGO_REVERTIDO CLAVE_CIFRADO_LOCAL

prueba "1 · los candados de la 0053"
mv "$M/0052-verificada" "${T}/0052-verificada"
corre aplicar-0053.sh previas "${T}/o1a"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o1a" "falta la marca" && contiene "${T}/o1a" "0052-verificada" \
  && ok "sin la 0052 verificada: ALTO" || mal "rc ${rc}: $(tail -3 "${T}/o1a")"
mv "${T}/0052-verificada" "$M/0052-verificada"
tienda true
corre aplicar-0053.sh previas "${T}/o1b"; rc=$?
tienda false
[ "$rc" != 0 ] && contiene "${T}/o1b" "la tienda está ENCENDIDA" && [ ! -f "$M/0053-previas" ] \
  && ok "con la tienda encendida: ALTO y sin previas" || mal "rc ${rc}: $(tail -3 "${T}/o1b")"
pr_en MERGED
corre aplicar-0053.sh previas "${T}/o1c"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o1c" "el PR de feat/chat está MERGED" \
  && ok "con el PR ya fusionado: ALTO (primero el SQL, después el merge)" || mal "rc ${rc}: $(tail -3 "${T}/o1c")"
pr_en OPEN

prueba "2 · respaldo y previas de hoy; una copia fijada alterada"
for s in respaldo previas; do
  corre aplicar-0053.sh "$s" "${T}/o2-$s" || { mal "aplicar-0053.sh ${s}: $(tail -4 "${T}/o2-$s")"; break; }
done
mkdir -p "${T}/prod" && cp -R "${SP}/prod/0053" "${T}/prod/0053"
printf ' ' >>"${T}/prod/0053/0053_chat.sql"
(export PROD_PRUEBA="${T}/prod"; corre aplicar-0053.sh aplicar "${T}/o2b"); rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2b" "no coincide" && [ "$(hay)" = f ] && [ "$(ultima)" = 0052 ] \
  && ok "un byte de más en la copia: ALTO por la huella SHA-256 y no aplicó nada" || mal "rc ${rc}: $(tail -3 "${T}/o2b")"

prueba "3 · aplicar: la 0053 aplicada y verificada"
contiene "${T}/o2-previas" "14-avisos.sql" && contiene "${T}/o2-previas" "Lecturas previas guardadas" \
  && ok "las previas a–d cuadraron y la e (la tarea de avisos) salió informativa" || mal "$(tail -6 "${T}/o2-previas")"
corre aplicar-0053.sh aplicar "${T}/o3"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o3" "La 0053 quedó aplicada y verificada." && [ -f "$M/0053-verificada" ] \
  && ok "verificada: las lecturas del runbook cuadran" || mal "rc ${rc}: $(tail -6 "${T}/o3")"
contiene "${T}/o3" "Huella por función: las 27 funciones de funciones.md5" \
  && ok "la huella revisó las 27 funciones" || mal "la huella no dijo 27 funciones"
[ "$(ultima)" = 0053 ] && [ "$(hay)" = t ] && ok "registrada como 0053 y con mensajes_clienta" \
  || mal "historial en $(ultima); mensajes_clienta: $(hay)"
huella "${T}/h1"

prueba "4 · aplicar otra vez; la 0053 con psql directo, dos veces"
corre aplicar-0053.sh aplicar "${T}/o4"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o4" "ya está registrada en el historial" \
  && ok "otra vez: no aplica nada y solo verifica" || mal "rc ${rc}: $(tail -3 "${T}/o4")"
dos=1
for i in 1 2; do psqlq -f "${SK}/supabase/migrations/0053_chat.sql" >"${T}/o4-psql-$i" 2>&1 || dos=0; done
huella "${T}/h1b"
[ "$dos" = 1 ] && cmp -s "${T}/h1" "${T}/h1b" && ok "dos veces sin error y la huella no cambió" \
  || mal "$(tail -3 "${T}/o4-psql-2"; diff "${T}/h1" "${T}/h1b" | head -4)"

prueba "5 · la 0052 no se revierte con la 0053 puesta"
corre aplicar-0052.sh reversa "${T}/o5a"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o5a" "la 0053 sigue aplicada" && [ "$(ultima)" = 0053 ] \
  && ok "aplicar-0052.sh reversa: ALTO (primero la 0053)" || mal "rc ${rc}: $(tail -3 "${T}/o5a")"
(unset PATH_PRUEBA; bash "${SC}/mejoras-panel.sh" reversa >"${T}/o5b" 2>&1); rc=$?
[ "$rc" != 0 ] && contiene "${T}/o5b" "la 0053 sigue aplicada: primero bash" && ! contiene "${T}/o5b" "LISTO automático" \
  && [ "$(ultima)" = 0053 ] && ok "mejoras-panel.sh reversa: ALTO antes del LISTO" || mal "rc ${rc}: $(tail -3 "${T}/o5b")"

prueba "6 · reversa con las tablas vacías"
# La marca de su cadena publicada, como la deja chat.sh: la reversa debe retirarla (PUBLICADA_CADENA).
printf 'fecha_local=%s\ndestino=local\npr=140\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/chat-publicada"
corre aplicar-0053.sh reversa "${T}/o6"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o6" "La 0053 quedó revertida." && ok "revertida; las lecturas de «tras la reversa» cuadran" \
  || mal "rc ${rc}: $(tail -5 "${T}/o6")"
huella "${T}/h2"
cmp -s "${T}/h0" "${T}/h2" && [ "$(historial)" = "$SM0" ] \
  && ok "la huella por función y el historial, como antes de la 0053" || mal "$(diff "${T}/h0" "${T}/h2" | head -6)"
[ "$(psqlq -c "select to_regclass('public.mensajes') is null and not exists (select 1 from storage.buckets where id = 'mensajes')")" = t ] \
  && ok "sin las tablas ni el depósito (estaban vacíos)" || mal "quedaron las tablas o el depósito"
[ ! -f "$M/0053-verificada" ] && [ ! -f "$M/chat-publicada" ] && [ -f "$M/mejoras-panel-publicada" ] \
  && ok "retiró sus marcas y chat-publicada; mejoras-panel-publicada sigue" || mal "las marcas: $(ls "$M" | tr '\n' ' ')"

prueba "7 · reversa con datos: se quedan las tablas, el depósito y _mensajes_inmutables"
for s in previas aplicar; do
  corre aplicar-0053.sh "$s" "${T}/o7-$s" || { mal "aplicar-0053.sh ${s}: $(tail -4 "${T}/o7-$s")"; break; }
done
CONV=$(psqlq -c "with c as (insert into public.clientes (nombre, email)
                              values ('Ensayo 0053', 'ensayo-0053-$(date +%s)@saskesita.test') returning id)
                 insert into public.conversaciones (cliente_id) select id from c returning id")
psqlq -c "insert into public.mensajes (conversacion_id, autor, texto) values ('${CONV}', 'clienta', 'Hola (ensayo de la reversa)')" >/dev/null
printf '%s' "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" \
  | base64 -d >"${T}/p.png"
http=$(curl -s -o /dev/null -w '%{http_code}' -X POST "${API}/storage/v1/object/mensajes/${CONV}/ensayo.png" \
  -H "Authorization: Bearer ${SR}" -H "apikey: ${SR}" -H "Content-Type: image/png" --data-binary @"${T}/p.png")
[ "$http" = 200 ] && ok "una conversación, un mensaje y una foto en «mensajes»" || mal "la foto: HTTP ${http}"
corre aplicar-0053.sh reversa "${T}/o7"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o7" "La 0053 quedó revertida." && contiene "${T}/o7" "12-se-quedo.sql" \
  && ok "revertida; la iii informa lo que se quedó" || mal "rc ${rc}: $(tail -5 "${T}/o7")"
[ "$(psqlq -c "select to_regclass('public.conversaciones') is not null and to_regclass('public.mensajes') is not null
                      and to_regclass('public.mensajes_fotos') is not null
                      and exists (select 1 from storage.buckets where id = 'mensajes')
                      and to_regprocedure('public._mensajes_inmutables()') is not null")" = t ] \
  && ok "se quedaron las tablas, el depósito y _mensajes_inmutables" || mal "faltan tablas, depósito o _mensajes_inmutables"
huella "${T}/h3"
grep -v '^_mensajes_inmutables()|' "${T}/h3" | cmp -s - "${T}/h0" && [ "$(historial)" = "$SM0" ] \
  && ok "las cuatro funciones de antes, ninguna nueva (salvo _mensajes_inmutables) y el historial de antes" \
  || mal "$(grep -v '^_mensajes_inmutables()|' "${T}/h3" | diff "${T}/h0" - | head -6)"

prueba "8 · vuelta hacia adelante"
# Lo que dejó el caso 7 se quita a mano (en producción no pasa: la tienda nunca estuvo encendida) y la reversa
# directa, ya con todo vacío, quita las tablas, el depósito y _mensajes_inmutables: la previa d vuelve a cuadrar.
curl -s -o /dev/null -X DELETE "${API}/storage/v1/object/mensajes" -H "Authorization: Bearer ${SR}" -H "apikey: ${SR}" \
  -H "Content-Type: application/json" -d "{\"prefixes\":[\"${CONV}/ensayo.png\"]}"
psqlq -c "delete from public.conversaciones where id = '${CONV}'" >/dev/null
psqlq -f "${SK}/supabase/reversa/reversa-0053.sql" >"${T}/o8-limpia" 2>&1 \
  && cmp -s "${T}/h0" <(huella /dev/stdout) && ok "sin nada del chat, como antes de la 0053" \
  || mal "la reversa directa: $(tail -3 "${T}/o8-limpia")"
for s in previas aplicar; do
  corre aplicar-0053.sh "$s" "${T}/o8-$s" || { mal "aplicar-0053.sh ${s}: $(tail -4 "${T}/o8-$s")"; break; }
done
huella "${T}/h4"
[ -f "$M/0053-verificada" ] && [ "$(ultima)" = 0053 ] && cmp -s "${T}/h1" "${T}/h4" \
  && ok "otra vez aplicada y verificada, con la misma huella" || mal "$(tail -4 "${T}/o8-aplicar"; diff "${T}/h1" "${T}/h4" | head -4)"

echo
if [ "$FALLAS" = 0 ]; then echo "✅ ${N} comprobaciones en verde."; exit 0; fi
echo "❌ ${FALLAS} de ${N} comprobaciones fallaron."; exit 1
```

```bash
chmod +x "$SP/scripts/pruebas/probar-aplicar-0053.sh"
bash -n "$SP/scripts/pruebas/probar-aplicar-0053.sh" && echo sintaxis-ok
```

- [ ] **Step 9: Correr el ensayo**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status | grep -E "54331|54332"
npx supabase db reset --version 0052
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-aplicar-0053.sh
```

Esperado: `✅ N comprobaciones en verde.` (unas 25) y salida 0. Si algo sale con `✗`, se corre otra vez con `CONSERVAR=1` y se lee la salida guardada (`o<caso>…`); se corrige el script (`aplicar-0053.sh`, `lecturas.mjs` o el freno) o, si es del SQL o del runbook, la parte dueña (P2) con su commit, y se vuelve a fijar (Steps 5 y 6). Nunca se cambia el ensayo para que pase.

- [ ] **Step 10: Sin commit**

Todo lo de esta tarea vive fuera de git (`.superpowers/`): no hay commit. La pila queda con la 0053 aplicada a mano; la Tarea 6 vuelve a empezar desde 0052 y la Tarea 9 la rehace desde cero.


### Task 6: Producción de la 0054 (fuera de git)

Fuera de git (P7-1), como la Tarea 5. El ensayo empieza otra vez desde la base en 0052 y aplica la 0053 con `aplicar-0053.sh`.

**Files:**
- Create (fuera de git): `.superpowers/scripts/aplicar-0054.sh`
- Modify (fuera de git): `.superpowers/scripts/cadena/lecturas.mjs` (`MANIFIESTO["0054"]` y `HUELLA["0054"]`)
- Modify (fuera de git): `.superpowers/scripts/cadena/fijar.mjs` (el ciclo suma `"0054"`)
- Create (fuera de git, lo escriben `lecturas.mjs` y `fijar.mjs`): `.superpowers/prod/0054/` (`0054_constancia_chat.sql`, `reversa-0054.sql`, `funciones.md5` con 8 renglones, `ORIGEN.txt`, `previas/10-13`, `verificar/10-13`, `reversa-previas/10` y `reversa-verificar/10-12`)
- Create (fuera de git): `.superpowers/scripts/pruebas/probar-aplicar-0054.sh`

**Interfaces:**
- Consumes: `aplicar-0053.sh` y `prod/0053/` (Tarea 5); la §0054 del runbook con sus 12 marcas (P6·T5); `saskesita/supabase/migrations/0054_constancia_chat.sql` y `saskesita/supabase/reversa/reversa-0054.sql` con su commit (P6·T1 a T3); lo que hace la 0054 (P6·T1): `devoluciones.mensaje_id`, los CHECK `devoluciones_origen_aviso_check` (con `'chat'`) y `devoluciones_mensaje_chat_check`, y `public._constancia_chat(uuid,text)`; lo que hace `reversa-0054.sql` (P6·T3): sin filas «chat» quita la columna y regresa el CHECK de tres valores; con alguna, los deja; y `reversa-0053.sql` se niega con la 0054 puesta («Primero la reversa de la 0054», P2·T5).
- Produces: `aplicar-0054.sh` (`ID="0054"`, `ANTERIOR="0053"`, `SIGUIENTE=""`; marcas `0054-respaldo`, `0054-previas`, `0054-aplicada`, `0054-verificada`), que usa `chat.sh` (Tarea 7); `prod/0054/`.

- [ ] **Step 1: Lo que tiene que estar antes**

```bash
SP=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers
WT=/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
ls "$SP/scripts/aplicar-0053.sh" "$SP/prod/0053/funciones.md5" "$SP/scripts/pruebas/probar-aplicar-0053.sh"
git -C "$WT" status --porcelain -- saskesita/supabase/migrations/0054_constancia_chat.sql saskesita/supabase/reversa/reversa-0054.sql docs/runbooks/antes-de-encender.md
grep -n '^SIGUIENTE=' "$SP/scripts/aplicar-0053.sh"
```

Esperado: existen los tres; el `git status` no imprime nada; `SIGUIENTE="0054"`. Si falta algo, **detente**: primero la Tarea 5 (o P6).

- [ ] **Step 2: Escribir `aplicar-0054.sh`**

Crear `$SP/scripts/aplicar-0054.sh`:

```bash
#!/bin/bash
# Lleva a producción la 0054 «El mensaje como constancia» (cadena del chat), según
# docs/runbooks/antes-de-encender.md §0054. Lo corre chat.sh; también suelto.
# Subcomandos: respaldo, previas, aplicar (verifica solo), verificar, reversa, estado.
# Candado: exige la 0053 verificada, la tienda apagada y el PR de feat/chat sin fusionar. Es la última de la
# cadena: después de su verificación, chat.sh fusiona el PR.
ID="0054"
TITULO="0054 · El mensaje como constancia"
RUNBOOK="docs/runbooks/antes-de-encender.md §0054"
RESPALDO_PROD="${HOME}/respaldos-saskesita"
HUELLAS="0054_constancia_chat.sql|0000000000000000000000000000000000000000000000000000000000000000
reversa-0054.sql|0000000000000000000000000000000000000000000000000000000000000000
funciones.md5|0000000000000000000000000000000000000000000000000000000000000000"   # lo llena cadena/fijar.mjs
MIGRACION="0054_constancia_chat.sql"
NOMBRE="constancia_chat"
REVERSA="reversa-0054.sql"
ANTERIOR="0053"
SIGUIENTE=""
RAMA_CADENA="feat/chat"
PUBLICADA_CADENA="chat-publicada"
QUE_HACE="  • devoluciones.mensaje_id y el origen «chat»: la tienda podrá registrar una cancelación o una devolución
    con el mensaje de la clienta como constancia («Por mensaje en la tienda web»).
  • Crea _mensajes_constancia, _constancia_chat y mensajes_para_constancia_panel, y redefine las cinco
    funciones de cancelación y devolución del panel: aceptan «chat:<id>»; con correo o WhatsApp hacen lo de antes.
  • Con el código viejo todavía publicado no cambia nada: el panel de hoy nunca manda «chat:…».
  • Es la última de la cadena: después de su verificación, chat.sh fusiona el PR."
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"
. "$(cd "$(dirname "$0")" && pwd)/lib-cadena.sh"
principal "$@"
```

```bash
chmod +x "$SP/scripts/aplicar-0054.sh"
```

- [ ] **Step 3: Las lecturas de la 0054**

En `$SP/scripts/cadena/lecturas.mjs`:

1. Inmediatamente después del `],` que cierra la entrada `"0053"` (y antes de la línea `  // B7-bis T9: la limpieza de los pedidos de prueba (limpiar-pedidos.sh). La verificación agrega además la`):

```js
  // Cadena del chat (feat/chat): la 0054, la última.
  "0054": [
    ["previas", "10-necesita", "**a) Lo que la 0054 necesita.**", NADA],
    ["previas", "11-sin-aplicar", "**b) Todavía no se aplicó.**", "t|f|0053|20261003004736"],
    ["previas", "12-funciones-de-antes", "**c) Las cinco, como las dejó la cadena.**", NADA],
    ["previas", "13-checks", "**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.**",
      "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))|f"],
    ["verificar", "10-objetos", "**1. Lo nuevo.**", NADA],
    ["verificar", "11-permisos", "**2. Permisos.**", NADA],
    ["verificar", "12-huella", "**3. Huella por función.**", NADA],
    ["verificar", "13-apagada", "**4. Nada se encendió.**", "36|f"],
    ["reversa-previas", "10-por-chat", "**i) Lo que quedó «por chat».**", INFO],
    ["reversa-verificar", "10-lo-nuevo", "**i) Lo nuevo ya no está.**", NADA],
    ["reversa-verificar", "11-funciones", "**ii) Las cinco funciones, como antes de la 0054.**", NADA],
    ["reversa-verificar", "12-devoluciones", "**iii) `devoluciones`.**", INFO],
  ],
```

2. En `const HUELLA = {`, inmediatamente después de la línea `  "0053": "**3. Huella por función.**",`:

```js
  "0054": "**3. Huella por función.**",
```

En `$SP/scripts/cadena/fijar.mjs`, la línea del ciclo

```js
for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052", "0053"]) {
```

queda:

```js
for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052", "0053", "0054"]) {
```

Después:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
node lecturas.mjs generar
node lecturas.mjs revisar
grep -vc '^#' ../../prod/0054/funciones.md5
cat ../../prod/0054/previas/13-checks.esperado
node fijar.mjs fijar
node fijar.mjs revisar
grep -c '|0000000000000000' ../aplicar-0054.sh
cat ../../prod/0054/ORIGEN.txt
bash -n ../aplicar-0054.sh && echo sintaxis-ok
```

Esperado: `generar` escribe las 12 lecturas de `prod/0054/` (sin `.esperado` las informativas `10-por-chat` y `12-devoluciones`) y `funciones.md5` con **8** renglones de datos; `13-checks.esperado` es `CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))|f`; los dos `revisar` salen bien; el `grep -c` da `0`; `ORIGEN.txt` dice `feat/chat@<commit>` en sus 3 líneas; `sintaxis-ok`.

- [ ] **Step 4: Escribir el ensayo**

Crear `$SP/scripts/pruebas/probar-aplicar-0054.sh`:

```bash
#!/bin/bash
# probar-aplicar-0054.sh · Ensayo de aplicar-0054.sh (cadena del chat) SOLO contra la pila local, con el gh falso
# (PATH_PRUEBA) y marcas en una carpeta temporal. Nunca habla con producción ni con GitHub.
# Antes: la base local en 0052, como producción:
#   cd .worktrees/fase7a/saskesita && npx supabase db reset --version 0052
# Aplica la 0053 con aplicar-0053.sh y prueba la 0054 (diseño 16.9):
#   1. Sin 0053-verificada → ALTO.
#   2. El CHECK de devoluciones.origen_aviso alterado → la previa d no cuadra y no se aplica nada.
#   3. Corrida completa: la 0054 aplicada y verificada, con la huella de 8.
#   4. aplicar-0053.sh reversa con la 0054 puesta → ALTO; reversa-0053.sql directo también se niega.
#   5. Reversa sin filas «chat» → el CHECK de tres valores, sin mensaje_id y las cinco funciones de antes.
#   6. Reversa con una devolución «chat» → se quedan el CHECK de cuatro valores y mensaje_id; las funciones vuelven.
#   7. Vuelta hacia adelante: la 0054 otra vez, verificada y con la misma huella.
# Al terminar la base queda con la 0053 y la 0054 (y una devolución de ensayo, que no se puede borrar): para
# volver a la pila de pruebas, npx supabase db reset, node scripts/sembrar-qa.mjs y el setup de Playwright.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SK="/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita"
SC="${SP}/scripts"
P="${SC}/pruebas"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-0054.XXXXXX")
if [ "${CONSERVAR:-}" = 1 ]; then trap 'echo "(salidas en ${T})"' EXIT; else trap 'rm -rf "$T"' EXIT; fi
FALLAS=0; N=0
psqlq() { psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
ultima() { psqlq -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}\$'"; }
historial() { psqlq -c "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations"; }
huella() {
  psqlq -c "select p.oid::regprocedure::text || '|' || md5(pg_get_functiondef(p.oid)) || '|'
                   || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
             order by 1" >"$1"
}
hay() { psqlq -c "select to_regprocedure('public._constancia_chat(uuid,text)') is not null"; }
check_origen() {
  psqlq -c "select pg_get_constraintdef(k.oid) from pg_constraint k
             where k.conrelid = 'public.devoluciones'::regclass and k.conname = 'devoluciones_origen_aviso_check'"
}
con_mensaje_id() {
  psqlq -c "select exists (select 1 from pg_attribute where attrelid = 'public.devoluciones'::regclass
                             and attname = 'mensaje_id' and not attisdropped)"
}
TRES="CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))"
corre() {   # corre SCRIPT SUBCOMANDO SALIDA  -> el código de salida
  bash "${SC}/$1" "$2" >"$3" 2>&1
}

echo "Ensayo de aplicar-0054.sh (base local ${DB#*@})"
chmod +x "${P}/falsos/gh" "${P}/falsos/curl"
[ "$(ultima)" = 0052 ] || { echo "La base local no está en 0052 (está en $(ultima)). Corre: npx supabase db reset --version 0052"; exit 2; }
psqlq -f "${P}/base-como-produccion.sql" >/dev/null || { echo "No pude dejar el historial como el de producción."; exit 2; }
M="${T}/marcas"; G="${T}/github"
mkdir -p "$M" "$G" "${T}/curl"; : >"$G/log"; : >"${T}/curl/log"
printf 'fecha_local=%s\ndestino=local\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/0052-verificada"
printf 'fecha_local=%s\ndestino=local\npr=126\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/mejoras-panel-publicada"
printf '%s\n' feat/chat >"$G/ramas"
jq -n '{number: 140, state: "OPEN", isDraft: true, baseRefName: "main", headRefName: "feat/chat"}' >"$G/pr-140.json"
export DESTINO=local DB_URL_LOCAL="$DB" MARCAS_LOCAL="$M" GH_FALSO="$G" CURL_FALSO="${T}/curl" \
  CONFIRMAR_LOCAL=APLICAR LISTO_LOCAL=1 SIN_DUMP_LOCAL=1 PATH_PRUEBA="${P}/falsos" EXIGIR_PR_LOCAL=1
unset PROD_PRUEBA SALIDA_LOCAL API_URL_LOCAL SERVICE_ROLE_LOCAL CADENA_CODIGO_REVERTIDO CLAVE_CIFRADO_LOCAL

prueba "0 · la 0053 con aplicar-0053.sh"
for s in respaldo previas aplicar; do
  corre aplicar-0053.sh "$s" "${T}/o0-$s" || { mal "aplicar-0053.sh ${s}: $(tail -4 "${T}/o0-$s")"; break; }
done
[ -f "$M/0053-verificada" ] && [ "$(ultima)" = 0053 ] && ok "la 0053 aplicada y verificada" || mal "sin la marca 0053-verificada"
huella "${T}/h53"; SM53=$(historial)

prueba "1 · sin la 0053 verificada"
mv "$M/0053-verificada" "${T}/0053-verificada"
corre aplicar-0054.sh previas "${T}/o1"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o1" "falta la marca" && contiene "${T}/o1" "0053-verificada" \
  && ok "ALTO" || mal "rc ${rc}: $(tail -3 "${T}/o1")"
mv "${T}/0053-verificada" "$M/0053-verificada"

prueba "2 · el CHECK de devoluciones.origen_aviso alterado: la previa d no cuadra"
psqlq -c "alter table public.devoluciones drop constraint devoluciones_origen_aviso_check,
            add constraint devoluciones_origen_aviso_check check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp', 'otro'))" >/dev/null
corre aplicar-0054.sh respaldo "${T}/o2-respaldo" || mal "aplicar-0054.sh respaldo: $(tail -4 "${T}/o2-respaldo")"
corre aplicar-0054.sh previas "${T}/o2a"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2a" "13-checks.sql" && contiene "${T}/o2a" "no cuadran" && [ ! -f "$M/0054-previas" ] \
  && ok "previas: ALTO por la d" || mal "rc ${rc}: $(tail -4 "${T}/o2a")"
corre aplicar-0054.sh aplicar "${T}/o2b"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2b" "faltan las lecturas previas de hoy" && [ "$(hay)" = f ] && [ "$(ultima)" = 0053 ] \
  && ok "aplicar se niega y no aplica nada" || mal "rc ${rc}: $(tail -3 "${T}/o2b")"
psqlq -c "alter table public.devoluciones drop constraint devoluciones_origen_aviso_check,
            add constraint devoluciones_origen_aviso_check check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'))" >/dev/null
[ "$(check_origen)" = "$TRES" ] && ok "el CHECK de vuelta como lo dejó la 0036" || mal "el CHECK: $(check_origen)"

prueba "3 · previas y aplicar: la 0054 aplicada y verificada"
for s in previas aplicar; do
  corre aplicar-0054.sh "$s" "${T}/o3-$s" || { mal "aplicar-0054.sh ${s}: $(tail -4 "${T}/o3-$s")"; break; }
done
contiene "${T}/o3-aplicar" "La 0054 quedó aplicada y verificada." && [ -f "$M/0054-verificada" ] \
  && ok "verificada: las lecturas del runbook cuadran" || mal "$(tail -6 "${T}/o3-aplicar")"
contiene "${T}/o3-aplicar" "Huella por función: las 8 funciones de funciones.md5" \
  && ok "la huella revisó las 8 funciones" || mal "la huella no dijo 8 funciones"
[ "$(ultima)" = 0054 ] && [ "$(hay)" = t ] && [ "$(con_mensaje_id)" = t ] \
  && ok "registrada como 0054, con _constancia_chat y devoluciones.mensaje_id" || mal "historial en $(ultima)"
huella "${T}/h54"

prueba "4 · la 0053 no se revierte con la 0054 puesta"
corre aplicar-0053.sh reversa "${T}/o4a"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o4a" "la 0054 sigue aplicada" && [ "$(ultima)" = 0054 ] \
  && ok "aplicar-0053.sh reversa: ALTO (primero la 0054)" || mal "rc ${rc}: $(tail -3 "${T}/o4a")"
psqlq -f "${SK}/supabase/reversa/reversa-0053.sql" >"${T}/o4b" 2>&1; rc=$?
huella "${T}/h54b"
[ "$rc" != 0 ] && contiene "${T}/o4b" "Primero la reversa de la 0054" && cmp -s "${T}/h54" "${T}/h54b" \
  && ok "reversa-0053.sql directo se niega y no cambia nada" || mal "rc ${rc}: $(tail -3 "${T}/o4b")"

prueba "5 · reversa sin filas «chat»"
printf 'fecha_local=%s\ndestino=local\npr=140\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/chat-publicada"
corre aplicar-0054.sh reversa "${T}/o5"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o5" "La 0054 quedó revertida." && ok "revertida; las lecturas de «tras la reversa» cuadran" \
  || mal "rc ${rc}: $(tail -5 "${T}/o5")"
huella "${T}/h5"
[ "$(check_origen)" = "$TRES" ] && [ "$(con_mensaje_id)" = f ] && cmp -s "${T}/h53" "${T}/h5" && [ "$(historial)" = "$SM53" ] \
  && ok "el CHECK de tres valores, sin mensaje_id, las cinco funciones de antes y el historial en la 0053" \
  || mal "CHECK: $(check_origen); mensaje_id: $(con_mensaje_id); $(diff "${T}/h53" "${T}/h5" | head -4)"
[ ! -f "$M/0054-verificada" ] && [ -f "$M/0053-verificada" ] && [ ! -f "$M/chat-publicada" ] \
  && ok "retiró sus marcas y chat-publicada; la 0053 sigue verificada" || mal "las marcas: $(ls "$M" | tr '\n' ' ')"

prueba "6 · reversa con una devolución «chat»"
for s in previas aplicar; do
  corre aplicar-0054.sh "$s" "${T}/o6-$s" || { mal "aplicar-0054.sh ${s}: $(tail -4 "${T}/o6-$s")"; break; }
done
NUM="SK-ENSAYO-0054-$(date +%s)"
PED=$(psqlq -c "insert into public.pedidos (numero, email, es_invitado, estado, subtotal, envio_costo, total,
                                            metodo_pago, paqueteria, direccion_envio)
                values ('${NUM}', 'ensayo-0054@saskesita.test', true, 'entregado'::public.estado_pedido, 500, 100, 600,
                        'transferencia_manual'::public.metodo_pago, 'estafeta'::public.paqueteria,
                        '{\"calle\":\"Calle Ensayo 1\",\"colonia\":\"Centro\",\"ciudad\":\"Acapulco\",\"estado\":\"Guerrero\",\"cp\":\"39300\",\"nombre_destinatario\":\"Ensayo\"}')
                returning id")
psqlq -c "insert into public.devoluciones (pedido_id, tipo, avisado_en, origen_aviso, mensaje_id)
          values ('${PED}', 'defecto', now(), 'chat', 1)" >/dev/null && ok "una devolución «chat»" || mal "no pude sembrar la devolución"
corre aplicar-0054.sh reversa "${T}/o6"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o6" "La 0054 quedó revertida." && contiene "${T}/o6" "12-devoluciones.sql" \
  && ok "revertida; la iii informa lo que se quedó" || mal "rc ${rc}: $(tail -5 "${T}/o6")"
huella "${T}/h6"
check_origen | grep -qF "'chat'::text" && [ "$(con_mensaje_id)" = t ] && cmp -s "${T}/h53" "${T}/h6" \
  && ok "se quedan el CHECK de cuatro valores y mensaje_id; las funciones vuelven" \
  || mal "CHECK: $(check_origen); mensaje_id: $(con_mensaje_id); $(diff "${T}/h53" "${T}/h6" | head -4)"

prueba "7 · vuelta hacia adelante"
# La devolución de ensayo no se puede borrar (trg_impedir_borrado_devoluciones): pasa a «correo» y la reversa
# directa, ya sin filas «chat», regresa el CHECK de tres valores y quita mensaje_id. Así la previa d vuelve a cuadrar.
psqlq -c "update public.devoluciones set origen_aviso = 'correo', mensaje_id = null where pedido_id = '${PED}'" >/dev/null
psqlq -f "${SK}/supabase/reversa/reversa-0054.sql" >"${T}/o7-limpia" 2>&1 \
  && [ "$(check_origen)" = "$TRES" ] && [ "$(con_mensaje_id)" = f ] && ok "sin filas «chat»: como antes de la 0054" \
  || mal "la reversa directa: $(tail -3 "${T}/o7-limpia")"
for s in previas aplicar; do
  corre aplicar-0054.sh "$s" "${T}/o7-$s" || { mal "aplicar-0054.sh ${s}: $(tail -4 "${T}/o7-$s")"; break; }
done
huella "${T}/h7"
[ -f "$M/0054-verificada" ] && [ "$(ultima)" = 0054 ] && cmp -s "${T}/h54" "${T}/h7" \
  && ok "otra vez aplicada y verificada, con la misma huella" || mal "$(tail -4 "${T}/o7-aplicar"; diff "${T}/h54" "${T}/h7" | head -4)"

echo
if [ "$FALLAS" = 0 ]; then echo "✅ ${N} comprobaciones en verde."; exit 0; fi
echo "❌ ${FALLAS} de ${N} comprobaciones fallaron."; exit 1
```

```bash
chmod +x "$SP/scripts/pruebas/probar-aplicar-0054.sh"
bash -n "$SP/scripts/pruebas/probar-aplicar-0054.sh" && echo sintaxis-ok
```

- [ ] **Step 5: Correr el ensayo**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status | grep -E "54331|54332"
npx supabase db reset --version 0052
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-aplicar-0054.sh
```

Esperado: `✅ N comprobaciones en verde.` (unas 20) y salida 0. Con un `✗`: `CONSERVAR=1`, leer la salida y corregir el script o, si es del SQL o del runbook, la parte dueña (P6) con su commit y volver a fijar (Step 3). Nunca se cambia el ensayo para que pase.

- [ ] **Step 6: Sin commit**

Fuera de git: no hay commit. La pila queda con la 0053, la 0054 y una devolución de ensayo; la Tarea 7 empieza otra vez desde 0052.


### Task 7: La cadena `chat.sh` (fuera de git)

Fuera de git (P7-1). `chat.sh` es una copia de `mejoras-panel.sh` (diseño 16.8) con sus valores y sus textos; el ensayo `probar-chat.sh` copia el de la Parte 2 (`pruebas/probar-mejoras-panel.sh`) y suma los casos de dos días, del PR fusionado antes de tiempo y de la cadena anterior sin terminar (diseño 16.9).

**Files:**
- Create (fuera de git): `.superpowers/scripts/chat.sh`
- Modify (fuera de git): `.superpowers/scripts/cadena/fijar.mjs` (el bloque de `prod/chat/`)
- Create (fuera de git, lo escribe `fijar.mjs`): `.superpowers/prod/chat/respaldar-comprobantes.mjs` y `.superpowers/prod/chat/ORIGEN.txt`
- Create (fuera de git): `.superpowers/scripts/pruebas/probar-chat.sh`

**Interfaces:**
- Consumes: `lib-prod.sh` (`exige_marca`, `tiene_marca`, `valor_marca`, `marca`, `retirar_marca`, `respaldo_completo`, `esperar_listo`, `alto`, `bien`, `ojo`, `paso`, `conectar`, `fila`) sin cambios; `aplicar-0053.sh` (Tarea 5) y `aplicar-0054.sh` (Tarea 6); el freno de `mejoras-panel.sh` (Tarea 5, Step 3), que nombra `chat.sh reversa`; `scripts/respaldar-comprobantes.mjs` (no cambia en esta parte; con un depósito que no existe avisa «Bucket '…' no existe todavía: se omite.», `scripts/respaldar-comprobantes.mjs:93`, y `lib-prod.sh:516-518` lo acepta); los falsos `pruebas/falsos/gh` y `pruebas/falsos/curl`.
- Produces: `chat.sh [plan|reversa]` con `ID="chat"`, `RAMA="feat/chat"`, `PUBLICADA="chat-publicada"`, `CADENA="0053 0054"` y `RESPALDO_BUCKETS="comprobantes,reembolsos,devoluciones,productos,mensajes"`; las marcas `chat-respaldo` y `chat-publicada`; el mensaje final «✅ Cadena «chat» terminada: 0053 y 0054 verificadas…», que esperan la Etapa B del runbook (Tarea 2) y la Tarea 9.

- [ ] **Step 1: Lo que tiene que estar antes**

```bash
SP=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers
ls "$SP/scripts/aplicar-0053.sh" "$SP/scripts/aplicar-0054.sh" "$SP/prod/0053/funciones.md5" "$SP/prod/0054/funciones.md5"
grep -n 'la 0053 sigue aplicada: primero bash ${S}/chat.sh reversa' "$SP/scripts/mejoras-panel.sh"
grep -n "no existe todavía: se omite" /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/scripts/respaldar-comprobantes.mjs
test -e "$SP/scripts/chat.sh" && echo "YA EXISTE" || echo "no existe"
```

Esperado: existen los cuatro; el freno sale una vez; el aviso del depósito sale en la línea 93; `no existe`. Si falta algo, **detente**: primero las Tareas 5 y 6.

- [ ] **Step 2: Escribir `chat.sh`**

Crear `$SP/scripts/chat.sh` (las `HUELLAS` en ceros las llena `fijar.mjs` en el Step 4; mientras estén en ceros, el respaldo de la cadena se detiene en la revisión de huellas). Comparado con `mejoras-panel.sh`, cambian solo: los comentarios de arriba, los cinco renglones de valores (diseño 16.8), «5 depósitos», el `select` de `pr_de_la_rama`, el candado `exige_marca mejoras-panel-publicada` antes de `plan`, «la 0053 y la 0054» en los textos, el ALTO del PR fusionado con la 0054, la reversa `0054 0053` y el mensaje final. **No** lleva el freno de la Tarea 5 (ese es de `mejoras-panel.sh`).

```bash
#!/bin/bash
# chat.sh · Corre DE CORRIDO la cadena del chat (tienda APAGADA), una detrás de otra:
#   respaldo con los archivos de los 5 depósitos → 0053 → 0054 → merge del PR de feat/chat
# Exige la cadena «mejoras del panel» terminada (marca mejoras-panel-publicada): la 0053 va encima de la 0052.
# Antes de tocar la base (mientras falte alguna): revisa en GitHub que el PR sea el commit revisado
# (estado/cadena-revisada.txt), con base main, los checks en verde y sin conflictos.
# El respaldo de la cadena (una vez al día): roles, esquema y datos, y los archivos de comprobantes, reembolsos,
# devoluciones, productos y mensajes, todo cifrado (marca chat-respaldo; antes de la 0053 el depósito «mensajes»
# no existe y se omite). Después, por migración: el respaldo de la
# base de hoy, las lecturas previas de hoy y aplicar (que verifica solo: huella por función y las lecturas de
# docs/runbooks/antes-de-encender.md §0053 y §0054). Con la 0054 verificada, el merge del PR (escribes FUSIONAR),
# espera a que Vercel publique y revisa /api/health.
# Pide la cadena de conexión, la contraseña de la base y la contraseña de los respaldos UNA sola vez (y la clave
# service_role una vez, para los archivos). Sigues escribiendo APLICAR en cada migración y FUSIONAR en el merge.
# Se detiene al primer ❌ ALTO. Se puede volver a correr: salta lo que ya quedó verificado.
# Uso:
#   bash chat.sh           -> corre la cadena
#   bash chat.sh plan      -> solo dice qué haría (no se conecta a la base ni cambia nada)
#   bash chat.sh reversa   -> (primero el código) revierte la 0054 y después la 0053
set -- "${1:-correr}"
case "$1" in correr|plan|reversa) ;; *) echo "Uso: bash $0 [plan|reversa]" >&2; exit 1 ;; esac
ID="chat"; TITULO="Cadena del chat (0053 y 0054)"
RUNBOOK="docs/runbooks/antes-de-encender.md §0053 y §0054"
HUELLAS="respaldar-comprobantes.mjs|0000000000000000000000000000000000000000000000000000000000000000"   # lo llena cadena/fijar.mjs
RESPALDO_PROD="${HOME}/respaldos-saskesita"
RESPALDO_BUCKETS="comprobantes,reembolsos,devoluciones,productos,mensajes"
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"

S="$(cd "$(dirname "$0")" && pwd)"
REPO="mastercobbi0702/Saskesita-shop"
CI="Build, tipos y lint"
RAMA="feat/chat"
PUBLICADA="chat-publicada"
CADENA="0053 0054"
# En el ensayo local solo se habla con GitHub y con la tienda web a través de gh y curl falsos (PATH_PRUEBA):
# sin ellos, el ensayo aplica y verifica las 2 y se detiene antes del merge.
if [ "$MODO" = local ]; then
  S="${SCRIPTS_PRUEBA:-$S}"
  PAUSA="${PAUSA_PRUEBA:-20}"
  if [ -n "${PATH_PRUEBA:-}" ]; then
    [ "$(command -v gh)" = "${PATH_PRUEBA%/}/gh" ] && [ "$(command -v curl)" = "${PATH_PRUEBA%/}/curl" ] \
      || alto "(ensayo local) PATH_PRUEBA=${PATH_PRUEBA} tiene que traer un gh y un curl falsos (pruebas/falsos)."
    CON_GITHUB=1
  else
    CON_GITHUB=0
  fi
else
  PAUSA=20; CON_GITHUB=1
fi

de_hoy() { [ "$(valor_marca "$1" fecha_local | cut -c1-10)" = "$(date +%Y-%m-%d)" ]; }
pendientes() {   # las migraciones de la cadena que todavía no tienen la marca de verificada
  local m
  for m in $CADENA; do tiene_marca "${m}-verificada" || echo "$m"; done
}
aplicada() { tiene_marca "${1}-aplicada" || tiene_marca "${1}-verificada"; }
pr_de_la_rama() {   # imprime «número|estado» del PR de la rama
  (cd ~ && gh pr view "$RAMA" -R "$REPO" --json number,state,headRefName \
     --jq 'select(.headRefName == "feat/chat") | "\(.number)|\(.state)"') 2>/dev/null
}
estado_pr() { (cd ~ && gh pr view "$1" -R "$REPO" --json state --jq .state 2>/dev/null) || echo "?"; }
correr() {   # correr SCRIPT SUBCOMANDO
  echo; echo "▶︎ bash $(basename "$1") $2"
  /bin/bash "$1" "$2" || alto "se detuvo «$(basename "$1") $2» (arriba está su mensaje). Lo que ya terminó sigue hecho:
cuando esté resuelto vuelve a correr  bash ${YO}  y sigue desde ahí."
}

migracion() {   # migracion ID
  local m=$1 sc="${S}/aplicar-$1.sh" vuelta
  paso "Migración ${m}"
  if tiene_marca "${m}-verificada"; then bien "${m} ya está aplicada y verificada; la salto."; return 0; fi
  if tiene_marca "${m}-aplicada"; then correr "$sc" verificar; return 0; fi
  for vuelta in 1 2; do   # la 2.ª vuelta solo si dieron las 12 de la noche entre el respaldo y el aplicar
    de_hoy "${m}-respaldo" || correr "$sc" respaldo
    de_hoy "${m}-previas" || correr "$sc" previas
    if de_hoy "${m}-respaldo" && de_hoy "${m}-previas"; then correr "$sc" aplicar; return 0; fi
    ojo "Cambió el día a la mitad: repito el respaldo y las lecturas previas de hoy."
  done
  alto "no pude dejar el respaldo y las lecturas previas de ${m} con la fecha de hoy."
}

# El respaldo de la cadena, con los archivos de los 5 depósitos: una vez al día, antes de la primera migración.
respaldo_de_la_cadena() {
  local a
  paso "Respaldo de la cadena (base y archivos de los 5 depósitos)"
  if de_hoy "${ID}-respaldo" && [ -s "$(valor_marca "${ID}-respaldo" archivo)" ]; then
    bien "El respaldo de la cadena de hoy ya está: $(valor_marca "${ID}-respaldo" archivo)"; return 0
  fi
  a=$(fila "la revisión de la tienda" "select coalesce((public._config('pedido_confiable')->>'activo')::boolean, false)") || exit 1
  [ "$a" = f ] || alto "la tienda está ENCENDIDA. Esta cadena se aplica con la tienda apagada: detente y avísale a Claude."
  bien "La tienda está apagada."
  respaldo_completo 1
  bien "Archivos en el respaldo: $(valor_marca "${ID}-respaldo" archivos)"
}

esperar_publicacion() {   # esperar_publicacion PR
  local sha st="" h="" i
  sha=$(cd ~ && gh pr view "$1" -R "$REPO" --json mergeCommit --jq .mergeCommit.oid 2>/dev/null) || sha=""
  [ -n "$sha" ] || alto "no pude saber el commit del merge del #$1 en GitHub (¿hay Internet?)."
  echo "Espero a que Vercel publique el #$1 (commit ${sha:0:7}; suele tardar de 3 a 5 minutos)…"
  for i in $(seq 1 60); do
    st=$(cd ~ && gh api "repos/${REPO}/commits/${sha}/status" \
           --jq '[.statuses[] | select(.context == "Vercel") | .state] | first // ""' 2>/dev/null) || st=""
    case "$st" in
      success) break ;;
      failure|error) alto "Vercel no pudo publicar el #$1 (estado: ${st}). Mira ${VERCEL}/deployments: la tienda sigue con el despliegue anterior." ;;
    esac
    sleep "$PAUSA"
  done
  [ "$st" = success ] || alto "Vercel no terminó de publicar el #$1 en 20 minutos. Mira ${VERCEL}/deployments y vuelve a correr cuando diga Ready."
  bien "Vercel publicó el #$1."
  for i in $(seq 1 10); do
    h=$(curl -s --max-time 20 "${SITIO}/api/health" 2>/dev/null) || h=""
    [ "$(printf '%s' "$h" | jq -r '.status // ""' 2>/dev/null)" = ok ] && break
    sleep "$PAUSA"
  done
  printf '%s' "$h" | jq -e '.status == "ok"' >/dev/null 2>&1 \
    || alto "después del #$1, ${SITIO}/api/health no dice \"status\":\"ok\". Respondió: $(printf '%s' "$h" | head -c 400)
Si dice PGRST200, PGRST202, PGRST204 o PGRST205: en ${SUPA}/sql/new corre  notify pgrst, 'reload schema';  y vuelve a correr."
  bien "/api/health: $(printf '%s' "$h" | jq -c . 2>/dev/null || printf '%s' "$h")"
}

# El PR antes de tocar la base y otra vez justo antes del merge (solo GitHub, solo lectura): el commit revisado,
# la base main, los checks en verde y sin conflictos.
revisar_pr() {   # revisar_pr PR
  local rev sha info head base c pend malos tiene res mg i
  paso "El PR #$1 (solo GitHub)"
  rev="${ESTADO}/cadena-revisada.txt"
  [ -f "$rev" ] || alto "no encuentro ${rev} (la lista de commits revisados). No toqué la base: avísale a Claude."
  sha=$(awk -F'|' -v n="$1" '$1==n {print $3}' "$rev")
  [ -n "$sha" ] || alto "el #$1 no está en ${rev}. No toqué la base: avísale a Claude."
  info=$(cd ~ && gh pr view "$1" -R "$REPO" --json headRefOid,baseRefName,mergeable,statusCheckRollup 2>/dev/null) \
    || alto "no pude leer el #$1 en GitHub (¿hay Internet? ¿«gh auth status» dice que entraste?). No toqué la base."
  head=$(printf '%s' "$info" | jq -r '.headRefOid // ""')
  [ "$head" = "$sha" ] || alto "el #$1 cambió desde la revisión (HEAD ${head:0:7}; revisado ${sha:0:7}). No toqué la base: avísale a Claude para que lo revise antes de aplicar nada."
  base=$(printf '%s' "$info" | jq -r '.baseRefName // ""')
  [ "$base" = main ] || alto "el #$1 tiene base ${base:-?}; debería ser main. No toqué la base: avísale a Claude."
  c=$(printf '%s' "$info" | jq -r --arg ci "$CI" '
    [(.statusCheckRollup // [])[] | {n: (.name // .context),
       r: ((.conclusion // "") as $c | (.state // "") as $s
           | if $c != "" then $c elif ($s != "" and $s != "PENDING" and $s != "EXPECTED") then $s else "PENDIENTE" end)}]
    | "\([.[] | select(.r == "PENDIENTE")] | length)|\([.[] | select(.r != "SUCCESS" and .r != "NEUTRAL" and .r != "SKIPPED" and .r != "PENDIENTE") | "\(.n)=\(.r)"] | join(", "))|\(any(.[]; .n == $ci))|\([.[] | select(.n == $ci) | .r] | last // "")"')
  IFS='|' read -r pend malos tiene res <<EOS
$c
EOS
  [ -z "$malos" ] || alto "el #$1 tiene checks que no están en verde: ${malos}. Ábrelo en https://github.com/${REPO}/pull/$1/checks. No toqué la base: avísale a Claude."
  [ "$pend" = 0 ] || alto "el #$1 tiene ${pend} check(s) todavía corriendo. Espera a que terminen (https://github.com/${REPO}/pull/$1/checks) y vuelve a correr. No toqué la base."
  { [ "$tiene" = true ] && [ "$res" = SUCCESS ]; } \
    || alto "el check «${CI}» del #$1 no está en SUCCESS (${res:-no corrió}). No toqué la base: avísale a Claude."
  mg=""
  for i in $(seq 1 12); do
    mg=$(cd ~ && gh pr view "$1" -R "$REPO" --json mergeable --jq .mergeable 2>/dev/null) || mg=""
    [ "$mg" = UNKNOWN ] || break
    echo "   GitHub todavía está revisando conflictos… (espero ${PAUSA} s)"; sleep "$PAUSA"
  done
  [ "$mg" = MERGEABLE ] || alto "el #$1 tiene conflictos o GitHub no pudo revisarlo (mergeable: ${mg:-?}). No toqué la base: avísale a Claude."
  bien "PR #$1 de ${RAMA}: el revisado (${sha:0:7}), con base main, los checks en verde y sin conflictos."
}

# El merge, con merge commit y solo del commit revisado. Escribes FUSIONAR.
fusion() {   # fusion PR
  local sha draft resp=""
  paso "Merge del #$1 (${RAMA})"
  if [ "$(estado_pr "$1")" = MERGED ]; then
    bien "Ya estaba fusionado."
  else
    revisar_pr "$1"
    sha=$(awk -F'|' -v n="$1" '$1==n {print $3}' "${ESTADO}/cadena-revisada.txt")
    echo
    echo "   La 0053 y la 0054 quedaron aplicadas y verificadas. Ahora el merge del #$1 a main (merge commit)."
    if [ "$MODO" = local ] && [ -n "${CONFIRMAR_PRUEBA:-}" ]; then
      resp=$CONFIRMAR_PRUEBA; echo "(ensayo local: respuesta automática «${resp}»)"
    else
      leer_linea resp "   ¿Fusionar el #$1 a main con merge commit? Escribe FUSIONAR y Enter: "
    fi
    [ "$resp" = FUSIONAR ] || alto "cancelaste el merge del #$1. La 0053 y la 0054 siguen aplicadas y verificadas; vuelve a correr  bash ${YO}  para fusionar."
    draft=$(cd ~ && gh pr view "$1" -R "$REPO" --json isDraft --jq .isDraft 2>/dev/null) || draft=""
    if [ "$draft" = true ]; then
      (cd ~ && gh pr ready "$1" -R "$REPO") >/dev/null 2>"$ERR" || alto "no pude quitarle el borrador al #$1: $(head -3 "$ERR")"
    fi
    (cd ~ && gh pr merge "$1" -R "$REPO" --merge --match-head-commit "$sha") >/dev/null 2>"$ERR" \
      || alto "GitHub no fusionó el #$1: $(head -3 "$ERR"). La 0053 y la 0054 siguen aplicadas: avísale a Claude."
    [ "$(estado_pr "$1")" = MERGED ] || alto "el #$1 no quedó fusionado."
    bien "#$1 fusionado a main."
  fi
  esperar_publicacion "$1"
  marca "$PUBLICADA" "pr=$1"
}

# ── La cadena anterior, terminada (también para plan y reversa) ──────────────
exige_marca mejoras-panel-publicada "la cadena «mejoras del panel» (0051, 0052 y su PR) no ha terminado. La 0053 va encima de la 0052: primero  bash ${S}/mejoras-panel.sh  y después esta."
# ── plan: solo marcas y GitHub (no se conecta a la base) ─────────────────────
if [ "$1" = plan ]; then
  paso "Qué haría hoy ($(date '+%Y-%m-%d %H:%M'))"
  if tiene_marca "$PUBLICADA"; then
    echo "  La cadena ya terminó: la 0053 y la 0054 verificadas y el #$(valor_marca "$PUBLICADA" pr) publicado."
    exit 0
  fi
  if [ -n "$(pendientes)" ]; then
    echo "  Antes de tocar la base: el PR (el revisado, en verde y sin conflictos)."
    if de_hoy "${ID}-respaldo"; then echo "  Respaldo de la cadena: el de hoy ya está"
    else echo "  Respaldo de la cadena: base y archivos de comprobantes, reembolsos, devoluciones, productos y mensajes"; fi
  fi
  for m in $CADENA; do
    if tiene_marca "${m}-verificada"; then echo "  ${m}: ya verificada (la salto)"
    elif tiene_marca "${m}-aplicada"; then echo "  ${m}: aplicada sin verificar → verificar"
    else
      echo "  ${m}: $(de_hoy "${m}-respaldo" && echo "respaldo de hoy ya hecho" || echo respaldo)," \
           "$(de_hoy "${m}-previas" && echo "previas de hoy ya hechas" || echo previas), aplicar y verificar"
    fi
  done
  if [ "$CON_GITHUB" = 1 ]; then
    pr=$(pr_de_la_rama) || pr=""
    if [ -z "$pr" ]; then echo "  PR de ${RAMA}: no lo encontré en GitHub (¿hay Internet? ¿gh auth status?)"
    else
      case "${pr#*|}" in
        MERGED) echo "  #${pr%%|*} (${RAMA}): ya fusionado → solo revisa la publicación" ;;
        *) echo "  #${pr%%|*} (${RAMA}): fusionar (escribes FUSIONAR) → esperar a Vercel → /api/health" ;;
      esac
    fi
  else
    echo "  PR de ${RAMA}: (ensayo local sin gh falso) no se fusiona"
  fi
  echo; echo "La tienda sigue apagada: el encendido es la Etapa B."
  exit 0
fi
if [ "$1" = correr ] && tiene_marca "$PUBLICADA"; then
  bien "La cadena ya terminó: la 0053 y la 0054 verificadas y el #$(valor_marca "$PUBLICADA" pr) publicado. No hago nada."
  exit 0
fi
# ── El PR (solo GitHub, antes de tocar la base) ──────────────────────────────
PR=""; pr=""
if [ "$CON_GITHUB" = 1 ]; then
  command -v gh >/dev/null || alto "no encuentro gh (GitHub CLI). Instálalo con: brew install gh"
  pr=$(pr_de_la_rama) || pr=""
  [ -n "$pr" ] || alto "no encontré el PR de ${RAMA} en GitHub (¿hay Internet? ¿«gh auth status» dice que entraste?)."
  PR=${pr%%|*}
  case "${pr#*|}" in
    OPEN)
      bien "PR #${PR} de ${RAMA}: abierto, sin fusionar."
      if [ "$1" = correr ] && [ -n "$(pendientes)" ]; then revisar_pr "$PR"; fi ;;
    MERGED)
      if [ "$1" = correr ] && ! tiene_marca 0054-verificada; then
        alto "el #${PR} ya está fusionado y la 0054 no está verificada. El orden es primero el SQL y después el merge: avísale a Claude."
      fi ;;
    *) alto "el #${PR} está ${pr#*|} (no abierto ni fusionado). No lo reabras: avísale a Claude." ;;
  esac
fi
# ── reversa: primero el código, con un solo LISTO para las 2 ────────────────
if [ "$1" = reversa ]; then
  if [ "$CON_GITHUB" != 1 ] || [ "${pr#*|}" != OPEN ]; then
    esperar_listo "Primero el código, si ya se fusionó el PR de ${RAMA}: en GitHub abre el PR fusionado y pulsa «Revert»;
fusiona ese revert y espera a que Vercel publique (${VERCEL}/deployments, «Ready»).
Si el PR NO se fusionó, no hay código que revertir: escribe LISTO. (Se pide una sola vez para las 2 reversas.)"
  fi
  export CADENA_CODIGO_REVERTIDO=1   # cada aplicar-005N.sh reversa ya no lo vuelve a pedir
fi
# ── Datos de acceso, una sola vez ────────────────────────────────────────────
PEND=$(pendientes)
NECESITA_RESPALDO=0
for m in $PEND; do aplicada "$m" || NECESITA_RESPALDO=1; done
if [ "$1" = correr ] && [ -z "$PEND" ]; then
  bien "La 0053 y la 0054 ya están verificadas: no hace falta conectarse a la base (no pido los datos de acceso)."
else
  paso "Datos de acceso (se piden una sola vez para toda la cadena)"
  if [ "$MODO" = produccion ]; then
    pedir_uri
    partir_uri "$URI_PEGADO"
    if [ -z "$CLAVE" ] || [ "$CLAVE" = "[YOUR-PASSWORD]" ]; then
      leer_oculto CLAVE 'Ahora escribe o pega la contraseña de la base y pulsa Enter (no se verá nada): ' \
        || alto "no pude leer la contraseña."
      [ -n "$CLAVE" ] || alto "no escribiste la contraseña."
    fi
    export CADENA_URI="$URI_PEGADO" CADENA_CLAVE="$CLAVE"
    conectar   # prueba la conexión ya (con lo de arriba no vuelve a preguntar)
    bien "Me conecté bien a producción."
    if [ "$1" = correr ] && [ "$NECESITA_RESPALDO" = 1 ]; then
      echo
      echo "La contraseña de los respaldos: la MISMA de los respaldos anteriores (la de tu gestor de contraseñas)."
      while :; do
        p1=""; p2=""
        leer_oculto p1 'Contraseña de los respaldos: ' || alto "no pude leer la contraseña."
        leer_oculto p2 'Escríbela otra vez: ' || alto "no pude leer la contraseña."
        if [ "$p1" != "$p2" ]; then echo "No coinciden; otra vez."; continue; fi
        if [ ${#p1} -lt 12 ]; then echo "Muy corta (mínimo 12); otra vez."; continue; fi
        break
      done
      export CADENA_FRASE="$p1"; p1=""; p2=""
    fi
  else
    ojo "(ensayo local) no pido datos de acceso."
    conectar
  fi
fi
# ── reversa: la 0054 y después la 0053 ───────────────────────────────────────
if [ "$1" = reversa ]; then
  for m in 0054 0053; do
    paso "Reversa de la ${m}"
    if aplicada "$m"; then correr "${S}/aplicar-${m}.sh" reversa </dev/null
    else bien "${m}: sin marca de aplicada; la salto."; fi
  done
  retirar_marca "$PUBLICADA"
  unset CADENA_URI CADENA_CLAVE CADENA_FRASE
  echo
  echo "✅ Reversa terminada: la base quedó como antes de la 0053. Mándale a Claude estas últimas líneas."
  exit 0
fi
# ── La cadena ────────────────────────────────────────────────────────────────
if [ "$NECESITA_RESPALDO" = 1 ]; then respaldo_de_la_cadena; fi
for m in $CADENA; do migracion "$m" </dev/null; done
if [ "$CON_GITHUB" = 1 ]; then
  fusion "$PR"
else
  ojo "(ensayo local sin gh ni curl falsos) no fusiono el PR ni reviso la publicación."
fi
unset CADENA_URI CADENA_CLAVE CADENA_FRASE
echo
echo "✅ Cadena «chat» terminada: 0053 y 0054 verificadas$([ -n "$PR" ] && echo " y el #${PR} publicado"), con la tienda APAGADA."
echo "Mándale a Claude estas últimas líneas."
```

```bash
chmod +x "$SP/scripts/chat.sh"
diff <(sed 's/0051/X/g; s/0052/Y/g' "$SP/scripts/mejoras-panel.sh") <(sed 's/0053/X/g; s/0054/Y/g' "$SP/scripts/chat.sh") | grep -c '^[<>]'
```

Esperado del `diff`: solo los renglones de la lista de arriba y las cuatro líneas del freno de `mejoras-panel.sh`: 40 renglones con `<` o `>` (36 sin el freno); ninguno de `revisar_pr`, `fusion` ni `esperar_publicacion`.

- [ ] **Step 3: El bloque de `prod/chat/` en `fijar.mjs`**

En `$SP/scripts/cadena/fijar.mjs`, inmediatamente antes de la línea `if (modo === "revisar") {`:

```js
// Cadena del chat (0053 y 0054): el respaldo de archivos de la cadena (los 5 depósitos), con su huella en HUELLAS
// de chat.sh y en ORIGEN.txt.
{
  const f = "respaldar-comprobantes.mjs";
  const ruta = `scripts/${f}`;
  const dir = join(SP, "prod", "chat");
  mkdirSync(dir, { recursive: true });
  copiar(join(WT, ruta), join(dir, f));
  const h = sha(join(WT, ruta)); // la huella de lo que debe estar fijado
  escribir(join(dir, "ORIGEN.txt"),
    "# archivo|sha256|rama@commit (el último que cambió su origen)|ruta en el repositorio (cadena del chat)\n"
    + `${f}|${h}|feat/chat@${commitDe(ruta)}|${ruta}\n`);
  const script = join(SP, "scripts", "chat.sh");
  const texto = readFileSync(script, "utf8");
  if (!/HUELLAS="[^"]*"/.test(texto)) throw new Error("chat.sh no tiene HUELLAS");
  escribir(script, texto.replace(/HUELLAS="[^"]*"/, `HUELLAS="${f}|${h}"`));
}
```

- [ ] **Step 4: Fijar y revisar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
node fijar.mjs fijar
node fijar.mjs revisar
grep -n '^HUELLAS=' ../chat.sh
cat ../../prod/chat/ORIGEN.txt
cmp ../../prod/chat/respaldar-comprobantes.mjs ../../prod/mejoras-panel/respaldar-comprobantes.mjs && echo misma-copia
bash -n ../chat.sh && echo sintaxis-ok
```

Esperado: `revisar` dice «Las copias fijadas y sus huellas están al día con la rama.»; `HUELLAS` ya no está en ceros y es la misma huella que la de `mejoras-panel.sh` (el script no cambia en esta parte); `ORIGEN.txt` dice `feat/chat@<commit>`; `misma-copia`; `sintaxis-ok`.

- [ ] **Step 5: Escribir el ensayo**

Crear `$SP/scripts/pruebas/probar-chat.sh`:

```bash
#!/bin/bash
# probar-chat.sh · Pruebas de la cadena del chat (0053 y 0054) SOLO contra la pila local, con gh y curl falsos
# (PATH_PRUEBA) y marcas en carpetas temporales. Nunca habla con producción, GitHub ni la tienda publicada: el
# respaldo de archivos va a la API local (127.0.0.1:54331) con la clave de la pila local.
# Antes: la base local en 0052, como producción:
#   cd .worktrees/fase7a/saskesita && npx supabase db reset --version 0052
# Pruebas (diseño 16.9):
#   1. «plan» lista la 0053, la 0054, el respaldo de los 5 depósitos y el PR, sin conectarse a la base.
#   2. El PR cambiado desde la revisión: ALTO antes de tocar la base (ni respaldo ni migraciones).
#   3. Corrida completa: el respaldo de la cadena (cifrado) trae los 4 depósitos de hoy y omite «mensajes», que
#      todavía no existe; aplica y verifica la 0053 y la 0054; fusiona el commit revisado; espera la publicación.
#   4. Una segunda corrida no hace nada (ni le pregunta a GitHub).
#   5. Dos días: el respaldo y la 0053 de ayer; hoy rehace el respaldo (ya con «mensajes»), salta la 0053 y aplica
#      la 0054.
#   6. El PR fusionado sin la 0054 verificada: ALTO antes de tocar la base.
#   7. La reversa (un solo LISTO) revierte la 0054 y después la 0053: la huella y el historial vuelven a los de
#      antes de la cadena; mejoras-panel-publicada sigue.
#   8. Sin la marca mejoras-panel-publicada: ALTO (plan y corrida).
# Al terminar la base queda en 0052: para volver a la pila de pruebas, npx supabase db reset,
# node scripts/sembrar-qa.mjs y el setup de Playwright.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
API="http://127.0.0.1:54331"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SK="/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita"
SC="${SP}/scripts"
P="${SC}/pruebas"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-chat.XXXXXX")
if [ "${CONSERVAR:-}" = 1 ]; then trap 'echo "(salidas en ${T})"' EXIT; else trap 'rm -rf "$T"' EXIT; fi
FALLAS=0; N=0
psqlq() { psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
ultima() { psqlq -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}\$'"; }
historial() { psqlq -c "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations"; }
# La huella por función de todo public: firma, md5 de pg_get_functiondef y permisos (ordenados).
huella() {
  psqlq -c "select p.oid::regprocedure::text || '|' || md5(pg_get_functiondef(p.oid)) || '|'
                   || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
             order by 1" >"$1"
}
SHA=$(printf '1%.0s' $(seq 1 40))
marcas_nuevas() {   # marcas_nuevas DIR: la cadena «mejoras del panel» terminada (como producción) y el #140 revisado
  mkdir -p "$1"
  printf 'fecha_local=%s\ndestino=local\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$1/0052-verificada"
  printf 'fecha_local=%s\ndestino=local\npr=126\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$1/mejoras-panel-publicada"
  echo "140|feat/chat|${SHA}" >"$1/cadena-revisada.txt"
}
github_nuevo() {   # github_nuevo DIR: el #140 en borrador, en verde y sin conflictos
  mkdir -p "$1"; : >"$1/log"
  printf '%s\n' feat/chat >"$1/ramas"
  jq -n --arg sha "$SHA" '{number: 140, state: "OPEN", isDraft: true, baseRefName: "main",
     headRefName: "feat/chat", headRefOid: $sha, title: "feat(chat): mensajes entre clientas y la tienda",
     url: "https://github.com/ejemplo/pull/140", mergeable: "MERGEABLE", mergeCommit: null,
     statusCheckRollup: [{name: "Build, tipos y lint", conclusion: "SUCCESS", startedAt: "2026-12-28T10:00:00Z"}]}' >"$1/pr-140.json"
}
entorno() {   # entorno MARCAS GITHUB CURL  (todo el ensayo local con respuestas automáticas)
  export DESTINO=local DB_URL_LOCAL="$DB" MARCAS_LOCAL="$1" GH_FALSO="$2" CURL_FALSO="$3" \
    CONFIRMAR_LOCAL=APLICAR LISTO_LOCAL=1 SIN_DUMP_LOCAL=1 PATH_PRUEBA="${P}/falsos" PAUSA_PRUEBA=0 \
    EXIGIR_PR_LOCAL=1 CONFIRMAR_PRUEBA=FUSIONAR \
    API_URL_LOCAL="$API" SERVICE_ROLE_LOCAL="$SR" NODE_MODULES_LOCAL="${SK}/node_modules"
  unset ESTADO_PRUEBA PROD_PRUEBA SALIDA_LOCAL CURL_FALSO_MAL CADENA_CODIGO_REVERTIDO CLAVE_CIFRADO_LOCAL
  mkdir -p "$3"; : >"$3/log"
}
contenido_del_respaldo() {   # contenido_del_respaldo MARCAS SALIDA: la lista del tar cifrado de chat-respaldo
  local a
  a=$(sed -n 's/^archivo=//p' "$1/chat-respaldo" 2>/dev/null)
  [ -n "$a" ] && [ -s "$a" ] || return 1
  printf '%s' "ensayo-local-no-es-secreto" \
    | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 -d "$a" 2>/dev/null \
    | tar tzf - >"$2" 2>/dev/null
}
# Un archivo de prueba en cada depósito de hoy (la API local, con la clave de la pila local; no se imprime).
PREF="probar-chat-$(date +%s)"
DEPOSITOS="comprobantes reembolsos devoluciones productos"
printf '%s' "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" \
  | base64 -d >"${T}/p.png"
subir() {   # subir DEPÓSITO RUTA -> el código HTTP
  curl -s -o /dev/null -w '%{http_code}' -X POST "${API}/storage/v1/object/$1/$2" \
    -H "Authorization: Bearer ${SR}" -H "apikey: ${SR}" -H "Content-Type: image/png" -H "x-upsert: true" \
    --data-binary @"${T}/p.png"
}
borrar() {   # borrar DEPÓSITO RUTA
  curl -s -o /dev/null -X DELETE "${API}/storage/v1/object/$1" -H "Authorization: Bearer ${SR}" -H "apikey: ${SR}" \
    -H "Content-Type: application/json" -d "{\"prefixes\":[\"$2\"]}"
}

echo "Pruebas de la cadena del chat (base local ${DB#*@})"
chmod +x "${P}/falsos/gh" "${P}/falsos/curl"
[ "$(ultima)" = 0052 ] || { echo "La base local no está en 0052 (está en $(ultima)). Corre: npx supabase db reset --version 0052"; exit 2; }
[ -f "${SC}/chat.sh" ] || { echo "Falta ${SC}/chat.sh."; exit 2; }
SR=$(cd "$SK" && npx supabase status -o env 2>/dev/null | sed -n 's/^SERVICE_ROLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
[ -n "$SR" ] || { echo "No pude leer la clave service_role de la pila local (npx supabase status -o env)."; exit 2; }
psqlq -f "${P}/base-como-produccion.sql" >/dev/null || { echo "No pude dejar el historial como el de producción."; exit 2; }
for d in $DEPOSITOS; do
  [ "$(subir "$d" "${PREF}/a.png")" = 200 ] || { echo "No pude subir el archivo de prueba a ${d} (API local)."; exit 2; }
done
huella "${T}/h0"; SM0=$(historial)

# ── 1 ──────────────────────────────────────────────────────────────────────────
prueba "1 · plan: la 0053, la 0054, el respaldo y el PR, sin conectarse"
marcas_nuevas "${T}/m1"; github_nuevo "${T}/g1"; entorno "${T}/m1" "${T}/g1" "${T}/c1"
DB_URL_LOCAL="postgresql://postgres:postgres@127.0.0.1:1/postgres" bash "${SC}/chat.sh" plan >"${T}/o1" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o1" "0053: respaldo, previas, aplicar y verificar" \
  && contiene "${T}/o1" "0054: respaldo, previas, aplicar y verificar" \
  && contiene "${T}/o1" "comprobantes, reembolsos, devoluciones, productos y mensajes" \
  && contiene "${T}/o1" "#140 (feat/chat): fusionar" && ! contiene "${T}/o1" "Conectado" \
  && ok "dice qué haría y no se conecta" || mal "rc ${rc}: $(tail -8 "${T}/o1")"

# ── 2 ──────────────────────────────────────────────────────────────────────────
prueba "2 · el PR cambiado desde la revisión: ALTO antes de tocar la base"
marcas_nuevas "${T}/m2"; github_nuevo "${T}/g2"; entorno "${T}/m2" "${T}/g2" "${T}/c2"
jq '.headRefOid = "2222222222222222222222222222222222222222"' "${T}/g2/pr-140.json" >"${T}/x" && mv "${T}/x" "${T}/g2/pr-140.json"
bash "${SC}/chat.sh" >"${T}/o2" 2>&1; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2" "cambió desde la revisión" && [ ! -e "${T}/m2/chat-respaldo" ] \
  && [ ! -e "${T}/m2/0053-respaldo" ] && [ "$(ultima)" = 0052 ] \
  && ok "ALTO sin respaldo ni migraciones" || mal "rc ${rc}: $(tail -4 "${T}/o2")"

# ── 3 ──────────────────────────────────────────────────────────────────────────
prueba "3 · corrida completa: respaldo (sin «mensajes» todavía), 0053, 0054, merge y publicación"
marcas_nuevas "${T}/m3"; github_nuevo "${T}/g3"; entorno "${T}/m3" "${T}/g3" "${T}/c3"
bash "${SC}/chat.sh" >"${T}/o3" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o3" "Cadena «chat» terminada: 0053 y 0054 verificadas y el #140 publicado" \
  && ok "terminó" || mal "rc ${rc}: $(tail -10 "${T}/o3")"
[ -f "${T}/m3/0053-verificada" ] && [ -f "${T}/m3/0054-verificada" ] && [ "$(ultima)" = 0054 ] \
  && ok "la 0053 y la 0054 aplicadas y verificadas" || mal "marcas o historial: $(ultima)"
contiene "${T}/o3" "Bucket 'mensajes' no existe todavía: se omite." \
  && grep -q "^archivos=.*Bucket 'mensajes' no existe" "${T}/m3/chat-respaldo" \
  && ok "antes de la 0053 el depósito «mensajes» no existe y se omite" || mal "sin el aviso de «mensajes» omitido"
if contenido_del_respaldo "${T}/m3" "${T}/contenido3"; then
  faltan=""
  for d in $DEPOSITOS; do grep -q "archivos/${d}/${PREF}/a.png$" "${T}/contenido3" || faltan="${faltan} ${d}"; done
  [ -z "$faltan" ] && ok "el respaldo cifrado trae el archivo de los 4 depósitos de hoy" || mal "al respaldo le faltan:${faltan}"
else
  mal "sin el respaldo de la cadena (marca chat-respaldo)"
fi
grep -q "^gh pr ready 140 " "${T}/g3/log" \
  && grep -qF "gh pr merge 140 -R mastercobbi0702/Saskesita-shop --merge --match-head-commit ${SHA}" "${T}/g3/log" \
  && ok "quitó el borrador y fusionó el commit revisado con merge commit" || mal "gh: $(grep 'pr ready\|pr merge' "${T}/g3/log")"
contiene "${T}/c3/log" "/api/health" && [ "$(sed -n 's/^pr=//p' "${T}/m3/chat-publicada" 2>/dev/null)" = 140 ] \
  && ok "esperó la publicación, revisó /api/health y dejó la marca chat-publicada" || mal "sin /api/health o sin la marca"
huella "${T}/h1"
grep -q '^_constancia_chat(uuid,text)|' "${T}/h1" && grep -q '^enviar_mensaje_panel(' "${T}/h1" \
  && ! grep -q '^enviar_mensaje_panel(' "${T}/h0" \
  && ok "la 0053 creó enviar_mensaje_panel y la 0054 _constancia_chat" || mal "faltan funciones del chat después de la cadena"

# ── 4 ──────────────────────────────────────────────────────────────────────────
prueba "4 · una segunda corrida no hace nada"
lineas_gh=$(wc -l <"${T}/g3/log")
bash "${SC}/chat.sh" >"${T}/o4" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o4" "No hago nada" && ok "dice que ya terminó" || mal "rc ${rc}: $(tail -4 "${T}/o4")"
[ "$(wc -l <"${T}/g3/log")" = "$lineas_gh" ] && ok "ni le preguntó a GitHub" || mal "habló con GitHub"
huella "${T}/h1b"; cmp -s "${T}/h1" "${T}/h1b" && ok "la base no cambió" || mal "la base cambió"

# ── 5 ──────────────────────────────────────────────────────────────────────────
prueba "5 · dos días: ayer el respaldo y la 0053; hoy el respaldo otra vez (con «mensajes») y la 0054"
# Ayer: la cadena llegó hasta la 0053 (se revierte la 0054 sola, con el código «ya revertido») y el PR sigue abierto.
github_nuevo "${T}/g5"; entorno "${T}/m3" "${T}/g5" "${T}/c5"
CADENA_CODIGO_REVERTIDO=1 bash "${SC}/aplicar-0054.sh" reversa >"${T}/o5a" 2>&1; rc=$?
[ "$rc" = 0 ] && [ "$(ultima)" = 0053 ] && [ ! -f "${T}/m3/0054-verificada" ] && [ ! -f "${T}/m3/chat-publicada" ] \
  && ok "preparación: solo la 0053 aplicada" || mal "rc ${rc}: $(tail -4 "${T}/o5a")"
AYER=$(date -v-1d '+%Y-%m-%d %H:%M:%S')
for f in chat-respaldo 0053-respaldo 0053-previas 0053-verificada; do
  sed -i '' "s/^fecha_local=.*/fecha_local=${AYER}/" "${T}/m3/${f}"
done
ARCH_AYER=$(sed -n 's/^archivo=//p' "${T}/m3/chat-respaldo")
CONV=$(psqlq -c "with c as (insert into public.clientes (nombre, email)
                              values ('Ensayo chat.sh', 'ensayo-chat-$(date +%s)@saskesita.test') returning id)
                 insert into public.conversaciones (cliente_id) select id from c returning id")
[ "$(subir mensajes "${CONV}/a.png")" = 200 ] && ok "una foto en «mensajes» (ya existe con la 0053)" || mal "no pude subir a «mensajes»"
bash "${SC}/chat.sh" >"${T}/o5" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o5" "Cadena «chat» terminada: 0053 y 0054 verificadas y el #140 publicado" \
  && ok "terminó" || mal "rc ${rc}: $(tail -10 "${T}/o5")"
contiene "${T}/o5" "0053 ya está aplicada y verificada; la salto." && contiene "${T}/o5" "▶︎ bash aplicar-0054.sh aplicar" \
  && ! contiene "${T}/o5" "▶︎ bash aplicar-0053.sh" && ok "saltó la 0053 y aplicó la 0054" || mal "$(grep '▶︎' "${T}/o5")"
[ "$(sed -n 's/^fecha_local=//p' "${T}/m3/chat-respaldo" | cut -c1-10)" = "$(date +%Y-%m-%d)" ] \
  && [ "$(sed -n 's/^archivo=//p' "${T}/m3/chat-respaldo")" != "$ARCH_AYER" ] \
  && grep -q "^archivos=.*Bucket 'mensajes': bajados" "${T}/m3/chat-respaldo" \
  && ok "rehízo el respaldo de la cadena con la fecha de hoy y el depósito «mensajes»" || mal "el respaldo de hoy: $(cat "${T}/m3/chat-respaldo")"
if contenido_del_respaldo "${T}/m3" "${T}/contenido5"; then
  grep -q "archivos/mensajes/${CONV}/a.png$" "${T}/contenido5" && ok "el respaldo cifrado trae la foto de «mensajes»" \
    || mal "al respaldo le falta archivos/mensajes/${CONV}/a.png"
else
  mal "sin el respaldo de hoy"
fi
[ "$(ultima)" = 0054 ] && [ -f "${T}/m3/0054-verificada" ] && [ "$(sed -n 's/^pr=//p' "${T}/m3/chat-publicada" 2>/dev/null)" = 140 ] \
  && ok "la 0054 verificada y el #140 publicado" || mal "historial en $(ultima)"

# ── 6 ──────────────────────────────────────────────────────────────────────────
prueba "6 · el PR fusionado sin la 0054 verificada: ALTO"
marcas_nuevas "${T}/m6"; github_nuevo "${T}/g6"; entorno "${T}/m6" "${T}/g6" "${T}/c6"
cp "${T}/m3/0053-verificada" "${T}/m6/0053-verificada"
jq '.state = "MERGED" | .isDraft = false | .mergeCommit = {"oid": ("f" * 40)}' "${T}/g6/pr-140.json" >"${T}/x" \
  && mv "${T}/x" "${T}/g6/pr-140.json"
huella "${T}/h6a"
bash "${SC}/chat.sh" >"${T}/o6" 2>&1; rc=$?
huella "${T}/h6b"
[ "$rc" != 0 ] && contiene "${T}/o6" "ya está fusionado y la 0054 no está verificada" && [ ! -e "${T}/m6/chat-respaldo" ] \
  && [ ! -e "${T}/m6/0054-respaldo" ] && cmp -s "${T}/h6a" "${T}/h6b" \
  && ok "ALTO sin respaldo ni cambios en la base" || mal "rc ${rc}: $(tail -4 "${T}/o6")"

# ── 7 ──────────────────────────────────────────────────────────────────────────
prueba "7 · reversa: la 0054 y después la 0053, con un solo LISTO"
# Lo del caso 5 se quita a mano (en producción no hay fotos: la tienda nunca estuvo encendida), para que la
# reversa de la 0053 encuentre todo vacío y quite las tablas y el depósito.
entorno "${T}/m3" "${T}/g5" "${T}/c7"
borrar mensajes "${CONV}/a.png"
psqlq -c "delete from public.conversaciones where id = '${CONV}'" >/dev/null
bash "${SC}/chat.sh" reversa >"${T}/o7" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o7" "Reversa terminada" && ok "terminó" || mal "rc ${rc}: $(tail -8 "${T}/o7")"
[ "$(grep -c 'LISTO automático' "${T}/o7")" = 1 ] && ok "pidió el LISTO del código una sola vez" \
  || mal "LISTO: $(grep -c 'LISTO automático' "${T}/o7") veces"
[ "$(grep -n 'Reversa de la 0054' "${T}/o7" | head -1 | cut -d: -f1)" -lt "$(grep -n 'Reversa de la 0053' "${T}/o7" | head -1 | cut -d: -f1)" ] \
  && ok "primero la 0054" || mal "el orden de las reversas"
huella "${T}/h2"
cmp -s "${T}/h0" "${T}/h2" && [ "$(historial)" = "$SM0" ] \
  && ok "la huella por función y el historial, como antes de la cadena" || mal "$(diff "${T}/h0" "${T}/h2" | head -6)"
[ "$(psqlq -c "select to_regclass('public.conversaciones') is null and not exists (select 1 from storage.buckets where id = 'mensajes')")" = t ] \
  && ok "sin las tablas ni el depósito del chat" || mal "quedaron tablas o el depósito «mensajes»"
[ ! -f "${T}/m3/0053-verificada" ] && [ ! -f "${T}/m3/0054-verificada" ] && [ ! -f "${T}/m3/chat-publicada" ] \
  && ok "retiró las marcas de la cadena" || mal "siguen marcas de la cadena"
[ -f "${T}/m3/mejoras-panel-publicada" ] && ok "la marca de la cadena anterior sigue" || mal "retiró mejoras-panel-publicada"

# ── 8 ──────────────────────────────────────────────────────────────────────────
prueba "8 · sin mejoras-panel-publicada: ALTO"
marcas_nuevas "${T}/m8"; github_nuevo "${T}/g8"; entorno "${T}/m8" "${T}/g8" "${T}/c8"
rm "${T}/m8/mejoras-panel-publicada"
bash "${SC}/chat.sh" plan >"${T}/o8a" 2>&1; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o8a" "falta la marca" && contiene "${T}/o8a" "mejoras-panel-publicada" \
  && ok "plan: ALTO" || mal "rc ${rc}: $(tail -3 "${T}/o8a")"
bash "${SC}/chat.sh" >"${T}/o8b" 2>&1; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o8b" "mejoras-panel-publicada" && [ ! -e "${T}/m8/chat-respaldo" ] \
  && [ "$(ultima)" = 0052 ] && [ ! -s "${T}/g8/log" ] \
  && ok "corrida: ALTO sin GitHub, respaldo ni migraciones" || mal "rc ${rc}: $(tail -3 "${T}/o8b")"

for d in $DEPOSITOS; do borrar "$d" "${PREF}/a.png"; done
echo
if [ "$FALLAS" = 0 ]; then echo "✅ ${N} comprobaciones en verde."; exit 0; fi
echo "❌ ${FALLAS} de ${N} comprobaciones fallaron."; exit 1
```

```bash
chmod +x "$SP/scripts/pruebas/probar-chat.sh"
bash -n "$SP/scripts/pruebas/probar-chat.sh" && echo sintaxis-ok
```

- [ ] **Step 6: Correr el ensayo**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status | grep -E "54331|54332"
npx supabase db reset --version 0052
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-chat.sh
```

Esperado: `✅ N comprobaciones en verde.` (unas 30) y salida 0. Lo que más importa: el caso 3 imprime «Bucket 'mensajes' no existe todavía: se omite.» y el 5 deja `Bucket 'mensajes': bajados` en la marca `chat-respaldo`. Con un `✗`: `CONSERVAR=1`, leer la salida y corregir `chat.sh` (o, si es del SQL o del runbook, la parte dueña con su commit, y volver a fijar). Nunca se cambia el ensayo para que pase.

Después, los otros dos ensayos de la cadena, para ver que siguen en verde con todo junto:

```bash
npx supabase db reset --version 0052
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-aplicar-0053.sh
npx supabase db reset --version 0052
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-aplicar-0054.sh
```

Esperado: los dos con `✅ … comprobaciones en verde.`

- [ ] **Step 7: Sin commit**

Fuera de git: no hay commit. Para seguir con la Tarea 9, la pila se deja como la de pruebas: `npx supabase db reset` (todas las migraciones), `node scripts/sembrar-qa.mjs` y el setup de Playwright.

### Task 8: La matriz R15 con `cierre-chat.py` (fuera de git)

Fuera de git (P7-1 y G21). El script copia la forma de `.superpowers/scripts/matriz/cierre-buscador-0051.py` (carga `aplicar.py` con `exec`, `refs()` y `sumar()`, recalcula `m['resumen']`, re-ejecutable, `--escribir`). Cada referencia sale de `resolver(ruta, texto)`, que exige una sola línea que declare la prueba: por eso el script va al final, cuando P1 a P7 ya escribieron todas las pruebas de la lista.

**Files:**
- Create (fuera de git): `.superpowers/scripts/matriz/cierre-chat.py`
- Modify (fuera de git, lo escribe el script con `--escribir`): `.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`

**Interfaces:**
- Consumes: `aplicar.py` (`resolver`, `MATRIZ`) y `verificar-referencias.py`, sin cambios; los títulos de las pruebas de P1 a P7. Los de esta parte: `tests/unit/respaldo-workflow.test.ts` («respalda los cinco depósitos y limpia a los 90 días», Tarea 1), `tests/integracion/runbook-0053.test.ts` («la Etapa B suma el chat antes de encender y el humo con un iPhone real después», Tarea 2), `tests/chat-whatsapp.encendido.spec.ts` (sus cuatro, Tarea 3) y `tests/integracion/chat-conservacion.test.ts` («invariantesDelDia reporta C1 a C6 solo de las conversaciones de la corrida (D38)», Tarea 4).
- Produces: en el área 7 («faltantes»), FX-17 «Chat entre clientas y la tienda» (18 pasos) y FX-18 «0053 y 0054 a producción…» (5 pasos); un paso nuevo en `PANT-CUENTA`, `PANT-CHECKOUT-PEDIDO` y `PANT-PANEL`. El resumen pasa de `{'pasos': 791, 'cubiertos': 775, 'parciales': 11, 'sin_prueba': 5}` a `{'pasos': 817, 'cubiertos': 801, 'parciales': 11, 'sin_prueba': 5}` (26 pasos nuevos, todos cubiertos), si nadie más cambió la matriz antes.

- [ ] **Step 1: Lo que tiene que estar antes**

```bash
M=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz
SK=/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
cd "$M" && python3 verificar-referencias.py; echo "salida: $?"
python3 -c "import json; m=json.load(open('../../reorganizacion/inventario-flujos-2026-12-16.json')); print([f['id'] for f in m['areas'][7]['flujos']][-2:], m['resumen'])"
cd "$SK" && ls tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts tests/chat-panel.encendido.spec.ts \
  tests/chat-movil.encendido-movil.spec.ts tests/chat-whatsapp.encendido.spec.ts tests/integracion/chat.test.ts \
  tests/integracion/chat-limites.test.ts tests/integracion/chat-avisos.test.ts tests/integracion/chat-conservacion.test.ts \
  tests/integracion/constancia-chat.test.ts tests/unit/cuenta-mensajes.test.ts tests/unit/mi-pedido-chat.test.ts \
  tests/unit/whatsapp-mi-pedido.test.ts tests/unit/whatsapp-correos.test.ts tests/integracion/runbook-0053.test.ts \
  tests/integracion/runbook-0054.test.ts tests/integracion/reversa-0053.test.ts tests/integracion/reversa-0054.test.ts \
  tests/integracion/guarda-0053.test.ts tests/integracion/guarda-0054.test.ts >/dev/null && echo todas
```

Esperado: `verificar-referencias.py` sale en 0 (la matriz de hoy está sana); el área 7 termina en `['FX-15', 'FX-16']` con el resumen de arriba; `todas`. Si la matriz ya traía errores, **detente** y avísale al usuario: este script no los arregla.

- [ ] **Step 2: Escribir `cierre-chat.py`**

Crear `$M/cierre-chat.py`:

```python
#!/usr/bin/env python3
"""Cadena del chat (0053 y 0054): el chat entre clientas y la tienda en la matriz R15 (diseño 15.3).

- Área de faltantes: FX-17 «Chat entre clientas y la tienda» con sus 18 pasos (escribir con cuenta, desde un pedido,
  como invitada, fotos, solo fotos, enlace vencido, bandeja, contestar, resolver, la tienda primero, correos de 15
  minutos, correos de después de la compra, constancia por mensaje, límites, «Hoy», borrado a los 12 meses, respaldo
  y WhatsApp) y el flujo siguiente, «0053 y 0054 a producción», con 5 pasos. Si FX-17 ya está ocupado por otro
  flujo, toma el siguiente número libre y lo imprime.
- Un paso nuevo en PANT-CUENTA (/cuenta/mensajes), PANT-CHECKOUT-PEDIDO (/pedido/[numero]#mensajes) y PANT-PANEL
  (/panel/mensajes).
Después: verificar-referencias.py en 0.
Uso: python3 cierre-chat.py [--escribir]. Re-ejecutable: no duplica flujos, pasos ni referencias.
"""
import json, os, re, sys
D = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(D, 'aplicar.py')).read().replace('\nmain()\n', '\n')
A = {'__file__': os.path.join(D, 'aplicar.py')}; exec(compile(src, 'aplicar', 'exec'), A)
resolver, MATRIZ = A['resolver'], A['MATRIZ']
T = 'tests/'
E_CLI, E_INV, E_PAN = T+'chat-clienta.encendido.spec.ts', T+'chat-invitada.encendido.spec.ts', T+'chat-panel.encendido.spec.ts'
E_MOV, E_WA, HC = T+'chat-movil.encendido-movil.spec.ts', T+'chat-whatsapp.encendido.spec.ts', T+'hoy-colas.admin.spec.ts'
CH, LIM, AV, CONS = (T+'integracion/chat.test.ts', T+'integracion/chat-limites.test.ts', T+'integracion/chat-avisos.test.ts',
                     T+'integracion/chat-conservacion.test.ts')
CRON, PROC = T+'contract/cron-jobs.test.ts', T+'contract/avisos-procesar.test.ts'
PLA, CMEN, MPC = T+'unit/plantillas-pago.test.ts', T+'unit/cuenta-mensajes.test.ts', T+'unit/mi-pedido-chat.test.ts'
WAMP, WAC = T+'unit/whatsapp-mi-pedido.test.ts', T+'unit/whatsapp-correos.test.ts'
CONST, RW, RA = T+'integracion/constancia-chat.test.ts', T+'unit/respaldo-workflow.test.ts', T+'integracion/respaldar-archivos.test.ts'
RB3, RV3, GU3 = T+'integracion/runbook-0053.test.ts', T+'integracion/reversa-0053.test.ts', T+'integracion/guarda-0053.test.ts'
RB4, RV4, GU4 = T+'integracion/runbook-0054.test.ts', T+'integracion/reversa-0054.test.ts', T+'integracion/guarda-0054.test.ts'

# Las E2E que se repiten.
ANA_FOTO = (E_CLI, 'Ana escribe sobre su pedido con una foto, manda solo una foto')
ANA_CORREO = (E_CLI, 'Ana no lee: le llega un solo')
INV = (E_INV, 'escribe, la tienda contesta sin recargar y, con un enlace nuevo')
INV_CORREO = (E_INV, 'con el correo «Saskesita te contestó», el botón')
WA_CUENTA = (E_WA, '«Mi pedido» y «Mi cuenta» sin wa.me dentro de main')
WA_RECHAZO = (E_WA, 'tercer rechazo: el correo dice «Escríbenos un mensaje»')
WA_SIGUE = (E_WA, 'producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp')
WA_APAGADA = (E_WA, 'con la tienda apagada, WhatsApp sigue como hoy')

FX_CHAT = {
    'nombre': 'Chat entre clientas y la tienda',
    'roles': ['clienta con cuenta', 'clienta invitada (enlace)', 'administradora', 'auxiliar', 'almacén', 'sistema (cron)'],
    'importancia': 'alto',
    'pasos': [  # (paso, pantalla, pruebas)
        ('Escribir con cuenta: la clienta escribe en «Mensajes» de su cuenta y nace su conversación', '/cuenta/mensajes',
         [(CH, 'la clienta con cuenta escribe: nace su conversación'), (CMEN, 'encendida: el título, «Contestamos {horario}»'), ANA_FOTO]),
        ('Escribir desde un pedido: «Escríbenos sobre este pedido» abre la conversación con el chip del pedido',
         '/pedido/[numero]#mensajes y /cuenta/mensajes?pedido=',
         [(MPC, '«Escríbenos sobre este pedido» a /cuenta/mensajes?pedido=…'), (CMEN, '?pedido= de su cuenta: el chip'), ANA_FOTO]),
        ('Escribir como invitada, con el enlace de su pedido, en «Mi pedido»', '/pedido/[numero]#mensajes',
         [(CH, 'la invitada escribe con su enlace'), (MPC, 'la sección id=mensajes «Mensajes con la tienda»'), INV]),
        ('Mandar fotos con el mensaje (JPEG o PNG; HEIC no entra; la grande se achica y sale sin GPS)',
         '/cuenta/mensajes y /pedido/[numero]#mensajes',
         [(CH, 'fotos de la clienta: sin conversación da CHAT_FOTO_VENCIDA'), (E_MOV, 'HEIC no entra; la foto grande con GPS sale sola'), ANA_FOTO]),
        ('Mandar solo fotos, sin texto (y un texto vacío o de puros espacios no se manda)', '/cuenta/mensajes y /panel/mensajes',
         [(CH, "un mensaje con solo fotos guarda texto ''"), (CH, 'texto: vacío o solo espacios da CHAT_MENSAJE_VACIO'),
          (E_PAN, '3. La dueña manda solo una foto'), ANA_FOTO]),
        ('Con el enlace vencido o de otro pedido, la invitada pide uno nuevo y sigue la misma conversación', '/pedido/recuperar',
         [INV, (PROC, 'de invitada: «Escribir un mensaje» con su enlace propio')]),
        ('La bandeja «Mensajes» del panel: filtros, orden por la más vieja sin contestar; el almacén no la ve', '/panel/mensajes',
         [(CH, 'bandeja_mensajes_panel: filtros, orden'), (E_PAN, '5. La bandeja: filtros, orden'), (E_PAN, '4. El almacén no tiene «Mensajes»')]),
        ('Contestar desde el panel, con la firma de quien contesta', '/panel/mensajes',
         [(CH, 'enviar_mensaje_panel: firma con la persona'), (E_PAN, '2. La auxiliar contesta con su firma')]),
        ('Marcar leída sin contestar y dar por resuelta la conversación', '/panel/mensajes',
         [(CH, 'marcar_leida_panel y resolver_conversacion_panel'), (E_PAN, '6. Abrir la marca leída sin contestarla')]),
        ('La tienda escribe primero desde el pedido («Escribirle a la clienta»)', '/panel/pedidos/[id] y /panel/mensajes',
         [(E_PAN, '1. «Escribirle a la clienta» desde el pedido'), (CH, 'abrir_conversacion_panel: la de la cuenta'),
          (AV, 'render de la cuenta: la tienda escribió primero'), (AV, 'cuenta, la tienda escribió primero (opción 1)')]),
        ('Correos de 15 minutos: uno por ronda a la tienda y a la clienta, y ninguno si se abre antes', 'correo (Mailpit en pruebas)',
         [(AV, 'invitada: un aviso por ronda, con 15 minutos y 7 días'), (AV, 'invitada: a la tienda y a la clienta, un correo por ronda'),
          (E_PAN, '9. Abrir antes de 15 minutos evita el correo'), ANA_CORREO, INV_CORREO]),
        ('Correos de después de la compra: su botón «Escribir un mensaje» lleva al chat del pedido', 'correo (Mailpit en pruebas)',
         [(PLA, 'en el correo, el botón dice «Escribir un mensaje»'), (PROC, 'de invitada: «Escribir un mensaje» con su enlace propio'),
          (WAC, 'cada frase de la lista blanca sigue en su archivo'), WA_RECHAZO]),
        ('Constancia por mensaje: cancelar o registrar una devolución con el mensaje de la clienta como constancia',
         '/panel/pedidos/[id]',
         [(CONST, 'cancelar_pedido_panel: saldo a favor con el mensaje'), (CONST, 'cancelar_por_clienta_panel con el mensaje'),
          (CONST, 'registrar_devolucion_panel con el mensaje')]),
        ('Límites: 20 mensajes en 10 minutos, 3 fotos por mensaje, 50 fotos vivas por conversación y la cuota de fotos',
         '/cuenta/mensajes y /pedido/[numero]#mensajes',
         [(LIM, 'el mensaje 21 de la clienta en 10 minutos'), (LIM, '3 fotos por mensaje: con 4 confirmadas'),
          (LIM, '50 fotos vivas, contando las de la tienda'), (LIM, 'cuota en fotos: la autorización 201')]),
        ('«Hoy» muestra «Mensajes sin contestar» con cuánto lleva la más vieja', '/panel',
         [(HC, '«Mensajes sin contestar» dice cuánto lleva la más vieja'), (E_PAN, '7. La auxiliar ve «Mensajes sin contestar» en «Hoy»')]),
        ('Borrado a los 12 meses: se van los mensajes viejos y sus fotos, y las fotos pendientes de 25 h; el día no rompe C1 a C6',
         'sistema (cron)',
         [(CONS, '1 · se va solo el mensaje de más de 12 meses'), (CONS, '5 · pendientes: las de 25 h se van'),
          (CRON, 'llama a fotos_mensajes_por_borrar con p_tope 1000'),
          (CONS, 'invariantesDelDia reporta C1 a C6 solo de las conversaciones de la corrida (D38)')]),
        ('Respaldo: el respaldo diario y el de la cadena copian también el depósito «mensajes» (cifrado)',
         '.github/workflows/respaldo-diario.yml y .superpowers/scripts/chat.sh',
         [(RW, 'respalda los cinco depósitos y limpia a los 90 días'), (RA, 'la primera corrida crea el depósito privado')]),
        ('WhatsApp: sale de «Mi pedido» y «Mi cuenta» (el chat lo reemplaza) y se queda en el pie, el ticket, producto, contacto, ayuda y recuperar el enlace; con la tienda apagada, como antes',
         '/pedido/[numero], /cuenta y el pie',
         [WA_CUENTA, WA_SIGUE, WA_APAGADA, (WAMP, 'los enlaces al chat van a #mensajes de este pedido')]),
    ],
    'notas': {
        17: 'La cadena chat.sh (base y archivos de los 5 depósitos, cifrado) la prueba el ensayo '
            '.superpowers/scripts/pruebas/probar-chat.sh contra la pila local (casos 3 y 5).',
    },
}
FX_PROD = {
    'nombre': '0053 y 0054 a producción: el chat y la constancia por mensaje con la cadena chat.sh y su runbook '
              '(docs/runbooks/antes-de-encender.md §0053 y §0054): previas, guardas, verificación, reversa y guía',
    'roles': ['usuario (con el script de producción)'],
    'importancia': 'alto',
    'pasos': [
        ('Antes de aplicar, las previas del runbook ven que la base tiene lo que cada una necesita y que todavía no se aplicó (con el historial como el de producción)',
         [(RB3, 'previas: a sin filas; b dice que ya se aplicó'), (RB3, 'la previa b con el historial como el de producción'),
          (RB4, 'previas: a sin filas; b, c y d')]),
        ('La 0053 aborta sin la 0052 y las dos dejan pasar la pila con ellas ya puestas (guardas; re-ejecutables)',
         [(GU3, 'deja pasar la pila (con la 0053 ya puesta'), (GU3, 'se detiene sin la 0052'), (GU4, 'deja pasar la pila con la 0054 aplicada')]),
        ('Después de aplicar, la verificación del runbook cuadra (lo nuevo, permisos, la huella por función y nada encendido)',
         [(RB3, 'verificación 1 a 3 sin filas; 4 apagada'), (RB3, 'la huella de la 3 tiene 27 renglones')]),
        ('La reversa: primero la 0054 y después la 0053; sin datos regresan a lo de antes, con datos se quedan las tablas y la iii lo informa',
         [(RV3, 'ida, vuelta y otra vez ida'), (RV3, 'con datos: las tablas, sus políticas'), (RV3, 'se niega con la 0054 puesta'),
          (RV4, 'reversa → H0 dos veces; 0054 → H1 dos veces'), (RB3, 'con datos: la iii dice')]),
        ('La guía del runbook: qué hace cada una, previas, aplicar, verificación, reversa, y la Etapa B suma el chat antes de encender y su humo después',
         [(RB3, 'tiene sus partes, sus 13 marcas'), (RB4, 'tiene qué hace, previas, aplicar'),
          (RB3, 'la Etapa B suma el chat antes de encender y el humo con un iPhone real después')]),
    ],
    'nota_ultimo': 'aplicar-0053.sh, aplicar-0054.sh y chat.sh los prueban los ensayos .superpowers/scripts/pruebas/'
                   'probar-aplicar-0053.sh, probar-aplicar-0054.sh y probar-chat.sh contra la pila local.',
}
PANT = [  # (flujo, paso, pantalla, pruebas)
    ('PANT-CUENTA', 'Ver y escribir «Mensajes» con la tienda (encendida; apagada, «Muy pronto…»), también sobre un pedido',
     '/cuenta/mensajes',
     [(CMEN, 'encendida: el título, «Contestamos {horario}»'), (CMEN, '?pedido= de su cuenta: el chip'),
      (CMEN, 'tienda apagada: «Muy pronto…»'), ANA_FOTO, WA_CUENTA]),
    ('PANT-CHECKOUT-PEDIDO', 'Ver «Mensajes con la tienda» en «Mi pedido», leer lo nuevo y escribir sobre ese pedido',
     '/pedido/[numero]#mensajes',
     [(MPC, 'la sección id=mensajes «Mensajes con la tienda»'), (MPC, 'con algo sin leer, arriba «Saskesita te contestó · Leer»'),
      (WAMP, 'los enlaces al chat van a #mensajes de este pedido'), INV, WA_CUENTA]),
    ('PANT-PANEL', 'Bandeja «Mensajes»: filtrar, abrir, contestar con firma, marcar leída y resolver (administradora y auxiliar; el almacén no la ve)',
     '/panel/mensajes',
     [(E_PAN, '5. La bandeja: filtros, orden'), (E_PAN, '2. La auxiliar contesta con su firma'),
      (E_PAN, '6. Abrir la marca leída sin contestarla'), (E_PAN, '4. El almacén no tiene «Mensajes»'),
      (CH, 'bandeja_mensajes_panel: filtros, orden')]),
]

def refs(lista):
    out = []
    for ru, tx in lista:
        r = resolver(ru, tx)
        if r not in out: out.append(r)
    return out

def sumar(paso, nuevas):
    n = 0
    for r in nuevas:
        if r not in paso['pruebas']:
            paso['pruebas'].append(r); n += 1
    return n

def flujo(falt, nombre, roles, importancia, prefijo):
    """El flujo con ese nombre (por su comienzo); si no está, uno nuevo con el siguiente FX libre."""
    f = next((x for x in falt['flujos'] if x['nombre'].startswith(prefijo)), None)
    if f is not None: return f, False
    n = max(int(re.match(r'FX-(\d+)$', x['id']).group(1)) for x in falt['flujos'] if re.match(r'FX-\d+$', x['id'])) + 1
    f = {'id': f'FX-{n:02d}', 'nombre': nombre, 'roles': roles, 'importancia': importancia, 'pasos': []}
    falt['flujos'].append(f)
    return f, True

def llenar(f, pasos):
    """pasos: [(texto, pantalla, pruebas)]. Crea los que falten (por texto) y suma sus referencias."""
    n = 0
    for texto, pantalla, lista in pasos:
        p = next((x for x in f['pasos'] if x['paso'] == texto), None)
        if p is None:
            p = {'paso': texto, 'pantalla': pantalla, 'estado': 'cubierto', 'pruebas': [], 'falta': ''}
            f['pasos'].append(p)
        n += sumar(p, refs(lista))
    return n

def main():
    escribir = '--escribir' in sys.argv
    m = json.load(open(MATRIZ))
    agregadas = 0
    falt = m['areas'][7]
    if falt['area'] != 'faltantes': raise SystemExit('el área 7 no es «faltantes»')
    pant_area = m['areas'][6]

    chat, nuevo1 = flujo(falt, FX_CHAT['nombre'], FX_CHAT['roles'], FX_CHAT['importancia'], FX_CHAT['nombre'])
    if nuevo1 and chat['id'] != 'FX-17': print(f'FX-17 ya estaba ocupado: el chat queda como {chat["id"]}.')
    agregadas += llenar(chat, FX_CHAT['pasos'])
    if len(chat['pasos']) != 18: raise SystemExit(f'{chat["id"]} tiene {len(chat["pasos"])} pasos y deberían ser 18: revisa a mano')
    for num, nota in FX_CHAT['notas'].items(): chat['pasos'][num - 1]['nota'] = nota

    prod, _ = flujo(falt, FX_PROD['nombre'], FX_PROD['roles'], FX_PROD['importancia'], '0053 y 0054 a producción')
    agregadas += llenar(prod, [(t, 'docs/runbooks/antes-de-encender.md', l) for t, l in FX_PROD['pasos']])
    if len(prod['pasos']) != 5: raise SystemExit(f'{prod["id"]} tiene {len(prod["pasos"])} pasos y deberían ser 5: revisa a mano')
    prod['pasos'][-1]['nota'] = FX_PROD['nota_ultimo']

    for fid, texto, pantalla, lista in PANT:
        f = next(x for x in pant_area['flujos'] if x['id'] == fid)
        agregadas += llenar(f, [(texto, pantalla, lista)])

    c = {'cubierto': 0, 'parcial': 0, 'sin_prueba': 0}; total = 0
    for a in m['areas']:
        for f in a['flujos']:
            for p in f['pasos']:
                c[p['estado']] += 1; total += 1
    antes = m['resumen']
    m['resumen'] = {'pasos': total, 'cubiertos': c['cubierto'], 'parciales': c['parcial'], 'sin_prueba': c['sin_prueba']}
    largos = {fid: len(next(x for x in pant_area['flujos'] if x['id'] == fid)['pasos']) for fid, _, _, _ in PANT}
    print(f'{agregadas} referencias nuevas; {chat["id"]} con {len(chat["pasos"])} pasos; {prod["id"]} con {len(prod["pasos"])}; '
          f'{", ".join(f"{k} con {v}" for k, v in largos.items())}; resumen {antes} → {m["resumen"]}')
    if escribir:
        json.dump(m, open(MATRIZ, 'w'), ensure_ascii=False, indent=2)
        print('Matriz escrita.')

main()
```

- [ ] **Step 3: Correrlo en seco**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz
python3 cierre-chat.py
```

Esperado (sin escribir nada): `N referencias nuevas; FX-17 con 18 pasos; FX-18 con 5; PANT-CUENTA con 6, PANT-CHECKOUT-PEDIDO con 6, PANT-PANEL con 28; resumen {'pasos': 791, …} → {'pasos': 817, 'cubiertos': 801, 'parciales': 11, 'sin_prueba': 5}` (PANT-PANEL con uno más de los que tenía; hoy, 27 → 28).

Si sale `DECISIÓN sin línea única: tests/… «…» → []`, el título cambió en la parte que escribió esa prueba: se corrige **el texto en `cierre-chat.py`** al título que quedó en el archivo (`grep -n` en `saskesita/tests/…`), nunca la prueba. Si sale `→ [12, 40]` (dos líneas), se alarga el texto hasta que sea único.

- [ ] **Step 4: Escribir y verificar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz
python3 cierre-chat.py --escribir
python3 verificar-referencias.py; echo "salida: $?"
python3 cierre-chat.py
```

Esperado: `Matriz escrita.`; `verificar-referencias.py` con salida `0`; la segunda corrida en seco dice `0 referencias nuevas` y el mismo resumen a cada lado de la flecha (re-ejecutable).

- [ ] **Step 5: Sin commit**

Fuera de git: no hay commit. `saskesita/tests/MATRIZ-DE-PRUEBAS.md` no se toca (P7-5).

### Task 9: Cierre del PR

**Files:**
- Ninguno nuevo. Si la regresión encuentra algo, el arreglo va en la tarea (o la parte) dueña de ese archivo, con su commit y su prefijo.
- Fuera de git, solo si algo de `supabase/` o del runbook cambió: `.superpowers/prod/0053/`, `.superpowers/prod/0054/` y las `HUELLAS` de `aplicar-0053.sh`, `aplicar-0054.sh` y `chat.sh`.

**Interfaces:**
- Consumes: todo lo de P1 a P7.
- Produces: la rama `feat/chat` empujada y su PR en borrador contra `main`, con el cuerpo de abajo. **Nunca se fusiona:** lo fusiona `chat.sh`, después de la 0053 y la 0054 en producción, cuando el usuario lo corre.

- [ ] **Step 1: La pila desde cero (G15, 1 a 3)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status | grep -E "54331|54332"
npx supabase db reset
node scripts/sembrar-qa.mjs
npx playwright test -c playwright.fase7a.config.ts --project setup
psql postgresql://postgres:postgres@127.0.0.1:54332/postgres -XAtc "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$'"
```

Esperado: la pila de fase7a (54331/54332); el reset aplica hasta la `0054`; la siembra y el setup en verde; la última versión, `0054`.

- [ ] **Step 2: La regresión (G15, 4)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx tsc --noEmit
npm run lint
npm run test:ci
npm run test:db
PRUEBA_SIMULACION=1 SEMILLA=1 npx vitest run --project integracion tests/integracion/simulacion-mes.test.ts
```

Esperado: los cinco en 0, sin errores ni avisos nuevos de lint; `simulacion-mes.test.ts` en verde y **sin saltarse**: si Vitest dice «skipped», faltó `PRUEBA_SIMULACION=1` (cada día revisa C1 a C6, P7·T4, con el `mantenimiento_diario` de P2 y las funciones de dinero de P6).

- [ ] **Step 3: Las reversas, las guardas y los runbooks, una por una (G15 y P7)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
for f in $(ls tests/integracion/reversa-*.test.ts tests/integracion/guarda-*.test.ts tests/integracion/runbook-*.test.ts | sort); do
  PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism "$f" || echo "FALLÓ: $f"
done
```

Esperado: ningún `FALLÓ:`. Entre ellas, `reversa-0053`, `reversa-0054`, `guarda-0053`, `guarda-0054`, `runbook-0053` (con el caso de la Etapa B de la Tarea 2) y `runbook-0054`. Como varias quitan y vuelven a poner funciones, después se repite el Step 1 antes de las E2E.

- [ ] **Step 4: Las E2E del chat con la tienda encendida**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset && node scripts/sembrar-qa.mjs && npx playwright test -c playwright.fase7a.config.ts --project setup
PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts \
  --project encendido --workers 1 \
  tests/chat-whatsapp.encendido.spec.ts tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts \
  tests/chat-panel.encendido.spec.ts tests/constancia-chat.encendido.spec.ts
PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts \
  --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts
npx playwright test -c playwright.fase7a.config.ts --project admin tests/hoy-colas.admin.spec.ts
npx playwright test -c playwright.fase7a.config.ts --project publico --project cliente --project admin --project movil --project a11y --project dinero
```

Esperado: todo en verde y **ninguna saltada** en las seis del chat: sin `CRON_SECRET` (desechable, nunca el real) las cinco de P3, P4 y P7 se saltan enteras con «Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.»; `constancia-chat` (P6·T9) se salta sin `PRUEBA_ENCENDIDO=1` o sin la sesión de admin del `setup` de esta misma orden; y `RESEND_API_KEY=` vacía manda los correos al Mailpit local (`playwright.config.ts:14-17`). La última línea es la regresión E2E sin encender (que el chat no rompió nada con la tienda apagada). Con una intermitente conocida (la del PR #127), se repite esa sola; si vuelve a fallar, es un hallazgo y se arregla en su tarea.

- [ ] **Step 5: Si algo cambió, volver a fijar y a ensayar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git status --porcelain
git log --oneline main..feat/chat -- saskesita/supabase/migrations/0053_chat.sql saskesita/supabase/migrations/0054_constancia_chat.sql saskesita/supabase/reversa docs/runbooks/antes-de-encender.md scripts/respaldar-comprobantes.mjs | head -3
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node fijar.mjs revisar
```

Esperado: `git status --porcelain` vacío (todo lo de P1 a P7 ya tiene su commit) y `fijar.mjs revisar` dice «Las copias fijadas y sus huellas están al día con la rama.». Si `revisar` encuentra algo desactualizado (porque un arreglo de los Steps 2 a 4 tocó el SQL, la reversa o el runbook):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node lecturas.mjs generar
node lecturas.mjs revisar
node fijar.mjs fijar
node fijar.mjs revisar
```

y se repiten los tres ensayos (Tarea 5 Step 9, Tarea 6 Step 5 y Tarea 7 Step 6), cada uno desde `npx supabase db reset --version 0052`, y luego el Step 1 de esta tarea.

- [ ] **Step 6: Autorrevisión contra el diseño (secciones 1 a 3, 19, 20 y las decisiones)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git diff --stat main...feat/chat | tail -3
git grep -nE "router\.refresh" -- saskesita/src/app/panel/mensajes saskesita/src/components/chat || echo "sin router.refresh (G23)"
git grep -nE "updateTag|revalidateTag" -- saskesita/src/lib/chat saskesita/src/components/chat || echo "sin caché en el chat (G16)"
git grep -nE "registrar_eleccion_compensacion.*chat|clabe.*chat" -- saskesita/supabase/migrations/0053_chat.sql saskesita/supabase/migrations/0054_constancia_chat.sql || echo "sin CLABE ni elección de compensación por mensaje (19, G28)"
git grep -nE "realtime|channel\(" -- saskesita/src/components/chat saskesita/src/lib/chat || echo "sin Realtime (19)"
```

Esperado: las cuatro frases de «sin …». WhatsApp en «Mi pedido» y «Mi cuenta» no se revisa con `grep`: el código usa `enlaceWhatsApp` y, con la tienda apagada, se queda a propósito (decisión 15); lo prueba la E2E de la Tarea 3. Después, a mano, la tabla «Autorrevisión» del final de este plan y la de cada parte: cada fila con su prueba en verde en los Steps 2 a 4. Lo que quede fuera (sección 19: reseñas, Realtime, plantillas, borrar o editar mensajes, voz/video/PDF, unir invitada y cuenta, asignar, «visto», compensación y CLABE por mensaje, la marca automática «Me escribió a tiempo», y los dos arreglos aparte) no aparece en el diff. Los riesgos de la sección 20 que siguen abiertos van al cuerpo del PR.

- [ ] **Step 7: Push y PR en borrador**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git status --porcelain
git push -u origin feat/chat
cat > /private/tmp/claude-503/s/627131783102/scratchpad/pr-chat.md <<'CUERPO'
## Qué trae

El chat entre clientas y la tienda (migración **0053**) y el mensaje como constancia de cancelaciones y devoluciones (migración **0054**), en un solo PR (diseño `docs/superpowers/specs/2026-12-24-chat-tienda-design.md`, planes `docs/superpowers/plans/2026-12-28-chat-*.md`).

- La clienta con cuenta escribe en «Mensajes»; la invitada, en «Mi pedido» con su enlace. Fotos (JPEG/PNG, sin GPS), solo fotos, límites y cuota.
- El panel: bandeja «Mensajes» (administradora y auxiliar; el almacén no la ve), contestar con firma, resolver, escribir primero desde el pedido, y «Mensajes sin contestar» en «Hoy».
- Correos de 15 minutos y los de después de la compra llevan al chat. WhatsApp sale de «Mi pedido» y «Mi cuenta» y se queda donde debe (pie, ticket, producto, contacto, ayuda, recuperar el enlace).
- Cada mensaje y sus fotos se borran a los 12 meses. El respaldo diario copia también el depósito `mensajes`.
- La simulación del día revisa C1 a C6 de sus conversaciones.

## Punto de partida (diseño 16.1)

Producción está en la 0052, con la tienda apagada y sin clientas. El #126 ya está fusionado y publicado (marca `mejoras-panel-publicada`); esta rama sale de ese merge.

## Cómo llega a producción (diseño 16.2)

1. Los ensayos locales ya corrieron en verde: `probar-aplicar-0053.sh`, `probar-aplicar-0054.sh` y `probar-chat.sh`.
2. **Claude revisa la cabeza de este PR** justo antes de que se corra la cadena (D39): `node .superpowers/scripts/cadena/fijar.mjs revisar` y, si sale bien, la línea `<número de este PR>|feat/chat|<sha de la cabeza>` en `.superpowers/estado/cadena-revisada.txt`.
3. El usuario corre `bash .superpowers/scripts/chat.sh`: respaldo de la cadena (5 depósitos), 0053, 0054, FUSIONAR, Vercel y `/api/health`. **Este PR no se fusiona a mano:** lo fusiona `chat.sh` después del SQL.
4. Tras el merge: `python3 .superpowers/scripts/fijar-respaldo.py fijar` y `bash .superpowers/scripts/pruebas/probar-restaurar-respaldo.sh`, para que la copia fijada del respaldo quede igual a la de `main`.
5. Las clientas no ven el chat hasta la Etapa B (`docs/runbooks/antes-de-encender.md`, puntos 11 a 13: avisos, textos del abogado, los dos arreglos aparte y el humo con un iPhone real).

## Lo que queda abierto (diseño 20)

- La promesa del tercer rechazo depende de la marca manual «Me escribió a tiempo».
- Una CLABE mandada por mensaje se queda 12 meses en el chat.
- El 1 GB del plan gratis: la cuota diaria frena, pero no evita, un abuso sostenido de fotos.
- Cómo abre un iPhone real una foto HEIC: se prueba en el humo de la Etapa B.
- Fuera de este PR y antes de encender: la cuota de MB de los comprobantes y borrar desde el panel la cuenta que una clienta pide cancelar (sección 19).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
CUERPO
gh pr create --draft --base main --head feat/chat \
  --title "feat(chat): mensajes entre clientas y la tienda (0053 y 0054)" \
  --body-file /private/tmp/claude-503/s/627131783102/scratchpad/pr-chat.md
gh pr view feat/chat --json number,isDraft,baseRefName,headRefName,url
```

Esperado: `git status --porcelain` vacío; el push sube `feat/chat`; `gh pr create` imprime la URL; `gh pr view` dice `isDraft: true`, base `main`, cabeza `feat/chat`. **No se fusiona** ni se escribe nada en `.superpowers/estado/cadena-revisada.txt` (eso es al correr la cadena, D39). `saskesita/tests/MATRIZ-DE-PRUEBAS.md` no se toca (P7-5).

- [ ] **Step 8: Sin commit**

Esta tarea no tiene commit propio (G15: solo si algo cambió, y ese arreglo va en la tarea dueña).

## Textos nuevos para el abogado

Ninguno. Esta parte no suma textos que vea la clienta:

- La Tarea 1 cambia textos internos (el script, el workflow y `docs/runbooks/respaldo.md`).
- La Tarea 2 suma pasos internos a la Etapa B del runbook. Solo los nombra: el Aviso de privacidad, el aviso simplificado y los textos de 13.3, que ya juntaron P2·T7 y P6·T5.
- La Tarea 3 solo prueba textos que ya escribieron P3 a P5.
- Las Tareas 4 a 8 no tocan nada que vea la clienta.

## Autorrevisión

| Lo que pide el diseño | Dónde |
|---|---|
| 1 · Objetivo: chat propio, WhatsApp sale de «Mi pedido» y «Mi cuenta» | Tarea 3 (los cuatro casos); Tarea 8 (FX-17/18) |
| 2 · Decisión 13 (pruebas: E2E por rol, matriz R15, simulación con mensajes) | Tarea 3, Tarea 4 y Tarea 8 |
| 2 · Decisión 6 (WhatsApp se queda en producto, contacto y ayuda) | Tarea 3, caso «producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp» |
| 2b · Decisión 15, excepciones (pie y ticket con WhatsApp en «Mi pedido») | Tarea 3, caso 1 (`pieConWhatsApp`, `ticketConWhatsApp`) |
| 2b · Decisión 15 (CancelarCompra sin WhatsApp) | Tarea 3, caso 1 («escríbenos un mensaje» de Cancelar llena la caja) |
| 2b · Decisión 18 y 13.3 (correos de después de la compra) | Tarea 3, caso 2 (tercer rechazo); Tarea 8, paso 12 de FX-17 |
| 3 · Enfoque (chat propio, sin Realtime) | Tarea 9, Step 6 |
| 13.1 y 13.2 · Lista de WhatsApp | Tarea 3 (`sinWhatsAppEnMain` en «Mi pedido» y «Mi cuenta»; lo que se queda) |
| 14 · Respaldo con el depósito `mensajes` | Tarea 1 (workflow, script, runbook y arnés); Tarea 7 (`RESPALDO_BUCKETS` de `chat.sh`, casos 3 y 5 de `probar-chat.sh`) |
| 15.2-5 · WhatsApp de punta a punta | Tarea 3 |
| 15.3 · Matriz R15 | Tarea 8 |
| 15.3 · Invariantes C1 a C6 en la simulación del día (D38) | Tarea 4 |
| 15.3 · Simulación de 10,000 operaciones con el chat (fuera de este PR, contrato 5.12) | Interfaces, 5.12; en este PR, C1 a C6 cada día por la Tarea 4 |
| 16.1 · Punto de partida | Tarea 5 (precondiciones), Tarea 9 (cuerpo del PR) |
| 16.2 · Orden (ensayos, revisar la cabeza, `chat.sh`, Etapa B) | Tareas 5 a 7 (ensayos); Tarea 9, Step 7 (D39 en el cuerpo del PR) |
| 16.3 · Primero el SQL | `chat.sh`: el ALTO del PR fusionado sin la 0054 (Tarea 7, caso 6) |
| 16.4 · Dos días distintos | Tarea 7, caso 5 de `probar-chat.sh` |
| 16.8 · Scripts (`aplicar-0053.sh`, `aplicar-0054.sh`, `chat.sh`, lecturas, fijar) | Tareas 5, 6 y 7 |
| 16.9 · Ensayos (1 a 8, 1 a 7 y 1 a 8) | Tarea 5 Step 8, Tarea 6 Step 4, Tarea 7 Step 5 |
| 16.12 · Sin secretos nuevos y lo que suma la Etapa B | Tarea 2 (puntos 11 y 13) |
| 19 · Fuera del alcance | Tarea 9, Step 6; los dos arreglos aparte en la Etapa B (Tarea 2) y en el cuerpo del PR |
| 20 · Riesgos que siguen (HEIC en iPhone real, tercer rechazo, CLABE, espacio) | Tarea 2 (humo con iPhone real); Tarea 9, cuerpo del PR |
| Contrato 5.13 y 5.14 (lecturas y freno) | Tarea 5 Steps 3 y 5; Tarea 6 Step 3 |
| G21 · Matriz solo con `cierre-chat.py` | Tarea 8 |
| P7-5 · No tocar `tests/MATRIZ-DE-PRUEBAS.md` | Tareas 8 y 9 |

**Barrido.** Sin marcadores: no quedan «TBD», «TODO», «implement later» ni «similar a la Tarea N»; el código de cada paso está completo. Nombres revisados entre tareas: `invariantesDelDia` y `violacionesChat` (Tarea 4), `exige_marca`, `RESPALDO_BUCKETS`, `PUBLICADA_CADENA="chat-publicada"` (Tareas 5 a 7), `cierre-chat.py` con `resolver`/`refs`/`sumar` (Tarea 8). Las huellas en ceros de `aplicar-0053.sh`, `aplicar-0054.sh` y `chat.sh` no son marcadores: las llena `fijar.mjs fijar` en el paso siguiente y el plan dice cómo se comprueba (`grep -c '|0000000000000000'` en 0).

## Notas para quien ejecuta

1. **El freno de `mejoras-panel.sh` va en la Tarea 5**, como dice el contrato (5.14, corregido el 2026-12-29): lo necesita el caso 5 de `probar-aplicar-0053.sh` (diseño 16.9). Es el mismo texto del contrato.
2. **La Etapa B se renumera:** 11 (el chat antes de encender), 12 (encender), 13 (humo con la tienda encendida), 14 (el repositorio privado). Ninguna prueba depende de los números viejos.
3. **El WhatsApp de la E2E** se fija en `+52 744 000 1234` y se regresa al terminar (Tarea 3, `beforeAll`/`afterAll`). El estado `existencia_enviada` se fija por SQL.
4. **La Tarea 4 deja filas** (`invariantesDelDia` usa su propia conexión, así que no cabe en una transacción que se deshace) y las limpia con `limpiarTodo` en `finally`. Cambia `import type { Client }` por un import de valor.
5. **El candado `exige_marca mejoras-panel-publicada` de `chat.sh`** va antes de `plan`: también aplica a `plan` y a `reversa` (caso 8 de `probar-chat.sh`).
6. **Los ensayos dejan la pila en otro estado** (P7-2): la base en 0052 al empezar, y al terminar en 0052, 0053 o 0054. Siempre se vuelve con el Step 1 de la Tarea 9. Mientras corren, nadie más usa 54331/54332.
7. **En la reversa de la 0054 con una devolución «chat»** (Tarea 6, casos 6 y 7): la devolución no se puede borrar (`trg_impedir_borrado_devoluciones`). Para volver hacia adelante, el ensayo la pasa a `correo` con `mensaje_id` nulo y corre `reversa-0054.sql` directo.
8. **En la reversa de la 0053 con datos** (Tarea 5, casos 7 y 8; Tarea 7, caso 7): para volver hacia adelante, o para que la huella regrese a la de antes, primero se borran a mano la foto y la conversación de ensayo.
9. **La matriz usa los títulos de integración** para «constancia por mensaje» (`tests/integracion/constancia-chat.test.ts`). Si P6 escribió también una E2E de constancia, se puede sumar a ese paso de FX-17 con su título exacto.
10. **Nunca se corre `chat.sh`, `aplicar-0053.sh` ni `aplicar-0054.sh` sin `DESTINO=local`** desde este plan: los ensayos lo ponen solos. Producción la corre el usuario, después de que Claude revise la cabeza (D39).
