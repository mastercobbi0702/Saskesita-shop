# Parte 5 · Los correos y el borrado de las fotos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los avisos del chat salgan por correo sin el texto ni las fotos: a la tienda, «Tienes un mensaje nuevo de …» con el botón a la conversación del panel; a la clienta, «Saskesita te contestó» (o «Saskesita te escribió» si la tienda escribió primero, opción 1) con un botón que abre su conversación. Los correos de después de la compra en los que lo único que le queda a la clienta es escribirnos dejan de invitar por WhatsApp (filas 2, 3, 5, 7 y 9 de 13.3) y su botón dice «Escribir un mensaje» y abre la conversación del pedido. Se borra `correoConfirmacionPedido` (fila 19), una prueba fija que ningún correo invite por WhatsApp fuera de la lista blanca (filas 10 a 18), y el cron diario borra las fotos del depósito `mensajes` que quedaron sin fila. Al final, los avisos del chat se prueban de punta a punta con el trabajador real y el Mailpit de la pila.

**Architecture:**
- `componer` (`src/lib/avisos/plantillas/componer.ts`) es el único que arma el HTML y el texto. Aprende dos llaves opcionales: `Render.con_cuenta` y `Contenido.botonChat`. Con enlace privado y número de pedido, `botonChat` cambia el texto del botón y lo manda a `<enlace>#mensajes` (invitada) o a `/cuenta/mensajes?pedido=…` (cuenta). Para la tienda y sin enlace, nada cambia.
- `src/lib/avisos/plantillas/mensajes.ts` (nuevo) tiene las dos plantillas del chat. Leen solo las llaves de `datos` que arma `_render_aviso` (P2·T2): `nombre`, `pedido_numero`, `ruta` y `tienda_primero`. Nunca el texto ni las fotos.
- `pago.ts` pone `botonChat: "Escribir un mensaje"` en sus cinco ramas de 13.3 con una constante **sin** `export` (`index.ts` reparte como plantilla todo lo que `pago.ts` exporta).
- El trabajador (`src/lib/avisos/procesar.ts`), la ruta `/api/avisos/procesar` y `src/lib/correo/resend.ts` no cambian.
- El cron `liberar-reservas` suma `borrarFotosMensajes`, gemela de `limpiarHuerfanos`, antes de `liberar_reservas_vencidas` (diseño 12, paso 2).
- Las pruebas de punta a punta: una de integración con el trabajador real, un puente del cliente admin a la transacción de la prueba y el Mailpit de la pila; y tres E2E que adelantan el `enviar_desde` de sus avisos y llaman a `/api/avisos/procesar` con la clave del cron (`adelantarAvisosChat`).

**Tech Stack:** TypeScript estricto (el `tsc` del repo revisa también `tests/`), Next.js 16 (esta parte solo toca una ruta de API: antes de tocarla se lee `saskesita/AGENTS.md` y la guía de Route Handlers en `saskesita/node_modules/next/dist/docs/`), Vitest (proyectos `unit`, `contract` e `integracion`), Playwright con la configuración local `playwright.fase7a.config.ts` (puerto 3100), el compilador de TypeScript (paquete `typescript`, ya instalado) para leer las cadenas de las plantillas, y la pila local de Supabase de este worktree (API 54331, base 54332, Mailpit 54334).

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`. Secciones: 9 (los dos correos, `botonChat` y `con_cuenta`); 12, paso 2 (el borrado de las fotos en el cron de Vercel); 13.3, filas 2, 3, 5, 7 y 9 (textos nuevos), filas 12 a 18 (lista blanca), fila 19 (`correoConfirmacionPedido`) y «Cómo lleva cada correo al chat» (`botonChat` en cinco ramas y el comentario de `pago.ts:289`); 15.1 (pruebas de correos, cron y avisos); 15.2 (recorridos 1, 2 y 3, en lo que toca al correo).

**Contrato:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/plans/2026-12-28-chat-00-contrato.md`.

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

- **P5-1 · Lo que no toca esta parte.**
  - Las filas 1, 4, 6 y 8 de 13.3 y sus pruebas (`plantillas-pago.test.ts` de las filas 1, 4 y 6; `plantillas-avisos.test.ts:470` y `:742`): son de P3·T8 (D5). La única excepción es la forma sin fecha de `tercerRechazo` (decidida el 2026-12-29): T3 cambia «antes del la fecha que ves en «Mi pedido»» por «antes de la fecha que ves en «Mi pedido»», sin tocar el texto con fecha que deja P3·T8. La misma corrección cubre dos frases más de `comprobante_rechazado`, que no son filas de 13.3 y no tienen dueño en P3·T8: «Sube el comprobante del resto antes del …» (`subeElResto`) y «Sube otro antes del …»; con fecha, su texto no cambia.
  - Las filas 10 y 11 (`BONIFICACION_33` y `BONIFICACION_94`): no cambian en este PR y no llevan `botonChat` (diseño 13.3).
  - `src/lib/avisos/procesar.ts`, `src/app/api/avisos/procesar/route.ts` y `src/lib/correo/resend.ts`: el trabajador no cambia.
  - La 0053 (`_render_aviso`, `_premisa_aviso`, `fotos_mensajes_por_borrar`), `src/types/supabase.ts` y `«Mi pedido»` (`LoQueSigue.tsx`): son de P1, P2 y P3.
- **P5-2 · Los correos solo van al Mailpit de la pila.**
  - En la integración, `vi.stubEnv("RESEND_API_KEY", "")` y `vi.stubEnv("CORREO_PRUEBA_MAILPIT", urlMailpit())` antes de llamar al trabajador.
  - En las E2E, `RESEND_API_KEY=` vacía y un `CRON_SECRET` desechable en la orden (`CRON_SECRET=desechable-chat`). Nunca una clave real de Resend; nunca se lee un `.env*` para buscarla.
- **P5-3 · `botonChat` solo donde lo pide 13.3.** Las cinco ramas de `pago.ts` y `te_contestamos`. Ningún correo a la tienda lo usa (`componer` lo ignora con `paraTienda`), ni los de las filas 10 y 11, ni el de `pedido_recibido`.
- **P5-4 · Las anclas son las de esta rama más lo que dejan P3·T8 y P4 (G26).** Los números de línea de este plan son los de la rama `feat/chat`, que va sobre `main` 693728a; su cabeza al empezar la construcción es `e3e6852` («docs(chat): planes de las siete partes…») o un commit de documentos encima, y los números de línea del código no cambiaron (los dos archivos de #127 y #128 no los cita nadie); P3·T8 cambia líneas de `pago.ts` (filas 1, 4 y 6), así que se busca el texto, no el número. Si un ancla no está, la tarea se detiene (contrato, sección 3, «Si algo se rompe», 3).
- **P5-5 · Rojo por mutación.** T5 y la prueba de integración de T7 no agregan código de producción: prueban que su prueba falla cambiando a propósito un archivo **ya comprometido** por una tarea anterior y lo regresan con `git restore <ese archivo>`. Antes de seguir, `git diff --exit-code <ese archivo>` sale con 0.
- **P5-6 · Lo que se deja en la base.** La prueba de integración de T7 trabaja dentro de `enTransaccion` (todo se deshace). Las E2E comprometen lo suyo con `MARCA`, como las demás specs encendidas; `adelantarAvisosChat` deja la bandeja en pausa al salir.

## Mapa de archivos

Rutas desde la raíz del worktree. Todo vive en git salvo `saskesita/playwright.fase7a.config.ts` (local, no versionado: solo se usa, no se cambia).

| Archivo | Tarea | Qué |
|---|---|---|
| `saskesita/src/lib/avisos/plantillas/componer.ts` | 1 | Modificar: `con_cuenta` en `Render`, `botonChat` en `Contenido`, la constante `chat` del diseño 9 y su rama en `destino`. |
| `saskesita/tests/unit/plantillas-avisos.test.ts` | 1, 2, 3 | Modificar: el import de `componer` y un `describe` al final (T1); `MAPA`, `DATOS_DEL_TIPO` y un `describe` al final (T2); `:773` y `:1284-1294` (T3). |
| `saskesita/src/lib/avisos/plantillas/mensajes.ts` | 2 | Crear: `tienda_mensaje_nuevo` y `te_contestamos` (5.11, literal). |
| `saskesita/src/lib/avisos/plantillas/index.ts` | 2 | Modificar: el import, `TIPOS_AVISO` (57 tipos) y `...mensajes` en `PLANTILLAS`. |
| `saskesita/tests/contract/avisos-procesar.test.ts` | 2, 3 | Modificar: `import type { Render }` (T2) y un `describe` al final por tarea. |
| `saskesita/src/lib/avisos/plantillas/pago.ts` | 3 | Modificar: `ESCRIBIR` y `antesDel`, `botonChat` en las cinco ramas, filas 2, 3, 5 y 7, el comentario de `:289` y la forma sin fecha de `tercerRechazo` (`:102-104`, con sus llamadas de `:127` y `:250`), de la fila 5 y de `subeElResto` y «Sube otro» en `comprobante_rechazado` (`:205-208`, `:238`, `:243` y `:252`). |
| `saskesita/src/lib/avisos/plantillas/dinero.ts` | 3 | Modificar: fila 9 (`:273`). |
| `saskesita/tests/unit/plantillas-pago.test.ts` | 3 | Modificar: los imports de `:8-9`, `:188`, `:291`, `:399`, `:406`, `:460`, `:464` y dos `describe` al final. |
| `saskesita/tests/integracion/preventa-plazo-nuevo.test.ts` | 3 | Modificar: `:408-412` (la fila 5 en el correo). |
| `saskesita/tests/integracion/preventa-revertir-pena.test.ts` | 3 | Modificar: `:445` (la fila 2 en el correo). |
| `saskesita/src/lib/correo/plantillas.ts` | 4 | Modificar: borrar `correoConfirmacionPedido` (`:75-136`), sus dos imports (`:1-2`) y `SUAVE` (`:11`). |
| `saskesita/tests/unit/correo-plantillas-enlace.test.ts` | 4 | Modificar: quitar el caso de `:22-28`, su nombre del import de `:7` y sus datos de `:8-19`; un `describe` nuevo al final. |
| `saskesita/tests/unit/whatsapp-correos.test.ts` | 5 | Crear. |
| `saskesita/src/app/api/cron/liberar-reservas/route.ts` | 6 | Modificar: `borrarFotosMensajes`, su llamada y `fotos_mensajes` en la respuesta. |
| `saskesita/tests/contract/cron-jobs.test.ts` | 6 | Modificar: un `describe` al final. |
| `saskesita/tests/integracion/chat-avisos.test.ts` | 7 | Modificar: los imports que falten, el puente del cliente admin y un `describe` al final. |
| `saskesita/tests/helpers/chat-e2e.ts` | 7 | Modificar: `adelantarAvisosChat` al final (5.12). |
| `saskesita/tests/chat-clienta.encendido.spec.ts` | 7 | Modificar: un `test(…)` antes del `});` que cierra el `test.describe` principal. |
| `saskesita/tests/chat-invitada.encendido.spec.ts` | 7 | Modificar: un `test(…)` antes del `});` que cierra el `test.describe` principal. |
| `saskesita/tests/chat-panel.encendido.spec.ts` | 7 | Modificar: un `test(…)` antes del `});` que cierra el `test.describe` principal. |

T8 no tiene archivo propio: corre el cierre (G15) y solo hace commit si algo cambió.

## Interfaces que comparte todo el plan

Copia exacta de lo que esta parte usa o produce de la sección 5 del contrato. Después, lo que la parte define para sí misma.

**Del contrato, 5.2 (las filas 7 y 23 y los nombres de sus argumentos):**

Todas llevan `set search_path = ''`. «definer» quiere decir `security definer`. Permisos (G5): primero `revoke all on function <firma> from public, anon, authenticated, service_role;` y después el `grant execute` de la columna. «Nadie» quiere decir sin `grant`.

| # | Firma (como la lee `to_regprocedure`) | Regresa | Atributos | `grant execute` a | Tarea |
|---|---|---|---|---|---|
| 7 | `public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)` | `jsonb` | definer, volatile, plpgsql | nadie | P1·T2 |
| 23 | `public.fotos_mensajes_por_borrar(integer)` | `jsonb` | definer, stable, plpgsql | `service_role` | P2·T1 |

**Nombres de los argumentos y valores por omisión**, los del diseño 7.1 y 7.2:
- 2 `p_texto`; 3 `p_cliente_id, p_pedido_id`; 4 `p_numero, p_token, p_auth_uid, p_crear`; 5 `p_conversacion_id`; 6 `p_conversacion_id, p_autor, p_leido_hasta`; 7 `p_conversacion_id, p_autor, p_personal_id, p_acceso_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`.
- 8 `p_numero, p_token, p_auth_uid, p_desde_id bigint default null, p_antes_id bigint default null`; 9 `p_numero, p_token, p_auth_uid, p_pedido_numero, p_texto, p_fotos, p_visto_hasta`; 10 `p_numero, p_token, p_auth_uid, p_mime, p_tamano`; 11 `p_numero, p_token, p_auth_uid, p_ruta, p_sha256`; 12 `p_numero, p_token, p_auth_uid, p_hasta_id`; 13 `p_numero, p_token, p_auth_uid, p_foto_id`.
- 14 `p_filtro text default 'todas', p_q text default null, p_pagina integer default 1` (por eso la firma de la fila 14 es `(text,text,integer)`, corregida el 2026-12-29); 15 `p_id, p_desde_id bigint default null, p_antes_id bigint default null`; 16 `p_conversacion_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`; 17 `p_cliente_id, p_pedido_id`; 18 `p_conversacion_id, p_hasta_id`; 19 `p_conversacion_id`; 20 `p_conversacion_id, p_mime, p_tamano`; 21 `p_conversacion_id, p_ruta, p_sha256`; 22 `p_pedido_id, p_limite integer default 5`; 23 `p_tope integer default 1000`.

**Del contrato, 5.3 (las funciones 7 y 23):**

**7 · `_chat_registrar_mensaje`** → `{"ok": true, "mensaje_id": bigint}` o `{"ok": false, "error": …}`. Los pasos 1 a 8 del diseño 7.1, en ese orden, con estos detalles:
- Errores, en el orden en que se revisan: `CHAT_NO_EXISTE`, `CHAT_TEXTO_LARGO` (más de 2,000 con `char_length` del texto ya pasado por `_chat_texto`), `CHAT_FOTOS_MAXIMO` (más de 3), `CHAT_MENSAJE_VACIO` (texto `''` y sin fotos), `CHAT_FOTO_VENCIDA` y `CHAT_ESPERA`.
- Fotos (paso 5): una nula o repetida en `p_fotos` da `CHAT_FOTO_VENCIDA`. Se bloquean con `for update` las de `id = any(p_fotos)` que cumplan `conversacion_id = p_conversacion_id`, `subida_por = p_autor`, `mensaje_id is null`, `sha256 is not null` y `subida_en >= now() - interval '24 hours'`. Si no son todas, `CHAT_FOTO_VENCIDA`.
- Límite (paso 6), solo de la clienta: `if not public.consumir_rate_limit('chat:' || p_conversacion_id, 20, 600) then return … 'CHAT_ESPERA'`.
- Antes de insertar se guarda el id máximo de la conversación: es el tope de la marca de lo leído del que manda.
- Inserta en `mensajes` (`texto` normalizado, `personal_id`, `acceso_id` y `pedido_id` de los argumentos) y pega las fotos: `update public.mensajes_fotos set mensaje_id = v_id where id = any(p_fotos)`. Si `row_count` no es igual a `cardinality(p_fotos)`, `raise exception 'CHAT_FOTO_VENCIDA'`.
- Marcas (paso 8), según 6.2:
  - de la clienta: `esperando_desde = coalesce(esperando_desde, now())`, `estado = 'abierta'`, `resuelta_en = null`, `resuelta_por = null`, su lado de lo leído con `p_visto_hasta`, y `tienda_sin_leer_desde = coalesce(tienda_sin_leer_desde, now())`;
  - de la tienda: `esperando_desde = null`, su lado de lo leído con `p_visto_hasta`, y `clienta_sin_leer_desde = coalesce(clienta_sin_leer_desde, now())`;
  - los dos: `ultimo_mensaje_en = now()` y `ultimo_autor = p_autor`.
- Avisos (sección 9). Solo si el `*_sin_leer_desde` del otro lado **era nulo** antes de este mensaje:
  - de la clienta: `perform public._encolar_aviso(coalesce(c.pedido_id, p_pedido_id), 'tienda_mensaje_nuevo', 'tienda', jsonb_build_object('conversacion_id', c.id, 'mensaje_id', v_id), 'chat:tienda:' || v_id, now() + interval '7 days', now() + interval '15 minutes');`
  - de la tienda: `perform public._encolar_aviso(c.pedido_id, 'te_contestamos', 'clienta', jsonb_build_object('conversacion_id', c.id, 'mensaje_id', v_id), 'chat:clienta:' || v_id, now() + interval '7 days', now() + interval '15 minutes');`

**23 · `fotos_mensajes_por_borrar`** → `{"rutas": [text], "alerta": text|null}`. Gemela de `subidas_huerfanas` (`0036:4448-4476`):
- `perform public._solo_servidor();`
- Rutas: los objetos de `storage.objects` con `bucket_id = 'mensajes'` y `created_at < now() - interval '24 hours'`, sin fila en `mensajes_fotos` con `ruta = o.name`, ordenados por `name`.
- Si son más que `coalesce(p_tope, 1000)`: `{"rutas": [], "alerta": format('Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.', <cuántas>, <tope>)}`. Si no, `{"rutas": [...], "alerta": null}`.

**Del contrato, 5.5 (completa):**

### 5.5 Avisos: tipos, premisa y render (P2·T2)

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

**Del contrato, 5.11 (completa):**

### 5.11 Correos y cron

**`src/lib/avisos/plantillas/componer.ts`** (P5·T1):
- `Render`: inmediatamente después de `  pedido: PedidoRender | null;`, el renglón `  con_cuenta?: boolean;`, con un comentario de una línea (0053: el pedido es de una cuenta; los renders de antes no lo traen).
- `Contenido`: inmediatamente después de `  boton?: string;`, el renglón `  botonChat?: string;`, con su comentario (con enlace privado, el botón dice esto y abre la conversación del pedido).
- `componer`: inmediatamente después de `  const numero = r.pedido?.numero ?? null;`, la constante `chat` del diseño 9, literal. En `destino`, inmediatamente antes de la línea `    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }`, la línea `    : c.botonChat && chat ? { texto: c.botonChat, href: chat }`.
- Para la tienda (`ctx.paraTienda`) y sin enlace, nada cambia.

**`src/lib/avisos/plantillas/mensajes.ts`** (P5·T2). Las llaves de `datos` son las de 5.5:
```ts
import { PlantillaIncompleta, type Plantilla } from "./componer";

/** Los dos correos del chat (0053, diseño 9): nunca llevan el texto ni las fotos. */
type DatosChat = {
  nombre?: string | null;
  pedido_numero?: string | null;
  ruta?: string | null;
  tienda_primero?: boolean;
};

export const tienda_mensaje_nuevo: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  if (!d.ruta) throw new PlantillaIncompleta("tienda_mensaje_nuevo sin ruta");
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  return {
    asunto: `Tienes un mensaje nuevo de ${d.nombre ?? "una clienta"}${numero ? ` (pedido ${numero})` : ""}`,
    titulo: "Tienes un mensaje nuevo",
    parrafos: [
      `${d.nombre ?? "Una clienta"} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.`,
    ],
    ruta: d.ruta,
  };
};

export const te_contestamos: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  const primero = d.tienda_primero === true; // opción 1: la tienda escribió primero
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  const boton = primero ? "Leer el mensaje" : "Leer la respuesta";
  const donde = r.con_cuenta === true ? "léelo en Mi cuenta → Mensajes." : "léelo en «Mi pedido».";
  const titulo = primero ? "Saskesita te escribió" : "Saskesita te contestó";
  return {
    asunto: titulo,
    titulo,
    parrafos: [
      `${primero ? "Tienes un mensaje de Saskesita" : "Tienes una respuesta de Saskesita"}${numero ? ` sobre tu pedido ${numero}` : ""}. Por seguridad, el mensaje no viene en este correo: ${donde}`,
    ],
    botonChat: boton,
    ...(d.ruta ? { ruta: d.ruta, boton } : {}),
  };
};
```
- De invitada: el botón sale de `botonChat` y lleva a `<enlace>#mensajes`. De cuenta no hay pedido ni enlace: el botón sale de `ruta` (`/cuenta/mensajes`) con `boton`.
- `src/lib/avisos/plantillas/index.ts`:
  - `import * as mensajes from "./mensajes";` inmediatamente después de `import * as estado from "./estado";`;
  - en `TIPOS_AVISO`, entre `  "preventa_nueva_fecha",` y `] as const;`, las líneas `  // Chat (0053)` y `  "tienda_mensaje_nuevo", "te_contestamos",` (57 tipos);
  - en `PLANTILLAS`, `  ...mensajes,` inmediatamente después de `  ...avisame,`.
- `tests/unit/plantillas-avisos.test.ts`: en `MAPA`, inmediatamente después de `  "envio_corregido",`, las líneas `  // Chat (0053): los dos correos de los mensajes.` y `  "tienda_mensaje_nuevo", "te_contestamos",`. Los dos tipos ponen sus `datos` en `DATOS_DEL_TIPO` (la ruta, y un nombre con `<script>` para la prueba de escape).

**`src/app/api/cron/liberar-reservas/route.ts`** (P5·T6). Una función nueva, inmediatamente después de `limpiarHuerfanos` (su `}` de cierre):
```ts
// 0053 (diseño 12, paso 2): las fotos del depósito `mensajes` sin fila. Corre antes de liberar_reservas_vencidas.
async function borrarFotosMensajes(supabase: Admin): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("fotos_mensajes_por_borrar", { p_tope: 1000 });
    if (error) {
      capturarError("cron.fotos_mensajes.fallo", error);
      return null;
    }
    const { rutas, alerta } = (data ?? {}) as { rutas?: string[]; alerta?: string | null };
    if (alerta) capturarError("cron.fotos_mensajes.alerta", new Error(alerta));
    if (!rutas?.length) return 0;
    for (let i = 0; i < rutas.length; i += 100) {
      const { error: e } = await supabase.storage.from("mensajes").remove(rutas.slice(i, i + 100));
      if (e) {
        capturarError("cron.fotos_mensajes.borrado_fallo", e);
        return null;
      }
    }
    return rutas.length;
  } catch (e) {
    capturarError("cron.fotos_mensajes.fallo", e);
    return null;
  }
}
```
- Se llama con `  const fotosMensajes = await borrarFotosMensajes(supabase);` inmediatamente antes de `  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");`.
- La respuesta suma `fotos_mensajes: fotosMensajes,` inmediatamente después de `    huerfanos,`. La del 500 no cambia.
- Una tanda que falla detiene las que siguen: lo que quede se borra al día siguiente.

**Del contrato, 5.12 (lo que usa esta parte):**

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
// P4·T10
/** La lista de mensajes (role="log") dentro de #contenido. */
export function mensajesPanel(page: Page): Locator;
/** El renglón de la bandeja que enlaza a esa conversación. */
export function filaBandeja(page: Page, conversacionId: string): Locator;
/** Escribe en «Tu mensaje» (dentro de #contenido), pulsa «Enviar» y espera el mensaje en la lista. */
export async function contestarEnPanel(page: Page, texto: string): Promise<void>;
/** Agrega fotos con el input de «Agregar fotos» (dentro de #contenido) y espera a que «Enviar» se habilite. */
export async function adjuntarEnPanel(page: Page, archivos: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void>;
/** _chat_registrar_mensaje como postgres, del lado de la clienta: el mismo efecto que escribir en la tienda web. */
export async function escribeLaClienta(o: { conversacionId: string; texto: string; pedidoId?: string | null }): Promise<number>;
// P5·T7
/**
 * Pone `enviar_desde` en el pasado a los avisos pendientes de esa conversación, quita la pausa de la bandeja
 * (como abrirBandejaDe), llama POST /api/avisos/procesar con `Bearer ${process.env.CRON_SECRET}` hasta que no
 * quede ninguno pendiente de ella (cinco vueltas como máximo) y vuelve a pausar (como cerrarBandeja).
 */
export async function adelantarAvisosChat(request: APIRequestContext, conversacionId: string): Promise<void>;
```

**E2E que crecen en varias partes.** La parte que crea un spec deja un solo `test.describe` principal. Las que siguen agregan sus `test(…)` al final de ese `describe`, inmediatamente antes de su `});` de cierre, sin tocar los que ya están.

**E2E con la tienda encendida y apagada.**
- Toda prueba que llame a `apagarTienda()` (`tests/helpers/encendido.ts`) para comprobar algo «apagado» lleva `test.skip(TIENDA_ENCENDIDA, …)` (`tests/helpers/entorno.ts`). Sin eso, la corrida nocturna (`TIENDA_ENCENDIDA=1`) la rompe, porque `apagarTienda` regresa a la configuración del globalSetup, que ya está encendida.
- Toda orden que corre los proyectos `encendido` o `encendido-movil` lleva `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=` (G11), y su «Esperado» pide «ninguna saltada». `CRON_SECRET=desechable-chat` es el único valor desechable de todos los planes: no dispara gitleaks.
- Toda orden con `TIENDA_ENCENDIDA=1` (la pasada encendida de cualquier proyecto, como `compra-topes.dinero.spec.ts` en P3·T8 y P3·T10) lleva también `--workers 1` y `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`. Sin ellas, el globalSetup (`tests/global-encendida.ts`, que llama a `revisarOrdenEncendida` de `tests/helpers/guardas-encendida.ts`) se niega con «No se encendió nada.» y la orden falla.

**Del contrato, 7.5 y 7.6 (las decisiones de esta parte):**

- **D26 · El borrado de las fotos en el cron.**
  - Qué: `borrarFotosMensajes`, con las claves de Sentry `cron.fotos_mensajes.fallo`, `cron.fotos_mensajes.alerta` y `cron.fotos_mensajes.borrado_fallo`. Una tanda que falla detiene las que siguen y la función regresa `null` (5.11).
  - Por qué: es la gemela de `limpiarHuerfanos` (`src/app/api/cron/liberar-reservas/route.ts:22-38`), con sus mismas claves. Lo que no se borró hoy lo vuelve a encontrar `fotos_mensajes_por_borrar` mañana. Que corra antes de `liberar_reservas_vencidas` y en tandas de 100 ya lo dice el diseño (12).
- **D27 · Lo que lleva el render del chat y cómo lo usan las plantillas.**
  - Qué: las llaves de 5.5. `pedido` es solo `{id, numero}`; `datos` suma `nombre`, `pedido_numero`, `ruta` y `tienda_primero`; `ruta` es nula para la invitada. En las plantillas (5.11): sin nombre, «una clienta» o «Una clienta»; `tienda_mensaje_nuevo` sin `ruta` lanza `PlantillaIncompleta`; en `te_contestamos`, el título es el asunto.
  - Por qué: `componer` solo lee el número del pedido (`componer.ts:379`), y los ayudantes de `procesar.ts` solo miran `pedido` en sus propios tipos (`entrega-corregida.ts:13`, `faltante.ts:29`, `sin-pena.ts:19`): así el aviso no carga dirección, pagos ni montos. La invitada abre su chat con el enlace privado (`botonChat`), no con una ruta. Un correo a la tienda sin el enlace al panel no le sirve a nadie: mejor que falle y quede anotado en el aviso (`procesar.ts:128-132`).
- **D28 · El texto de la alerta de `fotos_mensajes_por_borrar`.**
  - Qué: «Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.» (5.3, función 23).
  - Por qué: es la de `subidas_huerfanas` (`0036_pedido_confiable.sql:4469`) con el depósito del chat; quien la lea en Sentry ya conoce la forma.
- **D30 · Cómo crecen los archivos compartidos.**
  - Qué: «al final» y sin reordenar (sección 6); cada spec E2E tiene un solo `test.describe` principal, y las partes que siguen agregan sus `test(…)` antes de su `});` (5.12); en el chat no hay `after()`, `updateTag` ni `revalidateTag` (G16).
  - Por qué: los siete planes se escriben sin verse; con estas reglas, cada ancla sigue siendo válida cuando llega la parte siguiente. El chat no tiene caché que invalidar: lee cada 10 s.
- **D36 · `te_contestamos` sin pedido.** Sin número, el cuerpo no dice «sobre tu pedido» (5.11). Por qué: problema 5 de la sección 8.

**Del diseño, 9 (lo que esta parte usa tal cual):**

La premisa de los dos avisos (la escribe P2·T2 en `_premisa_aviso`; aquí solo se usa: un aviso cuyo mensaje ya se leyó se descarta con `'premisa'` al tomarlo):

```sql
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
```

La constante `chat` de `componer` (T1 la copia literal, con la sangría de la función):

```ts
const chat = ctx.enlace && numero
  ? r.con_cuenta
    ? `${ctx.sitio}/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`
    : `${ctx.enlace}#mensajes`
  : null;
// en destino, antes de «Ver mi pedido»:
//   : c.botonChat && chat ? { texto: c.botonChat, href: chat }
```

**Lo que define esta parte:**

| Qué | Dónde | Forma |
|---|---|---|
| `ESCRIBIR` | `src/lib/avisos/plantillas/pago.ts`, **sin** `export` (lo que exporta `pago.ts` se reparte como plantilla, `pago.ts:96-99`) | `const ESCRIBIR = "Escribir un mensaje";` |
| `antesDel` | `src/lib/avisos/plantillas/pago.ts`, **sin** `export`, como `ESCRIBIR` | `const antesDel = (iso?: string \| null) => (iso ? \`antes del ${fechaHora(iso)}\` : "antes de la fecha que ves en «Mi pedido»");` |
| `botonChat` en `pago.ts` | las cinco ramas de 13.3 | `recordatorio_pago` con `sin_subida`; el ayudante `correo(pideOtro, …)` de `comprobante_rechazado` cuando `pideOtro` es falso; `plazo_extendido` con `plazo_nuevo` y `sin_subida`; `cancelado_plazo` de contra entrega con `tardio`; `cancelado_plazo` de transferencia con `tardio`, `sin_intentos` y sin `recibido` |
| `borrarFotosMensajes` | `src/app/api/cron/liberar-reservas/route.ts`, sin `export` | `async function borrarFotosMensajes(supabase: Admin): Promise<number \| null>` (5.11, literal) |
| La respuesta 200 del cron | la misma ruta | `{ ok: true, resultado, recordatorios, avisos, huerfanos, fotos_mensajes }`: `fotos_mensajes` es el número de fotos borradas, `0` si no había ninguna (o si llegó la alerta del tope) y `null` si algo falló. La del 500 no cambia. |
| Las claves de Sentry del cron (D26) | la misma ruta | `cron.fotos_mensajes.fallo`, `cron.fotos_mensajes.alerta` y `cron.fotos_mensajes.borrado_fallo` |
| `adelantarAvisosChat` | `tests/helpers/chat-e2e.ts`, al final | La firma y el JSDoc de 5.12, literales. Además aparta (los descarta con `ultimo_error = 'e2e_chat'`) los avisos de **otras** conversaciones que ya podían salir, como `descartarAjenos` de `tests/correos-bandeja.encendido.spec.ts`: la ruta toma 20 por vuelta y por `id`, y sin eso los de la conversación podrían no entrar. |

**Los textos de los correos** (T2 los escribe; T2 y T7 los prueban letra por letra):

| Correo | Asunto (y título) | Párrafo | Botón |
|---|---|---|---|
| `tienda_mensaje_nuevo` | «Tienes un mensaje nuevo de {nombre}» o, sin nombre, «… de una clienta»; con número, al final « (pedido {número})». Título: «Tienes un mensaje nuevo». | «{nombre o «Una clienta»} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.» | «Abrir en el panel» → `{sitio}/panel/mensajes/{conversación}` |
| `te_contestamos` de invitada | «Saskesita te contestó» | «Tienes una respuesta de Saskesita sobre tu pedido {número}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».» | «Leer la respuesta» → `{enlace}#mensajes` |
| `te_contestamos` de cuenta (D36) | «Saskesita te contestó» | «Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.» | «Leer la respuesta» → `{sitio}/cuenta/mensajes` |
| `te_contestamos`, la tienda escribió primero (opción 1), invitada | «Saskesita te escribió» | «Tienes un mensaje de Saskesita sobre tu pedido {número}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».» | «Leer el mensaje» → `{enlace}#mensajes` |
| `te_contestamos`, la tienda escribió primero (opción 1), cuenta | «Saskesita te escribió» | «Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.» | «Leer el mensaje» → `{sitio}/cuenta/mensajes` |
| Las cinco ramas de 13.3 | sin cambio | las filas 2, 3, 5 y 7 (T3) | «Escribir un mensaje» → `{enlace}#mensajes` o, con `con_cuenta`, `{sitio}/cuenta/mensajes?pedido={número}` |

---

### Task 1: `componer` con `botonChat` y `con_cuenta`

**Files:**
- Modify: `saskesita/src/lib/avisos/plantillas/componer.ts`
  - ancla `  pedido: PedidoRender | null;` (`:103`, dentro de `Render`): después, el renglón de `con_cuenta`;
  - ancla `  boton?: string;` (`:170`, dentro de `Contenido`): después, el renglón de `botonChat`;
  - ancla `  const numero = r.pedido?.numero ?? null;` (`:379`, dentro de `componer`): después, la constante `chat`;
  - ancla `    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }` (`:382`): antes, la rama de `botonChat`.
- Test: `saskesita/tests/unit/plantillas-avisos.test.ts`
  - ancla `import { componer, fechaHora, PlantillaIncompleta, type Render } from "@/lib/avisos/plantillas/componer";` (`:9`): suma `type Contenido, type Contexto`;
  - al final del archivo (después de su último `});`, hoy `:1505`): un `describe` nuevo.

**Interfaces:**
- Consumes: `Render`, `Contenido`, `Contexto` y `componer` de hoy; `renderCompleto` (`tests/fixtures/render-aviso.ts`); la constante `chat` del diseño 9 (copiada arriba).
- Produces: `Render.con_cuenta?: boolean` y `Contenido.botonChat?: string` (5.11), que usan T2 y T3, y el botón del diseño 9 en `componer`.

**Depende de:** P2·T2 (el render que trae `con_cuenta`) y P3 (contrato, sección 2). Esta tarea no lee la base.

- [ ] **Step 1: Escribir la prueba que falla**

En `saskesita/tests/unit/plantillas-avisos.test.ts`, la línea 9:

```ts
import { componer, fechaHora, PlantillaIncompleta, type Render } from "@/lib/avisos/plantillas/componer";
```

pasa a:

```ts
import { componer, fechaHora, PlantillaIncompleta, type Contenido, type Contexto, type Render } from "@/lib/avisos/plantillas/componer";
```

Y al final del archivo, después de su último `});`:

```ts

// P5·T1 (diseño 9 y 13.3; contrato 5.11): con enlace privado, `botonChat` cambia el botón y lo lleva
// a la conversación del pedido: la invitada, a `<enlace>#mensajes`; con `con_cuenta`, a «Mi cuenta →
// Mensajes» con su pedido. Para la tienda y sin enlace nada cambia, y el pie de la clienta se queda.
describe("componer · botonChat y con_cuenta (0053, P5·T1)", () => {
  const clienta: Contexto = { enlace: ENLACE, sitio: SITIO, paraTienda: false };
  const contenido = (extra: Partial<Contenido> = {}): Contenido => ({
    asunto: "Asunto",
    titulo: "Título",
    parrafos: ["Un párrafo."],
    ...extra,
  });
  const r = renderCompleto({ tipo: "pago_verificado" });
  const PIE_WA = `WhatsApp: https://wa.me/527443370833?text=${encodeURIComponent("Hola, te escribo por mi pedido SK-01023")}`;

  it("con botonChat y enlace, el botón dice botonChat y abre <enlace>#mensajes", () => {
    const { html, texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), r, clienta);
    expect(texto).toContain(`Escribir un mensaje: ${ENLACE}#mensajes`);
    expect(html).toContain(`href="${ENLACE}#mensajes"`);
    expect(html).toContain(">Escribir un mensaje</a>");
    expect(texto).not.toContain("Ver mi pedido");
  });

  it("con con_cuenta, el botón abre /cuenta/mensajes?pedido=… y el correo no trae /p/", () => {
    const { html, texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), { ...r, con_cuenta: true }, clienta);
    expect(texto).toContain(`Escribir un mensaje: ${SITIO}/cuenta/mensajes?pedido=SK-01023`);
    expect(html).toContain(`href="${SITIO}/cuenta/mensajes?pedido=SK-01023"`);
    expect(html).not.toContain("/p/");
    expect(texto).not.toContain("/p/");
  });

  it("el número del pedido va codificado en el enlace de la cuenta", () => {
    const raro = { ...r, con_cuenta: true, pedido: { ...r.pedido!, numero: "SK 01&23" } };
    const { texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), raro, clienta);
    expect(texto).toContain(`Escribir un mensaje: ${SITIO}/cuenta/mensajes?pedido=SK%2001%2623`);
  });

  it("con con_cuenta en falso, o sin la llave (los renders de antes de la 0053), va a #mensajes", () => {
    for (const render of [{ ...r, con_cuenta: false }, r]) {
      const { texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), render, clienta);
      expect(texto).toContain(`Escribir un mensaje: ${ENLACE}#mensajes`);
    }
  });

  it("sin botonChat sigue «Ver mi pedido», aunque el pedido sea de una cuenta", () => {
    for (const render of [r, { ...r, con_cuenta: true }]) {
      const { texto } = componer(contenido(), render, clienta);
      expect(texto).toContain(`Ver mi pedido: ${ENLACE}`);
      expect(texto).not.toContain("#mensajes");
      expect(texto).not.toContain("/cuenta/mensajes");
    }
  });

  it("con botonChat pero sin pedido (sin número), sigue «Ver mi pedido»", () => {
    const { texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), { ...r, pedido: null }, clienta);
    expect(texto).toContain(`Ver mi pedido: ${ENLACE}`);
    expect(texto).not.toContain("Escribir un mensaje");
  });

  const SIN_ENLACE: [string, Contexto, Partial<Contenido>][] = [
    ["a la tienda, con ruta", { enlace: null, sitio: SITIO, paraTienda: true }, { ruta: "/panel/pedidos/1" }],
    ["a la tienda, sin ruta", { enlace: null, sitio: SITIO, paraTienda: true }, {}],
    [
      "a la clienta sin enlace, con ruta y botón",
      { enlace: null, sitio: SITIO, paraTienda: false },
      { ruta: "/cuenta/mensajes", boton: "Leer la respuesta" },
    ],
    ["a la clienta sin enlace ni ruta", { enlace: null, sitio: SITIO, paraTienda: false }, {}],
  ];
  for (const [caso, ctx, extra] of SIN_ENLACE) {
    it(`${caso}: botonChat no cambia nada`, () => {
      for (const render of [r, { ...r, con_cuenta: true }]) {
        expect(componer(contenido({ ...extra, botonChat: "Escribir un mensaje" }), render, ctx)).toEqual(
          componer(contenido(extra), render, ctx),
        );
      }
    });
  }

  it("el pie de la clienta conserva su WhatsApp, también con botonChat", () => {
    expect(componer(contenido(), r, clienta).texto).toContain(PIE_WA);
    expect(componer(contenido({ botonChat: "Escribir un mensaje" }), r, clienta).texto).toContain(PIE_WA);
  });

  it("sin WhatsApp de la tienda (como en los dos correos del chat) el pie no lo nombra", () => {
    const sinWa = { ...r, tienda: { ...r.tienda, whatsapp: null } };
    const { html, texto } = componer(contenido({ botonChat: "Leer la respuesta" }), sinWa, clienta);
    expect(texto).not.toContain("WhatsApp");
    expect(html).not.toContain("wa.me");
    expect(texto).toContain("Te vende Titular Ejemplo");
  });
});
```

- [ ] **Step 2: Correr la prueba y ver que falla**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts
```

Esperado: `FAIL`, con 4 pruebas rojas, todas del `describe` nuevo: «con botonChat y enlace…», «con con_cuenta…», «el número del pedido va codificado…» y «con con_cuenta en falso…». En las cuatro, `expected '…Ver mi pedido: https://saskesitashop.com.mx/p/skp_tokenDePrueba…' to contain 'Escribir un mensaje: …'` (o su `href`): `componer` todavía no conoce `botonChat`. Las demás del `describe` nuevo pasan desde ya (fijan lo que no debe cambiar) y el resto del archivo sigue en verde.

- [ ] **Step 3: El código mínimo**

En `saskesita/src/lib/avisos/plantillas/componer.ts`:

1. Busca:

```ts
  pedido: PedidoRender | null;
```

y reemplázala por:

```ts
  pedido: PedidoRender | null;
  /** 0053: el pedido es de una cuenta; los renders de antes no lo traen. */
  con_cuenta?: boolean;
```

2. Busca:

```ts
  boton?: string;
```

y reemplázala por:

```ts
  boton?: string;
  /** 0053: con enlace privado, el botón dice esto y abre la conversación del pedido. */
  botonChat?: string;
```

3. Busca:

```ts
  const numero = r.pedido?.numero ?? null;
```

y reemplázala por (la constante `chat` del diseño 9, literal, con la sangría de la función):

```ts
  const numero = r.pedido?.numero ?? null;
  const chat = ctx.enlace && numero
    ? r.con_cuenta
      ? `${ctx.sitio}/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`
      : `${ctx.enlace}#mensajes`
    : null;
```

4. Busca:

```ts
    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }
```

y reemplázala por:

```ts
    : c.botonChat && chat ? { texto: c.botonChat, href: chat }
    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }
```

Queda así el principio de `componer`:

```ts
export function componer(c: Contenido, r: Render, ctx: Contexto): Correo {
  const numero = r.pedido?.numero ?? null;
  const chat = ctx.enlace && numero
    ? r.con_cuenta
      ? `${ctx.sitio}/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`
      : `${ctx.enlace}#mensajes`
    : null;
  const destino = ctx.paraTienda
    ? c.ruta ? { texto: "Abrir en el panel", href: `${ctx.sitio}${c.ruta}` } : null
    : c.botonChat && chat ? { texto: c.botonChat, href: chat }
    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }
    : c.ruta ? { texto: c.boton ?? "Abrir mi cuenta", href: `${ctx.sitio}${c.ruta}` }
    : numero ? { texto: "Recuperar mi pedido", href: `${ctx.sitio}/pedido/recuperar` }
    : null;
```

- [ ] **Step 4: Correr y ver que pasa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisame-preventa.test.ts
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
npx tsc --noEmit
npx eslint src/lib/avisos/plantillas/componer.ts tests/unit/plantillas-avisos.test.ts
```

Esperado: todo en verde (`Test Files … passed`), `tsc` sin salida y `eslint` sin errores. Ningún correo de hoy cambia: ninguna plantilla pone `botonChat` todavía.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git add src/lib/avisos/plantillas/componer.ts tests/unit/plantillas-avisos.test.ts
git commit -F - <<'EOF'
feat(chat): componer lleva botonChat y con_cuenta (P5·T1)

Con enlace privado, botonChat cambia el botón y lo manda a la conversación
del pedido: #mensajes para la invitada y Mi cuenta → Mensajes con su pedido
para la cuenta. Para la tienda y sin enlace, nada cambia.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 2: Las plantillas de `tienda_mensaje_nuevo` y `te_contestamos`

**Files:**
- Create: `saskesita/src/lib/avisos/plantillas/mensajes.ts` (5.11, literal).
- Modify: `saskesita/src/lib/avisos/plantillas/index.ts`
  - ancla `import * as estado from "./estado";` (`:4`): después, el import de `mensajes`;
  - ancla `  "preventa_nueva_fecha",` seguida de `] as const;` (`:30-31`): entre las dos, los dos tipos;
  - ancla `  ...avisame,` (`:42`): después, `  ...mensajes,`.
- Test: `saskesita/tests/unit/plantillas-avisos.test.ts`
  - ancla `  "envio_corregido",` (`:43`, dentro de `MAPA`): después, las dos líneas de 5.11;
  - ancla de tres líneas `      paqueteria: "fedex",` / `    },` / `  };` (`:58-60`, el cierre de `DATOS_DEL_TIPO`): los `datos` de los dos tipos antes de `  };`;
  - al final del archivo (después del `describe` de T1): un `describe` nuevo.
- Test: `saskesita/tests/contract/avisos-procesar.test.ts`
  - ancla `import { renderCompleto } from "../fixtures/render-aviso";` (`:9`): después, `import type { Render } …`;
  - al final del archivo (después de su último `});`, hoy `:518`): un `describe` nuevo.

**Interfaces:**
- Consumes: `Render.con_cuenta` y `Contenido.botonChat` (T1); `PlantillaIncompleta` y `Plantilla` de `componer.ts`; las llaves de `datos` de 5.5 (`nombre`, `pedido_numero`, `ruta`, `tienda_primero`).
- Produces: `tienda_mensaje_nuevo` y `te_contestamos` en `PLANTILLAS`, y los dos tipos en `TIPOS_AVISO` (57). Los textos son los de la tabla «Los textos de los correos».

**Depende de:** T1.

- [ ] **Step 1: Escribir las pruebas que fallan**

En `saskesita/tests/unit/plantillas-avisos.test.ts`:

1. Busca:

```ts
  "envio_corregido",
];
```

y reemplázala por:

```ts
  "envio_corregido",
  // Chat (0053): los dos correos de los mensajes.
  "tienda_mensaje_nuevo", "te_contestamos",
];
```

2. Busca:

```ts
      paqueteria: "fedex",
    },
  };
```

y reemplázala por:

```ts
      paqueteria: "fedex",
    },
    // Chat (0053, P5·T2): la ruta del botón y un nombre con <script> para la prueba de escape.
    tienda_mensaje_nuevo: {
      nombre: "<script>alert(1)</script>",
      ruta: "/panel/mensajes/00000000-0000-4000-8000-0000000000c1",
    },
    te_contestamos: { nombre: "<script>alert(1)</script>", ruta: null },
  };
```

3. Al final del archivo, después del `describe` de T1:

```ts

// P5·T2 (diseño 9; contrato 5.5, 5.11, D27 y D36): los dos correos del chat. Nunca llevan el texto ni
// las fotos. A la tienda, el botón al panel; a la clienta, el botón a su conversación.
describe("plantillas del chat · tienda_mensaje_nuevo y te_contestamos (0053, P5·T2)", () => {
  const CONV = "00000000-0000-4000-8000-0000000000c1";
  const tiendaCtx: Contexto = { enlace: null, sitio: SITIO, paraTienda: true };
  const invitada: Contexto = { enlace: ENLACE, sitio: SITIO, paraTienda: false };
  const cuenta: Contexto = { enlace: null, sitio: SITIO, paraTienda: false };
  /** El render del chat (5.5): sin WhatsApp, sin pago ni renglones; `pedido` solo con id y número. */
  const renderChat = (
    tipo: "tienda_mensaje_nuevo" | "te_contestamos",
    datos: Record<string, unknown>,
    numero: string | null,
    conCuenta: boolean,
  ): Render => {
    const base = renderCompleto();
    return renderCompleto({
      tipo,
      para: [tipo === "tienda_mensaje_nuevo" ? "tienda@ejemplo.test" : "ana@ejemplo.test"],
      tienda: { ...base.tienda, whatsapp: null },
      datos: {
        conversacion_id: CONV,
        mensaje_id: 7,
        nombre: null,
        pedido_numero: numero,
        ruta: null,
        tienda_primero: false,
        ...datos,
      },
      pedido: numero ? ({ id: "00000000-0000-0000-0000-000000000001", numero } as Render["pedido"]) : null,
      con_cuenta: conCuenta,
      terminos_vigentes: null,
      renglones: [],
      pago: null,
      datos_bancarios: null,
      preventa: null,
      compensaciones: [],
      devolucion: null,
      saldo: null,
      tiempos_entrega: null,
    });
  };
  const correoDe = (r: Render, ctx: Contexto) =>
    componer(PLANTILLAS[r.tipo as keyof typeof PLANTILLAS](r, SITIO), r, ctx);

  it("a la tienda: asunto con nombre y pedido, el aviso de los 15 minutos y el botón al panel; sin WhatsApp ni «Te vende»", () => {
    const r = renderChat("tienda_mensaje_nuevo", { nombre: "Ana", ruta: `/panel/mensajes/${CONV}` }, "SK-01023", false);
    const c = PLANTILLAS.tienda_mensaje_nuevo(r, SITIO);
    expect(c.asunto).toBe("Tienes un mensaje nuevo de Ana (pedido SK-01023)");
    expect(c.titulo).toBe("Tienes un mensaje nuevo");
    expect(c.parrafos).toEqual([
      "Ana te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.",
    ]);
    const { html, texto } = componer(c, r, tiendaCtx);
    expect(texto).toContain(`Abrir en el panel: ${SITIO}/panel/mensajes/${CONV}`);
    expect(html).toContain(`href="${SITIO}/panel/mensajes/${CONV}"`);
    expect(texto).not.toContain("WhatsApp");
    expect(texto).not.toContain("Te vende");
  });

  it("a la tienda, sin nombre ni pedido: «una clienta»", () => {
    const r = renderChat("tienda_mensaje_nuevo", { ruta: `/panel/mensajes/${CONV}` }, null, true);
    const c = PLANTILLAS.tienda_mensaje_nuevo(r, SITIO);
    expect(c.asunto).toBe("Tienes un mensaje nuevo de una clienta");
    expect(c.parrafos[0]).toMatch(/^Una clienta te escribió en la tienda web /);
  });

  it("a la tienda: sin el pedido del render, el número sale de datos.pedido_numero", () => {
    const r = renderChat(
      "tienda_mensaje_nuevo",
      { nombre: "Ana", ruta: `/panel/mensajes/${CONV}`, pedido_numero: "SK-02000" },
      null,
      false,
    );
    expect(PLANTILLAS.tienda_mensaje_nuevo(r, SITIO).asunto).toBe("Tienes un mensaje nuevo de Ana (pedido SK-02000)");
  });

  it("a la tienda sin ruta: PlantillaIncompleta (el aviso queda con el error, D27)", () => {
    const r = renderChat("tienda_mensaje_nuevo", { nombre: "Ana" }, "SK-01023", false);
    expect(() => PLANTILLAS.tienda_mensaje_nuevo(r, SITIO)).toThrow(PlantillaIncompleta);
  });

  it("te_contestamos de invitada: «Saskesita te contestó», sobre su pedido, y el botón a <enlace>#mensajes", () => {
    const { asunto, html, texto } = correoDe(renderChat("te_contestamos", {}, "SK-01023", false), invitada);
    expect(asunto).toBe("Saskesita te contestó");
    expect(texto).toContain(
      "Tienes una respuesta de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».",
    );
    expect(texto).toContain(`Leer la respuesta: ${ENLACE}#mensajes`);
    expect(html).toContain(`href="${ENLACE}#mensajes"`);
    expect(texto).not.toContain("Ver mi pedido");
    expect(texto).not.toContain("WhatsApp");
  });

  it("te_contestamos de cuenta (D36): sin «sobre tu pedido», «Mi cuenta → Mensajes» y el botón a /cuenta/mensajes", () => {
    const { asunto, html, texto } = correoDe(renderChat("te_contestamos", { ruta: "/cuenta/mensajes" }, null, true), cuenta);
    expect(asunto).toBe("Saskesita te contestó");
    expect(texto).toContain(
      "Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
    );
    expect(texto).toContain(`Leer la respuesta: ${SITIO}/cuenta/mensajes`);
    expect(html).toContain(`href="${SITIO}/cuenta/mensajes"`);
    expect(texto).not.toContain("sobre tu pedido");
    expect(`${html}${texto}`).not.toContain("/p/");
  });

  it("la tienda escribió primero (opción 1): «Saskesita te escribió» y «Leer el mensaje», de invitada y de cuenta", () => {
    const inv = correoDe(renderChat("te_contestamos", { tienda_primero: true }, "SK-01023", false), invitada);
    expect(inv.asunto).toBe("Saskesita te escribió");
    expect(inv.texto).toContain(
      "Tienes un mensaje de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».",
    );
    expect(inv.texto).toContain(`Leer el mensaje: ${ENLACE}#mensajes`);
    const cta = correoDe(
      renderChat("te_contestamos", { tienda_primero: true, ruta: "/cuenta/mensajes" }, null, true),
      cuenta,
    );
    expect(cta.asunto).toBe("Saskesita te escribió");
    expect(cta.texto).toContain(
      "Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
    );
    expect(cta.texto).toContain(`Leer el mensaje: ${SITIO}/cuenta/mensajes`);
  });

  it("en te_contestamos el título es el asunto (D27)", () => {
    for (const r of [
      renderChat("te_contestamos", {}, "SK-01023", false),
      renderChat("te_contestamos", { tienda_primero: true }, "SK-01023", false),
    ]) {
      const c = PLANTILLAS.te_contestamos(r, SITIO);
      expect(c.titulo).toBe(c.asunto);
    }
  });

  it("ninguno lleva el texto ni las fotos del mensaje, aunque vinieran en datos", () => {
    const datos = { nombre: "Ana", texto: "Vivo en Calle Secreta 7", fotos: [`${CONV}/foto-secreta.jpg`] };
    const correos = [
      correoDe(
        renderChat("tienda_mensaje_nuevo", { ...datos, ruta: `/panel/mensajes/${CONV}` }, "SK-01023", false),
        tiendaCtx,
      ),
      correoDe(renderChat("te_contestamos", datos, "SK-01023", false), invitada),
      correoDe(renderChat("te_contestamos", { ...datos, ruta: "/cuenta/mensajes" }, null, true), cuenta),
    ];
    for (const { asunto, html, texto } of correos) {
      for (const secreto of ["Calle Secreta", "foto-secreta"]) {
        expect(`${asunto}${html}${texto}`).not.toContain(secreto);
      }
    }
  });
});
```

En `saskesita/tests/contract/avisos-procesar.test.ts`:

1. Busca:

```ts
import { renderCompleto } from "../fixtures/render-aviso";
```

y reemplázala por:

```ts
import { renderCompleto } from "../fixtures/render-aviso";
import type { Render } from "@/lib/avisos/plantillas/componer";
```

2. Al final del archivo, después de su último `});`:

```ts

// P5·T2 (diseño 15.1; contrato 5.11): los dos correos del chat por el trabajador. La invitada recibe su
// enlace propio con #mensajes; la cuenta, /cuenta/mensajes sin token; la tienda, el botón al panel.
describe("procesarAvisos · los correos del chat (0053, P5·T2)", () => {
  const CONV = "00000000-0000-4000-8000-0000000000c1";
  const renderChat = (tipo: string, datos: Record<string, unknown>, numero: string | null, conCuenta: boolean): Render => {
    const base = renderCompleto();
    return renderCompleto({
      tipo,
      para: [tipo === "tienda_mensaje_nuevo" ? "tienda@ejemplo.test" : "ana@ejemplo.test"],
      tienda: { ...base.tienda, whatsapp: null },
      datos: {
        conversacion_id: CONV,
        mensaje_id: 7,
        nombre: "Ana",
        pedido_numero: numero,
        ruta: null,
        tienda_primero: false,
        ...datos,
      },
      pedido: numero ? ({ id: "00000000-0000-0000-0000-000000000001", numero } as Render["pedido"]) : null,
      con_cuenta: conCuenta,
      terminos_vigentes: null,
      renglones: [],
      pago: null,
      datos_bancarios: null,
      preventa: null,
      compensaciones: [],
      devolucion: null,
      saldo: null,
      tiempos_entrega: null,
    });
  };
  const cuerpoDe = (f: ReturnType<typeof resend>) =>
    JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as {
      to: string[];
      subject: string;
      html: string;
      text: string;
      reply_to?: string;
    };

  it("te_contestamos de invitada: su enlace propio con #mensajes, «Leer la respuesta», sin «Ver mi pedido»", async () => {
    const sb = fakeAdmin([
      aviso({
        tipo: "te_contestamos",
        datos: { conversacion_id: CONV, mensaje_id: 7 },
        render: renderChat("te_contestamos", {}, "SK-01023", false),
      }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(1);
    const cuerpo = cuerpoDe(f);
    expect(cuerpo.subject).toBe("Saskesita te contestó");
    expect(cuerpo.text).toContain(`Leer la respuesta: ${SITIO}/p/${TOKEN_41}#mensajes`);
    expect(cuerpo.html).toContain(`href="${SITIO}/p/${TOKEN_41}#mensajes"`);
    expect(cuerpo.text).not.toContain("Ver mi pedido");
    expect(cuerpo.text).not.toContain("WhatsApp");
  });

  it("te_contestamos de cuenta: sin pedido no registra enlace y el botón va a /cuenta/mensajes", async () => {
    const sb = fakeAdmin([
      aviso({
        tipo: "te_contestamos",
        pedido_id: null,
        datos: { conversacion_id: CONV, mensaje_id: 7 },
        render: renderChat("te_contestamos", { ruta: "/cuenta/mensajes" }, null, true),
      }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(0);
    const cuerpo = cuerpoDe(f);
    expect(cuerpo.text).toContain(`Leer la respuesta: ${SITIO}/cuenta/mensajes`);
    expect(cuerpo.text).toContain("léelo en Mi cuenta → Mensajes.");
    expect(`${cuerpo.html}${cuerpo.text}`).not.toContain("skp_");
    expect(`${cuerpo.html}${cuerpo.text}`).not.toContain("/p/");
  });

  it("tienda_mensaje_nuevo: a la tienda, sin token ni reply_to, con el botón al panel", async () => {
    const sb = fakeAdmin([
      aviso({
        id: 42,
        tipo: "tienda_mensaje_nuevo",
        para: "tienda",
        datos: { conversacion_id: CONV, mensaje_id: 7 },
        render: renderChat("tienda_mensaje_nuevo", { ruta: `/panel/mensajes/${CONV}` }, "SK-01023", false),
      }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(0);
    const cuerpo = cuerpoDe(f);
    expect(cuerpo.to).toEqual(["tienda@ejemplo.test"]);
    expect(cuerpo.subject).toBe("Tienes un mensaje nuevo de Ana (pedido SK-01023)");
    expect(cuerpo.text).toContain(`Abrir en el panel: ${SITIO}/panel/mensajes/${CONV}`);
    expect(cuerpo.reply_to).toBeUndefined();
    expect(`${cuerpo.html}${cuerpo.text}`).not.toContain("skp_");
  });
});
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
```

Esperado: las dos corridas en `FAIL`.
- `plantillas-avisos.test.ts`, 12 rojas: «hay exactamente una plantilla por cada tipo de §3.6» (`TIPOS_AVISO` no trae los dos tipos); «tienda_mensaje_nuevo: escapa…» y «te_contestamos: escapa…» (`TypeError: PLANTILLAS[tipo] is not a function`); y las 9 del `describe` nuevo (`PLANTILLAS.tienda_mensaje_nuevo` y `PLANTILLAS.te_contestamos` no existen).
- `avisos-procesar.test.ts`, 3 rojas, las del `describe` nuevo: `expected { enviados: 0, fallidos: 0 } to deeply equal { enviados: 1, fallidos: 0 }` (sin plantilla, el trabajador descarta el aviso con `sin_plantilla`).
- Lo demás de los dos archivos, en verde.

- [ ] **Step 3: El código mínimo**

Crea `saskesita/src/lib/avisos/plantillas/mensajes.ts` con el bloque de 5.11, literal:

```ts
import { PlantillaIncompleta, type Plantilla } from "./componer";

/** Los dos correos del chat (0053, diseño 9): nunca llevan el texto ni las fotos. */
type DatosChat = {
  nombre?: string | null;
  pedido_numero?: string | null;
  ruta?: string | null;
  tienda_primero?: boolean;
};

export const tienda_mensaje_nuevo: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  if (!d.ruta) throw new PlantillaIncompleta("tienda_mensaje_nuevo sin ruta");
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  return {
    asunto: `Tienes un mensaje nuevo de ${d.nombre ?? "una clienta"}${numero ? ` (pedido ${numero})` : ""}`,
    titulo: "Tienes un mensaje nuevo",
    parrafos: [
      `${d.nombre ?? "Una clienta"} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.`,
    ],
    ruta: d.ruta,
  };
};

export const te_contestamos: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  const primero = d.tienda_primero === true; // opción 1: la tienda escribió primero
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  const boton = primero ? "Leer el mensaje" : "Leer la respuesta";
  const donde = r.con_cuenta === true ? "léelo en Mi cuenta → Mensajes." : "léelo en «Mi pedido».";
  const titulo = primero ? "Saskesita te escribió" : "Saskesita te contestó";
  return {
    asunto: titulo,
    titulo,
    parrafos: [
      `${primero ? "Tienes un mensaje de Saskesita" : "Tienes una respuesta de Saskesita"}${numero ? ` sobre tu pedido ${numero}` : ""}. Por seguridad, el mensaje no viene en este correo: ${donde}`,
    ],
    botonChat: boton,
    ...(d.ruta ? { ruta: d.ruta, boton } : {}),
  };
};
```

En `saskesita/src/lib/avisos/plantillas/index.ts`:

1. Busca:

```ts
import * as estado from "./estado";
```

y reemplázala por:

```ts
import * as estado from "./estado";
import * as mensajes from "./mensajes";
```

2. Busca:

```ts
  "preventa_nueva_fecha",
] as const;
```

y reemplázala por:

```ts
  "preventa_nueva_fecha",
  // Chat (0053)
  "tienda_mensaje_nuevo", "te_contestamos",
] as const;
```

3. Busca:

```ts
  ...avisame,
```

y reemplázala por:

```ts
  ...avisame,
  ...mensajes,
```

- [ ] **Step 4: Correr y ver que pasa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisame-preventa.test.ts
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
npx tsc --noEmit
npx eslint src/lib/avisos/plantillas/mensajes.ts src/lib/avisos/plantillas/index.ts tests/unit/plantillas-avisos.test.ts tests/contract/avisos-procesar.test.ts
```

Esperado: todo en verde. `tsc` sin salida: el `satisfies Record<TipoAviso, Plantilla>` de `index.ts` confirma que los 57 tipos tienen plantilla. `eslint` sin errores.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git add src/lib/avisos/plantillas/mensajes.ts src/lib/avisos/plantillas/index.ts tests/unit/plantillas-avisos.test.ts tests/contract/avisos-procesar.test.ts
git commit -F - <<'EOF'
feat(chat): plantillas de tienda_mensaje_nuevo y te_contestamos (P5·T2)

Los dos correos del chat, sin el texto ni las fotos: a la tienda, el botón a
la conversación del panel; a la clienta, «Saskesita te contestó» (o «te
escribió» si la tienda escribió primero) con el botón a su conversación.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 3: Las filas 2, 3, 5, 7 y 9 de 13.3, `botonChat` en las cinco ramas y el comentario de `pago.ts:289`

**Files:**
- Modify: `saskesita/src/lib/avisos/plantillas/pago.ts`
  - ancla `const intentos = (n: number) => (n === 1 ? "Te queda 1 intento." : \`Te quedan ${n} intentos.\`);` (`:100`): después, `ESCRIBIR` y `antesDel`;
  - `tercerRechazo`, ancla `const tercerRechazo = (cuando: string) =>` (`:103`) y la línea que la sigue (`:104`, con el texto que deja P3·T8): recibe la fecha ISO y usa `antesDel`;
  - ancla `      parrafos: [tercerRechazo(r.pago?.vence_en ? fechaHora(r.pago.vence_en) : "la fecha que ves en «Mi pedido»")],` (`:127`) y ancla `  if (sinSubida) return correo(false, [...queFallo, tercerRechazo(cuando)]);` (`:250`): las dos llamadas a `tercerRechazo`;
  - `subeElResto` de `comprobante_rechazado`, ancla `  const subeElResto = (cuando: string) => [` (`:205`) y ancla ``    `${recibido} Sube el comprobante del resto antes del ${cuando}.${quedan}`,`` (`:207`): recibe la frase entera («antes del {fecha}» o la de `antesDel`);
  - ancla `        ? subeElResto(hasta)` (`:238`, la rama tardía): le pasa «antes del {fecha}» armado;
  - ancla `  const cuando = vence ? fechaHora(vence) : "la fecha que ves en «Mi pedido»";` (`:243`): se borra;
  - ancla ``    faltante > 0 ? subeElResto(cuando) : [noAceptado(d.motivo), `Sube otro antes del ${cuando}.${quedan}`];`` (`:252`): `subeElResto` y «Sube otro» usan `antesDel(vence)`;
  - ancla `      asunto: \`Recuerda escribirnos · ${num(r)}\`,` (`:125`, `recordatorio_pago` con `sin_subida`): después, `botonChat`;
  - ancla `    parrafos,` (`:197`, el ayudante `correo(pideOtro, …)` de `comprobante_rechazado`): después, `botonChat` cuando `pideOtro` es falso;
  - fila 2, ancla `      "Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.",` (`:218`);
  - fila 3, ancla `        "Si sí nos transferiste, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.",` (`:227`);
  - ancla `      titulo: "Tienes un plazo nuevo",` (`:282`): después, `botonChat` con `sin_subida`;
  - el comentario, ancla `        // ya no puede subirlo: lo manda por WhatsApp antes de la fecha nueva, como el tercer rechazo.` (`:289`);
  - fila 5, ancla ``          `Ya no puedes subir comprobantes desde el sitio: mándanos tu comprobante por WhatsApp antes del ${vence ? fechaHora(vence) : "la fecha que ves en «Mi pedido»"}.`,`` (`:292`), con `antesDel` para la forma sin fecha;
  - ancla `      titulo: "Venció tu apartado",` (`:325`): después, `botonChat` con `tardio`;
  - ancla `    titulo: "Venció el plazo para pagar",` (`:344`): después, `botonChat` con `tardio`, `sin_intentos` y sin `recibido`;
  - fila 7, ancla ``          ? `¿Ya habías transferido? Escríbenos por WhatsApp con tu comprobante antes del ${fechaHora(tardio)}: ${siguen}` `` (`:360`).
- Modify: `saskesita/src/lib/avisos/plantillas/dinero.ts`
  - fila 9, ancla `        "Si ya nos mandaste tus piezas, te escribimos por WhatsApp para regresártelas sin costo para ti.",` (`:273`).
- Test: `saskesita/tests/unit/plantillas-pago.test.ts`: los imports de `:8-9`, `:188`, `:291`, `:399`, `:406`, `:460`, `:464` y dos `describe` al final (después de su último `});`, hoy `:715`): el de `botonChat` y el de la forma sin fecha.
- Test: `saskesita/tests/unit/plantillas-avisos.test.ts`: `:773`, `:1284` y `:1286`, y `:1294`. `:1298-1300` no cambian.
- Test: `saskesita/tests/contract/avisos-procesar.test.ts`: un `describe` al final (después del de T2).
- Test: `saskesita/tests/integracion/preventa-plazo-nuevo.test.ts`: `:408`, `:411` y el comentario de `:416`. Por la regla 1 de «Si algo se rompe» (contrato, sección 3): hoy fija el texto viejo de la fila 5 en el correo.
- Test: `saskesita/tests/integracion/preventa-revertir-pena.test.ts`: `:445`. Por la misma regla: hoy fija el texto viejo de la fila 2.

**Interfaces:**
- Consumes: `Contenido.botonChat` y la rama de `componer` (T1); `PLANTILLAS` y `TIPOS_AVISO` (T2); `PlantillaIncompleta`.
- Produces: «Escribir un mensaje» en las cinco ramas de 13.3 («Cómo lleva cada correo al chat») y en ninguna otra; los textos nuevos de las filas 2, 3, 5, 7 y 9 (13.3, «Textos nuevos»); sin fecha, el tercer rechazo, la fila 5 y, en `comprobante_rechazado`, «Sube el comprobante del resto…» y «Sube otro…» dicen «antes de la fecha que ves en «Mi pedido»» (nunca «antes del la fecha…»). P7·T3 (`chat-whatsapp.encendido.spec.ts`) cuenta con este botón en el correo del tercer rechazo.

**Depende de:** T2. P3·T8 ya cambió las filas 1, 4 y 6 de `pago.ts` (P5-1): esta tarea no cambia su texto con fecha; de `tercerRechazo` (fila 1 de P3·T8) solo cambia la forma sin fecha, y su ancla es la línea que deja P3·T8.

- [ ] **Step 1: Escribir las pruebas que fallan**

En `saskesita/tests/unit/plantillas-pago.test.ts`:

1. Busca:

```ts
import { componer, dia, fechaHora, mesAnio, pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
```

y reemplázala por:

```ts
import { componer, dia, fechaHora, mesAnio, pesos, PlantillaIncompleta, type Render } from "@/lib/avisos/plantillas/componer";
import { PLANTILLAS, TIPOS_AVISO } from "@/lib/avisos/plantillas";
```

2. Busca:

```ts
  const SIN_VENTANA = "Si sí nos transferiste, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.";
```

y reemplázala por:

```ts
  const SIN_VENTANA = "Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.";
```

3. Busca:

```ts
      `No pudimos aceptar tu comprobante: ${MOTIVO} Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.`,
```

y reemplázala por:

```ts
      `No pudimos aceptar tu comprobante: ${MOTIVO} Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.`,
```

4. Reemplaza las tres apariciones (`:399`, `:406` y `:464`; con el Edit, `replace_all`) de:

```text
Escríbenos por WhatsApp con tu comprobante antes del
```

por:

```text
Escríbenos un mensaje con una captura de tu comprobante antes del
```

Antes, `grep -c "Escríbenos por WhatsApp con tu comprobante antes del" tests/unit/plantillas-pago.test.ts` da `3`; después, `0`.

5. Busca:

```ts
    it("sin intentos: el resto por WhatsApp, no «Súbelo»", () => {
```

y reemplázala por:

```ts
    it("sin intentos: el resto con un mensaje, no «Súbelo»", () => {
```

6. Al final del archivo, después de su último `});`:

```ts

// P5·T3 (diseño 13.3, «Cómo lleva cada correo al chat»; contrato 1.1): «Escribir un mensaje» va en las
// cinco ramas en las que lo único que le queda a la clienta es escribirnos, y en ninguna otra.
describe("botonChat «Escribir un mensaje» (0053, P5·T3)", () => {
  const boton = (tipo: Tipo, cambios: Partial<Render> = {}) =>
    PLANTILLAS[tipo](renderCompleto({ tipo, ...cambios }), SITIO).botonChat;
  const saldo = { ...base.pago!, concepto: "saldo" };
  const contraEntrega = { ...cancelado, metodo_pago: "contra_entrega" };
  const incompleta = { ...base.compensaciones[0], causa: "pago_incompleto", opciones: ["reembolso", "credito"] };

  it.each<[string, Tipo, Partial<Render>]>([
    ["recordatorio_pago con sin_subida", "recordatorio_pago", { datos: { pago_id: "p1", sin_subida: true } }],
    [
      "comprobante_rechazado, preventa_caida",
      "comprobante_rechazado",
      { pago: saldo, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, preventa_caida: true } },
    ],
    [
      "comprobante_rechazado, tardío sin ventana",
      "comprobante_rechazado",
      { pedido: cancelado, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2 } },
    ],
    [
      "comprobante_rechazado, tardío sin poder subir",
      "comprobante_rechazado",
      { pedido: cancelado, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO } },
    ],
    [
      "comprobante_rechazado, saldo sin poder subir",
      "comprobante_rechazado",
      { pago: saldo, datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 0 } },
    ],
    [
      "comprobante_rechazado, sin poder subir",
      "comprobante_rechazado",
      { datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 0 } },
    ],
    [
      "plazo_extendido, plazo nuevo y sin_subida",
      "plazo_extendido",
      { datos: { pago_id: "p1", vence_en: VENCE, plazo_nuevo: true, sin_subida: true } },
    ],
    ["cancelado_plazo de contra entrega con tardío", "cancelado_plazo", { pedido: contraEntrega, datos: { tardio_hasta: TARDIO } }],
    [
      "cancelado_plazo sin intentos y sin lo recibido",
      "cancelado_plazo",
      { pedido: cancelado, datos: { tardio_hasta: TARDIO, rondas_rechazadas: 3, sin_intentos: true } },
    ],
  ])("lo lleva: %s", (_, tipo, cambios) => {
    expect(boton(tipo, cambios)).toBe("Escribir un mensaje");
  });

  it.each<[string, Tipo, Partial<Render>]>([
    [
      "comprobante_rechazado que pide otro",
      "comprobante_rechazado",
      { datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 2 } },
    ],
    [
      "comprobante_rechazado tardío que pide otro",
      "comprobante_rechazado",
      { pedido: cancelado, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, tardio: true, tardio_hasta: TARDIO } },
    ],
    ["recordatorio_pago que pide el comprobante", "recordatorio_pago", { datos: { pago_id: "p1" } }],
    ["plazo_extendido, plazo nuevo sin sin_subida", "plazo_extendido", { datos: { pago_id: "p1", vence_en: VENCE, plazo_nuevo: true } }],
    [
      "plazo_extendido de contra entrega",
      "plazo_extendido",
      { pedido: { ...base.pedido!, metodo_pago: "contra_entrega" }, datos: { vence_en: VENCE } },
    ],
    ["plazo_extendido normal", "plazo_extendido", { datos: { vence_en: VENCE } }],
    ["cancelado_plazo de contra entrega sin tardío", "cancelado_plazo", { pedido: contraEntrega, datos: {} }],
    ["cancelado_plazo con intentos", "cancelado_plazo", { pedido: cancelado, datos: { tardio_hasta: TARDIO, rondas_rechazadas: 2 } }],
    ["cancelado_plazo sin tardío", "cancelado_plazo", { pedido: cancelado, datos: { rondas_rechazadas: 3, sin_intentos: true } }],
    [
      "cancelado_plazo sin intentos pero con lo recibido (lo primero es elegir en «Mi pedido»)",
      "cancelado_plazo",
      {
        pedido: cancelado,
        compensaciones: [incompleta],
        datos: { tardio_hasta: TARDIO, sin_intentos: true, compensacion_id: "k1", recibido: 350 },
      },
    ],
    [
      "pedido_recibido de contra entrega",
      "pedido_recibido",
      {
        pedido: { ...base.pedido!, metodo_pago: "contra_entrega", punto_entrega: "Zócalo de Acapulco", es_mixto: false },
        pago: { ...base.pago!, tipo: "contra_entrega", monto: 300, vence_en: VENCE },
        renglones: [base.renglones[0]],
        preventa: null,
      },
    ],
  ])("no lo lleva: %s", (_, tipo, cambios) => {
    expect(boton(tipo, cambios)).toBeUndefined();
  });

  it("ningún otro tipo de aviso lo lleva", () => {
    const CON_BOTON = new Set(["recordatorio_pago", "comprobante_rechazado", "plazo_extendido", "cancelado_plazo", "te_contestamos"]);
    const conBoton: string[] = [];
    for (const tipo of TIPOS_AVISO.filter((t) => !CON_BOTON.has(t))) {
      try {
        if (PLANTILLAS[tipo](renderCompleto({ tipo }), SITIO).botonChat !== undefined) conBoton.push(tipo);
      } catch (e) {
        // Los que piden datos propios que el render común no trae (como en la prueba de MAPA).
        if (!(e instanceof PlantillaIncompleta)) throw e;
      }
    }
    expect(conBoton).toEqual([]);
  });

  it("en el correo, el botón dice «Escribir un mensaje» y abre #mensajes del enlace privado", () => {
    const r = renderCompleto({ tipo: "recordatorio_pago", datos: { pago_id: "p1", sin_subida: true } });
    const enlace = `${SITIO}/p/skp_tokenDePrueba`;
    const { texto } = componer(PLANTILLAS.recordatorio_pago(r, SITIO), r, { enlace, sitio: SITIO, paraTienda: false });
    expect(texto).toContain(`Escribir un mensaje: ${enlace}#mensajes`);
    expect(texto).not.toContain("Ver mi pedido");
  });
});

// P5·T3 (diseño 13.3; decidido el 2026-12-29): sin la fecha, «antes de la fecha que ves en «Mi pedido»»,
// nunca «antes del la fecha…» (como `antesDel` de preventa.ts). Con la fecha, «antes del {fecha}» no cambia.
describe("sin la fecha: «antes de la fecha que ves en «Mi pedido»» (P5·T3)", () => {
  const sinFecha = { ...base.pago!, vence_en: null };

  it("tercer rechazo (recordatorio_pago con sin_subida) sin vence_en", () => {
    const { texto } = correo("recordatorio_pago", { pago: sinFecha, datos: { pago_id: "p1", sin_subida: true } });
    expect(texto).toContain(
      "Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes de la fecha que ves en «Mi pedido»; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.",
    );
    expect(texto).not.toContain("antes del la fecha");
  });

  it("plazo_extendido con plazo nuevo y sin_subida, sin vence_en", () => {
    const { texto } = correo("plazo_extendido", {
      pago: sinFecha,
      datos: { pago_id: "p1", plazo_nuevo: true, sin_subida: true },
    });
    expect(texto).toContain(
      "Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes de la fecha que ves en «Mi pedido».",
    );
    expect(texto).not.toContain("antes del la fecha");
  });

  // Pedido de `base` en «pendiente_pago» (no cancelado), sin `tardio`, sin `preventa_caida`, sin `sin_subida`
  // y con intentos: la rama de «Sube otro» y la de `subeElResto`, no la tardía.
  it("comprobante_rechazado sin vence y sin faltante: «Sube otro antes de la fecha que ves en «Mi pedido».»", () => {
    const { texto } = correo("comprobante_rechazado", {
      pago: sinFecha,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2 },
    });
    expect(texto).toContain("Sube otro antes de la fecha que ves en «Mi pedido».");
    expect(texto).not.toContain("antes del la fecha");
  });

  it("comprobante_rechazado sin vence y con faltante: «Sube el comprobante del resto antes de la fecha que ves en «Mi pedido».»", () => {
    const { texto } = correo("comprobante_rechazado", {
      pago: sinFecha,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 3, faltante: 100 },
    });
    expect(texto).toContain("Sube el comprobante del resto antes de la fecha que ves en «Mi pedido».");
    expect(texto).not.toContain("antes del la fecha");
  });
});
```

En `saskesita/tests/unit/plantillas-avisos.test.ts`:

1. Busca:

```ts
    expect(texto).toContain("Si ya nos mandaste tus piezas, te escribimos por WhatsApp para regresártelas sin costo para ti.");
```

y reemplázala por:

```ts
    expect(texto).toContain("Si ya nos mandaste tus piezas, te escribimos para regresártelas sin costo para ti.");
```

2. Busca:

```ts
  // dar_plazo_nuevo_preventa): que mande su comprobante por WhatsApp antes de la fecha nueva, como
```

y reemplázala por:

```ts
  // dar_plazo_nuevo_preventa): que nos mande su comprobante en un mensaje antes de la fecha nueva, como
```

3. Busca:

```ts
  it("plazo nuevo sin poder subir comprobantes: lo manda por WhatsApp antes de la fecha nueva y paga solo lo que falta", () => {
```

y reemplázala por:

```ts
  it("plazo nuevo sin poder subir comprobantes: nos lo manda en un mensaje antes de la fecha nueva y paga solo lo que falta", () => {
```

4. Busca:

```ts
      `Ya no puedes subir comprobantes desde el sitio: mándanos tu comprobante por WhatsApp antes del ${fechaHora(VENCE)}.`,
```

y reemplázala por:

```ts
      `Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del ${fechaHora(VENCE)}.`,
```

En `saskesita/tests/contract/avisos-procesar.test.ts`, al final del archivo (después del `describe` de T2):

```ts

// P5·T3 (diseño 13.3, «Cómo lleva cada correo al chat»; 15.1): el recordatorio de quien ya no puede
// subir lleva «Escribir un mensaje»: a #mensajes con su enlace propio o, si el pedido es de una cuenta,
// a «Mi cuenta → Mensajes» con su pedido.
describe("procesarAvisos · botonChat del recordatorio sin subida (0053, P5·T3)", () => {
  const sinSubida = (cambios: Partial<Render> = {}) =>
    aviso({
      tipo: "recordatorio_pago",
      datos: { pago_id: "pg1", sin_subida: true },
      render: renderCompleto({ tipo: "recordatorio_pago", datos: { pago_id: "pg1", sin_subida: true }, ...cambios }),
    });
  const cuerpoDe = (f: ReturnType<typeof resend>) =>
    JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { html: string; text: string };

  it("de invitada: «Escribir un mensaje» con su enlace propio y #mensajes, en lugar de «Ver mi pedido»", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([sinSubida()]));
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    const { html, text } = cuerpoDe(f);
    expect(text).toContain(`Escribir un mensaje: ${SITIO}/p/${TOKEN_41}#mensajes`);
    expect(html).toContain(`href="${SITIO}/p/${TOKEN_41}#mensajes"`);
    expect(text).not.toContain("Ver mi pedido");
  });

  it("con con_cuenta: a /cuenta/mensajes?pedido=… y el correo no trae /p/", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([sinSubida({ con_cuenta: true })]));
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    const { html, text } = cuerpoDe(f);
    expect(text).toContain(`Escribir un mensaje: ${SITIO}/cuenta/mensajes?pedido=SK-01023`);
    expect(html).toContain(`href="${SITIO}/cuenta/mensajes?pedido=SK-01023"`);
    expect(`${html}${text}`).not.toContain("/p/");
  });
});
```

En `saskesita/tests/integracion/preventa-plazo-nuevo.test.ts`:

1. Busca:

```ts
    // B5-bis T15 (2): el correo le dice que lo mande por WhatsApp antes de la fecha nueva.
```

y reemplázala por:

```ts
    // B5-bis T15 (2) y 13.3 del chat (0053): el correo le dice que nos lo mande en un mensaje antes de la fecha nueva.
```

2. Busca:

```ts
      /^Ya no puedes subir comprobantes desde el sitio: mándanos tu comprobante por WhatsApp antes del .+\.$/,
```

y reemplázala por:

```ts
      /^Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del .+\.$/,
```

3. Busca:

```ts
    // La clienta ya no puede subir (3 rechazos): manda su comprobante por WhatsApp y el panel lo
```

y reemplázala por:

```ts
    // La clienta ya no puede subir (3 rechazos): manda su comprobante en un mensaje y el panel lo
```

En `saskesita/tests/integracion/preventa-revertir-pena.test.ts`, busca:

```ts
      expect(correo.parrafos.join(" ")).toContain("escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.");
```

y reemplázala por:

```ts
      expect(correo.parrafos.join(" ")).toContain("escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.");
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisos.test.ts
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
npx supabase status
npx vitest run --project integracion tests/integracion/preventa-plazo-nuevo.test.ts tests/integracion/preventa-revertir-pena.test.ts
```

`npx supabase status` debe mostrar la API en `http://127.0.0.1:54331` y la base en el puerto `54332`; si no, se detiene (G8).

Esperado: las cuatro corridas de pruebas en `FAIL`, y en cada una solo estas rojas:
- `plantillas-pago.test.ts`, 18: «tardío sin ventana…», «saldo de una preventa ya cancelada… (preventa_caida)…», «sin intentos: no dice «Súbelo», dice «Escríbenos un mensaje con una captura de tu comprobante antes del …»», «sin intentos: el resto con un mensaje, no «Súbelo»» (las cuatro, `expected … to contain …`: el correo todavía dice «por WhatsApp»), las 9 «lo lleva: …» (`expected undefined to be 'Escribir un mensaje'`), «en el correo, el botón dice «Escribir un mensaje»…» y las cuatro del `describe` «sin la fecha…» (`expected … to contain …`: hoy dicen «antes del la fecha que ves en «Mi pedido»», también «Sube otro antes del la fecha…» y «Sube el comprobante del resto antes del la fecha…»).
- `plantillas-avisos.test.ts`, 2: «no_procede (reclamación)…» y «plazo nuevo sin poder subir comprobantes: nos lo manda en un mensaje…».
- `avisos-procesar.test.ts`, 2: las del `describe` nuevo (el correo trae «Ver mi pedido: …/p/skp_…»).
- Integración, 2: «§1.3-2 · saldo con 3 rondas rechazadas…» y «tarde, rechazado y adjuntado otra vez…».

Las «no lo lleva: …» y «ningún otro tipo de aviso lo lleva» ya pasan: fijan lo que no debe cambiar.

- [ ] **Step 3: El código mínimo**

En `saskesita/src/lib/avisos/plantillas/pago.ts`:

1. Busca:

```ts
const intentos = (n: number) => (n === 1 ? "Te queda 1 intento." : `Te quedan ${n} intentos.`);
```

y reemplázala por:

```ts
const intentos = (n: number) => (n === 1 ? "Te queda 1 intento." : `Te quedan ${n} intentos.`);

/**
 * 13.3 del diseño del chat (0053): el botón de los correos en los que lo único que le queda a la clienta
 * es escribirnos. Sin `export`, como `intentos`.
 */
const ESCRIBIR = "Escribir un mensaje";

/**
 * «antes del {fecha}», o «antes de la fecha que ves en «Mi pedido»» sin la fecha (nunca «antes del la
 * fecha…»), como `antesDel` de preventa.ts. Sin `export`, como `intentos`.
 */
const antesDel = (iso?: string | null) => (iso ? `antes del ${fechaHora(iso)}` : "antes de la fecha que ves en «Mi pedido»");
```

1b. `tercerRechazo`. Busca (la línea que dejó P3·T8):

```ts
const tercerRechazo = (cuando: string) =>
  `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${cuando}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`;
```

y reemplázala por:

```ts
const tercerRechazo = (vence?: string | null) =>
  `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje ${antesDel(vence)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`;
```

1c. Busca (en `recordatorio_pago`):

```ts
      parrafos: [tercerRechazo(r.pago?.vence_en ? fechaHora(r.pago.vence_en) : "la fecha que ves en «Mi pedido»")],
```

y reemplázala por:

```ts
      parrafos: [tercerRechazo(r.pago?.vence_en)],
```

1d. Busca (en `comprobante_rechazado`):

```ts
  if (sinSubida) return correo(false, [...queFallo, tercerRechazo(cuando)]);
```

y reemplázala por:

```ts
  if (sinSubida) return correo(false, [...queFallo, tercerRechazo(vence)]);
```

1e. `subeElResto` (en `comprobante_rechazado`). Busca:

```ts
  const subeElResto = (cuando: string) => [
    ...motivoAntes,
    `${recibido} Sube el comprobante del resto antes del ${cuando}.${quedan}`,
  ];
```

y reemplázala por:

```ts
  const subeElResto = (antes: string) => [
    ...motivoAntes,
    `${recibido} Sube el comprobante del resto ${antes}.${quedan}`,
  ];
```

1f. La rama tardía le pasa la frase armada; con fecha, el texto queda igual que hoy. Busca:

```ts
        ? subeElResto(hasta)
```

y reemplázala por:

```ts
        ? subeElResto(`antes del ${hasta}`)
```

1g. «Sube otro» y `subeElResto` sin la rama tardía. Busca:

```ts
    faltante > 0 ? subeElResto(cuando) : [noAceptado(d.motivo), `Sube otro antes del ${cuando}.${quedan}`];
```

y reemplázala por:

```ts
    faltante > 0 ? subeElResto(antesDel(vence)) : [noAceptado(d.motivo), `Sube otro ${antesDel(vence)}.${quedan}`];
```

Luego busca (abajo de `const vence = d.vence_en ?? r.pago?.vence_en ?? null;`):

```ts
  const cuando = vence ? fechaHora(vence) : "la fecha que ves en «Mi pedido»";
```

y bórrala, sin dejar una línea en blanco en su lugar.

`cuando` desaparece: después de 1d, 1e y 1g ya no la usa nadie (`tercerRechazo`, `subeElResto` y «Sube otro» reciben `vence` por `antesDel`), y `eslint` marcaría la variable sin uso. Al terminar, `grep -c -e '(cuando' -e '{cuando}' -e 'const cuando' src/lib/avisos/plantillas/pago.ts` da `0` (las dos «cuando llegue» de `pedido_recibido` no son la variable).

2. Busca:

```ts
      asunto: `Recuerda escribirnos · ${num(r)}`,
```

y reemplázala por:

```ts
      asunto: `Recuerda escribirnos · ${num(r)}`,
      botonChat: ESCRIBIR,
```

3. Busca (en el ayudante `correo` de `comprobante_rechazado`):

```ts
    parrafos,
```

y reemplázala por:

```ts
    parrafos,
    // 13.3 (0053): si no le pide otro comprobante, lo que sigue es escribirnos.
    ...(pideOtro ? {} : { botonChat: ESCRIBIR }),
```

4. Fila 2. Busca:

```ts
      "Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.",
```

y reemplázala por:

```ts
      "Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.",
```

5. Fila 3. Busca:

```ts
        "Si sí nos transferiste, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.",
```

y reemplázala por:

```ts
        "Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.",
```

6. Busca:

```ts
      titulo: "Tienes un plazo nuevo",
```

y reemplázala por:

```ts
      titulo: "Tienes un plazo nuevo",
      ...((r.datos as { sin_subida?: boolean }).sin_subida === true ? { botonChat: ESCRIBIR } : {}),
```

7. El comentario. Busca:

```ts
        // ya no puede subirlo: lo manda por WhatsApp antes de la fecha nueva, como el tercer rechazo.
```

y reemplázala por:

```ts
        // ya no puede subirlo: nos lo manda en un mensaje antes de la fecha nueva, como el tercer rechazo.
```

8. Fila 5. Busca:

```ts
          `Ya no puedes subir comprobantes desde el sitio: mándanos tu comprobante por WhatsApp antes del ${vence ? fechaHora(vence) : "la fecha que ves en «Mi pedido»"}.`,
```

y reemplázala por:

```ts
          `Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante ${antesDel(vence)}.`,
```

9. Busca:

```ts
      titulo: "Venció tu apartado",
```

y reemplázala por:

```ts
      titulo: "Venció tu apartado",
      ...(tardio ? { botonChat: ESCRIBIR } : {}),
```

10. Busca:

```ts
    titulo: "Venció el plazo para pagar",
```

y reemplázala por:

```ts
    titulo: "Venció el plazo para pagar",
    // Con lo recibido, lo primero es elegir en «Mi pedido»: se queda «Ver mi pedido» (13.3).
    ...(tardio && d.sin_intentos === true && !recibido ? { botonChat: ESCRIBIR } : {}),
```

11. Fila 7. Busca:

```ts
          ? `¿Ya habías transferido? Escríbenos por WhatsApp con tu comprobante antes del ${fechaHora(tardio)}: ${siguen}`
```

y reemplázala por:

```ts
          ? `¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del ${fechaHora(tardio)}: ${siguen}`
```

En `saskesita/src/lib/avisos/plantillas/dinero.ts`, fila 9. Busca:

```ts
        "Si ya nos mandaste tus piezas, te escribimos por WhatsApp para regresártelas sin costo para ti.",
```

y reemplázala por:

```ts
        "Si ya nos mandaste tus piezas, te escribimos para regresártelas sin costo para ti.",
```

Al terminar, `grep -n -i "whatsapp" src/lib/avisos/plantillas/pago.ts` solo muestra las filas 12 y 13 de 13.3 (`Te escribimos por WhatsApp para acordar la entrega.`, en `pedido_recibido` y en `plazo_extendido` de contra entrega), y `grep -n -i "whatsapp" src/lib/avisos/plantillas/dinero.ts` solo las filas 11, 14 y 15.

- [ ] **Step 4: Correr y ver que pasa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisos.test.ts tests/unit/lo-que-sigue-pago.test.ts tests/unit/lo-que-sigue-acciones.test.ts
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
npx vitest run --project integracion tests/integracion/preventa-plazo-nuevo.test.ts tests/integracion/preventa-revertir-pena.test.ts
npx tsc --noEmit
npx eslint src/lib/avisos/plantillas/pago.ts src/lib/avisos/plantillas/dinero.ts tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisos.test.ts tests/contract/avisos-procesar.test.ts tests/integracion/preventa-plazo-nuevo.test.ts tests/integracion/preventa-revertir-pena.test.ts
```

Esperado: todo en verde, `tsc` sin salida y `eslint` sin errores. `lo-que-sigue-pago.test.ts` sigue en verde: compara los `parrafos` del correo con «Mi pedido» en las filas 1, 4 y 6, siempre con fecha, y con fecha `antesDel` da el mismo «antes del {fecha}» de antes. Por lo mismo, las pruebas de `comprobante_rechazado` con fecha («con 2 intentos…», «con faltante…», «tardío con faltante e intentos…») siguen en verde sin tocarlas, y las cuatro del `describe` «sin la fecha…» pasan. `grep -c "antes del la fecha" src/lib/avisos/plantillas/pago.ts` da `0`.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git add src/lib/avisos/plantillas/pago.ts src/lib/avisos/plantillas/dinero.ts tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisos.test.ts tests/contract/avisos-procesar.test.ts tests/integracion/preventa-plazo-nuevo.test.ts tests/integracion/preventa-revertir-pena.test.ts
git commit -F - <<'EOF'
feat(chat): los correos de 13.3 invitan a escribir un mensaje (P5·T3)

Filas 2, 3, 5, 7 y 9: «escríbenos un mensaje con una captura de tu
comprobante» y «te escribimos» sin canal. Las cinco ramas en las que lo
único que le queda a la clienta es escribirnos llevan el botón «Escribir un
mensaje», que abre la conversación del pedido. Sin fecha, el tercer rechazo,
la fila 5 y «Sube otro» y «Sube el comprobante del resto» del comprobante
rechazado dicen «antes de la fecha que ves en «Mi pedido»», no «antes del
la fecha…».

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 4: Quitar `correoConfirmacionPedido` (13.3, fila 19)

**Files:**
- Modify: `saskesita/src/lib/correo/plantillas.ts`
  - anclas `import { pesos } from "@/lib/formato";` y `import type { PedidoPublico, ConfigCheckout } from "@/lib/datos/pedidos";` (`:1-2`, con la línea en blanco de `:3`): se borran; solo los usaba la función que se va;
  - ancla `const SUAVE = "#FBEAF0"; // rosa pastel para realces dentro de la tarjeta blanca` (`:11`): se borra; solo la usaba la función que se va;
  - de `/** Confirmación de pedido recién creado. */` (`:75`) hasta antes de `/** Pago confirmado por el equipo. */` (`:138`): se borra (la función de `:76-136` y su línea en blanco).
- Test: `saskesita/tests/unit/correo-plantillas-enlace.test.ts`: se reescribe entero (34 líneas hoy). Se va el caso de `:22-28`, `correoConfirmacionPedido` del import de `:7` y los datos de `:8-19` (`pedido`, `config` y el `import type` que solo ellos usaban). El caso de `correoPagoConfirmado` (`:29-33`) se queda igual, y se suma un `describe`.

**Interfaces:**
- Consumes: nada de esta parte.
- Produces: `src/lib/correo/plantillas.ts` sin `correoConfirmacionPedido` y sin «WhatsApp». Lo que importan de ahí `componer.ts` (`boton`, `envolver`, `escaparHtml`, `fila`), `src/lib/correo/codigo-acceso.ts`, la ruta de `stock-bajo` y el webhook no cambia.

**Depende de:** T3.

- [ ] **Step 1: Escribir la prueba que falla**

Reemplaza todo `saskesita/tests/unit/correo-plantillas-enlace.test.ts` por:

```ts
/**
 * 3h · Tarea 5: los correos viejos (los que siguen saliendo con la bandera
 * apagada) llevan a «Mi pedido» (`/pedido/<numero>`), no a la ruta vieja
 * `/confirmacion/<numero>`, y no prometen OXXO (decisión 9).
 *
 * Chat (0053, P5·T4; diseño 13.3, fila 19): `correoConfirmacionPedido` era código muerto (0463a2b quitó
 * su llamada) y pedía el comprobante por WhatsApp: se borró, con su caso de esta prueba.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { correoPagoConfirmado } from "@/lib/correo/plantillas";

describe("3h · enlaces de los correos viejos", () => {
  it("«pago confirmado» enlaza a Mi pedido", () => {
    const { html } = correoPagoConfirmado("SK-01023");
    expect(html).toContain("/pedido/SK-01023");
    expect(html).not.toContain("/confirmacion/");
  });
});

describe("13.3 fila 19 · sin correoConfirmacionPedido (0053, P5·T4)", () => {
  it("el módulo ya no la exporta", async () => {
    const modulo = await import("@/lib/correo/plantillas");
    expect(Object.keys(modulo)).not.toContain("correoConfirmacionPedido");
  });

  it("src/lib/correo/plantillas.ts no nombra WhatsApp", () => {
    const fuente = readFileSync(join(process.cwd(), "src", "lib", "correo", "plantillas.ts"), "utf8");
    expect(fuente).not.toMatch(/whatsapp/i);
  });
});
```

- [ ] **Step 2: Correr la prueba y ver que falla**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/correo-plantillas-enlace.test.ts
```

Esperado: `FAIL`, con 2 rojas: «el módulo ya no la exporta» (`expected [ …, 'correoConfirmacionPedido', … ] not to include 'correoConfirmacionPedido'`) y «src/lib/correo/plantillas.ts no nombra WhatsApp» (la línea `:105`, «Luego envíanos tu comprobante por WhatsApp y validamos tu pago.»). ««pago confirmado» enlaza a Mi pedido» pasa.

- [ ] **Step 3: El código mínimo**

En `saskesita/src/lib/correo/plantillas.ts`:

1. Busca:

```ts
import { pesos } from "@/lib/formato";
import type { PedidoPublico, ConfigCheckout } from "@/lib/datos/pedidos";

/**
 * Plantillas HTML de los correos transaccionales (estilo kawaii de la marca).
```

y reemplázala por:

```ts
/**
 * Plantillas HTML de los correos transaccionales (estilo kawaii de la marca).
```

2. Busca:

```ts
const SUAVE = "#FBEAF0"; // rosa pastel para realces dentro de la tarjeta blanca
const TINTA = "#3A2F33";
```

y reemplázala por:

```ts
const TINTA = "#3A2F33";
```

3. Borra la función con este script, que se detiene si las anclas no están una sola vez:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
node -e '
const fs = require("node:fs");
const ruta = "src/lib/correo/plantillas.ts";
const t = fs.readFileSync(ruta, "utf8");
const DESDE = "/** Confirmación de pedido recién creado. */\n";
const HASTA = "/** Pago confirmado por el equipo. */\n";
const ini = t.indexOf(DESDE);
const fin = t.indexOf(HASTA);
if (ini < 0 || fin < ini || t.indexOf(DESDE, ini + 1) >= 0 || t.indexOf(HASTA, fin + 1) >= 0) {
  console.error("Las anclas de correoConfirmacionPedido no están una sola vez: se detiene (contrato, sección 3, regla 3).");
  process.exit(1);
}
fs.writeFileSync(ruta, t.slice(0, ini) + t.slice(fin));
'
grep -c "correoConfirmacionPedido\|SUAVE\|pesos\|PedidoPublico\|ConfigCheckout" src/lib/correo/plantillas.ts
grep -rn "correoConfirmacionPedido" src
```

Esperado: el primer `grep` imprime `0` y el segundo no imprime nada. Entre el `}` de `interface Correo` y `/** Pago confirmado por el equipo. */` queda una sola línea en blanco.

- [ ] **Step 4: Correr y ver que pasa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/correo-plantillas-enlace.test.ts tests/unit/plantillas-avisos.test.ts tests/unit/plantillas-correo-auth.test.ts
npx vitest run --project contract tests/contract/cron-stock-bajo.test.ts tests/contract/panel-sin-correo-directo.test.ts
npx tsc --noEmit
npx eslint src/lib/correo/plantillas.ts tests/unit/correo-plantillas-enlace.test.ts
```

Esperado: todo en verde, `tsc` sin salida (nadie más importaba `correoConfirmacionPedido`) y `eslint` sin errores ni avisos de variables sin usar.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git add src/lib/correo/plantillas.ts tests/unit/correo-plantillas-enlace.test.ts
git commit -F - <<'EOF'
feat(chat): quita correoConfirmacionPedido, código muerto (P5·T4)

Nadie lo llamaba desde 0463a2b y pedía el comprobante por WhatsApp
(13.3, fila 19). Se van también sus dos imports y SUAVE.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 5: WhatsApp en los correos (13.3, filas 10 a 18)

**Files:**
- Create: `saskesita/tests/unit/whatsapp-correos.test.ts`.
- Ningún archivo de código cambia. Para ver la prueba en rojo (P5-5) se cambia a propósito `saskesita/src/lib/avisos/plantillas/dinero.ts` (la fila 9 que dejó T3) y se regresa con `git restore`.

**Interfaces:**
- Consumes: los textos de `src/lib/avisos/plantillas/*.ts` como los dejan P3·T8 (filas 1, 4 y 6) y T3 (filas 2, 3, 5, 7 y 9); `REGRESO_SIN_COSTO` de `src/lib/legales/textos-checkout.ts` (fila 8, P3·T8); el compilador de TypeScript (`typescript`, ya en `package.json`).
- Produces: `tests/unit/whatsapp-correos.test.ts`, la red que impide que un correo vuelva a invitar por WhatsApp fuera de la lista blanca (diseño 15.1).

**Depende de:** T4.

**Cómo lee los textos.** El diseño pide que la prueba «quite las frases de una lista blanca y falle si queda «WhatsApp» dentro de un texto». Un `grep` no sirve: `componer.ts` nombra `enlaceWhatsApp` y `r.tienda.whatsapp`, que son código. La prueba arma el árbol de cada archivo con `ts.createSourceFile` y toma solo los textos: las cadenas (`"…"`), las plantillas sin `${…}` y los trozos fijos de las plantillas con `${…}` (`TemplateHead`, `TemplateMiddle` y `TemplateTail`). Hoy son 1,103 textos en los nueve archivos; la prueba exige más de 500 para no pasar en vacío.

**La lista blanca** (diseño 13.3, filas 10 a 18), por archivo, con la frase exacta de hoy:

| Fila | Archivo | Frase |
|---|---|---|
| 10 (`BONIFICACION_33`; cambia con el abogado, en otro PR) | `componer.ts` | «Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.» |
| 18 (el pie; un dato de contacto) | `componer.ts` | el trozo «WhatsApp: », y solo si es el trozo entero (`exacto`) |
| 11 (`BONIFICACION_94`; ídem) | `dinero.ts` | la misma frase de la fila 10 |
| 14 (reembolso en efectivo) | `dinero.ts` | «Te escribimos por WhatsApp para acordar el punto y la hora.» |
| 15 (devolución en persona, T&C 8.4) | `dinero.ts` | «en el día y la hora que acordemos por WhatsApp.» |
| 12 y 13 (contra entrega, T&C 5.3) | `pago.ts` | «Te escribimos por WhatsApp para acordar la entrega.» |
| 16 (`correo_corregido`) | `seguridad.ts` | «Si tú no lo pediste, escríbenos por WhatsApp.» |
| 17 (`envio_corregido`) | `seguridad.ts` | «Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.» |

La fila 19 (`src/lib/correo/plantillas.ts`) la fija T4. La prueba también exige que cada frase de la lista siga en su archivo: si el abogado cambia las filas 10 y 11, el PR que las cambie quita sus dos renglones de aquí, y la lista no se queda con frases que ya no existen.

- [ ] **Step 1: Escribir la prueba**

Crea `saskesita/tests/unit/whatsapp-correos.test.ts`:

```ts
/**
 * Chat (0053, P5·T5; diseño 13.3 y 15.1): ningún correo de la bandeja invita a escribir por WhatsApp,
 * salvo la lista blanca de las filas 10 a 18 de 13.3 (contra entrega, reembolso en efectivo, devolución en
 * persona, las dos alertas de seguridad, el pie y las dos bonificaciones que esperan la versión del
 * abogado). Gemela de whatsapp-mi-pedido.test.ts (P3·T8), pero sobre los textos de las plantillas: los lee
 * con el compilador de TypeScript (cadenas y trozos fijos de las plantillas con `${…}`), así que los
 * nombres de código como `enlaceWhatsApp` o `r.tienda.whatsapp` no cuentan. También REGRESO_SIN_COSTO
 * (fila 8), que las plantillas importan de textos-checkout.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REGRESO_SIN_COSTO } from "@/lib/legales/textos-checkout";

const DIR = join(process.cwd(), "src", "lib", "avisos", "plantillas");

interface Permitida {
  fila: string;
  frase: string;
  /** Solo si el texto es la frase entera (el trozo «WhatsApp: » del pie). */
  exacto?: boolean;
}

const BONIFICACION =
  "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";

/** Filas 10 a 18 de 13.3: lo que se queda con WhatsApp, por archivo, con su frase exacta. */
const LISTA_BLANCA: Record<string, Permitida[]> = {
  "componer.ts": [
    { fila: "10 (BONIFICACION_33)", frase: BONIFICACION },
    { fila: "18 (el pie)", frase: "WhatsApp: ", exacto: true },
  ],
  "dinero.ts": [
    { fila: "11 (BONIFICACION_94)", frase: BONIFICACION },
    { fila: "14 (reembolso en efectivo)", frase: "Te escribimos por WhatsApp para acordar el punto y la hora." },
    { fila: "15 (devolución en persona, T&C 8.4)", frase: "en el día y la hora que acordemos por WhatsApp." },
  ],
  "pago.ts": [{ fila: "12 y 13 (contra entrega, T&C 5.3)", frase: "Te escribimos por WhatsApp para acordar la entrega." }],
  "seguridad.ts": [
    { fila: "16 (correo_corregido)", frase: "Si tú no lo pediste, escríbenos por WhatsApp." },
    { fila: "17 (envio_corregido)", frase: "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto." },
  ],
};

interface Texto {
  archivo: string;
  linea: number;
  texto: string;
}

/** Los textos de un archivo: cadenas, plantillas sin `${…}` y los trozos fijos de las que sí lo llevan. */
function textosDe(archivo: string): Texto[] {
  const fuente = readFileSync(join(DIR, archivo), "utf8");
  const sf = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true);
  const textos: Texto[] = [];
  const visitar = (n: ts.Node): void => {
    if (
      ts.isStringLiteral(n) ||
      ts.isNoSubstitutionTemplateLiteral(n) ||
      ts.isTemplateHead(n) ||
      ts.isTemplateMiddle(n) ||
      ts.isTemplateTail(n)
    ) {
      textos.push({ archivo, linea: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, texto: n.text });
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return textos;
}

const ARCHIVOS = readdirSync(DIR)
  .filter((f) => f.endsWith(".ts"))
  .sort();
const TEXTOS = ARCHIVOS.flatMap(textosDe);

/** El texto sin las frases permitidas de su archivo. */
function sinPermitidas({ archivo, texto }: Texto): string {
  return (LISTA_BLANCA[archivo] ?? []).reduce(
    (t, p) => (p.exacto ? (t === p.frase ? "" : t) : t.split(p.frase).join("")),
    texto,
  );
}

describe("13.3 · WhatsApp en los correos (0053, P5·T5)", () => {
  it("lee las plantillas de la bandeja, con sus textos", () => {
    expect(ARCHIVOS).toEqual(
      expect.arrayContaining(["avisame.ts", "componer.ts", "dinero.ts", "estado.ts", "mensajes.ts", "pago.ts", "seguridad.ts"]),
    );
    expect(TEXTOS.length).toBeGreaterThan(500);
  });

  it("ningún texto nombra WhatsApp fuera de la lista blanca (filas 10 a 18)", () => {
    const sobran = TEXTOS.filter((t) => /whatsapp/i.test(sinPermitidas(t))).map(
      (t) => `${t.archivo}:${t.linea} «${t.texto}»`,
    );
    expect(sobran).toEqual([]);
  });

  it("cada frase de la lista blanca sigue en su archivo", () => {
    const faltan: string[] = [];
    for (const [archivo, permitidas] of Object.entries(LISTA_BLANCA)) {
      const suyos = TEXTOS.filter((t) => t.archivo === archivo).map((t) => t.texto);
      for (const p of permitidas) {
        const esta = suyos.some((t) => (p.exacto ? t === p.frase : t.includes(p.frase)));
        if (!esta) faltan.push(`${archivo}, fila ${p.fila}: «${p.frase}»`);
      }
    }
    expect(faltan).toEqual([]);
  });

  it("REGRESO_SIN_COSTO (fila 8) no nombra WhatsApp", () => {
    expect(REGRESO_SIN_COSTO).toBe("Te escribimos para regresarte tus piezas sin costo para ti.");
    expect(REGRESO_SIN_COSTO).not.toMatch(/whatsapp/i);
  });
});
```

- [ ] **Step 2: Verla fallar (rojo por mutación, P5-5)**

La prueba ya pasa con lo que dejaron P3·T8 y T3. Para ver que de verdad atrapa una invitación por WhatsApp, se regresa la fila 9 a su texto de antes, se corre y se ve el rojo:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
git diff --exit-code src/lib/avisos/plantillas/dinero.ts
node -e '
const fs = require("node:fs");
const ruta = "src/lib/avisos/plantillas/dinero.ts";
const t = fs.readFileSync(ruta, "utf8");
const de = "te escribimos para regresártelas sin costo para ti.";
if (t.split(de).length !== 2) { console.error("La fila 9 de T3 no está una sola vez: se detiene."); process.exit(1); }
fs.writeFileSync(ruta, t.replace(de, "te escribimos por WhatsApp para regresártelas sin costo para ti."));
'
npx vitest run --project unit tests/unit/whatsapp-correos.test.ts
```

Esperado: el primer `git diff --exit-code` sale con 0 (`dinero.ts` está como lo dejó T3). La corrida da `FAIL` con 1 roja, «ningún texto nombra WhatsApp fuera de la lista blanca (filas 10 a 18)», y el diff muestra un solo renglón: `"dinero.ts:273 «Si ya nos mandaste tus piezas, te escribimos por WhatsApp para regresártelas sin costo para ti.»"` (el número de línea puede variar unos renglones). Las otras 3 pasan.

- [ ] **Step 3: Regresar el archivo (no hay código que escribir)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git restore src/lib/avisos/plantillas/dinero.ts
git diff --exit-code src/lib/avisos/plantillas/dinero.ts
```

Esperado: el `git diff --exit-code` sale con 0. Si no, se detiene: `dinero.ts` no puede quedar cambiado.

- [ ] **Step 4: Correr y ver que pasa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/whatsapp-correos.test.ts tests/unit/whatsapp-mi-pedido.test.ts tests/unit/correo-plantillas-enlace.test.ts
npx tsc --noEmit
npx eslint tests/unit/whatsapp-correos.test.ts
```

Esperado: las tres en verde (`whatsapp-correos`: 4 pruebas), `tsc` sin salida y `eslint` sin errores. Si «ningún texto…» falla con un renglón de `pago.ts` de las filas 1, 4 o 6, P3·T8 no cambió ese texto: se detiene y se reporta (contrato, sección 3, «Si algo se rompe», 2); esta parte no toca esas filas (P5-1).

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git status --short src/lib/avisos/plantillas
git add tests/unit/whatsapp-correos.test.ts
git commit -F - <<'EOF'
test(chat): ningún correo invita por WhatsApp fuera de la lista blanca (P5·T5)

Lee los textos de las plantillas con el compilador de TypeScript, quita las
frases de las filas 10 a 18 de 13.3 y falla si queda «WhatsApp». También
exige que cada frase de la lista siga en su archivo y que REGRESO_SIN_COSTO
vaya sin canal.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

`git status --short src/lib/avisos/plantillas` no debe imprimir nada antes del commit.

---

### Task 6: El borrado de las fotos en el cron (diseño 12, paso 2)

**Files:**
- Modify: `saskesita/src/app/api/cron/liberar-reservas/route.ts`
  - ancla de cuatro líneas, el cierre de `limpiarHuerfanos` y el principio de `GET` (`:37-40`): `  return rutas.length;` / `}` / (en blanco) / `export async function GET(req: Request) {`. Entre el `}` y la línea en blanco va `borrarFotosMensajes` (5.11, literal), con una línea en blanco antes;
  - ancla `  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");` (`:49`): inmediatamente antes, `  const fotosMensajes = await borrarFotosMensajes(supabase);`;
  - ancla `    huerfanos,` (`:65`): inmediatamente después, `    fotos_mensajes: fotosMensajes,`.
- Test: `saskesita/tests/contract/cron-jobs.test.ts`: un `describe` al final (después de su último `});`, hoy `:133`). Lo que ya está no cambia: sus `fakeAdmin` no traen `storage`, y no hace falta, porque con `rutas` vacías `borrarFotosMensajes` regresa `0` sin tocar el depósito.

**Interfaces:**
- Consumes: `fotos_mensajes_por_borrar(p_tope integer default 1000)` → `{rutas, alerta}` (P2·T1; 5.2 fila 23 y 5.3 función 23) y su entrada en `src/types/supabase.ts` (P2·T1); `capturarError` (`src/lib/observabilidad`); el tipo `Admin` de la ruta (`:19`).
- Produces: `borrarFotosMensajes` (5.11, sin `export`); `fotos_mensajes` en la respuesta 200 del cron; las claves de Sentry de D26.

**Depende de:** T5 y P2·T1.

- [ ] **Step 0: Leer la guía de Next antes de tocar una ruta**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
cat AGENTS.md
sed -n 1,200p node_modules/next/dist/docs/app/getting-started/route-handlers.md
```

Esta tarea no cambia la forma de la ruta (sigue siendo `GET` con `dynamic` y `maxDuration`): solo agrega un paso dentro. Si la guía dice algo que contradiga `export const dynamic = "force-dynamic";` o `maxDuration`, se detiene y se reporta.

- [ ] **Step 1: Escribir la prueba que falla**

Al final de `saskesita/tests/contract/cron-jobs.test.ts`, después de su último `});`:

```ts

// P5·T6 (diseño 12, paso 2; contrato 5.11 y D26): el cron diario borra del depósito `mensajes` las fotos sin
// fila que le da fotos_mensajes_por_borrar(1000), en tandas de 100 y ANTES de liberar_reservas_vencidas.
// Atrapa sus propios errores: un fallo avisa a Sentry y no tumba lo demás. No depende de LIMPIEZA_HUERFANOS.
describe("cron liberar-reservas · las fotos del chat (0053, P5·T6)", () => {
  type Respuesta = { data: unknown; error: unknown };
  const CONV = "00000000-0000-4000-8000-0000000000c1";
  const rutas = (n: number) => Array.from({ length: n }, (_, i) => `${CONV}/${String(i).padStart(4, "0")}.jpg`);
  const correr = () => liberarReservas(pedir("/api/cron/liberar-reservas", `Bearer ${SECRETO}`));

  /** El cliente admin: `rpc` por función y el `remove` del depósito. */
  function adminConFotos(o: {
    fotos?: () => Promise<Respuesta>;
    liberar?: Respuesta;
    remove?: (rutas: string[]) => Promise<Respuesta>;
  }) {
    // Con el tipo explícito: `tsc` revisa también tests/ y `mock.calls` queda como [string[]].
    const remove = vi.fn<(rutas: string[]) => Promise<Respuesta>>(
      o.remove ?? (async (r) => ({ data: r.map((name) => ({ name })), error: null })),
    );
    const from = vi.fn(() => ({ remove }));
    const rpc = vi.fn(async (fn: string): Promise<Respuesta> => {
      if (fn === "fotos_mensajes_por_borrar") {
        return o.fotos ? o.fotos() : { data: { rutas: [], alerta: null }, error: null };
      }
      if (fn === "liberar_reservas_vencidas") return o.liberar ?? { data: 0, error: null };
      return { data: null, error: null };
    });
    crearClienteAdminMock.mockReturnValue({ rpc, storage: { from } });
    return { rpc, from, remove };
  }

  beforeEach(() => {
    procesarAvisosMock.mockClear();
    vi.stubEnv("LIMPIEZA_HUERFANOS", "");
  });

  it("llama a fotos_mensajes_por_borrar con p_tope 1000 antes de liberar_reservas_vencidas, aunque LIMPIEZA_HUERFANOS esté apagada", async () => {
    const { rpc, remove } = adminConFotos({});
    const res = await correr();
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fotos_mensajes_por_borrar", { p_tope: 1000 });
    const orden = rpc.mock.calls.map((c) => c[0]);
    expect(orden.indexOf("fotos_mensajes_por_borrar")).toBeGreaterThanOrEqual(0);
    expect(orden.indexOf("fotos_mensajes_por_borrar")).toBeLessThan(orden.indexOf("liberar_reservas_vencidas"));
    expect(remove).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ ok: true, huerfanos: null, fotos_mensajes: 0 });
  });

  it("con 250 rutas hace 3 llamadas a remove del depósito mensajes (100, 100 y 50)", async () => {
    const todas = rutas(250);
    const { from, remove } = adminConFotos({
      fotos: async () => ({ data: { rutas: todas, alerta: null }, error: null }),
    });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(from.mock.calls).toEqual([["mensajes"], ["mensajes"], ["mensajes"]]);
    expect(remove.mock.calls.map(([r]) => r)).toEqual([todas.slice(0, 100), todas.slice(100, 200), todas.slice(200)]);
    expect(capturarErrorMock).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: 250 });
  });

  it("con la alerta del tope no borra nada y la manda a Sentry", async () => {
    const alerta = "Hay 1001 fotos de mensajes sin fila en mensajes/ (tope 1000): revísalas antes de borrar.";
    const { remove } = adminConFotos({ fotos: async () => ({ data: { rutas: [], alerta }, error: null }) });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(remove).not.toHaveBeenCalled();
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.alerta", new Error(alerta));
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: 0 });
  });

  it("si la RPC responde con error, avisa y no tumba lo demás", async () => {
    const { rpc, remove } = adminConFotos({ fotos: async () => ({ data: null, error: { message: "boom" } }) });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.fallo", { message: "boom" });
    expect(remove).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("liberar_reservas_vencidas");
    expect(rpc).toHaveBeenCalledWith("programar_recordatorios");
    expect(procesarAvisosMock).toHaveBeenCalledWith({ limite: 20 });
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: null });
  });

  it("si la RPC lanza, avisa y no tumba lo demás", async () => {
    const red = new Error("fetch failed");
    const { rpc } = adminConFotos({ fotos: () => Promise.reject(red) });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.fallo", red);
    expect(rpc).toHaveBeenCalledWith("liberar_reservas_vencidas");
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: null });
  });

  it("si una tanda falla, avisa y no manda las que siguen: lo que queda se borra mañana", async () => {
    const todas = rutas(250);
    let vuelta = 0;
    const { remove } = adminConFotos({
      fotos: async () => ({ data: { rutas: todas, alerta: null }, error: null }),
      remove: async () => (++vuelta === 2 ? { data: null, error: { message: "storage caído" } } : { data: [], error: null }),
    });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.borrado_fallo", { message: "storage caído" });
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: null });
  });

  it("si liberar_reservas_vencidas falla, la ruta responde 500 pero el borrado ya corrió", async () => {
    const { remove } = adminConFotos({
      fotos: async () => ({ data: { rutas: rutas(3), alerta: null }, error: null }),
      liberar: { data: null, error: { message: "boom" } },
    });
    const res = await correr();
    expect(res.status).toBe(500);
    expect(remove).toHaveBeenCalledWith(rutas(3));
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.liberar_reservas.fallo", { message: "boom" });
    expect(capturarErrorMock).not.toHaveBeenCalledWith("cron.fotos_mensajes.fallo", expect.anything());
  });
});
```

- [ ] **Step 2: Correr la prueba y ver que falla**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project contract tests/contract/cron-jobs.test.ts
```

Esperado: `FAIL`, con las 7 del `describe` nuevo en rojo (la ruta no llama a `fotos_mensajes_por_borrar`): la 1, `expected "spy" to be called with arguments: [ 'fotos_mensajes_por_borrar', { p_tope: 1000 } ]`; la 2 y la 6, `from` y `remove` sin llamadas; la 3, la 4, la 5 y la 6, `capturarError` sin la clave `cron.fotos_mensajes.*`; la 7, `remove` sin llamadas. Las 12 que ya estaban (`cron liberar-reservas · contrato`, `cron vencer-anticipos · contrato` y `pasos de la fase 3f`) siguen en verde.

- [ ] **Step 3: El código mínimo**

En `saskesita/src/app/api/cron/liberar-reservas/route.ts`:

1. Busca:

```ts
  return rutas.length;
}

export async function GET(req: Request) {
```

y reemplázala por (5.11, literal):

```ts
  return rutas.length;
}

// 0053 (diseño 12, paso 2): las fotos del depósito `mensajes` sin fila. Corre antes de liberar_reservas_vencidas.
async function borrarFotosMensajes(supabase: Admin): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("fotos_mensajes_por_borrar", { p_tope: 1000 });
    if (error) {
      capturarError("cron.fotos_mensajes.fallo", error);
      return null;
    }
    const { rutas, alerta } = (data ?? {}) as { rutas?: string[]; alerta?: string | null };
    if (alerta) capturarError("cron.fotos_mensajes.alerta", new Error(alerta));
    if (!rutas?.length) return 0;
    for (let i = 0; i < rutas.length; i += 100) {
      const { error: e } = await supabase.storage.from("mensajes").remove(rutas.slice(i, i + 100));
      if (e) {
        capturarError("cron.fotos_mensajes.borrado_fallo", e);
        return null;
      }
    }
    return rutas.length;
  } catch (e) {
    capturarError("cron.fotos_mensajes.fallo", e);
    return null;
  }
}

export async function GET(req: Request) {
```

2. Busca:

```ts
  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");
```

y reemplázala por:

```ts
  const fotosMensajes = await borrarFotosMensajes(supabase);
  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");
```

3. Busca:

```ts
    huerfanos,
```

y reemplázala por:

```ts
    huerfanos,
    fotos_mensajes: fotosMensajes,
```

La respuesta del 500 (`{ error: "job falló" }`) no cambia. Queda así el cuerpo de `GET`:

```ts
export async function GET(req: Request) {
  const noAutorizado = autorizarCron(req);
  if (noAutorizado) return noAutorizado;

  const supabase = crearClienteAdmin();
  if (!supabase) {
    return Response.json({ error: "service role no configurado" }, { status: 503 });
  }

  const fotosMensajes = await borrarFotosMensajes(supabase);
  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");
  if (error) {
    capturarError("cron.liberar_reservas.fallo", error);
    return Response.json({ error: "job falló" }, { status: 500 });
  }

  const recordatorios = await supabase.rpc("programar_recordatorios");
  if (recordatorios.error) capturarError("cron.programar_recordatorios.fallo", recordatorios.error);
  const avisos = await procesarAvisos({ limite: 20 });
  const huerfanos = await limpiarHuerfanos(supabase);

  return Response.json({
    ok: true,
    resultado: data ?? null,
    recordatorios: recordatorios.data ?? null,
    avisos,
    huerfanos,
    fotos_mensajes: fotosMensajes,
  });
}
```

`supabase.rpc("fotos_mensajes_por_borrar", { p_tope: 1000 })` compila porque P2·T1 ya puso la función en `src/types/supabase.ts` (G7). Si `tsc` dice que no existe, se detiene: falta lo de P2·T1.

- [ ] **Step 4: Correr y ver que pasa**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project contract tests/contract/cron-jobs.test.ts
npx tsc --noEmit
npx eslint src/app/api/cron/liberar-reservas/route.ts tests/contract/cron-jobs.test.ts
```

Esperado: `cron-jobs.test.ts` en verde (19 pruebas), `tsc` sin salida y `eslint` sin errores.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git add src/app/api/cron/liberar-reservas/route.ts tests/contract/cron-jobs.test.ts
git commit -F - <<'EOF'
feat(chat): el cron diario borra las fotos del chat sin fila (P5·T6)

borrarFotosMensajes, gemela de limpiarHuerfanos: pide las rutas a
fotos_mensajes_por_borrar(1000) y las borra del depósito mensajes en
tandas de 100, antes de liberar_reservas_vencidas. Con la alerta del tope
no borra; un fallo avisa a Sentry y no tumba lo demás.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 7: Los avisos del chat de punta a punta (trabajador real y Mailpit)

**Files:**
- Modify: `saskesita/tests/integracion/chat-avisos.test.ts` (lo crea P2·T2):
  - ancla `import { afterAll, beforeAll, describe, expect, it } from "vitest";`: suma `afterEach`, `beforeEach` y `vi`;
  - ancla `import { fijarMarcas, sembrarConversacion } from "../helpers/chat";`: suma `sembrarFoto`;
  - ancla `import { limpiarTodo } from "../helpers/siembra";` (el último `import`): después, los `import` de `procesarAvisos` y de `../helpers/mailpit`;
  - ancla `const HAY_DB = credencialesPresentes();`: inmediatamente antes, el puente (`vi.hoisted`) y los tres `vi.mock`;
  - al final del archivo (después del `});` del `describe` de P2·T2): un `describe` nuevo.
- Modify: `saskesita/tests/helpers/chat-e2e.ts` (lo crea P3·T6; P4·T10 suma lo suyo):
  - ancla `import { expect, type Locator, type Page } from "@playwright/test";`: suma `type APIRequestContext`;
  - al final del archivo (después de `escribeLaClienta`, P4·T10): `adelantarAvisosChat` (5.12).
- Modify: `saskesita/tests/chat-clienta.encendido.spec.ts` (P3·T7 y P4·T10):
  - la lista de `import { … } from "./helpers/chat-e2e";` en varias líneas que dejó P4·T10: suma `adelantarAvisosChat,` antes de `adjuntar,`;
  - ancla `import { credencialesPresentes } from "./helpers/entorno";`: suma `MARCA`;
  - ancla `import { abrirDuena, ir } from "./helpers/simulacion";` (el último `import`, P4·T10): después, el de `./helpers/mailpit`;
  - el `});` que cierra `test.describe("E2E · «Mi cuenta → Mensajes» con la tienda encendida", () => {` (el último del archivo): antes, un `test(…)`.
- Modify: `saskesita/tests/chat-invitada.encendido.spec.ts` (P3·T6):
  - ancla `import { contestarDesdeLaBase, conversacionDe, escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";`: suma `adelantarAvisosChat`;
  - ancla `import { credencialesPresentes } from "./helpers/entorno";`: suma `MARCA`;
  - ancla `import { asegurarConfig, limpiarTodo } from "./helpers/siembra";` (el último `import`): después, el de `./helpers/mailpit`;
  - el `});` que cierra `test.describe("E2E · mensajes de la invitada en «Mi pedido» con la tienda encendida", () => {` (el último del archivo): antes, un `test(…)`.
- Modify: `saskesita/tests/chat-panel.encendido.spec.ts` (P4·T10):
  - ancla `import { adjuntarEnPanel, contestarEnPanel, escribeLaClienta, filaBandeja, mensajesPanel } from "./helpers/chat-e2e";`: suma `adelantarAvisosChat`;
  - ancla `import { credencialesPresentes } from "./helpers/entorno";`: suma `MARCA`;
  - ancla `import { ir } from "./helpers/simulacion";` (el último `import`): después, el de `./helpers/mailpit`;
  - el `});` que cierra `test.describe("E2E · el chat en el panel con la tienda encendida", () => {` (el último del archivo): antes, un `test(…)`.
- Ningún archivo de código cambia. Para ver la prueba de integración en rojo (P5-5) se cambia a propósito `saskesita/src/lib/avisos/plantillas/index.ts` (lo que dejó T2) y se regresa con `git restore`.

**Interfaces:**
- Consumes: `procesarAvisos` (`src/lib/avisos/procesar.ts:136`), sin cambios; las plantillas de T2 y `componer` de T1; `_chat_registrar_mensaje` (P1·T2), `_premisa_aviso` y `_render_aviso` (P2·T2); de 5.12, `sembrarConversacion`, `sembrarFoto` y `fijarMarcas` (P1·T1), `seccionMensajes`, `escribirYEnviar`, `contestarDesdeLaBase` y `conversacionDe` (P3·T6), `mensajesPanel` y `escribeLaClienta` (P4·T10); dentro de `chat-avisos.test.ts`, `escribir`, `avisos`, `clienta`, `SECRETO` y `HAY_DB` (P2·T2); dentro de `chat-panel.encendido.spec.ts`, `marcas` y `conversaciones` (P4·T10); dentro de `chat-clienta.encendido.spec.ts`, `conversaciones` (P3·T7); `correosPara`, `esperarCorreo`, `textoDe`, `borrarCorreosPara` y `urlMailpit` (`tests/helpers/mailpit.ts`).
- Produces: `adelantarAvisosChat(request, conversacionId)` (5.12, firma y JSDoc literales); el `describe` «el envío por el trabajador real» de `chat-avisos.test.ts`; un `test(…)` en cada una de las tres E2E.

**Depende de:** T6.

**El puente del cliente admin (P5-6).** `procesarAvisos` llama a la base con `crearClienteAdmin()` (PostgREST, otra conexión): no vería lo que la prueba siembra dentro de `enTransaccion`, y lo que mandara no se desharía. La prueba simula `@/lib/supabase/admin` con un cliente cuyo `.rpc(nombre, args)` corre la misma función en la conexión de la transacción, como `postgres` (`_solo_servidor` solo frena a `authenticator` sin service role). El trabajador usa tres: `tomar_avisos`, `registrar_acceso_aviso` y `marcar_aviso` (`procesar.ts:38`, `:92` y `:147`); los ayudantes `conFaltante`, `conSinPena` y `conEntregaCorregida` no llaman a nada con estos dos tipos. `tomar_avisos` regresa sus filas con `to_jsonb`, como PostgREST (el `id` como número y las fechas como texto). Todo lo demás es real: la premisa, el render, el token del enlace, `componer`, el envío a Mailpit (`src/lib/correo/resend.ts:22-26`, con `RESEND_API_KEY` vacía) y las marcas del aviso. `server-only` y `@/lib/observabilidad` (que importa `next/server`) se simulan como en `tests/integracion/acciones-avisame.test.ts:8`.

**Lo ajeno.** Dentro de la transacción, la prueba aparta (descarta con `ultimo_error = 'p5_t7_ajeno'`) los avisos pendientes de otras conversaciones que ya podían salir, como `descartarAjenos` de `tests/correos-bandeja.encendido.spec.ts:195`: `tomar_avisos` toma 20 por vuelta y por `id`, y una corrida encendida anterior puede haber dejado avisos pendientes. Se deshace con la transacción. Lo mismo hace `adelantarAvisosChat` en las E2E, con `ultimo_error = 'e2e_chat'` (5.12).

- [ ] **Step 1: La prueba de integración**

En `saskesita/tests/integracion/chat-avisos.test.ts`:

1. Busca:

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
```

y reemplázala por:

```ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
```

2. Busca:

```ts
import { fijarMarcas, sembrarConversacion } from "../helpers/chat";
```

y reemplázala por:

```ts
import { fijarMarcas, sembrarConversacion, sembrarFoto } from "../helpers/chat";
```

3. Busca:

```ts
import { limpiarTodo } from "../helpers/siembra";
```

y reemplázala por:

```ts
import { limpiarTodo } from "../helpers/siembra";
import { procesarAvisos } from "@/lib/avisos/procesar";
import { borrarCorreosPara, correosPara, urlMailpit } from "../helpers/mailpit";
```

4. Busca:

```ts
const HAY_DB = credencialesPresentes();
```

y reemplázala por:

```ts
// P5·T7 (P5-6): el trabajador real habla con la base por este puente. Cada .rpc corre su función en la
// conexión de la transacción de la prueba (como postgres): ve lo sembrado y todo se deshace al final.
const puente = vi.hoisted(() => {
  const estado: { c: Client | null; llamadas: string[] } = { c: null, llamadas: [] };
  /** Las tres funciones que usa procesarAvisos, con sus argumentos con nombre, en el orden de su firma. */
  const FUNCIONES: Record<string, { sql: string; args: string[]; vacia?: boolean }> = {
    tomar_avisos: {
      sql: "select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) as data from public.tomar_avisos($1::integer, $2::uuid) t",
      args: ["p_limite", "p_pedido_id"],
    },
    registrar_acceso_aviso: {
      sql: "select public.registrar_acceso_aviso($1::bigint, $2::bytea) as data",
      args: ["p_aviso_id", "p_token_hash"],
    },
    marcar_aviso: {
      sql: "select public.marcar_aviso($1::bigint, $2::text, $3::text)",
      args: ["p_id", "p_resultado", "p_error"],
      vacia: true,
    },
  };
  const capturarError = vi.fn();
  function cliente(c: Client) {
    return {
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        estado.llamadas.push(fn);
        const f = FUNCIONES[fn];
        if (!f) return { data: null, error: { code: "PUENTE", message: `el puente no conoce ${fn}` } };
        try {
          const { rows } = await c.query<{ data?: unknown }>(f.sql, f.args.map((k) => args[k] ?? null));
          return { data: f.vacia ? null : (rows[0]?.data ?? null), error: null };
        } catch (e) {
          return { data: null, error: { code: "PUENTE", message: e instanceof Error ? e.message : String(e) } };
        }
      },
    };
  }
  return { estado, cliente, capturarError };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/observabilidad", () => ({ capturarError: puente.capturarError }));
vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: () => (puente.estado.c ? puente.cliente(puente.estado.c) : null),
}));

const HAY_DB = credencialesPresentes();
```

5. Al final del archivo, después del `});` del `describe` de P2·T2:

```ts

// P5·T7 (diseño 9 y 15.1; contrato 5.11, P5-2 y P5-6): el envío con el trabajador real, procesarAvisos, por
// el puente, al Mailpit de la pila. Nunca lleva el texto ni las fotos; un correo por ronda; la invitada
// recibe su enlace propio con #mensajes; la cuenta, /cuenta/mensajes sin enlace privado; y si el otro lado
// ya leyó, el aviso se descarta con 'premisa' y no sale nada.
describe.skipIf(!HAY_DB)("Avisos del chat · el envío por el trabajador real (0053, P5·T7)", () => {
  const SITIO = "http://localhost:3100";
  const TIENDA = `${MARCA}-tienda-p5t7@saskesita.test`;

  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("CORREO_PRUEBA_MAILPIT", urlMailpit());
    vi.stubEnv("SK_SECRETO_ENLACES", "desechable-chat");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITIO);
    puente.estado.llamadas = [];
    puente.capturarError.mockClear();
  });
  afterEach(() => {
    puente.estado.c = null;
    vi.unstubAllEnvs();
  });

  /** Aparta los pendientes ajenos que ya podían salir (se deshace con la transacción). */
  async function apartarAjenos(c: Client, conv: string): Promise<void> {
    await c.query(
      `update public.avisos set descartado_en = now(), ultimo_error = 'p5_t7_ajeno'
        where enviado_en is null and descartado_en is null and enviar_desde <= now()
          and coalesce(datos->>'conversacion_id', '') <> $1`,
      [conv],
    );
  }

  /** Los 15 minutos ya pasaron: los avisos pendientes de esa conversación pueden salir. */
  async function adelantar(c: Client, conv: string): Promise<void> {
    await c.query(
      `update public.avisos set enviar_desde = now() - interval '1 minute'
        where enviado_en is null and descartado_en is null and datos->>'conversacion_id' = $1`,
      [conv],
    );
  }

  /** El correo de `para` con ese asunto, con su texto y su HTML. Falla si no llega en 15 s. */
  async function mensajeDe(para: string, asunto: string): Promise<{ Text: string; HTML: string }> {
    const hasta = Date.now() + 15_000;
    for (;;) {
      const m = (await correosPara(para)).find((x) => x.Subject === asunto);
      if (m) return (await (await fetch(`${urlMailpit()}/api/v1/message/${m.ID}`)).json()) as { Text: string; HTML: string };
      if (Date.now() > hasta) throw new Error(`No llegó «${asunto}» a ${para} en Mailpit`);
      await new Promise((listo) => setTimeout(listo, 300));
    }
  }

  const enviados = async (c: Client, conv: string) =>
    (
      await c.query<{ tipo: string; enviado: boolean }>(
        `select tipo, enviado_en is not null as enviado from public.avisos
          where tipo in ('tienda_mensaje_nuevo', 'te_contestamos') and datos->>'conversacion_id' = $1 order by id`,
        [conv],
      )
    ).rows;

  it("invitada: a la tienda y a la clienta, un correo por ronda, sin el texto ni la foto; ella con su enlace a #mensajes", async () => {
    await enTransaccion(async (c) => {
      puente.estado.c = c;
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      await fijarConfig(c, "avisos", "correos_tienda", [TIENDA]);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const foto = await sembrarFoto({ conversacionId: conv, subidaPor: "clienta", confirmada: true }, c);
      const { rows } = await c.query<{ r: { ok: boolean; error?: string } }>(
        "select public._chat_registrar_mensaje($1, 'clienta', null, null, null, $2, $3::uuid[], null) as r",
        [conv, SECRETO, [foto.id]],
      );
      expect(rows[0].r.ok, rows[0].r.error).toBe(true);
      await escribir(c, conv, "clienta"); // misma ronda: no encola
      await apartarAjenos(c, conv);
      await adelantar(c, conv);
      await borrarCorreosPara(TIENDA);
      await borrarCorreosPara(p.email);

      // La tienda: «Tienes un mensaje nuevo de QA (pedido …)», con el botón al panel.
      expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
      const t = await mensajeDe(TIENDA, `Tienes un mensaje nuevo de QA (pedido ${p.numero})`);
      expect(t.Text).toContain(
        "QA te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.",
      );
      expect(t.Text).toContain(`Abrir en el panel: ${SITIO}/panel/mensajes/${conv}`);
      for (const secreto of [SECRETO, foto.ruta, foto.id]) expect(`${t.Text}\n${t.HTML}`).not.toContain(secreto);
      expect(`${t.Text}\n${t.HTML}`).not.toMatch(/whatsapp|wa\.me|skp_/i);

      // La tienda contesta tres veces: un solo aviso y un solo correo a la clienta.
      for (let i = 0; i < 3; i++) await escribir(c, conv, "tienda");
      await adelantar(c, conv);
      expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
      const m = await mensajeDe(p.email, "Saskesita te contestó");
      expect((await correosPara(p.email)).filter((x) => x.Subject === "Saskesita te contestó")).toHaveLength(1);
      expect(m.Text).toContain(
        `Tienes una respuesta de Saskesita sobre tu pedido ${p.numero}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».`,
      );
      const href = m.Text.match(/Leer la respuesta: (\S+)/)?.[1] ?? "";
      expect(href).toMatch(new RegExp(`^${SITIO}/p/skp_[A-Za-z0-9_-]+#mensajes$`));
      expect(m.HTML).toContain(`href="${href}"`);
      expect(m.Text).not.toContain("Ver mi pedido");
      for (const secreto of [SECRETO, foto.ruta, foto.id]) expect(`${m.Text}\n${m.HTML}`).not.toContain(secreto);
      expect(`${m.Text}\n${m.HTML}`).not.toMatch(/whatsapp|wa\.me/i);

      // El enlace del botón es el que registró el trabajador para este aviso y este pedido.
      const token = href.slice(`${SITIO}/p/`.length, -"#mensajes".length);
      const aviso = (await avisos(c, conv)).find((a) => a.tipo === "te_contestamos")!;
      const { rows: accesos } = await c.query<{ n: number }>(
        `select count(*)::int as n from public.pedido_accesos
          where aviso_id = $1 and pedido_id = $2 and token_hash = public._hash($3) and origen = 'correo'`,
        [aviso.id, p.id, token],
      );
      expect(accesos[0].n).toBe(1);

      expect(await enviados(c, conv)).toEqual([
        { tipo: "tienda_mensaje_nuevo", enviado: true },
        { tipo: "te_contestamos", enviado: true },
      ]);
      expect(puente.capturarError).not.toHaveBeenCalled();
    });
  }, 60_000);

  it("cuenta, la tienda escribió primero (opción 1): «Saskesita te escribió», sin pedido, botón a /cuenta/mensajes y sin enlace privado", async () => {
    await enTransaccion(async (c) => {
      puente.estado.c = c;
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      const ana = await clienta(c, "Ana QA");
      const conv = await sembrarConversacion({ clienteId: ana.id }, c);
      await escribir(c, conv, "tienda"); // «Escribirle a la clienta» (diseño 5.5)
      await apartarAjenos(c, conv);
      await adelantar(c, conv);
      await borrarCorreosPara(ana.email);

      expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
      const m = await mensajeDe(ana.email, "Saskesita te escribió");
      expect(m.Text).toContain(
        "Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
      );
      expect(m.Text).toContain(`Leer el mensaje: ${SITIO}/cuenta/mensajes`);
      expect(m.HTML).toContain(`href="${SITIO}/cuenta/mensajes"`);
      expect(m.Text).not.toContain("sobre tu pedido");
      expect(`${m.Text}\n${m.HTML}`).not.toMatch(/\/p\/|skp_|whatsapp|wa\.me/i);
      expect(`${m.Text}\n${m.HTML}`).not.toContain(SECRETO);
      expect(puente.estado.llamadas).not.toContain("registrar_acceso_aviso");
      expect(await enviados(c, conv)).toEqual([{ tipo: "te_contestamos", enviado: true }]);
    });
  }, 60_000);

  it("si la tienda ya leyó, el trabajador lo descarta con 'premisa' y no sale ningún correo", async () => {
    await enTransaccion(async (c) => {
      puente.estado.c = c;
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      await fijarConfig(c, "avisos", "correos_tienda", [TIENDA]);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      await fijarMarcas(conv, { tienda_leyo_hasta: m1, tienda_sin_leer_desde: null }, c); // la abrió antes de 15 min
      await apartarAjenos(c, conv);
      await adelantar(c, conv);
      await borrarCorreosPara(TIENDA);

      expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 0 });
      expect((await avisos(c, conv))[0]).toMatchObject({ descartado: true, ultimo_error: "premisa" });
      expect(await enviados(c, conv)).toEqual([{ tipo: "tienda_mensaje_nuevo", enviado: false }]);
      expect(await correosPara(TIENDA)).toEqual([]);
    });
  }, 60_000);
});
```

- [ ] **Step 2: Verla fallar (rojo por mutación, P5-5)**

La prueba ya pasa con lo de T1 a T6. Para ver que de verdad sale por las plantillas del chat, se les quita a `PLANTILLAS` (el trabajador descarta un aviso sin plantilla con `sin_plantilla`, `procesar.ts:72-75`):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status
git diff --exit-code src/lib/avisos/plantillas/index.ts
node -e '
const fs = require("node:fs");
const ruta = "src/lib/avisos/plantillas/index.ts";
const t = fs.readFileSync(ruta, "utf8");
if (t.split("  ...mensajes,\n").length !== 2) { console.error("«  ...mensajes,» no está una sola vez: se detiene."); process.exit(1); }
fs.writeFileSync(ruta, t.replace("  ...mensajes,\n", ""));
'
npx vitest run --project integracion tests/integracion/chat-avisos.test.ts
```

`npx supabase status` debe mostrar la API en `http://127.0.0.1:54331`, la base en `54332` y Mailpit en `54334`; si no, se detiene (G8). El `git diff --exit-code` sale con 0.

Esperado: `FAIL`, con 2 rojas, las dos primeras del `describe` nuevo: `expected { enviados: 0, fallidos: 0 } to deeply equal { enviados: 1, fallidos: 0 }`. La tercera («si la tienda ya leyó…») y las 6 de P2·T2 pasan.

- [ ] **Step 3: Regresar el archivo (no hay código que escribir)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git restore src/lib/avisos/plantillas/index.ts
git diff --exit-code src/lib/avisos/plantillas/index.ts
```

Esperado: sale con 0. Si no, se detiene.

- [ ] **Step 4: Correr la integración y verla pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat-avisos.test.ts
npx tsc --noEmit
npx eslint tests/integracion/chat-avisos.test.ts
```

Esperado: 9 pruebas en verde (las 6 de P2·T2 y las 3 nuevas), `tsc` sin salida y `eslint` sin errores. Si la primera falla con `registrar_acceso_aviso SIN_ACCESO` en `ultimo_error`, el `p_token_hash` no llegó como 32 bytes: se revisa que el puente lo pase con `$2::bytea`.

- [ ] **Step 5: Las tres E2E que fallan**

Las tres se saltan si `RESEND_API_KEY` no viene vacía en la orden (P5-2), como `tests/correos-bandeja.encendido.spec.ts:21`: así nunca sale un correo real. Cada una pone «Correos de la tienda» en una dirección propia de la corrida (`${MARCA}-tienda-…`), para que el aviso a la tienda no llegue a las administradoras de la base compartida; `apagarTienda()` del `afterAll` regresa la configuración de antes.

**`saskesita/tests/chat-clienta.encendido.spec.ts`** (15.2-1, el correo):

1. En la lista `import { … } from "./helpers/chat-e2e";` que dejó P4·T10, busca:

```ts
import {
  adjuntar,
```

y reemplázala por:

```ts
import {
  adelantarAvisosChat,
  adjuntar,
```

2. Busca:

```ts
import { credencialesPresentes } from "./helpers/entorno";
```

y reemplázala por:

```ts
import { credencialesPresentes, MARCA } from "./helpers/entorno";
```

3. Busca:

```ts
import { abrirDuena, ir } from "./helpers/simulacion";
```

y reemplázala por:

```ts
import { abrirDuena, ir } from "./helpers/simulacion";
import { borrarCorreosPara, correosPara, esperarCorreo } from "./helpers/mailpit";
```

4. Inmediatamente antes del `});` que cierra `test.describe("E2E · «Mi cuenta → Mensajes» con la tienda encendida", () => {` (el último del archivo):

```ts

  // P5·T7 · 15.2-1, el correo: Ana no lee la respuesta; la prueba adelanta el aviso y le llega a Mailpit un solo
  // «Saskesita te contestó», sin el texto, aunque la tienda mande tres. Su botón abre «Mi cuenta → Mensajes».
  test("Ana no lee: le llega un solo «Saskesita te contestó», sin el texto, aunque la tienda mande tres (15.2-1)", async ({
    browser,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(150_000);
    const TIENDA = `${MARCA}-tienda-p5c@saskesita.test`;
    const PREGUNTA = "¿Tienen la figura en rosa? (e2e P5)";
    const RESPUESTAS = ["Sí la tenemos. (e2e P5)", "Te apartamos una. (e2e P5)", "Llega el lunes. (e2e P5)"];
    await consultaPg(
      `update public.configuracion
          set valor = valor || jsonb_build_object('correos_tienda', jsonb_build_array($1::text))
        where clave = 'avisos'`,
      [TIENDA],
    );
    const ana = await crearUsuario();
    await borrarCorreosPara(ana.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await entrarPorPantalla(page, ana.email, ana.password);
      await page.goto("/cuenta/mensajes");
      await escribirYEnviar(page, PREGUNTA);
      const conversacionId = await conversacionDe({ clienteId: ana.clienteId! });
      expect(conversacionId, "la conversación es de la cuenta").not.toBeNull();
      conversaciones.push(conversacionId!);
      // Ana deja la página: nadie lee lo que conteste la tienda.
      await page.goto("about:blank");

      await test.step("la tienda manda tres mensajes: un solo aviso a Ana, con sus 15 minutos", async () => {
        for (const texto of RESPUESTAS) await contestarDesdeLaBase({ conversacionId: conversacionId!, texto });
        const avisos = await consultaPg<{ espera: number }>(
          `select extract(epoch from enviar_desde - now())::int as espera from public.avisos
            where tipo = 'te_contestamos' and datos->>'conversacion_id' = $1`,
          [conversacionId],
        );
        expect(avisos).toHaveLength(1);
        expect(avisos[0].espera).toBeGreaterThan(800);
      });

      let href = "";
      await test.step("al adelantarlo, a Mailpit le llega uno solo, sin el texto; y uno a la tienda, también sin él", async () => {
        await adelantarAvisosChat(request, conversacionId!);
        const texto = await esperarCorreo(ana.email, "Saskesita te contestó");
        expect(texto).toContain(
          "Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
        );
        href = texto.match(/Leer la respuesta: (\S+)/)?.[1] ?? "";
        expect(href).toMatch(/^https?:\/\/[^/\s]+\/cuenta\/mensajes$/);
        for (const t of [PREGUNTA, ...RESPUESTAS]) expect(texto).not.toContain(t);
        expect(texto).not.toMatch(/whatsapp|\/p\/skp_/i);
        expect((await correosPara(ana.email)).filter((m) => m.Subject === "Saskesita te contestó")).toHaveLength(1);

        const tienda = (await correosPara(TIENDA)).filter((m) => m.Subject.startsWith("Tienes un mensaje nuevo de "));
        expect(tienda).toHaveLength(1);
        const textoTienda = await esperarCorreo(TIENDA, tienda[0].Subject);
        expect(textoTienda).toMatch(new RegExp(`Abrir en el panel: https?://[^/\\s]+/panel/mensajes/${conversacionId}`));
        expect(textoTienda).not.toContain(PREGUNTA);
      });

      await test.step("el botón del correo abre «Mi cuenta → Mensajes» con las tres respuestas", async () => {
        await page.goto(new URL(href).pathname);
        const registro = seccionMensajes(page).getByRole("log");
        for (const t of RESPUESTAS) await expect(registro.getByText(t)).toBeVisible();
      });
    } finally {
      await contexto.close();
    }
  });
```

**`saskesita/tests/chat-invitada.encendido.spec.ts`** (15.2-2, el botón del correo):

1. Busca:

```ts
import { contestarDesdeLaBase, conversacionDe, escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";
```

y reemplázala por:

```ts
import {
  adelantarAvisosChat,
  contestarDesdeLaBase,
  conversacionDe,
  escribirYEnviar,
  seccionMensajes,
} from "./helpers/chat-e2e";
```

2. Busca:

```ts
import { credencialesPresentes } from "./helpers/entorno";
```

y reemplázala por:

```ts
import { credencialesPresentes, MARCA } from "./helpers/entorno";
```

3. Busca:

```ts
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
```

y reemplázala por:

```ts
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { borrarCorreosPara, correosPara, esperarCorreo, textoDe } from "./helpers/mailpit";
```

4. Inmediatamente antes del `});` que cierra `test.describe("E2E · mensajes de la invitada en «Mi pedido» con la tienda encendida", () => {` (el último del archivo):

```ts

  // P5·T7 · 15.2-2, el correo: con «Saskesita te contestó», el botón la lleva por su enlace propio a «Mi pedido»,
  // en #mensajes (el navegador conserva el ancla al seguir el 303 de /p/<token>, diseño 9).
  test("con el correo «Saskesita te contestó», el botón la lleva a #mensajes de su pedido (15.2-2)", async ({
    browser,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(150_000);
    const TIENDA = `${MARCA}-tienda-p5i@saskesita.test`;
    const PREGUNTA = "¿Ya salió mi pedido? (e2e P5)";
    const RESPUESTA = "Sale hoy por Estafeta. (e2e P5)";
    await consultaPg(
      `update public.configuracion
          set valor = valor || jsonb_build_object('correos_tienda', jsonb_build_array($1::text))
        where clave = 'avisos'`,
      [TIENDA],
    );
    const p = await pedidoConToken();
    await borrarCorreosPara(p.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    const otro = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await escribirYEnviar(page, PREGUNTA);
      const conversacionId = await conversacionDe({ pedidoId: p.id });
      expect(conversacionId, "la conversación es del pedido").not.toBeNull();
      await page.goto("about:blank");
      await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: RESPUESTA });

      await adelantarAvisosChat(request, conversacionId!);
      const texto = await esperarCorreo(p.email, "Saskesita te contestó");
      expect(texto).toContain(
        `Tienes una respuesta de Saskesita sobre tu pedido ${p.numero}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».`,
      );
      expect(texto).not.toContain(RESPUESTA);
      expect(texto).not.toContain(PREGUNTA);
      expect(texto).not.toMatch(/whatsapp|Ver mi pedido/i);
      expect((await correosPara(p.email)).filter((m) => m.Subject === "Saskesita te contestó")).toHaveLength(1);
      const href = texto.match(/Leer la respuesta: (\S+)/)?.[1] ?? "";
      expect(href).toMatch(/^https?:\/\/[^/\s]+\/p\/skp_[A-Za-z0-9_-]+#mensajes$/);

      // A la tienda, su aviso con el número del pedido y el botón al panel, sin el texto.
      const tienda = (await correosPara(TIENDA)).filter((m) => m.Subject.endsWith(`(pedido ${p.numero})`));
      expect(tienda).toHaveLength(1);
      const textoTienda = await textoDe(tienda[0].ID);
      expect(textoTienda).toContain(`/panel/mensajes/${conversacionId}`);
      expect(textoTienda).not.toContain(PREGUNTA);

      // El botón, en otro navegador (como al abrir el correo en el celular).
      const u = new URL(href);
      const pagina = await otro.newPage();
      await pagina.goto(`${u.pathname}${u.hash}`);
      await expect(pagina).toHaveURL(new RegExp(`/pedido/${p.numero}#mensajes$`));
      const seccion = seccionMensajes(pagina);
      await expect(seccion).toBeInViewport();
      await expect(seccion.getByRole("log").getByText(RESPUESTA)).toBeVisible();
    } finally {
      await otro.close();
      await contexto.close();
    }
  });
```

**`saskesita/tests/chat-panel.encendido.spec.ts`** (15.2-3, abrir antes de 15 minutos):

1. Busca:

```ts
import { adjuntarEnPanel, contestarEnPanel, escribeLaClienta, filaBandeja, mensajesPanel } from "./helpers/chat-e2e";
```

y reemplázala por:

```ts
import {
  adelantarAvisosChat,
  adjuntarEnPanel,
  contestarEnPanel,
  escribeLaClienta,
  filaBandeja,
  mensajesPanel,
} from "./helpers/chat-e2e";
```

2. Busca:

```ts
import { credencialesPresentes } from "./helpers/entorno";
```

y reemplázala por:

```ts
import { credencialesPresentes, MARCA } from "./helpers/entorno";
```

3. Busca:

```ts
import { ir } from "./helpers/simulacion";
```

y reemplázala por:

```ts
import { ir } from "./helpers/simulacion";
import { borrarCorreosPara, correosPara, textoDe } from "./helpers/mailpit";
```

4. Inmediatamente antes del `});` que cierra `test.describe("E2E · el chat en el panel con la tienda encendida", () => {` (el último del archivo):

```ts

  // P5·T7 · 15.2-3: si la tienda abre la conversación antes de 15 minutos, el aviso se descarta al tomarlo
  // (la premisa, diseño 9) y no sale el correo; el de la conversación que nadie abrió sí sale.
  test("9. Abrir antes de 15 minutos evita el correo a la tienda; el de la que nadie abrió sí sale", async ({
    page,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(150_000);
    const TIENDA = `${MARCA}-tienda-p5p@saskesita.test`;
    await consultaPg(
      `update public.configuracion
          set valor = valor || jsonb_build_object('correos_tienda', jsonb_build_array($1::text))
        where clave = 'avisos'`,
      [TIENDA],
    );
    await borrarCorreosPara(TIENDA);
    const abierta = await pedidoConToken();
    const cerrada = await pedidoConToken();
    const convAbierta = await sembrarConversacion({ pedidoId: abierta.id });
    const convCerrada = await sembrarConversacion({ pedidoId: cerrada.id });
    conversaciones.push(convAbierta, convCerrada);
    await escribeLaClienta({ conversacionId: convAbierta, texto: "¿Me cambian la dirección? (e2e P5)" });
    await escribeLaClienta({ conversacionId: convCerrada, texto: "¿Puedo pagar mañana? (e2e P5)" });

    await test.step("la dueña abre una antes de los 15 minutos: queda leída", async () => {
      await ir(page, `/panel/mensajes/${convAbierta}`);
      await expect(mensajesPanel(page).getByText("¿Me cambian la dirección? (e2e P5)")).toBeVisible();
      await expect.poll(async () => (await marcas(convAbierta)).sin_leer, { timeout: 15_000 }).toBe(false);
    });

    await test.step("al adelantar su aviso, el trabajador lo descarta con 'premisa' y no sale nada", async () => {
      await adelantarAvisosChat(request, convAbierta);
      const filasAviso = await consultaPg<{ enviado: boolean; descartado: boolean; ultimo_error: string | null }>(
        `select enviado_en is not null as enviado, descartado_en is not null as descartado, ultimo_error
           from public.avisos where tipo = 'tienda_mensaje_nuevo' and datos->>'conversacion_id' = $1`,
        [convAbierta],
      );
      expect(filasAviso).toEqual([{ enviado: false, descartado: true, ultimo_error: "premisa" }]);
      expect(await correosPara(TIENDA)).toEqual([]);
    });

    await test.step("la que nadie abrió sí manda «Tienes un mensaje nuevo…», sin el texto", async () => {
      await adelantarAvisosChat(request, convCerrada);
      await expect.poll(async () => (await correosPara(TIENDA)).length, { timeout: 15_000 }).toBe(1);
      const [correo] = await correosPara(TIENDA);
      expect(correo.Subject).toMatch(new RegExp(`^Tienes un mensaje nuevo de .+ \\(pedido ${cerrada.numero}\\)$`));
      const texto = await textoDe(correo.ID);
      expect(texto).toMatch(new RegExp(`Abrir en el panel: https?://[^/\\s]+/panel/mensajes/${convCerrada}`));
      expect(texto).not.toContain("¿Puedo pagar mañana? (e2e P5)");
      expect(texto).not.toContain(abierta.numero);
    });
  });
```

- [ ] **Step 6: Correr las E2E y verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status
PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts tests/chat-panel.encendido.spec.ts
```

Esperado: `FAIL` en las tres pruebas nuevas, al llegar a `adelantarAvisosChat` («adelantarAvisosChat is not a function» o «does not provide an export named 'adelantarAvisosChat'», según cómo cargue Playwright el ayudante; si es lo segundo, la spec entera no carga y se cuentan como fallidas también las de P3 y P4 de ese archivo). Lo que ya estaba de P3 y P4 pasa en cuanto la spec carga. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 7: `adelantarAvisosChat`**

En `saskesita/tests/helpers/chat-e2e.ts`:

1. Busca:

```ts
import { expect, type Locator, type Page } from "@playwright/test";
```

y reemplázala por:

```ts
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
```

2. Al final del archivo, después de `escribeLaClienta` (P4·T10):

```ts

// P5·T7
/**
 * Pone `enviar_desde` en el pasado a los avisos pendientes de esa conversación, quita la pausa de la bandeja
 * (como abrirBandejaDe), llama POST /api/avisos/procesar con `Bearer ${process.env.CRON_SECRET}` hasta que no
 * quede ninguno pendiente de ella (cinco vueltas como máximo) y vuelve a pausar (como cerrarBandeja).
 */
export async function adelantarAvisosChat(request: APIRequestContext, conversacionId: string): Promise<void> {
  const PENDIENTE = "enviado_en is null and descartado_en is null";
  // Los de otras conversaciones que ya podían salir se apartan, como descartarAjenos de
  // correos-bandeja.encendido.spec.ts: la ruta toma 20 por vuelta y por id, y sin esto los de esta
  // conversación podrían no entrar.
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_chat'
      where ${PENDIENTE} and enviar_desde <= now() and coalesce(datos->>'conversacion_id', '') <> $1`,
    [conversacionId],
  );
  await consultaPg(
    `update public.avisos set enviar_desde = now() - interval '1 minute'
      where ${PENDIENTE} and datos->>'conversacion_id' = $1`,
    [conversacionId],
  );
  await consultaPg(`update public.configuracion set valor = valor || '{"pausado": false}'::jsonb where clave = 'avisos'`);
  try {
    for (let vuelta = 1; vuelta <= 5; vuelta++) {
      const r = await request.post("/api/avisos/procesar", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      expect(r.status(), await r.text()).toBe(200);
      const [{ quedan }] = await consultaPg<{ quedan: number }>(
        `select count(*)::int as quedan from public.avisos where ${PENDIENTE} and datos->>'conversacion_id' = $1`,
        [conversacionId],
      );
      if (quedan === 0) return;
    }
    throw new Error(`adelantarAvisosChat: después de 5 vueltas siguen avisos pendientes de ${conversacionId}`);
  } finally {
    await consultaPg(`update public.configuracion set valor = valor || '{"pausado": true}'::jsonb where clave = 'avisos'`);
  }
}
```

- [ ] **Step 8: Correr las E2E y verlas pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts tests/chat-panel.encendido.spec.ts
npx tsc --noEmit
npx eslint tests/helpers/chat-e2e.ts tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts tests/chat-panel.encendido.spec.ts tests/integracion/chat-avisos.test.ts
```

Esperado: las tres specs en verde: `chat-clienta` 3 pruebas (P3·T7, P4·T10 y la nueva), `chat-invitada` 3 (las dos de P3·T6 y la nueva) y `chat-panel` 9 (las 8 de P4·T10 y la nueva). `tsc` sin salida y `eslint` sin errores. Si la nueva de `chat-invitada` falla en `toHaveURL(…#mensajes$)` porque el navegador perdió el ancla en el 303, se detiene y se reporta: el diseño (9) cuenta con que se conserva. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 9: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git status --short src
git add tests/integracion/chat-avisos.test.ts tests/helpers/chat-e2e.ts tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts tests/chat-panel.encendido.spec.ts
git commit -F - <<'EOF'
test(chat): los avisos del chat de punta a punta, con el trabajador real y Mailpit (P5·T7)

La integración corre procesarAvisos por un puente a la transacción de la
prueba: un correo por ronda, sin el texto ni las fotos, la invitada con su
enlace a #mensajes, la cuenta a Mi cuenta → Mensajes y la premisa que
descarta lo ya leído. Las E2E adelantan el aviso con adelantarAvisosChat:
un solo correo aunque la tienda mande tres, el botón abre #mensajes y abrir
antes de 15 minutos evita el correo a la tienda.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

`git status --short src` no debe imprimir nada antes del commit (esta tarea no cambia código).

---

### Task 8: Cierre de la Parte 5 (G15)

**Files:**
- Ninguno nuevo. Solo cambia algo si la regresión encuentra un fallo; el arreglo va en el archivo de la tarea que lo causó, con su prueba, y se hace commit al final de esta tarea.

**Interfaces:**
- Consumes: todo lo de T1 a T7.
- Produces: la Parte 5 en verde sobre una base recién hecha, lista para P6 (que cierra sobre esta) y para P7·T3 (`chat-whatsapp.encendido.spec.ts` cuenta con «Escribir un mensaje» en el correo del tercer rechazo, T3).

- [ ] **Step 1: La base desde cero y la sesión de las pruebas**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status
```

Esperado: API en 54331, base en 54332 y Mailpit en 54334 (G8). Si sale otra pila, se detiene aquí.

Cada bloque de esta tarea empieza en `saskesita/` y con el `PATH` de G9 (en este entorno el directorio no se conserva entre órdenes):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase db reset && node scripts/sembrar-qa.mjs && npx playwright test -c playwright.fase7a.config.ts --project setup
```

Esperado: la 0053 se aplica sin error, la siembra termina y `setup` queda en verde.

- [ ] **Step 2: Tipos, estilo y la regresión de Vitest**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx tsc --noEmit && npm run lint
```

Esperado: sin errores.

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npm run test:ci
```

Esperado: PASS. Entre ellas, las de esta parte: `plantillas-avisos`, `plantillas-pago`, `correo-plantillas-enlace` y `whatsapp-correos` (unit); `avisos-procesar` y `cron-jobs` (contract). Si falla una prueba que no es de esta parte porque fija un texto de las filas 2, 3, 5, 7 o 9, o el «Ver mi pedido» de las cinco ramas de 13.3, se corrige esa prueba al texto nuevo (contrato, sección 3, «Si algo se rompe», regla 1) y se anota en el commit.

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npm run test:db
```

Esperado: PASS. De esta parte: `chat-avisos` (las 6 de P2·T2 y las 3 de T7), `preventa-plazo-nuevo` y `preventa-revertir-pena` (las dos con el texto nuevo, T3). Las demás de `integracion` y `rls` siguen como estaban: esta parte no cambia la base.

- [ ] **Step 3: Las E2E de la parte y la regresión de los correos**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build
```

Esperado: el build termina sin errores (G11: después se corre con `PW_YA_CONSTRUIDO=1`).

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts tests/chat-panel.encendido.spec.ts
```

Esperado: PASS: `chat-clienta` 3, `chat-invitada` 3 y `chat-panel` 9, sin ninguna saltada (con `RESEND_API_KEY=` vacía no se salta la de T7).

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts
```

Esperado: PASS (P3·T9; importa `chat-e2e.ts`, que T7 hizo crecer). Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/correos-bandeja.encendido.spec.ts tests/postventa-correos.encendido.spec.ts
```

Esperado: PASS. Son los recorridos que ya mandaban correos por la bandeja; siguen en verde con el trabajador sin cambios (P5-1) y los textos nuevos. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select public.version_esquema()"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select valor->>'activo' from public.configuracion where clave = 'pedido_confiable'"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select valor from public.configuracion where clave = 'avisos'"
```

Esperado: `36` (G6); `false` (la tienda quedó apagada); y `{"pausado": false, "correos_tienda": []}`, el valor de la siembra (`0036_pedido_confiable.sql:634`). Durante cada spec, `encenderTienda()` pone la bandeja en pausa con `correos_tienda` vacío y `adelantarAvisosChat` la vuelve a pausar al salir (P5-6); `apagarTienda()` del `afterAll` regresa el valor de antes (`tests/helpers/encendido.ts:102-112`), así que ni la pausa ni las direcciones `${MARCA}-tienda-p5…` de las pruebas se quedan. Si sale otro valor, una spec se cortó antes de su `afterAll`: se corre otra vez completa.

- [ ] **Step 4: Nada a medias**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git status --short
git grep -nE "TBD|TODO|FIXME" -- src/lib/avisos/plantillas/componer.ts src/lib/avisos/plantillas/mensajes.ts src/lib/avisos/plantillas/pago.ts src/lib/avisos/plantillas/dinero.ts src/lib/correo/plantillas.ts src/app/api/cron/liberar-reservas/route.ts tests/unit/whatsapp-correos.test.ts tests/helpers/chat-e2e.ts
```

Esperado: `git status --short` limpio (salvo `playwright.fase7a.config.ts`, que no se versiona) y el `git grep` sin salida. Si la regresión obligó a un arreglo, sus archivos salen en `git status`.

- [ ] **Step 5: Commit (solo si algo cambió)**

Si el paso 4 mostró archivos de `src/` o `tests/`, se agregan con su ruta exacta, uno por uno, tal como los imprime `git status --short -- src tests` (nunca `git add -A` ni `git add .`):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git status --short -- src tests
git add -- $(git status --short -- src tests | awk '{print $2}')
git commit -F - <<'EOF'
test(chat): cierre de la parte 5 en verde

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

Si no cambió nada, no hay commit (G15).

---

## Textos nuevos para el abogado

Todo lo que esta parte pone frente a la clienta, para la lista de P2·T7 y P6·T5 (G29). Los cinco correos del chat y los textos de las filas son del diseño (9 y 13.3) o del contrato (5.11 y D36); ninguno lo inventa este plan.

**Los correos del chat** (T2; tabla «Los textos de los correos»):
- `te_contestamos` de invitada. Asunto: «Saskesita te contestó». Párrafo: «Tienes una respuesta de Saskesita sobre tu pedido {número}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».». Botón: «Leer la respuesta».
- `te_contestamos` de cuenta (D36). Asunto: «Saskesita te contestó». Párrafo: «Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.». Botón: «Leer la respuesta».
- `te_contestamos` cuando la tienda escribió primero (opción 1, aprobada el 2026-12-28), de invitada. Asunto: «Saskesita te escribió». Párrafo: «Tienes un mensaje de Saskesita sobre tu pedido {número}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».». Botón: «Leer el mensaje».
- Lo mismo, de cuenta. Asunto: «Saskesita te escribió». Párrafo: «Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.». Botón: «Leer el mensaje».
- `tienda_mensaje_nuevo` (lo lee la tienda, no la clienta; va para que el abogado vea que tampoco lleva el texto ni las fotos). Asunto: «Tienes un mensaje nuevo de {nombre}» (sin nombre, «… de una clienta»; con pedido, «… (pedido {número})»). Párrafo: «{nombre o «Una clienta»} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.». Botón: «Abrir en el panel».
- En los cuatro de la clienta, el pie no lleva la línea de WhatsApp (`tienda.whatsapp` nulo, diseño 9).

**Las filas de 13.3 que cambia esta parte** (T3):
- Fila 2 (`pago.ts`, `comprobante_rechazado` de la preventa cancelada): «Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.»
- Fila 3 (`pago.ts`, `comprobante_rechazado` con el pedido ya cancelado y sin ventana: pasaron los 7 días): «Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.»
- Fila 5 (`pago.ts`, `plazo_extendido` con plazo nuevo de la preventa, cuando ya no puede subir): «Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del {fecha y hora}.» Sin fecha: «… antes de la fecha que ves en «Mi pedido».» (hoy dice «antes del la fecha…»).
- Fila 7 (`pago.ts`, `cancelado_plazo` de transferencia con `tardio` y sin intentos): «¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del {fecha y hora}: {lo que sigue}»
- Fila 9 (`dinero.ts`): «Si ya nos mandaste tus piezas, te escribimos para regresártelas sin costo para ti.»
- El tercer rechazo sin fecha (`pago.ts`, `tercerRechazo`, en `recordatorio_pago` con `sin_subida` y en `comprobante_rechazado` sin poder subir; el texto con fecha es de P3·T8): «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes de la fecha que ves en «Mi pedido»; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.» (hoy dice «antes del la fecha…»).
- `comprobante_rechazado` sin fecha, cuando todavía puede subir (`pago.ts`, «Sube otro» y `subeElResto`; con fecha no cambian): «No pudimos aceptar tu comprobante: {motivo} Sube otro antes de la fecha que ves en «Mi pedido». {intentos}» y, con dinero de menos, «Recibimos {monto}; faltan {faltante}. Sube el comprobante del resto antes de la fecha que ves en «Mi pedido». {intentos}» (hoy dicen «antes del la fecha…»).
- El botón nuevo de las cinco ramas de 13.3: «Escribir un mensaje». Abre la conversación del pedido (la invitada, en «Mi pedido» por su enlace privado; la de cuenta, en «Mi cuenta → Mensajes»).

**Lo que se quita** (T4, fila 19): `correoConfirmacionPedido` y su «Escríbenos por WhatsApp…». No se mandaba a nadie (no tiene quien lo llame); se borra para que la lista del abogado no lo cuente.

**Lo que se queda con WhatsApp** (T5, filas 10 a 18): no es texto nuevo. Son los textos de hoy que el diseño deja como están (13.3); `whatsapp-correos.test.ts` los fija para que nadie agregue otro sin pasar por el abogado.

## Autorrevisión

**1. Lo que pide el diseño → dónde.**

| Lo que pide el diseño (o el contrato) | Dónde |
|---|---|
| 9 · `Contenido.botonChat`, `Render.con_cuenta` y la constante `chat` de `componer`, literal | T1 |
| 9 · los correos al chat sin el texto ni las fotos, con `tienda.whatsapp` nulo y `renglones` vacíos | T1 (pie sin WhatsApp), T2 (plantillas), T7 (el correo real en Mailpit no trae el texto) |
| 9 · plantillas de `tienda_mensaje_nuevo` y `te_contestamos`, con la opción 1 (`tienda_primero`) y D36; `TIPOS_AVISO` con 57 | T2 |
| 9 · un correo por ronda, 15 minutos de espera | T7 (integración: tres mensajes, un aviso; E2E 15.2-1: `enviar_desde` a más de 800 s y un solo correo) |
| 9 · si se lee antes, se descarta con `'premisa'` | T7 (integración y E2E 15.2-3) |
| 9 · destinatarios de la tienda: «Correos de la tienda» | T7 (integración y las tres E2E, con una dirección por corrida) |
| 9 · el botón con enlace nuevo por aviso y `#mensajes`; la cuenta va a «Mi cuenta → Mensajes» sin enlace | T1 (la rama de `destino`), T2 (`botonChat` en `te_contestamos`), T7 (`pedido_accesos` y el 303 que conserva el ancla) |
| 12 · paso 2: `borrarFotosMensajes()` en el cron, antes de `liberar_reservas_vencidas`, en tandas de 100, con sus claves de Sentry (D26) | T6 |
| 12 · paso 2: no depende de `LIMPIEZA_HUERFANOS`; tope de 1000 con alerta; sus errores no tumban el cron | T6 (pruebas 1, 3, 4, 5, 6 y 7) |
| 13.3 · filas 2, 3, 5, 7 y 9 | T3 |
| 13.3 · «Escribir un mensaje» en las cinco ramas y en ninguna otra; el comentario de `pago.ts:289` | T3 |
| 13.3 · la forma sin fecha del tercer rechazo, de la fila 5 y de «Sube otro» y «Sube el comprobante del resto» de `comprobante_rechazado`: «antes de la fecha que ves en «Mi pedido»», no «antes del la fecha…» (decidido el 2026-12-29) | T3 (`antesDel`; `cuando` desaparece; las cuatro pruebas del `describe` «sin la fecha…» de `plantillas-pago.test.ts`) |
| 13.3 · filas 10 a 18 se quedan | T5 (lista blanca; cada frase sigue y ninguna otra aparece) |
| 13.3 · fila 8 (`REGRESO_SIN_COSTO`, la cambia P3·T8) | T5 (la prueba fija el texto nuevo) |
| 13.3 · fila 19, borrar `correoConfirmacionPedido` | T4 |
| 15.1 · `plantillas-avisos`, `plantillas-pago`, `avisos-procesar` | T1, T2 y T3 |
| 15.1 · `correo-plantillas-enlace` | T4 |
| 15.1 · `whatsapp-correos` (nueva) | T5 |
| 15.1 · `cron-jobs` | T6 |
| 15.1 · `chat-avisos`: el envío con el trabajador real, sin el texto | T7 (integración) |
| 15.2-1 · el correo en Mailpit, uno solo aunque la tienda mande tres | T7 (`chat-clienta`) |
| 15.2-2 · el botón del correo abre `#mensajes` | T7 (`chat-invitada`) |
| 15.2-3 · abrir antes de 15 minutos evita el correo a la tienda | T7 (`chat-panel`, prueba 9) |
| Contrato 5.11 (componer, `mensajes.ts`, `borrarFotosMensajes`), literal | T1, T2 y T6 |
| Contrato 1.1 fila 25 · `componer.ts:100` y `:386` se quedan; los dos correos del chat llevan `tienda.whatsapp` nulo | T1 (el pie sin WhatsApp) y T2 |
| Contrato 5.12 (`adelantarAvisosChat`: firma y JSDoc literales) | T7 |
| G15 (cierre) | T8 |
| G29 (textos para el abogado) | la sección anterior |

**2. Placeholders.** `grep -nE "TBD|TODO|FIXME|similar a|etc\.|más adelante"` sobre el plan solo encuentra las órdenes de `git grep` que los buscan en el código (T8, paso 4). Cada paso trae su código completo, su orden y lo que se espera.

**3. Nombres y tipos que se repiten.** `Render.con_cuenta?: boolean` y `Contenido.botonChat?: string` (T1) son los que usan T2 y T3. `ESCRIBIR` (T3) es `const` sin `export`, y ninguna prueba lo importa: las pruebas usan el texto «Escribir un mensaje». `borrarFotosMensajes(supabase: Admin): Promise<number | null>` (T6) da `fotos_mensajes` en la respuesta, y las pruebas de T6 esperan `number` o `null`. `adelantarAvisosChat(request: APIRequestContext, conversacionId: string): Promise<void>` (T7) es la de 5.12, y las tres E2E la llaman así. `procesarAvisos`, `correosPara`, `textoDe`, `esperarCorreo` y `borrarCorreosPara` se usan con sus firmas de hoy (`src/lib/avisos/procesar.ts:136`, `tests/helpers/mailpit.ts:24`, `:31`, `:40` y `:58`).

**4. Anclas.** Las de `src/` y de las pruebas que ya existen se comprobaron en esta rama (`feat/chat` sobre `main` 693728a, cabeza `e3e6852` o un commit de documentos encima; con `grep`; cada una está una sola vez en su archivo); las de `chat-avisos.test.ts`, `chat-e2e.ts` y las tres specs son las que dejan escritas P2·T2, P3·T6, P3·T7 y P4·T10 en sus planes (P5-4).

## Notas para quien ejecuta

- **Orden.** Las tareas van en orden, T1 a T8. T3 depende de T2 (las pruebas de `avisos-procesar` de T3 usan el `describe` de T2) y de P3·T8 (filas 1, 4 y 6 ya cambiadas). T7 depende de todo lo anterior y de que P2·T2 haya dejado `chat-avisos.test.ts` y la 0053 con `_render_aviso` y `_premisa_aviso`.
- **El trabajador no cambia** (P5-1). Si una prueba pide tocar `procesar.ts`, `route.ts` de `/api/avisos/procesar` o `resend.ts`, se detiene y se reporta.
- **Nunca sale un correo real** (P5-2). La integración pone `RESEND_API_KEY` vacía con `vi.stubEnv`. Las E2E nuevas se saltan si la orden no trae `RESEND_API_KEY=` vacía: una corrida «verde» con esas pruebas saltadas no cuenta; el paso 3 de T8 pide que no haya saltadas.
- **Rojo por mutación** (P5-5). T5 y la integración de T7 no tienen código nuevo que hacer pasar: el rojo se ve cambiando a propósito un archivo ya comprometido. Después de `git restore`, `git diff --exit-code <archivo>` debe salir con 0 antes de seguir; nunca se hace commit con la mutación.
- **El puente de T7.** La prueba de integración no levanta Next: simula `server-only`, `@/lib/observabilidad` y `@/lib/supabase/admin`, y el cliente admin falso manda `tomar_avisos`, `registrar_acceso_aviso` y `marcar_aviso` a la conexión de la transacción de la prueba. Si `procesar.ts` empieza a llamar otra RPC, el puente le contesta el error `PUENTE` «el puente no conoce …» y la prueba falla: se agrega al mapa `FUNCIONES` con su SQL, no se cambia el trabajador.
- **Los avisos ajenos.** En la integración, los pendientes de otras pruebas se apartan con `ultimo_error = 'p5_t7_ajeno'` dentro de la transacción (se deshace). En las E2E, `adelantarAvisosChat` los descarta con `'e2e_chat'` y eso sí queda en la base local: es lo mismo que hace `descartarAjenos` en `correos-bandeja.encendido.spec.ts`.
- **«Correos de la tienda» en las E2E.** Cada prueba nueva pone una dirección suya (`${MARCA}-tienda-p5…@saskesita.test`) para no mandar avisos a las administradoras de la base compartida; `apagarTienda()` del `afterAll` regresa la configuración de antes. Si una spec se corta antes del `afterAll`, se corre otra vez completa: la siguiente encendida la vuelve a fijar.
- **El ancla `#mensajes`.** La prueba de `chat-invitada` cuenta con que el navegador conserva el ancla al seguir el 303 de `/p/<token>` (diseño 9). Si falla justo en `toHaveURL(…#mensajes$)`, no se cambia la prueba: se detiene y se reporta.
- **Lo que no se toca.** `playwright.fase7a.config.ts` (no versionado), `.superpowers/` (G13), la 0053 y `src/types/supabase.ts` (P1 y P2), y nada remoto (G8).
