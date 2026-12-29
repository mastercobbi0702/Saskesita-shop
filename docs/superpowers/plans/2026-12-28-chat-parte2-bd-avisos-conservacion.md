# Parte 2 · Avisos, borrado, «Hoy», reversa, guarda y runbook de la 0053 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Terminar la migración `0053_chat.sql` con sus secciones §6 a §9 (`fotos_mensajes_por_borrar`, `_premisa_aviso` y `_render_aviso`, `mantenimiento_diario` y `tareas_hoy`), sumar la sección `mensajes` a los permisos del panel y la cola «Mensajes sin contestar» a «Hoy», escribir las invariantes C1 a C6 del chat, y dejar lista la reversa `reversa-0053.sql` con `sin0053`, la prueba de la guarda y el runbook §0053 con su huella de 27 renglones. Nada se enciende: `version_esquema()` sigue en 36 y la tienda sigue apagada.

**Architecture:** La Parte 1 dejó el archivo de la 0053 con la cabecera, la guarda, §1 a §5 y el cierre. Cada tarea de esta parte inserta su sección inmediatamente antes de la línea `-- ── Cierre` (D11). Las cuatro funciones que la 0053 redefine se copian completas de su última versión (G1): `_premisa_aviso` y `_render_aviso` de `0039_avisame.sql:227-288`, `mantenimiento_diario` de `0046_checkout_precios_saldo.sql:1026-1090` y `tareas_hoy` de `0051_buscador_panel.sql:356-666`, con cada cambio marcado `-- 0053:`. La reversa devuelve esas cuatro con el texto literal de esos rangos (lo saca `sed -n`, no se transcribe), quita las funciones nuevas y quita las tablas, las políticas y el depósito solo si están vacíos. El borrado de los 12 meses es SQL (`mantenimiento_diario`, primero el bloque del chat, por los candados); los archivos los borra el cron de Vercel (Parte 5) con la lista que da `fotos_mensajes_por_borrar`.

**Tech Stack:** Postgres 15 (plpgsql y sql) en la pila local de Supabase, Supabase Storage, TypeScript, Vitest (proyectos `unit`, `integracion` y `rls`), `pg`, `@supabase/supabase-js`, Markdown (runbook).

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`: 5.1 (el permiso), 7.2 (`fotos_mensajes_por_borrar`), 7.3, 9 (premisa, render y destinatarios), 11 (lo de la base, la cola y la tarjeta), 12 (el paso 1 y la función), 15.1 (`chat-avisos`, `chat-conservacion`, `mantenimiento-purgas`, `hoy-tareas` y `tareas-hoy*` en lo que toca a esta parte), 15.3 (invariantes C1 a C6), 16.3, 16.5 (§6 a §9), 16.6, 16.10 (lo de la 0053), 16.11 (§0053) y 18 (la lista del abogado, en §0053).

**Contrato:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/plans/2026-12-28-chat-00-contrato.md` (Parte 2; secciones 3, 4, 5.1, 5.2, 5.4, 5.5, 5.10, 5.12 y 5.13; decisiones D3, D4, D8 a D12, D24, D25, D27, D28 y D38).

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

**Propias de esta parte:**

- **P2-1 · La tienda se enciende solo dentro de la transacción.** Las pruebas que necesitan avisos encolados (`_encolar_aviso` descarta con `'inactivo'` si la tienda está apagada, `0036_pedido_confiable.sql:1131-1140`) o que llaman `autorizar_foto_panel` corren dentro de `enTransaccion` y encienden con `fijarActivo(c, true)` (`tests/helpers/avisos-sql.ts:22-24`) en esa misma conexión. Nunca por la API.
- **P2-2 · Lo que quita o redefine funciones corre solo.** `reversa-0053.test.ts`, la re-ejecución completa de `guarda-0053.test.ts` y los bloques «tras la reversa» de `runbook-0053.test.ts` van con `PRUEBA_ENCENDIDO=1 … --no-file-parallelism`, cada archivo solo (G10).
- **P2-3 · Copias literales con `sed -n`.** Lo que la reversa devuelve tal cual (las cuatro funciones de antes) y la base de §9 (`tareas_hoy`) salen del archivo de origen por rango de líneas, comprobado antes con `grep -n` y después con el md5 del cuerpo. Si un rango no empieza o no termina donde dice este plan, **detente** (regla 3 de «Si algo se rompe», contrato sección 3).
- **P2-4 · El mantenimiento en las pruebas.** Siempre en `enTransaccion`, con `set transaction isolation level repeatable read` como primera sentencia y una primera corrida que limpia lo viejo de la base compartida (como `mantenimiento-purgas.test.ts:43-45`). Nunca con `session_replication_role = replica` puesto al llamarlo: apaga las cascadas.
- **P2-5 · Fechas desde la base.** Las fechas de 12 meses y de días se calculan en SQL (`now() - interval '…'`), no con `Date` de JavaScript: `now()` es fijo dentro de la transacción y la aritmética de meses de Postgres no es la de JavaScript.
- **P2-6 · La firma de la bandeja.** La firma es `(text,text,integer)` (contrato 5.2, fila 14, corregida el 2026-12-29): sus argumentos (5.2, «Nombres de los argumentos», y diseño 7.2) son `p_filtro text, p_q text, p_pagina integer`, y así la crea P1·T4 (`2026-12-28-chat-parte1-bd-chat.md:5333-5334`). En esta parte, todo lo que la nombra (la revisión del Step 1 de la Task 1, la reversa, `reversa-0053.test.ts` y el runbook) usa `(text,text,integer)`. Si al empezar `to_regprocedure('public.bandeja_mensajes_panel(text,text,integer)')` sale nulo, **detente**: P1 la dejó con otra firma.

## Mapa de archivos

Rutas desde `saskesita/`, salvo el runbook.

| Archivo | Tarea | Qué |
|---|---|---|
| `supabase/migrations/0053_chat.sql` | 1 | Modificar: §6 `fotos_mensajes_por_borrar`, antes de `-- ── Cierre` |
| `src/types/supabase.ts` | 1 | Modificar: `fotos_mensajes_por_borrar` antes de `      iniciar_plazo_liquidacion:` |
| `tests/integracion/chat-conservacion.test.ts` | 1, 3 | Crear (T1: 24 h y tope); T3 suma los casos 1 a 11 y las invariantes |
| `tests/rls/chat.test.ts` | 1 | Modificar (al final): quién ejecuta `fotos_mensajes_por_borrar` |
| `supabase/migrations/0053_chat.sql` | 2 | Modificar: §7 `_premisa_aviso` y `_render_aviso`, antes de `-- ── Cierre` |
| `tests/integracion/chat-avisos.test.ts` | 2 | Crear: un aviso por ronda, premisa, render, destinatarios, `tienda_primero` y `con_cuenta` |
| `supabase/migrations/0053_chat.sql` | 3 | Modificar: §8 `mantenimiento_diario`, antes de `-- ── Cierre` |
| `supabase/snippets/invariantes_chat.sql` | 3 | Crear: C1 a C6 |
| `tests/helpers/invariantes.ts` | 3 | Modificar (al final): `SQL_INVARIANTES_CHAT` y `violacionesChat` |
| `tests/integracion/mantenimiento-purgas.test.ts` | 3 | Modificar: siembra del chat y las seis llaves en los dos `toEqual` |
| `supabase/migrations/0053_chat.sql` | 4 | Modificar: §9 `tareas_hoy`, antes de `-- ── Cierre` |
| `src/lib/auth/permisos.ts` | 4 | Modificar: la sección `mensajes` |
| `src/lib/hoy/tareas.ts` | 4 | Modificar: `ClaveCola`, `DefCola.caso`, `COLAS` y `TARJETAS` |
| `tests/unit/hoy-tareas.test.ts` | 4 | Modificar: la lista de la auxiliar y una prueba nueva |
| `tests/integracion/tareas-hoy.test.ts` | 4 | Modificar (al final): la cola nueva con su semáforo |
| `tests/integracion/tareas-hoy-colas.test.ts` | 4 | Modificar (al final): lo que cuenta y lo que casi cuenta |
| `tests/integracion/tareas-hoy-rendimiento.test.ts` | 4 | Modificar: 200 conversaciones sembradas |
| `tests/integracion/runbook-0051.test.ts` | 4 | Modificar: `redefinidasDespues` (D9) |
| `supabase/reversa/reversa-0053.sql` | 5 | Crear |
| `tests/integracion/reversa-0053.test.ts` | 5 | Crear |
| `tests/helpers/reversas.ts` | 5 | Modificar: `antesDe0053`, `sin0053` y la primera línea de `sin0051` |
| `tests/integracion/guarda-0053.test.ts` | 6 | Crear |
| `docs/runbooks/antes-de-encender.md` | 7 | Modificar: §0053 antes de `## Etapa B · lo que falta para encender`; la frase de §0051 |
| `tests/integracion/runbook-0053.test.ts` | 7 | Crear |

## Interfaces que comparte todo el plan

Copia exacta del contrato. Lo de otras partes que esta usa (los ayudantes de `tests/helpers/chat.ts` de P1) va también aquí.

#### 5.1 · Marcas de sección de la 0053

**Marcas de sección**, cada una en su línea, literal y sin relleno al final:

| Línea | La escribe |
|---|---|
| `-- ── §1 · Tablas, índices, disparador y RLS` | P1·T1 |
| `-- ── §2 · Depósito mensajes y su política` | P1·T1 |
| `-- ── §3 · Internas del chat` | P1·T2 |
| `-- ── §4 · Funciones de la clienta` | P1·T3 |
| `-- ── §5 · Funciones del personal` | P1·T4 |
| `-- ── §6 · fotos_mensajes_por_borrar` | P2·T1 |
| `-- ── §7 · _premisa_aviso y _render_aviso` | P2·T2 |
| `-- ── §8 · mantenimiento_diario` | P2·T3 |
| `-- ── §9 · tareas_hoy` | P2·T4 |
| `-- ── Cierre` | P1·T1; debajo van `notify pgrst, 'reload schema';`, una línea en blanco y `commit;` |

#### 5.2 · Las funciones de la 0053

Todas llevan `set search_path = ''`. «definer» quiere decir `security definer`. Permisos (G5): primero `revoke all on function <firma> from public, anon, authenticated, service_role;` y después el `grant execute` de la columna. «Nadie» quiere decir sin `grant`.

| # | Firma (como la lee `to_regprocedure`) | Regresa | Atributos | `grant execute` a | Tarea |
|---|---|---|---|---|---|
| 1 | `public._mensajes_inmutables()` | `trigger` | invoker, volatile, plpgsql | nadie | P1·T1 |
| 2 | `public._chat_texto(text)` | `text` | invoker, immutable, `parallel safe`, sql; cuerpo literal del diseño 7.1 | nadie | P1·T2 |
| 3 | `public._chat_crear_conversacion(uuid,uuid)` | `uuid` | definer, volatile, plpgsql | nadie | P1·T2 |
| 4 | `public._chat_conversacion_clienta(text,text,uuid,boolean)` | `jsonb` | definer, volatile, plpgsql | nadie | P1·T2 |
| 5 | `public._chat_fotos_vivas(uuid)` | `integer` | definer, stable, sql; cuerpo literal del diseño 7.1 | nadie | P1·T2 |
| 6 | `public._chat_sin_leer_desde(uuid,text,bigint)` | `timestamptz` | definer, stable, sql; cuerpo literal del diseño 7.1 | nadie | P1·T2 |
| 7 | `public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)` | `jsonb` | definer, volatile, plpgsql | nadie | P1·T2 |
| 8 | `public.mensajes_clienta(text,text,uuid,bigint,bigint)` | `jsonb` | definer, stable, plpgsql | `service_role` | P1·T3 |
| 9 | `public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 10 | `public.autorizar_foto_clienta(text,text,uuid,text,integer)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 11 | `public.registrar_foto_clienta(text,text,uuid,text,text)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 12 | `public.marcar_leida_clienta(text,text,uuid,bigint)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 13 | `public.foto_clienta(text,text,uuid,uuid)` | `jsonb` | definer, stable, plpgsql | `service_role` | P1·T3 |
| 14 | `public.bandeja_mensajes_panel(text,text,integer)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 15 | `public.conversacion_panel(uuid,bigint,bigint)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 16 | `public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)` | `bigint` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 17 | `public.abrir_conversacion_panel(uuid,uuid)` | `uuid` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 18 | `public.marcar_leida_panel(uuid,bigint)` | `void` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 19 | `public.resolver_conversacion_panel(uuid)` | `void` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 20 | `public.autorizar_foto_panel(uuid,text,integer)` | `text` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 21 | `public.registrar_foto_panel(uuid,text,text)` | `uuid` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 22 | `public.mensajes_de_pedido_panel(uuid,integer)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 23 | `public.fotos_mensajes_por_borrar(integer)` | `jsonb` | definer, stable, plpgsql | `service_role` | P2·T1 |
| 24 | `public._premisa_aviso(public.avisos)` | `boolean` | redefinida (5.4) | nadie | P2·T2 |
| 25 | `public._render_aviso(public.avisos)` | `jsonb` | redefinida (5.4) | nadie | P2·T2 |
| 26 | `public.mantenimiento_diario()` | `jsonb` | redefinida (5.4) | nadie | P2·T3 |
| 27 | `public.tareas_hoy()` | `jsonb` | redefinida (5.4) | `authenticated` y `service_role` | P2·T4 |

**Nombres de los argumentos y valores por omisión**, los del diseño 7.1 y 7.2:
- 2 `p_texto`; 3 `p_cliente_id, p_pedido_id`; 4 `p_numero, p_token, p_auth_uid, p_crear`; 5 `p_conversacion_id`; 6 `p_conversacion_id, p_autor, p_leido_hasta`; 7 `p_conversacion_id, p_autor, p_personal_id, p_acceso_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`.
- 8 `p_numero, p_token, p_auth_uid, p_desde_id bigint default null, p_antes_id bigint default null`; 9 `p_numero, p_token, p_auth_uid, p_pedido_numero, p_texto, p_fotos, p_visto_hasta`; 10 `p_numero, p_token, p_auth_uid, p_mime, p_tamano`; 11 `p_numero, p_token, p_auth_uid, p_ruta, p_sha256`; 12 `p_numero, p_token, p_auth_uid, p_hasta_id`; 13 `p_numero, p_token, p_auth_uid, p_foto_id`.
- 14 `p_filtro text default 'todas', p_q text default null, p_pagina integer default 1` (por eso la firma de la fila 14 es `(text,text,integer)`, corregida el 2026-12-29); 15 `p_id, p_desde_id bigint default null, p_antes_id bigint default null`; 16 `p_conversacion_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`; 17 `p_cliente_id, p_pedido_id`; 18 `p_conversacion_id, p_hasta_id`; 19 `p_conversacion_id`; 20 `p_conversacion_id, p_mime, p_tamano`; 21 `p_conversacion_id, p_ruta, p_sha256`; 22 `p_pedido_id, p_limite integer default 5`; 23 `p_tope integer default 1000`.

Cada función nueva lleva `comment on function … is '0053: …';` con una frase de qué hace.

#### 5.3 · La función 23

**23 · `fotos_mensajes_por_borrar`** → `{"rutas": [text], "alerta": text|null}`. Gemela de `subidas_huerfanas` (`0036:4448-4476`):
- `perform public._solo_servidor();`
- Rutas: los objetos de `storage.objects` con `bucket_id = 'mensajes'` y `created_at < now() - interval '24 hours'`, sin fila en `mensajes_fotos` con `ruta = o.name`, ordenados por `name`.
- Si son más que `coalesce(p_tope, 1000)`: `{"rutas": [], "alerta": format('Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.', <cuántas>, <tope>)}`. Si no, `{"rutas": [...], "alerta": null}`.
#### 5.4 · Las cuatro que la 0053 redefine

Comprobado el 2026-12-28 en la base local (en la 0052). Las cuatro son de `postgres`, sin sobrecargas, con `search_path=""`, plpgsql y `strict=false`.

| Función | Última versión | md5 crudo (`md5(prosrc)`) | md5 sin espacios (`md5(regexp_replace(prosrc, '[ \t\n\r]+', '', 'g'))`) | Atributos de hoy | Permisos de hoy |
|---|---|---|---|---|---|
| `mantenimiento_diario()` | `0046_checkout_precios_saldo.sql:1026-1090` | `8ba4aedf95b9f474779bd391948f4d3c` | `e2e83a3b5ef061e34780c5274ede49d3` | definer volatile, `devuelve=jsonb`, sin argumentos | nadie |
| `tareas_hoy()` | `0051_buscador_panel.sql:356-666` | `cbc2fd2f26a5c01cc76e0f0d350ef5ae` | `6102b5d2ad183b1e9c734ddd07b33df4` | definer stable, `devuelve=jsonb`, sin argumentos | `authenticated` y `service_role` |
| `_premisa_aviso(avisos)` | `0039_avisame.sql:227-243` | `ea733be4cbc4f80b3bd3be7b4f940edb` | `71de5b6d6e43ef6949cae24dd72c83eb` | definer stable, `devuelve=boolean`, `argumentos=p_aviso avisos` | nadie |
| `_render_aviso(avisos)` | `0039_avisame.sql:245-288` | `5c549105940d30c1104bbb980ab24d0a` | `9287fed1c912a7884601615492487cd3` | definer stable, `devuelve=jsonb`, `argumentos=p_aviso avisos` | nadie |

- La 0053 las redefine con los mismos atributos y los mismos permisos (G1 y G5).
- El md5 crudo es el que sale hoy de la base. El sin espacios es el `.esperado` de la previa c de §0053 (P2·T7).
- `reversa-0053.sql` las devuelve con el cuerpo literal de esas últimas versiones y comprueba su md5 crudo.

**`tareas_hoy` (P2·T4).** Dos cambios sobre la de la 0051 (D8):
1. **`permisos`.** `mensajes_sin_contestar` va en el orden 2, con `'{administradora,auxiliar}'`, y las de hoy del 2 al 23 pasan al 3 a 24, sin cambiar su clave ni sus roles. Queda: `(1, 'comprobantes', …)`, `(2, 'mensajes_sin_contestar', '{administradora,auxiliar}')`, `(3, 'pagos_tardios', …)` … `(24, 'stock_bajo', '{administradora,almacen}')`.
2. **`filas`** suma, después de la rama de `comprobantes`, la de diseño 11, literal.

**`mantenimiento_diario` (P2·T3).** El bloque del chat de diseño 12, literal, **al principio** del cuerpo. Su `jsonb` suma, al final y en este orden: `chat_mensajes`, `chat_fotos`, `chat_fotos_pendientes`, `chat_conversaciones`, `chat_vacias` y `chat_recalculadas`, todas `integer`.

#### 5.5 · Avisos: tipos, premisa y render (P2·T2)

**Los dos tipos nuevos** (5.11 les pone plantilla):

| Tipo | `para` | `pedido_id` del aviso | `datos` al encolar | `clave_idem` | Caduca | `enviar_desde` |
|---|---|---|---|---|---|---|
| `tienda_mensaje_nuevo` | `tienda` | el de la invitada; de cuenta, el marcado en el mensaje o nulo | `{conversacion_id, mensaje_id}` | `chat:tienda:<mensaje_id>` | `now() + 7 días` | `now() + 15 minutos` |
| `te_contestamos` | `clienta` | el de la invitada; de cuenta, nulo | `{conversacion_id, mensaje_id}` | `chat:clienta:<mensaje_id>` | `now() + 7 días` | `now() + 15 minutos` |

**`_premisa_aviso`**: suma al principio la rama del diseño 9, literal. Lo demás queda igual.

**`_render_aviso`**:
- Antes del `if p_aviso.tipo <> 'avisame_disponible' then` de hoy suma la rama del chat. Esa línea pasa a regresar `public._render_aviso_pedido(p_aviso) || jsonb_build_object('con_cuenta', exists (select 1 from public.pedidos pe where pe.id = p_aviso.pedido_id and pe.cliente_id is not null))`, literal del diseño 9.
- La rama del chat (`p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos')`): sin la conversación de `datos->>'conversacion_id'`, regresa `null`. Si existe, regresa, con estas llaves y nada más:

| Llave | Valor |
|---|---|
| `v` | `1` |
| `tipo` | `p_aviso.tipo` |
| `para` | `to_jsonb(<text[]>)`. Para la tienda, la regla de `_render_aviso_pedido` (`0049_preventas_avisame.sql:1739-1747`): `avisos.correos_tienda` y, si está vacío, las administradoras activas con correo, por `email`. Para la clienta: de cuenta, `clientes.email`; de invitada, `pedidos.email` (con `array_remove(…, null)`). |
| `tienda` | `{nombre: coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'), horario: public._config('horario_atencion')->>'texto', whatsapp: null, correo: coalesce(v_proveedor->>'correo', v_contacto->>'email')}`, como la rama de «Avísame» |
| `proveedor` | `v_proveedor` |
| `datos` | `p_aviso.datos \|\| jsonb_build_object('nombre', <nombre>, 'pedido_numero', <número del pedido del aviso o nulo>, 'ruta', <ruta>, 'tienda_primero', <booleano>)` |
| `pedido` | `{id, numero}` del pedido del aviso; nulo si no tiene |
| `con_cuenta` | `cliente_id` de la conversación no nulo |
| `terminos_vigentes`, `pago`, `datos_bancarios`, `preventa`, `devolucion`, `saldo`, `tiempos_entrega` | `null` |
| `renglones`, `compensaciones` | `[]` |

- `nombre`: de cuenta, `nullif(btrim(clientes.nombre), '')`; de invitada, `nullif(btrim(pedidos.direccion_envio->>'nombre_destinatario'), '')`.
- `ruta`: para la tienda, `'/panel/mensajes/' || <conversacion_id>`; para la clienta de cuenta, `'/cuenta/mensajes'`; para la invitada, nulo (su botón sale del enlace, 5.11).
- `tienda_primero`: en `te_contestamos`, verdadero si no hay ningún mensaje de la clienta en esa conversación con `id <` el `mensaje_id` del aviso; en `tienda_mensaje_nuevo`, falso.
- Nunca lleva el texto ni las fotos.

#### 5.10 · Permisos y «Hoy» (lo de P2·T4)

**`src/lib/auth/permisos.ts`** (P2·T4):
- la unión `Seccion` suma el renglón `  | "mensajes"` inmediatamente antes de `  | "seguridad";`;
- `PERMISOS_POR_SECCION` suma `  mensajes: ["administradora", "auxiliar"],` inmediatamente antes de `  seguridad: ["administradora"],`.


**`src/lib/hoy/tareas.ts`.** P2·T4 (D8):
- `ClaveCola`: el renglón `  | "mensajes_sin_contestar"` inmediatamente después de `  | "comprobantes"`;
- `  caso: "pedido" | "producto";` pasa a `  caso: "pedido" | "producto" | "conversacion";`;
- `COLAS`: inmediatamente después de la entrada `comprobantes` (la que termina en `caso: "pedido",` y `},`), la entrada
  ```ts
  mensajes_sin_contestar: {
    seccion: "mensajes",
    parte: (n) => `${n} sin contestar`,
    href: "/panel/mensajes?filtro=sin_contestar",
    caso: "conversacion",
  },
  ```
- `TARJETAS`: inmediatamente después de `  { clave: "comprobantes", titulo: "Comprobantes por revisar", accion: "Revisar", colas: ["comprobantes"] },` va `  { clave: "mensajes", titulo: "Mensajes sin contestar", accion: "Ver", colas: ["mensajes_sin_contestar"] },`;
- `textoCaso` todavía no cambia: entre P2·T4 y P4·T8 el caso de la tarjeta nueva enlaza mal (a productos, solo para la administradora). Ninguna prueba de esas tareas abre ese enlace, y P4·T8 lo arregla antes del cierre de la parte 4.


#### 5.12 · Ayudantes de prueba (los de P1 que esta parte usa, y los suyos)

**`tests/helpers/chat.ts`** (D23). Todo lo que siembra lo hace como `postgres` (con `c` si llega, como `consultaPg`); las fotos de verdad las sube con el service role y anota su ruta para `borrarFotosChatDePrueba`.
```ts
// P1·T1
export type MimeFoto = "image/jpeg" | "image/png" | "image/webp";
/** Bytes que pasan firmaCoincide para ese tipo, más 16 al azar: cada llamada da otro sha256. */
export function bytesFoto(mime?: MimeFoto): Buffer;
/** Sube `bytes` a `ruta` del depósito `mensajes` con el service role y la anota para borrarla. */
export async function subirAlDeposito(ruta: string, bytes: Buffer, mime: string): Promise<void>;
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
/** Solo la fila, sin archivo en el depósito. `confirmada` pone un sha256 y un tamaño reales. */
export async function sembrarFoto(
  o: {
    conversacionId: string;
    mensajeId?: number | null;
    subidaPor?: "clienta" | "tienda";
    confirmada?: boolean;
    subidaEn?: Date;
    mime?: MimeFoto;
  },
  c?: Client,
): Promise<{ id: string; ruta: string }>;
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
export async function conversacion(id: string, c?: Client): Promise<Database["public"]["Tables"]["conversaciones"]["Row"] | null>;
export async function mensajesDe(conversacionId: string, c?: Client): Promise<Database["public"]["Tables"]["mensajes"]["Row"][]>;
/** Borra con la API de Storage, en tandas de 100, lo subido por estos ayudantes y `otras`. */
export async function borrarFotosChatDePrueba(otras?: string[]): Promise<void>;
// P1·T2
export async function avisosChat(
  conversacionId: string,
  c?: Client,
): Promise<Database["public"]["Tables"]["avisos"]["Row"][]>;
/** Enciende la tienda dentro de la transacción `c`: se deshace con ella (G6). */
export async function encenderEn(c: Client): Promise<void>;
/** Quién llama en `rpcEn`: postgres, el service role (la tienda web) o una usuaria con sesión. */
export type QuienLlama = "postgres" | "servidor" | { userId: string };
/**
 * Llama `public.<fn>(arg => valor, …)` dentro de la transacción `c`, como `quien`, en un savepoint:
 * un error no tumba la transacción. Regresa el resultado o el mensaje del error.
 */
export async function rpcEn<T = unknown>(
  c: Client,
  quien: QuienLlama,
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: string | null }>;
// P1·T3
export function accesoChat(o: { numero: string | null; token?: string | null; authUid?: string | null }): {
  p_numero: string | null;
  p_token: string | null;
  p_auth_uid: string | null;
};
/**
 * autorizar_foto_clienta → sube con el service role → registrar_foto_clienta. Con `c`, las dos
 * funciones corren en esa transacción (la tienda encendida con `encenderEn`); sin `c`, por la API
 * del service role.
 */
export async function subirFotoClienta(
  o: {
    numero: string | null;
    token?: string | null;
    authUid?: string | null;
    mime?: MimeFoto;
    bytes?: Buffer;
  },
  c?: Client,
): Promise<{ fotoId: string; ruta: string; sha256: string }>;
// P1·T4
/**
 * autorizar_foto_panel y registrar_foto_panel con la sesión de `personal`; sube con el service
 * role. Con `c`, las dos corren en esa transacción como `personal` (la tienda encendida con
 * `encenderEn`); sin `c`, por la API con `personal.sb`.
 */
export async function subirFotoPanel(
  o: {
    personal: UsuarioPrueba;
    conversacionId: string;
    mime?: MimeFoto;
    bytes?: Buffer;
  },
  c?: Client,
): Promise<{ fotoId: string; ruta: string; sha256: string }>;
```
`avisosChat` regresa los avisos con `datos->>'conversacion_id'` igual a esa conversación, por `id`.
- `subirFotoClienta` y `subirFotoPanel` llevan el segundo argumento opcional `c?: Client`: sin `c` se comportan igual que antes; con `c` corren en la transacción de la prueba, con la tienda encendida dentro de ella (G6). En los dos casos el archivo queda fuera de la transacción y se anota para `borrarFotosChatDePrueba`.
- `encenderEn`, `QuienLlama` y `rpcEn` (P1·T2) son para las pruebas que encienden la tienda dentro de su transacción. Los `bigint` que regresa una función por `rpcEn` llegan como texto (pg); los de un `jsonb`, como número.


**`tests/helpers/invariantes.ts`** (P2·T3):
```ts
export const SQL_INVARIANTES_CHAT = readFileSync(resolve(process.cwd(), "supabase/snippets/invariantes_chat.sql"), "utf8");
/** C1 a C6 (diseño 15.3) en toda la base. `clave` es siempre el id de la conversación. */
export async function violacionesChat(c?: Client): Promise<Violacion[]>;
```
`supabase/snippets/invariantes_chat.sql` regresa las columnas `invariante` (`'C1'` a `'C6'`), `clave` (`conversacion_id::text`) y `detalle` (con el id del mensaje cuando aplica). Quien la usa en la base compartida filtra por sus conversaciones.

**`tests/helpers/simulacion-bd.ts`** (P7·T4): `invariantesDelDia` suma las de `violacionesChat()` cuya `clave` es una conversación de la corrida (de una clienta o un pedido con `email like o.patron`), con el texto `${v.invariante} ${v.clave}: ${v.detalle}`. Va inmediatamente antes de la línea `  return rotas;` de esa función.

**`tests/helpers/reversas.ts`** (P2·T5, D10 y D24):
```ts
/** Lo que va encima de la 0053. P6·T3 cambia este cuerpo por `await sin0054(c);`. */
async function antesDe0053(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0054: boolean }>(
    `select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054`,
  );
  if (rows[0].con0054) throw new Error("antesDe0053: la 0054 está aplicada y sin0054 todavía no existe");
}

/** Si la 0053 está aplicada (existe mensajes_clienta), la quita con reversa-0053.sql. Se deshace con la transacción. */
export async function sin0053(c: Client): Promise<void> {
  await antesDe0053(c); // la cadena se revierte de la más nueva hacia atrás
  const { rows } = await c.query<{ con0053: boolean }>(
    `select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is not null as con0053`,
  );
  if (!rows[0].con0053) return;
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
  if (error) throw new Error(`reversa-0053.sql falló: ${error}`);
}
```
- Las dos van inmediatamente antes del comentario de `sin0051` (el que empieza con `/**` y sigue con ` * Si la 0051 está aplicada`).
- `sin0051` suma como primera línea de su cuerpo `  await sin0053(c); // la cadena se revierte de la más nueva hacia atrás`.
- El comentario de arriba del archivo suma una frase: encima de la 0051 van la 0053 y la 0054 (sin0054 → sin0053 → sin0051).
- P6·T3: `export async function sin0054(c: Client)`, gemela de `sin0053` con `_constancia_chat(uuid,text)` y `reversa-0054.sql`; y el cuerpo de `antesDe0053` pasa a `  await sin0054(c);`. Antes de correr `reversa-0054.sql`, `sin0054` hace un solo paso de datos, dentro de la transacción de la prueba y con `session_replication_role = replica`, como `sinDatosDe0049`: pasa a `whatsapp` las devoluciones con `origen_aviso = 'chat'` (con `mensaje_id` nulo). No hace nada más (corregido el 2026-12-29; antes decía «sin nada antes»).

#### 5.13 · Runbook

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

---

### Task 1: `fotos_mensajes_por_borrar` (§6)

**Files:**
- Modify: `saskesita/supabase/migrations/0053_chat.sql`: la sección va inmediatamente antes de la línea `-- ── Cierre`.
- Modify: `saskesita/src/types/supabase.ts`: inmediatamente antes de la línea `      iniciar_plazo_liquidacion: { Args: { p_pago_id: string }; Returns: Json }` (queda debajo de `foto_clienta`, que puso P1·T3).
- Create: `saskesita/tests/integracion/chat-conservacion.test.ts`
- Modify: `saskesita/tests/rls/chat.test.ts`: un `describe` nuevo al final del archivo, después del último `});`.
- Test: `saskesita/tests/integracion/chat-conservacion.test.ts` y `saskesita/tests/rls/chat.test.ts`.

**Interfaces:**
- Consumes: `public._solo_servidor()` (0036:79-91), `storage.objects`, `public.mensajes_fotos` y el depósito `mensajes` (P1·T1); `sembrarConversacion` y `sembrarFoto` (`tests/helpers/chat.ts`, P1·T1); `enTransaccion` (`tests/helpers/pedido-confiable.ts`); `admin`, `anonimo`, `crearAdmin`, `crearUsuario` y `UsuarioPrueba` (`tests/helpers/clientes.ts`); `limpiarTodo` (`tests/helpers/siembra.ts`); `credencialesPresentes` y `MARCA` (`tests/helpers/entorno.ts`).
- Produces: la función 23, `public.fotos_mensajes_por_borrar(p_tope integer default 1000) returns jsonb` → `{"rutas": [text], "alerta": text|null}` (5.3), con `grant execute` solo a `service_role`; su tipo en `Database["public"]["Functions"]`; el archivo `chat-conservacion.test.ts`, que la Tarea 3 amplía.

- [ ] **Step 1: Confirmar la rama, la pila y que la Parte 1 está completa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
git branch --show-current
# Esperado: feat/chat
git status --short
# Esperado: vacío (todo lo de la Parte 1 ya tiene su commit)
npx supabase status | grep -E "API URL|DB URL"
# Esperado: 54331 y 54332. Si sale 54321 o 54322, DETENTE (G8).
grep -c '^-- ── §[1-5] · ' supabase/migrations/0053_chat.sql
# Esperado: 5
grep -c '^-- ── §[6-9] · ' supabase/migrations/0053_chat.sql
# Esperado: 0
grep -n '^-- ── Cierre$' supabase/migrations/0053_chat.sql
# Esperado: una sola línea
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select count(*) from unnest(array['public._mensajes_inmutables()','public._chat_texto(text)','public._chat_crear_conversacion(uuid,uuid)','public._chat_conversacion_clienta(text,text,uuid,boolean)','public._chat_fotos_vivas(uuid)','public._chat_sin_leer_desde(uuid,text,bigint)','public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)','public.mensajes_clienta(text,text,uuid,bigint,bigint)','public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)','public.autorizar_foto_clienta(text,text,uuid,text,integer)','public.registrar_foto_clienta(text,text,uuid,text,text)','public.marcar_leida_clienta(text,text,uuid,bigint)','public.foto_clienta(text,text,uuid,uuid)','public.bandeja_mensajes_panel(text,text,integer)','public.conversacion_panel(uuid,bigint,bigint)','public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)','public.abrir_conversacion_panel(uuid,uuid)','public.marcar_leida_panel(uuid,bigint)','public.resolver_conversacion_panel(uuid)','public.autorizar_foto_panel(uuid,text,integer)','public.registrar_foto_panel(uuid,text,text)','public.mensajes_de_pedido_panel(uuid,integer)']) f where to_regprocedure(f) is not null) || '|' || (to_regprocedure('public.fotos_mensajes_por_borrar(integer)') is null) || '|' || public.version_esquema() || '|' || coalesce((public._config('pedido_confiable')->>'activo')::boolean, false)"
# Esperado: 22|true|36|false
```

Si algo no da lo esperado, detente y avisa: esta parte empieza donde terminó la Parte 1.

- [ ] **Step 2: Escribir la prueba de integración que falla**

Crear `saskesita/tests/integracion/chat-conservacion.test.ts`:

```ts
/**
 * 0053 · Conservación del chat (diseño 12 y 15.1).
 * - P2·T1: `fotos_mensajes_por_borrar` (§6) respeta las 24 h, las filas de `mensajes_fotos` y el tope.
 * - P2·T3: `mantenimiento_diario` (§8), casos 1 a 11 del diseño 15.1, y las invariantes C1 a C6 (15.3).
 * Todo vive en transacciones que se deshacen (`enTransaccion`), en lectura repetible: la base compartida
 * no cambia y las suites en paralelo no se cuelan en las cuentas. Se siembra como postgres, con las fechas
 * calculadas en la base (P2-5). Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarFoto } from "../helpers/chat";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

interface PorBorrar {
  rutas: string[];
  alerta: string | null;
}

const porBorrar = async (c: Client, tope?: number): Promise<PorBorrar> =>
  (
    await c.query<{ r: PorBorrar }>(
      tope === undefined
        ? "select public.fotos_mensajes_por_borrar() as r"
        : "select public.fotos_mensajes_por_borrar($1) as r",
      tope === undefined ? [] : [tope],
    )
  ).rows[0].r;

/** Un objeto del depósito `mensajes` con esa antigüedad: solo el registro, sin archivo (se deshace). */
async function objeto(c: Client, ruta: string, horas: number): Promise<void> {
  await c.query(
    `insert into storage.objects (bucket_id, name, created_at)
     values ('mensajes', $1, now() - make_interval(hours => $2))`,
    [ruta, horas],
  );
}

let n = 0;
/** Una clienta con cuenta, sembrada como postgres (sin usuario de Auth). */
async function clienta(c: Client): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    "insert into public.clientes (nombre, email) values ('QA Chat', $1) returning id",
    [`${MARCA}-chat-${n++}@saskesita.test`],
  );
  return rows[0].id;
}

describe.skipIf(!HAY_DB)("fotos_mensajes_por_borrar (0053 §6)", () => {
  it("regresa los objetos de más de 24 h sin fila; con más del tope, ninguno y la alerta", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      // Lo que ya hubiera en la base compartida no cuenta como de esta prueba.
      const antes = (await porBorrar(c, 1_000_000)).rutas;

      const conv = await sembrarConversacion({ clienteId: await clienta(c) }, c);
      const sinFila = [`${conv}/${randomUUID()}.jpg`, `${conv}/${randomUUID()}.png`];
      for (const ruta of sinFila) await objeto(c, ruta, 25);
      const reciente = `${conv}/${randomUUID()}.webp`;
      await objeto(c, reciente, 23); // menos de 24 h: todavía se puede registrar
      const conFila = await sembrarFoto({ conversacionId: conv }, c);
      await objeto(c, conFila.ruta, 25); // tiene fila: no se borra

      const r = await porBorrar(c, 1_000_000);
      expect(r.alerta).toBeNull();
      expect(r.rutas.filter((x) => !antes.includes(x)).sort()).toEqual([...sinFila].sort());
      expect(r.rutas).not.toContain(reciente);
      expect(r.rutas).not.toContain(conFila.ruta);

      // El tope: igual al total, pasan todas; uno menos, ninguna y la alerta de D28.
      const total = r.rutas.length;
      expect(await porBorrar(c, total)).toEqual({ rutas: r.rutas, alerta: null });
      expect(await porBorrar(c, total - 1)).toEqual({
        rutas: [],
        alerta: `Hay ${total} fotos de mensajes sin fila en mensajes/ (tope ${total - 1}): revísalas antes de borrar.`,
      });
      // Sin argumento, el tope es 1000.
      if (total <= 1000) expect(await porBorrar(c)).toEqual({ rutas: r.rutas, alerta: null });
    });
  }, 60_000);
});
```

- [ ] **Step 3: Verla fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-conservacion.test.ts
```

Esperado: FAIL con `function public.fotos_mensajes_por_borrar(integer) does not exist`.

- [ ] **Step 4: Escribir la prueba de permisos que falla**

Agregar al final de `saskesita/tests/rls/chat.test.ts`, después de su último `});`. Usa los imports que el archivo ya tiene (`admin`, `anonimo`, `crearAdmin`, `crearUsuario`, `UsuarioPrueba`, `credencialesPresentes`, `limpiarTodo`, `afterAll`, `beforeAll`, `describe`, `expect` e `it`); si alguno faltara, se suma a su línea de `import`.

```ts

describe.skipIf(!HAY_DB)("RLS · chat (0053): fotos_mensajes_por_borrar (P2·T1)", () => {
  let jefa: UsuarioPrueba;
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    [jefa, ana] = await Promise.all([crearAdmin(), crearUsuario()]);
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("solo el service role la ejecuta: ni anon, ni una clienta con sesión, ni la administradora", async () => {
    for (const [quien, sb] of [
      ["anon", anonimo()],
      ["clienta", ana.sb],
      ["administradora", jefa.sb],
    ] as const) {
      const { data, error } = await sb.rpc("fotos_mensajes_por_borrar", { p_tope: 10 });
      expect(error?.message ?? "", quien).toMatch(/permission denied for function fotos_mensajes_por_borrar/);
      expect(data, quien).toBeNull();
    }
    const { data, error } = await admin().rpc("fotos_mensajes_por_borrar", { p_tope: 1_000_000 });
    expect(error).toBeNull();
    expect(data).toEqual({ rutas: expect.any(Array), alerta: null });
  });
});
```

Correr `npx vitest run --project rls tests/rls/chat.test.ts`. Esperado: el `describe` nuevo FALLA (el service role recibe `Could not find the function public.fotos_mensajes_por_borrar` y los otros tres no traen «permission denied for function»); los de la Parte 1 siguen en verde.

- [ ] **Step 5: Escribir §6 en la 0053**

En `saskesita/supabase/migrations/0053_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, insertar (con una línea en blanco al final, antes de `-- ── Cierre`):

```sql
-- ── §6 · fotos_mensajes_por_borrar
-- Los archivos del depósito mensajes sin fila en mensajes_fotos y con más de 24 h. Los borra el
-- cron diario de Vercel con la API de Storage (diseño 12): un objeto no se borra con SQL. Gemela de
-- subidas_huerfanas (0036:4448-4476): con más del tope no regresa ninguno y alerta (D28).
create or replace function public.fotos_mensajes_por_borrar(p_tope integer default 1000)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rutas text[];
begin
  perform public._solo_servidor();
  select coalesce(array_agg(o.name order by o.name), '{}')
    into v_rutas
    from storage.objects o
   where o.bucket_id = 'mensajes'
     and o.created_at < now() - interval '24 hours'
     and not exists (select 1 from public.mensajes_fotos f where f.ruta = o.name);
  if cardinality(v_rutas) > coalesce(p_tope, 1000) then
    return jsonb_build_object(
      'rutas', '[]'::jsonb,
      'alerta', format('Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.',
                       cardinality(v_rutas), coalesce(p_tope, 1000)));
  end if;
  return jsonb_build_object('rutas', to_jsonb(v_rutas), 'alerta', null);
end;
$$;
revoke all on function public.fotos_mensajes_por_borrar(integer) from public, anon, authenticated, service_role;
grant execute on function public.fotos_mensajes_por_borrar(integer) to service_role;
comment on function public.fotos_mensajes_por_borrar(integer) is
  '0053: las rutas del depósito mensajes sin fila en mensajes_fotos y con más de 24 h, para que el cron las borre con la API de Storage; con más del tope, ninguna y una alerta.';
```

- [ ] **Step 6: Aplicarla dos veces en la base local (G9)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select has_function_privilege('service_role', 'public.fotos_mensajes_por_borrar(integer)', 'execute') || '|' || has_function_privilege('authenticated', 'public.fotos_mensajes_por_borrar(integer)', 'execute') || '|' || has_function_privilege('anon', 'public.fotos_mensajes_por_borrar(integer)', 'execute')"
```

Esperado: las dos corridas terminan en `COMMIT` sin `ERROR`; la última línea da `true|false|false`.

- [ ] **Step 7: El tipo, a mano (G7)**

En `saskesita/src/types/supabase.ts`, inmediatamente antes de la línea `      iniciar_plazo_liquidacion: { Args: { p_pago_id: string }; Returns: Json }`:

```ts
      fotos_mensajes_por_borrar: {
        Args: { p_tope?: number }
        Returns: Json
      }
```

Para comparar (sin tocar el repo): `npx supabase gen types typescript --local > /private/tmp/claude-503/s/627131783102/scratchpad/tipos.ts` y buscar ahí `fotos_mensajes_por_borrar` (con la ruta del scratchpad de la sesión que ejecuta).

- [ ] **Step 8: Verlas pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-conservacion.test.ts
npx vitest run --project rls tests/rls/chat.test.ts tests/rls/funciones-servidor.test.ts
npx vitest run --project unit tests/unit/errores-codigos-sql.test.ts
npx tsc --noEmit
npx eslint tests/integracion/chat-conservacion.test.ts tests/rls/chat.test.ts src/types/supabase.ts
```

Esperado: todo en verde; `tsc` y `eslint` sin errores.

- [ ] **Step 9: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/src/types/supabase.ts saskesita/tests/integracion/chat-conservacion.test.ts saskesita/tests/rls/chat.test.ts
git commit -m "$(cat <<'EOF'
feat(0053): fotos_mensajes_por_borrar (§6)

Las rutas del depósito mensajes sin fila y con más de 24 h, solo para el
service role; con más del tope no regresa ninguna y alerta (D28).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: `_premisa_aviso` y `_render_aviso` (§7)

**Files:**
- Modify: `saskesita/supabase/migrations/0053_chat.sql`: la sección va inmediatamente antes de la línea `-- ── Cierre`.
- Create: `saskesita/tests/integracion/chat-avisos.test.ts`
- Test: `saskesita/tests/integracion/chat-avisos.test.ts`; además, sin cambios, las pruebas de avisos que ya existen (Step 7).

**Interfaces:**
- Consumes: la definición vigente de las dos (`0039_avisame.sql:227-243` y `:245-288`, G1); `public._premisa_aviso_pedido(public.avisos)` (0047:720-820) y `public._render_aviso_pedido(public.avisos)` (0049); `public._config`; `public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)` (P1·T2), que encola con `_encolar_aviso`; `public.tomar_avisos(int, uuid)` (0036:8619); `sembrarConversacion` y `fijarMarcas` (P1·T1); `fijarActivo`, `fijarConfig`, `insertarAviso` y `sembrarPedido` (`tests/helpers/avisos-sql.ts`); `crearAdmin` y `limpiarTodo`.
- Produces: las funciones 24 y 25 de 5.2, redefinidas con sus atributos y sus permisos de hoy (nadie). `_render_aviso` regresa, para `tienda_mensaje_nuevo` y `te_contestamos`, las 17 llaves de 5.5 (o `null` sin la conversación), y suma `con_cuenta` a la rama de pedido. Lo usan P5 (plantillas y `componer`) y P2·T5 (la reversa).

- [ ] **Step 1: Confirmar la definición vigente (G1)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
grep -n "function public._premisa_aviso(" supabase/migrations/00*.sql | tail -1
# Esperado: supabase/migrations/0039_avisame.sql:227:create or replace function public._premisa_aviso(p_aviso public.avisos)
grep -n "function public._render_aviso(" supabase/migrations/00*.sql | tail -1
# Esperado: supabase/migrations/0039_avisame.sql:245:create or replace function public._render_aviso(p_aviso public.avisos)
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select md5(prosrc) from pg_proc where oid in ('public._premisa_aviso(public.avisos)'::regprocedure, 'public._render_aviso(public.avisos)'::regprocedure) order by proname"
# Esperado: ea733be4cbc4f80b3bd3be7b4f940edb y 5c549105940d30c1104bbb980ab24d0a (5.4)
```

Si una de las dos ya no es la de la 0039 (otra línea u otro md5), **detente**: alguien la redefinió después y esta tarea copiaría una versión vieja.

- [ ] **Step 2: Escribir la prueba que falla**

Crear `saskesita/tests/integracion/chat-avisos.test.ts`:

```ts
/**
 * 0053 · Avisos del chat (diseño 9; contrato 5.5, D27): un aviso por ronda, con 15 minutos y 7 días; la
 * premisa (si el otro lado ya leyó, si se borró el mensaje o la conversación, `tomar_avisos` lo descarta con
 * 'premisa'); el render (17 llaves, destinatarios, `ruta`, `tienda_primero`, `con_cuenta`, nunca el texto);
 * y `con_cuenta` en la rama de pedido. Los mensajes entran por `_chat_registrar_mensaje`, la interna de las
 * funciones de la clienta y del panel, con la tienda encendida DENTRO de la transacción (P2-1).
 * El envío de punta a punta a Mailpit lo suma P5·T7 en otro `describe`. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fijarActivo, fijarConfig, insertarAviso, sembrarPedido } from "../helpers/avisos-sql";
import { fijarMarcas, sembrarConversacion } from "../helpers/chat";
import { crearAdmin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const SECRETO = `Mensaje secreto ${MARCA}`;
const LLAVES = [
  "compensaciones",
  "con_cuenta",
  "datos",
  "datos_bancarios",
  "devolucion",
  "pago",
  "para",
  "pedido",
  "preventa",
  "proveedor",
  "renglones",
  "saldo",
  "terminos_vigentes",
  "tiempos_entrega",
  "tienda",
  "tipo",
  "v",
];

interface AvisoChat {
  id: string;
  tipo: string;
  para: string;
  pedido_id: string | null;
  clave_idem: string;
  datos: { conversacion_id: string; mensaje_id: number };
  espera: number;
  caduca_siete: boolean;
  descartado: boolean;
  ultimo_error: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Render = Record<string, any>;

/** Un mensaje por la interna: mueve las marcas y encola los avisos como en la tienda web. */
async function escribir(
  c: Client,
  conv: string,
  autor: "clienta" | "tienda",
  pedidoId: string | null = null,
): Promise<number> {
  const { rows } = await c.query<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    `select public._chat_registrar_mensaje($1, $2, null, null, $3, $4, '{}'::uuid[], null) as r`,
    [conv, autor, pedidoId, SECRETO],
  );
  if (!rows[0].r.ok) throw new Error(`_chat_registrar_mensaje: ${rows[0].r.error}`);
  return Number(rows[0].r.mensaje_id);
}

/** Los avisos del chat de esa conversación, con la espera y la caducidad medidas en la base. */
async function avisos(c: Client, conv: string): Promise<AvisoChat[]> {
  const { rows } = await c.query<AvisoChat>(
    `select a.id::text, a.tipo, a.para, a.pedido_id, a.clave_idem, a.datos, a.ultimo_error,
            extract(epoch from a.enviar_desde - now())::int as espera,
            a.caduca_en = now() + interval '7 days' as caduca_siete,
            a.descartado_en is not null as descartado
       from public.avisos a
      where a.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') and a.datos->>'conversacion_id' = $1
      order by a.id`,
    [conv],
  );
  return rows;
}

const premisa = async (c: Client, id: string): Promise<boolean> =>
  (await c.query<{ ok: boolean }>("select public._premisa_aviso(a) as ok from public.avisos a where a.id = $1", [id]))
    .rows[0].ok;

const render = async (c: Client, id: string): Promise<Render | null> =>
  (await c.query<{ r: Render | null }>("select public._render_aviso(a) as r from public.avisos a where a.id = $1", [id]))
    .rows[0].r;

let n = 0;
/** Una clienta con cuenta (sin usuario de Auth) y su correo. */
async function clienta(c: Client, nombre: string): Promise<{ id: string; email: string }> {
  const email = `${MARCA}-chat-av${n++}@saskesita.test`;
  const { rows } = await c.query<{ id: string }>(
    "insert into public.clientes (nombre, email) values ($1, $2) returning id",
    [nombre, email],
  );
  return { id: rows[0].id, email };
}

describe.skipIf(!HAY_DB)("Avisos del chat (0053 §7)", () => {
  beforeAll(async () => {
    await crearAdmin(); // al menos una administradora activa con correo: la red de seguridad de los destinatarios
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 60_000);

  it("invitada: un aviso por ronda, con 15 minutos y 7 días; la tienda contesta con te_contestamos y su pedido", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const m2 = await escribir(c, conv, "clienta"); // misma ronda: no encola
      expect(
        (await avisos(c, conv)).map(({ tipo, para, pedido_id, clave_idem, datos, espera, caduca_siete }) => ({
          tipo,
          para,
          pedido_id,
          clave_idem,
          datos,
          espera,
          caduca_siete,
        })),
      ).toEqual([
        {
          tipo: "tienda_mensaje_nuevo",
          para: "tienda",
          pedido_id: p.id,
          clave_idem: `chat:tienda:${m1}`,
          datos: { conversacion_id: conv, mensaje_id: m1 },
          espera: 900,
          caduca_siete: true,
        },
      ]);
      // La tienda lee: la ronda se cierra y el siguiente mensaje abre otra.
      await fijarMarcas(conv, { tienda_leyo_hasta: m2, tienda_sin_leer_desde: null }, c);
      const m3 = await escribir(c, conv, "clienta");
      const m4 = await escribir(c, conv, "tienda");
      await escribir(c, conv, "tienda"); // misma ronda del otro lado: no encola
      expect((await avisos(c, conv)).map((a) => [a.tipo, a.para, a.clave_idem, a.pedido_id, a.espera])).toEqual([
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m1}`, p.id, 900],
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m3}`, p.id, 900],
        ["te_contestamos", "clienta", `chat:clienta:${m4}`, p.id, 900],
      ]);
    });
  }, 60_000);

  it("cuenta: el aviso a la tienda lleva el pedido marcado en el mensaje (o ninguno); te_contestamos va sin pedido", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const ana = await clienta(c, "Ana QA");
      const pe = await sembrarPedido(c);
      await c.query("update public.pedidos set cliente_id = $1, es_invitado = false where id = $2", [ana.id, pe.id]);
      const conv = await sembrarConversacion({ clienteId: ana.id }, c);
      const m1 = await escribir(c, conv, "clienta", pe.id);
      await fijarMarcas(conv, { tienda_leyo_hasta: m1, tienda_sin_leer_desde: null }, c);
      await escribir(c, conv, "clienta");
      await escribir(c, conv, "tienda");
      expect((await avisos(c, conv)).map((a) => [a.tipo, a.pedido_id])).toEqual([
        ["tienda_mensaje_nuevo", pe.id],
        ["tienda_mensaje_nuevo", null],
        ["te_contestamos", null],
      ]);
    });
  }, 60_000);

  it("la premisa: falsa si el otro lado ya leyó, si se borró el mensaje o la conversación; tomar_avisos descarta con 'premisa'", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);

      // Ya leído por la tienda: tomar_avisos lo descarta con 'premisa'.
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const [a1] = await avisos(c, conv);
      expect(await premisa(c, a1.id)).toBe(true);
      await fijarMarcas(conv, { tienda_leyo_hasta: m1, tienda_sin_leer_desde: null }, c);
      expect(await premisa(c, a1.id)).toBe(false);
      await c.query("update public.avisos set enviar_desde = now() - interval '1 minute' where id = $1", [a1.id]);
      const tomados = (await c.query<{ id: string }>("select id::text from public.tomar_avisos(20, $1)", [p.id])).rows;
      expect(tomados.map((t) => t.id)).not.toContain(a1.id);
      expect((await avisos(c, conv))[0]).toMatchObject({ descartado: true, ultimo_error: "premisa" });

      // te_contestamos: falsa en cuanto la clienta lee.
      const m2 = await escribir(c, conv, "tienda");
      const a2 = (await avisos(c, conv)).find((a) => a.tipo === "te_contestamos")!;
      expect(await premisa(c, a2.id)).toBe(true);
      await fijarMarcas(conv, { clienta_leyo_hasta: m2, clienta_sin_leer_desde: null }, c);
      expect(await premisa(c, a2.id)).toBe(false);

      // Se borró el mensaje.
      const p3 = await sembrarPedido(c);
      const conv3 = await sembrarConversacion({ pedidoId: p3.id }, c);
      const m3 = await escribir(c, conv3, "clienta");
      const [a3] = await avisos(c, conv3);
      await c.query("delete from public.mensajes where id = $1", [m3]);
      expect(await premisa(c, a3.id)).toBe(false);

      // Se borró la conversación (la cascada de una cuenta borrada, por ejemplo).
      const p4 = await sembrarPedido(c);
      const conv4 = await sembrarConversacion({ pedidoId: p4.id }, c);
      await escribir(c, conv4, "clienta");
      const [a4] = await avisos(c, conv4);
      await c.query("delete from public.conversaciones where id = $1", [conv4]);
      expect(await premisa(c, a4.id)).toBe(false);
      expect(await render(c, a4.id)).toBeNull();
    });
  }, 60_000);

  it("render de la invitada: 17 llaves, destinatarios de la tienda, ruta al panel y nunca el texto; tomar_avisos lo congela", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      await fijarConfig(c, "avisos", "correos_tienda", ["tienda-qa@saskesita.test"]);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const [a1] = await avisos(c, conv);

      const r = (await render(c, a1.id))!;
      expect(Object.keys(r).sort()).toEqual(LLAVES);
      expect(r).toMatchObject({
        v: 1,
        tipo: "tienda_mensaje_nuevo",
        para: ["tienda-qa@saskesita.test"],
        tienda: { whatsapp: null, nombre: expect.any(String) },
        datos: {
          conversacion_id: conv,
          mensaje_id: m1,
          nombre: "QA",
          pedido_numero: p.numero,
          ruta: `/panel/mensajes/${conv}`,
          tienda_primero: false,
        },
        pedido: { id: p.id, numero: p.numero },
        con_cuenta: false,
        terminos_vigentes: null,
        pago: null,
        datos_bancarios: null,
        preventa: null,
        devolucion: null,
        saldo: null,
        tiempos_entrega: null,
        renglones: [],
        compensaciones: [],
      });
      expect(Object.keys(r.pedido).sort()).toEqual(["id", "numero"]);
      expect(JSON.stringify(r)).not.toContain(SECRETO);

      // «Correos de la tienda» vacío: las administradoras activas con correo, por correo.
      await fijarConfig(c, "avisos", "correos_tienda", []);
      const { rows } = await c.query<{ correos: string[] }>(
        `select coalesce(array_agg(ua.email order by ua.email), '{}') as correos
           from public.usuarios_admin ua
          where ua.activo and ua.rol = 'administradora' and ua.email is not null`,
      );
      expect(rows[0].correos.length).toBeGreaterThan(0);
      expect((await render(c, a1.id))!.para).toEqual(rows[0].correos);

      // La tienda contesta: a la invitada, a su correo y sin ruta (su botón sale del enlace, P5).
      await escribir(c, conv, "tienda");
      const a2 = (await avisos(c, conv)).find((a) => a.tipo === "te_contestamos")!;
      const r2 = (await render(c, a2.id))!;
      expect(Object.keys(r2).sort()).toEqual(LLAVES);
      expect(r2).toMatchObject({
        tipo: "te_contestamos",
        para: [p.email],
        datos: { nombre: "QA", pedido_numero: p.numero, ruta: null, tienda_primero: false },
        con_cuenta: false,
      });
      expect(JSON.stringify(r2)).not.toContain(SECRETO);

      // tomar_avisos lo toma (premisa verdadera) y congela este mismo render.
      await c.query("update public.avisos set enviar_desde = now() - interval '1 minute' where id = $1", [a2.id]);
      const { rows: tomado } = await c.query<{ id: string; render: Render }>(
        "select id::text, render from public.tomar_avisos(20, $1) where id = $2",
        [p.id, a2.id],
      );
      expect(tomado).toHaveLength(1);
      expect(tomado[0].render).toEqual(r2);
    });
  }, 60_000);

  it("render de la cuenta: la tienda escribió primero (tienda_primero), ruta a Mi cuenta, sin pedido; nombre sin espacios", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const ana = await clienta(c, "  Ana QA  ");
      const conv = await sembrarConversacion({ clienteId: ana.id }, c);
      const t1 = await escribir(c, conv, "tienda"); // «Escribirle a la clienta» (diseño 5.5)
      const [a1] = await avisos(c, conv);
      const r = (await render(c, a1.id))!;
      expect(Object.keys(r).sort()).toEqual(LLAVES);
      expect(r).toMatchObject({
        tipo: "te_contestamos",
        para: [ana.email],
        datos: {
          conversacion_id: conv,
          mensaje_id: t1,
          nombre: "Ana QA",
          pedido_numero: null,
          ruta: "/cuenta/mensajes",
          tienda_primero: true,
        },
        pedido: null,
        con_cuenta: true,
      });

      // Ella contesta; lee; la tienda vuelve a escribir: ya no es «primero».
      const c1 = await escribir(c, conv, "clienta");
      await fijarMarcas(conv, { clienta_leyo_hasta: c1, clienta_sin_leer_desde: null }, c);
      await escribir(c, conv, "tienda");
      const a3 = (await avisos(c, conv)).filter((a) => a.tipo === "te_contestamos")[1];
      expect((await render(c, a3.id))!.datos.tienda_primero).toBe(false);

      // Sin nombre: null (las plantillas dicen «una clienta», P5).
      const sinNombre = await clienta(c, "   ");
      const conv2 = await sembrarConversacion({ clienteId: sinNombre.id }, c);
      await escribir(c, conv2, "clienta");
      const [b1] = await avisos(c, conv2);
      expect((await render(c, b1.id))!.datos).toMatchObject({ nombre: null, ruta: `/panel/mensajes/${conv2}` });
    });
  }, 60_000);

  it("la rama de pedido suma con_cuenta: false de invitada y true de una cuenta", async () => {
    await enTransaccion(async (c) => {
      const p = await sembrarPedido(c);
      const id = String(await insertarAviso(c, { pedidoId: p.id, tipo: "pedido_recibido" }));
      const r = (await render(c, id))!;
      expect(r).toMatchObject({ tipo: "pedido_recibido", con_cuenta: false });
      const ana = await clienta(c, "Ana QA");
      await c.query("update public.pedidos set cliente_id = $1 where id = $2", [ana.id, p.id]);
      expect((await render(c, id))!.con_cuenta).toBe(true);
    });
  }, 60_000);
});
```

- [ ] **Step 3: Verla fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-avisos.test.ts
```

Esperado: los dos primeros casos PASAN (los avisos los encola `_chat_registrar_mensaje`, de P1·T2); los otros FALLAN: la premisa de un aviso ya leído sigue en `true` (la cae `_premisa_aviso_pedido`), el render no tiene las 17 llaves (es el de `_render_aviso_pedido`) y la rama de pedido no trae `con_cuenta`. Si los dos primeros fallan, **detente**: falta algo de la Parte 1.

- [ ] **Step 4: Escribir §7 en la 0053**

En `saskesita/supabase/migrations/0053_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, insertar (con una línea en blanco al final):

```sql
-- ── §7 · _premisa_aviso y _render_aviso
-- Copiadas completas de la 0039 (0039_avisame.sql:227-288). 0053: la rama de los dos avisos del chat
-- (diseño 9; contrato 5.5) y con_cuenta en la rama de pedido.
create or replace function public._premisa_aviso(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- 0053: el mensaje y su conversación existen y el otro lado no lo ha leído (diseño 9).
  if p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') then
    return exists (
             select 1
               from public.mensajes m
               join public.conversaciones c on c.id = m.conversacion_id
              where m.id = nullif(p_aviso.datos->>'mensaje_id', '')::bigint
                and c.id = nullif(p_aviso.datos->>'conversacion_id', '')::uuid
                and m.id > case when p_aviso.tipo = 'tienda_mensaje_nuevo'
                                then c.tienda_leyo_hasta else c.clienta_leyo_hasta end)
       and public._premisa_aviso_pedido(p_aviso);  -- pedido y enlace propio (0047:753-758); sin pedido, true (0047:817)
  end if;
  if p_aviso.tipo = 'avisame_disponible' then
    return coalesce((select a.avisado_en is null and public._avisame_comprable(a)
                       from public.avisame a
                      where a.id = nullif(p_aviso.datos->>'avisame_id', '')::uuid), false);
  end if;
  return public._premisa_aviso_pedido(p_aviso);
end;
$$;
revoke all on function public._premisa_aviso(public.avisos) from public, anon, authenticated, service_role;

create or replace function public._render_aviso(p_aviso public.avisos)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_proveedor jsonb := coalesce(public._config('proveedor'), '{}'::jsonb);
  v_contacto  jsonb := coalesce(public._config('contacto'), '{}'::jsonb);
  v_render    jsonb;
  v_conv      public.conversaciones;  -- 0053
  v_pedido    public.pedidos;         -- 0053: el del aviso; vacío si no tiene
  v_para      text[];                 -- 0053
  v_nombre    text;                   -- 0053
begin
  -- 0053: los avisos del chat (diseño 9; contrato 5.5). Nunca llevan el texto ni las fotos.
  if p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') then
    select * into v_conv
      from public.conversaciones c
     where c.id = nullif(p_aviso.datos->>'conversacion_id', '')::uuid;
    if v_conv.id is null then
      return null;
    end if;
    if p_aviso.pedido_id is not null then
      select * into v_pedido from public.pedidos pe where pe.id = p_aviso.pedido_id;
    end if;
    if p_aviso.tipo = 'tienda_mensaje_nuevo' then
      -- La regla de _render_aviso_pedido (0049:1739-1747): «Correos de la tienda» y, si está vacío,
      -- las administradoras activas.
      select array_agg(e) into v_para
        from jsonb_array_elements_text(coalesce(public._config('avisos')->'correos_tienda', '[]'::jsonb)) e;
      if coalesce(cardinality(v_para), 0) = 0 then
        select array_agg(ua.email order by ua.email) into v_para
          from public.usuarios_admin ua
         where ua.activo and ua.rol = 'administradora' and ua.email is not null;
      end if;
    elsif v_conv.cliente_id is not null then
      select array_remove(array[cl.email], null) into v_para
        from public.clientes cl where cl.id = v_conv.cliente_id;
    else
      select array_remove(array[pe.email], null) into v_para
        from public.pedidos pe where pe.id = v_conv.pedido_id;
    end if;
    v_para := coalesce(v_para, '{}');
    if v_conv.cliente_id is not null then
      select nullif(btrim(cl.nombre), '') into v_nombre
        from public.clientes cl where cl.id = v_conv.cliente_id;
    else
      select nullif(btrim(pe.direccion_envio->>'nombre_destinatario'), '') into v_nombre
        from public.pedidos pe where pe.id = v_conv.pedido_id;
    end if;
    return jsonb_build_object(
             'v', 1,
             'tipo', p_aviso.tipo,
             'para', to_jsonb(v_para),
             'tienda', jsonb_build_object(
                'nombre', coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
                'horario', public._config('horario_atencion')->>'texto',
                -- Como «Avísame»: sin línea de WhatsApp en el pie (diseño 9).
                'whatsapp', null,
                'correo', coalesce(v_proveedor->>'correo', v_contacto->>'email')),
             'proveedor', v_proveedor,
             'datos', p_aviso.datos || jsonb_build_object(
                'nombre', v_nombre,
                'pedido_numero', v_pedido.numero,
                'ruta', case when p_aviso.tipo = 'tienda_mensaje_nuevo' then '/panel/mensajes/' || v_conv.id::text
                             when v_conv.cliente_id is not null then '/cuenta/mensajes' end,
                'tienda_primero', p_aviso.tipo = 'te_contestamos' and not exists (
                   select 1 from public.mensajes m
                    where m.conversacion_id = v_conv.id and m.autor = 'clienta'
                      and m.id < nullif(p_aviso.datos->>'mensaje_id', '')::bigint)),
             'pedido', case when v_pedido.id is not null
                            then jsonb_build_object('id', v_pedido.id, 'numero', v_pedido.numero) end,
             'con_cuenta', v_conv.cliente_id is not null,
             'terminos_vigentes', null, 'pago', null, 'datos_bancarios', null, 'preventa', null,
             'devolucion', null, 'saldo', null, 'tiempos_entrega', null,
             'renglones', '[]'::jsonb, 'compensaciones', '[]'::jsonb);
  end if;
  if p_aviso.tipo <> 'avisame_disponible' then
    -- 0053: con_cuenta (diseño 9): el botón del chat de un pedido de una cuenta va a Mi cuenta → Mensajes.
    return public._render_aviso_pedido(p_aviso)
        || jsonb_build_object('con_cuenta', exists (
             select 1 from public.pedidos pe
              where pe.id = p_aviso.pedido_id and pe.cliente_id is not null));
  end if;
  select jsonb_build_object(
           'v', 1,
           'tipo', p_aviso.tipo,
           'para', jsonb_build_array(a.email),
           'tienda', jsonb_build_object(
              'nombre', coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
              'horario', public._config('horario_atencion')->>'texto',
              -- Sin pedido no hay mensaje de WhatsApp prellenado que tenga sentido.
              'whatsapp', null,
              'correo', coalesce(v_proveedor->>'correo', v_contacto->>'email')),
           'proveedor', v_proveedor,
           'datos', p_aviso.datos || jsonb_build_object(
              'tipo_avisame', a.tipo,
              'producto', p.nombre,
              'slug', p.slug,
              'variante', nullif(btrim(concat_ws(' · ', v.talla, v.color)), ''),
              'baja_token', a.baja_token),
           'pedido', null, 'terminos_vigentes', null, 'renglones', '[]'::jsonb, 'pago', null,
           'datos_bancarios', null, 'preventa', null, 'compensaciones', '[]'::jsonb,
           'devolucion', null, 'saldo', null, 'tiempos_entrega', null)
    into v_render
    from public.avisame a
    left join public.variantes v on v.id = a.variante_id
    join public.productos p on p.id = coalesce(a.producto_id, v.producto_id)
   where a.id = nullif(p_aviso.datos->>'avisame_id', '')::uuid;
  return v_render;
end;
$$;
revoke all on function public._render_aviso(public.avisos) from public, anon, authenticated, service_role;
```

La rama de «Avísame» y la rama de pedido quedan como en la 0039, letra por letra, salvo el `|| jsonb_build_object('con_cuenta', …)` (literal del diseño 9). La guarda de la 0053 sigue pasando porque las dos siguen conteniendo `avisame_disponible`.

- [ ] **Step 5: Aplicarla dos veces (G9)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select p.proname || '|' || p.prosecdef || '|' || p.provolatile || '|' || coalesce(p.proacl::text, '') from pg_proc p where p.oid in ('public._premisa_aviso(public.avisos)'::regprocedure, 'public._render_aviso(public.avisos)'::regprocedure) order by 1"
```

Esperado: las dos corridas en `COMMIT`; las dos funciones `|true|s|` con un `proacl` que solo nombra a `postgres` (nadie más las ejecuta, como hoy).

- [ ] **Step 6: Verla pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-avisos.test.ts
```

Esperado: 6 de 6 en verde.

- [ ] **Step 7: Las pruebas de avisos que ya existían siguen en verde**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/avisame.test.ts tests/integracion/avisos-procesos.test.ts tests/integracion/avisos-recordatorios.test.ts tests/integracion/render-saldo-devuelto.test.ts tests/integracion/preventa-correos-compra.test.ts tests/integracion/chat.test.ts
npx vitest run --project rls tests/rls/avisos.test.ts
npx eslint tests/integracion/chat-avisos.test.ts
```

Esperado: todo en verde. Si alguna compara el render completo de un aviso de pedido con `toEqual` y falla solo por la llave `con_cuenta`, se le suma `con_cuenta` en la misma tarea (regla 1 de «Si algo se rompe») y el archivo va a este commit; cualquier otra diferencia: **detente**.

- [ ] **Step 8: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/tests/integracion/chat-avisos.test.ts
git commit -m "$(cat <<'EOF'
feat(0053): premisa y render de los avisos del chat (§7)

tienda_mensaje_nuevo y te_contestamos: la premisa pide el mensaje sin leer y
el render lleva las 17 llaves de 5.5, sin texto ni fotos; la rama de pedido
suma con_cuenta.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: `mantenimiento_diario` (§8) y las invariantes del chat

**Files:**
- Modify: `saskesita/supabase/migrations/0053_chat.sql`: la sección va inmediatamente antes de la línea `-- ── Cierre`.
- Create: `saskesita/supabase/snippets/invariantes_chat.sql`
- Modify: `saskesita/tests/helpers/invariantes.ts`: al final del archivo, después del `}` que cierra `violacionesInvariantes`.
- Modify: `saskesita/tests/integracion/chat-conservacion.test.ts`: su bloque de `import` (Step 2) y un `describe` nuevo al final.
- Modify: `saskesita/tests/integracion/mantenimiento-purgas.test.ts`: el comentario de arriba (ancla `` * - `rate_limits`: las ventanas de más de 1 día.``), la siembra antes de la línea `      const r = await mantenimiento(c);`, el primer `toEqual` (ancla `        rate_limits_borrados: 1,` seguida de `      });`), las revisiones después de la línea ``      expect(await existe(c, "public.rate_limits", "clave", `${MARCA}:nuevo`)).toBe(true);`` y el segundo `toEqual` (ancla `        rate_limits_borrados: 0,` seguida de `      });`).
- Test: `chat-conservacion.test.ts`, `mantenimiento-purgas.test.ts` y, sin cambios, `saldo-vencido.test.ts` y `jobs-cron.test.ts`.

**Interfaces:**
- Consumes: la definición vigente de `mantenimiento_diario` (`0046_checkout_precios_saldo.sql:1026-1090`, G1); `public._chat_sin_leer_desde(uuid,text,bigint)` y `public._chat_fotos_vivas(uuid)` (P1·T2); `public.autorizar_foto_panel(uuid,text,integer)` (P1·T4); de `tests/helpers/chat.ts`: `sembrarConversacion`, `sembrarMensaje`, `sembrarFoto`, `fijarMarcas`, `conversacion`, `mensajesDe` y `avisosChat`; `Violacion` y `DB_URL` (`tests/helpers/invariantes.ts` y `limpieza.ts`).
- Produces: la función 26, redefinida (definer, volatile, nadie la ejecuta), con las seis llaves nuevas del `jsonb` (5.4); `supabase/snippets/invariantes_chat.sql` (columnas `invariante`, `clave` y `detalle`); `SQL_INVARIANTES_CHAT` y `violacionesChat(c?)` (5.12), que usa P7·T4.

- [ ] **Step 1: Confirmar la definición vigente (G1)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
grep -n "function public.mantenimiento_diario(" supabase/migrations/00*.sql | tail -1
# Esperado: supabase/migrations/0046_checkout_precios_saldo.sql:1026:create or replace function public.mantenimiento_diario()
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select md5(prosrc) from pg_proc where oid = 'public.mantenimiento_diario()'::regprocedure"
# Esperado: 8ba4aedf95b9f474779bd391948f4d3c
```

Si no, **detente** (G1).

- [ ] **Step 2: Escribir las pruebas que fallan en `chat-conservacion.test.ts`**

En `saskesita/tests/integracion/chat-conservacion.test.ts`, el bloque de `import` que dejó la Tarea 1:

```ts
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarFoto } from "../helpers/chat";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
```

pasa a:

```ts
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fijarActivo, sembrarPedido } from "../helpers/avisos-sql";
import {
  avisosChat,
  conversacion,
  fijarMarcas,
  mensajesDe,
  sembrarConversacion,
  sembrarFoto,
  sembrarMensaje,
} from "../helpers/chat";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { violacionesChat } from "../helpers/invariantes";
import { comoPostgres, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";
```

Y al final del archivo, después del último `});`:

```ts

type Resultado = Record<string, unknown>;

const mantenimiento = async (c: Client): Promise<Resultado> =>
  (await c.query<{ r: Resultado }>("select public.mantenimiento_diario() as r")).rows[0].r;

/** Los seis contadores del chat del jsonb. */
const delChat = (r: Resultado) => Object.fromEntries(Object.entries(r).filter(([k]) => k.startsWith("chat_")));
const CERO = {
  chat_mensajes: 0,
  chat_fotos: 0,
  chat_fotos_pendientes: 0,
  chat_conversaciones: 0,
  chat_vacias: 0,
  chat_recalculadas: 0,
};
const chat = (o: Partial<typeof CERO>) => ({ ...CERO, ...o });

/** `now() - intervalo`, calculado en la base (P2-5). */
const hace = async (c: Client, intervalo: string): Promise<Date> =>
  (await c.query<{ f: Date }>("select now() - $1::interval as f", [intervalo])).rows[0].f;
const ms = (v: string | Date | null | undefined) => (v == null ? null : new Date(v).getTime());

/** Lectura repetible y una primera corrida que limpia lo viejo de la base compartida (P2-4). */
async function preparar(c: Client): Promise<void> {
  await c.query("set transaction isolation level repeatable read");
  await mantenimiento(c);
}

/** Una conversación de cuenta creada hace `intervalo`. */
async function nueva(c: Client, intervalo = "14 months"): Promise<string> {
  return sembrarConversacion({ clienteId: await clienta(c), creadaEn: await hace(c, intervalo) }, c);
}

describe.skipIf(!HAY_DB)("mantenimiento_diario · el chat (0053 §8; diseño 12 y 15.1)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 60_000);

  it("1 · se va solo el mensaje de más de 12 meses, con sus fotos, y la conversación se recalcula", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const dViejo = await hace(c, "12 months 1 day");
      const dNuevo = await hace(c, "12 months -1 day");
      const viejo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: dViejo }, c);
      for (let i = 0; i < 2; i++) await sembrarFoto({ conversacionId: conv, mensajeId: viejo, subidaEn: dViejo }, c);
      const nuevo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: dNuevo }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: dNuevo, ultimo_autor: "clienta", esperando_desde: dViejo, tienda_sin_leer_desde: dViejo },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_fotos: 2, chat_recalculadas: 1 }));
      expect((await mensajesDe(conv, c)).map((m) => Number(m.id))).toEqual([nuevo]);
      const cv = (await conversacion(conv, c))!;
      expect(ms(cv.ultimo_mensaje_en)).toBe(dNuevo.getTime());
      expect(cv.ultimo_autor).toBe("clienta");
      expect(ms(cv.esperando_desde)).toBe(dNuevo.getTime());
      expect(ms(cv.tienda_sin_leer_desde)).toBe(dNuevo.getTime());
      expect(cv.clienta_sin_leer_desde).toBeNull();
    });
  }, 60_000);

  it("2 · una conversación con todo viejo se borra", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d = await hace(c, "13 months");
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m, subidaEn: d }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: d, ultimo_autor: "clienta", esperando_desde: d, tienda_sin_leer_desde: d },
        c,
      );
      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_fotos: 1, chat_conversaciones: 1 }));
      expect(await conversacion(conv, c)).toBeNull();
    });
  }, 60_000);

  it("3 · todo viejo con una foto pendiente de 1 h: sigue, con las marcas nulas, y se va en otra corrida", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d = await hace(c, "13 months");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d }, c);
      const pendiente = await sembrarFoto({ conversacionId: conv, subidaEn: await hace(c, "1 hour") }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: d, ultimo_autor: "clienta", esperando_desde: d, tienda_sin_leer_desde: d },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      expect(await conversacion(conv, c)).toMatchObject({
        ultimo_mensaje_en: null,
        ultimo_autor: null,
        esperando_desde: null,
        tienda_sin_leer_desde: null,
        clienta_sin_leer_desde: null,
      });

      // Al día siguiente la foto ya tiene más de 24 h: se va, y la conversación vacía con ella.
      await c.query("update public.mensajes_fotos set subida_en = now() - interval '25 hours' where id = $1", [
        pendiente.id,
      ]);
      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_fotos_pendientes: 1, chat_vacias: 1 }));
      expect(await conversacion(conv, c)).toBeNull();
    });
  }, 60_000);

  it("4 · vacías: la de 8 días se va; la de 6 días y la de 8 días con una foto pendiente de 1 h se quedan", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const vieja = await nueva(c, "8 days");
      const joven = await nueva(c, "6 days");
      const salvada = await nueva(c, "8 days");
      await sembrarFoto({ conversacionId: salvada, subidaEn: await hace(c, "1 hour") }, c);

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_vacias: 1 }));
      expect(await conversacion(vieja, c)).toBeNull();
      expect(await conversacion(joven, c)).not.toBeNull();
      expect(await conversacion(salvada, c)).not.toBeNull();
    });
  }, 60_000);

  it("5 · pendientes: las de 25 h se van (confirmadas o solo autorizadas); la de 23 h y la mandada de 25 h se quedan", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c, "1 day");
      const reciente = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const d25 = await hace(c, "25 hours");
      await sembrarFoto({ conversacionId: conv, confirmada: true, subidaEn: d25 }, c);
      await sembrarFoto({ conversacionId: conv, confirmada: false, subidaEn: d25 }, c);
      const autorizada23 = await sembrarFoto({ conversacionId: conv, confirmada: false, subidaEn: await hace(c, "23 hours") }, c);
      const mandada25 = await sembrarFoto({ conversacionId: conv, mensajeId: reciente, subidaEn: d25 }, c);

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_fotos_pendientes: 2 }));
      const { rows } = await c.query<{ id: string }>(
        "select id::text from public.mensajes_fotos where conversacion_id = $1",
        [conv],
      );
      expect(rows.map((r) => r.id).sort()).toEqual([autorizada23.id, mandada25.id].sort());
    });
  }, 60_000);

  it("6 · lo de la clienta sin leer (13 y 11 meses): la marca y la espera pasan al de 11; lo leído no cambia", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d11 }, c);
      await fijarMarcas(
        conv,
        {
          ultimo_mensaje_en: d11,
          ultimo_autor: "clienta",
          esperando_desde: d13,
          tienda_sin_leer_desde: d13,
          tienda_leyo_hasta: 0,
        },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      const cv = (await conversacion(conv, c))!;
      expect(ms(cv.esperando_desde)).toBe(d11.getTime());
      expect(ms(cv.tienda_sin_leer_desde)).toBe(d11.getTime());
      expect(Number(cv.tienda_leyo_hasta)).toBe(0);
    });
  }, 60_000);

  it("7 · lo mismo del lado de la clienta: lo que la tienda le escribió y ella no leyó", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: d11 }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: d11, ultimo_autor: "tienda", clienta_sin_leer_desde: d13, clienta_leyo_hasta: 0 },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      const cv = (await conversacion(conv, c))!;
      expect(ms(cv.clienta_sin_leer_desde)).toBe(d11.getTime());
      expect(Number(cv.clienta_leyo_hasta)).toBe(0);
      expect(cv.esperando_desde).toBeNull();
      expect(cv.tienda_sin_leer_desde).toBeNull();
    });
  }, 60_000);

  it("8 · si lo único sin leer era lo viejo, la marca queda nula y no se encola ni se descarta ningún aviso", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d13 }, c);
      const t11 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: d11 }, c);
      await fijarMarcas(
        conv,
        {
          ultimo_mensaje_en: d11,
          ultimo_autor: "tienda",
          tienda_sin_leer_desde: d13,
          tienda_leyo_hasta: 0,
          clienta_leyo_hasta: t11,
          clienta_sin_leer_desde: null,
        },
        c,
      );
      const contar = async () =>
        (
          await c.query<{ n: number; descartados: number }>(
            `select count(*)::int as n, (count(*) filter (where descartado_en is not null))::int as descartados
               from public.avisos where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')`,
          )
        ).rows[0];
      const antes = await contar();

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      expect((await conversacion(conv, c))!.tienda_sin_leer_desde).toBeNull();
      expect(await avisosChat(conv, c)).toEqual([]);
      expect(await contar()).toEqual(antes);
    });
  }, 60_000);

  it("9 · 50 fotos vivas con 10 de un mensaje viejo: antes CHAT_FOTOS_TOPE, después la foto se autoriza", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      await fijarActivo(c, true); // autorizar_foto_panel responde CHAT_NO_DISPONIBLE con la tienda apagada (P2-1)
      const conv = await nueva(c);
      const dViejo = await hace(c, "12 months 1 day");
      const viejo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: dViejo }, c);
      for (let i = 0; i < 10; i++) await sembrarFoto({ conversacionId: conv, mensajeId: viejo, subidaEn: dViejo }, c);
      const nuevo = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      for (let i = 0; i < 40; i++) await sembrarFoto({ conversacionId: conv, mensajeId: nuevo }, c);
      const autorizar = "select public.autorizar_foto_panel($1, 'image/jpeg', 1000)";

      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, autorizar, [conv])).toMatch(/CHAT_FOTOS_TOPE/);
      await comoPostgres(c);
      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_fotos: 10, chat_recalculadas: 1 }));
      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, autorizar, [conv])).toBeNull();
      await comoPostgres(c);
    });
  }, 60_000);

  it("10 · un acceso vencido hace 181 días se borra y su mensaje se queda, con acceso_id nulo (sin MENSAJE_INMUTABLE)", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const p = await sembrarPedido(c);
      const { rows } = await c.query<{ id: string }>(
        `insert into public.pedido_accesos (pedido_id, token_hash, origen, creado_en, expira_en)
         values ($1, extensions.digest($2, 'sha256'), 'checkout', now() - interval '200 days', now() - interval '181 days')
         returning id`,
        [p.id, `${MARCA}-chat-acceso-${randomUUID()}`],
      );
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta", accesoId: rows[0].id }, c);

      const r = await mantenimiento(c);
      expect(r.accesos).toBe(1);
      const [fila] = await mensajesDe(conv, c);
      expect(Number(fila.id)).toBe(m);
      expect(fila.acceso_id).toBeNull();
    });
  }, 60_000);

  it("11 · una segunda corrida da 0 en todo y C1 a C6 quedan vacías", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const a = await nueva(c);
      const b = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: a, autor: "clienta", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: a, autor: "clienta", creadoEn: d11 }, c);
      await fijarMarcas(
        a,
        { ultimo_mensaje_en: d11, ultimo_autor: "clienta", esperando_desde: d13, tienda_sin_leer_desde: d13 },
        c,
      );
      await sembrarMensaje({ conversacionId: b, autor: "tienda", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: b, autor: "tienda", creadoEn: d11 }, c);
      await fijarMarcas(b, { ultimo_mensaje_en: d11, ultimo_autor: "tienda", clienta_sin_leer_desde: d13 }, c);

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 2, chat_recalculadas: 2 }));
      expect(delChat(await mantenimiento(c))).toEqual(CERO);
      const mias = new Set([a, b]);
      expect((await violacionesChat(c)).filter((v) => mias.has(v.clave))).toEqual([]);
    });
  }, 60_000);
});

describe.skipIf(!HAY_DB)("Invariantes del chat C1 a C6 (diseño 15.3)", () => {
  it("una conversación al día no rompe ninguna; cada una ve lo que la rompe", async () => {
    await enTransaccion(async (c) => {
      const d = await hace(c, "1 hour");
      const bien = await nueva(c, "1 day");
      await sembrarMensaje({ conversacionId: bien, autor: "clienta", creadoEn: d }, c);
      await fijarMarcas(
        bien,
        { ultimo_mensaje_en: d, ultimo_autor: "clienta", esperando_desde: d, tienda_sin_leer_desde: d },
        c,
      );

      // C1: un mensaje vacío sin fotos.
      const c1 = await nueva(c, "1 day");
      await sembrarMensaje({ conversacionId: c1, autor: "clienta", texto: "", creadoEn: d }, c);
      // C2: 51 fotos vivas (pendientes de menos de 24 h).
      const c2 = await nueva(c, "1 day");
      for (let i = 0; i < 51; i++) await sembrarFoto({ conversacionId: c2 }, c);
      // C3: un mensaje y la conversación sin último mensaje.
      const c3 = await nueva(c, "1 day");
      await sembrarMensaje({ conversacionId: c3, autor: "clienta", creadoEn: d }, c);
      // C4: «sin leer» sin nada que leer.
      const c4 = await nueva(c, "1 day");
      await fijarMarcas(c4, { tienda_sin_leer_desde: d }, c);
      // C5: esperando y resuelta.
      const c5 = await nueva(c, "1 day");
      const m5 = await hace(c, "2 hours");
      await sembrarMensaje({ conversacionId: c5, autor: "clienta", creadoEn: m5 }, c);
      await fijarMarcas(
        c5,
        { estado: "resuelta", ultimo_mensaje_en: m5, ultimo_autor: "clienta", esperando_desde: m5, tienda_sin_leer_desde: m5 },
        c,
      );
      // C6: un mensaje de 13 meses que el mantenimiento no ha borrado.
      const c6 = await nueva(c);
      const m6 = await hace(c, "13 months");
      await sembrarMensaje({ conversacionId: c6, autor: "clienta", creadoEn: m6 }, c);
      await fijarMarcas(
        c6,
        { ultimo_mensaje_en: m6, ultimo_autor: "clienta", esperando_desde: m6, tienda_sin_leer_desde: m6 },
        c,
      );

      const v = await violacionesChat(c);
      const de = (conv: string) => v.filter((x) => x.clave === conv).map((x) => x.invariante);
      expect(de(bien)).toEqual([]);
      expect(de(c1)).toContain("C1");
      expect(de(c2)).toContain("C2");
      expect(de(c3)).toContain("C3");
      expect(de(c4)).toContain("C4");
      expect(de(c5)).toEqual(["C5"]);
      expect(de(c6)).toEqual(["C6"]);
    });
  }, 60_000);
});
```

- [ ] **Step 3: Verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-conservacion.test.ts
```

Esperado: FALLA al cargar: `violacionesChat` no existe en `tests/helpers/invariantes.ts` (y, una vez que exista, los casos 1 a 11 fallan porque el `jsonb` no trae las llaves `chat_*`).

- [ ] **Step 4: Las invariantes C1 a C6**

Crear `saskesita/supabase/snippets/invariantes_chat.sql`:

```sql
-- Invariantes C1–C6 del chat (diseño 15.3; 0053). SOLO LECTURA.
-- Debe salir VACÍO. Cada fila es una conversación que rompe una regla: invariante, clave (el id de
-- la conversación) y detalle (con el id del mensaje cuando aplica). Quien la corre en una base
-- compartida filtra por sus conversaciones.
-- Va aparte de invariantes_pedido_confiable.sql: esa huella está fijada (prod/0036/ORIGEN.txt) y
-- fallaría en una base sin la 0053. La leen tests/helpers/invariantes.ts (violacionesChat) y la
-- simulación del mes (invariantesDelDia).
-- C1: un mensaje sin texto y sin fotos.
select 'C1'::text as invariante, m.conversacion_id::text as clave,
       'mensaje ' || m.id || ' sin texto y sin fotos' as detalle
  from public.mensajes m
 where m.texto = ''
   and not exists (select 1 from public.mensajes_fotos f where f.mensaje_id = m.id)
union all
-- C2: más de 50 fotos vivas en una conversación.
select 'C2', c.id::text, public._chat_fotos_vivas(c.id) || ' fotos vivas (tope 50)'
  from public.conversaciones c
 where public._chat_fotos_vivas(c.id) > 50
union all
-- C3: ultimo_mensaje_en o ultimo_autor distintos de los del último mensaje.
select 'C3', c.id::text,
       format('ultimo_mensaje_en %s y ultimo_autor %s; el último mensaje (%s) es de %s, de %s',
              c.ultimo_mensaje_en, c.ultimo_autor, u.id, u.autor, u.creado_en)
  from public.conversaciones c
  left join lateral (select m.id, m.autor, m.creado_en
                       from public.mensajes m
                      where m.conversacion_id = c.id
                      order by m.id desc
                      limit 1) u on true
 where c.ultimo_mensaje_en is distinct from u.creado_en
    or c.ultimo_autor is distinct from u.autor
union all
-- C4: lo «sin leer» de la tienda no es el que da _chat_sin_leer_desde.
select 'C4', c.id::text,
       format('tienda_sin_leer_desde %s; debería ser %s', c.tienda_sin_leer_desde,
              public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta))
  from public.conversaciones c
 where c.tienda_sin_leer_desde is distinct from public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta)
union all
-- C4: lo mismo del lado de la clienta.
select 'C4', c.id::text,
       format('clienta_sin_leer_desde %s; debería ser %s', c.clienta_sin_leer_desde,
              public._chat_sin_leer_desde(c.id, 'tienda', c.clienta_leyo_hasta))
  from public.conversaciones c
 where c.clienta_sin_leer_desde is distinct from public._chat_sin_leer_desde(c.id, 'tienda', c.clienta_leyo_hasta)
union all
-- C5: «sin contestar» con la conversación resuelta, con el último mensaje de la tienda o sin un
-- mensaje de la clienta de esa misma hora.
select 'C5', c.id::text,
       format('esperando_desde %s con estado %s y el último mensaje de %s', c.esperando_desde, c.estado, u.autor)
  from public.conversaciones c
  left join lateral (select m.autor
                       from public.mensajes m
                      where m.conversacion_id = c.id
                      order by m.id desc
                      limit 1) u on true
 where c.esperando_desde is not null
   and (c.estado <> 'abierta'
        or u.autor is distinct from 'clienta'
        or not exists (select 1 from public.mensajes m
                        where m.conversacion_id = c.id and m.autor = 'clienta'
                          and m.creado_en = c.esperando_desde))
union all
-- C6: un mensaje de más de 12 meses (dos días de holgura: el mantenimiento corre una vez al día).
select 'C6', m.conversacion_id::text, 'mensaje ' || m.id || ' del ' || m.creado_en || ' (más de 12 meses)'
  from public.mensajes m
 where m.creado_en < now() - interval '12 months 2 days'
order by 1, 2;
```

Al final de `saskesita/tests/helpers/invariantes.ts`, después del `}` que cierra `violacionesInvariantes`:

```ts

/** C1 a C6 del chat (diseño 15.3; supabase/snippets/invariantes_chat.sql). */
export const SQL_INVARIANTES_CHAT = readFileSync(resolve(process.cwd(), "supabase/snippets/invariantes_chat.sql"), "utf8");

/** C1 a C6 (diseño 15.3) en toda la base. `clave` es siempre el id de la conversación. */
export async function violacionesChat(c?: Client): Promise<Violacion[]> {
  const propia = !c;
  const cx = c ?? new Client({ connectionString: DB_URL });
  if (propia) await cx.connect();
  try {
    return (await cx.query<Violacion>(SQL_INVARIANTES_CHAT)).rows;
  } finally {
    if (propia) await cx.end();
  }
}
```

- [ ] **Step 5: La prueba de las purgas, con el chat (que falla)**

En `saskesita/tests/integracion/mantenimiento-purgas.test.ts`:

1. Después de la línea `` * - `rate_limits`: las ventanas de más de 1 día.`` va la línea:
   ```ts
    * - chat (0053): los mensajes a los 12 meses, las fotos sin mandar a las 24 h y las conversaciones vacías a los 7 días.
   ```
2. Inmediatamente antes de la línea `      const r = await mantenimiento(c);`:
   ```ts
         // 0053 (chat): un mensaje a cada lado de los 12 meses, una foto sin mandar a cada lado de las 24 h y
         // una conversación vacía a cada lado de los 7 días.
         const { rows: conv } = await c.query<{ id: string }>(
           `insert into public.conversaciones (pedido_id, creada_en) values ($1, ${hace("13 months")}) returning id`,
           [p.id],
         );
         const charla = conv[0].id;
         const mensaje = async (intervalo: string) =>
           (
             await c.query<{ id: string }>(
               `insert into public.mensajes (conversacion_id, autor, texto, creado_en)
                values ($1, 'clienta', 'QA purga', ${hace(intervalo)})
                returning id`,
               [charla],
             )
           ).rows[0].id;
         const msjViejo = await mensaje("12 months 1 day");
         const msjNuevo = await mensaje("12 months -1 day");
         const foto = async (horas: string) =>
           (
             await c.query<{ id: string }>(
               `insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por, subida_en)
                values ($1, $2 || '/' || gen_random_uuid()::text || '.jpg', 'image/jpeg', 5242880, 'clienta', ${hace(horas)})
                returning id`,
               [charla, charla],
             )
           ).rows[0].id;
         const fotoVieja = await foto("25 hours");
         const fotoNueva = await foto("23 hours");
         const vacia = async (dias: string) => {
           const { rows: cl } = await c.query<{ id: string }>(
             "insert into public.clientes (nombre, email) values ('QA purga chat', $1) returning id",
             [`${MARCA}-purga-chat-${dias.replace(" ", "-")}@saskesita.test`],
           );
           return (
             await c.query<{ id: string }>(
               `insert into public.conversaciones (cliente_id, creada_en) values ($1, ${hace(dias)}) returning id`,
               [cl[0].id],
             )
           ).rows[0].id;
         };
         const vaciaVieja = await vacia("8 days");
         const vaciaNueva = await vacia("6 days");

   ```
3. Las dos líneas
   ```ts
           rate_limits_borrados: 1,
         });
   ```
   pasan a:
   ```ts
           rate_limits_borrados: 1,
           chat_mensajes: 1,
           chat_fotos: 0,
           chat_fotos_pendientes: 1,
           chat_conversaciones: 0,
           chat_vacias: 1,
           chat_recalculadas: 1,
         });
   ```
4. Después de la línea ``      expect(await existe(c, "public.rate_limits", "clave", `${MARCA}:nuevo`)).toBe(true);``:
   ```ts
         expect(await existe(c, "public.mensajes", "id", msjViejo)).toBe(false);
         expect(await existe(c, "public.mensajes", "id", msjNuevo)).toBe(true);
         expect(await existe(c, "public.mensajes_fotos", "id", fotoVieja)).toBe(false);
         expect(await existe(c, "public.mensajes_fotos", "id", fotoNueva)).toBe(true);
         expect(await existe(c, "public.conversaciones", "id", vaciaVieja)).toBe(false);
         expect(await existe(c, "public.conversaciones", "id", vaciaNueva)).toBe(true);
         expect(await existe(c, "public.conversaciones", "id", charla)).toBe(true);
   ```
5. Las dos líneas
   ```ts
           rate_limits_borrados: 0,
         });
   ```
   pasan a:
   ```ts
           rate_limits_borrados: 0,
           chat_mensajes: 0,
           chat_fotos: 0,
           chat_fotos_pendientes: 0,
           chat_conversaciones: 0,
           chat_vacias: 0,
           chat_recalculadas: 0,
         });
   ```

Correr `npx vitest run --project integracion tests/integracion/mantenimiento-purgas.test.ts`. Esperado: FAIL en el primer `toEqual` (faltan las seis llaves `chat_*`).

- [ ] **Step 6: Escribir §8 en la 0053**

En `saskesita/supabase/migrations/0053_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, insertar (con una línea en blanco al final):

```sql
-- ── §8 · mantenimiento_diario
-- Copiada completa de la 0046 (0046_checkout_precios_saldo.sql:1026-1090). 0053: el bloque del chat
-- (diseño 12, literal) va AL PRINCIPIO, por el orden de los candados: _chat_registrar_mensaje bloquea
-- la conversación y luego consume rate_limits; si aquí se borrara antes rate_limits y después se
-- esperara una conversación, cada uno esperaría al otro. El jsonb suma sus seis contadores al final.
create or replace function public.mantenimiento_diario()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigos int; v_accesos int; v_avisos int; v_disparos int; v_clabes int; v_cron int;
  v_saldos int; v_avisame int; v_rate int;  -- 0046
  v_corte timestamptz := now() - interval '12 months';  -- 0053
  v_conv uuid[];
  v_chat_mensajes int; v_chat_fotos int; v_chat_pendientes int;
  v_chat_conversaciones int; v_chat_vacias int; v_chat_recalculadas int;
begin
  -- 0053 (diseño 12): cada mensaje se borra con sus fotos 12 meses después de mandado.
  -- 1) Fotos de los mensajes vencidos (primero, para contarlas) y los mensajes.
  delete from public.mensajes_fotos f
   using public.mensajes m
   where f.mensaje_id = m.id and m.creado_en < v_corte;
  get diagnostics v_chat_fotos = row_count;

  with borrados as (
    delete from public.mensajes m where m.creado_en < v_corte
    returning m.conversacion_id)
  select count(*), coalesce(array_agg(distinct b.conversacion_id), '{}')
    into v_chat_mensajes, v_conv
    from borrados b;

  -- 2) Candado en su propia sentencia: las que perdieron mensajes y las vacías viejas.
  perform 1 from public.conversaciones c
   where c.id = any (v_conv)
      or (c.ultimo_mensaje_en is null and c.creada_en < now() - interval '7 days')
   order by c.id
   for update;

  -- 3) Fotos autorizadas (confirmadas o no) y no mandadas en 24 h.
  delete from public.mensajes_fotos
   where mensaje_id is null and subida_en < now() - interval '24 hours';
  get diagnostics v_chat_pendientes = row_count;

  -- 4) Se quedaron sin mensajes. Una foto recién subida (< 24 h) la salva hoy.
  delete from public.conversaciones c
   where c.id = any (v_conv)
     and not exists (select 1 from public.mensajes m where m.conversacion_id = c.id)
     and not exists (select 1 from public.mensajes_fotos f where f.conversacion_id = c.id);
  get diagnostics v_chat_conversaciones = row_count;

  -- 5) Vacías de más de 7 días: las que dejó una foto sin mensaje o un «Escribirle a la clienta»
  --    que no se mandó (y las del paso 4 que salvó una foto en otra corrida).
  delete from public.conversaciones c
   where c.ultimo_mensaje_en is null and c.creada_en < now() - interval '7 days'
     and not exists (select 1 from public.mensajes m where m.conversacion_id = c.id)
     and not exists (select 1 from public.mensajes_fotos f where f.conversacion_id = c.id);
  get diagnostics v_chat_vacias = row_count;

  -- 6) Las que siguen: se recalculan las marcas que apuntaban a un mensaje borrado (6.2).
  update public.conversaciones c
     set (ultimo_mensaje_en, ultimo_autor) =
           (select m.creado_en, m.autor from public.mensajes m
             where m.conversacion_id = c.id order by m.id desc limit 1),
         esperando_desde = case when c.esperando_desde is not null then
           (select min(m.creado_en) from public.mensajes m
             where m.conversacion_id = c.id and m.autor = 'clienta'
               and m.creado_en >= c.esperando_desde) end,
         tienda_sin_leer_desde  = public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta),
         clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda',  c.clienta_leyo_hasta)
   where c.id = any (v_conv);
  get diagnostics v_chat_recalculadas = row_count;

  delete from public.codigos_acceso where creado_en < now() - interval '30 days';
  get diagnostics v_codigos = row_count;

  -- Los accesos con comprobantes que los citan se quedan (fk de comprobantes.acceso_id).
  delete from public.pedido_accesos a
   where a.expira_en < now() - interval '180 days'
     and not exists (select 1 from public.comprobantes c where c.acceso_id = a.id);
  get diagnostics v_accesos = row_count;

  delete from public.avisos av
   where (av.enviado_en < now() - interval '180 days' or av.descartado_en < now() - interval '180 days')
     and not exists (select 1 from public.pedido_accesos a where a.aviso_id = av.id);
  get diagnostics v_avisos = row_count;

  delete from public.avisos_disparos where creado_en < now() - interval '7 days';
  get diagnostics v_disparos = row_count;

  -- CLABE: 60 días después de transferir, salvo que se haya reabierto (ya no estaría en 'transferido').
  update public.compensacion_cuentas cc set clabe = null, purgada_en = now()
    from public.compensaciones c
   where c.id = cc.compensacion_id and cc.purgada_en is null
     and c.estado = 'transferido' and c.transferido_en < now() - interval '60 days';
  get diagnostics v_clabes = row_count;

  -- pg_cron no limpia su historial y la base Free es de 500 MB.
  delete from cron.job_run_details where end_time < now() - interval '14 days';
  get diagnostics v_cron = row_count;

  -- 0046 (FX-02): el saldo vencido deja de estar 'disponible'. Vence al final
  -- del día de expira_en en hora del Centro (D11); crear_pedido ya no lo toma.
  update public.saldos_a_favor set estado = 'expirado'
   where estado = 'disponible' and expira_en is not null
     and expira_en < (now() at time zone 'America/Mexico_City')::date;
  get diagnostics v_saldos = row_count;

  -- 0046 (E/P-12): «Avísame» avisado hace más de 90 días, o pendiente desde hace más de 12 meses.
  delete from public.avisame
   where avisado_en < now() - interval '90 days'
      or (avisado_en is null and creado_en < now() - interval '12 months');
  get diagnostics v_avisame = row_count;

  -- 0046 (E/P-12): ventanas de rate_limits de más de 1 día (la más larga en uso es de 1 día).
  delete from public.rate_limits where ventana_inicio < now() - interval '1 day';
  get diagnostics v_rate = row_count;

  -- shortcut: comprobantes y comprobantes de reembolso no se purgan; se agrega cuando el abogado
  -- y el contador fijen la conservación (§3.7, p. ej. 10 años por el art. 49 del Código de Comercio).
  return jsonb_build_object('codigos', v_codigos, 'accesos', v_accesos, 'avisos', v_avisos,
           'disparos', v_disparos, 'clabes', v_clabes, 'cron_detalles', v_cron,
           'saldos_expirados', v_saldos,                                      -- 0046
           'avisame_borrados', v_avisame, 'rate_limits_borrados', v_rate,     -- 0046
           'tamano_cron_detalles', pg_size_pretty(pg_total_relation_size('cron.job_run_details')),
           'chat_mensajes', v_chat_mensajes, 'chat_fotos', v_chat_fotos,                       -- 0053
           'chat_fotos_pendientes', v_chat_pendientes, 'chat_conversaciones', v_chat_conversaciones,
           'chat_vacias', v_chat_vacias, 'chat_recalculadas', v_chat_recalculadas);
end;
$$;
revoke all on function public.mantenimiento_diario() from public, anon, authenticated, service_role;
```

Todo lo que sigue al bloque del chat es el cuerpo de la 0046 (`0046:1036-1082`), letra por letra; solo cambia el `return` (`0046:1083-1087`), que suma sus seis llaves al final. La guarda de la 0053 sigue pasando: el cuerpo sigue conteniendo `rate_limits`.

- [ ] **Step 7: Aplicarla dos veces (G9)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select p.prosecdef || '|' || p.provolatile || '|' || coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public.mantenimiento_diario()'::regprocedure"
```

Esperado: `COMMIT` dos veces; `true|v|` con un `proacl` que solo nombra a `postgres`.

- [ ] **Step 8: Verlas pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-conservacion.test.ts tests/integracion/mantenimiento-purgas.test.ts tests/integracion/saldo-vencido.test.ts tests/integracion/jobs-cron.test.ts tests/integracion/runbook-0046.test.ts
npx tsc --noEmit
npx eslint tests/integracion/chat-conservacion.test.ts tests/integracion/mantenimiento-purgas.test.ts tests/helpers/invariantes.ts
```

Esperado: todo en verde (en `chat-conservacion.test.ts`, 13 casos: 1 de la Tarea 1, 11 del mantenimiento y 1 de las invariantes). `runbook-0046.test.ts` ya tolera `mantenimiento_diario`: su `redefinidasDespues` encuentra la 0053 (diseño 16.10).

- [ ] **Step 9: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/supabase/snippets/invariantes_chat.sql saskesita/tests/helpers/invariantes.ts saskesita/tests/integracion/chat-conservacion.test.ts saskesita/tests/integracion/mantenimiento-purgas.test.ts
git commit -m "$(cat <<'EOF'
feat(0053): mantenimiento_diario borra el chat de 12 meses (§8) e invariantes C1 a C6

El bloque del chat va primero, por los candados: mensajes y sus fotos de más de
12 meses, fotos sin mandar de 24 h, conversaciones que se quedan sin nada y
marcas recalculadas. Seis contadores nuevos en el jsonb. invariantes_chat.sql
y violacionesChat para las pruebas y la simulación.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: `tareas_hoy` (§9), el permiso, la cola y su tarjeta

**Files:**
- Modify: `saskesita/supabase/migrations/0053_chat.sql`: la sección va inmediatamente antes de la línea `-- ── Cierre` (la inserta el script del Step 6).
- Modify: `saskesita/src/lib/auth/permisos.ts`: antes de `  | "seguridad";` y antes de `  seguridad: ["administradora"],`.
- Modify: `saskesita/src/lib/hoy/tareas.ts`: después de `  | "comprobantes"`; la línea `  caso: "pedido" | "producto";`; después de la entrada `comprobantes` de `COLAS` (ancla `    href: "/panel/validacion-pagos/rapida",` + `    caso: "pedido",` + `  },`); después de la línea `  { clave: "comprobantes", titulo: "Comprobantes por revisar", accion: "Revisar", colas: ["comprobantes"] },`.
- Modify: `saskesita/tests/unit/hoy-tareas.test.ts`: después de `      "comprobantes",` (la lista que sigue a `    expect(colasVisibles("auxiliar")).toEqual([`) y después de `    expect(colasVisibles("almacen")).toEqual(["stock_bajo", "avisame"]);` + `  });`.
- Modify: `saskesita/tests/integracion/tareas-hoy.test.ts`: un `it` nuevo antes del `});` final.
- Modify: `saskesita/tests/integracion/tareas-hoy-colas.test.ts`: un `it` nuevo antes del `});` final.
- Modify: `saskesita/tests/integracion/tareas-hoy-rendimiento.test.ts`: el comentario (después de ` * llamadas tras calentar. Se SALTA sin Supabase local.`), la siembra antes de `      await c.query("set local session_replication_role = origin");` y la revisión después de `      expect(cuantos("cancelaciones_clienta"), "cancelaciones").toBeGreaterThanOrEqual(100);`.
- Modify: `saskesita/tests/integracion/runbook-0051.test.ts` (D9): `import { readFileSync } from "node:fs";`; después de la línea `const huellas = (sql: string) => …`; la línea `    expect(await consultaPg(sql)).toEqual([]);` y dos `expect((await c.query(sql)).rows).toEqual([` del caso «3 · huella».
- Test: los cinco archivos de prueba de arriba.

**Interfaces:**
- Consumes: la definición vigente de `tareas_hoy` (`0051_buscador_panel.sql:356-666`, G1); `public.conversaciones.esperando_desde` (P1·T1); `tareas`, `de`, `total`, `subio`, `jefa`, `aux` y `almacen` de las pruebas de «Hoy»; `definicion`, `nombreDe`, `huellas` y `cuerpo` de `runbook-0051.test.ts`.
- Produces: la función 27, redefinida (definer, stable; `authenticated` y `service_role`), con `mensajes_sin_contestar` en el orden 2 (D8); `Seccion` con `"mensajes"` y `PERMISOS_POR_SECCION.mensajes = ["administradora", "auxiliar"]` (los usa P4·T1); `ClaveCola` con `"mensajes_sin_contestar"`, `DefCola.caso` con `"conversacion"`, la entrada de `COLAS` y la de `TARJETAS` (P4·T8 arregla `textoCaso`).

- [ ] **Step 1: Confirmar la definición vigente (G1) y el rango que se copia (P2-3)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
grep -n "function public.tareas_hoy(" supabase/migrations/00*.sql | tail -1
# Esperado: supabase/migrations/0051_buscador_panel.sql:356:create or replace function public.tareas_hoy()
sed -n '666p' supabase/migrations/0051_buscador_panel.sql
# Esperado: grant execute on function public.tareas_hoy() to authenticated;
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select md5(prosrc) from pg_proc where oid = 'public.tareas_hoy()'::regprocedure"
# Esperado: cbc2fd2f26a5c01cc76e0f0d350ef5ae
```

Si algo no da lo esperado, **detente** (G1 y P2-3).

- [ ] **Step 2: La prueba unitaria que falla**

En `saskesita/tests/unit/hoy-tareas.test.ts`:

1. Dentro de la lista que sigue a `    expect(colasVisibles("auxiliar")).toEqual([`, después de la línea `      "comprobantes",`, va la línea:
   ```ts
         "mensajes_sin_contestar",
   ```
2. Después de las dos líneas
   ```ts
       expect(colasVisibles("almacen")).toEqual(["stock_bajo", "avisame"]);
     });
   ```
   va:
   ```ts

     it("Mensajes sin contestar (0053, D8): segunda tarjeta y segunda cola; la sección es de la administradora y la auxiliar", () => {
       expect(TARJETAS[1]).toEqual({
         clave: "mensajes",
         titulo: "Mensajes sin contestar",
         accion: "Ver",
         colas: ["mensajes_sin_contestar"],
       });
       expect(TODAS.slice(0, 2)).toEqual(["comprobantes", "mensajes_sin_contestar"]);
       expect(COLAS.mensajes_sin_contestar).toMatchObject({
         seccion: "mensajes",
         href: "/panel/mensajes?filtro=sin_contestar",
         caso: "conversacion",
       });
       expect(COLAS.mensajes_sin_contestar.parte(3)).toBe("3 sin contestar");
       expect(PERMISOS_POR_SECCION.mensajes).toEqual(["administradora", "auxiliar"]);
     });
   ```

Correr `npx vitest run --project unit tests/unit/hoy-tareas.test.ts`. Esperado: FAIL en «colasVisibles sigue PERMISOS_POR_SECCION» (falta `mensajes_sin_contestar` en la lista de la auxiliar) y en la prueba nueva (`TARJETAS[1]` es «Pagos tardíos por decidir»).

- [ ] **Step 3: Las pruebas de integración que fallan**

1. En `saskesita/tests/integracion/tareas-hoy.test.ts`, las cuatro líneas finales
   ```ts
         expect((await tareas(c, almacen.userId)).resumen).toBeNull();
       });
     }, 60_000);
   });
   ```
   pasan a:
   ```ts
         expect((await tareas(c, almacen.userId)).resumen).toBeNull();
       });
     }, 60_000);

     it("mensajes sin contestar (0053): ámbar a las 24 h y rojo a las 48 h; el caso más viejo sin nombre ni teléfono; el almacén no la ve", async () => {
       await enTransaccion(async (c) => {
         await c.query("set transaction isolation level repeatable read");
         const antes = await tareas(c, aux.userId);
         const conversaciones: string[] = [];
         for (const horas of [1, 30, 50]) {
           const { rows: cl } = await c.query<{ id: string }>(
             "insert into public.clientes (nombre, email) values ('QA Hoy', $1) returning id",
             [`${MARCA}-hoy-chat-${horas}@saskesita.test`],
           );
           const { rows } = await c.query<{ id: string }>(
             `insert into public.conversaciones (cliente_id, esperando_desde, ultimo_mensaje_en, ultimo_autor)
              values ($1, now() - make_interval(hours => $2), now() - make_interval(hours => $2), 'clienta')
              returning id`,
             [cl[0].id, horas],
           );
           conversaciones.push(rows[0].id);
         }
         const despues = await tareas(c, aux.userId);
         expect(subio(antes, despues, "mensajes_sin_contestar")).toEqual({ total: 3, rojos: 1, ambar: 1 });
         const caso = de(despues, "mensajes_sin_contestar")!.caso!;
         if (total(antes, "mensajes_sin_contestar") === 0) expect(caso.id).toBe(conversaciones[2]);
         expect(caso).toMatchObject({ etiqueta: null, vence: null, telefono: null });
         expect(total(await tareas(c, jefa.userId), "mensajes_sin_contestar")).toBe(total(despues, "mensajes_sin_contestar"));
         expect(de(await tareas(c, almacen.userId), "mensajes_sin_contestar")).toBeUndefined();
       });
     }, 60_000);
   });
   ```
2. En `saskesita/tests/integracion/tareas-hoy-colas.test.ts`, las tres líneas finales
   ```ts
         expect(de(await tareas(c, aux.userId), "stock_bajo")).toBeUndefined();
       });
     }, 60_000);
   });
   ```
   pasan a:
   ```ts
         expect(de(await tareas(c, aux.userId), "stock_bajo")).toBeUndefined();
       });
     }, 60_000);

     it("mensajes sin contestar (0053): cuenta la que espera respuesta; la contestada, la que solo está sin leer y la resuelta no", async () => {
       await enTransaccion(async (c) => {
         await c.query("set transaction isolation level repeatable read");
         const antes = await tareas(c, jefa.userId);
         const antesAux = await tareas(c, aux.userId);
         const sembrar = async (
           sufijo: string,
           o: { esperando: string | null; sinLeer: string | null; estado: "abierta" | "resuelta"; autor: "clienta" | "tienda" },
         ) => {
           const { rows: cl } = await c.query<{ id: string }>(
             "insert into public.clientes (nombre, email) values ('QA Hoy', $1) returning id",
             [`${MARCA}-colas-chat-${sufijo}@saskesita.test`],
           );
           await c.query(
             `insert into public.conversaciones (cliente_id, estado, esperando_desde, tienda_sin_leer_desde,
                                                 ultimo_mensaje_en, ultimo_autor)
              values ($1, $2, $3::timestamptz, $4::timestamptz, now(), $5)`,
             [cl[0].id, o.estado, o.esperando, o.sinLeer, o.autor],
           );
         };
         await sembrar("espera", { esperando: hace(2), sinLeer: hace(2), estado: "abierta", autor: "clienta" }); // cuenta
         await sembrar("contestada", { esperando: null, sinLeer: null, estado: "abierta", autor: "tienda" });
         await sembrar("sin-leer", { esperando: null, sinLeer: hace(3), estado: "abierta", autor: "tienda" }); // contestó sin leer
         await sembrar("resuelta", { esperando: null, sinLeer: null, estado: "resuelta", autor: "clienta" });

         expect(subio(antes, await tareas(c, jefa.userId), "mensajes_sin_contestar")).toEqual({ total: 1, rojos: 0, ambar: 0 });
         expect(subio(antesAux, await tareas(c, aux.userId), "mensajes_sin_contestar").total).toBe(1);
         expect(de(await tareas(c, almacen.userId), "mensajes_sin_contestar")).toBeUndefined();
       });
     }, 60_000);
   });
   ```
3. En `saskesita/tests/integracion/tareas-hoy-rendimiento.test.ts`:
   - después de la línea ` * llamadas tras calentar. Se SALTA sin Supabase local.` va la línea:
     ```ts
      * 0053 (chat): también 200 conversaciones sin contestar (la cola mensajes_sin_contestar).
     ```
   - inmediatamente antes de la línea `      await c.query("set local session_replication_role = origin");`:
     ```ts
           // 0053: 200 conversaciones sin contestar, una por pedido, con su espera escalonada.
           await c.query(
             `insert into public.conversaciones (pedido_id, esperando_desde, ultimo_mensaje_en, ultimo_autor)
              select x.id, now() - make_interval(hours => x.rn::int), now(), 'clienta'
                from (select id, row_number() over (order by numero) as rn
                        from public.pedidos where numero like $1 || '-perf-%') x
               where x.rn <= 200`,
             [MARCA],
           );
     ```
   - después de la línea `      expect(cuantos("cancelaciones_clienta"), "cancelaciones").toBeGreaterThanOrEqual(100);`:
     ```ts
           expect(cuantos("mensajes_sin_contestar"), "mensajes sin contestar").toBeGreaterThanOrEqual(200);
     ```

Correr:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/tareas-hoy.test.ts tests/integracion/tareas-hoy-colas.test.ts tests/integracion/tareas-hoy-rendimiento.test.ts
```

Esperado: FALLAN los dos casos nuevos (la cola `mensajes_sin_contestar` no existe: `subio` da `NaN`) y el de rendimiento (`cuantos("mensajes_sin_contestar")` da 0). El resto, en verde.

- [ ] **Step 4: El permiso**

En `saskesita/src/lib/auth/permisos.ts`:
- inmediatamente antes de la línea `  | "seguridad";` va `  | "mensajes"`;
- inmediatamente antes de la línea `  seguridad: ["administradora"],` va `  mensajes: ["administradora", "auxiliar"],`.

- [ ] **Step 5: La cola y la tarjeta**

En `saskesita/src/lib/hoy/tareas.ts`:
1. Inmediatamente después de la línea `  | "comprobantes"` va `  | "mensajes_sin_contestar"`.
2. La línea `  caso: "pedido" | "producto";` pasa a `  caso: "pedido" | "producto" | "conversacion";`.
3. Inmediatamente después de las líneas
   ```ts
       href: "/panel/validacion-pagos/rapida",
       caso: "pedido",
     },
   ```
   va:
   ```ts
     mensajes_sin_contestar: {
       seccion: "mensajes",
       parte: (n) => `${n} sin contestar`,
       href: "/panel/mensajes?filtro=sin_contestar",
       caso: "conversacion",
     },
   ```
4. Inmediatamente después de la línea `  { clave: "comprobantes", titulo: "Comprobantes por revisar", accion: "Revisar", colas: ["comprobantes"] },` va:
   ```ts
     { clave: "mensajes", titulo: "Mensajes sin contestar", accion: "Ver", colas: ["mensajes_sin_contestar"] },
   ```

`textoCaso` no cambia: es de P4·T8 (5.10). Correr `npx vitest run --project unit tests/unit/hoy-tareas.test.ts`. Esperado: en verde.

- [ ] **Step 6: Escribir §9 en la 0053 (copia de la 0051 con tres cambios)**

`tareas_hoy` son 311 líneas: se copian de `0051_buscador_panel.sql:356-666` con `sed`/`node`, no a mano (P2-3), y el script aplica tres reemplazos exactos; cada uno debe salir una sola vez o el script se detiene. Desde `saskesita/`:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";

const lineas = readFileSync("supabase/migrations/0051_buscador_panel.sql", "utf8").split("\n");
let bloque = lineas.slice(355, 666).join("\n"); // líneas 356 a 666
if (!bloque.startsWith("create or replace function public.tareas_hoy()\n")) throw new Error("La 356 no es tareas_hoy");
if (!bloque.endsWith("grant execute on function public.tareas_hoy() to authenticated;")) throw new Error("La 666 no es su grant");

const PERMISOS_0051 = `      (1,  'comprobantes',          '{administradora,auxiliar}'::public.rol_admin[]),
      (2,  'pagos_tardios',         '{administradora,auxiliar}'),
      (3,  'cancelaciones_clienta', '{administradora,auxiliar}'),
      (4,  'contra_entrega',        '{administradora,auxiliar}'),
      (5,  'por_preparar',          '{administradora,auxiliar}'),
      (6,  'sin_guia',              '{administradora,auxiliar}'),
      (7,  'pagos_de_mas',          '{administradora}'),
      (8,  'reembolsos',            '{administradora}'),
      (9,  'reclamaciones',         '{administradora}'),
      (10, 'devoluciones',          '{administradora}'),
      (11, 'retrasos',              '{administradora}'),
      (12, 'esperando_eleccion',    '{administradora}'),
      (13, 'cierres_hoy',           '{administradora,auxiliar}'),
      (14, 'liquidaciones',         '{administradora,auxiliar}'),
      (15, 'preventas_atrasadas',   '{administradora,auxiliar}'),
      (16, 'avisos_sin_entregar',   '{administradora}'),
      (17, 'preventas_sin_pieza',   '{administradora,auxiliar}'),  -- 0049 (T12, 3; revisión)
      (18, 'esperando_hoy',         '{administradora,auxiliar}'),
      (19, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (20, 'sin_foto',              '{administradora}'),
      (21, 'sin_pais',              '{administradora}'),
      (22, 'preventas_sin_fecha',   '{administradora}'),
      (23, 'stock_bajo',            '{administradora,almacen}')`;
const PERMISOS_0053 = `      (1,  'comprobantes',          '{administradora,auxiliar}'::public.rol_admin[]),
      (2,  'mensajes_sin_contestar', '{administradora,auxiliar}'),  -- 0053 (D8): la segunda tarjeta de «Hoy»
      (3,  'pagos_tardios',         '{administradora,auxiliar}'),
      (4,  'cancelaciones_clienta', '{administradora,auxiliar}'),
      (5,  'contra_entrega',        '{administradora,auxiliar}'),
      (6,  'por_preparar',          '{administradora,auxiliar}'),
      (7,  'sin_guia',              '{administradora,auxiliar}'),
      (8,  'pagos_de_mas',          '{administradora}'),
      (9,  'reembolsos',            '{administradora}'),
      (10, 'reclamaciones',         '{administradora}'),
      (11, 'devoluciones',          '{administradora}'),
      (12, 'retrasos',              '{administradora}'),
      (13, 'esperando_eleccion',    '{administradora}'),
      (14, 'cierres_hoy',           '{administradora,auxiliar}'),
      (15, 'liquidaciones',         '{administradora,auxiliar}'),
      (16, 'preventas_atrasadas',   '{administradora,auxiliar}'),
      (17, 'avisos_sin_entregar',   '{administradora}'),
      (18, 'preventas_sin_pieza',   '{administradora,auxiliar}'),  -- 0049 (T12, 3; revisión)
      (19, 'esperando_hoy',         '{administradora,auxiliar}'),
      (20, 'enviados_sin_entregar', '{administradora,auxiliar}'),
      (21, 'sin_foto',              '{administradora}'),
      (22, 'sin_pais',              '{administradora}'),
      (23, 'preventas_sin_fecha',   '{administradora}'),
      (24, 'stock_bajo',            '{administradora,almacen}')`;
const RAMA_ANCLA = `      from public.v_revisiones_por_revisar r
    union all
`;
const RAMA_0053 = `      from public.v_revisiones_por_revisar r
    union all
    -- 0053: mensajes sin contestar (diseño 11): el mismo semáforo que los comprobantes; sin nombre ni teléfono.
    select 'mensajes_sin_contestar', c.id, null, c.esperando_desde, null, null,
           case when c.esperando_desde < now() - interval '48 hours' then 'rojo'
                when c.esperando_desde < now() - interval '24 hours' then 'ambar' end,
           extract(epoch from c.esperando_desde)
      from public.conversaciones c
     where c.esperando_desde is not null
    union all
`;
const PERMISOS_FN_0051 = `revoke all on function public.tareas_hoy() from public, anon, authenticated;
grant execute on function public.tareas_hoy() to authenticated;`;
const PERMISOS_FN_0053 = `revoke all on function public.tareas_hoy() from public, anon, authenticated, service_role;
grant execute on function public.tareas_hoy() to authenticated, service_role;`;

for (const [de, a] of [
  [PERMISOS_0051, PERMISOS_0053],
  [RAMA_ANCLA, RAMA_0053],
  [PERMISOS_FN_0051, PERMISOS_FN_0053],
]) {
  const veces = bloque.split(de).length - 1;
  if (veces !== 1) throw new Error(`Se esperaba una vez «${de.slice(0, 60)}…» y salió ${veces}`);
  bloque = bloque.replace(de, () => a);
}

const seccion =
  "-- ── §9 · tareas_hoy\n" +
  "-- Copiada completa de la 0051 (0051_buscador_panel.sql:356-666). 0053: la cola mensajes_sin_contestar en el\n" +
  "-- orden 2 (D8; las de hoy del 2 al 23 pasan al 3 a 24, con su clave y sus roles), su rama en filas y los\n" +
  "-- permisos de G5 (los de hoy: authenticated y service_role).\n" +
  bloque +
  "\n\n";
const ruta = "supabase/migrations/0053_chat.sql";
const mig = readFileSync(ruta, "utf8");
if (mig.includes("-- ── §9 · tareas_hoy")) throw new Error("§9 ya está en la 0053");
const ancla = "\n-- ── Cierre\n";
if (mig.split(ancla).length !== 2) throw new Error("La línea -- ── Cierre no sale una sola vez");
writeFileSync(ruta, mig.replace(ancla, () => `\n${seccion}-- ── Cierre\n`));
console.log("§9 escrita");
NODE
```

Esperado: `§9 escrita`. Comprobar la diferencia con la 0051, que debe ser solo la de los tres reemplazos:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
diff <(sed -n '356,666p' supabase/migrations/0051_buscador_panel.sql) \
     <(awk '/^create or replace function public.tareas_hoy\(\)$/{p=1} p{print} /^grant execute on function public.tareas_hoy\(\) to authenticated, service_role;$/{p=0}' supabase/migrations/0053_chat.sql)
```

Esperado: la fila de `pagos_tardios` a `stock_bajo` renumeradas (22 renglones cambiados y uno nuevo, el 2), las 9 líneas de la rama nueva después de la de los comprobantes, y las dos líneas de permisos. Nada más.

- [ ] **Step 7: Aplicarla dos veces (G9)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select has_function_privilege('authenticated', 'public.tareas_hoy()', 'execute') || '|' || has_function_privilege('service_role', 'public.tareas_hoy()', 'execute') || '|' || has_function_privilege('anon', 'public.tareas_hoy()', 'execute') || '|' || (select provolatile from pg_proc where oid = 'public.tareas_hoy()'::regprocedure)"
```

Esperado: `COMMIT` dos veces; `true|true|false|s`.

- [ ] **Step 8: `runbook-0051.test.ts` tolera la `tareas_hoy` de la 0053 (D9)**

Correr primero `npx vitest run --project integracion tests/integracion/runbook-0051.test.ts`. Esperado: FAIL en «3 · la huella…»: la consulta da `[{ firma: "public.tareas_hoy()", problema: "otra definición" }]` en lugar de `[]`.

En `saskesita/tests/integracion/runbook-0051.test.ts`:
1. `import { readFileSync } from "node:fs";` pasa a `import { readdirSync, readFileSync } from "node:fs";`.
2. Después de la línea ``const huellas = (sql: string) => [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [m[1], m[2]]);``:
   ```ts
   const MIGRACIONES = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
   /**
    * D9 (contrato): las firmas de la huella que una migración posterior a la 0051 vuelve a definir (la 0053
    * redefine tareas_hoy). Copia de runbook-0046.test.ts:108-115, con la 0051 como corte.
    */
   function redefinidasDespues(firmas: string[]): string[] {
     const despues = readdirSync(MIGRACIONES)
       .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0051")
       .map((f) => readFileSync(MIGRACIONES + f, "utf8"));
     return firmas.filter((f) => despues.some((sql) => definicion(nombreDe(f)).test(sql))).sort();
   }
   ```
3. En el caso «3 · la huella por función es la del archivo de la 0051…», la línea
   ```ts
       expect(await consultaPg(sql)).toEqual([]);
   ```
   pasa a:
   ```ts
       // D9: en la pila, solo sale lo que una migración posterior redefine (la 0053: tareas_hoy).
       const despues = redefinidasDespues(esperadas.map(([f]) => f));
       expect((await consultaPg<{ firma: string }>(sql)).map((r) => r.firma)).toEqual(despues);
       const ajenas = (filas: { firma: string }[]) => filas.filter((f) => !despues.includes(f.firma));
   ```
4. En ese mismo caso, las dos líneas
   ```ts
         expect((await c.query(sql)).rows).toEqual([
           { firma: "public.pedidos_de_clienta_panel(uuid)", problema: "otra definición" },
   ```
   pasan a:
   ```ts
         expect(ajenas((await c.query(sql)).rows)).toEqual([
           { firma: "public.pedidos_de_clienta_panel(uuid)", problema: "otra definición" },
   ```
   y las dos líneas
   ```ts
         expect((await c.query(sql)).rows).toEqual([
           {
   ```
   (las del `buscar_pedidos_panel` con `search_path = public`) pasan a:
   ```ts
         expect(ajenas((await c.query(sql)).rows)).toEqual([
           {
   ```
   La tercera, la que aplica la `tareas_hoy` de la 0049, no cambia: sigue dando una sola fila.

- [ ] **Step 9: Verlas pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/hoy-tareas.test.ts tests/unit/menu-panel.test.ts
npx vitest run --project integracion tests/integracion/tareas-hoy.test.ts tests/integracion/tareas-hoy-colas.test.ts tests/integracion/tareas-hoy-rendimiento.test.ts tests/integracion/enviados-sin-entregar.test.ts tests/integracion/runbook-0051.test.ts tests/integracion/runbook-0049.test.ts tests/integracion/resumen-diario.test.ts
npx tsc --noEmit
npx eslint src/lib/auth/permisos.ts src/lib/hoy/tareas.ts tests/unit/hoy-tareas.test.ts tests/integracion/tareas-hoy.test.ts tests/integracion/tareas-hoy-colas.test.ts tests/integracion/tareas-hoy-rendimiento.test.ts tests/integracion/runbook-0051.test.ts
```

Esperado: todo en verde; `tsc` y `eslint` sin errores. (Entre esta tarea y P4·T8 el caso de la tarjeta nueva enlaza a productos: ninguna prueba lo abre, 5.10.)

- [ ] **Step 10: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/src/lib/auth/permisos.ts saskesita/src/lib/hoy/tareas.ts saskesita/tests/unit/hoy-tareas.test.ts saskesita/tests/integracion/tareas-hoy.test.ts saskesita/tests/integracion/tareas-hoy-colas.test.ts saskesita/tests/integracion/tareas-hoy-rendimiento.test.ts saskesita/tests/integracion/runbook-0051.test.ts
git commit -m "$(cat <<'EOF'
feat(0053): «Mensajes sin contestar» en Hoy (§9) y la sección mensajes

tareas_hoy suma la cola mensajes_sin_contestar en el orden 2 (D8), con el
semáforo de los comprobantes; la sección mensajes es de la administradora y
la auxiliar; COLAS y TARJETAS la ponen segunda. runbook-0051 tolera la
tareas_hoy redefinida (D9).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Reversa de la 0053

**Files:**
- Create: `saskesita/supabase/reversa/reversa-0053.sql`
- Create: `saskesita/tests/integracion/reversa-0053.test.ts`
- Modify: `saskesita/tests/helpers/reversas.ts`: después de la línea ` * 0051 redefine tareas_hoy (de la 0049, D3): se quita antes (sin0051).`; inmediatamente antes de la línea `/**` que precede a ` * Si la 0051 está aplicada (existe _enviados_sin_entregar o buscar_pedidos_panel),`; y después de la línea `export async function sin0051(c: Client): Promise<void> {`.
- Test: `reversa-0053.test.ts`; con `PRUEBA_ENCENDIDO=1`, `reversa-0045.test.ts` a `reversa-0052.test.ts` y los bloques «tras la reversa» de `runbook-0051.test.ts` y `runbook-0052.test.ts` (D10).

**Interfaces:**
- Consumes: los rangos literales `0039_avisame.sql:227-243` y `:245-288`, `0046_checkout_precios_saldo.sql:1026-1090` y `0051_buscador_panel.sql:356-666`; los md5 crudos de 5.4; `leerSql` y `sinTransaccion` (`tests/helpers/encendido-bd.ts`); `errorSql` y `enTransaccion`; `sembrarConversacion` y `sembrarMensaje` (P1); `insertarAviso` y `sembrarPedido`.
- Produces: `reversa-0053.sql` (G12); `antesDe0053` y `sin0053` (5.12, D24), con `sin0051` llamando primero a `sin0053` (D10). P6·T3 cambia el cuerpo de `antesDe0053` por `await sin0054(c);`.

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/integracion/reversa-0053.test.ts`:

```ts
/**
 * P2·T5 · reversa-0053.sql deja la base como estaba antes de la 0053 (diseño 16.6 y 16.10):
 * - se niega mientras la 0054 siga aplicada (_constancia_chat);
 * - descarta los avisos del chat que no han salido (ultimo_error = 'reversa_0053');
 * - devuelve _premisa_aviso y _render_aviso (0039), mantenimiento_diario (0046) y tareas_hoy (0051) con su
 *   texto literal, y quita las 22 funciones nuevas;
 * - quita las tablas, sus políticas y el depósito solo si están vacíos; si no, se quedan (con
 *   _mensajes_inmutables, que es la de su disparador).
 * Ciclo: reversa → H0; reversa otra vez → H0; 0053 → H1; 0053 otra vez → H1; reversa → H0, con el chat
 * vaciado DENTRO de la transacción. La forma de los archivos solo los lee: corre siempre. Lo demás quita y
 * redefine funciones y tablas: corre SOLA,
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0053.test.ts
 */
import { createHash } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { insertarAviso, sembrarPedido } from "../helpers/avisos-sql";
import { sembrarConversacion, sembrarMensaje } from "../helpers/chat";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { sin0053 } from "../helpers/reversas";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const REVERSA = leerSql("supabase/reversa/reversa-0053.sql");
const M0053 = leerSql("supabase/migrations/0053_chat.sql");

/** Las 22 que la reversa quita siempre, con la firma con la que las escribe su `drop`. */
const NUEVAS = [
  "_chat_texto(text)",
  "_chat_crear_conversacion(uuid, uuid)",
  "_chat_conversacion_clienta(text, text, uuid, boolean)",
  "_chat_fotos_vivas(uuid)",
  "_chat_sin_leer_desde(uuid, text, bigint)",
  "_chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint)",
  "mensajes_clienta(text, text, uuid, bigint, bigint)",
  "enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint)",
  "autorizar_foto_clienta(text, text, uuid, text, integer)",
  "registrar_foto_clienta(text, text, uuid, text, text)",
  "marcar_leida_clienta(text, text, uuid, bigint)",
  "foto_clienta(text, text, uuid, uuid)",
  "bandeja_mensajes_panel(text, text, integer)",
  "conversacion_panel(uuid, bigint, bigint)",
  "enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint)",
  "abrir_conversacion_panel(uuid, uuid)",
  "marcar_leida_panel(uuid, bigint)",
  "resolver_conversacion_panel(uuid)",
  "autorizar_foto_panel(uuid, text, integer)",
  "registrar_foto_panel(uuid, text, text)",
  "mensajes_de_pedido_panel(uuid, integer)",
  "fotos_mensajes_por_borrar(integer)",
];
const nombre = (firma: string) => firma.slice(0, firma.indexOf("("));
/** Las cuatro que la 0053 redefine: archivo, primera y última línea de su bloque, y el md5 crudo de 5.4. */
const DE_ANTES = [
  { firma: "public._premisa_aviso(public.avisos)", archivo: "0039_avisame.sql", desde: 227, hasta: 243, md5: "ea733be4cbc4f80b3bd3be7b4f940edb" },
  { firma: "public._render_aviso(public.avisos)", archivo: "0039_avisame.sql", desde: 245, hasta: 288, md5: "5c549105940d30c1104bbb980ab24d0a" },
  { firma: "public.mantenimiento_diario()", archivo: "0046_checkout_precios_saldo.sql", desde: 1026, hasta: 1090, md5: "8ba4aedf95b9f474779bd391948f4d3c" },
  { firma: "public.tareas_hoy()", archivo: "0051_buscador_panel.sql", desde: 356, hasta: 666, md5: "cbc2fd2f26a5c01cc76e0f0d350ef5ae" },
];
const TODAS = [...NUEVAS.map(nombre), "_mensajes_inmutables", ...DE_ANTES.map((d) => nombre(d.firma.slice("public.".length)))];

const lineas = (archivo: string, desde: number, hasta: number) =>
  leerSql(`supabase/migrations/${archivo}`).split("\n").slice(desde - 1, hasta).join("\n");
const md5 = (t: string) => createHash("md5").update(t).digest("hex");
const cuerpo = (bloque: string) => {
  const desde = bloque.indexOf("$$") + 2;
  return bloque.slice(desde, bloque.indexOf("$$", desde));
};

interface Huella {
  funciones: { firma: string; md5: string; acl: string | null }[];
  tablas: string[];
  deposito: boolean;
  politicas: string[];
}

async function huella(c: Client): Promise<Huella> {
  const funciones = (
    await c.query<{ firma: string; md5: string; acl: string | null }>(
      `select p.oid::regprocedure::text as firma, md5(pg_get_functiondef(p.oid)) as md5, p.proacl::text as acl
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)
        order by 1`,
      [TODAS],
    )
  ).rows;
  const tablas = (
    await c.query<{ t: string }>(
      `select t from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) t
        where to_regclass(t) is not null order by 1`,
    )
  ).rows.map((r) => r.t);
  const deposito = (await c.query<{ e: boolean }>("select exists (select 1 from storage.buckets where id = 'mensajes') as e"))
    .rows[0].e;
  const politicas = (
    await c.query<{ p: string }>(
      `select schemaname || '.' || tablename || '.' || policyname as p from pg_policies
        where (schemaname = 'storage' and tablename = 'objects' and policyname = 'mensajes_select_personal')
           or (schemaname = 'public' and tablename in ('conversaciones', 'mensajes', 'mensajes_fotos'))
        order by 1`,
    )
  ).rows.map((r) => r.p);
  return { funciones, tablas, deposito, politicas };
}

/** md5 crudo de las cuatro que la 0053 redefine, en el orden de DE_ANTES. */
async function md5DeLasCuatro(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ md5: string }>(
    `select md5(p.prosrc) as md5 from unnest($1::text[]) with ordinality f(firma, n)
       join pg_proc p on p.oid = to_regprocedure(f.firma) order by f.n`,
    [DE_ANTES.map((d) => d.firma)],
  );
  return rows.map((r) => r.md5);
}

/** Vacía el chat dentro de la transacción (se deshace): filas y registros de Storage del depósito. */
async function vaciarChat(c: Client): Promise<void> {
  await c.query("delete from public.mensajes_fotos");
  await c.query("delete from public.mensajes");
  await c.query("delete from public.conversaciones");
  await c.query("select set_config('storage.allow_delete_query', 'true', true)");
  await c.query("delete from storage.objects where bucket_id = 'mensajes'");
  await c.query("select set_config('storage.allow_delete_query', 'false', true)");
}

const reversa = (c: Client) => errorSql(c, sinTransaccion(REVERSA));
const aplicar = (c: Client) => errorSql(c, sinTransaccion(M0053));

describe("reversa-0053.sql · forma", () => {
  it("devuelve las cuatro funciones con el texto literal de su última versión, y su comprobación lleva sus md5", () => {
    for (const d of DE_ANTES) {
      const bloque = lineas(d.archivo, d.desde, d.hasta);
      expect(bloque.startsWith(`create or replace function ${d.firma.replace("(public.avisos)", "(p_aviso public.avisos)")}`), d.firma).toBe(true);
      expect(REVERSA, d.firma).toContain(bloque);
      expect(md5(cuerpo(bloque)), d.firma).toBe(d.md5);
      expect(REVERSA, d.firma).toContain(`'${d.md5}'`);
    }
  });

  it("quita las 22 funciones nuevas, que son todas las que la 0053 crea salvo la del disparador y las cuatro redefinidas", () => {
    for (const f of NUEVAS) expect(REVERSA, f).toContain(`drop function if exists public.${f};`);
    const creadas = [...M0053.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]);
    expect([...new Set(creadas)].sort()).toEqual([...TODAS].sort());
    expect(REVERSA).toContain("drop function if exists public._mensajes_inmutables();");
    expect(REVERSA).toContain("drop table public.mensajes_fotos, public.mensajes, public.conversaciones;");
  });

  it("guarda de la 0054, avisos descartados, tablas y depósito solo vacíos; begin, commit y notify", () => {
    expect(REVERSA).toMatch(/to_regprocedure\('public\._constancia_chat\(uuid,text\)'\) is not null/);
    expect(REVERSA).toContain("Primero la reversa de la 0054");
    expect(REVERSA).toContain("ultimo_error = 'reversa_0053'");
    expect(REVERSA).toContain("not exists (select 1 from storage.objects where bucket_id = 'mensajes')");
    expect(REVERSA).toMatch(/^begin;$/m);
    expect(REVERSA).toMatch(/^commit;$/m);
    expect(REVERSA).toContain("set local lock_timeout = '5s';");
    expect(REVERSA).toContain("notify pgrst, 'reload schema';");
  });
});

describe.skipIf(!ACTIVA)("reversa-0053.sql · en la base (transacción que se deshace)", () => {
  it("ida, vuelta y otra vez ida: reversa → H0 dos veces, 0053 → H1 dos veces, reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await vaciarChat(c);
      const h1 = await huella(c);
      expect(h1.tablas).toHaveLength(3);
      expect(h1.funciones).toHaveLength(27);

      expect(await reversa(c)).toBeNull();
      const h0 = await huella(c);
      expect(h0).toMatchObject({ tablas: [], deposito: false, politicas: [] });
      expect(h0.funciones.map((f) => f.firma).sort()).toEqual(
        ["_premisa_aviso(avisos)", "_render_aviso(avisos)", "mantenimiento_diario()", "tareas_hoy()"].sort(),
      );
      expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES.map((d) => d.md5));

      expect(await reversa(c)).toBeNull();
      expect(await huella(c)).toEqual(h0);
      expect(await aplicar(c)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await aplicar(c)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await reversa(c)).toBeNull();
      expect(await huella(c)).toEqual(h0);
    });
  }, 120_000);

  it("con datos: las tablas, sus políticas y _mensajes_inmutables se quedan; las funciones vuelven; los avisos pendientes se descartan", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const { rows } = await c.query<{ id: string }>(
        "insert into public.clientes (nombre, email) values ('QA reversa', $1) returning id",
        [`${MARCA}-reversa-0053@saskesita.test`],
      );
      const conv = await sembrarConversacion({ clienteId: rows[0].id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const p = await sembrarPedido(c);
      const datos = { conversacion_id: conv, mensaje_id: m };
      const pendiente = await insertarAviso(c, { pedidoId: p.id, tipo: "te_contestamos", datos });
      const enviado = await insertarAviso(c, {
        pedidoId: p.id,
        tipo: "tienda_mensaje_nuevo",
        para: "tienda",
        datos,
        enviadoEn: new Date().toISOString(),
      });

      expect(await reversa(c)).toBeNull();
      const h = await huella(c);
      expect(h.tablas).toEqual(["public.conversaciones", "public.mensajes", "public.mensajes_fotos"]);
      expect(h.politicas).toEqual(
        expect.arrayContaining([
          "public.conversaciones.conversaciones_lee_personal",
          "public.mensajes.mensajes_lee_personal",
          "public.mensajes_fotos.mensajes_fotos_lee_personal",
        ]),
      );
      expect(h.funciones.map((f) => f.firma)).toContain("_mensajes_inmutables()");
      expect(h.funciones).toHaveLength(5);
      expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES.map((d) => d.md5));
      const { rows: avisos } = await c.query<{ id: string; ultimo_error: string | null; descartado: boolean }>(
        "select id::text, ultimo_error, descartado_en is not null as descartado from public.avisos where id = any($1::bigint[]) order by id",
        [[pendiente, enviado]],
      );
      expect(avisos).toEqual([
        { id: String(pendiente), ultimo_error: "reversa_0053", descartado: true },
        { id: String(enviado), ultimo_error: null, descartado: false },
      ]);
      // Y la 0053 se vuelve a aplicar encima de lo que se quedó.
      expect(await aplicar(c)).toBeNull();
      expect((await huella(c)).funciones).toHaveLength(27);
    });
  }, 120_000);

  it("se niega con la 0054 puesta: «Primero la reversa de la 0054»", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        `create function public._constancia_chat(p_conversacion_id uuid, p_texto text) returns jsonb
           language sql as $f$ select '{}'::jsonb $f$`,
      );
      expect(await reversa(c)).toMatch(/Primero la reversa de la 0054/);
    });
  }, 60_000);

  it("sin0053 la quita (y no hace nada la segunda vez); con la 0054 puesta, antesDe0053 se detiene", async () => {
    await enTransaccion(async (c) => {
      await sin0053(c);
      const { rows } = await c.query<{ sin: boolean }>(
        "select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is null as sin",
      );
      expect(rows[0].sin).toBe(true);
      expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES.map((d) => d.md5));
      await sin0053(c);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create function public._constancia_chat(p_conversacion_id uuid, p_texto text) returns jsonb
           language sql as $f$ select '{}'::jsonb $f$`,
      );
      await expect(sin0053(c)).rejects.toThrow(/antesDe0053: la 0054 está aplicada/);
    });
  }, 120_000);
});
```

Correr `npx vitest run --project integracion tests/integracion/reversa-0053.test.ts`. Esperado: FALLA al cargar (`supabase/reversa/reversa-0053.sql` no existe: `ENOENT`).

- [ ] **Step 2: Escribir la reversa**

La reversa lleva las cuatro funciones de antes con el texto literal de sus rangos (P2-3): el archivo se arma con `sed -n`, nunca a mano. Desde `saskesita/`:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
M=supabase/migrations
sed -n '227p;243p;245p;288p' $M/0039_avisame.sql
sed -n '1026p;1090p' $M/0046_checkout_precios_saldo.sql
sed -n '356p;666p' $M/0051_buscador_panel.sql
```

Esperado, en este orden: `create or replace function public._premisa_aviso(p_aviso public.avisos)`, `revoke all on function public._premisa_aviso(public.avisos) from public, anon, authenticated, service_role;`, `create or replace function public._render_aviso(p_aviso public.avisos)`, `revoke all on function public._render_aviso(public.avisos) from public, anon, authenticated, service_role;`, `create or replace function public.mantenimiento_diario()`, `revoke all on function public.mantenimiento_diario() from public, anon, authenticated, service_role;`, `create or replace function public.tareas_hoy()` y `grant execute on function public.tareas_hoy() to authenticated;`. Si no, **detente**.

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
M=supabase/migrations
{
cat <<'SQL'
-- ============================================================================
-- Saskesita · Reversa de la 0053 · Chat entre clientas y la tienda
-- ----------------------------------------------------------------------------
-- Deja la base como antes de la 0053 (diseño 16.6):
-- - Se niega mientras la 0054 siga aplicada (_constancia_chat): primero su reversa.
-- - Descarta los avisos del chat que no han salido (ultimo_error = 'reversa_0053').
-- - Devuelve _premisa_aviso y _render_aviso (0039), mantenimiento_diario (0046)
--   y tareas_hoy (0051) con el texto literal de su última versión y sus permisos.
-- - Quita las 22 funciones nuevas.
-- - Las tablas, sus políticas, el depósito mensajes y su política se quedan si
--   tienen algo, sin error (como el depósito devoluciones en reversa-0048.sql);
--   vacíos, se quitan. Con las tablas se queda _mensajes_inmutables: su
--   disparador depende de ella.
-- - Al final comprueba el md5 de las cuatro funciones devueltas.
-- Re-ejecutable. Guía: docs/runbooks/antes-de-encender.md §0053.
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if to_regprocedure('public._constancia_chat(uuid,text)') is not null then
    raise exception 'Primero la reversa de la 0054: la 0054 sigue aplicada (_constancia_chat); corre antes reversa-0054.sql';
  end if;
end $$;

-- 1) Los avisos del chat que no han salido: sin la rama de la 0053 no tienen premisa ni render.
update public.avisos
   set descartado_en = now(), ultimo_error = 'reversa_0053'
 where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')
   and enviado_en is null and descartado_en is null;

-- 2) Las cuatro funciones, como antes de la 0053.
-- _premisa_aviso y _render_aviso: 0039_avisame.sql:227-243 y :245-288.
SQL
sed -n '227,243p' $M/0039_avisame.sql
echo
sed -n '245,288p' $M/0039_avisame.sql
cat <<'SQL'

-- mantenimiento_diario: 0046_checkout_precios_saldo.sql:1026-1090.
SQL
sed -n '1026,1090p' $M/0046_checkout_precios_saldo.sql
cat <<'SQL'

-- tareas_hoy: 0051_buscador_panel.sql:356-666, con su comentario y sus permisos. service_role la sigue
-- ejecutando, como antes de la 0053: ese revoke no la nombra.
SQL
sed -n '356,666p' $M/0051_buscador_panel.sql
cat <<'SQL'

-- 3) Las funciones nuevas (menos _mensajes_inmutables, que va con las tablas).
drop function if exists public._chat_texto(text);
drop function if exists public._chat_crear_conversacion(uuid, uuid);
drop function if exists public._chat_conversacion_clienta(text, text, uuid, boolean);
drop function if exists public._chat_fotos_vivas(uuid);
drop function if exists public._chat_sin_leer_desde(uuid, text, bigint);
drop function if exists public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint);
drop function if exists public.mensajes_clienta(text, text, uuid, bigint, bigint);
drop function if exists public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint);
drop function if exists public.autorizar_foto_clienta(text, text, uuid, text, integer);
drop function if exists public.registrar_foto_clienta(text, text, uuid, text, text);
drop function if exists public.marcar_leida_clienta(text, text, uuid, bigint);
drop function if exists public.foto_clienta(text, text, uuid, uuid);
drop function if exists public.bandeja_mensajes_panel(text, text, integer);
drop function if exists public.conversacion_panel(uuid, bigint, bigint);
drop function if exists public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint);
drop function if exists public.abrir_conversacion_panel(uuid, uuid);
drop function if exists public.marcar_leida_panel(uuid, bigint);
drop function if exists public.resolver_conversacion_panel(uuid);
drop function if exists public.autorizar_foto_panel(uuid, text, integer);
drop function if exists public.registrar_foto_panel(uuid, text, text);
drop function if exists public.mensajes_de_pedido_panel(uuid, integer);
drop function if exists public.fotos_mensajes_por_borrar(integer);

-- 4) Las tablas y el depósito, solo si están vacíos (las tres tablas van juntas: sus llaves se citan).
do $$
declare
  v_vacias boolean;
begin
  if to_regclass('public.conversaciones') is not null then
    execute 'select not exists (select 1 from public.conversaciones)
                and not exists (select 1 from public.mensajes)
                and not exists (select 1 from public.mensajes_fotos)'
       into v_vacias;
    if v_vacias then
      drop table public.mensajes_fotos, public.mensajes, public.conversaciones;
      drop function if exists public._mensajes_inmutables();
    end if;
  end if;
  if exists (select 1 from storage.buckets where id = 'mensajes')
     and not exists (select 1 from storage.objects where bucket_id = 'mensajes') then
    drop policy if exists mensajes_select_personal on storage.objects;
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.buckets where id = 'mensajes';
    perform set_config('storage.allow_delete_query', 'false', true);
  end if;
end $$;

-- 5) Comprobación: las cuatro quedaron como antes de la 0053 (md5 crudo, contrato 5.4).
do $$
declare
  v_mal text;
begin
  select string_agg(e.firma, ', ' order by e.firma) into v_mal
    from (values
      ('public._premisa_aviso(public.avisos)', 'ea733be4cbc4f80b3bd3be7b4f940edb'),
      ('public._render_aviso(public.avisos)', '5c549105940d30c1104bbb980ab24d0a'),
      ('public.mantenimiento_diario()', '8ba4aedf95b9f474779bd391948f4d3c'),
      ('public.tareas_hoy()', 'cbc2fd2f26a5c01cc76e0f0d350ef5ae')
    ) as e(firma, md5)
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
   where p.oid is null or md5(p.prosrc) <> e.md5;
  if v_mal is not null then
    raise exception 'La reversa de la 0053 no dejó como antes: %', v_mal;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
SQL
} > supabase/reversa/reversa-0053.sql
wc -l supabase/reversa/reversa-0053.sql
```

Esperado: unas 560 líneas.

- [ ] **Step 3: Los ayudantes de la cadena (5.12, D10 y D24)**

En `saskesita/tests/helpers/reversas.ts`:
1. Después de la línea ` * 0051 redefine tareas_hoy (de la 0049, D3): se quita antes (sin0051).` van:
   ```ts
    * Encima de la 0051 van la 0053 y la 0054 (sin0054 → sin0053 → sin0051): la 0053 redefine
    * tareas_hoy, mantenimiento_diario, _premisa_aviso y _render_aviso.
   ```
2. Inmediatamente antes de la línea `/**` que precede a ` * Si la 0051 está aplicada (existe _enviados_sin_entregar o buscar_pedidos_panel),`:
   ```ts
   /** Lo que va encima de la 0053. P6·T3 cambia este cuerpo por `await sin0054(c);`. */
   async function antesDe0053(c: Client): Promise<void> {
     const { rows } = await c.query<{ con0054: boolean }>(
       `select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054`,
     );
     if (rows[0].con0054) throw new Error("antesDe0053: la 0054 está aplicada y sin0054 todavía no existe");
   }

   /** Si la 0053 está aplicada (existe mensajes_clienta), la quita con reversa-0053.sql. Se deshace con la transacción. */
   export async function sin0053(c: Client): Promise<void> {
     await antesDe0053(c); // la cadena se revierte de la más nueva hacia atrás
     const { rows } = await c.query<{ con0053: boolean }>(
       `select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is not null as con0053`,
     );
     if (!rows[0].con0053) return;
     const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
     if (error) throw new Error(`reversa-0053.sql falló: ${error}`);
   }

   ```
3. Después de la línea `export async function sin0051(c: Client): Promise<void> {` va:
   ```ts
     await sin0053(c); // la cadena se revierte de la más nueva hacia atrás
   ```

- [ ] **Step 4: Verla pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/reversa-0053.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0053.test.ts
```

Esperado: sin la variable, 3 en verde y 4 saltadas; con `PRUEBA_ENCENDIDO=1`, 7 de 7.

- [ ] **Step 5: Las reversas anteriores y los bloques «tras la reversa» (D10)**

Cada archivo solo, con la pila en la 0053:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
for f in reversa-0045 reversa-0046 reversa-0047 reversa-0048 reversa-0049 reversa-0050 reversa-0051 reversa-0052 runbook-0051 runbook-0052; do
  echo "== $f"
  PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/$f.test.ts || echo "FALLÓ $f"
done
```

Esperado: ninguna línea `FALLÓ`. Las que entran por `sin0047` a `sin0051` ya pasan por `sin0053`. Si una falla, **solo esa se adapta**, con esta regla y nada más:
- si corre una reversa directo (`reversa-0050`, `reversa-0051`, `reversa-0052` o los bloques «tras la reversa» de `runbook-0051` y `runbook-0052`) y falla porque la 0053 está encima (un cuerpo o un md5 que es el de la 0053), se le suma `await sin0053(c);` como primera línea dentro de su `enTransaccion`, con `import { sin0053 } from "../helpers/reversas";`, y el archivo va a este commit;
- cualquier otra falla: **detente** y avisa (regla 2 de «Si algo se rompe»).

- [ ] **Step 6: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/reversa/reversa-0053.sql saskesita/tests/integracion/reversa-0053.test.ts saskesita/tests/helpers/reversas.ts
git commit -m "$(cat <<'EOF'
feat(0053): reversa de la 0053 y sin0053 en la cadena

Devuelve las cuatro funciones redefinidas con su texto literal, quita las 22
nuevas y quita tablas y depósito solo si están vacíos; se niega con la 0054
puesta. sin0051 llama primero a sin0053 (D10); antesDe0053 espera a sin0054.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

Si el Step 5 adaptó algún archivo de prueba, su ruta va también en el `git add`.

---

### Task 6: Prueba de la guarda de la 0053

**Files:**
- Create: `saskesita/tests/integracion/guarda-0053.test.ts`
- Modify: `saskesita/supabase/migrations/0053_chat.sql`, **solo** si la guarda de 5.1 no pasa una de estas pruebas (ver Step 3).
- Test: `guarda-0053.test.ts`.

**Interfaces:**
- Consumes: la guarda literal de 5.1 (el primer bloque `do $$ begin … end $$;` de la 0053, que escribió P1·T1); `leerSql`, `sinTransaccion`, `enTransaccion`, `errorSql` y `credencialesPresentes`.
- Produces: `guarda-0053.test.ts` (16.10).

- [ ] **Step 1: Escribir la prueba**

Crear `saskesita/tests/integracion/guarda-0053.test.ts`, con la forma de `guarda-0049.test.ts`:

```ts
/**
 * P2·T6 · La guarda de la 0053 (contrato 5.1, diseño 16.5) deja pasar la pila y se detiene si falta
 * la 0052, si falta algo de lo que la 0053 usa sin redefinir o si alguna de las cuatro que redefine no
 * es la de la cadena. Corre SOLO el bloque `do $$` de la guarda, dentro de una transacción que se
 * deshace: para simular que algo falta lo renombra, y para simular otra versión la reemplaza.
 * `extensions.unaccent` y su diccionario son de supabase_admin: postgres no los puede renombrar, así
 * que esa rama no tiene prueba aquí (la cubre la previa a del runbook §0053).
 *
 * La 0053 completa dos veces seguidas toma candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0053.test.ts
 */
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const MIGRACION = leerSql("supabase/migrations/0053_chat.sql");

/** El primer bloque `do $$ begin … end $$;` de la migración: la guarda. */
function guarda(): string {
  const bloque = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(MIGRACION);
  if (!bloque) throw new Error("La 0053 no tiene su bloque de guarda");
  return bloque[0];
}

/** Lo que la 0053 usa sin redefinir (0036). */
const USADAS = [
  "public.es_personal(public.rol_admin[])",
  "public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)",
  "public._acceso_pedido(text,text,uuid)",
  "public.consumir_rate_limit(text,integer,integer)",
  "public._solo_servidor()",
];
/** Las cuatro que la 0053 redefine. */
const REDEFINIDAS = [
  "public.tareas_hoy()",
  "public.mantenimiento_diario()",
  "public._premisa_aviso(public.avisos)",
  "public._render_aviso(public.avisos)",
];

/** Otra versión de cada una, sin la marca que pide la guarda (mismos argumentos y mismo tipo de regreso). */
const OTRA_VERSION = [
  [
    "public.tareas_hoy()",
    `create or replace function public.tareas_hoy() returns jsonb language sql
       as $f$ select '{}'::jsonb $f$`,
    /GUARDA_0053: tareas_hoy no es la de la 0051 \(sin _enviados_sin_entregar\)/,
  ],
  [
    "public.mantenimiento_diario()",
    `create or replace function public.mantenimiento_diario() returns jsonb language sql
       as $f$ select '{}'::jsonb $f$`,
    /GUARDA_0053: mantenimiento_diario no es la de la 0046 \(sin rate_limits\)/,
  ],
  [
    "public._premisa_aviso(public.avisos)",
    `create or replace function public._premisa_aviso(p_aviso public.avisos) returns boolean language sql
       as $f$ select true $f$`,
    /GUARDA_0053: _premisa_aviso no es la de la 0039 \(sin avisame_disponible\)/,
  ],
  [
    "public._render_aviso(public.avisos)",
    `create or replace function public._render_aviso(p_aviso public.avisos) returns jsonb language sql
       as $f$ select '{}'::jsonb $f$`,
    /GUARDA_0053: _render_aviso no es la de la 0039 \(sin avisame_disponible\)/,
  ],
] as const;

describe.skipIf(!credencialesPresentes())("0053 · guarda", () => {
  it("deja pasar la pila (con la 0053 ya puesta: sus cuatro versiones conservan las marcas)", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, guarda())).toBeNull();
    });
  });

  it("se detiene sin la 0052: «Falta la 0052 (corregir_envio_pedido)»", async () => {
    await enTransaccion(async (c) => {
      await c.query("alter function public.corregir_envio_pedido(uuid,jsonb,text) rename to t6_guarda_0053_oculta");
      expect(await errorSql(c, guarda())).toMatch(/Falta la 0052 \(corregir_envio_pedido\): aplícala antes/);
    });
  });

  it.each([
    ...USADAS.map((firma) => [firma, /GUARDA_0053: falta es_personal, _encolar_aviso/] as const),
    ...REDEFINIDAS.map((firma) => [firma, /GUARDA_0053: falta tareas_hoy, mantenimiento_diario, _premisa_aviso o _render_aviso/] as const),
  ])("se detiene si falta %s", async (firma, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(`alter function ${firma} rename to t6_guarda_0053_oculta`);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });

  it.each(OTRA_VERSION)("se detiene si %s es otra versión", async (_firma, otra, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(otra);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });

  // Candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola (ver arriba).
  it.skipIf(process.env.PRUEBA_ENCENDIDO !== "1")(
    "la 0053 completa se aplica dos veces seguidas sin error (re-ejecutable, R2)",
    async () => {
      const completa = sinTransaccion(MIGRACION);
      await enTransaccion(async (c) => {
        expect(await errorSql(c, completa)).toBeNull();
        expect(await errorSql(c, completa)).toBeNull();
      });
    },
    120_000,
  );
});
```

- [ ] **Step 2: Correrla**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/guarda-0053.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0053.test.ts
```

Esperado: sin la variable, 15 en verde y 1 saltada (1 + 1 + 9 + 4); con `PRUEBA_ENCENDIDO=1`, 16 de 16. La guarda es de P1·T1 y ya está aplicada: esta prueba nace en verde, y lo que la hace valer es que cada caso de «se detiene» ve su propio mensaje.

- [ ] **Step 3: Si un caso falla**

- Si falla «deja pasar la pila» o un «se detiene» porque el mensaje no es el de 5.1: **detente** y avisa (regla 2 de «Si algo se rompe»). La guarda es literal del contrato: no se cambia sin el usuario.
- Si falla porque la guarda de la 0053 no es la de 5.1 (P1·T1 la copió distinta): se corrige el bloque de la 0053 para que sea el de 5.1 letra por letra, se aplica dos veces (`psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql`), se vuelve a correr el Step 2 y `supabase/migrations/0053_chat.sql` va al commit.

- [ ] **Step 4: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/tests/integracion/guarda-0053.test.ts
git commit -m "$(cat <<'EOF'
test(0053): la guarda de la 0053 se detiene sin la 0052 o con otra versión

Prueba cada rama de la guarda de 5.1 (menos extensions.unaccent, que postgres
no puede renombrar) y que la 0053 completa corre dos veces seguidas.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

Si el Step 3 tocó la migración, `saskesita/supabase/migrations/0053_chat.sql` va también en el `git add`.

---

### Task 7: Runbook §0053, la frase de §0051 y su prueba

**Files:**
- Modify: `docs/runbooks/antes-de-encender.md`: la sección §0053 va inmediatamente antes de la línea `## Etapa B · lo que falta para encender` (D25, 5.13); y en §0051, la línea que empieza con ``**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0051`` (hoy `:2569`).
- Create: `saskesita/tests/integracion/runbook-0053.test.ts`
- Test: `runbook-0053.test.ts`; `runbook-0051.test.ts` (la frase no le cambia nada).

**Interfaces:**
- Consumes: las marcas y lo esperado de 5.13; los md5 sin espacios de 5.4; la reversa de la Task 5; la huella del archivo final (G27); `historialComoProduccion` y `VERSION_0033` (`tests/helpers/historial.ts:12-24`); `sembrarConversacion` (P1).
- Produces: §0053 del runbook, con las 13 marcas de 5.13, que P7·T5 lee con `lecturas.mjs`; `runbook-0053.test.ts` (16.10).

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/integracion/runbook-0053.test.ts`:

```ts
/**
 * P2·T7 · Las previas, la verificación y las lecturas de la reversa del runbook §0053
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0053 y ven lo que se sale.
 * La huella de la 3 es la del archivo de la 0053 (G27) y la previa c, la de las cuatro funciones de
 * antes (contrato 5.4). Corre el SQL tal como está escrito en el runbook; lo que cambia el esquema va en
 * una transacción que se deshace. Lo de la reversa solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0053.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarConversacion } from "../helpers/chat";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { historialComoProduccion, VERSION_0033 } from "../helpers/historial";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const HAY_DB = credencialesPresentes();
const CON_REVERSA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";
const M0053 = leerSql("supabase/migrations/0053_chat.sql");

const PREVIA_A = "**a) Lo que la 0053 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.**";
const PREVIA_D = "**d) Nada del chat existe todavía.**";
const PREVIA_E = "**e) La tarea de avisos.**";
const OBJETOS = "**1. Tablas, depósito, políticas y funciones.**";
const PERMISOS = "**2. Permisos de las funciones y de las tablas.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const LO_QUE_HAY = "**i) Lo que hay en el chat.**";
const LO_NUEVO = "**i) Las funciones nuevas ya no están.**";
const FUNCIONES = "**ii) Las cuatro funciones, como antes de la 0053.**";
const SE_QUEDO = "**iii) Lo que se quedó porque tenía datos.**";
const MARCAS = [PREVIA_A, PREVIA_B, PREVIA_C, PREVIA_D, PREVIA_E, OBJETOS, PERMISOS, HUELLA, APAGADA, LO_QUE_HAY, LO_NUEVO, FUNCIONES, SE_QUEDO];

/** Las cuatro que la 0053 redefine: de dónde sale su versión de antes. */
const DE_ANTES = [
  { firma: "public._premisa_aviso(public.avisos)", archivo: "0039_avisame.sql", desde: 227, hasta: 243 },
  { firma: "public._render_aviso(public.avisos)", archivo: "0039_avisame.sql", desde: 245, hasta: 288 },
  { firma: "public.mantenimiento_diario()", archivo: "0046_checkout_precios_saldo.sql", desde: 1026, hasta: 1090 },
  { firma: "public.tareas_hoy()", archivo: "0051_buscador_panel.sql", desde: 356, hasta: 666 },
];
/** Las 27 de la huella (contrato 5.2), con la firma de to_regprocedure. */
const LAS_27 = [
  "public._mensajes_inmutables()",
  "public._chat_texto(text)",
  "public._chat_crear_conversacion(uuid,uuid)",
  "public._chat_conversacion_clienta(text,text,uuid,boolean)",
  "public._chat_fotos_vivas(uuid)",
  "public._chat_sin_leer_desde(uuid,text,bigint)",
  "public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)",
  "public.mensajes_clienta(text,text,uuid,bigint,bigint)",
  "public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)",
  "public.autorizar_foto_clienta(text,text,uuid,text,integer)",
  "public.registrar_foto_clienta(text,text,uuid,text,text)",
  "public.marcar_leida_clienta(text,text,uuid,bigint)",
  "public.foto_clienta(text,text,uuid,uuid)",
  "public.bandeja_mensajes_panel(text,text,integer)",
  "public.conversacion_panel(uuid,bigint,bigint)",
  "public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)",
  "public.abrir_conversacion_panel(uuid,uuid)",
  "public.marcar_leida_panel(uuid,bigint)",
  "public.resolver_conversacion_panel(uuid)",
  "public.autorizar_foto_panel(uuid,text,integer)",
  "public.registrar_foto_panel(uuid,text,text)",
  "public.mensajes_de_pedido_panel(uuid,integer)",
  "public.fotos_mensajes_por_borrar(integer)",
  ...DE_ANTES.map((d) => d.firma),
];

function seccion(encabezado = "## §0053"): string {
  const desde = RUNBOOK.indexOf(encabezado);
  if (desde < 0) throw new Error(`El runbook no tiene la sección ${encabezado}`);
  const fin = RUNBOOK.indexOf("\n## ", desde + 1);
  return RUNBOOK.slice(desde, fin < 0 ? undefined : fin);
}

function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0053 no tiene «${marca}»`);
  if (s.indexOf(marca, i + 1) >= 0) throw new Error(`§0053 tiene dos veces «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const md5 = (t: string) => createHash("md5").update(t).digest("hex");
const entreDolares = (t: string, desde: number) => {
  const i = t.indexOf("$$", desde) + 2;
  return t.slice(i, t.indexOf("$$", i));
};
/** El cuerpo de una función en el archivo de la 0053. */
function cuerpo0053(firma: string): string {
  const ancla = `create or replace function ${firma.slice(0, firma.indexOf("(") + 1)}`;
  const i = M0053.indexOf(ancla);
  if (i < 0) throw new Error(`La 0053 no crea ${firma}`);
  return entreDolares(M0053, i);
}
/** El cuerpo de una de las cuatro en su versión de antes, por su rango de líneas. */
function cuerpoDeAntes(d: (typeof DE_ANTES)[number]): string {
  const bloque = leerSql(`supabase/migrations/${d.archivo}`).split("\n").slice(d.desde - 1, d.hasta).join("\n");
  return entreDolares(bloque, 0);
}
/** Los renglones `('firma', 'md5'…` de una consulta con `esperadas`. */
function renglones(sql: string): { firma: string; md5: string }[] {
  return [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => ({ firma: m[1], md5: m[2] }));
}

async function vaciarChat(c: Client): Promise<void> {
  await c.query("delete from public.mensajes_fotos");
  await c.query("delete from public.mensajes");
  await c.query("delete from public.conversaciones");
  await c.query("select set_config('storage.allow_delete_query', 'true', true)");
  await c.query("delete from storage.objects where bucket_id = 'mensajes'");
  await c.query("select set_config('storage.allow_delete_query', 'false', true)");
}
const reversa = (c: Client) => errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));

describe("Runbook §0053 · texto", () => {
  it("tiene sus partes, sus 13 marcas una vez cada una y termina antes de la Etapa B", () => {
    const s = seccion();
    expect(s.startsWith("## §0053 · Chat entre clientas y la tienda\n")).toBe(true);
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Reversa",
      "**Previas de la reversa (solo lectura).**",
      "**Verificación tras la reversa.**",
      "### Ensayo en local",
      "### Textos nuevos para el abogado",
      "saskesita/supabase/reversa/reversa-0053.sql",
    ])
      expect(s, t).toContain(t);
    for (const m of MARCAS) consulta(m);
    expect(RUNBOOK.indexOf("## §0053")).toBeLessThan(RUNBOOK.indexOf("## Etapa B · lo que falta para encender"));
    expect(s.trimEnd().endsWith("---")).toBe(true);
  });

  it("la previa c y la ii de la reversa llevan el md5 sin espacios de la versión de antes (contrato 5.4)", () => {
    const esperado = DE_ANTES.map((d) => ({ firma: d.firma, md5: md5(cuerpoDeAntes(d).replace(/[ \t\n\r]+/g, "")) })).sort(
      (a, b) => a.firma.localeCompare(b.firma),
    );
    expect(esperado.map((e) => e.md5).sort()).toEqual(
      [
        "e2e83a3b5ef061e34780c5274ede49d3",
        "6102b5d2ad183b1e9c734ddd07b33df4",
        "71de5b6d6e43ef6949cae24dd72c83eb",
        "9287fed1c912a7884601615492487cd3",
      ].sort(),
    );
    for (const marca of [PREVIA_C, FUNCIONES]) {
      expect(renglones(consulta(marca)).sort((a, b) => a.firma.localeCompare(b.firma)), marca).toEqual(esperado);
    }
  });

  it("la huella de la 3 tiene 27 renglones con el md5 del cuerpo de cada función en el archivo de la 0053 (G27)", () => {
    const filas = renglones(consulta(HUELLA));
    expect(filas.map((f) => f.firma).sort()).toEqual([...LAS_27].sort());
    for (const f of filas) expect(f.md5, f.firma).toBe(md5(cuerpo0053(f.firma)));
  });

  it("§0051 trae la frase nueva junto a su huella, una sola vez", () => {
    const s = seccion("## §0051");
    const frase =
      "las cinco nuevas y `tareas_hoy`. Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.";
    expect(s.split(frase)).toHaveLength(2);
  });
});

describe.skipIf(!HAY_DB)("Runbook §0053 · en la pila con la 0053", () => {
  it("previas: a sin filas; b dice que ya se aplicó; c ve las cuatro redefinidas; d ve el chat; e corre", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    const [b] = await consultaPg<{ sin_chat: boolean; tienda_encendida: boolean; ultima: string }>(consulta(PREVIA_B));
    expect(b).toMatchObject({ sin_chat: false, tienda_encendida: false });
    expect(b.ultima).toMatch(/^\d{4}$/);
    expect(
      (await consultaPg<{ firma: string; problema: string }>(consulta(PREVIA_C))).sort((x, y) => x.firma.localeCompare(y.firma)),
    ).toEqual(
      DE_ANTES.map((d) => ({ firma: d.firma, problema: "otra definición" })).sort((x, y) => x.firma.localeCompare(y.firma)),
    );
    const d = (await consultaPg<{ existe: string }>(consulta(PREVIA_D))).map((r) => r.existe);
    expect(d).toEqual(
      expect.arrayContaining(["public.conversaciones", "depósito mensajes", "función public.mensajes_clienta(text,text,uuid,bigint,bigint)"]),
    );
    expect(Array.isArray(await consultaPg(consulta(PREVIA_E)))).toBe(true);
  }, 60_000);

  it("la previa b con el historial como el de producción: 0052 y la 0033 larga", async () => {
    await enTransaccion(async (t) => {
      await historialComoProduccion(t, "0052");
      expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ ultima: "0052", ultima_larga: VERSION_0033 });
    });
  }, 60_000);

  it("verificación 1 a 3 sin filas; 4 apagada; la i de la reversa informa", async () => {
    expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    expect(await consultaPg(consulta(HUELLA))).toEqual([]);
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
    const [hay] = await consultaPg<Record<string, string>>(consulta(LO_QUE_HAY));
    expect(Object.keys(hay)).toEqual(["conversaciones", "mensajes", "fotos", "fotos_en_el_deposito", "avisos_pendientes"]);
  }, 60_000);

  it("la 1 ve lo que falta; la 2, un permiso de más; la 3, otra definición u otros atributos", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop policy mensajes_select_personal on storage.objects");
      await c.query("drop index public.idx_mensajes_acceso");
      // Sin depender de la intercalación de la base: se comparan ordenadas en JavaScript.
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta).sort()).toEqual(
        ["índice public.idx_mensajes_acceso", "política storage.objects.mensajes_select_personal"].sort(),
      );
    });
    await enTransaccion(async (c) => {
      await c.query("update storage.buckets set public = true where id = 'mensajes'");
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toEqual(["depósito mensajes"]);
    });
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public.mensajes_clienta(text,text,uuid,bigint,bigint) to anon");
      await c.query("grant insert on public.mensajes to authenticated");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual(
        expect.arrayContaining([
          { firma: "public.mensajes", problema: "authenticated escribe" },
          { firma: "public.mensajes_clienta(text,text,uuid,bigint,bigint)", problema: "anon la ejecuta" },
        ]),
      );
      expect((await c.query(consulta(PERMISOS))).rows).toHaveLength(2);
    });
    await enTransaccion(async (c) => {
      await c.query("alter function public.marcar_leida_panel(uuid,bigint) set search_path = public");
      const filas = (await c.query<{ firma: string; problema: string }>(consulta(HUELLA))).rows;
      expect(filas).toHaveLength(1);
      expect(filas[0].firma).toBe("public.marcar_leida_panel(uuid,bigint)");
      expect(filas[0].problema).toMatch(/^otros atributos: /);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function public.fotos_mensajes_por_borrar(p_tope integer default 1000) returns jsonb
           language plpgsql stable security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect((await c.query(consulta(HUELLA))).rows).toEqual([
        { firma: "public.fotos_mensajes_por_borrar(integer)", problema: "otra definición" },
      ]);
    });
  }, 60_000);
});

describe.skipIf(!CON_REVERSA)("Runbook §0053 · tras la reversa (transacción que se deshace)", () => {
  it("vacío: i y ii sin filas, iii dice que no se quedó nada; las previas b, c y d vuelven a lo de antes", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await vaciarChat(c);
      expect(await reversa(c)).toBeNull();
      expect((await c.query(consulta(LO_NUEVO))).rows).toEqual([]);
      expect((await c.query(consulta(FUNCIONES))).rows).toEqual([]);
      expect((await c.query(consulta(SE_QUEDO))).rows).toEqual([
        {
          quedan_las_tablas: false,
          queda_el_deposito: false,
          fotos_en_el_deposito: "0",
          queda_su_politica: false,
          queda_mensajes_inmutables: false,
        },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_chat: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
      expect((await c.query(consulta(PREVIA_D))).rows).toEqual([]);
    });
  }, 120_000);

  it("con datos: la iii dice que se quedaron las tablas, el depósito, su política y _mensajes_inmutables", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const { rows } = await c.query<{ id: string }>(
        "insert into public.clientes (nombre, email) values ('QA runbook', $1) returning id",
        [`${MARCA}-runbook-0053@saskesita.test`],
      );
      await sembrarConversacion({ clienteId: rows[0].id }, c);
      expect(await reversa(c)).toBeNull();
      expect((await c.query(consulta(LO_NUEVO))).rows).toEqual([]);
      expect((await c.query(consulta(FUNCIONES))).rows).toEqual([]);
      expect((await c.query(consulta(SE_QUEDO))).rows[0]).toMatchObject({
        quedan_las_tablas: true,
        queda_mensajes_inmutables: true,
      });
    });
  }, 120_000);
});
```

Correr `npx vitest run --project integracion tests/integracion/runbook-0053.test.ts`. Esperado: FALLA en «Runbook §0053 · texto» con `El runbook no tiene la sección ## §0053`.

- [ ] **Step 2: Escribir §0053 en el runbook**

Desde la raíz del worktree, el texto se arma en un archivo temporal y se inserta inmediatamente antes de la línea `## Etapa B · lo que falta para encender`, con la frase de §0051 en el mismo paso:

~~~~bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
SECCION=$(mktemp)
cat > "$SECCION" <<'FIN_SECCION'
## §0053 · Chat entre clientas y la tienda

Archivos: `saskesita/supabase/migrations/0053_chat.sql` y su reversa, `saskesita/supabase/reversa/reversa-0053.sql`. Diseño: `docs/superpowers/specs/2026-12-24-chat-tienda-design.md`, secciones 6 a 12 y 16.

### Qué hace

- **Tres tablas nuevas:** `conversaciones` (una por clienta con cuenta o por pedido de invitada), `mensajes` y `mensajes_fotos`. Con RLS: el panel (`authenticated`, administradora y auxiliar) solo las lee; nadie las escribe directo. Un disparador (`mensajes_inmutables`) impide cambiar un mensaje ya mandado.
- **Un depósito privado, `mensajes`,** de 5 MB por foto, solo JPEG, PNG y WebP, con una política de lectura para el personal (`mensajes_select_personal`).
- **Funciones.** Crea 23: 16 que se llaman desde fuera (6 de la clienta y `fotos_mensajes_por_borrar`, que ejecuta solo el servidor; 9 del panel, que ejecuta `authenticated` y revisan el rol adentro) y 7 internas, contando la del disparador, que no ejecuta nadie de fuera. Redefine 4, con sus mismos permisos: `_premisa_aviso` y `_render_aviso` (avisos del chat, sección 9 del diseño), `mantenimiento_diario` (el borrado a los 12 meses y de las fotos que no se mandaron, sección 12) y `tareas_hoy` (la cola «Mensajes sin contestar», sección 11). Usa sin redefinir `es_personal`, `_encolar_aviso`, `_acceso_pedido`, `consumir_rate_limit` y `_solo_servidor` (0036) y `extensions.unaccent`. `version_esquema()` sigue en 36.
- **Con la tienda apagada** las funciones de la clienta y las del panel que escriben responden `CHAT_NO_DISPONIBLE`; las lecturas del panel, marcar leída y resolver funcionan siempre.
- **Las huellas de antes.** La de §0046 («5. Huella por función») deja de valer para `mantenimiento_diario`, y la de §0051 («3. Huella por función») para `tareas_hoy`: la 0053 las redefine. `_premisa_aviso` y `_render_aviso` no tienen huella fijada; la previa c revisa las cuatro.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, el layout del panel consultaría `conversaciones`, que no existe, y el respaldo diario se caería entero. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: con la tienda apagada el chat responde `CHAT_NO_DISPONIBLE`; `tareas_hoy` trae una cola de más, que el panel de hoy ignora, y `mantenimiento_diario` regresa ceros de más.

**Datos.** No hay datos que migrar.

### Previas (solo lectura)

**a) Lo que la 0053 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0036, la 0039, la 0046, la 0051 o la 0052) o la extensión `unaccent`.

```sql
select falta from (
  select f as falta from unnest(array[
    'public.corregir_envio_pedido(uuid,jsonb,text)',
    'public.es_personal(public.rol_admin[])',
    'public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)',
    'public._acceso_pedido(text,text,uuid)',
    'public.consumir_rate_limit(text,integer,integer)',
    'public._solo_servidor()',
    'extensions.unaccent(regdictionary,text)',
    'public.tareas_hoy()',
    'public.mantenimiento_diario()',
    'public._premisa_aviso(public.avisos)',
    'public._render_aviso(public.avisos)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'diccionario extensions.unaccent'
   where not exists (select 1 from pg_ts_dict d
                      where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace)
  union all
  select t from unnest(array['public.clientes', 'public.pedidos', 'public.pedido_accesos',
                             'public.usuarios_admin', 'public.avisos']) as t
   where to_regclass(t) is null
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `t|f|0052|20261003004736`.

```sql
select to_regclass('public.conversaciones') is null as sin_chat,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `f|f|0053|20261003004736`, la 0053 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `t`, **detente**: esta cadena se aplica con la tienda apagada.

**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.** Esperado: **ninguna fila**. Compara el md5 del cuerpo sin espacios (como la previa c de la §0049): `mantenimiento_diario` de la 0046, `tareas_hoy` de la 0051, y `_premisa_aviso` y `_render_aviso` de la 0039. Si sale alguna, **detente**: producción tiene otra versión. Con la 0053 ya aplicada salen las cuatro como «otra definición».

```sql
with esperadas(firma, md5) as (values
  ('public._premisa_aviso(public.avisos)', '71de5b6d6e43ef6949cae24dd72c83eb'),
  ('public._render_aviso(public.avisos)', '9287fed1c912a7884601615492487cd3'),
  ('public.mantenimiento_diario()', 'e2e83a3b5ef061e34780c5274ede49d3'),
  ('public.tareas_hoy()', '6102b5d2ad183b1e9c734ddd07b33df4')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**d) Nada del chat existe todavía.** Esperado: **ninguna fila**. Cada fila dice qué ya existe; si sale alguna y la b no dijo que la 0053 ya está aplicada, **detente** y avisa.

```sql
select existe from (
  select t as existe from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) as t
   where to_regclass(t) is not null
  union all
  select 'depósito mensajes' where exists (select 1 from storage.buckets where id = 'mensajes')
  union all
  select 'política storage.objects.mensajes_select_personal'
   where exists (select 1 from pg_policies
                  where schemaname = 'storage' and tablename = 'objects' and policyname = 'mensajes_select_personal')
  union all
  select 'función public.' || p.oid::regprocedure::text
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname = any (array['_mensajes_inmutables', '_chat_texto', '_chat_crear_conversacion',
       '_chat_conversacion_clienta', '_chat_fotos_vivas', '_chat_sin_leer_desde', '_chat_registrar_mensaje',
       'mensajes_clienta', 'enviar_mensaje_clienta', 'autorizar_foto_clienta', 'registrar_foto_clienta',
       'marcar_leida_clienta', 'foto_clienta', 'bandeja_mensajes_panel', 'conversacion_panel',
       'enviar_mensaje_panel', 'abrir_conversacion_panel', 'marcar_leida_panel', 'resolver_conversacion_panel',
       'autorizar_foto_panel', 'registrar_foto_panel', 'mensajes_de_pedido_panel', 'fotos_mensajes_por_borrar'])
) x order by 1;
```

**e) La tarea de avisos.** Informativa. En producción debe salir `avisos-saskesita|*/5 * * * *|t`: se programó en la Etapa A (marca `0036-avisos-verificada`). En la base local no existe. Si falta, la 0053 se aplica igual, pero hay que programarla (`saskesita/supabase/snippets/0036_programar_avisos.sql`) antes de la Etapa B; sin ella, los correos de los 15 minutos esperan al cron diario de Vercel.

```sql
select jobname, schedule, active from cron.job where jobname = 'avisos-saskesita';
```

### Aplicar

Lo hace `chat.sh` (o `aplicar-0053.sh` suelto): respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0053. Registra la versión `0053` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable. Espera hasta 5 segundos por los candados; si no los consigue, se cae sin dejar nada a medias y se vuelve a correr. «Falta la 0052» o `GUARDA_0053`: falta una migración anterior o una de las cuatro funciones no es la de la cadena; **detente**.

### Verificación (solo lectura)

**1. Tablas, depósito, políticas y funciones.** Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'tabla ' || t as falta from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) as t
   where to_regclass(t) is null
  union all
  select 'RLS en ' || c.oid::regclass::text
    from pg_class c
   where c.oid in (select to_regclass(t) from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) as t)
     and not c.relrowsecurity
  union all
  select 'depósito mensajes'
   where not exists (select 1 from storage.buckets b
                      where b.id = 'mensajes' and not b.public and b.file_size_limit = 5242880
                        and b.allowed_mime_types is not null
                        and (select array_agg(m order by m) from unnest(b.allowed_mime_types) as m)
                            = array['image/jpeg', 'image/png', 'image/webp'])
  union all
  select 'política ' || x from unnest(array[
    'public.conversaciones.conversaciones_lee_personal',
    'public.mensajes.mensajes_lee_personal',
    'public.mensajes_fotos.mensajes_fotos_lee_personal',
    'storage.objects.mensajes_select_personal'
  ]) as x
   where not exists (select 1 from pg_policies p where p.schemaname || '.' || p.tablename || '.' || p.policyname = x)
  union all
  select 'índice ' || i from unnest(array['public.idx_mensajes_creado_en', 'public.idx_mensajes_acceso']) as i
   where to_regclass(i) is null
  union all
  select 'disparador mensajes_inmutables'
   where not exists (select 1 from pg_trigger g
                      where g.tgname = 'mensajes_inmutables' and g.tgrelid = to_regclass('public.mensajes')
                        and g.tgfoid = to_regprocedure('public._mensajes_inmutables()'))
  union all
  select 'función ' || f from unnest(array[
    'public._mensajes_inmutables()',
    'public._chat_texto(text)',
    'public._chat_crear_conversacion(uuid,uuid)',
    'public._chat_conversacion_clienta(text,text,uuid,boolean)',
    'public._chat_fotos_vivas(uuid)',
    'public._chat_sin_leer_desde(uuid,text,bigint)',
    'public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)',
    'public.mensajes_clienta(text,text,uuid,bigint,bigint)',
    'public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)',
    'public.autorizar_foto_clienta(text,text,uuid,text,integer)',
    'public.registrar_foto_clienta(text,text,uuid,text,text)',
    'public.marcar_leida_clienta(text,text,uuid,bigint)',
    'public.foto_clienta(text,text,uuid,uuid)',
    'public.bandeja_mensajes_panel(text,text,integer)',
    'public.conversacion_panel(uuid,bigint,bigint)',
    'public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)',
    'public.abrir_conversacion_panel(uuid,uuid)',
    'public.marcar_leida_panel(uuid,bigint)',
    'public.resolver_conversacion_panel(uuid)',
    'public.autorizar_foto_panel(uuid,text,integer)',
    'public.registrar_foto_panel(uuid,text,text)',
    'public.mensajes_de_pedido_panel(uuid,integer)',
    'public.fotos_mensajes_por_borrar(integer)'
  ]) as f where to_regprocedure(f) is null
) x order by 1;
```

**2. Permisos de las funciones y de las tablas.** Nadie de fuera (`anon`) ejecuta ninguna. Las seis de la clienta y `fotos_mensajes_por_borrar`, solo el servidor (`service_role`); las nueve del panel, solo `authenticated` (con la sesión de la dueña o de la auxiliar: el rol se revisa adentro); las siete internas, nadie; `tareas_hoy`, `authenticated` y `service_role`, como antes; `mantenimiento_diario`, `_premisa_aviso` y `_render_aviso`, nadie, como antes. Las tres tablas: solo `select` para `authenticated`. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._mensajes_inmutables()', false, false),
  ('public._chat_texto(text)', false, false),
  ('public._chat_crear_conversacion(uuid,uuid)', false, false),
  ('public._chat_conversacion_clienta(text,text,uuid,boolean)', false, false),
  ('public._chat_fotos_vivas(uuid)', false, false),
  ('public._chat_sin_leer_desde(uuid,text,bigint)', false, false),
  ('public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)', false, false),
  ('public.mensajes_clienta(text,text,uuid,bigint,bigint)', false, true),
  ('public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)', false, true),
  ('public.autorizar_foto_clienta(text,text,uuid,text,integer)', false, true),
  ('public.registrar_foto_clienta(text,text,uuid,text,text)', false, true),
  ('public.marcar_leida_clienta(text,text,uuid,bigint)', false, true),
  ('public.foto_clienta(text,text,uuid,uuid)', false, true),
  ('public.bandeja_mensajes_panel(text,text,integer)', true, false),
  ('public.conversacion_panel(uuid,bigint,bigint)', true, false),
  ('public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)', true, false),
  ('public.abrir_conversacion_panel(uuid,uuid)', true, false),
  ('public.marcar_leida_panel(uuid,bigint)', true, false),
  ('public.resolver_conversacion_panel(uuid)', true, false),
  ('public.autorizar_foto_panel(uuid,text,integer)', true, false),
  ('public.registrar_foto_panel(uuid,text,text)', true, false),
  ('public.mensajes_de_pedido_panel(uuid,integer)', true, false),
  ('public.fotos_mensajes_por_borrar(integer)', false, true),
  ('public._premisa_aviso(public.avisos)', false, false),
  ('public._render_aviso(public.avisos)', false, false),
  ('public.mantenimiento_diario()', false, false),
  ('public.tareas_hoy()', true, true)
), tablas(firma) as (values ('public.conversaciones'), ('public.mensajes'), ('public.mensajes_fotos'))
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
union all
select t.firma, x.problema
  from tablas t
  cross join lateral (select to_regclass(t.firma) as oid) r
  cross join lateral (values
    (case when r.oid is null then 'falta' end),
    (case when has_table_privilege('anon', r.oid, 'select,insert,update,delete,truncate,references,trigger')
          then 'anon tiene permisos' end),
    (case when not has_table_privilege('authenticated', r.oid, 'select') then 'authenticated ya no la lee' end),
    (case when has_table_privilege('authenticated', r.oid, 'insert,update,delete,truncate,references,trigger')
          then 'authenticated escribe' end),
    (case when has_table_privilege('service_role', r.oid, 'select,insert,update,delete,truncate,references,trigger')
          then 'service_role tiene permisos' end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0053, y sus atributos (como en la §0045): las 23 nuevas y las cuatro redefinidas, 27 renglones. Vale justo después de la 0053: una migración posterior que redefina alguna de estas funciones lo dice en su sección (la 0054 redefine cinco de antes, ninguna de estas). Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
__HUELLA_0053__
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36|f`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa `chat.sh`). Las clientas no ven el chat hasta la Etapa B: la tienda sigue apagada.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó (Revert del PR y esperar a Vercel), después la 0054 y al final la 0053. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba (el panel y el respaldo diario se caen).

- La corre `chat.sh reversa` (o `aplicar-0053.sh reversa`), después de la de la 0054.
- **Se niega con la 0054 puesta:** «Primero la reversa de la 0054».
- Descarta los avisos del chat que no han salido (`ultimo_error = 'reversa_0053'`), devuelve las cuatro funciones a su versión de antes (copia literal, con sus permisos) y quita las 22 funciones nuevas.
- **Las tablas, sus políticas y el depósito se quedan si tienen algo, sin error** (como el depósito `devoluciones` en la reversa de la 0048); si están vacíos, se quitan. Si se quedan las tablas, se queda también `_mensajes_inmutables`: su disparador depende de ella. Si se quedan fotos en `mensajes`, la reversa no las borra, pero el respaldo diario del código revertido ya no las copia.
- La reversa de un depósito nunca se ha corrido en producción. Si `storage` la rechaza, la transacción no cambia nada; si el depósito vacío se queda, la iii lo dice.
- Es re-ejecutable.

**Previas de la reversa (solo lectura).**

**i) Lo que hay en el chat.** Informativa: con la tienda apagada desde siempre, todo en `0`. Si hay algo, la reversa deja las tablas y el depósito (la iii lo confirma).

```sql
select (select count(*) from public.conversaciones) as conversaciones,
       (select count(*) from public.mensajes) as mensajes,
       (select count(*) from public.mensajes_fotos) as fotos,
       (select count(*) from storage.objects where bucket_id = 'mensajes') as fotos_en_el_deposito,
       (select count(*) from public.avisos
         where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')
           and enviado_en is null and descartado_en is null) as avisos_pendientes;
```

**Verificación tras la reversa.**

**i) Las funciones nuevas ya no están.** Esperado: **ninguna fila**; cada fila es una que sigue.

```sql
select 'función ' || f as sigue from unnest(array[
  'public._chat_texto(text)',
  'public._chat_crear_conversacion(uuid,uuid)',
  'public._chat_conversacion_clienta(text,text,uuid,boolean)',
  'public._chat_fotos_vivas(uuid)',
  'public._chat_sin_leer_desde(uuid,text,bigint)',
  'public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)',
  'public.mensajes_clienta(text,text,uuid,bigint,bigint)',
  'public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)',
  'public.autorizar_foto_clienta(text,text,uuid,text,integer)',
  'public.registrar_foto_clienta(text,text,uuid,text,text)',
  'public.marcar_leida_clienta(text,text,uuid,bigint)',
  'public.foto_clienta(text,text,uuid,uuid)',
  'public.bandeja_mensajes_panel(text,text,integer)',
  'public.conversacion_panel(uuid,bigint,bigint)',
  'public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)',
  'public.abrir_conversacion_panel(uuid,uuid)',
  'public.marcar_leida_panel(uuid,bigint)',
  'public.resolver_conversacion_panel(uuid)',
  'public.autorizar_foto_panel(uuid,text,integer)',
  'public.registrar_foto_panel(uuid,text,text)',
  'public.mensajes_de_pedido_panel(uuid,integer)',
  'public.fotos_mensajes_por_borrar(integer)'
]) as f where to_regprocedure(f) is not null
 order by 1;
```

**ii) Las cuatro funciones, como antes de la 0053.** Esperado: **ninguna fila** (el md5 sin espacios de la previa c).

```sql
with esperadas(firma, md5) as (values
  ('public._premisa_aviso(public.avisos)', '71de5b6d6e43ef6949cae24dd72c83eb'),
  ('public._render_aviso(public.avisos)', '9287fed1c912a7884601615492487cd3'),
  ('public.mantenimiento_diario()', 'e2e83a3b5ef061e34780c5274ede49d3'),
  ('public.tareas_hoy()', '6102b5d2ad183b1e9c734ddd07b33df4')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**iii) Lo que se quedó porque tenía datos.** Informativa. Sin datos sale `f|f|0|f|f`. Con datos, las tablas y `_mensajes_inmutables` en `t`; el depósito y su política, en `t` si tenía fotos.

```sql
select to_regclass('public.conversaciones') is not null as quedan_las_tablas,
       exists (select 1 from storage.buckets where id = 'mensajes') as queda_el_deposito,
       (select count(*) from storage.objects where bucket_id = 'mensajes') as fotos_en_el_deposito,
       exists (select 1 from pg_policies
                where schemaname = 'storage' and tablename = 'objects'
                  and policyname = 'mensajes_select_personal') as queda_su_politica,
       to_regprocedure('public._mensajes_inmutables()') is not null as queda_mensajes_inmutables;
```

### Ensayo en local

Pila local saskesita (BD 54332), con la 0053 en `saskesita/supabase/migrations/`:

- La 0053 dos veces con `psql -v ON_ERROR_STOP=1`, `reversa-0053.sql` dos veces y la 0053 dos veces más, sin errores.
- `tests/integracion/guarda-0053.test.ts`: la guarda deja pasar la pila y se detiene sin la 0052, sin lo que usa y con otra versión de cualquiera de las cuatro que redefine; con `PRUEBA_ENCENDIDO=1`, la 0053 completa dos veces seguidas.
- `tests/integracion/reversa-0053.test.ts`, en una transacción que se deshace: reversa → H0 dos veces, 0053 → H1 dos veces, reversa → H0, con el chat vaciado; con datos se quedan las tablas, sus políticas y `_mensajes_inmutables`; los avisos pendientes del chat se descartan; con la 0054 puesta se niega.
- `tests/integracion/runbook-0053.test.ts` corre aquí las previas a a e, la verificación 1 a 4 y las lecturas de la reversa tal como están escritas; la 1 ve lo que falta, la 2 un permiso de más y la 3 otra definición u otros atributos; la b da `0052` con el historial como el de producción; la huella de la 3 es la del archivo de la 0053 y la c, la de las cuatro funciones de antes.
- `tests/integracion/chat.test.ts`, `chat-avisos.test.ts`, `chat-conservacion.test.ts`, `mantenimiento-purgas.test.ts`, `tareas-hoy*.test.ts` y `tests/rls/chat.test.ts`: lo que hace cada función, sus avisos, el borrado y «Hoy».
- `aplicar-0053.sh` y `chat.sh` se ensayan con `DESTINO=local` y gh y curl falsos (`.superpowers/scripts/pruebas/probar-aplicar-0053.sh` y `probar-chat.sh`, diseño 16.9).

### Textos nuevos para el abogado

__TEXTOS_0053__

---

FIN_SECCION
TEXTOS=$(mktemp)
awk '/^Las referencias son del documento legal/{f=1} f{print} f && /[(]pregunta 35 del documento legal[)][?]$/{exit}' docs/superpowers/specs/2026-12-24-chat-tienda-design.md > "$TEXTOS"
node - "$SECCION" "$TEXTOS" <<'FIN_NODE'
const fs = require("fs");
const [seccion, textos] = process.argv.slice(2).map((f) => fs.readFileSync(f, "utf8"));
const ruta = "docs/runbooks/antes-de-encender.md";
let r = fs.readFileSync(ruta, "utf8");
if (r.includes("## §0053")) throw new Error("§0053 ya está");
if (!textos.startsWith("Las referencias son del documento legal") || !textos.trimEnd().endsWith("(pregunta 35 del documento legal)?"))
  throw new Error("Lo que se sacó del diseño no es la sección 18 completa");
const ancla = "## Etapa B · lo que falta para encender";
if (r.split("\n" + ancla + "\n").length !== 2) throw new Error("El ancla de la Etapa B no sale una sola vez");
r = r.replace("\n" + ancla + "\n", "\n" + seccion.replace("__TEXTOS_0053__\n", textos) + ancla + "\n");
const vieja = "las cinco nuevas y `tareas_hoy`. Esperado: **ninguna fila**.";
const nueva =
  "las cinco nuevas y `tareas_hoy`. Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.";
if (r.split(vieja).length !== 2) throw new Error("La línea de la huella de §0051 no sale una sola vez");
r = r.replace(vieja, nueva);
fs.writeFileSync(ruta, r);
FIN_NODE
rm -f "$SECCION" "$TEXTOS"
grep -n "^## §0053\|^## Etapa B\|__HUELLA_0053__\|Vale justo después de la 0051" docs/runbooks/antes-de-encender.md
~~~~

Esperado: el encabezado de §0053, la línea `__HUELLA_0053__` (dentro de §0053), la frase de §0051 y, al final, `## Etapa B · lo que falta para encender`. Si `node` lanza un error, **detente**: un ancla cambió.

- [ ] **Step 3: La huella, del archivo final (G27)**

Con la 0053 completa (las Tasks 1 a 4) aplicada en la base local, se sacan los 27 renglones y se ponen en lugar de `__HUELLA_0053__`:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
HUELLA=$(mktemp)
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -At > "$HUELLA" <<'SQL'
select string_agg(format('  (%L, %L, %L)', f.firma, md5(p.prosrc),
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid))),
       E',\n' order by f.firma)
  from unnest(array[
    'public._mensajes_inmutables()', 'public._chat_texto(text)', 'public._chat_crear_conversacion(uuid,uuid)',
    'public._chat_conversacion_clienta(text,text,uuid,boolean)', 'public._chat_fotos_vivas(uuid)',
    'public._chat_sin_leer_desde(uuid,text,bigint)',
    'public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)',
    'public.mensajes_clienta(text,text,uuid,bigint,bigint)',
    'public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)',
    'public.autorizar_foto_clienta(text,text,uuid,text,integer)', 'public.registrar_foto_clienta(text,text,uuid,text,text)',
    'public.marcar_leida_clienta(text,text,uuid,bigint)', 'public.foto_clienta(text,text,uuid,uuid)',
    'public.bandeja_mensajes_panel(text,text,integer)', 'public.conversacion_panel(uuid,bigint,bigint)',
    'public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)', 'public.abrir_conversacion_panel(uuid,uuid)',
    'public.marcar_leida_panel(uuid,bigint)', 'public.resolver_conversacion_panel(uuid)',
    'public.autorizar_foto_panel(uuid,text,integer)', 'public.registrar_foto_panel(uuid,text,text)',
    'public.mensajes_de_pedido_panel(uuid,integer)', 'public.fotos_mensajes_por_borrar(integer)',
    'public._premisa_aviso(public.avisos)', 'public._render_aviso(public.avisos)',
    'public.mantenimiento_diario()', 'public.tareas_hoy()'
  ]) as f(firma)
  join pg_proc p on p.oid = to_regprocedure(f.firma);
SQL
grep -c "^  ('public\." "$HUELLA"
node - "$HUELLA" <<'FIN_NODE'
const fs = require("fs");
const huella = fs.readFileSync(process.argv[2], "utf8").trimEnd();
const ruta = "docs/runbooks/antes-de-encender.md";
const r = fs.readFileSync(ruta, "utf8");
if (r.split("__HUELLA_0053__").length !== 2) throw new Error("__HUELLA_0053__ no sale una sola vez");
fs.writeFileSync(ruta, r.replace("__HUELLA_0053__", huella));
FIN_NODE
rm -f "$HUELLA"
```

Esperado: `27` antes de que corra `node`. Si sale otro número, **detente**: falta una función en la base local (la 0053 no está completa).

- [ ] **Step 4: Verla pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/runbook-0053.test.ts tests/integracion/runbook-0051.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0053.test.ts
```

Esperado: sin la variable, `runbook-0053` 8 en verde y 2 saltadas, y `runbook-0051` como quedó en la Task 4; con `PRUEBA_ENCENDIDO=1`, `runbook-0053` 10 de 10.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add docs/runbooks/antes-de-encender.md saskesita/tests/integracion/runbook-0053.test.ts
git commit -m "$(cat <<'EOF'
docs(0053): runbook §0053 con su huella de 27 y la frase de §0051

Previas a–e, verificación 1–4 y lecturas de la reversa con las marcas de 5.13;
la huella sale del archivo final (G27) y los textos para el abogado son los de
la sección 18 del diseño. runbook-0053.test.ts las corre contra la pila.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: Cierre de la parte 2 (G15)

**Files:**
- Modify: solo lo que la regresión obligue a arreglar en los archivos de esta parte (regla 1 de «Si algo se rompe»); nada ajeno.
- Test: toda la regresión de G15.

**Interfaces:**
- Consumes: todo lo de las Tasks 1 a 7.
- Produces: la base local desde cero con la 0053 completa (§1–§9) y la regresión en verde; lo que P3 a P7 consumen de esta parte (contrato sección 4, fila P3: «La 0053 completa, con su reversa y su runbook»).

- [ ] **Step 1: La base desde cero y la sesión de pruebas**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase db reset
node scripts/sembrar-qa.mjs
npx playwright test -c playwright.fase7a.config.ts --project setup
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') || '|' || (to_regprocedure('public.fotos_mensajes_por_borrar(integer)') is not null) || '|' || public.version_esquema() || '|' || coalesce((public._config('pedido_confiable')->>'activo')::boolean, false)"
```

Esperado al final: `0053|true|36|false`. Esta es la única vez que esta parte corre `npx supabase db reset` (G15).

- [ ] **Step 2: La regresión de siempre**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx tsc --noEmit
npm run lint
npm run test:ci
npm run test:db
```

Esperado: todo en verde. `test:db` incluye `chat-conservacion`, `chat-avisos`, `mantenimiento-purgas`, `tareas-hoy*`, `invariantes*` y `tests/rls/chat.test.ts`; las de `PRUEBA_ENCENDIDO=1` se saltan aquí y corren en el Step 3.

- [ ] **Step 3: Reversas, guardas y runbooks, cada archivo solo**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
for f in $(ls tests/integracion | grep -E '^(reversa|guarda|runbook)-[0-9]{4}\.test\.ts$' | sort); do
  echo "== $f"
  PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism "tests/integracion/$f" || echo "FALLÓ $f"
done
```

Esperado: ninguna línea `FALLÓ`. Entre ellas van `reversa-0053`, `guarda-0053` y `runbook-0053` de esta parte, y las de la 0045 a la 0052, que ya pasaron en la Task 5 (Step 5).

- [ ] **Step 4: Las E2E que toca la parte**

Esta parte solo cambia, del lado del código, `src/lib/auth/permisos.ts` y `src/lib/hoy/tareas.ts` (Task 4, Steps 4 y 5). Su E2E es la de «Hoy»; esta parte no la modifica (el caso con la tarjeta y su enlace es de P4·T8):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build
PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project admin tests/hoy-colas.admin.spec.ts
```

Esperado: en verde. La tarjeta «Mensajes sin contestar» sale en «Hoy» solo cuando su conteo es mayor que cero (`armarTarjetas`), y con la tienda apagada no hay conversaciones: la spec no la ve.

- [ ] **Step 5: Commit, solo si algo cambió**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git status --short
```

Si no sale nada, no hay commit. Si un arreglo de los Steps 2 a 4 tocó archivos de esta parte, van con su ruta explícita (solo las que muestra `git status`, y solo si son de esta parte; si es ajena, **detente**, regla 2 de «Si algo se rompe»):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add <cada ruta de esta parte que salió en git status>
git commit -m "$(cat <<'EOF'
test(0053): cierre de la parte 2 con la regresión completa

Arreglos que pidió la regresión de G15 en lo de esta parte.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

## Textos nuevos para el abogado

Esta parte no agrega textos que vea la clienta. Lo que nace aquí lo lee solo el personal en el panel: la tarjeta de «Hoy» «Mensajes sin contestar» (su texto y su enlace los fija P4·T8) y las claves del aviso, que el trabajador de correos convierte en texto en P5. La Task 7 junta en el runbook §0053 («Textos nuevos para el abogado») la sección 18 del diseño completa, copiada con `awk` desde la línea «Las referencias son del documento legal» hasta la de «(pregunta 35 del documento legal)?»: el Aviso de privacidad, los Términos, las políticas, la ficha de preventa, los correos de después de la compra y las tres preguntas.

## Autorrevisión

| Lo que pide el diseño o el contrato | Dónde |
|---|---|
| 5.1: `"mensajes"` en la unión `Seccion` y `mensajes: ["administradora", "auxiliar"]` en `PERMISOS_POR_SECCION` (`src/lib/auth/permisos.ts`) | Task 4 (Step 2, la prueba; Step 4, el cambio) |
| 7.2 y 12: `fotos_mensajes_por_borrar(p_tope)`, solo service role, con `{rutas, alerta}` y, con más del tope, ninguna ruta y la alerta (D28) | Task 1 (Steps 2 a 8) |
| 7.3: las cuatro redefinidas salen de su última versión, con la huella md5 de hoy revisada antes de copiar | Task 2 (Step 1), Task 3 (Step 1) y Task 4 (Step 1) |
| 9: un aviso por ronda, espera de 15 minutos, caducidad de 7 días, claves `chat:tienda:<id>` y `chat:clienta:<id>` | Task 2 (Step 2, casos 1 y 2) |
| 9: la premisa (leído, mensaje borrado, conversación borrada, `tomar_avisos`) | Task 2 (Step 2, caso 3; Step 4, el SQL de `_premisa_aviso`) |
| 9: el render de la invitada y de la cuenta, sin el texto del mensaje | Task 2 (Step 2, casos 4 y 5; Step 4, el SQL de `_render_aviso`) |
| 9: `con_cuenta` en los avisos de pedido | Task 2 (Step 2, caso 6) |
| 12: el borrado a los 12 meses, de las fotos pendientes y de las conversaciones vacías, y el recálculo de las marcas | Task 3 (Step 2, casos 1 a 11; Step 6, el SQL de `mantenimiento_diario`) |
| 12: las fotos viejas salen del tope de 50 por conversación (`CHAT_FOTOS_TOPE`) | Task 3 (Step 2, caso 9) |
| 15.3: invariantes C1 a C6 y `violacionesChat()` | Task 3 (Step 2, el `describe` de invariantes; Step 4, `invariantes_chat.sql` e `invariantes.ts`) |
| 5.4 y D8: las seis llaves nuevas de `mantenimiento_diario` al final | Task 3 (Step 5, `mantenimiento-purgas`; Step 6, el `return`) |
| 11 y D8: la cola `mensajes_sin_contestar` en el orden 2, con sus roles | Task 4 (Step 3, las pruebas de integración y la de rendimiento; Step 6, el script de node que arma §9) |
| 5.10: `PERMISOS_POR_SECCION.mensajes`, `COLAS` y `TARJETAS` | Task 4 (Step 2, la prueba unitaria; Steps 4 y 5, el código) |
| 11: el texto y el enlace del caso de la tarjeta y `tests/hoy-colas.admin.spec.ts` | No es de esta parte: P4·T8 (contrato, sección 6). Aquí solo se corre la E2E sin cambiarla (Task 8, Step 4) |
| D9: `runbook-0051` acepta la `tareas_hoy` redefinida | Task 4 (Step 8) |
| 16.3: los dos órdenes (primero el SQL; con el código viejo no cambia nada) | Task 7 (Step 2: «Los dos órdenes» y el «Orden» de la reversa en §0053) |
| 16.5: §6 a §9 de la 0053, cada una antes de `-- ── Cierre` y aplicada dos veces (G9) | Task 1 (Steps 5 y 6), Task 2 (Steps 4 y 5), Task 3 (Steps 6 y 7) y Task 4 (Steps 6 y 7) |
| 16.6 y 16.10: reversa con los cuerpos literales, que se niega con la 0054 y deja las tablas con datos | Task 5 (Steps 1, 2 y 4) |
| D10 y D24: `antesDe0053`, `sin0053` y `sin0051` que la llama primero | Task 5 (Step 3) |
| 16.10: `guarda-0053.test.ts` | Task 6 (Steps 1 y 2) |
| 16.6 y 5.13: §0053 con sus 13 marcas, la huella de 27 y la frase de §0051 | Task 7 (Steps 1 a 4) |
| 16.11: lo que difiere de producción (comentarios, historial, cron, Storage, conteos informativos) | Task 7 (previas b y e, iii, la reversa del depósito y `historialComoProduccion`) |
| 18: los textos para el abogado, en el runbook | Task 7 (Step 2) |
| G15: el cierre | Task 8 (Steps 1 a 4) |

## Notas para quien ejecuta

- **Orden.** Las Tasks van en orden. Las 1 a 4 escriben SQL de la 0053; las 5 a 7 lo leen. Si después de la Task 7 cambia el SQL de la 0053, se rehace el Step 3 de la Task 7 (la huella, G27) y, si cambió una de las cuatro de antes, la reversa (Task 5, Step 2).
- **P1 primero.** Esta parte empieza con la 0053 §1–§5 aplicada en local (Task 1, Step 1). La firma es `(text,text,integer)` (contrato 5.2, fila 14, corregida el 2026-12-29); si `bandeja_mensajes_panel(text,text,integer)` no existe, **detente** (P2-6).
- **La base local es compartida.** Todo lo que escribe va en `enTransaccion`, que se deshace. Lo que quita o redefine funciones o tablas (reversas, la 0053 completa, los bloques «tras la reversa») corre con `PRUEBA_ENCENDIDO=1 … --no-file-parallelism`, cada archivo solo (P2-2).
- **Copias literales.** La reversa y la base de §9 salen con `sed -n` de sus rangos. Antes, el Step que lo hace revisa la primera y la última línea; después, una prueba compara el md5 del cuerpo. Si un rango no cuadra, **detente** (P2-3): alguien cambió el archivo de origen.
- **Nada de producción.** Esta parte no toca `.superpowers/` (G13) ni se conecta a nada remoto. Los scripts `aplicar-0053.sh` y `chat.sh` que nombra el runbook son de P7.
- **El runbook.** §0053 se inserta con `node`, que revisa sus anclas; la huella se pega desde `psql` con la base local en la 0053 completa. No se escribe a mano ningún md5.
- **Tiempo.** Las pruebas con `PRUEBA_ENCENDIDO=1` de la reversa aplican la 0053 completa varias veces dentro de una transacción: cada una tarda hasta 2 minutos (`120_000`).
