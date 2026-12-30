# Parte 6 · El mensaje como constancia Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la dueña registre como constancia el mensaje que la clienta escribió en la tienda web (cancelar el pedido, cancelar por la clienta, cancelar solo la preventa, mandar lo de existencia de un mixto, registrar una devolución y «Me escribió a tiempo»), sin teclear la fecha: la base toma la hora del mensaje. Se entrega la migración `0054_constancia_chat.sql` (ninguna firma cambia), su reversa, la prueba de su guarda, su runbook §0054 con la huella de 8 renglones, `sin0054`, el selector «¿Cuál mensaje?» del panel, lo que se muestra después y la E2E.

**Architecture:**
- El medio viaja en el argumento de hoy: `p_origen = 'chat:<id>'` y, en `cancelar_pedido_panel`, `p_constancia.medio = 'chat:<id>'` (diseño 17.2). `create or replace` con la misma firma: mismo OID y mismos permisos.
- Una sola regla en SQL decide qué mensaje sirve: `_mensajes_constancia(uuid)`. `_constancia_chat(uuid,text)` regresa el id y la hora del mensaje, o nulos. `mensajes_para_constancia_panel(uuid,integer)` le da la lista al panel.
- Las cinco funciones de dinero se copian completas desde su cuerpo de hoy, con los cambios marcados `-- 0054:`. La fecha de la constancia es `mensajes.creado_en`, del reloj de la base.
- En el panel, `elegir-mensaje.tsx` pinta los mensajes y llena la nota con `notaDeMensaje`. Los formularios ofrecen «Por mensaje en la tienda web» primero cuando el pedido tiene mensajes. Sin la 0054, la lectura da `[]` y todo queda como hoy (diseño 16.3).

**Tech Stack:** Postgres de Supabase local (plpgsql, `security definer`, `search_path = ''`), Next.js 16 con App Router y Server Actions (antes de tocar código de Next se lee la guía que toca en `saskesita/node_modules/next/dist/docs/`, `saskesita/AGENTS.md`), TypeScript, Vitest (proyectos `unit`, `contract`, `integracion` y `rls`), Playwright con `@axe-core/playwright`.

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`. Secciones: 16.7, 16.10 (lo de la 0054), 16.11 (§0054), 17 menos 17.7 (17.1 a 17.6, 17.8 y 17.9) y 18 (los textos de las constancias, en §0054). Por la tabla 1.1 del contrato también: 7.4 (`notaDeMensaje`), 7.5 (`elegir-mensaje.tsx`), 7.6 (los dos códigos de la 0054), 13.1 renglones 9, 10 y 26 (formularios y lo que se muestra), 15.2-6 (la E2E de la constancia, con axe; contrato 1.1) y 16.3 (código nuevo con la base vieja).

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

- **P6-1 · Ninguna firma cambia (diseño 17.2).** Las cinco funciones de dinero se redefinen con `create or replace` y la misma lista de argumentos: mismos nombres, tipos y `DEFAULT`. Nunca `drop function`. Sus entradas de `src/types/supabase.ts` no cambian.
- **P6-2 · Los cuerpos de hoy, comprobados.** Antes de copiar una de las cinco se confirma su md5 crudo contra la tabla de 5.6. Si no cuadra, la tarea se detiene (contrato, sección 3):
  ```bash
  export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
  psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -A -t -F '|' -c "select p.proname, md5(p.prosrc) from pg_proc p where p.oid in (to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)'), to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)'), to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])'), to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)'), to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')) order by 1"
  ```
  Esperado, antes de aplicar la 0054: `cancelar_pedido_panel|baf429901d27ce3b5f27eac218d706f9`, `cancelar_por_clienta_panel|cbefb689d9f067ba25fc30765ca144c5`, `cancelar_solo_preventa_panel|2948e30383f62915bf4b82fbd408b658`, `enviar_existencia_mixto|cb0a42208a0d8b71820e4a419511c673` y `registrar_devolucion_panel|12e485939137b8c44c2493e70060897b`. En esta rama esos cuerpos están en `saskesita/supabase/migrations/0049_preventas_avisame.sql:3014-3354` (`cancelar_pedido_panel`), `:3918-4069` (`cancelar_solo_preventa_panel`), `:4074-4128` (`cancelar_por_clienta_panel`), `:4136-4169` (`enviar_existencia_mixto`) y `saskesita/supabase/migrations/0048_postventa_dinero.sql:1578-1681` (`registrar_devolucion_panel`), con sus permisos.
- **P6-3 · `grep` en la terminal de los agentes.** Ahí `grep` es una función de la terminal (ugrep, en paralelo): con muchos archivos la salida no sale en orden y el `| tail -1` de G1 puede dar un archivo viejo. Se usa `/usr/bin/grep -n "create or replace function public.<nombre>(" supabase/migrations/00*.sql | tail -1`.
- **P6-4 · La cadena se revierte de la más nueva hacia atrás.** Primero el código, después `reversa-0054.sql` y después `reversa-0053.sql`. En las pruebas, `sin0054` corre antes que `sin0053`.
- **P6-5 · Nunca una CLABE por mensaje (diseño 17.3, G28).** Con un mensaje, «Reembolso» por transferencia da `REEMBOLSO_POR_MENSAJE` en la base y el formulario lo avisa antes de mandar. El saldo a favor y el reembolso por Mercado Pago sí pasan. `registrar_eleccion_compensacion` no se toca.
- **P6-6 · Lo que no se toca (diseño 17.1).** `_cancelacion_clienta`, `registrar_eleccion_compensacion`, `registrar_clienta_escribio` (solo cambia su formulario), `registrar_bonificacion_pedido`, `registrar_compensacion_manual`, `solicitar_devolucion` y el CHECK de `compensaciones.elegido_por`.
- **P6-7 · Código nuevo con la base vieja (diseño 16.3).** Sin la 0054, `mensajesParaConstancia` regresa `[]` y avisa a Sentry. Con `[]` ningún formulario ofrece el mensaje, así que nada manda `chat:<id>`.
- **P6-8 · Sin teclear la fecha.** Con mensaje, el navegador manda `avisadoEn: null`, `telefonoCoincide: false` y, en `cancelarPedidoAction`, `fecha: ""`. La hora la pone la base con `mensajes.creado_en`.
- **P6-9 · Los textos del panel dicen «tienda web»,** nunca «app» (G18). El componente nuevo es de cliente y no importa nada de servidor: el tipo `MensajeConstancia` sale de `@/lib/chat/tipos` y `notaDeMensaje` de `@/lib/chat/reglas`.

## Mapa de archivos

Rutas desde la raíz del worktree. Nada de esta parte vive fuera de git: los scripts de producción de la 0054 son de P7·T6 (G13).

| Archivo | Tarea | Qué |
|---|---|---|
| `saskesita/supabase/migrations/0054_constancia_chat.sql` | 1, 2 | Crear: cabecera, guarda, §1 (`devoluciones.mensaje_id` y sus CHECK), §2 (`_mensajes_constancia`, `_constancia_chat`), §3 (`mensajes_para_constancia_panel`) y cierre (T1); §4, las cinco funciones (T2). |
| `saskesita/tests/integracion/constancia-chat.test.ts` | 1, 2 | Crear: la regla del mensaje, `_constancia_chat` y la lectura del panel (T1); las cinco funciones con y sin mensaje (T2). |
| `saskesita/tests/rls/constancia-chat.test.ts` | 1 | Crear: quién ejecuta `mensajes_para_constancia_panel` y las dos internas. |
| `saskesita/src/types/supabase.ts` | 1 | Modificar: `devoluciones.mensaje_id` y las tres funciones nuevas. |
| `saskesita/src/lib/errores/codigos.ts` | 2 | Modificar: `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE`. |
| `saskesita/tests/unit/errores-codigos.test.ts` | 2 | Modificar: los dos códigos en `DEL_CONTRATO`. |
| `saskesita/supabase/reversa/reversa-0054.sql` | 3 | Crear. |
| `saskesita/tests/integracion/reversa-0054.test.ts` | 3 | Crear. |
| `saskesita/tests/helpers/reversas.ts` | 3 | Modificar: `sin0054`; el cuerpo de `antesDe0053` pasa a `await sin0054(c);`. |
| `saskesita/tests/integracion/reversa-0053.test.ts` | 3 | Modificar (lo crea P2·T5): `sin0054` antes de `reversa-0053.sql` y las dos pruebas de «con la 0054 puesta» con la 0054 de verdad (contrato, sección 3, regla 1; contrato §2, P6·T3, y §6). |
| `saskesita/tests/integracion/runbook-0053.test.ts` | 3 | Modificar (lo crea P2·T7): su `reversa` pasa por `sin0054` (misma razón). |
| `saskesita/tests/integracion/guarda-0054.test.ts` | 4 | Crear. |
| `docs/runbooks/antes-de-encender.md` | 5 | Modificar: §0054, entre §0053 y «Etapa B». |
| `saskesita/tests/integracion/runbook-0054.test.ts` | 5 | Crear. |
| `saskesita/src/lib/chat/reglas.ts` | 6 | Modificar: `notaDeMensaje` al final. |
| `saskesita/tests/unit/chat-reglas.test.ts` | 6 | Modificar: un `describe` al final. |
| `saskesita/src/lib/chat/tipos.ts` | 6 | Modificar: `MensajeConstancia` al final. |
| `saskesita/src/lib/chat/leer.ts` | 6 | Modificar: `mensajesParaConstancia` al final. |
| `saskesita/src/lib/datos/acciones-chat-panel.ts` | 6 | Modificar: `mensajesParaConstanciaAction` al final. |
| `saskesita/tests/contract/acciones-chat-panel.test.ts` | 6 | Modificar (lo crea P4·T2): tres líneas de `import` y un `describe` al final para `mensajesParaConstancia` y `mensajesParaConstanciaAction` (contrato, sección 6). |
| `saskesita/src/app/panel/_componentes/elegir-mensaje.tsx` | 6 | Crear: «¿Cuál mensaje?» y lo que comparten los formularios. |
| `saskesita/tests/unit/elegir-mensaje.test.ts` | 6 | Crear. |
| `saskesita/src/lib/datos/acciones-cancelacion.ts` | 7 | Modificar: `MedioConstancia` con `chat:${number}`. |
| `saskesita/src/lib/datos/acciones-preventa.ts` | 7 | Modificar: el comentario de `origen` en `registrarPedidoExistenciaAction`. |
| `saskesita/src/lib/datos/acciones-devoluciones.ts` | 7 | Modificar: `PedidoParaDevolucion.mensajes`, `registrarDevolucionAction` y `SOLICITUD_YA_ABIERTA`. |
| `saskesita/src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx` | 7 | Modificar: «Por mensaje en la tienda web» en sus tres formularios. |
| `saskesita/src/app/panel/pedidos/[id]/_componentes/preventa-pedido.tsx` | 7 | Modificar: «¿Por dónde lo pidió?». |
| `saskesita/src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx` | 7 | Modificar: «Llegó por». |
| `saskesita/src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx` | 7 | Modificar: «Elegir su mensaje» en «Me escribió a tiempo». |
| `saskesita/src/app/panel/pedidos/[id]/page.tsx` | 7 | Modificar: `paraConstancia` en el `Promise.all` y a los dos componentes. |
| `saskesita/tests/contract/acciones-detalle.test.ts` | 7 | Modificar: un `describe` al final. |
| `saskesita/tests/contract/acciones-devoluciones.test.ts` | 7 | Modificar: el mock de `@/lib/chat/leer`, lo que regresa la búsqueda, el texto de `SOLICITUD_YA_ABIERTA` y un `describe` al final. |
| `saskesita/tests/unit/panel-vistas.test.ts` | 7, 8 | Modificar: el mock de `@/lib/datos/acciones-chat-panel` (T7) y un `describe` por tarea al final (contrato §2, P6·T7 y P6·T8, y §6). |
| `saskesita/src/lib/datos/pedido-detalle-admin.ts` | 8 | Modificar: `MEDIO_CONSTANCIA` y `CANCELAR_POR_CLIENTA`. |
| `saskesita/src/lib/datos/reembolsos-admin.ts` | 8 | Modificar: `chat` y `mensaje_id` en devoluciones; `medio_constancia` en compensaciones. |
| `saskesita/src/app/panel/reembolsos/_componentes/tarjeta-devolucion.tsx` | 8 | Modificar: `ORIGEN` con `chat`. |
| `saskesita/src/app/panel/reembolsos/_componentes/tarjeta-compensacion.tsx` | 8 | Modificar: «(lo registró la tienda por …)». |
| `saskesita/tests/unit/pedido-detalle.test.ts` | 8 | Modificar: un `describe` al final. |
| `saskesita/tests/constancia-chat.encendido.spec.ts` | 9 | Crear. |

## Interfaces que comparte todo el plan

Copia exacta de lo que esta parte usa o produce de la sección 5 del contrato. Después, lo que la parte define para sí misma.

**Del contrato, 5.6 (completa):**

### 5.6 La 0054 (P6)

**Archivo:** `saskesita/supabase/migrations/0054_constancia_chat.sql`. Cabecera como la de 5.1 («Saskesita · 0054 · El mensaje como constancia»), el mismo `begin` y los mismos `set local`, y al final `notify pgrst, 'reload schema';` y `commit;`. Marcas de sección, literal:
- `-- ── §1 · devoluciones.mensaje_id y sus CHECK`
- `-- ── §2 · Internas de la constancia`
- `-- ── §3 · mensajes_para_constancia_panel`
- `-- ── §4 · Las cinco funciones`
- `-- ── Cierre`

**Guarda**, literal (P6·T1):
```sql
do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0053.
  if to_regclass('public.conversaciones') is null
     or to_regclass('public.mensajes') is null
     or to_regclass('public.mensajes_fotos') is null
     or to_regprocedure('public.mensajes_de_pedido_panel(uuid,integer)') is null then
    raise exception 'Falta la 0053 (chat): aplícala antes';
  end if;
  -- Lo que usan los cuerpos sin redefinir.
  if to_regprocedure('public._bloquear_pedido(uuid)') is null
     or to_regprocedure('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)') is null
     or to_regprocedure('public._cancelacion_ya_hecha(uuid,uuid[])') is null
     or to_regprocedure('public._crear_cargo_envio_extra(uuid)') is null
     or to_regprocedure('public._devolver_hasta(timestamptz)') is null
     or to_regprocedure('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)') is null then
    raise exception 'GUARDA_0054: falta _bloquear_pedido, _cancelacion_clienta, _cancelacion_ya_hecha, _crear_cargo_envio_extra, _devolver_hasta o aprobar_revision';
  end if;
  -- Las cinco que la 0054 redefine: que sean las de la cadena (contenido, no huella).
  if position('v_pv_viva' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)')), '')) = 0
     or position('SALDO_INCOMPLETO_SOLO_PREVENTA' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)')), '')) = 0
     or position('AVISO_ANTERIOR_AL_PEDIDO' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])')), '')) = 0
     or position('coalesce(p_avisado_en, now())' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)')), '')) = 0
     or position('ya_existia' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')), '')) = 0 then
    raise exception 'GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena (0048 y 0049)';
  end if;
end $$;
```

**§1 a §3 (P6·T1)**: literal del diseño 17.5 (§1, §2 y §3), con estos permisos: `_mensajes_constancia(uuid)` y `_constancia_chat(uuid,text)`, nadie; `mensajes_para_constancia_panel(uuid,integer)`, `authenticated`.

| Firma | Regresa | Atributos |
|---|---|---|
| `public._mensajes_constancia(uuid)` | `setof public.mensajes` | definer, stable, sql |
| `public._constancia_chat(uuid,text)` | `record` (`out mensaje_id bigint, out creado_en timestamptz`) | definer, stable, sql |
| `public.mensajes_para_constancia_panel(uuid,integer)` | `jsonb`: un arreglo `[{"id": bigint, "conversacion_id": uuid, "creado_en": timestamptz, "texto": text, "sobre_este_pedido": boolean, "fotos": integer}]`, del más nuevo al más viejo; `p_limite` default 20, entre 1 y 50; `ROL_INSUFICIENTE` para quien no es administradora ni auxiliar | definer, stable, plpgsql |

**§4 (P6·T2)**: las cinco, con la misma firma, desde su cuerpo de hoy (G1), con los cambios de diseño 17.5 §4 marcados `-- 0054:`. Mismos permisos de hoy: `anon` no, `authenticated` sí, `service_role` sí.

| Función | md5 crudo de hoy | md5 sin espacios | Atributos de hoy |
|---|---|---|---|
| `cancelar_pedido_panel(uuid,text,text,jsonb,text)` | `baf429901d27ce3b5f27eac218d706f9` | `9583d221807ba0f288e5b0b86502cf9b` | definer volatile plpgsql, `devuelve=jsonb` |
| `cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)` | `2948e30383f62915bf4b82fbd408b658` | `4512a74a47fad3eff620fde636c18720` | ídem |
| `cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])` | `cbefb689d9f067ba25fc30765ca144c5` | `c61dc7454c45d07871a436106f957beb` | ídem |
| `enviar_existencia_mixto(uuid,text,timestamptz,text)` | `cb0a42208a0d8b71820e4a419511c673` | `8d28623b8d0c7415e5ebc2a2e7b2c8d9` | ídem |
| `registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)` | `12e485939137b8c44c2493e70060897b` | `47d823b12337848454409a6b8a327455` | ídem |

- El medio viaja en el argumento de hoy: `p_origen = 'chat:<id>'` y, en `cancelar_pedido_panel`, `p_constancia.medio = 'chat:<id>'` (diseño 17.2). El formato es `^chat:[1-9][0-9]{0,17}$`.
- Códigos: `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE` (5.7).
- La constancia que se guarda: la tabla «Con mensaje» del diseño 17.3, con esas llaves.
- `cancelar_por_clienta_panel` suma la fila `CANCELAR_POR_CLIENTA` de la bitácora (diseño 17.5), una sola vez.

**Del contrato, 5.7 (los dos códigos de esta parte y dónde van):**

| Código | Texto | Tarea |
|---|---|---|
| `CONSTANCIA_CHAT_INVALIDA` | `"Elige un mensaje que la clienta haya escrito sobre este pedido, después de comprarlo."` | P6·T2 |
| `REEMBOLSO_POR_MENSAJE` | `"Con un mensaje de la tienda web no se registra su cuenta: elige «Ofrecerle elegir» y ella pone su CLABE en «Mi pedido», con un código a su correo."` | P6·T2 |

Se reutilizan, sin cambiarlos: `SIN_ACCESO`, `ROL_INSUFICIENTE`, `DEMASIADOS_INTENTOS` y `PEDIDO_INEXISTENTE`. Para un error que no es de negocio, las acciones usan `codigo: "ERROR_DESCONOCIDO"` con el texto genérico (`mensajeDeError(null)`), como `fallo("ERROR_DESCONOCIDO")` del panel.

**Dónde van:**
- `src/lib/errores/codigos.ts`: al final de `MENSAJES`, inmediatamente antes de la línea `} as const satisfies Record<string, string>;`.
  - P1·T1 escribe primero la línea de comentario `  // Chat (0053): diseño 7.6.` y debajo su código. P1·T2 y P1·T3 agregan los suyos debajo de los anteriores, siempre antes de esa línea de cierre.
  - P6·T2 escribe `  // Constancia por mensaje (0054): diseño 7.6 y 17.` y sus dos códigos.
  - Formato de las entradas de alrededor: una línea; si pasa de 110 columnas, la clave en una línea y el texto en la siguiente, con cuatro espacios.
- `tests/unit/errores-codigos.test.ts`: cada tarea agrega sus códigos en un renglón nuevo, `  "CODIGO", "CODIGO",`, inmediatamente antes de la línea `];` que cierra `DEL_CONTRATO` (la primera `];` después de `const DEL_CONTRATO = [`).

**Del contrato, 5.8 (los renglones de `src/types/supabase.ts` que usa esta parte):**

**`src/types/supabase.ts`** (G7). Cada entrada nueva va inmediatamente antes de la línea que **empieza** con el texto de la tabla (seis espacios de sangría), con la forma exacta que da `gen types`. Donde dos tareas usan la misma ancla, la segunda escribe debajo de la primera.

| Lo nuevo | Antes de la línea que empieza con | Tarea |
|---|---|---|
| `mensajes_clienta`; debajo, `mensajes_de_pedido_panel` (P1·T4) y `mensajes_para_constancia_panel` (P6·T1) | `      mi_pedido:` | P1·T3 |
| `_mensajes_constancia` | `      _mi_pedido_cancelacion:` | P6·T1 |
| `_constancia_chat` | `      _consumir_codigo:` | P6·T1 |
| `devoluciones.mensaje_id` | dentro de `      devoluciones: {`, después de cada una de sus tres líneas de `medio_regreso`: `number \| null` en Row y `?: number \| null` en Insert y Update | P6·T1 |

**`src/lib/chat/tipos.ts`.** Lo crea P1·T2 completo, menos `MensajeConstancia`, que P6·T6 agrega al final. Son las formas de 5.3, tal cual llegan de la base (llaves en `snake_case`):

P6·T6 agrega al final:
```ts
/** mensajes_para_constancia_panel (5.6). */
export interface MensajeConstancia {
  id: number;
  conversacion_id: string;
  creado_en: string;
  texto: string;
  sobre_este_pedido: boolean;
  fotos: number;
}
```

**`src/lib/chat/reglas.ts`.** Puro: no importa nada de servidor ni de React. Lo usan el navegador, las acciones y las pruebas.
- P6·T6 agrega al final `export function notaDeMensaje(id: number, texto: string): string;`, con las reglas del diseño 7.4 y 17.4.

**`src/lib/chat/leer.ts`**, con `import "server-only";`:
```ts
// P3·T3: con el service role y el acceso de la regla 4 de arriba, sin p_desde_id ni p_antes_id (los 50 más nuevos).
export async function leerChatClienta(numero: string | null): Promise<ChatDeMiPedido | null>;
// P4·T2: con la sesión (createClient()).
export async function leerBandeja(filtro: FiltroBandeja, q: string | null, pagina: number): Promise<Bandeja | null>;
export async function leerConversacionPanel(id: string): Promise<ConversacionPanel | null>;
export async function mensajesDePedidoPanel(pedidoId: string): Promise<MensajesDePedido | null>;
// P6·T6: con la sesión.
export async function mensajesParaConstancia(pedidoId: string): Promise<MensajeConstancia[]>;
```
- `leerChatClienta`: `CHAT_EN_TU_CUENTA` da `{ enCuenta: true }`. Cualquier otro error da `null`; si no es de negocio, avisa a Sentry. Con `numero` nulo y sin sesión, `null`.
- `leerBandeja` llama `bandeja_mensajes_panel` con `p_filtro`, `p_q` y `p_pagina`. `leerConversacionPanel` llama `conversacion_panel` solo con `p_id` (`CHAT_NO_EXISTE` da `null`). `mensajesDePedidoPanel` llama `mensajes_de_pedido_panel` con `p_limite: 5`. Un error da `null` y avisa a Sentry (`chat.panel.<función>`), salvo `CHAT_NO_EXISTE`.
- `mensajesParaConstancia` llama `mensajes_para_constancia_panel` con `p_limite: 20`. Un error, también sin la 0054, da `[]` y avisa a Sentry (diseño 17.6).

**`src/lib/datos/acciones-chat-panel.ts`** (P4·T2), `"use server"`, con la sesión y `resolverRpc`, `fallo` y `esPersonal` de `resultado-panel.ts`:
```ts
export async function leerConversacionPanelAction(e: {
  id: string;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoPanel<ConversacionPanel>>;
export async function enviarMensajePanelAction(e: {
  conversacionId: string;
  pedidoId: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoPanel<{ mensajeId: number }>>;
export async function abrirConversacionAction(e: {
  clienteId: string | null;
  pedidoId: string | null;
}): Promise<ResultadoPanel<{ id: string }>>;
export async function marcarLeidaPanelAction(e: { conversacionId: string; hastaId: number }): Promise<ResultadoPanel<null>>;
export async function resolverConversacionAction(conversacionId: string): Promise<ResultadoPanel<null>>;
export async function prepararFotoPanelAction(e: {
  conversacionId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>>;
export async function confirmarFotoPanelAction(e: {
  conversacionId: string;
  ruta: string;
}): Promise<ResultadoPanel<{ fotoId: string }>>;
// P6·T6:
export async function mensajesParaConstanciaAction(pedidoId: string): Promise<ResultadoPanel<{ mensajes: MensajeConstancia[] }>>;
```
- Cada una empieza con `await exigirMismoOrigen()`, como `prepararComprobanteReembolsoAction`.
- Revisa los argumentos sin llamar a la base:
  - un id de conversación sin forma de `UUID`, `CHAT_NO_EXISTE`; uno de pedido o de clienta, `PEDIDO_INEXISTENTE`;
  - fotos, `mime`, `tamano` y `ruta`: las reglas de la clienta (3 de arriba);
  - en `confirmarFotoPanelAction`, además, la `ruta` debe empezar con `<conversacionId>/`; si no, `CHAT_FOTO_VENCIDA`.
- `prepararFotoPanelAction` y `confirmarFotoPanelAction` revisan `esPersonal(sesión)` antes de crear el cliente de service role; si no, `ROL_INSUFICIENTE`.
  - `autorizar_foto_panel` y `registrar_foto_panel` se llaman con la **sesión**.
  - El service role solo firma la subida y baja los bytes (`revisarFotoSubida`).
- `enviarMensajePanelAction` manda `p_texto: normalizarTextoChat(texto)`.
- Ninguna redirige (D17). `abrirConversacionAction` regresa el `id`. Las pantallas recargan con `window.location.assign` o con `useAccionPanel().ejecutar` (G23).


**Del contrato, 5.12 (los ayudantes que usan las pruebas de esta parte):**

**`tests/helpers/chat.ts`** (D23). Todo lo que siembra lo hace como `postgres` (con `c` si llega, como `consultaPg`); las fotos de verdad las sube con el service role y anota su ruta para `borrarFotosChatDePrueba`.
```ts
// P1·T1
export type MimeFoto = "image/jpeg" | "image/png" | "image/webp";
/** Bytes que pasan firmaCoincide para ese tipo, más 16 al azar: cada llamada da otro sha256. */
export function bytesFoto(mime?: MimeFoto): Buffer;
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
```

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

**E2E que crecen en varias partes.** La parte que crea un spec deja un solo `test.describe` principal. Las que siguen agregan sus `test(…)` al final de ese `describe`, inmediatamente antes de su `});` de cierre, sin tocar los que ya están.

**E2E con la tienda encendida y apagada.**
- Toda prueba que llame a `apagarTienda()` (`tests/helpers/encendido.ts`) para comprobar algo «apagado» lleva `test.skip(TIENDA_ENCENDIDA, …)` (`tests/helpers/entorno.ts`). Sin eso, la corrida nocturna (`TIENDA_ENCENDIDA=1`) la rompe, porque `apagarTienda` regresa a la configuración del globalSetup, que ya está encendida.
- Toda orden que corre los proyectos `encendido` o `encendido-movil` lleva `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=` (G11), y su «Esperado» pide «ninguna saltada». `CRON_SECRET=desechable-chat` es el único valor desechable de todos los planes: no dispara gitleaks.
- Toda orden con `TIENDA_ENCENDIDA=1` (la pasada encendida de cualquier proyecto, como `compra-topes.dinero.spec.ts` en P3·T8 y P3·T10) lleva también `--workers 1` y `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`. Sin ellas, el globalSetup (`tests/global-encendida.ts`, que llama a `revisarOrdenEncendida` de `tests/helpers/guardas-encendida.ts`) se niega con «No se encendió nada.» y la orden falla.

**Del contrato, 5.13 (completa hasta las marcas):**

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

## Tareas

Todas se corren desde `saskesita/` salvo que se diga otra cosa. Antes de cualquier `psql`, `node` o `npx` va `export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH` (G9), y antes de una prueba de base, `npx supabase status` para confirmar la pila del worktree: API 54331 y base 54332 (G8).

### Task 1: La 0054 §1 a §3, con la cabecera, la guarda y el cierre

**Files:**
- Create: `saskesita/supabase/migrations/0054_constancia_chat.sql`: cabecera, guarda, §1, §2, §3 y `-- ── Cierre`. La T2 escribe §4 inmediatamente antes de la línea `-- ── Cierre`.
- Create: `saskesita/tests/integracion/constancia-chat.test.ts`, con un solo `describe` principal. La T2 agrega el suyo al final.
- Create: `saskesita/tests/rls/constancia-chat.test.ts`
- Modify: `saskesita/src/types/supabase.ts`. Anclas de 5.8 (G26):
  - dentro de `      devoluciones: {`, después de cada una de sus tres líneas de `medio_regreso`: `          medio_regreso: string | null` (Row, hoy :847) y `          medio_regreso?: string | null` (Insert y Update, hoy :877 y :907);
  - `      _consumir_codigo: {` (hoy :2501);
  - `      _mi_pedido_cancelacion: { Args: { p_pedido_id: string }; Returns: Json }` (hoy :2610);
  - `      mi_pedido: {` (hoy :3001). Ahí P1·T3 dejó `mensajes_clienta` y P1·T4 `mensajes_de_pedido_panel`: `mensajes_para_constancia_panel` va debajo de ellas, inmediatamente antes de `      mi_pedido: {`.

**Interfaces:**
- Consumes:
  - de la 0053 (P1): `public.conversaciones` (`cliente_id`, `pedido_id`), `public.mensajes` (`id`, `conversacion_id`, `autor`, `pedido_id`, `texto`, `creado_en`), `public.mensajes_fotos` (`mensaje_id`) y `public.mensajes_de_pedido_panel(uuid,integer)`;
  - `public.es_personal(public.rol_admin[])` (0017) y `public.pedidos` (`id`, `cliente_id`, `creado_en`);
  - de las pruebas: `sembrarConversacion`, `sembrarMensaje` y `sembrarFoto` (`tests/helpers/chat.ts`, P1·T1); `pedir` y `sql` (`tests/helpers/compensaciones.ts:88`, `:45`); `crearAdmin`, `crearUsuario` y `anonimo` (`tests/helpers/clientes.ts:90`, `:39`, `:23`); `consultaPg` (`tests/helpers/pedido-confiable.ts:23`); `asegurarConfig` y `limpiarTodo` (`tests/helpers/siembra.ts:141`, `:235`).
- Produces: `public._mensajes_constancia(uuid)`, `public._constancia_chat(uuid,text)` y `public.mensajes_para_constancia_panel(uuid,integer)` (5.6); `devoluciones.mensaje_id` con `devoluciones_origen_aviso_check` (cuatro valores) y `devoluciones_mensaje_chat_check`; sus tipos en `src/types/supabase.ts` (5.8).

- [ ] **Step 1: Comprobar el punto de partida**

Run:
```bash
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -A -t -F '|' -c "select to_regclass('public.mensajes') is not null, to_regprocedure('public.mensajes_de_pedido_panel(uuid,integer)') is not null, to_regprocedure('public._constancia_chat(uuid,text)') is null"
```
Expected: la pila del worktree (API `http://127.0.0.1:54331`) y `t|t|t`: la 0053 está aplicada y la 0054 todavía no. Si sale `f` en alguna de las dos primeras, **detente**: faltan P1 a P5 (contrato, sección 3).

Después, el comando de P6-2. Expected: los cinco md5 crudos de 5.6. Si alguno no cuadra, **detente** y avisa: la cadena cambió y los cuerpos de §4 ya no son los de hoy.

- [ ] **Step 2: Escribir las pruebas que fallan**

Crear `saskesita/tests/integracion/constancia-chat.test.ts`:

```ts
/**
 * Parte 6 (0054) · El mensaje como constancia (diseño 17).
 * - T1: qué mensaje sirve (_mensajes_constancia, la regla única), _constancia_chat (formato «chat:<id>») y la
 *   lista del panel (mensajes_para_constancia_panel).
 * - T2 (describe de abajo): las cinco funciones de dinero con un mensaje, con los medios de hoy y sus permisos.
 * Siembra como postgres (tests/helpers/chat.ts) y llama como la dueña o la auxiliar. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

/** La compra fue hace 30 días (como `enviar` y `entregar`): un mensaje sembrado ahora es de después. */
async function deHaceUnMes(p: PedidoPrueba): Promise<Date> {
  const [f] = await sql<{ creado_en: Date }>(
    "update public.pedidos set creado_en = now() - interval '30 days' where id = $1 returning creado_en",
    [p.id],
  );
  return f.creado_en;
}

/** `_constancia_chat` como postgres: el id (bigint llega como texto) y la hora, o nulos. */
async function constancia(pedidoId: string, origen: string): Promise<{ id: number | null; en: Date | null }> {
  const [f] = await sql<{ mensaje_id: string | null; creado_en: Date | null }>(
    "select mensaje_id, creado_en from public._constancia_chat($1, $2)",
    [pedidoId, origen],
  );
  return { id: f.mensaje_id === null ? null : Number(f.mensaje_id), en: f.creado_en };
}

/** Los ids que da la regla única para ese pedido, del más viejo al más nuevo. */
async function sirven(pedidoId: string): Promise<number[]> {
  const filas = await sql<{ id: string }>("select id from public._mensajes_constancia($1) order by id", [pedidoId]);
  return filas.map((f) => Number(f.id));
}

describe.skipIf(!HAY_DB)("0054 · qué mensaje sirve de constancia (diseño 17.3 y 17.5 §1 a §3)", () => {
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Un pedido de cuenta de hace un mes y la conversación de esa cuenta. */
  async function deCuenta(): Promise<{ clienta: UsuarioPrueba; p: PedidoPrueba; compra: Date; conv: string }> {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 500 }], { clienta });
    const compra = await deHaceUnMes(p);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    return { clienta, p, compra, conv };
  }

  it("de la cuenta: sirven los de la clienta sueltos o marcados con este pedido; no los de otro pedido ni los de la tienda", async () => {
    const { clienta, p, conv } = await deCuenta();
    const otro = await pedir([{ precio: 300 }], { clienta });
    const suelto = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Quiero cancelar" });
    const deEste = await sembrarMensaje({ conversacionId: conv, autor: "clienta", pedidoId: p.id });
    const deOtro = await sembrarMensaje({ conversacionId: conv, autor: "clienta", pedidoId: otro.id });
    const deTienda = await sembrarMensaje({ conversacionId: conv, autor: "tienda", texto: "Claro, te ayudamos" });

    expect(await sirven(p.id)).toEqual([suelto, deEste]);
    expect(await constancia(p.id, `chat:${suelto}`)).toMatchObject({ id: suelto });
    // Diseño 17.8: uno de la tienda o uno marcado con otro pedido no sirven, tampoco por su número.
    expect(await constancia(p.id, `chat:${deOtro}`)).toEqual({ id: null, en: null });
    expect(await constancia(p.id, `chat:${deTienda}`)).toEqual({ id: null, en: null });
  });

  it("desde el minuto de la compra: uno del mismo minuto sirve; uno de un instante antes, no", async () => {
    const { p, compra, conv } = await deCuenta();
    const minuto = new Date(Math.floor(compra.getTime() / 60_000) * 60_000);
    const antes = await sembrarMensaje({
      conversacionId: conv,
      autor: "clienta",
      creadoEn: new Date(minuto.getTime() - 1),
    });
    const justo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: minuto });

    expect(await sirven(p.id)).toEqual([justo]);
    expect(await constancia(p.id, `chat:${antes}`)).toEqual({ id: null, en: null });
    const r = await constancia(p.id, `chat:${justo}`);
    expect(r.id).toBe(justo);
    expect(r.en!.toISOString()).toBe(minuto.toISOString());
  });

  it("de invitada: sirve la conversación del pedido; la de otro pedido, no", async () => {
    const p = await pedir([{ precio: 500 }]);
    await deHaceUnMes(p);
    const otro = await pedir([{ precio: 300 }]);
    const conv = await sembrarConversacion({ pedidoId: p.id });
    const convOtro = await sembrarConversacion({ pedidoId: otro.id });
    const bueno = await sembrarMensaje({ conversacionId: conv, autor: "clienta" });
    const ajeno = await sembrarMensaje({ conversacionId: convOtro, autor: "clienta" });

    expect(await sirven(p.id)).toEqual([bueno]);
    expect((await constancia(p.id, `chat:${ajeno}`)).id).toBeNull();
  });

  // Diseño 17.8: «chat:», «chat:0», «chat:abc», «chat:1e3» y un número de 20 dígitos (más de 18 no cabe).
  it.each([
    "chat:0",
    "chat:01",
    "chat:",
    "chat:1a",
    "chat:abc",
    "chat:1e3",
    "chat: 1",
    "chat:1234567890123456789",
    "chat:12345678901234567890",
    "whatsapp",
    "CHAT:1",
  ])(
    "«%s» no es un mensaje: nulos, sin error",
    async (origen) => {
      const { p, conv } = await deCuenta();
      await sembrarMensaje({ conversacionId: conv, autor: "clienta" });
      expect(await constancia(p.id, origen)).toEqual({ id: null, en: null });
    },
  );

  it("la lista del panel: del más nuevo al más viejo, con «sobre este pedido» y sus fotos; p_limite entre 1 y 50", async () => {
    const { p, conv } = await deCuenta();
    const ahora = Date.now();
    const hace = (min: number) => new Date(ahora - min * 60_000);
    const viejo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola", creadoEn: hace(30) });
    const conFotos = await sembrarMensaje({
      conversacionId: conv,
      autor: "clienta",
      texto: "",
      pedidoId: p.id,
      creadoEn: hace(20),
    });
    await sembrarFoto({ conversacionId: conv, mensajeId: conFotos });
    await sembrarFoto({ conversacionId: conv, mensajeId: conFotos });
    const nuevo = await sembrarMensaje({
      conversacionId: conv,
      autor: "clienta",
      texto: "Ya no lo quiero",
      creadoEn: hace(10),
    });

    const { data, error } = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id });
    expect(error, error?.message).toBeNull();
    const lista = data as { id: number; conversacion_id: string; creado_en: string; texto: string; sobre_este_pedido: boolean; fotos: number }[];
    expect(lista.map((m) => m.id)).toEqual([nuevo, conFotos, viejo]);
    expect(lista[1]).toMatchObject({ conversacion_id: conv, texto: "", sobre_este_pedido: true, fotos: 2 });
    expect(lista[0]).toMatchObject({ texto: "Ya no lo quiero", sobre_este_pedido: false, fotos: 0 });
    // La hora es la de la base (mensajes.creado_en), con milisegundos.
    expect(new Date(lista[2].creado_en).toISOString()).toBe(hace(30).toISOString());

    for (const [limite, cuantos] of [[1, 1], [0, 1], [-5, 1], [2, 2], [100, 3]] as const) {
      const r = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id, p_limite: limite });
      expect((r.data as unknown[]).length, `p_limite ${limite}`).toBe(cuantos);
    }
  });

  it("sin mensajes que sirvan regresa []; almacén y la clienta: ROL_INSUFICIENTE", async () => {
    const { clienta, p } = await deCuenta();
    const r = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id });
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
    for (const quien of [almacen, clienta]) {
      const n = await quien.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id });
      expect(n.error?.message).toContain("ROL_INSUFICIENTE");
    }
  });
});
```

Crear `saskesita/tests/rls/constancia-chat.test.ts`:

```ts
/**
 * Parte 6 (0054) · Quién ejecuta lo nuevo (diseño 17.5, G5): mensajes_para_constancia_panel la ejecuta el panel
 * (authenticated, con el rol revisado adentro); las dos internas, nadie: ni el servidor (service_role).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const PEDIDO = "00000000-0000-4000-8000-000000000054";

describe.skipIf(!credencialesPresentes())("RLS · lo nuevo de la 0054", () => {
  let clienta: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    clienta = await crearUsuario();
    almacen = await crearAdmin("almacen");
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it.each([
    ["public.mensajes_para_constancia_panel(uuid,integer)", { anon: false, auth: true, servicio: false }],
    ["public._mensajes_constancia(uuid)", { anon: false, auth: false, servicio: false }],
    ["public._constancia_chat(uuid,text)", { anon: false, auth: false, servicio: false }],
  ])("%s: los permisos de 5.6", async (firma, esperado) => {
    const [f] = await consultaPg<{ anon: boolean; auth: boolean; servicio: boolean }>(
      `select has_function_privilege('anon', $1::regprocedure, 'execute') as anon,
              has_function_privilege('authenticated', $1::regprocedure, 'execute') as auth,
              has_function_privilege('service_role', $1::regprocedure, 'execute') as servicio`,
      [firma],
    );
    expect(f).toEqual(esperado);
  });

  it("la auxiliar la lee (sin mensajes, []); almacén y la clienta: ROL_INSUFICIENTE; sin sesión no se ejecuta", async () => {
    const r = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: PEDIDO });
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
    for (const quien of [almacen, clienta]) {
      const n = await quien.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: PEDIDO });
      expect(n.error?.message).toContain("ROL_INSUFICIENTE");
    }
    const a = await anonimo().rpc("mensajes_para_constancia_panel", { p_pedido_id: PEDIDO });
    expect(a.error).not.toBeNull();
    expect(a.data).toBeNull();
  });

  it("las internas no se llaman desde la API, ni con sesión", async () => {
    const c = await clienta.sb.rpc("_constancia_chat", { p_pedido_id: PEDIDO, p_origen: "chat:1" });
    expect(c.error).not.toBeNull();
    const m = await auxiliar.sb.rpc("_mensajes_constancia", { p_pedido_id: PEDIDO });
    expect(m.error).not.toBeNull();
  });
});
```

- [ ] **Step 3: Correrlas y verlas fallar**

Run: `npx vitest run --project integracion tests/integracion/constancia-chat.test.ts`
Expected: FAIL. Todas las pruebas caen con `function public._mensajes_constancia(unknown) does not exist`, `function public._constancia_chat(unknown, unknown) does not exist` o `Could not find the function public.mensajes_para_constancia_panel`.

Run: `npx vitest run --project rls tests/rls/constancia-chat.test.ts`
Expected: FAIL. Las tres del `it.each` caen con `function "public.mensajes_para_constancia_panel(uuid,integer)" does not exist` (y las otras dos firmas); las otras dos, porque `r.error` no es nulo.

- [ ] **Step 4: Escribir la migración (cabecera, guarda, §1 a §3 y cierre)**

Crear `saskesita/supabase/migrations/0054_constancia_chat.sql` con este contenido exacto. §1 a §3 son el SQL literal del diseño 17.5, con los permisos de 5.6; la guarda es la de 5.6, literal:

```sql
-- ============================================================================
-- Saskesita · 0054 · El mensaje como constancia
-- (diseño 2026-12-24 «chat entre clientas y la tienda», enmendado el 2026-12-28)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - La clienta puede pedir por un mensaje de la tienda web lo que hoy pide por
--   correo o WhatsApp. La dueña lo registra eligiendo ese mensaje y la base toma
--   su fecha y su hora (mensajes.creado_en): nadie las teclea (diseño 17).
-- - §1 devoluciones.mensaje_id (sin llave: el mensaje se borra a los 12 meses y
--   la devolución se queda); origen_aviso acepta 'chat' y un CHECK une los dos.
-- - §2 Las internas: _mensajes_constancia, la regla única de qué mensaje sirve,
--   y _constancia_chat, el id y la hora del mensaje elegido (o nulos).
-- - §3 mensajes_para_constancia_panel: la lista de «¿Cuál mensaje?» del panel.
-- - §4 Las cinco funciones de dinero aceptan «chat:<id>» en el argumento de hoy
--   (p_origen; en cancelar_pedido_panel, p_constancia.medio). Con un mensaje no
--   se registra una CLABE (REEMBOLSO_POR_MENSAJE), y cancelar_por_clienta_panel
--   deja su fila CANCELAR_POR_CLIENTA en la bitácora.
-- Redefine, con la misma firma, cancelar_pedido_panel, cancelar_solo_preventa_panel,
-- cancelar_por_clienta_panel y enviar_existencia_mixto (0049) y
-- registrar_devolucion_panel (0048). No hay datos que migrar.
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0054.sql
-- Guía: docs/runbooks/antes-de-encender.md §0054
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0053.
  if to_regclass('public.conversaciones') is null
     or to_regclass('public.mensajes') is null
     or to_regclass('public.mensajes_fotos') is null
     or to_regprocedure('public.mensajes_de_pedido_panel(uuid,integer)') is null then
    raise exception 'Falta la 0053 (chat): aplícala antes';
  end if;
  -- Lo que usan los cuerpos sin redefinir.
  if to_regprocedure('public._bloquear_pedido(uuid)') is null
     or to_regprocedure('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)') is null
     or to_regprocedure('public._cancelacion_ya_hecha(uuid,uuid[])') is null
     or to_regprocedure('public._crear_cargo_envio_extra(uuid)') is null
     or to_regprocedure('public._devolver_hasta(timestamptz)') is null
     or to_regprocedure('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)') is null then
    raise exception 'GUARDA_0054: falta _bloquear_pedido, _cancelacion_clienta, _cancelacion_ya_hecha, _crear_cargo_envio_extra, _devolver_hasta o aprobar_revision';
  end if;
  -- Las cinco que la 0054 redefine: que sean las de la cadena (contenido, no huella).
  if position('v_pv_viva' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)')), '')) = 0
     or position('SALDO_INCOMPLETO_SOLO_PREVENTA' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)')), '')) = 0
     or position('AVISO_ANTERIOR_AL_PEDIDO' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])')), '')) = 0
     or position('coalesce(p_avisado_en, now())' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)')), '')) = 0
     or position('ya_existia' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')), '')) = 0 then
    raise exception 'GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena (0048 y 0049)';
  end if;
end $$;

-- ── §1 · devoluciones.mensaje_id y sus CHECK
alter table public.devoluciones add column if not exists mensaje_id bigint;
comment on column public.devoluciones.mensaje_id is
  'Mensaje del chat con que la clienta la pidió (origen_aviso = chat). Sin llave: el mensaje se borra a los 12 meses y la devolución se queda.';
alter table public.devoluciones
  drop constraint if exists devoluciones_origen_aviso_check,
  add constraint devoluciones_origen_aviso_check
    check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp', 'chat')),
  drop constraint if exists devoluciones_mensaje_chat_check,
  add constraint devoluciones_mensaje_chat_check
    check ((origen_aviso = 'chat') = (mensaje_id is not null));

-- ── §2 · Internas de la constancia
-- La regla única de «qué mensaje sirve de constancia de este pedido».
create or replace function public._mensajes_constancia(p_pedido_id uuid)
returns setof public.mensajes
language sql stable security definer set search_path = ''
as $$
  select m.*
    from public.pedidos p
    join public.conversaciones c
      on (p.cliente_id is not null and c.cliente_id = p.cliente_id)
      or (p.cliente_id is null and c.pedido_id = p.id)
    join public.mensajes m on m.conversacion_id = c.id
   where p.id = p_pedido_id
     and m.autor = 'clienta'
     and (m.pedido_id is null or m.pedido_id = p.id)
     and m.creado_en >= date_trunc('minute', p.creado_en);
$$;
revoke all on function public._mensajes_constancia(uuid) from public, anon, authenticated, service_role;

-- Sin fila, regresa nulos. El case evita convertir a número un texto malo.
create or replace function public._constancia_chat(
  p_pedido_id uuid, p_origen text, out mensaje_id bigint, out creado_en timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.creado_en
    from public._mensajes_constancia(p_pedido_id) m
   where m.id = case when p_origen ~ '^chat:[1-9][0-9]{0,17}$'
                     then substr(p_origen, 6)::bigint end;
$$;
revoke all on function public._constancia_chat(uuid, text) from public, anon, authenticated, service_role;

-- ── §3 · mensajes_para_constancia_panel
create or replace function public.mensajes_para_constancia_panel(p_pedido_id uuid, p_limite int default 20)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'conversacion_id', m.conversacion_id, 'creado_en', m.creado_en,
             'texto', m.texto, 'sobre_este_pedido', m.pedido_id is not null,
             'fotos', (select count(*) from public.mensajes_fotos f where f.mensaje_id = m.id))
           order by m.id desc)
      from (select * from public._mensajes_constancia(p_pedido_id)
             order by id desc limit least(greatest(coalesce(p_limite, 20), 1), 50)) m), '[]'::jsonb);
end;
$$;
revoke all on function public.mensajes_para_constancia_panel(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.mensajes_para_constancia_panel(uuid, integer) to authenticated;

-- ── Cierre
notify pgrst, 'reload schema';
commit;
```

- [ ] **Step 5: Aplicarla dos veces seguidas (G9)**

Run:
```bash
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0054_constancia_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0054_constancia_chat.sql
```
Expected: las dos corridas terminan sin `ERROR` (`BEGIN`, `SET`, `SET`, `DO`, `ALTER TABLE`, `COMMENT`, `ALTER TABLE`, `CREATE FUNCTION` y `REVOKE` o `GRANT` por función, `NOTIFY`, `COMMIT`).

- [ ] **Step 6: Correr las pruebas y verlas pasar**

Run: `npx vitest run --project integracion tests/integracion/constancia-chat.test.ts`
Expected: PASS, 16 pruebas (las 11 del `it.each` y 5 más).

Run: `npx vitest run --project rls tests/rls/constancia-chat.test.ts`
Expected: PASS, 5 pruebas.

- [ ] **Step 7: Los tipos, a mano (G7)**

En `saskesita/src/types/supabase.ts`:

Inmediatamente después de la línea `          medio_regreso: string | null` que está dentro de `      devoluciones: {` (Row), agregar:
```ts
          mensaje_id: number | null
```
Inmediatamente después de cada una de las dos líneas `          medio_regreso?: string | null` de `      devoluciones: {` (Insert y Update), agregar:
```ts
          mensaje_id?: number | null
```

Inmediatamente antes de la línea `      _consumir_codigo: {`, agregar:
```ts
      _constancia_chat: {
        Args: { p_origen: string; p_pedido_id: string }
        Returns: {
          creado_en: string
          mensaje_id: number
        }[]
      }
```

Inmediatamente antes de la línea `      _mi_pedido_cancelacion: { Args: { p_pedido_id: string }; Returns: Json }`, agregar (las columnas son las de `mensajes` que dejó P1·T1 en `Tables`):
```ts
      _mensajes_constancia: {
        Args: { p_pedido_id: string }
        Returns: {
          acceso_id: string | null
          autor: string
          conversacion_id: string
          creado_en: string
          id: number
          pedido_id: string | null
          personal_id: string | null
          texto: string
        }[]
        SetofOptions: {
          from: "*"
          to: "mensajes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
```

Inmediatamente antes de la línea `      mi_pedido: {` (debajo de `mensajes_de_pedido_panel`, que dejó P1·T4), agregar:
```ts
      mensajes_para_constancia_panel: {
        Args: { p_limite?: number; p_pedido_id: string }
        Returns: Json
      }
```

Para comparar con lo que da la base (sin tocar el repo):
```bash
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase gen types typescript --local > /private/tmp/tipos-0054.ts
grep -n "_constancia_chat: {\|_mensajes_constancia: {\|mensajes_para_constancia_panel: {\|mensaje_id: number | null\|mensaje_id?: number | null" /private/tmp/tipos-0054.ts
```
Expected: las mismas entradas, con la misma forma. Si `gen types` da otra forma para alguna (por ejemplo, `_constancia_chat` sin `[]`, o `_mensajes_constancia` sin `SetofOptions`), se copia la que da `gen types` (G7) y se anota en el commit. Si el scratchpad de la sesión existe, se usa en vez de `/private/tmp`.

Run: `npx tsc --noEmit`
Expected: sin errores.

- [ ] **Step 8: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0054_constancia_chat.sql saskesita/tests/integracion/constancia-chat.test.ts saskesita/tests/rls/constancia-chat.test.ts saskesita/src/types/supabase.ts
git commit -m "$(cat <<'MSG'
feat(0054): qué mensaje sirve de constancia y la lista del panel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 2: La 0054 §4, las cinco funciones de dinero, y sus dos códigos

**Files:**
- Modify: `saskesita/supabase/migrations/0054_constancia_chat.sql`. Ancla: la línea `-- ── Cierre`; §4 va inmediatamente antes, seguida de una línea en blanco.
- Modify: `saskesita/src/lib/errores/codigos.ts`. Ancla: `} as const satisfies Record<string, string>;` (hoy :245); los dos códigos van inmediatamente antes, debajo de los de P1 (5.7).
- Modify: `saskesita/tests/unit/errores-codigos.test.ts`. Ancla: la primera `];` después de `const DEL_CONTRATO = [` (hoy :10).
- Modify: `saskesita/tests/integracion/constancia-chat.test.ts`. Anclas: las líneas `import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";`, `import { pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";` y `import { credencialesPresentes } from "../helpers/entorno";` (las deja la T1), y el final del archivo: un `describe` nuevo.

**Interfaces:**
- Consumes:
  - `public._constancia_chat(uuid,text)` (T1);
  - los cuerpos de hoy de las cinco (P6-2): `saskesita/supabase/migrations/0049_preventas_avisame.sql:3014-3354` (`cancelar_pedido_panel`), `:3918-4069` (`cancelar_solo_preventa_panel`), `:4074-4128` (`cancelar_por_clienta_panel`), `:4136-4169` (`enviar_existencia_mixto`) y `saskesita/supabase/migrations/0048_postventa_dinero.sql:1578-1681` (`registrar_devolucion_panel`);
  - lo que llaman sin redefinir: `_bloquear_pedido`, `_cancelacion_clienta`, `_cancelacion_ya_hecha`, `_crear_cargo_envio_extra`, `_devolver_hasta`, `aprobar_revision` (la guarda de 5.6) y `public.reembolso_por(pedidos)`;
  - de las pruebas, además de lo de la T1: `CAUSA_PRUEBA`, `codigoDe`, `compensacionesDe`, `datos`, `entregar`, `hoyCentro`, `pagar` y `pedidoDe` (`tests/helpers/compensaciones.ts:24`, `:40`, `:233`, `:29`, `:307`, `:59`, `:167`, `:262`); `admin` (`tests/helpers/clientes.ts:19`); `CLABE_PRUEBA` (`tests/helpers/encendido-bd.ts:17`); `atrasar`, `pagoSaldo` y `preventaVerificada` (`tests/helpers/preventas.ts:162`, `:150`, `:105`); `terminosConL2` (`tests/helpers/preventas-bd.ts:93`).
- Produces: las cinco con `chat:<id>` (5.6, diseño 17.3 y 17.5 §4), la fila `CANCELAR_POR_CLIENTA` de la bitácora y los códigos `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE` (5.7).

- [ ] **Step 1: Los códigos en la prueba (falla)**

En `saskesita/tests/unit/errores-codigos.test.ts`, inmediatamente antes de la primera línea `];` que sigue a `const DEL_CONTRATO = [`, agregar:
```ts
  "CONSTANCIA_CHAT_INVALIDA", "REEMBOLSO_POR_MENSAJE",
```

Run: `npx vitest run --project unit tests/unit/errores-codigos.test.ts`
Expected: FAIL en `expect([...CODIGOS_ERROR].sort()).toEqual([...DEL_CONTRATO].sort())`: a `CODIGOS_ERROR` le faltan `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE`.

- [ ] **Step 2: Los códigos en `codigos.ts`**

En `saskesita/src/lib/errores/codigos.ts`, inmediatamente antes de la línea `} as const satisfies Record<string, string>;` (debajo de los códigos del chat de P1), agregar. Los textos son los de 5.7; los dos pasan de 110 columnas, así que la clave y el texto van en líneas separadas:
```ts
  // Constancia por mensaje (0054): diseño 7.6 y 17.
  CONSTANCIA_CHAT_INVALIDA:
    "Elige un mensaje que la clienta haya escrito sobre este pedido, después de comprarlo.",
  REEMBOLSO_POR_MENSAJE:
    "Con un mensaje de la tienda web no se registra su cuenta: elige «Ofrecerle elegir» y ella pone su CLABE en «Mi pedido», con un código a su correo.",
```

Run: `npx vitest run --project unit tests/unit/errores-codigos.test.ts tests/unit/errores-codigos-sql.test.ts`
Expected: PASS. Ningún texto lleva «app», «crédito», «garantía» ni «depósito».

- [ ] **Step 3: Las pruebas de las cinco (fallan)**

En `saskesita/tests/integracion/constancia-chat.test.ts`:
- la línea `import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";` pasa a:
```ts
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
```
- la línea `import { pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";` pasa a:
```ts
import {
  CAUSA_PRUEBA,
  codigoDe,
  compensacionesDe,
  datos,
  entregar,
  hoyCentro,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { CLABE_PRUEBA } from "../helpers/encendido-bd";
```
- inmediatamente después de la línea `import { credencialesPresentes } from "../helpers/entorno";`:
```ts
import { crearPedidoMercadoPago, idsDe } from "../helpers/pedido-y-pago";
import { atrasar, pagoSaldo, preventaVerificada, vencerSaldo } from "../helpers/preventas";
import { terminosConL2 } from "../helpers/preventas-bd";
```
- la línea `import { asegurarConfig, limpiarTodo } from "../helpers/siembra";` pasa a:
```ts
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
```
- al final del archivo:

```ts

/** Las cinco funciones de dinero con un mensaje del chat (diseño 17.3 y 17.5 §4) y con los medios de hoy. */
describe.skipIf(!HAY_DB)("0054 · las cinco funciones con un mensaje", () => {
  const DB = admin();
  const NOTA = "Mensaje en la tienda web n.º 1: «Ya no lo quiero, cancélenlo»";
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    await terminosConL2(true); // el mixto atrasado de enviar_existencia_mixto, como mixto-atrasado.test.ts
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** La hora del mensaje, del reloj de la base. */
  async function horaDe(mensajeId: number): Promise<Date> {
    const [f] = await sql<{ creado_en: Date }>("select creado_en from public.mensajes where id = $1", [mensajeId]);
    return f.creado_en;
  }
  /** El día de esa hora en la tienda (America/Mexico_City), «AAAA-MM-DD». */
  const diaCentro = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d);
  const bitacora = (pedidoId: string, accion: string) =>
    sql<{ antes: Record<string, unknown> | null; datos: Record<string, unknown> }>(
      `select datos_antes as antes, datos_despues as datos from public.auditoria_pedidos
        where registro_id = $1 and accion = $2 order by id`,
      [pedidoId, accion],
    );

  /** Un pedido de cuenta pagado, de hace un mes, con un mensaje de la clienta en la conversación de su cuenta. */
  async function pagadoConMensaje() {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 500 }], { clienta });
    await deHaceUnMes(p);
    await pagar(jefa, p.pagoId);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Ya no lo quiero, cancélenlo" });
    return { clienta, p, conv, msg, en: await horaDe(msg) };
  }
  const cancelarPanel = (p: PedidoPrueba, destino: string, constancia: Record<string, unknown> | null) =>
    jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: CAUSA_PRUEBA,
      p_destino: destino,
      p_constancia: constancia,
    });

  it("cancelar_pedido_panel: saldo a favor con el mensaje; la constancia lleva su id, su hora y el día, sin teléfono", async () => {
    const { p, msg, en } = await pagadoConMensaje();
    const r = datos<{ ok: boolean; destino: string }>(await cancelarPanel(p, "credito", { medio: `chat:${msg}`, nota: NOTA }));
    expect(r).toMatchObject({ ok: true, destino: "credito" });

    const [c] = await compensacionesDe(p.id);
    expect(c.elegido_por).toBe("tienda_whatsapp"); // quiere decir «lo registró la tienda» (diseño 17.1)
    expect(c.constancia).toMatchObject({ medio: "chat", mensaje_id: msg, fecha: diaCentro(en), nota: NOTA });
    expect(c.constancia).not.toHaveProperty("telefono_coincide");
    expect(new Date(c.constancia!.mensaje_en as string).toISOString()).toBe(en.toISOString());
    const [b] = await bitacora(p.id, "CANCELAR_PANEL");
    expect(b.datos.constancia).toEqual(c.constancia);
  });

  it("cancelar_pedido_panel: una fecha escrita, un mensaje de otro pedido o un id malo dan CONSTANCIA_CHAT_INVALIDA y nada cambia", async () => {
    const { clienta, p, conv, msg } = await pagadoConMensaje();
    const otro = await pedir([{ precio: 300 }], { clienta });
    const deOtro = await sembrarMensaje({ conversacionId: conv, autor: "clienta", pedidoId: otro.id });
    for (const constancia of [
      { medio: `chat:${msg}`, nota: NOTA, fecha: hoyCentro() },
      { medio: `chat:${deOtro}`, nota: NOTA },
      { medio: "chat:abc", nota: NOTA },
      { medio: "chat:999999999999", nota: NOTA },
    ]) {
      expect(codigoDe(await cancelarPanel(p, "credito", constancia)), JSON.stringify(constancia)).toBe(
        "CONSTANCIA_CHAT_INVALIDA",
      );
    }
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  it("cancelar_pedido_panel: «Reembolso» por transferencia con un mensaje da REEMBOLSO_POR_MENSAJE aunque traiga la CLABE; «Ofrecerle elegir» pasa", async () => {
    const { p, msg } = await pagadoConMensaje();
    const conClabe = { medio: `chat:${msg}`, nota: NOTA, clabe: CLABE_PRUEBA, titular: "Ana Pérez", banco: "BBVA" };
    expect(codigoDe(await cancelarPanel(p, "reembolso", conClabe))).toBe("REEMBOLSO_POR_MENSAJE");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toEqual([]);

    expect(datos<{ ok: boolean }>(await cancelarPanel(p, "ofrecer_eleccion", null)).ok).toBe(true);
    const [c] = await compensacionesDe(p.id);
    expect(c.estado).toBe("esperando_eleccion");
  });

  it("cancelar_pedido_panel con WhatsApp: la constancia de hoy, sin cambios", async () => {
    const { p } = await pagadoConMensaje();
    const nota = "Me escribió por WhatsApp que lo cancele";
    datos(await cancelarPanel(p, "credito", { medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota }));
    const [c] = await compensacionesDe(p.id);
    expect(c.constancia).toEqual({ medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota });
  });

  it("cancelar_por_clienta_panel con el mensaje: cuenta desde su hora, sin teléfono, y deja una sola fila CANCELAR_POR_CLIENTA", async () => {
    const { p, msg, en } = await pagadoConMensaje();
    const llamar = (origen: string, avisado: string | null) =>
      auxiliar.sb.rpc("cancelar_por_clienta_panel", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: avisado as unknown as string,
        p_telefono_coincide: false,
        p_nota: NOTA,
        p_item_ids: null as unknown as string[],
      });

    expect(codigoDe(await llamar(`chat:${msg}`, new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await llamar("chat:0", null))).toBe("CONSTANCIA_CHAT_INVALIDA");
    const r = datos<{ ok: boolean; compensacion_id: string }>(await llamar(`chat:${msg}`, null));
    expect(r.ok).toBe(true);

    const ped = await pedidoDe(p.id);
    expect(ped).toMatchObject({ estado: "cancelado", cancelado_origen: "clienta" });
    expect(new Date(ped.cancelado_en!).toISOString()).toBe(en.toISOString());
    const [c] = await compensacionesDe(p.id);
    expect(c.constancia).toMatchObject({ medio: "chat", mensaje_id: msg, nota: NOTA, registrado_por: auxiliar.userId });
    expect(c.constancia).not.toHaveProperty("telefono_coincide");
    expect(new Date(c.constancia!.fecha as string).toISOString()).toBe(en.toISOString());

    const filas = await bitacora(p.id, "CANCELAR_POR_CLIENTA");
    expect(filas).toHaveLength(1);
    expect(filas[0].antes).toEqual({ estado: "pagado" });
    expect(filas[0].datos).toEqual({ renglones: null, compensacion_id: r.compensacion_id, constancia: c.constancia });
    // Repetirlo no deja otra fila: _cancelacion_ya_hecha responde antes.
    await llamar(`chat:${msg}`, null);
    expect(await bitacora(p.id, "CANCELAR_POR_CLIENTA")).toHaveLength(1);
  });

  it("cancelar_por_clienta_panel con WhatsApp también deja su fila, con la constancia de hoy", async () => {
    const { p } = await pagadoConMensaje();
    const nota = "Me escribió por WhatsApp que ya no lo quiere";
    datos(
      await auxiliar.sb.rpc("cancelar_por_clienta_panel", {
        p_pedido_id: p.id,
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3_600_000).toISOString(),
        p_telefono_coincide: true,
        p_nota: nota,
        p_item_ids: null as unknown as string[],
      }),
    );
    const [f] = await bitacora(p.id, "CANCELAR_POR_CLIENTA");
    expect(f.datos.constancia).toMatchObject({
      medio: "whatsapp",
      telefono_coincide: true,
      nota,
      registrado_por: auxiliar.userId,
    });
  });

  it("cancelar_solo_preventa_panel con el mensaje: la preventa queda cancelada desde su hora", async () => {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 100, preventa: true }], { clienta });
    await deHaceUnMes(p);
    await pagar(jefa, p.pagoId);
    // Lo de existencia sale aparte (como mixto() de cancelar-solo-preventa-tyc.test.ts) y el saldo se aprueba.
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-0054-EX" }),
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.itemIds[1]] }));
    await pagar(jefa, (await pagoSaldo(p.id))!.id as string);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Ya no quiero la preventa" });
    const en = await horaDe(msg);

    const llamar = (avisado: string | null) =>
      auxiliar.sb.rpc("cancelar_solo_preventa_panel", {
        p_pedido_id: p.id,
        p_origen: `chat:${msg}`,
        p_avisado_en: avisado as unknown as string,
        p_telefono_coincide: false,
        p_nota: NOTA,
      });
    expect(codigoDe(await llamar(new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(datos<{ ok: boolean; solo_preventa: boolean }>(await llamar(null))).toMatchObject({ ok: true, solo_preventa: true });

    const [b] = await bitacora(p.id, "CANCELAR_SOLO_PREVENTA");
    const c = b.datos.constancia as Record<string, unknown>;
    expect(c).toMatchObject({ medio: "chat", mensaje_id: msg, nota: NOTA, registrado_por: auxiliar.userId });
    expect(c).not.toHaveProperty("telefono_coincide");
    expect(new Date(c.fecha as string).toISOString()).toBe(en.toISOString());
    const [i] = await sql<{ cancelado_en: Date }>("select cancelado_en from public.pedido_items where id = $1", [
      p.itemIds[1],
    ]);
    expect(i.cancelado_en.toISOString()).toBe(en.toISOString());
  }, 180_000);

  it("enviar_existencia_mixto con el mensaje: la bitácora dice «chat», el número y su hora", async () => {
    const clienta = await crearUsuario();
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }], { clienta });
    await atrasar([p.itemIds[1]], 1);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Mándenme ya lo de existencia" });
    const en = await horaDe(msg);
    const pedirPanel = (origen: string, avisado: string | null) =>
      auxiliar.sb.rpc("enviar_existencia_mixto", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: avisado as unknown as string,
        p_nota: NOTA,
      });

    expect(codigoDe(await pedirPanel(`chat:${msg}`, new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await pedirPanel("chat:12x", null))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await pedirPanel("telefono", null))).toBe("MOTIVO_INVALIDO");
    const r = datos<{ ok: boolean; pago_id: string }>(await pedirPanel(`chat:${msg}`, null));
    expect(r.ok).toBe(true);

    const [b] = await bitacora(p.id, "PEDIR_ENVIO_EXISTENCIA");
    expect(b.datos).toMatchObject({ origen: "chat", mensaje_id: msg, nota: NOTA, pago_id: r.pago_id });
    expect(new Date(b.datos.avisado_en as string).toISOString()).toBe(en.toISOString());
  }, 180_000);

  it("registrar_devolucion_panel con el mensaje: origen «chat», su número y su hora; el mismo mensaje da ya_existia", async () => {
    const { p, msg, en } = await pagadoConMensaje();
    await entregar(p.id);
    const registrar = (origen: string, avisado: string | null) =>
      auxiliar.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "defecto",
        p_origen: origen,
        p_avisado_en: avisado as unknown as string,
        p_item_ids: null as unknown as string[],
        p_nota: NOTA,
      });

    expect(codigoDe(await registrar(`chat:${msg}`, new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await registrar("chat:0", null))).toBe("CONSTANCIA_CHAT_INVALIDA");
    const r = datos<{ devolucion_id: string; ya_existia: boolean }>(await registrar(`chat:${msg}`, null));
    expect(r.ya_existia).toBe(false);

    const [d] = await sql<{ origen_aviso: string; mensaje_id: string | null; avisado_en: Date; solicitada_en: Date }>(
      "select origen_aviso, mensaje_id, avisado_en, solicitada_en from public.devoluciones where id = $1",
      [r.devolucion_id],
    );
    expect(d).toMatchObject({ origen_aviso: "chat", mensaje_id: String(msg) });
    expect(d.avisado_en.toISOString()).toBe(en.toISOString());
    expect(d.solicitada_en.toISOString()).toBe(en.toISOString());
    expect(datos(await registrar(`chat:${msg}`, null))).toEqual({ devolucion_id: r.devolucion_id, ya_existia: true });
  });

  it("registrar_devolucion_panel con WhatsApp: el origen de hoy, sin mensaje_id; los CHECK unen «chat» y el número", async () => {
    const { p } = await pagadoConMensaje();
    await entregar(p.id);
    const r = datos<{ devolucion_id: string }>(
      await auxiliar.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "defecto",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 60_000).toISOString(),
        p_item_ids: null as unknown as string[],
        p_nota: "Me escribió por WhatsApp que llegó rota",
      }),
    );
    const [d] = await sql<{ origen_aviso: string; mensaje_id: string | null }>(
      "select origen_aviso, mensaje_id from public.devoluciones where id = $1",
      [r.devolucion_id],
    );
    expect(d).toEqual({ origen_aviso: "whatsapp", mensaje_id: null });
    await expect(
      sql("update public.devoluciones set mensaje_id = 1 where id = $1", [r.devolucion_id]),
    ).rejects.toThrow(/devoluciones_mensaje_chat_check/);
    await expect(
      sql("update public.devoluciones set origen_aviso = 'chat' where id = $1", [r.devolucion_id]),
    ).rejects.toThrow(/devoluciones_mensaje_chat_check/);
  });

  it("un mensaje de la tienda, uno de otra clienta o un formato malo dan CONSTANCIA_CHAT_INVALIDA en el dinero; sin nota, CONSTANCIA_REQUERIDA", async () => {
    const { p, conv, msg } = await pagadoConMensaje();
    const deTienda = await sembrarMensaje({ conversacionId: conv, autor: "tienda", texto: "Claro, te ayudamos" });
    const ajena = await pagadoConMensaje();
    const llamar = (origen: string, nota = NOTA) =>
      auxiliar.sb.rpc("cancelar_por_clienta_panel", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: null as unknown as string,
        p_telefono_coincide: false,
        p_nota: nota,
        p_item_ids: null as unknown as string[],
      });
    for (const origen of [`chat:${deTienda}`, `chat:${ajena.msg}`, "chat:", "chat:1e3", "chat:12345678901234567890"]) {
      expect(codigoDe(await llamar(origen)), origen).toBe("CONSTANCIA_CHAT_INVALIDA");
    }
    // Diseño 17.8: con un mensaje bueno, la nota sigue siendo obligatoria.
    expect(codigoDe(await llamar(`chat:${msg}`, ""))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await cancelarPanel(p, "credito", { medio: `chat:${msg}` }))).toBe("CONSTANCIA_REQUERIDA");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  it("cancelar_pedido_panel: «Reembolso» con un mensaje sí pasa si todo entró por Mercado Pago (D12: sin CLABE)", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    const ok = await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-0054-${mp.id}` });
    expect(ok.error, ok.error?.message).toBeNull();
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [mp.id]);
    const conv = await sembrarConversacion({ pedidoId: mp.id });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Mejor devuélvanme mi dinero" });

    const r = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: mp.id,
      p_motivo: CAUSA_PRUEBA,
      p_destino: "reembolso",
      p_constancia: { medio: `chat:${msg}`, nota: NOTA },
    });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(mp.id);
    expect(c).toMatchObject({ opcion_elegida: "reembolso", medio_devolucion: "mercadopago" });
    expect(c.constancia).toMatchObject({ medio: "chat", mensaje_id: msg, nota: NOTA });
  }, 120_000);

  it("revocación: un mensaje un minuto antes de _devolver_hasta pasa; uno un minuto después da FUERA_DE_PLAZO", async () => {
    const { p, conv } = await pagadoConMensaje();
    // Entregado hace 20 días: los días para devolver ya terminaron (entregar deja la compra 30 días antes).
    await entregar(p.id, new Date(Date.now() - 20 * 86_400_000).toISOString());
    const [{ hasta }] = await sql<{ hasta: Date }>(
      "select public._devolver_hasta(entregado_en) as hasta from public.pedidos where id = $1",
      [p.id],
    );
    expect(hasta.getTime() + 60_000).toBeLessThan(Date.now());
    const antes = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(hasta.getTime() - 60_000) });
    const despues = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(hasta.getTime() + 60_000) });
    const revocar = (m: number) =>
      jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "revocacion",
        p_origen: `chat:${m}`,
        p_avisado_en: null as unknown as string,
        p_item_ids: null as unknown as string[],
        p_nota: NOTA,
      });

    expect(codigoDe(await revocar(despues))).toBe("FUERA_DE_PLAZO");
    expect(datos<{ ya_existia: boolean }>(await revocar(antes)).ya_existia).toBe(false);
  });

  it("la gracia de la preventa: un mensaje un minuto antes de su fin pasa; uno un minuto después da FUERA_DE_PLAZO", async () => {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 100, preventa: true }], { clienta });
    await deHaceUnMes(p);
    await pagar(jefa, p.pagoId);
    // Lo de existencia sale aparte y la preventa llega; su saldo vence hace 5 días (como el «8.2» de
    // cancelar-solo-preventa-tyc.test.ts): la gracia ya terminó.
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-0054-GR" }),
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.itemIds[1]] }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    await vencerSaldo(saldo, 5);
    const [{ fin }] = await sql<{ fin: Date }>(
      `select vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int) as fin
         from public.pagos where id = $1`,
      [saldo],
    );
    expect(fin.getTime() + 60_000).toBeLessThan(Date.now());
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const enGracia = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(fin.getTime() - 60_000) });
    const tarde = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(fin.getTime() + 60_000) });
    const soloPreventa = (m: number) =>
      jefa.sb.rpc("cancelar_solo_preventa_panel", {
        p_pedido_id: p.id,
        p_origen: `chat:${m}`,
        p_avisado_en: null as unknown as string,
        p_telefono_coincide: false,
        p_nota: NOTA,
      });

    expect(codigoDe(await soloPreventa(tarde))).toBe("FUERA_DE_PLAZO");
    expect(datos<{ ok: boolean }>(await soloPreventa(enGracia))).toMatchObject({ ok: true });
  }, 240_000);

  it("las cinco conservan su firma (P6-1) y sus permisos: anon no, authenticated y service_role sí", async () => {
    const filas = await sql<{ nombre: string; args: string; anon: boolean; auth: boolean; servicio: boolean; de0054: boolean }>(
      `select p.proname as nombre, pg_get_function_arguments(p.oid) as args,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth,
              has_function_privilege('service_role', p.oid, 'execute') as servicio,
              position('-- 0054:' in p.prosrc) > 0 as de0054
         from pg_proc p
        where p.oid in (to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)'),
                        to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)'),
                        to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])'),
                        to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)'),
                        to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)'))
        order by 1`,
    );
    const permisos = { anon: false, auth: true, servicio: true, de0054: true };
    expect(filas).toEqual([
      {
        nombre: "cancelar_pedido_panel",
        args: "p_pedido_id uuid, p_motivo text, p_destino text DEFAULT 'ofrecer_eleccion'::text, p_constancia jsonb DEFAULT NULL::jsonb, p_nota_interna text DEFAULT NULL::text",
        ...permisos,
      },
      {
        nombre: "cancelar_por_clienta_panel",
        args: "p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] DEFAULT NULL::uuid[]",
        ...permisos,
      },
      {
        nombre: "cancelar_solo_preventa_panel",
        args: "p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric DEFAULT NULL::numeric, p_referencia text DEFAULT NULL::text, p_fecha_transferencia date DEFAULT NULL::date",
        ...permisos,
      },
      {
        nombre: "enviar_existencia_mixto",
        args: "p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_nota text",
        ...permisos,
      },
      {
        nombre: "registrar_devolucion_panel",
        args: "p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamp with time zone, p_item_ids uuid[], p_nota text",
        ...permisos,
      },
    ]);
  });
});
```

`PedidoPrueba` de `pedir` trae `token`, `itemIds` y `pagoId` (`tests/helpers/compensaciones.ts:73-86`).

Run: `npx vitest run --project integracion tests/integracion/constancia-chat.test.ts`
Expected: FAIL en el segundo `describe`; las 16 de la T1 siguen en verde. Sin §4 las cinco son las de hoy:
- en `cancelar_pedido_panel`, `chat:<id>` no es un medio y responde `CONSTANCIA_REQUERIDA` (el `datos()` de la primera falla con ese mensaje; la tercera espera `REEMBOLSO_POR_MENSAJE` y recibe `CONSTANCIA_REQUERIDA`);
- en las otras cuatro, `MOTIVO_INVALIDO`;
- `cancelar_por_clienta_panel` con WhatsApp no deja fila `CANCELAR_POR_CLIENTA` (`f` es `undefined`);
- la última ve `de0054: false` y `servicio: true` (hoy service_role ya la ejecuta).
Las de WhatsApp de `cancelar_pedido_panel` y de la devolución pasan.

- [ ] **Step 4: Escribir §4**

En `saskesita/supabase/migrations/0054_constancia_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, va este bloque, seguido de una línea en blanco. Cada función es la copia completa de su cuerpo de hoy (P6-2), con la misma firma (P6-1), con los cambios marcados `-- 0054:` (diseño 17.5 §4) y con los permisos de hoy más `service_role` en el `revoke` y en el `grant` (G5, 5.6). Las marcas que mira la guarda (`v_pv_viva`, `SALDO_INCOMPLETO_SOLO_PREVENTA`, `AVISO_ANTERIOR_AL_PEDIDO`, `coalesce(p_avisado_en, now())` y `ya_existia`) se quedan en los cuerpos nuevos: así la 0054 se puede correr dos veces.

```sql
-- ── §4 · Las cinco funciones
-- Cada una es la copia completa de su última versión (G1), con la misma firma y
-- los cambios marcados «-- 0054:». Se repiten los permisos de hoy: anon no,
-- authenticated sí y service_role sí (diseño 17.5).

-- cancelar_pedido_panel (de 0049_preventas_avisame.sql:3014-3354).
create or replace function public.cancelar_pedido_panel(
  p_pedido_id uuid,
  p_motivo text,
  p_destino text default 'ofrecer_eleccion',
  p_constancia jsonb default null,
  p_nota_interna text default null)  -- 0048: argumento nuevo
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped      record;
  v_b        record;
  v_causa    text := btrim(coalesce(p_motivo, ''));  -- 0048: código cerrado (era v_motivo, texto libre)
  v_etiqueta text;                                    -- 0048: lo que llega a la clienta
  v_nota_int text := nullif(btrim(coalesce(p_nota_interna, '')), '');  -- 0048
  v_en_camino boolean;                                -- 0048
  v_ex_fuera boolean;                                 -- 0048 (T10)
  v_admin    uuid;                                    -- 0048
  v_actual   int;                                     -- 0048
  v_reserv   int;                                     -- 0048
  v_libera   int;                                     -- 0048
  v_baja     int;                                     -- 0048
  v_c        jsonb := coalesce(p_constancia, '{}'::jsonb);
  v_nota     text := btrim(coalesce(p_constancia->>'nota', ''));
  v_ref      text := btrim(coalesce(p_constancia->>'referencia', ''));
  v_clabe    text := btrim(coalesce(p_constancia->>'clabe', ''));
  v_hoy      date := (now() at time zone 'America/Mexico_City')::date;
  v_fecha    date;
  v_eleccion boolean;
  v_comp     uuid;
  v_disp     timestamptz;
  v_medio    text;
  v_parcial  numeric;                                 -- 0048: llegó en rondas de «monto incompleto»
  v_pv_viva  boolean;                                 -- 0049 (T13, 2)
  v_chat     boolean := coalesce(p_constancia->>'medio', '') like 'chat:%';  -- 0054: el mensaje del chat
  v_msg_id   bigint;                                  -- 0054: su id
  v_msg_en   timestamptz;                             -- 0054: su hora
  v_const    jsonb;                                   -- 0054: la constancia que se guarda
  r          record;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0048: etiqueta fija por causa (D9); una causa desconocida no tiene etiqueta.
  v_etiqueta := case v_causa
    when 'danada_antes_envio' then 'Tu pieza se dañó o se perdió antes de enviártela.'
    when 'error_inventario'   then 'Tuvimos un error de inventario: la pieza ya no estaba disponible.'
    -- 0048 (T13): sin «elegiste el reembolso»; con ofrecer_eleccion ella elige después y
    -- con R = 0 (contra entrega sin cobro) no hay nada que reembolsar.
    when 'paquete_perdido'    then 'La paquetería perdió o dañó tu paquete y elegiste cancelar.'
    when 'paquete_regreso'    then 'Tu paquete regresó a la tienda y elegiste cancelar.'
  end;
  -- 0048: sustituye la regla de 5 a 500 caracteres del motivo libre; la nota interna, de 0 a 500.
  if v_etiqueta is null
     or p_destino is null
     or p_destino not in ('ofrecer_eleccion', 'reembolso', 'credito', 'fuera_del_sitio') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- 0048 (T13): la nota larga tiene su propio código (antes salía como MOTIVO_INVALIDO).
  if char_length(coalesce(v_nota_int, '')) > 500 then raise exception 'NOTA_INTERNA_LARGA'; end if;

  -- Locks (§3.6): los pagos pendientes y luego el pedido.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  select id, estado, metodo_pago,
         existencia_enviada_en, existencia_entregada_en,  -- 0048 (T10)
         creado_en                                        -- 0049 (B7-ter T1, D-a)
    into v_ped
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;
  -- Un entregado solo se cancela al recibir la devolución (T20, 3e).
  if v_ped.estado = 'entregado' then raise exception 'PEDIDO_ESTADO_NO_VALIDABLE'; end if;

  -- 0048 (T10): lo de existencia que ya salió en un mixto que espera la preventa (el criterio
  --       de cancelar_pedido, §2.2). Ya entregado, como un entregado: va por la devolución.
  v_ex_fuera := v_ped.existencia_enviada_en is not null
    and v_ped.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
    and exists (select 1 from public.pedido_items i
                 where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa);
  if v_ex_fuera and v_ped.existencia_entregada_en is not null then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;

  -- 0048: cada causa vale solo en su momento (T&C 9.1 antes del envío; 7.3 y 7.4 en camino).
  -- 0048 (T10): lo de existencia en camino también es «en camino».
  v_en_camino := v_ped.estado in ('enviado', 'en_reparto') or v_ex_fuera;
  if v_en_camino <> (v_causa in ('paquete_perdido', 'paquete_regreso')) then
    raise exception 'CAUSA_NO_APLICA';
  end if;
  -- 0048: en camino solo la administradora, aunque no haya nada pagado (R = 0).
  if v_en_camino and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048 (T18b; T&C 7.3 «tú eliges: reposición de la pieza […] o reembolso»): un paquete perdido que ya
  --       se repuso con otra pieza (reponer_pieza, §13) no se cancela también por «paquete perdido». Si la
  --       pieza nueva también se perdió, la salida es la compensación manual con su constancia
  --       (registrar_compensacion_manual, a propósito libre).
  -- 0049 (T13, 2): por ENVÍO, no por pedido. Solo bloquea si la reposición fue de piezas del envío
  --       que se da por perdido: con lo de existencia en camino (mixto que espera la preventa), esas
  --       piezas; con lo de existencia enviado aparte y la preventa viva, el paquete en camino es el
  --       de la preventa (sus piezas); si no, todas las piezas vivas. Antes, en un mixto cuya
  --       existencia se perdió y se repuso, perder después el paquete de la preventa daba
  --       REPOSICION_HECHA («Ese paquete ya se repuso»), que era falso.
  v_pv_viva := exists (select 1 from public.pedido_items i
                        where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null);
  if v_causa = 'paquete_perdido'
     and exists (select 1
                   from public.devoluciones dv
                   cross join lateral jsonb_array_elements(
                     case when jsonb_typeof(dv.reposicion_piezas) = 'array' then dv.reposicion_piezas
                          else '[]'::jsonb end) x
                   join public.pedido_items i on i.id = (x ->> 'item_id')::uuid
                  where dv.pedido_id = p_pedido_id and dv.tipo = 'paquete_perdido'
                    and dv.estado = 'repuesta'
                    and i.pedido_id = p_pedido_id and i.cancelado_en is null
                    and case when v_ex_fuera then not i.es_preventa
                             when v_ped.existencia_enviada_en is not null and v_pv_viva then i.es_preventa
                             else true end) then
    raise exception 'REPOSICION_HECHA';
  end if;
  -- 0049 (T13, 2; revisión; T&C 7.3 «la pieza nueva o el reembolso, no los dos»): con lo de existencia
  --       enviado aparte y la preventa viva, el paquete en camino es solo el de la preventa. Cancelar
  --       todo sería una caída total (_caida_total, _bolsa_caida) que devuelve también lo de existencia
  --       que la clienta ya tiene, va en camino o ya se le repuso (ya pasaba en la 0048 con lo de
  --       existencia entregado). Cancelar solo la preventa en camino aún no existe: se frena, y la
  --       salida es la reclamación del paquete de la preventa (reponer la pieza o
  --       registrar_compensacion_manual por lo de ella). Va después de REPOSICION_HECHA, que dice más.
  if v_en_camino and not v_ex_fuera and v_ped.existencia_enviada_en is not null and v_pv_viva
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa) then
    raise exception 'EXISTENCIA_YA_ENVIADA';
  end if;
  -- 0048 (T10): una revocación de lo de existencia solicitada se resuelve antes (recibirla
  --       compensa esas piezas; cancelado el pedido ya no se podría recibir ni cerrar).
  --       El candado del pedido (arriba) la serializa con solicitar_devolucion.
  if v_ex_fuera and exists (select 1 from public.devoluciones dv
                             where dv.pedido_id = p_pedido_id and dv.tipo = 'revocacion'
                               and dv.estado = 'solicitada') then
    raise exception 'DEVOLUCION_ABIERTA';
  end if;

  if exists (select 1
               from public.comprobantes c
               join public.pagos pg on pg.id = c.pago_id
              where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente'
                and c.estado_revision = 'en_revision') then
    raise exception 'COMPROBANTE_POR_REVISAR';
  end if;

  -- 0054: con un mensaje del chat («chat:<id>»), la base lo busca con la regla única (_constancia_chat)
  --       y la fecha es la del mensaje: una fecha escrita a mano no se acepta.
  if v_chat then
    select c.mensaje_id, c.creado_en into v_msg_id, v_msg_en
      from public._constancia_chat(p_pedido_id, p_constancia->>'medio') c;
    if v_msg_id is null or nullif(btrim(coalesce(v_c->>'fecha', '')), '') is not null then
      raise exception 'CONSTANCIA_CHAT_INVALIDA';
    end if;
  end if;

  -- 0048: la constancia (A.5, COH-21) se evalúa una vez; antes solo dentro del destino.
  begin
    -- 0049 (B7-quater T1, [8]): «Fecha del mensaje (vacío = hoy)»: con la constancia y la fecha nula, vacía
    --       o ausente, el día lo pone la base (hoy en la tienda, con su reloj), no el navegador ni Next.
    -- 0054: con mensaje, el día del mensaje en la tienda.
    v_fecha := case when v_chat then (v_msg_en at time zone 'America/Mexico_City')::date
                    else coalesce(nullif(btrim(v_c->>'fecha'), '')::date,
                                  case when p_constancia is not null then v_hoy end) end;
  exception when others then
    v_fecha := null;
  end;
  -- 0049 (B7-ter T1, D-a): lo que eligió la clienta no puede ser de antes del día de la compra
  --       (hora del Centro). Sin otro límite más fino: la dueña puede registrar tarde lo que pasó.
  if v_fecha is not null and v_fecha < (v_ped.creado_en at time zone 'America/Mexico_City')::date then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;
  -- 0054: con mensaje no se pregunta por el teléfono: el mensaje ya es de la conversación del pedido.
  v_eleccion := ((coalesce(v_c->>'medio', '') in ('whatsapp', 'correo')
                  and v_c->'telefono_coincide' = 'true'::jsonb) or v_chat)
    and v_fecha is not null and v_fecha <= v_hoy
    and char_length(v_nota) between 5 and 500;
  -- 0054: la constancia que se guarda en la bitácora y en la compensación (diseño 17.3).
  v_const := case when v_chat
    then jsonb_build_object('medio', 'chat', 'mensaje_id', v_msg_id, 'mensaje_en', v_msg_en,
                            'fecha', v_fecha, 'nota', v_nota)
    else jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                            'telefono_coincide', true, 'nota', v_nota) end;
  -- 0048: en camino se cancela solo con lo que eligió la clienta (7.3 reembolso, 7.4 cancelar).
  if v_en_camino and not v_eleccion then
    raise exception 'CONSTANCIA_REQUERIDA';
  end if;

  -- 0048: lo que ya transfirió la clienta en un pago sin aprobar, según la regla
  -- única de «lo que falta» (src/lib/mi-pedido/reglas.ts, rondaConFaltante): por
  -- pago, la ronda rechazada más reciente con faltante; de ella, lo que llegó.
  -- 0048 (T14): la cuenta vive en _recibido_sin_registrar (§10.1: comprobantes.recibido,
  -- fijado al rechazar); va a la bitácora.
  v_parcial := public._recibido_sin_registrar(p_pedido_id);

  -- Bp de la caída total (ofertas de retraso sin efecto y sin lo que retuvo L2).
  -- 0048 (T14): R ya trae lo recibido de un pago incompleto (_bolsa, §5.1).
  select * into v_b from public._bolsa_caida(p_pedido_id);
  -- 0048: con dinero recibido (también el de un pago incompleto), solo la administradora.
  if (v_b.r > 0 or v_parcial > 0) and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select public.reembolso_por(p) into v_medio from public.pedidos p where p.id = p_pedido_id;  -- D12

  -- LFPC 92 (A.5, COH-21): reembolso o saldo a favor solo con la elección de la
  -- clienta registrada; sin ella, el único destino es ofrecer_eleccion.
  if v_b.bp > 0 and p_destino <> 'ofrecer_eleccion' then
    -- 0048: v_fecha y v_eleccion ya se calcularon arriba.
    -- 0054: con un mensaje no se registra una cuenta (CLABE): ella la pone en «Mi pedido» (diseño 17.3).
    if v_chat and p_destino = 'reembolso' and v_medio <> 'mercadopago' then
      raise exception 'REEMBOLSO_POR_MENSAJE';
    end if;
    if (p_destino = 'credito' and not v_eleccion)
       or (p_destino = 'reembolso'
           and not (v_eleccion
                    and (v_medio = 'mercadopago'  -- D12: se devuelve por Mercado Pago, sin CLABE
                         or (public._clabe_valida(v_clabe)
                             and char_length(btrim(coalesce(v_c->>'titular', ''))) between 3 and 120
                             and char_length(btrim(coalesce(v_c->>'banco', ''))) between 2 and 60))))
       or (p_destino = 'fuera_del_sitio'
           and not (char_length(v_nota) between 5 and 500 and char_length(v_ref) between 3 and 120)) then
      raise exception 'CONSTANCIA_REQUERIDA';
    end if;
  end if;

  -- Contra entrega de legado ya en logística y sin cobrar (#1005): cancelar_pedido
  -- solo libera la reserva en estados abiertos, así que se libera aquí.
  if v_ped.metodo_pago = 'contra_entrega'
     and v_ped.estado in ('en_preparacion', 'enviado', 'en_reparto')
     and not exists (select 1 from public.pagos
                      where pedido_id = p_pedido_id and estado = 'aprobado') then
    select ua.id into v_admin  -- 0048: quién dio la baja (bitácora del inventario)
      from public.usuarios_admin ua
     where ua.auth_user_id = (select auth.uid())
     limit 1;
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      -- 0048: se lee y se bloquea la fila (era perform … for update).
      select stock_actual, stock_reservado into v_actual, v_reserv
        from public.inventario where variante_id = r.variante_id for update;
      if not found then continue; end if;
      v_libera := least(r.cantidad, v_reserv);  -- igual que greatest(0, stock_reservado - cantidad)
      -- 0048 (T2 §3): en camino la pieza está fuera; deja de contar hasta que vuelva.
      -- Nunca por debajo de lo que sigue apartado para otros (chk de la 0017).
      v_baja := case when v_en_camino
                     then least(r.cantidad, v_actual - (v_reserv - v_libera)) else 0 end;
      update public.inventario
         set stock_reservado = v_reserv - v_libera,
             stock_actual = v_actual - v_baja,  -- 0048
             actualizado_en = now()
       where variante_id = r.variante_id;
      if v_baja > 0 then  -- 0048: la bitácora guarda lo aplicado
        insert into public.movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
        values (r.variante_id, -v_baja, 'ajuste', v_admin, p_pedido_id, 'en_camino_cancelado');
      end if;
    end loop;
  end if;

  perform public._caida_total(p_pedido_id, 'panel', v_etiqueta);  -- 0048: la etiqueta fija, no el texto libre

  -- 0048: la causa y la nota interna quedan en la bitácora; la nota nunca llega a la clienta.
  -- También la constancia de lo que eligió la clienta (D10; en camino siempre la hay) y lo
  -- que llegó en rondas de «monto incompleto» (0048, T14: la compensación ya lo incluye).
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'CANCELAR_PANEL',
          jsonb_build_object('estado', v_ped.estado),
          jsonb_build_object('causa', v_causa, 'nota_interna', v_nota_int,
                             'destino', case when v_b.bp > 0 then p_destino end)
          || case when v_eleccion
                  then jsonb_build_object('constancia', v_const)  -- 0054: v_const
                  else '{}'::jsonb end
          || case when v_parcial > 0
                  then jsonb_build_object('recibido_sin_registrar', v_parcial)
                  else '{}'::jsonb end);

  if v_b.bp > 0 then
    -- Total (§9.6): monto_de_pago = Bp; el saldo aplicado ya lo devolvió la caída.
    v_comp := public._crear_compensacion(
      p_pedido_id, 'cancelacion_con_pago',
      case when v_ped.metodo_pago = 'contra_entrega'
           then array['reembolso', 'credito', 'efectivo']
           else array['reembolso', 'credito'] end,
      v_b.bp, 0, null, null, 'esperando_eleccion', v_etiqueta);  -- 0048: etiqueta

    if p_destino = 'ofrecer_eleccion' then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp,
                           'causa_cancelacion', v_causa),  -- 0048: para la línea de T&C 9.4
        'comp_of:' || v_comp, now() + interval '7 days');

    elsif p_destino = 'credito' then
      update public.compensaciones
         set opcion_elegida = 'credito', monto_credito = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             constancia = v_const  -- 0054: v_const
       where id = v_comp;
      perform public._emitir_credito(v_comp);
      -- Quien llama a _emitir_credito encola el aviso (regla del mapa §3.2, como _aplicar_eleccion de 3e).
      -- 0049 (B7-bis T1, 2; el comentario decía que su aviso era compensacion_ofrecida): invitada →
      -- credito_pendiente_cuenta. Esa compensacion_ofrecida no sale: la premisa (0047 §6) solo la deja
      -- salir con la compensación en esperando_eleccion. Su único correo es «Cancelamos tu pedido»
      -- (cancelado, de _caida_total), que ya dice cómo reclamarlo en «Mi pedido» (componer.ts).
      if (select estado from public.compensaciones where id = v_comp) = 'credito_emitido' then
        perform public._encolar_aviso(p_pedido_id, 'credito_emitido', 'clienta',
          jsonb_build_object('compensacion_id', v_comp,
                             'causa_cancelacion', v_causa),  -- 0048: para la línea de la bonificación
          'credito_emitido:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
          now() + interval '7 days');
      else
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
          jsonb_build_object('compensacion_id', v_comp,
                             'causa_cancelacion', v_causa),  -- 0048
          'comp_of:' || v_comp, now() + interval '7 days');
      end if;

    elsif p_destino = 'reembolso' then
      v_disp := now() + interval '24 hours';
      update public.compensaciones
         set estado = 'por_transferir', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             medio_devolucion = v_medio,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             constancia = v_const,  -- 0054: v_const
             disponible_desde = v_disp,
             transferir_antes_de = public._mas_dias_habiles(
               v_disp, public._plazo('reembolso_dias_habiles')::int, true)
       where id = v_comp;
      if v_medio = 'transferencia' then
        insert into public.compensacion_cuentas(compensacion_id, clabe, clabe_ultimos4, titular, banco)
        values (v_comp, v_clabe, right(v_clabe, 4), btrim(v_c->>'titular'), btrim(v_c->>'banco'));
      end if;
      perform public._encolar_aviso(p_pedido_id, 'reembolso_registrado', 'clienta',
        jsonb_build_object('compensacion_id', v_comp,
                           'causa_cancelacion', v_causa),  -- 0048: para la línea de la bonificación
        'reembolso_registrado:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
        now() + interval '7 days');

    else -- fuera_del_sitio: la dueña ya le devolvió por fuera.
      update public.compensaciones
         set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             transferido_en = now(), transferido_por = auth.uid(),
             referencia = v_ref, nota = v_etiqueta || ' · ' || v_nota  -- 0048: etiqueta
       where id = v_comp;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', v_comp,
                            'destino', case when v_b.bp > 0 then p_destino end);
end;
$$;
revoke all on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) to authenticated, service_role;

-- cancelar_solo_preventa_panel (de 0049_preventas_avisame.sql:3918-4069).
create or replace function public.cancelar_solo_preventa_panel(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean, p_nota text,
  p_monto_recibido numeric default null, p_referencia text default null, p_fecha_transferencia date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v         public.pedidos;
  v_items   uuid[];
  v_const   jsonb;
  v_pago    uuid;
  v_ronda   uuid[];
  v_res     jsonb;
  v_comp    uuid;
  v_momento text;
  v_chat    boolean := coalesce(p_origen, '') like 'chat:%';  -- 0054: el mensaje del chat
  v_msg_id  bigint;                                           -- 0054: su id
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0054: «chat:<id>» es un mensaje del chat de la tienda web.
  if not v_chat and (p_origen is null or p_origen not in ('correo', 'whatsapp')) then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  if v_chat then
    -- 0054: la hora la pone el mensaje y no se pregunta por el teléfono.
    if p_avisado_en is not null then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_CHAT_INVALIDA');
    end if;
  else
    -- 0049 (B7-quater T1, [7]): «Cuándo avisó (vacío = ahora)»: nulo es ahora, con el reloj de la base (el
    --       de la computadora de la dueña, adelantado, daba AVISO_FUTURO).
    p_avisado_en := coalesce(p_avisado_en, now());
    if p_avisado_en is null or p_avisado_en > now() then
      return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
    end if;
    if not coalesce(p_telefono_coincide, false) then
      return jsonb_build_object('ok', false, 'error', 'TELEFONO_NO_COINCIDE');
    end if;
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;

  -- Candados (§3.1): todos los pagos del pedido, por id, y luego el pedido.
  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0054: la base busca el mensaje con la regla única (_constancia_chat); su hora es la del aviso.
  if v_chat then
    select c.mensaje_id, c.creado_en into v_msg_id, p_avisado_en
      from public._constancia_chat(v.id, p_origen) c;
    if v_msg_id is null then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_CHAT_INVALIDA');
    end if;
  end if;
  -- 0049 (B6 T10, 2): la fecha del aviso decide FUERA_DE_PLAZO y queda como fecha de cancelación; no
  -- puede ser anterior a la compra. Por minuto: el panel la manda sin segundos («Cuándo avisó»).
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    return jsonb_build_object('ok', false, 'error', 'AVISO_ANTERIOR_AL_PEDIDO');
  end if;

  select array_agg(i.id order by i.id) into v_items
    from public.pedido_items i
   where i.pedido_id = v.id and i.es_preventa and i.cancelado_en is null;
  if v_items is null then
    -- Idempotente: la preventa ya se canceló por la clienta.
    select array_agg(i.id order by i.id) into v_items
      from public.pedido_items i
     where i.pedido_id = v.id and i.es_preventa and i.cancelacion_causa = 'revocacion';
    v_res := public._cancelacion_ya_hecha(v.id, coalesce(v_items, '{}'));
    if v_res is not null then
      return v_res;
    end if;
    return jsonb_build_object('ok', false, 'error',
             case when v.estado = 'cancelado' then 'PEDIDO_CERRADO' else 'SOLO_PREVENTA_CANCELABLE' end);
  end if;
  -- 0049 (B6 T10, 3): sin lo de existencia vivo no queda nada que la clienta conserve: no es cancelar solo
  -- la preventa sino todo el pedido (antes se cancelaba todo y se anotaba como CANCELAR_SOLO_PREVENTA).
  if not exists (select 1 from public.pedido_items i
                  where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
    return jsonb_build_object('ok', false, 'error', 'SIN_EXISTENCIA_VIVA');
  end if;

  -- 0054: con mensaje, su id y su hora, sin teléfono (diseño 17.3).
  v_const := case when v_chat
    then jsonb_build_object('medio', 'chat', 'mensaje_id', v_msg_id, 'fecha', p_avisado_en,
                            'nota', btrim(p_nota), 'registrado_por', auth.uid())
    else jsonb_build_object('medio', p_origen, 'fecha', p_avisado_en, 'telefono_coincide', true,
                            'nota', btrim(p_nota), 'registrado_por', auth.uid()) end;

  select g.id into v_pago
    from public.pagos g
   where g.pedido_id = v.id and g.concepto = 'saldo' and g.estado = 'pendiente'
     and exists (select 1 from public.comprobantes c where c.pago_id = g.id and c.estado_revision = 'en_revision')
   order by g.creado_en desc
   limit 1;

  if v_pago is not null and v.existencia_enviada_en is not null
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
    -- «mientras revisamos un comprobante, escríbenos» (8.2): se registra lo que llegó y se cancela solo la
    -- preventa. Registrar dinero es de la administradora, como «Registrar el pago y compensar».
    v_momento := 'comprobante_en_revision';
    if not public.es_personal('{administradora}') then
      raise exception 'ROL_INSUFICIENTE';
    end if;
    -- 0049 (T14, revisión): si llegó menos que el saldo, aprobar_revision diría solo MONTO_INSUFICIENTE.
    -- El mensaje dice la salida: rechazar la ronda por lo que falta y luego cancelar solo la preventa
    -- (sin comprobante en revisión; lo que llegó se le devuelve con lo demás, _compensar_recibido).
    if p_monto_recibido is not null
       and round(p_monto_recibido, 2) < (select g.monto from public.pagos g where g.id = v_pago) then
      return jsonb_build_object('ok', false, 'error', 'SALDO_INCOMPLETO_SOLO_PREVENTA');
    end if;
    select array_agg(c.id order by c.id) into v_ronda
      from public.comprobantes c
     where c.pago_id = v_pago and c.estado_revision = 'en_revision';
    perform set_config('saskesita.solo_preventa', jsonb_build_object('pedido_id', v.id)::text, true);
    -- 0049 (B7-quater T1, [8]): «Fecha de la transferencia (vacío = hoy)»: nula es hoy en la tienda, con
    --       el reloj de la base (antes la ponía el servidor de Next, unos segundos delante de la base).
    v_res := public.aprobar_revision(v_pago, v_ronda, p_monto_recibido, p_referencia,
                                     'registrar_y_compensar',
                                     coalesce(p_fecha_transferencia, (now() at time zone 'America/Mexico_City')::date));
    perform set_config('saskesita.solo_preventa', '', true);
    if not coalesce((v_res ->> 'solo_preventa')::boolean, false) then
      -- No fue la cancelación de solo la preventa: se deshace todo.
      raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
    end if;
  elsif exists (select 1
                  from public.comprobantes c
                  join public.pagos pg on pg.id = c.pago_id
                 where pg.pedido_id = v.id and pg.estado = 'pendiente' and c.estado_revision = 'en_revision') then
    return jsonb_build_object('ok', false, 'error', 'COMPROBANTE_POR_REVISAR');
  else
    v_momento := case when v.estado in ('enviado', 'en_reparto') then 'paquete_regreso'
                      when v.estado in ('pagado', 'en_preparacion') then 'saldo_aprobado'
                      else 'antes_del_saldo' end;
    -- 0049 (T14, revisión): la marca le dice a _cancelacion_clienta que es esta acción (7.4, en camino).
    perform set_config('saskesita.solo_preventa', jsonb_build_object('pedido_id', v.id)::text, true);
    v_res := public._cancelacion_clienta(v.id, p_avisado_en, v_items, v_const);
    perform set_config('saskesita.solo_preventa', '', true);
    if not coalesce((v_res ->> 'ok')::boolean, false) then
      return v_res;
    end if;
  end if;

  -- «Tu cancelación cuenta desde que nos avisas» (8.2); la constancia, en la compensación y en la bitácora.
  update public.pedido_items set cancelado_en = least(p_avisado_en, now())
   where id = any (v_items) and cancelacion_causa = 'revocacion';
  v_comp := nullif(v_res ->> 'compensacion_id', '')::uuid;
  if v_comp is not null then
    update public.compensaciones set constancia = v_const where id = v_comp;
  end if;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', v.id, 'CANCELAR_SOLO_PREVENTA',
          jsonb_build_object('estado', v.estado),
          jsonb_build_object('momento', v_momento, 'renglones', to_jsonb(v_items),
                             'compensacion_id', v_comp, 'constancia', v_const)
          -- 0049 (T14, revisión): la guía del paquete que regresa (7.4). La del pedido pasa a ser la de lo
          -- de existencia, que la clienta conserva; «Paquetes por volver» lee esta (paquetes_por_volver).
          || case when v_momento = 'paquete_regreso'
                  then jsonb_strip_nulls(jsonb_build_object('guia_regreso', v.guia_tracking)) else '{}'::jsonb end);

  return v_res || jsonb_build_object('solo_preventa', true);
end;
$$;
revoke all on function public.cancelar_solo_preventa_panel(uuid, text, timestamptz, boolean, text, numeric, text, date)
  from public, anon, authenticated, service_role;
grant execute on function public.cancelar_solo_preventa_panel(uuid, text, timestamptz, boolean, text, numeric, text, date)
  to authenticated, service_role;

-- cancelar_por_clienta_panel (de 0049_preventas_avisame.sql:4074-4128).
create or replace function public.cancelar_por_clienta_panel(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean,
  p_nota text, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      public.pedidos;
  v_prev jsonb;
  v_chat   boolean := coalesce(p_origen, '') like 'chat:%';  -- 0054: el mensaje del chat
  v_msg_id bigint;                                          -- 0054: su id
  v_const  jsonb;                                           -- 0054: la constancia que se guarda
  v_res    jsonb;                                           -- 0054
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0054: «chat:<id>» es un mensaje del chat de la tienda web.
  if not v_chat and (p_origen is null or p_origen not in ('correo', 'whatsapp')) then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  if v_chat then
    -- 0054: la hora la pone el mensaje y no se pregunta por el teléfono.
    if p_avisado_en is not null then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_CHAT_INVALIDA');
    end if;
  else
    -- 0049 (B7-quater T1, [7]): «Cuándo avisó (vacío = ahora)»: nulo es ahora, con el reloj de la base (el
    --       de la computadora de la dueña, adelantado, daba AVISO_FUTURO).
    p_avisado_en := coalesce(p_avisado_en, now());
    if p_avisado_en is null or p_avisado_en > now() then
      return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
    end if;
    if not coalesce(p_telefono_coincide, false) then
      return jsonb_build_object('ok', false, 'error', 'TELEFONO_NO_COINCIDE');
    end if;
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  p_item_ids := nullif(p_item_ids, '{}');

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0054: la base busca el mensaje con la regla única (_constancia_chat); su hora es la del aviso.
  if v_chat then
    select c.mensaje_id, c.creado_en into v_msg_id, p_avisado_en
      from public._constancia_chat(v.id, p_origen) c;
    if v_msg_id is null then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_CHAT_INVALIDA');
    end if;
  end if;
  -- 0049 (B6 T10, 2): la fecha del aviso decide el plazo (FUERA_DE_PLAZO) y queda como fecha de
  -- cancelación; no puede ser anterior a la compra. Por minuto: el panel la manda sin segundos.
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    return jsonb_build_object('ok', false, 'error', 'AVISO_ANTERIOR_AL_PEDIDO');
  end if;
  v_prev := public._cancelacion_ya_hecha(v.id, p_item_ids);
  if v_prev is not null then
    return v_prev;
  end if;

  -- 0054: con mensaje, su id y su hora, sin teléfono (diseño 17.3).
  v_const := case when v_chat
    then jsonb_build_object('medio', 'chat', 'mensaje_id', v_msg_id, 'fecha', p_avisado_en,
                            'nota', btrim(p_nota), 'registrado_por', auth.uid())
    else jsonb_build_object('medio', p_origen, 'fecha', p_avisado_en, 'telefono_coincide', true,
                            'nota', btrim(p_nota), 'registrado_por', auth.uid()) end;
  v_res := public._cancelacion_clienta(v.id, p_avisado_en, p_item_ids, v_const);
  -- 0054: su propia fila en la bitácora, con cualquier medio (diseño 17.1 y 17.5). Repetida no llega
  --       aquí: _cancelacion_ya_hecha responde antes. actor_auth_uid lo pone la tabla.
  if coalesce((v_res ->> 'ok')::boolean, false) then
    insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
    values ('pedidos', v.id, 'CANCELAR_POR_CLIENTA', jsonb_build_object('estado', v.estado),
            jsonb_build_object('renglones', to_jsonb(p_item_ids),
                               'compensacion_id', v_res -> 'compensacion_id', 'constancia', v_const));
  end if;
  return v_res;
end;
$$;
revoke all on function public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[])
  to authenticated, service_role;

-- enviar_existencia_mixto (de 0049_preventas_avisame.sql:4136-4169).
create or replace function public.enviar_existencia_mixto(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
  v_chat   boolean := coalesce(p_origen, '') like 'chat:%';  -- 0054: el mensaje del chat
  v_msg_id bigint;                                          -- 0054: su id
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0054: «chat:<id>» es un mensaje del chat de la tienda web.
  if (not v_chat and (p_origen is null or p_origen not in ('correo', 'whatsapp')))
     or char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_chat then
    -- 0054: la hora la pone el mensaje, que la base busca con la regla única (_constancia_chat).
    if p_avisado_en is not null then
      raise exception 'CONSTANCIA_CHAT_INVALIDA';
    end if;
    select c.mensaje_id, c.creado_en into v_msg_id, p_avisado_en
      from public._constancia_chat(p_pedido_id, p_origen) c;
    if v_msg_id is null then
      raise exception 'CONSTANCIA_CHAT_INVALIDA';
    end if;
  else
    -- 0049 (B7-quater T1, [7]): «Cuándo lo pidió (vacío = ahora)»: nulo es ahora, con el reloj de la base
    --       (el de la computadora de la dueña, adelantado, daba AVISO_FUTURO).
    p_avisado_en := coalesce(p_avisado_en, now());
    if p_avisado_en is null or p_avisado_en > now() then
      raise exception 'AVISO_FUTURO';
    end if;
  end if;
  v_res := public._crear_cargo_envio_extra(p_pedido_id);
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, actor_auth_uid)
  values ('pedidos', p_pedido_id, 'PEDIR_ENVIO_EXISTENCIA', null,
          jsonb_build_object('origen', case when v_chat then 'chat' else p_origen end,  -- 0054: el medio
                             'avisado_en', p_avisado_en, 'nota', btrim(p_nota),
                             'pago_id', v_res ->> 'pago_id')
          || case when v_chat then jsonb_build_object('mensaje_id', v_msg_id) else '{}'::jsonb end,  -- 0054
          auth.uid());
  return v_res;
end;
$$;
revoke all on function public.enviar_existencia_mixto(uuid, text, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.enviar_existencia_mixto(uuid, text, timestamptz, text) to authenticated, service_role;

-- registrar_devolucion_panel (de 0048_postventa_dinero.sql:1578-1681).
create or replace function public.registrar_devolucion_panel(
  p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)
returns jsonb  -- 0048 (B7-ter T1, D-b): era uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.pedidos;
  v_dev    uuid;
  v_espera boolean;  -- 0048 (T10)
  v_exist  uuid[];   -- 0048 (T10)
  v_chat   boolean := coalesce(p_origen, '') like 'chat:%';  -- 0054: el mensaje del chat
  v_msg_id bigint;                                          -- 0054: su id
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0054: «chat:<id>» es un mensaje del chat de la tienda web.
  if p_tipo is null or p_tipo not in ('revocacion', 'defecto', 'faltante', 'distinto', 'paquete_perdido')
     or (not v_chat and (p_origen is null or p_origen not in ('correo', 'whatsapp'))) then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_chat then
    -- 0054: la hora la pone el mensaje.
    if p_avisado_en is not null then
      raise exception 'CONSTANCIA_CHAT_INVALIDA';
    end if;
  elsif p_avisado_en is null or p_avisado_en > now() then
    raise exception 'AVISO_FUTURO';
  end if;
  p_item_ids := nullif(p_item_ids, '{}');

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0054: la base busca el mensaje con la regla única (_constancia_chat); su hora es la del aviso.
  --       El mismo mensaje da la misma avisado_en: repetirlo responde ya_existia.
  if v_chat then
    select c.mensaje_id, c.creado_en into v_msg_id, p_avisado_en
      from public._constancia_chat(v.id, p_origen) c;
    if v_msg_id is null then
      raise exception 'CONSTANCIA_CHAT_INVALIDA';
    end if;
  end if;
  -- 0048 (revisión de B7-ter T1, D-a): la hora del mensaje decide FUERA_DE_PLAZO (abajo); una anterior
  -- al minuto de la compra es un error de captura. Sin otro límite más fino.
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;
  -- 0048 (T10): el mismo criterio de §4.5.
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if v.estado not in ('enviado', 'en_reparto', 'entregado') and not v_espera then
    if v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and i.es_preventa)
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
      raise exception 'EXISTENCIA_NO_ENVIADA';  -- 0048 (T10)
    end if;
    raise exception 'PEDIDO_CERRADO';
  end if;

  select id into v_dev
    from public.devoluciones
   where pedido_id = v.id and estado <> 'rechazada'
     and ((tipo = p_tipo and avisado_en = p_avisado_en)
          or (p_tipo = 'revocacion' and tipo = 'revocacion' and estado in ('solicitada', 'recibida')))
   order by solicitada_en desc
   limit 1;
  if found then
    return jsonb_build_object('devolucion_id', v_dev, 'ya_existia', true);  -- 0048 (B7-ter T1, D-b)
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  -- 0048 (T10): esperando la preventa, solo lo de existencia; sin piezas elegidas, todo eso.
  if v_espera then
    select coalesce(array_agg(i.id order by i.id), '{}') into v_exist
      from public.pedido_items i
     where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa;
    if cardinality(v_exist) = 0 or (p_item_ids is not null and not (p_item_ids <@ v_exist)) then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
    p_item_ids := coalesce(p_item_ids, v_exist);
  end if;
  -- 0048 (T10): esperando la preventa, la ventana corre desde existencia_entregada_en (D12).
  if p_tipo = 'revocacion'
     and ((not v_espera and v.entregado_en is not null
           and p_avisado_en > public._devolver_hasta(v.entregado_en))
          or (v_espera and v.existencia_entregada_en is not null
              and p_avisado_en > public._devolver_hasta(v.existencia_entregada_en))) then
    raise exception 'FUERA_DE_PLAZO';
  end if;

  v_dev := gen_random_uuid();
  insert into public.devoluciones (id, pedido_id, tipo, pedido_item_ids, solicitada_en, avisado_en,
                                   origen_aviso, responder_antes_de, nota, evidencias, creado_por,
                                   mensaje_id)  -- 0054
  values (v_dev, v.id, p_tipo, p_item_ids, p_avisado_en, p_avisado_en,
          case when v_chat then 'chat' else p_origen end,  -- 0054: el medio
          case when p_tipo <> 'revocacion' then p_avisado_en + interval '15 days' end,
          case when p_tipo = 'revocacion' then nullif(btrim(coalesce(p_nota, '')), '') end,
          case when p_tipo <> 'revocacion' then nullif(btrim(coalesce(p_nota, '')), '') end,
          auth.uid(), v_msg_id);  -- 0054: el mensaje

  if p_tipo = 'revocacion' then
    perform public._encolar_aviso(v.id, 'devolucion_solicitada', 'clienta',
      jsonb_build_object('devolucion_id', v_dev), 'devolucion_solicitada:' || v_dev, now() + interval '7 days');
  end if;
  return jsonb_build_object('devolucion_id', v_dev, 'ya_existia', false);  -- 0048 (B7-ter T1, D-b)
end;
$$;
revoke all on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  to authenticated, service_role;
```

- [ ] **Step 5: Aplicarla dos veces seguidas**

Run:
```bash
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0054_constancia_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0054_constancia_chat.sql
```
Expected: las dos sin `ERROR`. Si la segunda dice `GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena`, a un cuerpo nuevo se le cayó una de las cinco marcas: se regresa al cuerpo de hoy y se vuelve a aplicar el cambio.

- [ ] **Step 6: Correr las pruebas y verlas pasar**

Run: `npx vitest run --project integracion tests/integracion/constancia-chat.test.ts`
Expected: PASS, 31 pruebas (16 de la T1 y 15 de esta).

Run: `npx vitest run --project integracion tests/integracion/cancelar-por-clienta-panel.test.ts tests/integracion/cancelar-solo-preventa-tyc.test.ts tests/integracion/mixto-atrasado.test.ts tests/integracion/devoluciones.test.ts`
Expected: PASS, sin cambios: con correo o WhatsApp las cinco hacen lo mismo que antes.

Run: `npx vitest run --project rls tests/rls/pedido-y-pago-0036.test.ts tests/rls/preventas-3d.test.ts tests/rls/constancia-chat.test.ts`
Expected: PASS: las firmas y los permisos de hoy siguen (diseño 17.2).

Los md5 del archivo final (los usa la T5, G27):
```bash
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -A -t -F '|' -c "select p.proname, md5(p.prosrc) from pg_proc p where p.oid in (to_regprocedure('public._mensajes_constancia(uuid)'), to_regprocedure('public._constancia_chat(uuid,text)'), to_regprocedure('public.mensajes_para_constancia_panel(uuid,integer)'), to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)'), to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)'), to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])'), to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)'), to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')) order by 1"
```
Expected, con el SQL de este plan copiado tal cual:
```
_constancia_chat|438beb493999e2ee38104ecc5b5815e2
_mensajes_constancia|b3ee2cb3908a0bfee114a79cb299e7d3
cancelar_pedido_panel|f28ee97cc8fdcf66a251f5ff2ee2715a
cancelar_por_clienta_panel|0b29f47a0a5caf691e9dcede82118ad5
cancelar_solo_preventa_panel|09a87035cd4361cf564df89a06e59d6b
enviar_existencia_mixto|5237e134dc25573f11b92e4985d2ce28
mensajes_para_constancia_panel|9bb7c56b268abb77c3c1aa0f7c3c98bf
registrar_devolucion_panel|ccb665527e30df14f5c4d7cbd0f47a63
```
Si alguno sale distinto (un espacio o un comentario dentro de `$$` cambió), se anota el que da la base: la T5 usa los del archivo final (G27).

- [ ] **Step 7: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0054_constancia_chat.sql saskesita/src/lib/errores/codigos.ts saskesita/tests/unit/errores-codigos.test.ts saskesita/tests/integracion/constancia-chat.test.ts
git commit -m "$(cat <<'MSG'
feat(0054): las cinco funciones de dinero aceptan el mensaje como constancia

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 3: `reversa-0054.sql`, `sin0054` y su prueba

**Files:**
- Create: `saskesita/supabase/reversa/reversa-0054.sql` (G12)
- Create: `saskesita/tests/integracion/reversa-0054.test.ts`
- Modify: `saskesita/tests/helpers/reversas.ts`. Anclas (las deja P2·T5, 5.12):
  - el comentario `/** Lo que va encima de la 0053. P6·T3 cambia este cuerpo por `await sin0054(c);`. */`: `sin0054` va inmediatamente antes;
  - el cuerpo de `async function antesDe0053(c: Client): Promise<void> {`, de su primera línea (`  const { rows } = await c.query<{ con0054: boolean }>(`) a la línea `  if (rows[0].con0054) throw new Error("antesDe0053: la 0054 está aplicada y sin0054 todavía no existe");`.
- Modify (test): `saskesita/tests/integracion/reversa-0053.test.ts` (lo crea P2·T5). Anclas: `import { sin0053 } from "../helpers/reversas";`, las dos líneas `      await c.query("set local lock_timeout = '5s'");` (en «ida, vuelta…» y en «con datos…») y las dos últimas pruebas, de `  it("se niega con la 0054 puesta: «Primero la reversa de la 0054»", async () => {` al `  }, 120_000);` de «sin0053 la quita…». Con la 0054 aplicada, `reversa-0053.sql` se niega (está bien) y el `create function public._constancia_chat` de mentira choca con la de verdad: sin este cambio el archivo falla (contrato, sección 3, regla 1).
- Modify (test): `saskesita/tests/integracion/runbook-0053.test.ts` (lo crea P2·T7). Anclas: `import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";` y `const reversa = (c: Client) => errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));`. Sus dos pruebas «tras la reversa» corren `reversa-0053.sql` y, con la 0054 puesta, fallarían por la misma razón.

**Interfaces:**
- Consumes: los rangos de P6-2 en `0049_preventas_avisame.sql` y `0048_postventa_dinero.sql`; `leerSql` y `sinTransaccion` (`tests/helpers/encendido-bd.ts:45`, `:49`); `errorSql`, `enTransaccion`, `comoUsuario` y `comoPostgres` (`tests/helpers/pedido-confiable.ts:56`, `:37`, `:73`, `:89`); `sembrarConversacion` y `sembrarMensaje` (P1·T1); `pedir`, `pagar`, `entregar`, `datos` y `hoyCentro` (`tests/helpers/compensaciones.ts`).
- Produces: `reversa-0054.sql`; `export async function sin0054(c: Client): Promise<void>` (5.12, D24); `antesDe0053` llama a `sin0054` (P6-4). La comparación de «los medios de hoy con y sin la 0054» del diseño 17.8 vive en esta prueba (ver «Notas para quien ejecuta»).

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/integracion/reversa-0054.test.ts`:

```ts
/**
 * Parte 6 (0054) · reversa-0054.sql deja la base como estaba antes de la 0054 (diseño 16.11 y 17.8):
 * - las cinco funciones de dinero vuelven a sus cuerpos de la 0048 y la 0049 (md5 de 5.6), con sus permisos;
 * - se van _mensajes_constancia, _constancia_chat y mensajes_para_constancia_panel;
 * - sin devoluciones «chat», se van devoluciones_mensaje_chat_check y mensaje_id y el CHECK de origen_aviso
 *   vuelve a tres valores; con alguna, esas dos cosas se quedan (inofensivo: las funciones de antes no la usan).
 * Ciclo: reversa → H0 dos veces; 0054 → H1 dos veces; reversa → H0. Y con correo o WhatsApp, las cinco dejan lo
 * mismo con la 0054 que sin ella, salvo la fila CANCELAR_POR_CLIENTA (17.8). Corre DENTRO de una transacción que
 * se deshace y redefine funciones, así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0054.test.ts
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarMensaje } from "../helpers/chat";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { datos, entregar, hoyCentro, pagar, pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { sin0054 } from "../helpers/reversas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const A0054 = "supabase/migrations/0054_constancia_chat.sql";
const A0049 = "supabase/migrations/0049_preventas_avisame.sql";
const A0048 = "supabase/migrations/0048_postventa_dinero.sql";
const REVERSA = "supabase/reversa/reversa-0054.sql";

const CINCO = [
  "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)",
  "public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)",
  "public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])",
  "public.enviar_existencia_mixto(uuid,text,timestamptz,text)",
  "public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)",
];
const NUEVAS = [
  "public._mensajes_constancia(uuid)",
  "public._constancia_chat(uuid,text)",
  "public.mensajes_para_constancia_panel(uuid,integer)",
];
/** md5(prosrc) de las cinco antes de la 0054 (5.6). */
const ANTES = {
  cancelar_pedido_panel: "baf429901d27ce3b5f27eac218d706f9",
  cancelar_por_clienta_panel: "cbefb689d9f067ba25fc30765ca144c5",
  cancelar_solo_preventa_panel: "2948e30383f62915bf4b82fbd408b658",
  enviar_existencia_mixto: "cb0a42208a0d8b71820e4a419511c673",
  registrar_devolucion_panel: "12e485939137b8c44c2493e70060897b",
};
const CHECK_DE_ANTES = "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))";
/** Los cinco cuerpos de hoy, con sus permisos (P6-2): [archivo, primera línea, última línea]. */
const RANGOS: [string, number, number][] = [
  [A0049, 3014, 3354],
  [A0049, 3918, 4069],
  [A0049, 4074, 4128],
  [A0049, 4136, 4169],
  [A0048, 1578, 1681],
];
const lineas = (archivo: string, desde: number, hasta: number) =>
  leerSql(archivo).split("\n").slice(desde - 1, hasta).join("\n");

interface Huella {
  funciones: Record<string, string | null>;
  md5: Record<string, string>;
  check: string | null;
  checkChat: string | null;
  columna: boolean;
}

async function huella(c: Client): Promise<Huella> {
  const f = await c.query<{ firma: string; h: string | null }>(
    `select x as firma,
            (select md5(pg_get_functiondef(p.oid)) || '|' || coalesce(array_to_string(p.proacl, ','), '')
               from pg_proc p where p.oid = to_regprocedure(x)) as h
       from unnest($1::text[]) x`,
    [[...CINCO, ...NUEVAS]],
  );
  const m = await c.query<{ nombre: string; md5: string }>(
    `select p.proname as nombre, md5(p.prosrc) as md5 from pg_proc p
      where p.oid = any (array(select to_regprocedure(x) from unnest($1::text[]) x)) order by 1`,
    [CINCO],
  );
  const d = await c.query<{ check: string | null; check_chat: string | null; columna: boolean }>(
    `select (select pg_get_constraintdef(k.oid) from pg_constraint k
              where k.conrelid = 'public.devoluciones'::regclass and k.conname = 'devoluciones_origen_aviso_check') as check,
            (select pg_get_constraintdef(k.oid) from pg_constraint k
              where k.conrelid = 'public.devoluciones'::regclass and k.conname = 'devoluciones_mensaje_chat_check') as check_chat,
            exists (select 1 from pg_attribute
                     where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id' and not attisdropped) as columna`,
  );
  return {
    funciones: Object.fromEntries(f.rows.map((r) => [r.firma, r.h])),
    md5: Object.fromEntries(m.rows.map((r) => [r.nombre, r.md5])),
    check: d.rows[0].check,
    checkChat: d.rows[0].check_chat,
    columna: d.rows[0].columna,
  };
}

async function correr(c: Client, archivo: string): Promise<void> {
  const error = await errorSql(c, sinTransaccion(leerSql(archivo)));
  expect(error, `${archivo}: ${error}`).toBeNull();
}

/** Las devoluciones «chat» que hayan quedado en la base local pasan a WhatsApp, dentro de la transacción. */
async function sinDevolucionesChat(c: Client): Promise<void> {
  await c.query("set local session_replication_role = replica");
  await c.query("update public.devoluciones set origen_aviso = 'whatsapp', mensaje_id = null where origen_aviso = 'chat'");
  await c.query("set local session_replication_role = origin");
}

describe("reversa-0054.sql · texto", () => {
  it("copia literal de los cinco cuerpos de la 0048 y la 0049 con sus permisos; quita lo nuevo y comprueba al final", () => {
    const reversa = leerSql(REVERSA);
    for (const [archivo, desde, hasta] of RANGOS) {
      expect(lineas(archivo, desde, desde)).toMatch(/^create or replace function public\.\w+\($/);
      expect(lineas(archivo, hasta, hasta)).toMatch(/to authenticated;$/);
      expect(reversa).toContain(lineas(archivo, desde, hasta));
    }
    for (const f of [
      "drop function if exists public.mensajes_para_constancia_panel(uuid, integer);",
      "drop function if exists public._constancia_chat(uuid, text);",
      "drop function if exists public._mensajes_constancia(uuid);",
      "drop constraint if exists devoluciones_mensaje_chat_check",
      "drop column if exists mensaje_id",
      "check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'))",
    ])
      expect(reversa, f).toContain(f);
    for (const [nombre, md5] of Object.entries(ANTES)) expect(reversa, nombre).toContain(`${nombre}=${md5}`);
    expect(reversa).toMatch(/^begin;$/m);
    expect(reversa).toMatch(/^commit;$/m);
  });

  it("la 0054 solo crea o redefine estas ocho funciones", () => {
    expect([...leerSql(A0054).matchAll(/create (or replace )?function public\.(\w+)\(/g)].map((m) => m[2])).toEqual([
      "_mensajes_constancia",
      "_constancia_chat",
      "mensajes_para_constancia_panel",
      "cancelar_pedido_panel",
      "cancelar_solo_preventa_panel",
      "cancelar_por_clienta_panel",
      "enviar_existencia_mixto",
      "registrar_devolucion_panel",
    ]);
  });
});

describe.skipIf(!ACTIVA)("reversa-0054.sql · en la pila (transacción que se deshace)", () => {
  let jefa: UsuarioPrueba;
  /** Tres pedidos de cuenta pagados (el último, entregado) para «los medios de hoy». */
  let porClienta: PedidoPrueba;
  let porPanel: PedidoPrueba;
  let entregado: PedidoPrueba;
  /** Una devolución «chat» de verdad, registrada con la 0054. */
  let devolucionChat = "";

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    const pagado = async () => {
      const clienta = await crearUsuario();
      const p = await pedir([{ precio: 500 }], { clienta });
      await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
      await pagar(jefa, p.pagoId);
      return { clienta, p };
    };
    porClienta = (await pagado()).p;
    porPanel = (await pagado()).p;
    entregado = (await pagado()).p;
    await entregar(entregado.id);
    const conChat = await pagado();
    await entregar(conChat.p.id);
    const conv = await sembrarConversacion({ clienteId: conChat.clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Llegó rota" });
    devolucionChat = datos<{ devolucion_id: string }>(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: conChat.p.id,
        p_tipo: "defecto",
        p_origen: `chat:${msg}`,
        p_avisado_en: null as unknown as string,
        p_item_ids: null as unknown as string[],
        p_nota: "Mensaje en la tienda web: «Llegó rota»",
      }),
    ).devolucion_id;
  }, 180_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("reversa → H0 dos veces; 0054 → H1 dos veces; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await sinDevolucionesChat(c);
      const h1 = await huella(c);
      expect(Object.values(h1.funciones).every((h) => h !== null)).toBe(true);
      expect(h1).toMatchObject({ columna: true });
      expect(h1.check).toContain("'chat'::text");
      expect(h1.checkChat).not.toBeNull();

      await correr(c, REVERSA);
      const h0 = await huella(c);
      for (const f of NUEVAS) expect(h0.funciones[f], f).toBeNull();
      for (const f of CINCO) expect(h0.funciones[f], f).not.toBeNull();
      expect(h0).toMatchObject({ md5: ANTES, check: CHECK_DE_ANTES, checkChat: null, columna: false });
      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);

      await correr(c, A0054);
      expect(await huella(c)).toEqual(h1);
      await correr(c, A0054);
      expect(await huella(c)).toEqual(h1);

      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);
    });
  }, 120_000);

  it("con una devolución «chat», mensaje_id y el CHECK de cuatro valores se quedan; las funciones vuelven igual", async () => {
    await enTransaccion(async (c) => {
      await correr(c, REVERSA);
      const h = await huella(c);
      for (const f of NUEVAS) expect(h.funciones[f], f).toBeNull();
      expect(h.md5).toEqual(ANTES);
      expect(h).toMatchObject({ columna: true });
      expect(h.check).toContain("'chat'::text");
      const { rows } = await c.query<{ origen_aviso: string; mensaje_id: string }>(
        "select origen_aviso, mensaje_id from public.devoluciones where id = $1",
        [devolucionChat],
      );
      expect(rows[0].origen_aviso).toBe("chat");
      expect(rows[0].mensaje_id).not.toBeNull();
      // Re-ejecutable también así.
      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h);
    });
  }, 60_000);

  it("sin0054 deja la base sin lo nuevo, y no hace nada si ya no está", async () => {
    await enTransaccion(async (c) => {
      await sin0054(c);
      const h = await huella(c);
      for (const f of NUEVAS) expect(h.funciones[f], f).toBeNull();
      expect(h).toMatchObject({ md5: ANTES, check: CHECK_DE_ANTES, columna: false });
      await sin0054(c);
      expect(await huella(c)).toEqual(h);
    });
  }, 60_000);

  it("la 0054 no aplica sin la 0053", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop function public.mensajes_de_pedido_panel(uuid, integer)");
      expect(await errorSql(c, sinTransaccion(leerSql(A0054)))).toContain("Falta la 0053");
    });
  }, 60_000);

  it("reversa-0053.sql se niega con la 0054 puesta: «Primero la reversa de la 0054» (17.8)", async () => {
    await enTransaccion(async (c) => {
      const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
      expect(error).toMatch(/Primero la reversa de la 0054/);
    });
  }, 60_000);

  it("con correo o WhatsApp, las cinco dejan lo mismo con la 0054 que sin ella, salvo CANCELAR_POR_CLIENTA (17.8)", async () => {
    const avisado = new Date(Date.now() - 3_600_000).toISOString();
    const nota = "Me escribió por WhatsApp";
    const ids = [porClienta.id, porPanel.id, entregado.id];
    await enTransaccion(async (c) => {
      const { rows: t } = await c.query<{ t: Date }>("select now() as t");
      const desde = t[0].t;

      async function llamarLasTres(): Promise<void> {
        await comoUsuario(c, jefa.userId);
        await c.query("select public.cancelar_por_clienta_panel($1, 'whatsapp', $2::timestamptz, true, $3, null)", [
          porClienta.id,
          avisado,
          nota,
        ]);
        await c.query(
          `select public.cancelar_pedido_panel($1, 'error_inventario', 'credito',
                    jsonb_build_object('medio', 'correo', 'fecha', $2::text, 'telefono_coincide', true, 'nota', $3::text),
                    null)`,
          [porPanel.id, hoyCentro(), nota],
        );
        await c.query("select public.registrar_devolucion_panel($1, 'defecto', 'whatsapp', $2::timestamptz, null, $3)", [
          entregado.id,
          avisado,
          nota,
        ]);
        await comoPostgres(c);
      }

      async function foto(): Promise<Record<string, unknown>> {
        const { rows } = await c.query<{ f: Record<string, unknown> }>(
          `select jsonb_build_object(
             'pedidos', (select jsonb_agg(jsonb_build_object('estado', p.estado, 'origen', p.cancelado_origen,
                                                             'cancelado_en', p.cancelado_en) order by p.numero)
                           from public.pedidos p where p.id = any($1::uuid[])),
             'compensaciones', (select jsonb_agg(jsonb_build_object('causa', k.causa, 'estado', k.estado,
                                                                     'opcion', k.opcion_elegida, 'pago', k.monto_de_pago,
                                                                     'credito', k.monto_credito, 'elegido_por', k.elegido_por,
                                                                     'constancia', k.constancia)
                                                  order by k.pedido_id::text, k.causa)
                                  from public.compensaciones k where k.pedido_id = any($1::uuid[])),
             'devoluciones', (select jsonb_agg(jsonb_build_object('tipo', d.tipo, 'estado', d.estado, 'origen', d.origen_aviso,
                                                                   'avisado_en', d.avisado_en, 'solicitada_en', d.solicitada_en,
                                                                   'responder', d.responder_antes_de, 'evidencias', d.evidencias))
                                from public.devoluciones d where d.pedido_id = any($1::uuid[])),
             'bitacora', (select jsonb_agg(a.tabla || ' · ' || a.accion order by a.tabla, a.accion)
                            from public.auditoria_pedidos a
                           where a.registro_id = any($1::uuid[]) and a.creado_en >= $2
                             and a.accion <> 'CANCELAR_POR_CLIENTA'),
             'avisos', (select jsonb_agg(v.tipo order by v.tipo) from public.avisos v
                         where v.pedido_id = any($1::uuid[]) and v.creado_en >= $2)) as f`,
          [ids, desde],
        );
        return rows[0].f;
      }
      const porClientaFilas = async () =>
        Number(
          (
            await c.query<{ n: string }>(
              "select count(*) as n from public.auditoria_pedidos where registro_id = $1 and accion = 'CANCELAR_POR_CLIENTA'",
              [porClienta.id],
            )
          ).rows[0].n,
        );

      await c.query("savepoint con_0054");
      await llamarLasTres();
      const con = await foto();
      expect(await porClientaFilas()).toBe(1);
      await c.query("rollback to savepoint con_0054");

      await comoPostgres(c);
      await sin0054(c);
      await llamarLasTres();
      const sin = await foto();
      expect(await porClientaFilas()).toBe(0);

      expect((con.pedidos as unknown[]).length).toBe(3);
      expect(con).toEqual(sin);
    });
  }, 120_000);
});
```

Run: `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0054.test.ts`
Expected: FAIL. Vitest no se detiene al cargar por un nombre que no exporta `reversas.ts` (llega `undefined`): falla la primera de texto con `ENOENT … supabase/reversa/reversa-0054.sql`, «sin0054 deja la base…» con `sin0054 is not a function` y las del ciclo al correr la reversa que no existe. Pasan «la 0054 solo crea o redefine estas ocho funciones», «la 0054 no aplica sin la 0053» y «reversa-0053.sql se niega con la 0054 puesta», que no la usan.

- [ ] **Step 2: Escribir `reversa-0054.sql`**

Los cinco cuerpos se copian con `sed` de las líneas exactas de P6-2, sin tocarlas: así son, byte por byte, los de la cadena. Run, desde `saskesita/`:

```bash
{
cat <<'SQL'
-- ============================================================================
-- Reversa de 0054_constancia_chat.sql (diseño 2026-12-24 «chat entre clientas
-- y la tienda», 16.11 y 17).
-- Deja la base como estaba ANTES de la 0054:
-- - cancelar_pedido_panel, cancelar_solo_preventa_panel, cancelar_por_clienta_panel
--   y enviar_existencia_mixto vuelven a sus cuerpos de la 0049, y
--   registrar_devolucion_panel al de la 0048 (copias literales, con sus permisos);
-- - se van _mensajes_constancia, _constancia_chat y mensajes_para_constancia_panel;
-- - sin devoluciones «chat», se van devoluciones_mensaje_chat_check y
--   devoluciones.mensaje_id, y el CHECK de origen_aviso vuelve a sus tres valores.
--   Con alguna, esas dos cosas se quedan: es inofensivo, las funciones de antes
--   no la usan (como el CHECK de motivo_rechazo en reversa-0048.sql).
-- Lo que la 0054 dejó en los datos se queda: las constancias «chat» de las
-- compensaciones y de la bitácora, y las filas CANCELAR_POR_CLIENTA.
-- Nada la detiene. Orden: primero se revierte el código, después esta reversa
-- y después reversa-0053.sql. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0054
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ── 1 · Las cinco funciones, como las dejó la cadena (copias literales)

-- 0049_preventas_avisame.sql:3014-3354
SQL
sed -n '3014,3354p' supabase/migrations/0049_preventas_avisame.sql
printf '\n-- 0049_preventas_avisame.sql:3918-4069\n'
sed -n '3918,4069p' supabase/migrations/0049_preventas_avisame.sql
printf '\n-- 0049_preventas_avisame.sql:4074-4128\n'
sed -n '4074,4128p' supabase/migrations/0049_preventas_avisame.sql
printf '\n-- 0049_preventas_avisame.sql:4136-4169\n'
sed -n '4136,4169p' supabase/migrations/0049_preventas_avisame.sql
printf '\n-- 0048_postventa_dinero.sql:1578-1681\n'
sed -n '1578,1681p' supabase/migrations/0048_postventa_dinero.sql
cat <<'SQL'

-- ── 2 · Lo nuevo de la 0054
drop function if exists public.mensajes_para_constancia_panel(uuid, integer);
drop function if exists public._constancia_chat(uuid, text);
drop function if exists public._mensajes_constancia(uuid);

-- ── 3 · devoluciones
do $$ begin
  if exists (select 1 from public.devoluciones where origen_aviso = 'chat') then
    raise notice 'reversa-0054: hay devoluciones por chat; se quedan mensaje_id y el CHECK con chat';
  else
    alter table public.devoluciones drop constraint if exists devoluciones_mensaje_chat_check;
    alter table public.devoluciones drop column if exists mensaje_id;
    alter table public.devoluciones
      drop constraint if exists devoluciones_origen_aviso_check,
      add constraint devoluciones_origen_aviso_check
        check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'));
  end if;
end $$;

-- ── 4 · Comprobación: los cinco cuerpos son los de antes de la 0054 (md5 de la tabla 5.6 del contrato)
do $$
declare
  v text;
begin
  select string_agg(p.proname || '=' || md5(p.prosrc), ',' order by p.proname) into v
    from pg_proc p
   where p.oid in (to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)'),
                   to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)'),
                   to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])'),
                   to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)'),
                   to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)'));
  if v is distinct from 'cancelar_pedido_panel=baf429901d27ce3b5f27eac218d706f9,cancelar_por_clienta_panel=cbefb689d9f067ba25fc30765ca144c5,cancelar_solo_preventa_panel=2948e30383f62915bf4b82fbd408b658,enviar_existencia_mixto=cb0a42208a0d8b71820e4a419511c673,registrar_devolucion_panel=12e485939137b8c44c2493e70060897b' then
    raise exception 'reversa-0054: las cinco funciones no quedaron como antes de la 0054: %', v;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
SQL
} > supabase/reversa/reversa-0054.sql
grep -c "^create or replace function public\." supabase/reversa/reversa-0054.sql
```
Expected: `5`. El orden importa: primero vuelven las cinco (ya no llaman a `_constancia_chat`) y después se quitan las tres nuevas. Los `revoke … from public, anon, authenticated;` de las copias no nombran a `service_role`, así que su permiso queda como estaba antes de la 0054 (sí la ejecuta).

- [ ] **Step 3: `sin0054` en `tests/helpers/reversas.ts`**

Inmediatamente antes de la línea `/** Lo que va encima de la 0053. P6·T3 cambia este cuerpo por `await sin0054(c);`. */`, agregar:

```ts
/**
 * Si la 0054 está aplicada (existe _constancia_chat), la quita con reversa-0054.sql: las cinco funciones de
 * dinero vuelven a las de la 0048 y la 0049 y se van las tres nuevas. Antes pasa a WhatsApp las devoluciones
 * «chat» que haya en la base local, para que la reversa quite también `mensaje_id` y deje el CHECK de tres
 * valores (como sinDatosDe0049). Todo se deshace con la transacción. Es la primera de la cadena: nada va encima.
 */
export async function sin0054(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0054: boolean }>(
    `select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054`,
  );
  if (!rows[0].con0054) return;
  await c.query("set local session_replication_role = replica");
  await c.query("update public.devoluciones set origen_aviso = 'whatsapp', mensaje_id = null where origen_aviso = 'chat'");
  await c.query("set local session_replication_role = origin");
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0054.sql")));
  if (error) throw new Error(`reversa-0054.sql falló: ${error}`);
}

```

Y el cuerpo de `antesDe0053`, de la línea `  const { rows } = await c.query<{ con0054: boolean }>(` a la línea `  if (rows[0].con0054) throw new Error("antesDe0053: la 0054 está aplicada y sin0054 todavía no existe");`, pasa a una sola línea:

```ts
  await sin0054(c);
```

El comentario de arriba de `antesDe0053` se queda como lo dejó P2·T5 (contrato, sección 6: solo cambia el cuerpo).

- [ ] **Step 3b: Las pruebas de la 0053 con la 0054 puesta (contrato, sección 3, regla 1)**

En `saskesita/tests/integracion/reversa-0053.test.ts` (P2·T5):

- la línea `import { sin0053 } from "../helpers/reversas";` pasa a `import { sin0053, sin0054 } from "../helpers/reversas";`;
- cada una de las dos líneas `      await c.query("set local lock_timeout = '5s'");` (salen exactamente dos veces: «ida, vuelta…» y «con datos…»; Edit con `replace_all: true`) pasa a:

  ```ts
        await c.query("set local lock_timeout = '5s'");
        // P6·T3: con la 0054 puesta, reversa-0053.sql se niega; sin0054 la quita antes (se deshace con la transacción).
        await sin0054(c);
  ```

- las dos últimas pruebas, de `  it("se niega con la 0054 puesta: «Primero la reversa de la 0054»", async () => {` al `  }, 120_000);` de «sin0053 la quita…», pasan a:

  ```ts
    it("se niega con la 0054 puesta: «Primero la reversa de la 0054»", async () => {
      // P6·T3: la 0054 de verdad ya está en la pila (antes, un _constancia_chat de mentira).
      await enTransaccion(async (c) => {
        const { rows } = await c.query<{ con0054: boolean }>(
          "select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054",
        );
        expect(rows[0].con0054).toBe(true);
        expect(await reversa(c)).toMatch(/Primero la reversa de la 0054/);
      });
    }, 60_000);

    it("sin0053 quita la 0054 y la 0053 (y no hace nada la segunda vez)", async () => {
      await enTransaccion(async (c) => {
        await sin0053(c);
        const { rows } = await c.query<{ sin: boolean; sin0054: boolean }>(
          `select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is null as sin,
                  to_regprocedure('public._constancia_chat(uuid,text)') is null as sin0054`,
        );
        expect(rows[0]).toEqual({ sin: true, sin0054: true });
        expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES.map((d) => d.md5));
        await sin0053(c);
      });
    }, 120_000);
  ```

En `saskesita/tests/integracion/runbook-0053.test.ts` (P2·T7):

- inmediatamente después de `import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";` va `import { sin0054 } from "../helpers/reversas";`;
- la línea `const reversa = (c: Client) => errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));` pasa a:

  ```ts
  // P6·T3: con la 0054 puesta, reversa-0053.sql se niega; sin0054 la quita antes (se deshace con la transacción).
  const reversa = async (c: Client) => {
    await sin0054(c);
    return errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
  };
  ```

- [ ] **Step 4: Correr la prueba y verla pasar**

Run: `npx vitest run --project integracion tests/integracion/reversa-0054.test.ts`
Expected: PASS las 2 de texto; las 6 de la pila, saltadas.

Run: `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0054.test.ts`
Expected: PASS, 8 pruebas.

Run (cada archivo solo, G10): `for f in reversa-0053 runbook-0053 reversa-0052 reversa-0051; do PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism "tests/integracion/$f.test.ts" || echo "FALLÓ: $f"; done`
Expected: ninguna línea `FALLÓ:`. `reversa-0053.test.ts` y `runbook-0053.test.ts` pasan por `sin0054` antes de `reversa-0053.sql`, y `sin0053` pasa por `sin0054` (P6-4) en vez de detenerse con «la 0054 está aplicada y sin0054 todavía no existe».

Run: `npx tsc --noEmit && npx eslint tests/helpers/reversas.ts tests/integracion/reversa-0054.test.ts tests/integracion/reversa-0053.test.ts tests/integracion/runbook-0053.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/reversa/reversa-0054.sql saskesita/tests/integracion/reversa-0054.test.ts saskesita/tests/helpers/reversas.ts \
  saskesita/tests/integracion/reversa-0053.test.ts saskesita/tests/integracion/runbook-0053.test.ts
git commit -m "$(cat <<'MSG'
feat(0054): reversa de la constancia por mensaje y sin0054

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 4: La prueba de la guarda de la 0054

**Files:**
- Create: `saskesita/tests/integracion/guarda-0054.test.ts`

**Interfaces:**
- Consumes: la guarda de 5.6 en `0054_constancia_chat.sql` (T1) y los cuerpos de §4 (T2); `leerSql` y `sinTransaccion` (`tests/helpers/encendido-bd.ts:45`, `:49`); `enTransaccion` y `errorSql` (`tests/helpers/pedido-confiable.ts:37`, `:56`); el patrón de `tests/integracion/guarda-0049.test.ts`.
- Produces: la prueba de G4 para la 0054 (contrato, tabla de la Parte 6, T4).

- [ ] **Step 1: Escribir la prueba**

Crear `saskesita/tests/integracion/guarda-0054.test.ts`:

```ts
/**
 * Parte 6 (0054) · La guarda de la 0054 (contrato 5.6) deja pasar la pila con la 0053, y también con la 0054
 * aplicada: los cuerpos nuevos de las cinco conservan las marcas que busca. Se detiene si falta algo de la 0053,
 * una de las funciones que usan los cuerpos sin redefinir, o si una de las cinco no es la de la cadena. Corre SOLO
 * el bloque `do $$` de la guarda, dentro de una transacción que se deshace. Renombrar una función no toma candados
 * de tablas; renombrar una tabla, redefinir una función o aplicar la 0054 completa sí: eso corre solo con
 * PRUEBA_ENCENDIDO=1 y sin otras suites:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0054.test.ts
 */
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const MIGRACION = leerSql("supabase/migrations/0054_constancia_chat.sql");
const HAY_DB = credencialesPresentes();
const ACTIVA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";

/** El primer bloque `do $$ begin … end $$;` de la migración: la guarda. */
function guarda(): string {
  const bloque = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(MIGRACION);
  if (!bloque) throw new Error("La 0054 no tiene su bloque de guarda");
  return bloque[0];
}

/** Lo que usan los cuerpos de §4 sin redefinirlo (GUARDA_0054: falta …). */
const QUE_USAN = [
  "public._bloquear_pedido(uuid)",
  "public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)",
  "public._cancelacion_ya_hecha(uuid,uuid[])",
  "public._crear_cargo_envio_extra(uuid)",
  "public._devolver_hasta(timestamptz)",
  "public.aprobar_revision(uuid,uuid[],numeric,text,text,date)",
];
const TABLAS_0053 = ["public.conversaciones", "public.mensajes", "public.mensajes_fotos"];

/** Cada una de las cinco con un cuerpo que no es el de la cadena: misma firma, mismos nombres y valores por omisión. */
const OTRA_VERSION: [string, string][] = [
  [
    "cancelar_pedido_panel",
    "public.cancelar_pedido_panel(p_pedido_id uuid, p_motivo text, p_destino text default 'ofrecer_eleccion', p_constancia jsonb default null, p_nota_interna text default null)",
  ],
  [
    "cancelar_solo_preventa_panel",
    "public.cancelar_solo_preventa_panel(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric default null, p_referencia text default null, p_fecha_transferencia date default null)",
  ],
  [
    "cancelar_por_clienta_panel",
    "public.cancelar_por_clienta_panel(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] default null)",
  ],
  [
    "enviar_existencia_mixto",
    "public.enviar_existencia_mixto(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)",
  ],
  [
    "registrar_devolucion_panel",
    "public.registrar_devolucion_panel(p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)",
  ],
];

describe.skipIf(!HAY_DB)("0054 · guarda", () => {
  it("deja pasar la pila con la 0054 aplicada: las cinco conservan sus marcas", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, guarda())).toBeNull();
    });
  });

  it.each([
    ...QUE_USAN.map((firma) => [firma, /^GUARDA_0054: falta _bloquear_pedido/] as const),
    ["public.mensajes_de_pedido_panel(uuid,integer)", /^Falta la 0053 \(chat\): aplícala antes$/] as const,
  ])("se detiene si falta %s", async (firma, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(`alter function ${firma} rename to t0_guarda_0054_oculta`);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });
});

// Candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola (ver arriba).
describe.skipIf(!ACTIVA)("0054 · guarda (renombra tablas y redefine funciones)", () => {
  it.each(TABLAS_0053)("se detiene si falta la tabla %s", async (tabla) => {
    await enTransaccion(async (c) => {
      await c.query(`alter table ${tabla} rename to t0_guarda_0054_oculta`);
      expect(await errorSql(c, guarda())).toMatch(/^Falta la 0053 \(chat\): aplícala antes$/);
    });
  });

  it.each(OTRA_VERSION)("se detiene si %s no es la de la cadena", async (_nombre, cabecera) => {
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function ${cabecera} returns jsonb language plpgsql security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect(await errorSql(c, guarda())).toMatch(
        /^GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena \(0048 y 0049\)$/,
      );
    });
  });

  it(
    "la 0054 completa se aplica dos veces seguidas sin error (re-ejecutable, R2)",
    async () => {
      const completa = sinTransaccion(MIGRACION);
      await enTransaccion(async (c) => {
        expect(await errorSql(c, completa)).toBeNull();
        expect(await errorSql(c, completa)).toBeNull();
      });
    },
    60_000,
  );
});
```

- [ ] **Step 2: Correrla**

Run: `npx vitest run --project integracion tests/integracion/guarda-0054.test.ts`
Expected: PASS, 8 pruebas; las 9 de `PRUEBA_ENCENDIDO` saltadas.

Run: `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0054.test.ts`
Expected: PASS, 17 pruebas.

Si una de las cinco de `OTRA_VERSION` no se detiene, es que la marca que busca la guarda también está en el cuerpo de mentira: no pasa con `return '{}'::jsonb`. Si `create or replace` responde `cannot remove parameter defaults from existing function` o `cannot change name of input parameter`, la cabecera de `OTRA_VERSION` no copia la firma de hoy: se corrige con `select pg_get_function_arguments(to_regprocedure('<firma>'))`.

Pasa al primer intento: prueba la guarda que ya escribió la T1 sobre los cuerpos de la T2 (no hay código nuevo que hacer pasar). Para ver que de verdad mira algo, antes del commit se cambia en la guarda `'ya_existia'` por `'ya_existiaX'`: la primera prueba debe fallar con `GUARDA_0054: alguna de las cinco…`; se regresa el texto y vuelve a pasar.

- [ ] **Step 3: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/tests/integracion/guarda-0054.test.ts
git commit -m "$(cat <<'MSG'
test(0054): la guarda de la constancia por mensaje

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


### Task 5: Runbook §0054 y su prueba

**Files:**
- Create: `saskesita/tests/integracion/runbook-0054.test.ts`
- Modify: `docs/runbooks/antes-de-encender.md`. Ancla: la línea `## Etapa B · lo que falta para encender`; §0054 va inmediatamente antes (después de §0053, que dejó P2·T7 en ese mismo lugar) y termina con una línea `---` y una línea en blanco (contrato 5.13).

**Interfaces:**
- Consumes:
  - el archivo final de la 0054 (T1 y T2) y `reversa-0054.sql` (T3);
  - `sin0054` (`tests/helpers/reversas.ts`, T3);
  - `leerSql` (`tests/helpers/encendido-bd.ts:45`), `credencialesPresentes` (`tests/helpers/entorno.ts`), `consultaPg` y `enTransaccion` (`tests/helpers/pedido-confiable.ts:23`, `:37`);
  - el patrón de `tests/integracion/runbook-0052.test.ts` (`seccion()`, `consulta(marca)` y `cuerpo()`) y la forma de la §0052 del runbook;
  - las marcas y los «Esperado» de la tabla de 5.13 (filas §0054) y los md5 de 5.6.
- Produces: la sección `## §0054 · El mensaje como constancia` con las 12 marcas de 5.13, que P7·T6 copia a `lecturas.mjs` (`MANIFIESTO["0054"]` y `HUELLA["0054"]`); la prueba de 16.10.

Los md5 de la huella (verificación 3) son los del archivo final (G27), sacados con `md5(prosrc)`:

| Función | md5 crudo |
|---|---|
| `_mensajes_constancia` | `b3ee2cb3908a0bfee114a79cb299e7d3` |
| `_constancia_chat` | `438beb493999e2ee38104ecc5b5815e2` |
| `mensajes_para_constancia_panel` | `9bb7c56b268abb77c3c1aa0f7c3c98bf` |
| `cancelar_pedido_panel` | `f28ee97cc8fdcf66a251f5ff2ee2715a` |
| `cancelar_solo_preventa_panel` | `09a87035cd4361cf564df89a06e59d6b` |
| `cancelar_por_clienta_panel` | `0b29f47a0a5caf691e9dcede82118ad5` |
| `enviar_existencia_mixto` | `5237e134dc25573f11b92e4985d2ce28` |
| `registrar_devolucion_panel` | `ccb665527e30df14f5c4d7cbd0f47a63` |

Los atributos de las cinco son los de hoy (`pg_get_function_arguments` en la pila local, comprobado). Los de las tres nuevas salen de su `create`: si la verificación 3 da `otros atributos: X` para una de ellas en el Step 4, se copia `X` tal cual al runbook (G27) y se anota en el commit.

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/integracion/runbook-0054.test.ts`:

```ts
/**
 * Parte 6 (0054) · Las previas y la verificación del runbook §0054 (docs/runbooks/antes-de-encender.md) dan
 * lo esperado en la pila con la 0054 y ven lo que se sale: lo que falta, un permiso de más o de menos, otra
 * definición u otros atributos. La huella de la 3 es la del archivo de la 0054 (G27). Corre el SQL tal como está
 * escrito en el runbook; lo que cambia el esquema va en una transacción que se deshace. El caso de la reversa
 * solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0054.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion } from "../helpers/pedido-confiable";
import { sin0054 } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const HAY_DB = credencialesPresentes();
const CON_REVERSA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";
const A0054 = "supabase/migrations/0054_constancia_chat.sql";

const PREVIA_A = "**a) Lo que la 0054 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Las cinco, como las dejó la cadena.**";
const PREVIA_D = "**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.**";
const OBJETOS = "**1. Lo nuevo.**";
const PERMISOS = "**2. Permisos.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const POR_CHAT = "**i) Lo que quedó «por chat».**";
const TRAS_NUEVO = "**i) Lo nuevo ya no está.**";
const TRAS_CINCO = "**ii) Las cinco funciones, como antes de la 0054.**";
const TRAS_DEVOLUCIONES = "**iii) `devoluciones`.**";
const PREVIAS_REVERSA = "**Previas de la reversa (solo lectura).**";
const VERIFICACION_REVERSA = "**Verificación tras la reversa.**";

const CHECK_3 = "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))";
const CHECK_4 =
  "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text, 'chat'::text])))";

const CINCO = [
  "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)",
  "public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])",
  "public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)",
  "public.enviar_existencia_mixto(uuid,text,timestamptz,text)",
  "public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)",
];
const NUEVAS = [
  "public._constancia_chat(uuid,text)",
  "public._mensajes_constancia(uuid)",
  "public.mensajes_para_constancia_panel(uuid,integer)",
];

function seccion(): string {
  const desde = RUNBOOK.indexOf("## §0054");
  if (desde < 0) throw new Error("El runbook no tiene la sección §0054");
  const fin = RUNBOOK.indexOf("\n## ", desde + 1);
  return RUNBOOK.slice(desde, fin < 0 ? undefined : fin);
}

function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0054 no tiene «${marca}»`);
  if (s.indexOf(marca, i + 1) >= 0) throw new Error(`§0054 tiene dos veces «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

/** El cuerpo entre $$ de `create or replace function public.<nombre>(` en el archivo de la 0054. */
function cuerpo(nombre: string): string {
  const sql = leerSql(A0054);
  const cabecera = `create or replace function public.${nombre}(`;
  const i = sql.indexOf(cabecera);
  if (i < 0 || sql.indexOf(cabecera, i + 1) >= 0) throw new Error(`La 0054 no define una sola vez ${nombre}`);
  const desde = sql.indexOf("$$", i) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (t: string) => createHash("md5").update(t).digest("hex");
const nombreDe = (firma: string) => firma.slice("public.".length, firma.indexOf("("));

describe("Runbook §0054 · texto", () => {
  it("tiene qué hace, previas, aplicar, verificación, reversa, ensayo en local y los textos para el abogado", () => {
    const s = seccion();
    expect(s.startsWith("## §0054 · El mensaje como constancia\n")).toBe(true);
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Reversa",
      "### Ensayo en local",
      "### Textos nuevos para el abogado",
      "saskesita/supabase/migrations/0054_constancia_chat.sql",
      "saskesita/supabase/reversa/reversa-0054.sql",
      "aplicar-0048.sh verificar",
      "aplicar-0049.sh verificar",
      "Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.",
      "No nos mandes tu CLABE en los mensajes de la tienda web.",
      "Si un mensaje tuyo sirvió para registrar algo de tu pedido",
    ])
      expect(s, t).toContain(t);
    for (const m of [
      PREVIA_A, PREVIA_B, PREVIA_C, PREVIA_D, OBJETOS, PERMISOS, HUELLA, APAGADA,
      POR_CHAT, TRAS_NUEVO, TRAS_CINCO, TRAS_DEVOLUCIONES,
    ])
      consulta(m);
  });

  it("en la reversa, cada línea de las previas y de la verificación va antes de sus consultas", () => {
    const s = seccion();
    const reversa = s.indexOf("### Reversa");
    const previas = s.indexOf(PREVIAS_REVERSA);
    const verificacion = s.indexOf(VERIFICACION_REVERSA);
    expect(reversa).toBeGreaterThan(0);
    expect(previas).toBeGreaterThan(reversa);
    expect(s.indexOf(POR_CHAT)).toBeGreaterThan(previas);
    expect(verificacion).toBeGreaterThan(s.indexOf(POR_CHAT));
    for (const m of [TRAS_NUEVO, TRAS_CINCO, TRAS_DEVOLUCIONES]) expect(s.indexOf(m), m).toBeGreaterThan(verificacion);
  });

  it("la huella de la 3 tiene 8 renglones con el md5 de cada cuerpo del archivo de la 0054", () => {
    const h = consulta(HUELLA);
    for (const firma of [...NUEVAS, ...CINCO]) expect(h, firma).toContain(`('${firma}', '${md5(cuerpo(nombreDe(firma)))}', '`);
    expect(h.match(/\('public\.[a-z_]+\(/g)).toHaveLength(8);
  });

  it("la previa c y la verificación ii de la reversa traen los md5 de antes de la 0054 (contrato 5.6)", () => {
    const c = consulta(PREVIA_C);
    for (const m of [
      "9583d221807ba0f288e5b0b86502cf9b",
      "c61dc7454c45d07871a436106f957beb",
      "4512a74a47fad3eff620fde636c18720",
      "8d28623b8d0c7415e5ebc2a2e7b2c8d9",
      "47d823b12337848454409a6b8a327455",
    ])
      expect(c).toContain(m);
    const ii = consulta(TRAS_CINCO);
    for (const m of [
      "baf429901d27ce3b5f27eac218d706f9",
      "cbefb689d9f067ba25fc30765ca144c5",
      "2948e30383f62915bf4b82fbd408b658",
      "cb0a42208a0d8b71820e4a419511c673",
      "12e485939137b8c44c2493e70060897b",
    ])
      expect(ii).toContain(m);
  });
});

describe.skipIf(!HAY_DB)("Runbook §0054 · en la pila con la 0054", () => {
  it("previas: a sin filas; b, c y d dicen que ya se aplicó; verificación 1 a 3 sin filas; 4 apagada", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    const [b] = await consultaPg<{ sin_0054: boolean; tienda_encendida: boolean; ultima: string }>(
      consulta(PREVIA_B),
    );
    expect(b).toMatchObject({ sin_0054: false, tienda_encendida: false });
    // Antes del `db reset` de T10 la 0054 se aplicó con psql y no está en schema_migrations (como runbook-0052.test.ts).
    expect(b.ultima).toMatch(/^\d{4}$/);
    const c = await consultaPg<{ firma: string; problema: string }>(consulta(PREVIA_C));
    expect(c).toEqual(CINCO.map((firma) => ({ firma, problema: "otra definición" })));
    expect(await consultaPg(consulta(PREVIA_D))).toEqual([{ check_origen: CHECK_4, con_mensaje_id: true }]);
    expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    expect(await consultaPg(consulta(HUELLA))).toEqual([]);
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
  }, 60_000);

  it("las de la reversa, con la 0054 puesta: la i de las previas cuenta; la i y la ii de después ven lo nuevo", async () => {
    const [i] = await consultaPg<Record<string, string>>(consulta(POR_CHAT));
    expect(Object.keys(i)).toEqual([
      "devoluciones_por_chat",
      "compensaciones_por_chat",
      "bitacora_por_chat",
      "cancelar_por_clienta",
    ]);
    const nuevo = await consultaPg<{ queda: string }>(consulta(TRAS_NUEVO));
    expect(nuevo.map((r) => r.queda)).toEqual(NUEVAS.map((f) => `función ${f}`));
    const cinco = await consultaPg<{ firma: string; problema: string }>(consulta(TRAS_CINCO));
    expect(cinco).toEqual(CINCO.map((firma) => ({ firma, problema: "otra definición" })));
    const [iii] = await consultaPg<{ con_mensaje_id: boolean; check_origen: string }>(consulta(TRAS_DEVOLUCIONES));
    expect(iii).toMatchObject({ con_mensaje_id: true, check_origen: CHECK_4 });
  }, 60_000);

  it("la 2 ve un permiso de más y uno de menos; la 3, otros atributos y otra definición", async () => {
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public._constancia_chat(uuid, text) to authenticated");
      await c.query("revoke execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) from service_role");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual([
        { firma: "public._constancia_chat(uuid,text)", problema: "authenticated la ejecuta" },
        { firma: "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)", problema: "service_role ya no la ejecuta" },
      ]);
    });
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public.mensajes_para_constancia_panel(uuid, integer) to anon");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual([
        { firma: "public.mensajes_para_constancia_panel(uuid,integer)", problema: "anon la ejecuta" },
      ]);
    });
    await enTransaccion(async (c) => {
      await c.query("alter function public._mensajes_constancia(uuid) set search_path = public");
      const filas = (await c.query<{ firma: string; problema: string }>(consulta(HUELLA))).rows;
      expect(filas).toHaveLength(1);
      expect(filas[0].firma).toBe("public._mensajes_constancia(uuid)");
      expect(filas[0].problema).toMatch(/^otros atributos: /);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function public.enviar_existencia_mixto(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)
           returns jsonb language plpgsql security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect((await c.query(consulta(HUELLA))).rows).toEqual([
        { firma: "public.enviar_existencia_mixto(uuid,text,timestamptz,text)", problema: "otra definición" },
      ]);
    });
  }, 60_000);

  it("la 1 ve la función que falta, cada CHECK y el comentario", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop function public.mensajes_para_constancia_panel(uuid, integer)");
      await c.query("alter table public.devoluciones drop constraint devoluciones_mensaje_chat_check");
      await c.query("comment on column public.devoluciones.mensaje_id is null");
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toEqual([
        "CHECK devoluciones_mensaje_chat_check",
        "comentario de devoluciones.mensaje_id",
        "función public.mensajes_para_constancia_panel(uuid,integer)",
      ]);
    });
    await enTransaccion(async (c) => {
      // Las devoluciones «chat» que dejaron T2 y T3 en la base local no caben en el CHECK de tres valores.
      await c.query("set local session_replication_role = replica");
      await c.query("update public.devoluciones set origen_aviso = 'whatsapp', mensaje_id = null where origen_aviso = 'chat'");
      await c.query("set local session_replication_role = origin");
      await c.query(
        `alter table public.devoluciones drop constraint devoluciones_origen_aviso_check,
           add constraint devoluciones_origen_aviso_check check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'))`,
      );
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toEqual([
        "CHECK devoluciones_origen_aviso_check con chat",
      ]);
    });
  }, 60_000);
});

describe.skipIf(!CON_REVERSA)("Runbook §0054 · tras la reversa (transacción que se deshace)", () => {
  it("la i y la ii sin filas, la iii con el CHECK de tres valores, y las previas b, c y d vuelven a lo de antes", async () => {
    await enTransaccion(async (c) => {
      await sin0054(c);
      expect((await c.query(consulta(TRAS_NUEVO))).rows).toEqual([]);
      expect((await c.query(consulta(TRAS_CINCO))).rows).toEqual([]);
      expect((await c.query(consulta(TRAS_DEVOLUCIONES))).rows).toEqual([
        { con_mensaje_id: false, check_origen: CHECK_3, por_chat: "0" },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_0054: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
      expect((await c.query(consulta(PREVIA_D))).rows).toEqual([{ check_origen: CHECK_3, con_mensaje_id: false }]);
    });
  }, 60_000);
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project integracion tests/integracion/runbook-0054.test.ts`
Expected: FAIL. Las de «texto» y «en la pila» fallan con `Error: El runbook no tiene la sección §0054`; la de la reversa, saltada.

- [ ] **Step 3: Escribir la sección §0054**

En `docs/runbooks/antes-de-encender.md`, inmediatamente antes de la línea `## Etapa B · lo que falta para encender`, insertar este texto, literal (con el Edit: `old_string` = `## Etapa B · lo que falta para encender`, `new_string` = este texto seguido de esa misma línea). Termina con `---` y una línea en blanco:

`````markdown
## §0054 · El mensaje como constancia

Archivos: `saskesita/supabase/migrations/0054_constancia_chat.sql` y su reversa, `saskesita/supabase/reversa/reversa-0054.sql`. Diseño: `docs/superpowers/specs/2026-12-24-chat-tienda-design.md`, secciones 16.7, 16.11 y 17.

### Qué hace

- **El mensaje de la tienda web sirve de constancia.** Lo que la clienta pide hoy por correo o WhatsApp lo puede pedir con un mensaje en «Mi cuenta → Mensajes» o en «Mi pedido»: cancelar el pedido, cancelar solo la preventa, que le manden ya lo de existencia de un mixto atrasado y registrar una devolución o reclamación. La dueña elige ese mensaje en el panel y la base toma su fecha y su hora (`mensajes.creado_en`, del reloj de la base): nadie las teclea.
- **El medio viaja en el argumento de hoy:** `p_origen = 'chat:<id>'` y, en `cancelar_pedido_panel`, `p_constancia.medio = 'chat:<id>'`. **Ninguna firma cambia** (diseño 17.2): `create or replace` conserva el OID y los permisos, y el código de antes no nota nada.
- **Qué mensaje sirve** (una sola regla, `_mensajes_constancia`): es de la conversación del pedido (la de la cuenta o, si es de invitada, la del pedido), lo escribió la clienta, no está marcado con otro pedido y es del minuto de la compra en adelante. Uno que no sirve, o un `chat:…` mal formado, da `CONSTANCIA_CHAT_INVALIDA`. Con mensaje la fecha debe llegar vacía (si llega, también `CONSTANCIA_CHAT_INVALIDA`), no se pregunta por el teléfono y no aplica `AVISO_FUTURO`. La nota de 5 caracteres, los candados, los estados, los roles y los plazos siguen igual.
- **La CLABE no entra por mensaje.** Con un mensaje, `cancelar_pedido_panel` no registra un reembolso por transferencia: responde `REEMBOLSO_POR_MENSAJE` («Ofrecerle elegir», y ella pone su CLABE en «Mi pedido» con un código a su correo). Saldo a favor y Mercado Pago sí pasan. `registrar_eleccion_compensacion` no cambia: sigue solo por WhatsApp.
- **La constancia que se guarda** con mensaje: `{medio: 'chat', mensaje_id, mensaje_en, fecha (el día del mensaje en la tienda), nota}` en `cancelar_pedido_panel`; `{medio: 'chat', mensaje_id, fecha (= la hora del mensaje), nota, registrado_por}` en la preventa y en «La clienta canceló»; `{origen: 'chat', mensaje_id, avisado_en, nota, pago_id}` en la bitácora de lo de existencia; y en la devolución, `origen_aviso = 'chat'` y la columna nueva `devoluciones.mensaje_id` (sin llave foránea: el mensaje se borra a los 12 meses y la devolución se queda). Con correo o WhatsApp se guarda lo mismo de hoy.
- **`cancelar_por_clienta_panel` deja su propia fila `CANCELAR_POR_CLIENTA`** en la bitácora, con cualquier medio. Tapa un hueco de hoy: sin dinero de por medio, el medio y la nota se perdían. Repetirla no deja otra fila.

**Funciones.** Crea 3: `_mensajes_constancia(uuid)` y `_constancia_chat(uuid, text)` (internas, nadie las ejecuta) y `mensajes_para_constancia_panel(uuid, integer)` (el panel, con el rol revisado adentro). Redefine 5 con la misma firma: `cancelar_pedido_panel`, `cancelar_solo_preventa_panel`, `cancelar_por_clienta_panel` y `enviar_existencia_mixto` (de la 0049) y `registrar_devolucion_panel` (de la 0048); se repiten sus permisos y ahora nombran a `service_role`, que ya las ejecutaba. Cambia `devoluciones`: la columna `mensaje_id`, el CHECK de `origen_aviso` con `'chat'` y `devoluciones_mensaje_chat_check`. Usa sin redefinir `es_personal` (0017), `_bloquear_pedido`, `_cancelacion_clienta`, `_cancelacion_ya_hecha`, `_crear_cargo_envio_extra`, `_devolver_hasta` y `aprobar_revision`. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, la lista de mensajes da `[]`, el panel no ofrece «Por mensaje en la tienda web» y nada manda `chat:…`. Si llegara uno, la base de antes responde `MOTIVO_INVALIDO` o `CONSTANCIA_REQUERIDA`, o hace lo mismo que sin constancia: no se mueve dinero. La pestaña «Devoluciones» de Reembolsos sí lee `devoluciones.mensaje_id`: sin la 0054 se cae su lista. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: las cinco aceptan lo mismo de antes y guardan la misma constancia. La única diferencia es la fila `CANCELAR_POR_CLIENTA`, que el panel viejo mostraría como «pedidos · CANCELAR_POR_CLIENTA»; con la tienda apagada y sin clientas, no pasa.

**Datos.** No hay datos que migrar. Las devoluciones de hoy cumplen los dos CHECK.

**Riesgos** (diseño 17.9):

- **Dinero.** No hay un camino nuevo para mover dinero: el mensaje solo cambia de dónde sale la fecha y qué dice la constancia. Con correo y WhatsApp lo guardado es igual, salvo la fila `CANCELAR_POR_CLIENTA` (lo prueba `reversa-0054.test.ts`). El reembolso que registra la tienda ya espera 24 h y avisa por correo, con cualquier medio.
- **Plazos.** La fecha deja de teclearse: no se puede adelantar ni equivocar. Los mensajes anteriores a la compra no salen. Un mensaje sin pedido marcado, en la conversación de una cuenta, sirve para cualquiera de sus pedidos: la dueña juzga por el texto. Si la clienta escribió primero por WhatsApp y después por mensaje, la dueña elige el medio que cuenta; WhatsApp con fecha tecleada sigue existiendo.
- **Identidad.** Con cuenta, la sesión pesa más que el teléfono. Con el enlace (invitada), pesa más o menos lo mismo que el teléfono (pregunta al abogado, abajo). Lo mitiga el correo «Cancelaste tu compra», que va al correo del pedido.
- **Huellas que ya fijó la cadena.** Después de la 0054, `aplicar-0048.sh verificar` y `aplicar-0049.sh verificar` darían «otra definición» para estas cinco. Ya están verificadas (marcas `0048-verificada` y `0049-verificada`) y sus archivos no se tocan: describen la base justo después de cada una. La huella de hoy de las cinco es la de la verificación 3 de esta sección.
- **Orden de las reversas:** la 0054 antes que la 0053 (la guarda de `reversa-0053.sql` se niega con `_constancia_chat` puesta).
- **Borrado a los 12 meses.** Una devolución puede apuntar a un mensaje que ya no existe: el panel muestra la copia de la nota y no enlaza a la conversación.

### Previas (solo lectura)

**a) Lo que la 0054 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0017, la 0036, la 0048, la 0049 o la 0053).

```sql
select falta from (
  select f as falta from unnest(array[
    'public.es_personal(public.rol_admin[])',
    'public._bloquear_pedido(uuid)',
    'public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)',
    'public._cancelacion_ya_hecha(uuid,uuid[])',
    'public._crear_cargo_envio_extra(uuid)',
    'public._devolver_hasta(timestamptz)',
    'public.aprobar_revision(uuid,uuid[],numeric,text,text,date)',
    'public.mensajes_de_pedido_panel(uuid,integer)'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos',
                             'public.devoluciones', 'public.auditoria_pedidos']) as t where to_regclass(t) is null
  union all
  select 'columna devoluciones.origen_aviso'
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.devoluciones'::regclass and attname = 'origen_aviso' and not attisdropped)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | false | 0053 | 20261003004736`.

```sql
select to_regprocedure('public._constancia_chat(uuid,text)') is null as sin_0054,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | 0054 | 20261003004736`, la 0054 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: esta cadena se aplica con la tienda apagada.

**c) Las cinco, como las dejó la cadena.** Esperado: **ninguna fila**. Compara el md5 del cuerpo sin espacios (los de la tabla 5.6 del contrato del chat), para que una diferencia de formato de producción no dé un falso ALTO. Con la 0054 ya aplicada salen las cinco con «otra definición».

```sql
with esperadas(firma, md5) as (values
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', '9583d221807ba0f288e5b0b86502cf9b'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'c61dc7454c45d07871a436106f957beb'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '4512a74a47fad3eff620fde636c18720'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', '8d28623b8d0c7415e5ebc2a2e7b2c8d9'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', '47d823b12337848454409a6b8a327455')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.** Esperado: `CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text]))) | false`. El nombre del CHECK es el que le puso Postgres en la 0036 (`0036_pedido_confiable.sql:293`); si sale vacío, **detente**: la 0054 lo quita por ese nombre y dejaría el viejo.

```sql
select (select pg_get_constraintdef(k.oid) from pg_constraint k
         where k.conrelid = 'public.devoluciones'::regclass
           and k.conname = 'devoluciones_origen_aviso_check') as check_origen,
       exists (select 1 from pg_attribute
                where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id'
                  and not attisdropped) as con_mensaje_id;
```

### Aplicar

Lo hace `chat.sh` (o `aplicar-0054.sh` suelto), después de la 0053: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0054. Registra la versión `0054` en `supabase_migrations.schema_migrations` y termina con la verificación. Los scripts son de P7 (`.superpowers/`, fuera de git).

### Verificación (solo lectura)

**1. Lo nuevo.** Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'función ' || f as falta from unnest(array[
    'public._mensajes_constancia(uuid)',
    'public._constancia_chat(uuid,text)',
    'public.mensajes_para_constancia_panel(uuid,integer)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'columna devoluciones.mensaje_id bigint'
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id'
                        and atttypid = 'bigint'::regtype and not attisdropped)
  union all
  select 'CHECK devoluciones_origen_aviso_check con chat'
   where not exists (select 1 from pg_constraint k
                      where k.conrelid = 'public.devoluciones'::regclass
                        and k.conname = 'devoluciones_origen_aviso_check' and k.convalidated
                        and pg_get_constraintdef(k.oid) like '%''chat''::text%')
  union all
  select 'CHECK devoluciones_mensaje_chat_check'
   where not exists (select 1 from pg_constraint k
                      where k.conrelid = 'public.devoluciones'::regclass
                        and k.conname = 'devoluciones_mensaje_chat_check' and k.convalidated)
  union all
  select 'comentario de devoluciones.mensaje_id'
   where coalesce(col_description('public.devoluciones'::regclass,
           (select attnum from pg_attribute
             where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id')::int), '')
         not like 'Mensaje del chat con que la clienta la pidió%'
) x order by 1;
```

**2. Permisos.** Las internas, nadie; la lista del panel, solo `authenticated` (con la sesión del personal: el rol se revisa adentro); las cinco de dinero, `authenticated` y `service_role`, como antes. Nadie de fuera (`anon`). Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._mensajes_constancia(uuid)', false, false),
  ('public._constancia_chat(uuid,text)', false, false),
  ('public.mensajes_para_constancia_panel(uuid,integer)', true, false),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', true, true),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', true, true),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', true, true),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', true, true),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', true, true)
)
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
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo, el mismo que da el archivo de la 0054, y sus atributos (como en la §0045): las tres nuevas y las cinco redefinidas, 8 renglones. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._mensajes_constancia(uuid)', 'b3ee2cb3908a0bfee114a79cb299e7d3', 'definer stable search_path="" lenguaje=sql strict=false devuelve=SETOF mensajes argumentos=p_pedido_id uuid'),
  ('public._constancia_chat(uuid,text)', '438beb493999e2ee38104ecc5b5815e2', 'definer stable search_path="" lenguaje=sql strict=false devuelve=record argumentos=p_pedido_id uuid, p_origen text, OUT mensaje_id bigint, OUT creado_en timestamp with time zone'),
  ('public.mensajes_para_constancia_panel(uuid,integer)', '9bb7c56b268abb77c3c1aa0f7c3c98bf', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_limite integer DEFAULT 20'),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', 'f28ee97cc8fdcf66a251f5ff2ee2715a', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_motivo text, p_destino text DEFAULT ''ofrecer_eleccion''::text, p_constancia jsonb DEFAULT NULL::jsonb, p_nota_interna text DEFAULT NULL::text'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '09a87035cd4361cf564df89a06e59d6b', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric DEFAULT NULL::numeric, p_referencia text DEFAULT NULL::text, p_fecha_transferencia date DEFAULT NULL::date'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', '0b29f47a0a5caf691e9dcede82118ad5', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] DEFAULT NULL::uuid[]'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', '5237e134dc25573f11b92e4985d2ce28', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_nota text'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', 'ccb665527e30df14f5c4d7cbd0f47a63', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamp with time zone, p_item_ids uuid[], p_nota text')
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

**4. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa `chat.sh`). Con la tienda apagada y sin mensajes, el panel no ofrece «Por mensaje en la tienda web»: todo se ve como antes.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó; después esta reversa y después la de la 0053. Si solo se revierte la base con el código nuevo publicado, la pestaña «Devoluciones» de Reembolsos se cae (pide `devoluciones.mensaje_id`).

- La corre `chat.sh reversa` (o `aplicar-0054.sh reversa`): es la primera, antes que la de la 0053.
- **Nada la detiene.** Vuelve las cinco a sus cuerpos de la 0048 y la 0049 (copias literales, con sus permisos), quita las tres nuevas y, al final, comprueba que las cinco quedaron con los md5 de antes.
- **`devoluciones`:** sin filas «chat», quita `devoluciones_mensaje_chat_check` y `mensaje_id` y regresa el CHECK de tres valores. Con alguna, esas dos cosas se quedan, sin error: es inofensivo, las funciones de antes no las usan (como el CHECK de `motivo_rechazo` en la reversa de la 0048).
- **Los datos se quedan:** las constancias «chat» de las compensaciones y de la bitácora y las filas `CANCELAR_POR_CLIENTA`. El panel viejo las muestra con el medio en crudo («chat»).
- Es re-ejecutable.

**Previas de la reversa (solo lectura).**

**i) Lo que quedó «por chat».** Informativa: cuántas devoluciones, compensaciones y filas de la bitácora tienen un mensaje como constancia, y cuántas filas `CANCELAR_POR_CLIENTA` hay. Con la tienda apagada y sin clientas, todo en `0`. Si `devoluciones_por_chat` no es `0`, la reversa deja `mensaje_id` y el CHECK con `'chat'` (arriba).

```sql
select (select count(*) from public.devoluciones where origen_aviso = 'chat') as devoluciones_por_chat,
       (select count(*) from public.compensaciones where constancia->>'medio' = 'chat') as compensaciones_por_chat,
       (select count(*) from public.auditoria_pedidos
         where datos_despues->'constancia'->>'medio' = 'chat' or datos_despues->>'origen' = 'chat') as bitacora_por_chat,
       (select count(*) from public.auditoria_pedidos where accion = 'CANCELAR_POR_CLIENTA') as cancelar_por_clienta;
```

**Verificación tras la reversa.**

**i) Lo nuevo ya no está.** Esperado: **ninguna fila**; cada fila dice qué se quedó.

```sql
select queda from (
  select 'función ' || f as queda from unnest(array[
    'public._mensajes_constancia(uuid)',
    'public._constancia_chat(uuid,text)',
    'public.mensajes_para_constancia_panel(uuid,integer)'
  ]) as f where to_regprocedure(f) is not null
) x order by 1;
```

**ii) Las cinco funciones, como antes de la 0054.** Esperado: **ninguna fila**. El md5 del cuerpo tal cual, el de los archivos de la 0048 y la 0049.

```sql
with esperadas(firma, md5) as (values
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', 'baf429901d27ce3b5f27eac218d706f9'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'cbefb689d9f067ba25fc30765ca144c5'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '2948e30383f62915bf4b82fbd408b658'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', 'cb0a42208a0d8b71820e4a419511c673'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', '12e485939137b8c44c2493e70060897b')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(p.prosrc) <> e.md5
 order by 1;
```

**iii) `devoluciones`.** Informativa. Sin filas «chat»: `false | CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text]))) | 0`. Con alguna: `true`, el CHECK con `'chat'::text` y cuántas.

```sql
select exists (select 1 from pg_attribute
                where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id'
                  and not attisdropped) as con_mensaje_id,
       (select pg_get_constraintdef(k.oid) from pg_constraint k
         where k.conrelid = 'public.devoluciones'::regclass
           and k.conname = 'devoluciones_origen_aviso_check') as check_origen,
       (select count(*) from public.devoluciones where origen_aviso = 'chat') as por_chat;
```

### Ensayo en local

- La 0054 dos veces con `psql -v ON_ERROR_STOP=1`, `reversa-0054.sql` dos veces y la 0054 dos veces más, sin errores; `npx supabase db reset` desde cero (0001 a 0054) deja las mismas funciones.
- `tests/integracion/constancia-chat.test.ts`: qué mensaje sirve (de la cuenta y de invitada, marcado con otro pedido, de la tienda, del minuto de la compra), el formato `chat:<id>`, la lista del panel y sus roles; y las cinco con un mensaje, con una fecha escrita, con un mensaje que no sirve, con «Reembolso» por transferencia y con WhatsApp, y sus firmas y permisos.
- `tests/rls/constancia-chat.test.ts`: quién ejecuta lo nuevo.
- `tests/integracion/reversa-0054.test.ts`, en una transacción que se deshace: reversa → H0 dos veces, 0054 → H1 dos veces, reversa → H0; con una devolución «chat» se quedan `mensaje_id` y el CHECK; la 0054 no aplica sin la 0053; y con correo o WhatsApp las cinco dejan lo mismo con la 0054 que sin ella, salvo `CANCELAR_POR_CLIENTA`.
- `tests/integracion/guarda-0054.test.ts`: la guarda deja pasar la pila y se detiene sin cada cosa que pide.
- `tests/integracion/runbook-0054.test.ts` corre aquí las previas a a d, la verificación 1 a 4 y las de la reversa tal como están escritas; la 1 ve lo que falta, la 2 un permiso de más o de menos y la 3 otra definición u otros atributos.
- `tests/constancia-chat.encendido.spec.ts`: la invitada escribe en «Mi pedido», la dueña registra «La clienta canceló…» eligiendo su mensaje y la bitácora lo dice; y una devolución desde Reembolsos con un mensaje. Con axe.

### Textos nuevos para el abogado

La 0054 no cambia nada de lo que ve la clienta en la tienda web ni en sus correos: los textos nuevos son del panel. Lo que sí cambia es que su mensaje cuenta como aviso, y eso pide estos textos del documento legal (diseño 18), que se publican antes de encender:

- **T&C 8.2**, suma: «Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.». Las dos «escríbenos por WhatsApp o correo» pasan a «escríbenos un mensaje, por WhatsApp o por correo». La **política 1.2**, el mismo cambio. Y el texto de «Mi pedido» en `por_validar` (diseño 17.7, lo publica la Parte 3): «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.»
- **T&C 14.4**, en lugar de su texto de hoy: «Un mensaje nuestro por WhatsApp o por los mensajes de la tienda web no arranca ningún plazo para ti: tus plazos siempre cuentan desde nuestro correo (cláusula 14.2). Tus mensajes sí cuentan como aviso: la fecha y hora de tu mensaje es la de tu aviso o tu solicitud.»
- **T&C 10.1** y **política 6.1**, suman: «No nos mandes tu CLABE en los mensajes de la tienda web.»
- **Aviso de privacidad, «5. Cuánto tiempo guardamos tus datos»**, en el renglón de los mensajes: «Si un mensaje tuyo sirvió para registrar algo de tu pedido (una cancelación, una devolución o reclamación, el envío de tus piezas en existencia o que nos escribiste a tiempo para pagar), copiamos su texto, su fecha y hora y su número al historial de ese pedido, que guardamos el mismo tiempo que tus pedidos.»

Para la dueña (panel; no van a la clienta): «Por mensaje en la tienda web», «¿Cuál mensaje?», «Sobre este pedido», «(solo fotos)», «Ver la conversación», «Elige el mensaje de la clienta.», «Elegir su mensaje», «Este pedido no tiene mensajes de la clienta en la tienda web.», «Mensaje en la tienda web n.º {número}: «{texto}»», «La clienta canceló · Avisó por mensaje en la tienda web el {fecha}: «{nota}»», «(lo registró la tienda por {medio})» y los textos de `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE`.

Pregunta para el abogado: el enlace de «Mi pedido» es portador (T&C 12.3) y cancelar en línea con él pide un código (T&C 8.2). ¿Un mensaje mandado con el enlace, sin código, vale como aviso de cancelación o de devolución? La propuesta es que sí, como hoy un WhatsApp desde el teléfono del pedido; la clienta recibe «Cancelaste tu compra» en su correo.

---

`````

Revisar que quedó así:

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a && grep -n "^## §005[34]\|^## Etapa B" docs/runbooks/antes-de-encender.md`
Expected: tres líneas, en este orden: `## §0053 · Chat entre clientas y la tienda`, `## §0054 · El mensaje como constancia` y `## Etapa B · lo que falta para encender`.

- [ ] **Step 4: Correr la prueba**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project integracion tests/integracion/runbook-0054.test.ts`
Expected: PASS, 8 pruebas (4 de texto y 4 en la pila); la de la reversa, saltada.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0054.test.ts`
Expected: PASS, 9 pruebas.

Si la verificación 3 da `otros atributos: …` en una de las tres nuevas, ver la nota de arriba de esta tarea. Si la previa a da una fila, la firma de una de las funciones que la 0054 usa sin redefinir no es la escrita: se compara con `select oid::regprocedure from pg_proc where proname = '<nombre>'` y se corrige la consulta (y la guarda no cambia: la guarda busca por nombre).

- [ ] **Step 5: Regresión de los runbooks**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0052.test.ts tests/integracion/runbook-0053.test.ts tests/integracion/runbook-0054.test.ts`
Expected: PASS los tres. `seccion()` de §0052 y de §0053 cortan en el siguiente `\n## `, así que §0054 no les cambia nada.

- [ ] **Step 6: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add docs/runbooks/antes-de-encender.md saskesita/tests/integracion/runbook-0054.test.ts
git commit -m "$(cat <<'MSG'
docs(0054): runbook §0054 del mensaje como constancia

Previas, verificación con la huella de 8 renglones, reversa, ensayo en
local y los textos para el abogado (diseño 16.7, 16.11, 17.9 y 18).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 6: `notaDeMensaje`, `mensajesParaConstancia`, `mensajesParaConstanciaAction` y `elegir-mensaje.tsx`

**Files:**
- Modify: `saskesita/src/lib/chat/reglas.ts`. Ancla: el final del archivo (lo último lo dejó P3·T1).
- Modify: `saskesita/tests/unit/chat-reglas.test.ts`. Anclas: la línea `  normalizarTextoChat,` del `import { … } from "@/lib/chat/reglas";` de arriba (P1·T2), y el final del archivo.
- Modify: `saskesita/src/lib/chat/tipos.ts`. Ancla: el final del archivo.
- Modify: `saskesita/src/lib/chat/leer.ts`. Anclas: la línea `  MensajesDePedido,` del `import type { … } from "@/lib/chat/tipos";` (la dejó P4·T2), y el final del archivo.
- Modify: `saskesita/src/lib/datos/acciones-chat-panel.ts`. Anclas: la línea `import type { ConversacionPanel } from "@/lib/chat/tipos";` (P4·T2) y el final del archivo.
- Modify (test): `saskesita/tests/contract/acciones-chat-panel.test.ts` (lo crea P4·T2). Anclas: la línea `  marcarLeidaPanelAction,` del `import { … } from "@/lib/datos/acciones-chat-panel";`, la línea `import { leerBandeja, leerConversacionPanel, mensajesDePedidoPanel } from "@/lib/chat/leer";`, la línea `import type { ConversacionPanel } from "@/lib/chat/tipos";` y el final del archivo (contrato, sección 6).
- Create: `saskesita/src/app/panel/_componentes/elegir-mensaje.tsx`
- Create: `saskesita/tests/unit/elegir-mensaje.test.ts`

**Interfaces:**
- Consumes:
  - `mensajes_para_constancia_panel(uuid, integer)` (T1) y su entrada de `src/types/supabase.ts`;
  - `UUID`, `createClient` y `capturarError` que ya importa `leer.ts` (P3·T3 y P4·T2);
  - `exigirMismoOrigen`, `createClient`, `esUuid`, `fallo`, `resolverRpc` y `ResultadoPanel` que ya usa `acciones-chat-panel.ts` (P4·T2; `resolverRpc` y `fallo` en `src/lib/datos/resultado-panel.ts:63` y `:25`);
  - `CLASES` (`src/app/panel/_componentes/accion-panel.tsx:87`) y `fechaHoraPanel` (`src/lib/comprobantes/revision.ts:135`);
  - el arnés `tests/unit/_arnes-react.ts` (`montar`, `buscar`, `texto`) y `clienteFalso` (`tests/helpers/panel-falso.ts`).
- Produces:
  - `export function notaDeMensaje(id: number, texto: string): string` (`reglas.ts`);
  - `export interface MensajeConstancia` (`tipos.ts`, la de «Interfaces que comparte todo el plan»);
  - `export async function mensajesParaConstancia(pedidoId: string): Promise<MensajeConstancia[]>` (`leer.ts`);
  - `export async function mensajesParaConstanciaAction(pedidoId: string): Promise<ResultadoPanel<{ mensajes: MensajeConstancia[] }>>` (`acciones-chat-panel.ts`);
  - `export function ElegirMensaje(p: { nombre: string; mensajes: MensajeConstancia[]; elegido: number | null; onElegir: (m: MensajeConstancia) => void })` (`elegir-mensaje.tsx`), que usan T7 y T8.

- [ ] **Step 1: Las pruebas que fallan (reglas y componente)**

En `saskesita/tests/unit/chat-reglas.test.ts`, inmediatamente después de la línea `  normalizarTextoChat,` del `import` de `@/lib/chat/reglas`, agregar:

```ts
  notaDeMensaje,
```

Y al final del archivo:

```ts

describe("notaDeMensaje (P6·T6; diseño 7.4 y 17.4)", () => {
  const PREFIJO = "Mensaje en la tienda web n.º 123: «";

  it("el texto del mensaje con su número, o «(solo fotos)» si no trae texto", () => {
    expect(notaDeMensaje(123, "Quiero cancelar mi pedido")).toBe(
      "Mensaje en la tienda web n.º 123: «Quiero cancelar mi pedido»",
    );
    expect(notaDeMensaje(7, "")).toBe("Mensaje en la tienda web n.º 7 (solo fotos)");
    expect(notaDeMensaje(7, " \n ")).toBe("Mensaje en la tienda web n.º 7 (solo fotos)");
  });

  it("recorta todo, con el prefijo, a 500 puntos de código (un mensaje llega a 2,000)", () => {
    const nota = notaDeMensaje(123, "a".repeat(2000));
    expect(Array.from(nota)).toHaveLength(500);
    expect(nota.startsWith(`${PREFIJO}aaa`)).toBe(true);
    expect(notaDeMensaje(123, "corto")).toBe(`${PREFIJO}corto»`);
  });

  it("no parte un emoji en el corte (Postgres rechaza medio par suelto)", () => {
    const nota = notaDeMensaje(123, "\u{1F600}".repeat(1000));
    const puntos = Array.from(nota);
    expect(puntos).toHaveLength(500);
    expect(puntos.at(-1)).toBe("\u{1F600}");
    expect(nota.length).toBe(PREFIJO.length + (500 - Array.from(PREFIJO).length) * 2);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(nota)).toBe(false);
  });
});
```

Crear `saskesita/tests/unit/elegir-mensaje.test.ts`:

```ts
/**
 * Parte 6 (0054) · «¿Cuál mensaje?» (diseño 7.5 y 17.6). El componente no tiene estado: se monta como función
 * con el arnés de `_arnes-react.ts` y se revisa el árbol que devuelve.
 */
import { describe, expect, it, vi } from "vitest";
import { ElegirMensaje } from "@/app/panel/_componentes/elegir-mensaje";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { buscar, montar, texto } from "./_arnes-react";

const CONV = "11111111-1111-4111-8111-111111111111";
const NUEVO: MensajeConstancia = {
  id: 42,
  conversacion_id: CONV,
  creado_en: "2026-12-28T18:30:00Z",
  texto: "Quiero cancelar mi pedido.\nGracias",
  sobre_este_pedido: true,
  fotos: 2,
};
const VIEJO: MensajeConstancia = {
  id: 7,
  conversacion_id: CONV,
  creado_en: "2026-12-27T10:00:00Z",
  texto: "",
  sobre_este_pedido: false,
  fotos: 1,
};

const radios = (a: unknown) => buscar(a, (n) => n.type === "input" && n.props?.type === "radio");

describe("ElegirMensaje (P6·T6)", () => {
  it("sin mensajes lo dice y no pinta radios", () => {
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [], elegido: null, onElegir: vi.fn() });
    expect(texto(a)).toBe("Este pedido no tiene mensajes de la clienta en la tienda web.");
    expect(radios(a)).toHaveLength(0);
  });

  it("un fieldset «¿Cuál mensaje?» con un radio por mensaje, en el orden en que llegan (del más nuevo al más viejo)", () => {
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [NUEVO, VIEJO], elegido: 42, onElegir: vi.fn() });
    expect(buscar(a, (n) => n.type === "fieldset")).toHaveLength(1);
    expect(texto(buscar(a, (n) => n.type === "legend")[0])).toBe("¿Cuál mensaje?");
    const r = radios(a);
    expect(r.map((x) => x.props?.value)).toEqual([42, 7]);
    expect(r.map((x) => x.props?.name)).toEqual(["m", "m"]);
    expect(r.map((x) => x.props?.checked)).toEqual([true, false]);
  });

  it("cada uno lleva fecha y hora, «Sobre este pedido», las fotos, el texto o «(solo fotos)», y «Ver la conversación»", () => {
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [NUEVO, VIEJO], elegido: null, onElegir: vi.fn() });
    const t = texto(a);
    expect(t).toContain(`${fechaHoraPanel(NUEVO.creado_en)} · Sobre este pedido · 2 fotos`);
    expect(t).toContain(`${fechaHoraPanel(VIEJO.creado_en)} · 1 foto`);
    expect(t.match(/Sobre este pedido/g)).toHaveLength(1);
    expect(t).toContain("Quiero cancelar mi pedido.\nGracias");
    expect(t).toContain("(solo fotos)");
    const enlaces = buscar(a, (n) => n.type === "a");
    expect(enlaces.map((e) => [texto(e), e.props?.href, e.props?.target, e.props?.rel])).toEqual([
      ["Ver la conversación", `/panel/mensajes/${CONV}`, "_blank", "noopener"],
      ["Ver la conversación", `/panel/mensajes/${CONV}`, "_blank", "noopener"],
    ]);
    expect(buscar(a, (n) => typeof n.props?.className === "string" && n.props.className.includes("whitespace-pre-wrap"))).toHaveLength(2);
    expect(t).not.toMatch(/\bapp\b/i);
  });

  it("elegir un radio llama onElegir con ese mensaje", () => {
    const onElegir = vi.fn();
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [NUEVO, VIEJO], elegido: null, onElegir });
    (radios(a)[1].props?.onChange as () => void)();
    expect(onElegir).toHaveBeenCalledWith(VIEJO);
  });
});
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/chat-reglas.test.ts tests/unit/elegir-mensaje.test.ts`
Expected: FAIL. En `chat-reglas.test.ts`, `notaDeMensaje is not a function` (las 3 nuevas; las de antes pasan); `elegir-mensaje.test.ts` no carga: `Failed to resolve import "@/app/panel/_componentes/elegir-mensaje"`.

- [ ] **Step 3: `notaDeMensaje`, `MensajeConstancia` y el componente**

Al final de `saskesita/src/lib/chat/reglas.ts`:

```ts

/**
 * La nota que llenan «¿Cuál mensaje?» y «Elegir su mensaje» (diseño 7.4, 17.4 y 17.6): el texto del mensaje con
 * su número. Todo, con el prefijo, se recorta a 500 puntos de código con Array.from: un mensaje llega a 2,000 y
 * las notas de la base piden de 5 a 500 (`0047_pagos_comprobantes.sql:250`, `0049_preventas_avisame.sql:3180`).
 * `slice` cuenta unidades UTF-16 y podría partir un emoji; Postgres rechaza ese JSON.
 */
export function notaDeMensaje(id: number, texto: string): string {
  const t = texto.trim();
  const nota = t === "" ? `Mensaje en la tienda web n.º ${id} (solo fotos)` : `Mensaje en la tienda web n.º ${id}: «${t}»`;
  return Array.from(nota).slice(0, 500).join("");
}
```

Al final de `saskesita/src/lib/chat/tipos.ts`:

```ts

/** mensajes_para_constancia_panel (5.6): un mensaje de la clienta que sirve de constancia para el pedido. */
export interface MensajeConstancia {
  id: number;
  conversacion_id: string;
  creado_en: string;
  texto: string;
  sobre_este_pedido: boolean;
  fotos: number;
}
```

Crear `saskesita/src/app/panel/_componentes/elegir-mensaje.tsx`:

```tsx
import { CLASES } from "@/app/panel/_componentes/accion-panel";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";

/**
 * «¿Cuál mensaje?» (diseño 7.5 y 17.6): un radio por mensaje de la clienta que sirve de constancia, del más nuevo
 * al más viejo (así llegan de mensajes_para_constancia_panel). No tiene estado: el formulario guarda cuál se eligió
 * y llena su nota con `notaDeMensaje`. Sin "use client" a propósito: recibe una función por props y solo la usan
 * componentes de cliente (cancelar-pedido, preventa-pedido, registrar-devolucion y acciones-esperando), así que
 * corre en el navegador con ellos. «Ver la conversación» abre el chat en otra pestaña; si el mensaje ya se borró
 * no sale aquí (la base solo da los que existen).
 */
export function ElegirMensaje({
  nombre,
  mensajes,
  elegido,
  onElegir,
}: {
  /** `name` de los radios: único en la página (el formulario lo arma con su `useId`). */
  nombre: string;
  mensajes: MensajeConstancia[];
  elegido: number | null;
  onElegir: (m: MensajeConstancia) => void;
}) {
  if (mensajes.length === 0) {
    return <p className="text-xs text-gris">Este pedido no tiene mensajes de la clienta en la tienda web.</p>;
  }
  return (
    <fieldset className="space-y-2">
      <legend className={CLASES.etiqueta}>¿Cuál mensaje?</legend>
      {mensajes.map((m) => (
        <div key={m.id} className="rounded-[10px] border border-linea bg-white p-2 text-xs">
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name={nombre}
              value={m.id}
              checked={elegido === m.id}
              onChange={() => onElegir(m)}
              className="mt-0.5"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-gris">
                {`${fechaHoraPanel(m.creado_en)}${m.sobre_este_pedido ? " · Sobre este pedido" : ""}${
                  m.fotos > 0 ? ` · ${m.fotos === 1 ? "1 foto" : `${m.fotos} fotos`}` : ""
                }`}
              </span>
              <span className="mt-1 line-clamp-3 block whitespace-pre-wrap break-words text-tinta">
                {m.texto.trim() === "" ? "(solo fotos)" : m.texto}
              </span>
            </span>
          </label>
          <a
            href={`/panel/mensajes/${m.conversacion_id}`}
            target="_blank"
            rel="noopener"
            className="mt-1 inline-block text-dorado-osc underline"
          >
            Ver la conversación
          </a>
        </div>
      ))}
    </fieldset>
  );
}
```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/chat-reglas.test.ts tests/unit/elegir-mensaje.test.ts`
Expected: PASS; las 3 nuevas de `chat-reglas.test.ts` y las 4 de `elegir-mensaje.test.ts`.

- [ ] **Step 5: La prueba de contrato que falla (lectura y acción)**

En `saskesita/tests/contract/acciones-chat-panel.test.ts` (lo crea P4·T2; contrato, sección 6: «Al final», un `describe` por tarea). Se reusan sus dobles (`m`, `sesion`, `llamadas`, `PEDIDO`, el `beforeEach`); no se cambia nada de lo que ya tiene.

- inmediatamente después de la línea `  marcarLeidaPanelAction,` del `import { … } from "@/lib/datos/acciones-chat-panel";`:

  ```ts
    mensajesParaConstanciaAction,
  ```

- la línea `import { leerBandeja, leerConversacionPanel, mensajesDePedidoPanel } from "@/lib/chat/leer";` pasa a:

  ```ts
  import { leerBandeja, leerConversacionPanel, mensajesDePedidoPanel, mensajesParaConstancia } from "@/lib/chat/leer";
  ```

- la línea `import type { ConversacionPanel } from "@/lib/chat/tipos";` pasa a:

  ```ts
  import type { ConversacionPanel, MensajeConstancia } from "@/lib/chat/tipos";
  ```

- al final del archivo:

  ```ts

  // P6·T6 · La lista de «¿Cuál mensaje?» (diseño 17.6): `mensajesParaConstancia` (leer.ts, para el primer render del
  // detalle del pedido) y `mensajesParaConstanciaAction` (para «Elegir su mensaje» de «Me escribió a tiempo»). Las dos
  // con la sesión. Sin la 0054 la lectura da [] y va a Sentry (16.3).
  describe("la lista de mensajes para la constancia (P6·T6)", () => {
    const LISTA: MensajeConstancia[] = [
      {
        id: 42,
        conversacion_id: CONV,
        creado_en: "2026-12-28T18:30:00Z",
        texto: "Quiero cancelar mi pedido",
        sobre_este_pedido: true,
        fotos: 0,
      },
    ];

    it("mensajesParaConstancia pide 20 con la sesión y regresa la lista", async () => {
      const sb = sesion({ mensajes_para_constancia_panel: { data: LISTA, error: null } });
      expect(await mensajesParaConstancia(PEDIDO)).toEqual(LISTA);
      expect(llamadas(sb, "mensajes_para_constancia_panel")).toEqual([{ p_pedido_id: PEDIDO, p_limite: 20 }]);
      expect(m.crearClienteAdmin).not.toHaveBeenCalled();
    });

    it("mensajesParaConstancia: un error (también sin la 0054) da [] y va a Sentry; algo que no es arreglo da []", async () => {
      const caida = { message: "Could not find the function public.mensajes_para_constancia_panel" };
      sesion({ mensajes_para_constancia_panel: { data: null, error: caida } });
      expect(await mensajesParaConstancia(PEDIDO)).toEqual([]);
      expect(m.capturarError).toHaveBeenCalledWith("chat.panel.mensajes_para_constancia_panel", caida, {});

      sesion({ mensajes_para_constancia_panel: { data: null, error: null } });
      expect(await mensajesParaConstancia(PEDIDO)).toEqual([]);
    });

    it("mensajesParaConstanciaAction revisa el origen antes que nada", async () => {
      m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
      await expect(mensajesParaConstanciaAction(PEDIDO)).rejects.toThrow("ORIGEN_INVALIDO");
      expect(m.createClient).not.toHaveBeenCalled();
    });

    it("mensajesParaConstanciaAction: un id sin forma de uuid da PEDIDO_INEXISTENTE sin llamar a la base", async () => {
      expect(await mensajesParaConstanciaAction("no-es-uuid")).toEqual({
        ok: false,
        codigo: "PEDIDO_INEXISTENTE",
        error: mensajeDeError("PEDIDO_INEXISTENTE"),
      });
      expect(m.createClient).not.toHaveBeenCalled();
    });

    it("mensajesParaConstanciaAction regresa los mensajes; sin datos, []", async () => {
      const sb = sesion({ mensajes_para_constancia_panel: { data: LISTA, error: null } });
      expect(await mensajesParaConstanciaAction(PEDIDO)).toEqual({ ok: true, datos: { mensajes: LISTA } });
      expect(llamadas(sb, "mensajes_para_constancia_panel")).toEqual([{ p_pedido_id: PEDIDO, p_limite: 20 }]);

      sesion({ mensajes_para_constancia_panel: { data: null, error: null } });
      expect(await mensajesParaConstanciaAction(PEDIDO)).toEqual({ ok: true, datos: { mensajes: [] } });
    });

    it("mensajesParaConstanciaAction: el error de la base llega con su código (ROL_INSUFICIENTE)", async () => {
      sesion({ mensajes_para_constancia_panel: { data: null, error: { message: "ROL_INSUFICIENTE" } } });
      expect(await mensajesParaConstanciaAction(PEDIDO)).toEqual({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
        error: mensajeDeError("ROL_INSUFICIENTE"),
      });
    });
  });
  ```

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project contract tests/contract/acciones-chat-panel.test.ts -t "P6·T6"`
Expected: FAIL, las 6: `mensajesParaConstancia is not a function` y `mensajesParaConstanciaAction is not a function` (vitest no se detiene al cargar: los nombres que faltan llegan como `undefined`). Las de P4·T2 siguen pasando sin `-t`.

- [ ] **Step 6: La lectura y la acción**

En `saskesita/src/lib/chat/leer.ts`, inmediatamente antes de la línea `  MensajesDePedido,` del `import type { … } from "@/lib/chat/tipos";`:

```ts
  MensajeConstancia,
```

Y al final del archivo:

```ts

/**
 * «¿Cuál mensaje?» (diseño 17.6): los mensajes de la clienta que sirven de constancia para este pedido, del más
 * nuevo al más viejo, con la sesión (la base revisa el rol). Un error, también sin la 0054, da `[]` y va a Sentry:
 * la opción del mensaje no sale y lo demás sigue como hoy (16.3).
 */
export async function mensajesParaConstancia(pedidoId: string): Promise<MensajeConstancia[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mensajes_para_constancia_panel", {
    p_pedido_id: pedidoId,
    p_limite: 20,
  });
  if (error) {
    capturarError("chat.panel.mensajes_para_constancia_panel", error, {});
    return [];
  }
  return Array.isArray(data) ? (data as unknown as MensajeConstancia[]) : [];
}
```

En `saskesita/src/lib/datos/acciones-chat-panel.ts`, la línea `import type { ConversacionPanel } from "@/lib/chat/tipos";` pasa a:

```ts
import type { ConversacionPanel, MensajeConstancia } from "@/lib/chat/tipos";
```

Y al final del archivo:

```ts

/**
 * «Elegir su mensaje» de «Me escribió a tiempo» (diseño 17.4 y 17.6): la misma lista del detalle del pedido, a
 * pedido. Con la sesión: la base revisa el rol (`ROL_INSUFICIENTE`). Sin la 0054 llega el error de la base y el
 * formulario lo muestra; teclear la hora sigue igual.
 */
export async function mensajesParaConstanciaAction(
  pedidoId: string,
): Promise<ResultadoPanel<{ mensajes: MensajeConstancia[] }>> {
  await exigirMismoOrigen();
  if (!esUuid(pedidoId)) return fallo("PEDIDO_INEXISTENTE");
  const supabase = await createClient();
  const r = resolverRpc<MensajeConstancia[] | null>(
    await supabase.rpc("mensajes_para_constancia_panel", { p_pedido_id: pedidoId, p_limite: 20 }),
  );
  if (!r.ok) return r;
  return { ok: true, datos: { mensajes: Array.isArray(r.datos) ? r.datos : [] } };
}
```

- [ ] **Step 7: Correr lo de esta tarea y las vecinas**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project contract tests/contract/acciones-chat-panel.test.ts tests/contract/acciones-chat.test.ts`
Expected: PASS; las 6 nuevas, y las de P3·T3 y P4·T2 sin cambios.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/chat-reglas.test.ts tests/unit/elegir-mensaje.test.ts tests/unit/rpc-revocadas.test.ts`
Expected: PASS. `rpc-revocadas.test.ts` no cambia: `mensajes_para_constancia_panel` lleva `grant` a `authenticated` (T1) y se llama con su nombre literal (G25).

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx tsc --noEmit && npx eslint src/lib/chat/reglas.ts src/lib/chat/tipos.ts src/lib/chat/leer.ts src/lib/datos/acciones-chat-panel.ts src/app/panel/_componentes/elegir-mensaje.tsx tests/unit/chat-reglas.test.ts tests/unit/elegir-mensaje.test.ts tests/contract/acciones-chat-panel.test.ts`
Expected: sin errores. Si `tsc` se queja de `p_limite` en la llamada, la entrada de `mensajes_para_constancia_panel` de `src/types/supabase.ts` (T1) no trae `p_limite?: number` en `Args`: se corrige ahí, como lo dé `npx supabase gen types typescript --local` en el scratchpad (G7).

- [ ] **Step 8: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/chat/reglas.ts saskesita/tests/unit/chat-reglas.test.ts saskesita/src/lib/chat/tipos.ts \
  saskesita/src/lib/chat/leer.ts saskesita/src/lib/datos/acciones-chat-panel.ts \
  saskesita/tests/contract/acciones-chat-panel.test.ts saskesita/src/app/panel/_componentes/elegir-mensaje.tsx \
  saskesita/tests/unit/elegir-mensaje.test.ts
git commit -m "$(cat <<'MSG'
feat(0054): «¿Cuál mensaje?» y la lista de mensajes para la constancia

notaDeMensaje recorta a 500 puntos de código sin partir emojis;
mensajesParaConstancia da [] sin la 0054 (diseño 16.3).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 7: Los formularios y las acciones

**Files:**
- Modify: `saskesita/src/lib/datos/acciones-cancelacion.ts`. Ancla: `export type MedioConstancia = "whatsapp" | "correo";` (`:42`).
- Modify: `saskesita/src/lib/datos/acciones-preventa.ts`. Ancla: las dos líneas `  origen: MedioConstancia;` y `  /** ISO; nulo = ahora: lo pone la base (B7-quater T1, [7]). */` de `registrarPedidoExistenciaAction` (`:85-86`).
- Modify: `saskesita/src/lib/datos/acciones-devoluciones.ts`. Anclas:
  - `import { capturarError } from "@/lib/observabilidad";` (`:6`);
  - `import type { EstadoPedido } from "@/types/database";` (`:15`);
  - `  renglones: { id: string; descripcion: string; cantidad: number; esPreventa: boolean }[];` (`:32`);
  - `  if (!data) return fallo("PEDIDO_INEXISTENTE");` y `  return {` (`:68-69`);
  - las dos líneas de `const SOLICITUD_YA_ABIERTA =` (`:95-96`);
  - en `registrarDevolucionAction`: `  origen: "correo" | "whatsapp";`, `  avisadoEn: string;` (`:101-102`) y `      p_avisado_en: e.avisadoEn,` (`:111`).
- Modify: `saskesita/src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx`. Anclas: las de cada paso (imports `:5-16`, props `:103` y `:132-133`, estado `:141`, `cancelarTienda` `:231-268`, `cancelarClienta` `:270-292`, `cancelarPreventa` `:294-327`, `selectorMedio` `:369-384`, la elección `:488-506`, la CLABE `:527` y las dos parejas `{campoCuando}`/`{casillaTelefono}` `:586-587` y `:651-652`).
- Modify: `saskesita/src/app/panel/pedidos/[id]/_componentes/preventa-pedido.tsx`. Anclas: `import type { MedioConstancia } from "@/lib/datos/acciones-cancelacion";` (`:8`), `  paqueteria,` y `  paqueteria: Paqueteria | null;` (`:61`, `:75`), `  const [medio, setMedio] = useState<MedioConstancia>("whatsapp");` (`:83`) y el bloque de «¿Por dónde lo pidió?» a «Registrar lo que pidió» (`:333-386`).
- Modify: `saskesita/src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx` (`:1-170`; anclas en cada paso).
- Modify: `saskesita/src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx` (`:1-141`; anclas en cada paso).
- Modify: `saskesita/src/app/panel/pedidos/[id]/page.tsx`. Anclas (las deja P4·T7): `import { mensajesDePedidoPanel } from "@/lib/chat/leer";`, `  const [extras, accesos, mensajesPedido, config] = await Promise.all([`, `    obtenerConfigCheckout(),`, `              paqueteria={pedido.paqueteria as Paqueteria | null}` (`<PreventaPedido`) y `                envioCosto={Number(pedido.envio_costo)}` (`<CancelarPedido`).
- Modify (test): `saskesita/tests/contract/acciones-detalle.test.ts` (final del archivo).
- Modify (test): `saskesita/tests/contract/acciones-devoluciones.test.ts`. Anclas: `vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));` (`:22`), `        renglones: [{ id: ITEM, descripcion: "Figura Kuromi · Única", cantidad: 1, esPreventa: false }],` (`:74`), el texto de `SOLICITUD_YA_ABIERTA` (`:163`) y el final del archivo.
- Modify (test): `saskesita/tests/unit/panel-vistas.test.ts`. Anclas: `const chatPanel = vi.hoisted(() => ({` (P4·T7) y el final del archivo.
- Modify (test): `saskesita/tests/postventa-panel-recorrido.dinero.spec.ts`. Ancla: el texto de `SOLICITUD_YA_ABIERTA` (`:667`), que espera el de hoy y cambia con esta tarea (contrato, sección 3, regla 1; contrato §2, P6·T7).

**Interfaces:**
- Consumes: `ElegirMensaje`, `notaDeMensaje`, `MensajeConstancia`, `mensajesParaConstancia` y `mensajesParaConstanciaAction` (T6); `mensajeDeError` y `conFallo` (`src/lib/errores/codigos.ts:253`, `:270`); `REEMBOLSO_POR_MENSAJE` (T2); las variables `mensajesPedido` y `config` del `Promise.all` del detalle (P4·T7).
- Produces:
  - `export type MedioConstancia = "whatsapp" | "correo" | \`chat:${number}\`;`
  - `PedidoParaDevolucion.mensajes: MensajeConstancia[]`;
  - `registrarDevolucionAction(e: { …; origen: MedioConstancia; avisadoEn: string | null; … })`;
  - las props `paraConstancia?: MensajeConstancia[]` de `CancelarPedido` y `PreventaPedido`;
  - en el detalle del pedido, la variable `paraConstancia` del `Promise.all`.

Lo que decide esta tarea (diseño 17.6, P6-8):
- **Con mensaje elegido** el navegador manda `chat:<id>`, `avisadoEn: null`, `telefonoCoincide: false` y, en `cancelarPedidoAction`, `fecha: ""` (la acción ya la manda nula). La hora la pone la base.
- **«Por mensaje en la tienda web»** es la primera opción, y la elegida por omisión, solo si el pedido tiene mensajes (`paraConstancia` o `pedido.mensajes` no vacíos). Sin mensajes, los formularios quedan como hoy, y las pruebas que ya existen no cambian.
- **Sin mensaje elegido**, cualquier registro avisa «Elige el mensaje de la clienta.» y no llama a la acción.
- **«Reembolso» por transferencia con mensaje:** no se piden CLABE, titular ni banco; sale el texto de `REEMBOLSO_POR_MENSAJE` con el botón «Ofrecerle elegir», y «✕ Confirmar cancelación» avisa ese mismo texto sin llamar a la acción (P6-5).
- **Selector escondido** («Ya se resolvió fuera de la tienda web» sin estar en camino): la constancia va con `whatsapp`, la fecha escrita y `telefono_coincide: false`.
- **«Me escribió a tiempo»:** «Elegir su mensaje» carga la lista con `mensajesParaConstanciaAction`; con uno elegido se esconde la hora y se manda `escribioEn = creado_en` del mensaje. Sin mensajes, «Este pedido no tiene mensajes de la clienta en la tienda web.» y la hora se teclea como hoy.

- [ ] **Step 1: Las pruebas de contrato que fallan**

Al final de `saskesita/tests/contract/acciones-detalle.test.ts`:

```ts

describe("constancia por mensaje en la tienda web (P6·T7; diseño 17.6)", () => {
  it("las cuatro mandan «chat:<id>» tal cual, sin hora (la pone la base con la del mensaje)", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarPedidoAction({
      pedidoId: PEDIDO,
      causa: "error_inventario",
      destino: "credito",
      constancia: { medio: "chat:42", fecha: "", telefono_coincide: false, nota: "Mensaje en la tienda web n.º 42: «Hola»" },
    });
    await registrarCancelacionClientaAction({
      pedidoId: PEDIDO,
      origen: "chat:42",
      avisadoEn: null,
      telefonoCoincide: false,
      nota: "Mensaje en la tienda web n.º 42: «Hola»",
      itemIds: null,
    });
    await cancelarSoloPreventaAction({
      pedidoId: PEDIDO,
      origen: "chat:42",
      avisadoEn: null,
      telefonoCoincide: false,
      nota: "Mensaje en la tienda web n.º 42: «Hola»",
      recibido: null,
    });
    await registrarPedidoExistenciaAction({
      pedidoId: PEDIDO,
      origen: "chat:42",
      avisadoEn: null,
      nota: "Mensaje en la tienda web n.º 42: «Hola»",
    });
    const args = (nombre: string) => sb.rpc.mock.calls.find(([n]) => n === nombre)?.[1];
    expect(args("cancelar_pedido_panel")).toMatchObject({
      p_constancia: { medio: "chat:42", fecha: null, telefono_coincide: false, nota: "Mensaje en la tienda web n.º 42: «Hola»" },
    });
    for (const nombre of ["cancelar_por_clienta_panel", "cancelar_solo_preventa_panel"])
      expect(args(nombre), nombre).toMatchObject({ p_origen: "chat:42", p_avisado_en: null, p_telefono_coincide: false });
    expect(args("enviar_existencia_mixto")).toEqual({
      p_pedido_id: PEDIDO,
      p_origen: "chat:42",
      p_avisado_en: null,
      p_nota: "Mensaje en la tienda web n.º 42: «Hola»",
    });
  });
});
```

En `saskesita/tests/contract/acciones-devoluciones.test.ts`:

- inmediatamente después de `vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));`:

  ```ts
  // P6·T7: la búsqueda suma los mensajes que sirven de constancia (diseño 17.6).
  const leer = vi.hoisted(() => ({ mensajesParaConstancia: vi.fn(async (_p: string) => [] as unknown[]) }));
  vi.mock("@/lib/chat/leer", () => leer);
  ```

- inmediatamente después de `        renglones: [{ id: ITEM, descripcion: "Figura Kuromi · Única", cantidad: 1, esPreventa: false }],`:

  ```ts
        mensajes: [],
  ```

- la línea del texto esperado de `SOLICITUD_YA_ABIERTA` (`:163`) pasa a:

  ```ts
          "Esta solicitud ya estaba registrada (con el mismo mensaje o la misma hora) o hay una devolución de este pedido que sigue abierta; no se creó otra. Si es otro mensaje, regístralo con su propia hora; otra devolución se registra cuando se resuelva la abierta.",
  ```

- al final del archivo:

  ```ts

  describe("constancia por mensaje en la tienda web (P6·T7; diseño 17.6)", () => {
    const MENSAJE = {
      id: 42,
      conversacion_id: "11111111-1111-4111-8111-111111111111",
      creado_en: "2026-12-28T18:30:00Z",
      texto: "Llegó rota",
      sobre_este_pedido: true,
      fotos: 1,
    };

    it("la búsqueda trae los mensajes del pedido para «¿Cuál mensaje?»", async () => {
      m.createClient.mockResolvedValue(
        clienteFalso({}, {
          pedidos: { id: PEDIDO, numero: "SK-01023", estado: "entregado", existencia_enviada_en: null, pedido_items: [] },
        }),
      );
      leer.mensajesParaConstancia.mockResolvedValueOnce([MENSAJE]);
      expect(await buscarPedidoDevolucionAction("SK-01023")).toMatchObject({ ok: true, datos: { mensajes: [MENSAJE] } });
      expect(leer.mensajesParaConstancia).toHaveBeenCalledWith(PEDIDO);
    });

    it("con mensaje manda «chat:<id>» y la hora nula (la pone la base)", async () => {
      const sb = clienteFalso({ registrar_devolucion_panel: { data: { devolucion_id: DEV, ya_existia: false }, error: null } });
      m.createClient.mockResolvedValue(sb);
      const r = await registrarDevolucionAction({
        pedidoId: PEDIDO,
        tipo: "garantia",
        origen: "chat:42",
        avisadoEn: null,
        itemIds: [ITEM],
        nota: "Mensaje en la tienda web n.º 42: «Llegó rota»",
      });
      expect(r).toEqual({ ok: true, datos: DEV });
      expect(sb.rpc).toHaveBeenCalledWith("registrar_devolucion_panel", {
        p_pedido_id: PEDIDO,
        p_tipo: "garantia",
        p_origen: "chat:42",
        p_avisado_en: null,
        p_item_ids: [ITEM],
        p_nota: "Mensaje en la tienda web n.º 42: «Llegó rota»",
      });
    });
  });
  ```

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project contract tests/contract/acciones-detalle.test.ts tests/contract/acciones-devoluciones.test.ts`
Expected: FAIL en `acciones-devoluciones.test.ts`, 3 pruebas: «devuelve los renglones vivos del pedido» y «la búsqueda trae los mensajes…» (`datos.mensajes` no viene) y «si ya había una solicitud abierta…» (el texto de antes). Las otras dos nuevas ya pasan en tiempo de ejecución, porque las acciones mandan el medio y la hora tal cual: quedan para fijar que siga así. Lo que sí falla es el tipo:

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx tsc --noEmit`
Expected: errores en las dos pruebas, del tipo `Type '"chat:42"' is not assignable to type 'MedioConstancia'` y `Type 'null' is not assignable to type 'string'`.

- [ ] **Step 2: Las acciones**

En `saskesita/src/lib/datos/acciones-cancelacion.ts`, la línea `export type MedioConstancia = "whatsapp" | "correo";` pasa a:

```ts
/**
 * P6 (diseño 17.2): «chat:<id>» es un mensaje de la clienta en la tienda web; la base toma su hora
 * (`mensajes.creado_en`) y con él la fecha y el teléfono van vacíos.
 */
export type MedioConstancia = "whatsapp" | "correo" | `chat:${number}`;
```

En `saskesita/src/lib/datos/acciones-preventa.ts`, las dos líneas `  origen: MedioConstancia;` y `  /** ISO; nulo = ahora: lo pone la base (B7-quater T1, [7]). */` pasan a:

```ts
  /** "whatsapp", "correo" o "chat:<id>" (P6, diseño 17.2): con un mensaje, la hora la pone la base. */
  origen: MedioConstancia;
  /** ISO; nulo = ahora: lo pone la base (B7-quater T1, [7]); con un mensaje, la hora del mensaje. */
```

En `saskesita/src/lib/datos/acciones-devoluciones.ts`:

- inmediatamente antes de `import { capturarError } from "@/lib/observabilidad";`:

  ```ts
  import { mensajesParaConstancia } from "@/lib/chat/leer";
  import type { MensajeConstancia } from "@/lib/chat/tipos";
  ```

- inmediatamente después de `import type { EstadoPedido } from "@/types/database";`:

  ```ts
  import type { MedioConstancia } from "./acciones-cancelacion";
  ```

- inmediatamente después de `  renglones: { id: string; descripcion: string; cantidad: number; esPreventa: boolean }[];`:

  ```ts
    /** P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia; [] sin la 0054. */
    mensajes: MensajeConstancia[];
  ```

- las dos líneas `  if (!data) return fallo("PEDIDO_INEXISTENTE");` y `  return {` pasan a:

  ```ts
    if (!data) return fallo("PEDIDO_INEXISTENTE");
    const mensajes = await mensajesParaConstancia(data.id);
    return {
  ```

- inmediatamente después de la línea `        })),` que cierra el `.map` de `renglones` (la última antes de `    },` y `  };` de esa función):

  ```ts
        mensajes,
  ```

- las dos líneas de `const SOLICITUD_YA_ABIERTA =` pasan a:

  ```ts
  const SOLICITUD_YA_ABIERTA =
    "Esta solicitud ya estaba registrada (con el mismo mensaje o la misma hora) o hay una devolución de este pedido que sigue abierta; no se creó otra. Si es otro mensaje, regístralo con su propia hora; otra devolución se registra cuando se resuelva la abierta.";
  ```

- en `saskesita/tests/postventa-panel-recorrido.dinero.spec.ts`, la línea del texto de `SOLICITUD_YA_ABIERTA` (`:667`) pasa a:

  ```ts
        "Esta solicitud ya estaba registrada (con el mismo mensaje o la misma hora) o hay una devolución de este pedido que sigue abierta; no se creó otra. Si es otro mensaje, regístralo con su propia hora; otra devolución se registra cuando se resuelva la abierta.",
  ```

- en `registrarDevolucionAction`, las líneas `  origen: "correo" | "whatsapp";` y `  avisadoEn: string;` pasan a:

  ```ts
    /** P6: "chat:<id>" es un mensaje de la clienta en la tienda web; con él `avisadoEn` va nulo. */
    origen: MedioConstancia;
    /** ISO; nulo con un mensaje (la base toma su hora). */
    avisadoEn: string | null;
  ```

  y `      p_avisado_en: e.avisadoEn,` pasa a `      p_avisado_en: e.avisadoEn ?? NULO,`.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project contract tests/contract/acciones-detalle.test.ts tests/contract/acciones-devoluciones.test.ts`
Expected: PASS, las dos completas.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx tsc --noEmit`
Expected: sin errores (los formularios todavía no usan `chat:`; `MedioConstancia` solo se amplió).

- [ ] **Step 3: Las pruebas de los formularios que fallan**

En `saskesita/tests/unit/panel-vistas.test.ts`, inmediatamente después de la línea `const chatPanel = vi.hoisted(() => ({` (P4·T7), agregar:

```ts
  // P6·T7: «Elegir su mensaje» de «Me escribió a tiempo».
  mensajesParaConstanciaAction: vi.fn(
    async (_p: string) =>
      ({ ok: true, datos: { mensajes: [] } }) as {
        ok: boolean;
        datos?: { mensajes: unknown[] };
        codigo?: string;
        error?: string;
      },
  ),
```

Y al final del archivo:

```ts

// P6·T7 · «Por mensaje en la tienda web» en los formularios de constancias (diseño 17.6; P6-5 y P6-8).
const { ElegirMensaje } = await import("@/app/panel/_componentes/elegir-mensaje");
const { notaDeMensaje } = await import("@/lib/chat/reglas");
const { mensajeDeError } = await import("@/lib/errores/codigos");

describe("Constancia por mensaje en la tienda web (P6·T7)", () => {
  const MENSAJE = {
    id: 42,
    conversacion_id: "c1",
    creado_en: "2026-12-28T18:30:00Z",
    texto: "Quiero cancelar mi pedido",
    sobre_este_pedido: true,
    fotos: 0,
  };
  const NOTA = notaDeMensaje(42, "Quiero cancelar mi pedido");
  const ELIGE = "Elige el mensaje de la clienta.";
  const elegirEn = (a: unknown) =>
    (props(buscar(a, (n) => n.type === ElegirMensaje)[0]).onElegir as (m: unknown) => void)(MENSAJE);
  const opciones = (a: unknown, id: string) =>
    buscar(props(campoPorId(a, "select", id)).children, (n) => n.type === "option").map((o) => props(o).value);
  const horas = (a: unknown) => campos(a, "input", (p) => p.type === "datetime-local" || p.type === "date");

  const cancelar = vi.mocked(cancelarPedidoAction);
  const clienta = vi.mocked(registrarCancelacionClientaAction);
  const existencia = vi.mocked(registrarPedidoExistenciaAction);
  beforeEach(() => {
    cancelar.mockClear();
    clienta.mockClear();
    existencia.mockClear();
    existencia.mockResolvedValue({ ok: true, datos: {} });
    devolucion.registrarDevolucionAction.mockClear();
    acciones.registrarClientaEscribioAction.mockClear();
    chatPanel.mensajesParaConstanciaAction.mockClear();
  });

  const base = {
    pedidoId: "pd",
    rondaEnRevision: false,
    conPagoAprobado: true,
    esAdministradora: true,
    preventaIds: [],
  };

  it("sin mensajes, CancelarPedido queda como hoy: solo WhatsApp y correo", () => {
    let a = montar(CancelarPedido, base);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, base);
    expect(opciones(a, "id-medio")).toEqual(["whatsapp", "correo"]);
    expect(buscar(a, (n) => n.type === ElegirMensaje)).toHaveLength(0);
  });

  it("«La clienta canceló…»: el mensaje va primero y elegido; sin fecha ni teléfono; pide elegir uno; manda chat:<id>", async () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, p);
    expect(opciones(a, "id-medio")).toEqual(["chat", "whatsapp", "correo"]);
    expect(props(campoPorId(a, "select", "id-medio")).value).toBe("chat");
    expect(texto(a)).toContain("Por mensaje en la tienda web");
    expect(horas(a)).toHaveLength(0);
    expect(campos(a, "input", (x) => x.type === "checkbox")).toHaveLength(0);

    pulsar(a, "Registrar cancelación de la clienta");
    a = montar(CancelarPedido, p);
    expect(error(a)).toBe(ELIGE);
    expect(clienta).not.toHaveBeenCalled();

    elegirEn(a);
    a = montar(CancelarPedido, p);
    expect(props(campoPorId(a, "textarea", "id-dijo")).value).toBe(NOTA);
    pulsar(a, "Registrar cancelación de la clienta");
    await esperar();
    expect(clienta).toHaveBeenCalledWith({
      pedidoId: "pd",
      origen: "chat:42",
      avisadoEn: null,
      telefonoCoincide: false,
      nota: NOTA,
      itemIds: null,
    });
  });

  it("con WhatsApp en el mismo pedido vuelven la fecha y la casilla, como hoy", () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, p);
    escribir(campoPorId(a, "select", "id-medio"), "whatsapp");
    a = montar(CancelarPedido, p);
    expect(buscar(a, (n) => n.type === ElegirMensaje)).toHaveLength(0);
    expect(horas(a)).toHaveLength(1);
    expect(campos(a, "input", (x) => x.type === "checkbox")).toHaveLength(1);
  });

  it("«Cancelar pedido» con «Reembolso» y un mensaje: sin CLABE, avisa y ofrece «Ofrecerle elegir»; con saldo a favor manda chat:<id>", async () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    elegirCausa(a, "error_inventario");
    escribir(campoPorId(a, "select", "id-destino"), "reembolso");
    a = montar(CancelarPedido, p);
    elegirEn(a);
    a = montar(CancelarPedido, p);
    expect(texto(a)).toContain(mensajeDeError("REEMBOLSO_POR_MENSAJE"));
    expect(campoPorId(a, "input", "id-clabe")).toBeUndefined();
    expect(horas(a)).toHaveLength(0);

    pulsar(a, "✕ Confirmar cancelación");
    a = montar(CancelarPedido, p);
    expect(error(a)).toBe(mensajeDeError("REEMBOLSO_POR_MENSAJE"));
    expect(cancelar).not.toHaveBeenCalled();

    pulsar(a, "Ofrecerle elegir");
    a = montar(CancelarPedido, p);
    expect(props(campoPorId(a, "select", "id-destino")).value).toBe("ofrecer_eleccion");

    escribir(campoPorId(a, "select", "id-destino"), "credito");
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    expect(cancelar).toHaveBeenCalledWith(
      expect.objectContaining({
        destino: "credito",
        constancia: { medio: "chat:42", fecha: "", telefono_coincide: false, nota: NOTA },
      }),
    );
  });

  it("«Ya se resolvió fuera de la tienda web» (selector escondido): WhatsApp y sin teléfono, como hoy", async () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    elegirCausa(a, "error_inventario");
    escribir(campoPorId(a, "select", "id-destino"), "fuera_del_sitio");
    a = montar(CancelarPedido, p);
    expect(campoPorId(a, "select", "id-medio")).toBeUndefined();
    escribir(campoPorId(a, "textarea", "id-nota"), "Le devolví en efectivo en la tienda");
    escribir(campoPorId(a, "input", "id-referencia"), "Recibo 12");
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    expect(cancelar).toHaveBeenCalledWith(
      expect.objectContaining({
        destino: "fuera_del_sitio",
        constancia: expect.objectContaining({ medio: "whatsapp", telefono_coincide: false }),
      }),
    );
  });

  it("PreventaPedido «¿Por dónde lo pidió?»: con el mensaje se esconde «Cuándo lo pidió» y manda chat:<id>", async () => {
    const renglon = {
      id: "r1", producto_nombre: "Pluma", variante_desc: null, cantidad: 1, es_preventa: true, saldo_monto: 10,
      llegada_prometida: null, llegada_registrada_en: null, cancelado_en: null, cancelacion_causa: null,
    };
    const p = {
      pedidoId: "pd", estado: "preventa_anticipo", esAdministradora: true, paqueteria: null,
      resumen: { preventa: [renglon], porLlegar: [renglon], mixto: true, atrasado: true },
      existencia: { listaEn: null, guia: null, cargoPendiente: false, enviadaEn: null, entregadaEn: null },
      paraConstancia: [MENSAJE],
    } as never;
    let a = montar(PreventaPedido, p);
    expect(opciones(a, "id-medio")).toEqual(["chat", "whatsapp", "correo"]);
    expect(texto(a)).not.toContain("Cuándo lo pidió");
    pulsar(a, "Registrar lo que pidió");
    a = montar(PreventaPedido, p);
    expect(error(a)).toBe(ELIGE);
    elegirEn(a);
    a = montar(PreventaPedido, p);
    expect(props(campoPorId(a, "input", "id-nota")).value).toBe(NOTA);
    pulsar(a, "Registrar lo que pidió");
    await esperar();
    expect(existencia).toHaveBeenCalledWith({ pedidoId: "pd", origen: "chat:42", avisadoEn: null, nota: NOTA });
  });

  it("RegistrarDevolucion «Llegó por»: con mensajes va primero; sin fecha; manda chat:<id> y la hora nula", async () => {
    devolucion.buscarPedidoDevolucionAction.mockResolvedValueOnce({
      ok: true,
      datos: {
        pedidoId: "pd",
        numero: "SK-01023",
        estado: "entregado",
        soloExistencia: false,
        renglones: [{ id: "r-ex", descripcion: "Figura Kuromi", cantidad: 1, esPreventa: false }],
        mensajes: [MENSAJE],
      },
    });
    let a = montar(RegistrarDevolucion, {});
    escribir(campos(a, "input")[0], "SK-01023");
    a = montar(RegistrarDevolucion, {});
    (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault() {} });
    await esperar();
    a = montar(RegistrarDevolucion, {});
    const llego = campos(a, "select")[1];
    expect(buscar(props(llego).children, (n) => n.type === "option").map((o) => props(o).value)).toEqual([
      "chat",
      "whatsapp",
      "correo",
    ]);
    expect(props(llego).value).toBe("chat");
    expect(horas(a)).toHaveLength(0);

    const enviar = () => (props(campos(a, "form")[1]).onSubmit as (e: unknown) => void)({ preventDefault() {} });
    enviar();
    a = montar(RegistrarDevolucion, {});
    expect(error(a)).toBe(ELIGE);
    expect(devolucion.registrarDevolucionAction).not.toHaveBeenCalled();

    elegirEn(a);
    a = montar(RegistrarDevolucion, {});
    expect(props(campos(a, "textarea")[0]).value).toBe(NOTA);
    enviar();
    await esperar();
    expect(devolucion.registrarDevolucionAction).toHaveBeenCalledWith(
      expect.objectContaining({ pedidoId: "pd", origen: "chat:42", avisadoEn: null, nota: NOTA }),
    );
  });

  describe("«Me escribió a tiempo» · «Elegir su mensaje»", () => {
    const fila = {
      pago_id: "pg", pedido_id: "pd", numero: "SK-01000", tipo: "transferencia_manual", concepto: "completo",
      monto: 500, esperando_aviso: false, pedido_estado: "pendiente_pago", vence_en: "2026-12-29T18:00:00Z",
      rondas_rechazadas: 3, ultimo_rechazo: "No se lee", previas: [], sin_subida: true, clienta_escribio_en: null,
    } as never;
    async function abrirYBuscar() {
      let a = montar(AccionesEsperando, { fila });
      pulsar(a, "Me escribió a tiempo");
      a = montar(AccionesEsperando, { fila });
      pulsar(a, "Elegir su mensaje");
      await esperar();
      return montar(AccionesEsperando, { fila });
    }

    it("carga los mensajes del pedido; al elegir uno se esconde la hora y se manda la del mensaje", async () => {
      chatPanel.mensajesParaConstanciaAction.mockResolvedValueOnce({ ok: true, datos: { mensajes: [MENSAJE] } });
      let a = await abrirYBuscar();
      expect(chatPanel.mensajesParaConstanciaAction).toHaveBeenCalledWith("pd");
      expect(props(buscar(a, (n) => n.type === ElegirMensaje)[0]).mensajes).toEqual([MENSAJE]);
      expect(horas(a)).toHaveLength(1);
      elegirEn(a);
      a = montar(AccionesEsperando, { fila });
      expect(horas(a)).toHaveLength(0);
      expect(props(campos(a, "textarea")[0]).value).toBe(NOTA);
      pulsar(a, "Guardar la marca");
      await esperar();
      expect(acciones.registrarClientaEscribioAction).toHaveBeenCalledWith({
        pagoId: "pg",
        escribioEn: MENSAJE.creado_en,
        nota: NOTA,
      });
    });

    it("sin mensajes, ElegirMensaje recibe [] (dice que no hay) y la hora se teclea como hoy", async () => {
      const a = await abrirYBuscar();
      expect(props(buscar(a, (n) => n.type === ElegirMensaje)[0]).mensajes).toEqual([]);
      expect(horas(a)).toHaveLength(1);
    });

    it("un error de la lectura sale bajo el botón", async () => {
      chatPanel.mensajesParaConstanciaAction.mockResolvedValueOnce({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
        error: mensajeDeError("ROL_INSUFICIENTE"),
      });
      const a = await abrirYBuscar();
      expect(error(a)).toBe(mensajeDeError("ROL_INSUFICIENTE"));
      expect(buscar(a, (n) => n.type === ElegirMensaje)).toHaveLength(0);
      expect(boton(a, "Elegir su mensaje")).toBeDefined();
    });
  });
});
```

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/panel-vistas.test.ts -t "P6·T7"`
Expected: FAIL. Pasan 3, que fijan lo de hoy: «sin mensajes…», «con WhatsApp en el mismo pedido…» y «Ya se resolvió fuera…». Fallan las otras 7: no hay opción `chat`, ni `ElegirMensaje`, ni «Elegir su mensaje».

- [ ] **Step 4: `cancelar-pedido.tsx`**

En `saskesita/src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx`:

1. La línea `import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";` pasa a:

   ```tsx
   import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
   import { ElegirMensaje } from "@/app/panel/_componentes/elegir-mensaje";
   ```

   y la línea `import { pesos } from "@/lib/formato";` pasa a:

   ```tsx
   import { notaDeMensaje } from "@/lib/chat/reglas";
   import type { MensajeConstancia } from "@/lib/chat/tipos";
   import { mensajeDeError } from "@/lib/errores/codigos";
   import { pesos } from "@/lib/formato";
   ```

2. La línea `  envioCosto = 0,` (la de los parámetros, `:103`) pasa a:

   ```tsx
     envioCosto = 0,
     paraConstancia = [],
   ```

   y las dos líneas `  /** B7 T0 (3): lo que pagó de envío el pedido (`envio_costo`); con 0 no se promete devolverlo. */` y `  envioCosto?: number;` pasan a:

   ```tsx
     /** B7 T0 (3): lo que pagó de envío el pedido (`envio_costo`); con 0 no se promete devolverlo. */
     envioCosto?: number;
     /** P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia; con alguno, «Por mensaje» va primero. */
     paraConstancia?: MensajeConstancia[];
   ```

3. La línea `  const [medio, setMedio] = useState<MedioConstancia>("whatsapp");` pasa a:

   ```tsx
     // P6 (diseño 17.6): con mensajes de la clienta en la tienda web, «Por mensaje» va primero y elegido.
     const [medio, setMedio] = useState<"chat" | "whatsapp" | "correo">(paraConstancia.length > 0 ? "chat" : "whatsapp");
     const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
   ```

4. La línea `  const campo = (sufijo: string) => `${id}-${sufijo}`;` pasa a:

   ```tsx
     const campo = (sufijo: string) => `${id}-${sufijo}`;
     // P6 (P6-8): con un mensaje no se pide fecha ni teléfono; la base toma la hora del mensaje.
     const conMensaje = paraConstancia.length > 0 && medio === "chat";
     const usaMensaje = pideEleccion && conMensaje;
     // P6-5: nunca una CLABE por mensaje; la clienta la pone en «Mi pedido» con un código a su correo.
     const reembolsoPorMensaje = usaMensaje && pideConstancia && destino === "reembolso" && reembolsoPor !== "mercadopago";

     /** El medio que va a la base; con «Por mensaje» y sin mensaje elegido lo avisa y da null. */
     function medioElegido(): MedioConstancia | null {
       if (medio !== "chat") return medio;
       if (elegido) return `chat:${elegido.id}` as const;
       avisar("Elige el mensaje de la clienta.");
       return null;
     }

     function elegir(m: MensajeConstancia) {
       setElegido(m);
       setNota(notaDeMensaje(m.id, m.texto));
     }
   ```

5. `cancelarTienda` (de `  function cancelarTienda() {` a su `}`) pasa a:

   ```tsx
     function cancelarTienda() {
       if (!causa) {
         avisar("Elige la causa de la cancelación.");
         return;
       }
       // Con el selector escondido («Ya se resolvió fuera»), la constancia va como antes: WhatsApp (diseño 17.6).
       const medioConstancia = pideEleccion ? medioElegido() : "whatsapp";
       if (medioConstancia === null) return;
       if (reembolsoPorMensaje) {
         avisar(mensajeDeError("REEMBOLSO_POR_MENSAJE"));
         return;
       }
       if (fuera && nota.trim().length < 5) {
         avisar("Copia lo que eligió la clienta (mínimo 5 letras).");
         return;
       }
       if (fuera && !usaMensaje && !coincide) {
         avisar("Confirma que el teléfono del mensaje coincide con el del pedido.");
         return;
       }
       const constancia: Constancia | null = pideNota
         ? {
             medio: medioConstancia,
             // B7-quater T1 ([8]): vacía se manda vacía (la acción la manda nula); «hoy» en la tienda lo pone la base.
             // P6: con un mensaje, siempre vacía (la base guarda el día y la hora del mensaje).
             fecha: usaMensaje ? "" : fecha,
             telefono_coincide: pideEleccion && !usaMensaje && coincide,
             nota: nota.trim(),
             ...(destino === "reembolso" && reembolsoPor !== "mercadopago"
               ? { clabe: clabe.replace(/\D/g, ""), titular: titular.trim(), banco: banco.trim() }
               : {}),
             ...(destino === "fuera_del_sitio" ? { referencia: referencia.trim() } : {}),
           }
         : null;
       ejecutar(
         () =>
           cancelarPedidoAction({
             pedidoId,
             causa,
             notaInterna: notaInterna.trim(),
             destino: conPagoAprobado ? destino : "ofrecer_eleccion",
             constancia,
           }),
         `¿Cancelar este pedido? ${queSePasa}`,
       );
     }
   ```

6. En `cancelarClienta`, de su primera línea a la línea `          origen: medio,` (inclusive), y las tres que siguen, quedan así (el resto no cambia):

   ```tsx
     function cancelarClienta() {
       const origen = medioElegido();
       if (origen === null) return;
       if (nota.trim().length < 5) {
         avisar("Copia lo que dijo la clienta (mínimo 5 letras).");
         return;
       }
       if (!conMensaje && !coincide) {
         avisar("Confirma que el teléfono del mensaje coincide con el del pedido.");
         return;
       }
       ejecutar(
         () =>
           registrarCancelacionClientaAction({
             pedidoId,
             origen,
             // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()), no el reloj de la computadora.
             // P6: con un mensaje, nulo (la base toma la hora del mensaje).
             avisadoEn: !conMensaje && fechaHora ? new Date(fechaHora).toISOString() : null,
             telefonoCoincide: !conMensaje && coincide,
   ```

   Es decir: la función empieza con las dos líneas de `origen`, la revisión del teléfono suma `!conMensaje &&`, `origen: medio,` pasa a `origen,`, y `avisadoEn` y `telefonoCoincide` cambian como arriba.

7. En `cancelarPreventa`, lo mismo: la función empieza con

   ```tsx
     function cancelarPreventa() {
       const origen = medioElegido();
       if (origen === null) return;
   ```

   `    if (!coincide) {` pasa a `    if (!conMensaje && !coincide) {`, y en la llamada a `cancelarSoloPreventaAction` las tres líneas `          origen: medio,`, `          avisadoEn: fechaHora ? new Date(fechaHora).toISOString() : null,` y `          telefonoCoincide: coincide,` pasan a:

   ```tsx
             origen,
             // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()), no el reloj de la computadora.
             // P6: con un mensaje, nulo (la base toma la hora del mensaje).
             avisadoEn: !conMensaje && fechaHora ? new Date(fechaHora).toISOString() : null,
             telefonoCoincide: !conMensaje && coincide,
   ```

   (la línea de comentario `          // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()), no el reloj de la computadora.` que ya estaba entre `origen` y `avisadoEn` se queda una sola vez).

   Nota: las líneas `          origen: medio,` y `          telefonoCoincide: coincide,` salen dos veces en el archivo (en `cancelarClienta` y en `cancelarPreventa`); se editan dentro de cada función, no con «reemplazar todo».

8. `selectorMedio` (de `  const selectorMedio = (etiqueta: string) => (` a su `  );`) pasa a:

   ```tsx
     const selectorMedio = (etiqueta: string) => (
       <div>
         <label htmlFor={campo("medio")} className={CLASES.etiqueta}>
           {etiqueta}
         </label>
         <select
           id={campo("medio")}
           className={CLASES.campo}
           value={medio}
           onChange={(e) => setMedio(e.target.value as "chat" | "whatsapp" | "correo")}
         >
           {paraConstancia.length > 0 ? <option value="chat">Por mensaje en la tienda web</option> : null}
           <option value="whatsapp">Por WhatsApp</option>
           <option value="correo">Por correo</option>
         </select>
       </div>
     );
     const elegirMensaje = (
       <ElegirMensaje nombre={campo("mensaje")} mensajes={paraConstancia} elegido={elegido?.id ?? null} onElegir={elegir} />
     );
   ```

9. El bloque de la elección en «Cancelar pedido» (de `          {pideEleccion ? (` a su `          ) : null}`, `:488-506`) pasa a:

   ```tsx
             {pideEleccion ? (
               <>
                 {selectorMedio("¿Por dónde lo eligió?")}
                 {conMensaje ? (
                   elegirMensaje
                 ) : (
                   <>
                     <div>
                       <label htmlFor={campo("fecha")} className={CLASES.etiqueta}>
                         Fecha del mensaje (vacío = hoy)
                       </label>
                       <input
                         id={campo("fecha")}
                         type="date"
                         max={hoy}
                         className={CLASES.campo}
                         value={fecha}
                         onChange={(e) => setFecha(e.target.value)}
                       />
                     </div>
                     {casillaTelefono}
                   </>
                 )}
               </>
             ) : null}
   ```

10. La línea `          {pideConstancia && destino === "reembolso" && reembolsoPor !== "mercadopago" ? (` pasa a:

    ```tsx
              {reembolsoPorMensaje ? (
                <div className="space-y-2 rounded-sm border border-dorado bg-[#fdf3e0] px-3 py-2 text-xs text-dorado-osc">
                  <p>{mensajeDeError("REEMBOLSO_POR_MENSAJE")}</p>
                  <button type="button" className={CLASES.secundario} onClick={() => setDestino("ofrecer_eleccion")}>
                    Ofrecerle elegir
                  </button>
                </div>
              ) : null}
              {pideConstancia && destino === "reembolso" && reembolsoPor !== "mercadopago" && !reembolsoPorMensaje ? (
    ```

11. Las dos parejas de líneas `          {campoCuando}` y `          {casillaTelefono}` (en «Solo la preventa» y en «La clienta canceló», `:586-587` y `:651-652`) pasan, cada una, a:

    ```tsx
              {conMensaje ? (
                elegirMensaje
              ) : (
                <>
                  {campoCuando}
                  {casillaTelefono}
                </>
              )}
    ```

    Con el Edit: `old_string` = esas dos líneas juntas, `replace_all: true` (salen exactamente dos veces).

Comprobar el orden: `usaMensaje` y `reembolsoPorMensaje` usan `pideEleccion` y `pideConstancia`, que se calculan antes de `campo` (`:212-214`); `medioElegido` y `elegir` son funciones y se pueden llamar desde `cancelarTienda` aunque estén escritas antes.

- [ ] **Step 5: `preventa-pedido.tsx`**

En `saskesita/src/app/panel/pedidos/[id]/_componentes/preventa-pedido.tsx`:

1. Inmediatamente antes de `import { ETIQUETA_CANCELACION_PREVENTA } from "@/lib/avisos/cancelacion-panel";`:

   ```tsx
   import { ElegirMensaje } from "@/app/panel/_componentes/elegir-mensaje";
   ```

   e inmediatamente antes de `import { fechaHoraPanel } from "@/lib/comprobantes/revision";`:

   ```tsx
   import { notaDeMensaje } from "@/lib/chat/reglas";
   import type { MensajeConstancia } from "@/lib/chat/tipos";
   ```

2. En los parámetros, la línea `  paqueteria,` pasa a:

   ```tsx
     paqueteria,
     paraConstancia = [],
   ```

   y en el tipo, `  paqueteria: Paqueteria | null;` pasa a:

   ```tsx
     paqueteria: Paqueteria | null;
     /** P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia; con alguno, «Por mensaje» va primero. */
     paraConstancia?: MensajeConstancia[];
   ```

3. `  const [medio, setMedio] = useState<MedioConstancia>("whatsapp");` pasa a:

   ```tsx
     const [medio, setMedio] = useState<"chat" | "whatsapp" | "correo">(paraConstancia.length > 0 ? "chat" : "whatsapp");
     const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
   ```

4. Del `<div>` que contiene `<label htmlFor={campo("medio")} className={CLASES.etiqueta}>` hasta el `</button>` de «Registrar lo que pidió» (`:333-386`), queda así:

   ```tsx
                 <div>
                   <label htmlFor={campo("medio")} className={CLASES.etiqueta}>
                     ¿Por dónde lo pidió?
                   </label>
                   <select
                     id={campo("medio")}
                     className={CLASES.campo}
                     value={medio}
                     onChange={(e) => setMedio(e.target.value as "chat" | "whatsapp" | "correo")}
                   >
                     {paraConstancia.length > 0 ? <option value="chat">Por mensaje en la tienda web</option> : null}
                     <option value="whatsapp">Por WhatsApp</option>
                     <option value="correo">Por correo</option>
                   </select>
                 </div>
                 {medio === "chat" ? (
                   <ElegirMensaje
                     nombre={campo("mensaje")}
                     mensajes={paraConstancia}
                     elegido={elegido?.id ?? null}
                     onElegir={(m) => {
                       setElegido(m);
                       setNota(notaDeMensaje(m.id, m.texto));
                     }}
                   />
                 ) : (
                   <div>
                     <label htmlFor={campo("cuando")} className={CLASES.etiqueta}>
                       Cuándo lo pidió (vacío = ahora)
                     </label>
                     <input
                       id={campo("cuando")}
                       type="datetime-local"
                       max={ahora}
                       className={CLASES.campo}
                       value={cuando}
                       onChange={(e) => setCuando(e.target.value)}
                     />
                   </div>
                 )}
                 <div>
                   <label htmlFor={campo("nota")} className={CLASES.etiqueta}>
                     Qué dijo (copia su mensaje)
                   </label>
                   <input id={campo("nota")} className={CLASES.campo} value={nota} onChange={(e) => setNota(e.target.value)} />
                 </div>
                 <button
                   type="button"
                   disabled={pendiente}
                   className={CLASES.secundario}
                   onClick={() => {
                     let origen: MedioConstancia;
                     if (medio !== "chat") origen = medio;
                     else if (elegido) origen = `chat:${elegido.id}` as const;
                     else {
                       avisar("Elige el mensaje de la clienta.");
                       return;
                     }
                     if (nota.trim().length < 5) {
                       avisar("Copia lo que dijo la clienta (mínimo 5 letras).");
                       return;
                     }
                     ejecutar(() =>
                       registrarPedidoExistenciaAction({
                         pedidoId,
                         origen,
                         // B7-quater T1 ([7]): vacío = ahora lo pone la base (now()); P6: con un mensaje, su hora.
                         avisadoEn: medio !== "chat" && cuando ? new Date(cuando).toISOString() : null,
                         nota,
                       }),
                     );
                   }}
                 >
                   Registrar lo que pidió
                 </button>
   ```

   (`medio === "chat"` solo puede pasar con mensajes: la opción y el valor inicial dependen de `paraConstancia`.)

- [ ] **Step 6: `registrar-devolucion.tsx`**

En `saskesita/src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx`:

1. `import { conFallo } from "@/lib/errores/codigos";` pasa a:

   ```tsx
   import { notaDeMensaje } from "@/lib/chat/reglas";
   import type { MensajeConstancia } from "@/lib/chat/tipos";
   import type { MedioConstancia } from "@/lib/datos/acciones-cancelacion";
   import { conFallo } from "@/lib/errores/codigos";
   ```

   y `import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";` pasa a:

   ```tsx
   import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
   import { ElegirMensaje } from "../../_componentes/elegir-mensaje";
   ```

2. `  const { pendiente, error, ejecutar } = useAccionPanel();` pasa a `  const { pendiente, error, ejecutar, avisar } = useAccionPanel();`.

3. `  const [origen, setOrigen] = useState<"correo" | "whatsapp">("whatsapp");` pasa a:

   ```tsx
     const [origen, setOrigen] = useState<"chat" | "correo" | "whatsapp">("whatsapp");
     const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
   ```

4. Inmediatamente después de la línea `  const renglones = pedido?.soloExistencia ? pedido.renglones.filter((r) => !r.esPreventa) : (pedido?.renglones ?? []);`:

   ```tsx
     // P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia ([] sin la 0054).
     const mensajes = pedido?.mensajes ?? [];
   ```

5. Las dos líneas `      setPedido(r.datos);` y `      setPiezas([]);` pasan a:

   ```tsx
         setPedido(r.datos);
         setPiezas([]);
         // Con mensajes, «Por mensaje en la tienda web» va primero y elegido.
         setOrigen((r.datos.mensajes ?? []).length > 0 ? "chat" : "whatsapp");
         setElegido(null);
   ```

6. `registrar` (de `  function registrar(e: React.FormEvent) {` a su `}`) pasa a:

   ```tsx
     function registrar(e: React.FormEvent) {
       e.preventDefault();
       if (!pedido) return;
       let medio: MedioConstancia;
       if (origen !== "chat") medio = origen;
       else if (elegido) medio = `chat:${elegido.id}` as const;
       else {
         avisar("Elige el mensaje de la clienta.");
         return;
       }
       const todas = piezas.length === 0 || piezas.length === renglones.length;
       ejecutar(() =>
         registrarDevolucionAction({
           pedidoId: pedido.pedidoId,
           tipo,
           origen: medio,
           // P6: con un mensaje, nula (la base toma la hora del mensaje).
           avisadoEn: origen === "chat" ? null : new Date(avisadoEn).toISOString(),
           itemIds: todas ? null : piezas,
           nota,
         }),
       );
     }
   ```

7. Del `<label className="block">` de «Llegó por» al `</label>` de «Fecha y hora del mensaje» (`:108-129`), queda así:

   ```tsx
             <label className="block">
               <span className={CLASES.etiqueta}>Llegó por</span>
               <select
                 value={origen}
                 onChange={(e) => setOrigen(e.target.value as "chat" | "correo" | "whatsapp")}
                 className={CLASES.campo}
               >
                 {mensajes.length > 0 ? <option value="chat">Mensaje en la tienda web</option> : null}
                 <option value="whatsapp">WhatsApp</option>
                 <option value="correo">Correo</option>
               </select>
             </label>
             {origen === "chat" ? (
               <ElegirMensaje
                 nombre="devolucion-mensaje"
                 mensajes={mensajes}
                 elegido={elegido?.id ?? null}
                 onElegir={(m) => {
                   setElegido(m);
                   setNota(notaDeMensaje(m.id, m.texto));
                 }}
               />
             ) : (
               <label className="block">
                 <span className={CLASES.etiqueta}>Fecha y hora del mensaje</span>
                 <input
                   type="datetime-local"
                   value={avisadoEn}
                   max={ahora}
                   onChange={(e) => setAvisadoEn(e.target.value)}
                   required
                   className={CLASES.campo}
                 />
               </label>
             )}
   ```

- [ ] **Step 7: `acciones-esperando.tsx`**

En `saskesita/src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx`:

1. `import { useState } from "react";` pasa a `import { useState, useTransition } from "react";`; `import { iniciarPlazoLiquidacionAction } from "@/lib/datos/acciones-preventa";` pasa a:

   ```tsx
   import { notaDeMensaje } from "@/lib/chat/reglas";
   import type { MensajeConstancia } from "@/lib/chat/tipos";
   import { mensajesParaConstanciaAction } from "@/lib/datos/acciones-chat-panel";
   import { iniciarPlazoLiquidacionAction } from "@/lib/datos/acciones-preventa";
   import { conFallo } from "@/lib/errores/codigos";
   ```

   y `import { BotonesContraEntrega } from "../../_componentes/botones-contra-entrega";` pasa a:

   ```tsx
   import { BotonesContraEntrega } from "../../_componentes/botones-contra-entrega";
   import { ElegirMensaje } from "../../_componentes/elegir-mensaje";
   ```

2. `  const [nota, setNota] = useState("");` pasa a:

   ```tsx
     const [nota, setNota] = useState("");
     // P6 (diseño 17.4): «Elegir su mensaje» carga los mensajes del pedido a pedido; null = todavía no.
     const [mensajes, setMensajes] = useState<MensajeConstancia[] | null>(null);
     const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
     const [buscando, iniciar] = useTransition();
   ```

3. Inmediatamente antes de `  function guardarMarca() {`:

   ```tsx
     function buscarMensajes() {
       iniciar(async () => {
         const r = await conFallo(mensajesParaConstanciaAction(fila.pedido_id));
         if (!r.ok) {
           avisar(r.error);
           return;
         }
         avisar(null);
         setMensajes(r.datos.mensajes);
       });
     }

     function elegir(m: MensajeConstancia) {
       setElegido(m);
       setNota(notaDeMensaje(m.id, m.texto));
     }

   ```

4. En `guardarMarca`, `    if (!escribioEn) return avisar("Escribe la fecha y la hora de su mensaje.");` pasa a `    if (!elegido && !escribioEn) return avisar("Escribe la fecha y la hora de su mensaje.");`, y `          escribioEn: new Date(escribioEn).toISOString(),` pasa a:

   ```tsx
             // P6: con un mensaje elegido, su hora (la base revisa que sea antes del fin del plazo).
             escribioEn: elegido ? elegido.creado_en : new Date(escribioEn).toISOString(),
   ```

5. Del `<label className="block">` de «Fecha y hora de su mensaje» a su `</label>` (`:103-112`), queda así:

   ```tsx
               {mensajes === null ? (
                 <button type="button" disabled={pendiente || buscando} className={CLASES.secundario} onClick={buscarMensajes}>
                   Elegir su mensaje
                 </button>
               ) : (
                 <ElegirMensaje
                   nombre={`escribio-${fila.pago_id}`}
                   mensajes={mensajes}
                   elegido={elegido?.id ?? null}
                   onElegir={elegir}
                 />
               )}
               {elegido ? null : (
                 <label className="block">
                   <span className={CLASES.etiqueta}>Fecha y hora de su mensaje</span>
                   <input
                     type="datetime-local"
                     max={maxEscribio}
                     value={escribioEn}
                     onChange={(e) => setEscribioEn(e.target.value)}
                     className={CLASES.campo}
                   />
                 </label>
               )}
   ```

- [ ] **Step 8: El detalle del pedido carga la lista**

En `saskesita/src/app/panel/pedidos/[id]/page.tsx`:

- `import { mensajesDePedidoPanel } from "@/lib/chat/leer";` pasa a `import { mensajesDePedidoPanel, mensajesParaConstancia } from "@/lib/chat/leer";`;
- `  const [extras, accesos, mensajesPedido, config] = await Promise.all([` pasa a `  const [extras, accesos, mensajesPedido, config, paraConstancia] = await Promise.all([`;
- inmediatamente después de `    obtenerConfigCheckout(),` va `    mensajesParaConstancia(pedido.id),`;
- inmediatamente después de `              paqueteria={pedido.paqueteria as Paqueteria | null}` (dentro de `<PreventaPedido`) va `              paraConstancia={paraConstancia}`;
- inmediatamente después de `                envioCosto={Number(pedido.envio_costo)}` (dentro de `<CancelarPedido`) va `                paraConstancia={paraConstancia}`.

La página ya exige administradora o auxiliar (`requiereRol(["administradora", "auxiliar"])`, `:115`), los mismos roles de `mensajes_para_constancia_panel`.

- [ ] **Step 9: Correr las pruebas**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/panel-vistas.test.ts`
Expected: PASS, todo el archivo (las 10 nuevas y las de antes, que no tienen mensajes y quedan como hoy).

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project contract tests/contract/acciones-detalle.test.ts tests/contract/acciones-devoluciones.test.ts tests/contract/acciones-chat-panel.test.ts`
Expected: PASS.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx tsc --noEmit && npx eslint src/lib/datos/acciones-cancelacion.ts src/lib/datos/acciones-preventa.ts src/lib/datos/acciones-devoluciones.ts "src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx" "src/app/panel/pedidos/[id]/_componentes/preventa-pedido.tsx" src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx "src/app/panel/pedidos/[id]/page.tsx" tests/unit/panel-vistas.test.ts tests/contract/acciones-detalle.test.ts tests/contract/acciones-devoluciones.test.ts`
Expected: sin errores.

- [ ] **Step 10: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/datos/acciones-cancelacion.ts saskesita/src/lib/datos/acciones-preventa.ts \
  saskesita/src/lib/datos/acciones-devoluciones.ts \
  "saskesita/src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx" \
  "saskesita/src/app/panel/pedidos/[id]/_componentes/preventa-pedido.tsx" \
  saskesita/src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx \
  saskesita/src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx \
  "saskesita/src/app/panel/pedidos/[id]/page.tsx" \
  saskesita/tests/contract/acciones-detalle.test.ts saskesita/tests/contract/acciones-devoluciones.test.ts \
  saskesita/tests/unit/panel-vistas.test.ts saskesita/tests/postventa-panel-recorrido.dinero.spec.ts
git commit -m "$(cat <<'MSG'
feat(0054): «Por mensaje en la tienda web» en los formularios del panel

La dueña elige el mensaje de la clienta y la base toma su hora; sin
fecha ni teléfono, y nunca un reembolso con CLABE por mensaje.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 8: Lo que se muestra después

**Files:**
- Modify: `saskesita/src/lib/datos/pedido-detalle-admin.ts`. Anclas: `const MEDIO_CONSTANCIA: Record<string, string> = { whatsapp: "WhatsApp", correo: "correo" };` (`:250`) y la línea de comentario `  // B5-bis T14 (T&C 8.2, 8.3 y 7.4): «Cancelar solo la preventa (la clienta lo pidió)», con la constancia.` (`:533`).
- Modify: `saskesita/src/lib/datos/reembolsos-admin.ts`. Anclas: `  elegido_por: string | null;` (sale dos veces: en `FilaCompensacion`, `:112`, y en `CompensacionCruda`, `:146`), `  "monto_bonificacion, monto_transferir, monto_credito, bono_pct, elegido_en, elegido_por, disponible_desde, " +` (`:169`), `    elegido_por: c.elegido_por,` (`:207`), `  origen_aviso: "mi_pedido" | "correo" | "whatsapp";` (`:394`) y `  "id, tipo, estado, pedido_item_ids, solicitada_en, avisado_en, origen_aviso, enviado_en, guia_regreso, " +` (`:431`).
- Modify: `saskesita/src/app/panel/reembolsos/_componentes/tarjeta-devolucion.tsx`. Anclas: el `const ORIGEN` (`:15-19`) y `          {fechaHoraPanel(fila.avisado_en)} por {ORIGEN[fila.origen_aviso]}` (`:90`).
- Modify: `saskesita/src/app/panel/reembolsos/_componentes/tarjeta-compensacion.tsx`. Ancla: `            {fila.elegido_por === "tienda_whatsapp" ? " (registrado por WhatsApp)" : ""}` (`:88`) y la línea `/** Borde del semáforo y su texto; el texto lo lee también el lector de pantalla. */` (`:13`).
- Modify (test): `saskesita/tests/unit/pedido-detalle.test.ts` (final del archivo).
- Modify (test): `saskesita/tests/unit/panel-vistas.test.ts` (final del archivo).

**Interfaces:**
- Consumes: las constancias que guarda la 0054 (T2): `{medio: 'chat', mensaje_id, …}` en `compensaciones.constancia` y en la bitácora, `devoluciones.origen_aviso = 'chat'` y `devoluciones.mensaje_id` (T1); la fila `CANCELAR_POR_CLIENTA` con `datos_despues = {renglones, compensacion_id, constancia}` (T2).
- Produces:
  - `export function origenDeAviso(fila: Pick<FilaDevolucion, "origen_aviso" | "mensaje_id">): string` (`tarjeta-devolucion.tsx`);
  - `export function quienRegistro(fila: Pick<FilaCompensacion, "elegido_por" | "medio_constancia">): string` (`tarjeta-compensacion.tsx`);
  - `FilaCompensacion.medio_constancia?: string | null`; `FilaDevolucion.origen_aviso` con `"chat"` y `FilaDevolucion.mensaje_id?: number | null`. Los dos campos nuevos son opcionales para no tocar los fixtures que ya existen.

Lo que decide esta tarea: las tarjetas se prueban por sus funciones puras (`origenDeAviso` y `quienRegistro`), no montando la tarjeta completa (ver «Notas para quien ejecuta», desviación 8). Con correo, «(lo registró la tienda por correo)» corrige el «(registrado por WhatsApp)» de hoy (diseño 17.6).

- [ ] **Step 1: Las pruebas que fallan**

Al final de `saskesita/tests/unit/pedido-detalle.test.ts`:

```ts

describe("constancia por mensaje en la tienda web (P6·T8; diseño 17.6)", () => {
  const e = { id: 1, creado_en: "2026-11-28T10:00:00Z", datos_antes: null, datos_despues: null };
  const HORA = "2026-12-28T18:30:00+00:00";

  it("«Cancelar pedido» con un mensaje: «Lo eligió por mensaje en la tienda web el …»", () => {
    const datos_despues = {
      causa: "error_inventario",
      constancia: { medio: "chat", mensaje_id: 42, mensaje_en: HORA, fecha: "2026-12-28", nota: "Mensaje en la tienda web n.º 42: «Saldo a favor»" },
    };
    expect(resumenBitacora({ ...e, tabla: "pedidos", accion: "CANCELAR_PANEL", datos_antes: { estado: "pagado" }, datos_despues })).toBe(
      "Se canceló desde el panel: error de inventario · Lo eligió por mensaje en la tienda web el 2026-12-28: «Mensaje en la tienda web n.º 42: «Saldo a favor»»",
    );
  });

  it("«Cancelar solo la preventa» con un mensaje: «Avisó por mensaje en la tienda web el …»", () => {
    const datos_despues = {
      momento: "saldo_aprobado",
      renglones: ["r1"],
      constancia: { medio: "chat", mensaje_id: 42, fecha: HORA, nota: "Ya no la quiero" },
    };
    expect(resumenBitacora({ ...e, tabla: "pedidos", accion: "CANCELAR_SOLO_PREVENTA", datos_antes: { estado: "pagado" }, datos_despues })).toBe(
      `La clienta pidió cancelar solo la preventa (con el saldo ya aprobado) · 1 renglón(es) · Avisó por mensaje en la tienda web el ${fechaHoraPanel(HORA)}: «Ya no la quiero»`,
    );
  });

  it("CANCELAR_POR_CLIENTA (0054): «La clienta canceló · Avisó por … el …: «…»», con cualquier medio", () => {
    const fila = (medio: string, renglones: string[] | null) => ({
      ...e,
      tabla: "pedidos",
      accion: "CANCELAR_POR_CLIENTA",
      datos_antes: { estado: "pagado" },
      datos_despues: { renglones, compensacion_id: null, constancia: { medio, fecha: HORA, nota: "Ya no lo quiero" } },
    });
    expect(resumenBitacora(fila("chat", null))).toBe(
      `La clienta canceló · Avisó por mensaje en la tienda web el ${fechaHoraPanel(HORA)}: «Ya no lo quiero»`,
    );
    expect(resumenBitacora(fila("correo", ["r1", "r2"]))).toBe(
      `La clienta canceló solo lo de preventa (2 renglón(es)) · Avisó por correo el ${fechaHoraPanel(HORA)}: «Ya no lo quiero»`,
    );
    expect(resumenBitacora({ ...fila("whatsapp", null), datos_despues: {} })).toBe("La clienta canceló");
  });
});
```

Al final de `saskesita/tests/unit/panel-vistas.test.ts`:

```ts

// P6·T8 · Lo que se muestra después en «Reembolsos» (diseño 17.6).
const { origenDeAviso } = await import("@/app/panel/reembolsos/_componentes/tarjeta-devolucion");
const { quienRegistro } = await import("@/app/panel/reembolsos/_componentes/tarjeta-compensacion");

describe("Reembolsos · la constancia por mensaje en las tarjetas (P6·T8)", () => {
  it("la devolución dice por dónde avisó, con el número del mensaje", () => {
    expect(origenDeAviso({ origen_aviso: "chat", mensaje_id: 42 })).toBe("mensaje en la tienda web (n.º 42)");
    expect(origenDeAviso({ origen_aviso: "chat", mensaje_id: null })).toBe("mensaje en la tienda web");
    expect(origenDeAviso({ origen_aviso: "whatsapp" })).toBe("WhatsApp");
    expect(origenDeAviso({ origen_aviso: "correo" })).toBe("correo");
    expect(origenDeAviso({ origen_aviso: "mi_pedido" })).toBe("«Mi pedido»");
  });

  it("la compensación que registró la tienda dice por qué medio (ya no «WhatsApp» con correo)", () => {
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: "chat" })).toBe(
      " (lo registró la tienda por mensaje en la tienda web)",
    );
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: "correo" })).toBe(
      " (lo registró la tienda por correo)",
    );
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: "whatsapp" })).toBe(
      " (lo registró la tienda por WhatsApp)",
    );
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: null })).toBe(" (lo registró la tienda)");
    expect(quienRegistro({ elegido_por: "clienta", medio_constancia: "chat" })).toBe("");
    expect(quienRegistro({ elegido_por: null })).toBe("");
  });
});
```

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/pedido-detalle.test.ts tests/unit/panel-vistas.test.ts -t "P6·T8"`
Expected: FAIL. En `pedido-detalle.test.ts` las 3 (sale «por chat» y «pedidos · CANCELAR_POR_CLIENTA»); en `panel-vistas.test.ts` las 2 con `origenDeAviso is not a function` y `quienRegistro is not a function`.

- [ ] **Step 2: La bitácora del pedido**

En `saskesita/src/lib/datos/pedido-detalle-admin.ts`:

- `const MEDIO_CONSTANCIA: Record<string, string> = { whatsapp: "WhatsApp", correo: "correo" };` pasa a:

  ```ts
  // P6 (diseño 17.6): la constancia por mensaje guarda el medio «chat».
  const MEDIO_CONSTANCIA: Record<string, string> = {
    whatsapp: "WhatsApp",
    correo: "correo",
    chat: "mensaje en la tienda web",
  };
  ```

- inmediatamente antes de la línea `  // B5-bis T14 (T&C 8.2, 8.3 y 7.4): «Cancelar solo la preventa (la clienta lo pidió)», con la constancia.`:

  ```ts
    // P6 (0054, diseño 17.5): «La clienta canceló» deja su fila con el medio y la nota; antes se perdían.
    if (e.accion === "CANCELAR_POR_CLIENTA") {
      const d = e.datos_despues ?? {};
      const c = d.constancia as { medio?: string; fecha?: string; nota?: string } | undefined;
      const renglones = Array.isArray(d.renglones) ? d.renglones.length : 0;
      return [
        renglones > 0 ? `La clienta canceló solo lo de preventa (${renglones} renglón(es))` : "La clienta canceló",
        c?.fecha
          ? `Avisó por ${MEDIO_CONSTANCIA[c.medio ?? ""] ?? c.medio} el ${fechaHoraPanel(c.fecha)}: «${c.nota}»`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
  ```

- [ ] **Step 3: Las lecturas de «Reembolsos»**

En `saskesita/src/lib/datos/reembolsos-admin.ts`:

- cada una de las dos líneas `  elegido_por: string | null;` (en `FilaCompensacion` y en `CompensacionCruda`) pasa a:

  ```ts
    elegido_por: string | null;
    /** P6 (diseño 17.6): el medio de la constancia con que la tienda registró la elección (`constancia->>medio`). */
    medio_constancia?: string | null;
  ```

  Con el Edit: `replace_all: true` (sale exactamente dos veces).

- `  "monto_bonificacion, monto_transferir, monto_credito, bono_pct, elegido_en, elegido_por, disponible_desde, " +` pasa a:

  ```ts
    "monto_bonificacion, monto_transferir, monto_credito, bono_pct, elegido_en, elegido_por, " +
    "medio_constancia:constancia->>medio, disponible_desde, " +
  ```

- `    elegido_por: c.elegido_por,` pasa a:

  ```ts
      elegido_por: c.elegido_por,
      medio_constancia: c.medio_constancia ?? null,
  ```

- `  origen_aviso: "mi_pedido" | "correo" | "whatsapp";` pasa a:

  ```ts
    origen_aviso: "mi_pedido" | "correo" | "whatsapp" | "chat";
    /** P6 (0054): el mensaje del chat con que la pidió (`origen_aviso = 'chat'`); puede ya no existir (12 meses). */
    mensaje_id?: number | null;
  ```

- `  "id, tipo, estado, pedido_item_ids, solicitada_en, avisado_en, origen_aviso, enviado_en, guia_regreso, " +` pasa a:

  ```ts
    "id, tipo, estado, pedido_item_ids, solicitada_en, avisado_en, origen_aviso, mensaje_id, enviado_en, guia_regreso, " +
  ```

  Esta columna existe desde la 0054: con el código nuevo y la base sin ella, la pestaña «Devoluciones» no carga (diseño 16.3; lo dice «Los dos órdenes» de §0054 y está en «Problemas del diseño»).

- [ ] **Step 4: Las tarjetas**

En `saskesita/src/app/panel/reembolsos/_componentes/tarjeta-devolucion.tsx`, el `const ORIGEN` (`:15-19`) pasa a:

```tsx
const ORIGEN: Record<FilaDevolucion["origen_aviso"], string> = {
  mi_pedido: "«Mi pedido»",
  correo: "correo",
  whatsapp: "WhatsApp",
  chat: "mensaje en la tienda web",
};

/**
 * Por dónde avisó la clienta (P6, diseño 17.6). Con un mensaje lleva su número; si el mensaje ya se borró (12
 * meses), la copia de su texto sigue en la nota de la devolución y aquí no se enlaza a la conversación.
 */
export function origenDeAviso(fila: Pick<FilaDevolucion, "origen_aviso" | "mensaje_id">): string {
  const origen = ORIGEN[fila.origen_aviso] ?? fila.origen_aviso;
  return fila.origen_aviso === "chat" && fila.mensaje_id ? `${origen} (n.º ${fila.mensaje_id})` : origen;
}
```

y `          {fechaHoraPanel(fila.avisado_en)} por {ORIGEN[fila.origen_aviso]}` pasa a `          {fechaHoraPanel(fila.avisado_en)} por {origenDeAviso(fila)}`.

En `saskesita/src/app/panel/reembolsos/_componentes/tarjeta-compensacion.tsx`, inmediatamente antes de `/** Borde del semáforo y su texto; el texto lo lee también el lector de pantalla. */`:

```tsx
const MEDIO_REGISTRO: Record<string, string> = {
  whatsapp: "WhatsApp",
  correo: "correo",
  chat: "mensaje en la tienda web",
};

/**
 * P6 (diseño 17.6): «(lo registró la tienda por …)», con el medio de la constancia. `elegido_por` es
 * `tienda_whatsapp` con WhatsApp, con correo y con mensaje (0049:3294), así que el «(registrado por WhatsApp)»
 * de antes salía mal con correo.
 */
export function quienRegistro(fila: Pick<FilaCompensacion, "elegido_por" | "medio_constancia">): string {
  if (fila.elegido_por !== "tienda_whatsapp") return "";
  const medio = fila.medio_constancia ? (MEDIO_REGISTRO[fila.medio_constancia] ?? fila.medio_constancia) : null;
  return medio ? ` (lo registró la tienda por ${medio})` : " (lo registró la tienda)";
}

```

y `            {fila.elegido_por === "tienda_whatsapp" ? " (registrado por WhatsApp)" : ""}` pasa a `            {quienRegistro(fila)}`.

- [ ] **Step 5: Correr las pruebas**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project unit tests/unit/pedido-detalle.test.ts tests/unit/panel-vistas.test.ts`
Expected: PASS, los dos archivos completos.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx vitest run --project integracion tests/integracion/reembolsos-admin.test.ts && npx vitest run --project contract tests/contract/orden-listados.test.ts`
Expected: PASS. La pila local tiene la 0054 (T2): `mensaje_id` y `constancia->>medio` se leen.

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx tsc --noEmit && npx eslint src/lib/datos/pedido-detalle-admin.ts src/lib/datos/reembolsos-admin.ts src/app/panel/reembolsos/_componentes/tarjeta-devolucion.tsx src/app/panel/reembolsos/_componentes/tarjeta-compensacion.tsx tests/unit/pedido-detalle.test.ts tests/unit/panel-vistas.test.ts`
Expected: sin errores.

- [ ] **Step 6: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/datos/pedido-detalle-admin.ts saskesita/src/lib/datos/reembolsos-admin.ts \
  saskesita/src/app/panel/reembolsos/_componentes/tarjeta-devolucion.tsx \
  saskesita/src/app/panel/reembolsos/_componentes/tarjeta-compensacion.tsx \
  saskesita/tests/unit/pedido-detalle.test.ts saskesita/tests/unit/panel-vistas.test.ts
git commit -m "$(cat <<'MSG'
feat(0054): el panel dice cuándo la constancia fue un mensaje

La bitácora muestra «La clienta canceló» con su medio; Reembolsos dice
«mensaje en la tienda web (n.º …)» y «lo registró la tienda por …».

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 9: La E2E de la constancia

**Files:**
- Create: `saskesita/tests/constancia-chat.encendido.spec.ts`

**Interfaces:**
- Consumes:
  - `seccionMensajes` y `escribirYEnviar` (`tests/helpers/chat-e2e.ts`, P3·T6); `sembrarConversacion` y `sembrarMensaje` (`tests/helpers/chat.ts`, P1·T1);
  - `nuevoContexto` (`tests/helpers/acceso.ts:32`), `encenderTienda` y `apagarTienda` (`tests/helpers/encendido.ts`), `credencialesPresentes` (`tests/helpers/entorno.ts:62`), `ESTADO_SESION` y `HAY_SESION_ADMIN` (`tests/helpers/panel-cobro.ts:25`, `:16`), `consultaPg` y `pedidoConToken` (`tests/helpers/pedido-confiable.ts:342`), `esperarRecarga` (`tests/helpers/recarga-panel.ts:15`), `crearAdmin` (`tests/helpers/clientes.ts`), `pedidoEntregado` (`tests/helpers/reembolsos-e2e.ts:72`), `asegurarConfig` y `limpiarTodo` (`tests/helpers/siembra.ts`);
  - el diálogo de confirmación del panel (`dialog[data-confirmacion][open]` y `[data-confirmar]`, como `tests/devoluciones.dinero.spec.ts:64-66`);
  - todo lo de T1 a T8.
- Produces: `tests/constancia-chat.encendido.spec.ts`, con un solo `test.describe` principal (diseño 15.2-6 y 17.8).

- [ ] **Step 1: Escribir la spec**

Crear `saskesita/tests/constancia-chat.encendido.spec.ts`:

```ts
/**
 * P6·T9 · Diseño 17.8 (E2E): una invitada escribe en «Mi pedido» «Quiero cancelar mi pedido»; la dueña registra
 * «La clienta canceló…» eligiendo «Por mensaje en la tienda web» y ese mensaje; la nota se llena sola, no se
 * teclea la hora y la bitácora lo dice. Después, una devolución desde «Reembolsos» con un mensaje. Axe en los dos
 * formularios (G30). Corre con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/constancia-chat.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { sembrarConversacion, sembrarMensaje } from "./helpers/chat";
import { escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { esperarRecarga } from "./helpers/recarga-panel";
import { pedidoEntregado } from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14).
test.use({ storageState: ESTADO_SESION });

const TEXTO = "Quiero cancelar mi pedido, ya no lo necesito";
const nota = (id: number, texto: string) => `Mensaje en la tienda web n.º ${id}: «${texto}»`;

async function sinViolaciones(page: Page, selector: string): Promise<void> {
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** El último mensaje de la clienta en la conversación de ese pedido (id y hora, de la base). */
async function ultimoDeLaClienta(pedidoId: string): Promise<{ id: number; creado_en: Date }> {
  const [m] = await consultaPg<{ id: string; creado_en: Date }>(
    `select m.id, m.creado_en
       from public.mensajes m join public.conversaciones c on c.id = m.conversacion_id
      where c.pedido_id = $1 and m.autor = 'clienta'
      order by m.id desc limit 1`,
    [pedidoId],
  );
  expect(m, "la clienta escribió en la conversación del pedido").toBeTruthy();
  return { id: Number(m.id), creado_en: new Date(m.creado_en) };
}

let jefa: UsuarioPrueba;

test.describe("E2E · el mensaje de la tienda web como constancia (P6)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes(),
    "Solo con PRUEBA_ENCENDIDO=1 y Supabase local.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("1. la invitada escribe en «Mi pedido» y la dueña registra «La clienta canceló…» con ese mensaje", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const p = await pedidoConToken();

    await test.step("la invitada escribe «Quiero cancelar mi pedido…» en «Mi pedido»", async () => {
      const contexto = await nuevoContexto(browser);
      const invitada = await contexto.newPage();
      await invitada.goto(`/p/${p.token}`);
      await expect(invitada).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await escribirYEnviar(invitada, TEXTO);
      await expect(seccionMensajes(invitada).getByRole("log").getByText(TEXTO)).toBeVisible();
      await contexto.close();
    });
    const msg = await ultimoDeLaClienta(p.id);

    await test.step("la dueña: «Por mensaje en la tienda web» va primero y elegido; sin hora ni teléfono", async () => {
      await page.goto(`/panel/pedidos/${p.id}`);
      const cancelar = page.locator("#cancelar");
      await cancelar.getByRole("button", { name: "La clienta canceló…" }).click();
      const medio = cancelar.getByLabel("¿Por dónde avisó?");
      await expect(medio).toHaveValue("chat");
      await expect(medio.locator("option").first()).toHaveText("Por mensaje en la tienda web");
      await expect(cancelar.getByLabel("Cuándo avisó (vacío = ahora)")).toHaveCount(0);
      await expect(cancelar.getByText("El teléfono del mensaje coincide con el del pedido")).toHaveCount(0);
      const grupo = cancelar.getByRole("group", { name: "¿Cuál mensaje?" });
      await expect(grupo.getByText(TEXTO)).toBeVisible();
      await expect(grupo.getByRole("link", { name: "Ver la conversación" })).toHaveAttribute("target", "_blank");
      await sinViolaciones(page, "#cancelar");
    });

    await test.step("elige el mensaje: la nota se llena sola; registra y la bitácora lo dice", async () => {
      const cancelar = page.locator("#cancelar");
      await cancelar.getByRole("radio").first().check();
      await expect(cancelar.getByLabel("Qué dijo la clienta (copia su mensaje)")).toHaveValue(nota(msg.id, TEXTO));
      await esperarRecarga(page, async () => {
        await cancelar.getByRole("button", { name: "Registrar cancelación de la clienta" }).click();
        await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
      });
      const bitacora = page.locator('ul[aria-labelledby="titulo-bitacora"]');
      await expect(bitacora).toContainText("La clienta canceló · Avisó por mensaje en la tienda web el");
      await expect(bitacora).toContainText(nota(msg.id, TEXTO));
    });

    const [fila] = await consultaPg<{ estado: string; cancelado_en: Date; constancia: Record<string, unknown> }>(
      `select p.estado::text as estado, p.cancelado_en, a.datos_despues -> 'constancia' as constancia
         from public.pedidos p
         join public.auditoria_pedidos a on a.registro_id = p.id and a.accion = 'CANCELAR_POR_CLIENTA'
        where p.id = $1`,
      [p.id],
    );
    expect(fila.estado).toBe("cancelado");
    expect(fila.constancia).toMatchObject({ medio: "chat", mensaje_id: msg.id, nota: nota(msg.id, TEXTO) });
    // La hora es la del mensaje (la puso la base), no la de la computadora.
    expect(new Date(fila.cancelado_en).toISOString()).toBe(msg.creado_en.toISOString());
  });

  test("2. una devolución desde «Reembolsos» con un mensaje de la clienta", async ({ page }) => {
    test.setTimeout(120_000);
    const p = await pedidoEntregado(jefa);
    const conversacion = await sembrarConversacion({ pedidoId: p.id });
    const texto = "Me llegó rota la figura, ¿la puedo devolver?";
    const mensajeId = await sembrarMensaje({ conversacionId: conversacion, autor: "clienta", texto, pedidoId: p.id });

    await page.goto("/panel/reembolsos?pestana=devoluciones");
    const registro = page.getByRole("region", { name: "Registrar una devolución o reclamación" });
    await registro.getByLabel("Número de pedido").fill(p.numero);
    await registro.getByRole("button", { name: "Buscar pedido" }).click();
    await expect(registro.getByLabel("Llegó por")).toHaveValue("chat");
    await expect(registro.getByLabel("Fecha y hora del mensaje")).toHaveCount(0);
    await registro.getByRole("group", { name: "¿Cuál mensaje?" }).getByRole("radio").first().check();
    await expect(registro.getByLabel("Nota o evidencias")).toHaveValue(nota(mensajeId, texto));
    await sinViolaciones(page, 'section[aria-labelledby="registrar-devolucion"]');
    await registro.getByRole("button", { name: "Registrar", exact: true }).click();
    // La recarga dura limpia el formulario: así se sabe que la Server Action terminó.
    await expect(registro.getByLabel("Tipo")).toHaveCount(0);

    const [d] = await consultaPg<{ origen_aviso: string; mensaje_id: string; avisado_en: Date; creado_en: Date }>(
      `select d.origen_aviso, d.mensaje_id, d.avisado_en, m.creado_en
         from public.devoluciones d join public.mensajes m on m.id = d.mensaje_id
        where d.pedido_id = $1`,
      [p.id],
    );
    expect(d).toMatchObject({ origen_aviso: "chat" });
    expect(Number(d.mensaje_id)).toBe(mensajeId);
    expect(new Date(d.avisado_en).toISOString()).toBe(new Date(d.creado_en).toISOString());

    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText(
      `por mensaje en la tienda web (n.º ${mensajeId})`,
    );
  });
});
```

- [ ] **Step 2: Correrla**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx supabase status && NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build && PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project setup && PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/constancia-chat.encendido.spec.ts`
Expected: `npx supabase status` muestra la API en 54331 y la base en 54332 (G8); la spec PASA, 2 pruebas. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Si falla:
- en «la invitada escribe»: el chat de «Mi pedido» (P3) no está o la tienda no quedó encendida (`encenderTienda`);
- en `toHaveValue("chat")`: `paraConstancia` no llega a `CancelarPedido` (T7, Step 8) o `mensajes_para_constancia_panel` no ve el mensaje (T1; la invitada escribió en la conversación del pedido);
- en el `cancelado_en`: la base no tomó la hora del mensaje (T2, `cancelar_por_clienta_panel`);
- en axe: la falla dice qué nodo; lo común es un `name` repetido de los radios (`ElegirMensaje` usa el `useId` del formulario) o el contraste del texto gris.

- [ ] **Step 3: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/tests/constancia-chat.encendido.spec.ts
git commit -m "$(cat <<'MSG'
test(0054): E2E del mensaje como constancia

La invitada escribe en «Mi pedido» y la dueña registra la cancelación con
ese mensaje; y una devolución desde Reembolsos. Con axe.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 10: Cierre de la parte

**Files:** ninguno nuevo. Solo cambia algo si una prueba que ya existía se rompe (contrato, «Si algo se rompe», 1): se arregla en esta tarea y se suma a su commit.

**Interfaces:**
- Consumes: todo lo de T1 a T9; G15.
- Produces: la parte cerrada con la regresión completa; deja listo lo que pide P7 (la 0054 entera, su reversa, su guarda, su runbook con la huella de 8 renglones y `sin0054`).

- [ ] **Step 1: La base desde cero**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH && npx supabase status && npx supabase db reset && node scripts/sembrar-qa.mjs`
Expected: `db reset` aplica de la 0001 a la 0054 sin errores (con `notify pgrst`); la siembra termina sin errores.

Run: `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -A -t -c "select max(version) from supabase_migrations.schema_migrations; select public.version_esquema();"`
Expected: `0054` y `36`.

- [ ] **Step 2: La sesión de las E2E**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build && PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project setup`
Expected: PASS (deja `tests/.auth/admin.json`).

- [ ] **Step 3: La regresión**

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && npx tsc --noEmit && npm run lint && npm run test:ci && npm run test:db`
Expected: sin errores; todas en verde. En `test:db` entran `constancia-chat.test.ts` (integración y RLS), `runbook-0054.test.ts` («texto» y «en la pila») y las de `runbook-0048.test.ts` y `runbook-0049.test.ts`, que toleran por nombre las cinco redefinidas (`redefinidasDespues`, diseño 17.8).

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && for f in $(ls tests/integracion/reversa-*.test.ts tests/integracion/guarda-*.test.ts tests/integracion/runbook-*.test.ts | sort); do PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism "$f" || echo "FALLÓ: $f"; done`
Expected: ninguna línea `FALLÓ:`. Cada archivo corre solo (G10): las reversas de la 0045 a la 0054, las guardas y los runbooks. Las de la 0045 a la 0053 pasan por `sin0054` antes de su propia reversa (P6-4).

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita && PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/constancia-chat.encendido.spec.ts tests/chat-panel.encendido.spec.ts tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts && PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts && PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project dinero tests/devoluciones.dinero.spec.ts tests/postventa-panel-recorrido.dinero.spec.ts tests/comprobantes-esperando.dinero.spec.ts tests/detalle-pedido.dinero.spec.ts`
Expected: PASS. `chat-panel.encendido.spec.ts` (P4) confirma que «Mensajes de este pedido» sigue igual con el `Promise.all` de cinco; `chat-clienta`, `chat-invitada` y `chat-movil` (P3 a P5) confirman que el chat de la clienta sigue igual con lo que T6 suma a `leer.ts`, `reglas.ts`, `tipos.ts` y `acciones-chat-panel.ts` (este último lo importa `canal.ts`); `devoluciones.dinero.spec.ts` y `postventa-panel-recorrido.dinero.spec.ts` confirman que «Llegó por» sin mensajes queda como hoy y el texto nuevo de `SOLICITUD_YA_ABIERTA` (T7); `comprobantes-esperando.dinero.spec.ts`, que «Me escribió a tiempo» se sigue llenando a mano; `detalle-pedido.dinero.spec.ts`, que «Cancelar pedido» sin mensajes queda como hoy. (`*.dinero.spec.ts` es del proyecto `dinero`, `playwright.config.ts:95`). Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a && git status --short`
Expected: limpio. Si algo cambió (una prueba que se arregló en esta tarea), va en el Step 4; si no, la tarea termina sin commit (G15).

- [ ] **Step 4: Commit (solo si algo cambió)**

Si el Step 3 obligó a arreglar una prueba que ya existía, se agregan con `git add` las rutas exactas que mostró `git status --short` (una por una, nunca `-A` ni `.`, G19) y se hace el commit con este mensaje:

```text
test(0054): cierre de la parte 6

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

Si `git status --short` salió limpio, no hay commit.

## Textos nuevos para el abogado

La parte 6 no agrega textos que vea la clienta en la tienda web ni en sus correos. Lo que cambia es que **su mensaje cuenta como aviso**, y eso pide estos textos del documento legal (diseño 18). T5 los junta en el runbook §0054 (G29), y se publican antes de encender:

- **T&C 8.2**, suma: «Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.». Las dos «escríbenos por WhatsApp o correo» pasan a «escríbenos un mensaje, por WhatsApp o por correo». La **política 1.2**, el mismo cambio. También el texto de «Mi pedido» en `por_validar` (diseño 17.7; lo construye la Parte 3): «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.»
- **T&C 14.4**, en lugar de su texto de hoy: «Un mensaje nuestro por WhatsApp o por los mensajes de la tienda web no arranca ningún plazo para ti: tus plazos siempre cuentan desde nuestro correo (cláusula 14.2). Tus mensajes sí cuentan como aviso: la fecha y hora de tu mensaje es la de tu aviso o tu solicitud.»
- **T&C 10.1** y **política 6.1**, suman: «No nos mandes tu CLABE en los mensajes de la tienda web.»
- **Aviso de privacidad, «5. Cuánto tiempo guardamos tus datos»**, en el renglón de los mensajes: «Si un mensaje tuyo sirvió para registrar algo de tu pedido (una cancelación, una devolución o reclamación, el envío de tus piezas en existencia o que nos escribiste a tiempo para pagar), copiamos su texto, su fecha y hora y su número al historial de ese pedido, que guardamos el mismo tiempo que tus pedidos.»
- **Pregunta:** el enlace de «Mi pedido» es portador (T&C 12.3) y cancelar en línea con él pide un código (T&C 8.2). ¿Un mensaje mandado con el enlace, sin código, vale como aviso de cancelación o de devolución? La propuesta es que sí, como hoy un WhatsApp desde el teléfono del pedido; la clienta recibe «Cancelaste tu compra» en su correo.

Textos nuevos del panel (los ve solo la tienda; no van al abogado, se listan para revisarlos con G18): «Por mensaje en la tienda web», «Mensaje en la tienda web» (en «Llegó por»), «¿Cuál mensaje?», «Sobre este pedido», «1 foto» / «N fotos», «(solo fotos)», «Ver la conversación», «Elige el mensaje de la clienta.», «Elegir su mensaje», «Este pedido no tiene mensajes de la clienta en la tienda web.», «Ofrecerle elegir» (botón junto al aviso), «Mensaje en la tienda web n.º {número}: «{texto}»», «La clienta canceló», «La clienta canceló solo lo de preventa ({n} renglón(es))», «Avisó por mensaje en la tienda web el {fecha}: «{nota}»», «Lo eligió por mensaje en la tienda web el {día}», «mensaje en la tienda web (n.º {número})», «(lo registró la tienda por {medio})», «(lo registró la tienda)», el texto nuevo de `SOLICITUD_YA_ABIERTA` y los de `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE` (contrato 5.7).

## Autorrevisión

Hecha con la lista de writing-plans: cobertura del diseño, marcadores, nombres y tipos iguales entre tareas.

**1. Cobertura: lo que pide el diseño → dónde.**

| Lo que pide el diseño | Dónde |
|---|---|
| 16.7 · `0054_constancia_chat.sql`: cabecera, guarda, §1 a §3 y cierre | T1 (Steps con la migración completa hasta §3) |
| 16.7 · §4, las cinco funciones con la misma firma y sus permisos | T2 (las 816 líneas de §4) |
| 16.7 · runbook §0054 (Qué hace, previas, aplicar, verificación, reversa, ensayo, textos) | T5, Step 3 |
| 16.10 · `reversa-0054.sql`, `reversa-0054.test.ts` y `sin0054` (con `antesDe0053`) | T3 |
| 16.10 · `guarda-0054.test.ts` | T4 |
| 16.10 · `runbook-0054.test.ts` | T5, Step 1 |
| 16.11 · lecturas que toleran producción: md5 sin espacios en la previa c, `ultima_larga`, nombre del CHECK de la 0036 en la previa d, comentarios | T5 (previas a–d; verificación 1) |
| 17.1 · lo que no se toca (`_cancelacion_clienta`, `registrar_eleccion_compensacion`, `registrar_clienta_escribio`…) | P6-6; T2 (solo las cinco); T7 Step 7 (solo el formulario de «Me escribió a tiempo») |
| 17.2 · ninguna firma cambia; el medio va en `p_origen` / `p_constancia.medio` | P6-1; T2; T5 verificación 3 (argumentos de hoy en la huella) |
| 17.3 · qué mensaje sirve (una sola regla) y qué guarda la base | T1 (`_mensajes_constancia`, `_constancia_chat` y sus pruebas); T2 (constancias «Con mensaje») |
| 17.3 · nunca una CLABE por mensaje | T2 (`REEMBOLSO_POR_MENSAJE` en la base); T7 Step 4.10 (el formulario lo avisa y esconde la CLABE) |
| 17.4 · la fecha es `mensajes.creado_en`; «Me escribió a tiempo» con `notaDeMensaje` | T2; T6 (`notaDeMensaje`, 500 puntos de código); T7 Step 7 |
| 17.5 · el SQL, con las marcas `-- 0054:` y la fila `CANCELAR_POR_CLIENTA` | T2; T8 (la bitácora la muestra) |
| 17.6 · `MedioConstancia`, `avisadoEn: null`, `fecha: ""`, `SOLICITUD_YA_ABIERTA` | T7 Steps 1–2 |
| 17.6 · `mensajesParaConstancia` ([] sin la 0054) y quién la carga | T6 (lectura y acción); T7 Steps 2 y 8 |
| 17.6 · `elegir-mensaje.tsx` | T6 |
| 17.6 · la opción primero y elegida; qué se esconde; «Elige el mensaje…»; selector escondido | T7 Steps 4–7 |
| 17.6 · lo que se muestra después (`MEDIO_CONSTANCIA`, `CANCELAR_POR_CLIENTA`, `ORIGEN`, «lo registró la tienda por…») | T8 |
| 17.8 · `constancia-chat.test.ts`, `tests/rls/constancia-chat.test.ts` | T1 y T2 |
| 17.8 · medios de hoy con y sin la 0054 | T3 (`reversa-0054.test.ts`; desviación 1) |
| 17.8 · `CONSTANCIA_CHAT_INVALIDA`: `chat:`, `chat:0`, `chat:abc`, `chat:1e3`, 20 dígitos; de la tienda, de otro pedido, de otra clienta, anterior a la compra, que ya no existe; con fecha | T1 (`it.each` y las tres de «qué mensaje sirve»); T2 (en las cinco funciones de dinero) |
| 17.8 · sin nota `CONSTANCIA_REQUERIDA`; un minuto antes y después de `_devolver_hasta` y del fin de la gracia; `ya_existia`; `CANCELAR_POR_CLIENTA` una vez; `REEMBOLSO_POR_MENSAJE` y saldo a favor y Mercado Pago sí | T2 |
| 17.8 · `reversa-0053.sql` se niega con la 0054 puesta | T3 (`reversa-0054.test.ts`; y las pruebas de P2 que lo daban por falso, Step 3b) |
| 15.2-6 · la E2E de la constancia, con axe | T9 |
| 17.8 · contrato (`acciones-detalle`, `acciones-devoluciones`) y unitarias (`pedido-detalle`, `panel-vistas`, `elegir-mensaje`) | T6, T7 y T8 |
| 17.8 · E2E con axe | T9 |
| 17.9 · riesgos | T5, «Qué hace» de §0054 |
| 18 · textos de las constancias para el abogado | T5 («Textos nuevos para el abogado» del runbook) y la sección de arriba |
| 7.4 / 7.5 / 7.6 | T6 / T6 / T2 |
| 13.1, renglones 9, 10 y 26 | T7 y T8 |
| 16.3 · código nuevo con la base vieja | T6 ([] y Sentry); T5 («Los dos órdenes»); problema del diseño 3 |
| G15 · cierre | T10 |
| G27 · huellas del archivo final | T5 (md5 comprobados contra el archivo; `runbook-0054.test.ts` los recalcula) |

**2. Marcadores.** Busqué «TBD», «TODO», «…» como hueco, «similar a la tarea» y «agregar manejo de errores»: no quedan. El único «…» dentro de código es texto de la interfaz («Buscando…», «La clienta canceló…»). Todo bloque de SQL va completo (G14).

**3. Nombres y tipos entre tareas.** `MensajeConstancia` (T6) es el que usan T7 y T8; `notaDeMensaje(id, texto)` igual en T6, T7 y T9 (la E2E repite su forma a mano porque Playwright no usa el alias `@/`); `mensajesParaConstanciaAction` regresa `ResultadoPanel<{ mensajes }>`, o sea `{ ok: true, datos: { mensajes } }`, y así lo leen T7 y sus pruebas; `MedioConstancia` con `` `chat:${number}` `` (T7) es el tipo de `origen` en las tres acciones y en `registrarDevolucionAction`; `sin0054` (T3) lo usan T5 y T10; los md5 de T5 son los mismos del Step 6 de T2 y los recalcula `runbook-0054.test.ts`.

**4. Lo que comprobé en la pila local (solo lectura).** Las 12 consultas del runbook §0054 corren sin errores en la base local (hoy en la 0052, sin la 0053 ni la 0054) y dan lo esperado para ese estado: la previa a dice lo que falta de la 0053; la b, `t|f|0052|`; la c, ninguna fila; la d, el CHECK de tres valores y `f`; la verificación 1 a 3, lo nuevo que falta; la 4, `36|f`; y las de la reversa, ninguna fila o la forma de antes. Los md5 de la huella salen del archivo final de la 0054 (`node`, el mismo cálculo de `cuerpo()` de la prueba).

## Notas para quien ejecuta

**Orden.** T1 → T10, una por una (cada una depende de la anterior). Las que quitan o redefinen funciones corren solas, con `PRUEBA_ENCENDIDO=1` y `--no-file-parallelism` (G10).

**Desviaciones del contrato (la opción mínima, anotada):**
1. La comparación «los medios de hoy con y sin la 0054» del diseño 17.8 vive en `reversa-0054.test.ts` (T3), no en `constancia-chat.test.ts`: necesita `sin0054`, que nace en T3, y quita funciones dentro de una transacción, así que corre sola (G10).
2. `mensajesParaConstancia` y `mensajesParaConstanciaAction` se prueban con un `describe` al final de `tests/contract/acciones-chat-panel.test.ts` (P4·T2), como dice el contrato (sección 6, y la lista de P6·T6). No se crea `constancia-chat-panel.test.ts`.
3. `tests/unit/panel-vistas.test.ts` se modifica en T7 (el doble `mensajesParaConstanciaAction` en el `chatPanel` de P4·T7 y un `describe`) y en T8 (un `describe`). El contrato lo lista (§2 y §6); sin el doble el archivo no carga `acciones-esperando.tsx`.
4. `sin0054` pasa las devoluciones «chat» a WhatsApp (con `session_replication_role = replica`, dentro de la transacción) antes de correr la reversa, para que la reversa quite la columna y el CHECK, como `sinDatosDe0049`.
5. «Me escribió a tiempo» con un mensaje manda `escribioEn = creado_en` del mensaje y esconde el campo de la hora (el diseño dice «llena la hora»; mandarla tal cual evita convertirla a la hora local del navegador y perder los segundos).
6. Los tipos de `src/types/supabase.ts` se escriben a mano como en T1; si `gen types` (en el scratchpad) da otra forma, se copia la suya (G7).
7. En las E2E se lee la base con `consultaPg`; los ayudantes de `tests/helpers/compensaciones.ts` importan `vitest` y no sirven en Playwright.
8. Las tarjetas de «Reembolsos» se prueban por dos funciones puras exportadas (`origenDeAviso` y `quienRegistro`), no montando la tarjeta completa. `FilaCompensacion.medio_constancia` y `FilaDevolucion.mensaje_id` son opcionales para no tocar los fixtures que ya existen.
9. `reembolsos-admin.ts` sí lee `devoluciones.mensaje_id`, como pide el diseño (17.6). Con el código nuevo y la base sin la 0054 la pestaña «Devoluciones» no carga: por eso el SQL va primero («Los dos órdenes» de §0054). Ver el problema del diseño 3.
10. `elegir-mensaje.tsx` no lleva `"use client"`: recibe una función por props y solo lo usan componentes de cliente, así que corre en el navegador con ellos (con la directiva, Next avisa que las props de un componente de entrada deben ser serializables).
11. `runbook-0054.test.ts`, en «tras la reversa», usa `sin0054` en lugar de leer `reversa-0054.sql` a mano: así también pasa las devoluciones «chat» a WhatsApp, y la verificación iii da el CHECK de tres valores.
12. T3 modifica dos pruebas de P2 (contrato §2, P6·T3, y §6): `reversa-0053.test.ts` y `runbook-0053.test.ts`. Con la 0054 aplicada en la pila (desde T1), `reversa-0053.sql` se niega («Primero la reversa de la 0054», como debe) y el `create function public._constancia_chat` de mentira de P2 choca con la de verdad. Regla 1 de la sección 3 del contrato: la tarea que rompe una prueba la arregla en la misma tarea. El arreglo es pasar por `sin0054` antes de la reversa (se deshace con la transacción) y probar «se niega» con la 0054 de verdad.
13. La previa b de `runbook-0054.test.ts` no exige `ultima = '0054'`: antes del `db reset` de T10 la 0054 se aplicó con `psql` y no está en `schema_migrations` (lo mismo hace `runbook-0052.test.ts:90-91`).

**Problemas del diseño (con evidencia):**
1. 17.8 pone la comparación con `sin0054` en `constancia-chat.test.ts`, pero esa prueba es de T1 y T2 y `sin0054` nace en T3; además quita funciones, y G10 pide que eso corra solo. Se resolvió con la desviación 1.
2. Las marcas que busca la guarda (`v_pv_viva`, `SALDO_INCOMPLETO_SOLO_PREVENTA`, `AVISO_ANTERIOR_AL_PEDIDO`, `coalesce(p_avisado_en, now())` y `ya_existia`) tienen que seguir en los cuerpos de la 0054, o la 0054 no se podría volver a aplicar sobre sí misma. El diseño no lo dice; `guarda-0054.test.ts` (T4) lo fija.
3. 16.3 dice que el código nuevo con la base vieja deja todo como hoy, pero 17.6 pide que `reembolsos-admin.ts` lea `devoluciones.mensaje_id`: sin la 0054, la pestaña «Devoluciones» no carga. No afecta el orden de la cadena (el SQL va primero), y lo dice §0054.
4. El comentario de la 0049 que el diseño ubica en `:3908-3917` va de `:3909` a `:3917` (`0049_preventas_avisame.sql`).
5. En `registrar_devolucion_panel` la base no exige una nota de 5 caracteres; «la nota sigue igual» de 17.3 no aplica ahí (la exige el `minLength={5}` del formulario, `registrar-devolucion.tsx:157`).
6. 17.9 calcula «unas 800 líneas» para la 0054; el archivo real tiene 946.

**Para producción (P7·T6).** Las 12 marcas de §0054 son las de 5.13, literales; la huella es la verificación 3, de 8 renglones. Si alguien cambia el SQL de la 0054 después de T5, en la misma tarea vuelve a sacar los md5 y actualiza §0054 y `runbook-0054.test.ts` (G27).
